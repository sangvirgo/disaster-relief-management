import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Switch,
  Alert,
  ActivityIndicator,
  Image,
  Platform,
  ScrollView,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useRouter } from 'expo-router';
import { useAuthStore } from '../../../store/authStore';
import { goBackOrHome } from '../../../navigation/back';
import { queueTrackingCodeForNavigation } from '../../../navigation/trackingCodeHandoff';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import { FormFieldError } from '../../../components/common/FormFieldError';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { SingleChoicePicker } from '../../../components/common/SingleChoicePicker';
import type { SingleChoiceOption } from '../../../components/common/SingleChoicePicker';
import { RequiredAsterisk } from '../../../components/common/RequiredAsterisk';
import { useLocation } from '../../../hooks/useLocation';
import { INCIDENT_CATEGORIES } from '../../../constants/labels';
import { IncidentCategoryCode, CreateSOSPayload } from '../../../types/api';
import { ResponseApi } from '../../../api/responseApi';
import { getApiErrorMessage, getApiFieldErrors, isApiErrorCode } from '../../../api/client';
import { PendingSOSCommand, StorageService } from '../../../utils/secureStore';
import { THEME } from '../../../constants/theme';
import { getPhoneFormatError, normalizePhone } from '../../../utils/formValidation';
import { reverseGeocodeCoordinates } from '../../../utils/locationGeocoding';
import { LocationPickerModal } from '../../../components/common/LocationPickerModal';
import { CopyableInfoModal } from '../../../components/common/CopyableInfoModal';
import { MediaPickerButton } from '../../../components/common/MediaPickerButton';
import { SosWeatherCard } from '../components/SosWeatherCard';
import { getEvidenceSizeLimitBytes, getSupportedEvidenceMimeType } from '../../../utils/evidence';
import {
  MapPin,
  AlertTriangle,
  Users,
  Send,
  RefreshCw,
  Map,
  Compass,
  Trash2,
  AlertCircle,
  ImageIcon,
  Video,
  X,
} from 'lucide-react-native';

const MAX_EVIDENCE_FILES = 5;

const INCIDENT_CATEGORY_CODES: IncidentCategoryCode[] = [
  'FLOOD', 'TRAPPED', 'LANDSLIDE', 'STORM', 'MEDICAL', 'FIRE', 'OTHER',
];
const INCIDENT_CATEGORY_OPTIONS: SingleChoiceOption<IncidentCategoryCode>[] = INCIDENT_CATEGORY_CODES.map((value) => ({
  value,
  label: INCIDENT_CATEGORIES[value]?.label || value,
  description: INCIDENT_CATEGORIES[value]?.desc,
}));

const SELF_SOS_FIELD_ALIASES: Record<string, string> = {
  'location.coordinates': 'location',
  'location.accuracy_m': 'location',
  location: 'location',
  people_affected: 'peopleAffected',
  children_count: 'vulnerableCounts',
  elderly_count: 'vulnerableCounts',
  needs_rescue: 'needs',
  needs_relief_supplies: 'needs',
  relief_items_text: 'reliefItemsText',
  reporter_contact_phone: 'reporterPhone',
  description: 'description',
};

export const CreateSOSScreen: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const router = useRouter();
  const actorId = useAuthStore((state) => state.user?.id ?? null);
  const isAuthenticated = actorId !== null;
  const {
    location,
    loading: locationLoading,
    errorMsg: locationError,
    refreshLocation,
    setManualLocation,
    setLocationSnapshot,
  } = useLocation();

  const [selectedCategory, setSelectedCategory] = useState<IncidentCategoryCode>('FLOOD');
  const [peopleAffected, setPeopleAffected] = useState<string>('');
  const [childrenCount, setChildrenCount] = useState<string>('');
  const [elderlyCount, setElderlyCount] = useState<string>('');
  const [declaredDanger, setDeclaredDanger] = useState<boolean>(false);
  const [needsRescue, setNeedsRescue] = useState(true);
  const [needsRelief, setNeedsRelief] = useState(false);
  const [reliefItemsText, setReliefItemsText] = useState('');
  const [reporterName, setReporterName] = useState<string>('');
  const [reporterPhone, setReporterPhone] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [formErrors, setFormErrors] = useState<Record<string, string | undefined>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isMapModalVisible, setIsMapModalVisible] = useState<boolean>(false);
  const [locationNote, setLocationNote] = useState<string>('');
  const [locationAreaResult, setLocationAreaResult] = useState<{
    coordinatesKey: string;
    address: string | null;
  } | null>(null);
  const [pendingCommand, setPendingCommand] = useState<PendingSOSCommand | null>(null);
  const [restoringPending, setRestoringPending] = useState<boolean>(true);
  const [submissionSuccess, setSubmissionSuccess] = useState<{
    trackingCode: string;
  } | null>(null);
  const [selectedEvidence, setSelectedEvidence] = useState<ImagePicker.ImagePickerAsset[]>([]);

  const longitude = location?.coordinates[0] ?? null;
  const latitude = location?.coordinates[1] ?? null;
  const coordinatesKey = longitude === null || latitude === null
    ? null
    : `${longitude},${latitude}`;

  useEffect(() => {
    if (
      coordinatesKey === null ||
      longitude === null ||
      latitude === null ||
      locationAreaResult?.coordinatesKey === coordinatesKey
    ) return;

    let isCurrentLocation = true;
    void reverseGeocodeCoordinates(longitude, latitude)
      .then((address) => {
        if (isCurrentLocation) setLocationAreaResult({ coordinatesKey, address });
      })
      .catch(() => {
        if (isCurrentLocation) setLocationAreaResult({ coordinatesKey, address: null });
      });

    return () => {
      isCurrentLocation = false;
    };
  }, [coordinatesKey, latitude, locationAreaResult?.coordinatesKey, longitude]);

  const isResolvingLocationArea = Boolean(
    coordinatesKey && locationAreaResult?.coordinatesKey !== coordinatesKey,
  );
  const locationArea = locationAreaResult?.coordinatesKey === coordinatesKey
    ? locationAreaResult.address
    : null;

  const addSelectedEvidence = (assets: ImagePicker.ImagePickerAsset[]) => {
    const remaining = Math.max(0, MAX_EVIDENCE_FILES - selectedEvidence.length);
    if (remaining <= 0) {
      Alert.alert('Đã đủ số tệp', `Mỗi yêu cầu chỉ đính kèm tối đa ${MAX_EVIDENCE_FILES} ảnh/video.`);
      return;
    }
    const valid: ImagePicker.ImagePickerAsset[] = [];
    for (const asset of assets.slice(0, remaining)) {
      const mimeType = getSupportedEvidenceMimeType(asset);
      if (!mimeType) {
        Alert.alert('Định dạng chưa hỗ trợ', 'Chỉ hỗ trợ ảnh JPEG, PNG hoặc video MP4.');
        continue;
      }
      if (asset.fileSize !== undefined && asset.fileSize > getEvidenceSizeLimitBytes(mimeType)) {
        Alert.alert(
          'Tệp quá lớn',
          mimeType === 'video/mp4'
            ? 'Video MP4 phải có dung lượng không quá 50 MB.'
            : 'Ảnh phải có dung lượng không quá 10 MB.',
        );
        continue;
      }
      valid.push(asset);
    }
    if (valid.length > 0) {
      setSelectedEvidence((prev) => [...prev, ...valid].slice(0, MAX_EVIDENCE_FILES));
    }
  };

  const pickEvidenceFromLibrary = async () => {
    const remaining = Math.max(0, MAX_EVIDENCE_FILES - selectedEvidence.length);
    if (remaining <= 0) {
      Alert.alert('Đã đủ số tệp', `Mỗi yêu cầu chỉ đính kèm tối đa ${MAX_EVIDENCE_FILES} ảnh/video.`);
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
        selectionLimit: remaining,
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

  const headcountError = (value: string) => {
    if (value.length > 5) return 'Số người cần cứu nạn không được vượt quá 5 ký tự.';
    const text = value.trim();
    if (!text) return undefined;
    const amount = Number(text);
    if (!/^\d+$/.test(text) || !Number.isInteger(amount) || amount < 1 || amount > 10000) {
      return 'Nhập số nguyên từ 1 đến 10.000; để trống nếu chưa rõ.';
    }
    return undefined;
  };
  const vulnerableCountsError = (childrenValue: string, elderlyValue: string, totalValue: string) => {
    if (childrenValue.length > 5 || elderlyValue.length > 5) return 'Số trẻ em và người cao tuổi không được vượt quá 5 ký tự.';
    const childrenText = childrenValue.trim();
    const elderlyText = elderlyValue.trim();
    const totalText = totalValue.trim();
    const children = childrenText ? Number(childrenText) : null;
    const elderly = elderlyText ? Number(elderlyText) : null;
    if ((childrenText && (!/^\d+$/.test(childrenText) || !Number.isInteger(children) || (children as number) < 0 || (children as number) > 10000)) ||
      (elderlyText && (!/^\d+$/.test(elderlyText) || !Number.isInteger(elderly) || (elderly as number) < 0 || (elderly as number) > 10000))) {
      return 'Số trẻ em và người cao tuổi phải là số nguyên từ 0 đến 10.000.';
    }
    const total = totalText ? Number(totalText) : null;
    if (total !== null && Number.isInteger(total) && total >= 1 && (children ?? 0) + (elderly ?? 0) > total) {
      return 'Tổng số trẻ em và người cao tuổi không được lớn hơn tổng số người.';
    }
    return undefined;
  };
  const reporterPhoneError = (value: string) => {
    if (value.length > 32) return 'Số điện thoại không được vượt quá 32 ký tự.';
    if (!value.trim()) return isAuthenticated ? undefined : 'Số điện thoại là bắt buộc khi gửi SOS ẩn danh.';
    return getPhoneFormatError(value);
  };
  const descriptionError = (value: string, note = locationNote) => {
    const combined = [note ? `[Vị trí: ${note}]` : '', value.trim()].filter(Boolean).join(' ');
    return value.length > 2000 || combined.length > 2000
      ? 'Mô tả và ghi chú vị trí không được vượt quá 2.000 ký tự.'
      : undefined;
  };
  const reliefItemsError = (value: string) => value.length > 500
    ? 'Mô tả nhu yếu phẩm không được vượt quá 500 ký tự.'
    : undefined;

  useEffect(() => {
    let mounted = true;
    StorageService.getPendingSOS(actorId)
      .then((pending) => {
        if (!mounted || !pending) return;
        setPendingCommand(pending);
        setSelectedCategory(pending.payload.incident_category_code);
        setPeopleAffected(pending.payload.people_affected == null ? '' : String(pending.payload.people_affected));
        setChildrenCount(pending.payload.children_count == null ? '' : String(pending.payload.children_count));
        setElderlyCount(pending.payload.elderly_count == null ? '' : String(pending.payload.elderly_count));
        setDeclaredDanger(Boolean(pending.payload.reporter_declared_danger));
        setNeedsRescue(pending.payload.needs_rescue ?? true);
        setNeedsRelief(Boolean(pending.payload.needs_relief_supplies));
        setReliefItemsText(pending.payload.relief_items_text || '');
        setReporterName(pending.payload.reporter_name || '');
        setReporterPhone(pending.payload.reporter_contact_phone || '');
        const savedDescription = pending.payload.description || '';
        const locationNoteMatch = savedDescription.match(/^\[Vị trí: ([\s\S]*?)\](?:\s+|$)/);
        setLocationNote(locationNoteMatch?.[1] || '');
        setDescription(locationNoteMatch ? savedDescription.slice(locationNoteMatch[0].length) : savedDescription);
        setLocationSnapshot(pending.payload.location);
      })
      .catch(() => {
        if (mounted) Alert.alert('Không thể khôi phục yêu cầu', 'Không đọc được bản gửi đang chờ trên thiết bị. Vui lòng thử khởi động lại ứng dụng.');
      })
      .finally(() => mounted && setRestoringPending(false));
    return () => { mounted = false; };
  }, [actorId, setLocationSnapshot]);

  const handleConfirmManualLocation = (
    coords: [number, number],
    note?: string,
    detectedAddress?: string,
  ) => {
    setManualLocation(coords[0], coords[1]);
    if (detectedAddress) {
      setLocationAreaResult({ coordinatesKey: `${coords[0]},${coords[1]}`, address: detectedAddress });
    }
    const nextLocationNote = note ?? '';
    setLocationNote(nextLocationNote);
    setFormErrors((current) => ({
      ...current,
      location: undefined,
      description: descriptionError(description, nextLocationNote),
    }));
  };

  const combinedDescription = [locationNote ? `[Vị trí: ${locationNote}]` : '', description.trim()]
    .filter(Boolean).join(' ');
  const submitDisabled = isSubmitting || restoringPending || Boolean(descriptionError(description)) ||
    Boolean(headcountError(peopleAffected)) || Boolean(vulnerableCountsError(childrenCount, elderlyCount, peopleAffected)) ||
    Boolean(needsRelief && reliefItemsError(reliefItemsText)) ||
    Boolean(reporterPhoneError(reporterPhone)) ||
    (!pendingCommand && (!location || (!needsRescue && !needsRelief)));

  const handleDiscardPending = () => {
    Alert.alert(
      'Hủy bản gửi đang chờ?',
      'Bạn có chắc muốn xóa bản gửi chưa hoàn tất này để bắt đầu soạn yêu cầu cứu nạn mới?',
      [
        { text: 'Giữ lại', style: 'cancel' },
        {
          text: 'Xóa & Tạo mới',
          style: 'destructive',
          onPress: async () => {
            try {
              await StorageService.clearPendingSOS(actorId);
              setPendingCommand(null);
              setSelectedCategory('FLOOD');
              setPeopleAffected('');
              setChildrenCount('');
              setElderlyCount('');
              setDeclaredDanger(false);
              setNeedsRescue(true);
              setNeedsRelief(false);
              setReliefItemsText('');
              setReporterName('');
              setReporterPhone('');
              setDescription('');
              setLocationNote('');
              refreshLocation();
            } catch {
              Alert.alert('Lỗi', 'Không thể xóa bản lưu tạm.');
            }
          },
        },
      ]
    );
  };

  const handleSubmit = async () => {
    const errors: Record<string, string> = {};
    if (!pendingCommand && !location) errors.location = 'Hãy lấy GPS hoặc ghim và xác nhận vị trí hiện trường.';
    const headcountText = peopleAffected.trim();
    const headcount = headcountText ? Number(headcountText) : null;
    const headcountValidationError = headcountError(headcountText);
    if (!pendingCommand && headcountValidationError) errors.peopleAffected = headcountValidationError;
    const childrenText = childrenCount.trim();
    const elderlyText = elderlyCount.trim();
    const children = childrenText === '' ? null : Number(childrenText);
    const elderly = elderlyText === '' ? null : Number(elderlyText);
    const vulnerableValidationError = vulnerableCountsError(childrenText, elderlyText, headcountText);
    if (!pendingCommand && vulnerableValidationError) errors.vulnerableCounts = vulnerableValidationError;
    if (!pendingCommand && !needsRescue && !needsRelief) errors.needs = 'Chọn cần cứu hộ, cần hàng cứu trợ hoặc cả hai.';
    const normalizedPhone = normalizePhone(reporterPhone);
    const phoneValidationError = reporterPhoneError(reporterPhone);
    if (!pendingCommand && phoneValidationError) errors.reporterPhone = phoneValidationError;
    const descriptionValidationError = descriptionError(description);
    if (!pendingCommand && descriptionValidationError) errors.description = descriptionValidationError;
    const suppliesValidationError = needsRelief ? reliefItemsError(reliefItemsText) : undefined;
    if (!pendingCommand && suppliesValidationError) errors.reliefItemsText = suppliesValidationError;

    setFormErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    setIsSubmitting(true);
    try {
      const payload: CreateSOSPayload = pendingCommand?.payload || {
        incident_category_code: selectedCategory,
        description: combinedDescription || undefined,
        people_affected: headcount,
        ...(children === null ? {} : { children_count: children }),
        ...(elderly === null ? {} : { elderly_count: elderly }),
        reporter_name: reporterName.trim().normalize('NFC') || undefined,
        reporter_contact_phone: normalizedPhone || undefined,
        reporter_declared_danger: declaredDanger,
        needs_rescue: needsRescue,
        needs_relief_supplies: needsRelief,
        relief_items_text: needsRelief ? reliefItemsText.trim() || undefined : undefined,
        location: location!,
      };

      // Lưu khóa idempotency và bí mật retry chỉ cho khách trước khi gửi để xử lý timeout an toàn.
      const command = pendingCommand || await StorageService.getOrCreatePendingSOS(payload, actorId);
      setPendingCommand(command);
      if ((useAuthStore.getState().user?.id ?? null) !== actorId) return;
      const response = await ResponseApi.createSelfSOS(command.payload, command.trackingSecret, command.idempotencyKey);

      await StorageService.clearPendingSOS(actorId);
      setPendingCommand(null);

      // Tải lên các ảnh/video minh chứng đã chọn ngay sau khi tạo yêu cầu thành công.
      if (selectedEvidence.length > 0 && response.id) {
        let failedCount = 0;
        for (const asset of selectedEvidence) {
          const mimeType = getSupportedEvidenceMimeType(asset);
          if (!mimeType) continue;
          const fallbackExt = mimeType === 'video/mp4' ? '.mp4' : mimeType === 'image/png' ? '.png' : '.jpg';
          try {
            await ResponseApi.uploadEvidence(
              response.id,
              {
                uri: asset.uri,
                name: asset.fileName || `sos-evidence-${Date.now()}${fallbackExt}`,
                type: mimeType,
              },
              response.tracking_code,
            );
          } catch {
            failedCount += 1;
          }
        }
        setSelectedEvidence([]);
        if (failedCount > 0) {
          Alert.alert(
            'Đã gửi yêu cầu cứu nạn',
            `Yêu cầu đã được tiếp nhận nhưng ${failedCount} tệp minh chứng chưa tải lên được. Bạn có thể bổ sung thêm trong mục Tra cứu tiến độ.`,
          );
        }
      }

      setSubmissionSuccess({
        trackingCode: response.tracking_code,
      });
    } catch (error: any) {
      const serverFieldErrors = getApiFieldErrors(error, SELF_SOS_FIELD_ALIASES);
      const hasServerFieldErrors = Object.keys(serverFieldErrors).length > 0;
      if (hasServerFieldErrors) {
        setFormErrors((current) => ({ ...current, ...serverFieldErrors }));
      }

      if (error instanceof Error && error.message === 'PENDING_SOS_MUST_BE_RESUMED') {
        Alert.alert('Có yêu cầu đang chờ xác nhận', 'Ứng dụng giữ nguyên nội dung và khóa của lần gửi trước để tránh tạo SOS trùng. Hãy khôi phục nội dung cũ hoặc chờ kết nối rồi gửi lại.');
      } else if (error instanceof Error && error.message === 'PENDING_COMMAND_TOO_LARGE') {
        Alert.alert('Bản gửi quá dài', 'Không thể lưu an toàn để bảo đảm gửi lại đúng một lần. Hãy rút gọn mô tả rồi thử lại.');
      } else if (isApiErrorCode(error, 'VALIDATION_FAILED')) {
        try {
          await StorageService.clearPendingSOS(actorId);
          setPendingCommand(null);
          if (!hasServerFieldErrors) {
            Alert.alert(
              'Yêu cầu chưa được gửi',
              'Hệ thống từ chối dữ liệu của bản gửi trước. Nội dung vẫn còn trên biểu mẫu để bạn chỉnh sửa rồi gửi lại.',
            );
          }
        } catch {
          Alert.alert('Không thể gửi yêu cầu', getApiErrorMessage(error, 'Đã có lỗi xảy ra.'));
        }
      } else if (!hasServerFieldErrors) {
        Alert.alert('Không thể gửi yêu cầu', getApiErrorMessage(error, 'Đã có lỗi xảy ra. Bản gửi được giữ lại để bạn thử lại an toàn.'));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const content = (
    <>
      {/* Cảnh báo khi có bản lưu pending từ lần gửi trước */}
      {pendingCommand ? (
        <View style={styles.pendingBanner}>
          <View style={styles.pendingBannerHeader}>
            <AlertCircle size={18} color={THEME.colors.warning.dark} />
            <Text style={styles.pendingBannerTitle}>Có bản gửi cứu nạn chưa hoàn tất</Text>
          </View>
          <Text style={styles.pendingBannerDesc}>
            Nội dung đã lưu được khóa để lần gửi lại giữ nguyên dữ liệu và mã chống trùng. Bấm Gửi tiếp để thử lại hoặc xóa bản cũ để soạn yêu cầu mới.
          </Text>
          <TouchableOpacity
            style={styles.discardPendingBtn}
            onPress={handleDiscardPending}
            activeOpacity={0.8}
          >
            <Trash2 size={14} color={THEME.colors.emergency.main} />
            <Text style={styles.discardPendingText}>Xóa bản cũ & Soạn yêu cầu mới</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View pointerEvents={pendingCommand || restoringPending ? 'none' : 'auto'}>
      {/* 1. TỌA ĐỘ VỊ TRÍ HIỆN TRƯỜNG */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <MapPin size={20} color={THEME.colors.emergency.main} />
          <Text style={styles.cardTitle}>VỊ TRÍ HIỆN TRƯỜNG CỦA BẠN <RequiredAsterisk /></Text>
          {location && (
            <View
              style={[
                styles.sourceBadge,
                location.source === 'MANUAL_PIN' ? styles.sourceBadgeManual : styles.sourceBadgeGps,
              ]}
            >
              <Text
                style={[
                  styles.sourceBadgeText,
                  location.source === 'MANUAL_PIN' ? styles.sourceBadgeTextManual : styles.sourceBadgeTextGps,
                ]}
              >
                {location.source === 'MANUAL_PIN' ? 'Ghim thủ công' : 'Vệ tinh GPS'}
              </Text>
            </View>
          )}
        </View>

        {locationLoading ? (
          <View style={styles.locationLoadingBox}>
            <View style={styles.locationLoadingRow}>
              <ActivityIndicator size="small" color={THEME.colors.primary.main} />
              <Text style={styles.locationLoadingText}>Đang dò tìm tọa độ GPS chính xác...</Text>
            </View>
            <TouchableOpacity
              style={styles.pickMapFastBtn}
              onPress={() => {
                if (!location) setFormErrors((current) => ({ ...current, location: 'Vị trí hiện trường là bắt buộc.' }));
                setIsMapModalVisible(true);
              }}
              activeOpacity={0.8}
            >
              <Map size={16} color={THEME.colors.emergency.main} />
              <Text style={styles.pickMapFastText}>Hoặc ghim vị trí trên bản đồ ngay</Text>
            </TouchableOpacity>
          </View>
        ) : location ? (
          <View style={styles.locationInfoBox}>
            <View style={styles.locationAreaRow}>
              {isResolvingLocationArea ? (
                <ActivityIndicator size="small" color={THEME.colors.primary.main} />
              ) : (
                <Compass size={16} color={THEME.colors.primary.main} />
              )}
              <Text style={styles.coordinatesText}>
                {isResolvingLocationArea
                  ? 'Đang xác định địa bàn hiện tại...'
                  : locationArea || (location.source === 'MANUAL_PIN'
                    ? 'Đã ghim vị trí trên bản đồ'
                    : 'Đã xác định vị trí của bạn')}
              </Text>
            </View>
            <Text style={styles.accuracyText}>
              {location.source === 'GPS'
                ? `Vị trí GPS tự động (sai số khoảng ±${location.accuracy_m}m)`
                : 'Đã ghim thủ công chính xác trên bản đồ'}
            </Text>
            {locationNote ? (
              <Text style={styles.locationNoteDisplay}>Ghi chú: {locationNote}</Text>
            ) : null}

            {/* Hàng nút bấm chọn lại vị trí */}
            <View style={styles.locationActionRow}>
              <TouchableOpacity
                style={styles.actionBtnSecondary}
                onPress={() => {
                  if (!location) setFormErrors((current) => ({ ...current, location: 'Vị trí hiện trường là bắt buộc.' }));
                  setIsMapModalVisible(true);
                }}
                activeOpacity={0.8}
              >
                <MapPin size={15} color={THEME.colors.primary.main} />
                <Text style={styles.actionBtnText}>
                  {location.source === 'MANUAL_PIN' ? 'Chỉnh lại ghim' : 'Ghim lại trên bản đồ'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.actionBtnGhost}
                onPress={refreshLocation}
                activeOpacity={0.8}
              >
                <RefreshCw size={14} color={THEME.colors.text.secondary} />
                <Text style={styles.actionBtnGhostText}>Lấy lại GPS</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={styles.locationErrorBox}>
            <Text style={styles.errorText}>
              {locationError || 'Không thể bắt được vị trí GPS tự động.'}
            </Text>
            <View style={styles.errorActionRow}>
              <TouchableOpacity
                style={styles.errorPinMapBtn}
                onPress={() => {
                  if (!location) setFormErrors((current) => ({ ...current, location: 'Vị trí hiện trường là bắt buộc.' }));
                  setIsMapModalVisible(true);
                }}
                activeOpacity={0.8}
              >
                <MapPin size={16} color="#FFFFFF" />
                <Text style={styles.errorPinMapText}>Ghim vị trí trên bản đồ</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.retryLocationBtn}
                onPress={refreshLocation}
                activeOpacity={0.8}
              >
                <RefreshCw size={15} color={THEME.colors.primary.main} />
                <Text style={styles.retryLocationText}>Thử lại GPS</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
        <FormFieldError message={!location ? formErrors.location : undefined} />
      </View>

      <SosWeatherCard point={location ? {
        latitude: location.coordinates[1],
        longitude: location.coordinates[0],
      } : null} />

      {/* Modal Ghim Vị Trí Trên Bản Đồ */}
      <LocationPickerModal
        visible={isMapModalVisible && !pendingCommand && !restoringPending}
        initialCoordinates={location ? location.coordinates : undefined}
        initialAddressNote={locationNote}
        title="Ghim Vị Trí Cứu Nạn"
        confirmButtonText="Xác nhận vị trí hiện trường"
        onClose={() => setIsMapModalVisible(false)}
        onConfirm={handleConfirmManualLocation}
      />

      {/* 2. CHỌN LOẠI THIÊN TAI / SỰ CỐ */}
      <View style={styles.card}>
        <SingleChoicePicker
          label="Loại sự cố / thiên tai đang gặp"
          value={selectedCategory}
          options={INCIDENT_CATEGORY_OPTIONS}
          onChange={setSelectedCategory}
          required
        />
      </View>

      {/* 3. SỐ NGƯỜI CẦN CỨU & NGUY CƠ TÍNH MẠNG */}
      <View style={styles.card}>
        <View style={styles.peopleCountHeading}>
          <Users size={18} color={THEME.colors.text.secondary} />
          <Text style={styles.peopleCountHeadingText}>Số người cần cứu nạn</Text>
        </View>
        <View style={styles.peopleCountFields}>
          <CompactTextInput
            label="Tổng số người"
            accessibilityLabel="Tổng số người cần cứu nạn"
            containerStyle={styles.peopleCountTotalField}
            style={styles.peopleCountInput}
            value={peopleAffected}
            onChangeText={(value) => {
              setPeopleAffected(value);
              setFormErrors((current) => ({
                ...current,
                peopleAffected: headcountError(value),
                vulnerableCounts: vulnerableCountsError(childrenCount, elderlyCount, value),
              }));
            }}
            keyboardType="number-pad"
            maxLength={6}
            placeholder="Chưa rõ"
            placeholderTextColor={THEME.colors.text.muted}
          />
          <View style={styles.peopleCountSubGrid}>
            <CompactTextInput
              label="Trẻ em"
              accessibilityLabel="Số trẻ em cần cứu nạn"
              containerStyle={styles.peopleCountSubField}
              style={styles.peopleCountInput}
              value={childrenCount}
              onChangeText={(value) => {
                setChildrenCount(value);
                setFormErrors((current) => ({
                  ...current,
                  vulnerableCounts: vulnerableCountsError(value, elderlyCount, peopleAffected),
                }));
              }}
              keyboardType="number-pad"
              maxLength={6}
              placeholder="Chưa rõ"
              placeholderTextColor={THEME.colors.text.muted}
            />
            <CompactTextInput
              label="Người cao tuổi"
              accessibilityLabel="Số người cao tuổi cần cứu nạn"
              containerStyle={styles.peopleCountSubField}
              style={styles.peopleCountInput}
              value={elderlyCount}
              onChangeText={(value) => {
                setElderlyCount(value);
                setFormErrors((current) => ({
                  ...current,
                  vulnerableCounts: vulnerableCountsError(childrenCount, value, peopleAffected),
                }));
              }}
              keyboardType="number-pad"
              maxLength={6}
              placeholder="Chưa rõ"
              placeholderTextColor={THEME.colors.text.muted}
            />
          </View>
        </View>
        <FormFieldError message={formErrors.peopleAffected} />
        <FormFieldError message={formErrors.vulnerableCounts} />

        <Text style={styles.inputLabel}>Chọn ít nhất một nhu cầu hỗ trợ <RequiredAsterisk /></Text>
        <View style={styles.dangerToggleRow}>
          <View style={styles.dangerLabelBox}>
            <AlertTriangle size={20} color={THEME.colors.emergency.main} />
            <View style={{ marginLeft: 8, flex: 1 }}>
              <Text style={styles.dangerTitle}>Cần đội cứu hộ</Text>
            </View>
          </View>
          <Switch value={needsRescue} onValueChange={(value) => {
            setNeedsRescue(value);
            setFormErrors((current) => ({
              ...current,
              needs: !value && !needsRelief ? 'Chọn ít nhất một nhu cầu hỗ trợ.' : undefined,
            }));
          }} />
        </View>

        <View style={styles.dangerToggleRow}>
          <View style={styles.dangerLabelBox}>
            <AlertCircle size={20} color={THEME.colors.primary.main} />
            <View style={{ marginLeft: 8, flex: 1 }}>
              <Text style={styles.dangerTitle}>Cần hàng cứu trợ</Text>
            </View>
          </View>
          <Switch value={needsRelief} onValueChange={(value) => {
            setNeedsRelief(value);
            setFormErrors((current) => ({
              ...current,
              needs: !value && !needsRescue ? 'Chọn ít nhất một nhu cầu hỗ trợ.' : undefined,
            }));
          }} />
        </View>
        <FormFieldError message={formErrors.needs} />

        {needsRelief ? (
          <View style={styles.inputGroup}>
            <CompactTextInput
              label="Nhu yếu phẩm cần hỗ trợ"
              style={[styles.textInput, styles.textArea]}
              value={reliefItemsText}
              onChangeText={(value) => {
                setReliefItemsText(value);
                setFormErrors((current) => ({ ...current, reliefItemsText: reliefItemsError(value) }));
              }}
              placeholder="Ví dụ: nước sạch, thức ăn, thuốc men"
              placeholderTextColor={THEME.colors.text.muted}
              maxLength={501}
              multiline
              numberOfLines={3}
              editable={!pendingCommand && !restoringPending}
            />
            <FormFieldError message={formErrors.reliefItemsText} />
            <Text style={styles.fieldHint}>Chỉ mô tả loại hàng cần thiết; không nhập số lượng hàng hóa.</Text>
          </View>
        ) : null}

        {/* Nút bật cờ nguy hiểm tính mạng */}
        <View style={styles.dangerToggleRow}>
          <View style={styles.dangerLabelBox}>
            <AlertTriangle size={20} color={THEME.colors.emergency.main} />
            <View style={{ marginLeft: 8, flex: 1 }}>
              <Text style={styles.dangerTitle}>Nguy cơ đe dọa tính mạng tức thời</Text>
              <Text style={styles.dangerSubtitle}>Nước dâng nóc nhà, chấn thương nặng, sạt lở sát vách</Text>
            </View>
          </View>
          <Switch
            value={declaredDanger}
            onValueChange={setDeclaredDanger}
            trackColor={{ false: '#CBD5E1', true: THEME.colors.emergency.light }}
            thumbColor={declaredDanger ? THEME.colors.emergency.main : '#FFFFFF'}
          />
        </View>
      </View>

      {/* 4. THÔNG TIN LIÊN HỆ & MÔ TẢ */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>THÔNG TIN LIÊN LẠC</Text>

        <View style={styles.inputGroup}>
          <CompactTextInput
            label="Số điện thoại của bạn"
            required={!isAuthenticated}
            style={styles.textInput}
            placeholder="0912 345 678"
            placeholderTextColor={THEME.colors.text.muted}
            value={reporterPhone}
            onChangeText={(value) => {
              setReporterPhone(value);
              setFormErrors((current) => ({ ...current, reporterPhone: reporterPhoneError(value) }));
            }}
            keyboardType="phone-pad"
            maxLength={33}
          />
          <FormFieldError message={formErrors.reporterPhone} />
        </View>

        <View style={styles.inputGroup}>
          <CompactTextInput
            label="Mô tả chi tiết tình hình"
            style={[styles.textInput, styles.textArea]}
            placeholder="Ví dụ: Nước ngập ngang ngực, có 1 cụ già 80 tuổi và 1 trẻ nhỏ, đang ở trên gác xép..."
            placeholderTextColor={THEME.colors.text.muted}
            value={description}
            onChangeText={(value) => {
              setDescription(value);
              setFormErrors((current) => ({
                ...current,
                description: descriptionError(value),
              }));
            }}
            onBlur={() => {
              setFormErrors((current) => ({ ...current, description: descriptionError(description) }));
            }}
            multiline={true}
            numberOfLines={4}
            maxLength={2001}
          />
          <FormFieldError message={formErrors.description} />
        </View>
      </View>

      {/* 5. ẢNH / VIDEO MINH CHỨNG HIỆN TRƯỜNG (TÙY CHỌN) */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <ImageIcon size={18} color={THEME.colors.primary.main} />
          <Text style={styles.cardTitle}>ẢNH / VIDEO HIỆN TRƯỜNG (TÙY CHỌN)</Text>
          <Text style={styles.evidenceLimitText}>
            {selectedEvidence.length}/{MAX_EVIDENCE_FILES}
          </Text>
        </View>

        <MediaPickerButton
          onCapturePhoto={(asset) => addSelectedEvidence([asset])}
          onPickLibrary={pickEvidenceFromLibrary}
          label="Thêm ảnh / video hiện trường"
          subLabel="Chụp trực tiếp hoặc chọn từ thư viện"
          disabled={isSubmitting || selectedEvidence.length >= MAX_EVIDENCE_FILES}
        />

        {selectedEvidence.length > 0 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.evidencePreviewRow}
          >
            {selectedEvidence.map((asset, index) => {
              const isVideo = getSupportedEvidenceMimeType(asset) === 'video/mp4';
              return (
                <View key={`${asset.uri}-${index}`} style={styles.evidenceThumbBox}>
                  {isVideo ? (
                    <View style={styles.evidenceVideoThumb}>
                      <Video size={22} color="#FFFFFF" />
                      <Text style={styles.evidenceVideoLabel}>Video</Text>
                    </View>
                  ) : (
                    <Image source={{ uri: asset.uri }} style={styles.evidenceThumbImg} resizeMode="cover" />
                  )}
                  <TouchableOpacity
                    style={styles.evidenceRemoveBtn}
                    onPress={() => {
                      setSelectedEvidence((prev) => prev.filter((_, idx) => idx !== index));
                    }}
                    activeOpacity={0.8}
                  >
                    <X size={13} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              );
            })}
          </ScrollView>
        ) : null}
      </View>

      </View>

      {/* NÚT BẤM GỬI CỨU NẠN */}
      <TouchableOpacity
        style={[styles.submitButton, submitDisabled && styles.submitButtonDisabled]}
        onPress={handleSubmit}
        disabled={submitDisabled}
        activeOpacity={0.85}
      >
        {isSubmitting ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <>
            <Send size={20} color="#FFFFFF" />
            <Text style={styles.submitButtonText}>XÁC NHẬN GỬI YÊU CẦU CỨU NẠN</Text>
          </>
        )}
      </TouchableOpacity>

      {submissionSuccess ? (
        <CopyableInfoModal
          visible
          title="Đã gửi yêu cầu cứu nạn"
          description="Máy chủ đã ghi nhận yêu cầu. Điều phối viên sẽ xác minh thông tin trước khi điều phối lực lượng."
          helperText="Hãy lưu mã tra cứu để xem tiến độ và bổ sung thông tin sau này."
          credentials={[
            { key: 'tracking-code', label: 'Mã tra cứu', value: submissionSuccess.trackingCode },
          ]}
          onClose={() => setSubmissionSuccess(null)}
          primaryAction={{
            label: 'Theo dõi tiến độ',
            onPress: () => {
              const trackingCode = submissionSuccess.trackingCode;
              setSubmissionSuccess(null);
              queueTrackingCodeForNavigation(trackingCode);
              router.replace('/tracking');
            },
          }}
        />
      ) : null}
    </>
  );

  if (embedded) return content;

  return (
    <ScreenContainer
      title="Gửi Yêu Cầu Cứu Nạn"
      subtitle="Báo cho bản thân hoặc người thân gặp nạn"
      onBack={() => goBackOrHome(router)}
    >
      {content}
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  evidenceLimitText: {
    marginLeft: 'auto',
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.text.muted,
  },
  evidencePreviewRow: {
    paddingTop: 12,
    gap: 10,
  },
  evidenceThumbBox: {
    width: 78,
    height: 78,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  evidenceThumbImg: {
    width: '100%',
    height: '100%',
  },
  evidenceVideoThumb: {
    flex: 1,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  evidenceVideoLabel: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
  },
  evidenceRemoveBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTitle: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '800',
    color: THEME.colors.text.secondary,
    letterSpacing: 0.5,
    marginLeft: 6,
  },
  locationLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 10,
  },
  locationLoadingText: {
    marginLeft: 10,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.secondary,
  },
  locationInfoBox: {
    backgroundColor: THEME.colors.surface.background,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  coordinatesText: {
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  accuracyText: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    marginTop: 4,
  },
  locationAreaRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginTop: 8,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: THEME.colors.primary.bg,
  },
  locationAreaText: {
    flex: 1,
    fontSize: THEME.typography.fontSizes.xs,
    lineHeight: 18,
    color: THEME.colors.primary.dark,
  },
  pendingBanner: {
    backgroundColor: '#FEF3C7',
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#FCD34D',
  },
  pendingBannerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  pendingBannerTitle: {
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
    color: '#92400E',
    marginLeft: 6,
  },
  pendingBannerDesc: {
    fontSize: THEME.typography.fontSizes.xs,
    color: '#78350F',
    lineHeight: 18,
    marginBottom: 10,
  },
  discardPendingBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: THEME.colors.emergency.main,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  discardPendingText: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '700',
    color: THEME.colors.emergency.main,
    marginLeft: 6,
  },
  locationErrorBox: {
    backgroundColor: THEME.colors.emergency.bg,
    padding: 10,
    borderRadius: 8,
  },
  errorText: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.emergency.main,
  },
  retryLocationBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
  },
  retryLocationText: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.primary.main,
    fontWeight: '700',
    marginLeft: 4,
  },
  sourceBadge: {
    marginLeft: 'auto',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  sourceBadgeGps: {
    backgroundColor: THEME.colors.success.bg,
    borderWidth: 1,
    borderColor: THEME.colors.success.border,
  },
  sourceBadgeManual: {
    backgroundColor: THEME.colors.emergency.bg,
    borderWidth: 1,
    borderColor: THEME.colors.emergency.border,
  },
  sourceBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  sourceBadgeTextGps: {
    color: THEME.colors.success.dark,
  },
  sourceBadgeTextManual: {
    color: THEME.colors.emergency.dark,
  },
  locationLoadingBox: {
    paddingVertical: 6,
  },
  pickMapFastBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.emergency.bg,
    borderWidth: 1,
    borderColor: THEME.colors.emergency.border,
    paddingVertical: 8,
    borderRadius: 8,
    marginTop: 8,
  },
  pickMapFastText: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '700',
    color: THEME.colors.emergency.main,
    marginLeft: 6,
  },
  coordDisplayRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  locationNoteDisplay: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.primary.dark,
    backgroundColor: THEME.colors.primary.bg,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginTop: 6,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
  },
  locationActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 10,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  actionBtnSecondary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.primary.bg,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  actionBtnText: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '700',
    color: THEME.colors.primary.main,
    marginLeft: 4,
  },
  actionBtnGhost: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
  },
  actionBtnGhostText: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
    marginLeft: 4,
  },
  errorActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
  },
  errorPinMapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.emergency.main,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  errorPinMapText: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '700',
    color: '#FFFFFF',
    marginLeft: 4,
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
  peopleCountFields: {
    marginTop: 10,
    gap: 10,
  },
  peopleCountTotalField: {
    width: '100%',
  },
  peopleCountSubGrid: {
    flexDirection: 'row',
    gap: 10,
  },
  peopleCountSubField: {
    flex: 1,
  },
  inputLabel: {
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '600',
    color: THEME.colors.text.primary,
    marginLeft: 6,
  },
  fieldHint: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.muted,
    marginTop: 4,
  },
  peopleCountInput: {
    width: '100%',
    minHeight: 56,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 12,
    paddingHorizontal: 12,
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '600',
    color: THEME.colors.text.primary,
    backgroundColor: THEME.colors.surface.background,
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
  dangerSubtitle: {
    fontSize: 10,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  inputGroup: {
    marginTop: 12,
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
    minHeight: 80,
    textAlignVertical: 'top',
  },
  submitButton: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.emergency.main,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    marginBottom: 30,
    ...THEME.shadows.emergency,
  },
  submitButtonDisabled: {
    opacity: 0.6,
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontSize: THEME.typography.fontSizes.sm + 1,
    fontWeight: '800',
    marginLeft: 8,
    letterSpacing: 0.5,
  },
});
