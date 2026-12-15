import {jest} from '@jest/globals';
import {MissionSupplyRoutingController} from '../src/supply-requests/mission-supply-routing.controller';

describe('route supply preview',()=>{
  it('adopts untouched proposals immediately after campaign attachment', async () => {
    let attached = false;
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('UPDATE fulfillment_cycle')) {
        expect(sql).toContain("n.source<>'ESTIMATED'");
        attached = true;
        return [[{ id: 'cycle' }], 1];
      }
      if (sql.includes('FROM fulfillment_cycle')) {
        return attached ? [{ item_id: 'water', source: 'ESTIMATED', scale: 0, quantity: '6' }] : [];
      }
      return [{ id: 'w', name: 'Kho Hàng Bạc', latitude: 21, longitude: 105, item_id: 'water', free: '5' }];
    });
    const controller = new MissionSupplyRoutingController({ query } as never, {} as never);
    const result = await controller.preview({ campaign_id: 'c', latitude: 21, longitude: 105, requests: [{ request_id: 's', work_cycle: 1 }] });
    expect(result.targets[0]?.lines[0]?.quantity).toBe('6');
  });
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
