const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { GOOGLE_LOGIN_SCOPES, MICROSOFT_LOGIN_SCOPES, oauthCookieOptions, safeRequestPath, sameOriginRequest, readIdentity, findOrCreateLoginUser, createLoginHandoffs, rememberIntegrationState, takeIntegrationState } = require('../../src/utils/oauth_login');
const googleProfile = { id:'google-sub', oauth_provider:'google', emails:[{ value:'Tester@Example.com', verified:true }], displayName:'Tester' };
test('basic provider scopes request identity only', () => {
    assert.deepEqual(GOOGLE_LOGIN_SCOPES,['openid','profile','email']);
    assert.deepEqual(MICROSOFT_LOGIN_SCOPES,['user.read']);
});
test('staging HTTPS session cookie is HttpOnly, Secure and SameSite=Lax', () => {
    const cookie = oauthCookieOptions({NODE_ENV:'production'});
    assert.equal(cookie.httpOnly,true); assert.equal(cookie.secure,true); assert.equal(cookie.sameSite,'lax');
    assert.equal(oauthCookieOptions({NODE_ENV:'development',APP_URL:'https://staging.example.com'}).secure,true);
    assert.equal(oauthCookieOptions({NODE_ENV:'development',APP_URL:'http://localhost:3001'}).secure,false);
});
test('request logs redact query strings', () => assert.equal(safeRequestPath({url:'/api/auth/google/callback?code=secret&state=private'}),'/api/auth/google/callback'));
test('cross-origin session exchange is rejected', () => {
    const req = headers => ({get:k=>headers[k],protocol:'https'});
    const env={APP_URL:'https://staging.example.com'};
    assert.equal(sameOriginRequest(req({origin:'https://evil.example.com','sec-fetch-site':'same-site'}),env),false);
    assert.equal(sameOriginRequest(req({origin:'https://staging.example.com','sec-fetch-site':'same-origin'}),env),true);
    assert.equal(sameOriginRequest(req({origin:'https://evil.example.com'}),env),false);
});
test('Google OAuth email must be verified; identity is normalized', () => {
    assert.equal(readIdentity(googleProfile).email,'tester@example.com');
    assert.throws(()=>readIdentity({...googleProfile,emails:[{value:'tester@example.com',verified:false}]}),/unverified_email/);
});
test('Microsoft identity uses provider subject and does not require Google email claims', () => {
    assert.equal(readIdentity({id:'ms-sub',oauth_provider:'microsoft',userPrincipalName:'tester@example.com'}).subject,'ms-sub');
});
test('existing account is resolved by provider and subject, not email', async () => {
    const db={get:async (q,args)=>{assert.match(q,/oauth_provider = \? AND oauth_id = \?/);assert.deepEqual(args,['google','google-sub']);return {user_id:'existing',email:'old@example.com',role:'viewer'};},run:()=>assert.fail('must not create duplicate user')};
    assert.equal((await findOrCreateLoginUser(db,{},readIdentity(googleProfile))).user_id,'existing');
});
test('matching email alone cannot auto-link an existing account', async () => {
    const db={get:async q=>q.includes('oauth_provider')?null:{user_id:'admin-id'},run:()=>assert.fail('must not relink existing account')};
    await assert.rejects(findOrCreateLoginUser(db,{},readIdentity(googleProfile)),/account_link_required/);
});
test('new SSO account is least privilege with no provider token persisted',async()=>{
    let values;const db={get:async()=>null,run:async (q,args)=>{assert.doesNotMatch(q,/refresh_token|access_token/);values=args;}};
    const bcrypt={hashSync:password=>{assert.equal(password.length,64);return 'generated-hash';}};
    const result=await findOrCreateLoginUser(db,bcrypt,readIdentity({...googleProfile,accessToken:'provider-token',refreshToken:'refresh-token'}));
    assert.equal(result.role,'viewer'); assert.equal(values.length,7); assert.ok(!values.includes('provider-token')); assert.ok(!values.includes('refresh-token'));
});
test('handoff is session bound, single use, and expires',()=>{
    let now=0;const flow=createLoginHandoffs({now:()=>now,ttlMs:20});const user={user_id:crypto.randomUUID()};
    const ticket=flow.issue('a',user);assert.equal(flow.take('b',ticket),null);assert.deepEqual(flow.take('a',ticket),user);assert.equal(flow.take('a',ticket),null);
    const expired=flow.issue('a',user); now=21;assert.equal(flow.take('a',expired),null);
});
test('optional integrations require their own browser-bound state and consume it',()=>{
    const s={};rememberIntegrationState(s,'gmail_connect','https://example.com/oauth?state=random-signed-state');
    assert.equal(takeIntegrationState({},'gmail_connect','random-signed-state'),false);
    assert.equal(takeIntegrationState(s,'gdrive_connect','random-signed-state'),false);
    assert.equal(takeIntegrationState(s,'gmail_connect','other'),false);
    assert.equal(takeIntegrationState(s,'gmail_connect','random-signed-state'),true);
    assert.equal(takeIntegrationState(s,'gmail_connect','random-signed-state'),false);
});
