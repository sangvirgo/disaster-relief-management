import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MapPin,
  Navigation,
  Package,
  PackagePlus,
  RotateCcw,
  Trash2,
} from 'lucide-react-native';
import {
  CatalogItemOption,
  LogisticsApi,
  MissionSupply,
  SupplyStatus,
  SupplySuggestionLine,
  SupplyTeamRequest,
} from '../../../api/logisticsApi';
import { getApiErrorMessage, isApiErrorCode } from '../../../api/client';
import { SingleChoicePicker } from '../../../components/common/SingleChoicePicker';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { ListPaginationFooter } from '../../../components/common/ListPaginationFooter';
import { THEME } from '../../../constants/theme';
import { generateUUID } from '../../../utils/secureStore';
import { missionSupplyBlock, needsSupplySettlement } from '../utils/supplySettlement';

export type MissionSupplyCheck = ReturnType<typeof missionSupplyBlock> | 'CHECKING' | 'UNAVAILABLE';

const STATUS_LABELS: Record<SupplyStatus, string> = {
  READY: 'Chờ nhận tại kho',
  HANDED_OVER: 'Đã nhận hàng',
  CANCELLED: 'Đã hủy',
  EXPIRED: 'Hết hạn nhận',
};

const BASIS_LABELS: Record<SupplySuggestionLine['basis'], string> = {
  AI_TEXT: 'Gợi ý từ mô tả SOS',
  NORM: 'Theo định mức số người',
  CONFIRMED: 'Nhu cầu đã xác nhận',
};

const LIVE_MISSION = ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'];

type DraftLine = {
  item_id: string;
  item_name: string;
  unit_name: string;
  quantity: string;
  basis?: SupplySuggestionLine['basis'];
};

function formatQuantity(value: string): string {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return value;
  const [whole, fraction = ''] = value.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const trimmed = fraction.replace(/0+$/, '');
  return trimmed ? `${grouped},${trimmed}` : grouped;
}

function deadlineText(expiresAt: string): string {
  const left = Date.parse(expiresAt) - Date.now();
  if (!Number.isFinite(left)) return '';
  if (left <= 0) return 'Đã quá hạn nhận';
  const minutes = Math.ceil(left / 60_000);
  if (minutes < 60) return `Còn ${minutes} phút để nhận hàng`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `Còn ${hours} giờ ${rest} phút để nhận hàng` : `Còn ${hours} giờ để nhận hàng`;
}

/**
 * Relief goods for the mission. The leader asks for goods in one step (list pre-filled from the AI/norm suggestion);
 * the system picks the warehouse and returns a six-digit code to read out to the warehouse staff.
 */
export function MissionSupplyCard({ missionId, missionStatus, refreshToken, collapseOptionalRequest = false, onSupplyBlock }: {
  missionId: string; missionStatus: string; refreshToken: number; collapseOptionalRequest?: boolean;
  onSupplyBlock: (block: MissionSupplyCheck) => void;
}) {
  const [data, setData] = useState<MissionSupply | null>(null);
  const [historyPage, setHistoryPage] = useState<MissionSupply | null>(null);
  const [loading, setLoading] = useState(true);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState('');
  const [composing, setComposing] = useState(false);

  const [revision, setRevision] = useState(0);
  const [historyCursors, setHistoryCursors] = useState<string[]>([]);
  const [settlingId, setSettlingId] = useState('');
  const cursor = historyCursors.at(-1);
  const query = JSON.stringify([missionId, missionStatus, refreshToken, revision]);
  const [loadedQuery, setLoadedQuery] = useState<string | null>(null);
  const load = useCallback(() => {
    setHistoryCursors([]);
    setHistoryPage(null);
    setRevision((value) => value + 1);
  }, []);

  const needsWarehouseUpdate = Boolean(data?.items.some((item) =>
    item.status === 'READY' || item.returns?.some((entry) => entry.status === 'REQUESTED'),
  ));

  useFocusEffect(useCallback(() => {
    let live = true;
    let inFlight = false;
    const fetchSupply = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const value = await LogisticsApi.getMissionSupply(missionId);
        if (!live) return;
        setData(value);
        onSupplyBlock(missionSupplyBlock(value.items));
        setHidden(false);
        setError('');
      } catch (cause) {
        if (!live) return;
        onSupplyBlock('UNAVAILABLE');
        if (isApiErrorCode(cause, 'FORBIDDEN')) setHidden(true);
        else setError(getApiErrorMessage(cause, 'Không tải được thông tin hàng cứu trợ.'));
      } finally {
        inFlight = false;
        if (live) {
          setLoadedQuery(query);
          setLoading(false);
        }
      }
    };
    onSupplyBlock('CHECKING');
    void fetchSupply();
    const timer = needsWarehouseUpdate && !hidden ? setInterval(() => void fetchSupply(), 8000) : undefined;
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [missionId, query, needsWarehouseUpdate, hidden, onSupplyBlock]));

  useFocusEffect(useCallback(() => {
    if (!cursor) return;
    let live = true;
    void LogisticsApi.getMissionSupply(missionId, undefined, cursor).then((page) => {
      if (live) setHistoryPage(page);
    }).catch((cause) => {
      if (live) {
        setHistoryCursors((current) => current.slice(0, -1));
        setError(getApiErrorMessage(cause, 'Không tải được các phiếu hàng cũ hơn.'));
      }
    });
    return () => { live = false; };
  }, [missionId, cursor]));

  if (hidden) return null;
  const open = data?.items.find((item) => item.status === 'READY') ?? null;
  const visiblePage = cursor ? historyPage : data;
  const liveItems = data?.items ?? [];
  const olderItems = cursor ? historyPage?.items.filter((item) => !liveItems.some((live) => live.id === item.id)) ?? [] : [];
  const received = [...liveItems, ...olderItems].filter(needsSupplySettlement);
  const settlement =
    received.find((item) => item.id === settlingId) ??
    received.find((item) => !item.returns?.length) ??
    received.find((item) => item.returns?.some((entry) => entry.status === 'REQUESTED')) ??
    received[0] ??
    null;
  const last = settlement ?? visiblePage?.items.find((item) => item.status !== 'READY') ?? null;
  const refreshing = loading || loadedQuery !== query;
  const canRequest = !refreshing && Boolean(data?.can_request) && LIVE_MISSION.includes(missionStatus);
  const returnOnly = missionStatus === 'CANCELLED' || missionStatus === 'FAILED';
  const nextCursor = visiblePage?.more ? visiblePage.cursor : undefined;
  const isDelivered = Boolean(last?.status === 'HANDED_OVER' && last.delivered_at);
  const isReturned = Boolean(last?.returns?.some((entry) => entry.status === 'CONFIRMED'));

  if (collapseOptionalRequest && canRequest && !open && !last && !composing && !error) {
    return <TouchableOpacity style={styles.secondaryBtn} accessibilityRole="button" accessibilityState={{ expanded: false }}
      onPress={() => setComposing(true)}>
      <Text style={styles.secondaryText}>Yêu cầu hàng cứu trợ</Text>
    </TouchableOpacity>;
  }

  const headerBadge = open
    ? { label: 'Chờ nhận tại kho', bg: THEME.colors.warning.bg, color: THEME.colors.warning.dark }
    : settlement
      ? returnOnly
        ? { label: 'Cần xử lý trả hàng', bg: THEME.colors.warning.bg, color: THEME.colors.warning.dark }
        : { label: 'Đã nhận · Chờ giao', bg: THEME.colors.primary.bg, color: THEME.colors.primary.dark }
      : isDelivered
        ? { label: 'Đã giao hàng', bg: THEME.colors.success.bg, color: THEME.colors.success.dark }
        : isReturned
          ? { label: 'Kho đã nhận lại hàng', bg: THEME.colors.success.bg, color: THEME.colors.success.dark }
          : last
          ? { label: STATUS_LABELS[last.status], bg: THEME.colors.surface.background, color: THEME.colors.text.secondary }
          : null;

  return (
    <View style={styles.card}>
      <View style={styles.headRow}>
        <View style={styles.headLeft}>
          <View style={styles.headIconBox}>
            <Package size={17} color={THEME.colors.primary.main} />
          </View>
          <View style={styles.headTextWrap}>
            <Text style={styles.title}>HÀNG CỨU TRỢ</Text>
            <Text style={styles.headSub}>Nhận tại kho & xác nhận bàn giao</Text>
          </View>
        </View>
        {headerBadge ? (
          <View style={[styles.statusBadge, { backgroundColor: headerBadge.bg }]}>
            <Text style={[styles.statusBadgeText, { color: headerBadge.color }]}>{headerBadge.label}</Text>
          </View>
        ) : null}
      </View>

      {loading && !data ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="small" color={THEME.colors.primary.main} />
          <Text style={styles.muted}>Đang kiểm tra phiếu hàng...</Text>
        </View>
      ) : null}

      {error ? (
        <View>
          <View style={styles.errorBanner}>
            <AlertTriangle size={15} color={THEME.colors.emergency.main} />
            <Text style={styles.errorText}>{error}</Text>
          </View>
          <TouchableOpacity accessibilityRole="button" style={styles.secondaryBtn} onPress={load}>
            <Text style={styles.secondaryText}>Kiểm tra lại phiếu hàng</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {open ? <OpenRequest request={open} canCancel={canRequest} onChanged={load} /> : null}
      {!refreshing && data?.can_settle && settlement ? (
        <>
          {received.length > 1 ? (
            <SingleChoicePicker
              label="Phiếu hàng cần xử lý"
              value={settlement.id}
              onChange={setSettlingId}
              options={received.map((item) => ({
                value: item.id,
                label: `${item.warehouse.name} · ${new Date(item.handed_over_at || item.created_at).toLocaleString('vi-VN')}`,
              }))}
            />
          ) : null}
          <SupplySettlement key={settlement.id} request={settlement} missionStatus={missionStatus} onChanged={load} />
        </>
      ) : null}

      {data && !open && !(data.can_settle && settlement) && (!composing || !canRequest) ? (
        <View style={styles.sectionStack}>
          {(isDelivered || isReturned) && last ? (
            <View style={styles.deliveredBanner}>
              <CheckCircle2 size={18} color={THEME.colors.success.main} />
              <View style={{ flex: 1 }}>
                <Text style={styles.deliveredTitle}>
                  {isReturned ? 'Kho đã xác nhận nhận lại hàng' : 'Đội đã xác nhận giao tại điểm SOS'}
                </Text>
                <Text style={styles.deliveredSub}>
                  Nhận tại {last.warehouse.name}
                  {last.delivered_at ? ` · Giao lúc ${new Date(last.delivered_at).toLocaleString('vi-VN')}` : ''}
                </Text>
              </View>
            </View>
          ) : (
            <Text style={styles.muted}>
              {canRequest
                ? 'Đội cần mang nhu yếu phẩm đến hiện trường? Gửi phiếu để hệ thống tự chọn kho gần nhất và giữ hàng.'
                : 'Chưa có phiếu hàng đang chờ cho nhiệm vụ này.'}
            </Text>
          )}

          {last && !isDelivered && !isReturned ? (
            <View style={styles.lastSummaryRow}>
              <Text style={styles.lastSummaryLabel}>Phiếu gần nhất</Text>
              <Text style={styles.lastSummaryValue} numberOfLines={1}>
                {STATUS_LABELS[last.status]} · {last.warehouse.name}
              </Text>
            </View>
          ) : null}

          {canRequest ? (
            <TouchableOpacity
              style={collapseOptionalRequest ? styles.secondaryBtn : styles.primaryBtn}
              onPress={() => setComposing(true)}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <PackagePlus size={17} color={collapseOptionalRequest ? THEME.colors.text.primary : '#FFFFFF'} />
              <Text style={collapseOptionalRequest ? styles.secondaryText : styles.primaryText}>Yêu cầu hàng cứu trợ</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}

      {data && !open && !settlement && composing && canRequest ? (
        <RequestForm
          missionId={missionId}
          onCancel={() => setComposing(false)}
          onCreated={() => {
            setComposing(false);
            void load();
          }}
        />
      ) : null}
      {data && <>
        {cursor && !historyPage && <ActivityIndicator size="small" color={THEME.colors.primary.main} />}
        {visiblePage?.items.filter((item) => item.id !== open?.id && item.id !== last?.id).map((item) => (
          <View key={item.id} style={styles.lastSummaryRow}>
            <Text style={styles.lastSummaryLabel}>{item.warehouse.name}</Text>
            <Text style={styles.lastSummaryValue}>
              {item.delivered_at ? 'Đã giao hàng' : item.returns?.some((entry) => entry.status === 'CONFIRMED')
                ? 'Kho đã nhận lại hàng' : STATUS_LABELS[item.status]}
            </Text>
          </View>
        ))}
        {cursor && <TouchableOpacity style={styles.primaryBtn} accessibilityRole="button" disabled={refreshing}
          onPress={() => {
            setHistoryPage(null);
            setHistoryCursors(current => current.slice(0, -1));
          }}>
          <Text style={styles.primaryText}>Xem trang phiếu mới hơn</Text>
        </TouchableOpacity>}
        {nextCursor && <ListPaginationFooter hasMore loadingMore={refreshing} error={error || null} itemCount={visiblePage?.items.length ?? 0}
          noun="phiếu hàng cũ hơn" onLoadMore={error ? load : () => {
            setHistoryPage(null);
            setHistoryCursors(current => [...current, nextCursor]);
          }} />}
      </>}
    </View>
  );
}

function SupplySettlement({
  request,
  missionStatus,
  onChanged,
}: {
  request: SupplyTeamRequest;
  missionStatus: string;
  onChanged: () => void;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const command = useRef<{ signature: string; key: string } | null>(null);
  const returned = request.returns?.find((entry) => entry.request_id === request.request_id);
  const canDeliverNow = ['ON_SCENE', 'COMPLETED'].includes(missionStatus);
  const hasNote = Boolean(reason.trim());

  async function settle(action: 'deliver' | 'returns') {
    if (busy || !request.request_id || !reason.trim()) return;
    const payload = { expected_version: request.version, request_id: request.request_id, reason: reason.trim() };
    const signature = JSON.stringify([action, payload]);
    if (command.current?.signature !== signature) {
      command.current = { signature, key: generateUUID() };
    }
    setBusy(true);
    setError('');
    try {
      await LogisticsApi.settleSupplyRequest(
        request.id,
        action,
        payload,
        command.current.key,
      );
      command.current = null;
      onChanged();
    } catch (cause) {
      setError(getApiErrorMessage(cause, 'Chưa ghi nhận được kết quả xử lý hàng.'));
      if (isApiErrorCode(cause, 'VERSION_CONFLICT', 'STATE_TRANSITION_INVALID')) onChanged();
    } finally {
      setBusy(false);
    }
  }
  const returnOnly = missionStatus === 'CANCELLED' || missionStatus === 'FAILED';
  const activeLines = request.lines.filter((line) => Number(line.reserved_quantity) > 0);

  return (
    <View style={styles.sectionStack}>
      <View style={styles.warehouseBox}>
        <View style={styles.warehouseRow}>
          <MapPin size={15} color={THEME.colors.primary.main} />
          <Text style={styles.warehouseTitle} numberOfLines={1}>
            Đã nhận tại: {request.warehouse.name}
          </Text>
        </View>
        {activeLines.length > 0 ? (
          <View style={styles.compactItemsList}>
            {activeLines.map((line) => (
              <View key={line.item_id} style={styles.compactItemRow}>
                <Text style={styles.compactItemName} numberOfLines={1}>
                  {line.item_name}
                </Text>
                <Text style={styles.compactItemQty}>
                  {formatQuantity(line.reserved_quantity)} {line.unit_name}
                </Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>

      {returned ? (
        <View style={styles.sectionStack}>
          <View style={returned.status === 'CONFIRMED' ? styles.deliveredBanner : styles.pendingReturnBanner}>
            {returned.status === 'CONFIRMED' ? (
              <CheckCircle2 size={17} color={THEME.colors.success.main} />
            ) : (
              <Clock size={17} color={THEME.colors.warning.dark} />
            )}
            <Text style={returned.status === 'CONFIRMED' ? styles.deliveredTitle : styles.pendingReturnText}>
              {returned.status === 'CONFIRMED'
                ? 'Kho đã xác nhận nhận lại hàng chưa giao.'
                : 'Đã gửi yêu cầu trả hàng · Đang chờ kho xác nhận.'}
            </Text>
          </View>
          {returned.status === 'REQUESTED' ? (
            <TouchableOpacity
              style={styles.primaryBtn}
              accessibilityRole="button"
              activeOpacity={0.85}
              onPress={onChanged}
            >
              <Text style={styles.primaryText}>Cập nhật trạng thái trả hàng</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : (
        <View style={styles.sectionStack}>
          {returnOnly ? (
            <Text style={styles.muted}>
              Gửi yêu cầu trả hàng và mang hàng chưa giao về {request.warehouse.name} để kho kiểm đếm, xác nhận. SOS chỉ có thể kết thúc sau khi hàng được xử lý.
            </Text>
          ) : null}

          <CompactTextInput
            label={returnOnly ? 'Lý do trả hàng' : 'Ghi chú bàn giao hoặc trả hàng'}
            required
            placeholder={
              returnOnly
                ? 'Ví dụ: Nhiệm vụ đã hủy, mang nguyên kiện về kho...'
                : 'Ví dụ: Đã bàn giao đủ gạo và nước cho hộ dân...'
            }
            value={reason}
            maxLength={1000}
            onChangeText={setReason}
          />
          {!returnOnly && <Text style={styles.hintText}>Cần ghi chú người nhận và số lượng hàng đã bàn giao để xác nhận giao hàng.</Text>}

          {!returnOnly && !canDeliverNow ? (
            <Text style={styles.hintText}>
              Chuyển trạng thái nhiệm vụ sang Đã đến hiện trường để xác nhận đã giao hàng.
            </Text>
          ) : null}

          <View style={styles.settlementActions}>
            {!returnOnly ? (
              <TouchableOpacity
                style={[
                  styles.successBtn,
                  (busy || !hasNote || !canDeliverNow) && styles.btnDisabled,
                ]}
                disabled={busy || !hasNote || !canDeliverNow}
                onPress={() => void settle('deliver')}
                activeOpacity={0.85}
                accessibilityRole="button"
              >
                {busy ? (
                  <ActivityIndicator size="small" color="#FFFFFF" />
                ) : (
                  <>
                    <CheckCircle2 size={17} color="#FFFFFF" />
                    <Text style={styles.primaryText}>Xác nhận đã giao hàng</Text>
                  </>
                )}
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={[
                styles.returnOutlineBtn,
                (busy || !hasNote) && styles.btnDisabled,
              ]}
              disabled={busy || !hasNote}
              onPress={() => void settle('returns')}
              activeOpacity={0.85}
              accessibilityRole="button"
            >
              <RotateCcw size={16} color={THEME.colors.warning.dark} />
              <Text style={styles.returnOutlineText}>Yêu cầu trả hàng về kho</Text>
            </TouchableOpacity>
          </View>

          {error ? (
            <View style={styles.errorBanner}>
              <AlertTriangle size={15} color={THEME.colors.emergency.main} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
        </View>
      )}
    </View>
  );
}

function OpenRequest({
  request,
  canCancel,
  onChanged,
}: {
  request: SupplyTeamRequest;
  canCancel: boolean;
  onChanged: () => void;
}) {
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const key = useRef(generateUUID());

  async function cancel() {
    if (!reason.trim()) {
      setError('Vui lòng ghi lý do hủy.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await LogisticsApi.cancelSupplyRequest(request.id, request.version, reason.trim(), key.current);
      onChanged();
    } catch (cause) {
      setError(getApiErrorMessage(cause, 'Không hủy được yêu cầu.'));
    } finally {
      setBusy(false);
    }
  }

  const location = request.warehouse.location;
  return (
    <View style={styles.sectionStack}>
      <View
        style={styles.codeBox}
        accessible
        accessibilityLabel={`Mã nhận hàng ${request.pickup_code?.split('').join(' ')}`}
      >
        <Text style={styles.codeLabel}>MÃ NHẬN HÀNG TẠI KHO</Text>
        <Text style={styles.code}>{request.pickup_code}</Text>
        <View style={styles.deadlineRow}>
          <Clock size={12} color={THEME.colors.primary.dark} />
          <Text style={styles.deadline}>{deadlineText(request.expires_at)}</Text>
        </View>
      </View>

      <View style={styles.warehouseBox}>
        <View style={styles.warehouseHeaderRow}>
          <View style={styles.warehouseInfoCol}>
            <View style={styles.warehouseRow}>
              <MapPin size={15} color={THEME.colors.primary.main} />
              <Text style={styles.warehouseTitle} numberOfLines={1}>
                {request.warehouse.name}
              </Text>
            </View>
            {request.warehouse.address_note ? (
              <Text style={styles.warehouseAddress}>{request.warehouse.address_note}</Text>
            ) : null}
            <Text style={styles.warehouseHint}>Đọc mã trên cho nhân viên kho để nhận hàng.</Text>
          </View>
          {location ? (
            <TouchableOpacity
              style={styles.directionPillBtn}
              accessibilityRole="link"
              activeOpacity={0.85}
              onPress={() =>
                void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${location.lat},${location.lng}`)
              }
            >
              <Navigation size={14} color={THEME.colors.primary.main} />
              <Text style={styles.directionPillText}>Chỉ đường</Text>
            </TouchableOpacity>
          ) : null}
        </View>

        <View style={styles.compactItemsList}>
          {request.lines.map((line) => (
            <View key={line.item_id} style={styles.compactItemRow}>
              <Text style={styles.compactItemName} numberOfLines={1}>
                {line.item_name}
              </Text>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={styles.compactItemQty}>
                  {formatQuantity(line.reserved_quantity)} {line.unit_name}
                </Text>
                {Number(line.shortfall_quantity) > 0 ? (
                  <Text style={styles.warn}>
                    Thiếu {formatQuantity(line.shortfall_quantity)} {line.unit_name}
                  </Text>
                ) : null}
              </View>
            </View>
          ))}
        </View>
      </View>

      {request.has_shortfall ? (
        <View style={styles.warnBanner}>
          <AlertTriangle size={15} color={THEME.colors.warning.dark} />
          <Text style={styles.warnBannerText}>
            Kho chưa đủ một số mặt hàng; phần thiếu đã được ghi nhận để bổ sung.
          </Text>
        </View>
      ) : null}

      {canCancel && !cancelling ? (
        <TouchableOpacity
          style={styles.cancelOutlineBtn}
          onPress={() => setCancelling(true)}
          activeOpacity={0.85}
          accessibilityRole="button"
        >
          <Text style={styles.cancelOutlineText}>Hủy phiếu lấy hàng</Text>
        </TouchableOpacity>
      ) : null}

      {cancelling ? (
        <View style={styles.cancelBox}>
          <CompactTextInput
            label="Lý do hủy phiếu"
            required
            placeholder="Ví dụ: Cần điều chỉnh lại số lượng mặt hàng..."
            value={reason}
            onChangeText={setReason}
            maxLength={1000}
          />
          {error ? (
            <View style={styles.errorBanner}>
              <AlertTriangle size={15} color={THEME.colors.emergency.main} />
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}
          <View style={styles.actionsRow}>
            <TouchableOpacity style={[styles.secondaryBtn, { flex: 1 }]} onPress={() => setCancelling(false)}>
              <Text style={styles.secondaryText}>Quay lại</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.dangerBtn, { flex: 1.3 }, busy && styles.btnDisabled]}
              onPress={() => void cancel()}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryText}>Xác nhận hủy</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      ) : null}
    </View>
  );
}

function RequestForm({
  missionId,
  onCancel,
  onCreated,
}: {
  missionId: string;
  onCancel: () => void;
  onCreated: () => void;
}) {
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [warehousePreview, setWarehousePreview] = useState<string | null>(null);
  const [suggestionUnavailable, setSuggestionUnavailable] = useState(false);
  const [catalog, setCatalog] = useState<CatalogItemOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const key = useRef(generateUUID());

  useEffect(() => {
    let live = true;
    void Promise.allSettled([LogisticsApi.getSupplySuggestion(missionId), LogisticsApi.getCatalogItems()]).then(
      ([suggestion, items]) => {
        if (!live) return;
        if (suggestion.status === 'fulfilled') {
          setLines(suggestion.value.lines.map((line) => ({ ...line })));
          setWarehousePreview(suggestion.value.warehouse_preview?.name ?? null);
        } else {
          setSuggestionUnavailable(true);
        }
        if (items.status === 'fulfilled') setCatalog(items.value);
        setLoading(false);
      },
    );
    return () => {
      live = false;
    };
  }, [missionId]);

  function edit(index: number, quantity: string) {
    setLines((current) =>
      current.map((line, at) => (at === index ? { ...line, quantity: quantity.replace(',', '.') } : line)),
    );
    key.current = generateUUID();
  }

  async function submit() {
    const normalized = lines.map((line) => {
      const trimmed = line.quantity.trim().replace(',', '.');
      if (!/^\d+(?:\.\d+)?$/.test(trimmed)) return { ...line, normalized: trimmed };
      const [rawWhole, rawFraction = ''] = trimmed.split('.');
      const whole = rawWhole.replace(/^0+(?=\d)/, '');
      const fraction = rawFraction.replace(/0+$/, '');
      return { ...line, normalized: fraction ? `${whole}.${fraction}` : whole };
    });
    const invalid = normalized.find(
      (line) => line.normalized !== '' && !/^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(line.normalized),
    );
    if (invalid) {
      setError(`Số lượng của "${invalid.item_name}" không hợp lệ.`);
      return;
    }
    const chosen = normalized.filter(
      (line) => /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(line.normalized) && Number(line.normalized) > 0,
    );
    if (!chosen.length) {
      setError('Chọn ít nhất một mặt hàng với số lượng lớn hơn 0.');
      return;
    }
    if (chosen.length > 30) {
      setError('Phiếu hàng tối đa 30 mặt hàng.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await LogisticsApi.createSupplyRequest(
        missionId,
        chosen.map((line) => ({ item_id: line.item_id, quantity: line.normalized })),
        key.current,
      );
      onCreated();
    } catch (cause) {
      setError(getApiErrorMessage(cause, 'Không gửi được yêu cầu hàng.'));
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <View style={styles.loadingWrap}>
        <ActivityIndicator size="small" color={THEME.colors.primary.main} />
        <Text style={styles.muted}>Đang tải danh mục & gợi ý hàng cứu trợ...</Text>
      </View>
    );
  }

  const available = catalog.filter((item) => !lines.some((line) => line.item_id === item.id));
  const selectedCount = lines.filter((line) => Number(line.quantity.replace(',', '.')) > 0).length;
  return (
    <View style={styles.sectionStack}>
      <View style={styles.infoNoteBox}>
        <Text style={styles.infoNoteText}>
          {suggestionUnavailable ? 'Chưa tải được gợi ý hàng cứu trợ. Bạn vẫn có thể chọn hàng từ danh mục.'
            : lines.some((line) => line.basis)
            ? 'Danh sách gợi ý sẵn từ thông tin SOS. Kiểm tra và chỉnh số lượng theo thực tế trước khi gửi.'
            : 'Chưa có gợi ý sẵn cho SOS này. Chọn các mặt hàng đội cần mang theo bên dưới.'}
          {' Chỉ gửi các mặt hàng có số lượng lớn hơn 0.'}
        </Text>
        {warehousePreview && <Text style={styles.infoNoteText}>
          Kho dự kiến {warehousePreview}. Kho được xác định theo tồn kho lúc gửi.
        </Text>}
      </View>

      {lines.length > 0 ? (
        <View style={styles.draftList}>
          {lines.map((line, index) => (
            <View key={line.item_id} style={styles.draftRow}>
              <View style={styles.draftInfo}>
                <Text style={styles.draftItemName} numberOfLines={2}>
                  {line.item_name}
                </Text>
                {line.basis ? <Text style={styles.draftBasis}>{BASIS_LABELS[line.basis]}</Text> : null}
              </View>
              <View style={styles.draftControls}>
                <TextInput
                  style={styles.qtyInput}
                  keyboardType="decimal-pad"
                  value={line.quantity}
                  accessibilityLabel={`Số lượng ${line.item_name}`}
                  onChangeText={(value) => edit(index, value)}
                />
                <Text style={styles.unit} numberOfLines={1}>
                  {line.unit_name}
                </Text>
                <TouchableOpacity
                  style={styles.removeRowBtn}
                  onPress={() => setLines((current) => current.filter((_, at) => at !== index))}
                  accessibilityRole="button"
                  accessibilityLabel={`Bỏ ${line.item_name}`}
                >
                  <Trash2 size={15} color={THEME.colors.emergency.main} />
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </View>
      ) : null}

      {available.length ? (
        <SingleChoicePicker
          label="Thêm mặt hàng cứu trợ"
          value=""
          options={available.map((item) => ({
            value: item.id,
            label: item.name,
            description: item.unit?.display_name,
          }))}
          onChange={(value) => {
            const item = catalog.find((candidate) => candidate.id === value);
            if (item) {
              setLines((current) => [
                ...current,
                { item_id: item.id, item_name: item.name, unit_name: item.unit?.display_name ?? '', quantity: '0' },
              ]);
            }
            key.current = generateUUID();
          }}
        />
      ) : null}

      {error ? (
        <View style={styles.errorBanner}>
          <AlertTriangle size={15} color={THEME.colors.emergency.main} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      ) : null}

      <View style={styles.actionsRow}>
        <TouchableOpacity style={[styles.secondaryBtn, { flex: 1 }]} onPress={onCancel} disabled={busy}>
          <Text style={styles.secondaryText}>Hủy</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.primaryBtn, { flex: 1.5 }, (busy || !selectedCount) && styles.btnDisabled]}
          onPress={() => void submit()}
          disabled={busy || !selectedCount}
          activeOpacity={0.85}
        >
          {busy ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.primaryText}>Gửi phiếu ({selectedCount})</Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 16,
    padding: 15,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    gap: 12,
    ...THEME.shadows.sm,
  },
  headRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  headLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    minWidth: 0,
  },
  headIconBox: {
    width: 34,
    height: 34,
    borderRadius: 10,
    backgroundColor: THEME.colors.primary.bg,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headTextWrap: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    letterSpacing: 0.4,
  },
  headSub: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    marginTop: 1,
  },
  statusBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  loadingWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 6,
  },
  sectionStack: {
    gap: 10,
  },
  muted: {
    fontSize: 12.5,
    color: THEME.colors.text.secondary,
    lineHeight: 18,
  },
  hintText: {
    fontSize: 11.5,
    color: THEME.colors.warning.dark,
    lineHeight: 16,
  },
  warn: {
    fontSize: 11,
    color: THEME.colors.warning.dark,
    marginTop: 2,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: THEME.colors.emergency.bg,
    borderWidth: 1,
    borderColor: THEME.colors.emergency.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  errorText: {
    flex: 1,
    fontSize: 12,
    color: THEME.colors.emergency.dark,
    lineHeight: 17,
  },
  warnBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: THEME.colors.warning.bg,
    borderWidth: 1,
    borderColor: THEME.colors.warning.border,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  warnBannerText: {
    flex: 1,
    fontSize: 12,
    color: THEME.colors.warning.dark,
    lineHeight: 17,
  },
  deliveredBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: THEME.colors.success.bg,
    borderWidth: 1,
    borderColor: THEME.colors.success.border,
    borderRadius: 12,
    padding: 12,
  },
  deliveredTitle: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.success.dark,
    flexShrink: 1,
  },
  deliveredSub: {
    fontSize: 11.5,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  pendingReturnBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    backgroundColor: THEME.colors.warning.bg,
    borderWidth: 1,
    borderColor: THEME.colors.warning.border,
    borderRadius: 12,
    padding: 12,
  },
  pendingReturnText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: '600',
    color: THEME.colors.warning.dark,
    lineHeight: 18,
  },
  lastSummaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  lastSummaryLabel: {
    fontSize: 11.5,
    color: THEME.colors.text.muted,
    fontWeight: '600',
  },
  lastSummaryValue: {
    flex: 1,
    textAlign: 'right',
    fontSize: 12,
    color: THEME.colors.text.primary,
    fontWeight: '700',
  },
  codeBox: {
    alignItems: 'center',
    gap: 4,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: THEME.colors.primary.border,
    backgroundColor: THEME.colors.primary.bg,
  },
  codeLabel: {
    fontSize: 10.5,
    fontWeight: '800',
    letterSpacing: 0.7,
    color: THEME.colors.primary.dark,
  },
  code: {
    fontSize: 32,
    fontWeight: '900',
    letterSpacing: 7,
    color: THEME.colors.primary.dark,
  },
  deadlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 2,
  },
  deadline: {
    fontSize: 11.5,
    fontWeight: '600',
    color: THEME.colors.primary.dark,
  },
  warehouseBox: {
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    gap: 10,
  },
  warehouseHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
  },
  warehouseInfoCol: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  warehouseRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  warehouseTitle: {
    flex: 1,
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  warehouseAddress: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    lineHeight: 17,
  },
  warehouseHint: {
    fontSize: 11.5,
    color: THEME.colors.text.muted,
  },
  directionPillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    backgroundColor: THEME.colors.surface.card,
  },
  directionPillText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  compactItemsList: {
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
    paddingTop: 8,
    gap: 6,
  },
  compactItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  compactItemName: {
    flex: 1,
    fontSize: 12.5,
    color: THEME.colors.text.primary,
  },
  compactItemQty: {
    fontSize: 12.5,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  infoNoteBox: {
    backgroundColor: THEME.colors.primary.bg,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
  },
  infoNoteText: {
    fontSize: 12,
    color: THEME.colors.primary.dark,
    lineHeight: 17,
  },
  draftList: {
    gap: 8,
  },
  draftRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    backgroundColor: THEME.colors.surface.background,
  },
  draftInfo: {
    flex: 1,
    minWidth: 0,
  },
  draftItemName: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  draftBasis: {
    fontSize: 11,
    color: THEME.colors.text.muted,
    marginTop: 2,
  },
  draftControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  qtyInput: {
    width: 60,
    height: 38,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 9,
    backgroundColor: THEME.colors.surface.card,
    textAlign: 'right',
    fontSize: 13.5,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  unit: {
    fontSize: 11.5,
    color: THEME.colors.text.secondary,
    maxWidth: 44,
  },
  removeRowBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    backgroundColor: THEME.colors.emergency.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settlementActions: {
    gap: 8,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
  },
  primaryBtn: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.primary.main,
  },
  successBtn: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 7,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.success.main,
  },
  dangerBtn: {
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.emergency.main,
  },
  primaryText: {
    color: '#FFFFFF',
    fontSize: 13.5,
    fontWeight: '700',
  },
  secondaryBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 6,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    backgroundColor: THEME.colors.surface.background,
  },
  secondaryText: {
    color: THEME.colors.text.primary,
    fontSize: 13,
    fontWeight: '700',
  },
  returnOutlineBtn: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 12,
    flexDirection: 'row',
    gap: 7,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: THEME.colors.warning.border,
    backgroundColor: THEME.colors.warning.bg,
  },
  returnOutlineText: {
    color: THEME.colors.warning.dark,
    fontSize: 13,
    fontWeight: '700',
  },
  cancelBox: {
    gap: 10,
    paddingTop: 4,
  },
  cancelOutlineBtn: {
    minHeight: 42,
    paddingHorizontal: 14,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: THEME.colors.emergency.border,
    backgroundColor: THEME.colors.emergency.bg,
  },
  cancelOutlineText: {
    color: THEME.colors.emergency.dark,
    fontWeight: '700',
    fontSize: 13,
  },
  btnDisabled: {
    opacity: 0.45,
  },
});
