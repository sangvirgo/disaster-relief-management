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
  const [message,setMessage]=useState('');
  const keys=useRef(new Map<string,string>());
  const signature=targets.map(t=>t.request_id).sort().join(',');
  useEffect(()=>{
    if(!open)return;
    let live=true;setLoading(true);setError('');
    void Promise.all(targets.map(async t=>{
      const suggestion=await api<{lines:{item_id:string;item_name:string;unit_name:string;quantity:string}[]}>('logistics',`/supply-requests/suggestion?mission_id=${missionId}&request_id=${t.request_id}`);
      return suggestion.lines.map(l=>({...l,request_id:t.request_id}));
    })).then(groups=>{if(live)setLines(current=>groups.flat().map(line=>current.find(old=>old.request_id===line.request_id && old.item_id===line.item_id) ?? line));}).catch(c=>{if(live)setError(c instanceof Error?c.message:'Chưa tải được đề xuất hàng.');}).finally(()=>{if(live)setLoading(false);});
    return ()=>{live=false;};
  },[open,missionId,signature]);
  async function send(){
    if(busy)return;setBusy(true);setError('');setMessage('');
    let sent=0;
    try{
      if(targets.some(target=>!lines.some(l=>l.request_id===target.request_id && Number(l.quantity)>0)))
        throw new Error('Mỗi SOS cần ít nhất một vật phẩm có số lượng lớn hơn 0.');
      for(const target of targets){
        const wanted=lines.filter(l=>l.request_id===target.request_id && Number(l.quantity)>0).map(({item_id,quantity})=>({item_id,quantity}));
        if(!wanted.length)throw new Error(`Cần ít nhất một vật phẩm cho SOS ${names[target.request_id] || ''}.`);
        const body={mission_id:missionId,request_id:target.request_id,warehouse_id:warehouseId,lines:wanted};
        const hash=JSON.stringify(body);if(!keys.current.has(hash))keys.current.set(hash,newCommandKey());
        await api('logistics','/supply-requests',{method:'POST',body,idempotencyKey:keys.current.get(hash)!});sent++;
      }
      setMessage(`Đã gửi yêu cầu hàng cho ${sent} SOS. Mã nhận hàng hiển thị trong bảng bên dưới.`);setOpen(false);onSent();
    }catch(c){setError(c instanceof Error?c.message:'Chưa gửi được yêu cầu hàng.');if(sent)onSent();}
    finally{setBusy(false);}
  }
  return <section className="route-supply-request">
    {!open && targets.length>0 && <button type="button" className="button primary" onClick={()=>setOpen(true)}>Yêu cầu hàng cho {targets.length} SOS</button>}
    {message && <p className="notice" role="status">{message}</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {open && <>
      <h4>Hàng cần mang theo cho tuyến nhiệm vụ</h4>
      <p className="muted">Số lượng được đề xuất theo nhu cầu từng SOS còn trong tuyến. Bạn có thể chỉnh trước khi gửi; kho sẽ giữ phần hàng hiện có và ghi nhận phần còn thiếu.</p>
      {loading ? <p role="status">Đang tổng hợp nhu cầu…</p> : <DetailRecordTable recordKey={missionId+'-supply-draft'} columns={['SOS','Vật phẩm','Số lượng','Đơn vị']} noun="vật phẩm" empty="Chưa có đề xuất hàng. Hãy tải lại sau ít phút." rows={lines.map((l,i)=>({id:l.request_id+':'+l.item_id,cells:[names[l.request_id] || 'SOS',l.item_name,<input type="number" min="0" step="any" aria-label={`Số lượng ${l.item_name} cho SOS ${names[l.request_id] || ''}`} value={l.quantity} disabled={busy} onChange={e=>setLines(current=>current.map((v,j)=>j===i?{...v,quantity:e.target.value}:v))}/>,l.unit_name]}))}/>}
      <div className="mission-planner__summary-actions"><button type="button" className="button primary" disabled={busy || loading || !lines.length || lines.some(l=>!Number.isFinite(Number(l.quantity)) || Number(l.quantity)<0)} onClick={()=>void send()}>{busy?'Đang gửi yêu cầu…':'Gửi yêu cầu hàng cho cả tuyến'}</button><button type="button" className="button secondary" disabled={busy} onClick={()=>setOpen(false)}>Để sau</button></div>
    </>}
  </section>;
}
