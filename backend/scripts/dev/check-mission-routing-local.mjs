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
const coord = await login('dieuphoi1');
if(process.argv.includes('--resume')) {
  const state=JSON.parse(readFileSync(artifact));
  let view=await call('response',`missions/${state.mission_id}/route`,undefined,coord);
  const act=async(action,stop_id)=>{
    await call('response',`missions/${state.mission_id}/route-actions`,{expected_version:view.version,action,stop_id,recorded_basis:'PHONE',reported_by:'Trưởng đội giả lập',note:'Ghi nhận diễn tập trên dữ liệu kiểm thử local.'},coord);
    view=await call('response',`missions/${state.mission_id}/route`,undefined,coord);
  };
  for(const stop of view.stops.filter(s=>!['COMPLETED','FAILED','CANCELLED'].includes(s.status))) {
    if(stop.status==='PENDING')await act('START',stop.id);
    if(stop.status!=='ON_SCENE')await act('ARRIVE',stop.id);
    if(stop.kind==='WAREHOUSE') {
      for(const target of view.route.supply_plan.targets) {
        let supplies=await call('logistics','supply-requests?mission_id='+state.mission_id,undefined,coord);
        let receipt=supplies.items.find(s=>s.request_id===target.request_id && ['READY','HANDED_OVER'].includes(s.status));
        if(!receipt) receipt=await call('logistics','supply-requests',{mission_id:state.mission_id,request_id:target.request_id,warehouse_id:view.route.supply_plan.warehouse.id,lines:target.lines},coord,201);
        if(receipt.status==='READY')await call('logistics','supply-requests/'+receipt.id+'/hand-over',{expected_version:receipt.version,pickup_code:receipt.pickup_code},await login('vanhanh1'));
      }
      const fulfillment=await call('logistics','requests/'+state.requests[2].id+'/fulfillment',undefined,coord);
      assert(fulfillment.needs.some(n=>Number(n.issued_unsettled)===1 && Number(n.delivered)===0),'Warehouse pickup must not count as delivery');
    }
    if(view.route.supply_plan.targets.some(t=>t.request_id===stop.request_id)) {
      await call('response',`missions/${state.mission_id}/route-actions`,{expected_version:view.version,action:'COMPLETE_STOP',stop_id:stop.id,recorded_basis:'PHONE',reported_by:'Đội diễn tập',note:'Kiểm tra không hoàn thành trước khi giao hàng.'},coord,409);
      const supplies=await call('logistics','supply-requests?mission_id='+state.mission_id,undefined,coord);
      const receipt=supplies.items.find(s=>s.request_id===stop.request_id && s.status==='HANDED_OVER');
      assert(receipt);
      await call('logistics','supply-requests/'+receipt.id+'/deliver',{expected_version:receipt.version,reason:'Đã giao đủ hàng tại SOS giả lập.'},coord);
    }
    await act('COMPLETE_STOP',stop.id);
  }
  assert.equal(view.status,'COMPLETED');
  console.log(JSON.stringify({stage:'SUPPLY_ROUTE_COMPLETED',mission_id:state.mission_id,stop_count:view.stops.length}));
  process.exit(0);
}
if (process.argv.includes('--prepare')) {
  const citizen = await login('nguoidan1');
  const campaigns = await call('response','campaigns?status=ACTIVE&limit=100',undefined,coord);
  const campaign = campaigns.items.find(c => /Hồ Chí Minh/i.test(c.name)) || campaigns.items[0];
  assert(campaign,'An active campaign is required');
  const skills = await call('response','skills',undefined,coord);
  const team = await call('response','teams',{ name:'KIỂM THỬ GOM SOS · '+new Date().toISOString(),team_kind:'VOLUNTEER',reporting_mode:'COORDINATOR',
    external_contact_note:'Đội giả lập để kiểm thử luồng gom SOS trên máy local.',skill_codes:(skills.items || skills).map(s=>s.code) },coord,201);
  await call('response',`teams/${team.id}/position`,{ location:{type:'Point',coordinates:[106.698,10.775],source:'COORDINATOR_REPORTED'},captured_at:new Date().toISOString(),note:'Vị trí giả lập kiểm thử.' },coord,204,randomUUID(),'PUT');
  const requests=[];
  // One need per route since 2026-12-15: a group is all rescue or all relief (ROUTE_NEEDS_MIXED otherwise).
  const supplies=process.argv.includes('--supplies');
  for (const [index,coordinates] of [[106.7000,10.7750],[106.7040,10.7760],[106.7080,10.7780]].entries()) {
    const sos=await call('response','requests',{ incident_category_code:'FLOOD',description:supplies?`KIỂM THỬ GIẢ LẬP GOM SOS ${index+1}: đã an toàn nhưng cần nhu yếu phẩm.`:`KIỂM THỬ GIẢ LẬP GOM SOS ${index+1}: cần đội hỗ trợ di chuyển đến nơi an toàn, không yêu cầu hàng.`,people_affected:2,
      needs_rescue:!supplies,needs_relief_supplies:supplies,reporter_declared_danger:false,location:{type:'Point',coordinates,source:'MANUAL_PIN'} },citizen,201);
    let detail=await call('response',`requests/${sos.id}`,undefined,coord);
    if(detail.campaign_id!==campaign.id) {await call('response',`requests/${sos.id}/attach-campaign`,{expected_version:detail.version,campaign_id:campaign.id},coord); detail=await call('response',`requests/${sos.id}`,undefined,coord);}
    await call('response',`requests/${sos.id}/start-verification`,{expected_version:detail.version},coord);
    detail=await call('response',`requests/${sos.id}`,undefined,coord);
    await call('response',`requests/${sos.id}/verify`,{expected_version:detail.version,basis:'EVIDENCE_REVIEWED',reason:'Đối chiếu dữ liệu giả lập phục vụ kiểm thử local, không có sự cố thật.'},coord);
    detail=await call('response',`requests/${sos.id}`,undefined,coord);
    await call('response',`requests/${sos.id}/triage`,{expected_version:detail.version,priority:index===1?'P1':'P3',priority_basis:'COMPLETE',reason:'Ưu tiên do người kiểm thử chọn cho dữ liệu giả lập.'},coord);
    if(supplies && index===2) await call('logistics','needs',{request_id:sos.id,work_cycle:1,item_id:'00000000-0000-4000-8000-0000000a1001',quantity:'1',reason:'Nhu cầu giả lập đã được người kiểm thử đối chiếu.'},coord,201);
    requests.push({id:sos.id,tracking_code:sos.tracking_code});
  }
  writeFileSync(artifact,JSON.stringify({team_id:team.id,campaign_id:campaign.id,requests},null,2));
  console.log(JSON.stringify({stage:'PREPARED',team_id:team.id,requests:requests.map(r=>r.id)}));
} else {
  const state=JSON.parse(readFileSync(artifact));
  const nearby=await call('response',`requests/${state.requests[0].id}/nearby-suggestions?limit=1`,undefined,coord);
  assert(nearby.items.length===1 && nearby.more && nearby.cursor,'Nearby list must paginate');
  const next=await call('response',`requests/${state.requests[0].id}/nearby-suggestions?limit=1&cursor=${encodeURIComponent(nearby.cursor)}`,undefined,coord);
  assert.notEqual(nearby.items[0].id,next.items[0]?.id);
  const dto={anchor_request_id:state.requests[0].id,request_ids:state.requests.map(r=>r.id),team_id:state.team_id,override_reason:'Đội giả lập đã chuẩn bị để kiểm thử.'};
  const key=randomUUID();
  let draft=await call('response','mission-drafts',dto,coord,202,key);
  assert.equal((await call('response','mission-drafts',dto,coord,202,key)).id,draft.id);
  for(let i=0;i<30 && ['QUEUED','COMPUTING'].includes(draft.status);i++){await new Promise(r=>setTimeout(r,2000));draft=await call('response',`mission-drafts/${draft.id}`,undefined,coord);}
  assert.equal(draft.status,'READY',draft.error_code || 'route not ready');
  assert.equal(draft.route.stops[0].id,state.requests[1].id,'P1 must be visited first');
  assert(draft.route.geometry.coordinates.length>3,'Real road geometry is required');
  const notices=await call('response','notices?limit=100',undefined,coord);
  assert(notices.items.some(n=>n.notice_type==='MISSION_ROUTE_READY' && n.payload.draft_id===draft.id),'Ready notice required');
  state.draft_id=draft.id;writeFileSync(artifact,JSON.stringify(state,null,2));
  if(process.argv.includes('--offer')){
    const offerKey=randomUUID();const offerBody={expected_version:draft.version};
    const mission=await call('response',`mission-drafts/${draft.id}/offer`,offerBody,coord,201,offerKey);
    assert.equal((await call('response',`mission-drafts/${draft.id}/offer`,offerBody,coord,201,offerKey)).id,mission.id);
    state.mission_id=mission.id;writeFileSync(artifact,JSON.stringify(state,null,2));
    for(const sos of state.requests){ const d=await call('response',`requests/${sos.id}`,undefined,coord);assert(d.active_missions.items.some(m=>m.id===mission.id));}
    let view=await call('response',`missions/${mission.id}/route`,undefined,coord);
    assert.equal(view.stops.length,process.argv.includes('--supplies') ? 4 : 3);
    const act=async(action,stop_id)=>{await call('response',`missions/${mission.id}/route-actions`,{expected_version:view.version,action,...(stop_id?{stop_id}:{}),recorded_basis:'PHONE',reported_by:'Trưởng đội giả lập',note:'Ghi nhận diễn tập trên dữ liệu kiểm thử local.'},coord);view=await call('response',`missions/${mission.id}/route`,undefined,coord);};
    await act('ACCEPT');
    if(process.argv.includes('--supplies')) {
      const stockBefore=await call('logistics', 'requests/'+state.requests[2].id+'/fulfillment',undefined,coord);
      for(const stop of view.stops) {
        await act('START',stop.id);await act('ARRIVE',stop.id);
        if(stop.kind==='WAREHOUSE') {
          await call('response', 'missions/'+mission.id+'/route-actions',{expected_version:view.version,action:'COMPLETE_STOP',stop_id:stop.id,recorded_basis:'PHONE',reported_by:'Đội diễn tập',note:'Chưa lấy hàng, kiểm tra chặn chuyển điểm.'},coord,409);
          for(const target of view.route.supply_plan.targets) {
            const supply=await call('logistics','supply-requests',{mission_id:mission.id,request_id:target.request_id,warehouse_id:view.route.supply_plan.warehouse.id,lines:target.lines},coord,201);
            await call('logistics','supply-requests/'+supply.id+'/hand-over',{expected_version:supply.version,pickup_code:supply.pickup_code},await login('vanhanh1'));
          }
          const fulfillment=await call('logistics', 'requests/'+state.requests[2].id+'/fulfillment',undefined,coord);
          assert.equal(JSON.stringify(fulfillment).includes('"issued_unsettled":"1"'),true,'Pickup must remain unsettled until SOS delivery');
        }
        if(stop.request_id===state.requests[2].id) {
          await call('response','missions/'+mission.id+'/route-actions',{expected_version:view.version,action:'COMPLETE_STOP',stop_id:stop.id,recorded_basis:'PHONE',reported_by:'Đội diễn tập',note:'Chưa giao, kiểm tra chặn hoàn thành.'},coord,409);
          const supplies=await call('logistics','supply-requests?mission_id='+mission.id,undefined,coord);
          const receipt=supplies.items.find(r=>r.request_id===stop.request_id && r.status==='HANDED_OVER');
          await call('logistics','supply-requests/'+receipt.id+'/deliver',{expected_version:receipt.version,reason:'Đã giao đủ hàng tại SOS giả lập.'},coord);
        }
        await act('COMPLETE_STOP',stop.id);
      }
      assert.equal(view.status,'COMPLETED');
      console.log(JSON.stringify({stage:'SUPPLY_ROUTE_COMPLETED',mission_id:mission.id,stop_count:view.stops.length,stock_before_loaded:!!stockBefore}));
      process.exit(0);
    }
    const first=view.stops[0];await act('START',first.id);await act('ARRIVE',first.id);await act('COMPLETE_STOP',first.id);
    assert.equal(view.stops[0].status,'COMPLETED');assert.equal(view.stops[1].status,'PENDING');assert.equal(view.status,'ACCEPTED');
    console.log(JSON.stringify({stage:'OFFERED_AND_FIRST_STOP_COMPLETED',mission_id:mission.id,draft_id:draft.id,stops:view.stops.map(s=>({sequence:s.sequence,status:s.status}))}));
  } else console.log(JSON.stringify({stage:'READY_FOR_UI',draft_id:draft.id,stops:draft.route.stops.length,distance_m:draft.route.distance_m}));
}
