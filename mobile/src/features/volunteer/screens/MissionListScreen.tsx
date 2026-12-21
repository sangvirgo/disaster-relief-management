import React, { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import {
  DateRangeFilter,
  dateRangeToApiBounds,
  EMPTY_DATE_RANGE,
  FilterBottomSheet,
  formatDateRangeLabel,
  hasActiveDateRange,
} from '../../../components/common/FilterBottomSheet';
import { SearchFilterBar } from '../../../components/common/SearchFilterBar';
import { StatusBadge } from '../../../components/common/StatusBadge';
import { ListPaginationFooter, MOBILE_PAGE_SIZE } from '../../../components/common/ListPaginationFooter';
import { ResponseApi } from '../../../api/responseApi';
import { getApiErrorMessage } from '../../../api/client';
import { Mission, MissionStatus } from '../../../types/api';
import { INCIDENT_CATEGORIES, MISSION_KIND_LABELS, PRIORITY_LABELS } from '../../../constants/labels';
import { missionSituation } from '../utils/missionSituation';
import { THEME } from '../../../constants/theme';
import { useAuthStore } from '../../../store/authStore';
import { AlertTriangle, Users, ChevronRight, Inbox } from 'lucide-react-native';

export const MissionListScreen: React.FC = () => {
  const router = useRouter();
  const userId = useAuthStore((state) => state.user?.id);
  const params = useLocalSearchParams<{ tab?: string }>();
  const initialTab = params.tab === 'ACTIVE' || params.tab === 'COMPLETED' ? params.tab : 'OFFERED';
  const [missions, setMissions] = useState<Mission[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const generation = useRef(0);
  const fetching = useRef(false);
  const lastQuery = useRef<string | undefined>(undefined);
  const hasAppendedPages = useRef(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'OFFERED' | 'ACTIVE' | 'COMPLETED'>(initialTab);
  const [hasTeam, setHasTeam] = useState<boolean | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<MissionStatus | ''>('');
  const [dateRange, setDateRange] = useState<DateRangeFilter>(EMPTY_DATE_RANGE);
  const [showFilterSheet, setShowFilterSheet] = useState(false);

  const viewForTab = activeTab === 'OFFERED' ? 'new' : activeTab === 'ACTIVE' ? 'active' : 'history';
  const statusOptionsForTab = activeTab === 'OFFERED'
    ? [
      { label: 'Tất cả', value: '' },
      { label: 'Nhiệm vụ mới nhận', value: 'OFFERED' },
    ]
    : activeTab === 'ACTIVE'
      ? [
        { label: 'Tất cả', value: '' },
        { label: 'Đã tiếp nhận', value: 'ACCEPTED' },
        { label: 'Đang di chuyển', value: 'EN_ROUTE' },
        { label: 'Đã tiếp cận hiện trường', value: 'ON_SCENE' },
      ]
      : [
        { label: 'Tất cả', value: '' },
        { label: 'Đã hoàn thành', value: 'COMPLETED' },
        { label: 'Hoàn thành một phần', value: 'PARTIALLY_COMPLETED' },
        { label: 'Gặp trở ngại / Thất bại', value: 'FAILED' },
        { label: 'Đã từ chối', value: 'DECLINED' },
        { label: 'Đã bị hủy', value: 'CANCELLED' },
      ];

  const fetchMissions = useCallback(async (nextCursor?: string, append = false, retainContent = false) => {
    const request = ++generation.current;
    fetching.current = true;
    setErrorMessage(null);
    setLoadMoreError(null);
    if (append) setLoadingMore(true);
    else if (!retainContent) setLoading(true);
    try {
      const isTeamMember = Boolean(userId && (await ResponseApi.getMyTeams(userId, 1)).items.length);
      if (request !== generation.current) return;
      setHasTeam(isTeamMember);
      if (!isTeamMember) {
        setMissions([]);
        setCursor(undefined);
        setHasMore(false);
        return;
      }
      const { from, to } = dateRangeToApiBounds(dateRange);
      const page = await ResponseApi.getMyMissions(MOBILE_PAGE_SIZE, nextCursor, {
        view: viewForTab,
        status: statusFilter || undefined,
        q: searchTerm || undefined,
        from,
        to,
      });
      if (request !== generation.current) return;
      if (append) {
        hasAppendedPages.current = true;
      } else {
        hasAppendedPages.current = false;
      }
      setMissions((current) => append
        ? [...current, ...page.items.filter((item) => !current.some((existing) => existing.id === item.id))]
        : page.items);
      setCursor(page.cursor);
      setHasMore(page.more);
    } catch (e) {
      if (request !== generation.current) return;
      const message = getApiErrorMessage(e, 'Không thể tải danh sách nhiệm vụ. Vui lòng thử lại.');
      if (append) setLoadMoreError(message);
      else setErrorMessage(message);
    } finally {
      if (request === generation.current) {
        fetching.current = false;
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    }
  }, [dateRange, searchTerm, statusFilter, userId, viewForTab]);

  const handleLoadMore = useCallback(() => {
    if (!loading && !loadingMore && hasMore && cursor) {
      void fetchMissions(cursor, true);
    }
  }, [cursor, fetchMissions, hasMore, loading, loadingMore]);

  useFocusEffect(
    useCallback(() => {
      const query = JSON.stringify([userId, viewForTab, statusFilter, searchTerm, dateRange]);
      const retain = lastQuery.current === query;
      lastQuery.current = query;
      if (!retain) {
        setMissions([]);
        setCursor(undefined);
        setHasMore(false);
        hasAppendedPages.current = false;
      }
      void fetchMissions(undefined, false, retain);

      // Tự động làm mới nhẹ trang đầu mỗi 8 giây để nhiệm vụ mới giao xuất hiện ngay (khớp với Web).
      let live = true;
      let polling = false;
      const timer = setInterval(() => {
        if (!live || polling || !userId || fetching.current || hasAppendedPages.current) return;
        polling = true;
        const request = ++generation.current;
        void ResponseApi.getMyTeams(userId, 1)
          .then(({ items }) => {
            if (!live || request !== generation.current || hasAppendedPages.current) return;
            setHasTeam(items.length > 0);
            if (!items.length) {
              setMissions([]);
              setCursor(undefined);
              setHasMore(false);
              return;
            }
            const { from, to } = dateRangeToApiBounds(dateRange);
            return ResponseApi.getMyMissions(MOBILE_PAGE_SIZE, undefined, {
              view: viewForTab,
              status: statusFilter || undefined,
              q: searchTerm || undefined,
              from,
              to,
            });
          })
          .then((page) => {
            if (!live || request !== generation.current || !page || hasAppendedPages.current) return;
            setMissions(page.items);
            setCursor(page.cursor);
            setHasMore(page.more);
          })
          .catch(() => undefined)
          .finally(() => { polling = false; });
      }, 8000);
      return () => {
        live = false;
        generation.current++;
        clearInterval(timer);
      };
    }, [dateRange, fetchMissions, searchTerm, statusFilter, userId, viewForTab]),
  );

  const onRefresh = () => {
    setRefreshing(true);
    void fetchMissions(undefined, false, true);
  };

  const filteredMissions = activeTab === 'COMPLETED'
    ? [...missions].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    : missions;

  const renderMissionItem = ({ item }: { item: Mission }) => {
    const situation = missionSituation(item);
    const priority = item.priority && PRIORITY_LABELS[item.priority];
    const categoryInfo = INCIDENT_CATEGORIES[item.category ?? 'UNKNOWN'] || { label: 'Sự cố cứu hộ' };
    const kindInfo = item.mission_kind ? MISSION_KIND_LABELS[item.mission_kind] : null;

    return (
      <TouchableOpacity
        style={styles.missionCard}
        onPress={() => router.push({
          pathname: '/mission-detail',
          params: { missionId: item.id },
        })}
        activeOpacity={0.85}
      >
        <View style={styles.cardTopRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, flex: 1, marginRight: 8 }}>
            <View style={styles.categoryBadge}>
              <Text style={styles.categoryText}>{item.category_label || categoryInfo.label}</Text>
            </View>
            {kindInfo && (
              <View style={[styles.kindBadge, { backgroundColor: kindInfo.bg }]}>
                <Text style={[styles.kindBadgeText, { color: kindInfo.color }]}>{kindInfo.label}</Text>
              </View>
            )}
            {item.is_routed && (
              <View style={[styles.kindBadge, { backgroundColor: '#EFF6FF' }]}>
                <Text style={[styles.kindBadgeText, { color: '#1D4ED8' }]}>Theo tuyến</Text>
              </View>
            )}
          </View>
          <StatusBadge missionStatus={item.status} />
        </View>

        {priority && <Text style={[styles.kindBadgeText, { color: priority.color }]}>{priority.badge}</Text>}
        {situation.danger && (
          <View style={styles.dangerAlertBox}>
            <AlertTriangle size={16} color={THEME.colors.emergency.main} />
            <Text style={styles.dangerAlertText}>Cảnh báo: Có nguy cơ đe dọa tính mạng tức thời!</Text>
          </View>
        )}

        <Text style={styles.missionDesc} numberOfLines={2}>
          {situation.description || (item.mission_kind === 'DELIVERY'
            ? 'Nhiệm vụ tiếp tế được giao, chưa có mô tả chi tiết.'
            : 'Yêu cầu cứu trợ chưa có mô tả chi tiết.')}
        </Text>

        <View style={styles.cardBottomRow}>
          <View style={styles.metaItem}>
            <Users size={16} color={THEME.colors.text.secondary} />
            <Text style={styles.metaText}>
              {situation.people == null ? 'Chưa rõ số người' : `${situation.people} người`}
            </Text>
          </View>

          <View style={styles.actionPrompt}>
            <Text style={styles.actionPromptText}>Xem chi tiết</Text>
            <ChevronRight size={16} color={THEME.colors.primary.main} />
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <ScreenContainer
      title="Danh Sách Nhiệm Vụ"
      subtitle="Nhiệm vụ được giao cho đội của bạn"
      scrollable={false}
    >
      {/* CÁC TAB PHÂN LOẠI */}
      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'OFFERED' && styles.tabButtonActive]}
          onPress={() => {
            void Haptics.selectionAsync();
            setStatusFilter('');
            setActiveTab('OFFERED');
          }}
        >
          <Text style={[styles.tabText, activeTab === 'OFFERED' && styles.tabTextActive]}>Mới nhận</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'ACTIVE' && styles.tabButtonActive]}
          onPress={() => {
            void Haptics.selectionAsync();
            setStatusFilter('');
            setActiveTab('ACTIVE');
          }}
        >
          <Text style={[styles.tabText, activeTab === 'ACTIVE' && styles.tabTextActive]}>Đang thực hiện</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'COMPLETED' && styles.tabButtonActive]}
          onPress={() => {
            void Haptics.selectionAsync();
            setStatusFilter('');
            setActiveTab('COMPLETED');
          }}
        >
          <Text style={[styles.tabText, activeTab === 'COMPLETED' && styles.tabTextActive]}>Lịch sử</Text>
        </TouchableOpacity>
      </View>

      <SearchFilterBar
        value={searchInput}
        onChangeText={setSearchInput}
        onSubmit={() => setSearchTerm(searchInput.trim())}
        onClearText={() => setSearchTerm('')}
        placeholder="Tìm theo mã SOS hoặc tên đội..."
        maxLength={64}
        showFilterButton
        activeFilterCount={(statusFilter ? 1 : 0) + (hasActiveDateRange(dateRange) ? 1 : 0)}
        onPressFilter={() => setShowFilterSheet(true)}
        activeChips={[
          ...(statusFilter
            ? [
              {
                key: 'status',
                label: statusOptionsForTab.find((o) => o.value === statusFilter)?.label || statusFilter,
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

      {/* DANH SÁCH NHIỆM VỤ */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={THEME.colors.primary.main} />
          <Text style={styles.loadingText}>Đang tải danh sách nhiệm vụ...</Text>
        </View>
      ) : errorMessage ? (
        <View style={styles.emptyBox}>
          <Inbox size={48} color={THEME.colors.emergency.main} />
          <Text style={styles.emptyTitle}>Không thể tải nhiệm vụ</Text>
          <Text style={styles.emptySubtitle}>{errorMessage}</Text>
          <TouchableOpacity onPress={() => fetchMissions()} style={styles.retryButton}>
            <Text style={styles.retryButtonText}>Thử lại</Text>
          </TouchableOpacity>
        </View>
      ) : filteredMissions.length === 0 ? (
        <View style={styles.emptyBox}>
          <Inbox size={44} color={THEME.colors.text.muted} />
          <Text style={styles.emptyTitle}>{hasTeam === false ? 'Bạn chưa tham gia đội cứu hộ' : 'Chưa có nhiệm vụ nào'}</Text>
          <Text style={styles.emptySubtitle}>
            {hasTeam === false
              ? 'Danh sách nhiệm vụ chỉ dành cho thành viên của đội cứu hộ. Hãy liên hệ điều phối viên để được hướng dẫn tham gia đội.'
              : activeTab === 'OFFERED'
                ? 'Hiện tại không có nhiệm vụ mới đang chờ tiếp nhận.'
                : 'Không có nhiệm vụ trong mục này.'}
          </Text>
          {hasTeam !== false && hasMore ? (
            <TouchableOpacity
              style={styles.retryButton}
              onPress={() => cursor && fetchMissions(cursor, true)}
              disabled={loadingMore || !cursor}
            >
              {loadingMore ? <ActivityIndicator color={THEME.colors.primary.main} /> : <Text style={styles.retryButtonText}>Tải thêm</Text>}
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
        <FlatList
          data={filteredMissions}
          keyExtractor={(item) => item.id}
          renderItem={renderMissionItem}
          contentContainerStyle={{ paddingBottom: 20 }}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[THEME.colors.primary.main]}
            />
          }
          onEndReached={() => {
            if (!loadMoreError) handleLoadMore();
          }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            <ListPaginationFooter
              hasMore={hasMore}
              loadingMore={loadingMore}
              error={loadMoreError}
              itemCount={filteredMissions.length}
              noun="nhiệm vụ"
              onLoadMore={handleLoadMore}
            />
          }
        />
      )}

      <FilterBottomSheet
        visible={showFilterSheet}
        title="Lọc nhiệm vụ"
        sections={
          activeTab === 'OFFERED'
            ? []
            : [
              {
                key: 'status',
                title: 'Trạng thái nhiệm vụ',
                options: statusOptionsForTab,
              },
            ]
        }
        values={{ status: statusFilter }}
        enableDateFilter
        dateFilterTitle="Ngày giao nhiệm vụ"
        dateRange={dateRange}
        onApply={(next, nextDate) => {
          setStatusFilter((next.status ?? '') as MissionStatus | '');
          setDateRange(nextDate);
        }}
        onClose={() => setShowFilterSheet(false)}
      />
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.surface.border,
    padding: 4,
    borderRadius: 12,
    marginBottom: 14,
  },
  tabButton: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 9,
  },
  tabButtonActive: {
    backgroundColor: THEME.colors.surface.card,
    ...THEME.shadows.sm,
  },
  tabText: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
  },
  tabTextActive: {
    color: THEME.colors.primary.main,
    fontWeight: '800',
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  searchInput: {
    backgroundColor: THEME.colors.surface.card,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 44,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
  },
  searchBtn: {
    paddingHorizontal: 15,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 10,
    backgroundColor: THEME.colors.primary.main,
  },
  searchBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  clearBtn: {
    paddingHorizontal: 12,
    minHeight: 44,
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    backgroundColor: THEME.colors.surface.card,
  },
  clearBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
  },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    backgroundColor: THEME.colors.primary.bg,
  },
  filterBtnActive: {
    backgroundColor: THEME.colors.primary.main,
    borderColor: THEME.colors.primary.main,
  },
  filterBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  filterBtnTextActive: {
    color: '#FFFFFF',
  },
  missionCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  cardTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  categoryBadge: {
    backgroundColor: THEME.colors.surface.background,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  kindBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  kindBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  categoryText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  dangerAlertBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.emergency.bg,
    padding: 8,
    borderRadius: 8,
    marginVertical: 6,
  },
  dangerAlertText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.colors.emergency.dark,
    marginLeft: 6,
  },
  missionDesc: {
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
    lineHeight: 20,
    marginTop: 4,
    marginBottom: 12,
  },
  cardBottomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
    paddingTop: 10,
  },
  metaItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metaText: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    fontWeight: '600',
    marginLeft: 6,
  },
  actionPrompt: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  actionPromptText: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.primary.main,
    fontWeight: '700',
    marginRight: 2,
  },
  centerBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.secondary,
    marginTop: 10,
  },
  emptyBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
  },
  emptyArt: {
    width: 112,
    height: 112,
    borderRadius: 24,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    marginBottom: 4,
    ...THEME.shadows.md,
  },
  emptyTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 18,
  },
  retryButton: {
    alignSelf: 'center',
    backgroundColor: THEME.colors.primary.bg,
    borderRadius: 8,
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginTop: 12,
  },
  retryButtonText: {
    color: THEME.colors.primary.main,
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
  },
});
