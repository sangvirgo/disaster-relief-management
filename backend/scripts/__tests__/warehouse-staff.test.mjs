import test from 'node:test';
import assert from 'node:assert/strict';
import { warehouses, matchWarehouses, planAccounts, seedWarehouseStaff } from '../db/warehouse-staff.mjs';

const account = (w) => ({
  id:w.user_id, username:w.username, warehouse_id:w.id, status:'ACTIVE',
  role_code:'WAREHOUSE_STAFF', scope_type:'WAREHOUSE', revoked_at:null, must_change_password:false,
});

test('one stable, city-specific demo login per active warehouse', () => {
  assert.equal(warehouses.length, 27);
  for (const key of ['id','user_id','username']) assert.equal(new Set(warehouses.map(w=>w[key])).size,27);
  for (const w of warehouses) {
    assert.match(w.id,/^00000000-0000-4000-8000-[0-9a-f]{12}$/);
    assert.match(w.user_id,/^00000000-0000-4000-8000-[0-9a-f]{12}$/);
  }
  assert.equal(matchWarehouses([...warehouses].reverse(),true).length,27);
  assert.equal(warehouses.find(w=>w.username==='khodanang').name,'Kho demo Đà Nẵng');
  for (const rows of [warehouses.slice(1), [...warehouses, warehouses[0]], warehouses.map(w=>({...w,name:'changed'}))])
    assert.throws(()=>matchWarehouses(rows,true),/27/);
});

test('do not reset accounts, repair revoked grants or attach existing logins to a different warehouse',()=>{
  const existing=warehouses.map(account);
  assert.deepEqual(planAccounts(warehouses,existing,true),{missing:[],existing:27,conflicts:0});
  for(const change of [{id:'foreign'}, {status:'DISABLED'}, {revoked_at:new Date()}, {scope_type:'SYSTEM'}, {role_code:'ADMIN'}, {warehouse_id:'other'}]){
    const rows=[{...existing[0],...change}];
    assert.throws(()=>planAccounts(warehouses,rows,true),/conflicts/);
    assert.equal(planAccounts(warehouses,rows,false).missing.length,26);
  }
  assert.throws(()=>planAccounts(warehouses,[...existing,existing[0]],true),/conflicts/);
});

test('preview leaves no account and a partial creation rolls back the batch',async()=>{
  const log=[];
  const identity={query:async sql=>{log.push(sql);return {rows:[],rowCount:26}}};
  const logistics={query:async()=>({rows:warehouses})};
  const preview=await seedWarehouseStaff(identity,logistics,null,{strict:true,preview:true});
  assert.equal(preview.missing,27);
  assert.equal(log.some(s=>s.includes('INSERT INTO')),false);
  await assert.rejects(seedWarehouseStaff(identity,logistics,'fixture',{strict:true}),/verification failed/);
  assert.equal(log.at(-1),'ROLLBACK');
});
