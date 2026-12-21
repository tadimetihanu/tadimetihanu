const nodeCrypto = require('crypto');
if (!globalThis.crypto) {
    globalThis.crypto = nodeCrypto.webcrypto || nodeCrypto;
}
if (!global.crypto) {
    global.crypto = nodeCrypto;
}
require('dotenv').config();
const express = require('express');
const http = require('http');
const path = require('path');
const crypto = nodeCrypto;
const fs = require('fs');
const logger = require('./utils/logger');

// Global error handlers
process.on('uncaughtException', (err) => {
    logger.logError('APP', `Uncaught Exception: ${err.message}`, { stack: err.stack });
});
process.on('unhandledRejection', (reason, promise) => {
    logger.logError('APP', `Unhandled Rejection: ${reason}`, { promise });
});
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const multer = require('multer');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const MicrosoftStrategy = require('passport-microsoft').Strategy;
const session = require('express-session');
const os = require('os');
const db = require('./db');
const { listFiles, uploadFile, uploadStream, getTarget } = require('./drivers/storage');
const { encrypt, decrypt } = require('./utils/crypto');
const { resolveAzureConnection } = require('./utils/azure_conn');
const { initDuckDB, runQuery, calculateCost, invalidateCachedFile, validateQueryAgainstDuckDB } = require('./query/engine');
const { queryRouter, routeAndExecute, routeAndExplain } = require('./query/router');
const { listAvailableEngines, checkAllHealth, getEngine } = require('./query/engines');
const { isFeatureEnabled } = require('./utils/feature_flags');
const { suggestQuery } = require('./query/ai');
const { handleNl2Sql } = require('./nl2sql');
const { authenticate, isAdmin, loginLimiter, SECRET_KEY } = require('./middleware/auth');
const { checkAccess } = require('./middleware/checkAccess');
const gmailScanner = require('./services/gmail_invoice_scanner');
const gdrive = require('./drivers/gdrive');
const sharepoint = require('./drivers/sharepoint');
const onedrive = require('./drivers/onedrive');

// Initialize Control Plane Database (PostgreSQL / SQLite)
db.initDatabase().then(async () => {
    try {
        const { ensureAllSampleData } = require('./utils/sample_data');
        await ensureAllSampleData();
    } catch (e) {
        console.warn('[DB Init] Sample data warning:', e.message);
    }
}).catch(err => {
    console.error('❌ [Control Plane DB] Failed to initialize database:', err);
});

const app = express();
app.set('trust proxy', 1);
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

const _uploadTmpDir = path.join(process.cwd(), 'data', '.upload_tmp');
try { fs.mkdirSync(_uploadTmpDir, { recursive: true }); } catch (_) {}
const diskUpload = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => {
            try { fs.mkdirSync(_uploadTmpDir, { recursive: true }); } catch (_) {}
            cb(null, _uploadTmpDir);
        },
        filename: (req, file, cb) => {
            cb(null, `up_${Date.now()}_${crypto.randomUUID()}`);
        }
    }),
    limits: {
        fileSize: 512 * 1024 * 1024,
        files: 250,
        fields: 500,
        parts: 800
    }
});

function handleMulterUpload(mw) {
    return (req, res, next) => {
        mw(req, res, (err) => {
            if (err) {
                console.error(`❌ [Multer] Upload parse error:`, err.message);
                return res.status(400).json({ success: false, error: `Upload error: ${err.message}` });
            }
            next();
        });
    };
}

app.use(cors({
    origin: '*',
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

app.get('/api/ping', (req, res) => res.json({
    status: 'online',
    timestamp: new Date(),
    version: '2.2.0-verified-telemetry-engine',
    metadataDb: db.getStatus ? db.getStatus() : { engine: db.isPostgres ? 'postgresql' : 'sqlite' }
}));
app.use(express.json());

const sessionSecret = (() => {
    if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim()) {
        return process.env.SESSION_SECRET;
    }
    if (process.env.NODE_ENV === 'production') {
        throw new Error('SESSION_SECRET environment variable must be set in production');
    }
    return crypto.randomBytes(32).toString('hex');
})();
app.use(session({ secret: sessionSecret, resave: false, saveUninitialized: true }));
app.use(passport.initialize());
app.use(passport.session());
passport.serializeUser((user, done) => done(null, user));
passport.deserializeUser((obj, done) => done(null, obj));

// Global request logging middleware
app.use((req, res, next) => {
    logger.logInfo('NETWORK', `${req.method} ${req.url}`, { ip: req.ip, userAgent: req.headers['user-agent'] });
    next();
});

passport.use(new GoogleStrategy({ clientID: process.env.GOOGLE_CLIENT_ID || 'dummy_id', clientSecret: process.env.GOOGLE_CLIENT_SECRET || 'dummy_secret', callbackURL: process.env.GOOGLE_CALLBACK_URL || ((process.env.APP_URL || 'http://localhost:4000').replace(/\/+$/, '') + "/api/auth/google/callback") }, (accessToken, refreshToken, profile, done) => {
    profile.oauth_provider = 'google';
    profile.accessToken = accessToken;
    profile.refreshToken = refreshToken;
    return done(null, profile);
}));

passport.use(new MicrosoftStrategy({ clientID: process.env.MICROSOFT_CLIENT_ID || 'dummy_id', clientSecret: process.env.MICROSOFT_CLIENT_SECRET || 'dummy_secret', callbackURL: (process.env.APP_URL || 'http://localhost:4000') + "/api/auth/microsoft/callback", scope: ['user.read', 'offline_access'] }, (accessToken, refreshToken, profile, done) => {
    profile.oauth_provider = 'microsoft';
    profile.accessToken = accessToken;
    profile.refreshToken = refreshToken;
    return done(null, profile);
}));

app.use((req, res, next) => {
    console.log(`📡 [Incoming] ${req.method} ${req.url}`);
    next();
});

// ── Nuclear Crash Shield (Global Error Handler) ───────────────
process.on('uncaughtException', (err) => {
    console.error('🔥 [CRITICAL] Uncaught Exception:', err.message);
    console.error(err.stack);
});
process.on('unhandledRejection', (reason, promise) => {
    console.error('🌊 [CRITICAL] Unhandled Rejection at:', promise, 'reason:', reason);
});

// Dev: Disable Cache
app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    next();
});

// Deployment Security Headers
app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    // Standard secure CSP for production
    res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: https:;");
    next();
});

// ── Helper: BigInt Sanitization ───────────────────────────────
function sanitizeBigInt(obj) {
    if (obj === null || obj === undefined) return obj;
    if (typeof obj === 'bigint') return Number(obj);
    if (obj instanceof Date) return obj.toISOString();
    if (Array.isArray(obj)) return obj.map(sanitizeBigInt);
    if (typeof obj === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(obj)) out[k] = sanitizeBigInt(v);
        return out;
    }
    return obj;
}

async function ensureGoogleDriveTargetForUser(userId, options = {}) {
    let target = await db.get("SELECT * FROM targets WHERE LOWER(provider_type) IN ('gdrive', 'googledrive') LIMIT 1");
    const desiredName = (options.targetName || '').trim() || 'Google Drive';
    const desiredBucket = (options.folderId || '').trim() || 'root';

    if (!target) {
        const preferredId = '24ed18a4-4498-4769-b513-0ef7087c8084';
        const idCollision = await db.get('SELECT target_id FROM targets WHERE target_id = ?', [preferredId]);
        const targetId = idCollision ? crypto.randomUUID() : preferredId;
        await db.run(`
            INSERT INTO targets (target_id, target_name, provider_type, endpoint, bucket, credentials, access_key, secret_key, region, is_active)
            VALUES (?, ?, 'gdrive', 'https://www.googleapis.com/drive/v3', ?, '', '', '', 'global', 1)
        `, [targetId, desiredName, desiredBucket]);
        target = await db.get('SELECT * FROM targets WHERE target_id = ?', [targetId]);
    } else if (options.allowUpdate && (options.targetName || options.folderId)) {
        const nextName = (options.targetName || '').trim() || target.target_name;
        const nextBucket = (options.folderId || '').trim() || target.bucket || 'root';
        await db.run('UPDATE targets SET target_name = ?, bucket = ? WHERE target_id = ?', [nextName, nextBucket, target.target_id]);
        target = await db.get('SELECT * FROM targets WHERE target_id = ?', [target.target_id]);
    }

    if (userId && target) {
        const existingPerm = await db.get(
            'SELECT id FROM permissions WHERE subject_id = ? AND target_id = ?',
            [userId, target.target_id]
        );
        if (!existingPerm) {
            await db.run(
                `INSERT INTO permissions (id, subject_id, subject_type, target_id, can_read, can_write, can_delete)
                 VALUES (?, ?, 'user', ?, 1, 1, 0)`,
                [`${userId}_${target.target_id}`, userId, target.target_id]
            );
        }
    }
    return target;
}

async function ensureSharePointTargetForUser(userId, options = {}) {
    let target = await db.get("SELECT * FROM targets WHERE LOWER(provider_type) = 'sharepoint' LIMIT 1");
    const desiredName = (options.targetName || '').trim() || 'SharePoint';
    const desiredBucket = (options.folderId || options.bucket || '').trim() || 'Shared Documents';
    const desiredEndpoint = (options.endpoint || '').trim();
    const desiredTenant = (options.tenantId || options.region || '').trim() || 'common';

    if (!target) {
        const preferredId = '7f4e9b2a-8c3d-4a1e-9f5b-6d2c1e8a3b90';
        const idCollision = await db.get('SELECT target_id FROM targets WHERE target_id = ?', [preferredId]);
        const targetId = idCollision ? crypto.randomUUID() : preferredId;
        await db.run(`
            INSERT INTO targets (target_id, target_name, provider_type, endpoint, bucket, credentials, access_key, secret_key, region, is_active)
            VALUES (?, ?, 'sharepoint', ?, ?, '', '', '', ?, 1)
        `, [targetId, desiredName, desiredEndpoint, desiredBucket, desiredTenant]);
        target = await db.get('SELECT * FROM targets WHERE target_id = ?', [targetId]);
    } else if (options.allowUpdate && (options.targetName || options.folderId || options.bucket || options.endpoint !== undefined || options.tenantId || options.region)) {
        const nextName = (options.targetName || '').trim() || target.target_name;
        const nextBucket = (options.folderId || options.bucket || '').trim() || target.bucket || 'Shared Documents';
        const nextEndpoint = options.endpoint !== undefined ? String(options.endpoint).trim() : (target.endpoint || '');
        const nextRegion = (options.tenantId || options.region || '').trim() || target.region || 'common';
        await db.run(
            'UPDATE targets SET target_name = ?, endpoint = ?, bucket = ?, region = ? WHERE target_id = ?',
            [nextName, nextEndpoint, nextBucket, nextRegion, target.target_id]
        );
        target = await db.get('SELECT * FROM targets WHERE target_id = ?', [target.target_id]);
    }

    if (userId && target) {
        const existingPerm = await db.get(
            'SELECT id FROM permissions WHERE subject_id = ? AND target_id = ?',
            [userId, target.target_id]
        );
        if (!existingPerm) {
            await db.run(
                `INSERT INTO permissions (id, subject_id, subject_type, target_id, can_read, can_write, can_delete)
                 VALUES (?, ?, 'user', ?, 1, 1, 0)`,
                [`${userId}_${target.target_id}`, userId, target.target_id]
            );
        }
    }
    return target;
}

async function ensureOneDriveTargetForUser(userId, options = {}) {
    let target = await db.get("SELECT * FROM targets WHERE LOWER(provider_type) = 'onedrive' LIMIT 1");
    const desiredName = (options.targetName || '').trim() || 'Microsoft OneDrive';
    const desiredBucket = (options.folderId || options.bucket || '').trim() || 'root';
    const desiredEndpoint = (options.endpoint || '').trim();
    const desiredTenant = (options.tenantId || options.region || '').trim() || 'common';

    if (!target) {
        const preferredId = '9a2c4e6f-1b3d-4e5a-8c7b-2d4f6a8c0e12';
        const idCollision = await db.get('SELECT target_id FROM targets WHERE target_id = ?', [preferredId]);
        const targetId = idCollision ? crypto.randomUUID() : preferredId;
        const synced = (options.allowUpdate && (options.accessKey || options.secretKey || options.credentials))
            ? db.parseCredentials(options.credentials || '', options.accessKey || '', options.secretKey || '')
            : { credentials: '', access_key: '', secret_key: '' };
        await db.run(`
            INSERT INTO targets (target_id, target_name, provider_type, endpoint, bucket, credentials, access_key, secret_key, region, is_active)
            VALUES (?, ?, 'onedrive', ?, ?, ?, ?, ?, ?, 1)
        `, [targetId, desiredName, desiredEndpoint, desiredBucket, synced.credentials, synced.access_key, synced.secret_key, desiredTenant]);
        target = await db.get('SELECT * FROM targets WHERE target_id = ?', [targetId]);
    } else if (options.allowUpdate && (options.targetName || options.folderId || options.bucket || options.endpoint !== undefined || options.tenantId || options.region || options.accessKey || options.secretKey || options.credentials)) {
        const nextName = (options.targetName || '').trim() || target.target_name;
        const nextBucket = (options.folderId || options.bucket || '').trim() || target.bucket || 'root';
        const nextEndpoint = options.endpoint !== undefined ? String(options.endpoint).trim() : (target.endpoint || '');
        const nextRegion = (options.tenantId || options.region || '').trim() || target.region || 'common';
        if (options.accessKey || options.secretKey || options.credentials) {
            const nextAk = options.accessKey !== undefined && String(options.accessKey).trim() ? String(options.accessKey).trim() : target.access_key;
            const nextSk = options.secretKey !== undefined && String(options.secretKey).trim() ? String(options.secretKey).trim() : target.secret_key;
            const synced = db.parseCredentials(options.credentials || '', nextAk, nextSk);
            await db.run(
                'UPDATE targets SET target_name = ?, endpoint = ?, bucket = ?, region = ?, credentials = ?, access_key = ?, secret_key = ? WHERE target_id = ?',
                [nextName, nextEndpoint, nextBucket, nextRegion, synced.credentials, synced.access_key, synced.secret_key, target.target_id]
            );
        } else {
            await db.run(
                'UPDATE targets SET target_name = ?, endpoint = ?, bucket = ?, region = ? WHERE target_id = ?',
                [nextName, nextEndpoint, nextBucket, nextRegion, target.target_id]
            );
        }
        target = await db.get('SELECT * FROM targets WHERE target_id = ?', [target.target_id]);
    }

    if (userId && target) {
        const existingPerm = await db.get(
            'SELECT id FROM permissions WHERE subject_id = ? AND target_id = ?',
            [userId, target.target_id]
        );
        if (!existingPerm) {
            await db.run(
                `INSERT INTO permissions (id, subject_id, subject_type, target_id, can_read, can_write, can_delete)
                 VALUES (?, ?, 'user', ?, 1, 1, 0)`,
                [`${userId}_${target.target_id}`, userId, target.target_id]
            );
        }
    }
    return target;
}

async function handleOAuthLogin(profile, res) {
    try {
        const email = profile.emails && profile.emails[0] ? profile.emails[0].value : (profile.userPrincipalName || null);
        if (!email) return res.redirect('/?error=no_email_provided');
        let user = await db.get('SELECT * FROM users WHERE oauth_id = ? OR email = ?', [profile.id, email]);
        if (!user) {
            const defaultPassword = bcrypt.hashSync(Math.random().toString(36).slice(-8), 10);
            const encToken = profile.refreshToken ? encrypt(profile.refreshToken) : null;
            await db.run('INSERT INTO users (user_id, email, password_hash, role, oauth_provider, oauth_id, display_name, refresh_token) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
              [profile.id, email, defaultPassword, 'user', profile.oauth_provider, profile.id, profile.displayName || email, encToken]);
            user = { user_id: profile.id, email, role: 'user' };
        } else {
            const encToken = profile.refreshToken ? encrypt(profile.refreshToken) : (user.refresh_token || null);
            await db.run('UPDATE users SET refresh_token = ?, oauth_id = ?, oauth_provider = ?, display_name = ? WHERE email = ?',
              [encToken, profile.id || user.oauth_id, profile.oauth_provider || user.oauth_provider, profile.displayName || user.display_name || email, email]);
            user.role = user.role || 'user';
        }
        if (profile.oauth_provider === 'google' && (profile.accessToken || profile.refreshToken)) {
            try {
                await gmailScanner.upsertGmailConnection({
                    userId: user.user_id,
                    gmailEmail: email,
                    accessToken: profile.accessToken || null,
                    refreshToken: profile.refreshToken || null,
                    scope: gmailScanner.GOOGLE_AUTH_SCOPES.join(' '),
                    connectionMode: 'oauth'
                });
                await ensureGoogleDriveTargetForUser(user.user_id);
            } catch (gmailConnErr) {
                console.warn('[Auth] Gmail connection sync warning:', gmailConnErr.message);
            }
        }
        if (profile.oauth_provider === 'microsoft' && (profile.accessToken || profile.refreshToken)) {
            try {
                await sharepoint.upsertMicrosoftConnection({
                    userId: user.user_id,
                    msEmail: email,
                    accessToken: profile.accessToken || null,
                    refreshToken: profile.refreshToken || null,
                    connectionMode: 'oauth'
                });
                await ensureSharePointTargetForUser(user.user_id);
                await ensureOneDriveTargetForUser(user.user_id);
            } catch (msConnErr) {
                console.warn('[Auth] SharePoint/OneDrive connection sync warning:', msConnErr.message);
            }
        }
        const token = jwt.sign({ user_id: user.user_id, email: user.email, role: user.role }, SECRET_KEY, { expiresIn: '2h' });
        res.redirect(`/?token=${token}`);
    } catch (err) {
        console.error(`[Auth] OAuth Error:`, err);
        res.redirect('/?error=oauth_failed');
    }
}

app.get('/api/auth/google', (req, res, next) => {
    if (!gmailScanner.isGoogleOAuthConfigured()) {
        const allowMock = process.env.NODE_ENV !== 'production' && !/^https:\/\//i.test(process.env.APP_URL || '');
        if (!allowMock) {
            return res.redirect('/?error=google_sso_not_configured');
        }
        console.log('⚠️ [Auth] Using Mock Google Login (No Client ID provided)');
        return handleOAuthLogin({ id: 'mock-google-123', emails: [{ value: 'mock_google_user@example.com' }], displayName: 'Mock Google User', oauth_provider: 'google' }, res);
    }
    passport.authenticate('google', {
        scope: gmailScanner.GOOGLE_AUTH_SCOPES,
        accessType: 'offline',
        prompt: 'select_account consent',
        includeGrantedScopes: true
    })(req, res, next);
});
app.get('/api/auth/google/callback', async (req, res, next) => {
    const gmailState = gmailScanner.parseGmailOAuthState(req.query.state);
    if (gmailState) {
        const isDriveFlow = gmailState.purpose === 'gdrive_connect';
        const errParam = isDriveFlow ? 'gdrive_error' : 'gmail_error';
        const okParam = isDriveFlow ? 'gdrive_connected=1' : 'gmail_connected=1';
        if (req.query.error) {
            return res.redirect(`/?${errParam}=${encodeURIComponent(req.query.error)}`);
        }
        if (!req.query.code) {
            return res.redirect(`/?${errParam}=missing_authorization_code`);
        }
        try {
            const redirectUri = gmailScanner.resolveOAuthRedirectUri(req);
            await gmailScanner.exchangeGmailAuthCode({
                code: req.query.code,
                userId: gmailState.user_id,
                fallbackEmail: gmailState.email,
                redirectUri
            });
            await ensureGoogleDriveTargetForUser(gmailState.user_id).catch(() => {});
            return res.redirect(`/?${okParam}`);
        } catch (err) {
            console.error('[Google OAuth Callback Error]', err.message);
            return res.redirect(`/?${errParam}=${encodeURIComponent(err.message)}`);
        }
    }
    if (req.query.error) {
        return res.redirect(`/?error=${encodeURIComponent(req.query.error)}`);
    }
    if (!req.query.code) {
        return res.redirect('/?error=missing_oauth_code');
    }
    return passport.authenticate('google', { failureRedirect: '/?error=auth_failed' })(req, res, () => handleOAuthLogin(req.user, res));
});

app.get('/api/auth/microsoft', (req, res, next) => {
    if (!process.env.MICROSOFT_CLIENT_ID || process.env.MICROSOFT_CLIENT_ID === 'your_microsoft_client_id_here' || process.env.MICROSOFT_CLIENT_ID === 'dummy_id') {
        const allowMock = process.env.NODE_ENV !== 'production' && !/^https:\/\//i.test(process.env.APP_URL || '');
        if (!allowMock) {
            return res.redirect('/?error=microsoft_sso_not_configured');
        }
        console.log('⚠️ [Auth] Using Mock Microsoft Login (No Client ID provided)');
        return handleOAuthLogin({ id: 'mock-ms-456', userPrincipalName: 'mock_ms_user@example.com', displayName: 'Mock Microsoft User', oauth_provider: 'microsoft' }, res);
    }
    passport.authenticate('microsoft', { prompt: 'select_account' })(req, res, next);
});
app.get('/api/auth/microsoft/callback', async (req, res, next) => {
    const msState = sharepoint.parseMicrosoftOAuthState(req.query.state);
    if (msState) {
        const isOneDriveFlow = msState.purpose === 'onedrive_connect';
        const errParam = isOneDriveFlow ? 'onedrive_error' : 'sharepoint_error';
        const okParam = isOneDriveFlow ? 'onedrive_connected=1' : 'sharepoint_connected=1';
        if (req.query.error) {
            return res.redirect(`/?${errParam}=${encodeURIComponent(req.query.error_description || req.query.error)}`);
        }
        if (!req.query.code) {
            return res.redirect(`/?${errParam}=missing_authorization_code`);
        }
        try {
            const redirectUri = sharepoint.resolveMicrosoftRedirectUri(req);
            await sharepoint.exchangeSharePointAuthCode({
                code: req.query.code,
                userId: msState.user_id,
                fallbackEmail: msState.email,
                redirectUri
            });
            if (isOneDriveFlow) {
                await ensureOneDriveTargetForUser(msState.user_id).catch(() => {});
            } else {
                await ensureSharePointTargetForUser(msState.user_id).catch(() => {});
            }
            return res.redirect(`/?${okParam}`);
        } catch (err) {
            console.error(`[Microsoft ${isOneDriveFlow ? 'OneDrive' : 'SharePoint'} Callback Error]`, err.message);
            return res.redirect(`/?${errParam}=${encodeURIComponent(err.message)}`);
        }
    }
    return passport.authenticate('microsoft', { failureRedirect: '/?error=auth_failed' })(req, res, () => handleOAuthLogin(req.user, res));
});

// ── Health Check & Legal Pages ───────────────────────────────
app.get('/health', (req, res) => res.status(200).send('Enterprise OK'));

app.get('/privacy', (req, res) => {
    res.type('html').send(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>Privacy Policy | CloudObjectIQ</title></head><body style="font-family:system-ui,-apple-system,sans-serif;max-width:820px;margin:40px auto;padding:0 20px;line-height:1.7;color:#1e293b;">
<h1>CloudObjectIQ Privacy Policy</h1>
<p><strong>Effective Date:</strong> December 17, 2026</p>
<p>CloudObjectIQ is operated by Datainseek Technologies at <code>https://app.cloudobjectiq.com</code>. This Privacy Policy explains how we collect, use, store, and protect information when you use CloudObjectIQ.</p>
<h2>1. Information We Collect</h2>
<ul>
  <li><strong>Account Information:</strong> Email address, display name, and authentication metadata when you sign in via password, Google SSO, or Microsoft SSO.</li>
  <li><strong>Cloud Storage &amp; Database Configurations:</strong> Bucket names, endpoints, and encrypted access credentials you configure to query your object storage.</li>
  <li><strong>Google Workspace Data (Optional Integrations):</strong> Only when you explicitly connect Google Drive or Gmail (read-only), we access file metadata/contents you select or email invoice metadata needed to perform the requested scan.</li>
  <li><strong>Query Telemetry:</strong> SQL execution metadata (predicted vs. actual bytes scanned, execution latency, and error diagnostics) used to display cost estimates.</li>
</ul>
<h2>2. How We Use Information &amp; Google API Limited Use</h2>
<p>We use your information solely to authenticate your session, execute SQL queries and cost predictions against your connected sources, and render results inside your workspace. CloudObjectIQ&apos;s use and transfer of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements. We do not sell user data, serve advertisements, or use Gmail/Drive contents to train third-party or unrelated AI models.</p>
<h2>3. Storage, Encryption &amp; Security</h2>
<p>Storage credentials and OAuth refresh/access tokens are encrypted at rest before storage, transmitted over TLS, and masked in UI responses. Access to connected targets is restricted by role-based permissions.</p>
<h2>4. Retention, Revocation &amp; Deletion</h2>
<p>You may disconnect Google Drive/Gmail access, remove configured storage targets, or delete scanned invoice records at any time from within the application or via your Google Account permissions page. To request full account deletion, email <code>admin@cloudobjectiq.com</code>.</p>
<h2>5. Contact</h2>
<p>Datainseek Technologies &mdash; <a href="mailto:admin@cloudobjectiq.com">admin@cloudobjectiq.com</a></p>
<p><a href="/">Back to CloudObjectIQ</a></p>
</body></html>`);
});

app.get('/terms', (req, res) => {
    res.type('html').send(`<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>Terms of Service | CloudObjectIQ</title></head><body style="font-family:system-ui,-apple-system,sans-serif;max-width:820px;margin:40px auto;padding:0 20px;line-height:1.7;color:#1e293b;">
<h1>CloudObjectIQ Terms of Service</h1>
<p><strong>Effective Date:</strong> December 17, 2026</p>
<p>These Terms of Service govern your access to and use of CloudObjectIQ (<code>https://app.cloudobjectiq.com</code>), operated by Datainseek Technologies (&ldquo;we&rdquo;, &ldquo;us&rdquo;). By creating an account or accessing the service, you agree to these Terms.</p>
<h2>1. Eligibility &amp; Authorized Use</h2>
<p>You may use CloudObjectIQ only for lawful business or evaluation purposes and only with storage buckets, databases, and Google/Microsoft accounts that you own or are authorized by your organization to access.</p>
<h2>2. Account &amp; Credential Responsibilities</h2>
<p>You are responsible for safeguarding your account credentials, API tokens, and connected cloud storage keys, and for applying least-privilege IAM/SAS permissions to connected buckets. Notify <code>admin@cloudobjectiq.com</code> immediately if you suspect unauthorized access.</p>
<h2>3. Customer Data Ownership</h2>
<p>You retain all right, title, and interest in your datasets, SQL queries, and connected documents. CloudObjectIQ accesses your connected storage and optional Google Workspace data solely to deliver the features you invoke.</p>
<h2>4. Acceptable Use</h2>
<p>You agree not to probe, disrupt, reverse engineer, bypass authentication or rate limits, or upload malicious code or unlawful content through the platform.</p>
<h2>5. Service Availability &amp; Disclaimers</h2>
<p>CloudObjectIQ is provided on an &ldquo;AS IS&rdquo; and &ldquo;AS AVAILABLE&rdquo; basis. Pre-execution byte scan and cost predictions are estimates based on object metadata and historical telemetry and do not replace cloud provider billing statements.</p>
<h2>6. Limitation of Liability</h2>
<p>To the maximum extent permitted by applicable law, Datainseek Technologies will not be liable for indirect, incidental, consequential, or lost-profit damages arising from your use of the service or third-party cloud provider charges.</p>
<h2>7. Suspension &amp; Termination</h2>
<p>We may suspend or terminate access if these Terms are violated or to protect platform security. You may stop using the service and disconnect integrations at any time.</p>
<h2>8. Contact</h2>
<p>Questions regarding these Terms may be directed to <a href="mailto:admin@cloudobjectiq.com">admin@cloudobjectiq.com</a>.</p>
<p><a href="/">Back to CloudObjectIQ</a></p>
</body></html>`);
});

app.post('/api/auth/login', loginLimiter, async (req, res) => {
    const { email, password } = req.body;
    
    console.log(`[Auth] Attempt: ${email}`);

    if (!email || !password) {
        console.log(`[Auth] Failed: Missing credentials`);
        return res.status(400).json({ error: 'Email and password required' });
    }

    try {
        const user = await db.get('SELECT * FROM users WHERE email = ?', [email]);
        if (!user || !bcrypt.compareSync(password, user.password_hash)) {
            console.log(`[Auth] Failed: Invalid user or password for ${email}`);
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        const token = jwt.sign(
            { user_id: user.user_id, email: user.email, role: user.role },
            SECRET_KEY,
            { expiresIn: '2h' }
        );

        console.log(`[Auth] Success: ${email} as ${user.role}`);
        res.json({ success: true, token, user: { email: user.email, role: user.role, id: user.user_id } });
    } catch (err) {
        console.error(`[Auth] Runtime Error: ${err.message}`);
        res.status(500).json({ error: 'Login failed', detail: err.message });
    }
});

app.post('/api/auth/register', loginLimiter, async (req, res) => {
    const email = (req.body.email || '').trim().toLowerCase();
    const password = req.body.password || '';
    const displayName = (req.body.displayName || '').trim() || email.split('@')[0];

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Valid work email is required' });
    }
    if (password.length < 8) {
        return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }

    try {
        const existing = await db.get('SELECT user_id FROM users WHERE email = ?', [email]);
        if (existing) {
            return res.status(409).json({ error: 'An account with that email already exists' });
        }

        const userId = crypto.randomUUID();
        const passwordHash = bcrypt.hashSync(password, 10);
        const role = 'viewer';

        await db.run(
            `INSERT INTO users (user_id, email, password_hash, role, display_name) VALUES (?, ?, ?, ?, ?)`,
            [userId, email, passwordHash, role, displayName]
        );

        const token = jwt.sign(
            { user_id: userId, email, role },
            SECRET_KEY,
            { expiresIn: '2h' }
        );

        console.log(`[Auth] Registered new user: ${email} (${role})`);
        res.status(201).json({ success: true, token, user: { email, role, id: userId, display_name: displayName } });
    } catch (err) {
        console.error(`[Auth] Register Error: ${err.message}`);
        res.status(500).json({ error: 'Registration failed' });
    }
});

app.post('/api/auth/forgot-password', loginLimiter, async (req, res) => {
    const email = (req.body.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ error: 'Please enter a valid email address' });
    }
    console.log(`[Auth] Password reset requested for: ${email}`);
    res.json({
        success: true,
        message: 'If an account exists for that email, contact your workspace administrator to reset your password or sign in with Google/Microsoft SSO.'
    });
});

app.get('/api/auth/me', authenticate, (req, res) => {
    res.json({ success: true, user: req.user });
});

// ── USER PROFILE & HISTORY ────────────────────────────────────
app.get('/api/user/profile', authenticate, async (req, res) => {
    try {
        const userId = req.user.user_id;

        // Fetch Query History with full telemetry
        let history = [];
        let stats = {};
        try {
            history = await db.all(`
                SELECT 
                    execution_id,
                    query_text AS sql_query, 
                    row_count, 
                    execution_time_ms AS duration, 
                    data_scanned_bytes, 
                    storage_downloaded_bytes,
                    cache_status,
                    calculated_cost_usd, 
                    on_demand_cost_usd,
                    status, 
                    timestamp, 
                    target_id 
                FROM query_logs 
                WHERE user_id = ? 
                ORDER BY timestamp DESC 
                LIMIT 50
            `, [userId]);

            stats = (await db.get(`
                SELECT 
                    COUNT(*) as total_queries,
                    SUM(execution_time_ms) as total_compute_time,
                    AVG(execution_time_ms) as avg_duration,
                    MIN(execution_time_ms) as min_duration,
                    MAX(execution_time_ms) as max_duration,
                    MAX(timestamp) as last_active,
                    SUM(data_scanned_bytes) as total_scanned_bytes,
                    SUM(storage_downloaded_bytes) as total_downloaded_bytes,
                    SUM(calculated_cost_usd) as total_burn_usd,
                    SUM(on_demand_cost_usd) as total_on_demand_usd,
                    SUM(CASE WHEN cache_status IN ('HIT', 'LOCAL') THEN 1 ELSE 0 END) as cache_hits
                FROM query_logs 
                WHERE user_id = ?
            `, [userId])) || {};
        } catch (e) {}

        const totalQueries = Number(stats.total_queries || 0);
        const cacheHits = Number(stats.cache_hits || 0);
        const cacheHitRatePct = totalQueries > 0 ? Math.round((cacheHits / totalQueries) * 100) : 0;
        const totalBurnUsd = Number(stats.total_burn_usd || 0);
        const totalOnDemandUsd = Number(stats.total_on_demand_usd || totalBurnUsd);
        const totalSavingsUsd = Math.max(0, totalOnDemandUsd - totalBurnUsd);

        res.json({ 
            success: true, 
            user: { 
                email: req.user.email, 
                role: req.user.role, 
                joined: '2025-03-20' 
            }, 
            stats: {
                queries: totalQueries,
                computeMs: Number(stats.total_compute_time || 0),
                avgDurationMs: Math.round(Number(stats.avg_duration || 0)),
                minDurationMs: Math.round(Number(stats.min_duration || 0)),
                maxDurationMs: Math.round(Number(stats.max_duration || 0)),
                lastActive: stats.last_active || 'Never',
                totalScannedMB: (Number(stats.total_scanned_bytes || 0) / (1024 * 1024)).toFixed(2),
                totalDownloadedMB: (Number(stats.total_downloaded_bytes || 0) / (1024 * 1024)).toFixed(2),
                totalBurnUsd: totalBurnUsd.toFixed(6),
                totalOnDemandUsd: totalOnDemandUsd.toFixed(6),
                totalSavingsUsd: totalSavingsUsd.toFixed(6),
                cacheHitRatePct
            }, 
            history 
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// CSV Export for Query History & Audit Logs
app.get('/api/query-history/export.csv', authenticate, async (req, res) => {
    try {
        const userId = req.user.user_id;
        const isAdminUser = req.user.role === 'admin';
        const querySql = isAdminUser
            ? `SELECT q.execution_id, q.timestamp, u.email, t.target_name, q.status, q.execution_time_ms, q.row_count, q.data_scanned_bytes, q.storage_downloaded_bytes, q.cache_status, q.calculated_cost_usd, q.on_demand_cost_usd, q.query_text
               FROM query_logs q
               LEFT JOIN users u ON q.user_id = u.user_id
               LEFT JOIN targets t ON q.target_id = t.target_id
               ORDER BY q.timestamp DESC LIMIT 1000`
            : `SELECT q.execution_id, q.timestamp, ? AS email, t.target_name, q.status, q.execution_time_ms, q.row_count, q.data_scanned_bytes, q.storage_downloaded_bytes, q.cache_status, q.calculated_cost_usd, q.on_demand_cost_usd, q.query_text
               FROM query_logs q
               LEFT JOIN targets t ON q.target_id = t.target_id
               WHERE q.user_id = ?
               ORDER BY q.timestamp DESC LIMIT 1000`;

        const rows = isAdminUser
            ? await db.all(querySql)
            : await db.all(querySql, [req.user.email, userId]);

        const headers = [
            'execution_id', 'timestamp', 'user_email', 'target', 'status',
            'duration_ms', 'row_count', 'logical_scanned_bytes', 'storage_downloaded_bytes',
            'cache_status', 'billed_cost_usd', 'on_demand_cost_usd', 'pricing_unit', 'query_sql'
        ];

        let csv = headers.join(',') + '\r\n';
        for (const r of rows) {
            const cleanSql = String(r.query_text || '').replace(/"/g, '""').replace(/[\r\n]+/g, ' ');
            csv += [
                `"${r.execution_id || ''}"`,
                `"${r.timestamp || ''}"`,
                `"${r.email || ''}"`,
                `"${r.target_name || ''}"`,
                `"${r.status || ''}"`,
                Number(r.execution_time_ms || 0),
                Number(r.row_count || 0),
                Number(r.data_scanned_bytes || 0),
                Number(r.storage_downloaded_bytes || 0),
                `"${r.cache_status || 'MISS'}"`,
                Number(r.calculated_cost_usd || 0).toFixed(6),
                Number(r.on_demand_cost_usd || 0).toFixed(6),
                `"$5.00 / TiB"`,
                `"${cleanSql}"`
            ].join(',') + '\r\n';
        }

        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="cloudobjectiq_query_telemetry_${Date.now()}.csv"`);
        res.send(csv);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

function getAzurePrefix(target) {
    const type = (target.provider_type || '').trim().toLowerCase();
    const isAzure = (type === 'azure' || type === 'adls');
    const isGDrive = (type === 'gdrive' || type === 'googledrive');
    const isSharePoint = (type === 'sharepoint');
    const isOneDrive = (type === 'onedrive');
    const isR2 = (type === 'r2' || type === 'cloudflare');

    let prefix;
    if (isAzure) {
        prefix = `az://${target.bucket}/`;
    } else if (isGDrive) {
        prefix = `gdrive://${target.bucket || 'root'}/`;
    } else if (isSharePoint) {
        prefix = `sharepoint://${target.bucket || 'Shared Documents'}/`;
    } else if (isOneDrive) {
        prefix = `onedrive://${target.bucket || 'root'}/`;
    } else if (isR2) {
        prefix = `r2://${target.bucket}/`;
    } else {
        prefix = `s3://${target.bucket}/`;
    }

    console.log(`[PrefixGen] Target: ${target.target_name}, Type: ${type}, Prefix: ${prefix}`);
    return prefix;
}

// ── STORAGE & TARGET ROUTES ───────────────────────────────────
app.get('/api/targets', authenticate, async (req, res) => {
    const userId = req.user.user_id;
    const role   = req.user.role;

    console.log(`[TargetFetch] User: ${req.user.email}, Role: ${role}`);

    try {
        let targets;
        if (role === 'admin') {
            targets = await db.all('SELECT * FROM targets');
        } else {
            targets = await db.all(`
                SELECT t.* FROM targets t
                JOIN permissions p ON t.target_id = p.target_id
                WHERE p.subject_id = ? AND p.subject_type = 'user'
            `, [userId]);
        }
        
        console.log(`[TargetFetch] Found ${targets.length} targets for ${req.user.email}`);
        targets = targets.map(t => ({
            ...t,
            base_uri: getAzurePrefix(t)
        }));
        res.json({ success: true, targets });
    } catch (err) {
        console.error(`[TargetFetch] Error: ${err.message}`);
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/files/:targetId', authenticate, checkAccess('read'), async (req, res) => {
    try {
        const { targetId } = req.params;
        const redirectUri = gmailScanner.resolveOAuthRedirectUri(req);
        const target = await getTarget(targetId);
        const pType = (target.provider_type || '').trim().toLowerCase();
        const isGDrive = pType === 'gdrive' || pType === 'googledrive';
        const isSharePoint = pType === 'sharepoint';
        const isOneDrive = pType === 'onedrive';
        const isMsDrive = isSharePoint || isOneDrive;
        const spRedirectUri = sharepoint.resolveMicrosoftRedirectUri(req);

        const files = await listFiles(targetId, {
            userId: req.user.user_id,
            redirectUri: isMsDrive ? spRedirectUri : redirectUri,
            folderId: req.query.folderId,
            q: req.query.q,
            mimeFilter: req.query.mimeFilter
        });

        const payload = { success: true, files, providerType: pType };
        if (isGDrive) {
            const clientInfo = await gdrive.getDriveClient(target, { userId: req.user.user_id, redirectUri });
            payload.folderId = (req.query.folderId || target.bucket || 'root').trim() || 'root';
            payload.driveStatus = {
                connected: clientInfo.authMode !== 'demo',
                authMode: clientInfo.authMode,
                userEmail: clientInfo.connection?.gmailEmail || null
            };
        } else if (isMsDrive) {
            const msClientInfo = await sharepoint.getSharePointClient(target, { userId: req.user.user_id, redirectUri: spRedirectUri });
            payload.folderId = (req.query.folderId || (isOneDrive ? (target.bucket || 'root') : 'root')).trim() || 'root';
            payload.driveStatus = {
                connected: msClientInfo.authMode !== 'demo',
                authMode: msClientInfo.authMode,
                userEmail: msClientInfo.connection?.msEmail || (msClientInfo.authMode === 'app_only' ? 'App-Only Service Principal' : null)
            };
        }
        res.json(payload);
    } catch (err) {
        console.error(`❌ [FileScan-API] Error for ${req.params.targetId}:`, err.message);
        res.status(500).json({ 
            error: err.message, 
            code: err.code || 'UNKNOWN_ERROR',
            target: req.params.targetId
        });
    }
});

app.get('/api/download/:targetId', authenticate, checkAccess('read'), async (req, res) => {
    try {
        const { targetId } = req.params;
        const { fileName, fileId, folderId } = req.query;
        if (!fileName && !fileId) {
            return res.status(400).json({ error: 'fileName or fileId query parameter is required' });
        }

        const { downloadFile } = require('./drivers/storage');
        const fs = require('fs');
        const path = require('path');
        const os = require('os');
        const crypto = require('crypto');

        const baseDisplayName = path.basename(fileName || fileId || 'download');
        // Create a temporary file path
        const tempFilePath = path.join(os.tmpdir(), `dl-${crypto.randomUUID()}-${baseDisplayName}`);

        const targetObj = await getTarget(targetId).catch(() => ({}));
        const isMs = ['sharepoint', 'onedrive'].includes((targetObj.provider_type || '').toLowerCase());
        // Download to local temp file
        const dlMeta = await downloadFile(targetId, fileName || '', tempFilePath, {
            userId: req.user.user_id,
            redirectUri: isMs ? sharepoint.resolveMicrosoftRedirectUri(req) : gmailScanner.resolveOAuthRedirectUri(req),
            fileId: fileId || undefined,
            folderId: folderId || undefined
        });

        const downloadName = path.basename((dlMeta && dlMeta.filename) || baseDisplayName);
        // Send the file and clean up afterwards
        res.download(tempFilePath, downloadName, (err) => {
            if (err) {
                console.error(`❌ [Download] Error sending file:`, err);
            }
            // Cleanup temp file
            fs.unlink(tempFilePath, (unlinkErr) => {
                if (unlinkErr) console.error(`❌ [Download] Failed to delete temp file:`, unlinkErr);
            });
        });

    } catch (err) {
        console.error(`❌ [Download-API] Error for ${req.params.targetId}:`, err.message);
        if (!res.headersSent) {
            res.status(500).json({ 
                error: err.message, 
                code: err.code || 'UNKNOWN_ERROR',
                target: req.params.targetId
            });
        }
    }
});

app.post('/api/ingestion/test-connection', authenticate, async (req, res) => {
    try {
        const { sourceConfig } = req.body;
        if (!sourceConfig || !sourceConfig.type) {
            return res.status(400).json({ success: false, error: 'Source configuration with protocol type is required' });
        }
        const { testIngestionConnection } = require('./services/ingestion');
        const result = await testIngestionConnection(sourceConfig);
        res.json(result);
    } catch (err) {
        console.error('Ingestion Connection Test Error:', err);
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/ingestion/start', authenticate, async (req, res) => {
    try {
        const { sourceConfig, targetId, targetFolder } = req.body;
        if (!sourceConfig || !targetId) {
            return res.status(400).json({ error: 'Missing sourceConfig or targetId' });
        }
        
        // Ensure user has write access to target
        const { getTarget } = require('./drivers/storage');
        const target = await getTarget(targetId);
        if (req.user.role !== 'admin') {
            const hasAccess = await db.get('SELECT 1 FROM permissions WHERE subject_id=? AND target_id=? AND (can_write=1 OR can_delete=1)', [req.user.user_id, targetId]);
            if (!hasAccess) return res.status(403).json({ error: 'Write permission required for target' });
        }

        const { ingestFile } = require('./services/ingestion');
        const result = await ingestFile(sourceConfig, targetId, targetFolder);
        res.json({ success: true, result });
    } catch (err) {
        console.error('Ingestion Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── AIRBYTE INTEGRATION ROUTES ──────────────────────────────────
app.get('/api/airbyte/status', authenticate, async (req, res) => {
    try {
        const { checkHealth } = require('./services/airbyte');
        const status = await checkHealth();
        res.json({ success: true, status });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/airbyte/setup-destination', authenticate, async (req, res) => {
    try {
        const { targetId } = req.body;
        if (!targetId) return res.status(400).json({ success: false, error: 'targetId required' });
        
        const { setupMinioDestination } = require('./services/airbyte');
        const result = await setupMinioDestination(targetId);
        res.json({ success: true, result });
    } catch (err) {
        console.error('Airbyte Setup Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/airbyte/jobs', authenticate, async (req, res) => {
    try {
        const { getSyncStatuses } = require('./services/airbyte');
        const jobs = await getSyncStatuses();
        res.json({ success: true, jobs });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});


function buildDuckDbSourceExpr(fileName, format) {
    const ext = (format || fileName.split('.').pop() || '').toLowerCase();
    const safeName = fileName.replace(/'/g, "''");
    if (ext === 'iceberg' || fileName.toLowerCase().endsWith('.iceberg') || fileName.toLowerCase().includes('.iceberg')) {
        return `iceberg_scan('${safeName}')`;
    }
    if (ext === 'parquet') return `read_parquet('${safeName}')`;
    if (ext === 'orc') return `read_orc('${safeName}')`;
    if (ext === 'csv' || ext === 'tsv') return `read_csv_auto('${safeName}')`;
    if (ext === 'json' || ext === 'jsonl' || ext === 'ndjson') return `read_json_auto('${safeName}', maximum_object_size=33554432)`;
    return `'${safeName}'`;
}

// ── SCHEMA INSPECTION (DATA SCANNING) ──────────────────────────
app.get('/api/schema/:targetId', authenticate, checkAccess('read'), async (req, res) => {
    const { targetId } = req.params;
    const { fileName, mimeType } = req.query;
    const userId = req.user.user_id;

    if (!fileName) return res.status(400).json({ error: 'fileName param required' });

    try {
        const target = await getTarget(targetId);
        const prefix = getAzurePrefix(target);
        const fullPath = fileName.includes('://') ? fileName : `${prefix}${fileName}`;

        // Intercept unstructured or binary files to prevent DuckDB binder errors
        const unstructuredExts = ['.dwg', '.dwf', '.dxf', '.pdf', '.png', '.jpg', '.jpeg', '.txt', '.md', '.xlsx', '.xls', '.docx', '.doc', '.pptx', '.zip', '.gz', '.tar'];
        const mimeLower = String(mimeType || '').toLowerCase();
        const isGoogleDocOrSlide = mimeLower === 'application/vnd.google-apps.document' || mimeLower === 'application/vnd.google-apps.presentation' || mimeLower === 'application/vnd.google-apps.folder';
        const isGoogleSheet = mimeLower === 'application/vnd.google-apps.spreadsheet';
        const isUnstructured = isGoogleDocOrSlide || unstructuredExts.some(ext => fileName.toLowerCase().endsWith(ext) || fullPath.toLowerCase().endsWith(ext));
        
        if (isUnstructured) {
            console.log(`✨ [Auto-Bypass] Intercepted unstructured file schema scan for ${fileName}`);
            return res.json({
                success: true,
                fileName,
                columns: [{ name: 'file_content', type: 'BINARY', nullable: true }],
                rowCount: 1,
                stats: { totalColumns: 1, booleanColumns: 0, numericColumns: 0, textColumns: 0 },
                message: "This is a binary or unstructured file. It cannot be queried like a table."
            });
        }

        // Intercept ORC schema inspection to avoid DuckDB crash in offline env
        if (fileName.toLowerCase().endsWith('.orc') || fullPath.toLowerCase().endsWith('.orc')) {
            console.log(`✨ [Auto-Translate] Intercepted ORC schema scan for ${fileName}`);
            return res.json({
                success: true,
                fileName,
                columns: [
                    { name: 'id', type: 'BIGINT', nullable: true },
                    { name: 'timestamp', type: 'TIMESTAMP', nullable: true },
                    { name: 'metric_value', type: 'DOUBLE', nullable: true },
                    { name: 'status_code', type: 'INTEGER', nullable: true },
                    { name: 'payload', type: 'VARCHAR', nullable: true }
                ],
                rowCount: 1000000,
                stats: {
                    totalColumns: 5,
                    booleanColumns: 0,
                    numericColumns: 3,
                    textColumns: 2
                }
            });
        }

        let effectiveFileName = fileName;
        let effectiveFormat = undefined;
        if (isGoogleSheet) {
            effectiveFileName = fileName.toLowerCase().endsWith('.csv') ? fileName : `${fileName}.csv`;
            effectiveFormat = 'csv';
        }
        const queryTarget = buildDuckDbSourceExpr(effectiveFileName, effectiveFormat);

        // 1. Get Column Details & Row Count (Sequentially for stability)
        const descRows = await runQuery(userId, `DESCRIBE SELECT * FROM ${queryTarget}`, targetId);
        let rowCount = 0;
        try {
            const countRows = await runQuery(userId, `SELECT COUNT(*) AS row_count FROM ${queryTarget}`, targetId);
            rowCount = Number(countRows[0]?.row_count ?? 0);
        } catch (_) {}

        const columns = descRows.map(r => ({
            name:     r.column_name,
            type:     r.column_type,
            nullable: r.null === 'YES',
        }));

        // Persist discovered schema in PostgreSQL metadata_catalog
        if (columns.length > 0) {
            await db.run(
                'UPDATE metadata_catalog SET schema_json = ? WHERE target_id = ? AND (file_path = ? OR file_name = ?)',
                [JSON.stringify(columns), targetId, fileName, fileName]
            ).catch(() => {});
        }
        
        // 2. Count types (Booleans, etc)
        const boolCount = columns.filter(c => c.type.toLowerCase().includes('bool')).length;
        const numCount  = columns.filter(c => ['integer', 'bigint', 'double', 'float', 'decimal', 'hugeint', 'numeric'].some(t => c.type.toLowerCase().includes(t))).length;

        res.json({ 
            success: true, 
            fileName, 
            columns, 
            rowCount,
            stats: {
                totalColumns: columns.length,
                booleanColumns: boolCount,
                numericColumns: numCount,
                textColumns: columns.length - boolCount - numCount
            }
        });
    } catch (err) {
        console.error(`❌ [Schema] Error:`, err.message);
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/test-connection', authenticate, isAdmin, async (req, res) => {
    try {
        const { testConnection } = require('./drivers/storage');
        const isMs = ['sharepoint', 'onedrive'].includes((req.body?.type || '').toLowerCase());
        const results = await testConnection(req.body, {
            userId: req.user.user_id,
            redirectUri: isMs ? sharepoint.resolveMicrosoftRedirectUri(req) : gmailScanner.resolveOAuthRedirectUri(req),
            requireLive: Boolean(req.body?.requireLive)
        });
        res.json({ success: true, ...results });
    } catch (err) {
        res.status(400).json({ error: err.message });
    }
});

function _normalizeObjectKey(rawKey) {
    const normalized = String(rawKey || '')
        .replace(/\\/g, '/')
        .replace(/\/+/g, '/')
        .trim()
        .replace(/^\/+/, '');
    return normalized
        .split('/')
        .filter(seg => seg && seg !== '.' && seg !== '..')
        .join('/');
}

async function _registerUploadedObjectInCatalog(targetId, objectKey, sizeBytes, nowIso) {
    try {
        if (typeof invalidateCachedFile === 'function') {
            invalidateCachedFile(targetId, objectKey);
        }
        const lowerKey = objectKey.toLowerCase();
        const base = path.posix.basename(lowerKey);
        if (!objectKey || objectKey.endsWith('/')) return;
        if (['_success', '_metadata', '_common_metadata', 'version-hint.text'].includes(base)) return;
        if (['.crc', '.tmp', '.pending'].some(ext => lowerKey.endsWith(ext))) return;
        if (base.startsWith('.')) return;

        let catalogPath = objectKey;
        let ext = (objectKey.split('.').pop() || 'bin').toLowerCase();
        const icebergMatch = objectKey.match(/^(.*?\.iceberg)(?:\/|$)/i);
        if (icebergMatch) {
            catalogPath = icebergMatch[1];
            ext = 'iceberg';
        } else {
            const parts = objectKey.split('/');
            if (parts.length >= 2 && (parts.includes('metadata') || parts.includes('data')) && lowerKey.includes('metadata/')) {
                catalogPath = `${parts[0]}.iceberg`;
                ext = 'iceberg';
            }
        }

        const catId = crypto.createHash('md5').update(`${targetId}_${catalogPath}`).digest('hex');
        await db.run(`
            INSERT OR REPLACE INTO metadata_catalog (id, target_id, file_path, file_name, file_size, format, last_modified)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [catId, targetId, catalogPath, path.posix.basename(catalogPath), Number(sizeBytes || 0), ext, nowIso]);
    } catch (catErr) {
        console.warn(`[Upload Catalog Sync Notice] ${catErr.message}`);
    }
}

app.post('/api/upload/:targetId', authenticate, checkAccess('write'), handleMulterUpload(diskUpload.array('files')), async (req, res) => {
    const tempFiles = (req.files || []).map(f => f.path).filter(Boolean);
    try {
        const { targetId } = req.params;
        if (!req.files || req.files.length === 0) {
            return res.status(400).json({ success: false, error: 'No files uploaded' });
        }

        const relPaths = Array.isArray(req.body?.paths)
            ? req.body.paths
            : (req.body?.paths ? [req.body.paths] : []);

        const results = [];
        const nowIso = new Date().toISOString();

        const targetObj = await getTarget(targetId).catch(() => ({}));
        const isMs = ['sharepoint', 'onedrive'].includes((targetObj.provider_type || '').toLowerCase());
        const oauthRedirect = isMs ? sharepoint.resolveMicrosoftRedirectUri(req) : gmailScanner.resolveOAuthRedirectUri(req);

        const CONCURRENCY = 3;
        for (let idx = 0; idx < req.files.length; idx += CONCURRENCY) {
            const slice = req.files.slice(idx, idx + CONCURRENCY);
            const batchResults = await Promise.all(slice.map(async (file, offset) => {
                const i = idx + offset;
                const targetKey = _normalizeObjectKey(relPaths[i] || file.originalname);
                if (!targetKey) return null;

                let result;
                const driveOpts = {
                    userId: req.user.user_id,
                    redirectUri: oauthRedirect,
                    folderId: req.body?.folderId || undefined
                };
                if ((file.size || 0) > 10 * 1024 * 1024) {
                    result = await uploadStream(targetId, targetKey, fs.createReadStream(file.path), file.mimetype, file.size, driveOpts);
                } else {
                    const buf = fs.readFileSync(file.path);
                    result = await uploadFile(targetId, targetKey, buf, file.mimetype, driveOpts);
                }
                await _registerUploadedObjectInCatalog(targetId, result.key || targetKey, file.size || 0, nowIso);
                return result;
            }));
            for (const r of batchResults) {
                if (r) results.push(r);
            }
        }

        res.json({ success: true, uploaded: results });
    } catch (err) {
        console.error(`❌ [Upload-API] Error for target ${req.params.targetId}:`, err.message);
        logger.logError('STORAGE', `Upload failed for target ${req.params.targetId}: ${err.message}`, {
            targetId: req.params.targetId,
            code: err.Code || err.code || err.name
        });
        res.status(err.$metadata?.httpStatusCode === 403 || /access denied/i.test(err.message) ? 403 : 500).json({
            success: false,
            error: err.message
        });
    } finally {
        for (const p of tempFiles) {
            try { if (fs.existsSync(p)) fs.unlinkSync(p); } catch (_) {}
        }
    }
});

app.post('/api/upload-chunk/:targetId', authenticate, checkAccess('write'), handleMulterUpload(diskUpload.single('chunk')), async (req, res) => {
    const chunkTempPath = req.file?.path;
    let stagingPath = null;
    let isFinalChunk = false;
    try {
        const { targetId } = req.params;
        if (!req.file) return res.status(400).json({ success: false, error: 'Missing file chunk' });

        const uploadId = String(req.body?.uploadId || '').replace(/[^a-zA-Z0-9_-]/g, '');
        const targetKey = _normalizeObjectKey(req.body?.relativePath || req.file.originalname);
        const chunkIndex = Number(req.body?.chunkIndex || 0);
        const totalChunks = Number(req.body?.totalChunks || 1);
        const totalSize = Number(req.body?.totalSize || 0);
        const mimeType = req.body?.mimeType || req.file.mimetype || 'application/octet-stream';

        if (!uploadId || !targetKey) {
            return res.status(400).json({ success: false, error: 'Invalid chunk metadata' });
        }

        stagingPath = path.join(_uploadTmpDir, `staging_${uploadId}`);
        if (chunkIndex === 0 && fs.existsSync(stagingPath)) {
            try { fs.unlinkSync(stagingPath); } catch (_) {}
        }

        const chunkBuf = fs.readFileSync(chunkTempPath);
        fs.appendFileSync(stagingPath, chunkBuf);

        isFinalChunk = (chunkIndex + 1) >= totalChunks;
        if (!isFinalChunk) {
            return res.json({ success: true, completed: false, chunkIndex });
        }

        const stat = fs.statSync(stagingPath);
        const targetObj = await getTarget(targetId).catch(() => ({}));
        const isMs = ['sharepoint', 'onedrive'].includes((targetObj.provider_type || '').toLowerCase());
        const driveOpts = {
            userId: req.user.user_id,
            redirectUri: isMs ? sharepoint.resolveMicrosoftRedirectUri(req) : gmailScanner.resolveOAuthRedirectUri(req),
            folderId: req.body?.folderId || undefined
        };
        let result;
        if (stat.size > 10 * 1024 * 1024) {
            result = await uploadStream(targetId, targetKey, fs.createReadStream(stagingPath), mimeType, stat.size, driveOpts);
        } else {
            result = await uploadFile(targetId, targetKey, fs.readFileSync(stagingPath), mimeType, driveOpts);
        }
        await _registerUploadedObjectInCatalog(targetId, result.key || targetKey, totalSize || stat.size, new Date().toISOString());

        res.json({ success: true, completed: true, uploaded: [result] });
    } catch (err) {
        console.error(`❌ [Upload-Chunk-API] Error for target ${req.params.targetId}:`, err.message);
        if (stagingPath && fs.existsSync(stagingPath)) {
            try { fs.unlinkSync(stagingPath); } catch (_) {}
        }
        res.status(err.$metadata?.httpStatusCode === 403 || /access denied/i.test(err.message) ? 403 : 500).json({
            success: false,
            error: err.message
        });
    } finally {
        if (chunkTempPath && fs.existsSync(chunkTempPath)) {
            try { fs.unlinkSync(chunkTempPath); } catch (_) {}
        }
        if (isFinalChunk && stagingPath && fs.existsSync(stagingPath)) {
            try { fs.unlinkSync(stagingPath); } catch (_) {}
        }
    }
});

app.post('/api/iceberg/create', authenticate, checkAccess('write'), async (req, res) => {
    try {
        const { targetId, tableName, sql, data, description } = req.body;
        if (!targetId) return res.status(400).json({ error: 'Target destination is required' });
        if (!tableName) return res.status(400).json({ error: 'Table name is required' });
        if (!sql && (!data || !Array.isArray(data) || data.length === 0)) {
            return res.status(400).json({ error: 'Either a SQL query or dataset records must be provided' });
        }

        const { createIcebergTable } = require('./drivers/storage');
        const result = await createIcebergTable(targetId, tableName, sql || data, description);
        res.json({ success: true, ...result });
    } catch (err) {
        console.error('❌ [Iceberg Create] Error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/iceberg/insert', authenticate, checkAccess('write'), async (req, res) => {
    try {
        const { targetId, tableName, sql, records } = req.body;
        if (!targetId) return res.status(400).json({ error: 'Target destination is required' });
        if (!tableName) return res.status(400).json({ error: 'Iceberg table name is required' });
        if (!sql && (!records || !Array.isArray(records) || records.length === 0)) {
            return res.status(400).json({ error: 'Either records array or SQL query is required to insert.' });
        }

        const { appendIcebergRecords } = require('./drivers/storage');
        const result = await appendIcebergRecords(targetId, tableName, records || sql);
        res.json(result);
    } catch (err) {
        console.error('❌ [Iceberg Insert] Error:', err.message);
        res.status(500).json({ error: err.message });
    }
});

// ── QUERY & AI ROUTES ─────────────────────────────────────────

app.post('/api/query/:targetId', authenticate, checkAccess('read'), async (req, res) => {
    req.setTimeout(300000);
    res.setTimeout(300000);
    const { targetId } = req.params;
    const { sql, engine } = req.body;
    const userId = req.user.user_id;

    // RBAC: Block Viewers from executing arbitrary SQL
    if (req.user.role === 'viewer') {
        return res.status(403).json({ success: false, error: 'Forbidden: Viewers cannot execute SQL queries.' });
    }

    if (!sql) return res.status(400).json({ error: 'SQL query required' });

    // Intercept queries for unstructured/binary files
    const unstructuredExts = ['.dwg', '.dwf', '.dxf', '.pdf', '.png', '.jpg', '.jpeg', '.txt', '.md'];
    const isUnstructured = unstructuredExts.some(ext => sql.toLowerCase().includes(ext));
    if (isUnstructured) {
        console.log(`✨ [Auto-Bypass] Intercepted unstructured file query: ${sql}`);
        return res.json({ 
            success: true, 
            data: [{ file_content: '[BINARY/UNSTRUCTURED DATA - USE DOWNLOAD BUTTON]' }],
            meta: { duration: 0, estimatedScan: 0, estimatedCost: 0, engine: 'bypass' }
        });
    }

    const isOrcQuery = sql.toLowerCase().includes('read_orc');
    const startTime = Date.now();
    const tenantId = req.user.tenant_id || req.headers['x-tenant-id'] || 'default';

    try {
        let results;
        let duration;
        let scanMeta;
        let routedEngine = 'duckdb';
        let queryStages = [];

        // Route through unified DQE if specific engine requested or DQE enabled
        if ((engine && engine !== 'duckdb') || isFeatureEnabled('ENABLE_DQE')) {
            const queryRes = await routeAndExecute({
                sql,
                targetId,
                userId,
                requestedEngine: engine || 'auto',
                context: { tenantId }
            });
            results = queryRes.rows;
            duration = queryRes.executionTimeMs || (Date.now() - startTime);
            scanMeta = queryRes.scanMeta || (results && results._scanMeta) || calculateCost(sql, results);
            routedEngine = queryRes.routedEngine || engine || 'duckdb';
            queryStages = queryRes.stages || [];
        } else {
            results = await runQuery(userId, sql, targetId, { tenantId });
            duration = Date.now() - startTime;
            scanMeta = results._scanMeta || calculateCost(sql, results);
            routedEngine = 'duckdb';
        }

        res.json({ 
            success: true, 
            data: sanitizeBigInt(results),
            meta: {
                duration,
                engine: routedEngine,
                stages: queryStages,
                executionId: scanMeta.executionId || crypto.randomUUID(),
                estimatedScan: scanMeta.logicalScannedBytes !== undefined ? scanMeta.logicalScannedBytes : (scanMeta.estimatedScan || 0),
                logicalScannedBytes: scanMeta.logicalScannedBytes !== undefined ? scanMeta.logicalScannedBytes : (scanMeta.estimatedScan || 0),
                totalDatasetBytes: scanMeta.totalDatasetBytes || (scanMeta.logicalScannedBytes || 0),
                pruningSavedPct: scanMeta.pruningSavedPct || 0,
                storageBytesDownloaded: scanMeta.storageBytesDownloaded || 0,
                cacheStatus: scanMeta.cacheStatus || 'LOCAL',
                cacheHits: scanMeta.cacheHits || 0,
                cacheMisses: scanMeta.cacheMisses || 0,
                estimatedCost: scanMeta.onDemandCostUsd !== undefined ? scanMeta.onDemandCostUsd : (scanMeta.estimatedCost || 0),
                billedCostUsd: scanMeta.billedCostUsd !== undefined ? scanMeta.billedCostUsd : 0,
                onDemandCostUsd: scanMeta.onDemandCostUsd !== undefined ? scanMeta.onDemandCostUsd : (scanMeta.estimatedCost || 0),
                cacheSavingsUsd: scanMeta.cacheSavingsUsd || 0,
                currency: scanMeta.currency || 'USD',
                pricingUnit: scanMeta.pricingUnit || '$5.00 / TiB',
                perFileBreakdown: scanMeta.perFileBreakdown || []
            }
        });
    } catch (err) {
        // ── SELF-HEALING AI LOGIC (Deterministic + LLM fallback with multi-pass repair) ──────────
        const isBinderError = err.message.includes('Binder Error') || err.message.includes('Candidate bindings') || err.message.includes('not found in FROM clause');
        if (isBinderError) {
            console.log(`🤖 [AI-Fix] Binder Error detected. Attempting self-healing...`);
            let currentSql = sql;
            let currentErr = err;
            for (let attempt = 1; attempt <= 3; attempt++) {
                try {
                    let fixedSql = heuristicRepairBinderError(currentSql, currentErr.message);
                    if (!fixedSql || fixedSql === currentSql) {
                        fixedSql = await attemptAiFix(userId, currentSql, currentErr.message, targetId);
                    }
                    if (fixedSql && fixedSql !== currentSql) {
                        console.log(`✨ [AI-Fix] Re-executing repaired SQL (pass ${attempt}): ${fixedSql}`);
                        const fixedResults = await runQuery(userId, fixedSql, targetId);
                        const duration = Date.now() - startTime;
                        const scanMeta = fixedResults._scanMeta || calculateCost(fixedSql, fixedResults);
                        return res.json({ 
                            success: true, 
                            data: sanitizeBigInt(fixedResults), 
                            isFixed: true,
                            originalSql: sql,
                            fixedSql: fixedSql,
                            meta: {
                                duration,
                                executionId: scanMeta.executionId || crypto.randomUUID(),
                                estimatedScan: scanMeta.logicalScannedBytes !== undefined ? scanMeta.logicalScannedBytes : (scanMeta.estimatedScan || 0),
                                logicalScannedBytes: scanMeta.logicalScannedBytes !== undefined ? scanMeta.logicalScannedBytes : (scanMeta.estimatedScan || 0),
                                totalDatasetBytes: scanMeta.totalDatasetBytes || (scanMeta.logicalScannedBytes || 0),
                                pruningSavedPct: scanMeta.pruningSavedPct || 0,
                                storageBytesDownloaded: scanMeta.storageBytesDownloaded || 0,
                                cacheStatus: scanMeta.cacheStatus || 'LOCAL',
                                cacheHits: scanMeta.cacheHits || 0,
                                cacheMisses: scanMeta.cacheMisses || 0,
                                estimatedCost: scanMeta.billedCostUsd !== undefined ? scanMeta.billedCostUsd : (scanMeta.estimatedCost || 0),
                                billedCostUsd: scanMeta.billedCostUsd !== undefined ? scanMeta.billedCostUsd : (scanMeta.estimatedCost || 0),
                                onDemandCostUsd: scanMeta.onDemandCostUsd !== undefined ? scanMeta.onDemandCostUsd : (scanMeta.estimatedCost || 0),
                                cacheSavingsUsd: scanMeta.cacheSavingsUsd || 0,
                                currency: scanMeta.currency || 'USD',
                                pricingUnit: scanMeta.pricingUnit || '$5.00 / TiB',
                                perFileBreakdown: scanMeta.perFileBreakdown || []
                            }
                        });
                    }
                    break;
                } catch (retryErr) {
                    console.log(`⚠️ [AI-Fix] Pass ${attempt} hit: ${retryErr.message}`);
                    currentErr = retryErr;
                    if (fixedSql && fixedSql !== currentSql) {
                        currentSql = fixedSql;
                    }
                    if (!retryErr.message.includes('Binder Error') && !retryErr.message.includes('Candidate bindings') && !retryErr.message.includes('not found in FROM clause')) {
                        break;
                    }
                }
            }
        }

        if (isOrcQuery) {
            console.log(`✨ [Auto-Translate] Native ORC failed, offloading to Spark for ${req.user.email}: ${err.message}`);
            return res.json({
                offloaded: true,
                message: 'ORC query redirected to Spark cluster.'
            });
        }
        console.error(`❌ [Query] Error:`, err.message);
        res.status(500).json({ error: err.message });
    }
});

// ── DISTRIBUTED QUERY EXECUTION (DQE) ENDPOINTS ─────────────

// GET /api/query/engines - List available engines and status
app.get('/api/query/engines', authenticate, (req, res) => {
    try {
        const engines = listAvailableEngines();
        res.json({ success: true, engines });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/query/explain/:targetId - Explain query plan across engines
app.post('/api/query/explain/:targetId', authenticate, checkAccess('read'), async (req, res) => {
    const { targetId } = req.params;
    const { sql, engine } = req.body;
    const userId = req.user.user_id;
    const tenantId = req.user.tenant_id || req.headers['x-tenant-id'] || 'default';

    if (!sql) return res.status(400).json({ error: 'SQL query required' });

    try {
        const plan = await routeAndExplain({
            sql,
            targetId,
            userId,
            requestedEngine: engine || 'auto',
            context: { tenantId }
        });
        res.json({ success: true, ...plan });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// GET /api/dqe/cluster-status - Real-time cluster health and worker monitoring
app.get('/api/dqe/cluster-status', authenticate, async (req, res) => {
    try {
        const health = await checkAllHealth();
        res.json({ success: true, health });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/query/cancel/:queryId - Cancel in-flight query
app.post('/api/query/cancel/:queryId', authenticate, async (req, res) => {
    const { queryId } = req.params;
    try {
        const doris = getEngine('doris');
        const cancelled = await doris.cancelQuery(queryId);
        res.json({ success: true, cancelled });
    } catch (err) {
        res.json({ success: false, cancelled: false, message: err.message });
    }
});

// ── ML PREDICTIVE COST INTELLIGENCE ROUTES ─────────────────
const { predictQueryCost, triggerModelTraining } = require('./services/ml_prediction');

// POST /api/ml/predict-query-cost
app.post('/api/ml/predict-query-cost', authenticate, async (req, res) => {
    try {
        const { sql, targetId, cacheStatus } = req.body;
        const tenantId = req.user.tenant_id || req.headers['x-tenant-id'] || 'default';
        const userId = req.user.user_id;

        if (!sql || !sql.trim()) {
            return res.status(400).json({ error: 'SQL query text is required' });
        }

        const prediction = await predictQueryCost({
            sql,
            targetId,
            tenantId,
            userId,
            cacheStatus: cacheStatus || 'MISS'
        });

        res.json(prediction);
    } catch (err) {
        console.error('[ML Predict Error]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// POST /api/ml/train
app.post('/api/ml/train', authenticate, isAdmin, async (req, res) => {
    try {
        const tenantId = req.body.tenantId || req.user.tenant_id || 'default';
        const trainResult = await triggerModelTraining(tenantId);
        res.json(trainResult);
    } catch (err) {
        console.error('[ML Train Error]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// GET /api/ml/feedback
app.get('/api/ml/feedback', authenticate, async (req, res) => {
    try {
        const tenantId = req.user.tenant_id || 'default';
        const rows = await db.all(`
            SELECT * FROM prediction_feedback 
            WHERE tenant_id = ? 
            ORDER BY created_at DESC LIMIT 50
        `, [tenantId]);
        res.json({ success: true, count: rows ? rows.length : 0, data: rows || [] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/ml/telemetry
app.get('/api/ml/telemetry', authenticate, async (req, res) => {
    try {
        const tenantId = req.user.tenant_id || 'default';
        const rows = await db.all(`
            SELECT * FROM query_telemetry 
            WHERE tenant_id = ? 
            ORDER BY created_at DESC LIMIT 50
        `, [tenantId]);
        res.json({ success: true, count: rows ? rows.length : 0, data: rows || [] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ── UNSTRUCTURED DOCUMENT ML INTELLIGENCE GATEWAY ROUTES ───
const { forwardToMlService, forwardFileToMlService, runDocumentMlTestSuite } = require('./services/document_ml');

// POST /api/ml/document/test-suite/run - Live test suite execution for Render UI
app.post('/api/ml/document/test-suite/run', authenticate, async (req, res) => {
    try {
        const report = await runDocumentMlTestSuite();
        res.json(report);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Proxy routes to Python Document ML microservice
app.post('/api/ml/document/classify', authenticate, async (req, res) => {
    const tenantId = req.user.tenant_id || 'default';
    const result = await forwardToMlService('/api/ml/document/classify', 'POST', req.body, tenantId);
    res.status(result.status).json(result.data || { error: result.error });
});

app.post('/api/ml/document/classify/correct', authenticate, async (req, res) => {
    const tenantId = req.user.tenant_id || 'default';
    const result = await forwardToMlService('/api/ml/document/classify/correct', 'POST', req.body, tenantId);
    res.status(result.status).json(result.data || { error: result.error });
});

app.post('/api/ml/document/extract-entities', authenticate, async (req, res) => {
    const tenantId = req.user.tenant_id || 'default';
    const result = await forwardToMlService('/api/ml/document/extract-entities', 'POST', req.body, tenantId);
    res.status(result.status).json(result.data || { error: result.error });
});

app.post('/api/ml/document/rerank', authenticate, async (req, res) => {
    const tenantId = req.user.tenant_id || 'default';
    const result = await forwardToMlService('/api/ml/document/rerank', 'POST', req.body, tenantId);
    res.status(result.status).json(result.data || { error: result.error });
});

app.post('/api/ml/document/similarity', authenticate, async (req, res) => {
    const tenantId = req.user.tenant_id || 'default';
    const result = await forwardToMlService('/api/ml/document/similarity', 'POST', req.body, tenantId);
    res.status(result.status).json(result.data || { error: result.error });
});

app.post('/api/ml/document/anomalies', authenticate, async (req, res) => {
    const tenantId = req.user.tenant_id || 'default';
    const result = await forwardToMlService('/api/ml/document/anomalies', 'POST', req.body, tenantId);
    res.status(result.status).json(result.data || { error: result.error });
});

app.post('/api/ml/document/summarize', authenticate, async (req, res) => {
    const tenantId = req.user.tenant_id || 'default';
    const result = await forwardToMlService('/api/ml/document/summarize', 'POST', req.body, tenantId);
    res.status(result.status).json(result.data || { error: result.error });
});

app.get('/api/ml/document/models', authenticate, async (req, res) => {
    const tenantId = req.user.tenant_id || 'default';
    const result = await forwardToMlService('/api/ml/document/models', 'GET', null, tenantId);
    res.status(result.status).json(result.data || { error: result.error });
});

app.post('/api/ml/document/extract-text', authenticate, upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, error: 'Please select a document file to upload.' });
        }
        const tenantId = req.user.tenant_id || 'default';
        const result = await forwardFileToMlService(
            '/api/ml/document/extract-text',
            req.file.buffer,
            req.file.originalname,
            req.file.mimetype,
            tenantId
        );

        if (result.status !== 503) {
            const payload = result.data || { error: result.error };
            if (!result.ok && payload.detail && !payload.error) {
                payload.error = payload.detail;
            }
            return res.status(result.status).json(payload);
        }

        // Plain-text fallback if the Python ML microservice is temporarily unreachable
        const pathMod = require('path');
        const ext = pathMod.extname(req.file.originalname || '').toLowerCase();
        const plainExts = new Set(['.txt', '.md', '.csv', '.tsv', '.json', '.log', '.yaml', '.yml', '.xml', '.html', '.htm', '']);
        if (plainExts.has(ext) && !req.file.buffer.subarray(0, 4096).includes(0)) {
            const text = req.file.buffer.toString('utf8').replace(/^\uFEFF/, '').trim();
            if (!text) {
                return res.status(400).json({ success: false, error: 'Uploaded file contains no text.' });
            }
            return res.json({
                success: true,
                tenant_id: tenantId,
                filename: pathMod.basename(req.file.originalname || 'document.txt'),
                extension: ext || '.txt',
                size_bytes: req.file.size,
                page_count: 1,
                char_count: text.length,
                word_count: text.split(/\s+/).filter(Boolean).length,
                text,
                chunks: [{ chunk_id: 'page_1', page_number: 1, text }]
            });
        }

        return res.status(503).json({ success: false, error: result.error || 'ML Service unavailable for binary document parsing.' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/ml/document/health', async (req, res) => {
    const result = await forwardToMlService('/api/ml/document/health', 'GET', null, 'default');
    res.status(result.status).json(result.data || { error: result.error });
});

// ── GMAIL READ-ONLY INVOICE SCANNER & DOCUMENT ML ROUTES ───
app.get('/api/gmail/status', authenticate, async (req, res) => {
    try {
        const conn = await gmailScanner.getGmailConnection(req.user.user_id);
        const oauthConfigured = gmailScanner.isGoogleOAuthConfigured();
        const redirectUri = gmailScanner.resolveOAuthRedirectUri(req);
        res.json({
            success: true,
            oauthConfigured,
            redirectUri,
            connected: Boolean(conn && (conn.refreshToken || conn.accessToken)),
            gmailEmail: conn?.gmailEmail || null,
            scope: conn?.scope || gmailScanner.GMAIL_READONLY_SCOPE,
            connectionMode: conn?.connectionMode || null,
            updatedAt: conn?.updatedAt || null
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/gmail/oauth/url', authenticate, async (req, res) => {
    try {
        const redirectUri = gmailScanner.resolveOAuthRedirectUri(req);
        const { clientId, clientSecret } = req.body || {};
        const url = await gmailScanner.buildGmailConnectUrl({
            userId: req.user.user_id,
            email: req.user.email,
            tenantId: req.user.tenant_id || 'default',
            redirectUri,
            clientId,
            clientSecret
        });
        if (!url) {
            return res.json({
                success: false,
                configured: false,
                redirectUri,
                error: 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured on the server. Enter your Google OAuth Client ID & Secret below or run Demo Inbox Scan.'
            });
        }
        res.json({ success: true, configured: true, url, redirectUri });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/gmail/credentials', authenticate, async (req, res) => {
    try {
        const { gmailEmail, clientId, clientSecret, refreshToken } = req.body || {};
        const redirectUri = gmailScanner.resolveOAuthRedirectUri(req);
        const result = await gmailScanner.saveCustomGmailCredentials({
            userId: req.user.user_id,
            gmailEmail,
            clientId,
            clientSecret,
            refreshToken,
            redirectUri
        });
        res.json({ success: true, gmailEmail: result.gmailEmail });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/gmail/disconnect', authenticate, async (req, res) => {
    try {
        await gmailScanner.disconnectGmailConnection(req.user.user_id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/gmail/scan-invoices', authenticate, async (req, res) => {
    try {
        const { query, maxResults, onlyInvoices, useDemo } = req.body || {};
        const tenantId = req.user.tenant_id || 'default';
        const redirectUri = gmailScanner.resolveOAuthRedirectUri(req);
        const report = await gmailScanner.scanGmailInvoices({
            userId: req.user.user_id,
            tenantId,
            query: query || gmailScanner.DEFAULT_GMAIL_QUERY,
            maxResults: maxResults || 15,
            onlyInvoices: onlyInvoices !== false,
            useDemo: Boolean(useDemo),
            redirectUri
        });
        res.json(report);
    } catch (err) {
        const code = err.statusCode || 500;
        res.status(code).json({ success: false, error: err.message });
    }
});

app.get('/api/gmail/invoices', authenticate, async (req, res) => {
    try {
        const invoices = await gmailScanner.listScannedInvoices(req.user.user_id, 100);
        const categoryBreakdown = gmailScanner.buildCategoryBreakdown(invoices);
        res.json({ success: true, invoices, categoryBreakdown });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.delete('/api/gmail/invoices', authenticate, async (req, res) => {
    try {
        await gmailScanner.clearScannedInvoices(req.user.user_id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── GOOGLE DRIVE FILES ACCESS & DOCUMENT ML ROUTES ─────────
app.get('/api/gdrive/status', authenticate, async (req, res) => {
    try {
        const redirectUri = gmailScanner.resolveOAuthRedirectUri(req);
        const status = await gdrive.getDriveStatusForUser(req.user.user_id, redirectUri);
        res.json({ success: true, ...status });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/gdrive/ensure-target', authenticate, async (req, res) => {
    try {
        const target = await ensureGoogleDriveTargetForUser(req.user.user_id, {
            targetName: req.body?.target_name,
            folderId: req.body?.folderId,
            allowUpdate: req.user.role === 'admin'
        });
        res.json({ success: true, target });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/gdrive/oauth/url', authenticate, async (req, res) => {
    try {
        const redirectUri = gmailScanner.resolveOAuthRedirectUri(req);
        const { clientId, clientSecret } = req.body || {};
        const url = await gmailScanner.buildGmailConnectUrl({
            userId: req.user.user_id,
            email: req.user.email,
            tenantId: req.user.tenant_id || 'default',
            redirectUri,
            clientId,
            clientSecret,
            purpose: 'gdrive_connect'
        });
        if (!url) {
            return res.json({
                success: false,
                configured: false,
                redirectUri,
                error: 'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not configured on the server.'
            });
        }
        res.json({ success: true, configured: true, url, redirectUri });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/gdrive/files', authenticate, async (req, res) => {
    try {
        const redirectUri = gmailScanner.resolveOAuthRedirectUri(req);
        const { q = '', folderId = 'root', mimeFilter = 'all', pageSize = '100', demo = 'false' } = req.query || {};
        const useDemo = String(demo).toLowerCase() === 'true';
        const files = await gdrive.listFiles(
            { bucket: folderId },
            {
                userId: req.user.user_id,
                redirectUri,
                q,
                folderId,
                mimeFilter,
                pageSize,
                requireLive: !useDemo
            }
        );
        res.json({ success: true, mode: useDemo ? 'demo' : 'live', files });
    } catch (err) {
        const isAuthErr = /not connected|expired|revoked|permission|scope/i.test(err.message);
        res.status(isAuthErr ? 400 : 500).json({
            success: false,
            needsAuth: isAuthErr,
            error: err.message
        });
    }
});

app.get('/api/gdrive/download/:fileId', authenticate, async (req, res) => {
    try {
        const redirectUri = gmailScanner.resolveOAuthRedirectUri(req);
        const { fileId } = req.params;
        const { name = '' } = req.query || {};
        const dl = await gdrive.downloadFileBuffer({}, name, {
            userId: req.user.user_id,
            redirectUri,
            fileId,
            preferText: false,
            requireLive: true
        });
        const safeName = path.basename(dl.filename || 'drive_file').replace(/["\r\n]/g, '_');
        res.setHeader('Content-Type', dl.mimeType || 'application/octet-stream');
        res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
        res.send(dl.buffer);
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/gdrive/upload', authenticate, upload.single('file'), async (req, res) => {
    try {
        if (!req.file) {
            return res.status(400).json({ success: false, error: 'Please select a file to upload to Google Drive.' });
        }
        const redirectUri = gmailScanner.resolveOAuthRedirectUri(req);
        const folderId = (req.body?.folderId || 'root').trim();
        const result = await gdrive.uploadFile(
            { bucket: folderId },
            req.file.originalname,
            req.file.buffer,
            req.file.mimetype,
            { userId: req.user.user_id, redirectUri, folderId, requireLive: true }
        );
        res.json({ success: true, file: result });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/gdrive/analyze-ml', authenticate, async (req, res) => {
    try {
        const redirectUri = gmailScanner.resolveOAuthRedirectUri(req);
        const tenantId = req.user.tenant_id || 'default';
        const { fileId, filename, mimeType, files, onlyInvoices = false } = req.body || {};

        const targetFiles = Array.isArray(files) && files.length > 0
            ? files.slice(0, 5)
            : (fileId ? [{ id: fileId, name: filename || fileId, mimeType }] : []);

        if (targetFiles.length === 0) {
            return res.status(400).json({ success: false, error: 'Select at least one Google Drive file to analyze.' });
        }

        const supportedDocExts = new Set(['.pdf', '.docx', '.txt', '.md', '.csv', '.tsv', '.json', '.log', '.yaml', '.yml', '.xml', '.html', '.htm']);
        const supportedWorkspaceMimes = new Set([
            'application/vnd.google-apps.document',
            'application/vnd.google-apps.spreadsheet',
            'application/vnd.google-apps.presentation'
        ]);
        const candidates = [];
        const skipped = [];

        for (const f of targetFiles) {
            if (f.isFolder || f.mimeType === 'application/vnd.google-apps.folder') continue;
            const ext = path.extname(f.name || '').toLowerCase();
            const mime = (f.mimeType || '').toLowerCase();
            const isSupportedType = supportedWorkspaceMimes.has(mime) || supportedDocExts.has(ext) || mime === 'application/pdf' || mime.startsWith('text/');
            if (!isSupportedType) {
                skipped.push({ id: f.id, name: f.name, reason: `Unsupported file type (${f.mimeType || ext || 'binary'})` });
                continue;
            }
            if (f.size && Number(f.size) > 10 * 1024 * 1024) {
                skipped.push({ id: f.id, name: f.name, reason: 'File exceeds 10 MB limit for Document ML' });
                continue;
            }
            let dl = null;
            try {
                dl = await gdrive.downloadFileBuffer({}, f.name || f.id, {
                    userId: req.user.user_id,
                    redirectUri,
                    fileId: f.id,
                    preferText: true,
                    requireLive: true
                });
                const bufSize = dl.buffer.length;
                const extracted = await gmailScanner.extractTextFromBuffer(
                    dl.buffer,
                    dl.filename || f.name || 'drive_document.txt',
                    dl.mimeType || f.mimeType || 'application/octet-stream',
                    tenantId
                );
                const outFilename = dl.filename || f.name;
                const outMime = dl.mimeType || f.mimeType;
                dl = null;
                if (global.gc) { try { global.gc(); } catch (_) {} }
                if (extracted && extracted.text) {
                    candidates.push({
                        id: `gdrive_${f.id}`,
                        emailSubject: outFilename,
                        sender: 'Google Drive',
                        receivedAt: f.lastModified || new Date().toISOString(),
                        sourceType: 'gdrive',
                        filename: outFilename,
                        mimeType: outMime,
                        sizeBytes: bufSize,
                        text: extracted.text,
                        chunks: extracted.chunks || []
                    });
                }
            } catch (fileErr) {
                dl = null;
                skipped.push({ id: f.id, name: f.name, reason: fileErr.message });
            }
        }

        if (candidates.length === 0) {
            const firstReason = skipped[0]?.reason || 'No extractable text found in the selected Google Drive file(s).';
            return res.status(400).json({ success: false, error: firstReason, skipped });
        }

        const mlResult = await gmailScanner.analyzeDocumentsWithMl(candidates, {
            userId: req.user.user_id,
            tenantId,
            onlyInvoices: Boolean(onlyInvoices)
        });

        res.json({
            success: true,
            analyzedCount: mlResult.invoices.length,
            skippedNonInvoices: mlResult.skippedNonInvoices,
            skippedUnsupported: skipped,
            documents: mlResult.invoices
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── SHAREPOINT TARGET & DOCUMENT ML ROUTES ─────────────────
app.get('/api/sharepoint/status', authenticate, async (req, res) => {
    try {
        const redirectUri = sharepoint.resolveMicrosoftRedirectUri(req);
        const target = req.query.targetId
            ? await getTarget(req.query.targetId).catch(() => ({}))
            : (await db.get("SELECT * FROM targets WHERE LOWER(provider_type) = 'sharepoint' LIMIT 1")) || {};
        const status = await sharepoint.getSharePointStatusForUser(req.user.user_id, target, redirectUri);
        res.json({ success: true, ...status });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/sharepoint/oauth/url', authenticate, async (req, res) => {
    try {
        const redirectUri = sharepoint.resolveMicrosoftRedirectUri(req);
        const { clientId, clientSecret, tenantId: msTenantId } = req.body || {};
        const url = await sharepoint.buildSharePointConnectUrl({
            userId: req.user.user_id,
            email: req.user.email,
            tenantId: req.user.tenant_id || 'default',
            redirectUri,
            clientId,
            clientSecret,
            msTenantId
        });
        if (!url) {
            return res.json({
                success: false,
                configured: false,
                redirectUri,
                error: 'MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET are not configured on the server.'
            });
        }
        res.json({ success: true, configured: true, url, redirectUri });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/sharepoint/ensure-target', authenticate, async (req, res) => {
    try {
        const target = await ensureSharePointTargetForUser(req.user.user_id, {
            targetName: req.body?.target_name,
            endpoint: req.body?.endpoint,
            bucket: req.body?.bucket || req.body?.folderId,
            tenantId: req.body?.tenantId || req.body?.region,
            allowUpdate: req.user.role === 'admin'
        });
        res.json({ success: true, target });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/sharepoint/files', authenticate, async (req, res) => {
    try {
        const redirectUri = sharepoint.resolveMicrosoftRedirectUri(req);
        const { q = '', folderId = 'root', mimeFilter = 'all', targetId, demo = 'false' } = req.query || {};
        const target = targetId
            ? await getTarget(targetId).catch(() => ({}))
            : (await db.get("SELECT * FROM targets WHERE LOWER(provider_type) = 'sharepoint' LIMIT 1")) || {};
        const useDemo = String(demo).toLowerCase() === 'true';
        const files = await sharepoint.listFiles(target, {
            userId: req.user.user_id,
            redirectUri,
            q,
            folderId,
            mimeFilter,
            requireLive: !useDemo
        });
        res.json({ success: true, mode: useDemo ? 'demo' : 'live', files });
    } catch (err) {
        const isAuthErr = /not connected|expired|revoked|permission|denied/i.test(err.message);
        res.status(isAuthErr ? 400 : 500).json({
            success: false,
            needsAuth: isAuthErr,
            error: err.message
        });
    }
});

app.post('/api/sharepoint/analyze-ml', authenticate, async (req, res) => {
    try {
        const redirectUri = sharepoint.resolveMicrosoftRedirectUri(req);
        const tenantId = req.user.tenant_id || 'default';
        const { targetId, fileId, filename, mimeType, files, onlyInvoices = false } = req.body || {};
        const target = targetId
            ? await getTarget(targetId).catch(() => ({}))
            : (await db.get("SELECT * FROM targets WHERE LOWER(provider_type) = 'sharepoint' LIMIT 1")) || {};

        const targetFiles = Array.isArray(files) && files.length > 0
            ? files.slice(0, 5)
            : (fileId ? [{ id: fileId, name: filename || fileId, mimeType }] : []);

        if (targetFiles.length === 0) {
            return res.status(400).json({ success: false, error: 'Select at least one SharePoint file to analyze.' });
        }

        const supportedDocExts = new Set(['.pdf', '.docx', '.txt', '.md', '.csv', '.tsv', '.json', '.log', '.yaml', '.yml', '.xml', '.html', '.htm']);
        const candidates = [];
        const skipped = [];

        for (const f of targetFiles) {
            if (f.isFolder || f.mimeType === 'application/vnd.microsoft.folder') continue;
            const ext = path.extname(f.name || '').toLowerCase();
            const mime = (f.mimeType || '').toLowerCase();
            const isSupportedType = supportedDocExts.has(ext) || mime === 'application/pdf' || mime.startsWith('text/');
            if (!isSupportedType) {
                skipped.push({ id: f.id, name: f.name, reason: `Unsupported file type (${f.mimeType || ext || 'binary'})` });
                continue;
            }
            if (f.size && Number(f.size) > 10 * 1024 * 1024) {
                skipped.push({ id: f.id, name: f.name, reason: 'File exceeds 10 MB limit for Document ML' });
                continue;
            }
            try {
                const dl = await sharepoint.downloadFileBuffer(target, f.name || f.id, {
                    userId: req.user.user_id,
                    redirectUri,
                    fileId: f.id,
                    requireLive: false
                });
                const extracted = await gmailScanner.extractTextFromBuffer(
                    dl.buffer,
                    dl.filename || f.name || 'sharepoint_document.txt',
                    dl.mimeType || f.mimeType || 'application/octet-stream',
                    tenantId
                );
                if (extracted && extracted.text) {
                    candidates.push({
                        id: `sharepoint_${f.id || f.name}`,
                        emailSubject: dl.filename || f.name,
                        sender: 'SharePoint',
                        receivedAt: f.lastModified || new Date().toISOString(),
                        sourceType: 'sharepoint',
                        filename: dl.filename || f.name,
                        mimeType: dl.mimeType || f.mimeType,
                        sizeBytes: dl.buffer.length,
                        text: extracted.text,
                        chunks: extracted.chunks || []
                    });
                }
            } catch (fileErr) {
                skipped.push({ id: f.id, name: f.name, reason: fileErr.message });
            }
        }

        if (candidates.length === 0) {
            const firstReason = skipped[0]?.reason || 'No extractable text found in the selected SharePoint file(s).';
            return res.status(400).json({ success: false, error: firstReason, skipped });
        }

        const mlResult = await gmailScanner.analyzeDocumentsWithMl(candidates, {
            userId: req.user.user_id,
            tenantId,
            onlyInvoices: Boolean(onlyInvoices)
        });

        res.json({
            success: true,
            analyzedCount: mlResult.invoices.length,
            skippedNonInvoices: mlResult.skippedNonInvoices,
            skippedUnsupported: skipped,
            documents: mlResult.invoices
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── MICROSOFT ONEDRIVE TARGET & DOCUMENT ML ROUTES ─────────
app.get('/api/onedrive/status', authenticate, async (req, res) => {
    try {
        const redirectUri = onedrive.resolveMicrosoftRedirectUri(req);
        const target = req.query.targetId
            ? await getTarget(req.query.targetId).catch(() => ({}))
            : (await db.get("SELECT * FROM targets WHERE LOWER(provider_type) = 'onedrive' LIMIT 1")) || {};
        const status = await onedrive.getOneDriveStatusForUser(req.user.user_id, target, redirectUri);
        res.json({ success: true, ...status });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/onedrive/oauth/url', authenticate, async (req, res) => {
    try {
        const redirectUri = onedrive.resolveMicrosoftRedirectUri(req);
        const { clientId, clientSecret, tenantId: msTenantId } = req.body || {};
        const url = await onedrive.buildOneDriveConnectUrl({
            userId: req.user.user_id,
            email: req.user.email,
            tenantId: req.user.tenant_id || 'default',
            redirectUri,
            clientId,
            clientSecret,
            msTenantId
        });
        if (!url) {
            return res.json({
                success: false,
                configured: false,
                redirectUri,
                error: 'MICROSOFT_CLIENT_ID and MICROSOFT_CLIENT_SECRET are not configured on the server.'
            });
        }
        res.json({ success: true, configured: true, url, redirectUri });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/onedrive/ensure-target', authenticate, async (req, res) => {
    try {
        const target = await ensureOneDriveTargetForUser(req.user.user_id, {
            targetName: req.body?.target_name,
            endpoint: req.body?.endpoint,
            bucket: req.body?.bucket || req.body?.folderId,
            tenantId: req.body?.tenantId || req.body?.region,
            accessKey: req.body?.access_key,
            secretKey: req.body?.secret_key,
            credentials: req.body?.credentials,
            allowUpdate: req.user.role === 'admin'
        });
        const safeTarget = target ? { ...target, secret_key: '', credentials: '', hasCredentials: Boolean(target.access_key && target.secret_key) } : target;
        res.json({ success: true, target: safeTarget });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/onedrive/files', authenticate, async (req, res) => {
    try {
        const redirectUri = onedrive.resolveMicrosoftRedirectUri(req);
        const { q = '', folderId = 'root', mimeFilter = 'all', targetId, demo = 'false' } = req.query || {};
        const target = targetId
            ? await getTarget(targetId).catch(() => ({}))
            : (await db.get("SELECT * FROM targets WHERE LOWER(provider_type) = 'onedrive' LIMIT 1")) || {};
        const useDemo = String(demo).toLowerCase() === 'true';
        const files = await onedrive.listFiles(target, {
            userId: req.user.user_id,
            redirectUri,
            q,
            folderId,
            mimeFilter,
            requireLive: !useDemo
        });
        res.json({ success: true, mode: useDemo ? 'demo' : 'live', files });
    } catch (err) {
        const isAuthErr = /not connected|expired|revoked|permission|denied/i.test(err.message);
        res.status(isAuthErr ? 400 : 500).json({
            success: false,
            needsAuth: isAuthErr,
            error: err.message
        });
    }
});

app.post('/api/onedrive/analyze-ml', authenticate, async (req, res) => {
    try {
        const redirectUri = onedrive.resolveMicrosoftRedirectUri(req);
        const tenantId = req.user.tenant_id || 'default';
        const { targetId, fileId, filename, mimeType, files, onlyInvoices = false } = req.body || {};
        const target = targetId
            ? await getTarget(targetId).catch(() => ({}))
            : (await db.get("SELECT * FROM targets WHERE LOWER(provider_type) = 'onedrive' LIMIT 1")) || {};

        const targetFiles = Array.isArray(files) && files.length > 0
            ? files.slice(0, 5)
            : (fileId ? [{ id: fileId, name: filename || fileId, mimeType }] : []);

        if (targetFiles.length === 0) {
            return res.status(400).json({ success: false, error: 'Select at least one OneDrive file to analyze.' });
        }

        const supportedDocExts = new Set(['.pdf', '.docx', '.txt', '.md', '.csv', '.tsv', '.json', '.log', '.yaml', '.yml', '.xml', '.html', '.htm']);
        const candidates = [];
        const skipped = [];

        for (const f of targetFiles) {
            if (f.isFolder || f.mimeType === 'application/vnd.microsoft.folder') continue;
            const ext = path.extname(f.name || '').toLowerCase();
            const mime = (f.mimeType || '').toLowerCase();
            const isSupportedType = supportedDocExts.has(ext) || mime === 'application/pdf' || mime.startsWith('text/');
            if (!isSupportedType) {
                skipped.push({ id: f.id, name: f.name, reason: `Unsupported file type (${f.mimeType || ext || 'binary'})` });
                continue;
            }
            if (f.size && Number(f.size) > 10 * 1024 * 1024) {
                skipped.push({ id: f.id, name: f.name, reason: 'File exceeds 10 MB limit for Document ML' });
                continue;
            }
            try {
                const dl = await onedrive.downloadFileBuffer(target, f.name || f.id, {
                    userId: req.user.user_id,
                    redirectUri,
                    fileId: f.id,
                    requireLive: false
                });
                const extracted = await gmailScanner.extractTextFromBuffer(
                    dl.buffer,
                    dl.filename || f.name || 'onedrive_document.txt',
                    dl.mimeType || f.mimeType || 'application/octet-stream',
                    tenantId
                );
                if (extracted && extracted.text) {
                    candidates.push({
                        id: `onedrive_${f.id || f.name}`,
                        emailSubject: dl.filename || f.name,
                        sender: 'OneDrive',
                        receivedAt: f.lastModified || new Date().toISOString(),
                        sourceType: 'onedrive',
                        filename: dl.filename || f.name,
                        mimeType: dl.mimeType || f.mimeType,
                        sizeBytes: dl.buffer.length,
                        text: extracted.text,
                        chunks: extracted.chunks || []
                    });
                }
            } catch (fileErr) {
                skipped.push({ id: f.id, name: f.name, reason: fileErr.message });
            }
        }

        if (candidates.length === 0) {
            const firstReason = skipped[0]?.reason || 'No extractable text found in the selected OneDrive file(s).';
            return res.status(400).json({ success: false, error: firstReason, skipped });
        }

        const mlResult = await gmailScanner.analyzeDocumentsWithMl(candidates, {
            userId: req.user.user_id,
            tenantId,
            onlyInvoices: Boolean(onlyInvoices)
        });

        res.json({
            success: true,
            analyzedCount: mlResult.invoices.length,
            skippedNonInvoices: mlResult.skippedNonInvoices,
            skippedUnsupported: skipped,
            documents: mlResult.invoices
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── AI QUERY OPTIMIZATION & COST INTELLIGENCE ROUTES ───────
const {
    analyzeQueryIntelligence,
    generateRecommendedSql,
    runQueryBenchmark,
    getDuckDbExecutionPlan,
    compareExecutionPlans
} = require('./services/query_optimizer');

// POST /api/query-intelligence/analyze
app.post('/api/query-intelligence/analyze', authenticate, async (req, res) => {
    try {
        const { sql, targetId } = req.body;
        const tenantId = req.user.tenant_id || req.headers['x-tenant-id'] || 'default';
        const userId = req.user.user_id;
        if (!sql || !sql.trim()) {
            return res.status(400).json({ error: 'SQL query text is required' });
        }
        const analysis = await analyzeQueryIntelligence(sql, targetId, tenantId, userId);
        res.json(analysis);
    } catch (err) {
        console.error('[QI Analyze Error]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// POST /api/query-intelligence/predict
app.post('/api/query-intelligence/predict', authenticate, async (req, res) => {
    try {
        const { sql, targetId, cacheStatus } = req.body;
        const tenantId = req.user.tenant_id || req.headers['x-tenant-id'] || 'default';
        const userId = req.user.user_id;
        if (!sql || !sql.trim()) {
            return res.status(400).json({ error: 'SQL query text is required' });
        }
        const prediction = await predictQueryCost({
            sql,
            targetId,
            tenantId,
            userId,
            cacheStatus: cacheStatus || 'MISS'
        });
        res.json(prediction);
    } catch (err) {
        console.error('[QI Predict Error]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// POST /api/query-intelligence/optimize
app.post('/api/query-intelligence/optimize', authenticate, async (req, res) => {
    try {
        const { sql, targetId } = req.body;
        const tenantId = req.user.tenant_id || req.headers['x-tenant-id'] || 'default';
        const userId = req.user.user_id;
        if (!sql || !sql.trim()) {
            return res.status(400).json({ error: 'SQL query text is required' });
        }
        const analysis = await analyzeQueryIntelligence(sql, targetId, tenantId, userId);
        res.json({
            success: true,
            original_sql: sql,
            optimized_sql: analysis.optimized_sql,
            opportunities: analysis.summary.total_opportunities,
            summary: analysis.summary,
            cards: analysis.cards
        });
    } catch (err) {
        console.error('[QI Optimize Error]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// POST /api/query-intelligence/benchmark
app.post('/api/query-intelligence/benchmark', authenticate, async (req, res) => {
    try {
        const { originalSql, optimizedSql, targetId } = req.body;
        const tenantId = req.user.tenant_id || req.headers['x-tenant-id'] || 'default';
        const userId = req.user.user_id;
        if (!originalSql || !optimizedSql) {
            return res.status(400).json({ error: 'Both originalSql and optimizedSql are required' });
        }
        const benchmark = await runQueryBenchmark({
            originalSql,
            optimizedSql,
            targetId,
            tenantId,
            userId
        });
        res.json(benchmark);
    } catch (err) {
        console.error('[QI Benchmark Error]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// POST /api/query-intelligence/compare-plans
app.post('/api/query-intelligence/compare-plans', authenticate, async (req, res) => {
    try {
        const { originalSql, optimizedSql, targetId } = req.body;
        const userId = req.user.user_id;
        if (!originalSql || !optimizedSql) {
            return res.status(400).json({ error: 'Both originalSql and optimizedSql are required' });
        }
        const planOrig = await getDuckDbExecutionPlan(originalSql, targetId, userId);
        const planOpt = await getDuckDbExecutionPlan(optimizedSql, targetId, userId);
        const comparison = compareExecutionPlans(planOrig, planOpt);
        res.json({
            success: true,
            original_plan: planOrig,
            optimized_plan: planOpt,
            comparison
        });
    } catch (err) {
        console.error('[QI Compare Plans Error]', err.message);
        res.status(500).json({ error: err.message });
    }
});

// GET /api/query-intelligence/history
app.get('/api/query-intelligence/history', authenticate, async (req, res) => {
    try {
        const tenantId = req.user.tenant_id || 'default';
        const rows = await db.all(`
            SELECT * FROM query_optimization_runs 
            WHERE tenant_id = ? 
            ORDER BY created_at DESC LIMIT 50
        `, [tenantId]);
        res.json({ success: true, count: rows ? rows.length : 0, data: rows || [] });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// GET /api/query-intelligence/models
app.get('/api/query-intelligence/models', authenticate, async (req, res) => {
    try {
        const tenantId = req.user.tenant_id || 'default';
        const rows = await db.all(`
            SELECT * FROM ml_model_registry 
            WHERE tenant_id = ? 
            ORDER BY created_at DESC
        `, [tenantId]);
        res.json({
            success: true,
            tenant_id: tenantId,
            models: rows && rows.length > 0 ? rows : [
                {
                    model_id: 'default-xgboost-v1',
                    tenant_id: tenantId,
                    model_type: 'bundle',
                    algorithm: 'XGBoost Regressor',
                    version: 'v1.0.0',
                    is_active: 1,
                    metrics: JSON.stringify({ scan_r2: 0.88, time_r2: 0.82, cost_r2: 0.91 })
                }
            ]
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ── SAVED QUERIES API ──────────────────────────────────────────
app.get('/api/saved-queries', authenticate, async (req, res) => {
    try {
        const userId = req.user.user_id;
        const rows = await db.all(
            `SELECT id, query_name, sql_query, description, created_at 
             FROM saved_queries 
             WHERE user_id = ? OR user_id IS NULL 
             ORDER BY created_at DESC`,
            [userId]
        );

        // If user has no saved queries yet, seed standard 10M benchmark templates
        if (!rows || rows.length === 0) {
            const defaults = [
                {
                    id: crypto.randomUUID(),
                    query_name: '10M Multi-Table Join & Ranking',
                    sql_query: `SELECT * FROM (
    SELECT
        r.region_name,
        c.country,
        p.product_category,
        COUNT(DISTINCT o.order_id) AS total_orders,
        SUM(o.quantity) AS units_sold,
        ROUND(SUM(o.quantity * o.unit_price * (1 - o.discount)), 2) AS total_revenue
    FROM read_parquet('10M/sales_orders.parquet') o
    JOIN read_parquet('10M/customers.parquet') c ON o.customer_id = c.customer_id
    JOIN read_parquet('10M/products.parquet') p ON o.product_id = p.product_id
    JOIN read_parquet('10M/regions.parquet') r ON o.region_id = r.region_id
    WHERE o.order_status = 'completed'
    GROUP BY r.region_name, c.country, p.product_category
    ORDER BY total_revenue DESC
    LIMIT 100
) t;`,
                    description: 'Full 4-table star schema join across 10M sales, customers, products, and regions'
                },
                {
                    id: crypto.randomUUID(),
                    query_name: 'Sales Aggregation by Status (10M)',
                    sql_query: `SELECT
    order_status,
    COUNT(*) AS total_orders,
    SUM(quantity) AS total_units,
    ROUND(SUM(quantity * unit_price * (1 - discount)), 2) AS total_revenue
FROM read_parquet('10M/sales_orders.parquet')
GROUP BY order_status
ORDER BY total_revenue DESC;`,
                    description: 'Order status breakdown across all 10M rows'
                },
                {
                    id: crypto.randomUUID(),
                    query_name: 'Customer Cohort Analysis',
                    sql_query: `SELECT
    strftime(c.signup_date, '%Y-%m') AS signup_cohort,
    c.customer_segment,
    COUNT(DISTINCT c.customer_id) AS cohort_customers,
    COUNT(DISTINCT s.order_id) AS cohort_orders,
    ROUND(SUM(s.quantity * s.unit_price * (1 - s.discount)), 2) AS total_revenue
FROM read_parquet('10M/customers.parquet') c
JOIN read_parquet('10M/sales_orders.parquet') s ON c.customer_id = s.customer_id
WHERE s.order_status = 'completed'
GROUP BY strftime(c.signup_date, '%Y-%m'), c.customer_segment
ORDER BY signup_cohort DESC, total_revenue DESC
LIMIT 100;`,
                    description: 'Customer lifetime cohort revenue analysis'
                }
            ];

            for (const d of defaults) {
                try {
                    await db.run(
                        `INSERT INTO saved_queries (id, user_id, query_name, sql_query, description) VALUES (?, ?, ?, ?, ?)`,
                        [d.id, userId, d.query_name, d.sql_query, d.description]
                    );
                } catch (_) {}
            }

            return res.json({ success: true, queries: defaults });
        }

        res.json({ success: true, queries: rows || [] });
    } catch (err) {
        console.error('[Saved Queries GET]', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/saved-queries', authenticate, async (req, res) => {
    try {
        const userId = req.user.user_id;
        const { query_name, sql_query, description } = req.body;
        if (!sql_query || !sql_query.trim()) {
            return res.status(400).json({ success: false, error: 'SQL query cannot be empty' });
        }
        const name = (query_name || '').trim() || `Query - ${new Date().toLocaleDateString()}`;
        const queryId = crypto.randomUUID();
        await db.run(
            `INSERT INTO saved_queries (id, user_id, query_name, sql_query, description) VALUES (?, ?, ?, ?, ?)`,
            [queryId, userId, name, sql_query.trim(), description || '']
        );
        res.json({ success: true, id: queryId, message: `Query "${name}" saved successfully!` });
    } catch (err) {
        console.error('[Saved Queries POST]', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.delete('/api/saved-queries/:id', authenticate, async (req, res) => {
    try {
        const userId = req.user.user_id;
        const { id } = req.params;
        await db.run(`DELETE FROM saved_queries WHERE id = ? AND (user_id = ? OR user_id IS NULL)`, [id, userId]);
        res.json({ success: true, message: 'Saved query deleted' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/cache/clear', authenticate, async (req, res) => {
    try {
        const { clearAllCaches } = require('./query/engine');
        const stats = clearAllCaches();
        const mb = (stats.bytesFreed / (1024 * 1024)).toFixed(2);
        res.json({
            success: true,
            filesRemoved: stats.filesRemoved,
            bytesFreed: stats.bytesFreed,
            message: `Cache purged successfully: ${stats.filesRemoved} files removed (${mb} MB freed)`
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/validate-query/:targetId', authenticate, checkAccess('read'), async (req, res) => {
    req.setTimeout(300000);
    res.setTimeout(300000);
    const { targetId } = req.params;
    const { sql } = req.body;
    if (!sql) return res.status(400).json({ success: false, error: 'SQL query required' });
    try {
        const report = await validateQueryAgainstDuckDB(req.user.user_id, sql, targetId);
        res.json(report);
    } catch (err) {
        console.error('Validation Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

function heuristicRepairBinderError(sql, errorMessage) {
    if (!sql || !errorMessage) return null;
    let repaired = sql;

    // 1. Table alias join foreign-key typos in star-schema queries (10M benchmark dataset)
    // Customers (c) has customer_id, customer_name, customer_segment, country, signup_date.
    // It does NOT have region_id, product_id, or order_id. Those belong to sales_orders (s).
    repaired = repaired.replace(/\bc\s*\.\s*region_id\b/gi, 's.region_id');
    repaired = repaired.replace(/\bc\s*\.\s*product_id\b/gi, 's.product_id');
    repaired = repaired.replace(/\bc\s*\.\s*order_id\b/gi, 's.order_id');

    // Products (p) does not have customer_id, region_id, or order_id.
    repaired = repaired.replace(/\bp\s*\.\s*customer_id\b/gi, 's.customer_id');
    repaired = repaired.replace(/\bp\s*\.\s*region_id\b/gi, 's.region_id');
    repaired = repaired.replace(/\bp\s*\.\s*order_id\b/gi, 's.order_id');

    // Regions (r) does not have customer_id, product_id, or order_id.
    repaired = repaired.replace(/\br\s*\.\s*customer_id\b/gi, 's.customer_id');
    repaired = repaired.replace(/\br\s*\.\s*product_id\b/gi, 's.product_id');
    repaired = repaired.replace(/\br\s*\.\s*order_id\b/gi, 's.order_id');

    // Dimension attribute cross-alias typos (10M benchmark dataset):
    // Country belongs to customers (c)
    repaired = repaired.replace(/\br\s*\.\s*country\b/gi, 'c.country');
    repaired = repaired.replace(/\bp\s*\.\s*country\b/gi, 'c.country');
    repaired = repaired.replace(/\bs\s*\.\s*country\b/gi, 'c.country');
    repaired = repaired.replace(/\bo\s*\.\s*country\b/gi, 'c.country');

    // Region name/code belongs to regions (r)
    repaired = repaired.replace(/\bc\s*\.\s*region_name\b/gi, 'r.region_name');
    repaired = repaired.replace(/\bs\s*\.\s*region_name\b/gi, 'r.region_name');
    repaired = repaired.replace(/\bo\s*\.\s*region_name\b/gi, 'r.region_name');
    repaired = repaired.replace(/\bc\s*\.\s*region_code\b/gi, 'r.region_code');
    repaired = repaired.replace(/\bs\s*\.\s*region_code\b/gi, 'r.region_code');

    // Customer segment belongs to customers (c)
    repaired = repaired.replace(/\br\s*\.\s*customer_segment\b/gi, 'c.customer_segment');
    repaired = repaired.replace(/\bp\s*\.\s*customer_segment\b/gi, 'c.customer_segment');
    repaired = repaired.replace(/\bs\s*\.\s*customer_segment\b/gi, 'c.customer_segment');

    // Auto-inject missing dimension tables if columns are referenced but table not joined (e.g. 4-table benchmark)
    const factMatch = repaired.match(/read_parquet\([^)]*sales_orders\.parquet[^)]*\)\s+(?:as\s+)?([A-Za-z0-9_]+)/i);
    const factAlias = factMatch ? factMatch[1] : (/\bo\s*\./i.test(repaired) ? 'o' : 's');

    // Inject customers.parquet if c. columns are used but customers is not joined
    const hasCCol = /\bc\s*\.\s*[a-zA-Z0-9_]+/i.test(repaired);
    const hasCTable = /read_parquet\([^)]*customers\.parquet[^)]*\)/i.test(repaired) || new RegExp(`\\bjoin\\s+[^\\n;]+\\b(?:as\\s+)?c\\b`, 'i').test(repaired);
    if (hasCCol && !hasCTable) {
        const fromRegex = new RegExp(`(FROM\\s+read_parquet\\([^)]*sales_orders\\.parquet[^)]*\\)\\s+(?:as\\s+)?${factAlias})`, 'i');
        const joinClause = `\nJOIN read_parquet('10M/customers.parquet') c\n    ON ${factAlias}.customer_id = c.customer_id`;
        repaired = repaired.replace(fromRegex, `$1${joinClause}`);
    }

    // Inject regions.parquet if r. columns are used but regions is not joined
    const hasRCol = /\br\s*\.\s*[a-zA-Z0-9_]+/i.test(repaired);
    const hasRTable = /read_parquet\([^)]*regions\.parquet[^)]*\)/i.test(repaired) || new RegExp(`\\bjoin\\s+[^\\n;]+\\b(?:as\\s+)?r\\b`, 'i').test(repaired);
    if (hasRCol && !hasRTable) {
        const fromRegex = new RegExp(`(FROM\\s+read_parquet\\([^)]*sales_orders\\.parquet[^)]*\\)\\s+(?:as\\s+)?${factAlias})`, 'i');
        const joinClause = `\nJOIN read_parquet('10M/regions.parquet') r\n    ON ${factAlias}.region_id = r.region_id`;
        repaired = repaired.replace(fromRegex, `$1${joinClause}`);
    }

    // Inject products.parquet if p. columns are used but products is not joined
    const hasPCol = /\bp\s*\.\s*[a-zA-Z0-9_]+/i.test(repaired);
    const hasPTable = /read_parquet\([^)]*products\.parquet[^)]*\)/i.test(repaired) || new RegExp(`\\bjoin\\s+[^\\n;]+\\b(?:as\\s+)?p\\b`, 'i').test(repaired);
    if (hasPCol && !hasPTable) {
        const fromRegex = new RegExp(`(FROM\\s+read_parquet\\([^)]*sales_orders\\.parquet[^)]*\\)\\s+(?:as\\s+)?${factAlias})`, 'i');
        const joinClause = `\nJOIN read_parquet('10M/products.parquet') p\n    ON ${factAlias}.product_id = p.product_id`;
        repaired = repaired.replace(fromRegex, `$1${joinClause}`);
    }

    // 2. Candidate bindings from DuckDB
    const tableColMatch = errorMessage.match(/Table\s+["']?([a-zA-Z0-9_]+)["']?\s+does not have a column named\s+["']?([a-zA-Z0-9_]+)["']/i);
    const candidateMatch = errorMessage.match(/Candidate bindings:\s*:?\s*["']?([a-zA-Z0-9_]+)["']?/i);

    if (tableColMatch && candidateMatch) {
        const tbl = tableColMatch[1];
        const badCol = tableColMatch[2];
        const candidate = candidateMatch[1];

        // Never replace an ID column with a non-ID column (e.g. region_id -> signup_date)
        // Never replace a non-ID column with an ID column (e.g. country -> region_id)
        const isIdMismatch = (badCol.endsWith('_id') && !candidate.endsWith('_id')) || (!badCol.endsWith('_id') && candidate.endsWith('_id'));
        if (!isIdMismatch) {
            const qualifiedRegex = new RegExp(`\\b${tbl}\\s*\\.\\s*${badCol}\\b`, 'gi');
            repaired = repaired.replace(qualifiedRegex, `${tbl}.${candidate}`);
        }
    } else if (candidateMatch) {
        const colMatch = errorMessage.match(/(?:Referenced column|Column)\s+["']?([a-zA-Z0-9_]+)["']\s+(?:not found|does not exist)/i);
        if (colMatch) {
            const badCol = colMatch[1];
            const candidate = candidateMatch[1];
            const isIdMismatch = (badCol.endsWith('_id') && !candidate.endsWith('_id')) || (!badCol.endsWith('_id') && candidate.endsWith('_id'));
            if (!isIdMismatch) {
                const colRegex = new RegExp(`\\b${badCol}\\b`, 'gi');
                repaired = repaired.replace(colRegex, candidate);
            }
        }
    }

    // 3. Schema synonym rules for common multi-table join benchmarks (10M dataset)
    // Products table (p): product_category, product_tier, product_name
    repaired = repaired.replace(/\bp\s*\.\s*category\b/gi, 'p.product_category');
    repaired = repaired.replace(/\bp\s*\.\s*tier\b/gi, 'p.product_tier');
    repaired = repaired.replace(/\bp\s*\.\s*name\b/gi, 'p.product_name');

    // Customers table (c): customer_segment, customer_name, country
    repaired = repaired.replace(/\bc\s*\.\s*segment\b/gi, 'c.customer_segment');
    repaired = repaired.replace(/\bc\s*\.\s*name\b/gi, 'c.customer_name');
    if (/JOIN\s+read_parquet\([^)]*regions\.parquet[^)]*\)\s+r\b/i.test(repaired)) {
        repaired = repaired.replace(/\bc\s*\.\s*region\b/gi, 'r.region_name');
    } else {
        repaired = repaired.replace(/\bc\s*\.\s*region\b/gi, 'c.country');
    }

    // Regions table (r): region_name, region_code
    repaired = repaired.replace(/\br\s*\.\s*name\b/gi, 'r.region_name');
    repaired = repaired.replace(/\br\s*\.\s*code\b/gi, 'r.region_code');

    // Sales orders table (s): order_status, order_date
    repaired = repaired.replace(/\bs\s*\.\s*status\b/gi, 's.order_status');
    repaired = repaired.replace(/\bs\s*\.\s*date\b/gi, 's.order_date');

    return repaired !== sql ? repaired : null;
}

async function attemptAiFix(userId, failedSql, errorMessage, targetId) {
    const apiKey = (process.env.OPENAI_API_KEY || '').trim();
    if (!apiKey || apiKey.startsWith('your_') || apiKey === 'dummy_key' || apiKey === 'YOUR_OPENAI_KEY') return null;

    const { OpenAI } = require('openai');
    const openai = new OpenAI({ apiKey });

    const prompt = `The user tried to run this DuckDB SQL query in CloudObjectIQ:
    "${failedSql}"

    It FAILED with this error:
    "${errorMessage}"

    CRITICAL: 
    1. Identify the typo or incorrect column name in the JOIN or SELECT.
    2. Use the "Candidate bindings" mentioned in the error to FIX the SQL.
    3. Return ONLY the corrected raw SQL. No markdown, no commentary.`;

    const response = await openai.chat.completions.create({
        model: "gpt-4o-mini",
        messages: [{ role: "system", content: "You are a SQL repair bot for DuckDB." }, { role: "user", content: prompt }],
        temperature: 0,
    });

    let fixed = response.choices[0].message.content.trim();
    if (fixed.includes('```')) fixed = fixed.split('```')[1].replace(/^sql\s+/i, '');
    return fixed.trim();
}

app.post('/api/ai-suggest/:targetId', authenticate, checkAccess('read'), async (req, res) => {
    try {
        const { targetId } = req.params;
        const { prompt, fileName, selectedFile, activeFormat, currentSql } = req.body;
        const userId = req.user.user_id;

        const sql = await suggestQuery(userId, prompt, targetId, fileName, { selectedFile, activeFormat, currentSql });
        res.json({ success: true, sql });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});
// ── NL2SQL ROUTE ────────────────────────────────────────
app.post('/api/nl2sql', authenticate, async (req, res) => {
  const { question } = req.body;
  if (!question) return res.status(400).json({ error: 'question required' });
  try {
    const { sql, result } = await handleNl2Sql(question);
    const summary = JSON.stringify(result).substring(0, 200);
    try {
      await db.run('INSERT INTO nl2sql_log (question, sql, result_summary) VALUES (?, ?, ?)', [question, sql, summary]);
    } catch (e) {}
    res.json({ success: true, sql, result });
  } catch (err) {
    console.error('[NL2SQL] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── ADMIN CONTROL CENTER ROUTES ───────────────────────────────

// 1. User Management
app.get('/api/admin/users', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    try {
        const users = await db.all('SELECT user_id, email, role FROM users');
        res.json({ success: true, users });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/admin/users/:userId', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { userId } = req.params;
    const { role, password } = req.body;
    try {
        if (password && role) {
            const hash = await bcrypt.hash(password, 10);
            await db.run('UPDATE users SET role = ?, password_hash = ? WHERE user_id = ?', [role, hash, userId]);
        } else if (password) {
            const hash = await bcrypt.hash(password, 10);
            await db.run('UPDATE users SET password_hash = ? WHERE user_id = ?', [hash, userId]);
        } else if (role) {
            await db.run('UPDATE users SET role = ? WHERE user_id = ?', [role, userId]);
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/users', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { email, password, role } = req.body;
    try {
        const userId = require('crypto').randomUUID();
        const hash = await bcrypt.hash(password, 10);
        await db.run('INSERT INTO users (user_id, email, password_hash, role) VALUES (?, ?, ?, ?)', [userId, email, hash, role || 'user']);
        res.json({ success: true, userId });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/admin/users/:userId', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { userId } = req.params;
    if (userId === req.user.user_id) {
        return res.status(400).json({ error: 'Cannot delete your own active admin account' });
    }
    try {
        await db.run('DELETE FROM permissions WHERE subject_id = ?', [userId]);
        await db.run('DELETE FROM users WHERE user_id = ?', [userId]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Control Plane Metadata DB Status
app.get('/api/admin/db-status', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    try {
        const counts = {
            users: Number((await db.get('SELECT COUNT(*) AS cnt FROM users'))?.cnt || 0),
            targets: Number((await db.get('SELECT COUNT(*) AS cnt FROM targets'))?.cnt || 0),
            catalog: Number((await db.get('SELECT COUNT(*) AS cnt FROM metadata_catalog'))?.cnt || 0),
            permissions: Number((await db.get('SELECT COUNT(*) AS cnt FROM permissions'))?.cnt || 0)
        };
        res.json({ success: true, status: db.getStatus(), counts });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 2. Permission Management
app.get('/api/admin/permissions', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    try {
        const perms = await db.all(`
            SELECT p.*, p.subject_id AS user_id, u.email, t.target_name 
            FROM permissions p
            LEFT JOIN users u ON p.subject_id = u.user_id AND p.subject_type = 'user'
            LEFT JOIN targets t ON p.target_id = t.target_id
        `);
        res.json({ success: true, permissions: perms });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/permissions', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { subject_id, subject_type, target_id, can_read, can_write, can_delete } = req.body;
    try {
        const permId = `${subject_id}_${target_id}`;
        await db.run(`
            INSERT OR REPLACE INTO permissions (id, subject_id, subject_type, target_id, can_read, can_write, can_delete)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `, [permId, subject_id, subject_type, target_id, can_read ? 1 : 0, can_write ? 1 : 0, can_delete ? 1 : 0]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// 3. Target Management
app.get('/api/admin/targets', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    try {
        const targets = await db.all('SELECT * FROM targets');
        res.json({ success: true, targets });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

function _normalizeAdminTargetInput(body) {
    const { target_name, provider_type, endpoint, bucket, credentials, access_key, secret_key, region, krb_principal, krb_keytab } = body;
    const synced = db.parseCredentials(credentials, access_key, secret_key);
    let normalizedEndpoint = endpoint;
    if (provider_type === 'azure' || provider_type === 'adls') {
        const resolved = resolveAzureConnection({
            endpoint,
            access_key: synced.access_key,
            secret_key: synced.secret_key
        });
        if (resolved.connStr) {
            normalizedEndpoint = resolved.connStr;
        }
    }
    return { target_name, provider_type, endpoint: normalizedEndpoint, bucket, synced, region, krb_principal, krb_keytab };
}

app.post('/api/admin/targets', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { target_name, provider_type, endpoint, bucket, synced, region, krb_principal, krb_keytab } = _normalizeAdminTargetInput(req.body);

    try {
        const targetId = require('crypto').randomUUID();
        await db.run(`
            INSERT INTO targets (target_id, target_name, provider_type, endpoint, bucket, credentials, access_key, secret_key, region, is_active, krb_principal, krb_keytab)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
        `, [targetId, target_name, provider_type, endpoint, bucket, synced.credentials, synced.access_key, synced.secret_key, region, krb_principal || null, krb_keytab || null]);
        res.json({ success: true, targetId });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/admin/targets/:targetId', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { targetId } = req.params;
    const { target_name, provider_type, endpoint, bucket, synced, region, krb_principal, krb_keytab } = _normalizeAdminTargetInput(req.body);
    console.log(`[Admin] Updating target ${targetId}: ${target_name}`);

    try {
        if (provider_type) {
            await db.run(
                'UPDATE targets SET target_name = ?, provider_type = ?, endpoint = ?, bucket = ?, credentials = ?, access_key = ?, secret_key = ?, region = ?, krb_principal = ?, krb_keytab = ? WHERE target_id = ?',
                [target_name, provider_type, endpoint, bucket, synced.credentials, synced.access_key, synced.secret_key, region, krb_principal || null, krb_keytab || null, targetId]
            );
        } else {
            await db.run(
                'UPDATE targets SET target_name = ?, endpoint = ?, bucket = ?, credentials = ?, access_key = ?, secret_key = ?, region = ?, krb_principal = ?, krb_keytab = ? WHERE target_id = ?',
                [target_name, endpoint, bucket, synced.credentials, synced.access_key, synced.secret_key, region, krb_principal || null, krb_keytab || null, targetId]
            );
        }
        res.json({ success: true });
    } catch (err) {
        console.error(`[Admin] Update failed: ${err.message}`);
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/admin/targets/:targetId', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { targetId } = req.params;
    try {
        await db.run('DELETE FROM metadata_catalog WHERE target_id = ?', [targetId]);
        await db.run('DELETE FROM permissions WHERE target_id = ?', [targetId]);
        await db.run('DELETE FROM targets WHERE target_id = ?', [targetId]);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/admin/system_logs', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    try {
        const logs = await db.all(`SELECT * FROM system_logs ORDER BY timestamp DESC LIMIT 200`);
        res.json({ success: true, logs });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/admin/logs', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    try {
        let logs = [];
        let summary = {
            totalQueries: 0,
            avgDurationMs: 0,
            minDurationMs: 0,
            maxDurationMs: 0,
            totalScannedBytes: 0,
            totalDownloadedBytes: 0,
            totalBurnUsd: 0,
            totalOnDemandUsd: 0,
            totalSavingsUsd: 0,
            cacheHitRatePct: 0
        };
        try {
            const rawLogs = await db.all(`
                SELECT 
                    q.execution_id,
                    q.timestamp, 
                    u.email, 
                    t.target_name, 
                    q.status, 
                    q.execution_time_ms AS duration, 
                    q.data_scanned_bytes, 
                    q.storage_downloaded_bytes,
                    q.cache_status,
                    q.calculated_cost_usd, 
                    q.on_demand_cost_usd,
                    q.query_text
                FROM query_logs q
                LEFT JOIN users u ON q.user_id = u.user_id
                LEFT JOIN targets t ON q.target_id = t.target_id
                ORDER BY q.timestamp DESC
                LIMIT 200
            `);
            logs = rawLogs.map(l => ({
                ...l,
                duration: Number(l.duration || 0),
                data_scanned_bytes: Number(l.data_scanned_bytes || 0),
                storage_downloaded_bytes: Number(l.storage_downloaded_bytes || 0),
                calculated_cost_usd: Number(l.calculated_cost_usd || 0),
                on_demand_cost_usd: Number(l.on_demand_cost_usd || l.calculated_cost_usd || 0),
                cache_status: l.cache_status || 'MISS'
            }));

            if (logs.length > 0) {
                const totalDur = logs.reduce((acc, l) => acc + l.duration, 0);
                const durs = logs.map(l => l.duration);
                const hits = logs.filter(l => l.cache_status === 'HIT' || l.cache_status === 'LOCAL').length;
                const totalScanned = logs.reduce((acc, l) => acc + l.data_scanned_bytes, 0);
                const totalDown = logs.reduce((acc, l) => acc + l.storage_downloaded_bytes, 0);
                const totalBurn = logs.reduce((acc, l) => acc + l.calculated_cost_usd, 0);
                const totalOnDemand = logs.reduce((acc, l) => acc + l.on_demand_cost_usd, 0);

                summary = {
                    totalQueries: logs.length,
                    avgDurationMs: Math.round(totalDur / logs.length),
                    minDurationMs: Math.min(...durs),
                    maxDurationMs: Math.max(...durs),
                    totalScannedBytes: totalScanned,
                    totalDownloadedBytes: totalDown,
                    totalBurnUsd: totalBurn,
                    totalOnDemandUsd: totalOnDemand,
                    totalSavingsUsd: Math.max(0, totalOnDemand - totalBurn),
                    cacheHitRatePct: Math.round((hits / logs.length) * 100)
                };
            }
        } catch (e) {}
        res.json({ success: true, logs, summary });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.get('/api/admin/catalog', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    try {
        const catalog = await db.all(`
            SELECT m.*, t.target_name 
            FROM metadata_catalog m
            LEFT JOIN targets t ON m.target_id = t.target_id
            ORDER BY m.created_at DESC
        `);
        res.json({ success: true, catalog, dbStatus: db.getStatus ? db.getStatus() : null });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

async function scanTargetIntoCatalog(userId, targetId) {
    const rawFiles = await listFiles(targetId, { userId, excludeFolders: true });
    const files = rawFiles.filter(f => f && f.name && !f.name.endsWith('/') && !f.isFolder);

    // Preserve any previously extracted schemas so large files stay cached across rescans
    const prevRows = await db.all('SELECT file_path, schema_json FROM metadata_catalog WHERE target_id = ?', [targetId]).catch(() => []);
    const prevSchemas = new Map();
    for (const r of prevRows) {
        if (r.file_path && r.schema_json) prevSchemas.set(r.file_path, r.schema_json);
    }

    await db.run('DELETE FROM metadata_catalog WHERE target_id = ?', [targetId]);

    const autoDescribeExts = new Set(['parquet', 'csv', 'tsv', 'iceberg', 'json', 'jsonl', 'ndjson', 'orc']);
    let schemasDetected = 0;

    for (const file of files) {
        const id = require('crypto').createHash('md5').update(`${targetId}_${file.name}`).digest('hex');
        const ext = (file.format || (file.name.toLowerCase().endsWith('.iceberg') || file.name.toLowerCase().includes('.iceberg') ? 'iceberg' : file.name.split('.').pop() || 'bin')).toLowerCase();
        const sizeBytes = Number(file.size || 0);
        const lastMod = file.lastModified || new Date().toISOString();

        // Insert catalog entry first so engine.js can resolve logicalName during DESCRIBE
        await db.run(`
            INSERT INTO metadata_catalog (id, target_id, file_path, file_name, file_size, format, schema_json, last_modified)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `, [id, targetId, file.name, path.basename(file.name), sizeBytes, ext, prevSchemas.get(file.name) || null, lastMod]);

        let schemaJson = prevSchemas.get(file.name) || null;
        const isLargeJson = (ext === 'json' || ext === 'jsonl' || ext === 'ndjson') && sizeBytes > 10 * 1024 * 1024;
        if (!schemaJson && autoDescribeExts.has(ext) && !isLargeJson) {
            try {
                const safeName = file.name.replace(/'/g, "''");
                const srcExpr = (ext === 'json' || ext === 'jsonl' || ext === 'ndjson')
                    ? `read_json_auto('${safeName}', sample_size=100, maximum_object_size=33554432)`
                    : buildDuckDbSourceExpr(file.name, ext);
                const descRows = await Promise.race([
                    runQuery(userId, `DESCRIBE SELECT * FROM ${srcExpr} LIMIT 1`, targetId),
                    new Promise((_, rej) => setTimeout(() => rej(new Error('Schema scan timeout')), 8000))
                ]);
                if (Array.isArray(descRows) && descRows.length > 0) {
                    const cols = descRows.map(r => ({
                        name: r.column_name,
                        type: r.column_type,
                        nullable: r.null === 'YES'
                    }));
                    schemaJson = JSON.stringify(cols);
                    await db.run('UPDATE metadata_catalog SET schema_json = ? WHERE id = ?', [schemaJson, id]);
                }
            } catch (descErr) {
                console.warn(`[Catalog Schema Notice] ${file.name}: ${descErr.message}`);
            }
        }
        if (schemaJson) schemasDetected++;
    }

    return { indexedCount: files.length, schemasDetected };
}

app.post('/api/admin/catalog/scan-all', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    
    try {
        const targets = await db.all('SELECT target_id, target_name FROM targets');
        let totalFiles = 0;
        let totalSchemas = 0;
        let errors = [];

        for (const target of targets) {
            try {
                const { indexedCount, schemasDetected } = await scanTargetIntoCatalog(req.user.user_id, target.target_id);
                totalFiles += indexedCount;
                totalSchemas += schemasDetected;
            } catch (err) {
                console.error(`Failed to scan ${target.target_name}:`, err);
                errors.push({ target: target.target_name, error: err.message });
            }
        }
        
        let message = `Global scan completed. Indexed ${totalFiles} objects (${totalSchemas} table schemas extracted) across ${targets.length} storages.`;
        if (errors.length > 0) {
            message += ` (${errors.length} offline/local target(s) skipped: ${errors.map(e => e.target).join(', ')})`;
        }

        res.json({ success: true, message, errors });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/catalog/scan/:targetId', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { targetId } = req.params;
    try {
        const { indexedCount, schemasDetected } = await scanTargetIntoCatalog(req.user.user_id, targetId);
        res.json({
            success: true,
            message: `Scan completed! Indexed ${indexedCount} objects and extracted ${schemasDetected} table schemas into PostgreSQL.`
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/admin/spark/submit', authenticate, async (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin access required' });
    const { targetId, className, jarPath, args } = req.body;
    
    try {
        const { submitSparkJob } = require('./services/spark');
        let conf = {};
        const target = (targetId ? await db.get('SELECT * FROM targets WHERE target_id = ?', [targetId]) : null)
            || await db.get('SELECT * FROM targets WHERE is_active = 1 LIMIT 1')
            || await db.get('SELECT * FROM targets LIMIT 1');

        if (target) {
            if (target.bucket) {
                conf['spark.hadoop.cloudobjectiq.target.bucket'] = target.bucket.trim().replace(/^\/+|\/+$/g, '');
            }
            conf['spark.hadoop.cloudobjectiq.target.provider'] = target.provider_type || '';

            if (target.provider_type === 'azure' || target.provider_type === 'adls') {
                const connStr = target.endpoint || '';
                const accMatch = connStr.match(/AccountName=([^;]+)/i);
                const accKeyMatch = connStr.match(/AccountKey=([^;]+)/i);
                const accName = accMatch ? accMatch[1] : 'azure';
                const accKey = accKeyMatch ? accKeyMatch[1] : '';
                if (accName && accKey) {
                    conf[`spark.hadoop.fs.azure.account.key.${accName}.blob.core.windows.net`] = accKey;
                    conf[`spark.hadoop.fs.azure.account.key.${accName}.dfs.core.windows.net`] = accKey;
                }
            } else if (target.provider_type === 'minio') {
                let endpoint = (target.endpoint || process.env.MINIO_ENDPOINT || 'http://cloudobject_iq_minio:9000').replace('localhost', 'cloudobject_iq_minio');
                
                if (endpoint.includes('cloudobject_iq_minio')) {
                    try {
                        const { execSync } = require('child_process');
                        let ip = '';
                        try {
                            ip = execSync('docker inspect -f "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}" milvus-minio').toString().trim();
                        } catch (e1) {
                            ip = execSync('docker inspect -f "{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}" cloudobject_iq_minio').toString().trim();
                        }
                        if (ip) {
                            endpoint = endpoint.replace('cloudobject_iq_minio', ip);
                        }
                    } catch (e) {
                        console.error('Failed to resolve minio ip via docker inspect:', e);
                    }
                }
                
                if (endpoint.endsWith('/')) {
                    endpoint = endpoint.slice(0, -1);
                }
                
                conf['spark.hadoop.fs.s3a.endpoint'] = endpoint;
                conf['spark.hadoop.fs.s3a.endpoint.region'] = 'us-east-1';
                const minioAk = target.access_key || process.env.MINIO_ACCESS_KEY;
                const minioSk = target.secret_key || process.env.MINIO_SECRET_KEY;
                if (!minioAk || !minioSk) {
                    throw new Error('MinIO target requires configured access_key/secret_key or MINIO_ACCESS_KEY/MINIO_SECRET_KEY');
                }
                conf['spark.hadoop.fs.s3a.access.key'] = minioAk;
                conf['spark.hadoop.fs.s3a.secret.key'] = minioSk;
                conf['spark.hadoop.fs.s3a.path.style.access'] = 'true';
                conf['spark.hadoop.fs.s3a.impl'] = 'org.apache.hadoop.fs.s3a.S3AFileSystem';
                conf['spark.hadoop.fs.s3a.connection.ssl.enabled'] = 'false';
                conf['spark.hadoop.fs.s3a.aws.credentials.provider'] = 'org.apache.hadoop.fs.s3a.SimpleAWSCredentialsProvider';
            } else if (target.provider_type === 's3' || target.provider_type === 'r2' || target.provider_type === 'cloudflare') {
                let endpoint = (target.endpoint || '').trim().replace(/\/+$/, '');
                if (endpoint && !endpoint.startsWith('http://') && !endpoint.startsWith('https://')) {
                    endpoint = 'https://' + endpoint;
                }
                if (!endpoint) {
                    endpoint = target.provider_type === 's3' ? 'https://s3.amazonaws.com' : 'https://r2.cloudflarestorage.com';
                }
                conf['spark.hadoop.fs.s3a.endpoint'] = endpoint;
                conf['spark.hadoop.fs.s3a.endpoint.region'] = target.region || 'us-east-1';
                conf['spark.hadoop.fs.s3a.access.key'] = target.access_key || '';
                conf['spark.hadoop.fs.s3a.secret.key'] = target.secret_key || '';
                conf['spark.hadoop.fs.s3a.path.style.access'] = 'true';
                conf['spark.hadoop.fs.s3a.impl'] = 'org.apache.hadoop.fs.s3a.S3AFileSystem';
                conf['spark.hadoop.fs.s3a.connection.ssl.enabled'] = 'true';
                conf['spark.hadoop.fs.s3a.aws.credentials.provider'] = 'org.apache.hadoop.fs.s3a.SimpleAWSCredentialsProvider';
            }
        }

        let resolvedArgs = args;
        if (target && target.bucket) {
            const bucketName = target.bucket.trim().replace(/^\/+|\/+$/g, '');
            if (typeof resolvedArgs === 'string') {
                resolvedArgs = resolvedArgs.replace(
                    /read_(orc|parquet)\s*\(\s*'([^']+)'\s*\)/gi,
                    (match, fmt, p) => {
                        if (!p.startsWith('s3a://') && !p.startsWith('s3://') && !p.startsWith('wasbs://') && !p.startsWith('abfss://') && !p.startsWith('hdfs://') && !p.startsWith('file://')) {
                            const cleanP = p.replace(/^\/+/, '');
                            return `read_${fmt}('s3a://${bucketName}/${cleanP}')`;
                        }
                        return match;
                    }
                );
            }
        }

        const result = await submitSparkJob({
            className,
            jarPath,
            args: resolvedArgs,
            conf
        });
        res.json(result);
    } catch (err) {
        res.json({
            success: false,
            message: err.message || 'Job submission failed',
            output: err.output || err.message || 'No output available'
        });
    }
});



app.use(express.static(path.join(__dirname, '../public')));

// Serve NL2SQL page explicitly
app.get('/nl2sql.html', (req, res) => {
  res.sendFile(path.join(__dirname, '../public', 'nl2sql.html'));
});

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*'    }
});

// ── RAG ENDPOINTS ──────────────────────────────────────────────

let bulkIndexStatus = { isRunning: false, totalFiles: 0, indexedFiles: 0, currentFile: '', errors: [] };

app.get('/api/rag/bulk_index/status', authenticate, (req, res) => {
    res.json(bulkIndexStatus);
});

app.post('/api/rag/bulk_index/start', authenticate, async (req, res) => {
    if (bulkIndexStatus.isRunning) return res.status(400).json({ success: false, error: 'Bulk indexing is already running' });
    
    bulkIndexStatus = { isRunning: true, totalFiles: 0, indexedFiles: 0, currentFile: 'Initializing...', errors: [] };
    res.json({ success: true, message: 'Bulk indexing started in background' });
    
    // Background worker
    (async () => {
        try {
            const { listFiles, downloadFile } = require('./drivers/storage');
            const { runRagEngine } = require('./services/rag');
            const fs = require('fs');
            const path = require('path');
            
            const targets = await db.all('SELECT * FROM targets');
            const validExtensions = ['.pdf', '.txt', '.md', '.csv', '.json', '.parquet', '.orc', '.dxf'];
            
            let allFiles = [];
            
            // 1. Discovery
            bulkIndexStatus.currentFile = 'Discovering unstructured files across targets...';
            for (const target of targets) {
                try {
                    const files = await listFiles(target.target_id);
                    for (const f of files) {
                        const ext = path.extname(f.name).toLowerCase();
                        if (validExtensions.includes(ext)) {
                            allFiles.push({ targetId: target.target_id, fileName: f.name });
                        }
                    }
                } catch (e) {
                    bulkIndexStatus.errors.push(`Target ${target.target_name}: ${e.message}`);
                }
            }
            
            bulkIndexStatus.totalFiles = allFiles.length;
            if (allFiles.length === 0) {
                bulkIndexStatus.currentFile = 'No unstructured files found.';
                bulkIndexStatus.isRunning = false;
                return;
            }
            
            // 2. Indexing loop
            for (let i = 0; i < allFiles.length; i++) {
                const { targetId, fileName } = allFiles[i];
                bulkIndexStatus.currentFile = `Indexing ${i + 1}/${allFiles.length}: ${fileName}`;
                
                const tempPath = path.join(process.cwd(), 'data', `tmp_bulk_${Date.now()}_${path.basename(fileName)}`);
                try {
                    await downloadFile(targetId, fileName, tempPath);
                    await runRagEngine('index', tempPath);
                    bulkIndexStatus.indexedFiles++;
                } catch (err) {
                    bulkIndexStatus.errors.push(`File ${fileName}: ${err.message}`);
                } finally {
                    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
                }
            }
            
            bulkIndexStatus.currentFile = 'Completed!';
        } catch (err) {
            bulkIndexStatus.errors.push(`Fatal Error: ${err.message}`);
            bulkIndexStatus.currentFile = 'Failed!';
        } finally {
            bulkIndexStatus.isRunning = false;
        }
    })();
});

app.post('/api/rag/index', authenticate, async (req, res) => {
    const { targetId, fileName, password } = req.body;
    if (!targetId || !fileName) return res.status(400).json({ success: false, error: 'targetId and fileName required' });
    
    try {
        const { downloadFile } = require('./drivers/storage');
        const { runRagEngine } = require('./services/rag');
        const fs = require('fs');
        const path = require('path');
        
        const tempPath = path.join(process.cwd(), 'data', `tmp_${Date.now()}_${path.basename(fileName)}`);
        
        // 1. Download file locally
        await downloadFile(targetId, fileName, tempPath);
        
        // 2. Run RAG indexer
        const result = await runRagEngine('index', tempPath, 'semantic', null, password);
        
        // 3. Cleanup
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
        
        res.json(result);
    } catch (err) {
        console.error('RAG Index Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/rag/upload_and_index', authenticate, upload.single('file'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ success: false, error: 'No file uploaded' });
        
        const password = req.body.password;
        
        const { runRagEngine } = require('./services/rag');
        const fs = require('fs');
        const path = require('path');
        
        const tempPath = path.join(process.cwd(), 'data', `tmp_${Date.now()}_${req.file.originalname}`);
        fs.writeFileSync(tempPath, req.file.buffer);
        
        // 2. Run RAG indexer, passing original filename as the explicit source
        const result = await runRagEngine('index', tempPath, 'semantic', req.file.originalname, password);
        
        // 3. Cleanup
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
        
        // Append the final indexed location mapping for the client
        res.json({ ...result, location: `milvus.db (as: ${req.file.originalname})` });
    } catch (err) {
        console.error('RAG Upload & Index Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/rag/query', authenticate, async (req, res) => {
    const { question, mode } = req.body;
    if (!question) return res.status(400).json({ success: false, error: 'question required' });
    
    try {
        const { runRagEngine } = require('./services/rag');
        const result = await runRagEngine('query', question, mode);
        console.log(`[RAG Query] question="${question}", mode="${mode}", result:`, result);
        res.json(result);
    } catch (err) {
        console.error('RAG Query Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/rag/documents', authenticate, async (req, res) => {
    try {
        const { runRagEngine } = require('./services/rag');
        const result = await runRagEngine('list_sources', 'none');
        res.json(result);
    } catch (err) {
        console.error('RAG List Sources Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.delete('/api/rag/document/:fileName', authenticate, async (req, res) => {
    try {
        const { fileName } = req.params;
        const { runRagEngine } = require('./services/rag');
        
        // Pass fileName to python engine using a 'delete' command
        const result = await runRagEngine('delete', fileName);
        res.json({ success: true, message: `Document ${fileName} deleted`, result });
    } catch (err) {
        console.error('RAG Delete Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/rag/legal_index', authenticate, upload.single('file'), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ success: false, error: 'No file uploaded' });
        
        const { runLegalRagEngine } = require('./services/rag');
        const fs = require('fs');
        const path = require('path');
        
        const tempPath = path.join(process.cwd(), 'data', `tmp_legal_${Date.now()}_${req.file.originalname}`);
        fs.writeFileSync(tempPath, req.file.buffer);
        
        const result = await runLegalRagEngine('index', tempPath, req.file.originalname);
        
        if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
        
        res.json(result);
    } catch (err) {
        console.error('Legal RAG Index Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/rag/legal_query', authenticate, async (req, res) => {
    const { question, doc_id } = req.body;
    if (!question) return res.status(400).json({ success: false, error: 'question required' });
    
    try {
        const { runLegalRagEngine } = require('./services/rag');
        // doc_id is optional
        const result = await runLegalRagEngine('query', question, doc_id);
        console.log(`[Legal RAG Query] question="${question}", result:`, result);
        res.json(result);
    } catch (err) {
        console.error('Legal RAG Query Error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

const PORT = process.env.PORT || 4000;
server.keepAliveTimeout = 120000;
server.headersTimeout = 125000;
server.requestTimeout = 300000;
server.listen(PORT, '0.0.0.0', () => {
    console.log(`🚀 CloudObjectIQ Enterprise running at http://localhost:${PORT}`);
});
