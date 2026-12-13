import { routeProgress } from './routedMissionState';

export function MissionProgress({stops}:{stops:{kind:string;status:string;id?:string;tracking_code?:string;priority?:string}[]}) {
  const p=routeProgress(stops);
  const states=[
    {key:'completed',label:'Hoàn thành',count:p.completed},
    {key:'failed',label:'Không hoàn thành',count:p.failed},
    {key:'cancelled',label:'Đã hủy',count:p.cancelled},
    {key:'remaining',label:'Còn lại',count:p.remaining},
  ];
  return <section className="mission-progress" aria-label="Tiến độ tuyến xử lý">
    <div className="mission-progress__heading"><strong>Tiến độ tuyến xử lý</strong><span><b>{p.completed}</b>/{p.total} SOS hoàn thành</span></div>
    <div className="mission-progress__track" role="img" aria-label={states.map(s=>`${s.count} ${s.label.toLowerCase()}`).join(', ')}>
      {states.filter(s=>s.count>0).map(s=><span key={s.key} className={`mission-progress__segment mission-progress__segment--${s.key}`} style={{width:`${s.count/Math.max(1,p.total)*100}%`}} />)}
    </div>
    <div className="mission-progress__legend">{states.map(s=><span key={s.key} className={`mission-progress__stat mission-progress__stat--${s.key}`}><i aria-hidden="true"/><b>{s.count}</b> {s.label}</span>)}</div>
  </section>;
}
