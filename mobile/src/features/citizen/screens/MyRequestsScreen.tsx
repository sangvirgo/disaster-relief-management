import React, { useState, useCallback, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  Modal,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { Alert } from '../../../components/common/AppAlert';
import { useFocusEffect, useRouter } from 'expo-router';
import { goBackOrHome } from '../../../navigation/back';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import {
  DateRangeFilter,
  EMPTY_DATE_RANGE,
  FilterBottomSheet,
  formatDateRangeLabel,
  hasActiveDateRange,
  matchesDateRange,
} from '../../../components/common/FilterBottomSheet';
import { SearchFilterBar } from '../../../components/common/SearchFilterBar';
import { FormFieldError } from '../../../components/common/FormFieldError';
import { StatusBadge } from '../../../components/common/StatusBadge';
import { ListPaginationFooter, MOBILE_PAGE_SIZE } from '../../../components/common/ListPaginationFooter';
import { ResponseApi } from '../../../api/responseApi';
import { getApiErrorMessage, isApiErrorCode } from '../../../api/client';
import { MyRequestItem, RequestStatus } from '../../../types/api';
import { THEME } from '../../../constants/theme';
import { useKeyboardHeight } from '../../../hooks/useKeyboardHeight';
import {
  getTrackingCodeError,
  isValidTrackingCode,
} from '../../../utils/formValidation';
import { StorageService } from '../../../utils/secureStore';
import { queueTrackingCodeForNavigation } from '../../../navigation/trackingCodeHandoff';
import {
  ClipboardList,
  ChevronRight,
  Clock,
  Link2,
  AlertCircle,
  FileSearch,
} from 'lucide-react-native';

const REQUEST_STATUS_FILTERS: { label: string; value: RequestStatus | '' }[] = [
  { label: 'Tất cả', value: '' },
  { label: 'Đã gửi - Chờ tiếp nhận', value: 'SUBMITTED' },
  { label: 'Đang xác minh', value: 'VERIFYING' },
  { label: 'Đã xác minh', value: 'VERIFIED' },
  { label: 'Đã phân loại ưu tiên', value: 'TRIAGED' },
  { label: 'Đang điều phối', value: 'DISPATCHED' },
  { label: 'Đang ứng cứu', value: 'IN_PROGRESS' },
  { label: 'Đang chốt nghiệm thu', value: 'RESOLVING' },
  { label: 'Cứu hộ hoàn tất', value: 'RESOLVED' },
  { label: 'Đã đóng', value: 'CLOSED' },
  { label: 'Từ chối tiếp nhận', value: 'REJECTED' },
  { label: 'Trùng lặp', value: 'DUPLICATE' },
  { label: 'Đã hủy', value: 'CANCELLED' },
];

export const MyRequestsScreen: React.FC = () => {
  const router = useRouter();
  const keyboardHeight = useKeyboardHeight();
  const modalKeyboardOffset = Platform.OS === 'android' ? keyboardHeight : 0;
  const [items, setItems] = useState<MyRequestItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const requestGeneration = useRef(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | undefined>();
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [searchInput, setSearchInput] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<RequestStatus | ''>('');
  const [dateRange, setDateRange] = useState<DateRangeFilter>(EMPTY_DATE_RANGE);
  const [showFilterSheet, setShowFilterSheet] = useState(false);

  // Modal gắn yêu cầu ẩn danh vào tài khoản
  const [showClaimModal, setShowClaimModal] = useState<boolean>(false);
  const [claimTrackingCode, setClaimTrackingCode] = useState<string>('');
  const [claimErrors, setClaimErrors] = useState<Record<string, string | undefined>>({});
  const [claimCheck, setClaimCheck] = useState<{ code: string; canClaim: boolean; error?: string } | null>(null);
  const [isClaiming, setIsClaiming] = useState<boolean>(false);
  const checkedClaim = claimCheck?.code === claimTrackingCode ? claimCheck : null;

  useEffect(() => {
    if (!showClaimModal || !isValidTrackingCode(claimTrackingCode)) return;
    let active = true;
    const timeout = setTimeout(async () => {
      try {
        const result = await ResponseApi.trackRequest(claimTrackingCode);
        if (active) setClaimCheck({ code: claimTrackingCode, canClaim: result.can_claim });
      } catch (error) {
        if (active) setClaimCheck({
          code: claimTrackingCode, canClaim: false,
          error: getApiErrorMessage(error, 'Không thể kiểm tra mã tra cứu. Vui lòng thử lại.'),
        });
      }
    }, 350);
    return () => { active = false; clearTimeout(timeout); };
  }, [claimTrackingCode, showClaimModal]);

  const fetchMyRequests = useCallback(async (nextCursor?: string, append = false, retainContent = false) => {
    const generation = ++requestGeneration.current;
    setErrorMsg(null);
    setLoadMoreError(null);
    if (append) setLoadingMore(true);
    else if (!retainContent) setLoading(true);
    try {
      const result = await ResponseApi.getMyRequests(
        MOBILE_PAGE_SIZE,
        nextCursor,
        searchTerm || undefined,
        statusFilter || undefined,
      );
      if (generation !== requestGeneration.current) return;
      setItems((current) => append
        ? [...current, ...result.items.filter((item) => !current.some((existing) => existing.id === item.id))]
        : result.items || []);
      setCursor(result.cursor);
      setHasMore(result.more);
    } catch (err: any) {
      if (generation !== requestGeneration.current) return;
      const message = getApiErrorMessage(err, 'Không thể tải danh sách yêu cầu. Vui lòng thử lại.');
      if (append) setLoadMoreError(message);
      else if (retainContent) Alert.alert('Không thể cập nhật danh sách', message);
      else setErrorMsg(message);
    } finally {
      if (generation === requestGeneration.current) {
        setLoading(false);
        setRefreshing(false);
        setLoadingMore(false);
      }
    }
  }, [searchTerm, statusFilter]);

  const hasLoadedOnce = useRef(false);

  useFocusEffect(
    useCallback(() => {
      const retain = hasLoadedOnce.current;
      hasLoadedOnce.current = true;
      void fetchMyRequests(undefined, false, retain);
    }, [fetchMyRequests]),
  );

  const onRefresh = () => {
    setRefreshing(true);
    fetchMyRequests(undefined, false, true);
  };

  const loadMoreRequests = () => {
    if (!loading && !refreshing && !loadingMore && hasMore && cursor) {
      void fetchMyRequests(cursor, true);
    }
  };

  const submitSearch = () => {
    const nextTerm = searchInput.trim();
    setItems([]);
    setCursor(undefined);
    if (nextTerm === searchTerm) void fetchMyRequests();
    else setSearchTerm(nextTerm);
  };

  const clearSearch = () => {
    setSearchInput('');
    setItems([]);
    setCursor(undefined);
    if (!searchTerm) void fetchMyRequests();
    else setSearchTerm('');
  };

  const handleClaim = async () => {
    if (!checkedClaim?.canClaim || isClaiming) return;
    const code = checkedClaim.code;

    setIsClaiming(true);
    try {
      const claimed = await ResponseApi.claimRequest(code);
      try {
        await StorageService.deleteLegacyGuestTrackingSecret(claimed.tracking_code || code);
      } catch {
        // Claiming succeeded; a local cleanup failure must not change that result.
      }
      Alert.alert(
        'Gắn yêu cầu thành công',
        `Yêu cầu cứu hộ ${code} đã được gắn chính thức vào tài khoản của bạn.`
      );
      setClaimTrackingCode('');
      setClaimErrors({});
      setShowClaimModal(false);
      fetchMyRequests(undefined, false, true);
    } catch (err: any) {
      if (isApiErrorCode(err, 'ALREADY_CLAIMED')) setClaimCheck({ code, canClaim: false });
      else Alert.alert('Lỗi', getApiErrorMessage(err, 'Không thể gắn yêu cầu. Vui lòng kiểm tra lại mã tra cứu.'));
    } finally {
      setIsClaiming(false);
    }
  };

  const renderItem = ({ item }: { item: MyRequestItem }) => {
    const formattedDate = new Date(item.received_at).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });

    return (
      <TouchableOpacity
        style={styles.card}
        onPress={() => {
          queueTrackingCodeForNavigation(item.tracking_code);
          router.push('/tracking');
        }}
        activeOpacity={0.8}
      >
        <View style={styles.cardHeader}>
          <View style={styles.codeRow}>
            <FileSearch size={18} color={THEME.colors.primary.main} />
            <Text style={styles.codeText}>{item.tracking_code}</Text>
          </View>
          <StatusBadge status={item.status} />
        </View>

        {item.rescue_progress && (item.rescue_progress.active > 0 || item.rescue_progress.completed > 0) ? (
          <Text style={styles.progressSummaryText}>
            {item.rescue_progress.active > 0 ? `Đang ứng cứu: ${item.rescue_progress.active} đội` : ''}
            {item.rescue_progress.active > 0 && item.rescue_progress.completed > 0 ? ' · ' : ''}
            {item.rescue_progress.completed > 0 ? `Hoàn thành: ${item.rescue_progress.completed}` : ''}
          </Text>
        ) : null}

        <View style={styles.cardFooter}>
          <View style={styles.timeRow}>
            <Clock size={14} color={THEME.colors.text.muted} />
            <Text style={styles.timeText}>Đã gửi lúc: {formattedDate}</Text>
          </View>
          <View style={styles.actionRow}>
            <Text style={styles.viewDetailText}>Xem tiến độ</Text>
            <ChevronRight size={16} color={THEME.colors.primary.main} />
          </View>
        </View>
      </TouchableOpacity>
    );
  };

  return (
    <ScreenContainer
      title="Yêu Cầu Cứu Trợ Của Tôi"
      scrollable={false}
      onBack={() => goBackOrHome(router)}
    >
      {/* Nút gắn yêu cầu ẩn danh vào tài khoản */}
      <TouchableOpacity
        style={styles.claimButton}
        onPress={() => {
          setClaimErrors({});
          setClaimCheck(null);
          setShowClaimModal(true);
        }}
        activeOpacity={0.8}
      >
        <Link2 size={18} color={THEME.colors.primary.main} style={{ marginRight: 8 }} />
        <Text style={styles.claimButtonText}>Gắn yêu cầu cứu trợ ẩn danh vào tài khoản</Text>
      </TouchableOpacity>

      <SearchFilterBar
        value={searchInput}
        onChangeText={setSearchInput}
        onSubmit={submitSearch}
        onClearText={clearSearch}
        placeholder="Tìm theo mã SOS hoặc số điện thoại..."
        maxLength={32}
        disabled={loading && !refreshing}
        showFilterButton
        activeFilterCount={(statusFilter ? 1 : 0) + (hasActiveDateRange(dateRange) ? 1 : 0)}
        onPressFilter={() => setShowFilterSheet(true)}
        activeChips={[
          ...(statusFilter
            ? [
              {
                key: 'status',
                label: `Trạng thái: ${REQUEST_STATUS_FILTERS.find((f) => f.value === statusFilter)?.label || statusFilter}`,
                onRemove: () => {
                  setItems([]);
                  setCursor(undefined);
                  setStatusFilter('');
                },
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
          setItems([]);
          setCursor(undefined);
          setStatusFilter('');
          setDateRange(EMPTY_DATE_RANGE);
        }}
      />

      {loading ? (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={THEME.colors.primary.main} />
          <Text style={styles.loadingText}>Đang tải danh sách yêu cầu...</Text>
        </View>
      ) : errorMsg ? (
        <View style={styles.centerContainer}>
          <AlertCircle size={44} color={THEME.colors.emergency.main} />
          <Text style={styles.errorText}>{errorMsg}</Text>
          <TouchableOpacity style={styles.retryButton} onPress={() => void fetchMyRequests()}>
            <Text style={styles.retryText}>Thử lại</Text>
          </TouchableOpacity>
        </View>
      ) : items.filter((item) => matchesDateRange(item.received_at, dateRange)).length === 0 && !hasMore && !loadMoreError ? (
        <View style={styles.emptyContainer}>
          <ClipboardList size={56} color={THEME.colors.text.muted} />
          {searchTerm || statusFilter || hasActiveDateRange(dateRange) ? (
            <>
              <Text style={styles.emptyTitle}>Không tìm thấy SOS phù hợp</Text>
              <Text style={styles.emptyDesc}>Hãy kiểm tra lại từ khóa hoặc bộ lọc đang chọn.</Text>
              <TouchableOpacity
                style={styles.clearSearchButton}
                onPress={() => {
                  setStatusFilter('');
                  setDateRange(EMPTY_DATE_RANGE);
                  clearSearch();
                }}
                accessibilityRole="button"
              >
                <Text style={styles.clearSearchText}>Xóa tất cả bộ lọc</Text>
              </TouchableOpacity>
            </>
          ) : (
            <>
              <Text style={styles.emptyTitle}>Chưa có yêu cầu cứu trợ nào</Text>
              <Text style={styles.emptyDesc}>
                Các yêu cầu cứu nạn bản thân hoặc báo hộ người thân khi đăng nhập sẽ hiển thị tại đây để bạn tiện theo dõi.
              </Text>
              <TouchableOpacity
                style={styles.createSOSButton}
                onPress={() => router.replace('/')}
                activeOpacity={0.85}
              >
                <Text style={styles.createSOSText}>GỬI YÊU CẦU CỨU NẠN NGAY</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      ) : (
        <FlatList
          data={items.filter((item) => matchesDateRange(item.received_at, dateRange))}
          ListEmptyComponent={hasMore ? (
            <Text style={styles.emptyDesc}>Chưa có SOS phù hợp trong các trang đã tải. Hãy tải thêm để xem các hồ sơ cũ hơn.</Text>
          ) : undefined}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={onRefresh}
              colors={[THEME.colors.primary.main]}
            />
          }
          contentContainerStyle={{ paddingBottom: 24 }}
          showsVerticalScrollIndicator={false}
          onEndReached={() => {
            if (!loadMoreError) loadMoreRequests();
          }}
          onEndReachedThreshold={0.4}
          ListFooterComponent={
            <ListPaginationFooter
              hasMore={hasMore}
              loadingMore={loadingMore}
              error={loadMoreError}
              itemCount={items.filter((item) => matchesDateRange(item.received_at, dateRange)).length}
              noun="yêu cầu"
              onLoadMore={loadMoreRequests}
            />
          }
        />
      )}

      {/* Modal gắn yêu cầu */}
      <Modal
        visible={showClaimModal}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => {
          if (!isClaiming) setShowClaimModal(false);
        }}
      >
        <KeyboardAvoidingView
          style={[styles.modalOverlay, modalKeyboardOffset > 0 ? { paddingBottom: modalKeyboardOffset } : null]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={0}
        >
          <ScrollView
            style={styles.modalScroll}
            contentContainerStyle={styles.modalScrollContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            showsVerticalScrollIndicator={false}
          >
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>GẮN YÊU CẦU ẨN DANH</Text>
            <Text style={styles.modalSubtitle}>
              Nếu bạn đã từng gửi yêu cầu cứu nạn khi chưa đăng nhập, hãy nhập mã tra cứu để liên kết vào tài khoản.
            </Text>

            <View style={styles.modalInputGroup}>
              <CompactTextInput
                label="Mã tra cứu"
                required
                style={styles.modalTextInput}
                placeholder="Ví dụ: 9K8J7H6G5F"
                placeholderTextColor={THEME.colors.text.muted}
                value={claimTrackingCode}
                onChangeText={(value) => {
                  const code = value.trim().toUpperCase();
                  if (code !== claimTrackingCode) setClaimCheck(null);
                  setClaimTrackingCode(code);
                  setClaimErrors((current) => ({
                    ...current,
                    trackingCode: getTrackingCodeError(code),
                  }));
                }}
                onBlur={() => {
                  setClaimErrors((current) => ({
                    ...current,
                    trackingCode: !claimTrackingCode.trim()
                      ? 'Mã tra cứu là bắt buộc.'
                      : getTrackingCodeError(claimTrackingCode),
                  }));
                }}
                autoCapitalize="characters"
                editable={!isClaiming}
              />
              <FormFieldError message={claimErrors.trackingCode ?? (checkedClaim && !checkedClaim.canClaim
                ? checkedClaim.error ?? 'Không thể gắn yêu cầu này vào tài khoản.' : undefined)} />
              {isValidTrackingCode(claimTrackingCode) && !checkedClaim &&
                <Text accessibilityLiveRegion="polite">Đang kiểm tra mã tra cứu…</Text>}
            </View>

            <View style={styles.modalButtonRow}>
              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={() => setShowClaimModal(false)}
                disabled={isClaiming}
              >
                <Text style={styles.modalCancelText}>HỦY BỎ</Text>
              </TouchableOpacity>
              {checkedClaim?.canClaim && <TouchableOpacity
                style={[styles.modalSubmitButton, isClaiming && { opacity: 0.6 }]}
                onPress={handleClaim}
                disabled={isClaiming}
              >
                {isClaiming ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSubmitText}>LIÊN KẾT NGAY</Text>
                )}
              </TouchableOpacity>}
            </View>
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      <FilterBottomSheet
        visible={showFilterSheet}
        title="Lọc yêu cầu cứu trợ"
        sections={[
          {
            key: 'status',
            title: 'Trạng thái xử lý',
            options: REQUEST_STATUS_FILTERS,
          },
        ]}
        values={{ status: statusFilter }}
        enableDateFilter
        dateFilterTitle="Ngày gửi yêu cầu"
        dateRange={dateRange}
        onApply={(next, nextDate) => {
          setDateRange(nextDate);
          const nextStatus = (next.status ?? '') as RequestStatus | '';
          if (nextStatus === statusFilter) return;
          setItems([]);
          setCursor(undefined);
          setStatusFilter(nextStatus);
        }}
        onClose={() => setShowFilterSheet(false)}
      />
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  claimButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.primary.bg,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    paddingVertical: 10,
    borderRadius: 12,
    marginBottom: 14,
  },
  claimButtonText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  searchGroup: {
    marginBottom: 8,
  },
  searchInput: {
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: THEME.colors.text.primary,
  },
  searchActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 8,
  },
  searchButton: {
    paddingHorizontal: 16,
    paddingVertical: 9,
    borderRadius: 8,
    backgroundColor: THEME.colors.primary.main,
  },
  searchButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  clearSearchButton: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  clearSearchText: {
    fontSize: 13,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    backgroundColor: THEME.colors.primary.bg,
  },
  filterButtonActive: {
    backgroundColor: THEME.colors.primary.main,
    borderColor: THEME.colors.primary.main,
  },
  filterButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  filterButtonTextActive: {
    color: '#FFFFFF',
  },
  activeFilterPill: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: THEME.colors.primary.bg,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
  },
  activeFilterPillText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.primary.dark,
  },
  statusFilterRow: {
    gap: 8,
    paddingTop: 2,
    paddingBottom: 4,
  },
  statusFilterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: THEME.colors.surface.card,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  statusFilterChipActive: {
    backgroundColor: THEME.colors.primary.main,
    borderColor: THEME.colors.primary.main,
  },
  statusFilterText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
  },
  statusFilterTextActive: {
    color: '#FFFFFF',
  },
  progressSummaryText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.primary.dark,
    marginTop: 8,
  },
  loadMoreButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
  },
  loadMoreText: {
    color: THEME.colors.primary.main,
    fontSize: 13,
    fontWeight: '700',
  },
  card: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    marginBottom: 10,
    ...THEME.shadows.sm,
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  codeText: {
    fontSize: 14,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    marginLeft: 6,
    letterSpacing: 0.5,
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  timeText: {
    fontSize: 11,
    color: THEME.colors.text.muted,
    marginLeft: 4,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  viewDetailText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primary.main,
    marginRight: 2,
  },
  centerContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
  },
  loadingText: {
    marginTop: 12,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.secondary,
  },
  errorText: {
    marginTop: 12,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.emergency.main,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  retryButton: {
    marginTop: 16,
    paddingHorizontal: 20,
    paddingVertical: 8,
    backgroundColor: THEME.colors.primary.main,
    borderRadius: 8,
  },
  retryText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  emptyContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  emptyTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    marginTop: 16,
  },
  emptyDesc: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    color: THEME.colors.text.secondary,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  createSOSButton: {
    marginTop: 20,
    backgroundColor: THEME.colors.emergency.main,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
  },
  createSOSText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 13,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 20,
    maxHeight: '100%',
    ...THEME.shadows.md,
  },
  modalScroll: {
    flex: 1,
  },
  modalScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    paddingVertical: 20,
  },
  modalTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    letterSpacing: 0.5,
  },
  modalSubtitle: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    marginTop: 6,
    marginBottom: 16,
    lineHeight: 17,
  },
  modalInputGroup: {
    marginBottom: 12,
  },
  modalInputLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginBottom: 6,
  },
  modalTextInput: {
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
    color: THEME.colors.text.primary,
  },
  modalButtonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 16,
  },
  modalCancelButton: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    marginRight: 8,
  },
  modalCancelText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.text.secondary,
  },
  modalSubmitButton: {
    backgroundColor: THEME.colors.primary.main,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: 8,
  },
  modalSubmitText: {
    fontSize: 13,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
