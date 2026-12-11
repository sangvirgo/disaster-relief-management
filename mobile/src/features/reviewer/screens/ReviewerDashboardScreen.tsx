import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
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
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  LogOut,
  MessageSquareWarning,
  ShieldCheck,
  User,
  Warehouse,
  X,
} from 'lucide-react-native';
import { THEME } from '../../../constants/theme';
import { formatUserDisplayName } from '../../../constants/labels';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import { ActiveFilterChip, SearchFilterBar } from '../../../components/common/SearchFilterBar';
import {
  DateRangeFilter,
  dateRangeToApiBounds,
  formatDateRangeLabel,
  EMPTY_DATE_RANGE,
  FilterBottomSheet,
  FilterSection,
} from '../../../components/common/FilterBottomSheet';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { useAuthStore } from '../../../store/authStore';
import { CatalogItemOption, LogisticsApi } from '../../../api/logisticsApi';
import { ReceiptCountEditor, EditableCountLine } from '../components/ReceiptCountEditor';
import { getApiErrorMessage } from '../../../api/client';
import {
  DonationDeliveryStatus,
  DonationDisputeItem,
  OperationsIntakeDashboard,
  ReceiptCountLinePayload,
  StaffDonationDelivery,
} from '../../../types/api';
import { useKeyboardHeight } from '../../../hooks/useKeyboardHeight';
import { formatViDateTime, getDeliveryStatusMeta } from '../reviewerLabels';

type ReviewerTab = 'deliveries' | 'disputes';

const DELIVERY_STATUS_OPTIONS = [
  { label: 'Tất cả trạng thái', value: '' },
  { label: 'Chờ tiếp nhận', value: 'DECLARED' },
  { label: 'Đang kiểm đếm', value: 'COUNTING' },
  { label: 'Chờ duyệt độc lập', value: 'PENDING_REVIEW' },
  { label: 'Đã duyệt · Chờ ghi sổ', value: 'APPROVED' },
  { label: 'Đã ghi sổ kho', value: 'POSTED' },
  { label: 'Đã từ chối', value: 'REJECTED' },
  { label: 'Đã hủy', value: 'CANCELLED' },
];

const DISPUTE_STATUS_OPTIONS = [
  { label: 'Tất cả trạng thái', value: '' },
  { label: 'Đang mở', value: 'OPEN' },
  { label: 'Chờ đếm lại', value: 'RECOUNT_ALLOWED' },
  { label: 'Đã giải quyết', value: 'RESOLVED' },
];

const DISPUTE_DECISION_OPTIONS = [
  { value: 'CLOSE', label: 'Đã giải quyết xong' },
  { value: 'ALLOW_RECOUNT', label: 'Cho phép đếm lại (một lần)' },
] as const;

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
  const [resolveDecision, setResolveDecision] = useState<'CLOSE' | 'ALLOW_RECOUNT'>('CLOSE');
  const [recountingDispute, setRecountingDispute] = useState<DonationDisputeItem | null>(null);
  const [recountLines, setRecountLines] = useState<EditableCountLine[]>([]);
  const [recountCatalog, setRecountCatalog] = useState<CatalogItemOption[]>([]);
  const [recountLoading, setRecountLoading] = useState(false);

  const loadDashboard = useCallback(async () => {
    try {
      const res = await LogisticsApi.getOperationsDashboard();
      setDashboard(res.intake ?? null);
    } catch {
      // Thống kê tổng quan là thông tin bổ trợ; không chặn danh sách chính.
    }
  }, []);

  const loadDeliveries = useCallback(
    async (opts?: { reset?: boolean; q?: string; status?: string; dateRange?: DateRangeFilter; cursor?: string }) => {
      const reset = opts?.reset ?? true;
      const q = opts?.q ?? deliveryQuery;
      const status = (opts?.status ?? deliveryStatus) as DonationDeliveryStatus | '';
      const activeRange = opts?.dateRange ?? deliveryDateRange;
      const { from, to } = dateRangeToApiBounds(activeRange);
      if (reset) {
        setLoadingDeliveries(true);
        setDeliveryError(null);
      } else {
        setLoadingMoreDeliveries(true);
      }
      try {
        const page = await LogisticsApi.getDonationDeliveries({
          limit: 20,
          ...(q.trim() ? { q: q.trim().slice(0, 100) } : {}),
          ...(status ? { status } : {}),
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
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
    [deliveryDateRange, deliveryQuery, deliveryStatus],
  );

  const loadDisputes = useCallback(
    async (opts?: { reset?: boolean; q?: string; status?: string; dateRange?: DateRangeFilter; cursor?: string }) => {
      const reset = opts?.reset ?? true;
      const q = opts?.q ?? disputeQuery;
      const status = (opts?.status ?? disputeStatus) as 'OPEN' | 'RECOUNT_ALLOWED' | 'RESOLVED' | '';
      const activeRange = opts?.dateRange ?? disputeDateRange;
      const { from, to } = dateRangeToApiBounds(activeRange);
      if (reset) {
        setLoadingDisputes(true);
        setDisputeError(null);
      } else {
        setLoadingMoreDisputes(true);
      }
      try {
        const page = await LogisticsApi.getDonationDisputes({
          limit: 20,
          ...(q.trim() ? { q: q.trim().slice(0, 100) } : {}),
          ...(status ? { status } : {}),
          ...(from ? { from } : {}),
          ...(to ? { to } : {}),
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
    [disputeDateRange, disputeQuery, disputeStatus],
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

  const visibleDeliveries = deliveries;
  const visibleDisputes = disputes;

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
        onRemove: () => {
          setDeliveryDateRange(EMPTY_DATE_RANGE);
          void loadDeliveries({ reset: true, dateRange: EMPTY_DATE_RANGE });
        },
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
        onRemove: () => {
          setDisputeDateRange(EMPTY_DATE_RANGE);
          void loadDisputes({ reset: true, dateRange: EMPTY_DATE_RANGE });
        },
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
      await LogisticsApi.resolveDonationDispute(resolvingDispute.id, resolutionNote.trim(), resolveDecision);
      setResolvingDispute(null);
      setResolutionNote('');
      Alert.alert(
        resolveDecision === 'ALLOW_RECOUNT' ? 'Đã cho phép đếm lại' : 'Đã giải quyết khiếu nại',
        resolveDecision === 'ALLOW_RECOUNT'
          ? 'Khiếu nại chuyển sang chờ đếm lại. Một người duyệt khác (không liên quan và khác người vừa cho phép) sẽ đếm lại một lần; kết quả đếm lại là chốt cuối cùng và tự động điều chỉnh tồn kho đã ghi sổ.'
          : 'Kết quả xử lý đã được ghi nhận và thông báo tới người quyên góp.',
      );
      await Promise.all([loadDashboard(), loadDisputes({ reset: true })]);
    } catch (err) {
      Alert.alert('Không thể xử lý khiếu nại', getApiErrorMessage(err, 'Vui lòng thử lại.'));
    } finally {
      setResolveBusy(false);
    }
  };

  const openRecount = async (item: DonationDisputeItem) => {
    if (item.status !== 'RECOUNT_ALLOWED' || item.recount_allowed_by_me) return;
    setRecountLoading(true);
    try {
      const [drive, catalog, publicDetail] = await Promise.all([
        LogisticsApi.getDonationDriveDetail(item.drive_id).catch(() => null),
        LogisticsApi.getCatalogItems().catch(() => [] as CatalogItemOption[]),
        LogisticsApi.trackDonation(item.delivery_id).catch(() => null),
      ]);
      setRecountCatalog(catalog);

      const driveItems = drive?.items ?? [];
      const declaredItemIds = new Set(
        (publicDetail?.declaration?.lines ?? [])
          .map((line) => line.item_id)
          .filter((id): id is string => Boolean(id)),
      );

      // Ưu tiên điền sẵn đúng các vật phẩm người quyên góp đã khai báo (ẩn số lượng cũ để đảm bảo đếm lại độc lập),
      // khớp với Web; nếu không đọc được bản khai thì lấy theo biên nhận hiện tại hoặc danh sách vật phẩm của đợt.
      let initialLines: EditableCountLine[] = [];
      if (declaredItemIds.size > 0) {
        initialLines = Array.from(declaredItemIds).map((itemId) => {
          const driveItem = driveItems.find((d) => d.item_id === itemId);
          const declLine = publicDetail?.declaration?.lines?.find((l) => l.item_id === itemId);
          const matched = catalog.find((c) => c.id === itemId);
          return {
            item_id: itemId,
            item_name: driveItem?.item_name || driveItem?.name || declLine?.item_name || matched?.name || 'Vật phẩm',
            unit_name: driveItem?.unit_name || declLine?.unit_name || matched?.unit?.display_name || 'đơn vị',
            unit_scale: Number(driveItem?.scale ?? matched?.unit?.scale ?? 0),
            declared_quantity: null,
            counted_quantity: '',
            accepted_quantity: '',
            held_quantity: '0',
            rejected_quantity: '0',
            condition_note: '',
            expiry_date: '',
          };
        });
      }

      if (initialLines.length === 0) {
        try {
          const deliveryPage = await LogisticsApi.getDonationDeliveries({ q: item.public_code, limit: 5 });
          const delivery = deliveryPage.items.find((d) => d.id === item.delivery_id);
          if (delivery?.receipt_id) {
            const receiptDetail = await LogisticsApi.getDonationReceipt(delivery.receipt_id);
            initialLines = (receiptDetail.count?.lines ?? []).map((line) => ({
              item_id: line.item_id,
              item_name: line.item_name || 'Vật phẩm',
              unit_name: line.unit_name || 'đơn vị',
              unit_scale: Number(line.unit_scale ?? 0),
              declared_quantity: null,
              counted_quantity: '',
              accepted_quantity: '',
              held_quantity: '0',
              rejected_quantity: '0',
              condition_note: '',
              expiry_date: '',
            }));
          }
        } catch {
          // Tiếp tục fallback sang danh sách vật phẩm của đợt nếu có.
        }
      }

      if (initialLines.length === 0 && driveItems.length > 0) {
        initialLines = driveItems.map((driveItem) => {
          const matched = catalog.find((c) => c.id === driveItem.item_id);
          return {
            item_id: driveItem.item_id,
            item_name: driveItem.item_name || driveItem.name || matched?.name || 'Vật phẩm',
            unit_name: driveItem.unit_name || matched?.unit?.display_name || 'đơn vị',
            unit_scale: Number(driveItem.scale ?? matched?.unit?.scale ?? 0),
            declared_quantity: null,
            counted_quantity: '',
            accepted_quantity: '',
            held_quantity: '0',
            rejected_quantity: '0',
            condition_note: '',
            expiry_date: '',
          };
        });
      }

      setRecountLines(initialLines);
      setRecountingDispute(item);
    } catch (err) {
      Alert.alert('Không thể mở form đếm lại', getApiErrorMessage(err, 'Vui lòng thử lại.'));
    } finally {
      setRecountLoading(false);
    }
  };

  const handleRecountSubmit = async (lines: ReceiptCountLinePayload[], note?: string) => {
    if (!recountingDispute || recountingDispute.recount_allowed_by_me || resolveBusy) return;
    setResolveBusy(true);
    try {
      const result = await LogisticsApi.recountDonationDispute(recountingDispute.id, { lines, ...(note ? { note } : {}) });
      setRecountingDispute(null);
      Alert.alert(
        'Đã ghi nhận kết quả đếm lại',
        result.resolution_note?.trim()
          || (result.recount_matched
            ? 'Số liệu đếm lại trùng khớp với kết quả đã ghi sổ. Khiếu nại đã được đóng.'
            : 'Đã ghi nhận kết quả đếm lại và điều chỉnh tồn kho theo số liệu chốt cuối cùng. Khiếu nại đã được đóng.'),
      );
      await Promise.all([loadDashboard(), loadDisputes({ reset: true })]);
    } catch (err) {
      Alert.alert('Không thể gửi kết quả đếm lại', getApiErrorMessage(err, 'Vui lòng thử lại.'));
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

  const openDisputesCount = dashboard?.open_disputes ?? 0;

  return (
    <ScreenContainer
      title="Người duyệt quyên góp"
      subtitle={formatUserDisplayName(user, '')}
      scrollable
      headerRight={
        <View style={styles.headerActions}>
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
              void loadDeliveries({ reset: true, status: '', dateRange: EMPTY_DATE_RANGE });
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

                    {(() => {
                      const summaryItems = item.accepted_items?.length
                        ? item.accepted_items
                        : item.declared_items;
                      if (!summaryItems?.length) return null;
                      const prefix = item.accepted_items?.length ? 'Đã nhập' : 'Khai báo';
                      const text = summaryItems
                        .slice(0, 3)
                        .map((entry) => `${entry.item_name} (${entry.quantity} ${entry.unit_name})`)
                        .join(', ');
                      const suffix = summaryItems.length > 3 ? ` +${summaryItems.length - 3}` : '';
                      return (
                        <Text style={styles.metaText} numberOfLines={1}>
                          {prefix}: {text}{suffix}
                        </Text>
                      );
                    })()}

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
              void loadDisputes({ reset: true, status: '', dateRange: EMPTY_DATE_RANGE });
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
                const isRecount = item.status === 'RECOUNT_ALLOWED';
                const isPending = isOpen || isRecount;
                return (
                  <View key={item.id} style={styles.recordCard}>
                    <View style={styles.recordHeader}>
                      <Text style={styles.publicCode}>{item.public_code}</Text>
                      <View
                        style={[
                          styles.statusBadge,
                          {
                            backgroundColor: isPending
                              ? THEME.colors.emergency.bg
                              : THEME.colors.success.bg,
                          },
                        ]}
                      >
                        <Text
                          style={[
                            styles.statusBadgeText,
                            {
                              color: isPending
                                ? THEME.colors.emergency.main
                                : THEME.colors.success.dark,
                            },
                          ]}
                        >
                          {isOpen ? 'Đang mở' : isRecount ? 'Chờ đếm lại' : 'Đã giải quyết'}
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
                            setResolveDecision('CLOSE');
                          }}
                          activeOpacity={0.85}
                        >
                          <Text style={styles.resolveBtnText}>Xử lý khiếu nại</Text>
                        </TouchableOpacity>
                      )}
                      {isRecount && item.recount_allowed_by_me && (
                        <Text style={styles.timeText}>Cần người duyệt khác đếm lại.</Text>
                      )}
                      {isRecount && !item.recount_allowed_by_me && (
                        <TouchableOpacity
                          style={[styles.resolveBtn, recountLoading && { opacity: 0.6 }]}
                          onPress={() => {
                            void openRecount(item);
                          }}
                          disabled={recountLoading}
                          activeOpacity={0.85}
                        >
                          <Text style={styles.resolveBtnText}>Đếm lại</Text>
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
            void loadDeliveries({ reset: true, status: nextStatus, dateRange: nextDateRange });
          } else {
            const nextStatus = nextValues.status ?? '';
            setDisputeStatus(nextStatus);
            setDisputeDateRange(nextDateRange);
            void loadDisputes({ reset: true, status: nextStatus, dateRange: nextDateRange });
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

              <Text style={styles.decisionLabel}>Hướng xử lý</Text>
              <View style={styles.decisionRow}>
                {DISPUTE_DECISION_OPTIONS.map((option) => {
                  const active = resolveDecision === option.value;
                  return (
                    <TouchableOpacity
                      key={option.value}
                      style={[styles.decisionChip, active && styles.decisionChipActive]}
                      onPress={() => setResolveDecision(option.value)}
                      disabled={resolveBusy}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.decisionChipText, active && styles.decisionChipTextActive]}>{option.label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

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
                  <Text style={styles.modalConfirmText}>{resolveDecision === 'ALLOW_RECOUNT' ? 'Cho phép đếm lại' : 'Xác nhận giải quyết'}</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal đếm lại một lần theo khiếu nại */}
      <Modal
        visible={Boolean(recountingDispute)}
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => {
          if (!resolveBusy) setRecountingDispute(null);
        }}
      >
        <View style={styles.recountScreen}>
          <StatusBar style="dark" />
          <View style={[styles.recountHeader, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
            <View style={styles.recountHeaderLeft}>
              <TouchableOpacity
                onPress={() => {
                  if (!resolveBusy) setRecountingDispute(null);
                }}
                style={styles.recountBackBtn}
                disabled={resolveBusy}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Quay lại"
              >
                <ChevronLeft size={26} color={THEME.colors.text.primary} />
              </TouchableOpacity>
              <View style={styles.recountTitleBlock}>
                <Text style={styles.recountHeaderTitle} numberOfLines={1}>
                  {recountingDispute?.public_code ?? 'Biên nhận quyên góp'}
                </Text>
                <Text style={styles.recountHeaderSubtitle} numberOfLines={1}>
                  Đếm lại theo khiếu nại
                </Text>
              </View>
            </View>
          </View>

          <KeyboardAvoidingView
            style={[
              styles.recountKeyboardArea,
              Platform.OS === 'android' && keyboardHeight > 0
                ? { paddingBottom: keyboardHeight }
                : null,
            ]}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <ScrollView
              keyboardShouldPersistTaps="always"
              keyboardDismissMode="none"
              showsVerticalScrollIndicator={false}
              contentContainerStyle={[
                styles.recountScrollContent,
                { paddingBottom: Math.max(insets.bottom, 16) + 24 },
              ]}
            >
              {recountingDispute ? (
                <>
                  {/* Thẻ thông tin chung (đồng bộ với màn hình kiểm đếm biên nhận) */}
                  <View style={styles.recountSummaryCard}>
                    <View style={styles.recountSummaryHeaderRow}>
                      <Text style={styles.recountPublicCode}>
                        {recountingDispute.public_code}
                      </Text>
                      <View
                        style={[
                          styles.recountStatusBadge,
                          { backgroundColor: THEME.colors.primary.bg },
                        ]}
                      >
                        <Text
                          style={[
                            styles.recountStatusBadgeText,
                            { color: THEME.colors.primary.main },
                          ]}
                        >
                          Chờ đếm lại
                        </Text>
                      </View>
                    </View>

                    <Text style={styles.recountDriveTitle}>
                      {recountingDispute.drive_title || 'Đợt quyên góp cứu trợ'}
                    </Text>

                    <View style={styles.recountInfoRow}>
                      <User size={14} color={THEME.colors.text.secondary} />
                      <Text style={styles.recountInfoText}>
                        Người quyên góp: {recountingDispute.donor_phone || '—'}
                      </Text>
                    </View>

                    <Text style={styles.recountMetaText}>
                      Mở khiếu nại lúc {formatViDateTime(recountingDispute.opened_at)}
                    </Text>

                    {recountingDispute.reason ? (
                      <View style={styles.recountReasonBox}>
                        <Text style={styles.recountReasonLabel}>Nội dung khiếu nại</Text>
                        <Text style={styles.recountReasonText}>{recountingDispute.reason}</Text>
                      </View>
                    ) : null}
                  </View>

                  <ReceiptCountEditor
                    key={`recount-${recountingDispute.id}`}
                    mode="recount"
                    initialLines={recountLines}
                    catalogItems={recountCatalog}
                    driveItemIds={new Set(recountLines.map((line) => line.item_id))}
                    submitting={resolveBusy}
                    onSubmit={handleRecountSubmit}
                  />
                </>
              ) : null}
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  recountScreen: {
    flex: 1,
    backgroundColor: THEME.colors.surface.background,
  },
  recountHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
    backgroundColor: THEME.colors.surface.card,
    ...THEME.shadows.sm,
  },
  recountHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  recountBackBtn: {
    marginRight: 10,
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recountTitleBlock: {
    flex: 1,
    minWidth: 0,
  },
  recountHeaderTitle: {
    fontSize: THEME.typography.fontSizes.lg,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  recountHeaderSubtitle: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  recountKeyboardArea: {
    flex: 1,
    minHeight: 0,
  },
  recountScrollContent: {
    padding: 16,
    gap: 14,
  },
  recountSummaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  recountSummaryHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  recountPublicCode: {
    fontSize: 16,
    fontWeight: '800',
    color: THEME.colors.primary.main,
    flexShrink: 1,
  },
  recountStatusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  recountStatusBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  recountDriveTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginBottom: 8,
  },
  recountInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 4,
  },
  recountInfoText: {
    fontSize: 13,
    color: THEME.colors.text.secondary,
    flex: 1,
  },
  recountMetaText: {
    fontSize: 12,
    color: THEME.colors.text.muted,
    marginTop: 4,
  },
  recountReasonBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  recountReasonLabel: {
    fontSize: 11.5,
    fontWeight: '700',
    color: '#92400E',
    marginBottom: 3,
  },
  recountReasonText: {
    fontSize: 13,
    color: THEME.colors.text.primary,
    lineHeight: 18,
  },
  decisionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.text.secondary,
    marginBottom: 6,
  },
  decisionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  decisionChip: {
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    backgroundColor: '#FFFFFF',
  },
  decisionChipActive: {
    backgroundColor: THEME.colors.primary.main,
    borderColor: THEME.colors.primary.main,
  },
  decisionChipText: {
    fontSize: 13,
    fontWeight: '600',
    color: THEME.colors.text.primary,
  },
  decisionChipTextActive: {
    color: '#FFFFFF',
  },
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
