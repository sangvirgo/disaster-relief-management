import {RoutedMissionPanel} from '../features/coordinator/RoutedMissionPanel';
import {DetailSurface} from '../components/DetailSurface';
import { useEffect, useState } from 'react';
import { api } from '../api/client';
import { isSessionRouteDraft } from './routeDraftSession';
import { toast } from '../components/toast';
import { isSubCoordinator, roles, type Me } from '../auth/session';
import { PreparedMissionDialog } from '../features/coordinator/MissionPlanner';

export function MissionReadyListener({ user }: { user: Me | null }) {
  const [routeId,setRouteId]=useState(()=>new URL(location.href).searchParams.get('mission_route') || '');
  const [draftId, setDraftId] = useState(
    () => new URL(location.href).searchParams.get('mission_draft') || ''
  );
  useEffect(() => {
    const update = () => {setDraftId(new URL(location.href).searchParams.get('mission_draft') || '');setRouteId(new URL(location.href).searchParams.get('mission_route') || '');};
    window.addEventListener('popstate', update);
    return () => window.removeEventListener('popstate', update);
  }, []);
  useEffect(() => {
    if (!user || !roles(user).has('COORDINATOR')) return;
    let live = true;
    const shown = new Set<string>();
    const load = async () => {
      if (document.hidden) return;
      const response = await api<{
        items: { id: string; notice_type: string; payload: Record<string, string> }[];
      }>('response', '/notices?unread=true&limit=20');
      if (!live) return;
      for (const notice of response.items) {
        if (
          !['MISSION_ROUTE_READY', 'MISSION_ROUTE_FAILED'].includes(notice.notice_type) ||
          shown.has(notice.id) || !isSessionRouteDraft(notice.payload.draft_id)
        )
          continue;
        const key = `c48:route-notice:${user.id}:${notice.id}`;
        try {
          if (sessionStorage.getItem(key)) continue;
          sessionStorage.setItem(key, '1');
        } catch {
          /* Memory de-duplication still applies. */
        }
        shown.add(notice.id);
        const url = new URL(location.href);
        url.search = '';
        url.searchParams.set('workspace', 'coordinator');
        url.searchParams.set('page', 'campaigns');
        url.searchParams.set('campaign_tab', isSubCoordinator(user) ? 'workspace' : 'sos');
        if (notice.payload.campaign_id)
          url.searchParams.set('engagement_id', notice.payload.campaign_id);
        url.searchParams.set('sos_id', notice.payload.request_id);
        url.searchParams.set('sos_tab', 'dispatch');
        const missionId = notice.payload.mission_id;
        url.searchParams.set(missionId ? 'mission_route' : 'mission_draft', missionId || notice.payload.draft_id);
        if (missionId && !document.querySelector('.prepared-mission-dialog, .routed-mission-dialog')) {
          window.dispatchEvent(new Event('c48:mission-offered'));
        }
        toast.info(notice.payload.message || 'Có cập nhật tuyến nhiệm vụ.', {
          duration: 8000,
          action: {
            label:
              missionId ? 'Xem nhiệm vụ' : notice.notice_type === 'MISSION_ROUTE_READY'
                ? 'Mở để giao nhiệm vụ'
                : 'Mở để kiểm tra',
            href: url.toString(),
          },
        });
      }
    };
    void load().catch(() => undefined);
    const timer = setInterval(() => {
      void load().catch(() => undefined);
    }, 6000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [user?.id]);
  function close() {
    const url = new URL(location.href);
    url.searchParams.delete('mission_draft');
    history.replaceState(null, '', url);
    setDraftId('');
  }
  return <> {user && draftId ? (
    <PreparedMissionDialog
      id={draftId}
      onClose={close}
      onOffered={() => {
        close();
        window.dispatchEvent(new Event('c48:mission-offered'));
      }}
    />
  ) : null}
  {user && routeId && <DetailSurface modal open scrollBody heading="Tuyến và tiến độ nhiệm vụ" className="routed-mission-dialog" onClose={()=>{const url=new URL(location.href);url.searchParams.delete('mission_route');history.replaceState(null,'',url);setRouteId('');window.dispatchEvent(new Event('c48:mission-offered'));}}><RoutedMissionPanel key={routeId} missionId={routeId} onChange={()=>window.dispatchEvent(new Event('c48:mission-offered'))} /></DetailSurface>}
  </>;
}
