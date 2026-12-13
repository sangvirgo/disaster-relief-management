import {jest} from '@jest/globals';
import {MissionRoutingService} from '../src/missions/mission-routing.service';

describe('mission route overview',()=>{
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
