import {jest} from '@jest/globals';
import {AppError} from '@c48/technical/errors/errors';
import {MissionCloseoutService} from '../src/missions/mission-closeout.service';

describe('routed mission closeout',()=>{
  function fixture(options:{canClose?:boolean;status?:string;cycle?:number;blocked?:boolean;reviewedFailure?:boolean}={}){
    const rows=new Map(['a','b','c','failed'].map(id=>[id,{id,needs_rescue:id!=='b',status:'TRIAGED',version:8,work_cycle:options.cycle ?? 1}]));
    const route=jest.fn(async()=>({version:4,can_closeout:options.canClose ?? true,status:options.status ?? 'PARTIALLY_COMPLETED',
      stops:['a','b','c','failed'].map(request_id=>({kind:'SOS',request_id,status:request_id==='failed'?'FAILED':'COMPLETED',failure_closeout_ready:request_id==='failed' && options.reviewedFailure,work_cycle:1,outcome_note:'Đã hỗ trợ.'}))}));
    const resolve=jest.fn(async(id:string)=>{if(options.blocked && id==='b')throw new AppError('RESOLUTION_BLOCKED',{status:409});rows.get(id)!.status='CLOSED';});
    const close=jest.fn();
    const db={query:jest.fn(async(_sql:string,values:string[])=>[rows.get(values[0]!)])};
    const service=new MissionCloseoutService({route} as never,{resolve} as never,{close} as never,db as never);
    return {service,resolve,close,rows};
  }
  it('closes exactly the three completed SOS, preserves failed queue and safely repeats',async()=>{
    const f=fixture();
    expect(await f.service.closeout('mission',4,'key',{} as never)).toMatchObject({closed:3,blocked:0,pending:0});
    expect(f.resolve.mock.calls.map(c=>c[0])).toEqual(['a','b','c']);
    expect(f.resolve.mock.calls[0]).toEqual(expect.arrayContaining([expect.objectContaining({close_after_resolution:true})]));
    expect(f.resolve.mock.calls[0]).toEqual(expect.arrayContaining([expect.objectContaining({outcome_basis:'RESCUE_COMPLETED'})]));
    expect(f.resolve.mock.calls[1]).toEqual(expect.arrayContaining([expect.objectContaining({outcome_basis:'SUPPLY_ONLY'})]));
    for(const args of f.resolve.mock.calls as unknown as unknown[][])
      expect(args[2]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(f.rows.get('failed')!.status).toBe('TRIAGED');
    await f.service.closeout('mission',4,'key',{} as never);
    expect(f.resolve).toHaveBeenCalledTimes(3);
  });
  it('keeps a blocked SOS open without suppressing other eligible completions',async()=>{
    const f=fixture({blocked:true});
    expect(await f.service.closeout('mission',4,'key',{} as never)).toMatchObject({closed:2,blocked:1});
    expect(f.rows.get('b')!.status).toBe('TRIAGED');
  });
  it('keeps a failed SOS open even after review while completed stops close',async()=>{
    const f=fixture({reviewedFailure:true});
    expect(await f.service.closeout('mission',4,'key',{} as never)).toMatchObject({closed:3,blocked:0});
    expect(f.resolve.mock.calls.map(c=>c[0])).toEqual(['a','b','c']);
    expect(f.rows.get('failed')!.status).toBe('TRIAGED');
  });
  it('never closes a reopened work cycle',async()=>{
    const f=fixture({cycle:2});
    expect(await f.service.closeout('mission',4,'key',{} as never)).toMatchObject({closed:0,blocked:3});
    expect(f.resolve).not.toHaveBeenCalled();
  });
  it.each([{canClose:false,code:'FORBIDDEN'},{status:'EN_ROUTE',code:'STATE_TRANSITION_INVALID'}])('rejects unauthorized or active closeout %s',async({code,...options})=>{
    const f=fixture(options);
    await expect(f.service.closeout('mission',4,'key',{} as never)).rejects.toMatchObject({code});
    expect(f.resolve).not.toHaveBeenCalled();
  });
});
