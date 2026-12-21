import React, { useState, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  FlatList,
  Modal,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { Alert } from '../../../components/common/AppAlert';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBackOrHome } from '../../../navigation/back';
import { queueTrackingCodeForNavigation } from '../../../navigation/trackingCodeHandoff';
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
import { refreshUnreadCount, updateUnreadCount, useNoticeRevision, useUnreadCount } from '../../../store/noticeCount';
import { getApiErrorMessage } from '../../../api/client';
import { useAuthStore } from '../../../store/authStore';
import { NoticeItem } from '../../../types/api';
import { formatNoticeDisplay } from '../../../constants/labels';
import { THEME } from '../../../constants/theme';
import { isValidTrackingCode } from '../../../utils/formValidation';
import { Bell, AlertCircle, CheckCircle2, ChevronRight, RefreshCw } from 'lucide-react-native';

export const NoticesScreen: React.FC = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const refreshMe = useAuthStore((s) => s.refreshMe);
  const isVolunteerOrLeader = useAuthStore((s) => s.isVolunteerOrLeader);
  const usesIntakeHome = useAuthStore((s) => s.usesIntakeHome);
  const [invitationBusy, setInvitationBusy] = useState(false);
  const [markingAllRead, setMarkingAllRead] = useState(false);
  const userId = useAuthStore(state => state.user?.id);
  const unreadCount = useUnreadCount(userId);
  const noticeRevision = useNoticeRevision(userId);
  const [revision, setRevision] = useState(0);

  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [filterUnread, setFilterUnread] = useState<boolean>(false);
  const [dateRange, setDateRange] = useState<DateRangeFilter>(EMPTY_DATE_RANGE);
  const [showFilterSheet, setShowFilterSheet] = useState<boolean>(false);
  const [searchInput, setSearchInput] = useState<string>('');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedNotice, setSelectedNotice] = useState<NoticeItem | null>(null);
  const lastLoadedRevision = useRef<{ userId: string; revision: number; noticeRevision: number } | null>(null);
  const requestGeneration = useRef(0);
  const [cursor, setCursor] = useState<string | undefined>();
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);

  const fetchNotices = useCallback(async (nextCursor?: string, append = false, retainContent = false) => {
    const generation = ++requestGeneration.current;
    setErrorMessage(null);
    setLoadMoreError(null);
    if (append) setLoadingMore(true);
    else {
      if (!retainContent) {
        setCursor(undefined);
        setLoading(true);
        setNotices([]);
      }
    }
    try {
      const res = await ResponseApi.getNotices(
        filterUnread ? true : undefined,
        MOBILE_PAGE_SIZE,
        nextCursor,
        searchTerm || undefined,
      );
      if (generation !== requestGeneration.current) return;
      setNotices((current) => append
        ? [...current, ...res.items.filter((item) => !current.some((existing) => existing.id === item.id))]
        : res.items || []);
      setCursor(res.cursor);
      setHasMore(res.more);
      updateUnreadCount(userId, res.unread_count ?? 0);
    } catch (error) {
      if (generation !== requestGeneration.current) return;
      const message = getApiErrorMessage(error, 'Không thể tải danh sách thông báo. Vui lòng thử lại.');
      if (append) setLoadMoreError(message);
      else setErrorMessage(message);
    } finally {
      if (generation === requestGeneration.current) {
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    }
  }, [filterUnread, searchTerm, userId]);

  useFocusEffect(
    useCallback(() => {
      if (!userId) return;
      const retain = lastLoadedRevision.current?.userId === userId && lastLoadedRevision.current.revision === revision;
      lastLoadedRevision.current = { userId, revision, noticeRevision };
      void fetchNotices(undefined, false, retain);
    }, [fetchNotices, userId, revision, noticeRevision]),
  );

  const onRefresh = () => {
    setRefreshing(true);
    void fetchNotices(undefined, false, true);
  };

  const loadMoreNotices = () => {
    if (!loading && !refreshing && !loadingMore && !markingAllRead && hasMore && cursor) {
      void fetchNotices(cursor, true);
    }
  };

  const handleMarkAllRead = async () => {
    if (markingAllRead || unreadCount === 0) return;
    setMarkingAllRead(true);
    try {
      await ResponseApi.markAllNoticesRead();
      updateUnreadCount(userId, 0);
      setRevision((value) => value + 1);
    } catch (error) {
      Alert.alert('Chưa thể đánh dấu đã đọc', getApiErrorMessage(error, 'Vui lòng thử lại.'));
    } finally {
      setMarkingAllRead(false);
    }
  };

  const handleRespondInvitation = async (notice: NoticeItem, action: 'accept' | 'decline') => {
    const invitationId = typeof notice.payload?.invitation_id === 'string' ? notice.payload.invitation_id : '';
    if (!invitationId || invitationBusy) return;
    setInvitationBusy(true);
    try {
      if (action === 'accept') {
        await ResponseApi.acceptTeamInvitation(invitationId);
      } else {
        await ResponseApi.declineTeamInvitation(invitationId);
      }
      const nextStatus = action === 'accept' ? 'ACCEPTED' : 'DECLINED';
      const nowIso = new Date().toISOString();
      setNotices((prev) =>
        filterUnread
          ? prev.filter((item) => item.id !== notice.id)
          : prev.map((item) =>
              item.id === notice.id
                ? { ...item, read_at: item.read_at || nowIso, payload: { ...item.payload, status: nextStatus } }
                : item,
            ),
      );
      setSelectedNotice((cur) =>
        cur && cur.id === notice.id
          ? { ...cur, read_at: cur.read_at || nowIso, payload: { ...cur.payload, status: nextStatus } }
          : cur,
      );
      if (action === 'accept') {
        await refreshMe().catch(() => undefined);
        const teamName = typeof notice.payload?.team_name === 'string' ? notice.payload.team_name : 'đội cứu hộ';
        Alert.alert('Đã gia nhập đội', `Bạn đã gia nhập ${teamName} và được cấp quyền Tình nguyện viên.`);
      } else {
        Alert.alert('Đã từ chối', 'Bạn đã từ chối lời mời gia nhập đội cứu hộ.');
      }
    } catch (error) {
      Alert.alert('Không thể phản hồi', getApiErrorMessage(error, 'Vui lòng thử lại sau.'));
    } finally {
      setInvitationBusy(false);
    }
  };

  const handleOpenNotice = async (notice: NoticeItem) => {
    setSelectedNotice(notice);
    if (!notice.read_at) {
      try {
        const result = await ResponseApi.markNoticeRead(notice.id);
        const readAt = result?.read_at || new Date().toISOString();
        setNotices((prev) => filterUnread
          ? prev.filter((item) => item.id !== notice.id)
          : prev.map((item) => item.id === notice.id
            ? { ...item, read_at: readAt }
            : item));
        if (userId) void refreshUnreadCount(userId);
      } catch (error) {
        Alert.alert('Chưa thể đánh dấu đã đọc', getApiErrorMessage(error, 'Vui lòng thử lại.'));
      }
    }
  };

  const visibleNotices = notices.filter((item) => matchesDateRange(item.created_at, dateRange));

  return (
    <ScreenContainer
      title="Thông Báo Khẩn"
      subtitle="Từ Ban Chỉ Huy Điều Phối Cứu Trợ"
      onBack={!isVolunteerOrLeader() && !usesIntakeHome() && router.canGoBack() ? () => goBackOrHome(router) : undefined}
      scrollable={false}
      headerRight={
        <TouchableOpacity onPress={onRefresh} style={styles.refreshBtn}>
          <RefreshCw size={20} color={THEME.colors.primary.main} />
        </TouchableOpacity>
      }
    >
      {/* THANH TÌM KIẾM & BỘ LỌC THÔNG BÁO */}
      <SearchFilterBar
        value={searchInput}
        onChangeText={setSearchInput}
        onSubmit={() => setSearchTerm(searchInput.trim())}
        onClearText={() => setSearchTerm('')}
        placeholder="Tìm thông báo theo mã SOS..."
        maxLength={32}
        autoCapitalize="characters"
        showFilterButton
        activeFilterCount={(filterUnread ? 1 : 0) + (hasActiveDateRange(dateRange) ? 1 : 0)}
        onPressFilter={() => setShowFilterSheet(true)}
        activeChips={[
          ...(filterUnread
            ? [{ key: 'unread', label: 'Chỉ chưa đọc', onRemove: () => setFilterUnread(false) }]
            : []),
          ...(formatDateRangeLabel(dateRange)
            ? [{ key: 'date', label: `Ngày: ${formatDateRangeLabel(dateRange)}`, onRemove: () => setDateRange(EMPTY_DATE_RANGE) }]
            : []),
        ]}
        onClearAllFilters={() => {
          setFilterUnread(false);
          setDateRange(EMPTY_DATE_RANGE);
        }}
      />

      {unreadCount > 0 && (
        <View style={styles.loadMoreContainer}>
          <TouchableOpacity
            style={styles.loadMoreButton}
            accessibilityRole="button"
            disabled={markingAllRead}
            onPress={() => void handleMarkAllRead()}
          >
            <Text style={styles.loadMoreText}>
              {markingAllRead ? 'Đang đánh dấu…' : 'Đánh dấu tất cả đã đọc'}
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* DANH SÁCH THÔNG BÁO */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={THEME.colors.primary.main} />
          <Text style={styles.loadingText}>Đang tải thông báo từ ban chỉ huy...</Text>
        </View>
      ) : errorMessage && notices.length === 0 ? (
        <View style={styles.emptyCard}>
          <AlertCircle size={48} color={THEME.colors.emergency.main} />
          <Text style={styles.emptyTitle}>Không thể tải thông báo</Text>
          <Text style={styles.emptySubtitle}>{errorMessage}</Text>
          <TouchableOpacity style={styles.loadMoreButton} onPress={() => void fetchNotices()} accessibilityRole="button">
            <Text style={styles.loadMoreText}>Thử tải lại</Text>
          </TouchableOpacity>
        </View>
      ) : visibleNotices.length === 0 && !hasMore && !loadMoreError ? (
        <View style={styles.emptyCard}>
          <Bell size={44} color={THEME.colors.text.muted} />
          <Text style={styles.emptyTitle}>Chưa có thông báo phù hợp</Text>
          <Text style={styles.emptySubtitle}>
            Các cập nhật về hồ sơ cứu trợ và nhiệm vụ của đội sẽ hiển thị tại đây.
          </Text>
        </View>
      ) : (
        <FlatList
          style={{ flex: 1 }}
          data={visibleNotices}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ListEmptyComponent={hasMore ? (
            <Text style={styles.emptySubtitle}>Chưa có thông báo phù hợp trong các trang đã tải. Hãy tải thêm để xem thông báo cũ hơn.</Text>
          ) : undefined}
          keyExtractor={(item) => item.id}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} colors={[THEME.colors.primary.main]} />}
          ListHeaderComponent={errorMessage ? <Text style={styles.loadMoreError}>{errorMessage}</Text> : undefined}
          onEndReached={() => {
            if (!loadMoreError) loadMoreNotices();
          }}
          onEndReachedThreshold={0.4}
          renderItem={({ item }) => {
            const isUnread = !item.read_at;
            const formatted = formatNoticeDisplay(item);
            const title = formatted.title;
            const message = formatted.message;

            return (
              <TouchableOpacity
                style={[styles.noticeCard, isUnread && styles.noticeCardUnread]}
                onPress={() => handleOpenNotice(item)}
                activeOpacity={0.8}
              >
                <View style={styles.noticeIconBox}>
                  {isUnread ? (
                    <AlertCircle size={22} color={THEME.colors.emergency.main} />
                  ) : (
                    <CheckCircle2 size={22} color={THEME.colors.text.muted} />
                  )}
                </View>

                <View style={styles.noticeContent}>
                  <View style={styles.noticeTitleRow}>
                    <Text
                      style={[styles.noticeTitle, isUnread && styles.noticeTitleBold]}
                      numberOfLines={1}
                    >
                      {title}
                    </Text>
                    {isUnread && <View style={styles.unreadDot} />}
                  </View>

                  {message ? (
                    <Text style={styles.noticeSnippet} numberOfLines={2}>
                      {message}
                    </Text>
                  ) : null}

                  <Text style={styles.noticeTime}>
                    {new Date(item.created_at).toLocaleDateString('vi-VN')}{' '}
                    {new Date(item.created_at).toLocaleTimeString('vi-VN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </Text>
                </View>

                <ChevronRight size={18} color={THEME.colors.text.muted} />
              </TouchableOpacity>
            );
          }}
          ListFooterComponent={
            <ListPaginationFooter
              hasMore={hasMore}
              loadingMore={loadingMore}
              error={loadMoreError}
              itemCount={visibleNotices.length}
              noun="thông báo"
              onLoadMore={loadMoreNotices}
            />
          }
        />
      )}

      {/* MODAL CHI TIẾT THÔNG BÁO */}
      <Modal visible={!!selectedNotice} transparent={true} animationType="slide" statusBarTranslucent onRequestClose={() => setSelectedNotice(null)}>
        <View style={styles.modalOverlay}>
          {(() => {
            const formatted = selectedNotice ? formatNoticeDisplay(selectedNotice) : null;
            const noticeCode = selectedNotice?.payload?.tracking_code;
            const isOwnReportNotice = selectedNotice?.notice_type?.startsWith('REQUEST_');
            const trackingCode = typeof noticeCode === 'string' && isValidTrackingCode(noticeCode) &&
              (isOwnReportNotice || !formatted?.missionId || !isVolunteerOrLeader()) ? noticeCode : undefined;
            const missionId = trackingCode ? undefined : formatted?.missionId;
            const hasDestination = Boolean(missionId || trackingCode);
            return (
              <View style={[styles.modalContent, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
                <View style={styles.modalHeader}>
                  <View style={styles.modalHeaderLeft}>
                    <Bell size={22} color={THEME.colors.primary.main} />
                    <Text style={styles.modalTitle} numberOfLines={1}>
                      {formatted?.title || 'Chi Tiết Thông Báo'}
                    </Text>
                  </View>
                </View>

                <Text style={styles.modalTime}>
                  Thời gian:{' '}
                  {selectedNotice?.created_at
                    ? new Date(selectedNotice.created_at).toLocaleString('vi-VN')
                    : ''}
                </Text>

                <ScrollView style={[styles.modalBody, { flexGrow: 0 }]}>
                  <Text selectable style={styles.modalMessageText}>
                    {formatted?.message || 'Không có nội dung chi tiết.'}
                  </Text>
                </ScrollView>

                {formatted?.invitationId && formatted.invitationStatus === 'PENDING' && selectedNotice ? (
                  <View style={{ gap: 8, marginBottom: 8 }}>
                    <TouchableOpacity
                      style={styles.modalPrimaryActionButton}
                      disabled={invitationBusy}
                      onPress={() => void handleRespondInvitation(selectedNotice, 'accept')}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.modalCloseButtonText}>
                        {invitationBusy ? 'Đang xử lý…' : 'Đồng ý gia nhập đội'}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.modalSecondaryButton}
                      disabled={invitationBusy}
                      onPress={() => void handleRespondInvitation(selectedNotice, 'decline')}
                      activeOpacity={0.85}
                    >
                      <Text style={styles.modalSecondaryButtonText}>Từ chối</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                {hasDestination ? (
                  <TouchableOpacity
                    style={styles.modalPrimaryActionButton}
                    onPress={() => {
                      setSelectedNotice(null);
                      if (trackingCode) {
                        queueTrackingCodeForNavigation(trackingCode);
                        router.push('/tracking');
                      } else if (missionId) {
                        router.push({ pathname: '/mission-detail', params: { missionId } });
                      }
                    }}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.modalCloseButtonText}>{trackingCode ? 'Xem tiến độ SOS' : 'Mở chi tiết nhiệm vụ'}</Text>
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  style={hasDestination ? styles.modalSecondaryButton : styles.modalCloseButton}
                  onPress={() => setSelectedNotice(null)}
                  activeOpacity={0.85}
                >
                  <Text style={hasDestination ? styles.modalSecondaryButtonText : styles.modalCloseButtonText}>
                    Đã Hiểu
                  </Text>
                </TouchableOpacity>
              </View>
            );
          })()}
        </View>
      </Modal>

      <FilterBottomSheet
        visible={showFilterSheet}
        title="Lọc thông báo"
        sections={[
          {
            key: 'unread',
            title: 'Trạng thái đọc',
            options: [
              { label: 'Tất cả thông báo', value: '' },
              { label: 'Chỉ thông báo chưa đọc', value: 'true' },
            ],
          },
        ]}
        values={{ unread: filterUnread ? 'true' : '' }}
        enableDateFilter
        dateFilterTitle="Ngày thông báo"
        dateRange={dateRange}
        onApply={(next, nextDate) => {
          setFilterUnread(next.unread === 'true');
          setDateRange(nextDate);
        }}
        onClose={() => setShowFilterSheet(false)}
      />
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  loadMoreContainer: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  loadMoreButton: {
    minHeight: 42,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  loadMoreText: {
    color: THEME.colors.primary.main,
    fontSize: 13,
    fontWeight: '700',
  },
  loadMoreError: {
    color: THEME.colors.emergency.main,
    fontSize: 13,
    textAlign: 'center',
    padding: 10,
  },
  refreshBtn: {
    padding: 6,
  },
  filterRow: {
    flexDirection: 'row',
    marginBottom: 10,
    gap: 8,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 14,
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
    paddingHorizontal: 16,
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
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: THEME.colors.surface.card,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  filterChipActive: {
    backgroundColor: THEME.colors.primary.main,
    borderColor: THEME.colors.primary.main,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.text.secondary,
  },
  filterTextActive: {
    color: '#FFFFFF',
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
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    marginTop: 16,
  },
  emptyArt: {
    width: 104,
    height: 104,
    borderRadius: 22,
    borderWidth: 3,
    borderColor: '#FFFFFF',
    marginBottom: 4,
    ...THEME.shadows.md,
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
  noticeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  noticeCardUnread: {
    backgroundColor: '#FFFFFF',
    borderColor: THEME.colors.emergency.border,
    borderLeftWidth: 4,
    borderLeftColor: THEME.colors.emergency.main,
  },
  noticeIconBox: {
    marginRight: 12,
  },
  noticeContent: {
    flex: 1,
    marginRight: 8,
  },
  noticeTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  noticeTitle: {
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
    fontWeight: '600',
    flex: 1,
  },
  noticeTitleBold: {
    fontWeight: '800',
    color: THEME.colors.emergency.dark,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: THEME.colors.emergency.main,
    marginLeft: 6,
  },
  noticeSnippet: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    lineHeight: 18,
    marginBottom: 4,
  },
  noticeTime: {
    fontSize: 10,
    color: THEME.colors.text.muted,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: THEME.colors.surface.card,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '80%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  modalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  modalTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    marginLeft: 8,
    flex: 1,
  },
  closeBtn: {
    padding: 4,
  },
  modalTime: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    marginTop: 8,
    marginBottom: 12,
  },
  modalBody: {
    maxHeight: 250,
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  modalMessageText: {
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
    lineHeight: 22,
  },
  modalPrimaryActionButton: {
    backgroundColor: THEME.colors.primary.main,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    ...THEME.shadows.sm,
  },
  modalSecondaryButton: {
    backgroundColor: THEME.colors.surface.background,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  modalSecondaryButtonText: {
    color: THEME.colors.text.secondary,
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
  },
  modalCloseButton: {
    backgroundColor: THEME.colors.primary.main,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
    ...THEME.shadows.sm,
  },
  modalCloseButtonText: {
    color: '#FFFFFF',
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '800',
  },
});
