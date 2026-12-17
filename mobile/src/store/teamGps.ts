import { useEffect } from 'react';
import { AppState } from 'react-native';
import * as Location from 'expo-location';
import { create } from 'zustand';
import { useAuthStore } from './authStore';
import { ResponseApi } from '../api/responseApi';
import { getApiErrorMessage, isApiErrorCode } from '../api/client';
import type { GeoLocation } from '../types/api';

type Sharing = { teamId: string; userId: string };
type GpsState = {
  sharing: Sharing | null;
  fix: GeoLocation | null;
  error: string | null;
};

export const useTeamGps = create<GpsState>(() => ({ sharing: null, fix: null, error: null }));

export function stopTeamGps() {
  useTeamGps.setState({ sharing: null, fix: null, error: null });
}

export async function startTeamGps(teamId: string) {
  const userId = useAuthStore.getState().user?.id;
  if (!userId) return;
  const permission = await Location.requestForegroundPermissionsAsync();
  if (!permission.granted) throw new Error('Vui lòng cho phép truy cập vị trí khi dùng ứng dụng.');
  if (userId !== useAuthStore.getState().user?.id) return;
  useTeamGps.setState({ sharing: { teamId, userId }, fix: null, error: null });
}

// Mounted once above navigation. Consent lasts for the current account session only.
export function useTeamGpsPublisher() {
  const sharing = useTeamGps(state => state.sharing);
  const userId = useAuthStore(state => state.user?.id);
  useEffect(() => {
    if (!sharing) return;
    if (userId !== sharing.userId) {
      stopTeamGps();
      return;
    }
    let active = true;
    let running = false;
    const allowed = () => active && AppState.currentState === 'active' &&
      useTeamGps.getState().sharing === sharing && useAuthStore.getState().user?.id === sharing.userId;
    const publish = async () => {
      if (!allowed() || running) return;
      running = true;
      try {
        const permission = await Location.getForegroundPermissionsAsync();
        if (!allowed()) return;
        if (!permission.granted) {
          stopTeamGps();
          return;
        }
        let timeout: ReturnType<typeof setTimeout> | undefined;
        const position = await Promise.race([
          Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
          new Promise<null>(resolve => { timeout = setTimeout(() => resolve(null), 15000); }),
        ]).finally(() => clearTimeout(timeout));
        if (!allowed()) return;
        if (!position) {
          useTeamGps.setState({ error: 'Chưa có tín hiệu GPS. Ứng dụng sẽ thử lại.' });
          return;
        }
        const { latitude, longitude, accuracy } = position.coords;
        const age = Date.now() - position.timestamp;
        if (!Number.isFinite(age) || age < 0 || age > 30000 || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
          useTeamGps.setState({ error: 'Chưa lấy được vị trí GPS mới. Ứng dụng sẽ thử lại.' });
          return;
        }
        const fix: GeoLocation = {
          type: 'Point', source: 'GPS', coordinates: [longitude, latitude],
          captured_at: new Date(position.timestamp).toISOString(),
          accuracy_m: accuracy == null ? undefined : Math.round(accuracy),
        };
        await ResponseApi.updateTeamPosition(sharing.teamId, fix);
        if (allowed()) useTeamGps.setState({ fix, error: null });
      } catch (error) {
        if (!allowed()) return;
        if (isApiErrorCode(error, 'FORBIDDEN', 'NOT_FOUND', 'SESSION_EXPIRED', 'TEAM_NOT_ELIGIBLE')) {
          stopTeamGps();
          return;
        }
        useTeamGps.setState({ error: getApiErrorMessage(error, 'Chưa gửi được vị trí GPS. Ứng dụng sẽ thử lại.') });
      } finally {
        running = false;
      }
    };
    void publish();
    const timer = setInterval(publish, 20000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void publish();
    });
    return () => {
      active = false;
      clearInterval(timer);
      subscription.remove();
    };
  }, [sharing, userId]);
}
