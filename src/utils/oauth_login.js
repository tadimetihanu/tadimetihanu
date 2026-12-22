'use strict';

const crypto = require('node:crypto');
const GOOGLE_LOGIN_SCOPES = Object.freeze(['openid', 'profile', 'email']);
const MICROSOFT_LOGIN_SCOPES = Object.freeze(['user.read']);
const OAUTH_SESSION_NAME = 'ciq.oauth.sid';
const HANDOFF_TTL_MS = 120_000;

function oauthCookieOptions(env = process.env) {
    return {
        httpOnly: true,
        secure: env.NODE_ENV === 'production' || /^https:\/\//i.test(env.APP_URL || ''),
        sameSite: 'lax',
        maxAge: 15 * 60 * 1000,
        path: '/'
    };
}

function safeRequestPath(req) {
    // Authorization codes, state, JWTs and other query-string data must not enter logs.
    return String(req.path || req.url || '/').split('?')[0];
}

function sameOriginRequest(req, env = process.env) {
    const site = req.get('sec-fetch-site');
    if (site && site !== 'same-origin' && site !== 'none') return false;
    const origin = req.get('origin');
    if (!origin) return true; // non-browser clients still require the session cookie
    try {
        return origin === new URL(env.APP_URL || `${req.protocol}://${req.get('host')}`).origin;
    } catch (_) { return false; }
}

function readIdentity(profile) {
    const provider = profile?.oauth_provider;
    const subject = String(profile?.id || '');
    const email = String(profile?.emails?.[0]?.value || profile?.userPrincipalName || '').trim().toLowerCase();
    if (!['google', 'microsoft'].includes(provider) || !subject || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new Error('invalid_oauth_identity');
    }
    if (provider === 'google') {
        const verified = profile._json?.email_verified === true || profile._json?.verified_email === true || profile.emails?.[0]?.verified === true;
        if (!verified) throw new Error('unverified_email');
    }
    return { provider, subject, email, displayName: String(profile.displayName || email).slice(0, 255) };
}

async function findOrCreateLoginUser(db, bcrypt, identity) {
    const { provider, subject, email, displayName } = identity;
    const user = await db.get('SELECT user_id, email, role FROM users WHERE oauth_provider = ? AND oauth_id = ?', [provider, subject]);
    if (user) return { ...user, role: user.role || 'viewer' };

    // Never grant access to an existing account solely because an OAuth email matches.
    // A separately authenticated account-linking workflow is required for that case.
    if (await db.get('SELECT user_id FROM users WHERE LOWER(email) = LOWER(?)', [email])) {
        throw new Error('account_link_required');
    }
    const userId = crypto.randomUUID();
    const passwordHash = bcrypt.hashSync(crypto.randomBytes(32).toString('hex'), 10);
    await db.run('INSERT INTO users (user_id, email, password_hash, role, oauth_provider, oauth_id, display_name) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [userId, email, passwordHash, 'viewer', provider, subject, displayName]);
    return { user_id: userId, email, role: 'viewer' };
}

function createLoginHandoffs({ ttlMs = HANDOFF_TTL_MS, now = Date.now } = {}) {
    // Single-instance, short-lived tickets are never returned in URLs. Atomic delete
    // before returning a ticket prevents replay even across concurrent requests.
    const pending = new Map();
    function prune() {
        for (const [key, value] of pending) if (value.expiresAt <= now()) pending.delete(key);
    }
    return {
        issue(sessionId, user) {
            prune();
            const ticket = crypto.randomBytes(32).toString('hex');
            pending.set(ticket, { sessionId, user, expiresAt: now() + ttlMs });
            return ticket;
        },
        take(sessionId, ticket) {
            prune();
            const entry = pending.get(ticket);
            if (!entry || entry.sessionId !== sessionId) return null;
            pending.delete(ticket);
            return entry.user;
        }
    };
}

function rememberIntegrationState(session, purpose, url) {
    const state = new URL(url).searchParams.get('state');
    if (!state) throw new Error('missing_integration_state');
    session.integrationStates ||= {};
    session.integrationStates[purpose] = state;
}

function takeIntegrationState(session, purpose, state) {
    const expected = session?.integrationStates?.[purpose];
    if (typeof state !== 'string' || typeof expected !== 'string' || state !== expected) return false;
    delete session.integrationStates[purpose];
    return true;
}

module.exports = { GOOGLE_LOGIN_SCOPES, MICROSOFT_LOGIN_SCOPES, OAUTH_SESSION_NAME, oauthCookieOptions, safeRequestPath, sameOriginRequest, readIdentity, findOrCreateLoginUser, createLoginHandoffs, rememberIntegrationState, takeIntegrationState };
