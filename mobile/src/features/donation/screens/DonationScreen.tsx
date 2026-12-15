import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  LayoutAnimation,
  Modal,
  Platform,
  Image,
  RefreshControl,
  ScrollView,
  Switch,
  Linking,
} from 'react-native';
import { Alert } from '../../../components/common/AppAlert';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { MediaPickerButton } from '../../../components/common/MediaPickerButton';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import * as Location from 'expo-location';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { FormFieldError } from '../../../components/common/FormFieldError';
import { RequiredAsterisk } from '../../../components/common/RequiredAsterisk';
import { CopyableInfoModal } from '../../../components/common/CopyableInfoModal';
import {
  DateRangeFilter,
  EMPTY_DATE_RANGE,
  FilterBottomSheet,
  formatDateRangeLabel,
  hasActiveDateRange,
  matchesDateRange,
} from '../../../components/common/FilterBottomSheet';
import { SearchFilterBar } from '../../../components/common/SearchFilterBar';
import { MOBILE_PAGE_SIZE } from '../../../components/common/ListPaginationFooter';
import { LogisticsApi } from '../../../api/logisticsApi';
import {
  DonationDrive,
  DonationTrackingDetail,
  DonationEvidenceReference,
  PublicDonationReportSummary,
  PublicDriveContributionsPage,
} from '../../../types/api';
import { generateUUID, PendingDonationCommand, StorageService } from '../../../utils/secureStore';
import { MobileApiError, getApiErrorMessage, isApiErrorCode } from '../../../api/client';
import { getEvidenceSizeLimitBytes, getSupportedEvidenceMimeType } from '../../../utils/evidence';
import { useAuthStore } from '../../../store/authStore';
import { notifyInputFocused, type ScrollViewRef, useKeyboardAutoScroll } from '../../../hooks/useKeyboardHeight';
import { THEME } from '../../../constants/theme';
import { getPhoneFormatError, isValidPhone, isValidTrackingSecret, normalizePhone } from '../../../utils/formValidation';
import { formatDonationQuantity as formatNumberVN, normalizeDonationQuantity } from '../donationQuantity';
import { ReceiptRecount } from '../components/ReceiptRecount';
import {
  HeartHandshake,
  Package,
  MapPin,
  Plus,
  Search,
  Clock,
  FileCheck,
  AlertCircle,
  RefreshCw,
  Copy,
  ImageIcon,
  Video,
  X,
  ChevronDown,
  ChevronUp,
  BookmarkCheck,
  MessageSquareWarning,
  BarChart3,
} from 'lucide-react-native';

const quantityError = (value: string, maxScale = 3): string | undefined => {
  const quantity = normalizeDonationQuantity(value);
  if (value.length > 19) return 'Số lượng không được vượt quá 19 ký tự.';
  if (!quantity) return undefined;
  const match = /^(?:0|[1-9]\d*)(?:\.(\d+))?$/.exec(quantity);
  if (!match || (match[1]?.length ?? 0) > maxScale || quantity.split('.')[0]!.length > 15) {
    return maxScale === 0
      ? 'Mặt hàng này chỉ nhận số nguyên không âm (tối đa 15 chữ số).'
      : `Nhập số lượng không âm, tối đa 15 chữ số nguyên và ${maxScale} chữ số thập phân.`;
  }
  return undefined;
};

const isPositiveQuantity = (value: string, maxScale = 3): boolean => {
  const quantity = normalizeDonationQuantity(value);
  return !quantityError(quantity, maxScale) && /[1-9]/.test(quantity.replace('.', ''));
};

/** A donation accepts at most this many disputes (enforced by the server). */
const MAX_DISPUTES = 2;
const isDonationUuid = (value: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.trim());
const isPublicDonationCode = (value: string) => /^[0-9A-HJKMNP-TV-Z]{8,16}$/i.test(value.trim());
const isValidDonationQuery = (value: string) => isDonationUuid(value) || isPublicDonationCode(value);
const donationQueryError = (value: string) => {
  const query = value.trim();
  if (value.length > 36) return 'Mã định danh bản khai không được vượt quá 36 ký tự.';
  if (!query) return undefined;
  if (isDonationUuid(query)) return undefined;
  if (isPublicDonationCode(query)) return undefined;
  return 'Mã định danh bản khai không đúng định dạng.';
};
const quantityFieldError = (value: string, maxScale = 3) => quantityError(value, maxScale) ||
  (value.trim() && !isPositiveQuantity(value, maxScale) ? 'Số lượng phải lớn hơn 0.' : undefined);
const isLoopbackDownloadUrl = (url: string) =>
  /^https?:\/\/(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::|\/)/i.test(url);

type DriveProgress =
  | { status: 'loading' }
  | { status: 'unavailable' }
  | { status: 'ready'; acceptedByItem: Record<string, string> };

type DriveAvailability = {
  canAccept: boolean;
  label: string;
  alertTitle: string;
  alertMessage: string;
};

const parseDriveDate = (value?: string | null): number | undefined => {
  if (!value) return undefined;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? timestamp : undefined;
};

const formatDriveDateTime = (value?: string | null): string | undefined => {
  const timestamp = parseDriveDate(value);
  return timestamp === undefined ? undefined : new Date(timestamp).toLocaleString('vi-VN');
};

const getDriveAvailability = (drive: DonationDrive, now = Date.now()): DriveAvailability => {
  if ((drive.status as string) !== 'OPEN') {
    return {
      canAccept: false,
      label: 'Đợt tiếp nhận đã đóng',
      alertTitle: 'Đợt tiếp nhận đã đóng',
      alertMessage: 'Đợt tiếp nhận này không còn nhận khai báo bàn giao mới.',
    };
  }

  const opensAt = parseDriveDate(drive.opens_at);
  if (opensAt !== undefined && opensAt > now) {
    const opensAtLabel = formatDriveDateTime(drive.opens_at);
    return {
      canAccept: false,
      label: 'Chưa đến thời gian tiếp nhận',
      alertTitle: 'Chưa đến thời gian tiếp nhận',
      alertMessage: `Đợt tiếp nhận bắt đầu lúc ${opensAtLabel}.`,
    };
  }

  const closesAt = parseDriveDate(drive.closes_at);
  if (closesAt !== undefined && closesAt <= now) {
    const closesAtLabel = formatDriveDateTime(drive.closes_at);
    return {
      canAccept: false,
      label: 'Đã kết thúc thời gian nhận hàng',
      alertTitle: 'Đợt tiếp nhận đã kết thúc',
      alertMessage: `Thời gian nhận hàng kết thúc lúc ${closesAtLabel}.`,
    };
  }

  if (drive.campaign_status && drive.campaign_status !== 'ACTIVE') {
    return {
      canAccept: false,
      label: 'Chiến dịch đang tạm dừng hoặc đã đóng',
      alertTitle: 'Đợt tiếp nhận đã dừng',
      alertMessage: 'Chiến dịch này hiện không nhận khai báo bàn giao mới.',
    };
  }

  return {
    canAccept: true,
    label: 'Đang tiếp nhận tại kho',
    alertTitle: '',
    alertMessage: '',
  };
};

export const DonationScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const declareModalScrollRef = useRef<ScrollViewRef>(null);
  const declareModalScrollOffsetRef = useRef(0);
  const declareBlurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [declareInputFocused, setDeclareInputFocused] = useState(false);
  useKeyboardAutoScroll(declareModalScrollRef, declareModalScrollOffsetRef, 24);

  const handleDeclareInputFocus = useCallback(() => {
    if (declareBlurTimerRef.current) {
      clearTimeout(declareBlurTimerRef.current);
      declareBlurTimerRef.current = null;
    }
    setDeclareInputFocused(true);
    notifyInputFocused();
  }, []);

  const handleDeclareInputBlur = useCallback(() => {
    if (declareBlurTimerRef.current) clearTimeout(declareBlurTimerRef.current);
    declareBlurTimerRef.current = setTimeout(() => {
      setDeclareInputFocused(false);
      declareBlurTimerRef.current = null;
    }, 50);
  }, []);

  const handleDeclareInputDone = useCallback(() => {
    if (declareBlurTimerRef.current) {
      clearTimeout(declareBlurTimerRef.current);
      declareBlurTimerRef.current = null;
    }
    setDeclareInputFocused(false);
    Keyboard.dismiss();
  }, []);
  const { isAuthenticated, user } = useAuthStore();
  const actorId = user?.id ?? null;

  // Tab: 'DRIVES' (Danh sách đợt quyên góp) | 'TRACKING' (Tra cứu biên nhận)
  const [activeTab, setActiveTab] = useState<'DRIVES' | 'TRACKING'>('DRIVES');

  // Dữ liệu đợt quyên góp
  const [drives, setDrives] = useState<DonationDrive[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [drivesError, setDrivesError] = useState<string | null>(null);
  const positionRef = useRef<{ lat: number; lng: number } | null>(null);
  const [nearbyActive, setNearbyActive] = useState(false);
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState<string | null>(null);
  const [driveCursor, setDriveCursor] = useState<string | undefined>();
  const [moreDrives, setMoreDrives] = useState<boolean>(false);
  const [loadingMoreDrives, setLoadingMoreDrives] = useState<boolean>(false);
  const [driveProgress, setDriveProgress] = useState<Record<string, DriveProgress>>({});
  const driveProgressRequestVersions = useRef<Record<string, number>>({});
  const [expandedDriveIds, setExpandedDriveIds] = useState<Record<string, boolean>>({});
  const [driveSearchText, setDriveSearchText] = useState('');
  const [driveFilterOnlyOpen, setDriveFilterOnlyOpen] = useState(false);
  const [driveDateRange, setDriveDateRange] = useState<DateRangeFilter>(EMPTY_DATE_RANGE);
  const [myDonationsDateRange, setMyDonationsDateRange] = useState<DateRangeFilter>(EMPTY_DATE_RANGE);
  const [showDrivesFilterSheet, setShowDrivesFilterSheet] = useState(false);
  const [showMyDonationsFilterSheet, setShowMyDonationsFilterSheet] = useState(false);
  const [refreshingScreen, setRefreshingScreen] = useState(false);
  const hasLoadedOnFocus = useRef(false);
  const receiptRequest = useRef(0);

  // Modal khai báo quyên góp
  const [selectedDrive, setSelectedDrive] = useState<DonationDrive | null>(null);
  const [revision, setRevision] = useState<{ id: string; version: number; secret?: string } | null>(null);
  const [openingRevision, setOpeningRevision] = useState(false);
  const revisionKey = useRef<{ payload: string; key: string } | null>(null);
  const [donorName, setDonorName] = useState<string>('');
  const [donorPhone, setDonorPhone] = useState<string>('');
  const [publicDisplayName, setPublicDisplayName] = useState<boolean>(false);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [donationFormErrors, setDonationFormErrors] = useState<Record<string, string | undefined>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [donationPhoto, setDonationPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [pendingDonationCommand, setPendingDonationCommand] = useState<PendingDonationCommand | null>(null);
  const [submissionReceipt, setSubmissionReceipt] = useState<{
    id: string;
    publicCode: string;
    description: string;
  } | null>(null);

  // Tra cứu & Thao tác biên nhận quyên góp
  const [myDonationsInput, setMyDonationsInput] = useState<string>('');
  const [myDonationsQuery, setMyDonationsQuery] = useState<string>('');
  const [myDonationsStatus, setMyDonationsStatus] = useState<string>('');
  const [myDonationsCursor, setMyDonationsCursor] = useState<string | undefined>();
  const [moreMyDonations, setMoreMyDonations] = useState<boolean>(false);
  const [loadingMoreMyDonations, setLoadingMoreMyDonations] = useState<boolean>(false);
  const [searchCode, setSearchCode] = useState<string>('');
  const [trackingLoading, setTrackingLoading] = useState<boolean>(false);
  const trackingRequest = useRef(0);
  const [trackingResult, setTrackingResult] = useState<DonationTrackingDetail | null>(null);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [trackingCodeError, setTrackingCodeError] = useState<string | undefined>();
  const [isClaiming, setIsClaiming] = useState<boolean>(false);
  const [trackingCapabilityAvailable, setTrackingCapabilityAvailable] = useState<boolean>(false);
  const [claimedDonationIds, setClaimedDonationIds] = useState<string[]>([]);
  const [loadingEvidenceId, setLoadingEvidenceId] = useState<string | null>(null);
  const [uploadingDonationEvidence, setUploadingDonationEvidence] = useState(false);

  // Khiếu nại kiểm đếm
  const [showDisputeModal, setShowDisputeModal] = useState<boolean>(false);
  const [disputeReason, setDisputeReason] = useState<string>('');
  const [disputeError, setDisputeError] = useState<string | undefined>();
  const [isSubmittingDispute, setIsSubmittingDispute] = useState<boolean>(false);

  // Báo cáo minh bạch quyên góp
  const [selectedReportDrive, setSelectedReportDrive] = useState<DonationDrive | null>(null);
  const [reportLoading, setReportLoading] = useState<boolean>(false);
  const [reportLoadingMore, setReportLoadingMore] = useState(false);
  const [reportError, setReportError] = useState<string | null>(null);
  const [reportData, setReportData] = useState<PublicDonationReportSummary | null>(null);
  const [reportModalTab, setReportModalTab] = useState<'SUMMARY' | 'CONTRIBUTIONS'>('SUMMARY');
  const [contributionsData, setContributionsData] = useState<PublicDriveContributionsPage | null>(null);
  const [contributionsLoading, setContributionsLoading] = useState<boolean>(false);
  const [contributionsLoadingMore, setContributionsLoadingMore] = useState<boolean>(false);
  const [contributionsError, setContributionsError] = useState<string | null>(null);

  // Xem ảnh phóng to
  const [previewPhotoUri, setPreviewPhotoUri] = useState<string | null>(null);

  const [recentReceipts, setRecentReceipts] = useState<
    {
      id: string;
      public_code: string;
      drive_title?: string;
      created_at: string;
      evidence?: DonationEvidenceReference[];
      status?: string;
    }[]
  >([]);

  const loadDriveProgress = useCallback(async (drivesToLoad: DonationDrive[]) => {
    const uniqueDrives = [...new Map(drivesToLoad.map((drive) => [drive.id, drive])).values()];
    if (uniqueDrives.length === 0) return;

    const requestVersions: Record<string, number> = {};
    for (const drive of uniqueDrives) {
      const nextVersion = (driveProgressRequestVersions.current[drive.id] || 0) + 1;
      driveProgressRequestVersions.current[drive.id] = nextVersion;
      requestVersions[drive.id] = nextVersion;
    }

    setDriveProgress((current) => ({
      ...current,
      ...Object.fromEntries(uniqueDrives.map((drive) => [drive.id, { status: 'loading' as const }])),
    }));

    const results = new Map<string, DriveProgress>();
    let nextIndex = 0;
    const worker = async () => {
      while (nextIndex < uniqueDrives.length) {
        const drive = uniqueDrives[nextIndex++];
        if (!drive) return;

        try {
          const acceptedByItem: Record<string, string> = {};
          let cursor: string | undefined;
          let pageCount = 0;
          while (true) {
            const report = await LogisticsApi.getPublicDonationReportSummary({
              drive_id: drive.id,
              limit: 50,
              ...(cursor ? { cursor } : {}),
            });
            for (const item of report.items) {
              if (item.item?.id) acceptedByItem[item.item.id] = item.accepted || '0';
            }
            if (!report.more) break;
            if (!report.cursor || report.cursor === cursor || pageCount >= 100) {
              throw new Error('PUBLIC_DONATION_REPORT_PAGINATION_INVALID');
            }
            cursor = report.cursor;
            pageCount += 1;
          }
          results.set(drive.id, { status: 'ready', acceptedByItem });
        } catch {
          results.set(drive.id, { status: 'unavailable' });
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(3, uniqueDrives.length) }, () => worker()));
    setDriveProgress((current) => {
      const next = { ...current };
      for (const [driveId, result] of results) {
        if (driveProgressRequestVersions.current[driveId] === requestVersions[driveId]) {
          next[driveId] = result;
        }
      }
      return next;
    });
  }, []);

  const fetchDrives = useCallback(async (cursor?: string, append = false) => {
    setDrivesError(null);
    try {
      const page = await LogisticsApi.getPublicDonationDrives(MOBILE_PAGE_SIZE, cursor, positionRef.current);
      setDrives((current) => append ? [...current, ...page.items] : page.items);
      if (!append) setDriveProgress({});
      void loadDriveProgress(page.items);
      setDriveCursor(page.cursor);
      setMoreDrives(page.more);
    } catch (error) {
      setDrivesError(getApiErrorMessage(error, 'Không thể tải các đợt tiếp nhận. Vui lòng thử lại.'));
    } finally {
      setLoading(false);
      setLoadingMoreDrives(false);
    }
  }, [loadDriveProgress]);

  const loadRecentReceipts = useCallback(async (nextCursor?: string, append = false) => {
    const generation = ++receiptRequest.current;
    const isCurrentRequest = () => generation === receiptRequest.current;
    const list = await StorageService.getSavedDonationReceipts().catch(() => []);
    if (!isCurrentRequest()) return;
    if (!append) {
      setRecentReceipts(isAuthenticated && (myDonationsQuery || myDonationsStatus) ? [] : list);
      setMyDonationsCursor(undefined);
      setMoreMyDonations(false);
      setLoadingMoreMyDonations(false);
    }
    if (isAuthenticated) {
      if (append) setLoadingMoreMyDonations(true);
      try {
        const mine = await LogisticsApi.getMyDonations(MOBILE_PAGE_SIZE, nextCursor, {
          q: myDonationsQuery || undefined,
          status: myDonationsStatus || undefined,
        });
        if (!isCurrentRequest()) return;
        setMyDonationsCursor(mine.cursor);
        setMoreMyDonations(mine.more);
        setClaimedDonationIds((prev) => Array.from(new Set([...prev, ...mine.items.map((item) => item.id)])));
        setRecentReceipts((current) => {
          const serverItems = mine.items.map((item) => ({
            id: item.id,
            public_code: item.public_code,
            drive_title: item.drive_title,
            created_at: item.created_at,
            evidence: current.find((receipt) => receipt.id === item.id)?.evidence,
            status: item.status,
          }));
          if (append) {
            const seen = new Set(current.map((item) => item.id));
            return [...current, ...serverItems.filter((item) => !seen.has(item.id))];
          }
          if (myDonationsQuery || myDonationsStatus) {
            return serverItems;
          }
          const known = new Set(mine.items.map((item) => item.id));
          return [
            ...serverItems,
            ...current.filter((receipt) => !known.has(receipt.id)),
          ];
        });
      } catch {
        // Giữ danh sách đã lưu trên thiết bị khi chưa tải được từ máy chủ.
      } finally {
        if (isCurrentRequest()) setLoadingMoreMyDonations(false);
      }
      return;
    }

    try {
      const capabilities = await Promise.all(list.map(async (receipt) => {
        const secret = await StorageService.getSecretForDonation(receipt.id)
          || await StorageService.getSecretForDonation(receipt.public_code);
        return secret ? { id: receipt.id, secret } : null;
      }));
      const items = capabilities.filter((item): item is { id: string; secret: string } => item !== null).slice(0, 20);
      if (items.length === 0) return;

      const lookup = await LogisticsApi.lookupGuestDonations(items);
      if (!isCurrentRequest()) return;
      const summaries = new Map(lookup.items.map((item) => [item.id, item]));
      setRecentReceipts((current) => current.map((receipt) => {
        const summary = summaries.get(receipt.id);
        return summary
          ? {
            ...receipt,
            drive_title: summary.drive_title || receipt.drive_title,
            status: summary.status,
          }
          : receipt;
      }));
    } catch {
      // Giữ các biên nhận cục bộ nếu tra cứu hàng loạt chưa khả dụng.
    }
  }, [isAuthenticated, myDonationsQuery, myDonationsStatus, setMyDonationsCursor]);

  const getReceiptSecret = async (id: string, publicCode: string): Promise<string | undefined> => {
    return (await StorageService.getSecretForDonation(id))
      || (await StorageService.getSecretForDonation(publicCode))
      || undefined;
  };

  useEffect(() => {
    let active = true;
    const initDrivesWithNearest = async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (active && perm.status === 'granted') {
          const quickFix = await Location.getLastKnownPositionAsync({});
          const fix = quickFix ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          if (active && fix?.coords) {
            positionRef.current = { lat: fix.coords.latitude, lng: fix.coords.longitude };
            setNearbyActive(true);
          }
        }
      } catch {
        // Nếu chưa lấy được vị trí, vẫn tải danh sách mặc định bình thường.
      }
      if (active) {
        await fetchDrives();
      }
    };

    // Load drives (mặc định ưu tiên sắp xếp gần tôi nhất) and restore any pending command.
    void initDrivesWithNearest();
    StorageService.getPendingDonation(actorId).then(async (pending) => {
      if (!pending || !active) return;
      setPendingDonationCommand(pending);
      setDonorName(pending.payload.donor_name);
      setDonorPhone(pending.payload.donor_phone);
      setQuantities(Object.fromEntries(pending.payload.lines.map(line => [line.item_id, normalizeDonationQuantity(line.declared_quantity)])));
      let knownDrive: DonationDrive | null = null;
      try {
        knownDrive = await LogisticsApi.getDonationDriveDetail(pending.driveId);
      } catch {
        // The pending command can still be retried with its original payload and key.
      }
      if (active) {
        setSelectedDrive(knownDrive || { id: pending.driveId, title: pending.driveTitle, status: 'OPEN', items: [] });
      }
    }).catch(() => Alert.alert('Không thể khôi phục lần khai báo', 'Không đọc được bản khai đang chờ trên thiết bị.'));
    return () => {
      active = false;
    };
  }, [actorId, fetchDrives]);

  const toggleNearby = async () => {
    if (nearbyActive) {
      positionRef.current = null;
      setNearbyActive(false);
      setLocationMessage(null);
      setLoading(true);
      void fetchDrives();
      return;
    }
    setLocating(true);
    setLocationMessage(null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setLocationMessage('Chưa được cấp quyền vị trí. Bạn có thể chọn đợt quyên góp trong danh sách.');
        return;
      }
      const fix = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      positionRef.current = { lat: fix.coords.latitude, lng: fix.coords.longitude };
      setNearbyActive(true);
      setLoading(true);
      await fetchDrives();
    } catch {
      setLocationMessage('Không lấy được vị trí hiện tại. Bạn có thể chọn đợt quyên góp trong danh sách.');
    } finally {
      setLocating(false);
    }
  };

  const nearestDrive = nearbyActive
    ? drives.find((drive) => typeof drive.distance_m === 'number' && getDriveAvailability(drive).canAccept)
    : undefined;
  const formatDistance = (meters: number) => meters < 1000 ? `${meters} m` : `${(meters / 1000).toFixed(1).replace('.', ',')} km`;

  const handleOpenDonateModal = (drive: DonationDrive) => {
    const availability = getDriveAvailability(drive);
    if (!availability.canAccept) {
      Alert.alert(availability.alertTitle, availability.alertMessage);
      return;
    }
    setSelectedDrive(drive);
    setQuantities({});
    setDonationFormErrors({});
    setPublicDisplayName(false);
    setDonationPhoto(null);
  };

  const chooseDonationEvidence = async (): Promise<ImagePicker.ImagePickerAsset | null> => {
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Quyền thư viện', 'Vui lòng cấp quyền truy cập thư viện để chọn ảnh hoặc video minh chứng.');
        return null;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsEditing: false,
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        const mimeType = getSupportedEvidenceMimeType(asset);
        if (!mimeType) {
          Alert.alert('Định dạng chưa hỗ trợ', 'Chỉ chọn ảnh JPEG, PNG hoặc video MP4.');
          return null;
        }
        if (asset.fileSize !== undefined && asset.fileSize > getEvidenceSizeLimitBytes(mimeType)) {
          Alert.alert('Tệp quá lớn', mimeType === 'video/mp4'
            ? 'Video MP4 phải có dung lượng không quá 50 MB.'
            : 'Ảnh phải có dung lượng không quá 10 MB.');
          return null;
        }
        return asset;
      }
      return null;
    } catch {
      Alert.alert('Thông báo', 'Không thể mở thư viện ảnh và video.');
      return null;
    }
  };

  const pickDonationPhoto = async () => {
    const asset = await chooseDonationEvidence();
    if (asset) setDonationPhoto(asset);
  };

  const handleCapturedDonationPhoto = (asset: ImagePicker.ImagePickerAsset) => {
    const mimeType = getSupportedEvidenceMimeType(asset);
    if (!mimeType) {
      Alert.alert('Định dạng chưa hỗ trợ', 'Ảnh chụp cần ở định dạng JPEG hoặc PNG.');
      return;
    }
    if (asset.fileSize !== undefined && asset.fileSize > getEvidenceSizeLimitBytes(mimeType)) {
      Alert.alert('Tệp quá lớn', 'Ảnh phải có dung lượng không quá 10 MB.');
      return;
    }
    setDonationPhoto(asset);
  };

  const handleQuantityChange = (itemId: string, text: string) => {
    if (pendingDonationCommand && !revision) {
      void StorageService.clearPendingDonation(actorId).catch(() => undefined);
      setPendingDonationCommand(null);
    }
    const nextQuantities = { ...quantities, [itemId]: text };
    const driveItem = selectedDrive?.items?.find((item) => item.item_id === itemId);
    const maxScale = typeof driveItem?.scale === 'number' ? driveItem.scale : 3;
    setQuantities((prev) => ({
      ...prev,
      [itemId]: text,
    }));
    setDonationFormErrors((current) => ({
      ...current,
      [itemId]: quantityFieldError(text, maxScale),
      quantities: Object.values(nextQuantities).some((val) => isPositiveQuantity(val)) ? undefined : current.quantities,
    }));
  };

  const handleSubmitDeclaration = async () => {
    if (isSubmitting || (!selectedDrive && !pendingDonationCommand)) return;
    if (!revision && !pendingDonationCommand && selectedDrive) {
      const availability = getDriveAvailability(selectedDrive);
      if (!availability.canAccept) {
        Alert.alert(availability.alertTitle, availability.alertMessage);
        return;
      }
    }
    const normalizedPhone = normalizePhone(donorPhone);
    const donorPhoneError = donorPhone.length > 32 ? 'Số điện thoại không được vượt quá 32 ký tự.' : getPhoneFormatError(donorPhone);
    const errors: Record<string, string> = {};
    if (!revision && !pendingDonationCommand) {
      if (!donorName.trim()) errors.donorName = 'Vui lòng nhập họ tên người bàn giao.';
      else if (donorName.trim().length > 200) errors.donorName = 'Họ tên không được vượt quá 200 ký tự.';
      if (!normalizedPhone) errors.donorPhone = 'Vui lòng nhập số điện thoại người bàn giao.';
      else if (donorPhoneError) errors.donorPhone = donorPhoneError;
    }

    if (revision || !pendingDonationCommand) {
      const selectedDriveProgress = selectedDrive && !revision ? driveProgress[selectedDrive.id] : undefined;
      Object.entries(quantities).forEach(([itemId, value]) => {
        const quantity = value.trim();
        if (!quantity) return;
        const driveItem = selectedDrive?.items?.find((item) => item.item_id === itemId);
        const maxScale = typeof driveItem?.scale === 'number' ? driveItem.scale : 3;
        const error = quantityFieldError(quantity, maxScale);
        if (error) {
          errors[itemId] = error;
          return;
        }
        if (isPositiveQuantity(quantity) && driveItem && selectedDriveProgress?.status === 'ready') {
          const accepted = selectedDriveProgress.acceptedByItem[itemId] ?? '0';
          const target = driveItem.target_quantity || '0';
          if (compareQuantities(target, '0') > 0 && compareQuantities(accepted, target) >= 0) {
            errors[itemId] = 'Vật phẩm này đã đạt mục tiêu tiếp nhận, không nhận thêm.';
          }
        }
      });
    }

    const lines = Object.entries(quantities).flatMap(([itemId, value]) => {
      const quantity = normalizeDonationQuantity(value);
      if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(quantity) || !/[1-9]/.test(quantity.replace('.', ''))) return [];
      return [{ item_id: itemId, declared_quantity: quantity }];
    });

    if ((revision || !pendingDonationCommand) && lines.length === 0) {
      errors.quantities = 'Nhập số lượng lớn hơn 0 cho ít nhất một loại hiện vật.';
    } else if ((revision || !pendingDonationCommand) && lines.length > 50) {
      errors.quantities = 'Mỗi bản khai chỉ hỗ trợ tối đa 50 loại hiện vật.';
    }
    setDonationFormErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    if (revision) {
      const payload = { expected_version: revision.version, public_display_name: publicDisplayName, lines };
      const signature = JSON.stringify([revision.id, payload]);
      if (revisionKey.current?.payload !== signature) revisionKey.current = { payload: signature, key: generateUUID() };
      setIsSubmitting(true);
      try {
        await LogisticsApi.reviseDonationDeclaration(revision.id, payload, revision.secret, revisionKey.current.key);
        revisionKey.current = null;
        setRevision(null);
        setSelectedDrive(null);
        await handleTrackDonation(revision.id, revision.secret);
        Alert.alert('Đã lưu bản khai', 'Số lượng và lựa chọn hiển thị tên đã được cập nhật.');
      } catch (error) {
        if (isApiErrorCode(error, 'VERSION_CONFLICT', 'DECLARATION_LOCKED')) {
          revisionKey.current = null;
          setRevision(null);
          setSelectedDrive(null);
          await handleTrackDonation(revision.id, revision.secret);
          Alert.alert('Bản khai đã thay đổi', 'Bản khai mới nhất đã được tải. Hãy kiểm tra lại trạng thái trước khi sửa.');
        } else {
          setDonationFormErrors({ quantities: getApiErrorMessage(error, 'Chưa lưu được bản khai. Vui lòng thử lại.') });
        }
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    setIsSubmitting(true);
    let evidenceFailed = false;
    const uploadedEvidence: DonationEvidenceReference[] = [];
    try {
      const payload = pendingDonationCommand?.payload || {
        donor_name: donorName.trim(),
        donor_phone: normalizedPhone,
        public_display_name: publicDisplayName,
        lines,
      };
      const command = pendingDonationCommand || await StorageService.getOrCreatePendingDonation(
        selectedDrive!.id,
        payload,
        selectedDrive!.title,
        actorId,
      );
      setPendingDonationCommand(command);
      if ((useAuthStore.getState().user?.id ?? null) !== actorId) return;
      const res = await LogisticsApi.declareDonation(
        command.driveId,
        command.payload,
        command.donationSecret,
        command.idempotencyKey
      );

      // Tải ảnh kiện hàng lên MinIO nếu người hảo tâm đã chọn ảnh
      if (donationPhoto) {
        try {
          const mimeType = getSupportedEvidenceMimeType(donationPhoto);
          if (!mimeType) throw new Error('DONATION_EVIDENCE_TYPE_INVALID');
          const evidence = await LogisticsApi.uploadDonationEvidence(
            res.id,
            {
              uri: donationPhoto.uri,
              name: donationPhoto.fileName || `donation-${res.id}.${mimeType.split('/')[1]}`,
              type: mimeType,
            },
            command.donationSecret
          );
          if (evidence.state !== 'READY') throw new Error('DONATION_EVIDENCE_NOT_READY');
          uploadedEvidence.push(evidence);
        } catch {
          evidenceFailed = true;
        }
      }

      // Lưu biên nhận vào máy để tiện tra cứu
      if (isAuthenticated) {
        setClaimedDonationIds((prev) => (prev.includes(res.id) ? prev : [...prev, res.id]));
      }
      await StorageService.saveDonationReceipt({
        id: res.id,
        public_code: res.public_code,
        secret: command.donationSecret,
        drive_title: command.driveTitle,
        evidence: uploadedEvidence,
      });
      await StorageService.clearPendingDonation(actorId);
      setPendingDonationCommand(null);
      await loadRecentReceipts();

      setSelectedDrive(null);
      setDonorName('');
      setDonorPhone('');
      setDonationPhoto(null);
      setSubmissionReceipt({
        id: res.id,
        publicCode: res.public_code,
        description: evidenceFailed
          ? 'Tờ khai đã được ghi nhận, nhưng minh chứng chưa tải lên. Bạn có thể bổ sung ảnh hoặc video trong phần tra cứu biên nhận.'
          : 'Thủ kho sẽ kiểm đếm độc lập khi nhận hàng.',
      });
    } catch (error: any) {
      const isDeterministicClientRejection =
        error instanceof MobileApiError &&
        typeof error.status === 'number' &&
        error.status >= 400 &&
        error.status < 500 &&
        error.status !== 408 &&
        error.status !== 429;
      if (isDeterministicClientRejection) {
        // The backend rejected the request without committing it, so clear the local retry command
        // to let the user edit quantities and submit a fresh declaration.
        await StorageService.clearPendingDonation(actorId).catch(() => undefined);
        setPendingDonationCommand(null);
      }
      if (isApiErrorCode(error, 'DRIVE_WINDOW_CLOSED')) {
        const availability = selectedDrive ? getDriveAvailability(selectedDrive) : null;
        Alert.alert(
          availability && !availability.canAccept ? availability.alertTitle : 'Thời gian tiếp nhận đã thay đổi',
          availability && !availability.canAccept
            ? `${availability.alertMessage} Khai báo chưa được ghi nhận.`
            : 'Thời gian tiếp nhận trên hệ thống vừa thay đổi. Khai báo chưa được ghi nhận.',
        );
      } else {
        const message = error instanceof Error && error.message === 'PENDING_COMMAND_TOO_LARGE'
          ? 'Bản khai vượt quá dung lượng lưu an toàn. Hãy giảm số dòng khai báo rồi thử lại.'
          : getApiErrorMessage(error, 'Không thể gửi khai báo. Bản khai và khóa lần gửi được giữ lại để thử lại an toàn.');
        Alert.alert('Lỗi', message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  // Lưu biên nhận vào tài khoản đã đăng nhập
  const handleClaimDonation = async () => {
    if (!trackingResult) return;
    if (!trackingCapabilityAvailable) {
      Alert.alert('Cần khóa bí mật', 'Để liên kết biên nhận, hãy nhập khóa bí mật đã được cấp khi khai báo.');
      return;
    }
    setIsClaiming(true);
    try {
      let secret: string | undefined;
      const saved = recentReceipts.find(
        (r) => r.id === trackingResult.id || r.public_code === trackingResult.public_code
      );
      if (saved) secret = await getReceiptSecret(saved.id, saved.public_code);
      if (!secret) secret = await getReceiptSecret(trackingResult.id, trackingResult.public_code);

      await LogisticsApi.claimDonation(trackingResult.id, secret);
      setClaimedDonationIds((current) => current.includes(trackingResult.id) ? current : [...current, trackingResult.id]);
      Alert.alert('Thành công', 'Biên nhận cứu trợ đã được gắn vĩnh viễn vào tài khoản của bạn.');
    } catch (err: any) {
      if (isApiErrorCode(err, 'ALREADY_CLAIMED')) {
        setClaimedDonationIds((current) => current.includes(trackingResult.id) ? current : [...current, trackingResult.id]);
        Alert.alert('Đã liên kết', 'Biên nhận này đã được liên kết với một tài khoản.');
      } else {
        Alert.alert('Lỗi', getApiErrorMessage(err, 'Không thể lưu biên nhận vào tài khoản.'));
      }
    } finally {
      setIsClaiming(false);
    }
  };

  // Gửi khiếu nại kiểm đếm
  const handleOpenDisputeSubmit = async () => {
    const reason = disputeReason.trim();
    if (!trackingResult) return;
    if (!reason) {
      setDisputeError('Vui lòng nhập rõ lý do khiếu nại kiểm đếm.');
      return;
    }
    if (reason.length > 2000) {
      setDisputeError('Lý do khiếu nại không được vượt quá 2.000 ký tự.');
      return;
    }
    setDisputeError(undefined);
    setIsSubmittingDispute(true);
    try {
      let secret: string | undefined;
      const saved = recentReceipts.find(
        (r) => r.id === trackingResult.id || r.public_code === trackingResult.public_code
      );
      if (saved) secret = await getReceiptSecret(saved.id, saved.public_code);
      if (!secret) secret = await getReceiptSecret(trackingResult.id, trackingResult.public_code);

      await LogisticsApi.openDonationDispute(trackingResult.id, reason, secret);
      Alert.alert('Đã gửi khiếu nại', 'Khiếu nại kiểm đếm đã gửi đến quản lý kho để đối soát lại.');
      setShowDisputeModal(false);
      setDisputeReason('');
      handleTrackDonation(trackingResult.id, secret);
    } catch (err: any) {
      Alert.alert('Lỗi', getApiErrorMessage(err, 'Không thể gửi khiếu nại kiểm đếm.'));
    } finally {
      setIsSubmittingDispute(false);
    }
  };

  const handleTrackDonation = async (targetIdOrCode?: string, targetSecret?: string) => {
    const query = (targetIdOrCode || searchCode).trim();
    if (!query) {
      setTrackingError('Vui lòng nhập mã định danh bản khai.');
      return;
    }
    if (!isValidDonationQuery(query)) {
      setTrackingCodeError(donationQueryError(query) || 'Mã định danh bản khai chưa hợp lệ.');
      return;
    }
    setTrackingCodeError(undefined);

    const request = ++trackingRequest.current;
    setTrackingLoading(true);
    setTrackingError(null);
    const refreshingReceipt = trackingResult?.id === query;
    if (!refreshingReceipt) {
      setTrackingResult(null);
      setTrackingCapabilityAvailable(false);
    }
    try {
      let resolvedId = query;
      let secret = targetSecret || undefined;

      // Tìm trong danh sách đã lưu nếu là public_code
      const saved = recentReceipts.find(
        (r) => r.public_code.toUpperCase() === query.toUpperCase() || r.id === query
      );
      if (saved) {
        resolvedId = saved.id;
        setSearchCode(saved.id);
        if (!secret) secret = await getReceiptSecret(saved.id, saved.public_code);
      } else if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(query)) {
        throw new Error('DONATION_RECOVERY_REQUIRED');
      }

      if (!secret) {
        secret = await getReceiptSecret(resolvedId, query);
      }
      if (secret && !isValidTrackingSecret(secret)) secret = undefined;

      const res = await LogisticsApi.trackDonation(resolvedId, secret);
      if (request !== trackingRequest.current) return;
      setTrackingResult(res);
      setTrackingCapabilityAvailable(Boolean(secret && res.can_manage));
      setSearchCode(res.id);
      if (secret && res.can_manage) {
        try {
          await StorageService.saveDonationReceipt({ id: res.id, public_code: res.public_code, secret });
          await loadRecentReceipts();
        } catch {
          // Keep the API result visible even if secure local persistence is unavailable.
        }
      }
    } catch (err) {
      if (request !== trackingRequest.current) return;
      setTrackingError(err instanceof Error && err.message === 'DONATION_RECOVERY_REQUIRED'
        ? 'Mã công khai cần được liên kết bằng mã khôi phục do kho tiếp nhận cấp.'
        : getApiErrorMessage(err, 'Không tìm thấy biên nhận quyên góp. Vui lòng kiểm tra lại mã hoặc thử lại sau.'));
      if (!refreshingReceipt || isApiErrorCode(err, 'NOT_FOUND', 'FORBIDDEN')) {
        setTrackingResult(null);
        setTrackingCapabilityAvailable(false);
      }
    } finally {
      if (request === trackingRequest.current) setTrackingLoading(false);
    }
  };

  const openDeclarationRevision = async () => {
    if (openingRevision || !trackingResult?.can_manage || trackingResult.status !== 'DECLARED') return;
    const { id, public_code: publicCode } = trackingResult;
    setOpeningRevision(true);
    try {
      const storedSecret = await getReceiptSecret(id, publicCode);
      let summary = isAuthenticated
        ? (await LogisticsApi.getMyDonations(1, undefined, { q: id })).items.find((item) => item.id === id)
        : undefined;
      let secret: string | undefined;
      if (!summary && storedSecret && isValidTrackingSecret(storedSecret)) {
        secret = storedSecret;
        summary = (await LogisticsApi.lookupGuestDonations([{ id, secret }])).items.find((item) => item.id === id);
      }
      if (!summary || summary.status !== 'DECLARED') {
        Alert.alert('Chưa thể sửa bản khai', 'Hãy tải lại biên nhận. Chỉ có thể sửa khi kho chưa kiểm đếm.');
        return;
      }
      const [detail, drive] = await Promise.all([
        LogisticsApi.trackDonation(id, secret),
        LogisticsApi.getDonationDriveDetail(summary.drive_id).catch(() => undefined),
      ]);
      if ((useAuthStore.getState().user?.id ?? null) !== actorId) return;
      if (detail.status !== 'DECLARED' || !detail.can_manage) {
        Alert.alert('Chưa thể sửa bản khai', 'Biên nhận đã thay đổi trạng thái hoặc quyền truy cập.');
        return;
      }
      const existingItems = detail.declaration.lines.flatMap((line) => line.item_id ? [{
        item_id: line.item_id, item_name: line.item_name, unit_name: line.unit_name || 'đơn vị',
        unit_code: '', target_quantity: '0',
      }] : []);
      const driveItems = drive?.items ?? [];
      setQuantities(Object.fromEntries(detail.declaration.lines.flatMap((line) =>
        line.item_id ? [[line.item_id, normalizeDonationQuantity(line.declared_quantity)]] : [],
      )));
      setPublicDisplayName(Boolean(detail.declaration.public_display_name));
      setDonationFormErrors({});
      setRevision({ id, version: summary.version, secret });
      setSelectedDrive({
        id: summary.drive_id,
        title: summary.drive_title,
        status: 'OPEN',
        items: [...driveItems, ...existingItems.filter((item) => !driveItems.some((option) => option.item_id === item.item_id))],
      });
    } catch (error) {
      Alert.alert('Chưa thể mở bản khai', getApiErrorMessage(error, 'Vui lòng thử lại.'));
    } finally {
      setOpeningRevision(false);
    }
  };

  const closeDeclaration = () => {
    if (isSubmitting) return;
    setSelectedDrive(null);
    setRevision(null);
    setDonationPhoto(null);
  };

  const handleViewDonationEvidence = async (evidence: DonationEvidenceReference) => {
    if (!trackingResult) return;
    setLoadingEvidenceId(evidence.id);
    try {
      const secret = await getReceiptSecret(trackingResult.id, trackingResult.public_code);
      const download = await LogisticsApi.getDonationEvidenceDownloadUrl(evidence.id, secret || undefined);
      if (!download.url || download.expires_in <= 0) {
        Alert.alert('Chưa mở được minh chứng', 'Chưa nhận được đường dẫn tệp hợp lệ. Vui lòng thử lại.');
        return;
      }
      if (isLoopbackDownloadUrl(download.url)) {
        Alert.alert('Không thể mở minh chứng', 'Đường dẫn tệp chưa truy cập được từ điện thoại. Vui lòng kiểm tra cấu hình kho lưu trữ.');
        return;
      }
      if (evidence.detected_mime === 'video/mp4') {
        await Linking.openURL(download.url);
      } else {
        setPreviewPhotoUri(download.url);
      }
    } catch (error) {
      Alert.alert('Lỗi', getApiErrorMessage(error, 'Không thể mở tệp minh chứng.'));
    } finally {
      setLoadingEvidenceId(null);
    }
  };

  const handleAddDonationEvidence = async () => {
    if (!trackingResult || uploadingDonationEvidence) return;
    const asset = await chooseDonationEvidence();
    if (!asset) return;
    const mimeType = getSupportedEvidenceMimeType(asset);
    if (!mimeType) return;

    setUploadingDonationEvidence(true);
    try {
      const saved = recentReceipts.find(
        (receipt) => receipt.id === trackingResult.id || receipt.public_code === trackingResult.public_code
      );
      const secret = await getReceiptSecret(trackingResult.id, trackingResult.public_code);
      const uploaded = await LogisticsApi.uploadDonationEvidence(
        trackingResult.id,
        {
          uri: asset.uri,
          name: asset.fileName || `donation-${trackingResult.id}.${mimeType.split('/')[1]}`,
          type: mimeType,
        },
        secret || undefined
      );
      if (uploaded.state !== 'READY') throw new Error('DONATION_EVIDENCE_NOT_READY');

      const evidence = [
        ...(saved?.evidence ?? []).filter((item) => item.id !== uploaded.id),
        uploaded,
      ].slice(-5);
      try {
        await StorageService.saveDonationReceipt({
          id: trackingResult.id,
          public_code: trackingResult.public_code,
          secret: secret || undefined,
          drive_title: saved?.drive_title,
          created_at: saved?.created_at,
          evidence,
        });
        await loadRecentReceipts();
      } catch {
        setRecentReceipts((current) => {
          const previous = current.find((receipt) => receipt.id === trackingResult.id);
          const metadata = {
            id: trackingResult.id,
            public_code: trackingResult.public_code,
            drive_title: saved?.drive_title || previous?.drive_title,
            created_at: saved?.created_at || previous?.created_at || new Date().toISOString(),
            evidence,
          };
          return [metadata, ...current.filter((receipt) => receipt.id !== trackingResult.id)].slice(0, 10);
        });
        Alert.alert('Đã tải minh chứng', 'Tệp đã được tải lên nhưng không thể lưu tham chiếu vào bộ nhớ an toàn. Tệp sẽ không còn hiển thị sau khi đóng màn hình.');
        return;
      }
      Alert.alert('Đã tải minh chứng', 'Tệp đã được gắn vào biên nhận và lưu tham chiếu trên thiết bị này.');
    } catch (error) {
      Alert.alert('Lỗi tải minh chứng', getApiErrorMessage(error, 'Không thể tải tệp lên. Hãy kiểm tra quyền truy cập biên nhận và thử lại.'));
    } finally {
      setUploadingDonationEvidence(false);
    }
  };

  const handleOpenReportModal = async (drive: DonationDrive) => {
    setSelectedReportDrive(drive);
    setReportModalTab('SUMMARY');
    setReportLoading(true);
    setReportData(null);
    setReportError(null);
    setContributionsLoading(true);
    setContributionsData(null);
    setContributionsError(null);

    const summaryTask = LogisticsApi.getPublicDonationReportSummary({ drive_id: drive.id, limit: 50 })
      .then((rep) => setReportData(rep))
      .catch((error) => {
        setReportError(getApiErrorMessage(error, 'Không thể tải báo cáo minh bạch. Vui lòng thử lại.'));
      })
      .finally(() => setReportLoading(false));

    const contribTask = LogisticsApi.getPublicDriveContributions(drive.id, 20)
      .then((page) => setContributionsData(page))
      .catch((error) => {
        setContributionsError(getApiErrorMessage(error, 'Không thể tải danh sách đóng góp công khai.'));
      })
      .finally(() => setContributionsLoading(false));

    await Promise.all([summaryTask, contribTask]);
  };

  const handleLoadMoreContributions = async () => {
    if (!selectedReportDrive || !contributionsData?.cursor || !contributionsData.more || contributionsLoadingMore) return;
    setContributionsLoadingMore(true);
    setContributionsError(null);
    try {
      const page = await LogisticsApi.getPublicDriveContributions(
        selectedReportDrive.id,
        20,
        contributionsData.cursor,
      );
      setContributionsData((current) => current ? {
        ...current,
        items: [...current.items, ...page.items],
        more: page.more,
        cursor: page.cursor,
        generated_at: page.generated_at,
      } : page);
    } catch (error) {
      setContributionsError(getApiErrorMessage(error, 'Không thể tải thêm danh sách đóng góp. Vui lòng thử lại.'));
    } finally {
      setContributionsLoadingMore(false);
    }
  };

  const handleLoadMoreReport = async () => {
    if (!selectedReportDrive || !reportData?.cursor || !reportData.more || reportLoadingMore) return;
    setReportLoadingMore(true);
    setReportError(null);
    try {
      const page = await LogisticsApi.getPublicDonationReportSummary({
        drive_id: selectedReportDrive.id,
        limit: 50,
        cursor: reportData.cursor,
      });
      setReportData((current) => current ? {
        ...current,
        items: [...current.items, ...page.items],
        more: page.more,
        cursor: page.cursor,
        generated_at: page.generated_at,
      } : page);
    } catch (error) {
      setReportError(getApiErrorMessage(error, 'Không thể tải thêm số liệu báo cáo. Vui lòng thử lại.'));
    } finally {
      setReportLoadingMore(false);
    }
  };

  const copyDonationCode = async (code: string) => {
    try {
      await Clipboard.setStringAsync(code);
      Alert.alert('Đã sao chép', 'Mã định danh bản khai đã được sao chép vào bộ nhớ tạm.');
    } catch {
      Alert.alert('Không thể sao chép', 'Vui lòng thử lại.');
    }
  };

  const subtractQuantities = (targetValue: string, acceptedValue: string): string => {
    const target = /^(\d+)(?:\.(\d+))?$/.exec(targetValue);
    const accepted = /^(\d+)(?:\.(\d+))?$/.exec(acceptedValue);
    if (!target || !accepted) return '0';
    const scale = Math.max(target[2]?.length || 0, accepted[2]?.length || 0);
    const toScaled = (match: RegExpExecArray) => BigInt(`${match[1]}${(match[2] || '').padEnd(scale, '0')}`);
    const difference = toScaled(target) - toScaled(accepted);
    if (difference <= 0n) return '0';
    const digits = difference.toString().padStart(scale + 1, '0');
    if (scale === 0) return digits;
    const whole = digits.slice(0, -scale);
    const fraction = digits.slice(-scale).replace(/0+$/, '');
    return fraction ? `${whole}.${fraction}` : whole;
  };

  const compareQuantities = (leftValue: string, rightValue: string): number => {
    const left = /^(\d+)(?:\.(\d+))?$/.exec(leftValue);
    const right = /^(\d+)(?:\.(\d+))?$/.exec(rightValue);
    if (!left || !right) return 0;
    const scale = Math.max(left[2]?.length || 0, right[2]?.length || 0);
    const toScaled = (match: RegExpExecArray) => BigInt(`${match[1]}${(match[2] || '').padEnd(scale, '0')}`);
    const leftScaled = toScaled(left);
    const rightScaled = toScaled(right);
    return leftScaled > rightScaled ? 1 : leftScaled < rightScaled ? -1 : 0;
  };

  const percentageComplete = (acceptedValue: string, targetValue: string): number => {
    const accepted = /^(\d+)(?:\.(\d+))?$/.exec(acceptedValue);
    const target = /^(\d+)(?:\.(\d+))?$/.exec(targetValue);
    if (!accepted || !target) return 0;
    const scale = Math.max(accepted[2]?.length || 0, target[2]?.length || 0);
    const toScaled = (match: RegExpExecArray) => BigInt(`${match[1]}${(match[2] || '').padEnd(scale, '0')}`);
    const acceptedScaled = toScaled(accepted);
    const targetScaled = toScaled(target);
    if (targetScaled <= 0n) return 0;
    const percent = (acceptedScaled * 100n) / targetScaled;
    return Number(percent > 100n ? 100n : percent);
  };

  const savedTrackingReceipt = trackingResult
    ? recentReceipts.find((receipt) => receipt.id === trackingResult.id || receipt.public_code === trackingResult.public_code)
    : undefined;
  const serverAttachments = trackingResult?.attachments ?? [];
  const serverAttachmentIds = new Set(serverAttachments.map((item) => item.id));
  const trackingEvidence: DonationEvidenceReference[] = [
    ...serverAttachments,
    ...(savedTrackingReceipt?.evidence ?? []).filter((item) => !serverAttachmentIds.has(item.id)),
  ];
  const canManageTrackingResult = trackingResult?.can_manage === true;
  const canUploadTrackingEvidence = canManageTrackingResult;
  const hasPositiveQuantity = Object.values(quantities).some((value) => isPositiveQuantity(value));
  const hasInvalidQuantity = Object.entries(quantities).some(([itemId, value]) => {
    const driveItem = selectedDrive?.items?.find((item) => item.item_id === itemId);
    const maxScale = typeof driveItem?.scale === 'number' ? driveItem.scale : 3;
    return Boolean(quantityFieldError(value, maxScale));
  });
  const declarationSubmitDisabled = isSubmitting || ((revision || !pendingDonationCommand) && (
    (!revision && (!donorName.trim() || donorName.length > 200 || !normalizePhone(donorPhone) || !isValidPhone(donorPhone) || donorPhone.length > 32)) ||
    !hasPositiveQuantity || hasInvalidQuantity
  ));
  const trackingLookupDisabled = trackingLoading || Boolean(donationQueryError(searchCode)) || !isValidDonationQuery(searchCode);
  const disputeSubmitDisabled = isSubmittingDispute || !disputeReason.trim() || disputeReason.length > 2000;

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'DECLARED':
        return { label: 'Đã khai báo bàn giao', color: '#0284C7', bg: '#E0F2FE' };
      case 'COUNTING':
        return { label: 'Thủ kho đang kiểm đếm', color: '#D97706', bg: '#FEF3C7' };
      case 'PENDING_REVIEW':
        return { label: 'Đang đối soát duyệt kho', color: '#7C3AED', bg: '#EDE9FE' };
      case 'APPROVED':
        return { label: 'Đã duyệt kiểm đếm', color: '#16A34A', bg: '#DCFCE7' };
      case 'POSTED':
        return { label: 'Đã nhập kho chính thức', color: '#059669', bg: '#D1FAE5' };
      case 'REJECTED':
        return { label: 'Kiểm đếm chưa được chấp thuận', color: '#DC2626', bg: '#FEF2F2' };
      case 'CANCELLED':
        return { label: 'Giao nhận đã hủy', color: '#64748B', bg: '#F1F5F9' };
      default:
        return { label: 'Đang xử lý', color: THEME.colors.text.secondary, bg: '#F1F5F9' };
    }
  };

  const renderDriveItem = (item: DonationDrive) => {
    const availability = getDriveAvailability(item);
    const progress = driveProgress[item.id];
    const isExpanded = Boolean(expandedDriveIds[item.id]);
    const itemCount = item.items?.length ?? 0;
    const fulfilledCount = progress?.status === 'ready' && item.items
      ? item.items.filter((it) => {
        const target = it.target_quantity || '0';
        const accepted = progress.acceptedByItem[it.item_id] ?? '0';
        return compareQuantities(accepted, target) >= 0 && compareQuantities(target, '0') > 0;
      }).length
      : 0;

    return (
      <View
        key={item.id}
        style={[
          styles.driveCard,
          { borderLeftWidth: 4, borderLeftColor: availability.canAccept ? THEME.colors.primary.main : THEME.colors.text.muted },
        ]}
      >
        <View style={styles.driveHeader}>
          <HeartHandshake size={22} color={THEME.colors.primary.main} />
          <View style={{ flex: 1, marginLeft: 10 }}>
            <Text style={styles.driveTitle}>{item.title}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 3 }}>
              <Text style={[styles.driveStatus, !availability.canAccept && styles.driveStatusUnavailable]}>
                {availability.label}
              </Text>
              {typeof item.distance_m === 'number' ? (
                <Text style={styles.distancePill}>· cách {formatDistance(item.distance_m)}</Text>
              ) : null}
            </View>
          </View>
        </View>

        {item.description ? (
          <Text style={styles.driveDesc} numberOfLines={isExpanded ? undefined : 2}>
            {item.description}
          </Text>
        ) : null}

        <View style={styles.driveMetaRow}>
          <MapPin size={15} color={THEME.colors.text.secondary} />
          <Text style={styles.driveMetaText} numberOfLines={1}>
            {item.intake_location?.warehouse_name || item.intake_warehouse_name || 'Kho cứu trợ trung tâm'}
          </Text>
        </View>

        {item.opens_at || item.closes_at ? (
          <View style={styles.driveMetaRow}>
            <Clock size={15} color={THEME.colors.text.secondary} />
            <Text style={styles.driveMetaText} numberOfLines={1}>
              {formatDriveDateTime(item.opens_at) || 'Mở ngay'} – {formatDriveDateTime(item.closes_at) || 'Không giới hạn'}
            </Text>
          </View>
        ) : null}

        {/* Danh mục hàng cứu trợ thu gọn / mở rộng */}
        <View style={styles.itemsSection}>
          <TouchableOpacity
            style={styles.itemsToggleRow}
            onPress={() => {
              void Haptics.selectionAsync();
              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
              setExpandedDriveIds((prev) => ({ ...prev, [item.id]: !prev[item.id] }));
            }}
            activeOpacity={0.75}
            accessibilityRole="button"
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.itemsHeader}>
                NHU YẾU PHẨM CẦN TIẾP NHẬN ({itemCount} mặt hàng)
              </Text>
              {progress?.status === 'ready' && itemCount > 0 ? (
                <Text style={styles.itemsSummarySub}>
                  Đã đạt mục tiêu {fulfilledCount}/{itemCount} mặt hàng
                </Text>
              ) : progress?.status === 'unavailable' ? (
                <Text style={styles.itemsSummarySub}>Chưa tải được tiến độ nhập kho</Text>
              ) : (
                <Text style={styles.itemsSummarySub}>Chạm để xem chi tiết từng mặt hàng</Text>
              )}
            </View>
            <View style={styles.itemsToggleBadge}>
              <Text style={styles.itemsToggleText}>{isExpanded ? 'Thu gọn' : 'Chi tiết'}</Text>
              {isExpanded
                ? <ChevronUp size={15} color={THEME.colors.primary.main} />
                : <ChevronDown size={15} color={THEME.colors.primary.main} />}
            </View>
          </TouchableOpacity>

          {isExpanded ? (
            progress?.status === 'ready' && item.items ? (
              item.items.map((it) => {
              const target = it.target_quantity || '0';
              const accepted = progress.acceptedByItem[it.item_id] ?? '0';
              const remaining = subtractQuantities(target, accepted);
              const pct = percentageComplete(accepted, target);
              const unit = it.unit_name || 'đơn vị';
              const isFulfilled = compareQuantities(accepted, target) >= 0 && compareQuantities(target, '0') > 0;

              return (
                <View key={it.item_id} style={styles.itemProgressCard}>
                  <View style={styles.itemHeaderRow}>
                    <View style={styles.itemNameWrapper}>
                      <Package size={15} color={THEME.colors.primary.main} />
                      <Text style={styles.itemName} numberOfLines={1}>
                        {it.item_name || it.name}
                      </Text>
                    </View>
                    <View style={[styles.itemPctBadge, isFulfilled ? styles.itemPctBadgeSuccess : null]}>
                      <Text style={[styles.itemPctText, isFulfilled ? styles.itemPctTextSuccess : null]}>
                        {isFulfilled ? 'Đã đủ 100%' : `${pct}%`}
                      </Text>
                    </View>
                  </View>

                  {/* Thanh tiến độ */}
                  <View style={styles.progressBarTrack}>
                    <View
                      style={[
                        styles.progressBarFill,
                        { width: `${pct}%` },
                        isFulfilled ? styles.progressBarFillSuccess : null,
                      ]}
                    />
                  </View>

                  {/* 3 cột chi tiết: Mục tiêu - Đã nhập kho - Còn thiếu */}
                  <View style={styles.itemStatsRow}>
                    <View style={styles.itemStatCol}>
                      <Text style={styles.itemStatLabel}>Mục tiêu</Text>
                      <Text style={styles.itemStatValue}>
                        {formatNumberVN(target)} {unit}
                      </Text>
                    </View>

                    <View style={styles.itemStatCol}>
                      <Text style={styles.itemStatLabel}>Đã nhập kho</Text>
                      <Text style={[styles.itemStatValue, styles.itemStatAccepted]}>
                        {formatNumberVN(accepted)} {unit}
                      </Text>
                    </View>

                    <View style={styles.itemStatCol}>
                      <Text style={styles.itemStatLabel}>Còn thiếu</Text>
                      <Text
                        style={[
                          styles.itemStatValue,
                          compareQuantities(remaining, '0') > 0 ? styles.itemStatRemaining : styles.itemStatDone,
                        ]}
                      >
                        {compareQuantities(remaining, '0') > 0 ? `${formatNumberVN(remaining)} ${unit}` : 'Đã đủ'}
                      </Text>
                    </View>
                  </View>
                </View>
              );
            })
          ) : (
            <Text style={styles.progressMessage}>
              {progress?.status === 'unavailable'
                ? 'Chưa tải được số lượng đã nhập kho. Tiến độ sẽ hiển thị lại khi báo cáo minh bạch có thể truy cập.'
                : 'Đang tải số lượng hiện vật đã nhập kho…'}
            </Text>
          )
          ) : null}
        </View>

        <View style={styles.driveActionRow}>
          <TouchableOpacity
            style={[styles.donateActionBtn, !availability.canAccept && { opacity: 0.5 }]}
            onPress={() => handleOpenDonateModal(item)}
            disabled={!availability.canAccept}
            activeOpacity={0.85}
          >
            <Plus size={18} color="#FFFFFF" />
            <Text style={styles.donateActionText}>Ủng hộ vật phẩm</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.transparencyActionBtn}
            onPress={() => handleOpenReportModal(item)}
            activeOpacity={0.85}
          >
            <BarChart3 size={17} color={THEME.colors.primary.main} />
            <Text style={styles.transparencyActionText}>Minh Bạch</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  useFocusEffect(
    useCallback(() => {
      if (hasLoadedOnFocus.current) void fetchDrives();
      hasLoadedOnFocus.current = true;
      void loadRecentReceipts();
    }, [fetchDrives, loadRecentReceipts]),
  );

  const onRefreshScreen = async () => {
    setRefreshingScreen(true);
    try {
      await Promise.all([
        fetchDrives(),
        loadRecentReceipts(),
        activeTab === 'TRACKING' && trackingResult && !trackingLoading ? handleTrackDonation(trackingResult.id) : undefined,
      ]);
    } finally {
      setRefreshingScreen(false);
    }
  };

  return (
    <ScreenContainer
      title="Quyên Góp Cứu Trợ"
      refreshControl={
        <RefreshControl
          refreshing={refreshingScreen}
          onRefresh={() => { void onRefreshScreen(); }}
          colors={[THEME.colors.primary.main]}
        />
      }
    >
      {/* THANH ĐIỀU HƯỚNG TAB */}
      <View style={styles.tabContainer}>
        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'DRIVES' && styles.tabButtonActive]}
          onPress={() => setActiveTab('DRIVES')}
          activeOpacity={0.8}
        >
          <HeartHandshake
            size={18}
            color={activeTab === 'DRIVES' ? THEME.colors.primary.main : THEME.colors.text.secondary}
          />
          <Text style={[styles.tabText, activeTab === 'DRIVES' && styles.tabTextActive]}>
            Đợt Quyên Góp
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'TRACKING' && styles.tabButtonActive]}
          onPress={() => setActiveTab('TRACKING')}
          activeOpacity={0.8}
        >
          <FileCheck
            size={18}
            color={activeTab === 'TRACKING' ? THEME.colors.primary.main : THEME.colors.text.secondary}
          />
          <Text style={[styles.tabText, activeTab === 'TRACKING' && styles.tabTextActive]}>
            Tra Cứu Biên Nhận
          </Text>
        </TouchableOpacity>
      </View>

      {/* NỘI DUNG TAB 1: DANH SÁCH ĐỢT TIẾP NHẬN */}
      {activeTab === 'DRIVES' ? (
        <View>
          <SearchFilterBar
            value={driveSearchText}
            onChangeText={setDriveSearchText}
            placeholder="Tìm đợt quyên góp, kho hoặc nhu yếu phẩm..."
            showFilterButton
            filterLoading={locating}
            activeFilterCount={
              (nearbyActive ? 1 : 0) +
              (driveFilterOnlyOpen ? 1 : 0) +
              (hasActiveDateRange(driveDateRange) ? 1 : 0)
            }
            onPressFilter={() => setShowDrivesFilterSheet(true)}
            activeChips={[
              ...(nearbyActive
                ? [{ key: 'nearby', label: 'Gần tôi nhất', onRemove: () => { void toggleNearby(); } }]
                : []),
              ...(driveFilterOnlyOpen
                ? [{ key: 'open', label: 'Đang nhận hàng', onRemove: () => setDriveFilterOnlyOpen(false) }]
                : []),
              ...(formatDateRangeLabel(driveDateRange)
                ? [{ key: 'date', label: `Ngày: ${formatDateRangeLabel(driveDateRange)}`, onRemove: () => setDriveDateRange(EMPTY_DATE_RANGE) }]
                : []),
            ]}
            onClearAllFilters={() => {
              setDriveFilterOnlyOpen(false);
              setDriveDateRange(EMPTY_DATE_RANGE);
              if (nearbyActive) void toggleNearby();
            }}
          />
          {locationMessage ? <Text style={styles.emptySubtitle}>{locationMessage}</Text> : null}
          {nearestDrive ? (
            <View style={styles.bannerBox}>
              <Text style={styles.bannerTitle}>ĐỢT GẦN BẠN NHẤT</Text>
              <Text style={styles.bannerDesc}>
                {nearestDrive.title} · {nearestDrive.intake_location?.warehouse_name ?? nearestDrive.intake_warehouse_name} · cách khoảng {formatDistance(nearestDrive.distance_m as number)}
              </Text>
              <TouchableOpacity style={[styles.searchButton, { alignSelf: 'flex-start', marginLeft: 0, marginTop: 8 }]} onPress={() => handleOpenDonateModal(nearestDrive)}>
                <Text style={styles.searchButtonText}>Ủng hộ cho đợt này</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {loading ? (
            <View style={styles.centerBox}>
              <ActivityIndicator size="large" color={THEME.colors.primary.main} />
              <Text style={styles.loadingText}>Đang tải các đợt quyên góp mở...</Text>
            </View>
          ) : drivesError ? (
            <View style={styles.emptyCard}>
              <AlertCircle size={40} color={THEME.colors.emergency.main} />
              <Text style={styles.emptyTitle}>Không thể tải các đợt tiếp nhận</Text>
              <Text style={styles.emptySubtitle}>{drivesError}</Text>
              <TouchableOpacity style={[styles.searchButton, { alignSelf: 'center', marginLeft: 0 }]} onPress={() => fetchDrives()}>
                <Text style={styles.searchButtonText}>Thử lại</Text>
              </TouchableOpacity>
            </View>
          ) : drives.length === 0 ? (
            <View style={styles.emptyCard}>
              <HeartHandshake size={48} color={THEME.colors.text.muted} />
              <Text style={styles.emptyTitle}>Chưa có đợt quyên góp nào</Text>
              <Text style={styles.emptySubtitle}>Các đợt kêu gọi cứu trợ mới sẽ được cập nhật tại đây.</Text>
            </View>
          ) : (
            <View>
              {drives
                .filter((drive) => {
                  if (driveFilterOnlyOpen && !getDriveAvailability(drive).canAccept) return false;
                  if (hasActiveDateRange(driveDateRange) && !matchesDateRange(drive.opens_at || drive.closes_at, driveDateRange)) return false;
                  const kw = driveSearchText.trim().toLowerCase();
                  if (!kw) return true;
                  const warehouseName = (drive.intake_location?.warehouse_name || drive.intake_warehouse_name || '').toLowerCase();
                  const itemMatch = (drive.items ?? []).some((it) => (it.item_name || it.name || '').toLowerCase().includes(kw));
                  return drive.title.toLowerCase().includes(kw) || warehouseName.includes(kw) || itemMatch;
                })
                .map((drive) => renderDriveItem(drive))}
              {moreDrives ? (
                <TouchableOpacity
                  style={[styles.searchButton, { alignSelf: 'center', marginLeft: 0, marginTop: 12 }]}
                  onPress={() => {
                    if (!driveCursor) return;
                    setLoadingMoreDrives(true);
                    fetchDrives(driveCursor, true);
                  }}
                  disabled={loadingMoreDrives || !driveCursor}
                >
                  {loadingMoreDrives ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.searchButtonText}>Tải thêm đợt tiếp nhận</Text>}
                </TouchableOpacity>
              ) : null}
            </View>
          )}
        </View>
      ) : (
        /* NỘI DUNG TAB 2: TRA CỨU BIÊN NHẬN QUYÊN GÓP */
        <View>
          {/* Ô TÌM KIẾM MÃ ĐỊNH DANH BẢN KHAI */}
          <View style={styles.searchCard}>
            <Text style={styles.searchTitle}>TRA CỨU TIẾN ĐỘ KIỂM ĐẾM TẠI KHO</Text>
            <Text style={styles.searchSubtitle}>
              Nhập mã định danh bản khai để xem tiến độ kiểm đếm.
            </Text>
            <View style={styles.searchRow}>
              <CompactTextInput
                label="Mã định danh bản khai"
                required
                containerStyle={{ flex: 1 }}
                style={[styles.searchInput, { flex: 0 }]}
                placeholder="Nhập mã định danh bản khai"
                placeholderTextColor={THEME.colors.text.muted}
                value={searchCode}
                maxLength={37}
                onChangeText={(value) => {
                  trackingRequest.current++;
                  setTrackingLoading(false);
                  setSearchCode(value);
                  setTrackingCodeError(donationQueryError(value));
                  setTrackingResult(null);
                  setTrackingCapabilityAvailable(false);
                  setTrackingError(null);
                }}
                onBlur={() => {
                  setTrackingCodeError(!searchCode.trim()
                    ? 'Mã định danh bản khai là bắt buộc.'
                    : donationQueryError(searchCode));
                }}
                autoCapitalize="characters"
              />
              <TouchableOpacity
                style={[styles.searchButton, trackingLookupDisabled && { opacity: 0.5 }]}
                onPress={() => handleTrackDonation()}
                disabled={trackingLookupDisabled}
                activeOpacity={0.85}
              >
                {trackingLoading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <Search size={16} color="#FFFFFF" />
                    <Text style={styles.searchButtonText}>Tra Cứu</Text>
                  </>
                )}
              </TouchableOpacity>
            </View>
            <FormFieldError message={trackingCodeError} />
            <FormFieldError message={trackingError ?? undefined} />
          </View>

          {/* DANH SÁCH BIÊN NHẬN GẦN ĐÂY ĐÃ LƯU TRÊN THIẾT BỊ */}
          {(recentReceipts.length > 0 || (isAuthenticated && (myDonationsQuery || myDonationsStatus))) && !trackingResult && (
            <View style={styles.recentSection}>
              <View style={styles.recentHeaderRow}>
                <Clock size={16} color={THEME.colors.text.secondary} />
                <Text style={styles.recentSectionTitle}>BIÊN NHẬN GẦN ĐÂY CỦA BẠN</Text>
              </View>
              {isAuthenticated ? (
                <SearchFilterBar
                  value={myDonationsInput}
                  onChangeText={setMyDonationsInput}
                  onSubmit={() => {
                    setMyDonationsCursor(undefined);
                    setMyDonationsQuery(myDonationsInput.trim());
                  }}
                  onClearText={() => {
                    setMyDonationsCursor(undefined);
                    setMyDonationsQuery('');
                  }}
                  placeholder="Tìm theo mã phiếu hoặc tên đợt quyên góp..."
                  maxLength={120}
                  showFilterButton
                  activeFilterCount={(myDonationsStatus ? 1 : 0) + (hasActiveDateRange(myDonationsDateRange) ? 1 : 0)}
                  onPressFilter={() => setShowMyDonationsFilterSheet(true)}
                  activeChips={[
                    ...(myDonationsStatus
                      ? [
                        {
                          key: 'status',
                          label: getStatusBadge(myDonationsStatus).label,
                          onRemove: () => {
                            setMyDonationsCursor(undefined);
                            setMyDonationsStatus('');
                          },
                        },
                      ]
                      : []),
                    ...(formatDateRangeLabel(myDonationsDateRange)
                      ? [
                        {
                          key: 'date',
                          label: `Ngày: ${formatDateRangeLabel(myDonationsDateRange)}`,
                          onRemove: () => setMyDonationsDateRange(EMPTY_DATE_RANGE),
                        },
                      ]
                      : []),
                  ]}
                  onClearAllFilters={() => {
                    setMyDonationsCursor(undefined);
                    setMyDonationsStatus('');
                    setMyDonationsDateRange(EMPTY_DATE_RANGE);
                  }}
                />
              ) : null}
              {recentReceipts.filter((item) => matchesDateRange(item.created_at, myDonationsDateRange)).length === 0 ? (
                <Text style={{ fontSize: 12, color: THEME.colors.text.secondary, paddingVertical: 8 }}>
                  Không tìm thấy biên nhận phù hợp.
                </Text>
              ) : null}
              {recentReceipts.filter((item) => matchesDateRange(item.created_at, myDonationsDateRange)).map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={styles.recentCard}
                  onPress={() => handleTrackDonation(item.id)}
                  activeOpacity={0.8}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.recentCode} numberOfLines={2}>{item.id}</Text>
                    <Text style={styles.recentTitle} numberOfLines={1}>
                      {item.drive_title}
                    </Text>
                    <Text style={styles.recentDate}>
                      {new Date(item.created_at).toLocaleDateString('vi-VN')} {new Date(item.created_at).toLocaleTimeString('vi-VN')}
                    </Text>
                    {item.status ? (
                      <View style={[styles.receiptStatusBadge, { backgroundColor: getStatusBadge(item.status).bg }]}>
                        <Text style={[styles.receiptStatusText, { color: getStatusBadge(item.status).color }]}>
                          {getStatusBadge(item.status).label}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Search size={18} color={THEME.colors.primary.main} />
                </TouchableOpacity>
              ))}
              {isAuthenticated && moreMyDonations && myDonationsCursor ? (
                <TouchableOpacity
                  style={{ alignItems: 'center', paddingVertical: 10 }}
                  onPress={() => void loadRecentReceipts(myDonationsCursor, true)}
                  disabled={loadingMoreMyDonations}
                >
                  {loadingMoreMyDonations
                    ? <ActivityIndicator size="small" color={THEME.colors.primary.main} />
                    : <Text style={{ color: THEME.colors.primary.main, fontWeight: '700', fontSize: 13 }}>Tải thêm biên nhận</Text>}
                </TouchableOpacity>
              ) : null}
            </View>
          )}

          {/* KẾT QUẢ TRA CỨU BIÊN NHẬN */}
          {trackingResult ? (
            <View style={styles.resultContainer}>
              <View style={styles.resultSummaryCard}>
                <View style={styles.resultSummaryHeader}>
                  <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
                    <Text style={styles.resultCodeLabel}>MÃ ĐỊNH DANH BẢN KHAI</Text>
                    <Text style={styles.resultCodeValue} numberOfLines={2}>{trackingResult.id}</Text>
                    <TouchableOpacity
                      style={styles.copyReceiptCodeBtn}
                      onPress={() => copyDonationCode(trackingResult.id)}
                      activeOpacity={0.75}
                    >
                      <Copy size={14} color={THEME.colors.primary.main} />
                      <Text style={styles.copyReceiptCodeText}>Sao chép mã</Text>
                    </TouchableOpacity>
                  </View>
                  <View
                    style={[
                      styles.statusBadge,
                      { backgroundColor: getStatusBadge(trackingResult.status).bg },
                    ]}
                  >
                    <Text
                      style={[
                        styles.statusBadgeText,
                        { color: getStatusBadge(trackingResult.status).color },
                      ]}
                    >
                      {getStatusBadge(trackingResult.status).label}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.evidenceCard}>
                <View style={styles.evidenceHeader}>
                  <FileCheck size={17} color={THEME.colors.primary.main} />
                  <Text style={styles.evidenceTitle}>MINH CHỨNG BÀN GIAO</Text>
                </View>
                {trackingEvidence.length === 0 ? (
                  <Text style={styles.evidenceHint}>
                    Chưa có ảnh hoặc video minh chứng cho biên nhận này.
                  </Text>
                ) : trackingEvidence.map((evidence) => (
                  <TouchableOpacity
                    key={evidence.id}
                    style={styles.evidenceItem}
                    onPress={() => void handleViewDonationEvidence(evidence)}
                    disabled={loadingEvidenceId !== null}
                    activeOpacity={0.8}
                  >
                    {evidence.detected_mime === 'video/mp4'
                      ? <Video size={17} color={THEME.colors.primary.main} />
                      : <ImageIcon size={17} color={THEME.colors.primary.main} />}
                    <View style={{ flex: 1, marginHorizontal: 9 }}>
                      <Text style={styles.evidenceItemTitle}>
                        {evidence.detected_mime === 'video/mp4' ? 'Video MP4' : 'Ảnh minh chứng'}
                      </Text>
                      <Text style={styles.evidenceItemMeta}>
                        {(evidence.size_bytes / (1024 * 1024)).toFixed(1)} MB · {new Date(evidence.created_at).toLocaleDateString('vi-VN')}
                      </Text>
                    </View>
                    {loadingEvidenceId === evidence.id
                      ? <ActivityIndicator size="small" color={THEME.colors.primary.main} />
                      : <Text style={styles.evidenceOpenText}>Mở</Text>}
                  </TouchableOpacity>
                ))}
                {canUploadTrackingEvidence ? (
                  <TouchableOpacity
                    style={[styles.evidenceAddButton, uploadingDonationEvidence && { opacity: 0.6 }]}
                    onPress={() => void handleAddDonationEvidence()}
                    disabled={uploadingDonationEvidence}
                    activeOpacity={0.8}
                  >
                    {uploadingDonationEvidence
                      ? <ActivityIndicator size="small" color={THEME.colors.primary.main} />
                      : <Plus size={16} color={THEME.colors.primary.main} />}
                    <Text style={styles.evidenceAddText}>
                      {uploadingDonationEvidence ? 'Đang tải minh chứng…' : 'Thêm ảnh hoặc video minh chứng'}
                    </Text>
                  </TouchableOpacity>
                ) : null}
                {trackingEvidence.length > 0 ? (
                  <Text style={styles.evidenceHint}>Liên kết xem tệp có hiệu lực trong 60 giây sau khi mở.</Text>
                ) : null}
              </View>

              {/* BẢNG ĐỐI CHIẾU KIỂM ĐẾM CHI TIẾT */}
              {trackingResult.receipt?.recount?.length ? (
                <ReceiptRecount key={trackingResult.id} lines={trackingResult.receipt.recount} />
              ) : null}
              <View style={styles.linesCard}>
                <Text style={styles.linesSectionTitle}>
                  {trackingResult.receipt?.recount?.length ? 'BIÊN NHẬN BAN ĐẦU' : 'CHI TIẾT KIỂM ĐẾM TỪNG LOẠI HIỆN VẬT'}
                </Text>

                {trackingResult.receipt &&
                trackingResult.receipt.lines &&
                trackingResult.receipt.lines.length > 0 &&
                !['COUNTING', 'PENDING_REVIEW'].includes(trackingResult.status) ? (
                  trackingResult.receipt.lines.map((line, idx) => {
                    // Tìm tên hiện vật từ declaration nếu receipt line thiếu
                    const matchDec = trackingResult.declaration?.lines?.find(
                      (d) => d.item_id === line.item_id
                    );
                    const itemName = line.item_name || matchDec?.item_name || 'Hiện vật cứu trợ';
                    const unitName = line.unit_name || matchDec?.unit_name || 'đơn vị';

                    return (
                      <View key={idx} style={styles.lineRow}>
                        <View style={styles.lineHeader}>
                          <Package size={16} color={THEME.colors.primary.main} />
                          <Text style={styles.lineItemName}>
                            {itemName} ({unitName})
                          </Text>
                        </View>

                        <View style={styles.lineStatsGrid}>
                          <View style={styles.lineStatItem}>
                            <Text style={styles.lineStatLabel}>Khai báo:</Text>
                            <Text style={styles.lineStatVal}>{formatNumberVN(line.declared_quantity)}</Text>
                          </View>
                          <View style={styles.lineStatItem}>
                            <Text style={styles.lineStatLabel}>Kiểm đếm:</Text>
                            <Text style={styles.lineStatVal}>
                              {line.counted_quantity != null ? formatNumberVN(line.counted_quantity) : '--'}
                            </Text>
                          </View>
                          <View style={styles.lineStatItem}>
                            <Text style={styles.lineStatLabel}>Tiếp nhận:</Text>
                            <Text style={[styles.lineStatVal, { color: THEME.colors.success.main }]}>
                              {line.accepted_quantity != null ? formatNumberVN(line.accepted_quantity) : '--'}
                            </Text>
                          </View>
                          {line.held_quantity != null && compareQuantities(String(line.held_quantity), '0') > 0 ? (
                            <View style={styles.lineStatItem}>
                              <Text style={styles.lineStatLabel}>Tạm giữ:</Text>
                              <Text style={[styles.lineStatVal, { color: THEME.colors.warning.dark }]}>
                                {formatNumberVN(line.held_quantity)}
                              </Text>
                            </View>
                          ) : null}
                          {line.rejected_quantity != null && compareQuantities(String(line.rejected_quantity), '0') > 0 ? (
                            <View style={styles.lineStatItem}>
                              <Text style={styles.lineStatLabel}>Từ chối:</Text>
                              <Text style={[styles.lineStatVal, { color: THEME.colors.emergency.main }]}>
                                {formatNumberVN(line.rejected_quantity)}
                              </Text>
                            </View>
                          ) : null}
                        </View>

                        {line.condition_note ? (
                          <View style={styles.conditionNoteBox}>
                            <Text style={styles.conditionNoteText}>
                              Ghi chú tình trạng: {line.condition_note}
                            </Text>
                          </View>
                        ) : null}
                      </View>
                    );
                  })
                ) : (
                  /* Chưa kiểm đếm: Hiển thị danh sách khai báo ban đầu */
                  trackingResult.declaration?.lines?.map((line, idx) => (
                    <View key={idx} style={styles.lineRow}>
                      <View style={styles.lineHeader}>
                        <Package size={16} color={THEME.colors.primary.main} />
                        <Text style={styles.lineItemName}>
                          {line.item_name || 'Hiện vật'} ({line.unit_name || 'đơn vị'})
                        </Text>
                      </View>
                      <View style={styles.lineStatsGrid}>
                        <View style={styles.lineStatItem}>
                          <Text style={styles.lineStatLabel}>Khai báo:</Text>
                          <Text style={styles.lineStatVal}>{formatNumberVN(line.declared_quantity)}</Text>
                        </View>
                        <View style={styles.lineStatItem}>
                          <Text style={styles.lineStatLabel}>Tình trạng:</Text>
                          <Text style={[styles.lineStatVal, { color: THEME.colors.text.secondary }]}>
                            {trackingResult.status === 'COUNTING'
                              ? 'Đang kiểm đếm tại kho'
                              : trackingResult.status === 'PENDING_REVIEW'
                                ? 'Đang đối soát duyệt kho'
                                : 'Chờ mở hòm kiểm đếm'}
                          </Text>
                        </View>
                      </View>
                    </View>
                  ))
                )}
              </View>

              {/* DANH SÁCH KHIẾU NẠI KIỂM ĐẾM (NẾU CÓ) */}
              {trackingResult.disputes && trackingResult.disputes.length > 0 && (
                <View style={styles.disputeSectionCard}>
                  <View style={styles.disputeHeaderRow}>
                    <MessageSquareWarning size={18} color={THEME.colors.warning.main} />
                    <Text style={styles.disputeSectionTitle}>KHIẾU NẠI KIỂM ĐẾM ({trackingResult.disputes.length}/{MAX_DISPUTES})</Text>
                  </View>
                  {trackingResult.disputes.map((disp) => (
                    <View key={disp.id} style={styles.disputeItem}>
                      <View style={styles.disputeStatusRow}>
                        <Text style={styles.disputeDate}>
                          {new Date(disp.opened_at).toLocaleString('vi-VN')}
                        </Text>
                        <Text
                          style={[
                            styles.disputeStatusBadge,
                            { color: disp.status === 'RESOLVED' ? THEME.colors.success.main : THEME.colors.warning.main },
                          ]}
                        >
                          {disp.status === 'RESOLVED' ? 'Đã giải quyết' : disp.status === 'RECOUNT_ALLOWED' ? 'Chờ đếm lại' : 'Đang xử lý'}
                        </Text>
                      </View>
                      <Text style={styles.disputeReasonText}>Lý do: {disp.reason}</Text>
                      {disp.resolution_note ? (
                        <Text style={styles.disputeResolutionText}>
                          Kết quả xử lý: {disp.resolution_note}
                        </Text>
                      ) : null}
                    </View>
                  ))}
                </View>
              )}

              {/* HÀNG NÚT THAO TÁC BIÊN NHẬN */}
              <View style={styles.actionButtonsCol}>
                {trackingResult.can_manage && trackingResult.status === 'DECLARED' && (
                  <TouchableOpacity accessibilityRole="button" style={styles.claimBtn} disabled={openingRevision}
                    onPress={() => void openDeclarationRevision()}>
                    <Text style={styles.claimBtnText}>{openingRevision ? 'Đang mở bản khai…' : 'Sửa bản khai quyên góp'}</Text>
                  </TouchableOpacity>
                )}
                {isAuthenticated &&
                  trackingCapabilityAvailable &&
                  !claimedDonationIds.includes(trackingResult.id) && (
                  <TouchableOpacity
                    style={styles.claimBtn}
                    onPress={handleClaimDonation}
                    disabled={isClaiming}
                    activeOpacity={0.8}
                  >
                    {isClaiming ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <>
                        <BookmarkCheck size={18} color="#FFFFFF" />
                        <Text style={styles.claimBtnText}>Lưu Biên Nhận Vào Tài Khoản</Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}

                {canManageTrackingResult && (trackingResult.disputes?.length ?? 0) >= MAX_DISPUTES ? (
                  <Text style={styles.disputeResolutionText}>
                    Bạn đã gửi đủ {MAX_DISPUTES} khiếu nại cho lần quyên góp này nên không thể gửi thêm.
                  </Text>
                ) : canManageTrackingResult ? (
                  <TouchableOpacity
                    style={styles.disputeBtn}
                    onPress={() => {
                      setDisputeError(undefined);
                      setShowDisputeModal(true);
                    }}
                    activeOpacity={0.8}
                  >
                    <MessageSquareWarning size={18} color={THEME.colors.warning.main} />
                    <Text style={styles.disputeBtnText}>Khiếu nại kiểm đếm thiếu / sai</Text>
                  </TouchableOpacity>
                ) : null}

                <TouchableOpacity
                  style={styles.recheckBtn}
                  onPress={() => handleTrackDonation(trackingResult.id)}
                  disabled={trackingLoading}
                  activeOpacity={0.8}
                >
                  <RefreshCw size={16} color={THEME.colors.primary.main} />
                  <Text style={styles.recheckBtnText}>Cập Nhật Lại Tiến Độ</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
        </View>
      )}

      {/* MODAL ỦNG HỘ VẬT PHẨM (bottom sheet bo tròn đồng bộ các modal khác) */}
      {selectedDrive ? (
      <Modal
        visible={true}
        transparent={true}
        animationType="slide"
        hardwareAccelerated
        onRequestClose={closeDeclaration}
      >
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={0}
        >
          <ScrollView
            ref={declareModalScrollRef}
            style={styles.inputModalSheet}
            contentContainerStyle={[
              styles.inputModalSheetContent,
              {
                paddingBottom:
                  Math.max(insets.bottom, 16) + 14 + (Platform.OS === 'android' && declareInputFocused ? 280 : 0),
              },
            ]}
            onScroll={(event) => {
              declareModalScrollOffsetRef.current = event.nativeEvent.contentOffset.y;
            }}
            scrollEventThrottle={16}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="none"
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.modalTitle}>{revision ? 'Sửa bản khai quyên góp' : 'ỦNG HỘ VẬT PHẨM'}</Text>
            <Text style={styles.modalSubtitle}>
              {selectedDrive.title} · {revision ? 'Xóa số lượng đã nhập để bỏ một loại hiện vật.' : 'Nhập số lượng vật phẩm bạn sẽ mang đến điểm tiếp nhận.'}
            </Text>

            {!revision && <>
            <View style={styles.inputGroup}>
              <CompactTextInput
                label="Họ và tên người quyên góp"
                required
                style={styles.textInput}
                placeholder="Nguyễn Văn A"
                placeholderTextColor={THEME.colors.text.muted}
                value={donorName}
                onFocus={handleDeclareInputFocus}
                onSubmitEditing={handleDeclareInputDone}
                onChangeText={(value) => {
                  setDonorName(value);
                  setDonationFormErrors((current) => ({
                    ...current,
                    donorName: value.length > 200 ? 'Họ tên không được vượt quá 200 ký tự.' : undefined,
                  }));
                }}
                onBlur={() => {
                  handleDeclareInputBlur();
                  setDonationFormErrors((current) => ({
                    ...current,
                    donorName: !donorName.trim()
                      ? 'Họ tên người quyên góp là bắt buộc.'
                      : donorName.length > 200
                        ? 'Họ tên không được vượt quá 200 ký tự.'
                        : undefined,
                  }));
                }}
                maxLength={201}
              />
              <FormFieldError message={donationFormErrors.donorName} />
            </View>

            <View style={styles.inputGroup}>
              <CompactTextInput
                label="Số điện thoại"
                required
                style={styles.textInput}
                placeholder="0912 345 678"
                placeholderTextColor={THEME.colors.text.muted}
                value={donorPhone}
                onFocus={handleDeclareInputFocus}
                onSubmitEditing={handleDeclareInputDone}
                onChangeText={(value) => {
                  setDonorPhone(value);
                  setDonationFormErrors((current) => ({
                    ...current,
                    donorPhone: value.length > 32
                      ? 'Số điện thoại không được vượt quá 32 ký tự.'
                      : normalizePhone(value) ? getPhoneFormatError(value) : undefined,
                  }));
                }}
                onBlur={() => {
                  handleDeclareInputBlur();
                  if (donorPhone.length > 32) setDonationFormErrors((current) => ({ ...current, donorPhone: 'Số điện thoại không được vượt quá 32 ký tự.' }));
                  else if (!normalizePhone(donorPhone)) setDonationFormErrors((current) => ({ ...current, donorPhone: 'Số điện thoại là bắt buộc.' }));
                  else setDonationFormErrors((current) => ({ ...current, donorPhone: getPhoneFormatError(donorPhone) }));
                }}
                keyboardType="phone-pad"
                maxLength={33}
              />
              <FormFieldError message={donationFormErrors.donorPhone} />
            </View>
            </>}

            <View style={styles.publicNameRow}>
              <View style={{ flex: 1, marginRight: 10 }}>
                <Text style={styles.publicNameTitle}>Hiển thị tên trên bảng đóng góp công khai</Text>
                <Text style={styles.publicNameDesc}>
                  {publicDisplayName
                    ? 'Tên của bạn sẽ xuất hiện khi phiếu quyên góp được nhập kho.'
                    : 'Mặc định hiển thị "Người đóng góp ẩn danh" để bảo vệ quyền riêng tư.'}
                </Text>
              </View>
              <Switch
                value={publicDisplayName}
                onValueChange={setPublicDisplayName}
                trackColor={{ false: '#CBD5E1', true: THEME.colors.primary.light }}
                thumbColor={publicDisplayName ? THEME.colors.primary.main : '#FFFFFF'}
              />
            </View>

            <Text style={[styles.inputLabel, { marginTop: 12 }]}>Số lượng từng loại hiện vật (nhập ít nhất một mục) <RequiredAsterisk /></Text>
            {selectedDrive?.items &&
              selectedDrive.items.map((it) => {
                const target = it.target_quantity || '0';
                const selectedDriveProgress = driveProgress[selectedDrive.id];
                const accepted = selectedDriveProgress?.status === 'ready'
                  ? selectedDriveProgress.acceptedByItem[it.item_id] ?? '0'
                  : undefined;
                const remaining = accepted === undefined ? undefined : subtractQuantities(target, accepted);
                const isFulfilled =
                  !revision && accepted !== undefined &&
                  compareQuantities(target, '0') > 0 &&
                  compareQuantities(accepted, target) >= 0;
                const unit = it.unit_name || 'đơn vị';

                return (
                  <View key={it.item_id}>
                    <View style={styles.modalItemRow}>
                      <View style={{ flex: 1, marginRight: 10 }}>
                        <Text style={styles.modalItemName}>
                          {it.item_name || it.name} ({unit})
                        </Text>
                        {!revision && <Text style={styles.modalItemRemaining}>
                          {accepted === undefined
                            ? selectedDriveProgress?.status === 'unavailable'
                              ? 'Chưa tải được tiến độ nhập kho; bạn vẫn có thể khai báo hiện vật.'
                              : 'Đang tải tiến độ nhập kho…'
                            : !isFulfilled && compareQuantities(remaining!, '0') > 0
                              ? `Đã nhập kho: ${formatNumberVN(accepted)} ${unit} · Còn cần: ${formatNumberVN(remaining)} ${unit}`
                              : `Đã nhập kho: ${formatNumberVN(accepted)} ${unit} · Đã đủ mục tiêu (${formatNumberVN(target)} ${unit}), không nhận thêm`}
                        </Text>}
                      </View>
                      <TextInput
                        style={[
                          styles.modalItemInput,
                          isFulfilled && { backgroundColor: '#F1F5F9', color: THEME.colors.text.muted, opacity: 0.7 },
                        ]}
                        editable={!isFulfilled && !isSubmitting}
                        accessibilityLabel={`Số lượng ${it.item_name || it.name} (${unit})`}
                        placeholder={isFulfilled ? 'Đủ' : '0'}
                        placeholderTextColor={THEME.colors.text.muted}
                        keyboardType="numeric"
                        value={isFulfilled ? '' : quantities[it.item_id] || ''}
                        onFocus={handleDeclareInputFocus}
                        onSubmitEditing={handleDeclareInputDone}
                        onChangeText={(value) => handleQuantityChange(it.item_id, value)}
                        onBlur={() => {
                          handleDeclareInputBlur();
                          if (isFulfilled) return;
                          const value = quantities[it.item_id] || '';
                          const error = quantityFieldError(value, it.scale ?? 3);
                          const anyPositive = Object.values(quantities).some(isPositiveQuantity);
                          setDonationFormErrors((current) => ({
                            ...current,
                            [it.item_id]: error,
                            quantities: anyPositive ? undefined : 'Nhập số lượng lớn hơn 0 cho ít nhất một loại hiện vật.',
                          }));
                        }}
                        maxLength={20}
                      />
                    </View>
                    <FormFieldError message={donationFormErrors[it.item_id]} />
                  </View>
                );
              })}
            <FormFieldError message={donationFormErrors.quantities} />

            {/* ĐÍNH KÈM ẢNH KIỆN HÀNG */}
            {!revision && <View style={styles.donationPhotoSection}>
              <Text style={styles.inputLabel}>Ảnh JPEG/PNG hoặc video MP4 của kiện hàng (khuyến khích):</Text>
              {donationPhoto ? (
                <View style={styles.photoPreviewWrapper}>
                  {donationPhoto.type === 'video' ? (
                    <View style={styles.videoPreview}>
                      <Video size={24} color={THEME.colors.primary.main} />
                      <Text style={styles.videoPreviewText} numberOfLines={2}>
                        {donationPhoto.fileName || 'Video MP4'}
                      </Text>
                    </View>
                  ) : (
                    <Image source={{ uri: donationPhoto.uri }} style={styles.photoPreview} />
                  )}
                  <TouchableOpacity
                    style={styles.removePhotoBtn}
                    onPress={() => setDonationPhoto(null)}
                    activeOpacity={0.8}
                  >
                    <X size={16} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              ) : (
                <MediaPickerButton
                  onCapturePhoto={handleCapturedDonationPhoto}
                  onPickLibrary={pickDonationPhoto}
                  label="Thêm ảnh / video"
                  subLabel="Mở máy ảnh hoặc chọn từ thư viện"
                />
              )}
            </View>}

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={closeDeclaration}
                disabled={isSubmitting}
              >
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, declarationSubmitDisabled && { opacity: 0.5 }]}
                onPress={handleSubmitDeclaration}
                disabled={declarationSubmitDisabled}
              >
                {isSubmitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSubmitText}>{revision ? 'Lưu thay đổi' : 'Gửi Ủng Hộ'}</Text>
                )}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
      ) : null}

      {/* MODAL MỞ KHIẾU NẠI KIỂM ĐẾM */}
      <Modal visible={showDisputeModal} transparent={true} animationType="slide" onRequestClose={() => { if (!isSubmittingDispute) setShowDisputeModal(false); }}>
        <KeyboardAvoidingView
          style={styles.modalOverlay}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={0}
        >
          <ScrollView
            style={styles.inputModalSheet}
            contentContainerStyle={[
              styles.inputModalSheetContent,
              { paddingBottom: Math.max(insets.bottom, 16) + 12 },
            ]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="none"
            showsVerticalScrollIndicator={false}
          >
            <Text style={[styles.modalTitle, { color: THEME.colors.warning.main }]}>
              KHIẾU NẠI KIỂM ĐẾM HIỆN VẬT
            </Text>
            <Text style={styles.modalSubtitle}>
              Nêu rõ chi tiết sai lệch số lượng kiểm đếm hoặc lý do từ chối để ban quản lý kho rà soát camera và hồ sơ:
            </Text>

            <CompactTextInput
              label="Lý do khiếu nại"
              required
              style={styles.disputeInput}
              placeholder="Ví dụ: Tôi đã giao 20 thùng mì Hảo Hảo nhưng biên nhận kiểm đếm ghi 15 thùng..."
              placeholderTextColor={THEME.colors.text.muted}
              value={disputeReason}
              onChangeText={(value) => {
                setDisputeReason(value);
                setDisputeError(value.length > 2000 ? 'Lý do khiếu nại không được vượt quá 2.000 ký tự.' : undefined);
              }}
              onBlur={() => {
                if (!disputeReason.trim()) setDisputeError('Lý do khiếu nại là bắt buộc.');
                else if (disputeReason.length > 2000) setDisputeError('Lý do khiếu nại không được vượt quá 2.000 ký tự.');
              }}
              multiline={true}
              numberOfLines={4}
              maxLength={2001}
            />
            <FormFieldError message={disputeError} />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => {
                  setShowDisputeModal(false);
                  setDisputeReason('');
                  setDisputeError(undefined);
                }}
              >
                <Text style={styles.modalCancelText}>Đóng</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, { backgroundColor: THEME.colors.warning.main }, disputeSubmitDisabled && { opacity: 0.5 }]}
                onPress={handleOpenDisputeSubmit}
                disabled={disputeSubmitDisabled}
              >
                {isSubmittingDispute ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSubmitText}>Gửi Khiếu Nại</Text>
                )}
              </TouchableOpacity>
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* MODAL BÁO CÁO MINH BẠCH QUYÊN GÓP */}
      <Modal visible={!!selectedReportDrive} transparent={true} animationType="slide" statusBarTranslucent onRequestClose={() => setSelectedReportDrive(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { maxHeight: '85%', paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <View style={styles.reportModalHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.modalTitle}>BÁO CÁO MINH BẠCH TIẾP NHẬN</Text>
                <Text style={styles.modalSubtitle} numberOfLines={1}>
                  {selectedReportDrive?.title}
                </Text>
              </View>
              <TouchableOpacity
                style={styles.closeIconBtn}
                onPress={() => setSelectedReportDrive(null)}
              >
                <X size={20} color={THEME.colors.text.secondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.reportTabRow}>
              <TouchableOpacity
                style={[styles.reportTabBtn, reportModalTab === 'SUMMARY' && styles.reportTabBtnActive]}
                onPress={() => setReportModalTab('SUMMARY')}
                activeOpacity={0.8}
              >
                <Text style={[styles.reportTabText, reportModalTab === 'SUMMARY' && styles.reportTabTextActive]}>
                  Tổng hợp hiện vật
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.reportTabBtn, reportModalTab === 'CONTRIBUTIONS' && styles.reportTabBtnActive]}
                onPress={() => setReportModalTab('CONTRIBUTIONS')}
                activeOpacity={0.8}
              >
                <Text style={[styles.reportTabText, reportModalTab === 'CONTRIBUTIONS' && styles.reportTabTextActive]}>
                  Danh sách đóng góp
                </Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ paddingBottom: 4 }}>
            {reportModalTab === 'SUMMARY' ? (
              <>
            {reportLoading ? (
              <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                <ActivityIndicator size="large" color={THEME.colors.primary.main} />
                <Text style={{ marginTop: 10, fontSize: 12, color: THEME.colors.text.secondary }}>
                  Đang tải dữ liệu minh bạch từ hệ thống kho...
                </Text>
              </View>
            ) : reportData?.items && reportData.items.length > 0 ? (
              <View style={{ marginVertical: 10 }}>
                {reportData.items.map((it, idx) => (
                  <View key={idx} style={styles.reportItemCard}>
                    <View style={styles.reportItemHeader}>
                      <Package size={15} color={THEME.colors.primary.main} />
                      <Text style={styles.reportItemName}>
                        {it.item?.name || 'Nhu yếu phẩm'} ({it.unit?.display_name || it.unit?.code || 'đơn vị'})
                      </Text>
                    </View>
                    <View style={styles.reportStatsRow}>
                      <View style={styles.reportStatBox}>
                        <Text style={styles.reportStatLabel}>Đã tiếp nhận vào kho</Text>
                        <Text style={[styles.reportStatValue, { color: THEME.colors.success.main }]}>
                          {formatNumberVN(it.accepted)} {it.unit?.display_name || ''}
                        </Text>
                      </View>
                      {it.distributed !== undefined ? (
                        <View style={styles.reportStatBox}>
                          <Text style={styles.reportStatLabel}>Đã phân phối cứu trợ</Text>
                          <Text style={[styles.reportStatValue, { color: THEME.colors.primary.main }]}>
                            {formatNumberVN(it.distributed)} {it.unit?.display_name || ''}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                ))}

                <Text style={styles.reportGeneratedAt}>
                  Cập nhật lúc: {reportData.generated_at ? new Date(reportData.generated_at).toLocaleString('vi-VN') : ''}
                </Text>
              </View>
            ) : (
              <View style={{ paddingVertical: 30, alignItems: 'center' }}>
                <Text style={{ fontSize: 13, color: THEME.colors.text.muted }}>
                  Chưa có số liệu tiếp nhận hoặc phân phối chính thức cho đợt này.
                </Text>
              </View>
            )}

            {reportError ? <Text style={[styles.reportGeneratedAt, { color: THEME.colors.emergency.main }]}>{reportError}</Text> : null}
            {reportError && !reportData && selectedReportDrive ? (
              <TouchableOpacity
                style={[styles.modalSubmitBtn, { marginTop: 8 }]}
                onPress={() => void handleOpenReportModal(selectedReportDrive)}
                accessibilityRole="button"
              >
                <Text style={styles.modalSubmitText}>Thử tải lại báo cáo</Text>
              </TouchableOpacity>
            ) : null}
            {reportData?.more ? (
              <TouchableOpacity
                style={[styles.modalSubmitBtn, { marginTop: 8 }]}
                onPress={() => void handleLoadMoreReport()}
                disabled={reportLoadingMore}
                accessibilityRole="button"
              >
                {reportLoadingMore
                  ? <ActivityIndicator color="#FFFFFF" />
                  : <Text style={styles.modalSubmitText}>Tải thêm số liệu</Text>}
              </TouchableOpacity>
            ) : null}
              </>
            ) : (
              <>
                {contributionsLoading ? (
                  <View style={{ paddingVertical: 40, alignItems: 'center' }}>
                    <ActivityIndicator size="large" color={THEME.colors.primary.main} />
                    <Text style={{ marginTop: 10, fontSize: 12, color: THEME.colors.text.secondary }}>
                      Đang tải danh sách đóng góp công khai...
                    </Text>
                  </View>
                ) : contributionsData?.items && contributionsData.items.length > 0 ? (
                  <View style={{ marginVertical: 10 }}>
                    {contributionsData.items.map((entry, idx) => (
                      <View key={`${entry.received_at}-${idx}`} style={styles.reportItemCard}>
                        <View style={styles.reportItemHeader}>
                          <HeartHandshake size={15} color={THEME.colors.success.main} />
                          <Text style={styles.reportItemName}>{entry.donor_display_name}</Text>
                        </View>
                        <Text style={styles.contributionDateText}>
                          Nhập kho lúc: {new Date(entry.received_at).toLocaleString('vi-VN')}
                        </Text>
                        <View style={styles.contributionItemsList}>
                          {entry.items.map((line) => (
                            <Text key={line.item_id} style={styles.contributionItemLine}>
                              • {line.item_name}: {formatNumberVN(line.accepted_quantity)} {line.unit_name}
                            </Text>
                          ))}
                        </View>
                      </View>
                    ))}
                  </View>
                ) : (
                  <View style={{ paddingVertical: 30, alignItems: 'center' }}>
                    <Text style={{ fontSize: 13, color: THEME.colors.text.muted, textAlign: 'center' }}>
                      Chưa có lượt đóng góp nào được nhập kho chính thức cho đợt này.
                    </Text>
                  </View>
                )}

                {contributionsError ? (
                  <Text style={[styles.reportGeneratedAt, { color: THEME.colors.emergency.main }]}>
                    {contributionsError}
                  </Text>
                ) : null}

                {contributionsData?.more ? (
                  <TouchableOpacity
                    style={[styles.modalSubmitBtn, { marginTop: 8 }]}
                    onPress={() => void handleLoadMoreContributions()}
                    disabled={contributionsLoadingMore}
                    accessibilityRole="button"
                  >
                    {contributionsLoadingMore
                      ? <ActivityIndicator color="#FFFFFF" />
                      : <Text style={styles.modalSubmitText}>Tải thêm lượt đóng góp</Text>}
                  </TouchableOpacity>
                ) : null}
              </>
            )}
            </ScrollView>

            <TouchableOpacity
              style={[styles.modalSubmitBtn, { marginTop: 12 }]}
              onPress={() => setSelectedReportDrive(null)}
            >
              <Text style={styles.modalSubmitText}>Đã Hiểu & Đóng</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL XEM ẢNH PHÓNG TO */}
      <Modal visible={!!previewPhotoUri} transparent={true} animationType="fade" onRequestClose={() => setPreviewPhotoUri(null)}>
        <View style={styles.imageViewerOverlay}>
          <TouchableOpacity
            style={styles.closeImageBtn}
            onPress={() => setPreviewPhotoUri(null)}
            activeOpacity={0.8}
          >
            <X size={26} color="#FFFFFF" />
          </TouchableOpacity>
          {previewPhotoUri && (
            <Image
              source={{ uri: previewPhotoUri }}
              style={styles.fullPreviewImage}
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>

      {submissionReceipt ? (
        <CopyableInfoModal
          visible
          title="Đã khai báo bàn giao thành công"
          description={submissionReceipt.description}
          helperText="Đọc mã phiếu ngắn khi bàn giao tại kho. Lưu mã tra cứu để theo dõi trên thiết bị khác."
          credentials={[
            { key: 'donation-code', label: 'Mã phiếu đối chiếu tại kho', value: submissionReceipt.publicCode },
            { key: 'donation-id', label: 'Mã để tra cứu tiến độ', value: submissionReceipt.id },
          ]}
          onClose={() => setSubmissionReceipt(null)}
          primaryAction={{
            label: 'Tra cứu tiến độ ngay',
            onPress: () => {
              const { id } = submissionReceipt;
              setSubmissionReceipt(null);
              setActiveTab('TRACKING');
              handleTrackDonation(id);
            },
          }}
        />
      ) : null}

      <FilterBottomSheet
        visible={showDrivesFilterSheet}
        title="Bộ lọc đợt quyên góp"
        sections={[
          {
            key: 'sort',
            title: 'Sắp xếp',
            options: [
              { label: 'Mới nhất', value: '' },
              { label: 'Gần tôi nhất', value: 'nearest' },
            ],
          },
          {
            key: 'availability',
            title: 'Tình trạng tiếp nhận',
            options: [
              { label: 'Tất cả đợt', value: '' },
              { label: 'Chỉ đợt đang nhận hàng', value: 'open' },
            ],
          },
        ]}
        values={{
          sort: nearbyActive ? 'nearest' : '',
          availability: driveFilterOnlyOpen ? 'open' : '',
        }}
        enableDateFilter
        dateFilterTitle="Thời gian tiếp nhận"
        dateRange={driveDateRange}
        onApply={(next, nextDate) => {
          setDriveFilterOnlyOpen(next.availability === 'open');
          setDriveDateRange(nextDate);
          const wantNearest = next.sort === 'nearest';
          if (wantNearest !== nearbyActive) {
            void toggleNearby();
          }
        }}
        onClose={() => setShowDrivesFilterSheet(false)}
      />

      <FilterBottomSheet
        visible={showMyDonationsFilterSheet}
        title="Lọc biên nhận quyên góp"
        sections={[
          {
            key: 'status',
            title: 'Trạng thái biên nhận',
            options: [
              { label: 'Tất cả', value: '' },
              { label: 'Đã khai báo bàn giao', value: 'DECLARED' },
              { label: 'Thủ kho đang kiểm đếm', value: 'COUNTING' },
              { label: 'Đang đối soát duyệt kho', value: 'PENDING_REVIEW' },
              { label: 'Đã duyệt kiểm đếm', value: 'APPROVED' },
              { label: 'Đã nhập kho chính thức', value: 'POSTED' },
              { label: 'Chưa được chấp thuận', value: 'REJECTED' },
              { label: 'Đã hủy', value: 'CANCELLED' },
            ],
          },
        ]}
        values={{ status: myDonationsStatus }}
        enableDateFilter
        dateFilterTitle="Ngày khai báo"
        dateRange={myDonationsDateRange}
        onApply={(next, nextDate) => {
          setMyDonationsCursor(undefined);
          setMyDonationsStatus(next.status ?? '');
          setMyDonationsDateRange(nextDate);
        }}
        onClose={() => setShowMyDonationsFilterSheet(false)}
      />
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  tabButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 8,
  },
  tabButtonActive: {
    backgroundColor: THEME.colors.primary.bg,
  },
  tabText: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
    marginLeft: 6,
  },
  tabTextActive: {
    color: THEME.colors.primary.main,
    fontWeight: '800',
  },
  bannerBox: {
    backgroundColor: THEME.colors.primary.bg,
    padding: 14,
    borderRadius: 14,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
  },
  bannerTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.colors.primary.main,
    letterSpacing: 0.5,
  },
  bannerDesc: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    marginTop: 4,
    lineHeight: 18,
  },
  driveCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  driveHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  driveTitle: {
    fontSize: THEME.typography.fontSizes.sm + 1,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  driveStatus: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.colors.success.main,
    marginTop: 2,
  },
  driveStatusUnavailable: {
    color: THEME.colors.emergency.main,
  },
  driveDesc: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    marginBottom: 10,
    lineHeight: 18,
  },
  driveMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  driveMetaText: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    marginLeft: 6,
  },
  itemsSection: {
    backgroundColor: THEME.colors.surface.background,
    padding: 12,
    borderRadius: 12,
    marginVertical: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  itemsHeader: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.colors.text.secondary,
    marginBottom: 8,
    letterSpacing: 0.5,
  },
  progressMessage: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    lineHeight: 17,
  },
  itemProgressCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  itemHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  itemNameWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  itemName: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginLeft: 6,
    flex: 1,
  },
  itemPctBadge: {
    backgroundColor: THEME.colors.primary.bg,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
  },
  itemPctBadgeSuccess: {
    backgroundColor: '#DCFCE7',
    borderColor: '#86EFAC',
  },
  itemPctText: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.colors.primary.main,
  },
  itemPctTextSuccess: {
    color: '#16A34A',
  },
  progressBarTrack: {
    height: 6,
    backgroundColor: '#E2E8F0',
    borderRadius: 3,
    marginVertical: 8,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: THEME.colors.primary.main,
    borderRadius: 3,
  },
  progressBarFillSuccess: {
    backgroundColor: '#16A34A',
  },
  itemStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingTop: 2,
  },
  itemStatCol: {
    flex: 1,
  },
  itemStatLabel: {
    fontSize: 10,
    color: THEME.colors.text.muted,
    fontWeight: '600',
    marginBottom: 2,
  },
  itemStatValue: {
    fontSize: 11,
    color: THEME.colors.text.primary,
    fontWeight: '700',
  },
  itemStatAccepted: {
    color: '#16A34A',
  },
  itemStatRemaining: {
    color: THEME.colors.emergency.main,
  },
  itemStatDone: {
    color: THEME.colors.text.muted,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  itemQuantity: {
    fontSize: 11,
    color: THEME.colors.primary.main,
    fontWeight: '700',
  },
  driveActionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 10,
  },
  donateActionBtn: {
    flex: 1,
    flexDirection: 'row',
    backgroundColor: THEME.colors.primary.main,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  donateActionText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: THEME.typography.fontSizes.xs + 1,
    marginLeft: 6,
  },
  distancePill: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  itemsToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingVertical: 4,
  },
  itemsSummarySub: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  itemsToggleBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: THEME.colors.primary.bg,
  },
  itemsToggleText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  filterToolbar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  filterButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 20,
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
  filterActiveChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: THEME.colors.surface.card,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  filterActiveChipText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
  },
  transparencyActionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.primary.bg,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    height: 44,
    paddingHorizontal: 14,
    borderRadius: 10,
  },
  transparencyActionText: {
    color: THEME.colors.primary.main,
    fontWeight: '700',
    fontSize: 12,
    marginLeft: 4,
  },
  centerBox: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 60,
  },
  loadingText: {
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.secondary,
    marginTop: 10,
  },
  emptyCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 30,
    alignItems: 'center',
    marginTop: 30,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  emptyTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginTop: 10,
  },
  emptySubtitle: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    marginTop: 4,
  },
  searchCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  searchTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  searchSubtitle: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    marginTop: 2,
    marginBottom: 12,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchInput: {
    flex: 1,
    height: 52,
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  searchButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.primary.main,
    height: 44,
    paddingHorizontal: 16,
    borderRadius: 10,
    marginLeft: 8,
  },
  searchButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
    marginLeft: 4,
  },
  recentSection: {
    marginBottom: 16,
  },
  recentHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  recentSectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.colors.text.muted,
    marginLeft: 6,
    letterSpacing: 0.5,
  },
  recentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  recentCode: {
    fontSize: 14,
    fontWeight: '900',
    color: THEME.colors.primary.main,
  },
  recentTitle: {
    fontSize: 12,
    color: THEME.colors.text.primary,
    fontWeight: '600',
    marginTop: 2,
  },
  recentDate: {
    fontSize: 10,
    color: THEME.colors.text.muted,
    marginTop: 2,
  },
  receiptStatusBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    marginTop: 5,
  },
  receiptStatusText: {
    fontSize: 10,
    fontWeight: '700',
  },
  errorBox: {
    backgroundColor: THEME.colors.emergency.bg,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginVertical: 16,
  },
  errorText: {
    fontSize: 12,
    color: THEME.colors.emergency.main,
    fontWeight: '600',
    marginTop: 8,
    textAlign: 'center',
  },
  resultContainer: {
    marginBottom: 24,
  },
  resultSummaryCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  evidenceCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 12,
    padding: 12,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  evidenceHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 7,
  },
  evidenceTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    letterSpacing: 0.3,
  },
  evidenceItem: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 8,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  evidenceItemTitle: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  evidenceItemMeta: {
    fontSize: 10,
    color: THEME.colors.text.muted,
    marginTop: 2,
  },
  evidenceOpenText: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.colors.primary.main,
  },
  evidenceAddButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 40,
    marginTop: 8,
    backgroundColor: THEME.colors.primary.bg,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    borderRadius: 9,
    gap: 6,
  },
  evidenceAddText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  evidenceHint: {
    fontSize: 10,
    lineHeight: 15,
    color: THEME.colors.text.muted,
  },
  resultSummaryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  resultCodeLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.colors.text.muted,
    letterSpacing: 0.5,
  },
  resultCodeValue: {
    fontSize: THEME.typography.fontSizes.lg,
    fontWeight: '900',
    color: THEME.colors.primary.main,
    marginTop: 2,
  },
  copyReceiptCodeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  copyReceiptCodeText: {
    color: THEME.colors.primary.main,
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 5,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '800',
  },
  revisionNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  revisionNoticeText: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    marginLeft: 6,
  },
  linesCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  linesSectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.colors.text.secondary,
    letterSpacing: 0.5,
    marginBottom: 12,
  },
  lineRow: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
  },
  lineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  lineItemName: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginLeft: 6,
  },
  lineStatsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginLeft: 22,
  },
  lineStatItem: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  lineStatLabel: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    marginRight: 4,
  },
  lineStatVal: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  conditionNoteBox: {
    backgroundColor: '#FEF2F2',
    padding: 6,
    borderRadius: 6,
    marginTop: 6,
    marginLeft: 22,
  },
  conditionNoteText: {
    fontSize: 11,
    color: THEME.colors.emergency.dark,
    fontWeight: '600',
  },
  recheckBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.primary.bg,
    height: 42,
    borderRadius: 10,
    marginTop: 12,
  },
  recheckBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primary.main,
    marginLeft: 6,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  declareFullModalRoot: {
    flex: 1,
    backgroundColor: THEME.colors.surface.background,
  },
  declareFullModalHeader: {
    backgroundColor: THEME.colors.surface.card,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
  },
  declareFullModalTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  declareFullModalSub: {
    fontSize: 12.5,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  declareFullModalScroll: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  modalContent: {
    backgroundColor: THEME.colors.surface.card,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '85%',
  },
  inputModalSheet: {
    flexGrow: 0,
    maxHeight: '90%',
    backgroundColor: THEME.colors.surface.card,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
  },
  inputModalSheetContent: {
    padding: 20,
    paddingBottom: 28,
  },
  modalTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  modalSubtitle: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    marginTop: 4,
    marginBottom: 12,
  },
  inputGroup: {
    marginBottom: 10,
  },
  inputLabel: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '600',
    color: THEME.colors.text.primary,
    marginBottom: 4,
  },
  textInput: {
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
  },
  modalItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
  },
  modalItemName: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    color: THEME.colors.text.primary,
    fontWeight: '700',
  },
  modalItemRemaining: {
    fontSize: 11,
    color: THEME.colors.emergency.main,
    marginTop: 2,
    fontWeight: '600',
  },
  modalItemInput: {
    width: 90,
    height: 38,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 8,
    textAlign: 'center',
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    backgroundColor: THEME.colors.surface.background,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 20,
  },
  modalCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginRight: 10,
  },
  modalCancelText: {
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.secondary,
    fontWeight: '600',
  },
  modalSubmitBtn: {
    backgroundColor: THEME.colors.primary.main,
    paddingHorizontal: 20,
    paddingVertical: 11,
    minHeight: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSubmitText: {
    color: '#FFFFFF',
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
    textAlign: 'center',
  },
  publicNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    padding: 12,
    marginBottom: 12,
  },
  publicNameTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  publicNameDesc: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    marginTop: 2,
    lineHeight: 16,
  },
  reportTabRow: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 10,
    padding: 4,
    marginBottom: 10,
    gap: 6,
  },
  reportTabBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  reportTabBtnActive: {
    backgroundColor: THEME.colors.surface.card,
    ...THEME.shadows.sm,
  },
  reportTabText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
  },
  reportTabTextActive: {
    color: THEME.colors.primary.main,
    fontWeight: '800',
  },
  contributionDateText: {
    fontSize: 11,
    color: THEME.colors.text.muted,
    marginTop: 2,
    marginBottom: 6,
  },
  contributionItemsList: {
    gap: 3,
  },
  contributionItemLine: {
    fontSize: 12,
    color: THEME.colors.text.primary,
    fontWeight: '600',
  },
  disputeSectionCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 16,
    marginTop: 14,
    borderWidth: 1,
    borderColor: '#FED7AA',
    ...THEME.shadows.sm,
  },
  disputeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  disputeSectionTitle: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '800',
    color: THEME.colors.warning.main,
    marginLeft: 6,
    letterSpacing: 0.5,
  },
  disputeItem: {
    backgroundColor: '#FFFBEB',
    padding: 10,
    borderRadius: 8,
    marginBottom: 8,
  },
  disputeStatusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  disputeDate: {
    fontSize: 10,
    color: THEME.colors.text.secondary,
  },
  disputeStatusBadge: {
    fontSize: 11,
    fontWeight: '800',
  },
  disputeReasonText: {
    fontSize: 12,
    color: THEME.colors.text.primary,
    lineHeight: 18,
  },
  disputeResolutionText: {
    fontSize: 11,
    color: THEME.colors.success.main,
    fontWeight: '600',
    marginTop: 4,
  },
  actionButtonsCol: {
    marginTop: 12,
    gap: 8,
  },
  claimBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.primary.main,
    height: 44,
    borderRadius: 10,
    ...THEME.shadows.sm,
  },
  claimBtnText: {
    color: '#FFFFFF',
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '800',
    marginLeft: 8,
  },
  disputeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FED7AA',
    height: 42,
    borderRadius: 10,
  },
  disputeBtnText: {
    color: THEME.colors.warning.main,
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '800',
    marginLeft: 8,
  },
  donationPhotoSection: {
    marginTop: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  photoBtnRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 6,
  },
  photoActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    paddingVertical: 10,
    borderRadius: 8,
  },
  photoActionBtnText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primary.main,
    marginLeft: 6,
  },
  photoPreviewWrapper: {
    position: 'relative',
    alignSelf: 'flex-start',
    marginTop: 6,
  },
  videoPreview: {
    width: 150,
    minHeight: 80,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    backgroundColor: THEME.colors.primary.bg,
  },
  videoPreviewText: {
    fontSize: 10,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
    textAlign: 'center',
    marginTop: 4,
  },
  photoPreview: {
    width: 80,
    height: 80,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  removePhotoBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    backgroundColor: THEME.colors.emergency.main,
    width: 20,
    height: 20,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disputeInput: {
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    padding: 12,
    minHeight: 90,
    textAlignVertical: 'top',
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
  },
  reviseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    paddingVertical: 12,
    marginBottom: 8,
  },
  reviseBtnText: {
    color: THEME.colors.primary.main,
    fontWeight: '700',
    fontSize: 12,
    marginLeft: 6,
  },
  reportModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 6,
  },
  closeIconBtn: {
    padding: 4,
  },
  reportItemCard: {
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 10,
    padding: 10,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  reportItemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  reportItemName: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginLeft: 6,
  },
  reportStatsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  reportStatBox: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    padding: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  reportStatLabel: {
    fontSize: 10,
    color: THEME.colors.text.muted,
    marginBottom: 2,
  },
  reportStatValue: {
    fontSize: 11,
    fontWeight: '800',
  },
  reportGeneratedAt: {
    fontSize: 10,
    color: THEME.colors.text.muted,
    textAlign: 'center',
    marginTop: 4,
  },
  imageViewerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  closeImageBtn: {
    position: 'absolute',
    top: 50,
    right: 20,
    zIndex: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    borderRadius: 20,
    padding: 8,
  },
  fullPreviewImage: {
    width: '100%',
    height: '80%',
  },
});
