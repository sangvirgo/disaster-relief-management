import { jest } from '@jest/globals';
import { SupplyRequestsService } from '../src/supply-requests/supply-requests.service';
import type { IdempotentCommand } from '@c48/technical/idempotency/idempotency';

describe('routed supply request membership', () => {
  const mission={id:'mission',status:'ACCEPTED',request_id:'target',work_cycle:1,campaign_id:'campaign',team_id:'team',leader_user_ids:[],is_routed:true,route_state:'READY',next_stop_kind:'WAREHOUSE',route_warehouse_id:'warehouse',supply_targets:[{request_id:'target',work_cycle:1}]};
  const sessions={require:jest.fn(async()=>({userId:'coord',grants:[{role_code:'COORDINATOR',scope_type:'SYSTEM',campaign_id:null}],identityHeaders:{}}))};
  it('checks duplicates against the selected SOS, rather than another SOS in the same mission', async()=>{
    let queriedTarget=false;
    const query=jest.fn(async(sql:string,values:unknown[]=[])=>{
      if(sql.includes("SELECT id FROM supply_request WHERE mission_id=$1")){
        expect(values).toEqual(['mission','target']);queriedTarget=true;return [{id:'existing-request-for-this-sos'}];
      }
      if(sql.includes('FROM fulfillment_cycle WHERE request_id=$1'))return [{id:'cycle',request_id:'target',work_cycle:1,campaign_id:'campaign',state:'OPEN'}];
      return [];
    });
    const idem={execute:jest.fn(async(_source:unknown,c:IdempotentCommand<Record<string,unknown>>)=>c.execute({query} as never))};
    const service=new SupplyRequestsService({} as never,idem as never,sessions as never,{getMission:async()=>mission} as never,{admit:async()=>({request_id:'target',work_cycle:1,campaign_id:'campaign'})} as never);
    await expect(service.create({mission_id:'mission',request_id:'target',warehouse_id:'warehouse',lines:[{item_id:'rice',quantity:'1'}]},{idempotencyKey:'key'} as never)).rejects.toMatchObject({code:'SUPPLY_REQUEST_EXISTS'});
    expect(queriedTarget).toBe(true);
  });
  it('refuses supplies for a SOS outside the route supply plan',async()=>{
    const idem={execute:jest.fn(async(_source:unknown,c:IdempotentCommand<Record<string,unknown>>)=>c.execute({} as never))};
    const service=new SupplyRequestsService({} as never,idem as never,sessions as never,{getMission:async()=>({...mission,request_id:'not-in-plan'})} as never,{} as never);
    await expect(service.create({mission_id:'mission',request_id:'not-in-plan',warehouse_id:'warehouse',lines:[{item_id:'rice',quantity:'1'}]},{idempotencyKey:'key'} as never)).rejects.toMatchObject({code:'SUPPLY_TARGET_REQUIRED'});
  });
});
