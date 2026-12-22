'use strict';

const path = require('node:path');

const PURPOSE = 'workspace_shell';

/** This cookie only authorizes delivery of the UI shell, never an API or customer data. */
function createWorkspaceGate(jwt, secret, env = process.env) {
    const secure = env.NODE_ENV === 'production' || /^https:\/\//i.test(env.APP_URL || '');
    const name = secure ? '__Host-ciq-workspace' : 'ciq-workspace';
    const options = { httpOnly: true, secure, sameSite: 'lax', path: '/' };

    function read(req) {
        try {
            const values = String(req.headers.cookie || '').split(';')
                .map(part => part.trim()).filter(part => part.startsWith(name + '='));
            if (values.length !== 1) return null;
            const token = decodeURIComponent(values[0].slice(name.length + 1));
            const claims = jwt.verify(token, secret, { algorithms: ['HS256'] });
            if (claims.purpose !== PURPOSE || typeof claims.sub !== 'string' || !claims.sub ||
                typeof claims.exp !== 'number') return null;
            return claims;
        } catch (_) { return null; }
    }

    function issue(res, user) {
        const now = Math.floor(Date.now() / 1000);
        const expires = Math.min(Number(user.exp), now + 7200);
        if (!Number.isFinite(expires) || expires <= now || typeof user.user_id !== 'string' || !user.user_id) return false;
        const token = jwt.sign({ purpose: PURPOSE, sub: user.user_id, exp: expires }, secret, { algorithm: 'HS256' });
        res.cookie(name, token, { ...options, maxAge: (expires - now) * 1000 });
        return true;
    }

    function clear(res) { res.clearCookie(name, options); }

    return { read, issue, clear };
}

function configureWorkspaceShell(app, { jwt, secret, authenticate, sameOriginRequest, root, env = process.env }) {
    const gate = createWorkspaceGate(jwt, secret, env);
    const publicFile = path.join(root, 'public', 'index.html');
    const privateFile = path.join(root, 'src', 'private', 'workspace.html');

    app.post('/api/auth/workspace-access', authenticate, (req, res) => {
        res.set('Cache-Control', 'no-store');
        if (!sameOriginRequest(req)) return res.status(403).json({ error: 'Invalid origin' });
        if (!gate.issue(res, req.user)) return res.status(401).json({ error: 'Session expired' });
        return res.json({ success: true });
    });

    app.post('/api/auth/workspace-close', (req, res) => {
        res.set('Cache-Control', 'no-store');
        if (!sameOriginRequest(req)) return res.status(403).json({ error: 'Invalid origin' });
        gate.clear(res);
        return res.json({ success: true });
    });

    app.get(['/', '/index.html'], (req, res) => {
        res.set('Cache-Control', 'private, no-store');
        res.vary('Cookie');
        // Never use the requester IP, bot detection or User-Agent for this decision.
        return res.sendFile(gate.read(req) ? privateFile : publicFile);
    });

    return gate;
}

module.exports = { createWorkspaceGate, configureWorkspaceShell };
