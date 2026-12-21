import { rankSources } from '../src/transfers/transfer-routing.service';

const warehouse = (id: string, distance: number) => ({
  id, name:id, mapped:true, stock:{coat:'80.000'}, affected:false,
  coords:'', destination:'', distance_km:distance,
});

describe('Transfer source recommendation', () => {
  const need=(quantity:string)=>[{item_id:'coat',quantity}];
  it('excludes affected and empty warehouses before comparing road lengths', () => {
    const rows = [{...warehouse('flood',1),affected:true}, {...warehouse('short',2),stock:{}},
      warehouse('near',3), warehouse('road',5), warehouse('isolated',4)];
    const result = rankSources(rows,new Map([['near',15],['road',8],['isolated',Infinity]]),need('100'));
    expect(result.filter(r=>r.eligible).map(r=>r.id)).toEqual(['road','near']);
    expect(result[0]).toMatchObject({approximate:false,distance_km:8});
    expect(result.map(r=>r.lines[0]?.suggested)).toEqual(['80','20','0','0','0']);
  });
  it('marks estimates and sorts ties deterministically when routing is unavailable', () => {
    const result = rankSources([warehouse('z',4),warehouse('a',4),warehouse('b',1)],new Map(),need('1'));
    expect(result.map(r=>r.id)).toEqual(['b','a','z']);
    expect(result.every(r=>r.approximate)).toBe(true);
  });
  it.each([
    ['1',['1']],['80',['80']],['81',['80','1']],['160',['80','80']],['161',['80','80','1']],
    ['500',['80','80','80','80','80','80','20']],
    ['9999',Array(18).fill('80')],
  ] as [string,string[]][])('allocates %s raincoats in distance order', (q, expected) => {
    const rows=Array.from({length:18},(_,i)=>warehouse(String(i),i+1)).reverse();
    const result=rankSources(rows,new Map(),need(q));
    expect(result.filter(r=>r.lines[0]?.suggested!=='0').map(r=>r.lines[0]?.suggested)).toEqual(expected);
    expect(result[0]?.id).toBe('0');
  });
  it('consumes stock per item at ledger precision without requiring every warehouse to supply every item',()=>{
    const rows=[{...warehouse('a',1),stock:{rice:'0.100'}},{...warehouse('b',2),stock:{coat:'8',rice:'0.500'}}];
    const result=rankSources(rows,new Map(),[...need('2'),{item_id:'rice',quantity:'0.3'}]);
    expect(result.map(r=>r.lines.map(l=>l.suggested))).toEqual([['0','0.1'],['2','0.2']]);
  });
});
