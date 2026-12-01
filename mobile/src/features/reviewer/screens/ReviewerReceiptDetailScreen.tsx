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
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  EyeOff,
  PackageCheck,
  ShieldAlert,
  User,
  Warehouse,
  X,
} from 'lucide-react-native';
import { THEME } from '../../../constants/theme';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { CatalogItemOption, LogisticsApi } from '../../../api/logisticsApi';
import { getApiErrorMessage, isApiErrorCode } from '../../../api/client';
import {
  DonationDriveItem,
  DonationReceiptDetail,
  ReceiptCountLinePayload,
  ReceiptReviewDecision,
} from '../../../types/api';
import { useAuthStore } from '../../../store/authStore';
import { useKeyboardHeight } from '../../../hooks/useKeyboardHeight';
import {
  EditableCountLine,
  ReceiptCountEditor,
} from '../components/ReceiptCountEditor';
import {
  formatDecimalInput,
  formatViDateTime,
  getDeliveryStatusMeta,
  RECEIPT_FLAG_LABELS,
  REVIEW_DECISION_META,
} from '../reviewerLabels';

function firstParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? '' : value ?? '';
}

export const ReviewerReceiptDetailScreen: React.FC = () => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const { isAuthenticated, isReviewer } = useAuthStore();
  const params = useLocalSearchParams<{
    receiptId?: string | string[];
    deliveryId?: string | string[];
    warehouseId?: string | string[];
    driveId?: string | string[];
    publicCode?: string | string[];
    driveTitle?: string | string[];
    warehouseName?: string | string[];
    donorName?: string | string[];
    donorPhone?: string | string[];
    deliveryStatus?: string | string[];
  }>();

  const initialReceiptId = firstParam(params.receiptId);
  const deliveryIdParam = firstParam(params.deliveryId);
  const warehouseIdParam = firstParam(params.warehouseId);
  const driveIdParam = firstParam(params.driveId);

  const [receiptId, setReceiptId] = useState(initialReceiptId);
  const [receipt, setReceipt] = useState<DonationReceiptDetail | null>(null);
  const [catalogItems, setCatalogItems] = useState<CatalogItemOption[]>([]);
  const [driveItems, setDriveItems] = useState<DonationDriveItem[]>([]);
  const [loading, setLoading] = useState(Boolean(initialReceiptId));
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [showHeldEditor, setShowHeldEditor] = useState(false);

  // Review modal (REJECT / REQUEST_RECOUNT / APPROVE)
  const [reviewModalVisible, setReviewModalVisible] = useState(false);
  const [reviewDecision, setReviewDecision] = useState<ReceiptReviewDecision>('REQUEST_RECOUNT');
  const [reviewReason, setReviewReason] = useState('');

  // Release-held modal
  const [releaseModalVisible, setReleaseModalVisible] = useState(false);
  const [releaseReason, setReleaseReason] = useState('');

  const loadSupportingData = useCallback(async (targetDriveId?: string) => {
    try {
      const [items, drive] = await Promise.all([
        LogisticsApi.getCatalogItems().catch(() => [] as CatalogItemOption[]),
        targetDriveId
          ? LogisticsApi.getDonationDriveDetail(targetDriveId).catch(() => null)
          : Promise.resolve(null),
      ]);
      setCatalogItems(items);
      if (drive?.items) setDriveItems(drive.items);
    } catch {
      // Danh mục bổ trợ không chặn hiển thị biên nhận.
    }
  }, []);

  const loadReceipt = useCallback(
    async (targetId: string) => {
      if (!targetId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setErrorMsg(null);
      try {
        const data = await LogisticsApi.getDonationReceipt(targetId);
        setReceipt(data);
        void loadSupportingData(data.drive_id || driveIdParam);
      } catch (err) {
        setErrorMsg(getApiErrorMessage(err, 'Không thể tải chi tiết biên nhận quyên góp.'));
      } finally {
        setLoading(false);
      }
    },
    [driveIdParam, loadSupportingData],
  );

  useFocusEffect(
    useCallback(() => {
      if (!isAuthenticated || !isReviewer()) return;
      if (receiptId) {
        void loadReceipt(receiptId);
      } else {
        void loadSupportingData(driveIdParam);
      }
    }, [driveIdParam, isAuthenticated, isReviewer, loadReceipt, loadSupportingData, receiptId]),
  );

  const onRefresh = async () => {
    if (!receiptId) return;
    setRefreshing(true);
    try {
      await loadReceipt(receiptId);
    } finally {
      setRefreshing(false);
    }
  };

  const handleMutationError = async (err: unknown, fallbackTitle: string) => {
    const msg = getApiErrorMessage(err, 'Thao tác chưa hoàn tất. Vui lòng thử lại.');
    Alert.alert(fallbackTitle, msg);
    if (
      receiptId &&
      (isApiErrorCode(err, 'VERSION_CONFLICT') || isApiErrorCode(err, 'STALE_REVISION'))
    ) {
      await loadReceipt(receiptId);
    }
  };

  const handleCreateReceipt = async () => {
    if (!deliveryIdParam || !warehouseIdParam) {
      Alert.alert('Thiếu thông tin phiếu', 'Không xác định được mã phiếu hoặc kho tiếp nhận.');
      return;
    }
    setSubmitting(true);
    try {
      const created = await LogisticsApi.createDonationReceipt(deliveryIdParam, warehouseIdParam);
      setReceiptId(created.id);
      setReceipt(created);
      void loadSupportingData(created.drive_id || driveIdParam);
      Alert.alert('Đã tạo biên nhận', 'Bạn có thể nhập kết quả kiểm đếm lần 1 ngay bên dưới.');
    } catch (err) {
      await handleMutationError(err, 'Không thể tạo biên nhận');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecordCount = async (lines: ReceiptCountLinePayload[], note?: string) => {
    if (!receipt) return;
    setSubmitting(true);
    try {
      const updated = await LogisticsApi.recordReceiptCount(receipt.id, {
        expected_version: receipt.version,
        lines,
        ...(note ? { note } : {}),
      });
      setReceipt(updated);
      setShowHeldEditor(false);
      Alert.alert(
        'Đã lưu kết quả kiểm đếm',
        updated.delivery.status === 'PENDING_REVIEW'
          ? 'Biên nhận đã chuyển sang trạng thái Chờ duyệt độc lập để người duyệt thứ hai xác nhận.'
          : 'Kết quả kiểm đếm bổ sung đã được ghi nhận và đang chờ người duyệt khác xác nhận.',
      );
    } catch (err) {
      await handleMutationError(err, 'Không thể lưu kiểm đếm');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmCount = async (lines: ReceiptCountLinePayload[]) => {
    if (!receipt || !receipt.count) return;
    setSubmitting(true);
    try {
      const updated = await LogisticsApi.confirmReceiptCount(receipt.id, {
        expected_version: receipt.version,
        count_revision: receipt.count.revision,
        declaration_revision: receipt.count.declaration_revision,
        lines,
      });
      setReceipt(updated);
      if (updated.confirmation?.matched) {
        Alert.alert(
          'Khớp hoàn toàn · Đã ghi sổ kho',
          'Hai lần kiểm đếm độc lập trùng khớp. Hệ thống đã tự động duyệt biên nhận và cộng hàng tiếp nhận vào tồn kho.',
        );
      } else {
        const diffCount = updated.confirmation?.mismatched_items?.length ?? 0;
        Alert.alert(
          'Số liệu không khớp · Cần đếm lại',
          `Hai lần kiểm đếm độc lập không khớp ở ${diffCount} vật phẩm. Biên nhận đã được chuyển về trạng thái Đang kiểm đếm để đếm lại.`,
        );
      }
    } catch (err) {
      await handleMutationError(err, 'Không thể gửi xác nhận độc lập');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReviewSubmit = async () => {
    if (!receipt || !receipt.count) return;
    if (reviewDecision !== 'APPROVE' && !reviewReason.trim()) {
      Alert.alert('Thiếu lý do', 'Vui lòng nhập lý do khi từ chối hoặc yêu cầu kiểm đếm lại.');
      return;
    }
    setSubmitting(true);
    try {
      const updated = await LogisticsApi.reviewDonationReceipt(receipt.id, {
        expected_version: receipt.version,
        count_revision: receipt.count.revision,
        declaration_revision: receipt.count.declaration_revision,
        decision: reviewDecision,
        ...(reviewReason.trim() ? { reason: reviewReason.trim() } : {}),
      });
      setReceipt(updated);
      setReviewModalVisible(false);
      setReviewReason('');
      const decisionLabel = REVIEW_DECISION_META[reviewDecision].label;
      Alert.alert('Đã cập nhật quyết định duyệt', `Trạng thái mới: ${decisionLabel}.`);
    } catch (err) {
      await handleMutationError(err, 'Không thể gửi quyết định duyệt');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostReceipt = () => {
    if (!receipt) return;
    Alert.alert(
      'Ghi sổ nhập kho',
      'Xác nhận ghi nhận toàn bộ số lượng Tiếp nhận đã duyệt vào tồn kho?',
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Ghi sổ kho',
          onPress: async () => {
            setSubmitting(true);
            try {
              const updated = await LogisticsApi.postDonationReceipt(receipt.id, receipt.version);
              setReceipt(updated);
              Alert.alert('Đã ghi sổ thành công', 'Hàng quyên góp đã được ghi nhận vào tồn kho.');
            } catch (err) {
              await handleMutationError(err, 'Không thể ghi sổ nhập kho');
            } finally {
              setSubmitting(false);
            }
          },
        },
      ],
    );
  };

  const handleReleaseHeldSubmit = async () => {
    if (!receipt || !receipt.count) return;
    if (!releaseReason.trim()) {
      Alert.alert('Thiếu lý do', 'Vui lòng nhập lý do nhập bổ sung hàng tạm giữ.');
      return;
    }
    setSubmitting(true);
    try {
      const updated = await LogisticsApi.releaseHeldDonation(receipt.id, {
        expected_version: receipt.version,
        count_revision: receipt.count.revision,
        declaration_revision: receipt.count.declaration_revision,
        reason: releaseReason.trim(),
      });
      setReceipt(updated);
      setReleaseModalVisible(false);
      setReleaseReason('');
      Alert.alert('Đã nhập bổ sung hàng tạm giữ', 'Phần hàng được duyệt bổ sung đã cộng vào tồn kho.');
    } catch (err) {
      await handleMutationError(err, 'Không thể nhập bổ sung hàng tạm giữ');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUploadEvidencePhoto = async () => {
    const targetDeliveryId = receipt?.delivery_id || deliveryIdParam;
    if (!targetDeliveryId) return;

    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert('Cần quyền truy cập ảnh', 'Vui lòng cấp quyền thư viện ảnh để tải minh chứng kiểm đếm.');
      return;
    }

    const picked = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.8,
    });
    if (picked.canceled || !picked.assets[0]) return;

    const asset = picked.assets[0];
    setUploadingPhoto(true);
    try {
      await LogisticsApi.uploadDonationEvidence(targetDeliveryId, {
        uri: asset.uri,
        name: asset.fileName || `kiem-dem-${Date.now()}.jpg`,
        type: asset.mimeType || 'image/jpeg',
      });
      Alert.alert('Đã tải ảnh minh chứng', 'Ảnh kiểm đếm đã được đính kèm an toàn vào phiếu quyên góp.');
    } catch (err) {
      Alert.alert('Không thể tải ảnh minh chứng', getApiErrorMessage(err, 'Vui lòng thử lại.'));
    } finally {
      setUploadingPhoto(false);
    }
  };

  const status = receipt?.delivery.status ?? firstParam(params.deliveryStatus);
  const statusMeta = getDeliveryStatusMeta(status);
  const count = receipt?.count ?? null;
  const review = receipt?.review ?? null;
  const isCountAuthor = Boolean(count?.is_count_author);
  const isOwnCount = Boolean(count?.is_own_count);
  const isBlindMode = Boolean(
    status === 'PENDING_REVIEW' && count && !review && !isOwnCount && !isCountAuthor,
  );
  const hasHeldItems = Boolean(
    count?.lines?.some((line) => Number(line.held_quantity ?? 0) > 0),
  );

  const countInitialLines: EditableCountLine[] = useMemo(() => {
    if (count && count.lines.length > 0 && !isBlindMode) {
      return count.lines.map((line) => ({
        item_id: line.item_id,
        item_name: line.item_name,
        unit_name: line.unit_name,
        unit_scale: Number(line.unit_scale ?? 0),
        declared_quantity: line.declared_quantity ?? null,
        counted_quantity: formatDecimalInput(line.counted_quantity ?? line.declared_quantity ?? '0'),
        accepted_quantity: formatDecimalInput(line.accepted_quantity ?? line.declared_quantity ?? '0'),
        held_quantity: formatDecimalInput(line.held_quantity ?? '0'),
        rejected_quantity: formatDecimalInput(line.rejected_quantity ?? '0'),
        condition_note: line.condition_note ?? '',
        expiry_date: line.expiry_date ?? '',
        original_held: formatDecimalInput(line.held_quantity ?? '0'),
        original_accepted: formatDecimalInput(line.accepted_quantity ?? '0'),
      }));
    }
    if (driveItems.length > 0) {
      return driveItems.map((item) => {
        const matchedCatalog = catalogItems.find((c) => c.id === item.item_id);
        return {
          item_id: item.item_id,
          item_name: item.item_name || item.name || 'Vật phẩm',
          unit_name: item.unit_name || matchedCatalog?.unit?.display_name || 'đơn vị',
          unit_scale: Number(matchedCatalog?.unit?.scale ?? 0),
          declared_quantity: null,
          counted_quantity: '0',
          accepted_quantity: '0',
          held_quantity: '0',
          rejected_quantity: '0',
          condition_note: '',
          expiry_date: '',
        };
      });
    }
    return [];
  }, [catalogItems, count, driveItems, isBlindMode]);

  const confirmInitialLines: EditableCountLine[] = useMemo(() => {
    if (!count) return [];
    return count.lines
      .filter((line) => line.has_count_line !== false)
      .map((line) => ({
        item_id: line.item_id,
        item_name: line.item_name,
        unit_name: line.unit_name,
        unit_scale: Number(line.unit_scale ?? 0),
        declared_quantity: null,
        counted_quantity: '',
        accepted_quantity: '',
        held_quantity: '0',
        rejected_quantity: '0',
        condition_note: '',
        expiry_date: '',
      }));
  }, [count]);

  const canReviewExplicitly = Boolean(
    receipt &&
      count &&
      !isCountAuthor &&
      !review &&
      (status === 'PENDING_REVIEW' || status === 'POSTED'),
  );

  const canPost = Boolean(receipt && status === 'APPROVED' && !isCountAuthor);

  const canReleaseHeld = Boolean(
    receipt &&
      status === 'POSTED' &&
      count &&
      count.revision > 1 &&
      review?.decision === 'APPROVE' &&
      !isCountAuthor,
  );

  if (!isAuthenticated || !isReviewer()) {
    return (
      <ScreenContainer title="Chi tiết biên nhận" onBack={() => router.back()}>
        <View style={styles.card}>
          <Text style={styles.emptyText}>Vui lòng đăng nhập bằng tài khoản Người duyệt.</Text>
        </View>
      </ScreenContainer>
    );
  }

  return (
    <ScreenContainer
      title={receipt?.public_code || firstParam(params.publicCode) || 'Biên nhận quyên góp'}
      subtitle="Kiểm đếm & Duyệt độc lập"
      onBack={() => router.back()}
      scrollable
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            void onRefresh();
          }}
          colors={[THEME.colors.primary.main]}
        />
      }
    >
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={THEME.colors.primary.main} />
          <Text style={styles.centerText}>Đang tải chi tiết biên nhận...</Text>
        </View>
      ) : errorMsg ? (
        <View style={styles.errorCard}>
          <AlertCircle size={22} color={THEME.colors.emergency.main} />
          <Text style={styles.errorCardText}>{errorMsg}</Text>
          {receiptId ? (
            <TouchableOpacity
              style={styles.retryBtn}
              onPress={() => {
                void loadReceipt(receiptId);
              }}
            >
              <Text style={styles.retryBtnText}>Thử lại</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
        <>
          {/* Thẻ thông tin chung */}
          <View style={styles.card}>
            <View style={styles.headerRow}>
              <Text style={styles.publicCode}>
                {receipt?.public_code || firstParam(params.publicCode)}
              </Text>
              <View style={[styles.statusBadge, { backgroundColor: statusMeta.bg }]}>
                <Text style={[styles.statusBadgeText, { color: statusMeta.color }]}>
                  {statusMeta.label}
                </Text>
              </View>
            </View>

            <Text style={styles.driveTitle}>
              {receipt?.drive_title || firstParam(params.driveTitle) || 'Đợt quyên góp cứu trợ'}
            </Text>

            <View style={styles.infoRow}>
              <Warehouse size={14} color={THEME.colors.text.secondary} />
              <Text style={styles.infoText}>
                Kho tiếp nhận: {receipt?.warehouse_name || firstParam(params.warehouseName) || '—'}
              </Text>
            </View>
            <View style={styles.infoRow}>
              <User size={14} color={THEME.colors.text.secondary} />
              <Text style={styles.infoText}>
                Người quyên góp: {receipt?.donor_name || firstParam(params.donorName) || '—'} ·{' '}
                {receipt?.donor_phone || firstParam(params.donorPhone) || '—'}
              </Text>
            </View>
            {receipt && (
              <Text style={styles.versionText}>
                Phiên bản biên nhận: v{receipt.version} · Tạo lúc {formatViDateTime(receipt.created_at)}
              </Text>
            )}

            <TouchableOpacity
              style={[styles.photoBtn, uploadingPhoto && { opacity: 0.65 }]}
              onPress={() => {
                void handleUploadEvidencePhoto();
              }}
              disabled={uploadingPhoto}
              activeOpacity={0.8}
            >
              {uploadingPhoto ? (
                <ActivityIndicator size="small" color={THEME.colors.primary.main} />
              ) : (
                <>
                  <Camera size={15} color={THEME.colors.primary.main} />
                  <Text style={styles.photoBtnText}>Đính kèm ảnh minh chứng kiểm đếm</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          {/* Trường hợp chưa tạo biên nhận (DECLARED) */}
          {!receipt && status === 'DECLARED' && (
            <View style={styles.card}>
              <View style={styles.noticeRow}>
                <ClipboardCheck size={20} color={THEME.colors.primary.main} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.noticeTitle}>Phiếu đang chờ tiếp nhận tại kho</Text>
                  <Text style={styles.noticeBody}>
                    Bắt đầu tạo biên nhận để chuyển phiếu sang trạng thái Đang kiểm đếm và nhập số liệu kiểm đếm lần 1.
                  </Text>
                </View>
              </View>
              <TouchableOpacity
                style={[styles.primaryBtn, submitting && { opacity: 0.65 }]}
                onPress={() => {
                  void handleCreateReceipt();
                }}
                disabled={submitting}
                activeOpacity={0.85}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.primaryBtnText}>Tạo biên nhận & Bắt đầu kiểm đếm</Text>
                )}
              </TouchableOpacity>
            </View>
          )}

          {/* Thông báo kết quả duyệt gần nhất */}
          {review && (
            <View
              style={[
                styles.bannerCard,
                { backgroundColor: REVIEW_DECISION_META[review.decision].bg },
              ]}
            >
              <Text
                style={[
                  styles.bannerTitle,
                  { color: REVIEW_DECISION_META[review.decision].color },
                ]}
              >
                {REVIEW_DECISION_META[review.decision].label}
              </Text>
              {review.reason ? <Text style={styles.bannerBody}>{review.reason}</Text> : null}
              <Text style={styles.bannerTime}>Lúc {formatViDateTime(review.reviewed_at)}</Text>
            </View>
          )}

          {/* Cảnh báo tách biệt quyền (người tự kiểm đếm không thể tự duyệt) */}
          {status === 'PENDING_REVIEW' && isCountAuthor && (
            <View style={styles.warningCard}>
              <ShieldAlert size={20} color={THEME.colors.warning.dark} />
              <Text style={styles.warningText}>
                Bạn đã tham gia kiểm đếm biên nhận này. Biên nhận đang chờ một người duyệt khác xác nhận độc lập; bạn không thể tự xác nhận, từ chối hoặc duyệt lượt kiểm đếm này.
              </Text>
            </View>
          )}

          {/* Thông báo kiểm đếm mù (blind count) cho người duyệt thứ 2 */}
          {isBlindMode && (
            <View style={styles.blindCard}>
              <EyeOff size={18} color="#7C3AED" />
              <View style={{ flex: 1 }}>
                <Text style={styles.blindTitle}>Chế độ xác nhận độc lập (ẩn số liệu lần 1)</Text>
                <Text style={styles.blindBody}>
                  Số liệu kiểm đếm lần 1 được ẩn để đảm bảo tính khách quan. Hãy tự kiểm đếm và nhập lại bên dưới.
                </Text>
              </View>
            </View>
          )}

          {/* Bảng kết quả kiểm đếm hiện tại (khi không ở chế độ ẩn) */}
          {count && !isBlindMode && (
            <View style={styles.card}>
              <Text style={styles.sectionHeading}>
                Kết quả kiểm đếm lần {count.revision}
              </Text>
              {status === 'POSTED' && !review && (
                <Text style={styles.inlineWarning}>
                  Lần kiểm đếm bổ sung này đang chờ duyệt độc lập; phần tiếp nhận mới chưa được cộng vào tồn kho.
                </Text>
              )}
              {count.note ? (
                <Text style={styles.countNote}>Ghi chú: {count.note}</Text>
              ) : null}

              {count.lines.map((line) => (
                <View key={line.item_id} style={styles.resultLine}>
                  <View style={styles.resultLineHeader}>
                    <Text style={styles.resultItemName}>{line.item_name}</Text>
                    <Text style={styles.resultUnit}>{line.unit_name}</Text>
                  </View>

                  <View style={styles.qtyPillRow}>
                    <View style={styles.qtyPill}>
                      <Text style={styles.qtyPillLabel}>Khai báo</Text>
                      <Text style={styles.qtyPillVal}>
                        {line.declared_quantity != null ? formatDecimalInput(line.declared_quantity) : '—'}
                      </Text>
                    </View>
                    <View style={styles.qtyPill}>
                      <Text style={styles.qtyPillLabel}>Kiểm đếm</Text>
                      <Text style={styles.qtyPillVal}>{formatDecimalInput(line.counted_quantity)}</Text>
                    </View>
                    <View style={[styles.qtyPill, { backgroundColor: THEME.colors.success.bg }]}>
                      <Text style={[styles.qtyPillLabel, { color: THEME.colors.success.dark }]}>
                        Tiếp nhận
                      </Text>
                      <Text style={[styles.qtyPillVal, { color: THEME.colors.success.dark }]}>
                        {formatDecimalInput(line.accepted_quantity)}
                      </Text>
                    </View>
                    <View style={[styles.qtyPill, { backgroundColor: THEME.colors.warning.bg }]}>
                      <Text style={[styles.qtyPillLabel, { color: THEME.colors.warning.dark }]}>
                        Tạm giữ
                      </Text>
                      <Text style={[styles.qtyPillVal, { color: THEME.colors.warning.dark }]}>
                        {formatDecimalInput(line.held_quantity)}
                      </Text>
                    </View>
                    <View style={[styles.qtyPill, { backgroundColor: THEME.colors.emergency.bg }]}>
                      <Text style={[styles.qtyPillLabel, { color: THEME.colors.emergency.main }]}>
                        Từ chối
                      </Text>
                      <Text style={[styles.qtyPillVal, { color: THEME.colors.emergency.main }]}>
                        {formatDecimalInput(line.rejected_quantity)}
                      </Text>
                    </View>
                  </View>

                  {line.flags && line.flags.length > 0 && (
                    <View style={styles.flagsRow}>
                      {line.flags.map((flag) => {
                        const meta = RECEIPT_FLAG_LABELS[flag];
                        if (!meta) return null;
                        return (
                          <View key={flag} style={[styles.flagChip, { backgroundColor: meta.bg }]}>
                            <Text style={[styles.flagChipText, { color: meta.color }]}>{meta.label}</Text>
                          </View>
                        );
                      })}
                    </View>
                  )}

                  {line.condition_note ? (
                    <Text style={styles.lineSubNote}>Tình trạng: {line.condition_note}</Text>
                  ) : null}
                  {line.expiry_date ? (
                    <Text style={styles.lineSubNote}>Hạn sử dụng: {line.expiry_date}</Text>
                  ) : null}
                </View>
              ))}
            </View>
          )}

          {/* Form kiểm đếm lần 1 hoặc kiểm đếm lại khi COUNTING */}
          {receipt && status === 'COUNTING' && (
            <ReceiptCountEditor
              key={`count-${receipt.id}-v${receipt.version}-${driveItems.length}`}
              mode="count"
              initialLines={countInitialLines}
              catalogItems={catalogItems}
              submitting={submitting}
              onSubmit={handleRecordCount}
            />
          )}

          {/* Form xác nhận độc lập lần 2 (blind count) khi PENDING_REVIEW */}
          {receipt && isBlindMode && (
            <ReceiptCountEditor
              key={`confirm-${receipt.id}-v${receipt.version}`}
              mode="confirm"
              initialLines={confirmInitialLines}
              catalogItems={catalogItems}
              submitting={submitting}
              onSubmit={handleConfirmCount}
            />
          )}

          {/* Hành động duyệt thủ công (Từ chối / Yêu cầu đếm lại / Duyệt bổ sung) */}
          {canReviewExplicitly && (
            <View style={styles.card}>
              <Text style={styles.sectionHeading}>Quyết định duyệt kiểm đếm</Text>
              <Text style={styles.cardSubtext}>
                {status === 'POSTED'
                  ? 'Duyệt, từ chối hoặc yêu cầu đếm lại cho lần cập nhật hàng tạm giữ hiện tại.'
                  : 'Nếu không xác nhận khớp số liệu, bạn có thể từ chối biên nhận hoặc yêu cầu kiểm đếm lại.'}
              </Text>
              <TouchableOpacity
                style={styles.secondaryDangerBtn}
                onPress={() => {
                  setReviewDecision(status === 'POSTED' ? 'APPROVE' : 'REQUEST_RECOUNT');
                  setReviewReason('');
                  setReviewModalVisible(true);
                }}
                activeOpacity={0.85}
              >
                <Text style={styles.secondaryDangerBtnText}>
                  {status === 'POSTED'
                    ? 'Duyệt / Từ chối lượt kiểm đếm bổ sung'
                    : 'Từ chối hoặc Yêu cầu đếm lại'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Ghi sổ nhập kho khi APPROVED */}
          {canPost && (
            <View style={styles.card}>
              <Text style={styles.sectionHeading}>Ghi sổ nhập kho</Text>
              <Text style={styles.cardSubtext}>
                Biên nhận đã được duyệt độc lập. Nhấn bên dưới để cộng số lượng tiếp nhận vào tồn kho.
              </Text>
              <TouchableOpacity
                style={[styles.successBtn, submitting && { opacity: 0.65 }]}
                onPress={handlePostReceipt}
                disabled={submitting}
                activeOpacity={0.85}
              >
                <PackageCheck size={17} color="#FFFFFF" />
                <Text style={styles.successBtnText}>Ghi sổ nhập kho</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Nhập bổ sung hàng tạm giữ đã được duyệt */}
          {canReleaseHeld && (
            <View style={styles.card}>
              <Text style={styles.sectionHeading}>Nhập bổ sung hàng tạm giữ</Text>
              <Text style={styles.cardSubtext}>
                Lượt kiểm đếm bổ sung đã được duyệt độc lập. Xác nhận nhập phần chênh lệch hàng tạm giữ vào tồn kho.
              </Text>
              <TouchableOpacity
                style={styles.successBtn}
                onPress={() => {
                  setReleaseReason('');
                  setReleaseModalVisible(true);
                }}
                activeOpacity={0.85}
              >
                <CheckCircle2 size={17} color="#FFFFFF" />
                <Text style={styles.successBtnText}>Nhập kho phần hàng tạm giữ đã duyệt</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Chuyển hàng tạm giữ sang tiếp nhận khi POSTED và còn held_quantity > 0 */}
          {receipt && status === 'POSTED' && hasHeldItems && (
            <View style={{ marginBottom: 14 }}>
              {!showHeldEditor ? (
                <TouchableOpacity
                  style={styles.outlineBtn}
                  onPress={() => setShowHeldEditor(true)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.outlineBtnText}>
                    Mở form chuyển hàng tạm giữ sang tiếp nhận
                  </Text>
                </TouchableOpacity>
              ) : (
                <ReceiptCountEditor
                  key={`held-${receipt.id}-v${receipt.version}`}
                  mode="held-release"
                  initialLines={countInitialLines}
                  catalogItems={catalogItems}
                  submitting={submitting}
                  onSubmit={handleRecordCount}
                />
              )}
            </View>
          )}

          {receipt && ['REJECTED', 'CANCELLED'].includes(status) && (
            <View style={styles.card}>
              <Text style={styles.emptyText}>
                Biên nhận đã {status === 'REJECTED' ? 'bị từ chối' : 'hủy'} và không thể tiếp tục kiểm đếm hoặc ghi sổ.
              </Text>
            </View>
          )}
        </>
      )}

      {/* Modal quyết định duyệt (APPROVE / REJECT / REQUEST_RECOUNT) */}
      <Modal
        visible={reviewModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => {
          if (!submitting) setReviewModalVisible(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!submitting) setReviewModalVisible(false);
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
              <Text style={styles.modalTitle}>Quyết định duyệt biên nhận</Text>
              <TouchableOpacity
                onPress={() => {
                  if (!submitting) setReviewModalVisible(false);
                }}
              >
                <X size={20} color={THEME.colors.text.primary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={{ flexGrow: 0, maxHeight: 360 }}
              keyboardShouldPersistTaps="always"
              keyboardDismissMode="none"
            >
              <Text style={styles.modalFieldLabel}>Chọn quyết định:</Text>
              <View style={styles.decisionRow}>
                {status === 'POSTED' && (
                  <TouchableOpacity
                    style={[
                      styles.decisionChip,
                      reviewDecision === 'APPROVE' && styles.decisionChipActive,
                    ]}
                    onPress={() => setReviewDecision('APPROVE')}
                  >
                    <Text
                      style={[
                        styles.decisionChipText,
                        reviewDecision === 'APPROVE' && styles.decisionChipTextActive,
                      ]}
                    >
                      Duyệt
                    </Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[
                    styles.decisionChip,
                    reviewDecision === 'REQUEST_RECOUNT' && styles.decisionChipActive,
                  ]}
                  onPress={() => setReviewDecision('REQUEST_RECOUNT')}
                >
                  <Text
                    style={[
                      styles.decisionChipText,
                      reviewDecision === 'REQUEST_RECOUNT' && styles.decisionChipTextActive,
                    ]}
                  >
                    Yêu cầu đếm lại
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.decisionChip,
                    reviewDecision === 'REJECT' && styles.decisionChipDanger,
                  ]}
                  onPress={() => setReviewDecision('REJECT')}
                >
                  <Text
                    style={[
                      styles.decisionChipText,
                      reviewDecision === 'REJECT' && styles.decisionChipTextActive,
                    ]}
                  >
                    Từ chối
                  </Text>
                </TouchableOpacity>
              </View>

              <CompactTextInput
                label="Lý do"
                required={reviewDecision !== 'APPROVE'}
                multiline
                value={reviewReason}
                onChangeText={setReviewReason}
                placeholder="Nhập lý do chi tiết cho quyết định duyệt..."
                maxLength={1000}
                style={{ minHeight: 88, textAlignVertical: 'top' }}
              />
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setReviewModalVisible(false)}
                disabled={submitting}
              >
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalConfirmBtn, submitting && { opacity: 0.65 }]}
                onPress={() => {
                  void handleReviewSubmit();
                }}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalConfirmText}>Xác nhận</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Modal nhập bổ sung hàng tạm giữ */}
      <Modal
        visible={releaseModalVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => {
          if (!submitting) setReleaseModalVisible(false);
        }}
      >
        <View style={styles.modalBackdrop}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => {
              if (!submitting) setReleaseModalVisible(false);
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
              <Text style={styles.modalTitle}>Nhập bổ sung hàng tạm giữ</Text>
              <TouchableOpacity
                onPress={() => {
                  if (!submitting) setReleaseModalVisible(false);
                }}
              >
                <X size={20} color={THEME.colors.text.primary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={{ flexGrow: 0, maxHeight: 320 }}
              keyboardShouldPersistTaps="always"
              keyboardDismissMode="none"
            >
              <CompactTextInput
                label="Lý do nhập bổ sung"
                required
                multiline
                value={releaseReason}
                onChangeText={setReleaseReason}
                placeholder="Ví dụ: Hàng tạm giữ đã kiểm tra đạt chất lượng và đủ điều kiện phân phát..."
                maxLength={1000}
                style={{ minHeight: 88, textAlignVertical: 'top' }}
              />
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity
                style={styles.modalCancelBtn}
                onPress={() => setReleaseModalVisible(false)}
                disabled={submitting}
              >
                <Text style={styles.modalCancelText}>Hủy</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.modalConfirmBtn, submitting && { opacity: 0.65 }]}
                onPress={() => {
                  void handleReleaseHeldSubmit();
                }}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <Text style={styles.modalConfirmText}>Xác nhận nhập kho</Text>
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
  centerBox: {
    alignItems: 'center',
    paddingVertical: 40,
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
  },
  retryBtnText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: 13,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6,
  },
  publicCode: {
    fontSize: 16,
    fontWeight: '800',
    color: THEME.colors.primary.main,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  driveTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginBottom: 8,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 5,
  },
  infoText: {
    fontSize: 13,
    color: THEME.colors.text.secondary,
    flex: 1,
  },
  versionText: {
    fontSize: 11.5,
    color: THEME.colors.text.muted,
    marginTop: 4,
  },
  photoBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 12,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: THEME.colors.primary.bg,
  },
  photoBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  noticeRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  noticeTitle: {
    fontSize: 14.5,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  noticeBody: {
    fontSize: 13,
    color: THEME.colors.text.secondary,
    marginTop: 3,
    lineHeight: 19,
  },
  primaryBtn: {
    backgroundColor: THEME.colors.primary.main,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
  bannerCard: {
    borderRadius: 16,
    padding: 13,
    marginBottom: 12,
  },
  bannerTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  bannerBody: {
    fontSize: 13,
    color: THEME.colors.text.primary,
    marginTop: 4,
    lineHeight: 19,
  },
  bannerTime: {
    fontSize: 11.5,
    color: THEME.colors.text.secondary,
    marginTop: 4,
  },
  warningCard: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: THEME.colors.warning.bg,
    borderRadius: 16,
    padding: 13,
    marginBottom: 12,
  },
  warningText: {
    flex: 1,
    fontSize: 13,
    color: THEME.colors.warning.dark,
    lineHeight: 19,
    fontWeight: '500',
  },
  blindCard: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#F3E8FF',
    borderRadius: 16,
    padding: 13,
    marginBottom: 12,
  },
  blindTitle: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#7C3AED',
  },
  blindBody: {
    fontSize: 12.5,
    color: '#5B21B6',
    marginTop: 3,
    lineHeight: 18,
  },
  sectionHeading: {
    fontSize: 15,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginBottom: 6,
  },
  cardSubtext: {
    fontSize: 13,
    color: THEME.colors.text.secondary,
    marginBottom: 12,
    lineHeight: 19,
  },
  inlineWarning: {
    fontSize: 12.5,
    color: THEME.colors.warning.dark,
    backgroundColor: THEME.colors.warning.bg,
    borderRadius: 8,
    padding: 8,
    marginBottom: 8,
  },
  countNote: {
    fontSize: 13,
    color: THEME.colors.text.secondary,
    marginBottom: 10,
  },
  resultLine: {
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 12,
    padding: 10,
    marginBottom: 8,
  },
  resultLineHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  resultItemName: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    flex: 1,
  },
  resultUnit: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    marginLeft: 8,
  },
  qtyPillRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  qtyPill: {
    backgroundColor: '#FFFFFF',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 5,
    minWidth: '18%',
  },
  qtyPillLabel: {
    fontSize: 10.5,
    color: THEME.colors.text.secondary,
    fontWeight: '600',
  },
  qtyPillVal: {
    fontSize: 13,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    marginTop: 1,
  },
  flagsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginTop: 8,
  },
  flagChip: {
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  flagChipText: {
    fontSize: 11,
    fontWeight: '700',
  },
  lineSubNote: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    marginTop: 5,
  },
  secondaryDangerBtn: {
    borderWidth: 1,
    borderColor: THEME.colors.emergency.main,
    backgroundColor: THEME.colors.emergency.bg,
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
  },
  secondaryDangerBtnText: {
    color: THEME.colors.emergency.main,
    fontSize: 13.5,
    fontWeight: '700',
  },
  successBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: THEME.colors.success.dark,
    borderRadius: 12,
    paddingVertical: 13,
  },
  successBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  outlineBtn: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: THEME.colors.primary.main,
    borderRadius: 12,
    paddingVertical: 12,
    alignItems: 'center',
  },
  outlineBtnText: {
    color: THEME.colors.primary.main,
    fontSize: 13.5,
    fontWeight: '700',
  },
  emptyText: {
    fontSize: 13.5,
    color: THEME.colors.text.secondary,
    textAlign: 'center',
    paddingVertical: 8,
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
    marginBottom: 12,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  modalFieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    marginBottom: 8,
  },
  decisionRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  decisionChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  decisionChipActive: {
    backgroundColor: THEME.colors.primary.main,
    borderColor: THEME.colors.primary.main,
  },
  decisionChipDanger: {
    backgroundColor: THEME.colors.emergency.main,
    borderColor: THEME.colors.emergency.main,
  },
  decisionChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  decisionChipTextActive: {
    color: '#FFFFFF',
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
