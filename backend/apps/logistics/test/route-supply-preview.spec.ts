import {jest} from '@jest/globals';
import {MissionSupplyRoutingController} from '../src/supply-requests/mission-supply-routing.controller';

describe('route supply preview',()=>{
  it.each(['ESTIMATED','CONFIRMED'])('plans pickup from %s quantities with partial stock, without confirming or reserving goods',async source=>{
    const query=jest.fn(async(sql:string)=>sql.includes('FROM fulfillment_cycle')
      ? [{item_id:'rice',source,scale:3,quantity:'6.000'}]
      : [{id:'warehouse',name:'Kho Bến Nghé',latitude:10.78,longitude:106.7,role:'PRIMARY',item_id:'rice',free:'2.000'}]);
    const controller=new MissionSupplyRoutingController({query} as never,{} as never);
    const result=await controller.preview({campaign_id:'campaign',latitude:10.78,longitude:106.7,requests:[{request_id:'sos',work_cycle:1}]});
    expect(result.warehouse?.id).toBe('warehouse');
    expect(result.targets[0]?.lines[0]?.quantity).toBe('6.000');
    expect(query.mock.calls.every(([sql])=>!/^\s*(INSERT|UPDATE|DELETE)/.test(sql))).toBe(true);
  });
});
