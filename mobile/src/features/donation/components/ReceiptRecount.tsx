import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LIST_PAGE_SIZE, ListNav, useCursorNav } from '../../../components/common/ListNav';
import { THEME } from '../../../constants/theme';
import type { DonationRecountLine } from '../../../types/api';
import { formatDonationQuantity, normalizeDonationQuantity } from '../donationQuantity';

export function ReceiptRecount({ lines }: { lines: readonly DonationRecountLine[] }) {
  const nav = useCursorNav(lines.length);
  if (!lines.length) return null;
  const hasMismatch = lines.some(line =>
    normalizeDonationQuantity(line.booked_quantity) !== normalizeDonationQuantity(line.accepted_quantity),
  );
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Kết quả đếm lại sau khiếu nại</Text>
      {lines.slice(nav.offset, nav.offset + LIST_PAGE_SIZE).map(line => {
        const quantity = (value: string) => `${formatDonationQuantity(value)} ${line.unit_name}`;
        return (
          <View key={line.item_id} style={styles.row}>
            <Text style={styles.item}>{line.item_name}</Text>
            <Text style={styles.quantity}>Ghi sổ ban đầu · {quantity(line.original_quantity)}</Text>
            <Text style={styles.quantity}>Kiểm đếm lại · {quantity(line.counted_quantity)}</Text>
            <Text style={styles.quantity}>Chốt tiếp nhận · {quantity(line.accepted_quantity)}</Text>
            <Text style={styles.quantity}>Đã ghi sổ sau đếm lại · {quantity(line.booked_quantity)}</Text>
          </View>
        );
      })}
      <ListNav {...nav} />
      {hasMismatch && (
        <Text style={styles.warning} accessibilityLiveRegion="polite">
          Số đã ghi sổ còn chênh lệch với kết quả đếm lại. Kho cần đối soát.
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 8, padding: 14, borderRadius: 12, backgroundColor: '#FFFFFF' },
  title: { color: THEME.colors.text.primary, fontWeight: '700', fontSize: 16 },
  row: { gap: 4, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: THEME.colors.surface.border },
  item: { color: THEME.colors.text.primary, fontWeight: '700' },
  quantity: { color: THEME.colors.text.secondary },
  warning: { color: THEME.colors.warning.dark },
});
