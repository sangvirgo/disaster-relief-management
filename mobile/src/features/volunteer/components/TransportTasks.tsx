import React, { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  RefreshControl,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { ChevronDown, ChevronUp, MapPin, Package, RefreshCw, Search, Truck, Warehouse, X } from "lucide-react-native";
import { ScreenContainer } from "../../../components/common/ScreenContainer";
import { useTransportAccess } from "../TransportAccess";
import Svg, { Path, Rect } from "react-native-svg";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useFocusEffect } from "expo-router";
import { getApiErrorMessage, isApiErrorCode } from "../../../api/client";
import {
  ListNav,
  LIST_PAGE_SIZE,
  useCursorNav,
} from "../../../components/common/ListNav";
import { THEME } from "../../../constants/theme";
import { generateUUID } from "../../../utils/secureStore";
import { LogisticsApi, type TransferSlip as Slip, type CarrierAction } from "../../../api/logisticsApi";
import { pickupLines, pickupQuantity, transferFeedback, isHandoverCode } from "../utils/transport";
import type { CollectionPage } from "../../../types/api";

const states: Record<string, string> = {
  ASSIGNED: "Chờ tiếp nhận",
  ACCEPTED: "Chờ nhận hàng",
  PICKED_UP: "Chờ kho xác nhận xuất",
  IN_TRANSIT: "Đang vận chuyển",
  ARRIVED: "Chờ kho nhận kiểm đếm",
  RECEIVED: "Đã nhận đủ",
  DISCREPANCY: "Có chênh lệch",
  RECONCILED: "Đã đối soát",
  CANCELLED: "Đã hủy",
};
function Action({
  label,
  onPress,
  disabled = false,
  secondary = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button, secondary && styles.secondary,
        { opacity: disabled || pressed ? 0.55 : 1 },
      ]}
    >
      <Text style={[styles.action, secondary && styles.secondaryText]}>{label}</Text>
    </Pressable>
  );
}

export function TransportScreen() {
  const { team, checking, failed, retry } = useTransportAccess();
  if (team) return <TransportTasks key={team.id} teamId={team.id} name={team.name} />;
  return (
    <ScreenContainer title="Vận chuyển liên kho">
      {checking ? <ActivityIndicator color={colors.primary.main} /> : (
        <View style={styles.empty}>
          <Truck size={32} color={colors.primary.main} />
          <Text style={styles.route}>{failed ? "Không thể kiểm tra thông tin đội."
            : "Vận chuyển liên kho dành cho đội trưởng của đội đang hoạt động trên ứng dụng."}</Text>
          <Action label="Kiểm tra lại" onPress={retry} secondary />
        </View>
      )}
    </ScreenContainer>
  );
}

function SlipSummary({ t, expanded, onPress }: { t: Slip; expanded: boolean; onPress: () => void }) {
  const tone = ["RECEIVED", "RECONCILED"].includes(t.status) ? colors.success
    : ["ASSIGNED", "DISCREPANCY"].includes(t.status) ? colors.warning
    : t.status === "CANCELLED" ? colors.emergency : colors.primary;
  const Chevron = expanded ? ChevronUp : ChevronDown;
  const first = t.lines[0];
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={onPress}
      style={({ pressed }) => [styles.summary, pressed && { opacity: 0.7 }]}>
      <View style={styles.row}>
        <View style={styles.inline}>
          {t.unread && <View accessibilityLabel="Chưa xem" style={styles.dot} />}
          <Text style={styles.title}>{t.code}</Text>
        </View>
        <Text style={[styles.badge, { color: tone.dark, backgroundColor: tone.bg }]}>
          {states[t.status] ?? "Xem phiếu"}
        </Text>
      </View>
      {t.split_count > 1 && <Text style={styles.meta}>Nhóm {t.group_code} · {t.split_count} phiếu</Text>}
      <View style={styles.journey}>
        <View style={styles.connector} />
        <View style={styles.inline}>
          <View style={styles.icon}><Warehouse size={17} color={colors.primary.main} /></View>
          <View style={styles.grow}>
            <Text style={styles.caption}>Kho xuất</Text>
            <Text style={styles.location}>{t.source_name || "Chưa chọn kho"}</Text>
          </View>
        </View>
        <View style={styles.inline}>
          <View style={[styles.icon, { backgroundColor: colors.success.bg }]}>
            <MapPin size={18} color={colors.success.dark} />
          </View>
          <View style={styles.grow}>
            <Text style={styles.caption}>Kho nhận</Text>
            <Text style={styles.location}>{t.destination_name}</Text>
          </View>
        </View>
      </View>
      <View style={[styles.inline, styles.footer]}>
        <Package size={16} color={colors.text.secondary} />
        <Text style={[styles.meta, styles.grow]}>{t.lines.length === 1 && first
          ? [first.item_name, first.issued_quantity, first.unit_name || first.unit_code].join(" ")
          : t.lines.length + " loại vật phẩm"}</Text>
        <Text style={styles.link}>{expanded ? "Thu gọn" : "Chi tiết"}</Text>
        <Chevron size={16} color={colors.primary.main} />
      </View>
    </Pressable>
  );
}

function TransportTasks({ teamId, name }: { teamId: string; name: string }) {
  const { refreshCount } = useTransportAccess();
  const [page, setPage] = useState<CollectionPage<Slip>>();
  const [stack, setStack] = useState<string[]>([]);
  const [revision, reload] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, select] = useState<string>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");

  const cursor = stack.at(-1);
  const nav = useCursorNav(page?.items.length ?? 0, {
    page: stack.length,
    hasMore: Boolean(page?.more && page.cursor),
    onPrev: () => { select(undefined); setStack(stack.slice(0, -1)); },
    onNext: () => {
      if (page?.cursor) {
        select(undefined);
        setStack([...stack, page.cursor]);
      }
    },
  });

  useFocusEffect(useCallback(() => {
    let live = true;
    setError("");
    setPage(undefined);
    LogisticsApi.getTransfers(LIST_PAGE_SIZE, cursor, filter || undefined)
      .then(result => {
        if (!live) return;
        // A user can also hold warehouse or coordination grants.
        setPage({ ...result, items: result.items.filter(t => t.team_id === teamId) });
      })
      .catch(e => {
        if (live) setError(getApiErrorMessage(e, "Không tải được phiếu vận chuyển."));
      });
    return () => { live = false; };
    // Refresh after a command even when the query stays the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cursor, filter, revision, teamId]));

  function refresh() {
    reload(v => v + 1);
    void refreshCount();
  }

  async function open(t: Slip) {
    setNotice("");
    if (selected === t.id) return select(undefined);
    select(t.id);
    if (!t.unread) return;
    try {
      await LogisticsApi.markTransferSeen(t.id, t.version);
      setPage(current => current && ({
        ...current, items: current.items.map(row => row.id === t.id && row.version === t.version
          ? { ...row, unread: false } : row),
      }));
      void refreshCount();
    } catch {
      setNotice("Chưa đánh dấu được phiếu đã xem. Hãy mở lại phiếu để thử lại.");
    }
  }

  function search(value: string) {
    if(value.trim()&&!/^DC-\d+$/i.test(value.trim())){setNotice("Nhập mã phiếu dạng DC-000123.");return;}
    setFilter(value.trim().toUpperCase());
    setQuery(value);
    select(undefined);
    setStack([]);
    setNotice("");
    reload(v => v + 1);
  }

  return (
    <ScreenContainer title="Vận chuyển liên kho" subtitle={name}
      refreshControl={<RefreshControl refreshing={!page && !error && revision > 0} onRefresh={refresh} />}
      headerRight={
        <Pressable accessibilityRole="button" accessibilityLabel="Làm mới" style={styles.refresh} onPress={refresh}>
          <RefreshCw size={19} color={colors.primary.main} />
        </Pressable>
      }>
      <View style={styles.search}>
        <Search size={19} color={colors.text.secondary} />
        <TextInput style={[styles.searchInput, styles.grow]} placeholder="Mã phiếu, ví dụ DC-000123"
          placeholderTextColor={colors.text.secondary} autoCorrect={false} returnKeyType="search"
          accessibilityLabel="Tìm theo mã phiếu" value={query} maxLength={30}
          autoCapitalize="characters" onChangeText={value => {
            if (!value && filter) search("");
            else setQuery(value);
          }} onSubmitEditing={() => search(query)} />
        {!!query && <Pressable hitSlop={6} accessibilityRole="button" accessibilityLabel="Xóa lọc" onPress={() => search("")}>
          <X size={17} color={colors.text.secondary} />
        </Pressable>}
        <Pressable accessibilityRole="button" onPress={() => search(query)} style={styles.find}>
          <Text style={styles.link}>Tìm</Text>
        </Pressable>
      </View>
      {!!notice && <Text accessibilityLiveRegion="polite" style={styles.notice}>{notice}</Text>}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
      ) : !page ? (
        <ActivityIndicator />
      ) : page.items.length === 0 ? (
        <View style={styles.empty}>
          <View style={styles.emptyIcon}><Truck size={30} color={colors.primary.main} /></View>
          <Text style={styles.title}>{filter ? "Không tìm thấy phiếu" : "Chưa có chuyến vận chuyển"}</Text>
          <Text style={styles.meta}>{filter ? "Kiểm tra mã phiếu hoặc xóa bộ lọc."
            : page.more || cursor ? "Không có phiếu của đội trên trang này." : "Phiếu sẽ hiển thị khi điều phối viên giao chuyến cho đội."}</Text>
          {!!filter && <Action secondary label="Xóa bộ lọc" onPress={() => search("")} />}
        </View>
      ) : (
        page.items.map(t => (
          <View key={t.id} style={[styles.entry, selected === t.id && styles.expanded]}>
            <SlipSummary t={t} expanded={selected === t.id} onPress={() => void open(t)} />
            {selected === t.id && (
              <TaskDetails key={t.version} t={t} done={message => {
                setNotice(message);
                refresh();
              }} />
            )}
          </View>
        ))
      )}
      <ListNav {...nav} />
    </ScreenContainer>
  );
}

function TaskDetails({ t, done }: { t: Slip; done: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [decline, setDecline] = useState(false);
  const [counts, setCounts] = useState(() =>
    t.lines.map(l => l.team_quantity ?? l.issued_quantity ?? ""),
  );
  const [code, setCode] = useState("");
  const [scan, setScan] = useState(false);
  const [, requestPermission] = useCameraPermissions();
  const lock = useRef(false);
  const pending = useRef<{ key: string; body: string } | null>(null);
  const pickup = t.actions.includes("pickup");
  const [reveal,setReveal]=useState(() => t.can_reveal === "RECEIPT" && AppState.currentState === "active");
  const [secret,setSecret]=useState<Awaited<ReturnType<typeof LogisticsApi.getTransferHandover>>>();
  const clear=useCallback(()=>{setCode("");setSecret(undefined);setReveal(false);setScan(false)},[]);
  useFocusEffect(useCallback(()=>{
    const listener=AppState.addEventListener("change",state=>{if(state!=="active")clear()});
    const blur=AppState.addEventListener("blur",clear);
    return ()=>{listener.remove();blur.remove();clear()};
  },[clear]));
  useFocusEffect(useCallback(()=>{
    if(!reveal||t.can_reveal!=="RECEIPT"||busy)return;
    let live=true;
    const hide=()=>{live=false;clear()};
    let timeout: ReturnType<typeof setTimeout> | undefined;
    LogisticsApi.getTransferHandover(t.id).then(value=>{
      if(!live)return;
      if(AppState.currentState!=="active"||value.stage!=="RECEIPT"||!isHandoverCode(value.handover_code)||!value.qr_path)throw new Error();
      setSecret(value);
      timeout=setTimeout(hide,45000);
    }).catch(()=>{if(live){hide();setError("Không thể hiện mã. Hãy kiểm tra lại trạng thái phiếu.")}});
    const timer=setInterval(()=>{
      if(!live)return;
      LogisticsApi.getTransfer(t.id).then(row=>{
        if(live&&(row.version!==t.version||row.can_reveal!=="RECEIPT"))hide();
      }).catch(()=>{if(live)hide()});
    },5000);
    return ()=>{live=false;clearTimeout(timeout);clearInterval(timer)};
  },[reveal,t.id,t.version,t.can_reveal,busy,clear]));
  const mismatch = t.lines.some(
    (l, i) => pickupQuantity(l.issued_quantity ?? "", l.unit_scale, Boolean(t.supply_gap_id)) !==
      pickupQuantity(counts[i], l.unit_scale, Boolean(t.supply_gap_id)),
  );
  const nav = useCursorNav(t.lines.length);
  async function submit(action: CarrierAction) {
    if (lock.current || !t.actions.includes(action)) return;
    setError("");
    const body: Parameters<typeof LogisticsApi.updateTransfer>[2] = { expected_version: t.version };
    if (action === "pickup") {
      if (!isHandoverCode(code))
        return setError("Hãy nhập mã nhận hàng gồm 6 chữ số từ kho xuất.");
      const checked = pickupLines(t, counts);
      if (!checked.lines) return setError(checked.error);
      body.handover_code = code;
      body.lines = checked.lines;
    }
    if (action === "reject") {
      if (!reason.trim()) return setError("Cần ghi lý do từ chối.");
      if ([...reason.trim()].length > 1000) return setError("Lý do không được vượt quá 1.000 ký tự.");
      body.reason = reason.trim();
    }
    lock.current = true;
    setBusy(true);
    clear();
    let key=generateUUID();
    if(action!=="pickup"){
      const fingerprint=action+JSON.stringify(body);
      if(pending.current?.body!==fingerprint)pending.current={body:fingerprint,key};
      key=pending.current.key;
    }
    try {
      const result = await LogisticsApi.updateTransfer(t.id,action,body,key);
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
      if (isApiErrorCode(e, "VERSION_CONFLICT", "FORBIDDEN", "NOT_FOUND", "STATE_TRANSITION_INVALID")) {
        done(getApiErrorMessage(e, "Phiếu đã thay đổi. Hãy kiểm tra lại trạng thái mới."));
        return;
      }
      setError(
        getApiErrorMessage(
          e,
          "Không cập nhật được phiếu. Hãy làm mới và thử lại.",
        ),
      );
    } finally {
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <View style={styles.fields}>
      {!!t.reason && <Text style={styles.route}>Ghi chú: {t.reason}</Text>}
      {pickup && (
        <>
          <Text style={styles.section}>Nhận hàng tại kho xuất</Text>
          <Text style={styles.meta}>Quét mã QR hoặc nhập 6 chữ số do thủ kho xuất cung cấp.</Text>
          <View style={styles.row}>
            <TextInput
              accessibilityLabel="Mã nhận hàng"
              style={[styles.input, styles.grow]}
              secureTextEntry
              autoComplete="off"
              textContentType="none"
              keyboardType="number-pad"
              maxLength={6}
              editable={!busy}
              placeholder="6 chữ số"
              value={code}
              onChangeText={(v) => {
                setError("");
                setCode(/^\d{0,6}$/.test(v) ? v : "");
              }}
            />
            <Action
              label={scan ? "Dừng quét" : "Quét QR"}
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
                  } else
                    setError("Không có quyền dùng máy ảnh. Hãy nhập 6 chữ số của mã nhận hàng.");
                } catch {
                  setError("Không thể mở máy ảnh. Hãy nhập 6 chữ số của mã nhận hàng.");
                }
              }}
            />
          </View>
          {scan && (
            <CameraView
              style={{ height: 220 }}
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={(r) => {
                setScan(false);
                if (isHandoverCode(r.data) && AppState.currentState==='active') {
                  setCode(r.data);
                  setError("");
                } else {
                  setCode("");
                  setError("Hãy quét mã nhận hàng gồm 6 chữ số.");
                }
              }}
            />
          )}
        </>
      )}
      <Text style={styles.section}>{pickup ? "Kiểm đếm hàng" : "Hàng vận chuyển"}</Text>
      {pickup && <Text style={styles.meta}>Nhập số lượng thực đếm của từng vật phẩm.</Text>}
      {t.lines.slice(nav.offset, nav.offset + LIST_PAGE_SIZE).map((line, i) => (
        <View key={line.item_id} style={[styles.row, styles.goods]}>
          <Text style={[styles.route, styles.grow]}>
            {line.item_name} · {line.issued_quantity} {line.unit_name || line.unit_code}
            {line.received_quantity != null && (
              <Text>{"\n"}Kho nhận: {line.received_quantity} · Hỏng: {line.damaged_quantity ?? "0"} · Thiếu: {line.lost_quantity ?? "0"}</Text>
            )}
          </Text>
          {pickup && (
            <TextInput
              accessibilityLabel={"Số lượng " + line.item_name}
              keyboardType="decimal-pad"
              editable={!busy}
              value={counts[nav.offset + i]}
              onChangeText={(v) =>
                /^\d*(?:[.,]\d*)?$/.test(v) && setCounts(counts.map((n, j) => (j === nav.offset + i ? v : n)))
              }
              style={[styles.input, styles.count]}
            />
          )}
        </View>
      ))}
      <ListNav {...nav} />
      {t.can_reveal === "RECEIPT" && !busy && (
        <View style={styles.qr}>
          <Text style={styles.section}>Mã giao hàng</Text>
          {secret && reveal ? (
            <>
              <Svg width={174} height={174} viewBox="0 0 29 29" accessibilityLabel="Mã QR bàn giao">
                <Rect width="29" height="29" fill="white" />
                <Path d={secret.qr_path} fill="black" />
              </Svg>
              <Text style={styles.title}>{secret.handover_code}</Text>
            </>
          ) : <Text style={styles.meta}>{reveal ? "Đang tải mã…" : "••••••"}</Text>}
          {!reveal && <Action label="Xem lại mã" onPress={() => { setError(""); setReveal(true); }} />}
          <Text style={styles.meta}>Chỉ đưa cho thủ kho nhận. Mã tự ẩn sau 45 giây.</Text>
        </View>
      )}
      {error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}
      {busy ? (
        <ActivityIndicator />
      ) : decline ? (
        <>
          <TextInput
            style={styles.input}
            maxLength={1001}
            value={reason}
            onChangeText={setReason}
            placeholder="Lý do từ chối"
            accessibilityLabel="Lý do từ chối"
          />
          <Action label="Gửi lý do từ chối" onPress={() => submit("reject")} />
          <Action secondary label="Quay lại" onPress={() => setDecline(false)} />
        </>
      ) : (
        <>
          {t.actions.includes("accept") && (
            <Action label="Nhận nhiệm vụ" onPress={() => submit("accept")} />
          )}
          {pickup && (
            <Action
              label={mismatch ? "Báo sai lệch" : "Xác nhận nhận đủ"}
              onPress={() => submit("pickup")}
            />
          )}
          {t.actions.includes("arrive") && (
            <Action label="Đã đến kho nhận" onPress={() => submit("arrive")} />
          )}
          {t.actions.includes("reject") && (
            <Action secondary label="Từ chối" onPress={() => setDecline(true)} />
          )}
        </>
      )}
    </View>
  );
}

const colors = THEME.colors;
const styles = StyleSheet.create({
  grow: { flex: 1, minWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  inline: { flexDirection: "row", alignItems: "center", gap: 9 },
  refresh: { width: 42, height: 42, backgroundColor: colors.primary.bg, borderRadius: 13, alignItems: "center", justifyContent: "center" },
  search: {
    flexDirection: "row", gap: 8, alignItems: "center", backgroundColor: colors.surface.card,
    paddingLeft: 13, paddingRight: 5, marginBottom: 16, borderRadius: 14,
    borderColor: colors.surface.border, borderWidth: 1,
  },
  searchInput: { minHeight: 50, fontSize: 14, color: colors.text.primary },
  find: { minHeight: 40, justifyContent: "center", paddingHorizontal: 12, borderRadius: 10, backgroundColor: colors.primary.bg },
  empty: { padding: 22, alignItems: "center", gap: 12, marginTop: 32 },
  emptyIcon: { backgroundColor: colors.primary.bg, padding: 16, borderRadius: 24 },
  entry: {
    borderWidth: 1, borderColor: colors.surface.border, borderRadius: 18,
    backgroundColor: colors.surface.card, marginBottom: 14, ...THEME.shadows.sm,
  },
  expanded: { borderColor: colors.primary.light },
  summary: { paddingHorizontal: 16, paddingTop: 16, gap: 10 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary.main },
  title: { fontSize: 17, fontWeight: "800", color: colors.text.primary },
  badge: { fontSize: 12, fontWeight: "700", borderRadius: 12, paddingVertical: 5, paddingHorizontal: 10 },
  journey: { gap: 15, marginVertical: 6 },
  connector: { position: "absolute", left: 16, top: 19, bottom: 19, width: 2, backgroundColor: colors.surface.border },
  icon: { width: 34, height: 34, borderRadius: 12, backgroundColor: colors.primary.bg, alignItems: "center", justifyContent: "center" },
  caption: { fontSize: 12, color: colors.text.secondary, marginBottom: 3 },
  location: { fontSize: 15, lineHeight: 21, color: colors.text.primary, fontWeight: "700" },
  footer: { borderTopWidth: 1, borderTopColor: colors.surface.border, paddingVertical: 13, gap: 6 },
  link: { fontSize: 14, color: colors.primary.main, fontWeight: "700" },
  meta: { fontSize: 14, lineHeight: 20, color: colors.text.secondary },
  section: { fontSize: 15, fontWeight: "700", color: colors.text.primary },
  button: { justifyContent: "center", alignItems: "center", minHeight: 48, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.primary.main },
  action: { color: colors.text.inverse, fontSize: 15, fontWeight: "700" },
  secondary: { backgroundColor: colors.surface.card, borderWidth: 1, borderColor: colors.surface.divider },
  secondaryText: { color: colors.text.secondary },
  route: { color: colors.text.primary, fontSize: 15, lineHeight: 21, flexShrink: 1 },
  fields: { gap: 12, padding: 16, borderTopWidth: 1, borderTopColor: colors.surface.border },
  count: { width: "40%", textAlign: "right" },
  goods: { padding: 12, backgroundColor: colors.surface.background, borderRadius: 12 },
  qr: { alignItems: "center", gap: 12, paddingVertical: 10 },
  input: {
    fontSize: 16, color: colors.text.primary, borderWidth: 1, borderColor: colors.surface.divider,
    backgroundColor: colors.surface.card, borderRadius: 12, paddingHorizontal: 12, minWidth: 86, minHeight: 48,
  },
  notice: { color: colors.primary.dark, backgroundColor: colors.primary.bg, lineHeight: 20, padding: 12, borderRadius: 12, marginBottom: 14 },
  error: { color: colors.emergency.dark, backgroundColor: colors.emergency.bg, padding: 12, borderRadius: 12 },
});
