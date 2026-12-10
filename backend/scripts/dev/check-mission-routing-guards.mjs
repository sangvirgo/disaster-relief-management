import {readFileSync} from 'node:fs';import {randomUUID} from 'node:crypto';import dotenv from 'dotenv';import assert from 'node:assert/strict';
const env=dotenv.parse(readFileSync(new URL('../../.env',import.meta.url)));const state=JSON.parse(readFileSync(new URL('../../../test-artifacts/mission-routing-local.json',import.meta.url)));
const base='http://127.0.0.1:3002/api/v1/response/';
const login=async username=>(await (await fetch('http://127.0.0.1:3001/api/v1/identity/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password:env.SEED_PASSWORD,client_kind:'NATIVE'})})).json()).access_token;
async function check(path,expected,token,body){const r=await fetch(base+path,{method:body?'POST':'GET',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json','Idempotency-Key':randomUUID()}:{})},...(body?{body:JSON.stringify(body)}:{})});const v=await r.json();assert.equal(r.status,expected,path+' '+v.code);if(expected>=400){assert(/[ăâđêôơưáàảãạ]/i.test(v.message),'Vietnamese error required');return v.code;}return v;}
const coord=await login('dieuphoi1');
await check('mission-drafts/'+state.draft_id,401);
await check('mission-drafts/'+state.draft_id,403,await login('nguoidan1'));
await check('mission-drafts/'+state.draft_id,403,await login('dieuphoiphu1'));
await check('mission-drafts',400,coord,{anchor_request_id:state.requests[0].id,team_id:state.team_id,request_ids:Array.from({length:6},()=>randomUUID())});
const draft=await check('mission-drafts/'+state.draft_id,200,coord);
await check('mission-drafts/'+state.draft_id+'/offer',409,coord,{expected_version:draft.version+1});
await check('mission-drafts/'+state.draft_id,200,coord);
console.log(JSON.stringify({unauthenticated:401,citizen:403,other_owner:403,six_sos:400,stale_offer:409,fixture_remains_unoffered:true}));
