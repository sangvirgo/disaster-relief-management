import { ResponsiveTable } from '../../components/ui/ResponsiveTable';
import { Dropdown } from '../../components/ui/Dropdown';
import { useEffect, useState } from 'react';
import { api, newCommandKey } from '../../api/client';
import { useUrlView } from '../../app/useUrlView';
import { isSubCoordinator, type Me } from '../../auth/session';
import { StatusBadge } from '../../components/StatusBadge';
import { Pager } from '../../components/ui/Pager';
import { ListFilters } from '../../components/ui/ListFilters';
import { Coordinator } from './Coordinator';
import { Campaigns } from './Campaigns';
import { CommonQueueSuggestions } from './CommonQueueSuggestions';
import { ScopedCampaignMap } from './ScopedCampaignMap';
import { CampaignHotspots } from './CampaignHotspots';
import { SubCoordination } from './SubCoordination';
import { CampaignHistoryTab, type EngagementItem } from './CampaignHistory';
import './campaign-coordination.css';

type TriageCampaign = {
  id: string; name: string; urgency: {
    highest_priority: string | null; highest_priority_unhandled_count: number;
    unhandled_priority_counts: Record<string, number>; overdue_count: number;
    longest_wait_seconds: number; active_coordinator_count: number; reason_codes: string[];
  }; urgency_reasons_vi: string[];
};
type Engagement = EngagementItem;
type OverviewCampaign = {
  id: string; name: string; status: string; center: { lat: number; lng: number } | null; radius_m: number | null;
  active_coordinators: Array<{ user_id: string; display_name: string | null; started_at: string; last_active_at: string }>;
  request_counts: Record<string, number>; active_claim_count: number; overdue_count: number; has_active_coordinator: boolean;
};
type Overview = { items: OverviewCampaign[]; common_queue?: { unmatched: number; conflict: number } };
const OVERVIEW_PAGE_SIZE = 10;
const MAX_ACTIVE_ENGAGEMENTS = 3;
const campaignTabs = ['campaigns', 'routing', 'sos', 'workspace', 'history', 'choose', 'my-history'] as const;
/** One SOS map: `density` in the URL turns the SOS density layer on over the campaign areas. */
export const mapLayers = ['areas', 'density'] as const;

export function CampaignCoordination({ user, initialRequestId = '' }: { user: Me; initialRequestId?: string }) {
  // A sub-coordinator chooses campaigns itself and only works their SOS: it gets its own, narrower workspace.
  if (isSubCoordinator(user)) return <SubCoordination user={user} initialRequestId={initialRequestId} />;
  return <PrimaryCampaignCoordination user={user} initialRequestId={initialRequestId} />;
}

function PrimaryCampaignCoordination({ user, initialRequestId = '' }: { user: Me; initialRequestId?: string }) {
  // Start on the SOS map (user request 2026-11-28); a link that opens one SOS still lands on its queue.
  const opensSos = Boolean(initialRequestId) || Boolean(new URL(window.location.href).searchParams.get('sos_id'));
  const [tab, setTab] = useUrlView('campaign_tab', campaignTabs, opensSos ? 'sos' : 'routing');
  const [mapLayer, setMapLayer] = useUrlView('map_layer', mapLayers, 'areas');
  const [triage, setTriage] = useState<TriageCampaign[]>([]);
  const [overview, setOverview] = useState<OverviewCampaign[]>([]);
  const [commonQueue, setCommonQueue] = useState({ unmatched: 0, conflict: 0 });
  const [engagements, setEngagements] = useState<Engagement[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [historyId, setHistoryId] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [queueRevision, setQueueRevision] = useState(0);
  const [managementOpen, setManagementOpen] = useState(false);
  const [createCampaignRequest, setCreateCampaignRequest] = useState(0);
  const [overviewPage, setOverviewPage] = useState(0);
  const [overviewSearch, setOverviewSearch] = useState('');
  const [overviewStatus, setOverviewStatus] = useState('');
  const selectedEngagement = engagements.find((item) => item.campaign_id === selectedId) ?? engagements[0];
  const overviewCampaigns = overview;
  const activeCampaignCount = overviewCampaigns.filter((item) => item.status === 'ACTIVE').length;
  const openRequestCount = overviewCampaigns.reduce((total, campaign) => total + Object.entries(campaign.request_counts ?? {})
    .filter(([status]) => !['RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(status))
    .reduce((count, [, value]) => count + value, 0), 0);
  const unassignedRequestCount = commonQueue.unmatched + commonQueue.conflict;
  const overviewTerm = overviewSearch.trim().toLowerCase();
  const filteredCampaigns = overviewCampaigns.filter((campaign) => (!overviewStatus || campaign.status === overviewStatus)
    && (!overviewTerm || campaign.name.toLowerCase().includes(overviewTerm)));
  const overviewPageCount = Math.max(1, Math.ceil(filteredCampaigns.length / OVERVIEW_PAGE_SIZE));
  const currentOverviewPage = Math.min(overviewPage, overviewPageCount - 1);
  const visibleCampaigns = filteredCampaigns.slice(currentOverviewPage * OVERVIEW_PAGE_SIZE, (currentOverviewPage + 1) * OVERVIEW_PAGE_SIZE);

  useEffect(() => {
    setOverviewPage((page) => Math.min(page, Math.max(0, Math.ceil(filteredCampaigns.length / OVERVIEW_PAGE_SIZE) - 1)));
  }, [filteredCampaigns.length]);

  useEffect(() => {
    let live = true;
    setLoading(true); setError('');
    // A coordinator controls campaigns and can also engage and work them.
    const load = Promise.all([
      api<Overview>('response', '/campaigns/overview'),
      api<{ items: Engagement[] }>('response', '/me/engagements'),
      api<{ items: TriageCampaign[] }>('response', '/campaigns/triage'),
    ]).then(([overviewValue, mine, ranked]) => {
      if (!live) return;
      setOverview(overviewValue.items); setCommonQueue(overviewValue.common_queue ?? { unmatched: 0, conflict: 0 });
      setEngagements(mine.items); setTriage(ranked.items);
      setSelectedId((current) => mine.items.some((item) => item.campaign_id === current) ? current : mine.items[0]?.campaign_id ?? '');
    });
    void load.catch((cause: unknown) => { if (live) setError(cause instanceof Error ? cause.message : 'Không thể tải dữ liệu điều phối.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [refresh]);

  async function engage(campaignId: string) {
    setLoading(true); setError('');
    try {
      await api('response', `/campaigns/${campaignId}/engage`, { method: 'POST', idempotencyKey: newCommandKey() });
      setSelectedId(campaignId); setTab('workspace'); setRefresh((value) => value + 1);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không thể bắt đầu điều phối chiến dịch.'); }
    finally { setLoading(false); }
  }
  async function disengage(campaignId: string) {
    setLoading(true); setError('');
    try {
      await api('response', `/campaigns/${campaignId}/disengage`, { method: 'POST', idempotencyKey: newCommandKey() });
      const remaining = engagements.filter((item) => item.campaign_id !== campaignId);
      setEngagements(remaining); setSelectedId(remaining[0]?.campaign_id ?? '');
      setTab(remaining.length ? 'workspace' : 'choose'); setRefresh((value) => value + 1);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Không thể dừng điều phối chiến dịch.'); }
    finally { setLoading(false); }
  }
  function showHistory(campaignId: string) {
    if (!campaignId) return;
    setHistoryId(campaignId); setError(''); setTab('history');
  }

  // A coordinator with only campaign-scoped grants works their assigned campaigns and never handles unassigned/conflict SOS.
  const isScopedCoordinator = !user.grants.some((grant) => grant.scope_type === 'SYSTEM' && (grant.role_code === 'COORDINATOR' || grant.role_code === 'ADMIN'))
    && user.grants.some((grant) => grant.role_code === 'COORDINATOR' && grant.scope_type === 'CAMPAIGN');
  const scopedCampaignIds = [...new Set([
    ...user.grants.filter((grant) => grant.role_code === 'COORDINATOR' && grant.scope_type === 'CAMPAIGN' && grant.campaign_id).map((grant) => grant.campaign_id!),
    ...engagements.map((item) => item.campaign_id),
  ])];
  const tabs = [['routing', isScopedCoordinator ? 'Bản đồ chiến dịch' : 'Bản đồ SOS'], ['sos', 'Xử lý SOS'], ['campaigns', 'Danh sách chiến dịch'], ['workspace', 'Đang phụ trách'], ['history', 'Lịch sử']];
  const activeTab = (id: string) => tab === id || (id === 'workspace' && tab === 'choose') || (id === 'history' && tab === 'my-history');
  return <section className="campaign-coordination">
    <div className="tabs" role="tablist" aria-label="Điều phối chiến dịch">
      {tabs.map(([id, title]) => <button key={id} type="button" role="tab" aria-selected={activeTab(id)} className={activeTab(id) ? 'active' : ''}
        onClick={() => setTab(id as typeof campaignTabs[number])}>{title}</button>)}
    </div>
    {error && <p role="alert" className="notice error">{error}</p>}
    {loading && <p role="status">Đang cập nhật dữ liệu điều phối…</p>}
    {tab === 'campaigns' && <>
      <div className="campaign-overview">
        <div className="campaign-overview__metrics" aria-label="Tóm tắt chiến dịch">
          <article className="campaign-overview__metric">
            <span className="campaign-overview__metric-label">Chiến dịch hoạt động</span>
            <strong>{loading && overviewCampaigns.length === 0 ? '—' : activeCampaignCount}</strong>
            <span className="campaign-overview__metric-note">đang tiếp nhận và điều phối</span>
          </article>
          <article className="campaign-overview__metric campaign-overview__metric--blue">
            <span className="campaign-overview__metric-label">SOS mở đã gắn chiến dịch</span>
            <strong>{loading && overviewCampaigns.length === 0 ? '—' : openRequestCount}</strong>
            <span className="campaign-overview__metric-note">trên các chiến dịch trong phạm vi được cấp quyền</span>
          </article>
          {!isScopedCoordinator && <button type="button" className="campaign-overview__metric campaign-overview__metric--attention"
            aria-label={`Mở tab Bản đồ SOS, ${unassignedRequestCount} SOS cần phân vùng`} onClick={() => { setMapLayer('areas'); setTab('routing'); }}>
            <span className="campaign-overview__metric-label">SOS cần phân vùng</span>
            <strong>{loading && overviewCampaigns.length === 0 ? '—' : unassignedRequestCount}</strong>
            <span className="campaign-overview__metric-note">
              {loading && overviewCampaigns.length === 0 ? 'Đang tải dữ liệu…' : `${commonQueue.unmatched} ngoài vùng · ${commonQueue.conflict} trùng vùng`}
              <span className="campaign-overview__metric-link">Mở tab Bản đồ SOS <span aria-hidden="true">→</span></span>
            </span>
          </button>}
        </div>

        <section className="campaign-overview__list" aria-labelledby="campaign-overview-title">
          <header className="campaign-overview__header">
            <div>
              <span className="eyebrow">Tổng quan vận hành</span>
              <h2 id="campaign-overview-title">Chiến dịch đang theo dõi</h2>
            </div>
          </header>
          <ListFilters search={overviewSearch} onSearch={(value) => { setOverviewSearch(value); setOverviewPage(0); }}
            searchLabel="Tìm chiến dịch theo tên" searchPlaceholder="Tên chiến dịch"
            status={overviewStatus} onStatus={(value) => { setOverviewStatus(value); setOverviewPage(0); }}
            statusLabel="Trạng thái chiến dịch" statuses={[['DRAFT', 'Bản nháp'], ['ACTIVE', 'Đang hoạt động'], ['PAUSED', 'Tạm dừng'], ['CLOSED', 'Đã đóng']]}
            loading={loading} summary={<><strong>{filteredCampaigns.length}</strong> chiến dịch</>}
            onClear={() => setOverviewPage(0)}
            actions={<>
              <button type="button" className="button secondary refresh-action" disabled={loading} onClick={() => setRefresh((value) => value + 1)}>Làm mới</button>
              {!isScopedCoordinator && <button type="button" className="button secondary" aria-expanded={managementOpen} aria-controls="campaign-management-panel"
                onClick={() => setManagementOpen((value) => !value)}>{managementOpen ? 'Ẩn quản lý' : 'Quản lý chiến dịch'}</button>}
              {!isScopedCoordinator && <button type="button" className="button primary" onClick={() => { setManagementOpen(true); setCreateCampaignRequest(value => value + 1); }}>Tạo chiến dịch</button>}
            </>} />

          {filteredCampaigns.length > 0 ? <div className="campaign-overview__table-scroll" role="region" aria-label="Tình hình các chiến dịch" tabIndex={0}>
            <ResponsiveTable compact={[0, 2, 3]} className="campaign-overview__table">
              <thead><tr><th scope="col">Chiến dịch</th><th scope="col">SOS mở</th><th scope="col">Cần lưu ý</th><th scope="col">Thao tác</th></tr></thead>
              <tbody>{visibleCampaigns.map((campaign) => {
                const open = Object.entries(campaign.request_counts ?? {}).filter(([status]) => !['RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(status))
                  .reduce((sum, [, count]) => sum + count, 0);
                const engaged = engagements.some((item) => item.campaign_id === campaign.id);
                const engagementLimitReached = engagements.length >= MAX_ACTIVE_ENGAGEMENTS;
                return <tr key={campaign.id}>
                  <th scope="row" data-label="Chiến dịch">
                    <span className="campaign-overview__campaign-name">{campaign.name}<StatusBadge status={campaign.status} /></span>
                    <small>{campaign.active_coordinators.length} điều phối viên đang tham gia</small>
                  </th>
                  <td data-label="SOS mở"><strong>{open}</strong></td>
                  <td data-label="Cần lưu ý">
                    {!campaign.has_active_coordinator ? <span className="campaign-overview__attention">Chưa có điều phối viên</span>
                      : campaign.overdue_count > 0 ? <span className="campaign-overview__attention">{campaign.overdue_count} SOS quá hạn</span>
                        : <span className="campaign-overview__quiet">Đang theo dõi</span>}
                  </td>
                  <td data-label="Thao tác"><div className="campaign-overview__row-actions">
                    {engaged ? <button className="button secondary" type="button" onClick={() => { setSelectedId(campaign.id); setTab('workspace'); }}>Mở điều phối</button>
                      : campaign.status === 'ACTIVE' && <button className="button campaign-overview__engage" type="button" disabled={loading || engagementLimitReached}
                        title={engagementLimitReached ? 'Bạn đang điều phối tối đa 3 chiến dịch. Hãy dừng một chiến dịch trước.' : undefined}
                        onClick={() => void engage(campaign.id)}>Nhận điều phối</button>}
                    <button className="button secondary campaign-overview__history" type="button" onClick={() => showHistory(campaign.id)}>Lịch sử</button>
                  </div></td>
                </tr>;
              })}</tbody>
            </ResponsiveTable>
          </div> : !loading && <p className="empty campaign-overview__empty">{overviewCampaigns.length ? 'Không có chiến dịch phù hợp với bộ lọc.' : 'Chưa có chiến dịch trong phạm vi được cấp quyền.'}</p>}

          <Pager page={currentOverviewPage} hasNext={currentOverviewPage < overviewPageCount - 1} loading={loading}
            onPrev={() => setOverviewPage((page) => Math.max(0, page - 1))}
            onNext={() => setOverviewPage((page) => Math.min(overviewPageCount - 1, page + 1))}
            count={visibleCampaigns.length} noun="chiến dịch" />

          {!isScopedCoordinator && <div id="campaign-management-panel" className="campaign-overview__expanded" hidden={!managementOpen}>
            {managementOpen && <Campaigns canManage canSetup createRequest={createCampaignRequest} />}
          </div>}
        </section>
      </div>
    </>}
    {tab === 'routing' && isScopedCoordinator && <ScopedCampaignMap campaigns={overviewCampaigns} campaignIds={scopedCampaignIds} />}
    {tab === 'routing' && !isScopedCoordinator && <CommonQueueSuggestions density={mapLayer === 'density'} onDensityChange={(on) => setMapLayer(on ? 'density' : 'areas')}
      onChanged={() => { setQueueRevision((value) => value + 1); setRefresh((value) => value + 1); }}
      loads={overviewCampaigns.map((campaign) => ({ id: campaign.id, overdue: campaign.overdue_count, coordinators: campaign.active_coordinators.length,
        open: Object.entries(campaign.request_counts ?? {}).filter(([status]) => !['RESOLVED', 'CLOSED', 'CANCELLED', 'REJECTED', 'DUPLICATE'].includes(status)).reduce((sum, [, count]) => sum + count, 0) }))} />}
    {tab === 'sos' && <Coordinator key={`sos-${queueRevision}-${initialRequestId}`} page="queue" currentUserId={user.id} user={user} canSeeUnassigned={!isScopedCoordinator} initialRequestId={initialRequestId} />}
    {(tab === 'history' || tab === 'my-history') && <CampaignHistoryTab key={tab} initialMode={tab === 'my-history' ? 'mine' : 'campaign'}
      campaigns={overviewCampaigns} campaignId={historyId} preferredIds={engagements.map((item) => item.campaign_id)} onCampaignChange={setHistoryId} />}
    {tab === 'choose' && <CampaignHotspots triage={triage} overview={overviewCampaigns} engagedIds={engagements.map((item) => item.campaign_id)}
      loading={loading} onEngage={(id) => void engage(id)} onOpen={(id) => { setSelectedId(id); setTab('workspace'); }}
      onRefresh={() => setRefresh((value) => value + 1)} />}
    {tab === 'workspace' && <>
      {engagements.length > 0 ? <div className="card campaign-engagement-toolbar">
        <label className="campaign-engagement-toolbar__select">Chiến dịch đang điều phối <Dropdown value={selectedEngagement?.campaign_id ?? ''} onChange={(event) => setSelectedId(event.target.value)}>
          {engagements.map((item) => <option key={item.id} value={item.campaign_id}>{item.campaign_name ?? item.campaign_id}</option>)}
        </Dropdown></label>
        <div className="campaign-engagement-toolbar__actions">
          <button className="button secondary" type="button" onClick={() => setTab('choose')}>Chọn thêm chiến dịch gấp</button>
          {selectedEngagement && <button className="button secondary" type="button" disabled={loading} onClick={() => void disengage(selectedEngagement.campaign_id)}>Dừng điều phối</button>}
        </div>
      </div> : <div className="empty">
        <p>Bạn chưa phụ trách chiến dịch nào. Hãy chọn một chiến dịch để bắt đầu theo dõi và xử lý SOS.</p>
        <button className="button primary" type="button" onClick={() => setTab('choose')}>Chọn chiến dịch</button>
      </div>}
      {selectedEngagement && <Coordinator key={selectedEngagement.campaign_id} page="queue" currentUserId={user.id} user={user} campaignId={selectedEngagement.campaign_id} />}
    </>}
  </section>;
}
