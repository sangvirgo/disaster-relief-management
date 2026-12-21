import React, { useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { THEME } from '../../constants/theme';

export const LIST_PAGE_SIZE = 20;

type ServerPage = {
  page: number;
  hasMore: boolean;
  onPrev: () => void;
  onNext: () => void;
};

export function useCursorNav(itemCount: number, server?: ServerPage) {
  const [requestedPage, setPage] = useState(0);
  if (server) return {
    ...server,
    offset: 0,
    pageCount: server.hasMore ? null : server.page + 1,
  };
  const pageCount = Math.max(1, Math.ceil(itemCount / LIST_PAGE_SIZE));
  const page = Math.min(requestedPage, pageCount - 1);
  return {
    offset: page * LIST_PAGE_SIZE,
    page,
    pageCount,
    onPrev: () => setPage(Math.max(0, page - 1)),
    onNext: () => setPage(Math.min(pageCount - 1, page + 1)),
  };
}

type ListNavProps = Omit<ReturnType<typeof useCursorNav>, 'offset'>;

export function ListNav({ page, pageCount, onPrev, onNext }: ListNavProps) {
  if (pageCount === 1) return null;
  const last = pageCount !== null && page + 1 >= pageCount;
  return (
    <View style={styles.row}>
      <TouchableOpacity accessibilityRole="button" disabled={page === 0} onPress={onPrev}>
        <Text style={[styles.action, page === 0 && styles.disabled]}>Trang trước</Text>
      </TouchableOpacity>
      <Text accessibilityLiveRegion="polite" style={styles.page}>Trang {page + 1}{pageCount === null ? '' : `/${pageCount}`}</Text>
      <TouchableOpacity accessibilityRole="button" disabled={last} onPress={onNext}>
        <Text style={[styles.action, last && styles.disabled]}>Trang sau</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 12 },
  action: { color: THEME.colors.primary.main, fontWeight: '700', paddingVertical: 14 },
  disabled: { color: THEME.colors.text.muted },
  page: { color: THEME.colors.text.secondary },
});
