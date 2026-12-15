import React, { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  FlatList,
  RefreshControl,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { goBackOrHome } from '../../../navigation/back';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import {
  DateRangeFilter,
  EMPTY_DATE_RANGE,
  FilterBottomSheet,
  formatDateRangeLabel,
  hasActiveDateRange,
  matchesDateRange,
} from '../../../components/common/FilterBottomSheet';
import { SearchFilterBar } from '../../../components/common/SearchFilterBar';
import { ListPaginationFooter, MOBILE_PAGE_SIZE } from '../../../components/common/ListPaginationFooter';
import { ResponseApi } from '../../../api/responseApi';
import { PublicCampaign } from '../../../types/api';
import { THEME } from '../../../constants/theme';
import { getApiErrorMessage } from '../../../api/client';
import {
  Flag,
  Calendar,
  HeartHandshake,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react-native';

export const CampaignsScreen: React.FC = () => {
  const router = useRouter();
  const formatDate = (value?: string | null): string | null => {
    if (!value) return null;
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString('vi-VN');
  };

  const [campaigns, setCampaigns] = useState<PublicCampaign[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [more, setMore] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [searchText, setSearchText] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [dateRange, setDateRange] = useState<DateRangeFilter>(EMPTY_DATE_RANGE);
  const [showFilterSheet, setShowFilterSheet] = useState<boolean>(false);
  const hasLoadedOnce = useRef(false);

  const fetchCampaigns = useCallback(async (nextCursor?: string, append = false) => {
    setErrorMsg(null);
    setLoadMoreError(null);
    try {
      const res = await ResponseApi.getPublicCampaigns(MOBILE_PAGE_SIZE, nextCursor);
      setCampaigns((current) => append
        ? [...current, ...res.items.filter((item) => !current.some((existing) => existing.id === item.id))]
        : res.items);
      setCursor(res.cursor);
      setMore(res.more);
    } catch (error) {
      const message = getApiErrorMessage(error, 'Không thể tải danh sách chiến dịch. Vui lòng thử lại.');
      if (append) setLoadMoreError(message);
      else setErrorMsg(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
      setLoadingMore(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!hasLoadedOnce.current) {
        hasLoadedOnce.current = true;
      }
      void fetchCampaigns(undefined, false);
    }, [fetchCampaigns]),
  );

  const filteredCampaigns = campaigns.filter((camp) => {
    if (statusFilter && camp.status !== statusFilter) return false;
    if (hasActiveDateRange(dateRange) && !matchesDateRange(camp.starts_at || camp.ends_at, dateRange)) return false;
    const kw = searchText.trim().toLowerCase();
    if (!kw) return true;
    return camp.title.toLowerCase().includes(kw) || (camp.objective ?? '').toLowerCase().includes(kw);
  });

  const onRefresh = () => {
    setRefreshing(true);
    setCursor(undefined);
    fetchCampaigns(undefined, false);
  };

  const loadMore = () => {
    if (!loadingMore && more && cursor) {
      setLoadingMore(true);
      fetchCampaigns(cursor, true);
    }
  };

  const getCampaignStatusBadge = (status: string) => {
    switch (status) {
      case 'ACTIVE':
        return { label: 'Đang triển khai', color: '#16A34A', bg: '#DCFCE7' };
      case 'PAUSED':
        return { label: 'Tạm dừng', color: '#D97706', bg: '#FEF3C7' };
      default:
        return { label: 'Chưa xác định', color: THEME.colors.primary.main, bg: THEME.colors.primary.bg };
    }
  };

  return (
    <ScreenContainer
      title="Chiến Dịch Cứu Trợ"
      onBack={() => goBackOrHome(router)}
      scrollable={false}
      headerRight={
        <TouchableOpacity onPress={onRefresh} style={styles.refreshBtn}>
          <RefreshCw size={20} color={THEME.colors.primary.main} />
        </TouchableOpacity>
      }
    >
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={THEME.colors.primary.main} />
          <Text style={styles.loadingText}>Đang cập nhật chiến dịch cứu trợ...</Text>
        </View>
      ) : errorMsg ? (
        <View style={styles.emptyCard}>
          <AlertTriangle size={42} color={THEME.colors.emergency.main} />
          <Text style={styles.emptyTitle}>Chưa tải được chiến dịch</Text>
          <Text style={styles.emptySubtitle}>{errorMsg}</Text>
          <TouchableOpacity onPress={() => fetchCampaigns()} style={styles.refreshBtn} accessibilityLabel="Thử tải lại chiến dịch">
            <Text style={styles.actionText}>Thử lại</Text>
          </TouchableOpacity>
        </View>
      ) : campaigns.length === 0 ? (
        <View style={styles.emptyCard}>
          <Flag size={48} color={THEME.colors.text.muted} />
          <Text style={styles.emptyTitle}>Chưa có chiến dịch nào được mở</Text>
          <Text style={styles.emptySubtitle}>
            Ban chỉ huy sẽ phát động các chiến dịch cứu trợ khi thiên tai diễn biến phức tạp.
          </Text>
        </View>
      ) : (
        <FlatList
          style={{ flex: 1 }}
          data={filteredCampaigns}
          keyExtractor={(camp) => camp.id}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[THEME.colors.primary.main]} />}
          onEndReached={() => {
            if (!loadMoreError) loadMore();
          }}
          onEndReachedThreshold={0.4}
          ListHeaderComponent={
            <>
              <View style={styles.summaryBanner}>
                <View style={styles.summaryBadge}>
                  <Text style={styles.summaryBadgeText}>CỘNG ĐỒNG CHUNG TAY</Text>
                </View>
                <Text style={styles.summaryTitle}>Chiến dịch cứu nạn & tiếp tế toàn dân</Text>
                <Text style={styles.summarySubtitle}>
                  Theo dõi các điểm nóng thiên tai đang được triển khai lực lượng cứu hộ và nhu yếu phẩm.
                </Text>
                <TouchableOpacity
                  style={styles.donationDrivesBtn}
                  onPress={() => router.push('/donations')}
                  activeOpacity={0.8}
                >
                  <HeartHandshake size={16} color={THEME.colors.primary.main} />
                  <Text style={styles.donationDrivesText}>Xem các đợt tiếp nhận hiện vật</Text>
                </TouchableOpacity>
              </View>

              <SearchFilterBar
                value={searchText}
                onChangeText={setSearchText}
                placeholder="Tìm theo tên hoặc mục tiêu chiến dịch..."
                showFilterButton
                activeFilterCount={(statusFilter ? 1 : 0) + (hasActiveDateRange(dateRange) ? 1 : 0)}
                onPressFilter={() => setShowFilterSheet(true)}
                activeChips={[
                  ...(statusFilter
                    ? [
                      {
                        key: 'status',
                        label: statusFilter === 'ACTIVE' ? 'Đang triển khai' : 'Tạm dừng',
                        onRemove: () => setStatusFilter(''),
                      },
                    ]
                    : []),
                  ...(formatDateRangeLabel(dateRange)
                    ? [
                      {
                        key: 'date',
                        label: `Ngày: ${formatDateRangeLabel(dateRange)}`,
                        onRemove: () => setDateRange(EMPTY_DATE_RANGE),
                      },
                    ]
                    : []),
                ]}
                onClearAllFilters={() => {
                  setStatusFilter('');
                  setDateRange(EMPTY_DATE_RANGE);
                }}
              />
            </>
          }
          ListEmptyComponent={
            <View style={styles.emptyCard}>
              <Flag size={40} color={THEME.colors.text.muted} />
              <Text style={styles.emptyTitle}>Không tìm thấy chiến dịch phù hợp</Text>
              <Text style={styles.emptySubtitle}>Hãy thử thay đổi từ khóa hoặc bộ lọc trạng thái.</Text>
            </View>
          }
          renderItem={({ item: camp }) => {
            const badge = getCampaignStatusBadge(camp.status);
            const startDate = formatDate(camp.starts_at);
            const endDate = formatDate(camp.ends_at);
            return (
              <View
                style={[styles.campaignCard, { borderLeftWidth: 4, borderLeftColor: badge.color }]}
              >
                <View style={styles.campaignHeader}>
                  <View style={styles.iconCircle}>
                    <Flag size={20} color={THEME.colors.primary.main} />
                  </View>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={styles.campaignTitle}>{camp.title}</Text>
                  </View>
                  <View style={[styles.badge, { backgroundColor: badge.bg }]}>
                    <Text style={[styles.badgeText, { color: badge.color }]}>{badge.label}</Text>
                  </View>
                </View>

                {camp.objective ? (
                  <Text style={styles.campaignDesc}>{camp.objective}</Text>
                ) : null}

                {startDate || endDate ? (
                  <View style={styles.metaRow}>
                    <Calendar size={14} color={THEME.colors.text.muted} />
                    <Text style={styles.dateText}>
                      {startDate ? `Bắt đầu: ${startDate}` : ''}
                      {startDate && endDate ? ' · ' : ''}
                      {endDate ? `Kết thúc: ${endDate}` : ''}
                    </Text>
                  </View>
                ) : null}
              </View>
            );
          }}
          ListFooterComponent={
            <ListPaginationFooter
              hasMore={more}
              loadingMore={loadingMore}
              error={loadMoreError}
              itemCount={filteredCampaigns.length}
              noun="chiến dịch"
              onLoadMore={loadMore}
            />
          }
        />
      )}

      <FilterBottomSheet
        visible={showFilterSheet}
        title="Lọc chiến dịch"
        sections={[
          {
            key: 'status',
            title: 'Trạng thái chiến dịch',
            options: [
              { label: 'Tất cả', value: '' },
              { label: 'Đang triển khai', value: 'ACTIVE' },
              { label: 'Tạm dừng', value: 'PAUSED' },
            ],
          },
        ]}
        values={{ status: statusFilter }}
        enableDateFilter
        dateFilterTitle="Ngày chiến dịch"
        dateRange={dateRange}
        onApply={(next, nextDate) => {
          setStatusFilter(next.status ?? '');
          setDateRange(nextDate);
        }}
        onClose={() => setShowFilterSheet(false)}
      />
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  refreshBtn: {
    padding: 6,
  },
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  loadingText: {
    marginTop: 12,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.secondary,
  },
  emptyCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 16,
    padding: 40,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    marginTop: 20,
  },
  emptyTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    textAlign: 'center',
    marginTop: 4,
  },
  bannerBox: {
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
    padding: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  bannerTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.colors.primary.dark,
    marginBottom: 4,
  },
  donationDrivesBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    minHeight: 46,
    borderRadius: 10,
    paddingHorizontal: 12,
    marginTop: 12,
    ...THEME.shadows.sm,
  },
  loadMoreBtn: {
    alignSelf: 'center',
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    backgroundColor: THEME.colors.primary.bg,
    marginTop: 6,
    marginBottom: 16,
  },
  donationDrivesText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primary.main,
    marginLeft: 7,
  },
  summaryBanner: {
    backgroundColor: THEME.colors.primary.bg,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
  },
  summaryBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
  },
  summaryBadgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.colors.primary.main,
    letterSpacing: 0.4,
  },
  summaryTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  summarySubtitle: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    color: THEME.colors.text.secondary,
    lineHeight: 19,
    marginTop: 4,
  },
  campaignCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  campaignHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: THEME.colors.primary.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  campaignTitle: {
    fontSize: THEME.typography.fontSizes.sm + 1,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  actionText: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    marginLeft: 4,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
  },
  campaignDesc: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    color: THEME.colors.text.secondary,
    lineHeight: 20,
    marginTop: 10,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  dateText: {
    fontSize: 11,
    color: THEME.colors.text.muted,
    marginLeft: 6,
  },
});
