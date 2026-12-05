import {jest} from '@jest/globals';
import {routedOutcome} from '../src/missions/mission-route-state';
import {MissionRouteReplanner} from '../src/missions/mission-route-replanner';

describe('per-SOS outcomes and route recovery',()=>{
  it('counts only SOS outcomes, and keeps mixed success distinct from total failure',()=>{
    expect(routedOutcome([{kind:'SOS',status:'COMPLETED'},{kind:'SOS',status:'FAILED'}])).toBe('PARTIALLY_COMPLETED');
    expect(routedOutcome([{kind:'WAREHOUSE',status:'COMPLETED'},{kind:'SOS',status:'FAILED'}])).toBe('FAILED');
    expect(routedOutcome([{kind:'SOS',status:'FAILED'},{kind:'SOS',status:'PENDING'}])).toBe('ACCEPTED');
    expect(routedOutcome([{kind:'SOS',status:'COMPLETED'},{kind:'SOS',status:'CANCELLED'}])).toBe('PARTIALLY_COMPLETED');
  });
  it.each([false,true])('excludes the failed SOS and its unnecessary warehouse; stale lease=%s',async(stale)=>{
    const mission={id:'mission',team_id:'team',version:8,route_revision:1,route_attempts:1,route_plan:{stops:[],supply_plan:{warehouse:{id:'warehouse'},targets:[{request_id:'failed'}]}}};
    const stops=[{id:'stop-a',request_id:'failed',kind:'SOS',status:'FAILED',sequence:1,version:2,location:{latitude:10.77,longitude:106.7}},
      {id:'stop-b',request_id:'remaining',kind:'SOS',status:'PENDING',priority:'P1',sequence:2,version:1,location:{latitude:10.78,longitude:106.71}},
      {id:'stop-w',warehouse_id:'warehouse',request_id:null,kind:'WAREHOUSE',status:'PENDING',sequence:3,version:1,location:{latitude:10.79,longitude:106.72}}];
    let lease='';const calls:{sql:string;values:unknown[]}[]=[];
    const query=jest.fn(async(sql:string,values:unknown[]=[])=>{calls.push({sql,values});
      if(sql.includes("UPDATE mission SET route_state='COMPUTING'")){lease=String(values[0]);return [[mission],1];}
      if(sql.includes('FROM team_position'))return [{latitude:10.775,longitude:106.705,captured_at:new Date().toISOString()}];
      if(sql.includes('SELECT * FROM mission_stop'))return stops;
      if(sql.includes('SELECT * FROM mission WHERE'))return [{...mission,route_claim_token:stale?'another-worker':lease}];
      if(sql.includes('SELECT id,version FROM mission_stop'))return stops;
      return [];
    });
    const db={query,transaction:async(f:(m:{query:typeof query})=>Promise<void>)=>f({query})};
    const roads={matrix:jest.fn(async()=>({durations:[[0,10],[10,0]],distances:[[0,100],[100,0]]})),route:jest.fn(async()=>({geometry:{type:'LineString',coordinates:[[106.705,10.775],[106.71,10.78]]},distance_m:100,duration_s:10}))};
    await new MissionRouteReplanner(db as never,roads as never).tick();
    expect(roads.route.mock.calls[0]).toHaveLength(1);
    const sent=(roads.route.mock.calls as unknown as [unknown[]][])[0]![0];
    expect(sent).toHaveLength(2);
    const writes=calls.filter(c=>c.sql.includes('INSERT INTO mission_route_revision'));
    expect(writes.length).toBe(stale?0:2);
    if(!stale){const plan=JSON.parse(String(writes[1]!.values[2]));expect(plan.stops.map((s:{id:string})=>s.id)).toEqual(['remaining']);expect(plan.supply_plan.targets).toEqual([]);}
  });
  it('replans from the just completed SOS when no newer team position exists',async()=>{
    const mission={id:'mission',team_id:'team',version:8,route_revision:1,route_attempts:1,route_plan:{stops:[]}};
    const stops=[{id:'stop-a',request_id:'done',kind:'SOS',status:'COMPLETED',sequence:1,version:2,completed_at:new Date(),location:{latitude:10.77,longitude:106.7}},
      {id:'stop-b',request_id:'remaining',kind:'SOS',status:'PENDING',priority:'P1',sequence:2,version:1,completed_at:null,location:{latitude:10.78,longitude:106.71}}];
    const query=jest.fn(async(sql:string)=>{
      if(sql.includes("UPDATE mission SET route_state='COMPUTING'"))return [[mission],1];
      if(sql.includes('SELECT * FROM mission_stop'))return stops;
      return [];
    });
    const roads={matrix:jest.fn(async()=>({durations:[[0,10],[10,0]],distances:[[0,100],[100,0]]})),route:jest.fn(async()=>({geometry:{type:'LineString',coordinates:[]},distance_m:100,duration_s:10}))};
    const db={query,transaction:async()=>undefined};
    await new MissionRouteReplanner(db as never,roads as never).tick();
    const sent=(roads.route.mock.calls as unknown as [{latitude:number}[]][])[0]![0];
    expect(sent.map(p=>p.latitude)).toEqual([10.77,10.78]);
  });
  it('finishes a failed-only itinerary without routing to an unnecessary warehouse, preserving its cancellation audit',async()=>{
    const mission={id:'mission',team_id:'team',version:8,route_revision:1,route_plan:{supply_plan:{targets:[{request_id:'failed'}]}}};
    const stops=[{id:'failed-stop',kind:'SOS',request_id:'failed',status:'FAILED',sequence:1,version:2},
      {id:'warehouse-stop',kind:'WAREHOUSE',status:'PENDING',sequence:2,version:1}];
    let token='';const calls:{sql:string;values:unknown[]}[]=[];
    const query=jest.fn(async(sql:string,values:unknown[]=[])=>{calls.push({sql,values});
      if(sql.includes("UPDATE mission SET route_state='COMPUTING'")){token=String(values[0]);return [[mission],1];}
      if(sql.includes('FROM team_position'))return [{latitude:10.77,longitude:106.7}];
      if(sql.includes('SELECT * FROM mission_stop'))return stops;
      if(sql.includes('SELECT * FROM mission WHERE'))return [{...mission,status:'ACCEPTED',route_claim_token:token}];
      return [];
    });
    const roads={matrix:jest.fn(),route:jest.fn()};
    const db={query,transaction:async(f:(m:{query:typeof query})=>Promise<void>)=>f({query})};
    await new MissionRouteReplanner(db as never,roads as never).tick();
    expect(roads.route).not.toHaveBeenCalled();
    expect(calls.find(c=>c.sql.includes('INSERT INTO mission_stop_event'))?.values).toEqual(['mission','warehouse-stop','PENDING']);
    expect(calls.find(c=>c.sql.includes('UPDATE mission SET status='))?.values).toEqual(['mission','FAILED']);
  });

});
