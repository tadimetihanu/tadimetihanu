'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');
const path = require('node:path');
const { once } = require('node:events');
const { authenticate, SECRET_KEY } = require('../../src/middleware/auth');
const { sameOriginRequest } = require('../../src/utils/oauth_login');
const { configureWorkspaceShell } = require('../../src/utils/workspace_shell');
const root = path.resolve(__dirname, '../..');
const origin = 'https://app.cloudobjectiq.com';
const env = { NODE_ENV: 'production', APP_URL: origin };
const user = { user_id: 'synthetic-user-id', email: 'synthetic@example.invalid', role: 'viewer' };
let server, base;
const bearer = jwt.sign(user, SECRET_KEY, { expiresIn: '2m' });
let gateCookie, gateToken;
const fresh = async (url, options = {}) => fetch(base + url, options);

before(async () => {
    const app = express();
    app.use(express.json());
    configureWorkspaceShell(app, { jwt, secret: SECRET_KEY, authenticate, sameOriginRequest: req => sameOriginRequest(req, env), root, env });
    app.get('/api/auth/me', authenticate, (req,res) => res.json(req.user));
    app.use(express.static(path.join(root, 'public')));
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    base = 'http://127.0.0.1:' + server.address().port;
});
after(() => server && server.close());

test('anonymous visitor and crawler receive the same public sign-in content', async () => {
    for (const route of ['/', '/index.html', '/?oauth=complete']) {
        const human = await fresh(route, {headers: {'User-Agent':'test-browser'}});
        const crawler = await fresh(route, {headers: {'User-Agent':'test-crawler'}});
        const h = await human.text(), c = await crawler.text();
        assert.equal(h, c);
        assert.match(h, /Sign in to CloudObjectIQ/);
        assert.match(h, /Never enter your Google or Microsoft password here/);
        assert.doesNotMatch(h, /id="app-container"|gmail-cred-client-secret|cfg-minio-secret|ingest-pass|Refresh Token|admin-overlay/);
        assert.equal(human.headers.get('cache-control'),'private, no-store');
    }
});
test('private shell cannot be obtained from either static path', async () => {
    for (const path of ['/workspace.html','/src/private/workspace.html','/private/workspace.html']) {
        assert.equal((await fresh(path)).status,404);
    }
});
test('workspace access requires valid bearer and same origin', async () => {
    const opts = {method:'POST', headers:{'Content-Type':'application/json', Origin:origin}, body:'{}'};
    assert.equal((await fresh('/api/auth/workspace-access',opts)).status,401);
    assert.equal((await fresh('/api/auth/workspace-access',{ ...opts,headers:{...opts.headers,Authorization:'Bearer invalid'}})).status,401);
    assert.equal((await fresh('/api/auth/workspace-access',{ ...opts,headers:{...opts.headers,Origin:'https://foreign.invalid',Authorization:'Bearer '+bearer}})).status,403);
});
test('valid bearer issues host-only, expiring HttpOnly Secure shell cookie', async () => {
    const r = await fresh('/api/auth/workspace-access',{method:'POST',headers:{Authorization:'Bearer '+bearer,Origin:origin}});
    assert.equal(r.status,200);
    const cookie = r.headers.get('set-cookie');
    assert.match(cookie,/^__Host-ciq-workspace=/);
    assert.match(cookie,/; Secure/); assert.match(cookie,/; HttpOnly/); assert.match(cookie,/; SameSite=Lax/); assert.match(cookie,/; Path=\//);
    assert.doesNotMatch(cookie,/; Domain=/i);
    gateCookie=cookie.split(';')[0];
    gateToken=decodeURIComponent(gateCookie.split('=')[1]);
    const claims=jwt.verify(gateToken, SECRET_KEY,{algorithms:['HS256']});
    assert.equal(claims.purpose,'workspace_shell');
    assert.equal(claims.sub,user.user_id);
    assert.ok(claims.exp<=jwt.decode(bearer).exp);
});
test('valid gate gets workspace shell but does not authenticate APIs', async () => {
    const r = await fresh('/',{headers:{Cookie:gateCookie}});
    const html = await r.text();
    assert.match(html,/id="app-container"/);
    assert.match(html,/id="gmail-cred-client-secret"/);
    assert.doesNotMatch(html,/value="password123"/);
    assert.equal((await fresh('/api/auth/me',{headers:{Cookie:gateCookie}})).status,401);
    assert.equal((await fresh('/api/auth/me',{headers:{Authorization:'Bearer '+gateToken}})).status,401);
    assert.equal((await fresh('/api/auth/me',{headers:{Authorization:'Bearer '+bearer}})).status,200);
});
test('invalid, expired, duplicated and wrong-purpose cookies fail closed', async () => {
    const expired=jwt.sign({purpose:'workspace_shell',sub:'synthetic-user-id',exp:Math.floor(Date.now()/1000)-1},SECRET_KEY);
    for(const cookie of ['__Host-ciq-workspace=bad', '__Host-ciq-workspace='+expired, '__Host-ciq-workspace='+bearer, gateCookie+'; '+gateCookie]) {
        const html=await (await fresh('/',{headers:{Cookie:cookie}})).text();
        assert.doesNotMatch(html,/id="app-container"/);
    }
});
test('same-origin logout expires cookie and cross-origin logout is rejected',async () => {
    const bad=await fresh('/api/auth/workspace-close',{method:'POST',headers:{Origin:'https://foreign.invalid',Cookie:gateCookie}});
    assert.equal(bad.status,403);
    const r=await fresh('/api/auth/workspace-close',{method:'POST',headers:{Origin:origin,Cookie:gateCookie}});
    assert.equal(r.status,200); assert.match(r.headers.get('set-cookie'),/^__Host-ciq-workspace=;/); assert.match(r.headers.get('set-cookie'),/Expires=Thu, 01 Jan 1970/);
});
