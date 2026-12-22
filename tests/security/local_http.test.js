'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const os = require('node:os');
const net = require('node:net');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const root=path.resolve(__dirname,'../..');
let tmp, child, base, bearer, loginCookie, integrationUrl, integrationCookie;
let logs='';
const email='security-tester@example.com', password='isolated-test-pw-1234';
const secret=crypto.randomBytes(32).toString('hex');
async function randomPort(){const server=net.createServer();await new Promise((resolve,reject)=>server.listen(0,'127.0.0.1',resolve).once('error',reject));const port=server.address().port;await new Promise(resolve=>server.close(resolve));return port;}
const cookieFrom=res=>res.headers.get('set-cookie')?.split(';')[0];
const req=(route,options={})=>fetch(base+route,{redirect:'manual',...options});
const json=(body,headers={})=>({method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify(body)});
const auth=()=>({Authorization:`Bearer ${bearer}`});

before(async()=>{
    // Work on a temporary source copy and fresh SQLite. No production env, DB,
    // OAuth credentials, or network calls to providers are used by these tests.
    tmp=await fs.mkdtemp(path.join(os.tmpdir(),'ciq-staging-test-'));
    for(const dir of ['src','public']) await fs.cp(path.join(root,dir),path.join(tmp,dir),{recursive:true});
    await fs.symlink(path.join(root,'node_modules'),path.join(tmp,'node_modules'),'dir');
    const port=await randomPort();base=`http://127.0.0.1:${port}`;
    const env={PATH:process.env.PATH,HOME:tmp,USERPROFILE:tmp,NODE_ENV:'development',PORT:String(port),APP_URL:base,JWT_SECRET:secret,SESSION_SECRET:crypto.randomBytes(32).toString('hex'),TOKEN_ENCRYPTION_KEY:crypto.randomBytes(32).toString('hex'),GOOGLE_CLIENT_ID:'fake-ciq-google-client',GOOGLE_CLIENT_SECRET:'fake-ciq-google-secret',MICROSOFT_CLIENT_ID:'fake-ciq-ms-client',MICROSOFT_CLIENT_SECRET:'fake-ciq-ms-secret',ENABLE_DORIS_ENGINE:'false',ENABLE_DQE:'false',ML_SERVICE_URL:'http://127.0.0.1:1'};
    child=spawn(process.execPath,['src/server.js'],{cwd:tmp,env,stdio:['ignore','pipe','pipe']});
    child.stdout.on('data',x=>{logs=(logs+x).slice(-20000)});child.stderr.on('data',x=>{logs=(logs+x).slice(-20000)});
    for(let i=0;i<100;i++){
        if(child.exitCode!==null) throw new Error('Local server exited: '+logs.slice(-3000));
        try {const r=await req('/health');if(r.ok)return;}catch(_){ }
        await new Promise(resolve=>setTimeout(resolve,200));
    }
    throw new Error('Local server failed to become healthy: '+logs.slice(-3000));
},{timeout:30000});
after(async()=>{if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),new Promise(resolve=>setTimeout(resolve,3000))]);if(child.exitCode===null)child.kill('SIGKILL');}if(tmp)await fs.rm(tmp,{recursive:true,force:true});});

test('public home shows operator and identity-only sign-in disclosure',async()=>{const res=await req('/');assert.equal(res.status,200);const body=await res.text();assert.match(body,/Datainseek Technologies Pvt Ltd/);assert.match(body,/requires separate authorization after sign-in/);assert.equal(res.headers.get('referrer-policy'),'no-referrer');});
test('public privacy and terms pages are available',async()=>{for(const route of ['/privacy','/terms']){const r=await req(route);assert.equal(r.status,200);assert.match(await r.text(),/Datainseek Technologies Pvt Ltd/);}});
test('fresh local password registration and password sign-in still work',async()=>{const reg=await req('/api/auth/register',json({email,password,displayName:'Local tester'}));assert.equal(reg.status,201,await reg.clone().text());const login=await req('/api/auth/login',json({email,password}));assert.equal(login.status,200);const body=await login.json();assert.ok(body.success&&body.token);bearer=body.token;const me=await req('/api/auth/me',{headers:auth()});assert.equal(me.status,200);assert.equal((await me.json()).user.email,email);});
test('actual server only exposes workspace markup after bearer-authenticated gate exchange',async()=>{
    const anon=await req('/');assert.equal(anon.status,200);assert.doesNotMatch(await anon.text(),/id="app-container"|gmail-cred-client-secret/);
    assert.equal((await req('/api/auth/workspace-access',json({}))).status,401);
    const grant=await req('/api/auth/workspace-access',json({},auth()));assert.equal(grant.status,200);
    const cookie=cookieFrom(grant);assert.match(cookie,/ciq-workspace=/);
    const workspace=await req('/',{headers:{Cookie:cookie}});assert.equal(workspace.status,200);assert.match(await workspace.text(),/id="app-container"/);
    assert.equal((await req('/api/auth/me',{headers:{Cookie:cookie}})).status,401);
    const logout=await req('/api/auth/workspace-close',json({},{Cookie:cookie}));assert.equal(logout.status,200);assert.match(logout.headers.get('set-cookie'),/ciq-workspace=;/);
});
test('invalid passwords and unauthenticated API calls fail',async()=>{assert.equal((await req('/api/auth/login',json({email,password:'incorrect'}))).status,401);assert.equal((await req('/api/auth/me')).status,401);assert.equal((await req('/api/auth/session',json({}))).status,401);});
test('Google redirect uses identity scopes, state and PKCE, not Gmail or Drive permission',async()=>{const r=await req('/api/auth/google');assert.equal(r.status,302);const url=new URL(r.headers.get('location'));assert.equal(url.hostname,'accounts.google.com');assert.deepEqual(new Set(url.searchParams.get('scope').split(' ')),new Set(['openid','profile','email']));assert.ok(url.searchParams.get('state'));assert.equal(url.searchParams.get('code_challenge_method'),'S256');assert.ok(url.searchParams.get('code_challenge'));assert.notEqual(url.searchParams.get('access_type'),'offline');const cookie=r.headers.get('set-cookie');assert.match(cookie,/HttpOnly/i);assert.match(cookie,/SameSite=Lax/i);loginCookie=cookieFrom(r);});
test('Microsoft redirect uses basic user.read only, with state and PKCE',async()=>{const r=await req('/api/auth/microsoft');assert.equal(r.status,302);const url=new URL(r.headers.get('location'));assert.equal(url.hostname,'login.microsoftonline.com');assert.deepEqual(url.searchParams.get('scope').toLowerCase().split(' '),['user.read']);assert.ok(url.searchParams.get('state'));assert.equal(url.searchParams.get('code_challenge_method'),'S256');});
test('invalid Google OAuth state is rejected before provider token exchange',async()=>{const r=await req('/api/auth/google/callback?code=not-real&state=wrong',{headers:{Cookie:loginCookie}});assert.equal(r.status,302);assert.equal(r.headers.get('location'),'/?error=auth_failed');});
test('cross-origin login handoff is rejected',async()=>{const r=await req('/api/auth/session',json({},{Origin:'https://unrelated.example','Sec-Fetch-Site':'cross-site'}));assert.equal(r.status,403);});
test('optional Gmail credentials are not created on password sign-in, connection requires authenticated action',async()=>{const status=await req('/api/gmail/status',{headers:auth()});assert.equal(status.status,200);assert.equal((await status.json()).connected,false);assert.equal((await req('/api/gmail/oauth/url',json({}))).status,401);const r=await req('/api/gmail/oauth/url',json({},auth()));assert.equal(r.status,200);const data=await r.json();assert.ok(data.success&&data.url,JSON.stringify(data));integrationUrl=new URL(data.url);integrationCookie=cookieFrom(r);assert.ok(integrationCookie);assert.match(integrationUrl.searchParams.get('scope'),/gmail\.readonly/);});
test('integration state cannot be used as API bearer token',async()=>{const r=await req('/api/auth/me',{headers:{Authorization:`Bearer ${integrationUrl.searchParams.get('state')}`}});assert.equal(r.status,401);});
test('integration callback requires same browser; state is consumed after denial',async()=>{const route='/api/auth/google/callback?error=access_denied&state='+encodeURIComponent(integrationUrl.searchParams.get('state'));const wrong=await req(route);assert.equal(wrong.headers.get('location'),'/?gmail_error=invalid_oauth_state');const same=await req(route,{headers:{Cookie:integrationCookie}});assert.equal(same.headers.get('location'),'/?gmail_error=authorization_denied');const replay=await req(route,{headers:{Cookie:integrationCookie}});assert.equal(replay.headers.get('location'),'/?gmail_error=invalid_oauth_state');});
test('legacy token URL is never trusted and page strips it client-side',async()=>{const js=await (await req('/app.js')).text();assert.match(js,/Never accept an access token from the URL/);assert.doesNotMatch(js,/setItem\(['"]ciq_token['"],\s*_urlParams\.get\(['"]token/);assert.match(js,/fetch\('\/api\/auth\/session'/);assert.match(js,/el\.textContent = `\$\{type/);});
test('sensitive callback query values were not logged',()=>{assert.doesNotMatch(logs,/code=not-real|state=wrong|error=access_denied&state=/);});
