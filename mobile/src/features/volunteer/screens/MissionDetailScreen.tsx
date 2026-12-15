import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNetInfo } from '@react-native-community/netinfo';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Linking,
  KeyboardAvoidingView,
  Modal,
  Image,
  Platform,
  RefreshControl,
  ScrollView,
} from 'react-native';
import { Alert } from '../../../components/common/AppAlert';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBackOrHome } from '../../../navigation/back';
import * as ImagePicker from 'expo-image-picker';
import { MediaPickerButton } from '../../../components/common/MediaPickerButton';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { FormFieldError } from '../../../components/common/FormFieldError';
import { StatusBadge } from '../../../components/common/StatusBadge';
import { TimelineStep } from '../../../components/common/TimelineStep';
import { ResponseApi } from '../../../api/responseApi';
import { getApiErrorMessage, getApiFieldErrors, isApiErrorCode, MobileApiError } from '../../../api/client';
import { MissionDetail, MissionProgressTarget, MissionStatus } from '../../../types/api';
import { INCIDENT_CATEGORIES, MISSION_KIND_LABELS, MISSION_STATUS_LABELS, RECORDED_BASIS_LABELS, TIMELINE_EVENT_LABELS } from '../../../constants/labels';
import { THEME } from '../../../constants/theme';
import { useAuthStore } from '../../../store/authStore';
import { useKeyboardHeight } from '../../../hooks/useKeyboardHeight';
import { MissionSupplyCard, type MissionSupplyCheck } from '../components/MissionSupplyCard';
import { RoutedMissionSection } from '../components/RoutedMissionSection';
import { MissionRouteMapCard } from '../components/MissionRouteMapCard';
import {
  generateUUID,
  PendingMissionTransitionCommand,
  StorageService,
} from '../../../utils/secureStore';
import { getEvidenceSizeLimitBytes, getSupportedEvidenceMimeType } from '../../../utils/evidence';
import {
  Users,
  Phone,
  Navigation,
  CheckCircle2,
  XCircle,
  Truck,
  Flag,
  AlertTriangle,
  FileCheck,
  ImageIcon,
  Video,
  X,
  Info,
  Clock,
} from 'lucide-react-native';

const isLoopbackDownloadUrl = (url: string) =>
  /^https?:\/\/(?:localhost|127(?:\.\d{1,3}){3}|\[::1\])(?::|\/)/i.test(url);

type MissionTransitionResult =
  | { status: 'SUBMITTED' }
  | { status: 'QUEUED' }
  | { status: 'BUSY' }
  | { status: 'REJECTED'; error: unknown };

const ACTIVE_MISSION_STATUSES: MissionStatus[] = ['OFFERED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE'];

export const MissionDetailScreen: React.FC = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const modalKeyboardOffset = Platform.OS === 'android' ? keyboardHeight : 0;
  const currentUserId = useAuthStore((state) => state.user?.id);
  const networkInfo = useNetInfo();
  const isNetworkAvailable = networkInfo.isConnected !== false && networkInfo.isInternetReachable !== false;
  const { missionId: routeMissionId } = useLocalSearchParams<{ missionId?: string }>();
  const missionId = Array.isArray(routeMissionId) ? routeMissionId[0] : routeMissionId;

  const [mission, setMission] = useState<MissionDetail | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [detailError, setDetailError] = useState<string | null>(null);
  const detailRequest = useRef(0);
  const detailLoading = useRef(false);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [routeRefreshToken, setRouteRefreshToken] = useState<number>(0);
  const [supplyState, setSupplyState] = useState<{ missionId: string | undefined; userId: string | undefined; block: MissionSupplyCheck }>();
  const updateSupplyBlock = useCallback((block: MissionSupplyCheck) => {
    setSupplyState({ missionId, userId: currentUserId, block });
  }, [missionId, currentUserId]);
  const supplyBlock = mission?.team.reporting_mode === 'APP' && mission.status !== 'OFFERED'
    ? supplyState && supplyState.missionId === missionId && supplyState.userId === currentUserId ? supplyState.block : 'CHECKING'
    : null;
  const supplyBlockMessage = supplyBlock === 'PICKUP'
    ? 'Hãy nhận hoặc hủy phiếu hàng đang chờ trước khi kết thúc nhiệm vụ.'
    : supplyBlock === 'SETTLEMENT'
      ? 'Hãy xác nhận đã giao hàng hoặc đợi kho xác nhận đã nhận lại hàng trước khi báo cáo hoàn thành.'
      : supplyBlock === 'CHECKING'
        ? 'Đang kiểm tra phiếu hàng cứu trợ…'
        : supplyBlock === 'UNAVAILABLE'
          ? 'Chưa kiểm tra được phiếu hàng. Hãy tải lại trước khi kết thúc nhiệm vụ.'
          : undefined;
  const failureBlocked = supplyBlock === 'PICKUP' || supplyBlock === 'CHECKING' || supplyBlock === 'UNAVAILABLE';
  const [actionLoading, setActionLoading] = useState<boolean>(false);
  const [pendingTransition, setPendingTransition] = useState<PendingMissionTransitionCommand | null>(null);
  const [pendingTransitionOwner, setPendingTransitionOwner] = useState<{ missionId: string; userId: string }>();

  // Modal hoàn thành nhiệm vụ & ảnh bằng chứng cứu nạn
  const [showCompleteModal, setShowCompleteModal] = useState<boolean>(false);
  const [outcomeNote, setOutcomeNote] = useState<string>('');
  const [formErrors, setFormErrors] = useState<Record<string, string | undefined>>({});
  const [completionImage, setCompletionImage] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const evidenceUploadKey = useRef<{ uri: string; key: string } | null>(null);
  const transitionActionInProgress = useRef<boolean>(false);
  const lastAutoSyncKey = useRef<string | null>(null);
  const pendingTransitionLoaded = pendingTransitionOwner?.missionId === missionId && pendingTransitionOwner?.userId === currentUserId && Boolean(currentUserId && missionId);
  const activePendingTransition = pendingTransition?.missionId === missionId && pendingTransition?.actorUserId === currentUserId ? pendingTransition : null;

  // Modal từ chối hoặc báo thất bại
  const [showDeclineModal, setShowDeclineModal] = useState<boolean>(false);
  const [declineReason, setDeclineReason] = useState<string>('');

  // Xem ảnh minh chứng phóng to
  const [previewImageUri, setPreviewImageUri] = useState<string | null>(null);
  const [previewImageError, setPreviewImageError] = useState(false);
  const [loadingEvidence, setLoadingEvidence] = useState<boolean>(false);

  const handleViewEvidence = async (evidenceId: string, mimeType: string) => {
    setLoadingEvidence(true);
    try {
      const res = await ResponseApi.getEvidenceDownloadUrl(evidenceId);
      if (res?.url) {
        if (isLoopbackDownloadUrl(res.url)) {
          Alert.alert(
            'Không thể mở minh chứng',
            'Đường dẫn tệp chưa truy cập được từ điện thoại. Vui lòng kiểm tra cấu hình kho lưu trữ hoặc liên hệ quản trị viên.'
          );
          return;
        }
        if (mimeType === 'video/mp4') {
          await Linking.openURL(res.url);
        } else {
          setPreviewImageError(false);
          setPreviewImageUri(res.url);
        }
      } else {
        Alert.alert('Không thể mở minh chứng', 'Chưa nhận được đường dẫn tệp. Vui lòng thử lại sau.');
      }
    } catch (e: any) {
      Alert.alert('Lỗi', getApiErrorMessage(e, 'Không thể mở tệp minh chứng.'));
    } finally {
      setLoadingEvidence(false);
    }
  };

  const pickEvidence = async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsEditing: false,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        quality: 0.8,
      });
      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        const mimeType = getSupportedEvidenceMimeType(asset);
        if (!mimeType) {
          Alert.alert('Định dạng chưa hỗ trợ', 'Chỉ chọn ảnh JPEG, PNG hoặc video MP4.');
          return;
        }
        if (asset.fileSize !== undefined && asset.fileSize > getEvidenceSizeLimitBytes(mimeType)) {
          Alert.alert('Tệp quá lớn', mimeType === 'video/mp4'
            ? 'Video MP4 phải có dung lượng không quá 50 MB.'
            : 'Ảnh phải có dung lượng không quá 10 MB.');
          return;
        }
        evidenceUploadKey.current = null;
        setCompletionImage(asset);
      }
    } catch {
      Alert.alert('Thông báo', 'Không thể mở thư viện ảnh và video.');
    }
  };

  const handleCapturedPhoto = (asset: ImagePicker.ImagePickerAsset) => {
    const mimeType = getSupportedEvidenceMimeType(asset);
    if (!mimeType) {
      Alert.alert('Định dạng chưa hỗ trợ', 'Chỉ hỗ trợ ảnh JPEG, PNG hoặc video MP4.');
      return;
    }
    if (asset.fileSize !== undefined && asset.fileSize > getEvidenceSizeLimitBytes(mimeType)) {
      Alert.alert('Tệp quá lớn', mimeType === 'video/mp4'
        ? 'Video MP4 phải có dung lượng không quá 50 MB.'
        : 'Ảnh phải có dung lượng không quá 10 MB.');
      return;
    }
    evidenceUploadKey.current = null;
    setCompletionImage(asset);
  };

  const fetchDetail = useCallback(async (background = false) => {
    if (!missionId || !currentUserId || (background && detailLoading.current)) return;
    const generation = ++detailRequest.current;
    detailLoading.current = true;
    try {
      const data = await ResponseApi.getMissionDetail(missionId);
      if (generation !== detailRequest.current) return;
      if (!data.can_manage_mission || !ACTIVE_MISSION_STATUSES.includes(data.status)) {
        setShowCompleteModal(false);
        setShowDeclineModal(false);
      }
      setMission(data);
      setDetailError(null);
    } catch (error) {
      if (generation !== detailRequest.current) return;
      const lostAccess = error instanceof MobileApiError && [401, 403, 404].includes(error.status ?? 0);
      if (lostAccess) setMission(null);
      if (!background || lostAccess) {
        setDetailError(getApiErrorMessage(error, 'Không thể tải chi tiết nhiệm vụ.'));
      }
    } finally {
      if (generation === detailRequest.current) {
        detailLoading.current = false;
        setLoading(false);
      }
    }
  }, [currentUserId, missionId]);

  useFocusEffect(useCallback(() => {
    void fetchDetail();
    return () => {
      detailRequest.current += 1;
      detailLoading.current = false;
    };
  }, [fetchDetail]));

  const shouldPollDetail = Boolean(mission && !mission.is_routed && ACTIVE_MISSION_STATUSES.includes(mission.status));
  useFocusEffect(useCallback(() => {
    if (!shouldPollDetail || !isNetworkAvailable) return;
    const timer = setInterval(() => { void fetchDetail(true); }, 8000);
    return () => clearInterval(timer);
  }, [fetchDetail, isNetworkAvailable, shouldPollDetail]));

  useEffect(() => {
    let isCurrentScreen = true;
    if (!missionId || !currentUserId) return () => { isCurrentScreen = false; };

    void StorageService.getPendingMissionTransition(missionId, currentUserId)
      .then((command) => {
        if (isCurrentScreen) setPendingTransition(command);
      })
      .catch(() => {
        if (isCurrentScreen) setPendingTransition(null);
      })
      .finally(() => {
        if (isCurrentScreen) setPendingTransitionOwner({ missionId, userId: currentUserId });
      });

    return () => { isCurrentScreen = false; };
  }, [missionId, currentUserId]);

  const performPendingMissionTransition = useCallback(async (
    command: PendingMissionTransitionCommand,
    forceAttempt = false,
  ): Promise<MissionTransitionResult> => {
    if (useAuthStore.getState().user?.id !== command.actorUserId) {
      return { status: 'REJECTED', error: new Error('Tài khoản đã thay đổi. Hãy đăng nhập lại để gửi cập nhật này.') };
    }
    if (!isNetworkAvailable && !forceAttempt) return { status: 'QUEUED' };

    try {
      await ResponseApi.transitionMission(
        command.missionId,
        command.expectedVersion,
        command.toStatus,
        command.note,
        command.outcomeNote,
        command.idempotencyKey,
      );
      await StorageService.clearPendingMissionTransition(command.missionId, command.actorUserId).catch(() => undefined);
      setPendingTransition(null);
      await fetchDetail();
      return { status: 'SUBMITTED' };
    } catch (error) {
      if (error instanceof MobileApiError && (error.status === undefined || error.status === 408 || error.status >= 500)) {
        setPendingTransition(command);
        return { status: 'QUEUED' };
      }

      await StorageService.clearPendingMissionTransition(command.missionId, command.actorUserId).catch(() => undefined);
      setPendingTransition(null);
      await fetchDetail();
      return { status: 'REJECTED', error };
    }
  }, [fetchDetail, isNetworkAvailable]);

  const submitMissionProgress = useCallback(async (
    expectedVersion: number,
    toStatus: MissionProgressTarget,
    note?: string,
    outcomeNote?: string,
  ): Promise<MissionTransitionResult> => {
    if (!missionId || !currentUserId) {
      return { status: 'REJECTED', error: new Error('MISSION_PROGRESS_REQUIRES_SIGN_IN') };
    }
    if (transitionActionInProgress.current) return { status: 'BUSY' };

    transitionActionInProgress.current = true;
    setActionLoading(true);
    try {
      const command = await StorageService.getOrCreatePendingMissionTransition({
        missionId,
        actorUserId: currentUserId,
        expectedVersion,
        toStatus,
        note,
        outcomeNote,
      });
      setPendingTransition(command);
      return await performPendingMissionTransition(command);
    } catch (error) {
      return { status: 'REJECTED', error };
    } finally {
      setActionLoading(false);
      transitionActionInProgress.current = false;
    }
  }, [currentUserId, missionId, performPendingMissionTransition]);

  const retryPendingMissionProgress = useCallback(async (
    showFeedback: boolean,
    forceAttempt = false,
  ): Promise<MissionTransitionResult> => {
    if (!activePendingTransition) return { status: 'BUSY' };
    if (activePendingTransition.actorUserId !== currentUserId) {
      if (showFeedback) {
        Alert.alert(
          'Đang chờ tài khoản đã tạo thao tác',
          'Hãy đăng nhập lại bằng tài khoản đội đã lưu cập nhật ngoại tuyến để gửi thao tác này.',
        );
      }
      return { status: 'REJECTED', error: new Error('MISSION_PROGRESS_ACTOR_MISMATCH') };
    }
    if (transitionActionInProgress.current) return { status: 'BUSY' };

    transitionActionInProgress.current = true;
    setActionLoading(true);
    try {
      const result = await performPendingMissionTransition(activePendingTransition, forceAttempt);
      if (showFeedback && result.status === 'SUBMITTED') {
        Alert.alert('Đã gửi cập nhật', 'Máy chủ đã xác nhận tiến độ nhiệm vụ mới.');
      } else if (showFeedback && result.status === 'QUEUED') {
        Alert.alert(
          'Tiến độ vẫn đang chờ gửi',
          'Thao tác được giữ trên thiết bị và sẽ được thử lại khi có kết nối.',
        );
      } else if (result.status === 'REJECTED') {
        Alert.alert('Chưa thể cập nhật tiến độ', getApiErrorMessage(result.error, 'Hãy tải lại nhiệm vụ rồi thử xác nhận lại.'));
      }
      return result;
    } finally {
      setActionLoading(false);
      transitionActionInProgress.current = false;
    }
  }, [activePendingTransition, currentUserId, performPendingMissionTransition]);

  useEffect(() => {
    if (!isNetworkAvailable) {
      lastAutoSyncKey.current = null;
      return;
    }
    if (
      !pendingTransitionLoaded ||
      loading ||
      !activePendingTransition ||
      activePendingTransition.actorUserId !== currentUserId ||
      lastAutoSyncKey.current === activePendingTransition.idempotencyKey
    ) return;

    lastAutoSyncKey.current = activePendingTransition.idempotencyKey;
    void retryPendingMissionProgress(false);
  }, [activePendingTransition, currentUserId, isNetworkAvailable, loading, pendingTransitionLoaded, retryPendingMissionProgress]);

  const pendingTransitionNotice = activePendingTransition ? (
    <View style={styles.pendingTransitionBox} accessibilityLiveRegion="polite">
      <View style={styles.pendingTransitionHeader}>
        <Clock size={17} color={THEME.colors.warning.dark} />
        <Text style={styles.pendingTransitionTitle}>Tiến độ đang chờ gửi</Text>
      </View>
      <Text style={styles.pendingTransitionText}>
        Cập nhật “{MISSION_STATUS_LABELS[activePendingTransition.toStatus].label}” đang được lưu trên thiết bị. Máy chủ chưa xác nhận, trạng thái nhiệm vụ hiện tại vẫn được giữ nguyên.
      </Text>
      {activePendingTransition.actorUserId === currentUserId ? (
        <TouchableOpacity
          style={[styles.pendingTransitionButton, actionLoading && styles.pendingTransitionButtonDisabled]}
          onPress={() => { void retryPendingMissionProgress(true, true); }}
          disabled={actionLoading}
          accessibilityRole="button"
          accessibilityLabel="Thử gửi lại tiến độ nhiệm vụ đang chờ"
        >
          {actionLoading ? <ActivityIndicator size="small" color="#FFFFFF" /> : null}
          <Text style={styles.pendingTransitionButtonText}>
            {actionLoading ? 'Đang thử gửi…' : 'Thử gửi lại'}
          </Text>
        </TouchableOpacity>
      ) : (
        <Text style={styles.pendingTransitionText}>
          Hãy đăng nhập lại bằng tài khoản đội đã lưu thao tác để tiếp tục gửi.
        </Text>
      )}
    </View>
  ) : null;

  // Mở Google Maps ngoài điều hướng đường đi
  const openExternalMaps = () => {
    if (!mission?.location?.coordinates) {
      Alert.alert('Chưa có vị trí', 'Sự cố này chưa có tọa độ bản đồ cụ thể.');
      return;
    }
    const [lng, lat] = mission.location.coordinates;
    const url = `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
    Linking.openURL(url).catch(() => {
      Alert.alert('Không thể mở bản đồ', 'Thiết bị không hỗ trợ ứng dụng bản đồ điều hướng.');
    });
  };

  // Gọi điện thoại trực tiếp cho nạn nhân
  const callVictimPhone = () => {
    const phone = mission?.can_manage_mission ? mission.reporter_contact_phone : undefined;
    if (!phone) return;
    Linking.openURL(`tel:${phone}`).catch(() => Alert.alert('Không thể gọi điện', 'Thiết bị không hỗ trợ cuộc gọi điện thoại.'));
  };

  // Xử lý Tiếp nhận
  const handleAccept = async () => {
    if (!mission?.can_manage_mission) return;
    setActionLoading(true);
    try {
      await ResponseApi.acceptMission(mission.id, mission.version);
      Alert.alert('Đã tiếp nhận', 'Việc tiếp nhận nhiệm vụ đã được ghi nhận.');
      fetchDetail();
    } catch (e: any) {
      Alert.alert('Lỗi tiếp nhận', getApiErrorMessage(e, 'Không thể tiếp nhận nhiệm vụ.'));
      if (isApiErrorCode(e, 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID')) await fetchDetail();
    } finally {
      setActionLoading(false);
    }
  };

  // Xử lý Từ chối hoặc Báo thất bại
  const handleDeclineSubmit = async () => {
    if (!mission?.can_manage_mission) return;
    if (mission.status !== 'OFFERED' && failureBlocked) return;
    const reason = declineReason.trim();
    if (!reason) {
      setFormErrors((current) => ({ ...current, declineReason: 'Vui lòng nêu rõ lý do từ chối hoặc trở ngại.' }));
      return;
    }
    if (reason.length > 2000) {
      setFormErrors((current) => ({ ...current, declineReason: 'Lý do không được vượt quá 2.000 ký tự.' }));
      return;
    }
    setFormErrors((current) => ({ ...current, declineReason: undefined }));
    setActionLoading(true);
    try {
      if (mission.status === 'OFFERED') {
        await ResponseApi.declineMission(mission.id, mission.version, reason);
        Alert.alert('Đã từ chối', 'Lý do từ chối nhiệm vụ đã được ghi nhận.');
      } else {
        const result = await submitMissionProgress(mission.version, 'FAILED', reason);
        if (result.status === 'QUEUED') {
          setShowDeclineModal(false);
          Alert.alert(
            'Tiến độ đang chờ gửi',
            'Thao tác được lưu trên thiết bị nhưng máy chủ chưa xác nhận. Hãy thử gửi lại khi có kết nối.',
          );
          return;
        }
        if (result.status === 'REJECTED') throw result.error;
        if (result.status === 'BUSY') return;
        setShowDeclineModal(false);
        Alert.alert('Đã ghi nhận', mission.team.reporting_mode === 'APP'
          ? 'Đã ghi nhận nhiệm vụ không thành công. Nếu đội còn giữ hàng, mở mục Hàng cứu trợ để yêu cầu trả về kho.'
          : 'Đã ghi nhận nhiệm vụ không thành công.');
        return;
      }
      setShowDeclineModal(false);
      goBackOrHome(router);
    } catch (e: any) {
      if (isApiErrorCode(e, 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID')) await fetchDetail();
      if (isApiErrorCode(e, 'ROUTE_PICKUP_REQUIRED')) {
        setShowDeclineModal(false);
        setRouteRefreshToken((value) => value + 1);
      }
      const fieldErrors = getApiFieldErrors(e, { reason: 'declineReason', note: 'declineReason' });
      if (fieldErrors.declineReason) {
        setFormErrors((current) => ({ ...current, ...fieldErrors }));
      } else {
        Alert.alert('Lỗi', getApiErrorMessage(e, 'Không thể cập nhật trạng thái nhiệm vụ.'));
      }
    } finally {
      setActionLoading(false);
    }
  };

  // Xử lý Chuyển trạng thái tiến độ (EN_ROUTE, ON_SCENE)
  const handleTransition = async (toStatus: MissionProgressTarget) => {
    if (!mission?.can_manage_mission) return;
    const result = await submitMissionProgress(mission.version, toStatus);
    if (result.status === 'QUEUED') {
      Alert.alert(
        'Tiến độ đang chờ gửi',
        'Thao tác được lưu trên thiết bị nhưng máy chủ chưa xác nhận. Hãy thử gửi lại khi có kết nối.',
      );
    } else if (result.status === 'REJECTED') {
      Alert.alert('Lỗi cập nhật', getApiErrorMessage(result.error, 'Không thể cập nhật trạng thái.'));
    }
  };

  // Ghi nhận kết quả hoàn thành nhiệm vụ (kèm ảnh bằng chứng nếu có)
  const handleCompleteSubmit = async () => {
    if (!mission?.can_manage_mission || supplyBlock) return;
    const outcome = outcomeNote.trim();
    if (!outcome) {
      setFormErrors((current) => ({ ...current, outcomeNote: 'Vui lòng nhập báo cáo kết quả nhiệm vụ.' }));
      return;
    }
    if (outcome.length > 2000) {
      setFormErrors((current) => ({ ...current, outcomeNote: 'Báo cáo kết quả không được vượt quá 2.000 ký tự.' }));
      return;
    }
    setFormErrors((current) => ({ ...current, outcomeNote: undefined, evidence: undefined }));
    setActionLoading(true);
    let uploadWarning = '';
    try {
      if (completionImage) {
        const mimeType = getSupportedEvidenceMimeType(completionImage);
        if (!isNetworkAvailable) {
          uploadWarning = 'Tệp minh chứng chưa được gửi vì thiết bị đang ngoại tuyến.';
        } else if (!mimeType) {
          uploadWarning = 'Tệp minh chứng chưa được gửi vì định dạng chưa được hỗ trợ.';
        } else if (completionImage.fileSize !== undefined && completionImage.fileSize > getEvidenceSizeLimitBytes(mimeType)) {
          uploadWarning = 'Tệp minh chứng chưa được gửi vì vượt quá giới hạn dung lượng.';
        } else {
          try {
            if (!evidenceUploadKey.current || evidenceUploadKey.current.uri !== completionImage.uri) {
              evidenceUploadKey.current = { uri: completionImage.uri, key: generateUUID() };
            }
            const uploadKey = evidenceUploadKey.current.key;
            await ResponseApi.uploadMissionEvidence(mission.id, {
              uri: completionImage.uri,
              name: completionImage.fileName || `mission-${mission.id}-${Date.now()}${mimeType === 'video/mp4' ? '.mp4' : mimeType === 'image/png' ? '.png' : '.jpg'}`,
              type: mimeType,
            }, uploadKey);
          } catch (uploadError) {
            if (isApiErrorCode(uploadError, 'STORAGE_UNAVAILABLE')) {
              // The backend records this attachment as FAILED; retry it with a new key.
              evidenceUploadKey.current = null;
            }
            uploadWarning = `Tệp minh chứng chưa được gửi. ${getApiErrorMessage(uploadError, 'Không thể tải tệp lên.')}`;
          }
        }
        if (uploadWarning) setFormErrors((current) => ({ ...current, evidence: uploadWarning }));
      }

      const result = await submitMissionProgress(mission.version, 'COMPLETED', undefined, outcome);
      if (result.status === 'QUEUED') {
        setShowCompleteModal(false);
        setCompletionImage(null);
        evidenceUploadKey.current = null;
        Alert.alert(
          'Tiến độ đang chờ gửi',
          `Báo cáo kết quả được lưu trên thiết bị nhưng máy chủ chưa xác nhận. Hãy thử gửi lại khi có kết nối.${uploadWarning ? `\n\n${uploadWarning}` : ''}`,
        );
        return;
      }
      if (result.status === 'REJECTED') throw result.error;
      if (result.status === 'BUSY') return;
      Alert.alert('Đã ghi nhận kết quả', `Đã ghi nhận kết quả hoàn thành nhiệm vụ.${uploadWarning ? `\n\n${uploadWarning}` : ''}`);
      setShowCompleteModal(false);
      setCompletionImage(null);
      evidenceUploadKey.current = null;
      fetchDetail();
    } catch (e: any) {
      const fieldErrors = getApiFieldErrors(e, {
        'result.outcome_note': 'outcomeNote',
        outcome_note: 'outcomeNote',
      });
      if (fieldErrors.outcomeNote) {
        setFormErrors((current) => ({ ...current, ...fieldErrors }));
      }
      if (isApiErrorCode(e, 'VERSION_CONFLICT')) {
        await fetchDetail();
        Alert.alert('Nhiệm vụ đã thay đổi', 'Thông tin mới nhất đã được tải. Hãy kiểm tra lại rồi xác nhận hoàn thành lần nữa.');
      } else if (isApiErrorCode(e, 'ROUTE_PICKUP_REQUIRED', 'ROUTE_DELIVERY_REQUIRED', 'UNSETTLED_ISSUED_GOODS')) {
        setShowCompleteModal(false);
        setRouteRefreshToken((value) => value + 1);
        Alert.alert('Cần xử lý hàng cứu trợ', getApiErrorMessage(e, 'Hãy kiểm tra phiếu hàng trong mục Hàng cứu trợ rồi thử lại.'));
      } else if (!fieldErrors.outcomeNote) {
        Alert.alert('Lỗi', getApiErrorMessage(e, 'Không thể kết thúc nhiệm vụ.'));
      }
    } finally {
      setActionLoading(false);
    }
  };

  const completeSubmitDisabled = actionLoading || Boolean(supplyBlock) || !pendingTransitionLoaded || Boolean(activePendingTransition) || !outcomeNote.trim() || outcomeNote.length > 2000;
  const declineSubmitDisabled = actionLoading || (mission?.status !== 'OFFERED' && failureBlocked) || !pendingTransitionLoaded || Boolean(activePendingTransition) || !declineReason.trim() || declineReason.length > 2000;

  if (loading && missionId && currentUserId) {
    return (
      <ScreenContainer title="Chi Tiết Nhiệm Vụ" onBack={() => goBackOrHome(router)}>
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={THEME.colors.primary.main} />
          <Text style={styles.loadingText}>Đang tải chi tiết nhiệm vụ...</Text>
        </View>
      </ScreenContainer>
    );
  }

  if (!currentUserId || !mission || mission.id !== missionId) {
    return (
      <ScreenContainer title="Chi Tiết Nhiệm Vụ" onBack={() => goBackOrHome(router)}>
        {pendingTransitionNotice}
        <Text style={styles.errorText}>{currentUserId
          ? detailError ?? 'Không tìm thấy thông tin nhiệm vụ này.'
          : 'Hãy đăng nhập để xem chi tiết nhiệm vụ.'}</Text>
        {currentUserId && detailError && <TouchableOpacity accessibilityRole="button" onPress={() => void fetchDetail()}>
          <Text style={styles.loadingText}>Thử tải lại</Text>
        </TouchableOpacity>}
      </ScreenContainer>
    );
  }

  const categoryInfo = INCIDENT_CATEGORIES[mission.category ?? 'UNKNOWN'] || { label: 'Sự cố cứu hộ' };
  const kindInfo = mission.mission_kind ? MISSION_KIND_LABELS[mission.mission_kind] : null;
  const timeline = mission.timeline.items;
  const evidence = mission.evidence.items;
  const requestEvidence = mission.request_evidence?.items ?? [];
  const canManageMission = mission.can_manage_mission === true;
  const reporterContactPhone = canManageMission ? mission.reporter_contact_phone : undefined;
  const beneficiaryContactPhone = canManageMission ? mission.beneficiary_contact_phone : undefined;
  const alternateContact = canManageMission ? mission.alternate_contact : undefined;
  const isDeliveryMission = mission.mission_kind === 'DELIVERY';
  const isCombinedMission = mission.mission_kind === 'COMBINED';
  const missionTitle = isDeliveryMission
    ? 'Chi Tiết Nhiệm Vụ Tiếp Tế'
    : isCombinedMission
      ? 'Chi Tiết Nhiệm Vụ Cứu Nạn & Tiếp Tế'
      : 'Chi Tiết Nhiệm Vụ Cứu Nạn';
  const locationTitle = isDeliveryMission
    ? 'VỊ TRÍ ĐIỂM NHIỆM VỤ'
    : isCombinedMission
      ? 'VỊ TRÍ TIẾP NHẬN HỖ TRỢ'
      : 'VỊ TRÍ HIỆN TRƯỜNG';
  const outcomeTitle = isDeliveryMission
    ? 'BÁO CÁO KẾT QUẢ TIẾP TẾ'
    : isCombinedMission
      ? 'BÁO CÁO KẾT QUẢ CỨU NẠN & TIẾP TẾ'
      : 'BÁO CÁO KẾT QUẢ CỨU NẠN';

  return (
    <ScreenContainer
      title={missionTitle}
      subtitle={`Mã: ${mission.id.slice(0, 8)}`}
      onBack={() => goBackOrHome(router)}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            setRouteRefreshToken((value) => value + 1);
            void fetchDetail().finally(() => setRefreshing(false));
          }}
          colors={[THEME.colors.primary.main]}
        />
      }
    >
      {detailError && <Text style={styles.errorText} accessibilityLiveRegion="polite">{detailError}</Text>}
      {mission.is_routed ? (
        <RoutedMissionSection
          missionId={mission.id}
          anchorRequestId={mission.request_id}
          categoryLabel={categoryInfo.label}
          kindInfo={kindInfo}
          declaredDanger={mission.declared_danger}
          requestEvidence={requestEvidence}
          refreshToken={routeRefreshToken}
          selfSupplied={mission.team.reporting_mode === 'COORDINATOR'}
          onChanged={() => { void fetchDetail(); }}
          onViewEvidence={handleViewEvidence}
        />
      ) : (
        <>
      {pendingTransitionNotice}
      {mission.location?.coordinates ? (
        <MissionRouteMapCard
          title="Bản đồ hiện trường"
          view={{ route: null, stops: [{
            id: mission.id, request_id: mission.request_id, sequence: 1, kind: 'SOS', status: 'PENDING',
            location: { longitude: mission.location.coordinates[0], latitude: mission.location.coordinates[1] },
          }] }}
        />
      ) : null}
      {/* 1. THẺ TỔNG QUAN SỰ CỐ */}
      <View style={styles.card}>
        <View style={styles.headerRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, flex: 1, marginRight: 8 }}>
            <View style={styles.categoryPill}>
              <Text style={styles.categoryText}>{categoryInfo.label}</Text>
            </View>
            {kindInfo && (
              <View style={[styles.kindPill, { backgroundColor: kindInfo.bg }]}>
                <Text style={[styles.kindText, { color: kindInfo.color }]}>{kindInfo.label}</Text>
              </View>
            )}
          </View>
          <StatusBadge missionStatus={mission.status} />
        </View>

        {mission.declared_danger && (
          <View style={styles.dangerAlertBox}>
            <AlertTriangle size={18} color={THEME.colors.emergency.main} />
            <Text style={styles.dangerAlertText}>NGUY CƠ ĐE DỌA TÍNH MẠNG TỨC THỜI!</Text>
          </View>
        )}

        {mission.reporter_outcome && (
          <Text style={styles.situationUpdateText} accessibilityLiveRegion="polite">
            {TIMELINE_EVENT_LABELS[mission.reporter_outcome.event_type].title}
          </Text>
        )}

        <Text style={styles.descText}>
          {mission.description || 'Không có mô tả chi tiết từ người dân.'}
        </Text>

        <View style={styles.metaRow}>
          <View style={styles.metaCol}>
            <Users size={18} color={THEME.colors.text.secondary} />
            <Text style={styles.metaValue}>{mission.people_affected ?? 'Chưa rõ'}{mission.people_affected == null ? '' : ' người'}</Text>
            <Text style={styles.metaLabel}>Số người liên quan</Text>
          </View>

        </View>
      </View>

      {mission.current_situation?.changed_since_assignment ? (
        <View style={styles.situationUpdateCard}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
            <AlertTriangle size={16} color="#B45309" />
            <Text style={styles.situationUpdateTitle}>TÌNH HÌNH HIỆN TRƯỜNG ĐÃ CẬP NHẬT</Text>
          </View>
          {mission.current_situation.declared_danger ? (
            <Text style={styles.situationUpdateDanger}>Cảnh báo: Có nguy cơ đe dọa tính mạng tức thời.</Text>
          ) : null}
          {mission.current_situation.description ? (
            <Text style={styles.situationUpdateText}>{mission.current_situation.description}</Text>
          ) : null}
          <Text style={styles.situationUpdateMeta}>
            Số người: {mission.current_situation.people_affected ?? 'Chưa rõ'}
            {mission.current_situation.children_count != null ? ` · Trẻ em: ${mission.current_situation.children_count}` : ''}
            {mission.current_situation.elderly_count != null ? ` · Người cao tuổi: ${mission.current_situation.elderly_count}` : ''}
          </Text>
          {mission.current_situation.location?.coordinates ? (
            <Text style={styles.situationUpdateMeta}>
              Đã cập nhật vị trí mới trên bản đồ
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* 2. VỊ TRÍ & ĐIỀU HƯỚNG BẢN ĐỒ */}
      <View style={styles.card}>
        <Text style={styles.cardSectionTitle}>{locationTitle}</Text>
        {mission.location?.coordinates ? (
          <>
            <Text style={styles.coordsText}>
              Đã ghim vị trí hiện trường trên bản đồ
            </Text>

            <TouchableOpacity style={styles.navigateBtn} onPress={openExternalMaps} activeOpacity={0.85}>
              <Navigation size={20} color="#FFFFFF" />
              <Text style={styles.navigateBtnText}>Mở Bản Đồ Google Maps Chỉ Đường</Text>
            </TouchableOpacity>
          </>
        ) : (
          <Text style={styles.coordsText}>
            Chưa có thông tin tọa độ GPS cụ thể của nhiệm vụ.
          </Text>
        )}
      </View>

      {/* 3. LIÊN HỆ HIỆN TRƯỜNG */}
      <View style={styles.card}>
        <Text style={styles.cardSectionTitle}>LIÊN HỆ HIỆN TRƯỜNG</Text>
        <>
            {beneficiaryContactPhone ? (
              <View style={styles.contactRow}>
                <View>
                  <Text style={styles.phoneText}>{beneficiaryContactPhone}</Text>
                  <Text style={styles.phoneLabel}>Số điện thoại người nhận hỗ trợ</Text>
                </View>
                <TouchableOpacity
                  style={styles.callBtn}
                  onPress={() => Linking.openURL(`tel:${beneficiaryContactPhone}`).catch(() =>
                    Alert.alert('Không thể gọi điện', 'Thiết bị không hỗ trợ cuộc gọi điện thoại.')
                  )}
                >
                  <Phone size={18} color="#FFFFFF" />
                  <Text style={styles.callBtnText}>Gọi điện</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {reporterContactPhone ? (
              <View style={styles.contactRow}>
                <View>
                  <Text style={styles.phoneText}>{reporterContactPhone}</Text>
                  <Text style={styles.phoneLabel}>Số điện thoại người báo cứu hộ</Text>
                </View>
                <TouchableOpacity style={styles.callBtn} onPress={callVictimPhone}>
                  <Phone size={18} color="#FFFFFF" />
                  <Text style={styles.callBtnText}>Gọi điện</Text>
                </TouchableOpacity>
              </View>
            ) : null}

            {alternateContact ? (
              <View style={[styles.contactRow, { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderColor: THEME.colors.surface.border }]}>
                <View>
                  <Text style={styles.phoneText}>{alternateContact.phone || 'Chưa cung cấp SĐT'}</Text>
                  <Text style={styles.phoneLabel}>Người liên hệ phụ: {alternateContact.name}</Text>
                </View>
                {alternateContact.phone ? (
                  <TouchableOpacity
                    style={styles.callBtn}
                    onPress={() => Linking.openURL(`tel:${alternateContact.phone}`).catch(() =>
                      Alert.alert('Không thể gọi điện', 'Thiết bị không hỗ trợ cuộc gọi điện thoại.')
                    )}
                  >
                    <Phone size={18} color="#FFFFFF" />
                    <Text style={styles.callBtnText}>Gọi điện</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
            {!beneficiaryContactPhone && !reporterContactPhone && !alternateContact ? (
              <Text style={styles.noContactText}>
                {canManageMission
                  ? 'Hồ sơ hiện không có thông tin liên hệ được cung cấp.'
                  : 'Thông tin liên hệ hiện trường chỉ hiển thị với đội trưởng.'}
              </Text>
            ) : null}
        </>
      </View>

      {/* 4. KẾT QUẢ THỰC ĐỊA (KHI ĐÃ HOÀN THÀNH) */}
      {/* 5. TIẾN TRÌNH NHIỆM VỤ (TIMELINE) */}
      {timeline.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardSectionTitle}>TIẾN TRÌNH NHIỆM VỤ</Text>
          {timeline.map((evt, idx) => {
            const info = MISSION_STATUS_LABELS[evt.to_status as MissionStatus] || { label: evt.to_status };
            const isLast = idx === timeline.length - 1;
            const dateObj = new Date(evt.occurred_at);
            const timeStr = !isNaN(dateObj.getTime())
              ? `${String(dateObj.getHours()).padStart(2, '0')}:${String(dateObj.getMinutes()).padStart(2, '0')} · ${String(dateObj.getDate()).padStart(2, '0')}/${String(dateObj.getMonth() + 1).padStart(2, '0')}`
              : undefined;
            const desc = evt.outcome_note
              ? `Kết quả: ${evt.outcome_note}`
              : evt.to_status !== 'OFFERED' && evt.reason
                ? `Lý do: ${evt.reason}`
                : evt.recorded_basis
                  ? `Điều phối viên ghi thay qua ${RECORDED_BASIS_LABELS[evt.recorded_basis] || 'liên lạc khác'}`
                  : `Trạng thái: ${info.label}`;
            return (
              <TimelineStep
                key={evt.id || idx}
                title={info.label}
                description={desc}
                timestamp={timeStr}
                isCompleted={true}
                isCurrent={isLast}
                isLast={isLast}
              />
            );
          })}
        </View>
      )}

      {/* 5b. ẢNH / VIDEO HIỆN TRƯỜNG TỪ NGƯỜI BÁO SOS (DÀNH CHO ĐỘI TRƯỞNG) */}
      {requestEvidence.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardSectionTitle}>ẢNH / VIDEO HIỆN TRƯỜNG SOS ({requestEvidence.length})</Text>
          {loadingEvidence && (
            <ActivityIndicator size="small" color={THEME.colors.primary.main} style={{ marginBottom: 8 }} />
          )}
          <View style={styles.evidenceGrid}>
            {requestEvidence.map((ev) => (
              <TouchableOpacity
                key={ev.id}
                style={styles.evidenceThumbCard}
                onPress={() => handleViewEvidence(ev.id, ev.detected_mime)}
                activeOpacity={0.8}
              >
                {ev.detected_mime === 'video/mp4'
                  ? <Video size={22} color={THEME.colors.emergency.main} />
                  : <ImageIcon size={22} color={THEME.colors.emergency.main} />}
                <Text style={styles.evidenceThumbText} numberOfLines={1}>
                  {ev.detected_mime.includes('video') ? 'Video hiện trường SOS' : 'Ảnh hiện trường SOS'}
                </Text>
                <Text style={styles.evidenceSizeText}>
                  {(ev.size_bytes / (1024 * 1024)).toFixed(1)} MB · Chạm để xem
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      {/* 6. MINH CHỨNG HIỆN TRƯỜNG ĐÃ TẢI LÊN */}
      {evidence.length > 0 && (
        <View style={styles.card}>
          <Text style={styles.cardSectionTitle}>ẢNH / VIDEO MINH CHỨNG ({evidence.length})</Text>
          {loadingEvidence && (
            <ActivityIndicator size="small" color={THEME.colors.primary.main} style={{ marginBottom: 8 }} />
          )}
          <View style={styles.evidenceGrid}>
            {evidence.map((ev) => (
              <TouchableOpacity
                key={ev.id}
                style={styles.evidenceThumbCard}
                onPress={() => handleViewEvidence(ev.id, ev.detected_mime)}
                activeOpacity={0.8}
              >
                {ev.detected_mime === 'video/mp4'
                  ? <Video size={22} color={THEME.colors.primary.main} />
                  : <ImageIcon size={22} color={THEME.colors.primary.main} />}
                <Text style={styles.evidenceThumbText} numberOfLines={1}>
                  {ev.detected_mime.includes('video') ? 'Video minh chứng' : 'Ảnh minh chứng'}
                </Text>
                <Text style={styles.evidenceSizeText}>
                  {(ev.size_bytes / (1024 * 1024)).toFixed(1)} MB · Chạm để xem
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      )}

      {mission.status !== 'OFFERED' && mission.team.reporting_mode === 'APP' && (
        <MissionSupplyCard key={mission.id} missionId={mission.id} missionStatus={mission.status} refreshToken={routeRefreshToken}
          collapseOptionalRequest={mission.mission_kind === 'RESCUE'} onSupplyBlock={updateSupplyBlock} />
      )}

      {/* Quyền thao tác được máy chủ kiểm tra theo trạng thái nhiệm vụ và thành viên hiện tại. */}
      <View style={styles.actionSection}>
        {canManageMission ? (
          <>
          <Text style={styles.memberActionSub}>Bạn là đội trưởng của đội được giao. Hãy cập nhật nhiệm vụ theo tình hình thực tế.</Text>
          {(mission.status === 'ON_SCENE' || (ACTIVE_MISSION_STATUSES.includes(mission.status) && failureBlocked)) && supplyBlockMessage && (
            <Text style={styles.memberActionSub}>{supplyBlockMessage}</Text>
          )}
          {actionLoading && <ActivityIndicator size="small" color={THEME.colors.primary.main} style={{ marginBottom: 10 }} />}

          {/* Khi mới nhận (OFFERED) */}
          {mission.status === 'OFFERED' && (
            <View style={styles.buttonRow}>
              <TouchableOpacity
                style={[styles.declineBtn, (actionLoading || !pendingTransitionLoaded || Boolean(activePendingTransition)) && { opacity: 0.6 }]}
                onPress={() => {
                  setFormErrors((current) => ({ ...current, declineReason: undefined }));
                  setShowDeclineModal(true);
                }}
                disabled={actionLoading || !pendingTransitionLoaded || Boolean(activePendingTransition)}
              >
                <XCircle size={18} color={THEME.colors.emergency.main} />
                <Text style={styles.declineBtnText}>Từ Chối</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.acceptBtn, (actionLoading || !pendingTransitionLoaded || Boolean(activePendingTransition)) && { opacity: 0.6 }]}
                onPress={handleAccept}
                disabled={actionLoading || !pendingTransitionLoaded || Boolean(activePendingTransition)}
              >
                <CheckCircle2 size={18} color="#FFFFFF" />
                <Text style={styles.acceptBtnText}>Tiếp Nhận Nhiệm Vụ</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Khi đã tiếp nhận (ACCEPTED) */}
          {mission.status === 'ACCEPTED' && (
            <View>
              <TouchableOpacity
                style={styles.primaryActionBtn}
                onPress={() => void handleTransition('EN_ROUTE')}
                disabled={actionLoading || !pendingTransitionLoaded || Boolean(activePendingTransition)}
              >
                <Truck size={20} color="#FFFFFF" />
                <Text style={styles.primaryActionText}>Bắt đầu di chuyển đến điểm nhiệm vụ</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.failedBtn, failureBlocked && { opacity: 0.55 }]}
                onPress={() => {
                  setDeclineReason('');
                  setShowDeclineModal(true);
                }}
                disabled={actionLoading || failureBlocked || !pendingTransitionLoaded || Boolean(activePendingTransition)}
              >
                <Text style={styles.failedBtnText}>Báo không thể triển khai nhiệm vụ</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Khi đang di chuyển (EN_ROUTE) */}
          {mission.status === 'EN_ROUTE' && (
            <View>
              <TouchableOpacity
                style={[styles.primaryActionBtn, { backgroundColor: '#7C3AED' }]}
                onPress={() => void handleTransition('ON_SCENE')}
                disabled={actionLoading || !pendingTransitionLoaded || Boolean(activePendingTransition)}
              >
                <Flag size={20} color="#FFFFFF" />
                <Text style={styles.primaryActionText}>Xác nhận đã tiếp cận điểm nhiệm vụ</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.failedBtn, failureBlocked && { opacity: 0.55 }]}
                onPress={() => {
                  setDeclineReason('');
                  setShowDeclineModal(true);
                }}
                disabled={actionLoading || failureBlocked || !pendingTransitionLoaded || Boolean(activePendingTransition)}
              >
                <Text style={styles.failedBtnText}>Báo không thể tiếp cận điểm nhiệm vụ</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Khi đã ở hiện trường (ON_SCENE) */}
          {mission.status === 'ON_SCENE' && (
            <View>
              <TouchableOpacity
                style={[styles.primaryActionBtn, { backgroundColor: THEME.colors.success.main }, supplyBlock && { opacity: 0.55 }]}
                onPress={() => {
                  setFormErrors((current) => ({ ...current, outcomeNote: undefined }));
                  setOutcomeNote((current) => current.trim() ? current : 'Đã hỗ trợ xong tại hiện trường.');
                  setShowCompleteModal(true);
                }}
                disabled={actionLoading || Boolean(supplyBlock) || !pendingTransitionLoaded || Boolean(activePendingTransition)}
              >
                <FileCheck size={20} color="#FFFFFF" />
                <Text style={styles.primaryActionText}>Báo cáo hoàn thành nhiệm vụ</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.failedBtn, failureBlocked && { opacity: 0.55 }]}
                onPress={() => {
                  setDeclineReason('');
                  setShowDeclineModal(true);
                }}
                disabled={actionLoading || failureBlocked || !pendingTransitionLoaded || Boolean(activePendingTransition)}
              >
                <Text style={styles.failedBtnText}>Báo không thể hoàn thành nhiệm vụ</Text>
              </TouchableOpacity>
            </View>
          )}
          </>
        ) : (
          <View style={styles.roleNotice}>
            <Info size={18} color={THEME.colors.primary.main} />
            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text style={styles.roleNoticeTitle}>Chế độ xem nhiệm vụ</Text>
              <Text style={styles.roleNoticeText}>
                Chỉ đội trưởng đang phụ trách mới có thể cập nhật nhiệm vụ.
              </Text>
            </View>
          </View>
        )}
      </View>
        </>
      )}

      {/* MODAL HOÀN THÀNH NHIỆM VỤ */}
      <Modal visible={showCompleteModal} transparent={true} animationType="slide" onRequestClose={() => { if (!actionLoading) setShowCompleteModal(false); }}>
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
          <View style={[styles.modalContent, { paddingBottom: 20 + insets.bottom }]}>
            <Text style={styles.modalTitle}>{outcomeTitle}</Text>
            <Text style={styles.modalSubtitle}>
              Mô tả kết quả thực tế để trung tâm điều phối cập nhật hồ sơ:
            </Text>

            <CompactTextInput
              label="Kết quả hoàn thành nhiệm vụ"
              required
              style={styles.modalInput}
              placeholder="Mô tả kết quả, số người hoặc hàng hóa đã hỗ trợ và nơi bàn giao (nếu có)..."
              placeholderTextColor={THEME.colors.text.muted}
              value={outcomeNote}
              onChangeText={(value) => {
                setOutcomeNote(value);
                setFormErrors((current) => ({
                  ...current,
                  outcomeNote: value.length > 2000 ? 'Báo cáo kết quả không được vượt quá 2.000 ký tự.' : undefined,
                }));
              }}
              onBlur={() => {
                if (!outcomeNote.trim()) setFormErrors((current) => ({ ...current, outcomeNote: 'Báo cáo kết quả nhiệm vụ là bắt buộc.' }));
              }}
              multiline={true}
              numberOfLines={4}
              maxLength={2001}
            />
            <FormFieldError message={formErrors.outcomeNote} />

            {/* ĐÍNH KÈM ẢNH HOẶC VIDEO MINH CHỨNG */}
            <View style={styles.imagePickerSection}>
              <Text style={styles.imageSectionTitle}>ẢNH HOẶC VIDEO MP4 MINH CHỨNG (KHUYẾN KHÍCH):</Text>
              {completionImage ? (
                <View style={styles.imagePreviewContainer}>
                  {getSupportedEvidenceMimeType(completionImage) === 'video/mp4' ? (
                    <View style={styles.videoPreview}>
                      <Video size={24} color={THEME.colors.primary.main} />
                      <Text style={styles.videoPreviewText} numberOfLines={2}>
                        {completionImage.fileName || 'Video MP4 đã chọn'}
                      </Text>
                    </View>
                  ) : (
                    <Image source={{ uri: completionImage.uri }} style={styles.imagePreview} />
                  )}
                  <TouchableOpacity
                    style={styles.removeImageBtn}
                    onPress={() => {
                      setCompletionImage(null);
                      evidenceUploadKey.current = null;
                    }}
                    activeOpacity={0.8}
                  >
                    <X size={16} color="#FFFFFF" />
                  </TouchableOpacity>
                </View>
              ) : (
                <MediaPickerButton
                  onCapturePhoto={handleCapturedPhoto}
                  onPickLibrary={pickEvidence}
                  label="Thêm ảnh / video minh chứng"
                  subLabel="Mở máy ảnh hoặc chọn từ thư viện"
                />
              )}
            </View>

            <FormFieldError message={completionImage ? formErrors.evidence : undefined} />
            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => {
                  setShowCompleteModal(false);
                  setCompletionImage(null);
                  evidenceUploadKey.current = null;
                }}
              >
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, { backgroundColor: THEME.colors.success.main }, completeSubmitDisabled && { opacity: 0.5 }]}
                onPress={handleCompleteSubmit}
                disabled={completeSubmitDisabled}
              >
                {actionLoading ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalSubmitText}>Xác Nhận Hoàn Thành</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* MODAL TỪ CHỐI / BÁO THẤT BẠI */}
      <Modal visible={showDeclineModal} transparent={true} animationType="slide" onRequestClose={() => { if (!actionLoading) setShowDeclineModal(false); }}>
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
          <View style={[styles.modalContent, { paddingBottom: 20 + insets.bottom }]}>
            <Text style={[styles.modalTitle, { color: THEME.colors.emergency.main }]}>
              LÝ DO TỪ CHỐI / TRỞ NGẠI
            </Text>
            <Text style={styles.modalSubtitle}>
              Nêu rõ lý do để điều phối viên cập nhật phương án xử lý:
            </Text>
            <CompactTextInput
              label="Lý do từ chối hoặc trở ngại"
              required
              style={styles.modalInput}
              placeholder="Ví dụ: Nước chảy quá xiết, sạt lở chia cắt đường không thể đưa ca nô vào..."
              placeholderTextColor={THEME.colors.text.muted}
              value={declineReason}
              onChangeText={(value) => {
                setDeclineReason(value);
                setFormErrors((current) => ({
                  ...current,
                  declineReason: value.length > 2000 ? 'Lý do không được vượt quá 2.000 ký tự.' : undefined,
                }));
              }}
              onBlur={() => {
                if (!declineReason.trim()) setFormErrors((current) => ({ ...current, declineReason: 'Lý do từ chối hoặc trở ngại là bắt buộc.' }));
              }}
              multiline={true}
              numberOfLines={4}
              maxLength={2001}
            />
            <FormFieldError message={formErrors.declineReason} />

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setShowDeclineModal(false)}
              >
                <Text style={styles.modalCancelText}>Đóng</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalSubmitBtn, { backgroundColor: THEME.colors.emergency.main }, declineSubmitDisabled && { opacity: 0.5 }]}
                onPress={handleDeclineSubmit}
                disabled={declineSubmitDisabled}
              >
                <Text style={styles.modalSubmitText}>Gửi Báo Cáo</Text>
              </TouchableOpacity>
            </View>
          </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>

      {/* MODAL XEM ẢNH MINH CHỨNG PHÓNG TO */}
      <Modal visible={Boolean(previewImageUri)} transparent animationType="fade" onRequestClose={() => setPreviewImageUri(null)}>
        <View style={styles.previewModalOverlay}>
          <TouchableOpacity
            style={styles.previewModalClose}
            onPress={() => setPreviewImageUri(null)}
          >
            <X size={24} color="#FFFFFF" />
          </TouchableOpacity>
          {previewImageUri ? (
            previewImageError ? (
              <Text style={styles.previewImageErrorText}>Không tải được ảnh minh chứng. Vui lòng kiểm tra kết nối rồi thử lại.</Text>
            ) : (
              <Image
                source={{ uri: previewImageUri }}
                style={styles.previewFullImage}
                resizeMode="contain"
                onError={() => setPreviewImageError(true)}
              />
            )
          ) : null}
        </View>
      </Modal>
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  pendingTransitionBox: {
    backgroundColor: THEME.colors.warning.bg,
    borderColor: THEME.colors.warning.light,
    borderWidth: 1,
    borderRadius: 12,
    padding: 13,
    marginBottom: 14,
  },
  pendingTransitionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 6,
  },
  pendingTransitionTitle: {
    color: THEME.colors.warning.dark,
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '800',
  },
  pendingTransitionText: {
    color: THEME.colors.warning.dark,
    fontSize: THEME.typography.fontSizes.xs,
    lineHeight: 18,
  },
  pendingTransitionButton: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    marginTop: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: THEME.colors.primary.main,
  },
  pendingTransitionButtonDisabled: {
    opacity: 0.65,
  },
  pendingTransitionButtonText: {
    color: '#FFFFFF',
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '700',
  },
  card: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  categoryPill: {
    backgroundColor: THEME.colors.surface.background,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  kindPill: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  kindText: {
    fontSize: 11,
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
    padding: 10,
    borderRadius: 8,
    marginBottom: 10,
  },
  dangerAlertText: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.colors.emergency.dark,
    marginLeft: 6,
  },
  descText: {
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
    lineHeight: 22,
    marginBottom: 16,
  },
  metaRow: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
    paddingTop: 12,
  },
  metaCol: {
    flex: 1,
    alignItems: 'center',
  },
  metaValue: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    marginTop: 4,
  },
  metaLabel: {
    fontSize: 10,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  cardSectionTitle: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '800',
    color: THEME.colors.text.secondary,
    letterSpacing: 0.5,
    marginBottom: 6,
  },
  coordsText: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    marginBottom: 12,
  },
  navigateBtn: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.primary.main,
    height: 46,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    ...THEME.shadows.sm,
  },
  navigateBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: THEME.typography.fontSizes.xs + 1,
    marginLeft: 8,
  },
  contactRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 6,
  },
  phoneText: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  phoneLabel: {
    fontSize: 11,
    color: THEME.colors.text.muted,
    marginTop: 2,
  },
  callBtn: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.success.main,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    alignItems: 'center',
  },
  callBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: THEME.typography.fontSizes.xs,
    marginLeft: 6,
  },
  noContactText: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.muted,
    marginTop: 4,
  },
  actionSection: {
    marginTop: 8,
    marginBottom: 40,
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  declineBtn: {
    flex: 1,
    flexDirection: 'row',
    height: 50,
    backgroundColor: THEME.colors.emergency.bg,
    borderWidth: 1,
    borderColor: THEME.colors.emergency.border,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 6,
  },
  declineBtnText: {
    color: THEME.colors.emergency.main,
    fontWeight: '800',
    fontSize: THEME.typography.fontSizes.sm,
    marginLeft: 6,
  },
  acceptBtn: {
    flex: 2,
    flexDirection: 'row',
    height: 50,
    backgroundColor: THEME.colors.primary.main,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
    ...THEME.shadows.md,
  },
  acceptBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: THEME.typography.fontSizes.sm,
    marginLeft: 6,
  },
  primaryActionBtn: {
    flexDirection: 'row',
    height: 52,
    backgroundColor: THEME.colors.primary.main,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    ...THEME.shadows.md,
  },
  primaryActionText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: THEME.typography.fontSizes.sm + 1,
    marginLeft: 8,
    letterSpacing: 0.5,
  },
  failedBtn: {
    alignItems: 'center',
    paddingVertical: 12,
    marginTop: 10,
  },
  failedBtnText: {
    color: THEME.colors.emergency.main,
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '700',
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
  errorText: {
    textAlign: 'center',
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.emergency.main,
    marginTop: 40,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  modalScroll: {
    flex: 1,
  },
  modalScrollContent: {
    flexGrow: 1,
    justifyContent: 'flex-end',
    paddingTop: 20,
  },
  modalContent: {
    backgroundColor: THEME.colors.surface.card,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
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
  modalInput: {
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
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 16,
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
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
  },
  modalSubmitText: {
    color: '#FFFFFF',
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
  },
  imagePickerSection: {
    marginTop: 14,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  imageSectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    color: THEME.colors.text.secondary,
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  imageBtnRow: {
    flexDirection: 'row',
    gap: 10,
  },
  imagePickerBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    paddingVertical: 10,
  },
  imagePickerBtnText: {
    marginLeft: 6,
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  imagePreviewContainer: {
    position: 'relative',
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  imagePreview: {
    width: 100,
    height: 100,
    borderRadius: 10,
  },
  videoPreview: {
    width: 160,
    minHeight: 100,
    borderRadius: 10,
    padding: 12,
    backgroundColor: THEME.colors.primary.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  videoPreviewText: {
    marginTop: 6,
    color: THEME.colors.text.secondary,
    fontSize: THEME.typography.fontSizes.xs,
    textAlign: 'center',
  },
  removeImageBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    backgroundColor: THEME.colors.emergency.main,
    borderRadius: 12,
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  privacyNoteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#F8FAFC',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  privacyNoteTitle: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  privacyNoteDesc: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    lineHeight: 16,
    marginTop: 2,
  },
  memberActionBanner: {
    backgroundColor: '#EFF6FF',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    marginTop: 6,
    marginBottom: 20,
    ...THEME.shadows.sm,
  },
  memberActionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  memberActionTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1D4ED8',
    marginLeft: 6,
    letterSpacing: 0.5,
  },
  memberActionDesc: {
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '600',
    color: '#1E3A8A',
    lineHeight: 20,
    marginBottom: 10,
  },
  memberActionSub: {
    fontSize: 11,
    color: '#3B82F6',
    fontStyle: 'italic',
  },
  roleNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  roleNoticeTitle: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    marginBottom: 3,
  },
  roleNoticeText: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    lineHeight: 18,
  },
  evidenceGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginTop: 6,
  },
  evidenceThumbCard: {
    width: '48%',
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    alignItems: 'center',
  },
  evidenceThumbText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginTop: 6,
  },
  evidenceSizeText: {
    fontSize: 10,
    color: THEME.colors.text.muted,
    marginTop: 2,
  },
  previewModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  previewModalClose: {
    position: 'absolute',
    top: 50,
    right: 20,
    zIndex: 10,
    padding: 8,
  },
  previewFullImage: {
    width: '100%',
    height: '80%',
  },
  previewImageErrorText: {
    color: '#FFFFFF',
    fontSize: 15,
    textAlign: 'center',
    marginHorizontal: 28,
  },
  situationUpdateCard: {
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    gap: 4,
  },
  situationUpdateTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#B45309',
  },
  situationUpdateDanger: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.emergency.main,
  },
  situationUpdateText: {
    fontSize: 13,
    color: THEME.colors.text.primary,
    lineHeight: 19,
  },
  situationUpdateMeta: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
  },
});
