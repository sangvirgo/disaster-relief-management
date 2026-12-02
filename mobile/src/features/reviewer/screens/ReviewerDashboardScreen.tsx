import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Home,
  LogOut,
  MessageSquareWarning,
  PackageCheck,
  ShieldCheck,
  Warehouse,
  X,
} from 'lucide-react-native';
import { THEME } from '../../../constants/theme';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import { AnimeHeroBanner } from '../../../components/common/AnimeHeroBanner';
import { ActiveFilterChip, SearchFilterBar } from '../../../components/common/SearchFilterBar';
import {
  DateRangeFilter,
  formatDateRangeLabel,
  EMPTY_DATE_RANGE,
  FilterBottomSheet,
  FilterSection,
  matchesDateRange,
} from '../../../components/common/FilterBottomSheet';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { useAuthStore } from '../../../store/authStore';
import { LogisticsApi } from '../../../api/logisticsApi';
import { getApiErrorMessage } from '../../../api/client';
import {
  DonationDeliveryStatus,
  DonationDisputeItem,
  OperationsIntakeDashboard,
  StaffDonationDelivery,
} from '../../../types/api';
import { useKeyboardHeight } from '../../../hooks/useKeyboardHeight';
import { formatViDateTime, getDeliveryStatusMeta } from '../reviewerLabels';

type ReviewerTab = 'deliveries' | 'disputes';

const DELIVERY_STATUS_OPTIONS = [
  { label: 'Tất cả trạng thái', value: '' },
  { label: 'Chờ tiếp nhận (DECLARED)', value: 'DECLARED' },
  { label: 'Đang kiểm đếm (COUNTING)', value: 'COUNTING' },
  { label: 'Chờ duyệt độc lập (PENDING_REVIEW)', value: 'PENDING_REVIEW' },
  { label: 'Đã duyệt · Chờ ghi sổ (APPROVED)', value: 'APPROVED' },
  { label: 'Đã ghi sổ kho (POSTED)', value: 'POSTED' },
  { label: 'Đã từ chối (REJECTED)', value: 'REJECTED' },
  { label: 'Đã hủy (CANCELLED)', value: 'CANCELLED' },
];

const DISPUTE_STATUS_OPTIONS = [
  { label: 'Tất cả trạng thái', value: '' },
  { label: 'Đang mở', value: 'OPEN' },
  { label: 'Đã xử lý', value: 'RESOLVED' },
];

export const ReviewerDashboardScreen: React.FC = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const { user, isAuthenticated, isReviewer, logout } = useAuthStore();

  const [activeTab, setActiveTab] = useState<ReviewerTab>('deliveries');
  const [dashboard, setDashboard] = useState<OperationsIntakeDashboard['intake'] | null>(null);

  // Deliveries state
  const [deliveries, setDeliveries] = useState<StaffDonationDelivery[]>([]);
  const [deliveryCursor, setDeliveryCursor] = useState<string | undefined>(undefined);
  const [deliveryMore, setDeliveryMore] = useState(false);
  const [deliveryQuery, setDeliveryQuery] = useState('');
  const [deliveryStatus, setDeliveryStatus] = useState<string>('');
  const [deliveryDateRange, setDeliveryDateRange] = useState<DateRangeFilter>(EMPTY_DATE_RANGE);
  const [loadingDeliveries, setLoadingDeliveries] = useState(true);
  const [loadingMoreDeliveries, setLoadingMoreDeliveries] = useState(false);
  const [deliveryError, setDeliveryError] = useState<string | null>(null);

  // Disputes state
  const [disputes, setDisputes] = useState<DonationDisputeItem[]>([]);
  const [disputeCursor, setDisputeCursor] = useState<string | undefined>(undefined);
  const [disputeMore, setDisputeMore] = useState(false);
  const [disputeQuery, setDisputeQuery] = useState('');
  const [disputeStatus, setDisputeStatus] = useState<string>('OPEN');
  const [disputeDateRange, setDisputeDateRange] = useState<DateRangeFilter>(EMPTY_DATE_RANGE);
  const [loadingDisputes, setLoadingDisputes] = useState(false);
  const [loadingMoreDisputes, setLoadingMoreDisputes] = useState(false);
  const [disputeError, setDisputeError] = useState<string | null>(null);

  const [refreshing, setRefreshing] = useState(false);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);

  // Resolve dispute modal state
  const [resolvingDispute, setResolvingDispute] = useState<DonationDisputeItem | null>(null);
  const [resolutionNote, setResolutionNote] = useState('');
  const [resolveBusy, setResolveBusy] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await LogisticsApi.getOperationsDashboard();
      setDashboard(res.intake ?? null);
    } catch {
      // Thống kê tổng quan là thông tin bổ trợ; không chặn danh sách chính.
    }
  }, []);

  const loadDeliveries = useCallback(
    async (opts?: { reset?: boolean; q?: string; status?: string; cursor?: string }) => {
      const reset = opts?.reset ?? true;
      const q = opts?.q ?? deliveryQuery;
      const status = (opts?.status ?? deliveryStatus) as DonationDeliveryStatus | '';
      if (reset) {
        setLoadingDeliveries(true);
        setDeliveryError(null);
      } else {
        setLoadingMoreDeliveries(true);
      }
      try {
        const page = await LogisticsApi.getDonationDeliveries({
          limit: 20,
          ...(q.trim() ? { q: q.trim() } : {}),
          ...(status ? { status } : {}),
          ...(!reset && opts?.cursor ? { cursor: opts.cursor } : {}),
        });
        setDeliveries((prev) => (reset ? page.items : [...prev, ...page.items]));
        setDeliveryMore(Boolean(page.more));
        setDeliveryCursor(page.cursor);
      } catch (err) {
        const msg = getApiErrorMessage(err, 'Không thể tải danh sách biên nhận quyên góp.');
        if (reset) setDeliveryError(msg);
        else Alert.alert('Không thể tải thêm', msg);
      } finally {
        setLoadingDeliveries(false);
        setLoadingMoreDeliveries(false);
      }
    },
    [deliveryQuery, deliveryStatus],
  );

  const loadDisputes = useCallback(
    async (opts?: { reset?: boolean; q?: string; status?: string; cursor?: string }) => {
      const reset = opts?.reset ?? true;
      const q = opts?.q ?? disputeQuery;
      const status = (opts?.status ?? disputeStatus) as 'OPEN' | 'RESOLVED' | '';
      if (reset) {
        setLoadingDisputes(true);
        setDisputeError(null);
      } else {
        setLoadingMoreDisputes(true);
      }
      try {
        const page = await LogisticsApi.getDonationDisputes({
          limit: 20,
          ...(q.trim() ? { q: q.trim() } : {}),
          ...(status ? { status } : {}),
          ...(!reset && opts?.cursor ? { cursor: opts.cursor } : {}),
        });
        setDisputes((prev) => (reset ? page.items : [...prev, ...page.items]));
        setDisputeMore(Boolean(page.more));
        setDisputeCursor(page.cursor);
      } catch (err) {
        const msg = getApiErrorMessage(err, 'Không thể tải danh sách khiếu nại kiểm đếm.');
        if (reset) setDisputeError(msg);
        else Alert.alert('Không thể tải thêm', msg);
      } finally {
        setLoadingDisputes(false);
        setLoadingMoreDisputes(false);
      }
    },
    [disputeQuery, disputeStatus],
  );

  const refreshAll = useCallback(async () => {
    await Promise.all([
      loadDashboard(),
      loadDeliveries({ reset: true }),
      loadDisputes({ reset: true }),
    ]);
  }, [loadDashboard, loadDeliveries, loadDisputes]);

  useFocusEffect(
    useCallback(() => {
      if (!isAuthenticated || !isReviewer()) return;
      void refreshAll();
    }, [isAuthenticated, isReviewer, refreshAll]),
  );

  const onPullRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshAll();
    } finally {
      setRefreshing(false);
    }
  };

  const visibleDeliveries = useMemo(
    () => deliveries.filter((item) => matchesDateRange(item.created_at, deliveryDateRange)),
    [deliveries, deliveryDateRange],
  );

  const visibleDisputes = useMemo(
    () => disputes.filter((item) => matchesDateRange(item.opened_at, disputeDateRange)),
    [disputes, disputeDateRange],
  );

  const deliveryFilterSections: FilterSection[] = useMemo(
    () => [{ key: 'status', title: 'Trạng thái phiếu', options: DELIVERY_STATUS_OPTIONS }],
    [],
  );

  const disputeFilterSections: FilterSection[] = useMemo(
    () => [{ key: 'status', title: 'Trạng thái khiếu nại', options: DISPUTE_STATUS_OPTIONS }],
    [],
  );

  const deliveryActiveChips: ActiveFilterChip[] = useMemo(() => {
    const chips: ActiveFilterChip[] = [];
    if (deliveryStatus) {
      const label = DELIVERY_STATUS_OPTIONS.find((o) => o.value === deliveryStatus)?.label ?? deliveryStatus;
      chips.push({
        key: 'status',
        label,
        onRemove: () => {
          setDeliveryStatus('');
          void loadDeliveries({ reset: true, status: '' });
        },
      });
    }
    const dateLabel = formatDateRangeLabel(deliveryDateRange);
    if (dateLabel) {
      chips.push({
        key: 'date',
        label: dateLabel,
        onRemove: () => setDeliveryDateRange(EMPTY_DATE_RANGE),
      });
    }
    return chips;
  }, [deliveryDateRange, deliveryStatus, loadDeliveries]);

  const disputeActiveChips: ActiveFilterChip[] = useMemo(() => {
    const chips: ActiveFilterChip[] = [];
    if (disputeStatus) {
      const label = DISPUTE_STATUS_OPTIONS.find((o) => o.value === disputeStatus)?.label ?? disputeStatus;
      chips.push({
        key: 'status',
        label,
        onRemove: () => {
          setDisputeStatus('');
          void loadDisputes({ reset: true, status: '' });
        },
      });
    }
    const dateLabel = formatDateRangeLabel(disputeDateRange);
    if (dateLabel) {
      chips.push({
        key: 'date',
        label: dateLabel,
        onRemove: () => setDisputeDateRange(EMPTY_DATE_RANGE),
      });
    }
    return chips;
  }, [disputeDateRange, disputeStatus, loadDisputes]);

  const handleOpenDelivery = (item: StaffDonationDelivery) => {
    router.push({
      pathname: '/reviewer-receipt',
      params: {
        ...(item.receipt_id ? { receiptId: item.receipt_id } : {}),
        deliveryId: item.id,
        warehouseId: item.intake_warehouse_id,
        driveId: item.drive_id,
        publicCode: item.public_code,
        driveTitle: item.drive_title,
        warehouseName: item.warehouse_name,
        donorName: item.donor_name,
        donorPhone: item.donor_phone,
        deliveryStatus: item.status,
      },
    });
  };

  const handleResolveDisputeSubmit = async () => {
    if (!resolvingDispute) return;
    if (!resolutionNote.trim()) {
      Alert.alert('Thiếu nội dung xử lý', 'Vui lòng nhập kết quả hoặc ghi chú xử lý khiếu nại.');
      return;
    }
    setResolveBusy(true);
    try {
      await LogisticsApi.resolveDonationDispute(resolvingDispute.id, resolutionNote.trim());
      setResolvingDispute(null);
      setResolutionNote('');
      Alert.alert('Đã xử lý khiếu nại', 'Kết quả xử lý đã được ghi nhận và thông báo tới người quyên góp.');
      await Promise.all([loadDashboard(), loadDisputes({ reset: true })]);
    } catch (err) {
      Alert.alert('Không thể xử lý khiếu nại', getApiErrorMessage(err, 'Vui lòng thử lại.'));
    } finally {
      setResolveBusy(false);
    }
  };

  const handleLogout = () => {
    Alert.alert('Xác nhận đăng xuất', 'Bạn có chắc chắn muốn đăng xuất khỏi tài khoản Người duyệt?', [
      { text: 'Hủy', style: 'cancel' },
      {
        text: 'Đăng xuất',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/login');
        },
      },
    ]);
  };

  if (!isAuthenticated || !isReviewer()) {
    return (
      <ScreenContainer title="Người duyệt quyên góp" onBack={() => router.replace('/')}>
        <View style={styles.guardCard}>
          <ShieldCheck size={34} color={THEME.colors.warning.main} />
          <Text style={styles.guardTitle}>Khu vực dành cho Người duyệt</Text>
          <Text style={styles.guardBody}>
            Vui lòng đăng nhập bằng tài khoản có vai trò Người duyệt (REVIEWER) để kiểm đếm, xác nhận độc lập và xử lý khiếu nại quyên góp.
          </Text>
          <TouchableOpacity
            style={styles.guardButton}
            onPress={() => router.replace(isAuthenticated ? '/' : '/login')}
            activeOpacity={0.85}
          >
            <Text style={styles.guardButtonText}>{isAuthenticated ? 'Về trang chủ' : 'Đăng nhập'}</Text>
          </TouchableOpacity>
        </View>
      </ScreenContainer>
    );
  }

  const byStatus = dashboard?.deliveries_by_status ?? {};
  const awaitingCount = (byStatus.DECLARED ?? 0) + (byStatus.COUNTING ?? 0);
  const pendingReview = dashboard?.pending_review ?? byStatus.PENDING_REVIEW ?? 0;
  const openDisputesCount = dashboard?.open_disputes ?? 0;
  const postedCount = byStatus.POSTED ?? 0;

  return (
    <ScreenContainer
      title="Người duyệt quyên góp"
      subtitle={user?.display_name || user?.username}
      scrollable
      headerRight={
        <View style={styles.headerActions}>
          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={() => router.push('/')}
            accessibilityLabel="Về trang chủ"
          >
            <Home size={18} color={THEME.colors.text.primary} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.headerIconBtn}
            onPress={handleLogout}
            accessibilityLabel="Đăng xuất"
          >
            <LogOut size={18} color={THEME.colors.emergency.main} />
          </TouchableOpacity>
        </View>
      }
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            void onPullRefresh();
          }}
          colors={[THEME.colors.primary.main]}
        />
      }
    >
      <AnimeHeroBanner
        image={require('../../../../assets/illustrations/donation-anime.jpg')}
        badge="NGƯỜI DUYỆT ĐỘC LẬP"
        title="Kiểm đếm minh bạch & Duyệt hai lớp"
        subtitle="Thực hiện kiểm đếm, xác nhận độc lập lần hai, ghi sổ kho và giải quyết khiếu nại hàng cứu trợ."
        tone="emerald"
      />

      {/* Thẻ tổng quan công việc */}
      <View style={styles.metricsGrid}>
        <TouchableOpacity
          style={styles.metricTile}
          activeOpacity={0.8}
          onPress={() => {
            setActiveTab('deliveries');
            setDeliveryStatus('DECLARED');
            void loadDeliveries({ reset: true, status: 'DECLARED' });
          }}
        >
          <View style={[styles.metricIconBox, { backgroundColor: THEME.colors.primary.bg }]}>
            <Clock size={18} color={THEME.colors.primary.main} />
          </View>
          <Text style={styles.metricValue}>{awaitingCount}</Text>
          <Text style={styles.metricLabel}>Chờ / Đang kiểm đếm</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.metricTile}
          activeOpacity={0.8}
          onPress={() => {
            setActiveTab('deliveries');
            setDeliveryStatus('PENDING_REVIEW');
            void loadDeliveries({ reset: true, status: 'PENDING_REVIEW' });
          }}
        >
          <View style={[styles.metricIconBox, { backgroundColor: '#F3E8FF' }]}>
            <ClipboardCheck size={18} color="#7C3AED" />
          </View>
          <Text style={[styles.metricValue, pendingReview > 0 && { color: '#7C3AED' }]}>{pendingReview}</Text>
          <Text style={styles.metricLabel}>Chờ duyệt độc lập</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.metricTile}
          activeOpacity={0.8}
          onPress={() => {
            setActiveTab('disputes');
            setDisputeStatus('OPEN');
            void loadDisputes({ reset: true, status: 'OPEN' });
          }}
        >
          <View style={[styles.metricIconBox, { backgroundColor: THEME.colors.emergency.bg }]}>
            <MessageSquareWarning size={18} color={THEME.colors.emergency.main} />
          </View>
          <Text style={[styles.metricValue, openDisputesCount > 0 && { color: THEME.colors.emergency.main }]}>
            {openDisputesCount}
          </Text>
          <Text style={styles.metricLabel}>Khiếu nại đang mở</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.metricTile}
          activeOpacity={0.8}
          onPress={() => {
            setActiveTab('deliveries');
            setDeliveryStatus('POSTED');
            void loadDeliveries({ reset: true, status: 'POSTED' });
          }}
        >
          <View style={[styles.metricIconBox, { backgroundColor: THEME.colors.success.bg }]}>
            <PackageCheck size={18} color={THEME.colors.success.dark} />
          </View>
          <Text style={[styles.metricValue, { color: THEME.colors.success.dark }]}>{postedCount}</Text>
          <Text style={styles.metricLabel}>Đã ghi sổ kho</Text>
        </TouchableOpacity>
      </View>

      {/* Thanh chuyển tab */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'deliveries' && styles.tabBtnActive]}
          onPress={() => setActiveTab('deliveries')}
          activeOpacity={0.85}
        >
          <ClipboardCheck
            size={16}
            color={activeTab === 'deliveries' ? '#FFFFFF' : THEME.colors.text.secondary}
          />
          <Text style={[styles.tabText, activeTab === 'deliveries' && styles.tabTextActive]}>
            Biên nhận quyên góp
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabBtn, activeTab === 'disputes' && styles.tabBtnActive]}
          onPress={() => setActiveTab('disputes')}
          activeOpacity={0.85}
        >
          <MessageSquareWarning
            size={16}
            color={activeTab === 'disputes' ? '#FFFFFF' : THEME.colors.text.secondary}
          />
          <Text style={[styles.tabText, activeTab === 'disputes' && styles.tabTextActive]}>
            Khiếu nại {openDisputesCount > 0 ? `(${openDisputesCount})` : ''}
          </Text>
        </TouchableOpacity>
      </View>

      {activeTab === 'deliveries' ? (
        <View>
          <SearchFilterBar
            value={deliveryQuery}
            onChangeText={setDeliveryQuery}
            onSubmit={() => {
              void loadDeliveries({ reset: true, q: deliveryQuery });
            }}
            onClearText={() => {
              setDeliveryQuery('');
              void loadDeliveries({ reset: true, q: '' });
            }}
            placeholder="Tìm theo mã phiếu, người gửi, đợt quyên góp..."
            showFilterButton
            activeFilterCount={deliveryActiveChips.length}
            filterLoading={loadingDeliveries}
            onPressFilter={() => setFilterSheetOpen(true)}
            activeChips={deliveryActiveChips}
            onClearAllFilters={() => {
              setDeliveryStatus('');
              setDeliveryDateRange(EMPTY_DATE_RANGE);
              void loadDeliveries({ reset: true, status: '' });
            }}
          />

          {loadingDeliveries ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color={THEME.colors.primary.main} />
              <Text style={styles.centerText}>Đang tải danh sách biên nhận...</Text>
            </View>
          ) : deliveryError ? (
            <View style={styles.errorCard}>
              <AlertCircle size={22} color={THEME.colors.emergency.main} />
              <Text style={styles.errorCardText}>{deliveryError}</Text>
              <TouchableOpacity
                style={styles.retryBtn}
                onPress={() => {
                  void loadDeliveries({ reset: true });
                }}
              >
                <Text style={styles.retryBtnText}>Thử lại</Text>
              </TouchableOpacity>
            </View>
          ) : visibleDeliveries.length === 0 ? (
            <View style={styles.emptyCard}>
              <ClipboardCheck size={28} color={THEME.colors.text.muted} />
              <Text style={styles.emptyTitle}>Chưa có biên nhận phù hợp</Text>
              <Text style={styles.emptySubtitle}>
                Thử xóa bộ lọc hoặc kéo xuống để làm mới danh sách phiếu bàn giao quyên góp.
              </Text>
            </View>
          ) : (
            <>
              {visibleDeliveries.map((item) => {
                const statusMeta = getDeliveryStatusMeta(item.status);
                return (
                  <TouchableOpacity
                    key={item.id}
                    style={styles.recordCard}
                    onPress={() => handleOpenDelivery(item)}
                    activeOpacity={0.8}
                  >
                    <View style={styles.recordHeader}>
                      <Text style={styles.publicCode}>{item.public_code}</Text>
                      <View style={[styles.statusBadge, { backgroundColor: statusMeta.bg }]}>
                        <Text style={[styles.statusBadgeText, { color: statusMeta.color }]}>
                          {statusMeta.label}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.driveTitle} numberOfLines={2}>
                      {item.drive_title}
                    </Text>

                    <View style={styles.metaRow}>
                      <Warehouse size={13} color={THEME.colors.text.secondary} />
                      <Text style={styles.metaText} numberOfLines={1}>
                        {item.warehouse_name}
                      </Text>
                    </View>

                    <View style={styles.recordFooter}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.donorText} numberOfLines={1}>
                          Người gửi: {item.donor_name} · {item.donor_phone}
                        </Text>
                        <Text style={styles.timeText}>{formatViDateTime(item.created_at)}</Text>
                      </View>
                      <View style={styles.actionPill}>
                        <Text style={styles.actionPillText}>
                          {item.status === 'DECLARED'
                            ? 'Tiếp nhận'
                            : item.status === 'PENDING_REVIEW'
                              ? 'Duyệt'
                              : 'Chi tiết'}
                        </Text>
                        <ChevronRight size={14} color={THEME.colors.primary.main} />
                      </View>
                    </View>
                  </TouchableOpacity>
                );
              })}

              {deliveryMore && (
                <TouchableOpacity
                  style={styles.loadMoreBtn}
                  onPress={() => {
                    void loadDeliveries({ reset: false, cursor: deliveryCursor });
                  }}
                  disabled={loadingMoreDeliveries}
                  activeOpacity={0.8}
                >
                  {loadingMoreDeliveries ? (
                    <ActivityIndicator size="small" color={THEME.colors.primary.main} />
                  ) : (
                    <Text style={styles.loadMoreText}>Tải thêm biên nhận</Text>
                  )}
                </TouchableOpacity>
              )}
            </>
          )}
        </View>
      ) : (
        <View>
          <SearchFilterBar
            value={disputeQuery}
            onChangeText={setDisputeQuery}
            onSubmit={() => {
              void loadDisputes({ reset: true, q: disputeQuery });
            }}
            onClearText={() => {
              setDisputeQuery('');
              void loadDisputes({ reset: true, q: '' });
            }}
            placeholder="Tìm mã phiếu, đợt quyên góp hoặc lý do khiếu nại..."
            showFilterButton
            activeFilterCount={disputeActiveChips.length}
            filterLoading={loadingDisputes}
            onPressFilter={() => setFilterSheetOpen(true)}
            activeChips={disputeActiveChips}
            onClearAllFilters={() => {
              setDisputeStatus('');
              setDisputeDateRange(EMPTY_DATE_RANGE);
              void loadDisputes({ reset: true, status: '' });
            }}
          />

          {loadingDisputes ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color={THEME.colors.primary.main} />
              <Text style={styles.centerText}>Đang tải danh sách khiếu nại...</Text>
            </View>
          ) : disputeError ? (
            <View style={styles.errorCard}>
              <AlertCircle size={22} color={THEME.colors.emergency.main} />
              <Text style={styles.errorCardText}>{disputeError}</Text>
              <TouchableOpacity
                style={styles.retryBtn}
                onPress={() => {
                  void loadDisputes({ reset: true });
                }}
              >
                <Text style={styles.retryBtnText}>Thử lại</Text>
              </TouchableOpacity>
            </View>
          ) : visibleDisputes.length === 0 ? (
            <View style={styles.emptyCard}>
              <CheckCircle2 size={28} color={THEME.colors.success.main} />
              <Text style={styles.emptyTitle}>Không có khiếu nại phù hợp</Text>
              <Text style={styles.emptySubtitle}>
                Tất cả khiếu nại kiểm đếm trong phạm vi lọc đã được giải quyết hoặc chưa có phát sinh mới.
              </Text>
            </View>
          ) : (
            <>
              {visibleDisputes.map((item) => {
                const isOpen = item.status === 'OPEN';
                return (
                  <View key={item.id} style={styles.recordCard}>
                    <View style={styles.recordHeader}>
                      <Text style={styles.publicCode}>{item.public_code}</Text>
                      <View
                        style={[
                          styles.statusBadge,
                          {
                            backgroundColor: isOpen
                              ? THEME.colors.emergency.bg
                              : THEME.colors.success.bg,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeText,
                            {
                              color: isOpen
                                ? THEME.colors.emergency.main
                                : THEME.colors.success.dark,
                            },
                          ]}
                        >
                          {isOpen ? 'Đang mở' : 'Đã xử lý'}
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.driveTitle}>{item.drive_title}</Text>
                    <Text style={styles.disputeReasonLabel}>Nội dung khiếu nại:</Text>
                    <Text style={styles.disputeReasonText}>{item.reason}</Text>

                    {item.resolution_note ? (
                      <View style={styles.resolutionBox}>
                        <Text style={styles.resolutionLabel}>Kết quả xử lý:</Text>
                        <Text style={styles.resolutionText}>{item.resolution_note}</Text>
                        {item.resolved_at && (
                          <Text style={styles.timeText}>
                            Xử lý lúc: {formatViDateTime(item.resolved_at)}
                          </Text>
                        )}
                      </View>
                    ) : null}

                    <View style={styles.recordFooter}>
                      <Text style={styles.timeText}>Mở lúc: {formatViDateTime(item.opened_at)}</Text>
                      {isOpen && (
                        <TouchableOpacity
                          style={styles.resolveBtn}
                          onPress={() => {
                            setResolvingDispute(item);
                            setResolutionNote('');
                          }}
                          activeOpacity={0.85}
                        >
                          <Text style={styles.resolveBtnText}>Xử lý khiếu nại</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                );
              })}

              {disputeMore && (
                <TouchableOpacity
                  style={styles.loadMoreBtn}
                  onPress={() => {
                    void loadDisputes({ reset: false, cursor: disputeCursor });
                  }}
                  disabled={loadingMoreDisputes}
                  activeOpacity={0.8}
                >
                  {loadingMoreDisputes ? (
                    <ActivityIndicator size="small" color={THEME.colors.primary.main} />
                  ) : (
                    <Text style={styles.loadMoreText}>Tải thêm khiếu nại</Text>
                  )}
                </TouchableOpacity>
              )}
            </>
          )}
        </View>
      )}

      {/* Bộ lọc bottom sheet */}
      <FilterBottomSheet
        visible={filterSheetOpen}
        title={activeTab === 'deliveries' ? 'Lọc biên nhận quyên góp' : 'Lọc khiếu nại kiểm đếm'}
        sections={activeTab === 'deliveries' ? deliveryFilterSections : disputeFilterSections}
        values={activeTab === 'deliveries' ? { status: deliveryStatus } : { status: disputeStatus }}
        enableDateFilter
        dateFilterTitle={activeTab === 'deliveries' ? 'Ngày tạo phiếu' : 'Ngày mở khiếu nại'}
        dateRange={activeTab === 'deliveries' ? deliveryDateRange : disputeDateRange}
        onApply={(nextValues, nextDateRange) => {
          setFilterSheetOpen(false);
          if (activeTab === 'deliveries') {
            const nextStatus = nextValues.status ?? '';
            setDeliveryStatus(nextStatus);
            setDeliveryDateRange(nextDateRange);
            void loadDeliveries({ reset: true, status: nextStatus });
          } else {
            const nextStatus = nextValues.status ?? '';
            setDisputeStatus(nextStatus);
            setDisputeDateRange(nextDateRange);
            void loadDisputes({ reset: true, status: nextStatus });
          }
        }}
        onClose={() => setFilterSheetOpen(false)}
      />

      {/* Modal xử lý khiếu nại */}
      <Modal
        visible={Boolean(resolvingDispute)}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => {
          if (!resolveBusy) setResolvingDispute(null);
        }}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!resolveBusy) setResolvingDispute(null);
            }}
          />
          <View
            style={[
              styles.modalSheet,
              {
                paddingBottom:
                  Math.max(insets.bottom, 16) +
                  12 +
                  (Platform.OS === 'android' ? keyboardHeight : 0),
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Xử lý khiếu nại kiểm đếm</Text>
              <TouchableOpacity
                onPress={() => {
                  if (!resolveBusy) setResolvingDispute(null);
                }}
                style={{ padding: 4 }}
              >
                <X size={20} color={THEME.colors.text.primary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={{ flexGrow: 0, maxHeight: 360 }}
              keyboardShouldPersistTaps="always"
              keyboardDismissMode="none"
            >
              {resolvingDispute && (
                <View style={styles.modalSummaryBox}>
                  <Text style={styles.modalSummaryCode}>{resolvingDispute.public_code}</Text>
                  <Text style={styles.modalSummaryReason}>{resolvingDispute.reason}</Text>
                </View>
              )}

              <CompactTextInput
                label="Kết quả xử lý khiếu nại"
                required
                multiline
                value={resolutionNote}
                onChangeText={setResolutionNote}
                placeholder="Nhập kết quả đối chiếu, giải thích và hướng xử lý gửi tới người quyên góp..."
                maxLength={2000}
                style={[styles.textInput, styles.textArea]}
              />
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setResolvingDispute(null)}
                disabled={resolveBusy}
              >
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalConfirmBtn, resolveBusy && { opacity: 0.6 }]}
                onPress={() => {
                  void handleResolveDisputeSubmit();
                }}
                disabled={resolveBusy}
              >
                {resolveBusy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalConfirmText}>Xác nhận xử lý</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  headerIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: THEME.colors.surface.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  metricsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 14,
  },
  metricTile: {
    width: '48%',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  metricIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  metricValue: {
    fontSize: 22,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  metricLabel: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  tabRow: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 16,
    padding: 4,
    marginBottom: 12,
    gap: 6,
  },
  tabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
  },
  tabBtnActive: {
    backgroundColor: THEME.colors.primary.main,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.text.secondary,
  },
  tabTextActive: {
    color: '#FFFFFF',
  },
  centerBox: {
    alignItems: 'center',
    paddingVertical: 32,
  },
  centerText: {
    marginTop: 10,
    fontSize: 13.5,
    color: THEME.colors.text.secondary,
  },
  errorCard: {
    backgroundColor: THEME.colors.emergency.bg,
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    gap: 8,
  },
  errorCardText: {
    fontSize: 13.5,
    color: THEME.colors.emergency.main,
    textAlign: 'center',
  },
  retryBtn: {
    backgroundColor: THEME.colors.emergency.main,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 8,
    marginTop: 4,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  emptyCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginTop: 10,
  },
  emptySubtitle: {
    fontSize: 13,
    color: THEME.colors.text.secondary,
    textAlign: 'center',
    marginTop: 4,
    lineHeight: 19,
  },
  recordCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  recordHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6,
  },
  publicCode: {
    fontSize: 14.5,
    fontWeight: '800',
    color: THEME.colors.primary.main,
    letterSpacing: 0.4,
  },
  statusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  driveTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginBottom: 6,
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  metaText: {
    fontSize: 12.5,
    color: THEME.colors.text.secondary,
    flex: 1,
  },
  recordFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  donorText: {
    fontSize: 12.5,
    color: THEME.colors.text.primary,
    fontWeight: '500',
  },
  timeText: {
    fontSize: 11.5,
    color: THEME.colors.text.muted,
    marginTop: 2,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: THEME.colors.primary.bg,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
  },
  actionPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  disputeReasonLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  disputeReasonText: {
    fontSize: 13.5,
    color: THEME.colors.text.primary,
    marginTop: 3,
    marginBottom: 8,
    lineHeight: 19,
  },
  resolutionBox: {
    backgroundColor: THEME.colors.success.bg,
    borderRadius: 12,
    padding: 10,
    marginBottom: 8,
  },
  resolutionLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.success.dark,
  },
  resolutionText: {
    fontSize: 13,
    color: THEME.colors.text.primary,
    marginTop: 3,
  },
  resolveBtn: {
    backgroundColor: THEME.colors.primary.main,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  resolveBtnText: {
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: '700',
  },
  loadMoreBtn: {
    backgroundColor: '#FFFFFF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.primary.main,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4,
    marginBottom: 16,
  },
  loadMoreText: {
    color: THEME.colors.primary.main,
    fontSize: 13.5,
    fontWeight: '700',
  },
  guardCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    marginTop: 24,
  },
  guardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginTop: 12,
  },
  guardBody: {
    fontSize: 13.5,
    color: THEME.colors.text.secondary,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  guardButton: {
    backgroundColor: THEME.colors.primary.main,
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 11,
    marginTop: 16,
  },
  guardButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  modalSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  modalSummaryBox: {
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  modalSummaryCode: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.colors.primary.main,
  },
  modalSummaryReason: {
    fontSize: 13,
    color: THEME.colors.text.primary,
    marginTop: 4,
    lineHeight: 18,
  },
  textInput: {
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
  },
  textArea: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 12,
  },
  modalCancelBtn: {
    flex: 1,
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  modalCancelText: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.text.secondary,
  },
  modalConfirmBtn: {
    flex: 1.4,
    backgroundColor: THEME.colors.primary.main,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  modalConfirmText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
