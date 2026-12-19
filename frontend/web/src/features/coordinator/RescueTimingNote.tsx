export type RescueTiming = {
  id?: string;
  priority?: string;
  reporter_declared_danger?: boolean;
  arrival_ms?: number;
  rescue_window?: { due_ms: number } | null;
};

const clock = (ms: number) => new Date(ms).toLocaleTimeString('vi-VN', {hour:'2-digit', minute:'2-digit'});

export function RescueTimingNote({ stop, previewAt }: { stop: RescueTiming | undefined; previewAt?: string }) {
  if (!stop?.rescue_window || !stop.arrival_ms) return null;
  const due = stop.rescue_window.due_ms;
  const travel = previewAt ? Math.max(0, stop.arrival_ms - Date.parse(previewAt)) : null;
  const late = Math.ceil(((travel === null ? stop.arrival_ms : Date.now() + travel) - due) / 60000);
  return <div className="mission-stop-contact">
    {stop.reporter_declared_danger && <strong>Đã báo nguy hiểm</strong>}
    <span>{travel === null ? 'Dự kiến đến ' + clock(stop.arrival_ms)
      : 'Đến sau khoảng ' + Math.ceil(travel / 60000) + ' phút từ lúc xuất phát'}</span>
    {stop.priority === 'P1' ? <strong>Đi ngay</strong> : <>
      <span>{previewAt ? 'Mốc trong nháp' : 'Mốc tiếp cận'} {clock(due)}</span>
      {late > 0 && <strong role="alert">Dự kiến trễ {late} phút</strong>}
    </>}
  </div>;
}
