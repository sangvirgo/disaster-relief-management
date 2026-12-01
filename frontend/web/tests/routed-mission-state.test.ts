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
