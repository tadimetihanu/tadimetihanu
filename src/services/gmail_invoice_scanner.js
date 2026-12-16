const { google } = require('googleapis');
const jwt = require('jsonwebtoken');
const path = require('path');
const crypto = require('crypto');
const db = require('../db');
const { encryptSecret, decryptSecret } = require('../utils/crypto');
const { SECRET_KEY } = require('../middleware/auth');
const { forwardToMlService, forwardFileToMlService } = require('./document_ml');

const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
const GOOGLE_AUTH_SCOPES = [
    'openid',
    'profile',
    'email',
    'https://www.googleapis.com/auth/drive',
    GMAIL_READONLY_SCOPE
];

const SUPPORTED_ATTACHMENT_EXTS = new Set([
    '.pdf', '.docx', '.txt', '.md', '.csv', '.tsv', '.json', '.log', '.yaml', '.yml', '.xml', '.html', '.htm'
]);

const DEFAULT_GMAIL_QUERY = '(invoice OR receipt OR billing OR statement OR "amount due" OR "tax invoice" OR "payment confirmation" OR "payment successful" OR "order confirmation" OR "amount paid")';

function isConfiguredSecret(val, placeholders = []) {
    if (!val || typeof val !== 'string') return false;
    const trimmed = val.trim();
    if (!trimmed) return false;
    return !placeholders.includes(trimmed);
}

function isGoogleOAuthConfigured() {
    return (
        isConfiguredSecret(process.env.GOOGLE_CLIENT_ID, ['dummy_id', 'your_google_client_id_here']) &&
        isConfiguredSecret(process.env.GOOGLE_CLIENT_SECRET, ['dummy_secret', 'your_google_client_secret_here'])
    );
}

function resolveOAuthRedirectUri(req) {
    if (process.env.GOOGLE_CALLBACK_URL && process.env.GOOGLE_CALLBACK_URL.trim()) {
        return process.env.GOOGLE_CALLBACK_URL.trim();
    }
    if (process.env.APP_URL && process.env.APP_URL.trim()) {
        return process.env.APP_URL.trim().replace(/\/+$/, '') + '/api/auth/google/callback';
    }
    if (req && req.get) {
        const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
        return `${proto}://${req.get('host')}/api/auth/google/callback`;
    }
    return 'http://localhost:4000/api/auth/google/callback';
}

function buildGmailOAuthState(payload) {
    return jwt.sign({ purpose: 'gmail_connect', ...payload }, SECRET_KEY, { expiresIn: '15m' });
}

function parseGmailOAuthState(stateToken) {
    if (!stateToken || typeof stateToken !== 'string') return null;
    try {
        const decoded = jwt.verify(stateToken, SECRET_KEY);
        if (decoded && (decoded.purpose === 'gmail_connect' || decoded.purpose === 'gdrive_connect') && decoded.user_id) {
            return decoded;
        }
    } catch (_) {}
    return null;
}

function createOAuth2Client(clientId, clientSecret, redirectUri) {
    return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

async function buildGmailConnectUrl({ userId, email, tenantId = 'default', redirectUri, clientId = null, clientSecret = null, purpose = 'gmail_connect' }) {
    let resolvedClientId = clientId && clientId.trim() ? clientId.trim() : null;
    let resolvedClientSecret = clientSecret && clientSecret.trim() ? clientSecret.trim() : null;

    if (resolvedClientId && resolvedClientSecret) {
        await upsertGmailConnection({
            userId,
            clientId: resolvedClientId,
            clientSecret: resolvedClientSecret,
            connectionMode: 'oauth'
        });
    } else {
        const existing = await getGmailConnection(userId);
        if (existing?.clientId && existing?.clientSecret) {
            resolvedClientId = existing.clientId;
            resolvedClientSecret = existing.clientSecret;
        } else if (isGoogleOAuthConfigured()) {
            resolvedClientId = process.env.GOOGLE_CLIENT_ID.trim();
            resolvedClientSecret = process.env.GOOGLE_CLIENT_SECRET.trim();
        }
    }

    if (!resolvedClientId || !resolvedClientSecret) {
        return null;
    }

    const oauth2Client = createOAuth2Client(
        resolvedClientId,
        resolvedClientSecret,
        redirectUri
    );
    const state = buildGmailOAuthState({ user_id: userId, email, tenant_id: tenantId, purpose });
    return oauth2Client.generateAuthUrl({
        access_type: 'offline',
        prompt: 'select_account consent',
        include_granted_scopes: true,
        scope: GOOGLE_AUTH_SCOPES,
        state
    });
}

async function upsertGmailConnection({
    userId,
    gmailEmail = null,
    accessToken = null,
    refreshToken = null,
    scope = null,
    tokenExpiry = null,
    clientId = null,
    clientSecret = null,
    connectionMode = 'oauth'
}) {
    const existing = await db.get('SELECT * FROM gmail_connections WHERE user_id = ?', [userId]);

    const encAccess = accessToken ? encryptSecret(accessToken) : (existing?.access_token || null);
    const encRefresh = refreshToken ? encryptSecret(refreshToken) : (existing?.refresh_token || null);
    const encClientSecret = clientSecret ? encryptSecret(clientSecret) : (existing?.client_secret || null);
    const finalEmail = gmailEmail || existing?.gmail_email || null;
    const finalScope = scope || existing?.scope || GMAIL_READONLY_SCOPE;
    const finalExpiry = tokenExpiry || existing?.token_expiry || null;
    const finalClientId = clientId || existing?.client_id || null;
    const finalMode = connectionMode || existing?.connection_mode || 'oauth';

    if (existing) {
        await db.run(
            `UPDATE gmail_connections
             SET gmail_email = ?, access_token = ?, refresh_token = ?, scope = ?, token_expiry = ?,
                 client_id = ?, client_secret = ?, connection_mode = ?, updated_at = CURRENT_TIMESTAMP
             WHERE user_id = ?`,
            [finalEmail, encAccess, encRefresh, finalScope, finalExpiry, finalClientId, encClientSecret, finalMode, userId]
        );
    } else {
        await db.run(
            `INSERT INTO gmail_connections
             (user_id, gmail_email, access_token, refresh_token, scope, token_expiry, client_id, client_secret, connection_mode)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [userId, finalEmail, encAccess, encRefresh, finalScope, finalExpiry, finalClientId, encClientSecret, finalMode]
        );
    }
}

async function getGmailConnection(userId) {
    const conn = await db.get('SELECT * FROM gmail_connections WHERE user_id = ?', [userId]);
    if (conn) {
        return {
            userId: conn.user_id,
            gmailEmail: conn.gmail_email,
            accessToken: conn.access_token ? decryptSecret(conn.access_token) : null,
            refreshToken: conn.refresh_token ? decryptSecret(conn.refresh_token) : null,
            scope: conn.scope || '',
            tokenExpiry: conn.token_expiry ? Number(conn.token_expiry) : null,
            clientId: conn.client_id || null,
            clientSecret: conn.client_secret ? decryptSecret(conn.client_secret) : null,
            connectionMode: conn.connection_mode || 'oauth',
            updatedAt: conn.updated_at
        };
    }

    // Fallback to Google OAuth user row if logged in via Google
    const userRow = await db.get('SELECT user_id, email, oauth_provider, refresh_token FROM users WHERE user_id = ?', [userId]);
    if (userRow && userRow.oauth_provider === 'google' && userRow.refresh_token) {
        const decrypted = decryptSecret(userRow.refresh_token);
        if (decrypted) {
            return {
                userId: userRow.user_id,
                gmailEmail: userRow.email,
                accessToken: null,
                refreshToken: decrypted,
                scope: GMAIL_READONLY_SCOPE,
                tokenExpiry: null,
                clientId: null,
                clientSecret: null,
                connectionMode: 'oauth',
                updatedAt: null
            };
        }
    }
    return null;
}

async function disconnectGmailConnection(userId) {
    await db.run('DELETE FROM gmail_connections WHERE user_id = ?', [userId]);
}

async function exchangeGmailAuthCode({ code, userId, fallbackEmail = null, redirectUri }) {
    const existing = await getGmailConnection(userId);
    const clientId = existing?.clientId || (isGoogleOAuthConfigured() ? process.env.GOOGLE_CLIENT_ID.trim() : null);
    const clientSecret = existing?.clientSecret || (isGoogleOAuthConfigured() ? process.env.GOOGLE_CLIENT_SECRET.trim() : null);

    if (!clientId || !clientSecret) {
        throw new Error('GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured on the server.');
    }
    const oauth2Client = createOAuth2Client(clientId, clientSecret, redirectUri);
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    let gmailEmail = fallbackEmail;
    try {
        const gmail = google.gmail({ version: 'v1', auth: oauth2Client });
        const profile = await gmail.users.getProfile({ userId: 'me' });
        if (profile?.data?.emailAddress) {
            gmailEmail = profile.data.emailAddress;
        }
    } catch (_) {
        try {
            const oauth2 = google.oauth2({ version: 'v2', auth: oauth2Client });
            const info = await oauth2.userinfo.get();
            if (info?.data?.email) gmailEmail = info.data.email;
        } catch (_) {}
    }

    await upsertGmailConnection({
        userId,
        gmailEmail,
        accessToken: tokens.access_token || null,
        refreshToken: tokens.refresh_token || null,
        scope: tokens.scope || GMAIL_READONLY_SCOPE,
        tokenExpiry: tokens.expiry_date || null,
        connectionMode: 'oauth'
    });

    if (tokens.refresh_token) {
        try {
            await db.run('UPDATE users SET refresh_token = ? WHERE user_id = ?', [
                encryptSecret(tokens.refresh_token),
                userId
            ]);
        } catch (_) {}
    }

    return {
        gmailEmail,
        scope: tokens.scope || GMAIL_READONLY_SCOPE
    };
}

async function saveCustomGmailCredentials({ userId, gmailEmail, clientId, clientSecret, refreshToken, redirectUri }) {
    if (!clientId || !clientSecret || !refreshToken) {
        throw new Error('Client ID, Client Secret, and Refresh Token are required.');
    }
    const oauth2Client = createOAuth2Client(clientId.trim(), clientSecret.trim(), redirectUri);
    oauth2Client.setCredentials({ refresh_token: refreshToken.trim() });

    let verifiedEmail = gmailEmail ? gmailEmail.trim() : null;
    try {
        const gmail = google.gmail({ version: 'v1', auth: oauth2Client });
        const profile = await gmail.users.getProfile({ userId: 'me' });
        if (profile?.data?.emailAddress) {
            verifiedEmail = profile.data.emailAddress;
        }
    } catch (err) {
        throw new Error(`Gmail verification failed: ${err.message}`);
    }

    await upsertGmailConnection({
        userId,
        gmailEmail: verifiedEmail,
        refreshToken: refreshToken.trim(),
        scope: GMAIL_READONLY_SCOPE,
        clientId: clientId.trim(),
        clientSecret: clientSecret.trim(),
        connectionMode: 'credentials'
    });

    return { gmailEmail: verifiedEmail };
}

async function getGmailClient(userId, redirectUri) {
    const conn = await getGmailConnection(userId);
    if (!conn) return { gmail: null, connection: null };

    let clientId = conn.clientId || (isGoogleOAuthConfigured() ? process.env.GOOGLE_CLIENT_ID.trim() : null);
    let clientSecret = conn.clientSecret || (isGoogleOAuthConfigured() ? process.env.GOOGLE_CLIENT_SECRET.trim() : null);

    if (!clientId || !clientSecret) {
        return { gmail: null, connection: conn, error: 'Google OAuth client credentials are not configured on the server.' };
    }
    if (!conn.refreshToken && !conn.accessToken) {
        return { gmail: null, connection: conn, error: 'No Gmail OAuth tokens stored. Please reconnect Gmail.' };
    }

    const oauth2Client = createOAuth2Client(clientId, clientSecret, redirectUri);
    const creds = {};
    if (conn.accessToken) creds.access_token = conn.accessToken;
    if (conn.refreshToken) creds.refresh_token = conn.refreshToken;
    if (conn.tokenExpiry) creds.expiry_date = conn.tokenExpiry;
    oauth2Client.setCredentials(creds);

    oauth2Client.on('tokens', async (newTokens) => {
        try {
            await upsertGmailConnection({
                userId,
                accessToken: newTokens.access_token || null,
                refreshToken: newTokens.refresh_token || null,
                tokenExpiry: newTokens.expiry_date || null,
                scope: newTokens.scope || null
            });
        } catch (_) {}
    });

    const gmail = google.gmail({ version: 'v1', auth: oauth2Client });
    return { gmail, connection: conn };
}

function stripNullBytes(val) {
    if (typeof val !== 'string') return val;
    return val.replace(/\u0000/g, '');
}

function decodeBase64Url(str) {
    if (!str) return Buffer.alloc(0);
    const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
    return Buffer.from(normalized, 'base64');
}

function htmlToPlainText(html) {
    if (!html) return '';
    return stripNullBytes(String(html))
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<\s*(br|\/p|\/div|\/tr|\/li|\/h[1-6])\b[^>]*>/gi, '\n')
        .replace(/<\s*td\b[^>]*>/gi, '  ')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/[ \t]{2,}/g, ' ')
        .trim();
}

function extractPartsFromPayload(payload) {
    const plainChunks = [];
    const htmlChunks = [];
    const attachments = [];

    function walk(part) {
        if (!part) return;
        const mime = (part.mimeType || '').toLowerCase();
        const filename = (part.filename || '').trim();
        const body = part.body || {};

        if (filename) {
            const ext = path.extname(filename).toLowerCase();
            attachments.push({
                filename,
                extension: ext,
                mimeType: mime || 'application/octet-stream',
                attachmentId: body.attachmentId || null,
                inlineData: body.data || null,
                sizeBytes: Number(body.size || 0),
                isSupported: SUPPORTED_ATTACHMENT_EXTS.has(ext) || mime === 'application/pdf'
            });
        } else if (body.data) {
            const decoded = decodeBase64Url(body.data).toString('utf8');
            if (mime === 'text/plain') {
                plainChunks.push(decoded);
            } else if (mime === 'text/html') {
                htmlChunks.push(decoded);
            }
        }

        if (Array.isArray(part.parts)) {
            for (const child of part.parts) {
                walk(child);
            }
        }
    }

    walk(payload);
    const plainText = plainChunks.join('\n\n').trim();
    const htmlText = htmlToPlainText(htmlChunks.join('\n\n'));
    // Prefer HTML-extracted text when text/plain is missing or just a short stub ("View in browser")
    const bodyText = (htmlText && htmlText.length > plainText.length * 1.3)
        ? htmlText
        : (plainText || htmlText || '');
    return {
        bodyText,
        attachments
    };
}

function getHeaderValue(headers, name) {
    if (!Array.isArray(headers)) return '';
    const lower = name.toLowerCase();
    const match = headers.find(h => (h.name || '').toLowerCase() === lower);
    return match ? (match.value || '') : '';
}

async function extractTextFromBuffer(buffer, filename, mimetype, tenantId = 'default') {
    const result = await forwardFileToMlService(
        '/api/ml/document/extract-text',
        buffer,
        filename,
        mimetype,
        tenantId
    );
    if (result.ok && result.data && result.data.text) {
        return {
            ...result.data,
            text: stripNullBytes(result.data.text),
            chunks: Array.isArray(result.data.chunks)
                ? result.data.chunks.map(c => ({ ...c, text: stripNullBytes(c.text || '') }))
                : []
        };
    }

    const ext = path.extname(filename || '').toLowerCase();
    const isTextLike = SUPPORTED_ATTACHMENT_EXTS.has(ext) && ext !== '.pdf' && ext !== '.docx';
    if (isTextLike && !buffer.subarray(0, 4096).includes(0)) {
        let text = buffer.toString('utf8').replace(/^\uFEFF/, '').trim();
        if (ext === '.html' || ext === '.htm') {
            text = htmlToPlainText(text);
        }
        if (text) {
            return {
                success: true,
                filename: path.basename(filename || 'email_invoice.txt'),
                extension: ext || '.txt',
                size_bytes: buffer.length,
                page_count: 1,
                char_count: text.length,
                word_count: text.split(/\s+/).filter(Boolean).length,
                text,
                chunks: [{ chunk_id: 'page_1', page_number: 1, text }]
            };
        }
    }

    const detail = result.data?.detail || result.data?.error || result.error || 'Document text extraction failed';
    throw new Error(detail);
}

function normalizeDateToIso(rawDate) {
    if (!rawDate || typeof rawDate !== 'string') return null;
    const trimmed = rawDate.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

    const ymdSlash = trimmed.match(/^(\d{4})[/.](\d{1,2})[/.](\d{1,2})$/);
    if (ymdSlash) {
        return `${ymdSlash[1]}-${ymdSlash[2].padStart(2, '0')}-${ymdSlash[3].padStart(2, '0')}`;
    }

    const mdySlash = trimmed.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
    if (mdySlash) {
        const first = parseInt(mdySlash[1], 10);
        const second = parseInt(mdySlash[2], 10);
        const month = first > 12 ? second : first;
        const day = first > 12 ? first : second;
        return `${mdySlash[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }

    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
        const y = parsed.getFullYear();
        const m = String(parsed.getMonth() + 1).padStart(2, '0');
        const d = String(parsed.getDate()).padStart(2, '0');
        return `${y}-${m}-${d}`;
    }
    return null;
}

function parseCurrencyValue(rawAmount) {
    if (!rawAmount || typeof rawAmount !== 'string') return { amount: null, currency: 'USD' };
    let currency = 'USD';
    if (rawAmount.includes('₹') || /\b(?:INR|Rs\.?)\b/i.test(rawAmount)) currency = 'INR';
    else if (rawAmount.includes('€') || /\bEUR\b/i.test(rawAmount)) currency = 'EUR';
    else if (rawAmount.includes('£') || /\bGBP\b/i.test(rawAmount)) currency = 'GBP';
    else if (rawAmount.includes('¥')) currency = 'JPY';
    else if (/\bCAD\b/i.test(rawAmount)) currency = 'CAD';
    else if (/\bAUD\b/i.test(rawAmount)) currency = 'AUD';

    const numStr = rawAmount.replace(/[^0-9.]/g, '');
    const amount = numStr ? parseFloat(numStr) : null;
    return {
        amount: Number.isFinite(amount) ? amount : null,
        currency
    };
}

function parseStructuredInvoiceFields(text, entities = [], emailMeta = {}) {
    const byType = {};
    for (const ent of entities) {
        const t = (ent.entity_type || '').toUpperCase();
        if (!byType[t]) byType[t] = [];
        byType[t].push(ent.entity_value);
    }

    // Invoice / Receipt / Order Number
    let invoiceNumber = byType.INVOICE_NUMBER?.[0] || null;
    if (!invoiceNumber) {
        const invMatch = text.match(/\b(?:invoice|inv|receipt|order|transaction)(?:\s*(?:no|number|id|#))?[:\s#-]*([A-Z0-9][A-Z0-9\-_]{2,24})\b/i);
        if (invMatch) invoiceNumber = invMatch[1];
    }

    // Vendor Name (prefer explicit label, else Company NER unless it matches customer, else email From)
    let vendorName = null;
    const vendorMatch = text.match(/(?:vendor|paid to|merchant|prepared by|billed by|supplier)[:\s]+([^\n\r]+)/i);
    if (vendorMatch) {
        vendorName = vendorMatch[1].trim().slice(0, 100);
    } else if (byType.COMPANY?.length) {
        vendorName = byType.COMPANY[0];
    } else if (emailMeta.sender) {
        vendorName = emailMeta.sender.replace(/<[^>]+>/g, '').replace(/["']/g, '').trim() || emailMeta.sender;
    }

    // Customer Name
    let customerName = byType.CUSTOMER?.[0] || null;
    if (!customerName) {
        const custMatch = text.match(/(?:bill to|sold to|customer|client)[:\s]+([^\n\r]+)/i);
        if (custMatch) customerName = custMatch[1].trim().slice(0, 100);
    }

    // Total Amount: prefer line mentioning Total Amount / Total Due / Amount Paid / Order Total / Grand Total
    let totalAmount = null;
    let currency = 'USD';
    const totalLineMatch = text.match(/(?:total\s*amount\s*due|total\s*due|amount\s*due|amount\s*paid|total\s*paid|paid\s*amount|order\s*total|grand\s*total|total\s*amount|balance\s*due|total)[:\s]*((?:\$|€|£|¥|₹|USD|EUR|GBP|INR|Rs\.?)?\s*[\d,]+(?:\.\d{1,2})?(?:\s*(?:USD|EUR|GBP|CAD|AUD|INR))?)/i);
    if (totalLineMatch && totalLineMatch[1]) {
        const parsed = parseCurrencyValue(totalLineMatch[1]);
        if (parsed.amount !== null) {
            totalAmount = parsed.amount;
            currency = parsed.currency;
        }
    }
    if (totalAmount === null && byType.CURRENCY_AMOUNT?.length) {
        let maxParsed = { amount: null, currency: 'USD' };
        for (const raw of byType.CURRENCY_AMOUNT) {
            const p = parseCurrencyValue(raw);
            if (p.amount !== null && (maxParsed.amount === null || p.amount > maxParsed.amount)) {
                maxParsed = p;
            }
        }
        totalAmount = maxParsed.amount;
        currency = maxParsed.currency;
    }

    // Dates: explicitly check Invoice Date and Due Date labels first
    let invoiceDate = null;
    let dueDate = null;
    const invDateMatch = text.match(/(?:invoice\s*date|issue\s*date|payment\s*date|order\s*date|billed\s*on|date)[:\s]+([A-Za-z]+\s+\d{1,2},\s+\d{4}|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})/i);
    if (invDateMatch) invoiceDate = normalizeDateToIso(invDateMatch[1]);

    const dueDateMatch = text.match(/(?:due\s*date|payment\s*due|pay\s*by)[:\s]+([A-Za-z]+\s+\d{1,2},\s+\d{4}|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.]\d{4})/i);
    if (dueDateMatch) dueDate = normalizeDateToIso(dueDateMatch[1]);

    if (!invoiceDate && byType.DATE?.length) {
        invoiceDate = normalizeDateToIso(byType.DATE[0]);
    }
    if (!dueDate && byType.DATE?.length > 1) {
        dueDate = normalizeDateToIso(byType.DATE[1]);
    }

    // Tax ID
    const taxId = byType.TAX_IDENTIFIER?.[0] || null;

    return {
        invoice_number: invoiceNumber,
        vendor_name: vendorName,
        customer_name: customerName,
        total_amount: totalAmount,
        currency,
        invoice_date: invoiceDate,
        due_date: dueDate,
        tax_id: taxId
    };
}

function isInvoiceLikeText(text, subject = '', filename = '') {
    const combined = `${subject}\n${filename}\n${text}`.toLowerCase();
    return /\b(invoice|tax invoice|amount due|total due|amount paid|total paid|bill to|remit to|subtotal|payment terms|inv-\d+|receipt|payment confirmation|payment successful|order confirmation|billing statement|paid to|transaction id|utr|cgst|sgst|igst|gstin)\b/.test(combined) || /₹\s*[\d,]+/.test(combined);
}

const INVOICE_CATEGORY_RULES = [
    {
        category: 'Credit Card Bills',
        senderPatterns: [/hdfcbank|icicibank|sbicard|axisbank|americanexpress|amex|kotak|indusind|citibank|hsbc|standardchartered|rblbank|yesbank|onecard|cred\.club/i],
        textPatterns: [/\bcredit\s*card\b/i, /\bcard\s*statement\b/i, /\bminimum\s*amount\s*due\b/i, /\btotal\s*amount\s*due\b/i, /\bcredit\s*limit\b/i, /\bcard\s*ending\b/i, /\bstatement\s*date\b/i, /\breward\s*points\b/i]
    },
    {
        category: 'E-Commerce',
        senderPatterns: [/uspolo|uspoloassn|amazon|flipkart|myntra|ajio|nykaa|meesho|tatacliq|shopify|reliancedigital|croma|apple\.com|nike|adidas|puma|zara|hm\.com|decathlon/i],
        textPatterns: [/\border\s*confirmation\b/i, /\border\s*placed\b/i, /\bshipped\b/i, /\bdispatched\b/i, /\bdelivery\s*address\b/i, /\btracking\s*(?:id|number)\b/i, /\bitem\s*subtotal\b/i, /\bu\.?s\.?\s*polo\b/i, /\bapparel\b/i, /\bfootwear\b/i]
    },
    {
        category: 'Cloud & SaaS',
        senderPatterns: [/render\.com|microsoft|azure|amazonaws|aws|googlecloud|cloud\.google|cloudflare|github|vercel|openai|anthropic|heroku|digitalocean|netlify|mongodb|snowflake|datadog|atlassian|slack|zoom|figma|notion/i],
        textPatterns: [/\brender\b/i, /\bmicrosoft\b/i, /\bazure\b/i, /\baws\b/i, /\bcloud\s*object/i, /\bsubscription\b/i, /\bbilling\s*statement\b/i, /\bcompute\b/i, /\bhosting\b/i, /\bapi\s*usage\b/i, /\bworkspace\b/i, /\blicense\b/i]
    },
    {
        category: 'UPI & Payments',
        senderPatterns: [/phonepe|googlepay|paytm|razorpay|cashfree|stripe|paypal|bhim|cred/i],
        textPatterns: [/\bphonepe\b/i, /\bgoogle\s*pay\b/i, /\bpaytm\b/i, /\bupi\b/i, /\butr\b/i, /\bpaid\s*to\b/i, /\bpayment\s*successful\b/i, /\btransaction\s*id\b/i, /\bvpa\b/i]
    },
    {
        category: 'Utilities & Telecom',
        senderPatterns: [/airtel|jio|vodafone|myvi|bsnl|actcorp|bescom|tatapower|adanielectricity|mahadiscom|indane|bharatgas/i],
        textPatterns: [/\bbroadband\b/i, /\bpostpaid\b/i, /\bprepaid\b/i, /\brecharge\b/i, /\belectricity\b/i, /\bwater\s*bill\b/i, /\bgas\s*bill\b/i, /\binternet\s*bill\b/i, /\bmobile\s*bill\b/i, /\bfiber\b/i]
    },
    {
        category: 'Travel & Food',
        senderPatterns: [/uber|olacabs|rapido|swiggy|zomato|irctc|indigo|goindigo|airindia|makemytrip|goibibo|booking\.com|airbnb|agoda/i],
        textPatterns: [/\btrip\s*receipt\b/i, /\bflight\b/i, /\bboarding\b/i, /\bpnr\b/i, /\bhotel\b/i, /\bfood\s*order\b/i, /\bdelivery\s*fee\b/i, /\bride\b/i]
    }
];

function classifyInvoiceSubCategory({ text = '', emailSubject = '', sender = '', filename = '', vendorName = '' }) {
    const senderAndMeta = `${sender}\n${emailSubject}\n${filename}\n${vendorName}`;
    const fullText = `${senderAndMeta}\n${text}`;

    let bestCategory = 'Business & Tax Invoices';
    let bestScore = 0;

    for (const rule of INVOICE_CATEGORY_RULES) {
        let score = 0;
        for (const sp of rule.senderPatterns) {
            if (sp.test(senderAndMeta)) score += 5;
        }
        for (const tp of rule.textPatterns) {
            const matches = fullText.match(new RegExp(tp.source, 'gi'));
            if (matches) score += Math.min(matches.length, 3) * 2;
        }
        if (score > bestScore) {
            bestScore = score;
            bestCategory = rule.category;
        }
    }

    return bestScore >= 2 ? bestCategory : 'Business & Tax Invoices';
}

function buildCategoryBreakdown(invoices = []) {
    const groups = new Map();
    for (const inv of invoices) {
        const cat = inv.invoice_category || classifyInvoiceSubCategory({
            text: inv.extracted_text || '',
            emailSubject: inv.email_subject || '',
            sender: inv.sender || '',
            filename: inv.filename || '',
            vendorName: inv.vendor_name || ''
        });
        if (!groups.has(cat)) {
            groups.set(cat, {
                category: cat,
                count: 0,
                totalAmount: 0,
                currencies: new Set(),
                anomalyCount: 0
            });
        }
        const g = groups.get(cat);
        g.count += 1;
        if (inv.total_amount !== null && inv.total_amount !== undefined) {
            g.totalAmount += Number(inv.total_amount) || 0;
            g.currencies.add(inv.currency || 'USD');
        }
        if (inv.is_anomaly) g.anomalyCount += 1;
    }

    return Array.from(groups.values())
        .map(g => ({
            category: g.category,
            count: g.count,
            totalAmount: Number(g.totalAmount.toFixed(2)),
            currencies: Array.from(g.currencies),
            anomalyCount: g.anomalyCount
        }))
        .sort((a, b) => b.count - a.count || b.totalAmount - a.totalAmount);
}

async function upsertScannedInvoice(record) {
    const s = (v) => stripNullBytes(v);
    const existing = await db.get('SELECT id FROM gmail_scanned_invoices WHERE id = ?', [record.id]);
    if (existing) {
        await db.run(
            `UPDATE gmail_scanned_invoices
             SET user_id = ?, tenant_id = ?, gmail_message_id = ?, attachment_id = ?,
                 email_subject = ?, sender = ?, received_at = ?, source_type = ?,
                 filename = ?, mime_type = ?, size_bytes = ?, extracted_text = ?,
                 primary_category = ?, invoice_category = ?, classification_confidence = ?,
                 invoice_number = ?, vendor_name = ?, customer_name = ?,
                 total_amount = ?, currency = ?, invoice_date = ?, due_date = ?, tax_id = ?,
                 entities_json = ?, summary_text = ?,
                 is_anomaly = ?, anomaly_severity = ?, anomaly_score = ?,
                 anomaly_explanation = ?, indicators_json = ?, scanned_at = CURRENT_TIMESTAMP
             WHERE id = ?`,
            [
                s(record.user_id), s(record.tenant_id), s(record.gmail_message_id), s(record.attachment_id),
                s(record.email_subject), s(record.sender), s(record.received_at), s(record.source_type),
                s(record.filename), s(record.mime_type), record.size_bytes, s(record.extracted_text),
                s(record.primary_category), s(record.invoice_category), record.classification_confidence,
                s(record.invoice_number), s(record.vendor_name), s(record.customer_name),
                record.total_amount, s(record.currency), s(record.invoice_date), s(record.due_date), s(record.tax_id),
                s(record.entities_json), s(record.summary_text),
                record.is_anomaly ? 1 : 0, s(record.anomaly_severity), record.anomaly_score,
                s(record.anomaly_explanation), s(record.indicators_json),
                s(record.id)
            ]
        );
    } else {
        await db.run(
            `INSERT INTO gmail_scanned_invoices (
                id, user_id, tenant_id, gmail_message_id, attachment_id,
                email_subject, sender, received_at, source_type,
                filename, mime_type, size_bytes, extracted_text,
                primary_category, invoice_category, classification_confidence,
                invoice_number, vendor_name, customer_name,
                total_amount, currency, invoice_date, due_date, tax_id,
                entities_json, summary_text,
                is_anomaly, anomaly_severity, anomaly_score,
                anomaly_explanation, indicators_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
                s(record.id), s(record.user_id), s(record.tenant_id), s(record.gmail_message_id), s(record.attachment_id),
                s(record.email_subject), s(record.sender), s(record.received_at), s(record.source_type),
                s(record.filename), s(record.mime_type), record.size_bytes, s(record.extracted_text),
                s(record.primary_category), s(record.invoice_category), record.classification_confidence,
                s(record.invoice_number), s(record.vendor_name), s(record.customer_name),
                record.total_amount, s(record.currency), s(record.invoice_date), s(record.due_date), s(record.tax_id),
                s(record.entities_json), s(record.summary_text),
                record.is_anomaly ? 1 : 0, s(record.anomaly_severity), record.anomaly_score,
                s(record.anomaly_explanation), s(record.indicators_json)
            ]
        );
    }
}

async function processSingleCandidateWithMl(cand, { userId, tenantId, onlyInvoices }) {
    const text = stripNullBytes(cand.text || '').trim();
    if (!text) return { skipped: false, item: null };

    const docId = cand.id;
    const classifyRes = await forwardToMlService('/api/ml/document/classify', 'POST', {
        tenant_id: tenantId,
        document_id: docId,
        text,
        chunks: cand.chunks || [],
        multi_label: true
    }, tenantId);

    if (!classifyRes.ok) {
        throw new Error(classifyRes.error || classifyRes.data?.detail || 'Document ML classification service unavailable');
    }

    const primaryCat = classifyRes.data?.primary_category || 'Other';
    const multiCats = classifyRes.data?.multi_label_categories || [];
    const confScore = Number(classifyRes.data?.confidence_score || 0);
    const matchesInvoice =
        primaryCat === 'Invoices' ||
        multiCats.includes('Invoices') ||
        isInvoiceLikeText(text, cand.emailSubject, cand.filename);

    if (onlyInvoices && !matchesInvoice) {
        return { skipped: true, item: null };
    }

    const [nerRes, sumRes] = await Promise.all([
        forwardToMlService('/api/ml/document/extract-entities', 'POST', {
            tenant_id: tenantId,
            document_id: docId,
            text,
            chunks: cand.chunks || [],
            index_to_opensearch: false
        }, tenantId),
        forwardToMlService('/api/ml/document/summarize', 'POST', {
            tenant_id: tenantId,
            document_id: docId,
            text,
            chunks: cand.chunks || [],
            summary_type: 'executive',
            max_length_words: 90
        }, tenantId)
    ]);

    const entities = nerRes.ok ? (nerRes.data?.entities || []) : [];
    const summaryText = sumRes.ok ? (sumRes.data?.summary || '') : '';
    const fields = parseStructuredInvoiceFields(text, entities, {
        sender: cand.sender,
        subject: cand.emailSubject
    });
    const invoiceCategory = classifyInvoiceSubCategory({
        text,
        emailSubject: cand.emailSubject || '',
        sender: cand.sender || '',
        filename: cand.filename || '',
        vendorName: fields.vendor_name || ''
    });

    return {
        skipped: false,
        item: {
            id: docId,
            user_id: userId,
            tenant_id: tenantId,
            gmail_message_id: cand.gmailMessageId || docId,
            attachment_id: cand.attachmentId || null,
            email_subject: cand.emailSubject || cand.filename,
            sender: cand.sender || '',
            received_at: cand.receivedAt || '',
            source_type: cand.sourceType || 'document',
            filename: cand.filename,
            mime_type: cand.mimeType || 'application/octet-stream',
            size_bytes: cand.sizeBytes || Buffer.byteLength(text, 'utf8'),
            extracted_text: text,
            primary_category: primaryCat,
            invoice_category: invoiceCategory,
            classification_confidence: confScore,
            invoice_number: fields.invoice_number,
            vendor_name: fields.vendor_name,
            customer_name: fields.customer_name,
            total_amount: fields.total_amount,
            currency: fields.currency,
            invoice_date: fields.invoice_date,
            due_date: fields.due_date,
            tax_id: fields.tax_id,
            entities,
            entities_json: JSON.stringify(entities),
            summary_text: summaryText,
            is_anomaly: false,
            anomaly_severity: 'NORMAL',
            anomaly_score: 0,
            anomaly_explanation: '',
            indicators: [],
            indicators_json: '[]'
        }
    };
}

async function analyzeDocumentsWithMl(candidates, { userId = 'system', tenantId = 'default', onlyInvoices = false } = {}) {
    const processed = [];
    let skippedNonInvoices = 0;

    const ML_CONCURRENCY = 4;
    for (let i = 0; i < candidates.length; i += ML_CONCURRENCY) {
        const batch = candidates.slice(i, i + ML_CONCURRENCY);
        const results = await Promise.all(
            batch.map(cand => processSingleCandidateWithMl(cand, { userId, tenantId, onlyInvoices }))
        );
        for (const r of results) {
            if (r.skipped) skippedNonInvoices++;
            else if (r.item) processed.push(r.item);
        }
    }

    if (processed.length > 0) {
        const anomalyRecords = processed.map(inv => ({
            document_id: inv.id,
            invoice_number: inv.invoice_number,
            vendor_or_company: inv.vendor_name,
            customer_name: inv.customer_name,
            total_amount: inv.total_amount,
            currency: inv.currency || 'USD',
            invoice_date: inv.invoice_date,
            due_date: inv.due_date
        }));

        const anomRes = await forwardToMlService('/api/ml/document/anomalies', 'POST', {
            tenant_id: tenantId,
            records: anomalyRecords
        }, tenantId);

        if (anomRes.ok && Array.isArray(anomRes.data?.results)) {
            const byId = new Map(anomRes.data.results.map(r => [r.document_id, r]));
            for (const inv of processed) {
                const match = byId.get(inv.id);
                if (match) {
                    inv.is_anomaly = Boolean(match.is_anomaly);
                    inv.anomaly_severity = match.overall_severity || 'NORMAL';
                    inv.anomaly_score = Number(match.anomaly_score || 0);
                    inv.anomaly_explanation = match.explanation || '';
                    inv.indicators = match.indicators || [];
                    inv.indicators_json = JSON.stringify(inv.indicators);
                }
            }
        }
    }

    return {
        invoices: processed,
        skippedNonInvoices
    };
}

async function runDocumentMlPipeline(candidates, { userId, tenantId = 'default', onlyInvoices = true }) {
    const result = await analyzeDocumentsWithMl(candidates, { userId, tenantId, onlyInvoices });
    for (const inv of result.invoices) {
        await upsertScannedInvoice(inv);
    }
    return result;
}

function getDemoSampleEmails() {
    return [
        {
            gmailMessageId: 'demo-msg-inv-101',
            emailSubject: 'Invoice #INV-2026-101 from FastFiber Cloud Ltd',
            sender: 'billing@fastfiber.io',
            receivedAt: '2026-12-01T09:15:00.000Z',
            sourceType: 'attachment',
            filename: 'INV-2026-101_FastFiber.txt',
            mimeType: 'text/plain',
            text: `TAX INVOICE #INV-2026-101\nVendor: FastFiber Cloud Ltd\nBill To: CloudObjectIQ Enterprise\nInvoice Date: 2026-12-01\nDue Date: 2026-12-31\nSubtotal: $4,200.00\nTax ID: 82-4419201\nTotal Amount Due: $4,536.00\nPayment Terms: Net 30 days`
        },
        {
            gmailMessageId: 'demo-msg-inv-101-dup',
            emailSubject: 'FW: Reminder - Invoice #INV-2026-101 FastFiber Cloud Ltd',
            sender: 'accounts@fastfiber.io',
            receivedAt: '2026-12-03T11:20:00.000Z',
            sourceType: 'email_body',
            filename: 'email_body_inv_101_dup.txt',
            mimeType: 'text/plain',
            text: `INVOICE #INV-2026-101\nVendor: FastFiber Cloud Ltd\nBill To: CloudObjectIQ Enterprise\nInvoice Date: 2026-12-01\nDue Date: 2026-12-31\nTotal Amount Due: $4,536.00\nPlease remit payment within 30 days.`
        },
        {
            gmailMessageId: 'demo-msg-inv-102',
            emailSubject: 'CloudTech Analytics LLC - Monthly Invoice INV-2026-102',
            sender: 'finance@cloudtech.ai',
            receivedAt: '2026-12-05T14:40:00.000Z',
            sourceType: 'attachment',
            filename: 'CloudTech_INV-2026-102.txt',
            mimeType: 'text/plain',
            text: `INVOICE #INV-2026-102\nVendor: CloudTech Analytics LLC\nBill To: CloudObjectIQ Enterprise\nInvoice Date: 2026-12-15\nDue Date: 2026-12-01\nPrepared by: Sarah Jenkins\nEmail: finance@cloudtech.ai\nTax ID: 91-3309412\nTotal Amount Due: $6,800.00`
        },
        {
            gmailMessageId: 'demo-msg-inv-103',
            emailSubject: 'Invoice #INV-2026-103 - Apex Infrastructure Corp',
            sender: 'ar@apexinfra.com',
            receivedAt: '2026-12-08T16:05:00.000Z',
            sourceType: 'email_body',
            filename: 'email_body_inv_103.txt',
            mimeType: 'text/plain',
            text: `INVOICE #INV-2026-103\nVendor: Apex Infrastructure Corp\nBill To: CloudObjectIQ Enterprise\nInvoice Date: 2026-12-08\nDue Date: 2027-01-07\nSubtotal: $5,100.00\nTax ID: 45-9910283\nTotal Amount Due: $5,450.00`
        },
        {
            gmailMessageId: 'demo-msg-news-104',
            emailSubject: 'Weekly Kubernetes & Lakehouse Architecture Digest',
            sender: 'newsletter@cncf-digest.org',
            receivedAt: '2026-12-09T08:00:00.000Z',
            sourceType: 'email_body',
            filename: 'email_body_digest.txt',
            mimeType: 'text/plain',
            text: `KUBERNETES DEPLOYMENT ARCHITECTURE DIGEST\nLearn how DuckDB vectorized query execution and Apache Iceberg partition pruning reduce cloud storage scan costs in Kubernetes clusters.`
        }
    ];
}

async function scanGmailInvoices({
    userId,
    tenantId = 'default',
    query = DEFAULT_GMAIL_QUERY,
    maxResults = 25,
    onlyInvoices = true,
    useDemo = false,
    redirectUri
}) {
    const safeMax = Math.min(Math.max(parseInt(maxResults, 10) || 25, 1), 100);
    const searchQuery = (query || DEFAULT_GMAIL_QUERY).trim();

    if (useDemo) {
        const demoItems = getDemoSampleEmails().map(item => ({
            id: `gmail_${crypto.createHash('sha1').update(`${userId}:${item.gmailMessageId}:${item.filename}`).digest('hex').slice(0, 16)}`,
            ...item,
            attachmentId: null,
            sizeBytes: Buffer.byteLength(item.text, 'utf8'),
            chunks: [{ chunk_id: 'page_1', page_number: 1, text: item.text }]
        }));

        const { invoices, skippedNonInvoices } = await runDocumentMlPipeline(demoItems, {
            userId,
            tenantId,
            onlyInvoices
        });

        const totalBilledUsd = invoices.reduce((sum, i) => sum + (Number(i.total_amount) || 0), 0);
        const anomalousCount = invoices.filter(i => i.is_anomaly).length;
        const categoryBreakdown = buildCategoryBreakdown(invoices);

        return {
            success: true,
            mode: 'demo',
            gmailEmail: 'demo-inbox@cloudobjectiq.com',
            query: searchQuery,
            emailsScanned: demoItems.length,
            candidatesEvaluated: demoItems.length,
            invoicesDetected: invoices.length,
            skippedNonInvoices,
            anomalousCount,
            totalBilledUsd: Number(totalBilledUsd.toFixed(2)),
            categoryBreakdown,
            invoices
        };
    }

    const { gmail, connection, error } = await getGmailClient(userId, redirectUri);
    if (!gmail) {
        const err = new Error(error || 'Gmail is not connected. Please connect your Gmail account with read-only access.');
        err.statusCode = 400;
        throw err;
    }

    const listRes = await gmail.users.messages.list({
        userId: 'me',
        q: searchQuery,
        maxResults: safeMax
    });

    const messages = listRes.data?.messages || [];
    const hasMore = Boolean(listRes.data?.nextPageToken);
    const candidates = [];

    const FETCH_CONCURRENCY = 5;
    for (let i = 0; i < messages.length; i += FETCH_CONCURRENCY) {
        const msgSlice = messages.slice(i, i + FETCH_CONCURRENCY);
        const msgResponses = await Promise.all(
            msgSlice.map(msgMeta =>
                gmail.users.messages.get({
                    userId: 'me',
                    id: msgMeta.id,
                    format: 'full'
                }).catch(() => null)
            )
        );

        for (let j = 0; j < msgSlice.length; j++) {
            const msgMeta = msgSlice[j];
            const msgRes = msgResponses[j];
            if (!msgRes) continue;

            const msg = msgRes.data || {};
            const headers = msg.payload?.headers || [];
            const subject = getHeaderValue(headers, 'Subject') || '(No Subject)';
            const sender = getHeaderValue(headers, 'From') || 'Unknown Sender';
            const dateHeader = getHeaderValue(headers, 'Date');
            const receivedAt = dateHeader
                ? (normalizeDateToIso(dateHeader) || new Date(Number(msg.internalDate || Date.now())).toISOString())
                : new Date(Number(msg.internalDate || Date.now())).toISOString();

            const { bodyText: rawBodyText, attachments } = extractPartsFromPayload(msg.payload);
            const bodyText = rawBodyText || stripNullBytes(msg.snippet || '');
            const supportedAttachments = attachments.filter(a => a.isSupported);
            let extractedAnyAttachment = false;

            for (const att of supportedAttachments) {
                if (att.sizeBytes && att.sizeBytes > 10 * 1024 * 1024) {
                    console.warn(`[Gmail Scanner] Skipping oversized attachment ${att.filename} (${att.sizeBytes} bytes)`);
                    continue;
                }
                let buf = null;
                try {
                    if (att.inlineData) {
                        buf = decodeBase64Url(att.inlineData);
                    } else if (att.attachmentId) {
                        const attRes = await gmail.users.messages.attachments.get({
                            userId: 'me',
                            messageId: msgMeta.id,
                            id: att.attachmentId
                        });
                        buf = decodeBase64Url(attRes.data?.data || '');
                    }
                    if (!buf || buf.length === 0) continue;

                    const bufSize = buf.length;
                    const extracted = await extractTextFromBuffer(buf, att.filename, att.mimeType, tenantId);
                    buf = null;
                    if (global.gc) { try { global.gc(); } catch (_) {} }
                    if (extracted && extracted.text) {
                        extractedAnyAttachment = true;
                        candidates.push({
                            id: `gmail_${crypto.createHash('sha1').update(`${userId}:${msgMeta.id}:${att.filename}`).digest('hex').slice(0, 16)}`,
                            gmailMessageId: msgMeta.id,
                            attachmentId: att.attachmentId,
                            emailSubject: subject,
                            sender,
                            receivedAt,
                            sourceType: 'attachment',
                            filename: att.filename,
                            mimeType: att.mimeType,
                            sizeBytes: bufSize,
                            text: extracted.text,
                            chunks: extracted.chunks || []
                        });
                    }
                } catch (attErr) {
                    buf = null;
                    console.warn(`[Gmail Scanner] Skipping attachment ${att.filename} on ${msgMeta.id}: ${attErr.message}`);
                }
            }

            if (!extractedAnyAttachment && bodyText && bodyText.length >= 15) {
                const fullBody = `Subject: ${subject}\nFrom: ${sender}\nDate: ${receivedAt}\n\n${bodyText}`;
                candidates.push({
                    id: `gmail_${crypto.createHash('sha1').update(`${userId}:${msgMeta.id}:body`).digest('hex').slice(0, 16)}`,
                    gmailMessageId: msgMeta.id,
                    attachmentId: null,
                    emailSubject: subject,
                    sender,
                    receivedAt,
                    sourceType: 'email_body',
                    filename: `${subject.slice(0, 48).replace(/[^a-zA-Z0-9._-]+/g, '_') || msgMeta.id}.txt`,
                    mimeType: 'text/plain',
                    sizeBytes: Buffer.byteLength(fullBody, 'utf8'),
                    text: fullBody,
                    chunks: [{ chunk_id: 'page_1', page_number: 1, text: fullBody }]
                });
            }
        }
    }

    const { invoices, skippedNonInvoices } = await runDocumentMlPipeline(candidates, {
        userId,
        tenantId,
        onlyInvoices
    });

    const totalBilledUsd = invoices.reduce((sum, i) => sum + (Number(i.total_amount) || 0), 0);
    const anomalousCount = invoices.filter(i => i.is_anomaly).length;
    const categoryBreakdown = buildCategoryBreakdown(invoices);

    return {
        success: true,
        mode: 'live',
        gmailEmail: connection.gmailEmail || 'Connected Gmail',
        query: searchQuery,
        emailsScanned: messages.length,
        hasMore,
        candidatesEvaluated: candidates.length,
        invoicesDetected: invoices.length,
        skippedNonInvoices,
        anomalousCount,
        totalBilledUsd: Number(totalBilledUsd.toFixed(2)),
        categoryBreakdown,
        invoices
    };
}

function hydrateInvoiceRow(row) {
    if (!row) return null;
    let entities = [];
    let indicators = [];
    try { entities = row.entities_json ? JSON.parse(row.entities_json) : []; } catch (_) {}
    try { indicators = row.indicators_json ? JSON.parse(row.indicators_json) : []; } catch (_) {}
    const invoiceCategory = row.invoice_category || classifyInvoiceSubCategory({
        text: row.extracted_text || '',
        emailSubject: row.email_subject || '',
        sender: row.sender || '',
        filename: row.filename || '',
        vendorName: row.vendor_name || ''
    });
    return {
        ...row,
        invoice_category: invoiceCategory,
        is_anomaly: Boolean(Number(row.is_anomaly)),
        total_amount: row.total_amount !== null && row.total_amount !== undefined ? Number(row.total_amount) : null,
        classification_confidence: Number(row.classification_confidence || 0),
        anomaly_score: Number(row.anomaly_score || 0),
        entities,
        indicators
    };
}

async function listScannedInvoices(userId, limit = 100) {
    const rows = await db.all(
        `SELECT * FROM gmail_scanned_invoices WHERE user_id = ? ORDER BY scanned_at DESC LIMIT ?`,
        [userId, limit]
    );
    return rows.map(hydrateInvoiceRow);
}

async function clearScannedInvoices(userId) {
    await db.run('DELETE FROM gmail_scanned_invoices WHERE user_id = ?', [userId]);
}

module.exports = {
    GMAIL_READONLY_SCOPE,
    GOOGLE_AUTH_SCOPES,
    DEFAULT_GMAIL_QUERY,
    isGoogleOAuthConfigured,
    resolveOAuthRedirectUri,
    buildGmailOAuthState,
    parseGmailOAuthState,
    buildGmailConnectUrl,
    upsertGmailConnection,
    getGmailConnection,
    disconnectGmailConnection,
    exchangeGmailAuthCode,
    saveCustomGmailCredentials,
    extractPartsFromPayload,
    htmlToPlainText,
    stripNullBytes,
    extractTextFromBuffer,
    analyzeDocumentsWithMl,
    parseStructuredInvoiceFields,
    classifyInvoiceSubCategory,
    buildCategoryBreakdown,
    scanGmailInvoices,
    listScannedInvoices,
    clearScannedInvoices
};
