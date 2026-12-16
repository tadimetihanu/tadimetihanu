const assert = require('assert');
const net = require('net');
const { spawn } = require('child_process');
const path = require('path');

const gmailScanner = require('./src/services/gmail_invoice_scanner');

function getFreePort() {
    return new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.unref();
        srv.on('error', reject);
        srv.listen(0, '127.0.0.1', () => {
            const { port } = srv.address();
            srv.close(() => resolve(port));
        });
    });
}

function toBase64Url(str) {
    return Buffer.from(str, 'utf8')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}

async function waitForHealth(url, timeoutMs = 25000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
        try {
            const res = await fetch(url);
            if (res.ok) return true;
        } catch (_) {}
        await new Promise(r => setTimeout(r, 400));
    }
    throw new Error(`Timed out waiting for ${url}`);
}

async function runUnitChecks() {
    console.log('1. Running Gmail MIME, HTML, State, and Invoice Field Parsing unit tests...');

    // HTML to plain text
    const plain = gmailScanner.htmlToPlainText(
        '<html><head><style>.x{color:red}</style></head><body><h1>Invoice #INV-55</h1><p>Total: $1,250.00</p><script>alert(1)</script></body></html>'
    );
    assert(plain.includes('Invoice #INV-55'), 'Expected invoice heading in stripped HTML');
    assert(plain.includes('Total: $1,250.00'), 'Expected total amount in stripped HTML');
    assert(!plain.includes('alert(1)'), 'Expected script tag stripped');
    assert(!plain.includes('.x{color:red}'), 'Expected style tag stripped');

    // MIME payload extraction (nested multipart + attachment + HTML body)
    const samplePayload = {
        mimeType: 'multipart/mixed',
        parts: [
            {
                mimeType: 'multipart/alternative',
                parts: [
                    {
                        mimeType: 'text/html',
                        body: { data: toBase64Url('<p>Invoice #INV-7700<br>Amount Due: $900.00</p>') }
                    }
                ]
            },
            {
                filename: 'invoice_7700.pdf',
                mimeType: 'application/pdf',
                body: { attachmentId: 'att_abc123', size: 14500 }
            }
        ]
    };
    const extracted = gmailScanner.extractPartsFromPayload(samplePayload);
    assert(extracted.bodyText.includes('Invoice #INV-7700'), 'Expected extracted HTML body text');
    assert.strictEqual(extracted.attachments.length, 1);
    assert.strictEqual(extracted.attachments[0].filename, 'invoice_7700.pdf');
    assert.strictEqual(extracted.attachments[0].attachmentId, 'att_abc123');
    assert.strictEqual(extracted.attachments[0].isSupported, true);

    // OAuth state roundtrip
    const state = gmailScanner.buildGmailOAuthState({
        user_id: 'user-test-1',
        email: 'user@cloudobjectiq.com',
        tenant_id: 'default'
    });
    const parsedState = gmailScanner.parseGmailOAuthState(state);
    assert.strictEqual(parsedState.user_id, 'user-test-1');
    assert.strictEqual(parsedState.purpose, 'gmail_connect');
    assert.strictEqual(gmailScanner.parseGmailOAuthState('invalid.state.token'), null);

    // NUL byte stripping for PostgreSQL UTF-8 compatibility
    assert.strictEqual(gmailScanner.stripNullBytes('INV\u0000-100\u0000'), 'INV-100');

    // Structured invoice field parsing
    const fields = gmailScanner.parseStructuredInvoiceFields(
        'INVOICE #INV-2026-991\nVendor: Meridian Data Systems Inc\nBill To: Summit Retail LLC\nInvoice Date: October 14, 2026\nDue Date: November 14, 2026\nTax ID: 84-2910456\nTotal Amount Due: $42,750.00',
        [
            { entity_type: 'INVOICE_NUMBER', entity_value: 'INV-2026-991' },
            { entity_type: 'COMPANY', entity_value: 'Meridian Data Systems Inc' },
            { entity_type: 'CUSTOMER', entity_value: 'Summit Retail LLC' },
            { entity_type: 'CURRENCY_AMOUNT', entity_value: '$42,750.00' },
            { entity_type: 'TAX_IDENTIFIER', entity_value: '84-2910456' }
        ],
        { sender: 'billing@meridiandata.io' }
    );
    assert.strictEqual(fields.invoice_number, 'INV-2026-991');
    assert.strictEqual(fields.vendor_name, 'Meridian Data Systems Inc');
    assert.strictEqual(fields.customer_name, 'Summit Retail LLC');
    assert.strictEqual(fields.total_amount, 42750);
    assert.strictEqual(fields.currency, 'USD');
    assert.strictEqual(fields.invoice_date, '2026-10-14');
    assert.strictEqual(fields.due_date, '2026-11-14');
    assert.strictEqual(fields.tax_id, '84-2910456');

    // PhonePe / INR receipt parsing & HTML preference over short text/plain stub
    const stubPlusHtml = gmailScanner.extractPartsFromPayload({
        mimeType: 'multipart/alternative',
        parts: [
            { mimeType: 'text/plain', body: { data: toBase64Url('View in browser') } },
            { mimeType: 'text/html', body: { data: toBase64Url('<div>Payment Successful</div><div>Paid to: U.S. Polo Assn</div><div>Transaction ID: T2612169988</div><div>Amount Paid: ₹1,499.00</div>') } }
        ]
    });
    assert(stubPlusHtml.bodyText.includes('Paid to: U.S. Polo Assn'), 'Expected HTML body preferred over short plain-text stub');
    const inrFields = gmailScanner.parseStructuredInvoiceFields(stubPlusHtml.bodyText, [], { sender: 'noreply@phonepe.com' });
    assert.strictEqual(inrFields.currency, 'INR');
    assert.strictEqual(inrFields.total_amount, 1499);
    assert.strictEqual(inrFields.vendor_name, 'U.S. Polo Assn');

    // Category-wise classification checks (Credit Card Bills, E-Commerce, Cloud & SaaS, UPI & Payments)
    assert.strictEqual(
        gmailScanner.classifyInvoiceSubCategory({
            sender: 'statements@hdfcbank.net',
            emailSubject: 'Your HDFC Bank Credit Card Statement - Dec 2026',
            text: 'Total Amount Due: INR 24,500.00 Minimum Amount Due: INR 1,225.00 Card Ending 4821'
        }),
        'Credit Card Bills'
    );
    assert.strictEqual(
        gmailScanner.classifyInvoiceSubCategory({
            sender: 'orders@uspoloassn.in',
            emailSubject: 'Order Confirmation #USPA-9910',
            text: 'Thank you for shopping U.S. Polo Assn apparel. Shipped to Bangalore. Total: ₹2,499.00'
        }),
        'E-Commerce'
    );
    assert.strictEqual(
        gmailScanner.classifyInvoiceSubCategory({
            sender: 'billing@render.com',
            emailSubject: 'Render Invoice #RND-2026-12',
            text: 'Web service hosting & PostgreSQL subscription billing statement. Total: $19.00'
        }),
        'Cloud & SaaS'
    );
    assert.strictEqual(
        gmailScanner.classifyInvoiceSubCategory({
            sender: 'noreply@phonepe.com',
            emailSubject: 'PhonePe Payment Successful',
            text: 'Paid to Merchant via UPI. UTR: 612345678901. Transaction ID: T261216'
        }),
        'UPI & Payments'
    );

    console.log('   ✅ Unit tests passed.');
}

async function runEndToEndIntegration() {
    console.log('2. Starting Python ML Service & Node.js Gateway for E2E Gmail -> Document ML test...');
    const ML_PORT = await getFreePort();
    const NODE_PORT = await getFreePort();
    const ML_URL = `http://127.0.0.1:${ML_PORT}`;
    const NODE_URL = `http://127.0.0.1:${NODE_PORT}`;

    const mlProc = spawn('python', ['-m', 'uvicorn', 'ml_service.app:app', '--host', '127.0.0.1', '--port', String(ML_PORT)], {
        cwd: __dirname,
        env: {
            ...process.env,
            PYTHONUNBUFFERED: '1',
            OPENBLAS_NUM_THREADS: '1',
            OMP_NUM_THREADS: '1',
            MKL_NUM_THREADS: '1'
        },
        stdio: ['ignore', 'pipe', 'pipe']
    });

    let mlLogs = '';
    mlProc.stdout.on('data', d => { mlLogs += d.toString(); });
    mlProc.stderr.on('data', d => { mlLogs += d.toString(); });

    const nodeProc = spawn('node', ['src/server.js'], {
        cwd: __dirname,
        env: {
            ...process.env,
            PORT: String(NODE_PORT),
            ML_SERVICE_URL: ML_URL,
            APP_URL: 'https://app.cloudobjectiq.com'
        },
        stdio: ['ignore', 'pipe', 'pipe']
    });
    let nodeLogs = '';
    nodeProc.stdout.on('data', d => { nodeLogs += d.toString(); });
    nodeProc.stderr.on('data', d => { nodeLogs += d.toString(); });

    try {
        await Promise.all([
            waitForHealth(`${ML_URL}/api/ml/document/health`, 45000),
            waitForHealth(`${NODE_URL}/health`, 45000)
        ]);

        // Verify privacy & terms routes
        const privacyRes = await fetch(`${NODE_URL}/privacy`);
        assert.strictEqual(privacyRes.status, 200);
        const termsRes = await fetch(`${NODE_URL}/terms`);
        assert.strictEqual(termsRes.status, 200);

        // Verify unauthenticated request is rejected
        const unauthRes = await fetch(`${NODE_URL}/api/gmail/status`);
        assert.strictEqual(unauthRes.status, 401, 'Expected 401 for unauthenticated /api/gmail/status');

        // Login as default admin
        const loginRes = await fetch(`${NODE_URL}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                email: process.env.ADMIN_EMAIL || 'admin@cloudobjectiq.com',
                password: process.env.ADMIN_PASSWORD || 'REDACTED_DEV_PASS'
            })
        });
        const loginData = await loginRes.json();
        assert(loginData.success && loginData.token, `Login failed: ${JSON.stringify(loginData)}`);
        const authHeaders = {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${loginData.token}`
        };

        // Check Gmail status endpoint & redirect URI for app.cloudobjectiq.com
        const statusRes = await fetch(`${NODE_URL}/api/gmail/status`, { headers: authHeaders });
        const statusData = await statusRes.json();
        assert.strictEqual(statusData.success, true);
        assert.strictEqual(statusData.redirectUri, 'https://app.cloudobjectiq.com/api/auth/google/callback');
        assert.strictEqual(statusData.scope, 'https://www.googleapis.com/auth/gmail.readonly');

        // Run Gmail Invoice Scan + full Document ML pipeline (Classification, NER, Summarization, Anomaly Detection)
        const scanRes = await fetch(`${NODE_URL}/api/gmail/scan-invoices`, {
            method: 'POST',
            headers: authHeaders,
            body: JSON.stringify({ onlyInvoices: true, useDemo: true })
        });
        const scanData = await scanRes.json();
        assert.strictEqual(scanData.success, true, `Scan failed: ${JSON.stringify(scanData)}`);
        assert.strictEqual(scanData.emailsScanned, 5);
        assert.strictEqual(scanData.invoicesDetected, 4, 'Expected 4 invoices detected (1 Kubernetes digest filtered out)');
        assert.strictEqual(scanData.skippedNonInvoices, 1);
        assert(scanData.anomalousCount >= 2, `Expected duplicate + inverted-date anomalies flagged, got ${scanData.anomalousCount}`);
        assert(scanData.totalBilledUsd > 0, 'Expected positive total billed USD');

        const inv102 = scanData.invoices.find(i => i.invoice_number === 'INV-2026-102');
        assert(inv102, 'Expected INV-2026-102 in scanned invoices');
        assert.strictEqual(inv102.primary_category, 'Invoices');
        assert.strictEqual(inv102.is_anomaly, true, 'Expected INV-2026-102 with inverted dates to be flagged');
        assert(inv102.summary_text && inv102.summary_text.length > 10, 'Expected executive summary');
        assert(Array.isArray(inv102.entities) && inv102.entities.length > 0, 'Expected extracted NER entities');

        assert(Array.isArray(scanData.categoryBreakdown) && scanData.categoryBreakdown.length > 0, 'Expected categoryBreakdown in scan response');
        assert(inv102.invoice_category && typeof inv102.invoice_category === 'string', 'Expected invoice_category on scanned invoice');

        // Verify persistence via GET /api/gmail/invoices
        const listRes = await fetch(`${NODE_URL}/api/gmail/invoices`, { headers: authHeaders });
        const listData = await listRes.json();
        assert.strictEqual(listData.success, true);
        assert(listData.invoices.length >= 4, 'Expected persisted invoices in DB');
        assert(Array.isArray(listData.categoryBreakdown) && listData.categoryBreakdown.length > 0, 'Expected categoryBreakdown in list response');

        // Clean up test records via DELETE /api/gmail/invoices
        const delRes = await fetch(`${NODE_URL}/api/gmail/invoices`, {
            method: 'DELETE',
            headers: authHeaders
        });
        const delData = await delRes.json();
        assert.strictEqual(delData.success, true);

        // Verify Google Drive status & demo file listing endpoints
        const driveUnauth = await fetch(`${NODE_URL}/api/gdrive/status`);
        assert.strictEqual(driveUnauth.status, 401, 'Expected 401 for unauthenticated /api/gdrive/status');

        const driveStatusRes = await fetch(`${NODE_URL}/api/gdrive/status`, { headers: authHeaders });
        const driveStatusData = await driveStatusRes.json();
        assert.strictEqual(driveStatusData.success, true);
        assert.strictEqual(driveStatusData.redirectUri, 'https://app.cloudobjectiq.com/api/auth/google/callback');

        const driveFilesRes = await fetch(`${NODE_URL}/api/gdrive/files?demo=true`, { headers: authHeaders });
        const driveFilesData = await driveFilesRes.json();
        assert.strictEqual(driveFilesData.success, true);
        assert(Array.isArray(driveFilesData.files) && driveFilesData.files.length > 0, 'Expected Drive demo files');

        console.log('   ✅ E2E Gmail + Google Drive -> Document ML integration test passed.');
    } catch (e) {
        console.error('ML Logs:', mlLogs.slice(-2000));
        console.error('Node Logs:', nodeLogs.slice(-2000));
        throw e;
    } finally {
        try { mlProc.kill(); } catch (_) {}
        try { nodeProc.kill(); } catch (_) {}
    }
}

(async () => {
    await runUnitChecks();
    await runEndToEndIntegration();
    console.log('🎉 All Gmail Invoice Scanner + Document ML tests passed!');
    process.exit(0);
})().catch((err) => {
    console.error('❌ Test failed:', err);
    process.exit(1);
});
