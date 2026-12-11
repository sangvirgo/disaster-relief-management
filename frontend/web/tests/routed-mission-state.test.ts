import {test} from 'node:test';
import assert from 'node:assert/strict';
import {canRequestRouteSupply,routeProgress} from '../src/features/coordinator/routedMissionState.ts';
test('pickup is offered only when warehouse is next on a ready, accepted route',()=>{
  assert.equal(canRequestRouteSupply('ACCEPTED','READY','WAREHOUSE','PENDING'),true);
  assert.equal(canRequestRouteSupply('EN_ROUTE','READY','SOS','PENDING'),false);
  assert.equal(canRequestRouteSupply('OFFERED','READY','WAREHOUSE','PENDING'),false);
  assert.equal(canRequestRouteSupply('ACCEPTED','COMPUTING','WAREHOUSE','PENDING'),false);
  assert.equal(canRequestRouteSupply('ACCEPTED','READY','WAREHOUSE','FAILED'),false);
});
test('processed progress includes failures without counting warehouse pickup as a rescued SOS',()=>{
  assert.deepEqual(routeProgress([{kind:'SOS',status:'COMPLETED'},{kind:'SOS',status:'FAILED'},{kind:'SOS',status:'PENDING'},{kind:'WAREHOUSE',status:'COMPLETED'}]),{total:3,completed:1,failed:1,cancelled:0,processed:2,remaining:1});
});

import * as state from '../src/features/coordinator/routedMissionState.ts';
test('safe cancellation never prompts failure review', () => {
  assert.doesNotMatch(state.partialCloseoutMessage(1, 2, 0, 1), /thất bại/u);
  assert.match(state.partialCloseoutMessage(1, 2, 1, 0), /thất bại/u);
});

test('a cancelled SOS pickup shows its reason once without advising a new request', () => {
  const notice = state.cancelledPickupNotice(' SOS của phiếu lấy hàng đã bị hủy. ');
  assert.equal(notice, 'SOS của phiếu lấy hàng đã bị hủy.');
  assert.doesNotMatch(notice, /\.{2,}|Có thể gửi lại/u);
});
