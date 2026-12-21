import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  Info,
  MapPin,
  Package,
  PackageCheck,
  QrCode,
  RefreshCw,
  Truck,
  X,
} from "lucide-react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useFocusEffect } from "expo-router";
import { ScreenContainer } from "../../../components/common/ScreenContainer";
import { SearchFilterBar } from "../../../components/common/SearchFilterBar";
import { FilterBottomSheet } from "../../../components/common/FilterBottomSheet";
import {
  ListNav,
  LIST_PAGE_SIZE,
  useCursorNav,
} from "../../../components/common/ListNav";
import { useTransportAccess } from "../TransportAccess";
import { useAuthStore } from "../../../store/authStore";
import { useNoticeRevision } from "../../../store/noticeCount";
import { getApiErrorMessage, isApiErrorCode } from "../../../api/client";
import {
  LogisticsApi,
  type CarrierAction,
  type TransferSlip as Slip,
} from "../../../api/logisticsApi";
import { THEME } from "../../../constants/theme";
import { generateUUID } from "../../../utils/secureStore";
import {
  isHandoverCode,
  pickupLines,
  pickupQuantity,
  transferFeedback,
} from "../utils/transport";
import type { CollectionPage } from "../../../types/api";

const STATUS_LABELS: Record<string, string> = {
  ASSIGNED: "Chờ tiếp nhận",
  ACCEPTED: "Chờ nhận hàng",
  PICKED_UP: "Chờ kho xuất",
  IN_TRANSIT: "Đang vận chuyển",
  ARRIVED: "Chờ kho kiểm đếm",
  RECEIVED: "Đã nhận đủ",
  DISCREPANCY: "Có chênh lệch",
  RECONCILED: "Đã đối soát",
  CANCELLED: "Đã hủy",
};

function formatTransferTime(iso?: string | null): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return "—";
  return new Date(iso).toLocaleString("vi-VN");
}

const STATUS_FILTER_OPTIONS = [
  { label: "Tất cả trạng thái", value: "" },
  { label: "Chờ tiếp nhận", value: "ASSIGNED" },
  { label: "Chờ nhận hàng", value: "ACCEPTED" },
  { label: "Chờ kho xuất", value: "PICKED_UP" },
  { label: "Đang vận chuyển", value: "IN_TRANSIT" },
  { label: "Chờ kho kiểm đếm", value: "ARRIVED" },
  { label: "Đã nhận đủ", value: "RECEIVED" },
  { label: "Có chênh lệch", value: "DISCREPANCY" },
  { label: "Đã đối soát", value: "RECONCILED" },
  { label: "Đã hủy", value: "CANCELLED" },
];

type ActionVariant = "primary" | "secondary" | "warning" | "danger" | "dangerOutline";

function ActionButton({
  label,
  onPress,
  disabled = false,
  variant = "primary",
  icon,
  compact = false,
  style,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: ActionVariant;
  icon?: React.ReactNode;
  compact?: boolean;
  style?: object;
}) {
  const containerVariant =
    variant === "secondary"
      ? styles.btnSecondary
      : variant === "warning"
        ? styles.btnWarning
        : variant === "danger"
          ? styles.btnDanger
          : variant === "dangerOutline"
            ? styles.btnDangerOutline
            : styles.btnPrimary;

  const textVariant =
    variant === "secondary"
      ? styles.btnSecondaryText
      : variant === "dangerOutline"
        ? styles.btnDangerOutlineText
        : styles.btnLightText;

  return (
    <TouchableOpacity
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      activeOpacity={0.82}
      style={[
        styles.btnBase,
        compact && styles.btnCompact,
        containerVariant,
        disabled && styles.btnDisabled,
        style,
      ]}
    >
      {icon}
      <Text style={[styles.btnText, textVariant]} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

function TransferStatusPill({ status }: { status: string }) {
  const tone = ["RECEIVED", "RECONCILED"].includes(status)
    ? colors.success
    : ["ASSIGNED", "DISCREPANCY"].includes(status)
      ? colors.warning
      : status === "CANCELLED"
        ? colors.emergency
        : colors.primary;

  return (
    <View style={[styles.statusPill, { backgroundColor: tone.bg }]}>
      <View style={[styles.statusDot, { backgroundColor: tone.dark }]} />
      <Text style={[styles.statusPillText, { color: tone.dark }]} numberOfLines={1}>
        {STATUS_LABELS[status] ?? "Xem phiếu"}
      </Text>
    </View>
  );
}

export function TransportScreen() {
  const { team, checking, failed, retry } = useTransportAccess();
  if (team) return <TransportTasks key={team.id} teamId={team.id} name={team.name} />;

  return (
    <ScreenContainer title="Vận Chuyển Liên Kho">
      {checking ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary.main} />
          <Text style={styles.loadingText}>Đang kiểm tra thông tin đội...</Text>
        </View>
      ) : (
        <View style={styles.emptyBox}>
          <View style={styles.emptyIconCircle}>
            {failed ? (
              <AlertCircle size={32} color={colors.emergency.main} />
            ) : (
              <Truck size={32} color={colors.primary.main} />
            )}
          </View>
          <Text style={styles.emptyTitle}>
            {failed ? "Không thể kiểm tra thông tin đội" : "Chưa có quyền vận chuyển"}
          </Text>
          <Text style={styles.emptySubtitle}>
            {failed
              ? "Vui lòng kiểm tra kết nối mạng và thử tải lại."
              : "Vận chuyển liên kho dành cho đội trưởng của đội đang hoạt động trên ứng dụng."}
          </Text>
          <ActionButton
            label="Kiểm tra lại"
            onPress={retry}
            variant="secondary"
            compact
            style={styles.emptyActionBtn}
          />
        </View>
      )}
    </ScreenContainer>
  );
}

function SlipSummary({
  t,
  expanded,
  onPress,
}: {
  t: Slip;
  expanded: boolean;
  onPress: () => void;
}) {
  const Chevron = expanded ? ChevronUp : ChevronDown;
  const first = t.lines[0];
  const itemSummary =
    t.lines.length === 1 && first
      ? `${first.item_name} · ${first.issued_quantity ?? "0"} ${first.unit_name || first.unit_code}`
      : `${t.lines.length} loại vật phẩm`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded }}
      onPress={onPress}
      style={({ pressed }) => [styles.summaryWrap, pressed && { opacity: 0.78 }]}
    >
      <View style={styles.cardTopRow}>
        <View style={styles.codeBlock}>
          <View style={styles.codeRow}>
            {t.unread && <View accessibilityLabel="Chưa xem" style={styles.unreadDot} />}
            <Text style={styles.slipCode} numberOfLines={1}>
              {t.code}
            </Text>
          </View>
          {t.split_count > 1 && (
            <Text style={styles.groupMeta} numberOfLines={1}>
              Nhóm {t.group_code} · {t.split_count} phiếu
            </Text>
          )}
        </View>
        <TransferStatusPill status={t.status} />
      </View>

      <View style={styles.routeBox}>
        <View style={styles.routeStop}>
          <View style={styles.routeRail}>
            <View style={[styles.routeNode, { backgroundColor: colors.primary.main }]} />
            <View style={styles.routeRailLine} />
          </View>
          <View style={styles.routeStopText}>
            <Text style={styles.routeLabel}>Kho xuất</Text>
            <Text style={styles.routeName} numberOfLines={2}>
              {t.source_name || "Chưa chọn kho"}
            </Text>
          </View>
        </View>

        <View style={styles.routeStop}>
          <View style={styles.routeRail}>
            <View style={[styles.routeNode, { backgroundColor: colors.success.main }]} />
          </View>
          <View style={[styles.routeStopText, styles.routeStopLast]}>
            <Text style={styles.routeLabel}>Kho nhận</Text>
            <Text style={styles.routeName} numberOfLines={2}>
              {t.destination_name}
            </Text>
          </View>
        </View>
      </View>

      <View style={styles.cardFooter}>
        <View style={styles.footerMeta}>
          <Package size={15} color={colors.text.secondary} />
          <Text style={styles.footerMetaText} numberOfLines={1}>
            {itemSummary}
          </Text>
        </View>
        <View style={styles.footerAction}>
          <Text style={styles.footerLink}>{expanded ? "Thu gọn" : "Xem chi tiết"}</Text>
          <Chevron size={16} color={colors.primary.main} />
        </View>
      </View>
    </Pressable>
  );
}

function TransportTasks({ teamId, name }: { teamId: string; name: string }) {
  const { count, refreshCount } = useTransportAccess();
  const userId = useAuthStore((state) => state.user?.id);
  const noticeRevision = useNoticeRevision(userId);
  const requestUpdate = useRef<(() => void) | undefined>(undefined);
  const [stale, setStale] = useState(false);
  const [page, setPage] = useState<CollectionPage<Slip>>();
  const [refreshing, setRefreshing] = useState(false);
  const [stack, setStack] = useState<string[]>([]);
  const [revision, reload] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, select] = useState<string>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [showFilterSheet, setShowFilterSheet] = useState(false);
  const lastQueryKey = useRef("");

  const cursor = stack.at(-1);
  const nav = useCursorNav(page?.items.length ?? 0, {
    page: stack.length,
    hasMore: Boolean(page?.more && page.cursor),
    onPrev: () => {
      select(undefined);
      setStack(stack.slice(0, -1));
    },
    onNext: () => {
      if (page?.cursor) {
        select(undefined);
        setStack([...stack, page.cursor]);
      }
    },
  });

  // A notice or badge change can arrive between polls, even during a slow read.
  useEffect(() => {
    requestUpdate.current?.();
  }, [count, noticeRevision]);

  useFocusEffect(
    useCallback(() => {
      let live = true;
      let inFlight = false;
      let queued = false;
      const queryKey = JSON.stringify([teamId, cursor ?? "", filter, statusFilter]);
      const queryChanged = lastQueryKey.current !== queryKey;
      lastQueryKey.current = queryKey;
      if (queryChanged) {
        setPage(undefined);
        setStale(false);
      }

      const fetchPage = (silent: boolean) => {
        if (!live || inFlight) return;
        inFlight = true;
        if (!silent) setError("");
        LogisticsApi.getTransfers(
          LIST_PAGE_SIZE,
          cursor,
          filter || undefined,
          statusFilter || undefined,
        )
          .then((result) => {
            if (!live) return;
            // A user can also hold warehouse or coordination grants.
            const filteredItems = result.items.filter((t) => t.team_id === teamId);
            setPage({ ...result, items: filteredItems });
            setError("");
            setStale(false);
          })
          .catch((e) => {
            if (!live) return;
            if (silent) {
              setStale(true);
            } else {
              setError(getApiErrorMessage(e, "Không tải được phiếu vận chuyển."));
            }
          })
          .finally(() => {
            inFlight = false;
            if (live) setRefreshing(false);
            if (live && queued) {
              queued = false;
              update();
            }
          });
      };

      const update = () => {
        if (AppState.currentState !== "active") return;
        if (inFlight) queued = true;
        else fetchPage(true);
      };
      requestUpdate.current = update;
      fetchPage(false);
      const timer = setInterval(() => {
        if (AppState.currentState === "active") fetchPage(true);
      }, 5000);
      const appStateSub = AppState.addEventListener("change", (state) => {
        if (state === "active") update();
      });

      return () => {
        live = false;
        requestUpdate.current = undefined;
        clearInterval(timer);
        appStateSub.remove();
      };
      // Refresh after a command even when the query stays the same.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cursor, filter, statusFilter, revision, teamId]),
  );

  function refresh() {
    setRefreshing(true);
    reload((v) => v + 1);
    void refreshCount();
  }

  async function open(t: Slip) {
    setNotice("");
    if (selected === t.id) return select(undefined);
    select(t.id);
    if (!t.unread) return;
    try {
      await LogisticsApi.markTransferSeen(t.id, t.version);
      setPage(
        (current) =>
          current && {
            ...current,
            items: current.items.map((row) =>
              row.id === t.id && row.version === t.version ? { ...row, unread: false } : row,
            ),
          },
      );
      void refreshCount();
    } catch {
      setNotice("Chưa đánh dấu được phiếu đã xem. Hãy mở lại phiếu để thử lại.");
    }
  }

  function search(value: string) {
    const trimmed = value.trim();
    if (trimmed && !/^DC-\d+$/i.test(trimmed)) {
      setNotice("Nhập mã phiếu dạng DC-000123.");
      return;
    }
    setFilter(trimmed.toUpperCase());
    setQuery(trimmed ? value : "");
    select(undefined);
    setStack([]);
    setNotice("");
    reload((v) => v + 1);
  }

  function applyStatusFilter(nextStatus: string) {
    setStatusFilter(nextStatus);
    select(undefined);
    setStack([]);
    setNotice("");
  }

  function clearAllFilters() {
    setStatusFilter("");
    search("");
  }

  const hasActiveFilter = Boolean(filter || statusFilter);
  const activeStatusLabel =
    STATUS_FILTER_OPTIONS.find((option) => option.value === statusFilter)?.label || statusFilter;

  return (
    <ScreenContainer
      title="Vận Chuyển Liên Kho"
      subtitle={name}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={refresh}
          colors={[colors.primary.main]}
        />
      }
      headerRight={
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Làm mới"
          style={styles.refreshBtn}
          onPress={refresh}
          activeOpacity={0.75}
        >
          <RefreshCw size={18} color={colors.primary.main} />
        </TouchableOpacity>
      }
    >
      <SearchFilterBar
        value={query}
        onChangeText={(value) => {
          if (!value && filter) search("");
          else setQuery(value);
        }}
        onSubmit={() => search(query)}
        onClearText={() => search("")}
        placeholder="Tìm theo mã phiếu (VD: DC-000123)..."
        maxLength={30}
        autoCapitalize="characters"
        showFilterButton
        activeFilterCount={statusFilter ? 1 : 0}
        onPressFilter={() => setShowFilterSheet(true)}
        activeChips={[
          ...(filter
            ? [{ key: "code", label: `Mã: ${filter}`, onRemove: () => search("") }]
            : []),
          ...(statusFilter
            ? [
                {
                  key: "status",
                  label: activeStatusLabel,
                  onRemove: () => applyStatusFilter(""),
                },
              ]
            : []),
        ]}
        onClearAllFilters={clearAllFilters}
      />

      {!!notice && (
        <View style={styles.noticeBanner} accessibilityLiveRegion="polite">
          <Info size={16} color={colors.primary.main} />
          <Text style={styles.noticeText}>{notice}</Text>
          <TouchableOpacity
            onPress={() => setNotice("")}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel="Đóng thông báo"
          >
            <X size={15} color={colors.primary.dark} />
          </TouchableOpacity>
        </View>
      )}

      {stale && page && !error && (
        <Text style={styles.errorText} accessibilityLiveRegion="polite">
          Chưa cập nhật được danh sách phiếu. Ứng dụng sẽ tự thử lại.
        </Text>
      )}
      {error ? (
        <View style={styles.emptyBox}>
          <View style={[styles.emptyIconCircle, { backgroundColor: colors.emergency.bg }]}>
            <AlertCircle size={32} color={colors.emergency.main} />
          </View>
          <Text style={styles.emptyTitle}>Không thể tải phiếu vận chuyển</Text>
          <Text style={styles.emptySubtitle} accessibilityRole="alert">
            {error}
          </Text>
          <ActionButton
            label="Thử lại"
            onPress={refresh}
            variant="secondary"
            compact
            style={styles.emptyActionBtn}
          />
        </View>
      ) : !page ? (
        <View style={styles.centerBox}>
          <ActivityIndicator size="large" color={colors.primary.main} />
          <Text style={styles.loadingText}>Đang tải danh sách phiếu vận chuyển...</Text>
        </View>
      ) : page.items.length === 0 ? (
        <View style={styles.emptyBox}>
          <View style={styles.emptyIconCircle}>
            <Truck size={32} color={colors.text.muted} />
          </View>
          <Text style={styles.emptyTitle}>
            {hasActiveFilter ? "Không tìm thấy phiếu phù hợp" : "Chưa có chuyến vận chuyển"}
          </Text>
          <Text style={styles.emptySubtitle}>
            {hasActiveFilter
              ? "Kiểm tra lại mã phiếu hoặc xóa bộ lọc đang chọn."
              : page.more || cursor
                ? "Không có phiếu của đội trên trang này."
                : "Phiếu vận chuyển liên kho sẽ hiển thị tại đây khi điều phối viên giao chuyến cho đội."}
          </Text>
          {hasActiveFilter && (
            <ActionButton
              variant="secondary"
              label="Xóa bộ lọc"
              onPress={clearAllFilters}
              compact
              style={styles.emptyActionBtn}
            />
          )}
        </View>
      ) : (
        page.items.map((t) => {
          const isExpanded = selected === t.id;
          return (
            <View
              key={t.id}
              style={[
                styles.entryCard,
                t.unread && styles.entryUnread,
                isExpanded && styles.entryExpanded,
              ]}
            >
              <SlipSummary t={t} expanded={isExpanded} onPress={() => void open(t)} />
              {isExpanded && (
                <TaskDetails
                  key={t.version}
                  t={t}
                  done={(message) => {
                    setNotice(message);
                    refresh();
                  }}
                />
              )}
            </View>
          );
        })
      )}

      <ListNav {...nav} />

      <FilterBottomSheet
        visible={showFilterSheet}
        title="Lọc phiếu vận chuyển"
        sections={[
          {
            key: "status",
            title: "Trạng thái phiếu",
            options: STATUS_FILTER_OPTIONS,
          },
        ]}
        values={{ status: statusFilter }}
        onApply={(next) => applyStatusFilter(next.status ?? "")}
        onClose={() => setShowFilterSheet(false)}
      />
    </ScreenContainer>
  );
}

function TaskDetails({ t, done }: { t: Slip; done: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [decline, setDecline] = useState(false);
  const [counts, setCounts] = useState(() =>
    t.lines.map((l) => l.team_quantity ?? l.issued_quantity ?? ""),
  );
  const [code, setCode] = useState("");
  const [scan, setScan] = useState(false);
  const [, requestPermission] = useCameraPermissions();
  const lock = useRef(false);
  const pending = useRef<{ key: string; body: string } | null>(null);
  const pickup = t.actions.includes("pickup");
  const [reveal, setReveal] = useState(
    () => t.can_reveal === "RECEIPT" && AppState.currentState === "active",
  );
  const [secret, setSecret] =
    useState<Awaited<ReturnType<typeof LogisticsApi.getTransferHandover>>>();

  const clear = useCallback(() => {
    setCode("");
    setSecret(undefined);
    setReveal(false);
    setScan(false);
  }, []);

  useFocusEffect(
    useCallback(() => {
      const listener = AppState.addEventListener("change", (state) => {
        if (state !== "active") clear();
      });
      const blur = AppState.addEventListener("blur", clear);
      return () => {
        listener.remove();
        blur.remove();
        clear();
      };
    }, [clear]),
  );

  useFocusEffect(
    useCallback(() => {
      if (!reveal || t.can_reveal !== "RECEIPT" || busy) return;
      let live = true;
      const hide = () => {
        live = false;
        clear();
      };
      let timeout: ReturnType<typeof setTimeout> | undefined;
      LogisticsApi.getTransferHandover(t.id)
        .then((value) => {
          if (!live) return;
          if (
            AppState.currentState !== "active" ||
            value.stage !== "RECEIPT" ||
            !isHandoverCode(value.handover_code) ||
            !value.qr_path
          ) {
            throw new Error();
          }
          setSecret(value);
          timeout = setTimeout(hide, 45000);
        })
        .catch(() => {
          if (live) {
            hide();
            setError("Không thể hiện mã. Hãy kiểm tra lại trạng thái phiếu.");
          }
        });
      const timer = setInterval(() => {
        if (!live) return;
        LogisticsApi.getTransfer(t.id)
          .then((row) => {
            if (live && (row.version !== t.version || row.can_reveal !== "RECEIPT")) hide();
          })
          .catch(() => {
            if (live) hide();
          });
      }, 5000);
      return () => {
        live = false;
        clearTimeout(timeout);
        clearInterval(timer);
      };
    }, [reveal, t.id, t.version, t.can_reveal, busy, clear]),
  );

  const mismatch = t.lines.some(
    (l, i) =>
      pickupQuantity(l.issued_quantity ?? "", l.unit_scale, Boolean(t.supply_gap_id)) !==
      pickupQuantity(counts[i], l.unit_scale, Boolean(t.supply_gap_id)),
  );
  const nav = useCursorNav(t.lines.length);

  async function submit(action: CarrierAction) {
    if (lock.current || !t.actions.includes(action)) return;
    setError("");
    const body: Parameters<typeof LogisticsApi.updateTransfer>[2] = {
      expected_version: t.version,
    };
    if (action === "pickup") {
      if (!isHandoverCode(code)) {
        return setError("Hãy nhập mã nhận hàng gồm 6 chữ số từ kho xuất.");
      }
      const checked = pickupLines(t, counts);
      if (!checked.lines) return setError(checked.error);
      body.handover_code = code;
      body.lines = checked.lines;
    }
    if (action === "reject") {
      if (!reason.trim()) return setError("Cần ghi lý do từ chối.");
      if ([...reason.trim()].length > 1000) {
        return setError("Lý do không được vượt quá 1.000 ký tự.");
      }
      body.reason = reason.trim();
    }
    lock.current = true;
    setBusy(true);
    clear();
    let key = generateUUID();
    if (action !== "pickup") {
      const fingerprint = action + JSON.stringify(body);
      if (pending.current?.body !== fingerprint) {
        pending.current = { body: fingerprint, key };
      }
      key = pending.current.key;
    }
    try {
      const result = await LogisticsApi.updateTransfer(t.id, action, body, key);
      done(transferFeedback(result));
    } catch (e) {
      if (action === "pickup" && isApiErrorCode(e, "RATE_LIMITED")) {
        setError("Đã nhập sai quá nhiều lần. Hãy chờ 5 phút rồi thử lại.");
        return;
      }
      if (action === "pickup" && isApiErrorCode(e, "SUPPLY_CODE_MISMATCH")) {
        setError("Mã nhận hàng không khớp. Hãy kiểm tra với thủ kho trước khi thử lại.");
        return;
      }
      if (
        isApiErrorCode(
          e,
          "VERSION_CONFLICT",
          "FORBIDDEN",
          "NOT_FOUND",
          "STATE_TRANSITION_INVALID",
        )
      ) {
        done(getApiErrorMessage(e, "Phiếu đã thay đổi. Hãy kiểm tra lại trạng thái mới."));
        return;
      }
      setError(
        getApiErrorMessage(e, "Không cập nhật được phiếu. Hãy làm mới và thử lại."),
      );
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }

  const canAccept = t.actions.includes("accept");
  const canReject = t.actions.includes("reject");
  const canArrive = t.actions.includes("arrive");

  return (
    <View style={styles.detailWrap}>
      {!!t.reason && (
        <View style={styles.infoNoteBox}>
          <Info size={15} color={colors.primary.dark} style={{ marginTop: 1 }} />
          <Text style={styles.infoNoteText}>Ghi chú: {t.reason}</Text>
        </View>
      )}

      {pickup && (
        <View style={styles.panelBox}>
          <View style={styles.panelHeader}>
            <QrCode size={15} color={colors.primary.main} />
            <Text style={styles.panelTitle}>NHẬN HÀNG TẠI KHO XUẤT</Text>
          </View>
          <Text style={styles.panelSub}>
            Quét mã QR hoặc nhập 6 chữ số do thủ kho xuất cung cấp.
          </Text>
          <View style={styles.codeInputRow}>
            <TextInput
              accessibilityLabel="Mã nhận hàng"
              style={styles.codeInput}
              secureTextEntry
              autoComplete="off"
              textContentType="none"
              keyboardType="number-pad"
              maxLength={6}
              editable={!busy}
              placeholder="••••••"
              placeholderTextColor={colors.text.muted}
              value={code}
              onChangeText={(v) => {
                setError("");
                setCode(/^\d{0,6}$/.test(v) ? v : "");
              }}
            />
            <TouchableOpacity
              accessibilityRole="button"
              disabled={busy}
              activeOpacity={0.8}
              style={[styles.scanToggleBtn, scan && styles.scanToggleBtnActive]}
              onPress={async () => {
                if (scan) {
                  setScan(false);
                  return;
                }
                try {
                  const p = await requestPermission();
                  if (p.granted) {
                    setScan(true);
                    setError("");
                  } else {
                    setError(
                      "Không có quyền dùng máy ảnh. Hãy nhập 6 chữ số của mã nhận hàng.",
                    );
                  }
                } catch {
                  setError("Không thể mở máy ảnh. Hãy nhập 6 chữ số của mã nhận hàng.");
                }
              }}
            >
              {scan ? (
                <X size={16} color={colors.primary.dark} />
              ) : (
                <QrCode size={16} color={colors.primary.main} />
              )}
              <Text style={styles.scanToggleText}>{scan ? "Đóng QR" : "Quét QR"}</Text>
            </TouchableOpacity>
          </View>
          {scan && (
            <View style={styles.cameraFrame}>
              <CameraView
                style={styles.cameraView}
                barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
                onBarcodeScanned={(r) => {
                  setScan(false);
                  if (isHandoverCode(r.data) && AppState.currentState === "active") {
                    setCode(r.data);
                    setError("");
                  } else {
                    setCode("");
                    setError("Hãy quét mã nhận hàng gồm 6 chữ số.");
                  }
                }}
              />
            </View>
          )}
        </View>
      )}

      <View style={styles.sectionBlock}>
        <View style={styles.sectionHeaderRow}>
          <View style={styles.panelHeader}>
            <Package size={15} color={colors.primary.main} />
            <Text style={styles.panelTitle}>
              {pickup ? "KIỂM ĐẾM HÀNG" : "HÀNG VẬN CHUYỂN"}
            </Text>
          </View>
          <Text style={styles.countChip}>{t.lines.length} loại</Text>
        </View>
        {pickup && (
          <Text style={styles.panelSub}>
            Nhập số lượng thực đếm cho từng vật phẩm trước khi xác nhận.
          </Text>
        )}

        <View style={styles.goodsCard}>
          {t.lines.slice(nav.offset, nav.offset + LIST_PAGE_SIZE).map((line, i) => {
            const idx = nav.offset + i;
            const unit = line.unit_name || line.unit_code;
            const rowMismatch =
              pickup &&
              pickupQuantity(
                line.issued_quantity ?? "",
                line.unit_scale,
                Boolean(t.supply_gap_id),
              ) !==
                pickupQuantity(
                  counts[idx],
                  line.unit_scale,
                  Boolean(t.supply_gap_id),
                );
            const hasDamaged = Number(line.damaged_quantity ?? 0) > 0;
            const hasLost = Number(line.lost_quantity ?? 0) > 0;

            return (
              <View
                key={line.item_id}
                style={[styles.goodsRow, i > 0 && styles.goodsRowBorder]}
              >
                <View style={styles.goodsInfo}>
                  <Text style={styles.goodsName}>{line.item_name}</Text>
                  {pickup && (
                    <Text style={styles.goodsSub}>
                      Kho xuất: {line.issued_quantity ?? "0"} {unit}
                    </Text>
                  )}
                  {line.received_quantity != null && (
                    <View style={styles.reconcileRow}>
                      <Text style={styles.reconcileText}>
                        Kho nhận: {line.received_quantity}
                      </Text>
                      <Text
                        style={[
                          styles.reconcileText,
                          hasDamaged && { color: colors.warning.dark, fontWeight: "700" },
                        ]}
                      >
                        · Hỏng: {line.damaged_quantity ?? "0"}
                      </Text>
                      <Text
                        style={[
                          styles.reconcileText,
                          hasLost && { color: colors.emergency.dark, fontWeight: "700" },
                        ]}
                      >
                        · Thiếu: {line.lost_quantity ?? "0"}
                      </Text>
                    </View>
                  )}
                </View>

                {pickup ? (
                  <View style={styles.qtyControl}>
                    <TextInput
                      accessibilityLabel={"Số lượng " + line.item_name}
                      keyboardType="decimal-pad"
                      editable={!busy}
                      value={counts[idx]}
                      onChangeText={(v) =>
                        /^\d*(?:[.,]\d*)?$/.test(v) &&
                        setCounts(counts.map((n, j) => (j === idx ? v : n)))
                      }
                      style={[styles.qtyInput, rowMismatch && styles.qtyInputMismatch]}
                    />
                    <Text style={styles.qtyUnit} numberOfLines={1}>
                      {unit}
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.goodsQty}>
                    {line.issued_quantity ?? "0"} {unit}
                  </Text>
                )}
              </View>
            );
          })}
        </View>
        <ListNav {...nav} />
      </View>

      {(t.created_at || t.dispatched_at || t.received_at) && (
        <View style={styles.milestoneBox}>
          <View style={styles.panelHeader}>
            <Clock size={14} color={colors.primary.main} />
            <Text style={styles.panelTitle}>MỐC THỜI GIAN</Text>
          </View>
          <View style={styles.milestoneList}>
            <View style={styles.milestoneRow}>
              <Text style={styles.milestoneLabel}>Tạo phiếu</Text>
              <Text style={styles.milestoneValue}>{formatTransferTime(t.created_at)}</Text>
            </View>
            <View style={styles.milestoneRow}>
              <Text style={styles.milestoneLabel}>Xuất kho</Text>
              <Text style={[styles.milestoneValue, !t.dispatched_at && styles.milestonePending]}>
                {t.dispatched_at ? formatTransferTime(t.dispatched_at) : "Chưa xuất kho"}
              </Text>
            </View>
            <View style={styles.milestoneRow}>
              <Text style={styles.milestoneLabel}>Nhập kho</Text>
              <Text style={[styles.milestoneValue, !t.received_at && styles.milestonePending]}>
                {t.received_at ? formatTransferTime(t.received_at) : "Chưa nhập kho"}
              </Text>
            </View>
          </View>
        </View>
      )}

      {t.can_reveal === "RECEIPT" && !busy && (
        <View style={styles.handoverBox}>
          <Text style={styles.handoverLabel}>MÃ BÀN GIAO TẠI KHO NHẬN</Text>
          {secret && reveal ? (
            <>
              <View style={styles.qrCard}>
                <Svg
                  width={156}
                  height={156}
                  viewBox="0 0 29 29"
                  accessibilityLabel="Mã QR bàn giao"
                >
                  <Rect width="29" height="29" fill="white" />
                  <Path d={secret.qr_path} fill="black" />
                </Svg>
              </View>
              <Text style={styles.handoverCode}>{secret.handover_code}</Text>
            </>
          ) : (
            <Text style={styles.handoverHidden}>
              {reveal ? "Đang tải mã..." : "••••••"}
            </Text>
          )}
          {!reveal && (
            <ActionButton
              label="Xem lại mã"
              onPress={() => {
                setError("");
                setReveal(true);
              }}
              compact
              icon={<Eye size={15} color="#FFFFFF" />}
            />
          )}
          <View style={styles.handoverHintRow}>
            <Clock size={13} color={colors.primary.dark} />
            <Text style={styles.handoverHint}>
              Chỉ đưa cho thủ kho nhận · Tự ẩn sau 45 giây
            </Text>
          </View>
        </View>
      )}

      {!!error && (
        <View style={styles.errorBanner} accessibilityRole="alert">
          <AlertTriangle size={15} color={colors.emergency.main} style={{ marginTop: 1 }} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {busy ? (
        <View style={styles.busyRow}>
          <ActivityIndicator size="small" color={colors.primary.main} />
          <Text style={styles.busyText}>Đang cập nhật phiếu...</Text>
        </View>
      ) : decline ? (
        <View style={styles.declineBox}>
          <Text style={styles.declineLabel}>Lý do từ chối chuyến vận chuyển</Text>
          <TextInput
            style={styles.reasonInput}
            maxLength={1001}
            multiline
            value={reason}
            onChangeText={setReason}
            placeholder="Nhập lý do cụ thể để điều phối viên nắm thông tin..."
            placeholderTextColor={colors.text.muted}
            accessibilityLabel="Lý do từ chối"
          />
          <View style={styles.actionsRow}>
            <ActionButton
              variant="secondary"
              label="Quay lại"
              onPress={() => {
                setDecline(false);
                setError("");
              }}
              style={{ flex: 1 }}
            />
            <ActionButton
              variant="danger"
              label="Gửi từ chối"
              onPress={() => submit("reject")}
              style={{ flex: 1.4 }}
            />
          </View>
        </View>
      ) : (
        <View style={styles.actionsStack}>
          {canAccept && canReject ? (
            <View style={styles.actionsRow}>
              <ActionButton
                variant="dangerOutline"
                label="Từ chối"
                onPress={() => {
                  setDecline(true);
                  setError("");
                }}
                style={{ flex: 1 }}
              />
              <ActionButton
                variant="primary"
                label="Nhận nhiệm vụ"
                onPress={() => submit("accept")}
                icon={<CheckCircle2 size={16} color="#FFFFFF" />}
                style={{ flex: 1.5 }}
              />
            </View>
          ) : (
            <>
              {canAccept && (
                <ActionButton
                  variant="primary"
                  label="Nhận nhiệm vụ"
                  onPress={() => submit("accept")}
                  icon={<CheckCircle2 size={16} color="#FFFFFF" />}
                />
              )}
              {pickup && (
                <ActionButton
                  variant={mismatch ? "warning" : "primary"}
                  label={mismatch ? "Báo sai lệch" : "Xác nhận nhận đủ"}
                  onPress={() => submit("pickup")}
                  icon={
                    mismatch ? (
                      <AlertTriangle size={16} color="#FFFFFF" />
                    ) : (
                      <PackageCheck size={16} color="#FFFFFF" />
                    )
                  }
                />
              )}
              {canArrive && (
                <ActionButton
                  variant="primary"
                  label="Đã đến kho nhận"
                  onPress={() => submit("arrive")}
                  icon={<MapPin size={16} color="#FFFFFF" />}
                />
              )}
              {canReject && (
                <ActionButton
                  variant="dangerOutline"
                  label="Từ chối"
                  onPress={() => {
                    setDecline(true);
                    setError("");
                  }}
                />
              )}
            </>
          )}
        </View>
      )}
    </View>
  );
}

const colors = THEME.colors;

const styles = StyleSheet.create({
  refreshBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: colors.surface.background,
    borderWidth: 1,
    borderColor: colors.surface.border,
    alignItems: "center",
    justifyContent: "center",
  },
  centerBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 48,
  },
  loadingText: {
    fontSize: THEME.typography.fontSizes.sm,
    color: colors.text.secondary,
    marginTop: 10,
  },
  emptyBox: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
    paddingVertical: 44,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.surface.card,
    borderWidth: 1,
    borderColor: colors.surface.border,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
    ...THEME.shadows.sm,
  },
  emptyTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: "700",
    color: colors.text.primary,
    textAlign: "center",
  },
  emptySubtitle: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    color: colors.text.secondary,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 19,
  },
  emptyActionBtn: {
    marginTop: 14,
    minWidth: 132,
  },
  noticeBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: colors.primary.bg,
    borderWidth: 1,
    borderColor: colors.primary.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 12,
  },
  noticeText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.primary.dark,
    fontWeight: "600",
  },
  entryCard: {
    backgroundColor: colors.surface.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.surface.border,
    marginBottom: 12,
    ...THEME.shadows.sm,
  },
  entryUnread: {
    borderColor: colors.primary.border,
  },
  entryExpanded: {
    borderColor: colors.primary.light,
  },
  summaryWrap: {
    paddingHorizontal: 14,
    paddingTop: 14,
    gap: 10,
  },
  cardTopRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 8,
  },
  codeBlock: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  codeRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.primary.main,
  },
  slipCode: {
    fontSize: 15,
    fontWeight: "800",
    color: colors.text.primary,
    letterSpacing: 0.2,
  },
  groupMeta: {
    fontSize: 11.5,
    color: colors.text.secondary,
    fontWeight: "500",
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(15, 23, 42, 0.08)",
    maxWidth: "56%",
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 5,
  },
  statusPillText: {
    fontSize: 11.5,
    fontWeight: "700",
    flexShrink: 1,
  },
  routeBox: {
    backgroundColor: colors.surface.background,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.surface.border,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  routeStop: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: 9,
  },
  routeRail: {
    width: 12,
    alignItems: "center",
    paddingTop: 5,
  },
  routeNode: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  routeRailLine: {
    flex: 1,
    width: 1.5,
    backgroundColor: colors.surface.divider,
    marginVertical: 3,
    minHeight: 14,
  },
  routeStopText: {
    flex: 1,
    minWidth: 0,
    paddingBottom: 8,
  },
  routeStopLast: {
    paddingBottom: 0,
  },
  routeLabel: {
    fontSize: 11,
    fontWeight: "600",
    color: colors.text.muted,
    marginBottom: 1,
  },
  routeName: {
    fontSize: 13.5,
    lineHeight: 18,
    fontWeight: "700",
    color: colors.text.primary,
  },
  cardFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    borderTopWidth: 1,
    borderTopColor: colors.surface.border,
    paddingTop: 10,
    paddingBottom: 12,
    gap: 8,
  },
  footerMeta: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  footerMetaText: {
    flex: 1,
    fontSize: 12.5,
    fontWeight: "600",
    color: colors.text.secondary,
  },
  footerAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
  },
  footerLink: {
    fontSize: 12.5,
    fontWeight: "700",
    color: colors.primary.main,
  },
  detailWrap: {
    padding: 14,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: colors.surface.border,
  },
  infoNoteBox: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
    backgroundColor: colors.primary.bg,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderWidth: 1,
    borderColor: colors.primary.border,
  },
  infoNoteText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    color: colors.primary.dark,
  },
  panelBox: {
    backgroundColor: colors.surface.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.surface.border,
    padding: 12,
    gap: 8,
  },
  panelHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  panelTitle: {
    fontSize: 11.5,
    fontWeight: "800",
    letterSpacing: 0.4,
    color: colors.text.primary,
  },
  panelSub: {
    fontSize: 12,
    lineHeight: 17,
    color: colors.text.secondary,
  },
  codeInputRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  codeInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.surface.divider,
    backgroundColor: colors.surface.card,
    paddingHorizontal: 12,
    fontSize: 16,
    fontWeight: "700",
    letterSpacing: 3,
    color: colors.text.primary,
  },
  scanToggleBtn: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.primary.border,
    backgroundColor: colors.primary.bg,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
  },
  scanToggleBtnActive: {
    backgroundColor: colors.surface.card,
    borderColor: colors.primary.main,
  },
  scanToggleText: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.primary.main,
  },
  cameraFrame: {
    borderRadius: 12,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: colors.primary.border,
    backgroundColor: "#0F172A",
  },
  cameraView: {
    height: 200,
    width: "100%",
  },
  sectionBlock: {
    gap: 6,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  countChip: {
    fontSize: 11.5,
    fontWeight: "700",
    color: colors.text.secondary,
    backgroundColor: colors.surface.background,
    borderWidth: 1,
    borderColor: colors.surface.border,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    overflow: "hidden",
  },
  goodsCard: {
    backgroundColor: colors.surface.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.surface.border,
    overflow: "hidden",
  },
  goodsRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  goodsRowBorder: {
    borderTopWidth: 1,
    borderTopColor: colors.surface.border,
  },
  goodsInfo: {
    flex: 1,
    minWidth: 0,
    gap: 2,
  },
  goodsName: {
    fontSize: 13.5,
    fontWeight: "700",
    color: colors.text.primary,
  },
  goodsSub: {
    fontSize: 11.5,
    color: colors.text.secondary,
  },
  reconcileRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 5,
    marginTop: 2,
  },
  reconcileText: {
    fontSize: 11.5,
    color: colors.text.secondary,
  },
  goodsQty: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.text.primary,
  },
  qtyControl: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  qtyInput: {
    width: 78,
    height: 38,
    paddingHorizontal: 8,
    borderWidth: 1,
    borderColor: colors.surface.divider,
    borderRadius: 9,
    backgroundColor: colors.surface.card,
    textAlign: "right",
    fontSize: 13.5,
    fontWeight: "700",
    color: colors.text.primary,
  },
  qtyInputMismatch: {
    borderColor: colors.warning.main,
    backgroundColor: colors.warning.bg,
  },
  qtyUnit: {
    fontSize: 12,
    color: colors.text.secondary,
    maxWidth: 48,
  },
  milestoneBox: {
    backgroundColor: colors.surface.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.surface.border,
    padding: 12,
    gap: 8,
  },
  milestoneList: {
    gap: 6,
  },
  milestoneRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
  },
  milestoneLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: colors.text.secondary,
  },
  milestoneValue: {
    fontSize: 12,
    fontWeight: "700",
    color: colors.text.primary,
  },
  milestonePending: {
    fontWeight: "500",
    color: colors.text.muted,
  },
  handoverBox: {
    alignItems: "center",
    gap: 8,
    paddingVertical: 14,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: colors.primary.border,
    backgroundColor: colors.primary.bg,
  },
  handoverLabel: {
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 0.7,
    color: colors.primary.dark,
  },
  qrCard: {
    backgroundColor: "#FFFFFF",
    padding: 10,
    borderRadius: 12,
    ...THEME.shadows.sm,
  },
  handoverCode: {
    fontSize: 28,
    fontWeight: "900",
    letterSpacing: 6,
    color: colors.primary.dark,
  },
  handoverHidden: {
    fontSize: 20,
    fontWeight: "800",
    letterSpacing: 4,
    color: colors.text.secondary,
    paddingVertical: 6,
  },
  handoverHintRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    marginTop: 2,
  },
  handoverHint: {
    fontSize: 11.5,
    fontWeight: "600",
    color: colors.primary.dark,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 7,
    backgroundColor: colors.emergency.bg,
    borderWidth: 1,
    borderColor: colors.emergency.border,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 9,
  },
  errorText: {
    flex: 1,
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: "600",
    color: colors.emergency.dark,
  },
  busyRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingVertical: 10,
  },
  busyText: {
    fontSize: 13,
    fontWeight: "600",
    color: colors.text.secondary,
  },
  declineBox: {
    backgroundColor: colors.surface.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: colors.surface.border,
    padding: 12,
    gap: 10,
  },
  declineLabel: {
    fontSize: 12.5,
    fontWeight: "700",
    color: colors.text.primary,
  },
  reasonInput: {
    minHeight: 74,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: colors.surface.divider,
    backgroundColor: colors.surface.card,
    paddingHorizontal: 11,
    paddingVertical: 9,
    fontSize: 13.5,
    color: colors.text.primary,
    textAlignVertical: "top",
  },
  actionsStack: {
    gap: 8,
  },
  actionsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  btnBase: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 12,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
  },
  btnCompact: {
    minHeight: 40,
    paddingHorizontal: 16,
  },
  btnPrimary: {
    backgroundColor: colors.primary.main,
  },
  btnWarning: {
    backgroundColor: colors.warning.main,
  },
  btnDanger: {
    backgroundColor: colors.emergency.main,
  },
  btnSecondary: {
    backgroundColor: colors.surface.background,
    borderWidth: 1,
    borderColor: colors.surface.border,
  },
  btnDangerOutline: {
    backgroundColor: colors.emergency.bg,
    borderWidth: 1,
    borderColor: colors.emergency.border,
  },
  btnDisabled: {
    opacity: 0.45,
  },
  btnText: {
    fontSize: 13.5,
    fontWeight: "700",
  },
  btnLightText: {
    color: colors.text.inverse,
  },
  btnSecondaryText: {
    color: colors.text.primary,
  },
  btnDangerOutlineText: {
    color: colors.emergency.dark,
  },
});
