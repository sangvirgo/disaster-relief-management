import { ListPaginationFooter, MOBILE_PAGE_SIZE } from '../../../components/common/ListPaginationFooter';
import { LIST_PAGE_SIZE, ListNav, useCursorNav } from '../../../components/common/ListNav';
import { routeStopTask } from '../utils/routeStopTask';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Alert } from '../../../components/common/AppAlert';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { MediaPickerButton } from '../../../components/common/MediaPickerButton';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Flag,
  Image as ImageIcon,
  Info,
  MapPin,
  Navigation,
  Package,
  Phone,
  RefreshCw,
  Truck,
  Users,
  Video,
  XCircle,
} from 'lucide-react-native';
import { ResponseApi } from '../../../api/responseApi';
import { LogisticsApi, MissionSupply, SupplyTeamRequest } from '../../../api/logisticsApi';
import { getApiErrorMessage, isApiErrorCode } from '../../../api/client';
import {
  MissionEvidenceItem,
  MissionRouteActionType,
  MissionRouteStop,
  MissionRouteView,
} from '../../../types/api';
import {
  MISSION_STOP_STATUS_LABELS,
  PRIORITY_LABELS,
  REQUEST_STATUS_LABELS,
} from '../../../constants/labels';
import { THEME } from '../../../constants/theme';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { FormFieldError } from '../../../components/common/FormFieldError';
import { StatusBadge } from '../../../components/common/StatusBadge';
import { MissionRouteMapCard } from './MissionRouteMapCard';
import { useKeyboardHeight } from '../../../hooks/useKeyboardHeight';
import { getEvidenceSizeLimitBytes, getSupportedEvidenceMimeType } from '../../../utils/evidence';
import { generateUUID } from '../../../utils/secureStore';

const TERMINAL_MISSION_STATUSES = [
  'COMPLETED',
  'PARTIALLY_COMPLETED',
  'FAILED',
  'DECLINED',
  'CANCELLED',
];

const DONE_STOP_STATUSES = ['COMPLETED', 'FAILED', 'CANCELLED'];

function canRequestRouteSupply(
  missionStatus: string,
  routeState: string,
  currentKind?: string,
  targetStatus?: string,
): boolean {
  return (
    ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(missionStatus) &&
    routeState === 'READY' &&
    currentKind === 'WAREHOUSE' &&
    targetStatus === 'PENDING'
  );
}

function formatQuantity(value: string): string {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return value;
  const [whole, fraction = ''] = value.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? `${grouped},${trimmed}` : grouped;
}

const DECIMAL_QUANTITY_REGEX = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;
const SUPPLY_REQUEST_MAX_LINES = 30;

function normalizeQuantityInput(value: string): string {
  const trimmed = value.trim().replace(',', '.');
  if (!trimmed) return '';
  if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return trimmed;
  const [rawWhole, rawFraction = ''] = trimmed.split('.');
  const whole = rawWhole.replace(/^0+(?=\d)/, '');
  const fraction = rawFraction.replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

function receiptCoversTarget(receipt: SupplyTeamRequest, requestId: string): boolean {
  if (receipt.lines?.length) {
    return receipt.lines.some((line) => (line.request_id ?? receipt.request_id) === requestId);
  }
  return receipt.request_id === requestId;
}

function getReceiptLinesForTarget(receipt: SupplyTeamRequest, requestId: string) {
  return (receipt.lines ?? []).filter((line) => (line.request_id ?? receipt.request_id) === requestId);
}

function isTargetDelivered(receipt: SupplyTeamRequest | undefined, requestId: string): boolean {
  if (!receipt) return false;
  const targetLines = getReceiptLinesForTarget(receipt, requestId);
  if (targetLines.length > 0) {
    return targetLines.some((line) => Boolean(line.delivered_at));
  }
  return Boolean(receipt.delivered_at);
}

type SupplyDraftLine = {
  request_id: string;
  item_id: string;
  item_name: string;
  unit_name: string;
  quantity: string;
};

type ActiveTab = 'action' | 'itinerary' | 'supply';

interface RoutedMissionSectionProps {
  missionId: string;
  anchorRequestId: string;
  categoryLabel: string;
  kindInfo: { label: string; color: string; bg: string } | null;
  declaredDanger?: boolean;
  requestEvidence?: MissionEvidenceItem[];
  refreshToken: number;
  selfSupplied: boolean;
  onChanged: () => void;
  onViewEvidence: (evidenceId: string, mimeType: string) => void;
}

export const RoutedMissionSection: React.FC<RoutedMissionSectionProps> = ({
  missionId,
  anchorRequestId,
  categoryLabel,
  kindInfo,
  declaredDanger = false,
  requestEvidence = [],
  refreshToken,
  selfSupplied,
  onChanged,
  onViewEvidence,
}) => {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const modalKeyboardOffset = Platform.OS === 'android' ? keyboardHeight : 0;

  const [view, setView] = useState<MissionRouteView | null>(null);
  const [supplies, setSupplies] = useState<SupplyTeamRequest[]>([]);
  const [supplyPage, setSupplyPage] = useState<MissionSupply | null>(null);
  const [olderSupplyCursor, setOlderSupplyCursor] = useState<string | null | undefined>(undefined);
  const [loadingOlderSupply, setLoadingOlderSupply] = useState(false);
  const [supplyRowLimit, setSupplyRowLimit] = useState(MOBILE_PAGE_SIZE);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [busy, setBusy] = useState(false);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  const [activeTab, setActiveTab] = useState<ActiveTab>('action');
  const [expandedStopId, setExpandedStopId] = useState<string | null>(null);
  const [descExpanded, setDescExpanded] = useState(false);

  const [noteModal, setNoteModal] = useState<{
    mode: 'DECLINE' | 'COMPLETE_STOP' | 'FAIL_STOP' | 'DELIVER_SUPPLY' | 'RETURN_SUPPLY' | 'CANCEL_SUPPLY';
    title: string;
    subtitle: string;
    placeholder: string;
    submitLabel: string;
    danger?: boolean;
    supplyReceipt?: SupplyTeamRequest;
    targetRequestId?: string;
    stopId?: string;
  } | null>(null);
  const [noteValue, setNoteValue] = useState('');
  const [noteError, setNoteError] = useState<string | undefined>();

  // Supply request modal
  const [supplyModalOpen, setSupplyModalOpen] = useState(false);
  const [supplyDraftLoading, setSupplyDraftLoading] = useState(false);
  const [supplyDraftLines, setSupplyDraftLines] = useState<SupplyDraftLine[]>([]);
  const [supplyDraftError, setSupplyDraftError] = useState('');
  const [supplyToast, setSupplyToast] = useState('');

  const commandKeys = useRef(new Map<string, string>());
  const snapshotGeneration = useRef(0);
  const getCommandKey = (signature: string) => {
    if (!commandKeys.current.has(signature)) {
      commandKeys.current.set(signature, generateUUID());
    }
    return commandKeys.current.get(signature)!;
  };

  const loadRouteSnapshot = useCallback(async () => {
    const generation = ++snapshotGeneration.current;
    const next = await ResponseApi.getMissionRoute(missionId);
    let supply: MissionSupply | null = null;
    if (!selfSupplied && (next.route?.supply_plan || next.initial_route?.supply_plan)) {
      try {
        supply = await LogisticsApi.getMissionSupply(missionId);
      } catch {
        // Keep the visible history and suspend supply-dependent actions.
      }
    } else {
      supply = { items: [], can_request: false, can_settle: false };
    }
    return { next, supply, generation };
  }, [missionId, selfSupplied]);

  const applySupplyPage = useCallback((page: MissionSupply | null, resetHistory = false) => {
    setSupplyPage(page);
    if (!page) return;
    if (resetHistory) {
      setOlderSupplyCursor(undefined);
      setSupplies(page.items);
      return;
    }
    setSupplies(previous => {
      const freshIds = new Set(page.items.map(receipt => receipt.id));
      return [...page.items, ...previous.filter(receipt => !freshIds.has(receipt.id))];
    });
  }, []);

  useEffect(() => {
    let live = true;
    void loadRouteSnapshot()
      .then(({ next, supply, generation }) => {
        if (!live || generation !== snapshotGeneration.current) return;
        setView(next);
        setLoadError('');
        applySupplyPage(supply, true);
        if (TERMINAL_MISSION_STATUSES.includes(next.status)) {
          setActiveTab((prev) => (prev === 'action' ? 'itinerary' : prev));
        }
      })
      .catch((cause: unknown) => {
        if (!live) return;
        setLoadError(getApiErrorMessage(cause, 'Không thể tải tuyến nhiệm vụ.'));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [applySupplyPage, loadRouteSnapshot, revision, refreshToken]);

  const isTerminal = view ? TERMINAL_MISSION_STATUSES.includes(view.status) : false;
  const shouldPollRoute = view !== null && (!isTerminal || supplies.some((receipt) =>
    receipt.returns?.some((entry) => entry.status === 'REQUESTED'),
  ));

  useFocusEffect(useCallback(() => {
    if (!shouldPollRoute) return;
    let live = true;
    let inFlight = false;
    const timer = setInterval(async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const { next, supply, generation } = await loadRouteSnapshot();
        if (!live || generation !== snapshotGeneration.current) return;
        setView(next);
        setLoadError('');
        applySupplyPage(supply);
      } catch (cause) {
        if (live && isApiErrorCode(cause, 'FORBIDDEN', 'NOT_FOUND')) {
          setView(null);
          setLoadError(getApiErrorMessage(cause, 'Không thể tải tuyến nhiệm vụ.'));
        }
      } finally {
        inFlight = false;
      }
    }, 5000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [applySupplyPage, loadRouteSnapshot, shouldPollRoute]));

  const currentStop: MissionRouteStop | undefined = view?.stops.find(
    (stop) => !DONE_STOP_STATUSES.includes(stop.status),
  );
  const itineraryNav = useCursorNav(view?.stops.length ?? 0);

  const canManageRoute = Boolean(view?.can_manage) && !view?.on_behalf && !isTerminal;
  const routeReady = view?.route_state === 'READY';

  const executeRouteAction = async (
    action: MissionRouteActionType,
    options?: { stopId?: string; note?: string },
  ) => {
    if (!view || busy) return;
    setBusy(true);
    setActionError('');
    const payload = {
      action,
      expected_version: view.version,
      ...(options?.stopId ? { stop_id: options.stopId } : {}),
      ...(options?.note?.trim() ? { note: options.note.trim() } : {}),
    };
    try {
      await ResponseApi.executeMissionRouteAction(
        missionId,
        payload,
        getCommandKey(JSON.stringify(payload)),
      );
      setNoteModal(null);
      setNoteValue('');
      setNoteError(undefined);
      setRevision((n) => n + 1);
      onChanged();
    } catch (cause) {
      const msg = getApiErrorMessage(cause, 'Chưa cập nhật được tiến độ tuyến nhiệm vụ.');
      setActionError(msg);
      if (isApiErrorCode(cause, 'VERSION_CONFLICT', 'ROUTE_STALE', 'STATE_TRANSITION_INVALID')) {
        setRevision((n) => n + 1);
      }
      Alert.alert('Không thể thực hiện', msg);
    } finally {
      setBusy(false);
    }
  };

  const uploadStopEvidenceAsset = async (asset: ImagePicker.ImagePickerAsset) => {
    if (!currentStop || currentStop.kind !== 'SOS' || uploadBusy || busy) return;
    const mimeType = getSupportedEvidenceMimeType(asset);
    if (!mimeType) {
      Alert.alert('Định dạng chưa hỗ trợ', 'Chỉ hỗ trợ ảnh JPEG, PNG hoặc video MP4.');
      return;
    }
    if (asset.fileSize !== undefined && asset.fileSize > getEvidenceSizeLimitBytes(mimeType)) {
      Alert.alert(
        'Tệp quá lớn',
        mimeType === 'video/mp4'
          ? 'Video MP4 phải có dung lượng không quá 50 MB.'
          : 'Ảnh phải có dung lượng không quá 10 MB.',
      );
      return;
    }

    setUploadBusy(true);
    setActionError('');
    try {
      const uploadId = generateUUID();
      await ResponseApi.uploadMissionEvidence(
        missionId,
        {
          uri: asset.uri,
          name:
            asset.fileName ||
            `mission-stop-${currentStop.id}-${uploadId.slice(0, 8)}${
              mimeType === 'video/mp4' ? '.mp4' : mimeType === 'image/png' ? '.png' : '.jpg'
            }`,
          type: mimeType,
        },
        uploadId,
        currentStop.id,
      );
      Alert.alert('Đã tải lên minh chứng', 'Ảnh/video minh chứng đã được gắn vào điểm SOS này.');
      setRevision((n) => n + 1);
      onChanged();
    } catch (cause) {
      Alert.alert('Chưa tải được minh chứng', getApiErrorMessage(cause, 'Không thể tải tệp minh chứng lên.'));
    } finally {
      setUploadBusy(false);
    }
  };

  const handlePickStopEvidenceFromLibrary = async () => {
    if (!currentStop || currentStop.kind !== 'SOS' || uploadBusy || busy) return;
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Quyền thư viện', 'Vui lòng cấp quyền truy cập thư viện ảnh/video.');
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsEditing: false,
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        await uploadStopEvidenceAsset(result.assets[0]);
      }
    } catch {
      Alert.alert('Thông báo', 'Không thể mở thư viện ảnh và video.');
    }
  };

  const openNoteModal = (
    mode: 'DECLINE' | 'COMPLETE_STOP' | 'FAIL_STOP' | 'DELIVER_SUPPLY' | 'RETURN_SUPPLY' | 'CANCEL_SUPPLY',
    supplyReceipt?: SupplyTeamRequest,
    targetRequestId?: string,
  ) => {
    setNoteValue('');
    setNoteError(undefined);
    if (mode === 'DECLINE') {
      setNoteModal({
        mode,
        title: 'Từ chối nhiệm vụ',
        subtitle: 'Nêu rõ lý do để điều phối viên sắp xếp đội khác:',
        placeholder: 'Ví dụ: Đội đang thiếu phương tiện phù hợp...',
        submitLabel: 'Xác nhận từ chối',
        danger: true,
      });
    } else if (mode === 'FAIL_STOP') {
      const isWarehouse = currentStop?.kind === 'WAREHOUSE';
      setNoteModal({
        mode,
        stopId: currentStop?.id,
        title: isWarehouse ? 'Bỏ qua điểm lấy hàng tại kho' : 'Báo không hoàn thành SOS',
        subtitle: isWarehouse
          ? 'Ghi rõ lý do không thể lấy hàng tại kho (nếu có phiếu đang mở, hãy hủy phiếu trước). Hệ thống sẽ tính lại tuyến cho các điểm còn lại:'
          : 'Hệ thống sẽ ghi nhận trở ngại và tự tính lại tuyến cho các điểm còn lại:',
        placeholder: isWarehouse
          ? 'Ví dụ: Đường vào kho bị ngập sâu, không thể tiếp cận kho...'
          : 'Ví dụ: Đường ngập sâu bị chia cắt, không thể tiếp cận...',
        submitLabel: isWarehouse ? 'Xác nhận bỏ qua kho' : 'Xác nhận báo trở ngại',
        danger: true,
      });
    } else if (mode === 'COMPLETE_STOP') {
      const deliveryOnly = currentStop?.delivery_only;
      setNoteModal({
        mode,
        stopId: currentStop?.id,
        title: deliveryOnly ? 'Hoàn thành giao bổ sung' : 'Hoàn thành tại điểm SOS',
        subtitle: 'Ghi kết quả thực tế tại điểm để điều phối viên tiếp tục xử lý hồ sơ.',
        placeholder: deliveryOnly ? 'Ghi kết quả giao bổ sung' : 'Ghi kết quả cứu hộ hoặc hỗ trợ',
        submitLabel: 'Lưu kết quả',
      });
    } else if (mode === 'DELIVER_SUPPLY' && supplyReceipt) {
      setNoteModal({
        mode,
        title: 'Xác nhận giao hàng tại SOS',
        subtitle: 'Cần ghi chú người nhận và số lượng hàng đã bàn giao tại điểm SOS.',
        placeholder: 'Ví dụ: Đã bàn giao đủ gạo và nước uống cho hộ dân...',
        submitLabel: 'Xác nhận đã giao hàng',
        supplyReceipt,
        targetRequestId,
      });
    } else if (mode === 'RETURN_SUPPLY' && supplyReceipt) {
      setNoteValue('Điểm SOS trong tuyến không hoàn thành; hàng chưa giao được đội mang về kho.');
      setNoteModal({
        mode,
        title: 'Yêu cầu trả hàng về kho',
        subtitle: `Phần hàng chưa giao sẽ được mang về ${supplyReceipt.warehouse?.name || 'kho đã nhận'} để quản lý vận hành kiểm đếm và xác nhận nhập lại kho:`,
        placeholder: 'Nhập lý do trả lại hàng về kho...',
        submitLabel: 'Gửi yêu cầu trả hàng',
        danger: true,
        supplyReceipt,
        targetRequestId,
      });
    } else if (mode === 'CANCEL_SUPPLY' && supplyReceipt) {
      setNoteModal({
        mode,
        title: 'Hủy phiếu lấy hàng',
        subtitle: 'Nhập lý do hủy phiếu lấy hàng này:',
        placeholder: 'Ví dụ: Cần điều chỉnh lại số lượng mặt hàng...',
        submitLabel: 'Xác nhận hủy phiếu',
        danger: true,
        supplyReceipt,
      });
    }
  };

  const noteMaxLength = noteModal && (
    noteModal.mode === 'DELIVER_SUPPLY' ||
    noteModal.mode === 'RETURN_SUPPLY' ||
    noteModal.mode === 'CANCEL_SUPPLY'
  )
    ? 1000
    : 2000;

  const handleNoteModalSubmit = async () => {
    if (!noteModal || busy) return;
    if (noteModal.stopId && noteModal.stopId !== currentStop?.id) {
      setNoteError('Điểm đang xử lý đã thay đổi. Hãy đóng biểu mẫu và kiểm tra tuyến mới.');
      return;
    }
    const text = noteValue.trim();
    if (!text) {
      setNoteError('Vui lòng nhập nội dung ghi chú / lý do.');
      return;
    }
    if (text.length > noteMaxLength) {
      setNoteError(`Nội dung không được vượt quá ${noteMaxLength.toLocaleString('vi-VN')} ký tự.`);
      return;
    }
    setNoteError(undefined);

    if (noteModal.mode === 'DECLINE') {
      await executeRouteAction('DECLINE', { note: text });
    } else if (noteModal.mode === 'COMPLETE_STOP' && currentStop) {
      await executeRouteAction('COMPLETE_STOP', { stopId: currentStop.id, note: text });
    } else if (noteModal.mode === 'FAIL_STOP' && currentStop) {
      await executeRouteAction('FAIL_STOP', { stopId: currentStop.id, note: text });
    } else if (noteModal.mode === 'DELIVER_SUPPLY' && noteModal.supplyReceipt) {
      setBusy(true);
      setActionError('');
      try {
        const targetRequestId = noteModal.targetRequestId || currentStop?.request_id || undefined;
        const sig = `deliver:${noteModal.supplyReceipt.id}:${noteModal.supplyReceipt.version}:${targetRequestId ?? ''}:${text}`;
        await LogisticsApi.deliverSupplyRequest(
          noteModal.supplyReceipt.id,
          noteModal.supplyReceipt.version,
          text,
          getCommandKey(sig),
          targetRequestId,
        );
        setNoteModal(null);
        setNoteValue('');
        Alert.alert('Đã xác nhận giao hàng', 'Hàng cứu trợ tại điểm SOS này đã được ghi nhận đã giao.');
        setRevision((n) => n + 1);
        onChanged();
      } catch (cause) {
        const msg = getApiErrorMessage(cause, 'Không thể xác nhận giao hàng.');
        setActionError(msg);
        Alert.alert('Lỗi', msg);
      } finally {
        setBusy(false);
      }
    } else if (noteModal.mode === 'RETURN_SUPPLY' && noteModal.supplyReceipt && noteModal.targetRequestId) {
      setBusy(true);
      setActionError('');
      try {
        const sig = `return:${noteModal.supplyReceipt.id}:${noteModal.targetRequestId}:${noteModal.supplyReceipt.version}`;
        await LogisticsApi.settleSupplyRequest(
          noteModal.supplyReceipt.id,
          'returns',
          {
            expected_version: noteModal.supplyReceipt.version,
            request_id: noteModal.targetRequestId,
            reason: text,
          },
          getCommandKey(sig),
        );
        setNoteModal(null);
        setNoteValue('');
        Alert.alert('Đã gửi yêu cầu trả hàng', 'Quản lý vận hành sẽ kiểm đếm và xác nhận nhập lại kho.');
        setRevision((n) => n + 1);
        onChanged();
      } catch (cause) {
        const msg = getApiErrorMessage(cause, 'Không thể gửi yêu cầu trả hàng về kho.');
        setActionError(msg);
        Alert.alert('Lỗi', msg);
      } finally {
        setBusy(false);
      }
    } else if (noteModal.mode === 'CANCEL_SUPPLY' && noteModal.supplyReceipt) {
      setBusy(true);
      setActionError('');
      try {
        const sig = `cancel-supply:${noteModal.supplyReceipt.id}:${noteModal.supplyReceipt.version}:${text}`;
        await LogisticsApi.cancelSupplyRequest(
          noteModal.supplyReceipt.id,
          noteModal.supplyReceipt.version,
          text,
          getCommandKey(sig),
        );
        setNoteModal(null);
        setNoteValue('');
        setRevision((n) => n + 1);
        onChanged();
      } catch (cause) {
        const msg = getApiErrorMessage(cause, 'Không thể hủy phiếu hàng.');
        setActionError(msg);
        Alert.alert('Lỗi', msg);
      } finally {
        setBusy(false);
      }
    }
  };

  const supplyPlan = selfSupplied ? null : view?.route?.supply_plan ?? null;
  const nextSupplyCursor = olderSupplyCursor === undefined ? supplyPage?.cursor : olderSupplyCursor;
  const hasOpenPickup = supplies.some(receipt => receipt.status === 'READY');
  const hasUnsettledPickup = supplies.some(receipt =>
    receipt.status === 'HANDED_OVER' && receipt.routed_delivery && receipt.lines.some(line => {
      const requestId = line.request_id ?? receipt.request_id;
      return Number(line.reserved_quantity) > 0 && !line.delivered_at &&
        !receipt.returns?.some(entry => entry.request_id === requestId && entry.status === 'CONFIRMED');
    }),
  );
  const plannedTargets = supplyPlan?.targets ?? [];
  const pickupComplete = plannedTargets.length > 0 && plannedTargets.every(target =>
    supplies.some(receipt => receipt.status === 'HANDED_OVER' && receipt.routed_delivery &&
      receiptCoversTarget(receipt, target.request_id)),
  );
  const currentTargetId = currentStop?.request_id;
  const warehouseFailed = Boolean(view?.stops.some(stop => stop.kind === 'WAREHOUSE' && stop.status === 'FAILED'));
  const currentStopHasPlannedDelivery = currentStop?.kind === 'SOS' &&
    plannedTargets.some(target => target.request_id === currentTargetId);
  const deliveryBlockedBySkippedWarehouse =
    currentStopHasPlannedDelivery && warehouseFailed && currentStop?.needs_rescue === false;
  const mustDeliverAtCurrentStop = currentStopHasPlannedDelivery && !warehouseFailed;
  const currentDeliveryComplete = Boolean(currentTargetId && supplies.some(receipt =>
    receipt.status === 'HANDED_OVER' && receipt.routed_delivery &&
    receiptCoversTarget(receipt, currentTargetId) && isTargetDelivered(receipt, currentTargetId),
  ));
  const canCompleteStop = currentStop?.kind === 'WAREHOUSE'
    ? Boolean(supplyPage && pickupComplete)
    : !deliveryBlockedBySkippedWarehouse && (!mustDeliverAtCurrentStop || Boolean(supplyPage && currentDeliveryComplete));
  const canSkipWarehouse = Boolean(supplyPage && !nextSupplyCursor && !hasOpenPickup && !hasUnsettledPickup);

  const loadOlderSupply = async () => {
    if (!nextSupplyCursor || loadingOlderSupply) return;
    setLoadingOlderSupply(true);
    try {
      const page = await LogisticsApi.getMissionSupply(missionId, undefined, nextSupplyCursor);
      setSupplies(previous => {
        const existingIds = new Set(previous.map(receipt => receipt.id));
        return [...previous, ...page.items.filter(receipt => !existingIds.has(receipt.id))];
      });
      setOlderSupplyCursor(page.cursor ?? null);
      setSupplyRowLimit(limit => limit + MOBILE_PAGE_SIZE);
    } catch (cause) {
      Alert.alert('Chưa tải được phiếu hàng', getApiErrorMessage(cause, 'Vui lòng thử lại.'));
    } finally {
      setLoadingOlderSupply(false);
    }
  };

  const supplyRows = [...new Set([
    ...(supplyPlan?.targets ?? []).map(target => target.request_id),
    ...supplies.filter(receipt => receipt.status === 'HANDED_OVER').flatMap(receipt =>
      receipt.lines.map(line => line.request_id ?? receipt.request_id)),
  ])].flatMap<{ requestId: string; receipt?: SupplyTeamRequest }>(requestId => {
    if (!requestId) return [];
    const receipts = supplies.filter(receipt => ['READY', 'HANDED_OVER'].includes(receipt.status) && receiptCoversTarget(receipt, requestId));
    return receipts.length ? receipts.map(receipt => ({ requestId, receipt })) : [{ requestId, receipt: undefined }];
  });
  const activeGroupedReceipt = supplies.find(s => s.status === 'READY');
  const eligibleSupplyTargets = plannedTargets.filter((target) => {
    if (!supplyPage?.can_request || hasOpenPickup || nextSupplyCursor) return false;
    const hasOpenOrDone = supplies.some(
      (s) => ['READY', 'HANDED_OVER'].includes(s.status) && receiptCoversTarget(s, target.request_id),
    );
    if (hasOpenOrDone) return false;
    const stop = view?.stops.find((s) => s.request_id === target.request_id);
    return view
      ? canRequestRouteSupply(view.status, view.route_state, currentStop?.kind, stop?.status)
      : false;
  });

  const currentSosUndeliveredReceipt =
    canManageRoute && supplyPage?.can_settle && mustDeliverAtCurrentStop && currentTargetId
      ? supplies.find(
          (s) =>
            s.status === 'HANDED_OVER' && s.routed_delivery &&
            receiptCoversTarget(s, currentTargetId) &&
            !isTargetDelivered(s, currentTargetId),
        )
      : undefined;

  const hasPendingSupplyAction =
    eligibleSupplyTargets.length > 0 ||
    (currentStop?.kind === 'WAREHOUSE' && supplies.some((s) => s.status === 'READY')) ||
    Boolean(currentSosUndeliveredReceipt && currentStop?.status === 'ON_SCENE');

  const openSupplyRequestModal = async () => {
    if (supplyDraftLoading || !eligibleSupplyTargets.length || eligibleSupplyTargets.length !== plannedTargets.length) return;
    setSupplyModalOpen(true);
    setSupplyDraftLoading(true);
    setSupplyDraftLines([]);
    setSupplyDraftError('');
    setSupplyToast('');
    try {
      const groups = await Promise.all(
        eligibleSupplyTargets.map(async (target) => {
          const { lines } = await LogisticsApi.getSupplySuggestion(missionId, target.request_id);
          return lines.map((line) => ({
            request_id: target.request_id,
            item_id: line.item_id,
            item_name: line.item_name,
            unit_name: line.unit_name,
            quantity: line.quantity,
          }));
        }),
      );
      setSupplyDraftLines(groups.flat());
    } catch (cause) {
      setSupplyDraftError(getApiErrorMessage(cause, 'Chưa tải được đề xuất hàng cứu trợ.'));
    } finally {
      setSupplyDraftLoading(false);
    }
  };

  const submitRouteSupplyRequests = async () => {
    if (busy) return;
    if (!supplyPlan || !eligibleSupplyTargets.length || eligibleSupplyTargets.length !== plannedTargets.length) {
      setSupplyDraftError('Lịch lấy hàng đã thay đổi. Hãy đóng biểu mẫu và mở lại để tải danh sách mới.');
      return;
    }
    const normalizedLines = supplyDraftLines.map((line) => ({
      ...line,
      normalized: normalizeQuantityInput(line.quantity),
    }));
    const invalidLine = normalizedLines.find(
      (line) => line.normalized !== '' && !DECIMAL_QUANTITY_REGEX.test(line.normalized),
    );
    if (invalidLine) {
      setSupplyDraftError(`Số lượng của "${invalidLine.item_name}" không hợp lệ. Vui lòng nhập số dương hợp lệ.`);
      return;
    }

    const targetIds = new Set(eligibleSupplyTargets.map(target => target.request_id));
    const wantedLines = normalizedLines
      .filter((line) => targetIds.has(line.request_id) && line.normalized !== '' && Number(line.normalized) > 0)
      .map(({ request_id, item_id, normalized }) => ({
        request_id,
        item_id,
        quantity: normalized,
      }));

    if (
      eligibleSupplyTargets.some(
        (target) => !wantedLines.some((line) => line.request_id === target.request_id),
      )
    ) {
      setSupplyDraftError('Mỗi SOS cần ít nhất một mặt hàng có số lượng lớn hơn 0.');
      return;
    }
    if (wantedLines.length > SUPPLY_REQUEST_MAX_LINES) {
      setSupplyDraftError(`Phiếu hàng tối đa ${SUPPLY_REQUEST_MAX_LINES} dòng mặt hàng.`);
      return;
    }

    setBusy(true);
    setSupplyDraftError('');
    try {
      const sig = JSON.stringify({
        mission_id: missionId,
        warehouse_id: supplyPlan.warehouse.id,
        lines: wantedLines,
      });
      await LogisticsApi.createSupplyRequest(missionId, wantedLines, getCommandKey(sig), {
        warehouse_id: supplyPlan.warehouse.id,
      });
      setSupplyToast('Đã gửi một phiếu hàng chung cho cả nhiệm vụ. Đọc mã nhận hàng bên dưới cho thủ kho.');
      setSupplyModalOpen(false);
      setActiveTab('supply');
      setRevision((n) => n + 1);
      onChanged();
    } catch (cause) {
      setSupplyDraftError(getApiErrorMessage(cause, 'Chưa gửi được yêu cầu hàng.'));
    } finally {
      setBusy(false);
    }
  };

  const openGoogleMaps = (lat: number, lng: number) => {
    const url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=driving`;
    Linking.openURL(url).catch(() =>
      Alert.alert('Không thể mở bản đồ', 'Thiết bị không hỗ trợ ứng dụng bản đồ điều hướng.'),
    );
  };

  const handleCopyPickupCode = async (code: string) => {
    await Clipboard.setStringAsync(code);
    Alert.alert('Đã sao chép', `Mã nhận hàng ${code} đã được sao chép.`);
  };

  if (loading && !view) {
    return (
      <View style={styles.card}>
        <ActivityIndicator color={THEME.colors.primary.main} />
        <Text style={[styles.mutedText, { textAlign: 'center', marginTop: 8 }]}>
          Đang tải tuyến nhiệm vụ...
        </Text>
      </View>
    );
  }

  if (!view) {
    return (
      <View style={styles.card}>
        <Text style={styles.errorText}>{loadError || 'Không thể tải tuyến nhiệm vụ.'}</Text>
        <TouchableOpacity style={styles.secondaryBtn} onPress={() => setRevision((n) => n + 1)}>
          <RefreshCw size={15} color={THEME.colors.primary.main} />
          <Text style={styles.secondaryBtnText}>Thử tải lại</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const sosStops = view.stops.filter((s) => s.kind === 'SOS');
  const completedCount = sosStops.filter((s) => s.status === 'COMPLETED').length;
  const failedCount = sosStops.filter((s) => s.status === 'FAILED').length;
  const cancelledCount = sosStops.filter((s) => s.status === 'CANCELLED').length;
  const totalSos = sosStops.length;
  const remainingCount = totalSos - completedCount - failedCount - cancelledCount;

  const stopNames: Record<string, string> = Object.fromEntries(
    view.stops.filter((s) => s.request_id).map((s) => [s.request_id!, s.tracking_code || 'SOS']),
  );

  const displayedRoute = view.route || view.initial_route;
  const taskAt = (stop: MissionRouteStop) => routeStopTask(stop, Boolean(
    !selfSupplied && (view.initial_route ?? view.route)?.supply_plan?.targets.some(target => target.request_id === stop.request_id),
  ));
  const distanceKm = displayedRoute ? (displayedRoute.distance_m / 1000).toFixed(1) : null;
  const durationMin = displayedRoute ? Math.ceil(displayedRoute.duration_s / 60) : null;

  const effectiveTab: ActiveTab =
    activeTab === 'supply' && !supplyRows.length
      ? isTerminal
        ? 'itinerary'
        : 'action'
      : activeTab === 'action' && isTerminal
        ? 'itinerary'
        : activeTab;

  return (
    <View style={styles.root}>
      {/* 1. THẺ TÓM TẮT GỌN Ở TRÊN CÙNG */}
      <View style={styles.summaryCard}>
        <View style={styles.summaryTopRow}>
          <View style={styles.pillsWrap}>
            <View style={styles.categoryPill}>
              <Text style={styles.categoryPillText}>{categoryLabel}</Text>
            </View>
            {kindInfo && (
              <View style={[styles.kindPill, { backgroundColor: kindInfo.bg }]}>
                <Text style={[styles.kindPillText, { color: kindInfo.color }]}>{kindInfo.label}</Text>
              </View>
            )}
          </View>
          <StatusBadge missionStatus={view.status} />
        </View>

        {declaredDanger && (
          <View style={styles.dangerStrip}>
            <AlertTriangle size={14} color={THEME.colors.emergency.main} />
            <Text style={styles.dangerStripText}>Có cảnh báo nguy cơ đe dọa tính mạng</Text>
          </View>
        )}

        {/* Thanh tiến độ + thông số 1 dòng */}
        <View style={styles.statsRow}>
          <Text style={styles.statsHighlight}>
            {completedCount}/{totalSos} SOS hoàn thành
          </Text>
          {distanceKm !== null && durationMin !== null && (
            <Text style={styles.statsMeta}>
              {distanceKm} km · ~{durationMin} phút
            </Text>
          )}
        </View>

        {totalSos > 0 && (
          <View style={styles.progressBarTrack}>
            {completedCount > 0 && (
              <View style={[styles.progressSeg, { flex: completedCount, backgroundColor: '#16A34A' }]} />
            )}
            {failedCount > 0 && (
              <View style={[styles.progressSeg, { flex: failedCount, backgroundColor: '#DC2626' }]} />
            )}
            {cancelledCount > 0 && (
              <View style={[styles.progressSeg, { flex: cancelledCount, backgroundColor: '#94A3B8' }]} />
            )}
            {remainingCount > 0 && (
              <View style={[styles.progressSeg, { flex: remainingCount, backgroundColor: '#E2E8F0' }]} />
            )}
          </View>
        )}

        {(failedCount > 0 || cancelledCount > 0) && (
          <View style={styles.miniLegend}>
            {failedCount > 0 && <Text style={[styles.miniLegendText, { color: '#DC2626' }]}>Thất bại: {failedCount}</Text>}
            {cancelledCount > 0 && <Text style={styles.miniLegendText}>Đã hủy: {cancelledCount}</Text>}
            {remainingCount > 0 && <Text style={styles.miniLegendText}>Còn lại: {remainingCount}</Text>}
          </View>
        )}

        {/* Thông báo tính lại tuyến / lỗi (chỉ hiện khi cần) */}
        {!isTerminal && !routeReady && (
          <View style={[styles.banner, view.route_state === 'FAILED' ? styles.bannerError : styles.bannerInfo]}>
            {view.route_state === 'FAILED' ? (
              <View style={{ gap: 6 }}>
                <Text style={styles.bannerErrorText}>
                  {view.route_error === 'ROUTE_ORIGIN_REQUIRED'
                    ? 'Đội cần cập nhật vị trí trước khi tính lại tuyến.'
                    : 'Chưa tính được tuyến mới. Vui lòng thử lại.'}
                </Text>
                {canManageRoute && (
                  <TouchableOpacity
                    style={styles.inlineRetryBtn}
                    disabled={busy}
                    onPress={() => void executeRouteAction('RETRY_ROUTE')}
                  >
                    <RefreshCw size={14} color={THEME.colors.primary.main} />
                    <Text style={styles.inlineRetryText}>Tính lại tuyến</Text>
                  </TouchableOpacity>
                )}
              </View>
            ) : (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ActivityIndicator size="small" color={THEME.colors.primary.main} />
                <Text style={styles.bannerInfoText}>Đang tính lại tuyến từ vị trí đội...</Text>
              </View>
            )}
          </View>
        )}

        {!isTerminal && routeReady && view.route_revision > 1 && (
          <View style={[styles.banner, styles.bannerInfo]}>
            <Text style={styles.bannerInfoText}>Tuyến còn lại đã được cập nhật (lần {view.route_revision}).</Text>
          </View>
        )}

        {(actionError || loadError) ? (
          <View style={[styles.banner, styles.bannerError]}>
            <Text style={styles.bannerErrorText}>{actionError || loadError}</Text>
          </View>
        ) : null}
      </View>

      {/* Bản đồ tuyến đường SOS (giống giao diện Web) */}
      <MissionRouteMapCard view={view} currentStopId={currentStop?.id} />

      {/* 2. THANH CHUYỂN TAB GỌN GÀNG */}
      <View style={styles.tabBar}>
        {!isTerminal && (
          <TouchableOpacity
            style={[styles.tabBtn, effectiveTab === 'action' && styles.tabBtnActive]}
            onPress={() => setActiveTab('action')}
          >
            <Text style={[styles.tabText, effectiveTab === 'action' && styles.tabTextActive]}>
              Tác chiến
            </Text>
          </TouchableOpacity>
        )}
        <TouchableOpacity
          style={[styles.tabBtn, effectiveTab === 'itinerary' && styles.tabBtnActive]}
          onPress={() => setActiveTab('itinerary')}
        >
          <Text style={[styles.tabText, effectiveTab === 'itinerary' && styles.tabTextActive]}>
            Lịch trình ({view.stops.length})
          </Text>
        </TouchableOpacity>
        {supplyRows.length > 0 && (
          <TouchableOpacity
            style={[styles.tabBtn, effectiveTab === 'supply' && styles.tabBtnActive]}
            onPress={() => setActiveTab('supply')}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
              <Text style={[styles.tabText, effectiveTab === 'supply' && styles.tabTextActive]}>
                Hàng hóa ({supplyRows.length})
              </Text>
              {hasPendingSupplyAction && <View style={styles.tabDot} />}
            </View>
          </TouchableOpacity>
        )}
      </View>

      {/* 3. NỘI DUNG TAB: TÁC CHIẾN (ĐIỂM HIỆN TẠI) */}
      {effectiveTab === 'action' && currentStop && !isTerminal && (
        <View style={styles.card}>
          {/* Tiêu đề điểm hiện tại */}
          <View style={styles.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <View style={styles.activeSeqCircle}>
                <Text style={styles.activeSeqText}>{currentStop.sequence}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.stopEyebrow}>
                  {currentStop.kind === 'WAREHOUSE' ? 'ĐIỂM LẤY HÀNG' : 'ĐIỂM SOS HIỆN TẠI'}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Text style={styles.stopTitle} numberOfLines={1}>
                    {currentStop.kind === 'WAREHOUSE'
                      ? 'Kho lấy hàng cứu trợ'
                      : currentStop.tracking_code || 'Điểm SOS'}
                  </Text>
                  {currentStop.priority && PRIORITY_LABELS[currentStop.priority] && (
                    <Text
                      style={[
                        styles.priorityChip,
                        {
                          color: PRIORITY_LABELS[currentStop.priority].color,
                          backgroundColor: PRIORITY_LABELS[currentStop.priority].bg,
                        },
                      ]}
                    >
                      {currentStop.priority}
                    </Text>
                  )}
                </View>
              </View>
            </View>
            <View
              style={[
                styles.stopStatusPill,
                { backgroundColor: MISSION_STOP_STATUS_LABELS[currentStop.status]?.bg || '#F1F5F9' },
              ]}
            >
              <Text
                style={[
                  styles.stopStatusText,
                  { color: MISSION_STOP_STATUS_LABELS[currentStop.status]?.color || '#334155' },
                ]}
              >
                {MISSION_STOP_STATUS_LABELS[currentStop.status]?.label || currentStop.status}
              </Text>
            </View>
          </View>

          {/* Mô tả gọn có thể mở rộng */}
          {currentStop.description ? (
            <TouchableOpacity activeOpacity={0.8} onPress={() => setDescExpanded((v) => !v)}>
              <Text style={styles.stopDesc} numberOfLines={descExpanded ? undefined : 3}>
                {currentStop.description}
              </Text>
              {currentStop.description.length > 110 && (
                <Text style={styles.expandLink}>{descExpanded ? 'Thu gọn' : 'Xem thêm'}</Text>
              )}
            </TouchableOpacity>
          ) : null}

          {/* Thông tin phụ 1 dòng */}
          <View style={styles.metaChipRow}>
            <Text style={styles.roleNoticeText}>{taskAt(currentStop)}</Text>
            {currentStop.kind === 'SOS' && currentStop.people_affected != null && (
              <View style={styles.metaChip}>
                <Users size={13} color={THEME.colors.text.secondary} />
                <Text style={styles.metaChipText}>{currentStop.people_affected} người</Text>
              </View>
            )}
            <View style={styles.metaChip}>
              <MapPin size={13} color={THEME.colors.text.secondary} />
              <Text style={styles.metaChipText}>
                Đã ghim vị trí trên bản đồ
              </Text>
            </View>
          </View>

          {/* Nút chỉ đường + Gọi điện gọn trên 1 hàng */}
          <View style={styles.quickActionRow}>
            <TouchableOpacity
              style={[styles.navBtn, { flex: 1 }]}
              onPress={() => openGoogleMaps(currentStop.location.latitude, currentStop.location.longitude)}
            >
              <Navigation size={16} color="#FFFFFF" />
              <Text style={styles.navBtnText}>Chỉ đường Maps</Text>
            </TouchableOpacity>
            {currentStop.reporter_contact_phone ? (
              <TouchableOpacity
                style={styles.callBtn}
                onPress={() =>
                  Linking.openURL(`tel:${currentStop.reporter_contact_phone}`).catch(() =>
                    Alert.alert('Không thể gọi điện', 'Thiết bị không hỗ trợ cuộc gọi.'),
                  )
                }
              >
                <Phone size={16} color="#FFFFFF" />
                <Text style={styles.callBtnText}>Gọi điện</Text>
              </TouchableOpacity>
            ) : null}
          </View>

          {/* Lối tắt hàng hóa nếu điểm hiện tại cần xử lý hàng */}
          {supplyPlan && hasPendingSupplyAction && (
            <TouchableOpacity
              style={styles.supplyCallout}
              activeOpacity={0.8}
              onPress={() => {
                if (currentSosUndeliveredReceipt && currentStop.status === 'ON_SCENE') {
                  openNoteModal('DELIVER_SUPPLY', currentSosUndeliveredReceipt, currentStop.request_id ?? undefined);
                } else {
                  setActiveTab('supply');
                }
              }}
            >
              <Package size={16} color="#B45309" />
              <Text style={styles.supplyCalloutText} numberOfLines={2}>
                {currentSosUndeliveredReceipt && currentStop.status === 'ON_SCENE'
                  ? 'Cần xác nhận giao hàng tại SOS này trước khi hoàn thành điểm'
                  : eligibleSupplyTargets.length > 0
                    ? 'Gửi một phiếu lấy hàng chung cho cả nhiệm vụ tại kho'
                    : 'Xem mã nhận hàng tại tab Hàng hóa'}
              </Text>
              <ChevronRight size={16} color="#B45309" />
            </TouchableOpacity>
          )}

          {/* Thanh minh chứng gọn cho điểm SOS */}
          {canManageRoute && view.status !== 'OFFERED' && currentStop.kind === 'SOS' && (
            <View style={styles.compactEvidenceBar}>
              <View style={styles.rowBetween}>
                <Text style={styles.subLabel}>
                  Minh chứng ({currentStop.evidence?.length || 0})
                </Text>
                <MediaPickerButton
                  variant="compact"
                  label="Thêm ảnh/video"
                  loading={uploadBusy}
                  disabled={uploadBusy || busy}
                  onCapturePhoto={uploadStopEvidenceAsset}
                  onPickLibrary={handlePickStopEvidenceFromLibrary}
                />
              </View>
              {uploadBusy && (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
                  <ActivityIndicator size="small" color={THEME.colors.primary.main} />
                  <Text style={styles.mutedText}>Đang tải lên minh chứng...</Text>
                </View>
              )}
              {((currentStop.evidence?.length ?? 0) > 0 || (currentStop.request_id === anchorRequestId && requestEvidence.length > 0)) && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 8, paddingTop: 8 }}
                >
                  {(currentStop.evidence ?? []).map((ev) => (
                    <TouchableOpacity
                      key={ev.id}
                      style={styles.evidenceChip}
                      onPress={() => onViewEvidence(ev.id, ev.detected_mime)}
                    >
                      {ev.detected_mime === 'video/mp4' ? (
                        <Video size={13} color={THEME.colors.primary.main} />
                      ) : (
                        <ImageIcon size={13} color={THEME.colors.primary.main} />
                      )}
                      <Text style={styles.evidenceChipText}>
                        {ev.detected_mime === 'video/mp4' ? 'Video đội' : 'Ảnh đội'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                  {currentStop.request_id === anchorRequestId && requestEvidence.map((ev) => (
                    <TouchableOpacity
                      key={ev.id}
                      style={[styles.evidenceChip, styles.evidenceChipSos]}
                      onPress={() => onViewEvidence(ev.id, ev.detected_mime)}
                    >
                      {ev.detected_mime === 'video/mp4' ? (
                        <Video size={13} color={THEME.colors.emergency.main} />
                      ) : (
                        <ImageIcon size={13} color={THEME.colors.emergency.main} />
                      )}
                      <Text style={[styles.evidenceChipText, { color: THEME.colors.emergency.main }]}>
                        {ev.detected_mime === 'video/mp4' ? 'Video SOS' : 'Ảnh SOS'}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              )}
            </View>
          )}

          {/* Nút thao tác chính của Đội trưởng */}
          <View style={styles.actionFooter}>
            {canManageRoute ? (
              <>
                {view.status === 'OFFERED' ? (
                  <View style={styles.buttonRow}>
                    <TouchableOpacity
                      style={[styles.declineBtn, busy && { opacity: 0.6 }]}
                      disabled={busy}
                      onPress={() => openNoteModal('DECLINE')}
                    >
                      <XCircle size={17} color={THEME.colors.emergency.main} />
                      <Text style={styles.declineBtnText}>Từ chối</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[styles.acceptBtn, busy && { opacity: 0.6 }]}
                      disabled={busy}
                      onPress={() => void executeRouteAction('ACCEPT')}
                    >
                      {busy ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                      ) : (
                        <>
                          <CheckCircle2 size={17} color="#FFFFFF" />
                          <Text style={styles.acceptBtnText}>Tiếp nhận</Text>
                        </>
                      )}
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={{ gap: 8 }}>
                    {currentStop.status === 'PENDING' && (
                      <TouchableOpacity
                        style={[styles.primaryActionBtn, (busy || !routeReady) && { opacity: 0.55 }]}
                        disabled={busy || !routeReady}
                        onPress={() => void executeRouteAction('START', { stopId: currentStop.id })}
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <Truck size={18} color="#FFFFFF" />
                            <Text style={styles.primaryActionText}>Đi đến điểm {currentStop.sequence}</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    )}

                    {currentStop.status === 'EN_ROUTE' && (
                      <TouchableOpacity
                        style={[styles.primaryActionBtn, { backgroundColor: '#7C3AED' }, busy && { opacity: 0.55 }]}
                        disabled={busy}
                        onPress={() => void executeRouteAction('ARRIVE', { stopId: currentStop.id })}
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color="#FFFFFF" />
                        ) : (
                          <>
                            <Flag size={18} color="#FFFFFF" />
                            <Text style={styles.primaryActionText}>Đã đến điểm {currentStop.sequence}</Text>
                          </>
                        )}
                      </TouchableOpacity>
                    )}

                    {currentStop.status === 'ON_SCENE' && (
                      <TouchableOpacity
                        style={[
                          styles.primaryActionBtn,
                          { backgroundColor: THEME.colors.success.main },
                          (busy || uploadBusy || !canCompleteStop) && { opacity: 0.55 },
                        ]}
                        disabled={busy || uploadBusy || !canCompleteStop}
                        onPress={() => {
                          if (currentStop.kind === 'WAREHOUSE') {
                            void executeRouteAction('COMPLETE_STOP', { stopId: currentStop.id });
                          } else {
                            openNoteModal('COMPLETE_STOP');
                          }
                        }}
                      >
                        <CheckCircle2 size={18} color="#FFFFFF" />
                        <Text style={styles.primaryActionText}>
                          {currentStop.kind === 'WAREHOUSE'
                            ? 'Đã nhận hàng tại kho, chuyển điểm'
                            : currentStop.delivery_only ? 'Hoàn thành giao bổ sung' : 'Hoàn thành tại điểm SOS'}
                        </Text>
                      </TouchableOpacity>
                    )}
                    {currentStop.status === 'ON_SCENE' && !canCompleteStop && (
                      <Text style={styles.roleNoticeText}>
                        {deliveryBlockedBySkippedWarehouse
                          ? 'Chưa nhận được hàng. Hãy báo không hoàn thành điểm để điều phối lại.'
                          : !supplyPage
                          ? 'Đang chờ dữ liệu phiếu hàng. Vui lòng thử lại.'
                          : currentStop.kind === 'WAREHOUSE'
                            ? 'Kho cần bàn giao đủ hàng trước khi đội chuyển điểm.'
                            : 'Xác nhận giao hàng tại SOS này trước khi hoàn thành điểm.'}
                      </Text>
                    )}

                    {['EN_ROUTE', 'ON_SCENE'].includes(currentStop.status) && (
                      <TouchableOpacity
                        style={styles.subtleDangerBtn}
                        disabled={busy}
                        onPress={() => {
                          if (currentStop.kind === 'WAREHOUSE' && !canSkipWarehouse) {
                            if (!supplyPage) {
                              Alert.alert('Chưa tải được phiếu hàng', 'Vui lòng thử lại.');
                            } else {
                              setActiveTab('supply');
                              Alert.alert('Chưa thể bỏ qua kho', hasOpenPickup || hasUnsettledPickup
                                ? 'Hủy phiếu còn mở hoặc xử lý hàng đã nhận trước khi bỏ qua kho.'
                                : 'Tải tiếp danh sách phiếu hàng để kiểm tra.');
                            }
                            return;
                          }
                          openNoteModal('FAIL_STOP');
                        }}
                      >
                        <Text style={styles.subtleDangerText}>
                          {currentStop.kind === 'WAREHOUSE'
                            ? 'Bỏ qua điểm kho này'
                            : 'Báo trở ngại / Không hoàn thành SOS này'}
                        </Text>
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </>
            ) : (
              <View style={styles.roleNotice}>
                <Info size={16} color={THEME.colors.primary.main} />
                <Text style={styles.roleNoticeText}>
                  Chỉ đội trưởng phụ trách mới có thể cập nhật tiến độ trên ứng dụng.
                </Text>
              </View>
            )}
          </View>
        </View>
      )}

      {/* 4. NỘI DUNG TAB: LỊCH TRÌNH (DANH SÁCH THU GỌN, CHẠM ĐỂ MỞ CHI TIẾT) */}
      {effectiveTab === 'itinerary' && (
        <View style={styles.listCard}>
          {view.stops.slice(itineraryNav.offset, itineraryNav.offset + LIST_PAGE_SIZE).map((stop, idx) => {
            const stopStatusInfo = MISSION_STOP_STATUS_LABELS[stop.status] || {
              label: 'Chưa rõ trạng thái',
              color: '#475569',
              bg: '#F1F5F9',
            };
            const sosStatusInfo = stop.request_status
              ? REQUEST_STATUS_LABELS[stop.request_status]
              : null;
            const isCurrent = !isTerminal && currentStop?.id === stop.id;
            const isExpanded = expandedStopId === stop.id;
            const isLast = itineraryNav.offset + idx === view.stops.length - 1;

            return (
              <View
                key={stop.id}
                style={[
                  styles.stopRowContainer,
                  !isLast && styles.stopRowDivider,
                  isCurrent && styles.stopRowCurrent,
                ]}
              >
                <TouchableOpacity
                  style={styles.stopRowHeader}
                  activeOpacity={0.75}
                  onPress={() => setExpandedStopId(isExpanded ? null : stop.id)}
                >
                  <View
                    style={[
                      styles.seqDot,
                      stop.status === 'COMPLETED'
                        ? { backgroundColor: '#16A34A' }
                        : stop.status === 'FAILED'
                          ? { backgroundColor: '#DC2626' }
                          : isCurrent
                            ? { backgroundColor: THEME.colors.primary.main }
                            : { backgroundColor: '#CBD5E1' },
                    ]}
                  >
                    <Text
                      style={[
                        styles.seqDotText,
                        (stop.status === 'COMPLETED' || stop.status === 'FAILED' || isCurrent) && {
                          color: '#FFFFFF',
                        },
                      ]}
                    >
                      {stop.sequence}
                    </Text>
                  </View>

                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <Text style={styles.stopRowTitle} numberOfLines={1}>
                        {stop.kind === 'WAREHOUSE' ? 'Kho lấy hàng' : stop.tracking_code || 'SOS'}
                      </Text>
                      {stop.priority && PRIORITY_LABELS[stop.priority] && (
                        <Text
                          style={[
                            styles.priorityChip,
                            {
                              color: PRIORITY_LABELS[stop.priority].color,
                              backgroundColor: PRIORITY_LABELS[stop.priority].bg,
                            },
                          ]}
                        >
                          {stop.priority}
                        </Text>
                      )}
                    </View>
                    <Text style={styles.stopRowSub}>{taskAt(stop)}</Text>
                    {stop.outcome_note ? (
                      <Text style={styles.stopRowSub} numberOfLines={1}>
                        {stop.outcome_note}
                      </Text>
                    ) : stop.description ? (
                      <Text style={styles.stopRowSub} numberOfLines={1}>
                        {stop.description}
                      </Text>
                    ) : null}
                  </View>

                  <View style={[styles.stopStatusPill, { backgroundColor: stopStatusInfo.bg }]}>
                    <Text style={[styles.stopStatusText, { color: stopStatusInfo.color }]}>
                      {stopStatusInfo.label}
                    </Text>
                  </View>
                  {isExpanded ? (
                    <ChevronUp size={16} color={THEME.colors.text.muted} />
                  ) : (
                    <ChevronDown size={16} color={THEME.colors.text.muted} />
                  )}
                </TouchableOpacity>

                {isExpanded && (
                  <View style={styles.stopExpandedBody}>
                    {stop.description ? <Text style={styles.bodyText}>{stop.description}</Text> : null}
                    {sosStatusInfo && (
                      <Text style={styles.mutedText}>Hồ sơ SOS: {sosStatusInfo.label}</Text>
                    )}
                    {stop.outcome_note ? (
                      <Text style={styles.outcomeText}>Kết quả: {stop.outcome_note}</Text>
                    ) : null}

                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                      <TouchableOpacity
                        style={styles.smallOutlineBtn}
                        onPress={() => openGoogleMaps(stop.location.latitude, stop.location.longitude)}
                      >
                        <Navigation size={13} color={THEME.colors.primary.main} />
                        <Text style={styles.smallOutlineText}>Chỉ đường</Text>
                      </TouchableOpacity>
                      {stop.reporter_contact_phone ? (
                        <TouchableOpacity
                          style={styles.smallOutlineBtn}
                          onPress={() =>
                            Linking.openURL(`tel:${stop.reporter_contact_phone}`).catch(() => undefined)
                          }
                        >
                          <Phone size={13} color="#16A34A" />
                          <Text style={[styles.smallOutlineText, { color: '#16A34A' }]}>Gọi điện</Text>
                        </TouchableOpacity>
                      ) : null}
                      {(stop.evidence ?? []).map((ev) => (
                        <TouchableOpacity
                          key={ev.id}
                          style={styles.evidenceChip}
                          onPress={() => onViewEvidence(ev.id, ev.detected_mime)}
                        >
                          {ev.detected_mime === 'video/mp4' ? (
                            <Video size={13} color={THEME.colors.primary.main} />
                          ) : (
                            <ImageIcon size={13} color={THEME.colors.primary.main} />
                          )}
                          <Text style={styles.evidenceChipText}>
                            {ev.detected_mime === 'video/mp4' ? 'Video' : 'Ảnh'}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}
              </View>
            );
          })}
          <ListNav {...itineraryNav} />
        </View>
      )}

      {/* 5. NỘI DUNG TAB: HÀNG HÓA */}
      {effectiveTab === 'supply' && supplyRows.length > 0 && (
        <View style={{ gap: 10 }}>
          {supplyToast ? (
            <View style={[styles.banner, styles.bannerInfo, { marginTop: 0 }]}>
              <Text style={styles.bannerInfoText}>{supplyToast}</Text>
            </View>
          ) : null}

          {canManageRoute && eligibleSupplyTargets.length > 0 && (
            <TouchableOpacity
              style={styles.primaryActionBtn}
              disabled={busy}
              onPress={() => void openSupplyRequestModal()}
            >
              <Package size={17} color="#FFFFFF" />
              <Text style={styles.primaryActionText}>
                Yêu cầu hàng cho cả nhiệm vụ
              </Text>
            </TouchableOpacity>
          )}

          {activeGroupedReceipt?.status === 'READY' && activeGroupedReceipt.pickup_code && (
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
                  <View style={styles.activeSeqCircle}>
                    <Package size={15} color="#FFFFFF" />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.stopEyebrow}>MÃ NHẬN HÀNG CHUNG</Text>
                    <Text style={styles.stopTitle} numberOfLines={1}>
                      {activeGroupedReceipt.warehouse?.name || 'Kho lấy hàng'}
                    </Text>
                  </View>
                </View>
                <View style={[styles.stopStatusPill, { backgroundColor: '#FEF3C7' }]}>
                  <Text style={[styles.stopStatusText, { color: '#B45309' }]}>
                    Chờ nhận tại kho
                  </Text>
                </View>
              </View>

              {activeGroupedReceipt.warehouse?.address_note ? (
                <View style={styles.metaChipRow}>
                  <View style={styles.metaChip}>
                    <MapPin size={13} color={THEME.colors.text.secondary} />
                    <Text style={[styles.metaChipText, { flexShrink: 1 }]} numberOfLines={1}>
                      {activeGroupedReceipt.warehouse.address_note}
                    </Text>
                  </View>
                </View>
              ) : null}

              <TouchableOpacity
                style={styles.pickupStrip}
                activeOpacity={0.8}
                onPress={() => void handleCopyPickupCode(activeGroupedReceipt.pickup_code!)}
              >
                <View style={styles.pickupStripInfo}>
                  <Text style={styles.pickupStripLabel} numberOfLines={1}>
                    Đọc mã này cho nhân viên kho
                  </Text>
                  <Text style={styles.pickupStripCode}>{activeGroupedReceipt.pickup_code}</Text>
                </View>
                <View style={styles.copyPill}>
                  <Copy size={13} color="#1D4ED8" />
                  <Text style={styles.copyPillText}>Sao chép</Text>
                </View>
              </TouchableOpacity>

              {canManageRoute && (
                <View style={styles.supplyCardFooter}>
                  <TouchableOpacity
                    style={[styles.smallDangerBtn, busy && { opacity: 0.6 }]}
                    disabled={busy}
                    onPress={() => openNoteModal('CANCEL_SUPPLY', activeGroupedReceipt)}
                  >
                    <XCircle size={15} color={THEME.colors.emergency.main} />
                    <Text style={styles.smallDangerBtnText}>Hủy phiếu lấy hàng</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          )}

          <View style={styles.listCard}>
            {supplyRows.slice(0, supplyRowLimit).map(({ requestId, receipt }, idx) => {
              const targetLines = receipt ? getReceiptLinesForTarget(receipt, requestId) : [];
              const targetDelivered = isTargetDelivered(receipt, requestId);
              const stop = view.stops.find((s) => s.request_id === requestId);
              const isCurrentTarget = !isTerminal && currentStop?.id === stop?.id;
              const canDeliverHere =
                canManageRoute &&
                supplyPage?.can_settle &&
                receipt?.status === 'HANDED_OVER' &&
                receipt.routed_delivery &&
                !targetDelivered &&
                currentStop?.id === stop?.id &&
                currentStop?.status === 'ON_SCENE';

              const returned = receipt?.returns?.find((entry) => entry.request_id === requestId);
              const canReturnHere =
                view.can_manage &&
                !view.on_behalf &&
                supplyPage?.can_settle &&
                receipt?.status === 'HANDED_OVER' &&
                receipt.routed_delivery &&
                !targetDelivered &&
                !returned &&
                targetLines.some(line => Number(line.reserved_quantity) > 0) &&
                (stop?.status === 'CANCELLED' ||
                  (stop?.status === 'FAILED' && ['PARTIALLY_COMPLETED', 'FAILED'].includes(view.status)));

              const statusMeta = targetDelivered
                ? { label: 'Đã giao tại SOS', color: '#15803D', bg: '#DCFCE7', dot: '#16A34A' }
                : returned?.status === 'CONFIRMED'
                  ? { label: 'Kho đã nhận lại', color: '#15803D', bg: '#DCFCE7', dot: '#16A34A' }
                  : returned?.status === 'REQUESTED'
                    ? { label: 'Chờ kho xác nhận trả', color: '#B45309', bg: '#FEF3C7', dot: '#D97706' }
                    : receipt?.status === 'HANDED_OVER'
                      ? { label: 'Đã lấy từ kho', color: '#1D4ED8', bg: '#DBEAFE', dot: '#2563EB' }
                      : receipt?.status === 'READY'
                        ? { label: 'Chờ nhận tại kho', color: '#B45309', bg: '#FEF3C7', dot: '#D97706' }
                        : { label: 'Chưa yêu cầu', color: '#475569', bg: '#F1F5F9', dot: '#CBD5E1' };

              const dotColor = isCurrentTarget ? THEME.colors.primary.main : statusMeta.dot;
              const dotLightText = dotColor !== '#CBD5E1';

              return (
                <View
                  key={`${requestId}:${receipt?.id ?? 'planned'}`}
                  style={[
                    styles.supplyRow,
                    idx < Math.min(supplyRows.length, supplyRowLimit) - 1 && styles.stopRowDivider,
                    isCurrentTarget && styles.stopRowCurrent,
                  ]}
                >
                  <View style={styles.stopRowHeader}>
                    <View style={[styles.seqDot, { backgroundColor: dotColor }]}>
                      {stop?.sequence != null ? (
                        <Text style={[styles.seqDotText, dotLightText && { color: '#FFFFFF' }]}>
                          {stop.sequence}
                        </Text>
                      ) : (
                        <Package size={12} color={dotLightText ? '#FFFFFF' : THEME.colors.text.primary} />
                      )}
                    </View>

                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Text style={styles.stopRowTitle} numberOfLines={1}>
                          {stop?.tracking_code || 'SOS'}
                        </Text>
                        {stop?.priority && PRIORITY_LABELS[stop.priority] && (
                          <Text
                            style={[
                              styles.priorityChip,
                              {
                                color: PRIORITY_LABELS[stop.priority].color,
                                backgroundColor: PRIORITY_LABELS[stop.priority].bg,
                              },
                            ]}
                          >
                            {stop.priority}
                          </Text>
                        )}
                      </View>
                    </View>

                    <View style={[styles.stopStatusPill, { backgroundColor: statusMeta.bg }]}>
                      <Text style={[styles.stopStatusText, { color: statusMeta.color }]}>
                        {statusMeta.label}
                      </Text>
                    </View>
                  </View>

                  {targetLines.length > 0 ? (
                    <View style={styles.supplyItemsBox}>
                      {targetLines.map((line, lineIdx) => (
                        <View
                          key={`${line.request_id ?? requestId}:${line.item_id}`}
                          style={[
                            styles.supplyItemLine,
                            lineIdx < targetLines.length - 1 && styles.supplyItemLineDivider,
                          ]}
                        >
                          <Text style={[styles.mutedText, { flex: 1 }]} numberOfLines={1}>
                            {line.item_name}
                          </Text>
                          <Text style={styles.itemQtyText}>
                            {formatQuantity(line.reserved_quantity)} {line.unit_name}
                            {Number(line.shortfall_quantity) > 0
                              ? ` (thiếu ${formatQuantity(line.shortfall_quantity)})`
                              : ''}
                          </Text>
                        </View>
                      ))}
                    </View>
                  ) : (
                    <Text style={[styles.mutedText, { marginTop: 8, paddingLeft: 34 }]}>
                      Chưa có mặt hàng nào được yêu cầu cho điểm SOS này.
                    </Text>
                  )}

                  {canDeliverHere && receipt && (
                    <View style={{ flexDirection: 'row', gap: 10, marginTop: 10 }}>
                      <TouchableOpacity
                        style={[styles.smallPrimaryBtn, { flex: 1 }]}
                        disabled={busy}
                        onPress={() => openNoteModal('DELIVER_SUPPLY', receipt, requestId)}
                      >
                        <CheckCircle2 size={15} color="#FFFFFF" />
                        <Text style={styles.smallPrimaryBtnText}>Xác nhận giao tại SOS</Text>
                      </TouchableOpacity>
                    </View>
                  )}

                  {canReturnHere && receipt && (
                    <View style={{ gap: 8, marginTop: 10 }}>
                      <Text style={styles.mutedText}>
                        Mang hàng chưa giao về {receipt.warehouse.name} để kho kiểm đếm.
                      </Text>
                      <TouchableOpacity
                        style={[styles.smallOutlineBtn, { justifyContent: 'center', paddingVertical: 9, borderRadius: 10, borderColor: THEME.colors.warning.border, backgroundColor: THEME.colors.warning.bg }]}
                        disabled={busy}
                        onPress={() => openNoteModal('RETURN_SUPPLY', receipt, requestId)}
                      >
                        <Text style={[styles.smallOutlineText, { color: THEME.colors.warning.dark }]}>
                          Yêu cầu trả hàng về kho
                        </Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>
              );
            })}
            {(supplyRows.length > supplyRowLimit || Boolean(nextSupplyCursor)) && (
              <ListPaginationFooter hasMore loadingMore={loadingOlderSupply}
                itemCount={Math.min(supplyRows.length, supplyRowLimit)} noun="phần hàng"
                onLoadMore={() => {
                  if (supplyRows.length > supplyRowLimit) {
                    setSupplyRowLimit(limit => limit + MOBILE_PAGE_SIZE);
                  } else {
                    void loadOlderSupply();
                  }
                }} />
            )}
          </View>
        </View>
      )}

      {/* MODAL YÊU CẦU HÀNG CHO TUYẾN */}
      <Modal visible={supplyModalOpen} transparent animationType="slide" onRequestClose={() => { if (!busy) setSupplyModalOpen(false); }}>
        <KeyboardAvoidingView
          style={[
            styles.modalOverlay,
            modalKeyboardOffset > 0 ? { paddingBottom: modalKeyboardOffset } : null,
          ]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.modalContent, { maxHeight: '82%', paddingBottom: 18 + insets.bottom }]}>
            <Text style={styles.modalTitle}>Yêu cầu hàng cứu trợ cho tuyến</Text>
            <Text style={styles.modalSubtitle}>
              Chỉ gửi vật phẩm có số lượng lớn hơn 0. Kiểm tra số lượng thực tế trước khi gửi, kho sẽ giữ phần hàng hiện có.
            </Text>

            {supplyDraftError ? (
              <View style={[styles.banner, styles.bannerError, { marginTop: 0, marginBottom: 8 }]}>
                <Text style={styles.bannerErrorText}>{supplyDraftError}</Text>
              </View>
            ) : null}

            {supplyDraftLoading ? (
              <ActivityIndicator color={THEME.colors.primary.main} style={{ marginVertical: 20 }} />
            ) : (
              <ScrollView style={{ maxHeight: 300 }} keyboardShouldPersistTaps="handled">
                {supplyDraftLines.length === 0 ? (
                  <Text style={styles.mutedText}>Chưa có đề xuất hàng. Hãy thử lại sau ít phút.</Text>
                ) : (
                  <View style={{ gap: 10 }}>
                    {supplyDraftLines.map((line, index) => (
                      <View key={`${line.request_id}:${line.item_id}`} style={styles.supplyDraftRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.stopRowTitle}>{line.item_name}</Text>
                          <Text style={styles.mutedText}>SOS: {stopNames[line.request_id] || 'SOS'}</Text>
                        </View>
                        <TextInput
                          style={styles.qtyInput}
                          keyboardType="decimal-pad"
                          value={line.quantity}
                          editable={!busy}
                          onChangeText={(val) => {
                            const cleaned = val.replace(',', '.');
                            setSupplyDraftLines((prev) =>
                              prev.map((item, idx) => (idx === index ? { ...item, quantity: cleaned } : item)),
                            );
                          }}
                        />
                        <Text style={styles.unitText}>{line.unit_name}</Text>
                      </View>
                    ))}
                  </View>
                )}
              </ScrollView>
            )}

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                disabled={busy}
                onPress={() => setSupplyModalOpen(false)}
              >
                <Text style={styles.modalCancelText}>Để sau</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.modalSubmitBtn,
                  { backgroundColor: THEME.colors.primary.main },
                  (busy || supplyDraftLoading || supplyDraftLines.length === 0) && { opacity: 0.55 },
                ]}
                disabled={busy || supplyDraftLoading || supplyDraftLines.length === 0}
                onPress={() => void submitRouteSupplyRequests()}
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSubmitText}>Gửi yêu cầu hàng</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* MODAL NHẬP KẾT QUẢ / LÝ DO */}
      <Modal visible={Boolean(noteModal)} transparent animationType="slide" onRequestClose={() => { if (!busy) setNoteModal(null); }}>
        <KeyboardAvoidingView
          style={[
            styles.modalOverlay,
            modalKeyboardOffset > 0 ? { paddingBottom: modalKeyboardOffset } : null,
          ]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <ScrollView
            style={styles.modalScroll}
            contentContainerStyle={styles.modalScrollContent}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          >
            <View style={[styles.modalContent, { paddingBottom: 20 + insets.bottom }]}>
              <Text
                style={[
                  styles.modalTitle,
                  noteModal?.danger ? { color: THEME.colors.emergency.main } : null,
                ]}
              >
                {noteModal?.title}
              </Text>
              <Text style={styles.modalSubtitle}>{noteModal?.subtitle}</Text>

              <CompactTextInput
                label={noteModal?.mode === 'DELIVER_SUPPLY' ? 'Ghi chú bàn giao' : 'Kết quả / Lý do'}
                required
                style={styles.modalInput}
                placeholder={noteModal?.placeholder}
                placeholderTextColor={THEME.colors.text.muted}
                value={noteValue}
                onChangeText={(value) => {
                  setNoteValue(value);
                  setNoteError(
                    value.length > noteMaxLength
                      ? `Nội dung không được vượt quá ${noteMaxLength.toLocaleString('vi-VN')} ký tự.`
                      : undefined,
                  );
                }}
                multiline
                numberOfLines={4}
                maxLength={noteMaxLength + 1}
              />
              <FormFieldError message={noteError} />

              <View style={styles.modalActions}>
                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  disabled={busy}
                  onPress={() => setNoteModal(null)}
                >
                  <Text style={styles.modalCancelText}>Hủy</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.modalSubmitBtn,
                    {
                      backgroundColor: noteModal?.danger
                        ? THEME.colors.emergency.main
                        : THEME.colors.success.main,
                    },
                    (busy || !noteValue.trim()) && { opacity: 0.55 },
                  ]}
                  disabled={busy || !noteValue.trim()}
                  onPress={() => void handleNoteModalSubmit()}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.modalSubmitText}>{noteModal?.submitLabel}</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    gap: 10,
  },
  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  summaryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  pillsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  categoryPill: {
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 8,
  },
  categoryPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  kindPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 8,
  },
  kindPillText: {
    fontSize: 12,
    fontWeight: '700',
  },
  dangerStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: '#FEF2F2',
  },
  dangerStripText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.emergency.main,
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 10,
    marginBottom: 6,
  },
  statsHighlight: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  statsMeta: {
    fontSize: 12.5,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
  },
  progressBarTrack: {
    flexDirection: 'row',
    height: 6,
    borderRadius: 999,
    overflow: 'hidden',
    backgroundColor: '#E2E8F0',
    gap: 2,
  },
  progressSeg: {
    height: '100%',
  },
  miniLegend: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 6,
  },
  miniLegendText: {
    fontSize: 11.5,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: 12,
    padding: 3,
    gap: 3,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabBtnActive: {
    backgroundColor: '#FFFFFF',
    shadowColor: '#0F172A',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    shadowOffset: { width: 0, height: 1 },
    elevation: 2,
  },
  tabText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.text.secondary,
  },
  tabTextActive: {
    color: THEME.colors.primary.main,
  },
  tabDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#EA580C',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  listCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    overflow: 'hidden',
  },
  rowBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  activeSeqCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: THEME.colors.primary.main,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeSeqText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  stopEyebrow: {
    fontSize: 10.5,
    fontWeight: '800',
    color: THEME.colors.text.muted,
    letterSpacing: 0.4,
  },
  stopTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  priorityChip: {
    fontSize: 11,
    fontWeight: '800',
    paddingHorizontal: 6,
    paddingVertical: 1.5,
    borderRadius: 5,
    overflow: 'hidden',
  },
  stopStatusPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  stopStatusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  stopDesc: {
    fontSize: 13.5,
    color: THEME.colors.text.primary,
    lineHeight: 19,
    marginTop: 10,
  },
  expandLink: {
    fontSize: 12.5,
    fontWeight: '700',
    color: THEME.colors.primary.main,
    marginTop: 2,
  },
  metaChipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 10,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  metaChipText: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    fontWeight: '600',
  },
  quickActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 12,
  },
  navBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: '#2563EB',
    paddingVertical: 10,
    borderRadius: 11,
  },
  navBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13.5,
  },
  callBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#16A34A',
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 11,
  },
  callBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13.5,
  },
  supplyCallout: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  supplyCalloutText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '700',
    color: '#92400E',
  },
  compactEvidenceBar: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  subLabel: {
    fontSize: 12.5,
    fontWeight: '700',
    color: THEME.colors.text.secondary,
  },
  smallOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    backgroundColor: '#F8FAFC',
  },
  smallOutlineText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  evidenceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  evidenceChipSos: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
  },
  evidenceChipText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  actionFooter: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 10,
  },
  declineBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: THEME.colors.emergency.main,
    backgroundColor: '#FEF2F2',
  },
  declineBtnText: {
    color: THEME.colors.emergency.main,
    fontWeight: '700',
    fontSize: 14,
  },
  acceptBtn: {
    flex: 1.4,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 11,
    borderRadius: 11,
    backgroundColor: THEME.colors.primary.main,
  },
  acceptBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 11,
    backgroundColor: THEME.colors.primary.main,
  },
  primaryActionText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 14,
  },
  subtleDangerBtn: {
    paddingVertical: 8,
    alignItems: 'center',
  },
  subtleDangerText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.emergency.main,
  },
  roleNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#F8FAFC',
  },
  roleNoticeText: {
    flex: 1,
    fontSize: 12.5,
    color: THEME.colors.text.secondary,
  },
  banner: {
    borderRadius: 10,
    padding: 9,
    marginTop: 10,
  },
  bannerInfo: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  bannerError: {
    backgroundColor: '#FEF2F2',
    borderWidth: 1,
    borderColor: '#FECACA',
  },
  bannerInfoText: {
    fontSize: 12.5,
    color: '#1E40AF',
    flex: 1,
  },
  bannerErrorText: {
    fontSize: 12.5,
    color: '#B91C1C',
  },
  inlineRetryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: THEME.colors.primary.main,
  },
  inlineRetryText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  stopRowContainer: {
    paddingHorizontal: 14,
    paddingVertical: 11,
  },
  stopRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
  },
  stopRowCurrent: {
    backgroundColor: '#F0F9FF',
  },
  stopRowHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  seqDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  seqDotText: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  stopRowTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  stopRowSub: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    marginTop: 1,
  },
  stopExpandedBody: {
    marginTop: 8,
    paddingTop: 8,
    paddingLeft: 34,
    borderTopWidth: 1,
    borderTopColor: 'rgba(15, 23, 42, 0.06)',
    gap: 4,
  },
  bodyText: {
    fontSize: 13.5,
    color: THEME.colors.text.primary,
    lineHeight: 19,
  },
  mutedText: {
    fontSize: 12.5,
    color: THEME.colors.text.secondary,
  },
  outcomeText: {
    fontSize: 13,
    fontWeight: '600',
    color: '#15803D',
  },
  errorText: {
    fontSize: 13.5,
    color: THEME.colors.emergency.main,
    marginBottom: 10,
  },
  secondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.primary.main,
  },
  secondaryBtnText: {
    color: THEME.colors.primary.main,
    fontWeight: '700',
    fontSize: 13,
  },
  supplyRow: {
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  supplyItemsBox: {
    marginTop: 10,
    backgroundColor: '#F8FAFC',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    paddingHorizontal: 11,
    paddingVertical: 8,
    gap: 6,
  },
  supplyItemLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  supplyItemLineDivider: {
    paddingBottom: 6,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(15, 23, 42, 0.06)',
  },
  supplyCardFooter: {
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  pickupStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    marginTop: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  pickupStripInfo: {
    flex: 1,
    minWidth: 0,
  },
  pickupStripLabel: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#1E40AF',
  },
  pickupStripCode: {
    fontSize: 22,
    fontWeight: '900',
    color: '#1D4ED8',
    letterSpacing: 3,
    marginTop: 2,
  },
  copyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  copyPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1D4ED8',
  },
  itemQtyText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  smallPrimaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 11,
    backgroundColor: THEME.colors.primary.main,
  },
  smallPrimaryBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13.5,
  },
  smallDangerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: '#FCA5A5',
    backgroundColor: '#FEF2F2',
  },
  smallDangerBtnText: {
    color: THEME.colors.emergency.main,
    fontWeight: '700',
    fontSize: 13,
  },
  supplyDraftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  qtyInput: {
    width: 72,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 6,
    backgroundColor: '#FFFFFF',
    textAlign: 'right',
    fontSize: 14,
    color: THEME.colors.text.primary,
  },
  unitText: {
    width: 48,
    fontSize: 12.5,
    color: THEME.colors.text.secondary,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  modalScroll: {
    maxHeight: '85%',
  },
  modalScrollContent: {
    flexGrow: 1,
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 18,
  },
  modalTitle: {
    fontSize: 16.5,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    marginBottom: 4,
  },
  modalSubtitle: {
    fontSize: 13,
    color: THEME.colors.text.secondary,
    marginBottom: 12,
  },
  modalInput: {
    minHeight: 88,
    textAlignVertical: 'top',
  },
  modalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  modalCancelBtn: {
    flex: 1,
    paddingVertical: 11,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    alignItems: 'center',
  },
  modalCancelText: {
    fontWeight: '700',
    color: THEME.colors.text.secondary,
  },
  modalSubmitBtn: {
    flex: 1.5,
    paddingVertical: 11,
    borderRadius: 11,
    alignItems: 'center',
  },
  modalSubmitText: {
    fontWeight: '700',
    color: '#FFFFFF',
  },
});
