import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { randomUUID, randomBytes, createHmac } from 'node:crypto';
import assert from 'node:assert/strict';
import dotenv from 'dotenv';
import { VALID_PNG } from '../smoke/lib/valid-png.mjs';

// Host-only API checks against the primary local C48 stack. No resets, SQL cleanup or production URLs.
const env = dotenv.parse(readFileSync(new URL('../../.env', import.meta.url)));
const root = new URL('../../../test-artifacts/', import.meta.url);
const stateFile = new URL('evening-flow-state.json', root);
const suite = process.argv[2] || 'basics';
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile)) : { suffix: Date.now().toString(36) };
const results = [];
const sessions = new Map();
const password = (name, temporary = false) => 'Qa!' + createHmac('sha256', env.SEED_PASSWORD).update(`${temporary}:${name}`).digest('base64url').slice(0, 26);
const save = () => writeFileSync(stateFile, JSON.stringify(state, null, 2));
async function login(name) {
  if (sessions.has(name)) return sessions.get(name);
  const result = await raw(null, 'identity', 'auth/login', { username: name, password: name.startsWith('qae_') ? password(name) : process.env.C48_TEST_PASSWORD || env.SEED_PASSWORD, client_kind: 'NATIVE' });
  assert.equal(result.status, 200, `login ${name}: ${result.status} ${result.body.code}`);
  sessions.set(name, result.body.access_token); return result.body.access_token;
}
async function raw(actor, service, path, body, method = body === undefined ? 'GET' : 'POST', extra = {}) {
  const token = actor ? await login(actor) : null;
  const response = await fetch(`http://127.0.0.1:8080/api/v1/${service}/${path}`, { method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra,
      ...(body === undefined ? {} : { 'content-type': 'application/json', 'idempotency-key': randomUUID() }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const value = response.status === 204 ? {} : await response.json().catch(() => ({}));
  return { status: response.status, body: value };
}
async function api(actor, service, path, body, expected = 200, method, extra) {
  const result = await raw(actor, service, path, body, method, extra);
  assert.equal(result.status, expected, `${service}/${path}: ${result.status} ${result.body.code || ''} ${JSON.stringify(result.body.field_errors || {})}`);
  return result.body;
}
async function check(id, name, action, status, code) {
  const result = await action(); const pass = result.status === status && (!code || result.body.code === code);
  const vietnamese = status < 400 || (typeof result.body.message === 'string' && /[À-ỹĐđ]/u.test(result.body.message));
  results.push({ id, name, observed_status: result.status, observed_code: result.body.code, expected_status: status, expected_code: code, vietnamese_message: vietnamese, pass: pass && vietnamese });
  console.log(JSON.stringify(results.at(-1)));
  assert(pass && vietnamese, `${id}: ${name}`); return result.body;
}
function passed(id, name) { results.push({ id, name, pass: true }); console.log(`PASS ${id}: ${name}`); }
const reason = '[QA-EVENING] Dữ liệu giả lập để kiểm thử luồng, không có sự cố thật.';
const point = [106.701, 10.775];
const rice = '00000000-0000-4000-8000-0000000a1001';
const water = '00000000-0000-4000-8000-0000000a1003';
const noodles = '00000000-0000-4000-8000-0000000a1002';
async function fixture() {
  if (!state.campaign) {
    const c = await api('dieuphoi1', 'response', 'campaigns', { name: `[QA-EVENING] ${state.suffix}`, center: { lat: point[1], lng: point[0] }, radius_m: 5000 }, 201);
    state.campaign = c.id; save();
    await api('dieuphoi1', 'response', `campaigns/${c.id}/activate`, { expected_version: c.version });
  }
  if (!state.warehouse) {
    const w = await api('vanhanh1', 'logistics', 'warehouses', { name: `[QA-EVENING] Kho ${state.suffix}`, location: { type: 'Point', coordinates: point }, service_radius_m: 10000 }, 201);
    state.warehouse = w.id; save();
    await api('vanhanh1', 'logistics', 'stock/opening', { warehouse_id: w.id, lines: [rice, water, noodles].map(item_id => ({ item_id, quantity: '100' })), note: reason }, 201);
  }
  const assignments = await api('vanhanh1', 'logistics', `campaigns/${state.campaign}/warehouses`);
  if (assignments.primary?.warehouse_id !== state.warehouse) await api('vanhanh1', 'logistics', `campaigns/${state.campaign}/primary-warehouse`,
    { warehouse_id: state.warehouse, expected_version: assignments.assignment_version, reason }, 200, 'PUT');
  if (!state.leader) {
    const name = `qae_${state.suffix}`;
    const user = await api('admin', 'identity', 'users', { username: name, display_name: '[QA-EVENING] Trưởng đội', temporary_password: password(name, true) }, 201);
    state.leader = name; state.leaderId = user.id; save();
    await api('admin', 'identity', `users/${user.id}/grants`, { role_code: 'VOLUNTEER', scope_type: 'SYSTEM', reason }, 201);
    await check('G32', 'leader must change temporary password', () => raw('admin', 'response', 'teams', { name: `[QA-EVENING] Password ${state.suffix}`, team_kind: 'VOLUNTEER', reporting_mode: 'APP', leader_user_id: user.id }), 409);
    const auth = await raw(null, 'identity', 'auth/login', { username: name, password: password(name, true), client_kind: 'NATIVE' });
    assert.equal(auth.status, 200); sessions.set(name, auth.body.access_token);
    await api(name, 'identity', 'auth/change-password', { current_password: password(name, true), new_password: password(name) }, 204);
    sessions.delete(name);
  }
  if (!state.team) {
    const skills = await api('dieuphoi1', 'response', 'skills');
    const team = await api('admin', 'response', 'teams', { name: `[QA-EVENING] Đội ${state.suffix}`, team_kind: 'VOLUNTEER', reporting_mode: 'APP', leader_user_id: state.leaderId, skill_codes: (skills.items || skills).map(s => s.code) }, 201);
    state.team = team.id; save();
  }
  await api('dieuphoi1', 'response', `teams/${state.team}/position`, { location: { type: 'Point', coordinates: point }, captured_at: new Date().toISOString(), note: reason }, 204, 'PUT');
}
async function sos({ goods = false, rescue = !goods, text = 'gạo', verify = true, triage = true, coordinates = point } = {}) {
  const r = await api('nguoidan1', 'response', 'requests', { incident_category_code: 'FLOOD', description: `${reason} ${randomUUID()}`,
    people_affected: 2, needs_rescue: rescue, needs_relief_supplies: goods, ...(goods ? { relief_items_text: text } : {}),
    reporter_declared_danger: false, location: { type: 'Point', coordinates, source: 'MANUAL_PIN' } }, 201);
  let d = await api('dieuphoi1', 'response', `requests/${r.id}`);
  if (d.campaign_id !== state.campaign) { await api('dieuphoi1', 'response', `requests/${r.id}/attach-campaign`, { expected_version: d.version, campaign_id: state.campaign }); d = await api('dieuphoi1', 'response', `requests/${r.id}`); }
  if (verify) {
    await api('dieuphoi1', 'response', `requests/${r.id}/start-verification`, { expected_version: d.version });
    d = await api('dieuphoi1', 'response', `requests/${r.id}`);
    await api('dieuphoi1', 'response', `requests/${r.id}/verify`, { expected_version: d.version, basis: 'EVIDENCE_REVIEWED', reason });
    d = await api('dieuphoi1', 'response', `requests/${r.id}`);
    if (triage) await api('dieuphoi1', 'response', `requests/${r.id}/triage`, { expected_version: d.version, priority: 'P3', priority_basis: 'COMPLETE', reason });
  }
  return r.id;
}
async function offer(id) {
  const d = await api('dieuphoi1', 'response', `requests/${id}`);
  const m = await api('dieuphoi1', 'response', `requests/${id}/missions`, { expected_version: d.version, team_id: state.team, override_reason: reason }, 201);
  await api(state.leader, 'response', `missions/${m.id}/accept`, { expected_version: m.version }); return m.id;
}
async function transition(id, to) {
  const m = await api(state.leader, 'response', `missions/${id}`);
  return api(state.leader, 'response', `missions/${id}/transition`, { expected_version: m.version, to, note: reason, ...(to === 'COMPLETED' ? { result: { outcome_note: reason } } : {}) });
}
async function supply(mission) {
  const s = await api(state.leader, 'logistics', 'supply-requests', { mission_id: mission, lines: [{ item_id: rice, quantity: '2' }] }, 201);
  await api('vanhanh1', 'logistics', `supply-requests/${s.id}/hand-over`, { expected_version: s.version, pickup_code: s.pickup_code });
  return (await api(state.leader, 'logistics', `supply-requests?mission_id=${mission}`)).items.find(x => x.id === s.id);
}
async function basics() {
  await fixture();
  await check('G5', 'coordinator position source inferred', () => raw('dieuphoi1','response',`teams/${state.team}/position`,{ location:{type:'Point',coordinates:point},captured_at:new Date().toISOString(),note:reason },'PUT'),204);
  await check('G21', '640 km position jump refused', () => raw(state.leader,'response',`teams/${state.team}/position`,{ location:{type:'Point',coordinates:[107.5909,16.4637],source:'GPS'},captured_at:new Date().toISOString() },'PUT'),409,'POSITION_IMPLAUSIBLE');
  await check('G16', 'duplicate warehouse name refused', () => raw('vanhanh1','logistics','warehouses',{name:`[qa-evening] kho ${state.suffix}`}),409,'WAREHOUSE_NAME_TAKEN');
  await check('G32', 'duplicate team name refused', () => raw('dieuphoi1','response','teams',{name:`[qa-evening] doi ${state.suffix}`,team_kind:'OTHER',reporting_mode:'COORDINATOR',external_contact_note:reason}),409,'TEAM_NAME_TAKEN');
  await check('G41', 'unknown unit gives field validation', () => raw('vanhanh1','logistics','items',{name:`[QA-EVENING] ${randomUUID()}`,unit_code:'XXX',item_type_code:'LUONG_THUC'}),400,'VALIDATION_FAILED');
  const itemName=`[QA-EVENING] Vật phẩm ${state.suffix}`;
  const catalogSetup=await raw('vanhanh1','logistics','items',{name:itemName,unit_code:'KG',item_type_code:'LUONG_THUC'});
  assert(catalogSetup.status===201 || catalogSetup.body.code==='ITEM_NAME_TAKEN');
  await check('G42', 'case and accents normalized for duplicate item',()=>raw('vanhanh1','logistics','items',{name:`[qa-evening] vat pham ${state.suffix}`,unit_code:'KG',item_type_code:'LUONG_THUC'}),409,'ITEM_NAME_TAKEN');
  await check('G42', 'duplicate unit has dedicated code',()=>raw('vanhanh1','logistics','units',{code:'KG',display_name:'Ki-lô-gam',scale:3}),409,'UNIT_CODE_TAKEN');
  const norm=(await api('vanhanh1','logistics','need-norms')).items[0];
  await check('G37','norm upper bound',()=>raw('vanhanh1','logistics',`need-norms/${norm.id}`,{expected_version:norm.version,qty_adult:'999999999'},'PATCH'),400,'VALIDATION_FAILED');
  assert.equal((await api('vanhanh1','logistics','need-norms')).items.find(n=>n.id===norm.id).version,norm.version);
  const stock=await api('vanhanh1','logistics',`stock?warehouse_id=${state.warehouse}`);
  const balance=stock.items.find(b=>b.item?.id===rice || b.item_id===rice);
  assert(balance,'rice balance');
  await check('G17','negative adjustment beyond available stock',()=>raw('vanhanh1','logistics','stock/adjustments',{balance_id:balance.balance_id,delta_on_hand:'-500',reason}),409,'STOCK_INSUFFICIENT');
  const w=await api('vanhanh1','logistics',`warehouses/${state.warehouse}`);
  await check('G18','stock prevents warehouse deactivation',()=>raw('vanhanh1','logistics',`warehouses/${w.id}/deactivate`,{expected_version:w.version}),409,'WAREHOUSE_HAS_STOCK');
  await check('G27','invalid audit type returns allowed values',()=>raw('admin','identity','audit-logs?entity_type=unknown_type'),400,'VALIDATION_FAILED');
  const id=await sos(); state.sampleSos=id;save();
  await check('G34','staff evidence list is GET',()=>raw('dieuphoi1','response',`requests/${id}/evidence`),200);
  const d=await api('dieuphoi1','response',`requests/${id}`);
  await check('G10','system-only attach checks permission before claim',()=>raw('dieuphoiphu1','response',`requests/${id}/attach-campaign`,{expected_version:d.version,campaign_id:state.campaign}),403,'FORBIDDEN');
  await check('G40','removed recovery issue endpoint',()=>raw('dieuphoi1','response',`requests/${id}/recovery`,{expected_version:d.version,reason,contact_attempt_id:randomUUID()}),404);
  await check('G40','removed recovery redeem endpoint',()=>raw('nguoidan1','response','requests/recover',{tracking_code:'0000000000'}),404);
  const far=await sos({coordinates:[107.5909,16.4637]}); const farDetail=await api('dieuphoi1','response',`requests/${far}`);
  await check('G20','far app team refused even with override',()=>raw('dieuphoi1','response',`requests/${far}/missions`,{expected_version:farDetail.version,team_id:state.team,override_reason:reason}),409,'TEAM_NOT_ELIGIBLE');
}
async function single() {
  await fixture();
  const id=await sos({goods:true}); const m=await offer(id); state.single={id,m};save();
  await check('G19','two-person SOS cannot request 1000kg',()=>raw(state.leader,'logistics','supply-requests',{mission_id:m,lines:[{item_id:rice,quantity:'1000'}]}),400,'QUANTITY_OVER_LIMIT');
  const s=await supply(m); await transition(m,'EN_ROUTE'); const scene=await transition(m,'ON_SCENE');
  await check('G13','cannot complete with undelivered goods',()=>raw(state.leader,'response',`missions/${m}/transition`,{expected_version:scene.version,to:'COMPLETED',result:{outcome_note:reason}}),409,'ROUTE_DELIVERY_REQUIRED');
  await check('G22','cannot cancel with undelivered goods',()=>raw('dieuphoi1','response',`missions/${m}/cancel`,{expected_version:scene.version,reason}),409,'UNSETTLED_ISSUED_GOODS');
  await api(state.leader,'logistics',`supply-requests/${s.id}/deliver`,{expected_version:s.version,request_id:id,reason});
  await transition(m,'COMPLETED'); passed('G13','delivery then single completion succeeds');
  const d=await api('dieuphoi1','response',`requests/${id}`);
  await check('G13','goods-only resolution after completed delivery mission',()=>raw('dieuphoi1','response',`requests/${id}/resolve`,{expected_version:d.version,outcome_basis:'SUPPLY_ONLY',resolution_reason:reason}),202);
  const id2=await sos({goods:true});const m2=await offer(id2);const s2=await supply(m2);state.returnSingle={id:id2,m:m2};save();
  const ret=await api(state.leader,'logistics',`supply-requests/${s2.id}/returns`,{expected_version:s2.version,request_id:id2,reason},201);
  await api('vanhanh1','logistics',`supply-requests/returns/${ret.id}/confirm`,{expected_version:ret.version});
  const m2d=await api(state.leader,'response',`missions/${m2}`);
  await check('G22','single cancellation succeeds after independent warehouse return',()=>raw('dieuphoi1','response',`missions/${m2}/cancel`,{expected_version:m2d.version,reason}),200);
}
async function finishReturn() {
  const m=state.returnSingle.m;
  const supplies=await api(state.leader,'logistics',`supply-requests?mission_id=${m}`);
  const queue=await api('vanhanh1','logistics',`supply-requests/returns/queue?warehouse_id=${state.warehouse}`);
  const ret=queue.items.find(r=>supplies.items.some(s=>s.team_name===r.team_name));assert(ret);
  await api('vanhanh1','logistics',`supply-requests/returns/${ret.id}/confirm`,{expected_version:ret.version});
  const current=await api(state.leader,'response',`missions/${m}`);
  await check('G22','cancel succeeds after warehouse return confirmation',()=>raw('dieuphoi1','response',`missions/${m}/cancel`,{expected_version:current.version,reason}),200);
}
async function referral() {
  await fixture();const id=await sos({triage:false});let d=await api('dieuphoi1','response',`requests/${id}`);
  await api('dieuphoi1','response',`requests/${id}/authority-referrals`,{expected_version:d.version,referred_body:'Cơ quan diễn tập',note:reason},201);
  d=await api('dieuphoi1','response',`requests/${id}`);
  await check('G31','verified referral resolves without prior triage',()=>raw('dieuphoi1','response',`requests/${id}/resolve`,{expected_version:d.version,outcome_basis:'NO_ACTION_REQUIRED',resolution_reason:reason}),202);
  d=await api('dieuphoi1','response',`requests/${id}`);assert.equal(d.status,'RESOLVED');
  await api('dieuphoi1','response',`requests/${id}/close`,{expected_version:d.version});
  d=await api('dieuphoi1','response',`requests/${id}`);
  const reopened=await api('dieuphoi1','response',`requests/${id}/reopen`,{expected_version:d.version,reason});
  assert.equal(reopened.status,'VERIFIED');passed('G31','close and reopen preserve missing priority for human triage');
}
async function draft(ids, team=state.team) {
  let d=await api('dieuphoi1','response','mission-drafts',{anchor_request_id:ids[0],request_ids:ids,team_id:team,override_reason:reason},202);
  for(let count=0;count<45 && ['QUEUED','COMPUTING'].includes(d.status);count++) {
    await new Promise(resolve=>setTimeout(resolve,1500)); d=await api('dieuphoi1','response',`mission-drafts/${d.id}`);
  }
  assert.equal(d.status,'READY',`route draft ${d.error_code}`);
  return api('dieuphoi1','response',`mission-drafts/${d.id}/offer`,{expected_version:d.version},201);
}
async function routeView(id,actor=state.leader) { return api(actor,'response',`missions/${id}/route`); }
async function routeAct(id,action,actor=state.leader,body={}) {
  let view=await routeView(id,actor);
  for(let i=0;i<40 && action==='START' && view.route_state!=='READY';i++) {
    await new Promise(resolve=>setTimeout(resolve,1500));view=await routeView(id,actor);
  }
  const stop=view.stops.find(s=>!['COMPLETED','FAILED','CANCELLED'].includes(s.status));
  return api(actor,'response',`missions/${id}/route-actions`,{expected_version:view.version,action,...(stop?{stop_id:stop.id}:{}),...body});
}
async function routes() {
  await fixture();
  const ids=[await sos({goods:true}),await sos({goods:true,coordinates:[106.703,10.776]})];
  let m=await draft(ids);state.route={id:m.id,requests:ids};save();
  await check('G9','coordinator cancels offered APP route without on-behalf fields',()=>raw('dieuphoi1','response',`missions/${m.id}/route-actions`,{expected_version:m.version,action:'CANCEL',note:reason}),200);
  m=await draft(ids);await routeAct(m.id,'ACCEPT');
  const accepted=await routeView(m.id);
  await check('G9','coordinator cancels accepted APP route without on-behalf fields',()=>raw('dieuphoi1','response',`missions/${m.id}/route-actions`,{expected_version:accepted.version,action:'CANCEL',note:reason}),200);
  m=await draft(ids);state.route={id:m.id,requests:ids};save();await routeAct(m.id,'ACCEPT');
  let supplied;
  for(let index=0;index<8;index++) {
    const view=await routeView(m.id);const stop=view.stops.find(s=>!['COMPLETED','FAILED','CANCELLED'].includes(s.status));
    if(!stop)break;
    await routeAct(m.id,'START');await routeAct(m.id,'ARRIVE');
    if(stop.kind==='WAREHOUSE') {
      const plan=view.route.supply_plan;assert(plan);
      supplied=await api(state.leader,'logistics','supply-requests',{mission_id:m.id,warehouse_id:plan.warehouse.id,
        lines:plan.targets.flatMap(t=>t.lines.map(line=>({...line,request_id:t.request_id})))},201);
      await check('REG-3','wrong warehouse pickup code rejected',()=>raw('vanhanh1','logistics',`supply-requests/${supplied.id}/hand-over`,{expected_version:supplied.version,pickup_code:supplied.pickup_code==='000000'?'111111':'000000'}),409,'SUPPLY_CODE_MISMATCH');
      await api('vanhanh1','logistics',`supply-requests/${supplied.id}/hand-over`,{expected_version:supplied.version,pickup_code:supplied.pickup_code});
      const current=await routeView(m.id);
      await check('G9','issued goods still block route cancellation',()=>raw('dieuphoi1','response',`missions/${m.id}/route-actions`,{expected_version:current.version,action:'CANCEL',note:reason}),409,'UNSETTLED_ISSUED_GOODS');
      await routeAct(m.id,'COMPLETE_STOP');passed('N4','warehouse stop completes after handover without note');
    } else {
      const current=await routeView(m.id);
      await check('REG-3','SOS stop cannot complete before delivery',()=>raw(state.leader,'response',`missions/${m.id}/route-actions`,{expected_version:current.version,action:'COMPLETE_STOP',stop_id:stop.id,note:reason}),409,'ROUTE_DELIVERY_REQUIRED');
      const supplies=await api(state.leader,'logistics',`supply-requests?mission_id=${m.id}`);
      const s=supplies.items.find(s=>s.status==='HANDED_OVER');assert(s);
      await api(state.leader,'logistics',`supply-requests/${s.id}/deliver`,{expected_version:s.version,request_id:stop.request_id,reason});
      await routeAct(m.id,'COMPLETE_STOP',state.leader,{note:reason});
    }
  }
  const final=await routeView(m.id);assert.equal(final.status,'COMPLETED');passed('REG-3','grouped APP route and stock delivery complete');
  for(const id of ids) {
    const d=await api('dieuphoi1','response',`requests/${id}`);
    const track=await api(null,'response','requests/track',undefined,200,'GET',{'X-Tracking-Code':d.tracking_code});
    const events=Array.isArray(track.timeline)?track.timeline:track.timeline?.items || track.events?.items || [];
    assert.equal(events.filter(e=>e.public_text_code==='MISSION_ON_SCENE').length,1);
  }
  passed('G1','each reporter sees exactly one arrival for their own stop');
  const skills=await api('dieuphoi1','response','skills');
  const ext=await api('dieuphoi1','response','teams',{name:`[QA-EVENING] Ngoài ${state.suffix}`,team_kind:'GOVERNMENT',reporting_mode:'COORDINATOR',external_contact_note:reason,skill_codes:(skills.items||skills).map(s=>s.code)},201);
  await api('dieuphoiphu1','response',`teams/${ext.id}/position`,{location:{type:'Point',coordinates:point},captured_at:new Date().toISOString(),note:reason},204,'PUT');
  // A route holds one need since 2026-12-15 (a both-needs SOS is split at verification), so the group is two relief SOS.
  const extIds=[await sos({goods:true}),await sos({goods:true,coordinates:[106.702,10.777]})];
  const external=await draft(extIds,ext.id);state.externalRoute=external.id;save();
  const extView=await routeView(external.id,'dieuphoi1');assert(!extView.stops.some(s=>s.kind==='WAREHOUSE'));assert(!extView.route.supply_plan);passed('REG-4','external route has no warehouse or supply plan');
  await check('REG-4','on-behalf progress still requires reporter and basis',()=>raw('dieuphoi1','response',`missions/${external.id}/route-actions`,{expected_version:extView.version,action:'ACCEPT'}),403,'FORBIDDEN');
  await routeAct(external.id,'ACCEPT','dieuphoi1',{recorded_basis:'PHONE',reported_by:'Đội diễn tập'});
  await check('G6','external team self-supply refusal code',()=>raw('dieuphoi1','logistics','supply-requests',{mission_id:external.id,lines:[{item_id:rice,quantity:'1'}]}),409,'EXTERNAL_TEAM_SELF_SUPPLIED');
  const candidates=await api('dieuphoi1','response',`requests/${extIds[0]}/team-candidates`);assert(!candidates.items.some(item=>item.team.id===ext.id));passed('REG-4','busy external team absent from candidates');
  for(let i=0;i<2;i++){await routeAct(external.id,'START','dieuphoi1',{recorded_basis:'PHONE',reported_by:'Đội diễn tập'});await routeAct(external.id,'ARRIVE','dieuphoi1',{recorded_basis:'PHONE',reported_by:'Đội diễn tập'});await routeAct(external.id,'COMPLETE_STOP','dieuphoi1',{recorded_basis:'PHONE',reported_by:'Đội diễn tập',note:reason});}
  assert.equal((await routeView(external.id,'dieuphoi1')).status,'COMPLETED');passed('REG-4','external route recorded on behalf end to end');
}
async function workflow() {
  await fixture();
  await check('G15','operations manager cannot create campaigns',()=>raw('vanhanh1','response','campaigns',{name:reason}),403,'FORBIDDEN');
  const future={incident_category_code:'FLOOD',description:reason,people_affected:2,location:{type:'Point',coordinates:point,source:'MANUAL_PIN'},
    relationship:'Hàng xóm',information_source:'Cuộc gọi diễn tập',last_known_situation_at:new Date(Date.now()+86400000).toISOString(),contactability:'UNKNOWN'};
  await check('G29','future proxy situation time rejected',()=>raw('nguoidan1','response','requests/proxy',future),400,'VALIDATION_FAILED');
  const fresh=await sos({verify:false});let d=await api('dieuphoi1','response',`requests/${fresh}`);
  await check('G33','AI review without active handler rejected before advice is applied',()=>raw('dieuphoi1','response',`requests/${fresh}/ai-advisories/${randomUUID()}/review`,{expected_version:d.version,decision:'ACCEPTED'}),409,'REQUEST_CLAIM_REQUIRED');
  await api('dieuphoi1','response',`requests/${fresh}/start-verification`,{expected_version:d.version});
  for(let i=0;i<3;i++)await api('dieuphoi1','response',`requests/${fresh}/contact-attempts`,{contact_target:'REPORTER',outcome:'NO_ANSWER',note:reason},201);
  d=await api('dieuphoi1','response',`requests/${fresh}`);
  await check('G30','OTHER does not bypass unreachable contact spacing',()=>raw('dieuphoi1','response',`requests/${fresh}/reject`,{expected_version:d.version,reason_kind:'OTHER',reason:'Không liên lạc được sau ba cuộc gọi diễn tập.'}),409,'REJECT_THRESHOLD_NOT_MET');
  const id=await sos();d=await api('dieuphoi1','response',`requests/${id}`);
  await api('nguoidan1','response',`requests/${id}/supplements`,{expected_version:d.version,people_affected:9,needs_relief_supplies:true,description:'[QA-EVENING] Số người đã thay đổi, cần rà soát.'},201,'POST',{'X-Tracking-Code':d.tracking_code});
  d=await api('dieuphoi1','response',`requests/${id}`);
  await check('G24','pending supplement blocks triage',()=>raw('dieuphoi1','response',`requests/${id}/triage`,{expected_version:d.version,priority:'P2',priority_basis:'COMPLETE',reason}),409,'PENDING_SUPPLEMENT_REVIEW');
  const pending=d.timeline.items.find(e=>e.event_type==='REPORTER_SUPPLEMENT');assert(pending);
  await api('dieuphoi1','response',`requests/${id}/supplements/${pending.id}/review`,{expected_version:d.version,decision:'ACCEPT',reason});
  d=await api('dieuphoi1','response',`requests/${id}`);assert(d.priority_review_required);passed('G24','accepted count/need update flags human priority review');
  assert(!d.needs_relief_supplies&&d.split_requests?.length===1&&d.split_requests[0].need==='RELIEF');passed('SPLIT','accepted relief need after verification opens a child relief SOS');
  await api('dieuphoi1','response',`requests/${id}/triage`,{expected_version:d.version,priority:d.priority,priority_basis:d.priority_basis,reason});
  assert.equal((await api('dieuphoi1','response',`requests/${id}`)).priority_review_required,false);passed('G24','explicit unchanged priority review clears reminder');
  const goods=await sos({goods:true,text:'gạo, nước uống, mì gói'});const start=Date.now();const m=await offer(goods);state.suggestionMission=m;save();
  let suggestion;
  for(let i=0;i<13;i++){suggestion=await api(state.leader,'logistics',`supply-requests/suggestion?mission_id=${m}`);if([rice,water,noodles].every(id=>suggestion.lines.some(l=>l.item_id===id)))break;await new Promise(r=>setTimeout(r,5000));}
  assert([rice,water,noodles].every(id=>suggestion.lines.some(l=>l.item_id===id)),JSON.stringify(suggestion.lines.map(l=>l.item_name)));
  results.push({id:'G3',name:'three explicitly named generic items suggested',elapsed_ms:Date.now()-start,pass:true});console.log('PASS G3: generic rice, bottled water and noodles');
  assert(suggestion.warehouse_preview?.name);passed('G14','leader suggestion names the proposed warehouse');
  assert(suggestion.lines.every(l=>!l.item_name.includes('TP. Hồ Chí Minh')));passed('G38','suggestions use generic item names');
  const needs=await api('dieuphoi1','logistics',`needs?request_id=${goods}`);const need=needs.items.find(n=>n.item_id===rice || n.item?.id===rice);assert(need);
  await check('G36','confirmed need rejects excessive quantity',()=>raw('dieuphoi1','logistics',`needs/${need.id}/confirm`,{expected_version:need.version,quantity:'999999',reason}),400,'QUANTITY_OVER_LIMIT');
  await check('G35','operations manager has no SOS estimate permission',()=>raw('vanhanh1','logistics','needs/estimate',{request_id:goods,work_cycle:1}),403,'FORBIDDEN');
  const candidates=await api('dieuphoi1','response',`requests/${goods}/team-candidates`);
  // Our APP team is busy; test preference after releasing the offer, without changing its eligibility.
  const mission=await api(state.leader,'response',`missions/${m}`);await api('dieuphoi1','response',`missions/${m}/cancel`,{expected_version:mission.version,reason});
  const available=await api('dieuphoi1','response',`requests/${goods}/team-candidates`);
  assert.equal(available.items.find(i=>i.suggested)?.team.reporting_mode,'APP');passed('G7','goods-only SOS with campaign stock prefers an eligible APP team');
  void candidates;
  const missing=await api('vanhanh1','logistics','items',{name:`[QA-EVENING] Hàng thiếu ${randomUUID()}`,unit_code:'KG',item_type_code:'LUONG_THUC'},201);
  await api('dieuphoi1','logistics','needs',{request_id:goods,work_cycle:1,item_id:missing.id,quantity:'5',reason},201);
  await api('vanhanh1','logistics','supply-gaps/refresh',{});
  const suggestions=await api('vanhanh1','logistics',`reports/drive-suggestions?warehouse_id=${state.warehouse}`);
  assert(suggestions.suggestions.some(s=>['STOCK_OUT','STOCK_SHORTFALL'].includes(s.code)&&s.item_ids.includes(missing.id)));passed('G39','warehouse-filtered drive suggestions include an open supply gap');
}
async function guests() {
  const phone='09'+String(Date.now()).slice(-8);const coords=[110.01,20.01];
  let first;
  for(let i=0;i<8;i++){
    const created=await api(null,'response','requests',{incident_category_code:'FLOOD',description:reason,people_affected:2,reporter_contact_phone:phone,location:{type:'Point',coordinates:coords,source:'MANUAL_PIN'}},201,'POST',{'X-Tracking-Secret':randomBytes(32).toString('base64url')});
    if(i===0)first=created;
    if(i===1){assert.equal(created.repeat_sos_warning,true);passed('N21','second same-phone same-place SOS carries a warning without disclosing another code');}
  }
  await check('G43','ninth guest SOS per phone per minute is refused',()=>raw(null,'response','requests',{incident_category_code:'FLOOD',description:reason,people_affected:2,reporter_contact_phone:phone,location:{type:'Point',coordinates:coords,source:'MANUAL_PIN'}},'POST',{'X-Tracking-Secret':randomBytes(32).toString('base64url')}),429,'SOS_RATE_CEILING');
  await api('nguoidan1','response','requests/claim',{tracking_code:first.tracking_code});passed('G40','guest SOS still links by tracking code');
  await check('G40','second guest claim is refused',()=>raw('nguoidan1','response','requests/claim',{tracking_code:first.tracking_code}),409,'ALREADY_CLAIMED');
  const c=await api('dieuphoi1','response','campaigns',{name:`[QA-EVENING] Tạm dừng ${randomUUID()}`,center:{lat:coords[1],lng:coords[0]},radius_m:5000},201);
  const active=await api('dieuphoi1','response',`campaigns/${c.id}/activate`,{expected_version:c.version});
  await api('dieuphoi1','response',`campaigns/${c.id}/pause`,{expected_version:active.version,reason});
  const id=await api('nguoidan1','response','requests',{incident_category_code:'FLOOD',description:reason,people_affected:2,location:{type:'Point',coordinates:coords,source:'MANUAL_PIN'}},201);
  const nearby=await api('dieuphoi1','response',`requests/${id.id}/nearby-suggestions`);assert.equal(nearby.grouping_reason,'CAMPAIGN_PAUSED');assert.equal(nearby.items.length,0);passed('G2','paused area returns explicit grouping reason');
  await staleLogin();
}
async function staleLogin() {
  const cookieJar=new Map([['c48_access','expired.jwt'],['c48_pre','stale'],['c48_csrf','stale']]);
  const csrf=await fetch('http://127.0.0.1:8080/api/v1/identity/auth/csrf',{headers:{cookie:[...cookieJar].map(([k,v])=>`${k}=${v}`).join('; ')}});
  for(const cookie of csrf.headers.getSetCookie()){const [name,value]=cookie.split(';')[0].split('=');cookieJar.set(name,value);}
  const token=(await csrf.json()).csrf_token;
  const loginResponse=await fetch('http://127.0.0.1:8080/api/v1/identity/auth/login',{method:'POST',headers:{Origin:'http://localhost:8080','content-type':'application/json','x-csrf-token':token,cookie:[...cookieJar].map(([k,v])=>`${k}=${v}`).join('; ')},body:JSON.stringify({username:'nguoidan1',password:env.SEED_PASSWORD,client_kind:'WEB'})});
  const body=await loginResponse.json();assert.equal(loginResponse.status,200,body.code);passed('G28','WEB login succeeds after stale cookies are replaced by fresh CSRF');
}
async function donation() {
  await fixture();
  const third='00000000-0000-4000-8000-000000000113';
  const grants=await api('admin','identity',`users/${third}/grants`);
  if(!grants.items.some(g=>g.role_code==='REVIEWER'&&!g.revoked_at))await api('admin','identity',`users/${third}/grants`,{role_code:'REVIEWER',scope_type:'SYSTEM',reason:'[QA-EVENING] Đồng bộ vai trò duyệt độc lập của tài khoản demo theo quyết định D4.'},201);
  const drive=await api('vanhanh1','logistics','donation-drives',{title:`[QA-EVENING] Quyên góp ${randomUUID()}`,description:reason,intake_warehouse_id:state.warehouse,campaign_id:state.campaign,
    location:{type:'Point',coordinates:point},items:[{item_id:rice,target_quantity:'1'},{item_id:water,target_quantity:'1'}]},201);
  state.donationDrive=drive.id;save();
  await api('vanhanh1','logistics',`donation-drives/${drive.id}/open`,{expected_version:drive.version});
  const delivery=await api('nguoidan1','logistics',`public/donation-drives/${drive.id}/deliveries`,{donor_name:'[QA-EVENING] Người tặng giả lập',donor_phone:'0900000001',lines:[{item_id:rice,declared_quantity:'1'}]},201);
  let receipt=await api('vanhanh1','logistics','donation-receipts',{delivery_id:delivery.id,warehouse_id:state.warehouse},201);
  const counted=quantity=>[{item_id:rice,counted_quantity:quantity,accepted_quantity:quantity,held_quantity:'0',rejected_quantity:'0'}];
  receipt=await api('vanhanh1','logistics',`donation-receipts/${receipt.id}/counts`,{expected_version:receipt.version,lines:counted('2'),note:reason});
  const confirmation=lines=>({expected_version:receipt.version,count_revision:receipt.count.revision,declaration_revision:receipt.count.declaration_revision,lines});
  await check('REG-8','counter cannot independently confirm own receipt',()=>raw('vanhanh1','logistics',`donation-receipts/${receipt.id}/confirmations`,confirmation(counted('2'))),403);
  receipt=await api('kiemduyet1','logistics',`donation-receipts/${receipt.id}/confirmations`,confirmation(counted('1')));
  assert.equal(receipt.status??receipt.delivery.status,'COUNTING');
  receipt=await api('vanhanh1','logistics',`donation-receipts/${receipt.id}/counts`,{expected_version:receipt.version,lines:counted('1'),note:reason});
  receipt=await api('kiemduyet2','logistics',`donation-receipts/${receipt.id}/confirmations`,confirmation(counted('1')));
  assert.equal(receipt.status??receipt.delivery.status,'POSTED');passed('REG-8','mismatch, recount, independent confirmation and stock posting');
  const dispute=await api('nguoidan1','logistics',`public/donations/${delivery.id}/disputes`,{reason},201);
  for(const reviewer of ['kiemduyet1','kiemduyet2'])await check('G11',`${reviewer} conflict of interest retained`,()=>raw(reviewer,'logistics',`donation-disputes/${dispute.id}/resolve`,{decision:'ALLOW_RECOUNT',resolution_note:reason}),403,'DISPUTE_CONFLICT_OF_INTEREST');
  await api('nguoidan3','logistics',`donation-disputes/${dispute.id}/resolve`,{decision:'ALLOW_RECOUNT',resolution_note:reason});
  const resolved=await api('nguoidan3','logistics',`donation-disputes/${dispute.id}/recount`,{lines:counted('1'),note:reason});
  assert.equal(resolved.status,'RESOLVED');passed('G11/G25','third independent reviewer resolves and recounts; demo roles documented');
  const guestSecret=randomBytes(32).toString('base64url');
  const guest=await api(null,'logistics',`public/donation-drives/${drive.id}/deliveries`,{donor_name:'[QA-EVENING] Khách giả lập',donor_phone:'0900000002',lines:[{item_id:water,declared_quantity:'1'}]},201,'POST',{'X-Donation-Secret':guestSecret});
  await api(null,'logistics',`public/donations/${guest.id}`,undefined,200,'GET',{'X-Donation-Secret':guestSecret});passed('REG-8','guest donation capability read');
}
async function regression() {
  await fixture();
  const body={incident_category_code:'FLOOD',people_affected:2,needs_rescue:true,needs_relief_supplies:false,
    location:{type:'Point',coordinates:point,source:'MANUAL_PIN'}};
  const a=await api('nguoidan1','response','requests',{...body,description:'[QA] Nước cuốn vỡ cầu, gia đình mắc kẹt trên mái tôn.'},201);
  const b=await api('nguoidan1','response','requests',{...body,description:'[QA] Sụp bậc cầu thang, cụ già gãy chân tại khu trọ.'},201);
  const duplicate=await api('nguoidan1','response','requests',{...body,description:'[QA] Nước cuốn vỡ cầu, gia đình mắc kẹt trên mái tôn.'},201);
  const possible=await api('dieuphoi1','response',`requests/${a.id}/duplicate-candidates`);
  assert(!possible.items.some(item=>item.id===b.id));assert(possible.items.some(item=>item.id===duplicate.id));passed('G4','nearby unrelated description excluded while matching SOS remains a candidate');
  let d=await api('dieuphoi1','response',`requests/${duplicate.id}`);
  await api('dieuphoi1','response',`requests/${duplicate.id}/duplicate`,{expected_version:d.version,canonical_request_id:a.id,reason});passed('REG-2','human duplicate marking still works');
  const guest=await api(null,'response','requests',{...body,description:reason,reporter_contact_phone:'09'+String(Date.now()).slice(-8)},201,'POST',{'X-Tracking-Secret':randomBytes(32).toString('base64url')});
  await api('nguoidan1','response','requests/claim',{tracking_code:guest.tracking_code});
  d=await api('dieuphoi1','response',`requests/${guest.id}`);
  if(d.campaign_id!==state.campaign){await api('dieuphoi1','response',`requests/${guest.id}/attach-campaign`,{expected_version:d.version,campaign_id:state.campaign});d=await api('dieuphoi1','response',`requests/${guest.id}`);}
  await api('dieuphoi1','response',`requests/${guest.id}/start-verification`,{expected_version:d.version});d=await api('dieuphoi1','response',`requests/${guest.id}`);
  await api('dieuphoi1','response',`requests/${guest.id}/verify`,{expected_version:d.version,basis:'EVIDENCE_REVIEWED',reason});d=await api('dieuphoi1','response',`requests/${guest.id}`);
  await api('dieuphoi1','response',`requests/${guest.id}/triage`,{expected_version:d.version,priority:'P2',priority_basis:'COMPLETE',reason});
  const m=await offer(guest.id);await transition(m,'EN_ROUTE');await transition(m,'ON_SCENE');await transition(m,'COMPLETED');
  d=await api('dieuphoi1','response',`requests/${guest.id}`);await api('dieuphoi1','response',`requests/${guest.id}/resolve`,{expected_version:d.version,outcome_basis:'RESCUE_COMPLETED',resolution_reason:reason},202);
  d=await api('dieuphoi1','response',`requests/${guest.id}`);assert.equal(d.status,'RESOLVED');await api('dieuphoi1','response',`requests/${guest.id}/close`,{expected_version:d.version});
  d=await api('dieuphoi1','response',`requests/${guest.id}`);await api('dieuphoi1','response',`requests/${guest.id}/reopen`,{expected_version:d.version,reason});
  d=await api('dieuphoi1','response',`requests/${guest.id}`);assert.equal(d.status,'TRIAGED');passed('REG-1','guest claim, verification, triage, rescue mission, resolution, close and reopen');
  const failed=await offer(guest.id);let fm=await api(state.leader,'response',`missions/${failed}`);
  await api('dieuphoi1','response',`missions/${failed}/fail`,{expected_version:fm.version,reason});
  d=await api('dieuphoi1','response',`requests/${guest.id}`);
  await check('REG-5','unreviewed failed mission blocks resolution',()=>raw('dieuphoi1','response',`requests/${guest.id}/resolve`,{expected_version:d.version,outcome_basis:'NO_ACTION_REQUIRED',resolution_reason:reason}),409,'RESOLUTION_BLOCKED');
  d=await api('dieuphoi1','response',`requests/${guest.id}`);await api('dieuphoi1','response',`missions/${failed}/review-failure`,{expected_version:d.version,disposition:'NO_FURTHER_ACTION',reason});
  d=await api('dieuphoi1','response',`requests/${guest.id}`);await api('dieuphoi1','response',`requests/${guest.id}/resolve`,{expected_version:d.version,outcome_basis:'NO_ACTION_REQUIRED',resolution_reason:reason},202);passed('REG-5','independent recorded failure review permits no-action resolution');
  await check('REG-7','unengaged sub-coordinator cannot read campaign SOS',()=>raw('dieuphoiphu2','response',`requests/${a.id}`),403,'FORBIDDEN');
  await api('dieuphoiphu2','response',`campaigns/${state.campaign}/engage`,{},201);
  await api('dieuphoiphu2','response',`requests/${guest.id}`);passed('G23/REG-7','campaign coordinator can read engaged campaign');
  await api('dieuphoiphu2','response',`campaigns/${state.campaign}/disengage`,{});
  const campaign=await api('dieuphoi1','response',`campaigns/${state.campaign}`);
  await check('REG-6','campaign cannot close with open SOS',()=>raw('dieuphoi1','response',`campaigns/${state.campaign}/close`,{expected_version:campaign.version,reason}),409,'CAMPAIGN_HAS_OPEN_REQUESTS');
  const stock=await api('vanhanh1','logistics',`stock?warehouse_id=${state.warehouse}`);const balance=stock.items.find(i=>i.item_id===rice);
  const adjustment=await api('vanhanh1','logistics','stock/adjustments',{balance_id:balance.balance_id,delta_on_hand:'-3',reason},201);
  await check('REG-9','stock requester cannot approve own adjustment',()=>raw('vanhanh1','logistics',`stock/adjustments/${adjustment.id}/review`,{decision:'APPROVE'}),403,'FORBIDDEN');
  await api('vanhanh2','logistics',`stock/adjustments/${adjustment.id}/review`,{decision:'APPROVE'});
  const after=(await api('vanhanh1','logistics',`stock?warehouse_id=${state.warehouse}`)).items.find(i=>i.item_id===rice);assert.equal(Number(after.on_hand),Number(balance.on_hand)-3);passed('REG-9','independent stock adjustment changes on-hand by exactly three');
}
async function tail() {
  await api('dieuphoiphu2','response',`requests/${state.sampleSos}`);passed('G23/REG-7','engaged campaign coordinator can read scoped SOS');
  await api('dieuphoiphu2','response',`campaigns/${state.campaign}/disengage`,{});
  await check('REG-7','disengagement removes campaign access',()=>raw('dieuphoiphu2','response',`requests/${state.sampleSos}`),403,'FORBIDDEN');
  const campaign=await api('dieuphoi1','response',`campaigns/${state.campaign}`);
  await check('REG-6','open SOS block campaign closure',()=>raw('dieuphoi1','response',`campaigns/${state.campaign}/close`,{expected_version:campaign.version,reason}),409,'CAMPAIGN_HAS_OPEN_REQUESTS');
  const stock=await api('vanhanh1','logistics',`stock?warehouse_id=${state.warehouse}`);const balance=stock.items.find(i=>i.item_id===rice);
  const adjustment=await api('vanhanh1','logistics','stock/adjustments',{balance_id:balance.balance_id,delta_on_hand:'-3',reason},201);
  await check('REG-9','requester cannot approve own adjustment',()=>raw('vanhanh1','logistics',`stock/adjustments/${adjustment.id}/review`,{decision:'APPROVE'}),403,'FORBIDDEN');
  await api('vanhanh2','logistics',`stock/adjustments/${adjustment.id}/review`,{decision:'APPROVE'});
  const after=(await api('vanhanh1','logistics',`stock?warehouse_id=${state.warehouse}`)).items.find(i=>i.item_id===rice);assert.equal(Number(after.on_hand),Number(balance.on_hand)-3);passed('REG-9','independent adjustment posts exact quantity');
}
async function evidence() {
  const r=await api(null,'response','requests',{incident_category_code:'FLOOD',description:reason,people_affected:2,reporter_contact_phone:'09'+String(Date.now()).slice(-8),location:{type:'Point',coordinates:point,source:'MANUAL_PIN'}},201,'POST',{'X-Tracking-Secret':randomBytes(32).toString('base64url')});
  const boundary='qa-'+randomUUID();
  const wrap=bytes=>Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="qa.png"\r\nContent-Type: image/png\r\n\r\n`),bytes,Buffer.from(`\r\n--${boundary}--\r\n`)]);
  async function upload(bytes,chunked=false){const body=wrap(bytes);const res=await fetch(`http://127.0.0.1:8080/api/v1/response/requests/${r.id}/evidence`,{
    method:'POST',headers:{'Content-Type':`multipart/form-data; boundary=${boundary}`,'X-Tracking-Code':r.tracking_code,'Idempotency-Key':randomUUID()},
    body:chunked?new ReadableStream({start(controller){controller.enqueue(body);controller.close();}}):body,...(chunked?{duplex:'half'}:{})});return {status:res.status,body:await res.json()};}
  const file=await check('G34','valid guest PNG upload',()=>upload(Buffer.concat([VALID_PNG,Buffer.from(randomUUID())])),201);
  const page=await api('dieuphoi1','response',`requests/${r.id}/evidence`);assert(page.items.some(item=>item.id===file.id));passed('G34','staff GET lists uploaded PNG');
  await check('G34','POST still requires a declared length',()=>upload(VALID_PNG,true),411,'LENGTH_REQUIRED');
  await check('REG-12','fake PNG is rejected with Vietnamese error',()=>upload(Buffer.from('not-a-real-png')),415);
  const signed=await api(null,'response',`evidence/${file.id}/download`,undefined,200,'GET',{'X-Tracking-Code':r.tracking_code});
  assert.equal(signed.expires_in,60);const downloaded=await fetch(signed.url);assert.equal(downloaded.status,200);passed('G34','private evidence download remains signed for sixty seconds');
}
async function cumulative() {
  await fixture();const id=await sos({goods:true});const m=await offer(id);
  const first=await api(state.leader,'logistics','supply-requests',{mission_id:m,lines:[{item_id:rice,quantity:'12'}]},201);
  await api('vanhanh1','logistics',`supply-requests/${first.id}/hand-over`,{expected_version:first.version,pickup_code:first.pickup_code});
  await check('G19','split requests cannot exceed the SOS cap while goods are held',()=>raw(state.leader,'logistics','supply-requests',{mission_id:m,lines:[{item_id:rice,quantity:'1'}]}),400,'QUANTITY_OVER_LIMIT');
  await transition(m,'EN_ROUTE');await transition(m,'ON_SCENE');
  const s=(await api(state.leader,'logistics',`supply-requests?mission_id=${m}`)).items.find(s=>s.id===first.id);
  await api(state.leader,'logistics',`supply-requests/${s.id}/deliver`,{expected_version:s.version,request_id:id,reason});await transition(m,'COMPLETED');
  const needs=await api('dieuphoi1','logistics',`needs?request_id=${id}`);const need=needs.items.find(n=>n.item_id===rice||n.item?.id===rice);
  await check('G36','increasing a confirmed need also obeys the cap',()=>raw('dieuphoi1','logistics',`needs/${need.id}/increase`,{expected_version:need.version,quantity:'999999',reason}),400,'QUANTITY_OVER_LIMIT');
  const notices=await api('dieuphoi1','response','notices?limit=1');assert(Number.isInteger(notices.unread_count));assert(notices.unread_count>=notices.items.filter(n=>!n.read_at).length);passed('G43-a','unread count is independent of page size');
}
async function prepareUi() {
  await fixture();
  const id=await sos();let d=await api('dieuphoi1','response',`requests/${id}`);
  await api('nguoidan1','response',`requests/${id}/supplements`,{expected_version:d.version,people_affected:9},201,'POST',{'X-Tracking-Code':d.tracking_code});
  d=await api('dieuphoi1','response',`requests/${id}`);const event=d.timeline.items.find(e=>e.event_type==='REPORTER_SUPPLEMENT');
  await api('dieuphoi1','response',`requests/${id}/supplements/${event.id}/review`,{expected_version:d.version,decision:'ACCEPT',reason});
  state.uiFlagId=id;state.uiMission=await offer(await sos({goods:true,text:'gạo, nước uống, mì gói'}));save();
  passed('UI','prepared a priority-review flag and active single-mission supply preview');
}
async function finishUi() {
  const m=await api(state.leader,'response',`missions/${state.uiMission}`);
  if(['ACCEPTED','EN_ROUTE','ON_SCENE','OFFERED'].includes(m.status))await api('dieuphoi1','response',`missions/${m.id}/cancel`,{expected_version:m.version,reason});
  passed('UI','temporary preview mission cancelled without issuing goods');
}
try {
  const suites={basics,single,returns:finishReturn,referral,routes,workflow,guests,auth:staleLogin,donation,regression,tail,evidence,cumulative,'prepare-ui':prepareUi,'finish-ui':finishUi};
  if(!suites[suite])throw Error('Unknown suite');await suites[suite]();
} finally {
  writeFileSync(new URL(`evening-flow-${suite}.json`,root),JSON.stringify({suite,at:new Date().toISOString(),results},null,2));
}
