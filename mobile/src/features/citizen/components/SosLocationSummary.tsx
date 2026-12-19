import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Compass, MapPin } from 'lucide-react-native';
import { THEME } from '../../../constants/theme';
import type { GeoLocation } from '../../../types/api';
import { reverseGeocodeCoordinates } from '../../../utils/locationGeocoding';

export interface ConfirmedPinAddress {
  coordinates: [number, number];
  label: string;
}

interface Props {
  location: GeoLocation;
  note: string;
  confirmedAddress: ConfirmedPinAddress | null;
  onEditPin: () => void;
  extraActions?: ReactNode;
}

export function SosLocationSummary({ location, note, confirmedAddress, onEditPin, extraActions }: Props) {
  const [longitude, latitude] = location.coordinates;
  const key = `${longitude},${latitude}`;
  const mapAddress = confirmedAddress?.coordinates[0] === longitude
    && confirmedAddress.coordinates[1] === latitude ? confirmedAddress.label : null;
  const [lookup, setLookup] = useState<{ key: string; address: string | null } | null>(null);

  useEffect(() => {
    if (mapAddress) return;
    let active = true;
    void reverseGeocodeCoordinates(longitude, latitude)
      .catch(() => null)
      .then((address) => {
        if (active) setLookup({ key, address });
      });
    return () => { active = false; };
  }, [key, latitude, longitude, mapAddress]);

  const resolving = !mapAddress && lookup?.key !== key;
  const address = mapAddress ?? (lookup?.key === key ? lookup.address : null);
  const manual = location.source === 'MANUAL_PIN';

  return (
    <View style={styles.summary}>
      <View style={styles.addressRow} accessibilityLiveRegion="polite">
        {resolving ? <ActivityIndicator size="small" color={THEME.colors.primary.main} />
          : <Compass size={16} color={THEME.colors.primary.main} />}
        <Text style={styles.address}>
          {resolving ? 'Đang tìm tên vị trí…' : address || 'Chưa tìm được tên vị trí'}
        </Text>
      </View>
      <Text style={styles.source}>
        {manual ? 'Đã ghim thủ công trên bản đồ'
          : location.accuracy_m == null ? 'Vị trí GPS tự động'
          : `Vị trí GPS tự động (sai số khoảng ±${location.accuracy_m} m)`}
      </Text>
      {note.trim() ? <Text style={styles.note}>Ghi chú: {note}</Text> : null}
      <View style={styles.actions}>
        <TouchableOpacity style={styles.edit} onPress={onEditPin} accessibilityRole="button" activeOpacity={0.8}>
          <MapPin size={15} color={THEME.colors.primary.main} />
          <Text style={styles.editText}>{manual ? 'Chỉnh lại ghim' : 'Ghim lại trên bản đồ'}</Text>
        </TouchableOpacity>
        {extraActions}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  summary: {
    backgroundColor: THEME.colors.surface.background,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  addressRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: THEME.colors.primary.bg,
  },
  address: { flex: 1, fontSize: 14, lineHeight: 19, fontWeight: '700', color: THEME.colors.text.primary },
  source: { fontSize: 12, color: THEME.colors.text.secondary, marginTop: 4 },
  note: {
    fontSize: 12,
    color: THEME.colors.primary.dark,
    backgroundColor: THEME.colors.primary.bg,
    paddingHorizontal: 8,
    paddingVertical: 6,
    borderRadius: 6,
    marginTop: 6,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  edit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: THEME.colors.primary.bg,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    maxWidth: '100%',
  },
  editText: { flexShrink: 1, fontSize: 12, fontWeight: '700', color: THEME.colors.primary.main },
});
