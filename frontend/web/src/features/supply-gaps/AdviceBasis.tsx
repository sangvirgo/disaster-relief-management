import { LIST_PAGE_SIZE, useCursorNav } from '../../api/useCursorNav';
import { Badge } from '../../components/ui/Badge';
import { Pager } from '../../components/ui/Pager';
import { ResponsiveTable } from '../../components/ui/ResponsiveTable';

type Hazard = 'FLOOD' | 'STORM' | 'FLASH_FLOOD' | 'LANDSLIDE' | 'RIVERBANK';

export type AreaBasis = {
  hazards: Hazard[];
  flood_season: { label: string; active: boolean; soon: boolean };
  forecast: { rain_24h_mm: number; max_gust_kmh: number; alerts: string[] } | null;
};

const hazardLabels: Record<Hazard, string> = {
  FLOOD: 'Ngập lụt', STORM: 'Bão', FLASH_FLOOD: 'Lũ quét', LANDSLIDE: 'Sạt lở đất', RIVERBANK: 'Sạt lở bờ sông, bờ biển',
};
const hazardText = (hazards: Hazard[]) => hazards.map((hazard) => hazardLabels[hazard]).join(', ');
const number = (value: number) => value.toLocaleString('vi-VN');

function Season({ season }: { season: AreaBasis['flood_season'] }) {
  return <>
    <Badge tone={season.active ? 'warning' : 'neutral'}>{season.active ? 'Đang mùa lũ' : season.soon ? 'Sắp vào mùa lũ' : 'Ngoài mùa lũ'}</Badge>
    <small>{season.label}</small>
  </>;
}

/** Why a warehouse is or is not at risk right now. */
export function ItemBasis({ basis }: { basis: (AreaBasis & { area: string }) | null }) {
  if (!basis) return <span className="muted">Kho chưa có vị trí</span>;
  return <>
    <strong>Gần {basis.area}</strong>
    <small>Hay gặp: {hazardText(basis.hazards)}</small>
    <Season season={basis.flood_season} />
    <small>{basis.forecast
      ? `24 giờ tới: mưa ${number(basis.forecast.rain_24h_mm)} mm, gió giật ${number(basis.forecast.max_gust_kmh)} km/h`
      : 'Chưa lấy được dự báo thời tiết'}</small>
    {basis.forecast?.alerts.map((alert) => <small key={alert} className="supply-advice__alert">{alert}</small>)}
  </>;
}

/** Areas with a weather alert first, then those in flood season; north to south within each group. */
export function AdviceAreas({ areas }: { areas: (AreaBasis & { name: string })[] }) {
  const [cursor, setCursor, previous, page] = useCursorNav<string>('');
  const rank = (area: AreaBasis) => (area.forecast?.alerts.length ? 2 : 0) + (area.flood_season.active ? 1 : 0);
  const sorted = [...areas].sort((a, b) => rank(b) - rank(a));
  const start = Number(cursor || 0);
  const shown = sorted.slice(start, start + LIST_PAGE_SIZE);
  return <>
    <div className="operations-table-scroll">
      <ResponsiveTable compact={[0, 2, 5]} className="operations-record-table supply-advice-table" aria-label="Vùng hay chịu thiên tai và thời tiết">
        <thead><tr><th>Khu vực</th><th>Thiên tai hay gặp</th><th>Mùa lũ</th><th>Mưa 24 giờ</th><th>Gió giật</th><th>Cảnh báo</th></tr></thead>
        <tbody>{shown.map((area) => <tr key={area.name}>
          <th scope="row"><strong>{area.name}</strong></th>
          <td className="supply-advice__wrap">{hazardText(area.hazards)}</td>
          <td><Season season={area.flood_season} /></td>
          <td>{area.forecast ? `${number(area.forecast.rain_24h_mm)} mm` : '—'}</td>
          <td>{area.forecast ? `${number(area.forecast.max_gust_kmh)} km/h` : '—'}</td>
          <td className="supply-advice__advice">{!area.forecast ? 'Chưa có dữ liệu' : !area.forecast.alerts.length ? 'Không có'
            : area.forecast.alerts.map((alert) => <small key={alert} className="supply-advice__alert">{alert}</small>)}</td>
        </tr>)}</tbody>
      </ResponsiveTable>
    </div>
    <Pager page={page} count={shown.length} noun="khu vực" hasNext={start + LIST_PAGE_SIZE < sorted.length}
      onPrev={previous} onNext={() => setCursor(String(start + LIST_PAGE_SIZE))} />
    <p className="muted">Mùa lũ theo Quyết định 18/2021/QĐ-TTg (tên tỉnh trước sáp nhập). Danh sách khu vực và loại thiên tai là tài liệu tham khảo của hệ thống, không phải bản đồ phân vùng chính thức. Dự báo mô hình từ Open-Meteo.com (CC BY 4.0), không thay thế cảnh báo của cơ quan khí tượng thủy văn.</p>
  </>;
}
