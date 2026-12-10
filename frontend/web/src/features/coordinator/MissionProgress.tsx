import { routeProgress } from './routedMissionState';

export function MissionProgress({stops}:{stops:{kind:string;status:string;id?:string;tracking_code?:string;priority?:string}[]}) {
  const p=routeProgress(stops);
  const states=[
    {key:'completed',label:'Hoàn thành',count:p.completed},
    {key:'failed',label:'Không hoàn thành',count:p.failed},
    {key:'cancelled',label:'Đã hủy',count:p.cancelled},
    {key:'remaining',label:'Còn lại',count:p.remaining},
  ];
  const points=stops.filter(s=>s.kind==='SOS' && s.tracking_code);
  const tone=(status:string)=>status==='COMPLETED'?'completed':status==='FAILED'?'failed':status==='CANCELLED'?'cancelled':['EN_ROUTE','ON_SCENE'].includes(status)?'active':'remaining';
  const stopLabel:Record<string,string>={completed:'Hoàn thành',failed:'Không hoàn thành',cancelled:'Đã hủy',active:'Đang thực hiện',remaining:'Chưa đến'};
  return <section className="mission-progress" aria-label="Tiến độ tuyến xử lý">
    <div className="mission-progress__heading"><strong>Tiến độ tuyến xử lý</strong><span><b>{p.completed}</b>/{p.total} SOS hoàn thành</span></div>
    <div className="mission-progress__track" role="img" aria-label={states.map(s=>`${s.count} ${s.label.toLowerCase()}`).join(', ')}>
      {states.filter(s=>s.count>0).map(s=><span key={s.key} className={`mission-progress__segment mission-progress__segment--${s.key}`} style={{width:`${s.count/Math.max(1,p.total)*100}%`}} />)}
    </div>
    <div className="mission-progress__legend">{states.map(s=><span key={s.key} className={`mission-progress__stat mission-progress__stat--${s.key}`}><i aria-hidden="true"/><b>{s.count}</b> {s.label}</span>)}</div>
    {points.length>0 && <ol className="mission-progress__stops" aria-label="Các SOS theo thứ tự tuyến">
      {points.map((s,index)=><li key={s.id ?? s.tracking_code} className={`mission-progress__stop mission-progress__stop--${tone(s.status)}`}>
        <span className="mission-progress__order" aria-hidden="true">{tone(s.status)==='completed'?'✓':tone(s.status)==='failed'?'!':index+1}</span>
        <span><strong>{s.tracking_code}</strong><small>{stopLabel[tone(s.status)]}{s.priority?` · ${s.priority}`:''}</small></span>
      </li>)}
    </ol>}
  </section>;
}
