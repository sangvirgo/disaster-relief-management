import { readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';

// Persistent, explicitly labelled demo records in the primary local stack. No reset or cleanup SQL.
const config = dotenv.parse(readFileSync(new URL('../../.env', import.meta.url)));
const artifact = new URL('../../../test-artifacts/mission-routing-' + (process.argv.includes('--supplies') ? 'supplies' : 'local') + '.json', import.meta.url);
const ports = { identity:3001, response:3002, logistics:3003 };
async function call(service, path, body, token, expected = 200, key = randomUUID(), method) {
  const response = await fetch(`http://127.0.0.1:${ports[service]}/api/v1/${service}/${path}`, { method: method || (body ? 'POST' : 'GET'), headers: {
    ...(body ? { 'Content-Type': 'application/json', 'Idempotency-Key': key } : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const value = response.status === 204 ? {} : await response.json();
  if (response.status !== expected) throw new Error(`${path}: ${response.status} ${value.code || 'UNKNOWN'} ${value.message || ''}`);
  return value;
}
const login = async username => (await call('identity','auth/login',{ username,password:config.SEED_PASSWORD,client_kind:'NATIVE' })).access_token;

const coord=await login('dieuphoi1');const citizen=await login('nguoidan2');
const skills=await call('response','skills',undefined,coord);
const name='DIỄN TẬP TUYẾN 4 SOS '+Date.now();
const team=await call('response','teams',{name,team_kind:'VOLUNTEER',reporting_mode:'COORDINATOR',external_contact_note:'Đội diễn tập local, không phải sự cố thật.',skill_codes:(skills.items||skills).map(s=>s.code)},coord,201);
await call('response','teams/'+team.id+'/position',{location:{type:'Point',coordinates:[106.698,10.775],source:'COORDINATOR_REPORTED'},captured_at:new Date().toISOString(),note:'Vị trí diễn tập.'},coord,204,randomUUID(),'PUT');
const campaign_id='00000000-0000-4000-8000-0000000000c3';const requests=[];
for(const [index,coordinates] of [[106.700,10.775],[106.702,10.776],[106.704,10.777],[106.708,10.778]].entries()){
 const sos=await call('response','requests',{incident_category_code:'FLOOD',description:'DIỄN TẬP TUYẾN 4 SOS '+String.fromCharCode(65+index)+' - dữ liệu giả lập kiểm thử, cần hỗ trợ di chuyển.',people_affected:2,needs_rescue:true,needs_relief_supplies:index===3,reporter_declared_danger:false,location:{type:'Point',coordinates,source:'MANUAL_PIN'}},citizen,201);
 let d=await call('response','requests/'+sos.id,undefined,coord);
 if(d.campaign_id!==campaign_id){await call('response','requests/'+sos.id+'/attach-campaign',{expected_version:d.version,campaign_id},coord);d=await call('response','requests/'+sos.id,undefined,coord);}
 if(index!==1){
  await call('response','requests/'+sos.id+'/start-verification',{expected_version:d.version},coord);d=await call('response','requests/'+sos.id,undefined,coord);
  await call('response','requests/'+sos.id+'/verify',{expected_version:d.version,basis:'EVIDENCE_REVIEWED',reason:'Đối chiếu dữ liệu diễn tập, không phải sự cố thật.'},coord);d=await call('response','requests/'+sos.id,undefined,coord);
  await call('response','requests/'+sos.id+'/triage',{expected_version:d.version,priority:index===0?'P1':'P3',priority_basis:'COMPLETE',reason:'Ưu tiên do người kiểm thử chọn cho dữ liệu diễn tập.'},coord);
 }
 if(index===3)await call('logistics','needs',{request_id:sos.id,work_cycle:1,item_id:'00000000-0000-4000-8000-0000000a1001',quantity:'1',reason:'Một kg gạo cho SOS diễn tập.'},coord,201);
 requests.push({id:sos.id,tracking_code:sos.tracking_code,stage:index===1?'SUBMITTED':'TRIAGED'});
}
writeFileSync(new URL('../../../test-artifacts/route-recovery-ui.json',import.meta.url),JSON.stringify({campaign_id,team_id:team.id,team_name:name,requests},null,2));
console.log(JSON.stringify({campaign_id,team_name:name,root:requests[0].id,review:requests[1].id}));
