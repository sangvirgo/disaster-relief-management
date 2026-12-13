import { allocateRouteStock } from '../src/supply-requests/route-allocation';

describe('proportional route allocation', () => {
  it('splits each item separately without spending more than stock or demand', () => {
    const lines = [50n,30n,20n].map((units,i) => ({ request_id: String(i), item_id: 'water', units }));
    lines.push({ request_id: '1', item_id: 'rice', units: 5n });
    const shares = allocateRouteStock(lines, new Map([['water',60n],['rice',10n]]), ['0','1','2']);
    expect(lines.map(l => shares.get(l))).toEqual([30n,18n,12n,5n]);
  });
  it('breaks equal remainders in target order and handles no stock', () => {
    const lines = ['a','b','c'].map(request_id => ({ request_id, item_id: 'water', units: 1n }));
    const shares = allocateRouteStock(lines, new Map([['water',2n]]), ['c','b','a']);
    expect(lines.map(l => shares.get(l))).toEqual([0n,1n,1n]);
    expect([...allocateRouteStock(lines,new Map(),[]).values()]).toEqual([0n,0n,0n]);
  });
});
