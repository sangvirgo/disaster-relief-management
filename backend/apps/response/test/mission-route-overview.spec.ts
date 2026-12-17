import {jest} from '@jest/globals';
import {MissionRoutingService} from '../src/missions/mission-routing.service';

describe('mission route overview',()=>{
  it('follows confirmed stops until a newer team report, without jumping to unvisited stops', async () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 11, 17, 9, minute));
    const warehouse = { latitude: 10, longitude: 106 };
    const sos = { latitude: 11, longitude: 107 };
    let report = { latitude: 9, longitude: 105, captured_at: at(0) };
    const stops = [
      { kind: 'WAREHOUSE', location: warehouse, status: 'COMPLETED', completed_at: at(2) },
      { kind: 'SOS', location: sos, status: 'EN_ROUTE', arrived_at: null as Date | null },
      { kind: 'SOS', location: { latitude: 12, longitude: 108 }, status: 'FAILED', completed_at: at(7) },
    ];
    const query = async (sql: string) => {
      if (sql.includes('SELECT m.*')) return [{ id: 'm', team_id: 't', route_revision: 1 }];
      if (sql.includes('FROM team_member')) return [{ member_role: 'LEADER' }];
      if (sql.includes('FROM mission_stop')) {
        expect(sql).toContain("ev.to_status='ON_SCENE'");
        return stops;
      }
      if (sql.includes('FROM team_position')) return [report];
      if (sql.includes('FROM rescue_team')) return [];
      throw new Error('Unexpected query');
    };
    const service = new MissionRoutingService({ query } as never, { require: async () => ({ userId: 'leader', grants: [] }) } as never,
      {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    const marker = async () => (await service.route('m', {} as never)).team_position;
    expect(await marker()).toEqual({ ...warehouse, captured_at: at(2) });
    Object.assign(stops[1]!, { status: 'ON_SCENE', arrived_at: at(3) });
    expect(await marker()).toEqual({ ...sos, captured_at: at(3) });
    report = { ...warehouse, captured_at: at(4) };
    expect(await marker()).toEqual(report);
    Object.assign(stops[1]!, { status: 'COMPLETED', completed_at: at(5) });
    expect(await marker()).toEqual({ ...sos, captured_at: at(5) });
    report = { latitude: 11.1, longitude: 107.1, captured_at: at(6) };
    expect(await marker()).toEqual(report);
  });
  it.each([1,2])('returns the original road plan separately from revision %s without losing stop outcomes',async revision=>{
    const initial={geometry:{type:'LineString',coordinates:[[106.7,10.7],[106.71,10.71]]},stops:[{id:'a'},{id:'b'}]};
    const current=revision===1?initial:{...initial,stops:[{id:'b'}]};
    const query=jest.fn(async(sql:string)=>{
      if(sql.includes('SELECT m.*'))return [{id:'mission',team_id:'team',route_revision:revision,route_plan:current,status:'PARTIALLY_COMPLETED'}];
      if(sql.includes('FROM rescue_team'))return [{name:'Cứu hộ Hà Tĩnh',contact_phone:'0900010000',leader_id:'leader',leader_phone:'0900010001'}];
      if(sql.includes('FROM team_member'))return [{member_role:'LEADER'}];
      if(sql.includes('SELECT plan FROM mission_route_revision'))return [{plan:initial}];
      if(sql.includes('FROM mission_stop'))return [{id:'a',kind:'SOS',status:'FAILED',location:{latitude:10.7,longitude:106.7}},
        {id:'b',kind:'SOS',status:'COMPLETED',deferred_supply:true,followup_status:'COMPLETED',supply_pending:false,location:{latitude:10.71,longitude:106.71}}];
      if(sql.includes('FROM team_position'))return [{latitude:10.7,longitude:106.7,captured_at:'2026-12-11T00:00:00Z'}];
      throw new Error('Unexpected query');
    });
    const service=new MissionRoutingService({query} as never,{require:async()=>({userId:'leader',grants:[]}),lookupUsers:async()=>[{display_name:'Đội trưởng Hà Tĩnh'}]} as never,{} as never,{} as never,{} as never,{} as never,{} as never,{} as never, {} as never);
    const result=await service.route('mission',{} as never);
    expect(result.team).toEqual({name:'Cứu hộ Hà Tĩnh',contact_phone:'0900010000',leader_name:'Đội trưởng Hà Tĩnh',leader_phone:'0900010001'});
    expect(result.initial_route).toEqual(initial);
    expect(result.route).toEqual(current);
    expect(result.team_position).toMatchObject({latitude:10.7,longitude:106.7});
    expect(result.stops.map(s=>s.status)).toEqual(['FAILED','COMPLETED']);
    expect(result.stops[1]).toMatchObject({deferred_supply:true,followup_status:'COMPLETED',supply_pending:false});
    expect(query.mock.calls.filter(([sql])=>sql.includes('SELECT plan FROM mission_route_revision'))).toHaveLength(revision===1?0:1);
  });
});
