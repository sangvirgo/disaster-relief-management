import { acceptRescueStops, checkedRoad, rescueOrder, withWindow } from '../src/missions/rescue-order';
import { optimizeRoute, type RoadMatrix, type RoutePoint } from '../src/missions/route-optimizer';

function rescue(id: string, priority: string, danger = false): RoutePoint {
  return { id, kind: 'SOS', needs_rescue: true, priority, reporter_declared_danger: danger, latitude: 0, longitude: 0 };
}
const a = rescue('a','P2'), b = rescue('b','P4',true), c = rescue('c','P3'), d = rescue('d','P4');
function roads(durations: RoadMatrix['durations']) {
  return { durations, distances: durations.map(row => row.map(t => t == null ? null : t * 8)) };
}
function line(...offsets: number[]) {
  const x = [0,...offsets];
  return roads(x.map(u => x.map(v => Math.abs(u-v))));
}

describe('rescue windows on directed roads', () => {
  it('keeps P1 first even when an earlier point declares danger', () => {
    expect(optimizeRoute([b,rescue('p','P1')],line(20,500)).order).toEqual([1,0]);
  });
  it('never promotes ordinary P4 ahead of P2, even on the road', () => {
    expect(optimizeRoute([d,a],line(20,500)).order).toEqual([1,0]);
  });
  it('allows an on-way P2 before danger on the Da Nang table', () => {
    const matrix = roads([[0,153.7,262.6],[164.8,0,108.9],[254.7,134.7,0]]);
    expect(optimizeRoute([a,b],matrix).order).toEqual([0,1]);
    expect(optimizeRoute([a,b],matrix,false).order).toEqual([1,0]);
  });
  it('keeps a declaration inside its window when chaining P2 would make it late', () => {
    const r = rescueOrder([a,{...a,id:'x'},rescue('urgent','P2',true)],line(10,20,500),true,0);
    expect(r.order.indexOf(2)).toBeLessThan(2);
  });
  it('rejects a detour despite a much shorter return', () => {
    expect(optimizeRoute([a,b],roads([[0,10,200],[10,0,191],[200,300,0]])).order).toEqual([1,0]);
  });
  it('can use three genuinely on-way stops before P3', () => {
    const points = [d,rescue('e','P4'),rescue('f','P4'),c];
    expect(optimizeRoute(points,line(100,200,300,600)).order).toEqual([0,1,2,3]);
  });
  it('keeps the original deadline across JSON, changed origin, and repeated planning', () => {
    const plan = rescueOrder([d,{...d,id:'e'},c],line(100,200,300),true,0);
    expect(plan.order).toEqual([0,1,2]);
    const next = JSON.parse(JSON.stringify(plan.rescueStops!.slice(1))) as RoutePoint[];
    const fast = rescueOrder(next,line(100,200),true,220000);
    expect(fast.order).toEqual([0,1]);
    const slow = rescueOrder(fast.rescueStops!,line(100,200),true,690000);
    expect(slow.order).toEqual([1,0]);
    expect(slow.rescueStops![0]!.rescue_window?.due_ms).toBe(900000);
    expect(rescueOrder(next.map(p=>({...p,rescue_window:null})),line(100,200),true,690000).order).toEqual([0,1]);
  });
  it('tightens but never extends a deadline when priority changes', () => {
    const old = withWindow(c,200,0);
    const raised = withWindow({...old,priority:'P2'},800,100000);
    expect(raised.rescue_window?.due_ms).toBe(500000);
    expect(withWindow({...raised,priority:'P4'},100,400000).rescue_window).toEqual(raised.rescue_window);
  });
  it('serves the older of two equivalent cases first', () => {
    const points = [{...c,received_ms:100000},{...c,id:'old',received_ms:1000}];
    expect(rescueOrder(points,roads([[0,30,30],[30,0,10],[30,10,0]]),true,150000).order).toEqual([1,0]);
  });
  it('chooses smaller worst lateness when neither order meets both deadlines', () => {
    const points = [{...c,rescue_window:{direct_ms:0,due_ms:0}},{...c,id:'old',rescue_window:{direct_ms:0,due_ms:0}}];
    expect(rescueOrder(points,roads([[0,5,14],[27,0,14],[16,3,0]]),true,100000).order).toEqual([1,0]);
  });
  it('never loses the P1 guard to an unreachable leg', () => {
    expect(() => optimizeRoute([b,rescue('p','P1')],roads([[0,2,10],[2,0,8],[10,null,0]]))).toThrow('ROUTE_NOT_FOUND');
  });
  it('does not apply rescue bands to delivery-only SOS', () => {
    const goods = [d,a].map(p=>({...p,needs_rescue:false}));
    expect(optimizeRoute(goods,line(2,500)).order).toEqual([0,1]);
  });
});
describe('full road confirmation', () => {
  function route(...times: number[]) {
    return { legs: times.map(duration => ({ duration })) };
  }
  it('rejects a shortcut when street directions add unexpected delay on Route', async () => {
    const actual = await checkedRoad([a,b],[b,a],async path =>
      path[0] === b ? route(262.6,165.9) : route(153.7,135));
    expect(actual.chosen).toEqual([b,a]);
    expect(actual.road.legs[0]?.duration).toBe(262.6);
  });
  it('keeps a true on-way stop and never adds a call for a strict route', async () => {
    const fetchRoad = async (path: RoutePoint[]) => path[0] === b ? route(262.6,165.9) : route(153.7,108.9);
    expect((await checkedRoad([a,b],[b,a],fetchRoad)).chosen).toEqual([a,b]);
    let calls = 0;
    await checkedRoad([b,a],undefined,async path => { calls++; return fetchRoad(path); });
    expect(calls).toBe(1);
  });
  it('vetoes a route where only the second protected arrival slips', async () => {
    const e = rescue('e','P3');
    const actual = await checkedRoad([d,c,e],[c,e,d],async path =>
      path[0] === d ? route(20,80,130) : route(100,100,250));
    expect(actual.chosen).toEqual([c,e,d]);
  });
  it('preserves the group boundaries under every permutation of mixed rescue priorities', () => {
    const choices = [a,b,c,d,rescue('p','P1')];
    for (let i=0; i<3125; i++) {
      const points = Array.from({length:5},(_,j)=>({...choices[Math.floor(i/5**j)%5]!,id:String(j)}));
      if (points.filter(p=>p.priority==='P1').length>1) continue;
      const route = optimizeRoute(points,line(80,180,260,320,480));
      const order = route.order.map(j=>points[j]!);
      if (points.some(p=>p.priority==='P1') && order[0]?.priority!=='P1') throw Error('P1 displaced');
      const groups = order.map(p=>p.priority==='P1'?0:p.priority==='P2'||p.reporter_declared_danger?1:2);
      if (groups.some((g,j)=>j>0 && g<groups[j-1]!)) throw Error('band crossing');
    }
  });
});

describe('acceptance clock', () => {
  const start = 8 * 3600000;
  it.each([['P1',0,0],['P2',5,3],['P3',10,5],['P4',15,5]] as const)(
    '%s starts its ordinary and danger windows on acceptance', (priority, ordinary, danger) => {
      for (const flag of [false,true]) {
        const draft = withWindow(rescue('s',priority,flag),60,start-300000);
        const [stop] = acceptRescueStops([draft],[{duration:60}],start);
        expect(stop?.rescue_window).toEqual({accepted_ms:start,direct_ms:start+60000,
          due_ms:start+(1+(flag ? danger : ordinary))*60000});
        expect(stop?.arrival_ms).toBe(start+60000);
        expect(acceptRescueStops([stop!],[],start+500000)[0]?.rescue_window).toEqual(stop?.rescue_window);
      }
    });
  it('keeps the 08:20 target at 08:05 and visits C after P3', () => {
    const matrix = line(120,240,540,600);
    const draft = rescueOrder([d,rescue('e','P4'),rescue('f','P4'),c],matrix,true,start-300000);
    expect(draft.order).toEqual([0,1,2,3]);
    const stops = acceptRescueStops(draft.rescueStops!,[120,120,300,60].map(duration=>({duration})),start);
    const now = start+5*60000;
    const next = rescueOrder(stops,matrix,true,now);
    expect(next.order).toEqual([0,1,3,2]);
    expect(next.rescueStops![2]?.rescue_window?.due_ms).toBe(start+20*60000);
    const eta = (points: RoutePoint[], legs: number[]) =>
      acceptRescueStops(points,legs.map(duration=>({duration})),now).map(s=>(s.arrival_ms!-start)/60000);
    expect(eta(stops,[120,120,300,60])).toEqual([7,11,18,21]);
    expect(eta(next.rescueStops!,[120,120,360,60])).toEqual([7,11,19,22]);
  });
});
