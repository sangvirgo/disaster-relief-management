import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Switch,
  ActivityIndicator,
  Modal,
  Platform,
} from 'react-native';
import { Alert } from '../../../components/common/AppAlert';
import type * as ImagePicker from 'expo-image-picker';
import CommunityDateTimePicker from '@expo/ui/community/datetime-picker';
import { useRouter } from 'expo-router';
import { goBackOrHome } from '../../../navigation/back';
import { queueTrackingCodeForNavigation } from '../../../navigation/trackingCodeHandoff';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { SingleChoicePicker } from '../../../components/common/SingleChoicePicker';
import type { SingleChoiceOption } from '../../../components/common/SingleChoicePicker';
import { FormFieldError } from '../../../components/common/FormFieldError';
import { RequiredAsterisk } from '../../../components/common/RequiredAsterisk';
import { useAuthStore } from '../../../store/authStore';
import { INCIDENT_CATEGORIES, CONTACTABILITY_LABELS } from '../../../constants/labels';
import { IncidentCategoryCode, CreateProxySOSPayload, GeoLocation } from '../../../types/api';
import { ResponseApi } from '../../../api/responseApi';
import { getApiErrorMessage, getApiFieldErrors, isApiErrorCode } from '../../../api/client';
import { PendingProxySOSCommand, StorageService } from '../../../utils/secureStore';
import { THEME } from '../../../constants/theme';
import { getPhoneFormatError, normalizePhone } from '../../../utils/formValidation';
import { LocationPickerModal } from '../../../components/common/LocationPickerModal';
import { CopyableInfoModal } from '../../../components/common/CopyableInfoModal';
import { SosEvidenceField, uploadSosEvidence } from '../components/SosEvidenceField';
import { SosWeatherCard } from '../components/SosWeatherCard';
import {
  Users,
  MapPin,
  Send,
  AlertCircle,
  Clock,
  LogIn,
  Map,
  Trash2,
  CalendarDays,
  Check,
  X,
} from 'lucide-react-native';

type SituationPickerMode = 'date' | 'time';

const INCIDENT_CATEGORY_CODES: IncidentCategoryCode[] = [
  'FLOOD', 'TRAPPED', 'LANDSLIDE', 'STORM', 'MEDICAL', 'FIRE', 'OTHER',
];
const INCIDENT_CATEGORY_OPTIONS: SingleChoiceOption<IncidentCategoryCode>[] = INCIDENT_CATEGORY_CODES.map((value) => ({
  value,
  label: INCIDENT_CATEGORIES[value]?.label || value,
  description: INCIDENT_CATEGORIES[value]?.desc,
}));

const PROXY_SOS_FIELD_ALIASES: Record<string, string> = {
  'location.coordinates': 'location',
  'location.accuracy_m': 'location',
  location: 'location',
  people_affected: 'peopleAffected',
  children_count: 'vulnerableCounts',
  elderly_count: 'vulnerableCounts',
  needs_rescue: 'needs',
  needs_relief_supplies: 'needs',
  relief_items_text: 'reliefItemsText',
  relationship: 'relationship',
  information_source: 'informationSource',
  last_known_situation_at: 'lastKnownSituationAt',
  reporter_name: 'reporterName',
  reporter_contact_phone: 'reporterPhone',
  beneficiary_contact_phone: 'beneficiaryPhone',
  'alternate_contact.name': 'alternateContactName',
  'alternate_contact.phone': 'alternateContactPhone',
  description: 'description',
};

const formatLocalSituationDate = (value: string): string => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const hour = String(date.getHours()).padStart(2, '0');
  const minute = String(date.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${date.getFullYear()} · ${hour}:${minute}`;
};

export const ProxySOSScreen: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const router = useRouter();
  const { isAuthenticated, user } = useAuthStore();
  const actorId = user?.id ?? null;

  const [selectedCategory, setSelectedCategory] = useState<IncidentCategoryCode>('FLOOD');
  const [relationship, setRelationship] = useState<string>('');
  const [peopleAffected, setPeopleAffected] = useState<string>('');
  const [childrenCount, setChildrenCount] = useState<string>('');
  const [elderlyCount, setElderlyCount] = useState<string>('');
  const [declaredDanger, setDeclaredDanger] = useState(false);
  const [needsRescue, setNeedsRescue] = useState(true);
  const [needsRelief, setNeedsRelief] = useState(false);
  const [reliefItemsText, setReliefItemsText] = useState<string>('');
  const [householdLocation, setHouseholdLocation] = useState<GeoLocation | null>(null);
  const [householdAddressNote, setHouseholdAddressNote] = useState<string>('');
  const [informationSource, setInformationSource] = useState<string>('');
  const [lastKnownSituationAt, setLastKnownSituationAt] = useState<string>('');
  const [isSituationPickerVisible, setIsSituationPickerVisible] = useState<boolean>(false);
  const [situationPickerMode, setSituationPickerMode] = useState<SituationPickerMode>('date');
  const [draftSituationDate, setDraftSituationDate] = useState<Date>(new Date());
  const [reporterName, setReporterName] = useState('');
  const [reporterPhone, setReporterPhone] = useState('');
  const [beneficiaryPhone, setBeneficiaryPhone] = useState<string>('');
  const [alternateContactName, setAlternateContactName] = useState<string>('');
  const [alternateContactPhone, setAlternateContactPhone] = useState<string>('');
  const [contactability, setContactability] = useState<'REACHABLE' | 'UNREACHABLE' | 'UNKNOWN'>('UNKNOWN');
  const [description, setDescription] = useState<string>('');
  const [formErrors, setFormErrors] = useState<Record<string, string | undefined>>({});
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isMapModalVisible, setIsMapModalVisible] = useState<boolean>(false);
  const [pendingCommand, setPendingCommand] = useState<PendingProxySOSCommand | null>(null);
  const [restoringPending, setRestoringPending] = useState<boolean>(true);
  const [acknowledgedCode, setAcknowledgedCode] = useState<string | null>(null);
  const [showReceipt, setShowReceipt] = useState(false);
  const submitting = useRef(false);
  const [evidenceWarning, setEvidenceWarning] = useState('');
  const [uploadingEvidence, setUploadingEvidence] = useState(false);
  const [selectedEvidence, setSelectedEvidence] = useState<ImagePicker.ImagePickerAsset[]>([]);

  const relationshipError = (value: string) => value.length > 100
    ? 'Mối quan hệ không được vượt quá 100 ký tự.'
    : undefined;
  const informationSourceError = (value: string) => value.length > 500
    ? 'Nguồn thông tin không được vượt quá 500 ký tự.'
    : undefined;
  const headcountError = (value: string) => {
    if (value.length > 5) return 'Số người dự kiến không được vượt quá 5 ký tự.';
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
      return 'Tổng số trẻ em và người cao tuổi không được lớn hơn tổng số người trong nhà.';
    }
    return undefined;
  };
  const optionalPhoneError = (value: string) => {
    if (value.length > 32) return 'Số điện thoại không được vượt quá 32 ký tự.';
    if (!value.trim()) return undefined;
    return getPhoneFormatError(value);
  };
  const alternateContactNameError = (value: string) => value.length > 200
    ? 'Tên người liên hệ dự phòng không được vượt quá 200 ký tự.'
    : undefined;
  const situationTimeError = (value: string, asOf?: number) => {
    if (!value.trim()) return undefined;
    const date = new Date(value);
    const isValid = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value) &&
      !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value.slice(0, 19));
    if (!isValid) return 'Thời điểm chưa hợp lệ. Hãy chọn lại ngày và giờ theo định dạng UTC.';
    return asOf !== undefined && date.getTime() > asOf ? 'Thời điểm biết tình hình không được ở trong tương lai.' : undefined;
  };
  const descriptionError = (value: string, addressNote = householdAddressNote) => {
    if (value.length > 2000) return 'Mô tả và ghi chú địa chỉ không được vượt quá 2.000 ký tự.';
    const combined = [
      addressNote.trim() ? `Địa chỉ tham chiếu do người báo cung cấp: ${addressNote.trim()}` : '',
      value.trim(),
    ].filter(Boolean).join('\n');
    return combined.length > 2000 ? 'Mô tả và ghi chú địa chỉ không được vượt quá 2.000 ký tự.' : undefined;
  };
  const reliefItemsError = (value: string) => value.length > 500
    ? 'Mô tả nhu yếu phẩm không được vượt quá 500 ký tự.'
    : undefined;

  useEffect(() => {
    let mounted = true;
    StorageService.getPendingProxySOS(actorId)
      .then((pending) => {
        if (!mounted || !pending) return;
        if ('trackingCode' in pending) {
          setAcknowledgedCode(pending.trackingCode);
          setShowReceipt(true);
          return;
        }
        setPendingCommand(pending);
        const { payload } = pending;
        setSelectedCategory(payload.incident_category_code);
        setRelationship(payload.relationship ?? '');
        setPeopleAffected(payload.people_affected == null ? '' : String(payload.people_affected));
        setChildrenCount(payload.children_count == null ? '' : String(payload.children_count));
        setElderlyCount(payload.elderly_count == null ? '' : String(payload.elderly_count));
        setDeclaredDanger(Boolean(payload.reporter_declared_danger));
        setNeedsRescue(payload.needs_rescue ?? true);
        setNeedsRelief(Boolean(payload.needs_relief_supplies));
        setReliefItemsText(payload.relief_items_text || '');
        setHouseholdLocation(payload.location);
        setReporterName(payload.reporter_name ?? '');
        setReporterPhone(payload.reporter_contact_phone ?? '');
        setBeneficiaryPhone(payload.beneficiary_contact_phone || '');
        setAlternateContactName(payload.alternate_contact?.name || '');
        setAlternateContactPhone(payload.alternate_contact?.phone || '');
        setContactability(payload.contactability);
        const savedDescription = payload.description || '';
        const addressNoteMatch = savedDescription.match(/^Địa chỉ tham chiếu do người báo cung cấp: ([^\n]*)(?:\n|$)/);
        setHouseholdAddressNote(addressNoteMatch?.[1] || '');
        setDescription(addressNoteMatch ? savedDescription.slice(addressNoteMatch[0].length) : savedDescription);
        setInformationSource(payload.information_source ?? '');
        setLastKnownSituationAt(payload.last_known_situation_at ?? '');
      })
      .catch(() => mounted && Alert.alert('Không thể khôi phục yêu cầu', 'Không đọc được bản báo hộ đang chờ trên thiết bị.'))
      .finally(() => mounted && setRestoringPending(false));
    return () => { mounted = false; };
  }, [actorId]);

  const handleConfirmMapLocation = (coords: [number, number], note?: string) => {
    setHouseholdLocation({ type: 'Point', coordinates: coords, source: 'MANUAL_PIN', captured_at: new Date().toISOString() });
    const nextAddressNote = note ?? '';
    setHouseholdAddressNote(nextAddressNote);
    setFormErrors((current) => ({
      ...current,
      location: undefined,
      description: descriptionError(description, nextAddressNote),
    }));
  };

  const openSituationPicker = () => {
    const selectedDate = lastKnownSituationAt ? new Date(lastKnownSituationAt) : new Date();
    setDraftSituationDate(Number.isNaN(selectedDate.getTime()) ? new Date() : selectedDate);
    setSituationPickerMode('date');
    setIsSituationPickerVisible(true);
  };

  const confirmSituationDate = () => {
    const value = draftSituationDate.toISOString();
    const error = situationTimeError(value, Date.now());
    setLastKnownSituationAt(value);
    setFormErrors((current) => ({ ...current, lastKnownSituationAt: error }));
    setIsSituationPickerVisible(false);
  };

  const combinedDescription = [
    householdAddressNote.trim() ? `Địa chỉ tham chiếu do người báo cung cấp: ${householdAddressNote.trim()}` : '',
    description.trim(),
  ].filter(Boolean).join('\n');
  const submitDisabled = isSubmitting || restoringPending || Boolean(descriptionError(description)) ||
    Boolean(relationshipError(relationship)) || Boolean(informationSourceError(informationSource)) ||
    Boolean(headcountError(peopleAffected)) || Boolean(vulnerableCountsError(childrenCount, elderlyCount, peopleAffected)) ||
    Boolean(needsRelief && reliefItemsError(reliefItemsText)) ||
    Boolean(optionalPhoneError(reporterPhone)) || Boolean(optionalPhoneError(beneficiaryPhone)) ||
    Boolean(alternateContactNameError(alternateContactName)) ||
    Boolean(optionalPhoneError(alternateContactPhone)) || Boolean(situationTimeError(lastKnownSituationAt)) ||
    (!pendingCommand && (
      !householdLocation ||
      (alternateContactPhone.trim() && !alternateContactName.trim()) ||
      (!needsRescue && !needsRelief)
    ));

  const resetForm = async () => {
    if (submitting.current) return;
    submitting.current = true;
    setIsSubmitting(true);
    if (acknowledgedCode) setShowReceipt(false);
    try {
      await StorageService.clearPendingProxySOS(actorId);
      setPendingCommand(null);
      setAcknowledgedCode(null);
      setSelectedCategory('FLOOD');
      setRelationship('');
      setPeopleAffected('');
      setChildrenCount('');
      setElderlyCount('');
      setDeclaredDanger(false);
      setNeedsRescue(true);
      setNeedsRelief(false);
      setReliefItemsText('');
      setHouseholdLocation(null);
      setHouseholdAddressNote('');
      setInformationSource('');
      setLastKnownSituationAt('');
      setReporterName('');
      setReporterPhone('');
      setBeneficiaryPhone('');
      setAlternateContactName('');
      setAlternateContactPhone('');
      setContactability('UNKNOWN');
      setDescription('');
      setSelectedEvidence([]);
      setEvidenceWarning('');
      setFormErrors({});
    } catch {
      Alert.alert('Không thể làm mới biểu mẫu', 'Vui lòng thử lại.');
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  const handleDiscardPending = () => {
    Alert.alert(
      'Hủy bản báo hộ đang chờ?',
      'Bạn có chắc muốn xóa bản gửi chưa hoàn tất này để bắt đầu soạn báo hộ mới?',
      [
        { text: 'Giữ lại', style: 'cancel' },
        {
          text: 'Xóa & Tạo mới',
          style: 'destructive',
          onPress: () => void resetForm(),
        },
      ]
    );
  };

  // Nếu chưa đăng nhập, bắt buộc đăng nhập để bảo đảm trách nhiệm báo tin (UC-15)
  if (!isAuthenticated) {
    const authCard = (
      <View style={styles.authRequiredCard}>
        <AlertCircle size={48} color={THEME.colors.primary.main} />
        <Text style={styles.authRequiredTitle}>YÊU CẦU ĐĂNG NHẬP TÀI KHOẢN</Text>
        <Text style={styles.authRequiredDesc}>
          Hãy đăng nhập bằng tài khoản công dân để báo tin cho người thân.
        </Text>
        <TouchableOpacity
          style={styles.loginNowButton}
          onPress={() => router.push('/login')}
          activeOpacity={0.85}
        >
          <LogIn size={20} color="#FFFFFF" />
          <Text style={styles.loginNowText}>Đăng Nhập Hoặc Đăng Ký Ngay</Text>
        </TouchableOpacity>
      </View>
    );
    if (embedded) return authCard;
    return (
      <ScreenContainer title="Báo Cứu Trợ Người Thân" onBack={() => goBackOrHome(router)}>
        {authCard}
      </ScreenContainer>
    );
  }

  const handleSubmit = async () => {
    if (submitting.current || restoringPending || acknowledgedCode) return;
    if (!actorId) return;
    const errors: Record<string, string> = {};
    if (!pendingCommand && !householdLocation) errors.location = 'Hãy ghim và xác nhận vị trí thực tế của hộ gia đình.';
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
    const normalizedRelationship = relationship.trim().normalize('NFC');
    if (!pendingCommand && relationshipError(relationship)) errors.relationship = relationshipError(relationship)!;
    const normalizedInformationSource = informationSource.trim().normalize('NFC');
    if (!pendingCommand && informationSourceError(informationSource)) errors.informationSource = informationSourceError(informationSource)!;
    const lastKnownValue = lastKnownSituationAt.trim();
    const lastKnownTimeError = situationTimeError(lastKnownValue, Date.now());
    if (!pendingCommand && lastKnownTimeError) errors.lastKnownSituationAt = lastKnownTimeError;
    const reporterPhoneError = optionalPhoneError(reporterPhone);
    if (!pendingCommand && reporterPhoneError) errors.reporterPhone = reporterPhoneError;
    const normalizedPhone = normalizePhone(beneficiaryPhone);
    if (!pendingCommand && optionalPhoneError(beneficiaryPhone)) errors.beneficiaryPhone = optionalPhoneError(beneficiaryPhone)!;
    const normalizedAlternateName = alternateContactName.trim().normalize('NFC');
    const normalizedAlternatePhone = normalizePhone(alternateContactPhone);
    if (!pendingCommand && alternateContactNameError(alternateContactName)) {
      errors.alternateContactName = alternateContactNameError(alternateContactName)!;
    } else if (!pendingCommand && alternateContactPhone.trim() && !normalizedAlternateName) {
      errors.alternateContactName = 'Hãy nhập tên người liên hệ dự phòng khi có số điện thoại.';
    }
    if (!pendingCommand && optionalPhoneError(alternateContactPhone)) {
      errors.alternateContactPhone = optionalPhoneError(alternateContactPhone)!;
    }
    if (!pendingCommand && descriptionError(description)) errors.description = descriptionError(description)!;
    if (!pendingCommand && needsRelief && reliefItemsError(reliefItemsText)) {
      errors.reliefItemsText = reliefItemsError(reliefItemsText)!;
    }

    setFormErrors(errors);
    if (Object.keys(errors).length > 0) {
      return;
    }

    submitting.current = true;
    setIsSubmitting(true);
    try {
      const payload: CreateProxySOSPayload = pendingCommand?.payload || {
        incident_category_code: selectedCategory,
        description: combinedDescription || undefined,
        people_affected: headcount,
        ...(children === null ? {} : { children_count: children }),
        ...(elderly === null ? {} : { elderly_count: elderly }),
        reporter_declared_danger: declaredDanger,
        needs_rescue: needsRescue,
        needs_relief_supplies: needsRelief,
        relief_items_text: needsRelief ? reliefItemsText.trim() || undefined : undefined,
        location: householdLocation!,
        ...(normalizedRelationship ? { relationship: normalizedRelationship } : {}),
        ...(normalizedInformationSource ? { information_source: normalizedInformationSource } : {}),
        ...(lastKnownValue ? { last_known_situation_at: new Date(lastKnownValue).toISOString() } : {}),
        contactability,
        reporter_name: reporterName.trim().normalize('NFC') || undefined,
        reporter_contact_phone: normalizePhone(reporterPhone) || undefined,
        beneficiary_contact_phone: normalizedPhone || undefined,
        ...(normalizedAlternateName ? {
          alternate_contact: {
            name: normalizedAlternateName,
            phone: normalizedAlternatePhone || undefined,
          },
        } : {}),
      };

      const command = pendingCommand || await StorageService.getOrCreatePendingProxySOS(payload, actorId);
      if ('trackingCode' in command) {
        setAcknowledgedCode(command.trackingCode);
        setShowReceipt(true);
        return;
      }
      setPendingCommand(command);
      if (useAuthStore.getState().user?.id !== actorId) return;
      const response = await ResponseApi.createProxySOS(command.payload, command.idempotencyKey);
      const acknowledged = { trackingCode: response.tracking_code };
      setPendingCommand(null);
      setAcknowledgedCode(acknowledged.trackingCode);
      setShowReceipt(true);
      setUploadingEvidence(selectedEvidence.length > 0);
      await StorageService.savePendingProxySOS(actorId, acknowledged).catch(() => {
        setEvidenceWarning('Hãy sao chép mã ngay vì thiết bị chưa lưu được mã tra cứu.');
      });
      const warning = await uploadSosEvidence(response, selectedEvidence);
      if (warning) setEvidenceWarning((current) => [current, warning].filter(Boolean).join(' '));
      setSelectedEvidence([]);
    } catch (error: any) {
      const serverFieldErrors = getApiFieldErrors(error, PROXY_SOS_FIELD_ALIASES);
      const hasServerFieldErrors = Object.keys(serverFieldErrors).length > 0;
      if (hasServerFieldErrors) {
        setFormErrors((current) => ({ ...current, ...serverFieldErrors }));
      }

      if (error instanceof Error && error.message === 'PENDING_COMMAND_TOO_LARGE') {
        Alert.alert('Bản gửi quá dài', 'Không thể lưu an toàn để bảo đảm gửi lại đúng một lần. Hãy rút gọn nội dung rồi thử lại.');
      } else if (error instanceof Error && error.message === 'PENDING_PROXY_SOS_MUST_BE_RESUMED') {
        Alert.alert('Có yêu cầu đang chờ xác nhận', 'Ứng dụng giữ nguyên nội dung và khóa của lần gửi trước để tránh tạo yêu cầu trùng. Hãy gửi tiếp bản cũ hoặc xóa bản cũ để soạn mới.');
      } else if (isApiErrorCode(error, 'VALIDATION_FAILED')) {
        try {
          await StorageService.clearPendingProxySOS(actorId);
          setPendingCommand(null);
          if (!hasServerFieldErrors) {
            Alert.alert(
              'Yêu cầu chưa được gửi',
              'Hệ thống từ chối dữ liệu báo hộ đã lưu. Nội dung vẫn còn trên biểu mẫu để bạn chỉnh sửa rồi gửi lại.',
            );
          }
        } catch {
          Alert.alert('Lỗi gửi yêu cầu', getApiErrorMessage(error, 'Không thể gửi báo hộ.'));
        }
      } else if (!hasServerFieldErrors) {
        Alert.alert('Lỗi gửi yêu cầu', getApiErrorMessage(error, 'Không thể gửi báo hộ. Nội dung và khóa lần gửi được giữ lại để thử lại an toàn.'));
      }
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
      setUploadingEvidence(false);
    }
  };

  const content = acknowledgedCode ? (
    <>
      <View style={styles.pendingBanner}>
        <Text style={styles.pendingBannerTitle}>Đã tiếp nhận SOS</Text>
        <Text selectable style={styles.pendingBannerDesc}>Mã tra cứu: {acknowledgedCode}</Text>
        {evidenceWarning ? <Text style={styles.pendingBannerDesc}>{evidenceWarning}</Text> : null}
        <TouchableOpacity accessibilityRole="button" onPress={() => setShowReceipt(true)}>
          <Text style={styles.discardPendingText}>Xem và sao chép mã tra cứu</Text>
        </TouchableOpacity>
      </View>
      <TouchableOpacity accessibilityRole="button" style={[styles.submitButton, isSubmitting && styles.submitButtonDisabled]} disabled={isSubmitting} onPress={() => void resetForm()}>
        <Text style={styles.submitButtonText}>Soạn SOS mới</Text>
      </TouchableOpacity>
      {showReceipt ? (
        <CopyableInfoModal
          visible
          title="Đã ghi nhận yêu cầu cứu trợ"
          description="Máy chủ đã ghi nhận báo hộ. Điều phối viên sẽ xác minh thông tin trước khi có quyết định điều phối."
          helperText={evidenceWarning || (uploadingEvidence ? 'Đang tải minh chứng. Bạn có thể lưu mã tra cứu ngay.' : 'Lưu hoặc sao chép mã tra cứu để xem tiến độ của yêu cầu này.')}
          credentials={[
            { key: 'tracking-code', label: 'Mã tra cứu yêu cầu', value: acknowledgedCode },
          ]}
          onClose={() => setShowReceipt(false)}
          primaryAction={{
            label: 'Xem tiến độ cứu hộ',
            onPress: () => {
              const trackingCode = acknowledgedCode;
              setShowReceipt(false);
              queueTrackingCodeForNavigation(trackingCode);
              router.replace('/tracking');
            },
          }}
        />
      ) : null}
    </>
  ) : (
    <>
      {/* Banner khôi phục bản gửi cũ */}
      {pendingCommand ? (
        <View style={styles.pendingBanner}>
          <View style={styles.pendingBannerHeader}>
            <AlertCircle size={18} color={THEME.colors.warning.dark} />
            <Text style={styles.pendingBannerTitle}>Có bản báo hộ chưa hoàn tất</Text>
          </View>
          <Text style={styles.pendingBannerDesc}>
            Nội dung đã lưu được khóa để lần gửi lại giữ nguyên dữ liệu và mã chống trùng. Bấm Gửi tiếp để thử lại hoặc xóa bản cũ để soạn báo hộ mới.
          </Text>
          <TouchableOpacity
            style={styles.discardPendingBtn}
            onPress={handleDiscardPending}
            activeOpacity={0.8}
          >
            <Trash2 size={14} color={THEME.colors.emergency.main} />
            <Text style={styles.discardPendingText}>Xóa bản cũ & Soạn báo hộ mới</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <View pointerEvents={pendingCommand || restoringPending ? 'none' : 'auto'}>
      <View style={styles.noticeBox}>
        <Clock size={18} color={THEME.colors.primary.main} />
        <Text style={styles.noticeText}>
          Lưu ý: Tọa độ cứu hộ phải là vị trí của HỘ GIA ĐÌNH NGƯỜI THÂN đang gặp nạn, không phải vị trí hiện tại của bạn.
        </Text>
      </View>

      {/* 1. VỊ TRÍ HỘ GIA ĐÌNH GẶP NẠN */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <MapPin size={20} color={THEME.colors.primary.main} />
          <Text style={styles.cardTitle}>VỊ TRÍ HỘ GIA ĐÌNH NẠN NHÂN <RequiredAsterisk /></Text>
          <View style={styles.sourceBadge}>
            <Text style={styles.sourceBadgeText}>Ghim bản đồ</Text>
          </View>
        </View>

        {/* Nút mở bản đồ ghim vị trí */}
        <TouchableOpacity
          style={styles.openMapBtn}
          onPress={() => {
            if (!householdLocation) setFormErrors((current) => ({ ...current, location: 'Vị trí hộ gia đình là bắt buộc.' }));
            setIsMapModalVisible(true);
          }}
          activeOpacity={0.85}
        >
          <Map size={18} color="#FFFFFF" />
          <Text style={styles.openMapBtnText}>Ghim vị trí trên bản đồ tương tác</Text>
        </TouchableOpacity>

        {/* Khung hiển thị trạng thái vị trí đã ghim */}
        <View style={styles.selectedCoordsBox}>
          <Text style={styles.selectedCoordsTitle}>Vị trí hộ gia đình:</Text>
          <Text style={styles.selectedCoordsText}>
            {householdLocation ? 'Đã xác nhận vị trí trên bản đồ' : 'Chưa xác nhận vị trí hộ gia đình'}
          </Text>
        </View>

        <View style={styles.inputGroup}>
          <CompactTextInput
            label="Ghi chú địa chỉ cụ thể"
            style={styles.textInput}
            placeholder="Ví dụ: Thôn 2, Xã Tân An, Gần trạm y tế cũ..."
            placeholderTextColor={THEME.colors.text.muted}
            value={householdAddressNote}
            onChangeText={(value) => {
              setHouseholdAddressNote(value);
              setFormErrors((current) => ({ ...current, description: descriptionError(description, value) }));
            }}
          />
        </View>

        <FormFieldError message={formErrors.location} />
      </View>

      <SosWeatherCard point={householdLocation ? {
        latitude: householdLocation.coordinates[1],
        longitude: householdLocation.coordinates[0],
      } : null} />

      {/* Modal Ghim Vị Trí Trên Bản Đồ */}
      <LocationPickerModal
        visible={isMapModalVisible && !pendingCommand && !restoringPending}
        initialCoordinates={householdLocation?.coordinates}
        initialAddressNote={householdAddressNote}
        title="Ghim Vị Trí Hộ Gia Đình Người Thân"
        confirmButtonText="Xác nhận vị trí hộ gia đình"
        onClose={() => setIsMapModalVisible(false)}
        onConfirm={handleConfirmMapLocation}
      />

      <Modal
        visible={isSituationPickerVisible && !pendingCommand && !restoringPending}
        transparent
        animationType="fade"
        statusBarTranslucent
        onRequestClose={() => setIsSituationPickerVisible(false)}
      >
        <View style={styles.situationPickerOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={() => setIsSituationPickerVisible(false)}
            accessibilityLabel="Đóng bộ chọn ngày giờ"
          />
          <View style={styles.situationPickerCard}>
            <View style={styles.situationPickerHeader}>
              <View style={styles.situationPickerIcon}>
                <CalendarDays size={20} color={THEME.colors.primary.main} />
              </View>
              <View style={styles.situationPickerHeaderText}>
                <Text style={styles.situationPickerTitle}>Chọn thời điểm</Text>
                <Text style={styles.situationPickerSubtitle}>Lần gần nhất bạn biết tình hình</Text>
              </View>
              <TouchableOpacity
                style={styles.situationPickerClose}
                onPress={() => setIsSituationPickerVisible(false)}
                accessibilityRole="button"
                accessibilityLabel="Đóng"
              >
                <X size={19} color={THEME.colors.text.secondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.situationPickerSummary}>
              <Text style={styles.situationPickerSummaryLabel}>ĐANG CHỌN</Text>
              <Text style={styles.situationPickerSummaryValue}>
                {formatLocalSituationDate(draftSituationDate.toISOString())}
              </Text>
            </View>

            <View style={styles.situationPickerTabs}>
              {([
                { key: 'date', label: 'Ngày', icon: CalendarDays },
                { key: 'time', label: 'Giờ', icon: Clock },
              ] as const).map(({ key, label, icon: Icon }) => {
                const selected = situationPickerMode === key;
                return (
                  <TouchableOpacity
                    key={key}
                    style={[styles.situationPickerTab, selected && styles.situationPickerTabActive]}
                    onPress={() => setSituationPickerMode(key)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                  >
                    <Icon size={16} color={selected ? THEME.colors.primary.main : THEME.colors.text.muted} />
                    <Text style={[styles.situationPickerTabText, selected && styles.situationPickerTabTextActive]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.situationNativePicker}>
              <CommunityDateTimePicker
                style={{ width: '100%' }}
                value={draftSituationDate}
                mode={situationPickerMode}
                presentation="inline"
                display={situationPickerMode === 'date' ? 'inline' : 'default'}
                is24Hour
                locale="vi_VN"
                accentColor={THEME.colors.primary.main}
                onValueChange={(_event, selectedDate) => setDraftSituationDate(selectedDate)}
              />
            </View>

            <View style={styles.situationPickerActions}>
              <TouchableOpacity
                style={styles.situationPickerCancel}
                onPress={() => setIsSituationPickerVisible(false)}
                activeOpacity={0.8}
              >
                <Text style={styles.situationPickerCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.situationPickerConfirm}
                onPress={confirmSituationDate}
                activeOpacity={0.85}
              >
                <Check size={17} color="#FFFFFF" />
                <Text style={styles.situationPickerConfirmText}>Xác nhận</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* 2. CHỌN LOẠI THIÊN TAI / SỰ CỐ NGƯỜI THÂN ĐANG GẶP */}
      <View style={styles.card}>
        <SingleChoicePicker
          label="Loại sự cố người thân đang gặp"
          value={selectedCategory}
          options={INCIDENT_CATEGORY_OPTIONS}
          onChange={setSelectedCategory}
          required
        />
      </View>

      {/* 3. MỐI QUAN HỆ & TÌNH TRẠNG LIÊN LẠC */}
      <View style={styles.card}>
        <View style={styles.cardHeaderRow}>
          <Users size={20} color={THEME.colors.primary.main} />
          <Text style={styles.cardTitle}>THÔNG TIN NGƯỜI THÂN</Text>
        </View>

        <View style={styles.inputGroup}>
          <CompactTextInput
            label="Mối quan hệ với người cần hỗ trợ (nếu biết)"
            style={styles.textInput}
            value={relationship}
            onChangeText={(value) => {
              setRelationship(value);
              setFormErrors((current) => ({ ...current, relationship: relationshipError(value) }));
            }}
            maxLength={101}
            placeholder="Con cái, Cha mẹ, Hàng xóm..."
            placeholderTextColor={THEME.colors.text.muted}
          />
          <FormFieldError message={formErrors.relationship} />
        </View>

        <View style={styles.inputGroup}>
          <CompactTextInput
            label="Nguồn nhận thông tin (nếu biết)"
            style={styles.textInput}
            value={informationSource}
            onChangeText={(value) => {
              setInformationSource(value);
              setFormErrors((current) => ({ ...current, informationSource: informationSourceError(value) }));
            }}
            maxLength={501}
            placeholder="Ví dụ: Gọi điện trực tiếp cho người thân lúc 14:30"
            placeholderTextColor={THEME.colors.text.muted}
          />
          <FormFieldError message={formErrors.informationSource} />
        </View>

        <View style={styles.inputGroup}>
          {Platform.OS === 'web' ? (
            <CompactTextInput
              label="Thời điểm gần nhất biết tình hình (nếu biết)"
              style={styles.textInput}
              value={lastKnownSituationAt}
              onChangeText={(value) => {
                setLastKnownSituationAt(value);
                const error = situationTimeError(value, Date.now());
                setFormErrors((current) => ({ ...current, lastKnownSituationAt: error }));
              }}
              placeholder="2026-10-25T07:30:00Z"
              placeholderTextColor={THEME.colors.text.muted}
              autoCapitalize="none"
            />
          ) : (
            <TouchableOpacity
              style={styles.situationDateButton}
              onPress={openSituationPicker}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Chọn ngày giờ gần nhất biết tình hình"
            >
              <CalendarDays size={19} color={THEME.colors.primary.main} />
              <View style={styles.situationDateTextGroup}>
                <Text style={styles.situationDateLabel}>Thời điểm gần nhất biết tình hình</Text>
                <Text style={[styles.situationDateValue, !lastKnownSituationAt && styles.situationDatePlaceholder]}>
                  {lastKnownSituationAt ? formatLocalSituationDate(lastKnownSituationAt) : 'Chưa rõ · Chạm để chọn ngày giờ'}
                </Text>
              </View>
              <Clock size={18} color={THEME.colors.text.muted} />
            </TouchableOpacity>
          )}
          {Platform.OS === 'web' ? (
            <Text style={styles.fieldHint}>Nhập thời điểm theo định dạng UTC, kết thúc bằng Z.</Text>
          ) : null}
          {Platform.OS !== 'web' && lastKnownSituationAt && !pendingCommand ? (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={() => {
                setLastKnownSituationAt('');
                setFormErrors((current) => ({ ...current, lastKnownSituationAt: undefined }));
              }}
            >
              <Text style={styles.fieldHint}>Bỏ thời điểm đã chọn</Text>
            </TouchableOpacity>
          ) : null}
          <FormFieldError message={formErrors.lastKnownSituationAt} />
        </View>

        <View style={styles.inputGroup}>
          <CompactTextInput
            label="Số người dự kiến trong nhà"
            style={styles.textInput}
            value={peopleAffected}
            onChangeText={(value) => {
              setPeopleAffected(value);
              setFormErrors((current) => ({
                ...current,
                peopleAffected: headcountError(value),
                vulnerableCounts: vulnerableCountsError(childrenCount, elderlyCount, value),
              }));
            }}
            placeholder="Để trống nếu chưa rõ"
            placeholderTextColor={THEME.colors.text.muted}
            keyboardType="number-pad"
            maxLength={6}
          />
          <FormFieldError message={formErrors.peopleAffected} />
        </View>

        <View style={styles.inputGroup}>
          <CompactTextInput
            label="Trẻ em"
            style={styles.textInput}
            value={childrenCount}
            onChangeText={(value) => {
              setChildrenCount(value);
              setFormErrors((current) => ({
                ...current,
                vulnerableCounts: vulnerableCountsError(value, elderlyCount, peopleAffected),
              }));
            }}
            placeholder="Để trống nếu chưa rõ"
            placeholderTextColor={THEME.colors.text.muted}
            keyboardType="number-pad"
            maxLength={6}
          />
        </View>

        <View style={styles.inputGroup}>
          <CompactTextInput
            label="Người cao tuổi"
            style={styles.textInput}
            value={elderlyCount}
            onChangeText={(value) => {
              setElderlyCount(value);
              setFormErrors((current) => ({
                ...current,
                vulnerableCounts: vulnerableCountsError(childrenCount, value, peopleAffected),
              }));
            }}
            placeholder="Để trống nếu chưa rõ"
            placeholderTextColor={THEME.colors.text.muted}
            keyboardType="number-pad"
            maxLength={6}
          />
          <FormFieldError message={formErrors.vulnerableCounts} />
        </View>

        <Text style={styles.inputLabel}>Chọn ít nhất một nhu cầu hỗ trợ <RequiredAsterisk /></Text>
        <View style={styles.switchRow}>
          <Text style={styles.inputLabel}>Có nguy cơ đe dọa tính mạng</Text>
          <Switch value={declaredDanger} onValueChange={setDeclaredDanger} />
        </View>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.inputLabel}>Cần đội cứu hộ (nguy hiểm tính mạng)</Text>
          </View>
          <Switch value={needsRescue} onValueChange={(value) => {
            setNeedsRescue(value);
            setFormErrors((current) => ({
              ...current,
              needs: !value && !needsRelief ? 'Chọn ít nhất một nhu cầu hỗ trợ.' : undefined,
            }));
          }} />
        </View>
        <View style={styles.switchRow}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={styles.inputLabel}>Cần hàng cứu trợ</Text>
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
        {needsRescue && needsRelief ? (
          <Text style={styles.fieldHint}>Bạn chọn cả hai: điều phối viên sẽ tách thành 2 SOS riêng, một SOS cứu hộ và một SOS cứu trợ nhu yếu phẩm. Bạn theo dõi được cả hai trong mục SOS của tôi.</Text>
        ) : null}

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

        <View style={styles.inputGroup}>
          <CompactTextInput
            label="Tên người báo hộ"
            style={styles.textInput}
            value={reporterName}
            onChangeText={(value) => {
              setReporterName(value);
              setFormErrors((current) => ({ ...current, reporterName: undefined }));
            }}
            maxLength={200}
            editable={!pendingCommand && !restoringPending}
          />
          <FormFieldError message={formErrors.reporterName} />
          <CompactTextInput
            label="Số điện thoại của người báo hộ"
            style={styles.textInput}
            value={reporterPhone}
            onChangeText={(value) => {
              setReporterPhone(value);
              setFormErrors((current) => ({ ...current, reporterPhone: optionalPhoneError(value) }));
            }}
            keyboardType="phone-pad"
            maxLength={33}
            editable={!pendingCommand && !restoringPending}
          />
          <FormFieldError message={formErrors.reporterPhone} />
          <Text style={styles.fieldHint}>Điều phối viên có thể gọi số này để xác minh thông tin.</Text>
        </View>

        <View style={styles.inputGroup}>
          <CompactTextInput
            label="Số điện thoại của người thân"
            style={styles.textInput}
            placeholder="09xx xxx xxx"
            placeholderTextColor={THEME.colors.text.muted}
            value={beneficiaryPhone}
            onChangeText={(value) => {
              setBeneficiaryPhone(value);
              setFormErrors((current) => ({ ...current, beneficiaryPhone: optionalPhoneError(value) }));
            }}
            keyboardType="phone-pad"
            maxLength={33}
          />
          <FormFieldError message={formErrors.beneficiaryPhone} />
        </View>

        <View style={styles.inputGroup}>
          <CompactTextInput
            label="Người liên hệ dự phòng"
            style={styles.textInput}
            placeholder="Họ tên người có thể cung cấp thêm thông tin"
            placeholderTextColor={THEME.colors.text.muted}
            value={alternateContactName}
            onChangeText={(value) => {
              setAlternateContactName(value);
              setFormErrors((current) => ({
                ...current,
                alternateContactName: alternateContactNameError(value) ||
                  (alternateContactPhone.trim() && !value.trim()
                    ? 'Hãy nhập tên người liên hệ dự phòng khi có số điện thoại.'
                    : undefined),
              }));
            }}
            maxLength={201}
          />
          <FormFieldError message={formErrors.alternateContactName} />
          <CompactTextInput
            label="Số điện thoại người liên hệ dự phòng"
            style={[styles.textInput, { marginTop: 8 }]}
            placeholder="Số điện thoại người liên hệ dự phòng"
            placeholderTextColor={THEME.colors.text.muted}
            value={alternateContactPhone}
            onChangeText={(value) => {
              setAlternateContactPhone(value);
              setFormErrors((current) => ({
                ...current,
                alternateContactPhone: optionalPhoneError(value),
                alternateContactName: value.trim() && !alternateContactName.trim()
                  ? 'Hãy nhập tên người liên hệ dự phòng khi có số điện thoại.'
                  : alternateContactNameError(alternateContactName),
              }));
            }}
            keyboardType="phone-pad"
            maxLength={33}
          />
          <FormFieldError message={formErrors.alternateContactPhone} />
        </View>

        <View style={styles.inputGroup}>
          <Text style={styles.inputLabel}>Khả năng liên lạc hiện tại:</Text>
          <View style={styles.contactOptionRow}>
            {(['REACHABLE', 'UNREACHABLE', 'UNKNOWN'] as const).map((opt) => (
              <TouchableOpacity
                key={opt}
                style={[styles.contactOptBtn, contactability === opt && styles.contactOptBtnActive]}
                onPress={() => setContactability(opt)}
              >
                <Text style={[styles.contactOptText, contactability === opt && styles.contactOptTextActive]}>
                  {CONTACTABILITY_LABELS[opt]}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>

      {/* 3. MÔ TẢ TÌNH HÌNH */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>MÔ TẢ CHI TIẾT HIỆN TRƯỜNG</Text>
        <CompactTextInput
          label="Mô tả chi tiết hiện trường"
          style={[styles.textInput, styles.textArea]}
          placeholder="Mô tả đặc điểm ngôi nhà, dấu hiệu nhận biết, lương thực còn lại..."
          placeholderTextColor={THEME.colors.text.muted}
          value={description}
          onChangeText={(value) => {
            setDescription(value);
            setFormErrors((current) => ({ ...current, description: descriptionError(value) }));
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

      <SosEvidenceField selectedEvidence={selectedEvidence} setSelectedEvidence={setSelectedEvidence} disabled={isSubmitting} />


      {/* NÚT BẤM GỬI */}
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
            <Text style={styles.submitButtonText}>GỬI YÊU CẦU CỨU HỘ NGƯỜI THÂN</Text>
          </>
        )}
      </TouchableOpacity>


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
  noticeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.primary.bg,
    padding: 12,
    borderRadius: 10,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
  },
  noticeText: {
    fontSize: 11,
    color: THEME.colors.primary.dark,
    marginLeft: 8,
    flex: 1,
    lineHeight: 16,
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
  cardTitle: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '800',
    color: THEME.colors.text.secondary,
    letterSpacing: 0.5,
    marginLeft: 6,
  },
  sourceBadge: {
    marginLeft: 'auto',
    backgroundColor: THEME.colors.primary.bg,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  sourceBadgeText: {
    fontSize: 10,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  openMapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.primary.main,
    paddingVertical: 11,
    paddingHorizontal: 16,
    borderRadius: 10,
    marginTop: 6,
    marginBottom: 10,
    ...THEME.shadows.sm,
  },
  openMapBtnText: {
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
    color: '#FFFFFF',
    marginLeft: 8,
  },
  selectedCoordsBox: {
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    padding: 10,
    marginBottom: 4,
  },
  selectedCoordsTitle: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    fontWeight: '600',
  },
  selectedCoordsText: {
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginTop: 2,
  },
  inputGroup: {
    marginTop: 10,
  },
  inputLabel: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '600',
    color: THEME.colors.text.primary,
    marginBottom: 6,
  },
  fieldHint: {
    color: THEME.colors.text.muted,
    fontSize: THEME.typography.fontSizes.xs,
    lineHeight: 17,
    marginTop: 6,
  },
  situationDateButton: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  situationDateTextGroup: {
    flex: 1,
    marginHorizontal: 10,
  },
  situationDateLabel: {
    color: THEME.colors.text.secondary,
    fontSize: 10,
    fontWeight: '700',
  },
  situationDateValue: {
    color: THEME.colors.text.primary,
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '600',
  },
  situationDatePlaceholder: {
    color: THEME.colors.text.muted,
    fontWeight: '400',
  },
  situationPickerOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 18,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
  },
  situationPickerCard: {
    width: '100%',
    maxWidth: 460,
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.md,
  },
  situationPickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  situationPickerIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    backgroundColor: THEME.colors.primary.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  situationPickerHeaderText: {
    flex: 1,
    marginLeft: 11,
  },
  situationPickerTitle: {
    color: THEME.colors.text.primary,
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '800',
  },
  situationPickerSubtitle: {
    color: THEME.colors.text.secondary,
    fontSize: THEME.typography.fontSizes.xs,
    marginTop: 2,
  },
  situationPickerClose: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: THEME.colors.surface.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  situationPickerSummary: {
    backgroundColor: THEME.colors.primary.bg,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 13,
    marginBottom: 14,
  },
  situationPickerSummaryLabel: {
    color: THEME.colors.primary.main,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  situationPickerSummaryValue: {
    color: THEME.colors.text.primary,
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '800',
    marginTop: 3,
  },
  situationPickerTabs: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 12,
    padding: 4,
    marginBottom: 8,
  },
  situationPickerTab: {
    flex: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
  },
  situationPickerTabActive: {
    backgroundColor: THEME.colors.surface.card,
    ...THEME.shadows.sm,
  },
  situationPickerTabText: {
    color: THEME.colors.text.muted,
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '600',
    marginLeft: 7,
  },
  situationPickerTabTextActive: {
    color: THEME.colors.primary.main,
    fontWeight: '800',
  },
  situationNativePicker: {
    minHeight: 230,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  situationPickerActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    gap: 10,
  },
  situationPickerCancel: {
    minHeight: 44,
    minWidth: 78,
    paddingHorizontal: 16,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.surface.background,
  },
  situationPickerCancelText: {
    color: THEME.colors.text.secondary,
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
  },
  situationPickerConfirm: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    borderRadius: 11,
    backgroundColor: THEME.colors.primary.main,
  },
  situationPickerConfirmText: {
    color: '#FFFFFF',
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '800',
    marginLeft: 7,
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
  coordRow: {
    flexDirection: 'row',
    marginTop: 10,
  },
  contactOptionRow: {
    marginTop: 4,
  },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 14,
  },
  contactOptBtn: {
    padding: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    backgroundColor: THEME.colors.surface.background,
    marginBottom: 6,
  },
  contactOptBtnActive: {
    backgroundColor: THEME.colors.primary.bg,
    borderColor: THEME.colors.primary.main,
  },
  contactOptText: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
  },
  contactOptTextActive: {
    color: THEME.colors.primary.main,
    fontWeight: '700',
  },
  textArea: {
    minHeight: 80,
    textAlignVertical: 'top',
    marginTop: 6,
  },
  submitButton: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.primary.main,
    height: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    marginBottom: 30,
    ...THEME.shadows.md,
  },
  submitButtonDisabled: {
    opacity: 0.6,
  },
  submitButtonText: {
    color: '#FFFFFF',
    fontSize: THEME.typography.fontSizes.sm + 1,
    fontWeight: '800',
    marginLeft: 8,
  },
  authRequiredCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    marginTop: 40,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  authRequiredTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    marginTop: 14,
  },
  authRequiredDesc: {
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.secondary,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },
  loginNowButton: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.primary.main,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 20,
    alignItems: 'center',
  },
  loginNowText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: THEME.typography.fontSizes.sm,
    marginLeft: 8,
  },
});
