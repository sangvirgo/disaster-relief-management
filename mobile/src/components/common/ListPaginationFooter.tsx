import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { THEME } from '../../constants/theme';

export { LIST_PAGE_SIZE as MOBILE_PAGE_SIZE } from './ListNav';

interface ListPaginationFooterProps {
  hasMore: boolean;
  loadingMore: boolean;
  error?: string | null;
  itemCount: number;
  noun?: string;
  onLoadMore: () => void;
}

export const ListPaginationFooter: React.FC<ListPaginationFooterProps> = ({
  hasMore,
  loadingMore,
  error,
  itemCount,
  noun = 'mục',
  onLoadMore,
}) => {
  if (loadingMore) {
    return (
      <View style={styles.container} accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={THEME.colors.primary.main} />
        <Text style={styles.mutedText}>Đang tải thêm...</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={styles.container} accessibilityLiveRegion="polite">
        <Text style={styles.errorText}>{error}</Text>
        <TouchableOpacity
          style={styles.retryBtn}
          onPress={onLoadMore}
          accessibilityRole="button"
          accessibilityLabel={`Thử tải thêm ${noun}`}
        >
          <Text style={styles.retryText}>Thử tải lại</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (hasMore) {
    return (
      <View style={styles.container}>
        <TouchableOpacity
          style={styles.loadMoreBtn}
          onPress={onLoadMore}
          accessibilityRole="button"
          accessibilityLabel={`Tải thêm ${noun}`}
        >
          <Text style={styles.loadMoreText}>Tải thêm {noun}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (itemCount > 0) {
    return (
      <View style={styles.endContainer}>
        <Text style={styles.endText}>
          Đã hiển thị tất cả {itemCount} {noun}
        </Text>
      </View>
    );
  }

  return null;
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  endContainer: {
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mutedText: {
    fontSize: 12.5,
    color: THEME.colors.text.secondary,
    fontWeight: '600',
  },
  endText: {
    fontSize: 12,
    color: THEME.colors.text.muted,
    fontWeight: '600',
  },
  errorText: {
    fontSize: 12.5,
    color: THEME.colors.emergency.main,
    textAlign: 'center',
  },
  retryBtn: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.primary.main,
    backgroundColor: '#FFFFFF',
  },
  retryText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  loadMoreBtn: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  loadMoreText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
});
