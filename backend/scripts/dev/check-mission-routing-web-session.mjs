import {readFileSync} from 'node:fs';
import dotenv from 'dotenv';
import assert from 'node:assert/strict';
const env=dotenv.parse(readFileSync(new URL('../../.env',import.meta.url)));
const jar=new Map();let csrf='';
async function call(service,path,body){
 const r=await fetch('http://localhost:5174/api/v1/'+service+'/'+path,{method:body?'POST':'GET',headers:{Origin:'http://localhost:5174',Cookie:[...jar].map(([k,v])=>k+'='+v).join('; '),...(body?{'Content-Type':'application/json','X-CSRF-Token':csrf}:{})},...(body?{body:JSON.stringify(body)}:{})});
 for(const c of r.headers.getSetCookie()){const [pair]=c.split(';');const i=pair.indexOf('=');jar.set(pair.slice(0,i),pair.slice(i+1));}
 const data=await r.json();assert.equal(r.status,200,path+': '+data.code);return data;
}
csrf=(await call('identity','auth/csrf')).csrf_token;
await call('identity','auth/login',{username:'dieuphoi1',password:env.SEED_PASSWORD,client_kind:'WEB'});
csrf=(await call('identity','auth/csrf')).csrf_token;
const me=await call('identity','me');const drafts=await call('response','mission-drafts?limit=10');
assert(drafts.items.length);const d=await call('response','mission-drafts/'+drafts.items[0].id);
console.log(JSON.stringify({web_cookie_session:true,local_be:true,actor:me.username||me.user?.username||'dieuphoi1',draft_status:d.status}));
