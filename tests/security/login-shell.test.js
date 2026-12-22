'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const source = fs.readFileSync(path.resolve(__dirname,'../../public/login-shell.js'),'utf8');
const fakeUser = { id:'synthetic-user-id',email:'synthetic@example.invalid',role:'viewer'};
const fakeToken='synthetic-bearer';
function createStorage(initial={}) {
    const map=new Map(Object.entries(initial));
    return { getItem:k=>map.get(k)??null, setItem:(k,v)=>map.set(k,String(v)), removeItem:k=>map.delete(k) };
}
function setup({ search='', initial={}, authFailure=false, gateFailure=false }={}) {
    const fields=new Map(), calls=[], redirects=[];
    const element=id=>{
        if(!fields.has(id))fields.set(id,{style:{},disabled:false,value:'',textContent:'',removeAttribute(){},onclick:null});
        return fields.get(id);
    };
    const location={search,href:'https://app.cloudobjectiq.com/'+search,replace:p=>redirects.push(p)};
    const localStorage=createStorage(initial),sessionStorage=createStorage();
    const context={URL,URLSearchParams,Object,window:{location},location,document:{getElementById:element,title:'Sign in'},localStorage,sessionStorage,history:{replaceState:(_,__,url)=>{location.href='https://app.cloudobjectiq.com'+url;location.search=new URL(location.href).search;}},fetch:async(endpoint,options)=>{
        calls.push({endpoint,options});
        const ok=endpoint==='/api/auth/workspace-access'?!gateFailure:!authFailure;
        return {ok,json:async()=>ok?{success:true,token:fakeToken,user:fakeUser,message:'Recovery instructions.'}:{success:false}};
    }};
    vm.createContext(context); vm.runInContext(source,context);
    return {context,calls,redirects,element,localStorage,sessionStorage,location};
}
const flush=()=>new Promise(resolve=>setImmediate(resolve));
test('password login obtains shell access with bearer only after successful sign-in',async()=>{
    const s=setup();
    s.element('login-email').value=fakeUser.email; s.element('login-password').value='synthetic-only';
    await s.context.window.login();
    assert.deepEqual(s.calls.map(c=>c.endpoint),['/api/auth/login','/api/auth/workspace-access']);
    assert.equal(s.calls[1].options.headers.Authorization,'Bearer '+fakeToken);
    assert.equal(s.localStorage.getItem('ciq_token'),fakeToken);
    assert.deepEqual(s.redirects,['/']);
});
test('failed sign-in or rejected shell never redirects or saves bearer',async()=>{
    for(const options of [{authFailure:true},{gateFailure:true}]) {
        const s=setup(options);
        await s.context.window.login();
        assert.equal(s.localStorage.getItem('ciq_token'),null);
        assert.deepEqual(s.redirects,[]);
        assert.equal(s.element('login-error').style.display,'block');
    }
});
test('OAuth callback exchanges same-origin session then authenticates shell request',async()=>{
    const s=setup({search:'?oauth=complete'}); await flush();
    assert.deepEqual(s.calls.map(c=>c.endpoint),['/api/auth/session','/api/auth/workspace-access']);
    assert.equal(s.calls[0].options.credentials,'same-origin');
    assert.equal(s.location.search,''); assert.deepEqual(s.redirects,['/']);
});
test('legacy URL bearer is removed and never used',async()=>{
    const s=setup({search:'?token=untrusted',initial:{ciq_token:fakeToken}}); await flush();
    assert.equal(s.location.search,'');
    assert.equal(s.localStorage.getItem('ciq_token'),null);
    assert.deepEqual(s.calls,[]);
});
test('existing session migration uses bearer to obtain shell access',async()=>{
    const s=setup({initial:{ciq_token:fakeToken,ciq_user:JSON.stringify(fakeUser)}}); await flush();
    assert.deepEqual(s.calls.map(c=>c.endpoint),['/api/auth/workspace-access']);
    assert.deepEqual(s.redirects,['/']);
});
