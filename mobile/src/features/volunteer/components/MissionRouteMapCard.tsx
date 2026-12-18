import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { MapFrame } from '../../../components/common/MapFrame';
import { ChevronDown, ChevronUp, Map as MapIcon } from 'lucide-react-native';
import { MissionRouteView, MissionStatus } from '../../../types/api';
import { MISSION_STATUS_LABELS, MISSION_STOP_STATUS_LABELS } from '../../../constants/labels';
import { THEME } from '../../../constants/theme';
import { markerColor, markerLabels, roadCoordinates } from '../utils/missionMap';

interface MissionRouteMapCardProps {
  view: Pick<MissionRouteView, 'stops' | 'route' | 'team_position'>;
  currentStopId?: string | null;
  singleStatus?: MissionStatus;
  title?: string;
  checkedAt?: number;
}

function formatDistanceKm(meters?: number): string {
  if (!meters || !Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
}

function formatDurationMin(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds)) return '';
  const mins = Math.max(1, Math.round(seconds / 60));
  return `~${mins} phút`;
}

export const MissionRouteMapCard: React.FC<MissionRouteMapCardProps> = ({
  view,
  currentStopId,
  singleStatus,
  checkedAt,
  title = 'Bản đồ tuyến đường SOS',
}) => {
  const [expanded, setExpanded] = useState(true);

  const { mapHtml, colors, hasRoad } = useMemo(() => {
    const stopsPayload = view.stops
      .filter((s) => Number.isFinite(s.location?.latitude) && Number.isFinite(s.location?.longitude)
        && Math.abs(s.location.latitude) <= 90 && Math.abs(s.location.longitude) <= 180)
      .map((s) => {
        const bg = markerColor(s, currentStopId, singleStatus);
        const isActive = bg === '#DC2626';

        const title =
          s.kind === 'WAREHOUSE'
            ? 'Kho lấy hàng cứu trợ'
            : s.tracking_code || `Điểm SOS #${s.sequence}`;
        const statusLabel = singleStatus ? MISSION_STATUS_LABELS[singleStatus]?.label
          : MISSION_STOP_STATUS_LABELS[s.status]?.label;

        return {
          lat: s.location.latitude,
          lng: s.location.longitude,
          seq: s.sequence,
          bg,
          isActive,
          title,
          statusLabel: isActive ? markerLabels[bg] + ' · ' + statusLabel : statusLabel,
        };
      });

    const routeCoords = roadCoordinates(view.route);

    const stopsJson = JSON.stringify(stopsPayload).replaceAll('<', '\\u003c');
    const teamJson = JSON.stringify(view.team_position ? [view.team_position.latitude, view.team_position.longitude] : null);
    const routeJson = JSON.stringify(routeCoords);

    const colors = new Set<string>(stopsPayload.map(stop => stop.bg));
    if (view.team_position) colors.add('#7C3AED');
    const mapHtml = `<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; background: #F1F5F9; }
    html, body { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; -webkit-tap-highlight-color: transparent; }
    .stop-pin {
      box-sizing: border-box;
      width: 28px; height: 28px; border-radius: 14px;
      color: #fff; font-weight: 800; font-size: 12px;
      display: flex; align-items: center; justify-content: center;
      border: 2.5px solid #fff; box-shadow: 0 2px 6px rgba(15,23,42,0.35);
      font-family: -apple-system, BlinkMacSystemFont, sans-serif;
    }
    .stop-pin.active {
      width: 32px; height: 32px; border-radius: 16px;
      box-shadow: 0 0 0 6px rgba(220, 38, 38, 0.28), 0 2px 8px rgba(15,23,42,0.4);
    }
    .leaflet-popup-content { font-family: -apple-system, BlinkMacSystemFont, sans-serif; font-size: 12px; margin: 8px 10px; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script>
    var stops = ${stopsJson};
    var routeCoords = ${routeJson};
    var map = L.map('map', { zoomControl: false, attributionControl: false });
    L.control.zoom({ zoomInTitle: 'Phóng to', zoomOutTitle: 'Thu nhỏ' }).addTo(map);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(map);

    var boundsPoints = [];
    if (routeCoords.length >= 2) {
      L.polyline(routeCoords, { color: '#2563EB', weight: 4, opacity: 0.85 }).addTo(map);
      routeCoords.forEach(function(pt) { boundsPoints.push(pt); });
    }

    stops.forEach(function(s) {
      boundsPoints.push([s.lat, s.lng]);
      var icon = L.divIcon({
        className: '',
        html: '<div class="stop-pin' + (s.isActive ? ' active' : '') + '" style="background:' + s.bg + '">' + s.seq + '</div>',
        iconSize: s.isActive ? [32, 32] : [28, 28],
        iconAnchor: s.isActive ? [16, 16] : [14, 14]
      });
      var popup = document.createElement('div');
      popup.textContent = '#' + s.seq + ' · ' + s.title + ' · ' + s.statusLabel;
      L.marker([s.lat, s.lng], { icon: icon, title: popup.textContent, zIndexOffset: s.isActive ? 500 : 0 })
        .bindPopup(popup)
        .addTo(map);
    });

    var team = ${teamJson};
    if (team) {
      boundsPoints.push(team);
      var atStop = stops.some(function(s) {
        return s.lat === team[0] && s.lng === team[1];
      });
      // Raise the tip to the numbered pin's rim without changing coordinates.
      var anchorY = atStop ? 54 : 40;
      var teamIcon = L.divIcon({
        className: '',
        html: '<svg width="24" height="41" viewBox="0 0 24 41"><path fill="#7C3AED" stroke="white" stroke-width="2" d="M12 39 2 16a11 11 0 1 1 20 0Z"/><circle cx="12" cy="12" r="4" fill="white"/></svg>',
        iconSize: [24, 41], iconAnchor: [12, anchorY], tooltipAnchor: [0, 12 - anchorY]
      });
      L.marker(team, { icon: teamIcon, title: 'Vị trí đội gần nhất', interactive: false, zIndexOffset: 1000 })
        .bindTooltip('Vị trí đội gần nhất', { permanent: true, direction: 'auto', offset: [10, 0] })
        .addTo(map);
    }

    if (boundsPoints.length > 1) {
      map.fitBounds(boundsPoints, { paddingTopLeft: [28, 64], paddingBottomRight: [28, 26], maxZoom: 15 });
    } else if (boundsPoints.length === 1) {
      map.setView(boundsPoints[0], 15);
    } else {
      map.setView([10.9289, 106.8595], 12);
    }
  </script>
</body>
</html>`;
    return { mapHtml, colors, hasRoad: routeCoords.length > 0 };
  }, [currentStopId, singleStatus, view.route, view.stops, view.team_position]);

  if (!view.stops || view.stops.length === 0) return null;

  const distText = formatDistanceKm(view.route?.distance_m);
  const durText = formatDurationMin(view.route?.duration_s);
  const summaryText = [distText, durText].filter(Boolean).join(' · ');
  const positionTime = view.team_position?.captured_at;

  return (
    <View style={styles.card}>
      <TouchableOpacity
        style={styles.header}
        onPress={() => setExpanded((prev) => !prev)}
        activeOpacity={0.8}
      >
        <View style={styles.headerLeft}>
          <MapIcon size={16} color={THEME.colors.primary.main} />
          <Text style={styles.title}>{title}</Text>
          {summaryText ? (
            <View style={styles.metaPill}>
              <Text style={styles.metaPillText}>{summaryText}</Text>
            </View>
          ) : null}
        </View>
        {expanded ? (
          <ChevronUp size={18} color={THEME.colors.text.secondary} />
        ) : (
          <ChevronDown size={18} color={THEME.colors.text.secondary} />
        )}
      </TouchableOpacity>

      {expanded ? (
        <View style={styles.mapBox}>
          <MapFrame html={mapHtml} title="Bản đồ tuyến nhiệm vụ" style={styles.webview} />
          {view.route && !hasRoad && (
            <Text style={styles.mapNote}>Chưa có dữ liệu đường đi. Bản đồ chỉ hiển thị các vị trí.</Text>
          )}
          {positionTime && (
            <Text style={styles.mapNote}>
              Vị trí đội ghi nhận lúc {new Date(positionTime).toLocaleString('vi-VN')}
              {checkedAt && checkedAt - Date.parse(positionTime) >= 1800000 ? ' · Đã quá 30 phút' : ''}
            </Text>
          )}
          <View style={styles.legendRow}>
            {hasRoad && (
              <View style={styles.legendItem}>
                <View style={styles.roadLine} />
                <Text style={styles.legendText}>{currentStopId ? 'Tuyến còn lại' : 'Tuyến ban đầu'}</Text>
              </View>
            )}
            {Object.entries(markerLabels).map(([color, label]) => colors.has(color) && (
              <View key={color} style={styles.legendItem}>
                <View style={[styles.dot, { backgroundColor: color }]} />
                <Text style={styles.legendText}>{label}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    overflow: 'hidden',
    marginBottom: 12,
    ...THEME.shadows.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  headerLeft: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 14,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  metaPill: {
    backgroundColor: THEME.colors.primary.bg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  metaPillText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  mapBox: {
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  mapNote: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    marginHorizontal: 12,
    marginVertical: 6,
  },
  webview: {
    width: '100%',
    height: 230,
    backgroundColor: '#F1F5F9',
  },
  legendRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: THEME.colors.surface.background,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  roadLine: {
    width: 18,
    height: 3,
    backgroundColor: '#2563EB',
  },
  dot: {
    width: 9,
    height: 9,
    borderRadius: 5,
  },
  legendText: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
  },
});
