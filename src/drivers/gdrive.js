// Google Drive Storage Driver — Supports Google Drive v3 via googleapis
const { google } = require('googleapis');
const fs = require('fs');
const path = require('path');
const { Readable, PassThrough } = require('stream');
const gmailScanner = require('../services/gmail_invoice_scanner');
const { decryptSecret } = require('../utils/crypto');

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';
const PLACEHOLDER_CREDS = new Set([
    '',
    'demo-service-account',
    'demo-service-account@google-drive-lake.iam.gserviceaccount.com',
    'demo-private-key',
    'dummy_id',
    'dummy_secret'
]);

// Ensure local cache directory exists
const CACHE_DIR = path.resolve('./data/cache/gdrive');
if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
}

// Sample fallback files for offline/demo reliability
const SAMPLE_GDRIVE_FILES = [
    {
        id: 'gdrive-file-001',
        name: 'quarterly_sales_2026.parquet',
        mimeType: 'application/octet-stream',
        size: 24576,
        lastModified: '2026-03-18T10:30:00.000Z',
        webViewLink: 'https://drive.google.com/file/d/sample-sales-2026/view'
    },
    {
        id: 'gdrive-file-002',
        name: 'customer_churn_analysis.csv',
        mimeType: 'text/csv',
        size: 18432,
        lastModified: '2026-03-17T14:15:00.000Z',
        webViewLink: 'https://drive.google.com/file/d/sample-churn-csv/view'
    },
    {
        id: 'gdrive-file-003',
        name: 'cloud_telemetry.json',
        mimeType: 'application/json',
        size: 8192,
        lastModified: '2026-03-16T09:00:00.000Z',
        webViewLink: 'https://drive.google.com/file/d/sample-telemetry-json/view'
    },
    {
        id: 'gdrive-file-004',
        name: 'executive_briefing.pdf',
        mimeType: 'application/pdf',
        size: 45056,
        lastModified: '2026-03-15T16:45:00.000Z',
        webViewLink: 'https://drive.google.com/file/d/sample-briefing-pdf/view'
    },
    {
        id: 'gdrive-file-005',
        name: 'ecommerce_orders.iceberg',
        mimeType: 'application/octet-stream',
        size: 52428,
        format: 'iceberg',
        isIceberg: true,
        lastModified: '2026-03-29T10:00:00.000Z',
        webViewLink: 'https://drive.google.com/file/d/sample-iceberg-table/view'
    }
];

// Initialize sample data on disk so DuckDB and file downloads work out-of-the-box
function initSampleFilesOnDisk() {
    try {
        const sampleCsvPath = path.join(CACHE_DIR, 'customer_churn_analysis.csv');
        if (!fs.existsSync(sampleCsvPath)) {
            const csvContent = `customer_id,customer_name,region,account_tier,monthly_charges,total_charges,churn_risk,status
1001,Acme Corporation,US-East,Enterprise,4500.00,54000.00,0.12,Active
1002,Global Logistics Ltd,EU-West,Enterprise,3200.50,38406.00,0.05,Active
1003,Apex Analytics,US-West,Growth,1250.00,7500.00,0.48,At Risk
1004,Nova Health Solutions,US-East,Enterprise,5800.00,69600.00,0.08,Active
1005,Skyline Retailers,APAC,Standard,650.00,3900.00,0.65,At Risk
1006,Quantum Fintech,EU-Central,Enterprise,4100.00,49200.00,0.15,Active
1007,Pinnacle Systems,US-Central,Growth,1800.00,14400.00,0.22,Active
1008,Horizon Media,US-West,Standard,890.00,4450.00,0.35,Active`;
            fs.writeFileSync(sampleCsvPath, csvContent, 'utf8');
        }

        const sampleJsonPath = path.join(CACHE_DIR, 'cloud_telemetry.json');
        if (!fs.existsSync(sampleJsonPath)) {
            const jsonContent = JSON.stringify([
                { timestamp: "2026-03-18T00:00:00Z", service: "api-gateway", cpu_usage: 42.5, memory_mb: 2048, requests_per_sec: 1420, error_rate: 0.001 },
                { timestamp: "2026-03-18T01:00:00Z", service: "auth-service", cpu_usage: 28.1, memory_mb: 1024, requests_per_sec: 890, error_rate: 0.000 },
                { timestamp: "2026-03-18T02:00:00Z", service: "query-engine", cpu_usage: 65.4, memory_mb: 8192, requests_per_sec: 530, error_rate: 0.002 },
                { timestamp: "2026-03-18T03:00:00Z", service: "storage-driver", cpu_usage: 34.8, memory_mb: 4096, requests_per_sec: 1100, error_rate: 0.000 }
            ], null, 2);
            fs.writeFileSync(sampleJsonPath, jsonContent, 'utf8');
        }

        // Create genuine Parquet file using DuckDB
        const sampleParquetPath = path.join(CACHE_DIR, 'quarterly_sales_2026.parquet');
        if (!fs.existsSync(sampleParquetPath) || fs.statSync(sampleParquetPath).size === 0) {
            try {
                const duckdb = require('duckdb');
                const memDb = new duckdb.Database(':memory:');
                const memConn = memDb.connect();
                const normPath = sampleParquetPath.replace(/\\/g, '/');
                memConn.run(`
                    COPY (
                        SELECT 101 AS order_id, '2026-01-15' AS order_date, 'Enterprise Cloud Suite' AS product, 'TechCorp' AS client, 25000.00 AS revenue, 'North America' AS region, 'Closed-Won' AS deal_stage
                        UNION ALL SELECT 102, '2026-01-22', 'Data Lakehouse Platform', 'FinGlobal', 48000.00, 'Europe', 'Closed-Won'
                        UNION ALL SELECT 103, '2026-02-05', 'AI Vector Search Hub', 'HealthCare Plus', 32000.00, 'North America', 'Closed-Won'
                        UNION ALL SELECT 104, '2026-02-18', 'Realtime Stream Ingest', 'Retail Giant', 19500.00, 'Asia-Pacific', 'Closed-Won'
                        UNION ALL SELECT 105, '2026-03-02', 'Governance & Compliance Suite', 'Security Shield', 28500.00, 'Europe', 'Closed-Won'
                    ) TO '${normPath}' (FORMAT PARQUET)
                `, (err) => {
                    if (err) console.warn('[GDrive] Parquet generation notice:', err.message);
                });
            } catch (parquetErr) {
                console.warn('[GDrive Driver] Could not generate parquet file:', parquetErr.message);
            }
        }

        const samplePdfPath = path.join(CACHE_DIR, 'executive_briefing.pdf');
        if (!fs.existsSync(samplePdfPath)) {
            fs.writeFileSync(samplePdfPath, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Resources<<>>>>endobj\nxref\n0 4\n0000000000 65535 f\n0000000009 00000 n\n0000000052 00000 n\n0000000101 00000 n\ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n178\n%%EOF');
        }
    } catch (e) {
        console.warn('[GDrive Driver] Sample file disk initialization notice:', e.message);
    }
}
initSampleFilesOnDisk();

/**
 * Formats Google Drive API errors into clear, actionable messages.
 */
function formatDriveError(err) {
    const msg = (err && err.message) ? err.message : String(err || 'Google Drive API error');
    const code = err && (err.code || err.status || err.response?.status);
    if (/has not been used in project|it is disabled|accessNotConfigured/i.test(msg)) {
        return new Error(
            'Google Drive API is not enabled in your Google Cloud project. Enable "Google Drive API" in Google Cloud Console (APIs & Services → Library) and retry.'
        );
    }
    if (code === 401 || /invalid_grant|invalid credentials|unauthorized/i.test(msg)) {
        return new Error('Google Drive OAuth token expired or revoked. Please click "Connect Google Drive" to re-authorize.');
    }
    if (code === 403 && /insufficient|permission|scope/i.test(msg)) {
        return new Error('Google Drive permission (drive scope) was not granted. Click "Connect Google Drive" and allow Google Drive file access.');
    }
    return new Error(`Google Drive error: ${msg}`);
}

/**
 * Builds an authenticated Google Drive v3 client from either:
 *  1. Explicit Service Account JSON on target
 *  2. Explicit OAuth2 credentials on target (access_key = clientId, secret_key = clientSecret:refreshToken)
 *  3. Logged-in user's Google OAuth tokens (shared from gmail_connections / users)
 */
async function getDriveClient(target = {}, options = {}) {
    const accessKey = decryptSecret(target?.access_key || '').trim();
    const secretKey = decryptSecret(target?.secret_key || '').trim();
    const redirectUri = options.redirectUri || gmailScanner.resolveOAuthRedirectUri();

    // 1. Check if secretKey or accessKey is a raw Service Account JSON
    let saJson = null;
    if (secretKey.startsWith('{') && secretKey.endsWith('}')) {
        try { saJson = JSON.parse(secretKey); } catch (e) {}
    } else if (accessKey.startsWith('{') && accessKey.endsWith('}')) {
        try { saJson = JSON.parse(accessKey); } catch (e) {}
    }

    if (saJson && saJson.client_email && saJson.private_key) {
        const auth = new google.auth.JWT(
            saJson.client_email,
            null,
            saJson.private_key,
            [DRIVE_SCOPE]
        );
        return { drive: google.drive({ version: 'v3', auth }), authMode: 'service_account' };
    }

    // 2. Check if target has explicit non-placeholder OAuth2 credentials
    if (!PLACEHOLDER_CREDS.has(accessKey) && !PLACEHOLDER_CREDS.has(secretKey) && secretKey.includes(':')) {
        const parts = secretKey.split(':');
        const clientSecret = parts[0];
        const refreshToken = parts.slice(1).join(':');

        if (clientSecret && refreshToken) {
            const oauth2Client = new google.auth.OAuth2(accessKey, clientSecret, redirectUri);
            oauth2Client.setCredentials({ refresh_token: refreshToken });
            return { drive: google.drive({ version: 'v3', auth: oauth2Client }), authMode: 'target_oauth' };
        }
    }

    // 3. Use logged-in user's Google OAuth tokens (from Connect Google / Gmail OAuth)
    if (options.userId) {
        const conn = await gmailScanner.getGmailConnection(options.userId);
        const clientId = conn?.clientId || (gmailScanner.isGoogleOAuthConfigured() ? process.env.GOOGLE_CLIENT_ID.trim() : null);
        const clientSecret = conn?.clientSecret || (gmailScanner.isGoogleOAuthConfigured() ? process.env.GOOGLE_CLIENT_SECRET.trim() : null);

        if (conn && clientId && clientSecret && (conn.refreshToken || conn.accessToken)) {
            const oauth2Client = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
            const creds = {};
            if (conn.accessToken) creds.access_token = conn.accessToken;
            if (conn.refreshToken) creds.refresh_token = conn.refreshToken;
            if (conn.tokenExpiry) creds.expiry_date = conn.tokenExpiry;
            oauth2Client.setCredentials(creds);

            oauth2Client.on('tokens', async (newTokens) => {
                try {
                    await gmailScanner.upsertGmailConnection({
                        userId: options.userId,
                        accessToken: newTokens.access_token || null,
                        refreshToken: newTokens.refresh_token || null,
                        tokenExpiry: newTokens.expiry_date || null,
                        scope: newTokens.scope || null
                    });
                } catch (_) {}
            });

            return {
                drive: google.drive({ version: 'v3', auth: oauth2Client }),
                authMode: 'user_oauth',
                connection: conn
            };
        }
    }

    // 4. Demo / unconfigured fallback
    return { drive: null, authMode: 'demo' };
}

async function getDriveStatusForUser(userId, redirectUri) {
    const oauthConfigured = gmailScanner.isGoogleOAuthConfigured();
    const resolvedRedirect = redirectUri || gmailScanner.resolveOAuthRedirectUri();
    const conn = userId ? await gmailScanner.getGmailConnection(userId) : null;
    const connected = Boolean(conn && (conn.refreshToken || conn.accessToken));
    const hasDriveScope = Boolean(conn?.scope && (conn.scope.includes('auth/drive') || conn.scope.includes('drive.readonly')));

    if (!connected) {
        return {
            oauthConfigured,
            connected: false,
            hasDriveScope: false,
            driveApiEnabled: null,
            userEmail: null,
            storageQuota: null,
            redirectUri: resolvedRedirect
        };
    }

    try {
        const { drive } = await getDriveClient({}, { userId, redirectUri: resolvedRedirect });
        if (!drive) {
            return {
                oauthConfigured,
                connected: false,
                hasDriveScope,
                driveApiEnabled: null,
                userEmail: conn?.gmailEmail || null,
                storageQuota: null,
                redirectUri: resolvedRedirect
            };
        }
        const aboutRes = await drive.about.get({ fields: 'user, storageQuota' });
        return {
            oauthConfigured,
            connected: true,
            hasDriveScope: true,
            driveApiEnabled: true,
            userEmail: aboutRes.data.user?.emailAddress || conn?.gmailEmail || null,
            storageQuota: aboutRes.data.storageQuota || null,
            redirectUri: resolvedRedirect
        };
    } catch (err) {
        const formatted = formatDriveError(err);
        return {
            oauthConfigured,
            connected: true,
            hasDriveScope: !/permission|scope/i.test(formatted.message),
            driveApiEnabled: !/not enabled/i.test(formatted.message),
            userEmail: conn?.gmailEmail || null,
            storageQuota: null,
            redirectUri: resolvedRedirect,
            error: formatted.message
        };
    }
}

/**
 * List files in Google Drive
 */
async function listFiles(target = {}, options = {}) {
    const { drive } = await getDriveClient(target, options);
    const folderId = (options.folderId !== undefined ? options.folderId : (target?.bucket || 'root')).trim() || 'root';

    if (!drive) {
        if (options.requireLive) {
            throw new Error('Google Drive is not connected. Please connect your Google account to access Drive files.');
        }
        console.log(`ℹ️ [GDrive] Using local/cached Google Drive catalog for target: ${target?.target_name || 'Google Drive'}`);
        const cachedFiles = fs.existsSync(CACHE_DIR) ? fs.readdirSync(CACHE_DIR) : [];
        const results = [...SAMPLE_GDRIVE_FILES];

        for (const f of cachedFiles) {
            if (!results.some(r => r.name === f)) {
                const stat = fs.statSync(path.join(CACHE_DIR, f));
                results.push({
                    id: `gdrive-cached-${f}`,
                    name: f,
                    size: stat.size,
                    lastModified: stat.mtime.toISOString(),
                    webViewLink: `https://drive.google.com/file/view`
                });
            }
        }
        return results;
    }

    try {
        const clauses = ['trashed = false'];
        if (folderId && folderId.toLowerCase() !== 'root' && folderId.toLowerCase() !== 'all') {
            const safeFolder = folderId.replace(/'/g, "\\'");
            clauses.push(`'${safeFolder}' in parents`);
        }

        if (options.q && String(options.q).trim()) {
            const safeSearch = String(options.q).trim().replace(/'/g, "\\'");
            clauses.push(`name contains '${safeSearch}'`);
        }

        const mimeFilter = (options.mimeFilter || 'all').toLowerCase();
        if (mimeFilter === 'folders') {
            clauses.push(`mimeType = 'application/vnd.google-apps.folder'`);
        } else if (mimeFilter === 'pdfs') {
            clauses.push(`mimeType = 'application/pdf'`);
        } else if (mimeFilter === 'documents') {
            clauses.push(`(mimeType = 'application/pdf' or mimeType = 'application/vnd.google-apps.document' or mimeType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' or mimeType = 'text/plain')`);
        } else if (mimeFilter === 'spreadsheets') {
            clauses.push(`(mimeType = 'application/vnd.google-apps.spreadsheet' or mimeType = 'text/csv' or mimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')`);
        } else if (options.excludeFolders) {
            clauses.push(`mimeType != 'application/vnd.google-apps.folder'`);
        }

        const pageSize = Math.min(Math.max(parseInt(options.pageSize, 10) || 100, 1), 1000);
        const res = await drive.files.list({
            q: clauses.join(' and '),
            fields: 'files(id, name, mimeType, size, modifiedTime, webViewLink, iconLink, parents)',
            orderBy: 'folder,modifiedTime desc',
            pageSize,
            supportsAllDrives: true,
            includeItemsFromAllDrives: true
        });

        const files = (res.data.files || []).map(f => ({
            id: f.id,
            name: f.name,
            size: f.size ? parseInt(f.size, 10) : (f.mimeType?.startsWith('application/vnd.google-apps.') ? 10240 : 0),
            lastModified: f.modifiedTime || new Date().toISOString(),
            mimeType: f.mimeType,
            isFolder: f.mimeType === 'application/vnd.google-apps.folder',
            isGoogleWorkspace: Boolean(f.mimeType && f.mimeType.startsWith('application/vnd.google-apps.')),
            webViewLink: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`,
            parents: f.parents || []
        }));

        return files;
    } catch (err) {
        throw formatDriveError(err);
    }
}

/**
 * Upload a file to Google Drive
 */
async function uploadFile(target = {}, filename, buffer, mimetype, options = {}) {
    const { drive } = await getDriveClient(target, options);
    const folderId = (options.folderId || target?.bucket || '').trim();

    // Cache locally
    const localFilePath = path.join(CACHE_DIR, path.basename(filename));
    fs.writeFileSync(localFilePath, buffer);

    if (!drive) {
        if (options.requireLive) {
            throw new Error('Google Drive is not connected. Please connect your Google account to upload files.');
        }
        console.log(`ℹ️ [GDrive] Uploaded ${filename} (${buffer.length} bytes) to local Google Drive cache`);
        return { bucket: target?.bucket || 'root', key: filename, size: buffer.length };
    }

    const readable = new Readable();
    readable._read = () => {};
    readable.push(buffer);
    readable.push(null);

    const fileMetadata = {
        name: path.basename(filename),
        ...(folderId && folderId.toLowerCase() !== 'root' && folderId.toLowerCase() !== 'all' ? { parents: [folderId] } : {})
    };

    const media = {
        mimeType: mimetype || 'application/octet-stream',
        body: readable
    };

    try {
        const res = await drive.files.create({
            requestBody: fileMetadata,
            media: media,
            fields: 'id, name, size, webViewLink',
            supportsAllDrives: true
        });

        return {
            bucket: target?.bucket || 'root',
            key: res.data.name || filename,
            id: res.data.id,
            size: res.data.size ? parseInt(res.data.size, 10) : buffer.length,
            webViewLink: res.data.webViewLink
        };
    } catch (err) {
        throw formatDriveError(err);
    }
}

/**
 * Stream upload to Google Drive
 */
async function uploadStream(target = {}, filename, stream, mimetype, options = {}) {
    const { drive } = await getDriveClient(target, options);
    const folderId = (options.folderId || target?.bucket || '').trim();

    // Stream to local cache simultaneously
    const localFilePath = path.join(CACHE_DIR, path.basename(filename));
    const fileWriteStream = fs.createWriteStream(localFilePath);

    const passThrough = new PassThrough();
    stream.pipe(fileWriteStream);
    stream.pipe(passThrough);

    if (!drive) {
        await new Promise((res, rej) => {
            fileWriteStream.on('finish', res);
            fileWriteStream.on('error', rej);
        });
        return { bucket: target?.bucket || 'root', key: filename };
    }

    const fileMetadata = {
        name: path.basename(filename),
        ...(folderId && folderId.toLowerCase() !== 'root' && folderId.toLowerCase() !== 'all' ? { parents: [folderId] } : {})
    };

    const media = {
        mimeType: mimetype || 'application/octet-stream',
        body: passThrough
    };

    try {
        const res = await drive.files.create({
            requestBody: fileMetadata,
            media: media,
            fields: 'id, name',
            supportsAllDrives: true
        });

        return { bucket: target?.bucket || 'root', key: filename, id: res.data.id };
    } catch (err) {
        throw formatDriveError(err);
    }
}

function getWorkspaceExportSpec(mimeType, originalName, preferText = false) {
    const base = originalName || 'google_file';
    if (mimeType === 'application/vnd.google-apps.document') {
        if (preferText) {
            return { exportMime: 'text/plain', filename: base.endsWith('.txt') ? base : `${base}.txt` };
        }
        return { exportMime: 'application/pdf', filename: base.endsWith('.pdf') ? base : `${base}.pdf` };
    }
    if (mimeType === 'application/vnd.google-apps.spreadsheet') {
        return { exportMime: 'text/csv', filename: base.endsWith('.csv') ? base : `${base}.csv` };
    }
    if (mimeType === 'application/vnd.google-apps.presentation') {
        if (preferText) {
            return { exportMime: 'text/plain', filename: base.endsWith('.txt') ? base : `${base}.txt` };
        }
        return { exportMime: 'application/pdf', filename: base.endsWith('.pdf') ? base : `${base}.pdf` };
    }
    return null;
}

async function resolveDriveFileMetadata(drive, target, filename, options = {}) {
    if (options.fileId) {
        const meta = await drive.files.get({
            fileId: options.fileId,
            fields: 'id, name, mimeType, size, webViewLink',
            supportsAllDrives: true
        });
        return meta.data;
    }

    const baseName = path.basename(filename || '');
    const safeName = baseName.replace(/'/g, "\\'");
    const folderId = (options.folderId || target?.bucket || '').trim() || 'root';
    let query = `name = '${safeName}' and trashed = false`;
    if (folderId && folderId.toLowerCase() !== 'root' && folderId.toLowerCase() !== 'all') {
        query += ` and '${folderId.replace(/'/g, "\\'")}' in parents`;
    }

    const listRes = await drive.files.list({
        q: query,
        fields: 'files(id, name, mimeType, size, webViewLink)',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true
    });
    if (listRes.data.files?.[0]) {
        return listRes.data.files[0];
    }

    // Fallback: if querying an exported Google Workspace filename (e.g. Sheet.csv / Doc.pdf), match base name
    const stripped = baseName.replace(/\.(csv|pdf|txt)$/i, '');
    if (stripped && stripped !== baseName) {
        const safeStripped = stripped.replace(/'/g, "\\'");
        let altQuery = `name = '${safeStripped}' and trashed = false`;
        if (folderId && folderId.toLowerCase() !== 'root' && folderId.toLowerCase() !== 'all') {
            altQuery += ` and '${folderId.replace(/'/g, "\\'")}' in parents`;
        }
        const altRes = await drive.files.list({
            q: altQuery,
            fields: 'files(id, name, mimeType, size, webViewLink)',
            supportsAllDrives: true,
            includeItemsFromAllDrives: true
        });
        if (altRes.data.files?.[0]) {
            return altRes.data.files[0];
        }
    }

    return null;
}

/**
 * Download a Google Drive file into an in-memory Buffer
 */
async function downloadFileBuffer(target = {}, filename = '', options = {}) {
    const { drive } = await getDriveClient(target, options);
    if (!drive) {
        if (options.requireLive) {
            throw new Error('Google Drive is not connected. Please connect your Google account first.');
        }
        initSampleFilesOnDisk();
        const baseName = path.basename(filename || '');
        const localCached = path.join(CACHE_DIR, baseName);
        if (fs.existsSync(localCached)) {
            return {
                buffer: fs.readFileSync(localCached),
                filename: baseName,
                mimeType: 'application/octet-stream',
                fileId: options.fileId || null
            };
        }
        throw new Error(`File ${filename} not found in Google Drive cache or cloud.`);
    }

    try {
        const file = await resolveDriveFileMetadata(drive, target, filename, options);
        if (!file) {
            throw new Error(`File '${filename || options.fileId}' not found in Google Drive.`);
        }

        const exportSpec = getWorkspaceExportSpec(file.mimeType, file.name, Boolean(options.preferText));
        let res;
        let outFilename = file.name;
        let outMime = file.mimeType || 'application/octet-stream';

        if (exportSpec) {
            res = await drive.files.export(
                { fileId: file.id, mimeType: exportSpec.exportMime },
                { responseType: 'arraybuffer' }
            );
            outFilename = exportSpec.filename;
            outMime = exportSpec.exportMime;
        } else {
            res = await drive.files.get(
                { fileId: file.id, alt: 'media', supportsAllDrives: true },
                { responseType: 'arraybuffer' }
            );
        }

        const buffer = Buffer.from(res.data);
        return {
            buffer,
            filename: outFilename,
            mimeType: outMime,
            fileId: file.id,
            webViewLink: file.webViewLink
        };
    } catch (err) {
        throw formatDriveError(err);
    }
}

/**
 * Download a file from Google Drive to local destination
 */
async function downloadFile(target = {}, filename, destPath, options = {}) {
    const { drive } = await getDriveClient(target, options);
    const baseName = path.basename(filename || '');
    const localCached = path.join(CACHE_DIR, baseName);

    if (!drive) {
        if (fs.existsSync(localCached) && fs.statSync(localCached).size > 0) {
            fs.copyFileSync(localCached, destPath);
            return { filename: baseName };
        }
        initSampleFilesOnDisk();
        if (fs.existsSync(localCached)) {
            fs.copyFileSync(localCached, destPath);
            return { filename: baseName };
        }
        throw new Error(`File ${filename} not found in Google Drive cache or cloud.`);
    }

    const dl = await downloadFileBuffer(target, filename, options);
    fs.writeFileSync(destPath, dl.buffer);

    try {
        fs.writeFileSync(localCached, dl.buffer);
        if (dl.filename && path.basename(dl.filename) !== baseName) {
            fs.writeFileSync(path.join(CACHE_DIR, path.basename(dl.filename)), dl.buffer);
        }
    } catch (_) {}
    return { filename: dl.filename, mimeType: dl.mimeType, fileId: dl.fileId };
}

/**
 * Test connection to Google Drive
 */
async function testConnection(config = {}, options = {}) {
    const creds = config.credentials || '';
    const { drive, authMode } = await getDriveClient({
        access_key: config.access_key || (creds ? creds.split(':')[0] : ''),
        secret_key: config.secret_key || (creds ? creds.split(':').slice(1).join(':') : ''),
        bucket: config.bucket
    }, options);

    if (!drive) {
        if (options.requireLive) {
            throw new Error('Google Drive is not connected. Click "Connect Google Drive" to authorize access.');
        }
        return {
            success: true,
            connected: false,
            mode: 'demo_cache',
            message: 'Google Drive is in local/demo cache mode. Click "Connect Google Drive" for live Drive access.'
        };
    }

    try {
        const res = await drive.about.get({ fields: 'user, storageQuota' });
        return {
            success: true,
            connected: true,
            mode: authMode,
            user: res.data.user?.emailAddress || 'Authenticated User',
            quota: res.data.storageQuota
        };
    } catch (err) {
        throw formatDriveError(err);
    }
}

/**
 * Returns local path to a cached Google Drive file for DuckDB querying
 */
function getCachedFilePath(filename) {
    initSampleFilesOnDisk();
    const base = path.basename(filename);
    const cached = path.join(CACHE_DIR, base);
    if (fs.existsSync(cached)) {
        return cached;
    }
    return null;
}

module.exports = {
    listFiles,
    uploadFile,
    uploadStream,
    downloadFile,
    downloadFileBuffer,
    getDriveClient,
    getDriveStatusForUser,
    testConnection,
    getCachedFilePath,
    CACHE_DIR
};
