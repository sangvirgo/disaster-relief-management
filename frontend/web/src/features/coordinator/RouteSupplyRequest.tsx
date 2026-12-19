import {useEffect,useRef,useState} from 'react';
import {api,newCommandKey} from '../../api/client';
import {DetailRecordTable} from '../../components/ui/DetailRecordTable';

type Target={request_id:string;lines:{item_id:string;quantity:string}[]};
type Line={request_id:string;item_id:string;item_name:string;unit_name:string;quantity:string};
export function RouteSupplyRequest({missionId,warehouseId,targets,names,onSent}:{missionId:string;warehouseId:string;targets:Target[];names:Record<string,string>;onSent:()=>void}) {
  const [open,setOpen]=useState(false);
  const [lines,setLines]=useState<Line[]>([]);
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const keys=useRef(new Map<string,string>());
  const signature=targets.map(t=>t.request_id).sort().join(',');
  useEffect(()=>{
    if(!open)return;
    let live=true;setLoading(true);setError('');
    void Promise.all(targets.map(async t=>{
      const suggestion=await api<{lines:{item_id:string;item_name:string;unit_name:string;quantity:string}[]}>('logistics',`/supply-requests/suggestion?mission_id=${missionId}&request_id=${t.request_id}`);
      return suggestion.lines.map(l=>({...l,request_id:t.request_id}));
    })).then(groups=>{if(live)setLines(current=>groups.flat().map(line=>current.find(old=>old.request_id===line.request_id && old.item_id===line.item_id) ?? {...line,quantity:String(Number(line.quantity))}));}).catch(c=>{if(live)setError(c instanceof Error?c.message:'Chưa tải được đề xuất hàng.');}).finally(()=>{if(live)setLoading(false);});
    return ()=>{live=false;};
  },[open,missionId,signature]);
  async function send(){
    if(busy)return;setBusy(true);setError('');
    try{
      if(targets.some(target=>!lines.some(l=>l.request_id===target.request_id && Number(l.quantity)>0)))
        throw new Error('Mỗi SOS cần ít nhất một vật phẩm có số lượng lớn hơn 0.');
      if (lines.some(line => Number(line.quantity) > 1000)) throw new Error('Mỗi vật phẩm cho một SOS chỉ được yêu cầu tối đa 1.000 đơn vị.');
      const body={mission_id:missionId,warehouse_id:warehouseId,lines:lines.filter(l=>Number(l.quantity)>0).map(({request_id,item_id,quantity})=>({request_id,item_id,quantity}))};
      const hash=JSON.stringify(body);if(!keys.current.has(hash))keys.current.set(hash,newCommandKey());
      const result=await api<{status:string}>('logistics','/supply-requests',{method:'POST',body,idempotencyKey:keys.current.get(hash)!});
      // Only an ambiguous failure may retry this command. A new slip can have identical lines.
      keys.current.clear();
      if(result.status==='CANCELLED')throw new Error('Phiếu trước đã hủy. Vui lòng gửi lại để tạo phiếu mới.');
      setOpen(false);onSent();
    }catch(c){setError(c instanceof Error?c.message:'Chưa gửi được yêu cầu hàng.');}
    finally{setBusy(false);}
  }
  return <section className="route-supply-request">
    {!open && targets.length>0 && <button type="button" className="button primary" onClick={()=>setOpen(true)}>Yêu cầu hàng cho cả nhiệm vụ</button>}
    {open && <>
      <h4>Hàng cần mang theo cho tuyến nhiệm vụ</h4>
      <p className="muted">Kiểm tra từng SOS trước khi gửi. Khi đội trưởng gửi phiếu, số lượng đã nhập là nhu cầu còn cần của từng vật phẩm. Chỉ gửi vật phẩm có số lượng lớn hơn 0, tối đa 1.000 đơn vị mỗi vật phẩm cho một SOS. Kho giữ phần hàng hiện có và ghi nhận phần còn thiếu.</p>
      {loading ? <p role="status">Đang tổng hợp nhu cầu…</p> : <DetailRecordTable recordKey={missionId+'-supply-draft'} compact={[1, 2]} columns={['SOS','Vật phẩm','Số lượng','Đơn vị']} noun="vật phẩm" empty="Chưa có đề xuất hàng. Hãy tải lại sau ít phút." rows={lines.map((l,i)=>({id:l.request_id+':'+l.item_id,cells:[names[l.request_id] || 'SOS',<span>{l.item_name}<small className="route-supply-request__sos">{names[l.request_id] || 'SOS'} · {l.unit_name}</small></span>,<input type="number" min="0" max="1000" step="any" aria-label={`Số lượng ${l.item_name} cho SOS ${names[l.request_id] || ''}`} value={l.quantity} disabled={busy} onChange={e=>setLines(current=>current.map((v,j)=>j===i?{...v,quantity:e.target.value}:v))}/>,l.unit_name]}))}/>}
      {!busy && !loading && (lines.length === 0 || lines.some(l=>!Number.isFinite(Number(l.quantity)) || Number(l.quantity)<0 || Number(l.quantity)>1000)) && <p className="field-error" role="status">{lines.length === 0 ? 'Chưa có vật phẩm để gửi.' : 'Số lượng phải từ 0 đến 1.000 cho mỗi vật phẩm.'}</p>}
      {error && <p className="notice error" role="alert">{error}</p>}
      <div className="mission-planner__summary-actions"><button type="button" className="button primary" disabled={busy || loading || !lines.length || lines.some(l=>!Number.isFinite(Number(l.quantity)) || Number(l.quantity)<0 || Number(l.quantity)>1000)} onClick={()=>void send()}>{busy?'Đang gửi yêu cầu…':'Gửi yêu cầu hàng cho cả tuyến'}</button><button type="button" className="button secondary" disabled={busy} onClick={()=>setOpen(false)}>Để sau</button></div>
    </>}
  </section>;
}
