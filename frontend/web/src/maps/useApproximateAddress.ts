import { useEffect, useState } from 'react';
import { currentAdministrativeAddress } from './administrativeNames';

/** Reuse the application's reverse lookup; never persist provider results. */
export function useApproximateAddress(coordinates?: [number, number]) {
  const [result, setResult] = useState<{ key: string; address: string } | null>(null);
  const longitude = coordinates?.[0];
  const latitude = coordinates?.[1];
  const key = `${longitude},${latitude}`;
  useEffect(() => {
    if (longitude === undefined || latitude === undefined) return;
    const controller = new AbortController();
    const query = new URLSearchParams({ location: `${longitude},${latitude}`, langCode: 'VI', featureTypes: 'StreetAddress', forStorage: 'false', f: 'json' });
    fetch(`https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/reverseGeocode?${query}`, { signal: controller.signal })
      .then(response => { if (!response.ok) throw new Error('ADDRESS_LOOKUP_FAILED'); return response.json(); })
      .then(value => {
        if (controller.signal.aborted) return;
        const address = value.address?.LongLabel || value.address?.Match_addr;
        if (!address) throw new Error('ADDRESS_NOT_FOUND');
        setResult({ key, address: `Gần ${currentAdministrativeAddress(address)}` });
      })
      .catch(async () => {
        if (controller.signal.aborted) return;
        // Same OSM fallback used by LocationPicker when the primary lookup has no coverage.
        try {
          const query = new URLSearchParams({ format: 'jsonv2', lat: String(latitude), lon: String(longitude), zoom: '17', layer: 'address', addressdetails: '1', 'accept-language': 'vi' });
          const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${query}`, { signal: controller.signal });
          if (!response.ok) throw new Error('ADDRESS_LOOKUP_FAILED');
          const value = await response.json();
          const address = value.address || {};
          const parts = [address.road, address.suburb || address.quarter || address.neighbourhood,
            address.city_district || address.district, address.city || address.town || address.village, address.state]
            .filter((part): part is string => typeof part === 'string' && Boolean(part.trim()));
          const summary = [...new Set(parts)].join(', ') || value.display_name;
          if (!controller.signal.aborted) setResult({ key, address: summary ? `Gần ${currentAdministrativeAddress(summary)}` : 'Chưa xác định được địa chỉ gần đúng.' });
        } catch {
          if (!controller.signal.aborted) setResult({ key, address: 'Chưa xác định được địa chỉ gần đúng.' });
        }
      });
    return () => controller.abort();
  }, [longitude, latitude, key]);
  return !coordinates ? 'Chưa có thông tin địa điểm.' : result?.key === key ? result.address : 'Đang tìm địa chỉ gần đúng…';
}
