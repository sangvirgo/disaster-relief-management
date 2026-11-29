import { useApproximateAddress } from '../../maps/useApproximateAddress';

export function MissionQuickActions({ coordinates, directionsUrl, reporterPhone, beneficiaryPhone }: {
  coordinates?: [number, number]; directionsUrl: string | null | undefined;
  reporterPhone?: string | null; beneficiaryPhone?: string | null;
}) {
  const address = useApproximateAddress(coordinates);
  return <section className="mission-quick-actions" aria-label="Điểm đến và liên hệ khẩn">
    <div className="mission-quick-actions__destination"><span aria-hidden="true">⌖</span><div><small>Điểm đến</small><strong>{address || (coordinates ? 'Vị trí hiện trường đã ghi nhận' : 'Chưa có vị trí hiện trường')}</strong></div></div>
    <div className="mission-quick-actions__buttons">
      {directionsUrl && <a className="button mission-quick-actions__directions" href={directionsUrl} target="_blank" rel="noopener noreferrer" aria-label="Chỉ đường đến hiện trường, mở Google Maps">↗ Chỉ đường</a>}
      {reporterPhone && <a className="button mission-quick-actions__call" href={`tel:${reporterPhone}`} aria-label={`Gọi người báo ${reporterPhone}`}><span>Gọi người báo</span><small>{reporterPhone}</small></a>}
      {beneficiaryPhone && beneficiaryPhone !== reporterPhone && <a className="button mission-quick-actions__call" href={`tel:${beneficiaryPhone}`} aria-label={`Gọi người cần hỗ trợ ${beneficiaryPhone}`}><span>Gọi người cần hỗ trợ</span><small>{beneficiaryPhone}</small></a>}
    </div>
  </section>;
}
