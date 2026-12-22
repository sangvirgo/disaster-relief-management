import { SosEvidenceGallery } from '../../../components/common/SosEvidenceGallery';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  AppState,
  Modal,
  Image,
  Platform,
  RefreshControl,
  ScrollView,
  Linking,
  Switch,
} from 'react-native';
import { Alert } from '../../../components/common/AppAlert';
import { useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { consumeTrackingCodeForNavigation } from '../../../navigation/trackingCodeHandoff';
import * as Clipboard from 'expo-clipboard';
import * as ImagePicker from 'expo-image-picker';
import { MediaPickerButton } from '../../../components/common/MediaPickerButton';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { FormFieldError } from '../../../components/common/FormFieldError';
import { StatusBadge } from '../../../components/common/StatusBadge';
import { TimelineStep } from '../../../components/common/TimelineStep';
import { LocationPickerModal } from '../../../components/common/LocationPickerModal';
import { ResponseApi } from '../../../api/responseApi';
import { generateUUID, PendingSupplementCommand, StorageService } from '../../../utils/secureStore';
import { getApiErrorMessage, getApiFieldErrors, isApiErrorCode } from '../../../api/client';
import { useAuthStore } from '../../../store/authStore';
import { type ScrollViewRef, useKeyboardAutoScroll } from '../../../hooks/useKeyboardHeight';
import {
  GeoLocation,
  RequestReportUpdatePayload,
  RequestSupplementPayload,
  RequestTrackingDetail,
  ReporterOutcome,
  RequestEvidenceReference,
} from '../../../types/api';
import { REQUEST_STATUS_LABELS, TIMELINE_EVENT_LABELS } from '../../../constants/labels';
import { THEME } from '../../../constants/theme';
import {
  getTrackingCodeError,
  isValidTrackingCode,
  TRACKING_CODE_MAX_LENGTH,
} from '../../../utils/formValidation';
import { getEvidenceSizeLimitBytes, getSupportedEvidenceMimeType, MAX_SOS_EVIDENCE_BYTES, MAX_SOS_EVIDENCE_FILES as MAX_EVIDENCE_FILES_PER_REQUEST } from '../../../utils/evidence';
import { reverseGeocodeCoordinates } from '../../../utils/locationGeocoding';
import { trackingOutcomeMessage } from '../trackingOutcomeMessage';
import { reportActions } from '../reportActions';
import { watchTracking } from '../watchTracking';
import { createEvidenceLinks } from '../../../utils/evidenceLinks';
import { mergeTimeline } from '../mergeTimeline';
import { useSosEvidenceUploads } from '../../citizen/sosEvidenceUploads';
import { ListNav, LIST_PAGE_SIZE as MOBILE_PAGE_SIZE, useCursorNav } from '../../../components/common/ListNav';
import {
  RefreshCw,
  Copy,
  PlusCircle,
  ChevronDown,
  ChevronUp,
  Undo2,
  AlertCircle,
  ShieldCheck,
  ImageIcon,
  Video,
  X,
  MapPin,
  Users,
  AlertTriangle,
} from 'lucide-react-native';

type OptionalBooleanChoice = 'UNCHANGED' | 'YES' | 'NO';

const REPORTER_UPDATE_FIELD_ALIASES: Record<string, string> = {
  description: 'supplementError',
  household_reference_note: 'supplementError',
  people_affected: 'supplementError',
  children_count: 'supplementError',
  elderly_count: 'supplementError',
  'location.coordinates': 'supplementError',
  'location.accuracy_m': 'supplementError',
  location: 'supplementError',
  reporter_declared_danger: 'supplementError',
  needs_rescue: 'supplementError',
  needs_relief_supplies: 'supplementError',
  relief_items_text: 'supplementError',
  body: 'supplementError',
};

function optionalCountError(value: string, label: string, allowZero: boolean): string | undefined {
  const text = value.trim();
  if (!text) return undefined;
  const amount = Number(text);
  if (!/^\d+$/.test(text) || !Number.isInteger(amount) || amount < (allowZero ? 0 : 1) || amount > 10000) {
    return `${label} phải là số nguyên từ ${allowZero ? '0' : '1'} đến 10.000.`;
  }
  return undefined;
}

function optionalCountChanged(value: string, current: number | null | undefined): boolean {
  const text = value.trim();
  if (!text) return current != null;
  return current == null || Number(text) !== current;
}

function sameGeoLocation(left: GeoLocation | null | undefined, right: GeoLocation | null | undefined): boolean {
  if (!left || !right) return left === right;
  return left.source === right.source &&
    left.coordinates[0] === right.coordinates[0] &&
    left.coordinates[1] === right.coordinates[1] &&
    left.accuracy_m === right.accuracy_m;
}

function booleanForChoice(choice: OptionalBooleanChoice): boolean | undefined {
  if (choice === 'YES') return true;
  if (choice === 'NO') return false;
  return undefined;
}

export const SOSTrackingScreen: React.FC = () => {
  const insets = useSafeAreaInsets();
  const supplementScrollRef = useRef<ScrollViewRef>(null);
  const supplementScrollOffsetRef = useRef(0);
  useKeyboardAutoScroll(supplementScrollRef, supplementScrollOffsetRef, 36);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);

  const [trackingCode, setTrackingCode] = useState<string>('');
  const [data, setData] = useState<RequestTrackingDetail | null>(null);
  const relatedRequests = [...(data?.split_from ? [data.split_from] : []), ...(data?.split_requests ?? [])];
  const relatedNav = useCursorNav(relatedRequests.length);
  const [outcomeExpanded, setOutcomeExpanded] = useState(false);
  const [outcomeBusy, setOutcomeBusy] = useState(false);
  const [outcomeError, setOutcomeError] = useState<string | null>(null);
  const [sentOutcome, setSentOutcome] = useState<ReporterOutcome | null>(null);
  const outcomeKeys = useRef(new Map<string, string>());
  const outcomeInProgress = useRef(false);
  const lookup = useRef({ code: '', generation: 0 });
  const foregroundLookup = useRef<number | null>(null);
  const latestTimeline = useRef('');
  const loadedTimeline = useRef<{ items: RequestTrackingDetail['timeline']; cursor?: string; more: boolean }>({ items: [], more: false });
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [trackingCodeError, setTrackingCodeError] = useState<string | undefined>();
  const [eventsCursor, setEventsCursor] = useState<string | undefined>();
  const [eventsMore, setEventsMore] = useState(false);
  const [eventsPage, setEventsPage] = useState(0);
  const [loadingOlderEvents, setLoadingOlderEvents] = useState(false);
  const [olderEventsError, setOlderEventsError] = useState<string | null>(null);

  // State cho Modal bổ sung thông tin
  const [showSupplementModal, setShowSupplementModal] = useState<boolean>(false);
  const [supplementNote, setSupplementNote] = useState<string>('');
  const [supplementError, setSupplementError] = useState<string | undefined>();
  const [householdReferenceNote, setHouseholdReferenceNote] = useState('');
  const [supplementPeopleAffected, setSupplementPeopleAffected] = useState('');
  const [supplementChildrenCount, setSupplementChildrenCount] = useState('');
  const [supplementElderlyCount, setSupplementElderlyCount] = useState('');
  const [supplementLocation, setSupplementLocation] = useState<GeoLocation | null>(null);
  const [supplementAddress, setSupplementAddress] = useState<{ coordinates: GeoLocation['coordinates']; text: string | null } | null>(null);
  const supplementLocationAddress = supplementAddress?.coordinates === supplementLocation?.coordinates
    ? supplementAddress?.text
    : null;
  const [dangerChoice, setDangerChoice] = useState<OptionalBooleanChoice>('UNCHANGED');
  const [addNeed, setAddNeed] = useState(false);
  const [reliefItemsText, setReliefItemsText] = useState('');
  const [pendingSupplementCommand, setPendingSupplementCommand] = useState<PendingSupplementCommand | null>(null);
  const [showSupplementLocationPicker, setShowSupplementLocationPicker] = useState(false);
  const [selectedImages, setSelectedImages] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [isSubmittingSupplement, setIsSubmittingSupplement] = useState<boolean>(false);
  const [uploadedEvidence, setUploadedEvidence] = useState<RequestEvidenceReference[]>([]);
  const missionEvidence = data?.mission_evidence ?? [];
  const [evidenceTab, setEvidenceTab] = useState<'reporter' | 'team' | null>(null);
  const initialEvidenceUpload = useSosEvidenceUploads((uploads) => data ? uploads[data.id] : undefined);
  const hasUploadNotice = Boolean(initialEvidenceUpload?.pending || initialEvidenceUpload?.failed);
  const activeEvidenceTab = evidenceTab ?? (uploadedEvidence.length || hasUploadNotice ? 'reporter' : 'team');
  const trackingEvidence = [...missionEvidence, ...uploadedEvidence];
  const evidenceCount = uploadedEvidence.length + selectedImages.length;
  const [evidenceThumbUrls, setEvidenceThumbUrls] = useState<Record<string, string>>({});
  const [openingEvidenceId, setOpeningEvidenceId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{ id: string; url: string } | null>(null);
  const [previewLoaded, setPreviewLoaded] = useState(false);
  const evidenceIdempotencyKeys = useRef(new Map<string, string>());
  const actions = data && reportActions(data);
  const isReportEditable = Boolean(actions?.canUpdate || pendingSupplementCommand?.kind === 'REPORT_UPDATE');
  const currentDescription = data?.current_description?.trim() ?? '';
  const descriptionChanged = Boolean(supplementNote.trim() && supplementNote.trim() !== currentDescription);
  const referenceNote = householdReferenceNote.trim().normalize('NFC');
  const referenceNoteChanged = Boolean(referenceNote && referenceNote !== (data?.current_household_reference_note?.trim() ?? ''));
  const peopleAffected = supplementPeopleAffected.trim() ? Number(supplementPeopleAffected) : undefined;
  const childrenCount = supplementChildrenCount.trim() ? Number(supplementChildrenCount) : undefined;
  const elderlyCount = supplementElderlyCount.trim() ? Number(supplementElderlyCount) : undefined;
  const peopleChanged = Boolean(data && optionalCountChanged(supplementPeopleAffected, data.current_people_affected));
  const childrenChanged = Boolean(data && optionalCountChanged(supplementChildrenCount, data.current_children_count));
  const elderlyChanged = Boolean(data && optionalCountChanged(supplementElderlyCount, data.current_elderly_count));
  const dangerValue = booleanForChoice(dangerChoice);
  const dangerChanged = dangerValue !== undefined &&
    (data?.current_reporter_declared_danger === undefined || dangerValue !== data.current_reporter_declared_danger);
  const addedNeed = addNeed ? actions?.addableNeed : null;
  const canDescribeRelief = Boolean(actions?.canUpdate && !data?.branch_progress &&
    (data?.current_needs_relief_supplies || addedNeed === 'RELIEF'));
  const goods = canDescribeRelief ? reliefItemsText.trim().normalize('NFC') : '';
  const locationChanged = Boolean(supplementLocation && !sameGeoLocation(supplementLocation, data?.current_location));
  const hasStructuredUpdate = Boolean(
    pendingSupplementCommand || referenceNoteChanged || peopleChanged || locationChanged || dangerChanged ||
    childrenChanged || elderlyChanged || addedNeed || goods
  );
  const supplementSubmitDisabled = isSubmittingSupplement ||
    (!descriptionChanged && !hasStructuredUpdate && selectedImages.length === 0);

  const addSelectedEvidence = (assets: ImagePicker.ImagePickerAsset[]) => {
    const existingUris = new Set(selectedImages.map((asset) => asset.uri));
    const availableSlots = Math.max(0, MAX_EVIDENCE_FILES_PER_REQUEST - evidenceCount);
    const acceptedAssets: ImagePicker.ImagePickerAsset[] = [];
    let unsupportedCount = 0;
    let oversizedCount = 0;
    let limitExceeded = false;
    let byteLimitExceeded = false;
    let totalBytes = uploadedEvidence.reduce((sum, item) => sum + item.size_bytes, 0) +
      selectedImages.reduce((sum, asset) => sum + (asset.fileSize ?? 0), 0);

    for (const asset of assets) {
      if (existingUris.has(asset.uri) || acceptedAssets.some((item) => item.uri === asset.uri)) continue;
      const mimeType = getSupportedEvidenceMimeType(asset);
      if (!mimeType) {
        unsupportedCount += 1;
        continue;
      }
      if (asset.fileSize !== undefined && asset.fileSize > getEvidenceSizeLimitBytes(mimeType)) {
        oversizedCount += 1;
        continue;
      }
      if (acceptedAssets.length >= availableSlots) {
        limitExceeded = true;
        continue;
      }
      const bytes = asset.fileSize ?? 0;
      if (totalBytes + bytes > MAX_SOS_EVIDENCE_BYTES) {
        byteLimitExceeded = true;
        continue;
      }
      totalBytes += bytes;
      acceptedAssets.push(asset);
    }

    if (acceptedAssets.length > 0) {
      setSelectedImages((current) => {
        const currentUris = new Set(current.map((asset) => asset.uri));
        const newAssets = acceptedAssets.filter((asset) => !currentUris.has(asset.uri));
        return [...current, ...newAssets].slice(0, Math.max(0, MAX_EVIDENCE_FILES_PER_REQUEST - uploadedEvidence.length));
      });
      if (!supplementNote.trim()) setSupplementError(undefined);
    }

    const warnings: string[] = [];
    if (unsupportedCount > 0) warnings.push(`${unsupportedCount} tệp không đúng định dạng JPEG, PNG hoặc MP4.`);
    if (oversizedCount > 0) warnings.push(`${oversizedCount} tệp vượt giới hạn dung lượng.`);
    if (limitExceeded) warnings.push(`Người báo được gửi tối đa ${MAX_EVIDENCE_FILES_PER_REQUEST} tệp cho mỗi SOS.`);
    if (byteLimitExceeded) warnings.push('Tổng dung lượng tệp do người báo gửi cho mỗi SOS không được vượt quá 100 MB.');
    if (warnings.length > 0) {
      Alert.alert('Một số tệp chưa được thêm', warnings.join('\n'));
    }
  };

  const pickImage = async () => {
    const availableSlots = Math.max(0, MAX_EVIDENCE_FILES_PER_REQUEST - evidenceCount);
    if (availableSlots <= 0) {
      Alert.alert('Đã đủ số tệp', `Người báo được gửi tối đa ${MAX_EVIDENCE_FILES_PER_REQUEST} tệp cho mỗi SOS.`);
      return;
    }
    try {
      if (Platform.OS === 'ios') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Cần quyền thư viện', 'Hãy cho phép truy cập thư viện để chọn ảnh hoặc video.');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: availableSlots,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        quality: 0.8,
      });
      if (!result.canceled && result.assets.length > 0) {
        addSelectedEvidence(result.assets);
      }
    } catch {
      Alert.alert('Thông báo', 'Không thể mở thư viện ảnh và video.');
    }
  };

  const handleCapturedPhoto = (asset: ImagePicker.ImagePickerAsset) => {
    addSelectedEvidence([asset]);
  };

  const fetchTrackingData = useCallback(async (codeInput: string, isWatching?: () => boolean) => {
    const normalizedCode = codeInput.trim().toUpperCase();
    const background = Boolean(isWatching);
    if (background && (lookup.current.code !== normalizedCode || foregroundLookup.current !== null)) return;
    const generation = lookup.current.generation + (background ? 0 : 1);
    const changingRequest = lookup.current.code !== normalizedCode;
    if (!background) lookup.current = { code: normalizedCode, generation };
    const isCurrentLookup = () => lookup.current.generation === generation && (!isWatching || isWatching());
    if (!background) {
      setLoadingOlderEvents(false);
      setOlderEventsError(null);
    }
    if (changingRequest) {
      setTrackingCode(normalizedCode);
      setTrackingCodeError(undefined);
      setSelectedImages([]);
      setPreviewImage(null);
      setPendingSupplementCommand(null);
      setShowSupplementModal(false);
      setShowSupplementLocationPicker(false);
      foregroundLookup.current = null;
      latestTimeline.current = '';
      loadedTimeline.current = { items: [], more: false };
      setData(null);
      setUploadedEvidence([]);
      setEvidenceTab(null);
      setEventsCursor(undefined);
      setEventsMore(false);
      setEventsPage(0);
      setOutcomeError(null);
      setSentOutcome(null);
      setOutcomeExpanded(false);
      setEvidenceThumbUrls({});
    }
    if (!normalizedCode) {
      setLoading(false);
      setData(null);
      setErrorMsg('Vui lòng nhập mã SOS.');
      return;
    }
    if (!isValidTrackingCode(normalizedCode)) {
      setLoading(false);
      setData(null);
      setErrorMsg('Mã tra cứu phải gồm từ 10 đến 16 ký tự hợp lệ.');
      return;
    }
    if (!background) {
      foregroundLookup.current = generation;
      setLoading(true);
      setErrorMsg(null);
    }
    try {
      const result = await ResponseApi.trackRequest(normalizedCode);
      if (!isCurrentLookup()) return;
      const timelineSignature = JSON.stringify(result.timeline);
      const replaceTimeline = !background || timelineSignature !== latestTimeline.current;
      const page = { items: result.timeline, cursor: result.cursor, more: result.more };
      const evidence = result.evidence ?? await StorageService.getRequestEvidence(result.id).catch(() => []);
      if (!isCurrentLookup()) return;
      if (!background) {
        setTrackingCode(result.tracking_code);
        setTrackingCodeError(undefined);
        void StorageService.deleteLegacyGuestTrackingSecret(result.tracking_code).catch(() => undefined);
      }
      if (replaceTimeline) {
        latestTimeline.current = timelineSignature;
        setLoadingOlderEvents(false);
        setOlderEventsError(null);
        const current = loadedTimeline.current;
        const merged = mergeTimeline(page.items, current.items);
        if (!merged.overlaps) setEventsPage(0);
        loadedTimeline.current = {
          items: merged.overlaps ? merged.items : page.items,
          ...(merged.overlaps && current.items.length ? { cursor: current.cursor, more: current.more } : { cursor: page.cursor, more: Boolean(page.more) }),
        };
        setEventsCursor(loadedTimeline.current.cursor);
        setEventsMore(loadedTimeline.current.more);
      }
      setData({ ...result, timeline: loadedTimeline.current.items });
      if (result.reporter_outcome || !result.can_report_outcome) setSentOutcome(null);
      setUploadedEvidence(evidence);
      setErrorMsg(null);
    } catch (err) {
      if (!isCurrentLookup()) return;
      const lostAccess = isApiErrorCode(err, 'NOT_FOUND', 'TRACKING_SECRET_INVALID', 'FORBIDDEN');
      if (lostAccess) setData(null);
      if (!background || lostAccess) {
        setErrorMsg(getApiErrorMessage(err, 'Không thể tải thông tin. Vui lòng kiểm tra lại mã tra cứu.'));
      }
    } finally {
      if (foregroundLookup.current === generation) {
        foregroundLookup.current = null;
        setLoading(false);
      }
    }
  }, [setPreviewImage, setSelectedImages, setPendingSupplementCommand, setShowSupplementModal, setShowSupplementLocationPicker]);

  const watchedCode = data?.tracking_code;
  const uploadedInitialFiles = initialEvidenceUpload?.uploaded ?? 0;
  const knownFileCount = uploadedEvidence.length;
  useFocusEffect(useCallback(() => {
    if (!watchedCode || showSupplementModal || uploadedInitialFiles <= knownFileCount) return;
    let watching = true;
    void fetchTrackingData(watchedCode, () => watching);
    return () => { watching = false; };
  }, [watchedCode, showSupplementModal, uploadedInitialFiles, knownFileCount, fetchTrackingData]));

  const evidenceLinks = useMemo(() => createEvidenceLinks(
    (id) => ResponseApi.getEvidenceDownloadUrl(id, watchedCode),
  ), [watchedCode]);
  useFocusEffect(useCallback(() => {
    if (!watchedCode || showSupplementModal) return;
    let stop: (() => void) | undefined;
    const updateSubscription = (state: typeof AppState.currentState) => {
      if (state === 'active' && !stop) {
        let watching = true;
        const unsubscribe = watchTracking(watchedCode, () => fetchTrackingData(watchedCode, () => watching));
        stop = () => { watching = false; unsubscribe(); };
      } else if (state !== 'active') {
        stop?.();
        stop = undefined;
      }
    };
    updateSubscription(AppState.currentState);
    const subscription = AppState.addEventListener('change', updateSubscription);
    return () => {
      subscription.remove();
      stop?.();
    };
  }, [watchedCode, showSupplementModal, fetchTrackingData]));

  const openUploadedEvidence = async (evidence: RequestEvidenceReference) => {
    if (!data?.id || openingEvidenceId) return;

    setOpeningEvidenceId(evidence.id);
    try {
      const download = await evidenceLinks.get(evidence.id);
      if (lookup.current.code !== data.tracking_code) return;
      if (evidence.detected_mime === 'video/mp4') {
        await Linking.openURL(download.url);
      } else {
        setPreviewLoaded(false);
        setPreviewImage({ id: evidence.id, url: download.url });
      }
    } catch (error) {
      if (lookup.current.code !== data.tracking_code) return;
      evidenceLinks.discard(evidence.id);
      Alert.alert('Không thể mở tệp', getApiErrorMessage(error, 'Vui lòng thử lại sau.'));
    } finally {
      setOpeningEvidenceId(null);
    }
  };

  const handlePreviewError = () => {
    if (previewImage) evidenceLinks.discard(previewImage.id);
    setPreviewImage(null);
    Alert.alert('Không tải được ảnh', 'Vui lòng kiểm tra kết nối rồi chạm lại vào ảnh để mở.');
  };

  const loadOlderEvents = async () => {
    if (!data?.id || !eventsMore || !eventsCursor || loadingOlderEvents) return;
    const generation = lookup.current.generation;
    const timelineSignature = latestTimeline.current;
    const isCurrentPage = () => lookup.current.generation === generation && latestTimeline.current === timelineSignature;
    setLoadingOlderEvents(true);
    setOlderEventsError(null);
    try {
      const page = await ResponseApi.getRequestEvents(data.id, data.tracking_code, eventsCursor, MOBILE_PAGE_SIZE);
      if (!isCurrentPage()) return;
      // The server cursor includes the event ID, which is omitted from public rows.
      // Separate events with identical timestamps and labels must survive a page boundary.
      const items = [...loadedTimeline.current.items, ...page.items];
      loadedTimeline.current = { items, cursor: page.cursor, more: page.more };
      setData((current) => current?.id === data.id
        ? { ...current, timeline: items }
        : current);
      if (items.length > (eventsPage + 1) * MOBILE_PAGE_SIZE) setEventsPage(eventsPage + 1);
      setEventsCursor(page.cursor);
      setEventsMore(page.more);
    } catch (error) {
      if (isCurrentPage()) {
        setOlderEventsError(getApiErrorMessage(error, 'Không thể tải các cập nhật trước đó. Vui lòng thử lại.'));
      }
    } finally {
      if (isCurrentPage()) setLoadingOlderEvents(false);
    }
  };

  const eventsEnd = (eventsPage + 1) * MOBILE_PAGE_SIZE;
  const cachedEvents = data?.timeline ?? [];
  const visibleEvents = cachedEvents.slice(eventsEnd - MOBILE_PAGE_SIZE, eventsEnd);
  const eventsNav = useCursorNav(cachedEvents.length, {
    page: eventsPage,
    hasMore: cachedEvents.length > eventsEnd || Boolean(eventsMore && eventsCursor),
    onPrev: () => {
      if (loadingOlderEvents) return;
      setOlderEventsError(null);
      setEventsPage(Math.max(0, eventsPage - 1));
    },
    onNext: () => {
      if (loadingOlderEvents) return;
      if (eventsMore && eventsCursor && cachedEvents.length < eventsEnd + MOBILE_PAGE_SIZE) {
        void loadOlderEvents();
      } else if (cachedEvents.length > eventsEnd) setEventsPage(eventsPage + 1);
    },
  });

  useEffect(() => {
    if (!showSupplementModal || !supplementLocation?.coordinates) return;
    const coordinates = supplementLocation.coordinates;
    const [lng, lat] = coordinates;
    let live = true;
    void reverseGeocodeCoordinates(lng, lat)
      .then((address) => {
        if (live) setSupplementAddress({ coordinates, text: address });
      })
      .catch(() => {
        if (live) setSupplementAddress({ coordinates, text: null });
      });
    return () => {
      live = false;
    };
  }, [showSupplementModal, supplementLocation]);

  useFocusEffect(useCallback(() => {
    const handedOffCode = consumeTrackingCodeForNavigation();
    if (handedOffCode) void fetchTrackingData(handedOffCode);
  }, [fetchTrackingData]));

  const clearSupplementFields = () => {
    setSupplementNote('');
    setHouseholdReferenceNote('');
    setSupplementPeopleAffected('');
    setSupplementChildrenCount('');
    setSupplementElderlyCount('');
    setSupplementLocation(null);
    setDangerChoice('UNCHANGED');
    setAddNeed(false);
    setReliefItemsText('');
  };

  const openSupplementModal = async () => {
    if (!data) return;
    setSupplementError(undefined);
    try {
      const pending = await StorageService.getPendingSupplement(data.id);
      if (lookup.current.code !== data.tracking_code) return;
      if (pending) {
        const payload = pending.payload;
        setPendingSupplementCommand({
          ...pending,
          kind: pending.kind || reportActions(data).kind,
        });
        setSupplementNote(payload.description ?? data.current_description ?? '');
        setHouseholdReferenceNote(payload.household_reference_note ?? data.current_household_reference_note ?? '');
        const pendingPeople = payload.people_affected !== undefined ? payload.people_affected : data.current_people_affected;
        const pendingChildren = payload.children_count !== undefined ? payload.children_count : data.current_children_count;
        const pendingElderly = payload.elderly_count !== undefined ? payload.elderly_count : data.current_elderly_count;
        setSupplementPeopleAffected(pendingPeople == null ? '' : String(pendingPeople));
        setSupplementChildrenCount(pendingChildren == null ? '' : String(pendingChildren));
        setSupplementElderlyCount(pendingElderly == null ? '' : String(pendingElderly));
        setSupplementLocation(payload.location ?? data.current_location ?? null);
        const pendingDanger = payload.reporter_declared_danger ?? data.current_reporter_declared_danger;
        setDangerChoice(pendingDanger === undefined ? 'UNCHANGED' : pendingDanger ? 'YES' : 'NO');
        const { addableNeed } = reportActions(data);
        setAddNeed(addableNeed === 'RESCUE' ? payload.needs_rescue === true
          : addableNeed === 'RELIEF' && payload.needs_relief_supplies === true);
        setReliefItemsText(payload.relief_items_text ?? '');
      } else {
        setPendingSupplementCommand(null);
        setSupplementNote(data.current_description ?? '');
        setHouseholdReferenceNote(data.current_household_reference_note ?? '');
        setSupplementPeopleAffected(data.current_people_affected == null ? '' : String(data.current_people_affected));
        setSupplementChildrenCount(data.current_children_count == null ? '' : String(data.current_children_count));
        setSupplementElderlyCount(data.current_elderly_count == null ? '' : String(data.current_elderly_count));
        setSupplementLocation(data.current_location ?? null);
        setDangerChoice(data.current_reporter_declared_danger === undefined
          ? 'UNCHANGED'
          : data.current_reporter_declared_danger ? 'YES' : 'NO');
        setAddNeed(false);
        setReliefItemsText('');
      }
      setShowSupplementModal(true);
      // Render each thumbnail as soon as its link is ready.
      for (const item of uploadedEvidence) {
        if (item.detected_mime === 'video/mp4') continue;
        void evidenceLinks.get(item.id).then(({ url }) => {
          if (lookup.current.code === data.tracking_code) {
            setEvidenceThumbUrls((current) => ({ ...current, [item.id]: url }));
          }
        }).catch(() => { /* The tile remains tappable for a retry. */ });
      }
    } catch {
      Alert.alert('Không thể tiếp tục', 'Không truy cập được ghi chú đang chờ gửi. Vui lòng thử lại.');
    }
  };

  const handleSupplementSubmit = async () => {
    const note = supplementNote.trim().normalize('NFC');
    if (!pendingSupplementCommand && note.length > 2000) {
      setSupplementError('Ghi chú không được vượt quá 2.000 ký tự.');
      return;
    }
    if (!data) return;

    const kind = pendingSupplementCommand?.kind || reportActions(data).kind;
    const peopleError = optionalCountError(supplementPeopleAffected, 'Số người bị ảnh hưởng', false);
    const childrenError = optionalCountError(supplementChildrenCount, 'Số trẻ em', true);
    const elderlyError = optionalCountError(supplementElderlyCount, 'Số người cao tuổi', true);
    if (!pendingSupplementCommand && referenceNote.length > 500) {
      setSupplementError('Ghi chú nhận diện hộ gia đình không được vượt quá 500 ký tự.');
      return;
    }
    if (!pendingSupplementCommand && (peopleError || childrenError || elderlyError)) {
      setSupplementError(peopleError || childrenError || elderlyError);
      return;
    }
    const total = peopleAffected ?? null;
    const vulnerableTotal = (supplementChildrenCount.trim() ? Number(supplementChildrenCount) : 0) +
      (supplementElderlyCount.trim() ? Number(supplementElderlyCount) : 0);
    if (!pendingSupplementCommand && total !== null && vulnerableTotal > total) {
      setSupplementError('Tổng số trẻ em và người cao tuổi không được lớn hơn tổng số người bị ảnh hưởng.');
      return;
    }
    if (!pendingSupplementCommand && goods.length > 500) {
      setSupplementError('Mô tả nhu yếu phẩm không được vượt quá 500 ký tự.');
      return;
    }

    if (!descriptionChanged && !hasStructuredUpdate && selectedImages.length === 0) {
      setSupplementError('Nhập thông tin cần cập nhật hoặc đính kèm ảnh/video hiện trường.');
      return;
    }
    setSupplementError(undefined);

    const images = selectedImages;
    let updateSent = false;
    let uploadedCount = 0;
    setIsSubmittingSupplement(true);
    try {
      if (pendingSupplementCommand || descriptionChanged || hasStructuredUpdate) {
        const commonFields = {
          expected_version: data.version,
          ...(descriptionChanged ? { description: note } : {}),
          ...(referenceNoteChanged ? { household_reference_note: referenceNote } : {}),
          ...(peopleChanged ? { people_affected: peopleAffected ?? null } : {}),
          ...(childrenChanged ? { children_count: childrenCount ?? null } : {}),
          ...(elderlyChanged ? { elderly_count: elderlyCount ?? null } : {}),
          ...(locationChanged && supplementLocation ? { location: supplementLocation } : {}),
          ...(dangerChanged && dangerValue !== undefined ? { reporter_declared_danger: dangerValue } : {}),
          ...(addedNeed === 'RESCUE' ? { needs_rescue: true } : {}),
          // The API requires a supported update field along with a goods description.
          ...(addedNeed === 'RELIEF' || goods ? { needs_relief_supplies: true } : {}),
          ...(goods ? { relief_items_text: goods } : {}),
        };
        const payload: RequestReportUpdatePayload | RequestSupplementPayload = pendingSupplementCommand?.payload || commonFields;
        const pending = await StorageService.getOrCreatePendingSupplement(data.id, kind, payload);
        setPendingSupplementCommand(pending);
        const pendingKind = pending.kind || kind;
        if (pendingKind === 'REPORT_UPDATE') {
          await ResponseApi.updateReport(
            data.id,
            pending.payload as RequestReportUpdatePayload,
            data.tracking_code,
            pending.idempotencyKey
          );
        } else {
          await ResponseApi.supplementRequest(
            data.id,
            pending.payload as RequestSupplementPayload,
            data.tracking_code,
            pending.idempotencyKey
          );
        }
        updateSent = true;
        clearSupplementFields();
        setPendingSupplementCommand(null);
        try {
          await StorageService.clearPendingSupplement(data.id);
        } catch {
          // Keep the successful screen flow usable if local cleanup temporarily fails.
        }
      }

      // Upload each media file separately so successful files do not need to be retried.
      for (const image of images) {
        const uri = image.uri;
        const fileName = image.fileName || uri.split('/').pop() || 'evidence.jpg';
        const type = getSupportedEvidenceMimeType(image);
        if (!type) {
          throw new Error('UNSUPPORTED_EVIDENCE_TYPE');
        }
        if (image.fileSize !== undefined && image.fileSize > getEvidenceSizeLimitBytes(type)) {
          throw new Error('EVIDENCE_FILE_TOO_LARGE');
        }
        const key = `${data.id}:${uri}`;
        let idempotencyKey = evidenceIdempotencyKeys.current.get(key);
        if (!idempotencyKey) {
          idempotencyKey = generateUUID();
          evidenceIdempotencyKeys.current.set(key, idempotencyKey);
        }

        try {
          const evidence = await ResponseApi.uploadEvidence(
            data.id,
            { uri, name: fileName, type },
            data.tracking_code,
            idempotencyKey
          );
          try {
            await StorageService.saveRequestEvidence(data.id, evidence);
          } catch {
            // The upload succeeded; keep the current screen usable if local caching fails.
          }
          setUploadedEvidence((current) => [
            evidence,
            ...current.filter((item) => item.id !== evidence.id),
          ].slice(0, MAX_EVIDENCE_FILES_PER_REQUEST));
        } catch (uploadError) {
          if (isApiErrorCode(uploadError, 'STORAGE_UNAVAILABLE')) {
            // The backend records this attachment as FAILED; retry it with a fresh key.
            evidenceIdempotencyKeys.current.delete(key);
          }
          throw uploadError;
        }

        evidenceIdempotencyKeys.current.delete(key);
        uploadedCount += 1;
        setSelectedImages((current) => current.filter((asset) => asset.uri !== uri));
      }

      await fetchTrackingData(data.tracking_code);
      setShowSupplementModal(false);
      const evidenceMessage = images.length > 0
        ? `Đã tải lên ${uploadedCount} tệp bằng chứng hiện trường.`
        : '';
      const successMessage = updateSent && evidenceMessage
        ? `Đã gửi thông tin cập nhật. ${evidenceMessage}`
        : updateSent
          ? 'Đã gửi thông tin cập nhật hiện trường.'
          : evidenceMessage;
      Alert.alert('Thành công', successMessage);
    } catch (err: any) {
      const serverFieldErrors = getApiFieldErrors(err, REPORTER_UPDATE_FIELD_ALIASES);
      const serverFieldMessage = serverFieldErrors.supplementError;
      if (serverFieldMessage) setSupplementError(serverFieldMessage);

      if (isApiErrorCode(err, 'VERSION_CONFLICT', 'VALIDATION_FAILED', 'STATE_TRANSITION_INVALID')) {
        try {
          await StorageService.clearPendingSupplement(data.id);
          setPendingSupplementCommand(null);
        } catch {
          // The state changes only after local cleanup succeeds.
        }
        if (isApiErrorCode(err, 'STATE_TRANSITION_INVALID')) setShowSupplementModal(false);
        if (isApiErrorCode(err, 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID')) await fetchTrackingData(data.tracking_code);
      }
      const localMessage = err instanceof Error && err.message === 'PENDING_SUPPLEMENT_MUST_BE_RESUMED'
        ? 'Có thông tin cập nhật trước đang chờ xác nhận. Hãy mở lại phần bổ sung và gửi nội dung đã lưu.'
        : err instanceof Error && err.message === 'UNSUPPORTED_EVIDENCE_TYPE'
            ? 'Định dạng tệp chưa được hỗ trợ. Vui lòng chọn ảnh JPEG, PNG hoặc video MP4.'
          : err instanceof Error && err.message === 'EVIDENCE_FILE_TOO_LARGE'
            ? 'Tệp vượt giới hạn tải lên: ảnh tối đa 10 MB, video MP4 tối đa 50 MB.'
            : isApiErrorCode(err, 'EVIDENCE_LIMIT_REACHED')
              ? 'Đã đạt giới hạn số tệp hoặc dung lượng tải lên. Vui lòng kiểm tra các tệp đã gửi.'
            : null;
      const failureMessage = localMessage || serverFieldMessage || getApiErrorMessage(err, 'Không thể gửi bổ sung thông tin.');
      if (updateSent || uploadedCount > 0) {
        await fetchTrackingData(data.tracking_code);
        const pendingCount = images.length - uploadedCount;
        const sentMessage = uploadedCount > 0
          ? `Đã tải lên ${uploadedCount}/${images.length} tệp. `
          : '';
        const pendingMessage = pendingCount > 0
          ? `${pendingCount} tệp chưa gửi vẫn được giữ để bạn thử lại.`
          : 'Các tệp đã tải lên thành công.';
        Alert.alert(
          updateSent ? 'Thông tin cập nhật đã được gửi' : 'Đã tải một phần bằng chứng',
          `${updateSent ? 'Thông tin cập nhật đã được gửi. ' : ''}${sentMessage}${pendingMessage} ${failureMessage}`
        );
      } else if (!serverFieldMessage) {
        const retainedMessage = images.length > 0 ? ' Tệp đã chọn vẫn được giữ để bạn thử lại.' : '';
        Alert.alert('Lỗi', `${failureMessage}${retainedMessage}`);
      }
    } finally {
      setIsSubmittingSupplement(false);
    }
  };

  const copyCodeToClipboard = async () => {
    const code = data?.tracking_code || trackingCode;
    if (!code) return;
    try {
      await Clipboard.setStringAsync(code);
      Alert.alert('Đã sao chép mã', 'Mã tra cứu đã được sao chép vào bộ nhớ tạm.');
    } catch {
      Alert.alert('Không thể sao chép', 'Vui lòng thử lại.');
    }
  };

  const recordedOutcome = data?.reporter_outcome
    ? data.reporter_outcome.event_type === 'REPORTER_SAFE' ? 'SAFE' : 'SENT_BY_MISTAKE'
    : sentOutcome;

  const reportOutcome = async (outcome: ReporterOutcome) => {
    if (!data?.can_report_outcome || recordedOutcome || outcomeInProgress.current) return;
    outcomeInProgress.current = true;
    setOutcomeBusy(true);
    setOutcomeError(null);
    const command = `${data.id}:${outcome}`;
    try {
      // Confirm before changing a live SOS and prevent a second action while the dialog is open.
      if (outcome === 'SAFE' && !(await new Promise<boolean>((resolve) => Alert.alert(
        'Xác nhận đã an toàn',
        reportActions(data).safeWarning,
        [{ text: 'Quay lại', style: 'cancel', onPress: () => resolve(false) }, { text: 'Tôi đã an toàn', onPress: () => resolve(true) }],
        { cancelable: true, onDismiss: () => resolve(false) },
      )))) return;
      if (lookup.current.code !== data.tracking_code) return;
      const key = outcomeKeys.current.get(command) ?? generateUUID();
      outcomeKeys.current.set(command, key);
      await ResponseApi.reportOutcome(data.id, data.tracking_code, outcome, key);
      outcomeKeys.current.delete(command);
      if (lookup.current.code !== data.tracking_code) return;
      setOutcomeExpanded(false);
      setSentOutcome(outcome);
      await fetchTrackingData(data.tracking_code);
    } catch (error) {
      if (lookup.current.code !== data.tracking_code) return;
      setOutcomeError(getApiErrorMessage(error, 'Chưa gửi được thông báo. Hãy thử lại.'));
      if (isApiErrorCode(error, 'REPORTER_OUTCOME_CONFLICT', 'STATE_TRANSITION_INVALID')) {
        await fetchTrackingData(data.tracking_code);
      }
    } finally {
      outcomeInProgress.current = false;
      setOutcomeBusy(false);
    }
  };

  const lookupDisabled = loading || trackingCode.length > TRACKING_CODE_MAX_LENGTH || !isValidTrackingCode(trackingCode);
  const renderChoiceSwitch = (
    fieldLabel: string,
    value: OptionalBooleanChoice,
    onChange: (next: OptionalBooleanChoice) => void,
    Icon: typeof AlertCircle,
    iconColor: string,
    emergencySwitch = false,
    hint = 'Không chạm vào để giữ nguyên dữ kiện. Bật để chọn Có; tắt để chọn Không.',
  ) => (
    <View style={styles.dangerToggleRow}>
      <View style={styles.dangerLabelBox}>
        <Icon size={20} color={iconColor} />
        <View style={{ flex: 1, marginLeft: 8 }}>
          <Text style={styles.dangerTitle}>{fieldLabel}</Text>
        </View>
      </View>
      <Switch
        value={value === 'YES'}
        onValueChange={(enabled) => onChange(enabled ? 'YES' : 'NO')}
        disabled={isSubmittingSupplement || Boolean(pendingSupplementCommand)}
        trackColor={emergencySwitch ? { false: '#CBD5E1', true: THEME.colors.emergency.light } : undefined}
        thumbColor={emergencySwitch ? (value === 'YES' ? THEME.colors.emergency.main : '#FFFFFF') : undefined}
        accessibilityLabel={fieldLabel}
        accessibilityState={{ checked: value === 'YES', disabled: isSubmittingSupplement || Boolean(pendingSupplementCommand) }}
        accessibilityHint={hint}
      />
    </View>
  );

  return (
    <ScreenContainer
      title="Tiến độ SOS"
      subtitle={data ? `Mã: ${data.tracking_code}` : 'Tra cứu tiến độ xử lý bằng mã SOS'}
      refreshControl={
        data ? (
          <RefreshControl
            refreshing={loading}
            onRefresh={() => { void fetchTrackingData(trackingCode); }}
            colors={[THEME.colors.primary.main]}
          />
        ) : undefined
      }
      headerRight={
        <TouchableOpacity onPress={() => void fetchTrackingData(trackingCode)} style={styles.refreshBtn} accessibilityRole="button" accessibilityLabel="Làm mới tiến độ SOS">
          <RefreshCw size={20} color={THEME.colors.primary.main} />
        </TouchableOpacity>
      }
    >
      {!data && !loading ? (
        <View style={styles.lookupCenterWrap}>
        <View style={styles.lookupCard}>
          <Text style={styles.lookupTitle}>Tra cứu SOS</Text>
          {!isAuthenticated ? (
            <View style={styles.lookupNotice}>
              <Text style={styles.lookupNoticeText}>
                Nhập mã SOS bạn nhận được khi gửi yêu cầu để xem tiến độ.
              </Text>
            </View>
          ) : null}
          <CompactTextInput
            label="Mã tra cứu"
            required
            style={styles.lookupInput}
            placeholder="Nhập mã SOS đã nhận"
            placeholderTextColor={THEME.colors.text.muted}
            value={trackingCode}
            onChangeText={(value) => {
              const normalized = value.trim().toUpperCase();
              setTrackingCode(normalized);
              setTrackingCodeError(!normalized.trim() ? undefined : getTrackingCodeError(normalized));
              setErrorMsg(null);
            }}
            onBlur={async () => {
              const value = trackingCode.trim();
              if (!value) {
                setTrackingCodeError('Mã tra cứu là bắt buộc.');
              } else if (!isValidTrackingCode(value)) {
                setTrackingCodeError(getTrackingCodeError(value));
              } else {
                setTrackingCodeError(undefined);
              }
            }}
            keyboardType="default"
            returnKeyType="search"
            onSubmitEditing={() => {
              if (!lookupDisabled) void fetchTrackingData(trackingCode);
            }}
            autoCapitalize="characters"
            autoCorrect={false}
          />
          <FormFieldError message={trackingCodeError} />
          <FormFieldError message={errorMsg ?? undefined} />
          <TouchableOpacity
            style={[styles.retryBtn, lookupDisabled && { opacity: 0.5 }]}
            onPress={() => void fetchTrackingData(trackingCode)}
            disabled={lookupDisabled}
          >
            <Text style={styles.retryBtnText}>Tra cứu</Text>
          </TouchableOpacity>

        </View>
        </View>
      ) : loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={THEME.colors.primary.main} />
          <Text style={styles.loadingText}>Đang cập nhật tiến độ SOS…</Text>
        </View>
      ) : errorMsg ? (
        <View style={styles.errorCard}>
          <AlertCircle size={40} color={THEME.colors.emergency.main} />
          <Text style={styles.errorCardTitle}>Không tìm thấy yêu cầu</Text>
          <Text style={styles.errorCardDesc}>{errorMsg}</Text>
          <TouchableOpacity style={styles.retryBtn} onPress={() => void fetchTrackingData(trackingCode)}>
            <Text style={styles.retryBtnText}>Thử lại</Text>
          </TouchableOpacity>

        </View>
      ) : data ? (
        <>
          {/* THẺ TRẠNG THÁI TỔNG QUAN */}
          <View style={styles.summaryCard}>
            <View style={styles.codeRow}>
              <View>
                <Text style={styles.codeLabel}>MÃ TRA CỨU SOS</Text>
                <Text style={styles.codeValue}>{data.tracking_code}</Text>
              </View>
              <TouchableOpacity style={styles.copyBtn} onPress={copyCodeToClipboard}>
                <Copy size={18} color={THEME.colors.primary.main} />
                <Text style={styles.copyBtnText}>Sao chép</Text>
              </TouchableOpacity>
            </View>

            <View style={styles.statusRow}>
              <Text style={styles.statusHeaderLabel}>Trạng thái hiện tại:</Text>
              <StatusBadge status={data.status} labelOverride={data.branch_progress?.summary ?? (data.supply_pending && data.status === 'TRIAGED' ? 'Chờ giao bổ sung' : undefined)} />
            </View>

            {data.branch_progress ? (
              <View style={styles.branchBar} accessibilityLiveRegion="polite">
                {(['rescue', 'relief'] as const).map(need => {
                  const { stage, label, status } = data.branch_progress![need];
                  const title = need === 'rescue' ? 'Cứu hộ' : 'Cứu trợ';
                  const steps = ['Tiếp nhận', 'Xác minh', need === 'rescue' ? 'Đội cứu hộ' : 'Giao hàng', 'Hoàn tất'];
                  const done = stage === 5 ? 4 : stage >= 3 ? 2 : stage === 2 ? 1 : 0;
                  const current = stage === 4 ? 3 : stage <= 2 ? stage : 0;
                  const color = stage === 5 ? THEME.colors.success.dark : THEME.colors.primary.main;
                  const caption = status === 'REJECTED' ? THEME.colors.emergency.dark : stage ? color : THEME.colors.text.secondary;
                  return <View key={need} style={styles.branchHalf} accessible accessibilityLabel={`${title}, ${label}`}>
                    <Text style={styles.branchTitle}>{title}</Text>
                    <View style={styles.branchSteps}>
                      {steps.map((step, index) => {
                        const finished = index < done;
                        const active = index + 1 === current;
                        const line = THEME.colors.surface.divider;
                        return <View key={step} style={styles.branchStep}>
                          {index > 0 && <View style={[styles.branchLine, { left: 0, backgroundColor: finished || active ? color : line }]} />}
                          {index < 3 && <View style={[styles.branchLine, { right: 0, backgroundColor: index + 1 < done || index + 2 === current ? color : line }]} />}
                          <View style={[styles.branchDot, { borderColor: finished || active ? color : line,
                            backgroundColor: finished ? color : THEME.colors.surface.card }]}>
                            <Text style={[styles.branchNumber, { color: finished ? THEME.colors.text.inverse : active ? color : THEME.colors.text.secondary }]}>
                              {finished ? '✓' : index + 1}
                            </Text>
                          </View>
                          <Text style={[styles.branchText, active && styles.branchActive]}>{step}</Text>
                        </View>;
                      })}
                    </View>
                    <Text style={[styles.branchTitle, { color: caption }]}>{label}</Text>
                  </View>;
                })}
              </View>
            ) : data.current_needs_rescue || data.current_needs_relief_supplies ? (
              <View style={styles.statusRow}>
                <Text style={styles.statusHeaderLabel}>Nhu cầu hiện tại</Text>
                <Text style={styles.duplicateText}>{data.current_needs_rescue
                  ? data.current_needs_relief_supplies ? 'Cứu hộ và cứu trợ' : 'Cứu hộ'
                  : 'Cứu trợ'}</Text>
              </View>
            ) : null}
            {data.supply_pending ? (
              <View style={styles.duplicateBox}>
                <Text style={styles.duplicateTitle}>
                  {data.status === 'IN_PROGRESS' ? 'Đội đang giao hàng bổ sung'
                    : data.status === 'DISPATCHED' ? 'Đang điều phối đội giao hàng bổ sung'
                    : 'Đang chờ giao hàng bổ sung'}
                </Text>
                <Text style={styles.duplicateText}>
                  Hồ sơ vẫn mở. Nếu bạn đã di chuyển, hãy cập nhật vị trí nhận hàng.
                </Text>
              </View>
            ) : !data.branch_progress && data.rescue_progress && (data.rescue_progress.active > 0 || data.rescue_progress.completed > 0) && (
              <View style={styles.duplicateBox}>
                <Text style={styles.duplicateTitle}>TIẾN ĐỘ CỦA ĐỘI</Text>
                <Text style={styles.duplicateText}>
                  {data.rescue_progress.active > 0
                    ? `Đang có ${data.rescue_progress.active} đội đang xử lý`
                    : ''}
                  {data.rescue_progress.active > 0 && data.rescue_progress.completed > 0 ? ' · ' : ''}
                  {data.rescue_progress.completed > 0
                    ? `${data.rescue_progress.completed} nhiệm vụ đã hoàn thành`
                    : ''}
                </Text>
              </View>
            )}

            {relatedRequests.length > 0 ? <View style={styles.duplicateBox}>
              <Text style={styles.duplicateTitle}>SOS liên quan</Text>
              {relatedRequests.slice(relatedNav.offset, relatedNav.offset + MOBILE_PAGE_SIZE).map(link => (
                <TouchableOpacity key={link.tracking_code} accessibilityRole="button"
                  style={styles.relatedRequest}
                  disabled={loading || outcomeBusy || isSubmittingSupplement}
                  onPress={() => void fetchTrackingData(link.tracking_code)}>
                  <Text style={styles.duplicateText}>
                    {link === data.split_from ? 'SOS gốc' : 'SOS đã tách'} · {link.need === 'RELIEF' ? 'Cứu trợ' : 'Cứu hộ'} · {REQUEST_STATUS_LABELS[link.status]?.label ?? 'Đang cập nhật'}
                  </Text>
                  <Text style={styles.copyBtnText}>Mở SOS {link.tracking_code}</Text>
                </TouchableOpacity>
              ))}
              <ListNav {...relatedNav} />
            </View> : null}

            {data.assigned_team && <View style={styles.duplicateBox}>
              <Text style={styles.duplicateTitle}>{data.branch_progress ? 'Đội đã nhận nhiệm vụ cứu hộ' : 'Đội đã nhận nhiệm vụ'}</Text>
              <Text style={styles.duplicateText}>{data.assigned_team.name}</Text>
              {data.assigned_team.leader_name && <Text style={styles.duplicateText}>Đội trưởng {data.assigned_team.leader_name}</Text>}
              {data.assigned_team.contact_phone
                ? <Text style={styles.copyBtnText} accessibilityRole="link" onPress={() => {
                  void Linking.openURL(`tel:${data.assigned_team?.contact_phone}`).catch(() =>
                    Alert.alert('Không thể mở ứng dụng gọi điện', 'Bạn có thể gọi theo số hiển thị.'));
                }}>{data.assigned_team.contact_phone}</Text>
                : <Text style={styles.duplicateText}>Đội chưa cung cấp số điện thoại liên hệ.</Text>}
            </View>}

            {data.can_report_outcome && !recordedOutcome && (
              <View style={styles.outcomePanel}>
                <TouchableOpacity
                  style={styles.outcomeToggle}
                  accessibilityRole="button"
                  accessibilityState={{ expanded: outcomeExpanded, disabled: outcomeBusy }}
                  disabled={outcomeBusy}
                  onPress={() => setOutcomeExpanded((expanded) => !expanded)}
                >
                  <ShieldCheck size={17} color={THEME.colors.primary.main} />
                  <Text style={styles.outcomeTitle}>Gửi nhầm hoặc đã an toàn?</Text>
                  {outcomeBusy ? <ActivityIndicator size="small" color={THEME.colors.primary.main} />
                    : outcomeExpanded ? <ChevronUp size={16} color={THEME.colors.primary.main} />
                    : <ChevronDown size={16} color={THEME.colors.primary.main} />}
                </TouchableOpacity>
                {outcomeExpanded && (
                  <View style={styles.outcomeOptions}>
                    <Text style={styles.outcomeHint}>
                      {data.branch_progress
                        ? 'Áp dụng cho cả hai nhánh còn xử lý. “Đã an toàn” sẽ đóng SOS ngay sau khi xác nhận.'
                        : '“Đã an toàn” sẽ đóng SOS ngay sau khi xác nhận.'}
                      {' '}Điều phối viên sẽ kiểm tra nếu bạn báo gửi nhầm.
                    </Text>
                    <View style={styles.outcomeRow}>
                      <TouchableOpacity style={styles.outcomeAction} accessibilityRole="button" disabled={outcomeBusy}
                        onPress={() => void reportOutcome('SENT_BY_MISTAKE')}>
                        <Undo2 size={16} color={THEME.colors.text.secondary} />
                        <Text style={styles.outcomeActionText}>Báo gửi nhầm</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={[styles.outcomeAction, styles.outcomeSafe]} accessibilityRole="button" disabled={outcomeBusy}
                        onPress={() => void reportOutcome('SAFE')}>
                        <ShieldCheck size={16} color={THEME.colors.success.dark} />
                        <Text style={[styles.outcomeActionText, styles.outcomeSafeText]}>Đã an toàn</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                )}
              </View>
            )}
            {recordedOutcome
              ? <Text accessibilityLiveRegion="polite" style={styles.duplicateText}>{trackingOutcomeMessage(data.status, recordedOutcome)}</Text>
              : <FormFieldError message={outcomeError ?? undefined} />}

            {data.current_description && (
              <View style={styles.duplicateBox}>
                <Text style={styles.duplicateTitle}>TÌNH HUỐNG ĐANG GHI NHẬN:</Text>
                <Text style={styles.duplicateText}>{data.current_description}</Text>
              </View>
            )}

            {data.original_description && data.original_description.trim() !== currentDescription && (
              <View style={styles.duplicateBox}>
                <Text style={styles.duplicateTitle}>MÔ TẢ KHI GỬI SOS:</Text>
                <Text style={styles.duplicateText}>{data.original_description}</Text>
              </View>
            )}

            {data.first_verified_description &&
            data.first_verified_description.trim() !== currentDescription &&
            data.first_verified_description.trim() !== data.original_description?.trim() && (
              <View style={styles.duplicateBox}>
                <Text style={styles.duplicateTitle}>THÔNG TIN ĐÃ XÁC MINH BAN ĐẦU:</Text>
                <Text style={styles.duplicateText}>{data.first_verified_description}</Text>
              </View>
            )}

            {data.rejection_reason && (
              <View style={styles.rejectionBox}>
                <Text style={styles.rejectionTitle}>LÝ DO TỪ CHỐI TIẾP NHẬN:</Text>
                <Text style={styles.rejectionText}>{data.rejection_reason}</Text>
              </View>
            )}

            {data.duplicate_of_code && (
              <View style={styles.duplicateBox}>
                <Text style={styles.duplicateTitle}>YÊU CẦU TRÙNG LẶP:</Text>
                <Text style={styles.duplicateText}>
                  Đã được gộp chung vào hồ sơ SOS gốc số: {data.duplicate_of_code}
                </Text>
              </View>
            )}
          </View>

          {/* DÒNG THỜI GIAN TIẾN TRÌNH CỨU HỘ (TIMELINE THỜI GIAN THỰC) */}
          <View style={styles.timelineCard}>
            <Text style={styles.sectionTitle}>{data.branch_progress ? 'LỊCH SỬ HỒ SƠ CỨU HỘ' : 'LỊCH SỬ XỬ LÝ SOS'}</Text>

            {visibleEvents.length > 0 ? (
              visibleEvents.map((evt, idx) => {
                const info =
                  TIMELINE_EVENT_LABELS[evt.public_text_code] ||
                  TIMELINE_EVENT_LABELS[evt.event_type] || {
                    title: 'Cập nhật tiến độ hồ sơ',
                    desc: 'Hệ thống điều phối đã ghi nhận cập nhật tiến độ.',
                  };
                let timeStr: string | undefined = undefined;
                if (evt.occurred_at) {
                  const d = new Date(evt.occurred_at);
                  if (!isNaN(d.getTime())) {
                    const hh = String(d.getHours()).padStart(2, '0');
                    const mm = String(d.getMinutes()).padStart(2, '0');
                    const dd = String(d.getDate()).padStart(2, '0');
                    const mo = String(d.getMonth() + 1).padStart(2, '0');
                    timeStr = `${hh}:${mm} · ${dd}/${mo}`;
                  }
                }
                const isLastItem = idx === visibleEvents.length - 1;

                return (
                  <TimelineStep
                    key={idx}
                    title={info.title}
                    description={info.desc}
                    timestamp={timeStr}
                    isCompleted={true}
                    isCurrent={eventsPage === 0 && idx === 0}
                    isLast={isLastItem}
                  />
                );
              })
            ) : (
              <TimelineStep
                  title="Đã tiếp nhận yêu cầu"
                  description="SOS đã được ghi nhận. Trạng thái hiện tại được hiển thị ở phía trên."
                  timestamp={
                    data.received_at
                      ? `${String(new Date(data.received_at).getHours()).padStart(2, '0')}:${String(
                          new Date(data.received_at).getMinutes()
                        ).padStart(2, '0')} · ${String(new Date(data.received_at).getDate()).padStart(
                          2,
                          '0'
                        )}/${String(new Date(data.received_at).getMonth() + 1).padStart(2, '0')}`
                      : undefined
                  }
                  isCompleted={true}
                  isCurrent={false}
                  isLast={true}
                />
            )}
            {olderEventsError && <FormFieldError message={olderEventsError} />}
            {loadingOlderEvents ? <ActivityIndicator accessibilityLabel="Đang tải lịch sử SOS" />
              : <ListNav {...eventsNav} />}
          </View>

          {(trackingEvidence.length > 0 || hasUploadNotice) && (
            <View style={styles.uploadedImagesCard}>
              <View style={styles.uploadedImagesHeader}>
                <ImageIcon size={18} color={THEME.colors.primary.main} />
                <Text style={styles.uploadedImagesTitle}>ẢNH VÀ VIDEO ({trackingEvidence.length})</Text>
              </View>
              <View style={styles.evidenceTabs} accessibilityRole="tablist">
                {(['reporter', 'team'] as const).map((tab) => {
                  const selected = tab === activeEvidenceTab;
                  const label = tab === 'reporter'
                    ? `Người báo SOS (${uploadedEvidence.length})`
                    : `Minh chứng đội (${missionEvidence.length})`;
                  return (
                    <TouchableOpacity key={tab} accessibilityRole="tab" accessibilityState={{ selected }}
                      style={[styles.evidenceTab, selected && styles.evidenceTabActive]}
                      onPress={() => setEvidenceTab(tab)}>
                      <Text style={[styles.evidenceTabLabel, selected && styles.evidenceTabSelected]}>{label}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {activeEvidenceTab === 'reporter' ? (
                <>
                  {initialEvidenceUpload?.pending ? (
                    <Text accessibilityLiveRegion="polite" style={styles.duplicateText}>Đang tải ảnh và video đính kèm SOS…</Text>
                  ) : Boolean(initialEvidenceUpload?.failed) && (
                    <Text accessibilityLiveRegion="polite" style={styles.duplicateText}>
                      {initialEvidenceUpload?.failed} tệp đính kèm lúc gửi SOS chưa tải lên được.
                      {initialEvidenceUpload?.failureReason ? ` ${initialEvidenceUpload.failureReason}` : ''}
                      {actions?.canUpdate ? ' Bạn có thể gửi lại trong mục bổ sung tình hình.' : ''}
                    </Text>
                  )}
                  {uploadedEvidence.length > 0 ? (
                    <SosEvidenceGallery hideTitle title="Người báo SOS" items={uploadedEvidence}
                      trackingCode={data.tracking_code} links={evidenceLinks} onOpen={openUploadedEvidence} />
                  ) : !hasUploadNotice && <Text style={styles.duplicateText}>Người báo chưa gửi ảnh hoặc video.</Text>}
                </>
              ) : missionEvidence.length ? (
                <SosEvidenceGallery hideTitle title="Minh chứng của đội" items={missionEvidence}
                  trackingCode={data.tracking_code} links={evidenceLinks} onOpen={openUploadedEvidence} />
              ) : <Text style={styles.duplicateText}>Đội chưa gửi ảnh hoặc video.</Text>}
              {openingEvidenceId && <ActivityIndicator color={THEME.colors.primary.main} />}
            </View>
          )}

          {/* NÚT BỔ SUNG THÔNG TIN HIỆN TRƯỜNG */}
          {actions?.canUpdate ? (
            <TouchableOpacity
              style={styles.supplementBtn}
              onPress={() => void openSupplementModal()}
              activeOpacity={0.85}
            >
              <PlusCircle size={20} color="#FFFFFF" />
              <Text style={styles.supplementBtnText}>Bổ Sung Tình Hình Hiện Trường</Text>
            </TouchableOpacity>
          ) : actions?.isUpdateWindowOpen && (
            <View style={styles.uploadedImagesCard}>
              <Text style={styles.duplicateText}>Hồ sơ này hiện chưa cho phép bổ sung tình hình, ảnh hoặc video.</Text>
            </View>
          )}

          {/* LỜI KHUYÊN AN TOÀN TRONG KHI CHỜ ĐỢI */}
          <View style={styles.safetyCard}>
            <ShieldCheck size={22} color={THEME.colors.primary.main} />
            <View style={{ marginLeft: 10, flex: 1 }}>
              <Text style={styles.safetyTitle}>HƯỚNG DẪN GIỮ AN TOÀN</Text>
              <Text style={styles.safetyDesc}>
                1. Tránh xa đường dây điện, cột điện bị nghiêng đổ.{'\n'}
                2. Tiết kiệm pin điện thoại, giữ ấm cơ thể.{'\n'}
                3. Theo dõi trạng thái cập nhật và giữ điện thoại sẵn sàng liên lạc.
              </Text>
            </View>
          </View>
        </>
      ) : null}

      {/* MODAL BỔ SUNG THÔNG TIN */}
      <Modal
        visible={showSupplementModal}
        animationType="slide"
        presentationStyle="fullScreen"
        onRequestClose={() => setShowSupplementModal(false)}
      >
        <ScreenContainer
          title="Bổ sung hiện trường"
          subtitle={
            actions?.kind === 'REPORT_UPDATE'
              ? 'Thông tin hiện tại đã điền sẵn; chỉnh những mục cần cập nhật.'
              : 'Thông tin hiện tại đã điền sẵn; thay đổi mới sẽ được điều phối viên rà soát.'
          }
          onBack={() => setShowSupplementModal(false)}
          scrollable={false}
          androidKeyboardInset={false}
        >
          <View style={styles.supplementPage}>
            <ScrollView
              ref={supplementScrollRef}
              style={styles.supplementFormScroll}
              contentContainerStyle={styles.supplementFormContent}
              onScroll={(event) => {
                supplementScrollOffsetRef.current = event.nativeEvent.contentOffset.y;
              }}
              scrollEventThrottle={16}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={Platform.OS === 'android' ? 'none' : 'on-drag'}
            >
              <View style={styles.formCard}>
                <View style={styles.supplementCardHeader}>
                  <Text style={styles.supplementCardTitle}>DIỄN BIẾN HIỆN TRƯỜNG</Text>
                </View>
                <CompactTextInput
                  label="Mô tả tình hình"
                  containerStyle={styles.formField}
                  style={styles.supplementNoteInput}
                  placeholder="Chưa có mô tả"
                  placeholderTextColor={THEME.colors.text.muted}
                  value={supplementNote}
                  onChangeText={(value) => {
                    setSupplementNote(value);
                    setSupplementError(value.length > 2000
                      ? 'Ghi chú không được vượt quá 2.000 ký tự.'
                      : undefined);
                  }}
                  onBlur={() => {
                    if (supplementNote.length > 2000) setSupplementError('Ghi chú không được vượt quá 2.000 ký tự.');
                  }}
                  multiline
                  scrollEnabled={false}
                  maxLength={2001}
                  editable={!isSubmittingSupplement && !pendingSupplementCommand}
                />
                <Text style={styles.duplicateText}>Hãy giữ lại các chi tiết còn đúng khi chỉnh sửa. Điều phối viên có thể đối chiếu cả hai nội dung.</Text>
              </View>

              <View style={styles.formCard}>
                <View style={styles.supplementCardHeader}>
                  <Users size={18} color={THEME.colors.text.secondary} />
                  <Text style={styles.supplementCardTitle}>SỐ NGƯỜI CẦN HỖ TRỢ</Text>
                </View>
                <View style={styles.formField}>
                  <CompactTextInput
                    label="Tổng số người"
                    style={styles.supplementModalInputSingle}
                    placeholder="Chưa rõ"
                    placeholderTextColor={THEME.colors.text.muted}
                    value={supplementPeopleAffected}
                    onChangeText={setSupplementPeopleAffected}
                    keyboardType="number-pad"
                    maxLength={6}
                    editable={!isSubmittingSupplement && !pendingSupplementCommand}
                  />
                </View>
                {isReportEditable ? (
                  <>
                    <View style={styles.vulnerableCountGrid}>
                      <CompactTextInput
                        label="Trẻ em"
                        containerStyle={styles.vulnerableCountField}
                        style={styles.supplementModalInputSingle}
                        placeholder="Chưa rõ"
                        placeholderTextColor={THEME.colors.text.muted}
                        value={supplementChildrenCount}
                        onChangeText={setSupplementChildrenCount}
                        keyboardType="number-pad"
                        maxLength={6}
                        editable={!isSubmittingSupplement && !pendingSupplementCommand}
                      />
                      <CompactTextInput
                        label="Người cao tuổi"
                        containerStyle={styles.vulnerableCountField}
                        style={styles.supplementModalInputSingle}
                        placeholder="Chưa rõ"
                        placeholderTextColor={THEME.colors.text.muted}
                        value={supplementElderlyCount}
                        onChangeText={setSupplementElderlyCount}
                        keyboardType="number-pad"
                        maxLength={6}
                        editable={!isSubmittingSupplement && !pendingSupplementCommand}
                      />
                    </View>
                    {data?.branch_progress ? (
                      <Text style={styles.supplementLocationText}>Thông tin bổ sung chỉ áp dụng cho hồ sơ cứu hộ. Nếu cần thay đổi nhu cầu cứu trợ, hãy liên hệ điều phối viên.</Text>
                    ) : actions?.addableNeed ? renderChoiceSwitch(
                      actions.addableNeed === 'RELIEF' ? 'Bổ sung nhu cầu cứu trợ' : 'Bổ sung nhu cầu cứu hộ',
                      addNeed ? 'YES' : 'NO',
                      (choice) => setAddNeed(choice === 'YES'),
                      actions.addableNeed === 'RELIEF' ? AlertCircle : AlertTriangle,
                      THEME.colors.primary.main,
                      false,
                      'Bật để bổ sung nhu cầu này vào SOS.',
                    ) : null}
                    {canDescribeRelief && (
                      <CompactTextInput
                        label="Nhu yếu phẩm cần hỗ trợ"
                        containerStyle={styles.formField}
                        style={styles.supplementModalInputSingle}
                        placeholder="Ví dụ: nước uống, lương thực, thuốc men"
                        value={reliefItemsText}
                        onChangeText={setReliefItemsText}
                        multiline
                        scrollEnabled={false}
                        maxLength={501}
                        editable={!isSubmittingSupplement && !pendingSupplementCommand}
                      />
                    )}
                  </>
                ) : null}
                {renderChoiceSwitch(
                  'Nguy cơ đe dọa tính mạng',
                  dangerChoice,
                  setDangerChoice,
                  AlertTriangle,
                  THEME.colors.emergency.main,
                  true,
                )}
                <Text style={styles.supplementLocationText}>
                  Số liệu hiện tại đã điền sẵn. Xóa số để đánh dấu chưa rõ; nhập 0 nếu xác nhận không có người thuộc nhóm đó.
                </Text>
              </View>

              <View style={styles.formCard}>
                <View style={styles.supplementCardHeader}>
                  <MapPin size={18} color={THEME.colors.text.secondary} />
                  <Text style={styles.supplementCardTitle}>VỊ TRÍ HIỆN TRƯỜNG</Text>
                </View>
                <CompactTextInput
                  label="Dấu mốc nhận diện hộ gia đình"
                  containerStyle={styles.formField}
                  style={styles.supplementModalInputSingle}
                  placeholder="Ví dụ: cổng xanh cạnh trạm y tế, lối vào phía đông"
                  placeholderTextColor={THEME.colors.text.muted}
                  value={householdReferenceNote}
                  onChangeText={(value) => {
                    setHouseholdReferenceNote(value);
                    setSupplementError(value.length > 500
                      ? 'Ghi chú nhận diện hộ gia đình không được vượt quá 500 ký tự.'
                      : undefined);
                  }}
                  maxLength={501}
                  editable={!isSubmittingSupplement && !pendingSupplementCommand}
                />
                <View style={styles.supplementLocationRow}>
                  <TouchableOpacity
                    style={[styles.pickImageBtn, styles.supplementLocationButton]}
                    onPress={() => {
                      setShowSupplementModal(false);
                      setShowSupplementLocationPicker(true);
                    }}
                    disabled={isSubmittingSupplement || Boolean(pendingSupplementCommand)}
                    accessibilityRole="button"
                    accessibilityLabel="Chọn vị trí hiện trường mới trên bản đồ"
                  >
                    <MapPin size={16} color={THEME.colors.primary.main} style={{ marginRight: 4 }} />
                    <Text style={styles.pickImageText}>Cập nhật vị trí trên bản đồ</Text>
                  </TouchableOpacity>
                  {supplementLocation && locationChanged ? (
                    <TouchableOpacity
                      onPress={() => setSupplementLocation(data?.current_location ?? null)}
                      disabled={isSubmittingSupplement || Boolean(pendingSupplementCommand)}
                      accessibilityRole="button"
                      accessibilityLabel="Khôi phục vị trí đang ghi nhận"
                    >
                      <Text style={styles.clearLocationText}>Khôi phục vị trí cũ</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
                {supplementLocation ? (
                  <Text style={styles.supplementLocationText}>
                    {locationChanged ? 'Đã chọn vị trí mới trên bản đồ' : 'Đang giữ vị trí đã ghi nhận'}
                    {supplementLocationAddress ? `: ${supplementLocationAddress}` : ''}
                  </Text>
                ) : null}
              </View>

              <View style={styles.formCard}>
                <View style={styles.evidenceHeading}>
                  <View style={[styles.supplementCardHeader, styles.evidenceCardHeader]}>
                    <ImageIcon size={18} color={THEME.colors.text.secondary} />
                    <Text style={styles.supplementCardTitle}>ẢNH/VIDEO HIỆN TRƯỜNG</Text>
                  </View>
                  <Text style={styles.evidenceLimit}>
                    {evidenceCount}/{MAX_EVIDENCE_FILES_PER_REQUEST} tệp
                  </Text>
                </View>

                <MediaPickerButton
                  onCapturePhoto={handleCapturedPhoto}
                  onPickLibrary={pickImage}
                  label={
                    evidenceCount >= MAX_EVIDENCE_FILES_PER_REQUEST
                      ? `Đã đủ tối đa ${MAX_EVIDENCE_FILES_PER_REQUEST} tệp đính kèm`
                      : 'Thêm ảnh / video hiện trường'
                  }
                  subLabel={
                    evidenceCount >= MAX_EVIDENCE_FILES_PER_REQUEST
                      ? 'Đã đạt giới hạn tệp của người báo'
                      : `Còn thêm được ${Math.max(0, MAX_EVIDENCE_FILES_PER_REQUEST - evidenceCount)} tệp · Mở máy ảnh hoặc thư viện`
                  }
                  disabled={isSubmittingSupplement || evidenceCount >= MAX_EVIDENCE_FILES_PER_REQUEST}
                />

                {(uploadedEvidence.length > 0 || selectedImages.length > 0) && (
                  <>
                    <Text style={styles.selectedEvidenceCount}>
                      Tệp của người báo (tối đa 100 MB). Minh chứng của đội được tính riêng.
                    </Text>
                    <View style={styles.selectedEvidenceRow}>
                      {uploadedEvidence.map((item) => {
                        const isVideo = item.detected_mime === 'video/mp4';
                        const thumbUrl = evidenceThumbUrls[item.id];
                        return (
                          <TouchableOpacity
                            key={`uploaded-${item.id}`}
                            style={styles.previewContainer}
                            onPress={() => void openUploadedEvidence(item)}
                            activeOpacity={0.85}
                            accessibilityRole="button"
                            accessibilityLabel={isVideo ? 'Xem video đã tải lên' : 'Xem ảnh đã tải lên'}
                          >
                            {isVideo ? (
                              <View style={styles.videoPreview}>
                                <Video size={26} color={THEME.colors.primary.main} />
                                <Text style={styles.videoPreviewText} numberOfLines={2}>
                                  Video MP4
                                </Text>
                              </View>
                            ) : thumbUrl ? (
                              <Image source={{ uri: thumbUrl }} style={styles.previewImage} />
                            ) : (
                              <View style={styles.videoPreview}>
                                <ImageIcon size={24} color={THEME.colors.primary.main} />
                                <Text style={styles.videoPreviewText} numberOfLines={1}>
                                  Ảnh đã gửi
                                </Text>
                              </View>
                            )}
                            <View style={styles.uploadedBadge}>
                              <Text style={styles.uploadedBadgeText}>Đã gửi</Text>
                            </View>
                          </TouchableOpacity>
                        );
                      })}

                      {selectedImages.map((asset) => (
                        <View key={`new-${asset.uri}`} style={styles.previewContainer}>
                          {asset.type === 'video' ? (
                            <View style={styles.videoPreview}>
                              <Video size={28} color={THEME.colors.primary.main} />
                              <Text style={styles.videoPreviewText} numberOfLines={2}>
                                {asset.fileName || 'Video MP4 đã chọn'}
                              </Text>
                            </View>
                          ) : (
                            <Image source={{ uri: asset.uri }} style={styles.previewImage} />
                          )}
                          <View style={[styles.uploadedBadge, { backgroundColor: THEME.colors.primary.main }]}>
                            <Text style={styles.uploadedBadgeText}>Mới</Text>
                          </View>
                          <TouchableOpacity
                            style={styles.removeImageBtn}
                            onPress={() => {
                              setSelectedImages((current) => current.filter((item) => item.uri !== asset.uri));
                              if (!supplementNote.trim() && selectedImages.length === 1) {
                                setSupplementError('Nhập thông tin cần cập nhật hoặc đính kèm ảnh/video hiện trường.');
                              }
                            }}
                            activeOpacity={0.8}
                            disabled={isSubmittingSupplement}
                            accessibilityRole="button"
                            accessibilityLabel={`Xóa ${asset.fileName || 'tệp đã chọn'}`}
                          >
                            <X size={14} color="#FFFFFF" />
                          </TouchableOpacity>
                        </View>
                      ))}
                    </View>
                  </>
                )}
              </View>
            </ScrollView>

            <View style={[styles.supplementFooter, { paddingBottom: Math.max(insets.bottom, 14) }]}>
              <View style={styles.supplementErrorContainer}>
                <FormFieldError message={supplementError} />
              </View>
              <View style={styles.supplementModalActions}>
                <TouchableOpacity
                  style={styles.supplementModalCancelBtn}
                  onPress={() => setShowSupplementModal(false)}
                  disabled={isSubmittingSupplement}
                >
                  <Text style={styles.supplementModalCancelText}>Hủy</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.supplementModalSubmitBtn, supplementSubmitDisabled && { opacity: 0.6 }]}
                  onPress={handleSupplementSubmit}
                  disabled={supplementSubmitDisabled}
                >
                  {isSubmittingSupplement ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Text style={styles.supplementModalSubmitText}>Gửi cập nhật</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
          {previewImage ? (
            <View style={styles.inlineImageViewerOverlay}>
              <TouchableOpacity
                style={styles.closeImageBtn}
                accessibilityLabel="Đóng ảnh"
                onPress={() => setPreviewImage(null)}
                activeOpacity={0.8}
              >
                <X size={26} color="#FFFFFF" />
              </TouchableOpacity>
              {!previewLoaded && <ActivityIndicator style={StyleSheet.absoluteFill} color="#FFFFFF" />}
              <Image
                source={{ uri: previewImage.url }}
                onLoad={() => setPreviewLoaded(true)}
                onError={handlePreviewError}
                style={styles.fullPreviewImage}
                resizeMode="contain"
              />
            </View>
          ) : null}
        </ScreenContainer>
      </Modal>

      <LocationPickerModal
        visible={showSupplementLocationPicker}
        initialCoordinates={supplementLocation?.coordinates}
        initialAddressNote={householdReferenceNote}
        title="Cập nhật vị trí hiện trường"
        confirmButtonText="Xác nhận vị trí mới"
        onClose={() => {
          setShowSupplementLocationPicker(false);
          setShowSupplementModal(true);
        }}
        onConfirm={(coordinates, addressNote) => {
          setSupplementLocation({
            type: 'Point',
            coordinates,
            source: 'MANUAL_PIN',
            captured_at: new Date().toISOString(),
          });
          if (addressNote !== undefined) setHouseholdReferenceNote(addressNote);
          setShowSupplementLocationPicker(false);
          setShowSupplementModal(true);
        }}
      />

      {/* MODAL XEM ẢNH HIỆN TRƯỜNG PHÓNG TO */}
      <Modal visible={Boolean(previewImage) && !showSupplementModal} transparent={true} animationType="fade" onRequestClose={() => setPreviewImage(null)}>
        <View style={styles.imageViewerOverlay}>
          <TouchableOpacity
            style={styles.closeImageBtn}
            accessibilityLabel="Đóng ảnh"
            onPress={() => setPreviewImage(null)}
            activeOpacity={0.8}
          >
            <X size={26} color="#FFFFFF" />
          </TouchableOpacity>
          {previewImage && !previewLoaded && <ActivityIndicator style={StyleSheet.absoluteFill} color="#FFFFFF" />}
          {previewImage && (
            <Image
              source={{ uri: previewImage.url }}
              onLoad={() => setPreviewLoaded(true)}
              onError={handlePreviewError}
              style={styles.fullPreviewImage}
              resizeMode="contain"
            />
          )}
        </View>
      </Modal>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  branchBar: { gap: 24, marginVertical: 16 },
  branchHalf: { alignItems: 'center', gap: 10 },
  branchSteps: { flexDirection: 'row', width: '100%' },
  branchStep: { flex: 1, alignItems: 'center', gap: 6 },
  branchDot: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  branchLine: { position: 'absolute', width: '50%', height: 2, top: 13 },
  branchNumber: { fontSize: 13, fontWeight: '700' },
  branchTitle: { fontSize: 15, fontWeight: '700', color: THEME.colors.text.primary, textAlign: 'center' },
  branchText: { fontSize: 12, color: THEME.colors.text.secondary, textAlign: 'center' },
  branchActive: { fontWeight: '700', color: THEME.colors.text.primary },
  lookupCenterWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingVertical: 24,
  },
  lookupCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    padding: 16,
    marginVertical: 20,
  },
  lookupTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginBottom: 10,
  },
  lookupNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: THEME.colors.primary.bg,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  lookupNoticeText: {
    flex: 1,
    marginLeft: 8,
    fontSize: THEME.typography.fontSizes.xs,
    lineHeight: 18,
    color: THEME.colors.text.secondary,
  },
  lookupInput: {
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    padding: 12,
    marginTop: 8,
    color: THEME.colors.text.primary,
    fontSize: THEME.typography.fontSizes.sm,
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
  refreshBtn: {
    padding: 6,
  },
  summaryCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  codeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
    paddingBottom: 12,
  },
  codeLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.colors.text.muted,
    letterSpacing: 0.5,
  },
  codeValue: {
    fontSize: THEME.typography.fontSizes.xl,
    fontWeight: '900',
    color: THEME.colors.primary.main,
    marginTop: 2,
  },
  copyBtn: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: THEME.colors.primary.bg,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  copyBtnText: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '700',
    color: THEME.colors.primary.main,
    marginLeft: 4,
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 12,
  },
  statusHeaderLabel: {
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '600',
    color: THEME.colors.text.primary,
  },
  rejectionBox: {
    backgroundColor: THEME.colors.emergency.bg,
    padding: 10,
    borderRadius: 8,
    marginTop: 12,
  },
  rejectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.colors.emergency.dark,
  },
  rejectionText: {
    fontSize: 12,
    color: THEME.colors.emergency.main,
    marginTop: 2,
  },
  relatedRequest: {
    marginTop: 8,
    padding: 10,
    gap: 6,
    borderRadius: 8,
    backgroundColor: THEME.colors.primary.bg,
  },
  duplicateBox: {
    backgroundColor: '#F8FAFC',
    padding: 10,
    borderRadius: 8,
    marginTop: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  duplicateTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.colors.text.secondary,
  },
  duplicateText: {
    fontSize: 12,
    color: THEME.colors.text.primary,
    marginTop: 2,
  },
  timelineCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  sectionTitle: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '800',
    color: THEME.colors.text.secondary,
    letterSpacing: 0.5,
    marginBottom: 16,
  },
  supplementBtn: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.primary.main,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
    ...THEME.shadows.md,
  },
  supplementBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: THEME.typography.fontSizes.sm,
    marginLeft: 8,
  },
  safetyCard: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.primary.bg,
    padding: 14,
    borderRadius: 12,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
  },
  safetyTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.colors.primary.main,
    letterSpacing: 0.5,
  },
  safetyDesc: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    marginTop: 4,
    lineHeight: 18,
  },
  errorCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    marginVertical: 40,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  errorCardTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginTop: 10,
  },
  errorCardDesc: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  retryBtn: {
    backgroundColor: THEME.colors.primary.main,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    marginTop: 16,
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: THEME.typography.fontSizes.sm,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    flexGrow: 0,
    backgroundColor: THEME.colors.surface.card,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
  },
  modalContentBody: {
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
  supplementPage: {
    flex: 1,
  },
  supplementFormScroll: {
    flex: 1,
    minHeight: 0,
  },
  supplementFormContent: {
    paddingBottom: 16,
  },
  formCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  supplementCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  supplementCardTitle: {
    color: THEME.colors.text.secondary,
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '800',
    letterSpacing: 0.5,
    flexShrink: 1,
  },
  formField: {
    marginTop: 10,
  },
  supplementNoteInput: {
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    minHeight: 80,
    textAlignVertical: 'top',
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
  },
  modalInputSingle: {
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 8,
    padding: 10,
    marginTop: 8,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
  },
  supplementModalInputSingle: {
    width: '100%',
    minHeight: 56,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 12,
    backgroundColor: THEME.colors.surface.background,
    paddingHorizontal: 12,
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '600',
    color: THEME.colors.text.primary,
  },
  vulnerableCountGrid: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  vulnerableCountField: {
    flex: 1,
    minWidth: 0,
  },
  peopleCountHeading: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  peopleCountHeadingText: {
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  dangerToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: THEME.colors.emergency.bg,
    padding: 12,
    borderRadius: 10,
    marginTop: 12,
    borderWidth: 1,
    borderColor: THEME.colors.emergency.border,
  },
  dangerLabelBox: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  dangerTitle: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '700',
    color: THEME.colors.emergency.dark,
  },
  evidenceHeading: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  evidenceCardHeader: {
    flex: 1,
    marginBottom: 0,
  },
  evidenceLimit: {
    marginLeft: 8,
    color: THEME.colors.text.muted,
    fontSize: THEME.typography.fontSizes.xs,
  },
  supplementLocationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  supplementLocationButton: {
    minHeight: 44,
  },
  clearLocationText: {
    color: THEME.colors.emergency.main,
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '700',
    paddingVertical: 8,
  },
  supplementLocationText: {
    marginTop: 4,
    color: THEME.colors.text.secondary,
    fontSize: THEME.typography.fontSizes.xs,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 16,
  },
  supplementFooter: {
    backgroundColor: THEME.colors.surface.background,
    paddingTop: 8,
  },
  supplementModalActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 8,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  supplementErrorContainer: {
    paddingHorizontal: 2,
  },
  modalCancelBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginRight: 10,
  },
  supplementModalCancelBtn: {
    flex: 1,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 12,
    backgroundColor: THEME.colors.surface.background,
  },
  modalCancelText: {
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.secondary,
    fontWeight: '600',
  },
  supplementModalCancelText: {
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.secondary,
    fontWeight: '600',
  },
  modalSubmitBtn: {
    backgroundColor: THEME.colors.primary.main,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
  },
  supplementModalSubmitBtn: {
    flex: 1,
    minHeight: 52,
    backgroundColor: THEME.colors.emergency.main,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: 14,
    ...THEME.shadows.emergency,
  },
  modalSubmitText: {
    color: '#FFFFFF',
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
  },
  supplementModalSubmitText: {
    color: '#FFFFFF',
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
  },
  imageButtonRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pickImageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.primary.bg,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 8,
  },
  disabledButton: {
    opacity: 0.5,
  },
  pickImageText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  previewContainer: {
    marginTop: 10,
    marginRight: 8,
    position: 'relative',
    width: 80,
    height: 80,
  },
  selectedEvidenceCount: {
    marginTop: 8,
    fontSize: 12,
    color: THEME.colors.text.secondary,
    fontWeight: '600',
  },
  selectedEvidenceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    paddingRight: 8,
  },
  existingEvidenceSection: {
    marginBottom: 12,
  },
  uploadedBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    right: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    borderRadius: 6,
    paddingVertical: 2,
    alignItems: 'center',
  },
  uploadedBadgeText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
  },
  previewImage: {
    width: 80,
    height: 80,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  videoPreview: {
    width: 80,
    height: 80,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    backgroundColor: THEME.colors.primary.bg,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 6,
  },
  videoPreviewText: {
    marginTop: 5,
    fontSize: 9,
    color: THEME.colors.text.secondary,
    textAlign: 'center',
  },
  removeImageBtn: {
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
  uploadedImagesCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  outcomePanel: { marginTop: 12 },
  outcomeToggle: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 44, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 12,
    backgroundColor: THEME.colors.primary.bg, borderColor: THEME.colors.primary.border, borderWidth: 1,
  },
  outcomeTitle: { flexShrink: 1, textAlign: 'center', fontWeight: '700', fontSize: 13, color: THEME.colors.primary.dark },
  outcomeOptions: { marginTop: 8, gap: 8 },
  outcomeHint: { color: THEME.colors.text.secondary, fontSize: 12, lineHeight: 18 },
  outcomeRow: { flexDirection: 'row', gap: 8 },
  outcomeAction: {
    flex: 1, minHeight: 44, padding: 6, borderRadius: 10, borderWidth: 1,
    borderColor: THEME.colors.surface.divider, flexDirection: 'row', gap: 5,
    alignItems: 'center', justifyContent: 'center',
  },
  outcomeActionText: { flexShrink: 1, textAlign: 'center', fontWeight: '700', fontSize: 13, color: THEME.colors.text.secondary },
  outcomeSafe: { backgroundColor: THEME.colors.success.bg, borderColor: THEME.colors.success.border },
  outcomeSafeText: { color: THEME.colors.success.dark },
  evidenceTabs: {
    flexDirection: 'row', marginTop: 10, padding: 3, gap: 3,
    borderRadius: 12, backgroundColor: '#E2E8F0',
  },
  evidenceTab: {
    flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 40,
    paddingVertical: 8, paddingHorizontal: 4, borderRadius: 9,
  },
  evidenceTabActive: { backgroundColor: THEME.colors.surface.card, ...THEME.shadows.sm },
  evidenceTabLabel: { textAlign: 'center', fontSize: 13, fontWeight: '700', color: THEME.colors.text.secondary },
  evidenceTabSelected: { color: THEME.colors.primary.main },
  uploadedImagesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  uploadedImagesTitle: {
    marginLeft: 8,
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    letterSpacing: 0.5,
  },
  imageViewerOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  inlineImageViewerOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.94)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    zIndex: 50,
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
  recoveryLinkBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 14,
    paddingVertical: 8,
  },
  recoveryLinkText: {
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.primary.main,
    fontWeight: '600',
  },
});
