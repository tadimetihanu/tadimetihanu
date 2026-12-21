// Microsoft OneDrive Storage Driver — Reuses Microsoft Graph v1.0 & OAuth from SharePoint driver
const fs = require('fs');
const path = require('path');
const { decryptSecret } = require('../utils/crypto');
const sp = require('./sharepoint');

const CACHE_DIR = path.resolve('./data/cache/onedrive');
if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
}

const SAMPLE_ONEDRIVE_FILES = [
    {
        id: 'od-file-001',
        name: 'onedrive_sales_2026.parquet',
        mimeType: 'application/octet-stream',
        size: 24576,
        lastModified: '2026-04-05T10:15:00.000Z',
        webViewLink: 'https://onedrive.live.com/?id=root&cid=demo'
    },
    {
        id: 'od-file-002',
        name: 'onedrive_customers.csv',
        mimeType: 'text/csv',
        size: 12288,
        lastModified: '2026-04-06T14:20:00.000Z',
        webViewLink: 'https://onedrive.live.com/?id=root&cid=demo'
    },
    {
        id: 'od-file-003',
        name: 'onedrive_budget_summary.json',
        mimeType: 'application/json',
        size: 4096,
        lastModified: '2026-04-07T09:45:00.000Z',
        webViewLink: 'https://onedrive.live.com/?id=root&cid=demo'
    },
    {
        id: 'od-file-004',
        name: 'onedrive_contract_brief.pdf',
        mimeType: 'application/pdf',
        size: 32768,
        lastModified: '2026-04-08T16:00:00.000Z',
        webViewLink: 'https://onedrive.live.com/?id=root&cid=demo'
    }
];

let _parquetGenAttempted = false;

function initSampleFilesOnDisk() {
    try {
        const csvPath = path.join(CACHE_DIR, 'onedrive_customers.csv');
        if (!fs.existsSync(csvPath)) {
            const csvContent = `customer_id,company_name,segment,region,annual_contract_value,status
3001,Northwind Labs,Enterprise,North America,240000,Active
3002,Contoso Health,Mid-Market,Europe,95000,Active
3003,Fabrikam Retail,Enterprise,Asia-Pacific,310000,Active
3004,Tailspin Logistics,SMB,North America,48000,Trial
3005,Woodgrove FinTech,Enterprise,Europe,275000,Active`;
            fs.writeFileSync(csvPath, csvContent, 'utf8');
        }

        const jsonPath = path.join(CACHE_DIR, 'onedrive_budget_summary.json');
        if (!fs.existsSync(jsonPath)) {
            const jsonContent = JSON.stringify([
                { department: 'Data Platform', fiscal_quarter: 'Q2-2026', allocated_usd: 180000, spent_usd: 142500, variance_pct: -20.8 },
                { department: 'AI Governance', fiscal_quarter: 'Q2-2026', allocated_usd: 120000, spent_usd: 111200, variance_pct: -7.3 },
                { department: 'Cloud Infra', fiscal_quarter: 'Q2-2026', allocated_usd: 250000, spent_usd: 238900, variance_pct: -4.4 }
            ], null, 2);
            fs.writeFileSync(jsonPath, jsonContent, 'utf8');
        }

        const parquetPath = path.join(CACHE_DIR, 'onedrive_sales_2026.parquet');
        if (!_parquetGenAttempted && (!fs.existsSync(parquetPath) || fs.statSync(parquetPath).size === 0)) {
            _parquetGenAttempted = true;
            try {
                const duckdb = require('duckdb');
                const memDb = new duckdb.Database(':memory:');
                const memConn = memDb.connect();
                const normPath = parquetPath.replace(/\\/g, '/');
                memConn.run(`
                    COPY (
                        SELECT 'Q1-2026' AS quarter, 'OneDrive Analytics' AS product, 'North America' AS region, 640000.00 AS revenue, 148 AS deals
                        UNION ALL SELECT 'Q1-2026', 'Document AI', 'Europe', 515000.00, 122
                        UNION ALL SELECT 'Q2-2026', 'OneDrive Analytics', 'Asia-Pacific', 780000.00, 179
                        UNION ALL SELECT 'Q2-2026', 'Document AI', 'North America', 695000.00, 161
                    ) TO '${normPath}' (FORMAT PARQUET)
                `, (err) => {
                    if (err) console.warn('[OneDrive] Parquet generation notice:', err.message);
                });
            } catch (parquetErr) {
                console.warn('[OneDrive Driver] Could not generate parquet file:', parquetErr.message);
            }
        }

        const pdfPath = path.join(CACHE_DIR, 'onedrive_contract_brief.pdf');
        if (!fs.existsSync(pdfPath)) {
            fs.writeFileSync(pdfPath, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Resources<<>>>>endobj\nxref\n0 4\n0000000000 65535 f\n0000000009 00000 n\n0000000052 00000 n\n0000000101 00000 n\ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n178\n%%EOF');
        }
    } catch (e) {
        console.warn('[OneDrive Driver] Sample file disk initialization notice:', e.message);
    }
}
initSampleFilesOnDisk();

function formatOneDriveError(err) {
    const msg = (err && err.message) ? err.message : String(err || 'OneDrive Graph API error');
    if (/invalid_grant|AADSTS70008|AADSTS50173|expired|revoked|InvalidAuthenticationToken/i.test(msg)) {
        return new Error('OneDrive / Microsoft OAuth token expired or invalid. Click "Connect OneDrive" to re-authorize.');
    }
    if (/AccessDenied|Authorization_RequestDenied|insufficient privileges|Files\.Read/i.test(msg)) {
        return new Error('OneDrive permission denied. Ensure Files.ReadWrite.All permission is granted.');
    }
    return new Error(`OneDrive error: ${msg}`);
}

function buildOneDriveConnectUrl(params = {}) {
    return sp.buildSharePointConnectUrl({ ...params, purpose: 'onedrive_connect' });
}

function parseUserTargetHint(endpoint) {
    const raw = (endpoint || '').trim();
    if (!raw || raw.toLowerCase() === 'me' || raw.toLowerCase() === 'root') return null;
    if (/^https?:\/\/graph\.microsoft\.com/i.test(raw)) return null;
    const cleaned = raw.replace(/^\/?users\//i, '').replace(/\/drive\/?$/i, '').trim();
    return cleaned || null;
}

async function resolveOneDrive(token, authMode, target = {}) {
    const userHint = parseUserTargetHint(target?.endpoint);
    let drivePath;
    if (authMode === 'app_only') {
        if (!userHint) {
            throw new Error('App-Only OneDrive access requires a Microsoft 365 User Email/UPN or User ID in the Endpoint field (or click "Connect OneDrive" for user OAuth).');
        }
        drivePath = `/users/${encodeURIComponent(userHint)}/drive`;
    } else if (userHint && userHint.includes('@')) {
        drivePath = `/users/${encodeURIComponent(userHint)}/drive`;
    } else {
        drivePath = '/me/drive';
    }

    const res = await sp.graphFetch(token, drivePath);
    const drive = await res.json();

    const rawBucket = (target?.bucket || 'root').trim().replace(/^\/+|\/+$/g, '');
    const isRoot = !rawBucket || rawBucket.toLowerCase() === 'root' || rawBucket.toLowerCase() === 'all';
    const baseSubfolder = isRoot ? '' : rawBucket;

    return { drive, baseSubfolder, ownerLabel: drive?.owner?.user?.displayName || drive?.owner?.user?.email || userHint || 'My OneDrive' };
}

async function getOneDriveStatusForUser(userId, target = {}, redirectUri) {
    const oauthConfigured = sp.isMicrosoftOAuthConfigured();
    const resolvedRedirect = redirectUri || sp.resolveMicrosoftRedirectUri();
    const conn = userId ? await sp.getMicrosoftConnection(userId) : null;
    const hasAppCreds = !sp.isPlaceholderCred(decryptSecret(target?.access_key || ''))
        && !sp.isPlaceholderCred(decryptSecret(target?.secret_key || ''));
    const connected = Boolean(hasAppCreds || (conn && (conn.refreshToken || conn.accessToken)));

    if (!connected) {
        return {
            oauthConfigured,
            connected: false,
            userEmail: null,
            driveName: null,
            ownerLabel: null,
            redirectUri: resolvedRedirect
        };
    }

    try {
        const { token, authMode } = await sp.getSharePointClient(target, { userId, redirectUri: resolvedRedirect });
        if (!token) {
            return {
                oauthConfigured,
                connected: false,
                userEmail: conn?.msEmail || null,
                driveName: null,
                ownerLabel: null,
                redirectUri: resolvedRedirect
            };
        }
        const { drive, ownerLabel } = await resolveOneDrive(token, authMode, target);
        return {
            oauthConfigured,
            connected: true,
            authMode,
            userEmail: conn?.msEmail || (authMode === 'app_only' ? (parseUserTargetHint(target?.endpoint) || 'App-Only Service Principal') : null),
            driveName: drive?.name || 'OneDrive',
            driveType: drive?.driveType || 'personal',
            ownerLabel,
            quotaTotal: drive?.quota?.total || null,
            quotaUsed: drive?.quota?.used || null,
            redirectUri: resolvedRedirect
        };
    } catch (err) {
        const formatted = formatOneDriveError(err);
        return {
            oauthConfigured,
            connected: true,
            userEmail: conn?.msEmail || null,
            driveName: null,
            ownerLabel: null,
            redirectUri: resolvedRedirect,
            error: formatted.message
        };
    }
}

async function listFiles(target = {}, options = {}) {
    const { token, authMode } = await sp.getSharePointClient(target, options);

    if (!token) {
        if (options.requireLive) {
            throw new Error('OneDrive is not connected. Please connect your Microsoft account or configure Azure AD credentials.');
        }
        console.log(`ℹ️ [OneDrive] Using local/cached OneDrive catalog for target: ${target?.target_name || 'OneDrive'}`);
        initSampleFilesOnDisk();
        const cachedFiles = fs.existsSync(CACHE_DIR) ? fs.readdirSync(CACHE_DIR) : [];
        const results = [...SAMPLE_ONEDRIVE_FILES];
        for (const f of cachedFiles) {
            if (!results.some(r => r.name === f)) {
                const stat = fs.statSync(path.join(CACHE_DIR, f));
                results.push({
                    id: `od-cached-${f}`,
                    name: f,
                    size: stat.size,
                    lastModified: stat.mtime.toISOString(),
                    webViewLink: 'https://onedrive.live.com'
                });
            }
        }
        return results;
    }

    try {
        const { drive, baseSubfolder } = await resolveOneDrive(token, authMode, target);
        const folderId = (options.folderId !== undefined ? String(options.folderId).trim() : 'root') || 'root';
        const q = (options.q || '').trim();
        const isRootFolder = ['root', 'all', 'onedrive', 'my files'].includes(folderId.toLowerCase());

        let graphPath;
        if (q) {
            const safeQ = q.replace(/'/g, "''");
            graphPath = `/drives/${drive.id}/root/search(q='${encodeURIComponent(safeQ)}')?$top=100`;
        } else if (isRootFolder) {
            if (baseSubfolder) {
                const encodedSub = baseSubfolder.split('/').map(encodeURIComponent).join('/');
                graphPath = `/drives/${drive.id}/root:/${encodedSub}:/children?$top=200`;
            } else {
                graphPath = `/drives/${drive.id}/root/children?$top=200`;
            }
        } else {
            graphPath = `/drives/${drive.id}/items/${encodeURIComponent(folderId)}/children?$top=200`;
        }

        const res = await sp.graphFetch(token, graphPath);
        const data = await res.json();
        let items = data.value || [];

        const mimeFilter = (options.mimeFilter || 'all').toLowerCase();
        if (mimeFilter === 'folders') {
            items = items.filter(i => Boolean(i.folder));
        } else if (mimeFilter === 'pdfs') {
            items = items.filter(i => (i.file?.mimeType || '').toLowerCase() === 'application/pdf' || (i.name || '').toLowerCase().endsWith('.pdf'));
        } else if (mimeFilter === 'documents') {
            items = items.filter(i => /\.(pdf|docx?|txt|md|pptx?)$/i.test(i.name || ''));
        } else if (mimeFilter === 'spreadsheets') {
            items = items.filter(i => /\.(csv|xlsx?|tsv)$/i.test(i.name || ''));
        } else if (options.excludeFolders) {
            items = items.filter(i => !i.folder);
        }

        return items.map(item => ({
            id: item.id,
            name: item.name,
            size: item.size || 0,
            lastModified: item.lastModifiedDateTime || new Date().toISOString(),
            mimeType: item.folder ? 'application/vnd.microsoft.folder' : (item.file?.mimeType || 'application/octet-stream'),
            isFolder: Boolean(item.folder),
            webViewLink: item.webUrl || '',
            driveId: drive.id,
            parents: item.parentReference?.id ? [item.parentReference.id] : []
        }));
    } catch (err) {
        throw formatOneDriveError(err);
    }
}

async function uploadFile(target = {}, filename, buffer, mimetype, options = {}) {
    const { token, authMode } = await sp.getSharePointClient(target, options);
    const localFilePath = path.join(CACHE_DIR, path.basename(filename));
    fs.writeFileSync(localFilePath, buffer);

    if (!token) {
        if (options.requireLive) {
            throw new Error('OneDrive is not connected. Please connect your Microsoft account to upload files.');
        }
        return { bucket: target?.bucket || 'root', key: filename, size: buffer.length };
    }

    try {
        const { drive, baseSubfolder } = await resolveOneDrive(token, authMode, target);
        const rawFolderId = (options.folderId || 'root').trim();
        const folderId = ['root', 'all', 'onedrive', 'my files'].includes(rawFolderId.toLowerCase()) ? 'root' : rawFolderId;
        const uploaded = await sp.uploadBufferToDrive(token, drive.id, folderId, baseSubfolder, filename, buffer, mimetype);
        return {
            bucket: target?.bucket || 'root',
            key: uploaded.name || filename,
            id: uploaded.id,
            size: uploaded.size || buffer.length,
            webViewLink: uploaded.webUrl
        };
    } catch (err) {
        throw formatOneDriveError(err);
    }
}

async function uploadStream(target = {}, filename, stream, mimetype, options = {}) {
    const chunks = [];
    for await (const ch of stream) {
        chunks.push(Buffer.isBuffer(ch) ? ch : Buffer.from(ch));
    }
    return await uploadFile(target, filename, Buffer.concat(chunks), mimetype, options);
}

async function downloadFileBuffer(target = {}, filename = '', options = {}) {
    const { token, authMode } = await sp.getSharePointClient(target, options);
    if (!token) {
        if (options.requireLive) {
            throw new Error('OneDrive is not connected. Please connect your Microsoft account first.');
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
        throw new Error(`File ${filename} not found in OneDrive cache or cloud.`);
    }

    try {
        const { drive, baseSubfolder } = await resolveOneDrive(token, authMode, target);
        let itemMeta = null;

        if (options.fileId) {
            const metaRes = await sp.graphFetch(token, `/drives/${drive.id}/items/${encodeURIComponent(options.fileId)}`);
            itemMeta = await metaRes.json();
        } else {
            const cleanRel = String(filename || '').replace(/\\/g, '/').replace(/^\/+/, '');
            const folderId = (options.folderId || '').trim();
            const isSubFolderId = folderId && !['root', 'all', 'onedrive', 'my files'].includes(folderId.toLowerCase());
            if (isSubFolderId) {
                const base = path.posix.basename(cleanRel);
                const metaRes = await sp.graphFetch(token, `/drives/${drive.id}/items/${encodeURIComponent(folderId)}:/${encodeURIComponent(base)}`);
                itemMeta = await metaRes.json();
            } else {
                const fullRel = baseSubfolder ? `${baseSubfolder}/${cleanRel}` : cleanRel;
                const encodedPath = fullRel.split('/').filter(Boolean).map(encodeURIComponent).join('/');
                try {
                    const metaRes = await sp.graphFetch(token, `/drives/${drive.id}/root:/${encodedPath}`);
                    itemMeta = await metaRes.json();
                } catch (_) {
                    const base = path.posix.basename(cleanRel);
                    const searchRes = await sp.graphFetch(token, `/drives/${drive.id}/root/search(q='${encodeURIComponent(base)}')?$top=10`);
                    const searchData = await searchRes.json();
                    itemMeta = (searchData.value || []).find(i => !i.folder && i.name === base) || (searchData.value || [])[0] || null;
                }
            }
        }

        if (!itemMeta) {
            throw new Error(`File '${filename || options.fileId}' not found in OneDrive.`);
        }

        const contentRes = await sp.graphFetch(token, `/drives/${drive.id}/items/${encodeURIComponent(itemMeta.id)}/content`);
        const arrBuf = await contentRes.arrayBuffer();
        const buffer = Buffer.from(arrBuf);
        return {
            buffer,
            filename: itemMeta.name || path.basename(filename || 'onedrive_file'),
            mimeType: itemMeta.file?.mimeType || 'application/octet-stream',
            fileId: itemMeta.id,
            webViewLink: itemMeta.webUrl
        };
    } catch (err) {
        throw formatOneDriveError(err);
    }
}

async function downloadFile(target = {}, filename, destPath, options = {}) {
    const { token } = await sp.getSharePointClient(target, options);
    const baseName = path.basename(filename || '');
    const localCached = path.join(CACHE_DIR, baseName);

    if (!token) {
        if (fs.existsSync(localCached) && fs.statSync(localCached).size > 0) {
            fs.copyFileSync(localCached, destPath);
            return { filename: baseName };
        }
        initSampleFilesOnDisk();
        if (fs.existsSync(localCached)) {
            fs.copyFileSync(localCached, destPath);
            return { filename: baseName };
        }
        throw new Error(`File ${filename} not found in OneDrive cache or cloud.`);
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

async function testConnection(config = {}, options = {}) {
    const creds = config.credentials || '';
    const targetLike = {
        endpoint: config.endpoint || '',
        bucket: config.bucket || 'root',
        region: config.region || 'common',
        access_key: config.access_key || (creds ? creds.split(':')[0] : ''),
        secret_key: config.secret_key || (creds ? creds.split(':').slice(1).join(':') : '')
    };

    const { token, authMode, connection } = await sp.getSharePointClient(targetLike, options);
    if (!token) {
        if (options.requireLive) {
            throw new Error('OneDrive is not connected. Click "Connect OneDrive" or provide Azure AD Client ID/Secret.');
        }
        return {
            success: true,
            connected: false,
            mode: 'demo_cache',
            message: 'OneDrive is in local/demo cache mode. Click "Connect OneDrive" or enter Azure AD App credentials for live OneDrive access.'
        };
    }

    try {
        const { drive, ownerLabel } = await resolveOneDrive(token, authMode, targetLike);
        return {
            success: true,
            connected: true,
            mode: authMode,
            user: connection?.msEmail || (authMode === 'app_only' ? (parseUserTargetHint(targetLike.endpoint) || 'App-Only Service Principal') : ownerLabel),
            driveName: drive?.name || 'OneDrive',
            driveType: drive?.driveType || 'personal'
        };
    } catch (err) {
        throw formatOneDriveError(err);
    }
}

function getCachedFilePath(filename) {
    initSampleFilesOnDisk();
    const base = path.basename(filename || '');
    const cached = path.join(CACHE_DIR, base);
    if (fs.existsSync(cached)) {
        return cached;
    }
    return null;
}

module.exports = {
    CACHE_DIR,
    isMicrosoftOAuthConfigured: sp.isMicrosoftOAuthConfigured,
    resolveMicrosoftRedirectUri: sp.resolveMicrosoftRedirectUri,
    getMicrosoftConnection: sp.getMicrosoftConnection,
    getOneDriveClient: sp.getSharePointClient,
    buildOneDriveConnectUrl,
    getOneDriveStatusForUser,
    listFiles,
    uploadFile,
    uploadStream,
    downloadFile,
    downloadFileBuffer,
    testConnection,
    getCachedFilePath
};
