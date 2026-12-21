import { rankSources } from '../src/transfers/transfer-routing.service';

const warehouse = (id: string, distance: number) => ({
  id, name:id, mapped:true, stocked:true, affected:false,
  coords:'', destination:'', distance_km:distance,
});

describe('Transfer source recommendation', () => {
  it('excludes affected and understocked warehouses before comparing road lengths', () => {
    const rows = [{...warehouse('flood',1),affected:true}, {...warehouse('short',2),stocked:false},
      warehouse('near',3), warehouse('road',5), warehouse('isolated',4)];
    const result = rankSources(rows,new Map([['near',15],['road',8],['isolated',Infinity]]));
    expect(result.filter(r=>r.eligible).map(r=>r.id)).toEqual(['road','near']);
    expect(result[0]).toMatchObject({approximate:false,distance_km:8});
  });
  it('marks estimates and sorts ties deterministically when routing is unavailable', () => {
    const result = rankSources([warehouse('z',4),warehouse('a',4),warehouse('b',1)],new Map());
    expect(result.map(r=>r.id)).toEqual(['b','a','z']);
    expect(result.every(r=>r.approximate)).toBe(true);
  });
});
