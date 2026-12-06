import { jest } from '@jest/globals';
import { SupplyRequestsService } from '../src/supply-requests/supply-requests.service';
import type { IdempotentCommand } from '@c48/technical/idempotency/idempotency';

describe('routed supply request membership', () => {
  const mission={id:'mission',status:'ACCEPTED',request_id:'target',work_cycle:1,campaign_id:'campaign',team_id:'team',leader_user_ids:[],is_routed:true,route_state:'READY',next_stop_kind:'WAREHOUSE',route_warehouse_id:'warehouse',supply_targets:[{request_id:'target',work_cycle:1}]};
  const sessions={require:jest.fn(async()=>({userId:'coord',grants:[{role_code:'COORDINATOR',scope_type:'SYSTEM',campaign_id:null}],identityHeaders:{}}))};
  it('rejects another active pickup request for the same mission', async()=>{
    let queriedMission=false;
    const query=jest.fn(async(sql:string,values:unknown[]=[])=>{
      if(sql.includes("SELECT id FROM supply_request WHERE mission_id=$1")){
        expect(values).toEqual(['mission']);queriedMission=true;return [{id:'existing-request-for-this-mission'}];
      }
      if(sql.includes('FROM fulfillment_cycle WHERE request_id=$1'))return [{id:'cycle',request_id:'target',work_cycle:1,campaign_id:'campaign',state:'OPEN'}];
      return [];
    });
    const idem={execute:jest.fn(async(_source:unknown,c:IdempotentCommand<Record<string,unknown>>)=>c.execute({query} as never))};
    const service=new SupplyRequestsService({} as never,idem as never,sessions as never,{getMission:async()=>mission} as never,{admit:async()=>({request_id:'target',work_cycle:1,campaign_id:'campaign'})} as never);
    await expect(service.create({mission_id:'mission',warehouse_id:'warehouse',lines:[{request_id:'target',item_id:'rice',quantity:'1'}]},{idempotencyKey:'key'} as never)).rejects.toMatchObject({code:'SUPPLY_REQUEST_EXISTS'});
    expect(queriedMission).toBe(true);
  });
  it('refuses supplies for a SOS outside the route supply plan',async()=>{
    const idem={execute:jest.fn(async(_source:unknown,c:IdempotentCommand<Record<string,unknown>>)=>c.execute({} as never))};
    const service=new SupplyRequestsService({} as never,idem as never,sessions as never,{getMission:async()=>({...mission,request_id:'not-in-plan'})} as never,{} as never);
    await expect(service.create({mission_id:'mission',request_id:'not-in-plan',warehouse_id:'warehouse',lines:[{item_id:'rice',quantity:'1'}]},{idempotencyKey:'key'} as never)).rejects.toMatchObject({code:'SUPPLY_TARGET_REQUIRED'});
  });
  it('authorizes remaining targets after the anchor SOS is completed', async () => {
    const admit = jest.fn(async (requestId: string) => {
      if (requestId === 'completed-anchor') throw Object.assign(new Error('Forbidden'), { code: 'FORBIDDEN' });
      return { request_id: requestId, work_cycle: 1, campaign_id: 'campaign' };
    });
    const idem = { execute: jest.fn(async (_source: unknown, command: IdempotentCommand<Record<string, unknown>>) =>
      command.execute({ query: async (sql: string) => {
        if (sql.includes('FROM fulfillment_cycle WHERE request_id=$1')) return [{ id: 'cycle', request_id: 'remaining', work_cycle: 1, campaign_id: 'campaign', state: 'OPEN' }];
        if (sql.includes('SELECT id FROM supply_request WHERE mission_id=$1')) return [{ id: 'already-open' }];
        return [];
      } } as never)) };
    const missionView = { ...mission, request_id: 'completed-anchor', supply_targets: [{ request_id: 'remaining', work_cycle: 1 }] };
    const service = new SupplyRequestsService({} as never, idem as never, sessions as never,
      { getMission: async () => missionView } as never, { admit } as never);
    await expect(service.create({ mission_id: 'mission', warehouse_id: 'warehouse', lines: [
      { request_id: 'remaining', item_id: 'water', quantity: '1' },
    ] }, { idempotencyKey: 'key' } as never)).rejects.toMatchObject({ code: 'SUPPLY_REQUEST_EXISTS' });
    expect(admit).toHaveBeenCalledWith('remaining', 1, expect.anything());
    expect(admit).not.toHaveBeenCalledWith('completed-anchor', 1, expect.anything());
  });
  it('creates one pickup code and splits limited stock across two SOS lines', async()=>{
    const targets=[{request_id:'sos-a',work_cycle:1},{request_id:'sos-b',work_cycle:1}];
    const createdLines: unknown[][]=[];
    const queries:string[]=[];
    const requestRow={id:'ticket',mission_id:'mission',request_id:'sos-a',work_cycle:1,campaign_id:'campaign',team_id:'team',team_name:'Đội 1',warehouse_id:'warehouse',warehouse_name:'Kho',warehouse_address:null,warehouse_lat:null,warehouse_lng:null,status:'READY',pickup_code:'123456',requested_by:'coord',on_behalf:true,expires_at:new Date(Date.now()+3600000),handed_over_by:null,handed_over_at:null,cancelled_by:null,cancelled_at:null,cancel_reason:null,version:1,created_at:new Date(),updated_at:new Date(),routed_delivery:true,delivered_at:null};
    const query=jest.fn(async(sql:string,values:unknown[]=[])=>{
      queries.push(sql);
      if(sql.includes('FROM item i JOIN unit'))return [{item_type_code:'NUOC_UONG',unit_code:'CHAI',scale:0}];
      if(sql.includes('FROM need_norm'))return [];
      if(sql.includes('FROM fulfillment_cycle WHERE request_id=$1'))return [{id:`cycle-${values[0]}`,request_id:values[0],work_cycle:1,campaign_id:'campaign',state:'OPEN'}];
      if(sql.includes('SELECT id FROM supply_request WHERE mission_id=$1'))return [];
      if(sql.includes('INSERT INTO supply_request ('))return [{id:'ticket'}];
      if(sql.includes('INSERT INTO supply_request_line'))createdLines.push(values);
      if(sql.includes('FROM supply_request s JOIN warehouse'))return [requestRow];
      if(sql.includes('FROM supply_request_line l JOIN relief_need'))return createdLines.map(values=>({supply_request_id:'ticket',request_id:String(values[2]).split(':')[1],target_delivered_at:null,item_id:values[1],item_name:'Nước',unit_code:'BOTTLE',unit_name:'chai',unit_scale:0,relief_need_id:values[2],commitment_id:values[3],requested_quantity:values[4],reserved_quantity:values[5]}));
      return [];
    });
    const manager={query};
    const idem={execute:jest.fn(async(_source:unknown,c:IdempotentCommand<Record<string,unknown>>)=>c.execute(manager as never))};
    const sessions={require:jest.fn(async()=>({userId:'coord',grants:[{role_code:'COORDINATOR',scope_type:'SYSTEM',campaign_id:null}],identityHeaders:{}}))};
    const missionView={...mission,request_id:'sos-a',team_name:'Đội 1',supply_targets:targets};
    const service=new SupplyRequestsService({} as never,idem as never,sessions as never,{getMission:async()=>missionView} as never,{admit:async(request_id:string)=>({request_id,work_cycle:1,campaign_id:'campaign'})} as never);
    Reflect.set(service,'loadItems',async()=>new Map([['water',{id:'water',status:'ACTIVE',scale:0}]]));
    Reflect.set(service,'warehouseCandidates',async()=>[{id:'warehouse',name:'Kho',tier:0,free:new Map([['water',3n]])}]);
    Reflect.set(service,'freeCode',async()=> '123456');
    Reflect.set(service,'confirmNeed',async(_m:unknown,cycleId:string)=>`need:${cycleId.split('-')[1]}`);
    Reflect.set(service,'reserve',async(_m:unknown,needId:string)=>`commitment:${needId}`);
    await service.create({mission_id:'mission',warehouse_id:'warehouse',lines:[{request_id:'sos-a',item_id:'water',quantity:'2'},{request_id:'sos-b',item_id:'water',quantity:'2'}]},{idempotencyKey:'key'} as never);
    expect(queries.filter(sql=>sql.includes('INSERT INTO supply_request ('))).toHaveLength(1);
    expect(queries.filter(sql=>sql.includes('INSERT INTO supply_request_target'))).toHaveLength(2);
    expect(createdLines.map(values=>values[5])).toEqual(['2','1']);
  });
});
