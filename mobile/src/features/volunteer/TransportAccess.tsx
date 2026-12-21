import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { usePathname } from 'expo-router';
import { LogisticsApi } from '../../api/logisticsApi';
import { ResponseApi } from '../../api/responseApi';
import { useAuthStore } from '../../store/authStore';
import { canCarryTransfers } from './utils/transport';

type Access = { userId: string; team?: { id: string; name: string }; failed?: boolean };
const TransportContext = createContext<{
  team?: Access['team'];
  checking: boolean;
  failed: boolean;
  retry: () => void;
  count: number;
  refreshCount: () => void;
} | null>(null);

export function useTransportAccess() {
  return useContext(TransportContext)!;
}

async function carrierTeam(userId: string) {
  const [team] = (await ResponseApi.getMyTeams(userId, 1)).items;
  if (!team || team.status !== 'ACTIVE' || team.reporting_mode !== 'APP') return;
  let cursor: string | undefined;
  do {
    const page = await ResponseApi.getTeamMembers(team.id, 100, cursor);
    const member = page.items.find(row => row.user_id === userId);
    if (member) return canCarryTransfers(team, member.member_role === 'LEADER', true) ? team : undefined;
    cursor = page.more ? page.cursor : undefined;
  } while (cursor);
}

export function TransportProvider({ children }: React.PropsWithChildren) {
  const userId = useAuthStore(s => s.isAuthenticated && !s.user?.must_change_password &&
    s.isVolunteerOrLeader() ? s.user?.id : undefined);
  const path = usePathname();
  const [revision, reload] = useState(0);
  const retry = useCallback(() => reload(v => v + 1), []);
  const [access, setAccess] = useState<Access>();
  const current = userId && access?.userId === userId ? access : undefined;
  const team = current?.team;
  const [pending, setPending] = useState<{ owner: string; count: number }>();
  const owner = team ? userId + ':' + team.id : '';
  const generation = useRef({ value: 0 });
  if (access && access.userId !== userId) setAccess(undefined);
  if (pending && pending.owner !== owner) setPending(undefined);

  useEffect(() => {
    if (!userId) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = () => void carrierTeam(userId).then(result => {
      if (live) setAccess({ userId, team: result });
    }).catch(() => {
      if (!live) return;
      setAccess({ userId, failed: true });
      if (path === '/transfers') {
        timer = setTimeout(() => {
          if (AppState.currentState === 'active') check();
        }, 5000);
      }
    });
    check();
    return () => { live = false; clearTimeout(timer); };
  }, [userId, path, revision]);

  const refreshCount = useCallback(() => {
    if (!owner) return;
    const request = ++generation.current.value;
    void LogisticsApi.getPendingTransferCount().then(count => {
      if (generation.current.value === request) setPending({ owner, count });
    }).catch(() => {
      if (generation.current.value === request) setPending(undefined);
    });
  }, [owner]);

  useEffect(() => {
    if (!userId) return;
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') retry();
    });
    return () => subscription.remove();
  }, [userId, retry]);

  useEffect(() => {
    if (!owner) return;
    const requests = generation.current;
    void refreshCount();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void refreshCount();
    }, 5000);
    return () => { clearInterval(timer); requests.value++; };
  }, [owner, refreshCount]);

  return (
    <TransportContext.Provider value={{
      team, checking: Boolean(userId && !current), failed: !!current?.failed,
      retry, count: pending?.count ?? 0, refreshCount,
    }}>
      {children}
    </TransportContext.Provider>
  );
}
