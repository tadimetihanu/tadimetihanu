// SharePoint Online Storage Driver — Supports Microsoft Graph v1.0 (App-Only & User OAuth)
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const db = require('../db');
const { encryptSecret, decryptSecret } = require('../utils/crypto');
const { SECRET_KEY } = require('../middleware/auth');

const GRAPH_BASE = 'https://graph.microsoft.com/v1.0';
const SHAREPOINT_AUTH_SCOPES = [
    'openid',
    'profile',
    'email',
    'offline_access',
    'User.Read',
    'Sites.ReadWrite.All',
    'Files.ReadWrite.All'
];

const PLACEHOLDER_CREDS = new Set([
    '',
    'dummy_id',
    'dummy_secret',
    'your_microsoft_client_id_here',
    'your_microsoft_client_secret_here',
    'demo-client-id',
    'demo-client-secret'
]);

const CACHE_DIR = path.resolve('./data/cache/sharepoint');
if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
}

const SAMPLE_SHAREPOINT_FILES = [
    {
        id: 'sp-file-001',
        name: 'sharepoint_revenue_2026.parquet',
        mimeType: 'application/octet-stream',
        size: 26624,
        lastModified: '2026-04-01T09:00:00.000Z',
        webViewLink: 'https://sharepoint.com/sites/datalake/Shared%20Documents/sharepoint_revenue_2026.parquet'
    },
    {
        id: 'sp-file-002',
        name: 'sharepoint_employees.csv',
        mimeType: 'text/csv',
        size: 14336,
        lastModified: '2026-04-02T11:30:00.000Z',
        webViewLink: 'https://sharepoint.com/sites/datalake/Shared%20Documents/sharepoint_employees.csv'
    },
    {
        id: 'sp-file-003',
        name: 'sharepoint_ops_metrics.json',
        mimeType: 'application/json',
        size: 6144,
        lastModified: '2026-04-03T15:10:00.000Z',
        webViewLink: 'https://sharepoint.com/sites/datalake/Shared%20Documents/sharepoint_ops_metrics.json'
    },
    {
        id: 'sp-file-004',
        name: 'sharepoint_policy_brief.pdf',
        mimeType: 'application/pdf',
        size: 38912,
        lastModified: '2026-04-04T08:45:00.000Z',
        webViewLink: 'https://sharepoint.com/sites/datalake/Shared%20Documents/sharepoint_policy_brief.pdf'
    }
];

let _parquetGenAttempted = false;

function initSampleFilesOnDisk() {
    try {
        const csvPath = path.join(CACHE_DIR, 'sharepoint_employees.csv');
        if (!fs.existsSync(csvPath)) {
            const csvContent = `employee_id,full_name,department,region,role,annual_salary,status
2001,Priya Nair,Data Engineering,APAC,Principal Architect,185000,Active
2002,Marcus Vance,Cloud Platform,US-East,Staff SRE,172000,Active
2003,Elena Rostova,Analytics,EU-West,Lead Data Analyst,148000,Active
2004,David Kim,Security & Compliance,US-West,Governance Lead,164000,Active
2005,Sofia Morales,Finance Ops,LATAM,FP&A Manager,139000,Active`;
            fs.writeFileSync(csvPath, csvContent, 'utf8');
        }

        const jsonPath = path.join(CACHE_DIR, 'sharepoint_ops_metrics.json');
        if (!fs.existsSync(jsonPath)) {
            const jsonContent = JSON.stringify([
                { site: 'Finance Hub', library: 'Shared Documents', active_users: 412, sync_latency_ms: 88, compliance_score: 99.4 },
                { site: 'Engineering Lake', library: 'Analytics', active_users: 285, sync_latency_ms: 64, compliance_score: 99.8 },
                { site: 'Legal Vault', library: 'Contracts', active_users: 118, sync_latency_ms: 102, compliance_score: 100.0 }
            ], null, 2);
            fs.writeFileSync(jsonPath, jsonContent, 'utf8');
        }

        const parquetPath = path.join(CACHE_DIR, 'sharepoint_revenue_2026.parquet');
        if (!_parquetGenAttempted && (!fs.existsSync(parquetPath) || fs.statSync(parquetPath).size === 0)) {
            _parquetGenAttempted = true;
            try {
                const duckdb = require('duckdb');
                const memDb = new duckdb.Database(':memory:');
                const memConn = memDb.connect();
                const normPath = parquetPath.replace(/\\/g, '/');
                memConn.run(`
                    COPY (
                        SELECT 'Q1-2026' AS quarter, 'Enterprise Lakehouse' AS division, 'North America' AS region, 1425000.00 AS revenue, 312 AS contracts
                        UNION ALL SELECT 'Q1-2026', 'AI Governance', 'Europe', 980000.00, 195
                        UNION ALL SELECT 'Q2-2026', 'Enterprise Lakehouse', 'Asia-Pacific', 1640000.00, 358
                        UNION ALL SELECT 'Q2-2026', 'Document Intelligence', 'North America', 895000.00, 210
                    ) TO '${normPath}' (FORMAT PARQUET)
                `, (err) => {
                    if (err) console.warn('[SharePoint] Parquet generation notice:', err.message);
                });
            } catch (parquetErr) {
                console.warn('[SharePoint Driver] Could not generate parquet file:', parquetErr.message);
            }
        }

        const pdfPath = path.join(CACHE_DIR, 'sharepoint_policy_brief.pdf');
        if (!fs.existsSync(pdfPath)) {
            fs.writeFileSync(pdfPath, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/MediaBox[0 0 612 792]/Parent 2 0 R/Resources<<>>>>endobj\nxref\n0 4\n0000000000 65535 f\n0000000009 00000 n\n0000000052 00000 n\n0000000101 00000 n\ntrailer<</Size 4/Root 1 0 R>>\nstartxref\n178\n%%EOF');
        }
    } catch (e) {
        console.warn('[SharePoint Driver] Sample file disk initialization notice:', e.message);
    }
}
initSampleFilesOnDisk();

function isPlaceholderCred(val) {
    if (!val || typeof val !== 'string') return true;
    const trimmed = val.trim();
    if (!trimmed) return true;
    return PLACEHOLDER_CREDS.has(trimmed) || /^demo[-_]/i.test(trimmed);
}

function isConfiguredSecret(val, placeholders = []) {
    if (!val || typeof val !== 'string') return false;
    const trimmed = val.trim();
    if (!trimmed) return false;
    return !placeholders.includes(trimmed) && !isPlaceholderCred(trimmed);
}

function isMicrosoftOAuthConfigured() {
    return (
        isConfiguredSecret(process.env.MICROSOFT_CLIENT_ID, ['dummy_id', 'your_microsoft_client_id_here']) &&
        isConfiguredSecret(process.env.MICROSOFT_CLIENT_SECRET, ['dummy_secret', 'your_microsoft_client_secret_here'])
    );
}

function resolveMicrosoftRedirectUri(req) {
    if (process.env.MICROSOFT_CALLBACK_URL && process.env.MICROSOFT_CALLBACK_URL.trim()) {
        return process.env.MICROSOFT_CALLBACK_URL.trim();
    }
    if (process.env.APP_URL && process.env.APP_URL.trim()) {
        return process.env.APP_URL.trim().replace(/\/+$/, '') + '/api/auth/microsoft/callback';
    }
    if (req && req.get) {
        const proto = req.headers['x-forwarded-proto'] || req.protocol || 'http';
        return `${proto}://${req.get('host')}/api/auth/microsoft/callback`;
    }
    return 'http://localhost:4000/api/auth/microsoft/callback';
}

function buildSharePointOAuthState(payload) {
    return jwt.sign({ purpose: payload?.purpose || 'sharepoint_connect', ...payload }, SECRET_KEY, { expiresIn: '15m' });
}

function parseMicrosoftOAuthState(stateToken) {
    if (!stateToken || typeof stateToken !== 'string') return null;
    try {
        const decoded = jwt.verify(stateToken, SECRET_KEY);
        if (decoded && (decoded.purpose === 'sharepoint_connect' || decoded.purpose === 'onedrive_connect') && decoded.user_id) {
            return decoded;
        }
    } catch (_) {}
    return null;
}

function parseSharePointOAuthState(stateToken) {
    const decoded = parseMicrosoftOAuthState(stateToken);
    return decoded && decoded.purpose === 'sharepoint_connect' ? decoded : null;
}

async function upsertMicrosoftConnection({
    userId,
    msEmail = null,
    accessToken = null,
    refreshToken = null,
    scope = null,
    tokenExpiry = null,
    clientId = null,
    clientSecret = null,
    tenantId = null,
    connectionMode = 'oauth'
}) {
    const existing = await db.get('SELECT * FROM microsoft_connections WHERE user_id = ?', [userId]);

    const encAccess = accessToken ? encryptSecret(accessToken) : (existing?.access_token || null);
    const encRefresh = refreshToken ? encryptSecret(refreshToken) : (existing?.refresh_token || null);
    const encClientSecret = clientSecret ? encryptSecret(clientSecret) : (existing?.client_secret || null);
    const finalEmail = msEmail || existing?.ms_email || null;
    const finalScope = scope || existing?.scope || SHAREPOINT_AUTH_SCOPES.join(' ');
    const finalExpiry = tokenExpiry || existing?.token_expiry || null;
    const finalClientId = clientId || existing?.client_id || null;
    const finalTenantId = tenantId || existing?.tenant_id || process.env.MICROSOFT_TENANT_ID || 'common';
    const finalMode = connectionMode || existing?.connection_mode || 'oauth';

    if (existing) {
        await db.run(
            `UPDATE microsoft_connections
             SET ms_email = ?, access_token = ?, refresh_token = ?, scope = ?, token_expiry = ?,
                 client_id = ?, client_secret = ?, tenant_id = ?, connection_mode = ?, updated_at = CURRENT_TIMESTAMP
             WHERE user_id = ?`,
            [finalEmail, encAccess, encRefresh, finalScope, finalExpiry, finalClientId, encClientSecret, finalTenantId, finalMode, userId]
        );
    } else {
        await db.run(
            `INSERT INTO microsoft_connections
             (user_id, ms_email, access_token, refresh_token, scope, token_expiry, client_id, client_secret, tenant_id, connection_mode)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [userId, finalEmail, encAccess, encRefresh, finalScope, finalExpiry, finalClientId, encClientSecret, finalTenantId, finalMode]
        );
    }
}

async function getMicrosoftConnection(userId) {
    const conn = await db.get('SELECT * FROM microsoft_connections WHERE user_id = ?', [userId]);
    if (conn) {
        return {
            userId: conn.user_id,
            msEmail: conn.ms_email,
            accessToken: conn.access_token ? decryptSecret(conn.access_token) : null,
            refreshToken: conn.refresh_token ? decryptSecret(conn.refresh_token) : null,
            scope: conn.scope || '',
            tokenExpiry: conn.token_expiry ? Number(conn.token_expiry) : null,
            clientId: conn.client_id || null,
            clientSecret: conn.client_secret ? decryptSecret(conn.client_secret) : null,
            tenantId: conn.tenant_id || 'common',
            connectionMode: conn.connection_mode || 'oauth',
            updatedAt: conn.updated_at
        };
    }

    const userRow = await db.get('SELECT user_id, email, oauth_provider, refresh_token FROM users WHERE user_id = ?', [userId]);
    if (userRow && userRow.oauth_provider === 'microsoft' && userRow.refresh_token) {
        const decrypted = decryptSecret(userRow.refresh_token);
        if (decrypted) {
            return {
                userId: userRow.user_id,
                msEmail: userRow.email,
                accessToken: null,
                refreshToken: decrypted,
                scope: SHAREPOINT_AUTH_SCOPES.join(' '),
                tokenExpiry: null,
                clientId: null,
                clientSecret: null,
                tenantId: process.env.MICROSOFT_TENANT_ID || 'common',
                connectionMode: 'oauth'
            };
        }
    }
    return null;
}

async function buildSharePointConnectUrl({
    userId,
    email,
    tenantId = 'default',
    redirectUri,
    clientId = null,
    clientSecret = null,
    msTenantId = null,
    purpose = 'sharepoint_connect'
}) {
    let resolvedClientId = clientId && clientId.trim() ? clientId.trim() : null;
    let resolvedClientSecret = clientSecret && clientSecret.trim() ? clientSecret.trim() : null;
    let resolvedMsTenant = (msTenantId && msTenantId.trim()) || process.env.MICROSOFT_TENANT_ID || 'common';

    if (resolvedClientId && resolvedClientSecret) {
        await upsertMicrosoftConnection({
            userId,
            clientId: resolvedClientId,
            clientSecret: resolvedClientSecret,
            tenantId: resolvedMsTenant,
            connectionMode: 'oauth'
        });
    } else {
        const existing = await getMicrosoftConnection(userId);
        if (existing?.clientId && existing?.clientSecret) {
            resolvedClientId = existing.clientId;
            resolvedClientSecret = existing.clientSecret;
            resolvedMsTenant = existing.tenantId || resolvedMsTenant;
        } else if (isMicrosoftOAuthConfigured()) {
            resolvedClientId = process.env.MICROSOFT_CLIENT_ID.trim();
            resolvedClientSecret = process.env.MICROSOFT_CLIENT_SECRET.trim();
        }
    }

    if (!resolvedClientId || !resolvedClientSecret) {
        return null;
    }

    const state = buildSharePointOAuthState({ user_id: userId, email, tenant_id: tenantId, purpose });
    const params = new URLSearchParams({
        client_id: resolvedClientId,
        response_type: 'code',
        redirect_uri: redirectUri,
        response_mode: 'query',
        scope: SHAREPOINT_AUTH_SCOPES.join(' '),
        state,
        prompt: 'select_account'
    });
    return `https://login.microsoftonline.com/${encodeURIComponent(resolvedMsTenant)}/oauth2/v2.0/authorize?${params.toString()}`;
}

async function requestMicrosoftToken(tenantId, paramsObj) {
    const tenant = (tenantId || 'common').trim() || 'common';
    const tokenUrl = `https://login.microsoftonline.com/${encodeURIComponent(tenant)}/oauth2/v2.0/token`;
    const body = new URLSearchParams(paramsObj);
    const res = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString()
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
        const msg = data.error_description || data.error || `Microsoft OAuth failed (HTTP ${res.status})`;
        throw new Error(msg);
    }
    return data;
}

async function exchangeSharePointAuthCode({ code, userId, fallbackEmail = null, redirectUri }) {
    const existing = await getMicrosoftConnection(userId);
    const clientId = existing?.clientId || (isMicrosoftOAuthConfigured() ? process.env.MICROSOFT_CLIENT_ID.trim() : null);
    const clientSecret = existing?.clientSecret || (isMicrosoftOAuthConfigured() ? process.env.MICROSOFT_CLIENT_SECRET.trim() : null);
    const tenantId = existing?.tenantId || process.env.MICROSOFT_TENANT_ID || 'common';

    if (!clientId || !clientSecret) {
        throw new Error('Microsoft OAuth client credentials are not configured.');
    }

    const tokenData = await requestMicrosoftToken(tenantId, {
        client_id: clientId,
        client_secret: clientSecret,
        code,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        scope: SHAREPOINT_AUTH_SCOPES.join(' ')
    });

    let msEmail = fallbackEmail;
    try {
        const meRes = await fetch(`${GRAPH_BASE}/me?$select=mail,userPrincipalName,displayName`, {
            headers: { 'Authorization': `Bearer ${tokenData.access_token}` }
        });
        if (meRes.ok) {
            const me = await meRes.json();
            msEmail = me.mail || me.userPrincipalName || msEmail;
        }
    } catch (_) {}

    const expiryMs = tokenData.expires_in ? Date.now() + Number(tokenData.expires_in) * 1000 : null;
    await upsertMicrosoftConnection({
        userId,
        msEmail,
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token || null,
        scope: tokenData.scope || SHAREPOINT_AUTH_SCOPES.join(' '),
        tokenExpiry: expiryMs,
        clientId,
        clientSecret,
        tenantId,
        connectionMode: 'oauth'
    });
    return { email: msEmail };
}

function formatSharePointError(err) {
    const msg = (err && err.message) ? err.message : String(err || 'SharePoint Graph API error');
    if (/invalid_grant|AADSTS70008|AADSTS50173|expired|revoked|InvalidAuthenticationToken/i.test(msg)) {
        return new Error('SharePoint / Microsoft OAuth token expired or invalid. Click "Connect SharePoint" to re-authorize.');
    }
    if (/AccessDenied|Authorization_RequestDenied|insufficient privileges|Sites\.Read/i.test(msg)) {
        return new Error('SharePoint permission denied. Ensure Sites.ReadWrite.All / Files.ReadWrite.All permission is granted.');
    }
    return new Error(`SharePoint error: ${msg}`);
}

async function getSharePointClient(target = {}, options = {}) {
    const accessKey = decryptSecret(target?.access_key || '').trim();
    const secretKey = decryptSecret(target?.secret_key || '').trim();
    const targetTenant = (target?.region || process.env.MICROSOFT_TENANT_ID || '').trim();
    const redirectUri = options.redirectUri || resolveMicrosoftRedirectUri();

    // 1. Target-level OAuth refresh token (access_key = clientId, secret_key = clientSecret:refreshToken)
    if (!isPlaceholderCred(accessKey) && !isPlaceholderCred(secretKey) && secretKey.includes(':')) {
        const idx = secretKey.indexOf(':');
        const clientSecret = secretKey.slice(0, idx).trim();
        const refreshToken = secretKey.slice(idx + 1).trim();
        if (clientSecret && refreshToken) {
            const tokenData = await requestMicrosoftToken(targetTenant || 'common', {
                client_id: accessKey,
                client_secret: clientSecret,
                refresh_token: refreshToken,
                redirect_uri: redirectUri,
                grant_type: 'refresh_token',
                scope: SHAREPOINT_AUTH_SCOPES.join(' ')
            });
            return { token: tokenData.access_token, authMode: 'target_oauth' };
        }
    }

    // 2. Target-level Azure AD App-Only Client Credentials (access_key = clientId, secret_key = clientSecret, region = tenantId)
    if (!isPlaceholderCred(accessKey) && !isPlaceholderCred(secretKey)) {
        const tenant = (targetTenant && targetTenant.toLowerCase() !== 'common' && targetTenant.toLowerCase() !== 'global')
            ? targetTenant
            : 'organizations';
        const tokenData = await requestMicrosoftToken(tenant, {
            client_id: accessKey,
            client_secret: secretKey,
            grant_type: 'client_credentials',
            scope: 'https://graph.microsoft.com/.default'
        });
        return { token: tokenData.access_token, authMode: 'app_only' };
    }

    // 3. Logged-in user's Microsoft OAuth connection
    if (options.userId) {
        const conn = await getMicrosoftConnection(options.userId);
        const clientId = conn?.clientId || (isMicrosoftOAuthConfigured() ? process.env.MICROSOFT_CLIENT_ID.trim() : null);
        const clientSecret = conn?.clientSecret || (isMicrosoftOAuthConfigured() ? process.env.MICROSOFT_CLIENT_SECRET.trim() : null);
        const tenantId = conn?.tenantId || process.env.MICROSOFT_TENANT_ID || 'common';

        if (conn) {
            const tokenStillValid = Boolean(conn.accessToken && (!conn.tokenExpiry || conn.tokenExpiry > Date.now() + 60_000));
            if (tokenStillValid) {
                return { token: conn.accessToken, authMode: 'user_oauth', connection: conn };
            }
            if (conn.refreshToken && clientId && clientSecret) {
                const tokenData = await requestMicrosoftToken(tenantId, {
                    client_id: clientId,
                    client_secret: clientSecret,
                    refresh_token: conn.refreshToken,
                    redirect_uri: redirectUri,
                    grant_type: 'refresh_token',
                    scope: SHAREPOINT_AUTH_SCOPES.join(' ')
                });
                const expiryMs = tokenData.expires_in ? Date.now() + Number(tokenData.expires_in) * 1000 : null;
                await upsertMicrosoftConnection({
                    userId: options.userId,
                    accessToken: tokenData.access_token,
                    refreshToken: tokenData.refresh_token || null,
                    tokenExpiry: expiryMs,
                    scope: tokenData.scope || null
                });
                return { token: tokenData.access_token, authMode: 'user_oauth', connection: conn };
            }
            if (conn.accessToken) {
                return { token: conn.accessToken, authMode: 'user_oauth', connection: conn };
            }
        }
    }

    // 4. Demo / unconfigured fallback
    return { token: null, authMode: 'demo' };
}

async function graphFetch(token, urlPath, init = {}) {
    const url = urlPath.startsWith('http') ? urlPath : `${GRAPH_BASE}${urlPath}`;
    const res = await fetch(url, {
        ...init,
        headers: {
            'Authorization': `Bearer ${token}`,
            ...(init.headers || {})
        }
    });
    if (!res.ok) {
        let errText = '';
        try {
            const errJson = await res.json();
            errText = errJson?.error?.message || JSON.stringify(errJson);
        } catch (_) {
            errText = await res.text().catch(() => '');
        }
        throw new Error(errText || `Graph API HTTP ${res.status}`);
    }
    return res;
}

function parseSharePointSitePath(endpoint) {
    const raw = (endpoint || '').trim();
    if (!raw || raw.toLowerCase() === 'root') {
        return { graphSitePath: '/sites/root' };
    }
    // Graph composite site ID format: hostname,siteGuid,webGuid
    if (!raw.includes('://') && raw.split(',').length >= 2) {
        return { graphSitePath: `/sites/${encodeURIComponent(raw)}` };
    }
    // host:/sites/name format (must not match URL schemes like https://)
    const colonMatch = !raw.includes('://') && raw.match(/^([^/:]+):(\/.*)$/);
    if (colonMatch) {
        const host = colonMatch[1];
        const sitePath = colonMatch[2].replace(/\/+$/, '') || '/';
        return { graphSitePath: sitePath === '/' ? `/sites/${host}` : `/sites/${host}:${sitePath}` };
    }
    try {
        const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
        const u = new URL(normalized);
        const cleanPath = u.pathname.replace(/\/+$/, '');
        if (!cleanPath || cleanPath === '/') {
            return { graphSitePath: `/sites/${u.hostname}` };
        }
        return { graphSitePath: `/sites/${u.hostname}:${cleanPath}` };
    } catch (_) {
        return { graphSitePath: `/sites/${encodeURIComponent(raw)}` };
    }
}

async function resolveSiteAndDrive(token, target = {}) {
    const { graphSitePath } = parseSharePointSitePath(target?.endpoint);
    const siteRes = await graphFetch(token, graphSitePath);
    const site = await siteRes.json();

    const rawBucket = (target?.bucket || 'Shared Documents').trim().replace(/^\/+|\/+$/g, '');
    const parts = rawBucket ? rawBucket.split('/').filter(Boolean) : [];
    const libraryName = parts[0] || 'Shared Documents';
    const baseSubfolder = parts.slice(1).join('/');

    let drive = null;
    try {
        const drivesRes = await graphFetch(token, `/sites/${site.id}/drives`);
        const drivesData = await drivesRes.json();
        const drives = drivesData.value || [];
        const targetLower = libraryName.toLowerCase();
        drive = drives.find(d => d.id === libraryName)
            || drives.find(d => (d.name || '').toLowerCase() === targetLower)
            || ((targetLower === 'shared documents' || targetLower === 'documents')
                ? drives.find(d => ['documents', 'shared documents'].includes((d.name || '').toLowerCase()))
                : null)
            || drives[0];
    } catch (_) {}

    if (!drive) {
        const defaultDriveRes = await graphFetch(token, `/sites/${site.id}/drive`);
        drive = await defaultDriveRes.json();
    }

    return { site, drive, libraryName, baseSubfolder };
}

async function getSharePointStatusForUser(userId, target = {}, redirectUri) {
    const oauthConfigured = isMicrosoftOAuthConfigured();
    const resolvedRedirect = redirectUri || resolveMicrosoftRedirectUri();
    const conn = userId ? await getMicrosoftConnection(userId) : null;
    const hasAppCreds = !isPlaceholderCred(decryptSecret(target?.access_key || ''))
        && !isPlaceholderCred(decryptSecret(target?.secret_key || ''));
    const connected = Boolean(hasAppCreds || (conn && (conn.refreshToken || conn.accessToken)));

    if (!connected) {
        return {
            oauthConfigured,
            connected: false,
            userEmail: null,
            siteName: null,
            driveName: null,
            redirectUri: resolvedRedirect
        };
    }

    try {
        const { token, authMode } = await getSharePointClient(target, { userId, redirectUri: resolvedRedirect });
        if (!token) {
            return {
                oauthConfigured,
                connected: false,
                userEmail: conn?.msEmail || null,
                siteName: null,
                driveName: null,
                redirectUri: resolvedRedirect
            };
        }
        const { site, drive } = await resolveSiteAndDrive(token, target);
        return {
            oauthConfigured,
            connected: true,
            authMode,
            userEmail: conn?.msEmail || (authMode === 'app_only' ? 'App-Only Service Principal' : null),
            siteName: site?.displayName || site?.name || 'SharePoint Root Site',
            siteUrl: site?.webUrl || null,
            driveName: drive?.name || 'Shared Documents',
            redirectUri: resolvedRedirect
        };
    } catch (err) {
        const formatted = formatSharePointError(err);
        return {
            oauthConfigured,
            connected: true,
            userEmail: conn?.msEmail || null,
            siteName: null,
            driveName: null,
            redirectUri: resolvedRedirect,
            error: formatted.message
        };
    }
}

async function listFiles(target = {}, options = {}) {
    const { token } = await getSharePointClient(target, options);

    if (!token) {
        if (options.requireLive) {
            throw new Error('SharePoint is not connected. Please connect your Microsoft account or configure Azure AD credentials.');
        }
        console.log(`ℹ️ [SharePoint] Using local/cached SharePoint catalog for target: ${target?.target_name || 'SharePoint'}`);
        initSampleFilesOnDisk();
        const cachedFiles = fs.existsSync(CACHE_DIR) ? fs.readdirSync(CACHE_DIR) : [];
        const results = [...SAMPLE_SHAREPOINT_FILES];
        for (const f of cachedFiles) {
            if (!results.some(r => r.name === f)) {
                const stat = fs.statSync(path.join(CACHE_DIR, f));
                results.push({
                    id: `sp-cached-${f}`,
                    name: f,
                    size: stat.size,
                    lastModified: stat.mtime.toISOString(),
                    webViewLink: `https://sharepoint.com`
                });
            }
        }
        return results;
    }

    try {
        const { drive, libraryName, baseSubfolder } = await resolveSiteAndDrive(token, target);
        const folderId = (options.folderId !== undefined ? String(options.folderId).trim() : 'root') || 'root';
        const q = (options.q || '').trim();
        const isRootFolder = ['root', 'all', String(libraryName || '').toLowerCase()].includes(folderId.toLowerCase());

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

        const res = await graphFetch(token, graphPath);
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
        throw formatSharePointError(err);
    }
}

async function uploadBufferToDrive(token, driveId, parentFolderId, baseSubfolder, filename, buffer, mimetype) {
    const cleanRel = String(filename || '').replace(/\\/g, '/').replace(/^\/+/, '');
    const segments = cleanRel.split('/').filter(Boolean).map(encodeURIComponent);
    const encodedRel = segments.join('/');
    let uploadUrl;

    if (parentFolderId && parentFolderId.toLowerCase() !== 'root' && parentFolderId.toLowerCase() !== 'all') {
        uploadUrl = `${GRAPH_BASE}/drives/${driveId}/items/${encodeURIComponent(parentFolderId)}:/${encodedRel}:/content`;
    } else if (baseSubfolder) {
        const sub = baseSubfolder.split('/').map(encodeURIComponent).join('/');
        uploadUrl = `${GRAPH_BASE}/drives/${driveId}/root:/${sub}/${encodedRel}:/content`;
    } else {
        uploadUrl = `${GRAPH_BASE}/drives/${driveId}/root:/${encodedRel}:/content`;
    }

    if (buffer.length <= 4 * 1024 * 1024) {
        const res = await graphFetch(token, uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': mimetype || 'application/octet-stream' },
            body: buffer
        });
        return await res.json();
    }

    // Large file (>4 MB) Graph Upload Session
    const sessionUrl = uploadUrl.replace(/:\/content$/, ':/createUploadSession');
    const sessionRes = await graphFetch(token, sessionUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            item: { '@microsoft.graph.conflictBehavior': 'replace' }
        })
    });
    const session = await sessionRes.json();
    const uploadEndpoint = session.uploadUrl;
    const CHUNK_SIZE = 5 * 1024 * 1024;
    let lastJson = null;

    for (let start = 0; start < buffer.length; start += CHUNK_SIZE) {
        const end = Math.min(buffer.length, start + CHUNK_SIZE);
        const chunk = buffer.subarray(start, end);
        const chunkRes = await fetch(uploadEndpoint, {
            method: 'PUT',
            headers: {
                'Content-Length': String(chunk.length),
                'Content-Range': `bytes ${start}-${end - 1}/${buffer.length}`
            },
            body: chunk
        });
        if (!chunkRes.ok) {
            const errTxt = await chunkRes.text().catch(() => '');
            throw new Error(`SharePoint chunk upload failed (${chunkRes.status}): ${errTxt}`);
        }
        lastJson = await chunkRes.json().catch(() => null);
    }
    return lastJson || { name: path.basename(cleanRel), size: buffer.length };
}

async function uploadFile(target = {}, filename, buffer, mimetype, options = {}) {
    const { token } = await getSharePointClient(target, options);
    const localFilePath = path.join(CACHE_DIR, path.basename(filename));
    fs.writeFileSync(localFilePath, buffer);

    if (!token) {
        if (options.requireLive) {
            throw new Error('SharePoint is not connected. Please connect your Microsoft account to upload files.');
        }
        return { bucket: target?.bucket || 'Shared Documents', key: filename, size: buffer.length };
    }

    try {
        const { drive, libraryName, baseSubfolder } = await resolveSiteAndDrive(token, target);
        const rawFolderId = (options.folderId || 'root').trim();
        const folderId = rawFolderId.toLowerCase() === String(libraryName || '').toLowerCase() ? 'root' : rawFolderId;
        const uploaded = await uploadBufferToDrive(token, drive.id, folderId, baseSubfolder, filename, buffer, mimetype);
        return {
            bucket: target?.bucket || 'Shared Documents',
            key: uploaded.name || filename,
            id: uploaded.id,
            size: uploaded.size || buffer.length,
            webViewLink: uploaded.webUrl
        };
    } catch (err) {
        throw formatSharePointError(err);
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
    const { token } = await getSharePointClient(target, options);
    if (!token) {
        if (options.requireLive) {
            throw new Error('SharePoint is not connected. Please connect your Microsoft account first.');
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
        throw new Error(`File ${filename} not found in SharePoint cache or cloud.`);
    }

    try {
        const { drive, libraryName, baseSubfolder } = await resolveSiteAndDrive(token, target);
        let itemMeta = null;

        if (options.fileId) {
            const metaRes = await graphFetch(token, `/drives/${drive.id}/items/${encodeURIComponent(options.fileId)}`);
            itemMeta = await metaRes.json();
        } else {
            const cleanRel = String(filename || '').replace(/\\/g, '/').replace(/^\/+/, '');
            const folderId = (options.folderId || '').trim();
            const isSubFolderId = folderId && !['root', 'all', String(libraryName || '').toLowerCase()].includes(folderId.toLowerCase());
            if (isSubFolderId) {
                const base = path.posix.basename(cleanRel);
                const metaRes = await graphFetch(token, `/drives/${drive.id}/items/${encodeURIComponent(folderId)}:/${encodeURIComponent(base)}`);
                itemMeta = await metaRes.json();
            } else {
                const fullRel = baseSubfolder ? `${baseSubfolder}/${cleanRel}` : cleanRel;
                const encodedPath = fullRel.split('/').filter(Boolean).map(encodeURIComponent).join('/');
                try {
                    const metaRes = await graphFetch(token, `/drives/${drive.id}/root:/${encodedPath}`);
                    itemMeta = await metaRes.json();
                } catch (_) {
                    const base = path.posix.basename(cleanRel);
                    const searchRes = await graphFetch(token, `/drives/${drive.id}/root/search(q='${encodeURIComponent(base)}')?$top=10`);
                    const searchData = await searchRes.json();
                    itemMeta = (searchData.value || []).find(i => !i.folder && i.name === base) || (searchData.value || [])[0] || null;
                }
            }
        }

        if (!itemMeta) {
            throw new Error(`File '${filename || options.fileId}' not found in SharePoint.`);
        }

        const contentRes = await graphFetch(token, `/drives/${drive.id}/items/${encodeURIComponent(itemMeta.id)}/content`);
        const arrBuf = await contentRes.arrayBuffer();
        const buffer = Buffer.from(arrBuf);
        return {
            buffer,
            filename: itemMeta.name || path.basename(filename || 'sharepoint_file'),
            mimeType: itemMeta.file?.mimeType || 'application/octet-stream',
            fileId: itemMeta.id,
            webViewLink: itemMeta.webUrl
        };
    } catch (err) {
        throw formatSharePointError(err);
    }
}

async function downloadFile(target = {}, filename, destPath, options = {}) {
    const { token } = await getSharePointClient(target, options);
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
        throw new Error(`File ${filename} not found in SharePoint cache or cloud.`);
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
        bucket: config.bucket || 'Shared Documents',
        region: config.region || 'common',
        access_key: config.access_key || (creds ? creds.split(':')[0] : ''),
        secret_key: config.secret_key || (creds ? creds.split(':').slice(1).join(':') : '')
    };

    const { token, authMode, connection } = await getSharePointClient(targetLike, options);
    if (!token) {
        if (options.requireLive) {
            throw new Error('SharePoint is not connected. Click "Connect SharePoint" or provide Azure AD Client ID/Secret.');
        }
        return {
            success: true,
            connected: false,
            mode: 'demo_cache',
            message: 'SharePoint is in local/demo cache mode. Click "Connect SharePoint" or enter Azure AD App credentials for live SharePoint access.'
        };
    }

    try {
        const { site, drive } = await resolveSiteAndDrive(token, targetLike);
        return {
            success: true,
            connected: true,
            mode: authMode,
            user: connection?.msEmail || (authMode === 'app_only' ? 'App-Only Service Principal' : 'Authenticated User'),
            siteName: site?.displayName || site?.name || 'SharePoint Site',
            driveName: drive?.name || 'Shared Documents'
        };
    } catch (err) {
        throw formatSharePointError(err);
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
    GRAPH_BASE,
    SHAREPOINT_AUTH_SCOPES,
    PLACEHOLDER_CREDS,
    isPlaceholderCred,
    CACHE_DIR,
    isMicrosoftOAuthConfigured,
    resolveMicrosoftRedirectUri,
    parseMicrosoftOAuthState,
    parseSharePointOAuthState,
    upsertMicrosoftConnection,
    getMicrosoftConnection,
    buildSharePointConnectUrl,
    exchangeSharePointAuthCode,
    getSharePointClient,
    getSharePointStatusForUser,
    graphFetch,
    uploadBufferToDrive,
    listFiles,
    uploadFile,
    uploadStream,
    downloadFile,
    downloadFileBuffer,
    testConnection,
    getCachedFilePath
};
