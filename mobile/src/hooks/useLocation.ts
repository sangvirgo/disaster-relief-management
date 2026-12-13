import { useState, useEffect, useCallback, useRef } from 'react';
import * as Location from 'expo-location';
import type { GeoLocation } from '../types/api';

const GPS_CACHE_MAX_AGE_MS = 60_000;

function gpsSnapshot(fix: Location.LocationObject | null): GeoLocation | null {
  if (!fix) return null;
  const { longitude, latitude, accuracy } = fix.coords;
  const age = Date.now() - fix.timestamp;
  if (accuracy === null || !Number.isFinite(accuracy) || accuracy < 0 ||
      !Number.isFinite(longitude) || !Number.isFinite(latitude) ||
      !Number.isFinite(age) || age < 0 || age > GPS_CACHE_MAX_AGE_MS) return null;
  return {
    type: 'Point',
    coordinates: [longitude, latitude],
    source: 'GPS',
    accuracy_m: accuracy,
    captured_at: new Date(fix.timestamp).toISOString(),
  };
}

export function useLocation() {
  const [location, setLocation] = useState<GeoLocation | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const generation = useRef(0);

  const requestAndFetchLocation = useCallback(async () => {
    const request = ++generation.current;
    const isCurrent = () => request === generation.current;
    let cache: GeoLocation | null = null;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    setLoading(true);
    setErrorMsg(null);
    setLocation((previous) => previous?.source === 'MANUAL_PIN' ? previous : null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (!isCurrent()) return;
      setPermissionDenied(status !== 'granted');
      if (status !== 'granted') {
        setErrorMsg('Quyền truy cập vị trí bị từ chối. Bạn có thể chọn vị trí thủ công trên bản đồ.');
        return;
      }

      cache = gpsSnapshot(await Location.getLastKnownPositionAsync({ maxAge: GPS_CACHE_MAX_AGE_MS }).catch(() => null));
      if (!isCurrent()) return;
      if (cache) setLocation(cache);

      const position = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise<null>((resolve) => { timeout = setTimeout(() => resolve(null), 8000); }),
      ]);
      if (!isCurrent()) return;
      const snapshot = gpsSnapshot(position);
      if (snapshot) setLocation(snapshot);
      if (!snapshot && !cache) setErrorMsg('Chưa lấy được GPS. Bạn có thể ghim vị trí trên bản đồ.');
    } catch {
      if (isCurrent() && !cache) setErrorMsg('Không thể lấy GPS. Vui lòng bật định vị hoặc ghim thủ công.');
    } finally {
      clearTimeout(timeout);
      if (isCurrent()) setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void requestAndFetchLocation();
    return () => { generation.current += 1; };
  }, [requestAndFetchLocation]);

  const setLocationSnapshot = useCallback((snapshot: GeoLocation) => {
    generation.current += 1;
    setLocation(snapshot);
    setErrorMsg(null);
    setLoading(false);
    setPermissionDenied(false);
  }, []);

  const setManualLocation = useCallback((longitude: number, latitude: number) => {
    setLocationSnapshot({
      type: 'Point',
      coordinates: [longitude, latitude],
      source: 'MANUAL_PIN',
      captured_at: new Date().toISOString(),
    });
  }, [setLocationSnapshot]);

  return {
    location,
    loading,
    errorMsg,
    permissionDenied,
    refreshLocation: requestAndFetchLocation,
    setManualLocation,
    setLocationSnapshot,
  };
}
