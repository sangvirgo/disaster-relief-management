import React, { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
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
import { pickupLines, pickupQuantity, transferFeedback } from "../utils/transport";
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
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        { opacity: disabled || pressed ? 0.55 : 1 },
      ]}
    >
      <Text style={styles.action}>{label}</Text>
    </Pressable>
  );
}

export function TransportTasks({ teamId, refreshTeam }: {
  teamId: string;
  refreshTeam: (id: string) => Promise<unknown>;
}) {
  const [page, setPage] = useState<CollectionPage<Slip>>();
  const [stack, setStack] = useState<string[]>([]);
  const [revision, reload] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selected, select] = useState<string>();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [pendingCount, setPendingCount] = useState<number>();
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

  const readCount = useRef(0);
  const refreshCount = useCallback(async () => {
    const generation = ++readCount.current;
    try {
      const count = await LogisticsApi.getPendingTransferCount();
      if (generation === readCount.current) setPendingCount(count);
    } catch {
      if (generation === readCount.current) setPendingCount(undefined);
    }
  }, []);
  useFocusEffect(useCallback(() => {
    void refreshCount();
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void refreshCount();
    }, 15000);
    const subscription = AppState.addEventListener("change", state => {
      if (state === "active") void refreshCount();
    });
    return () => { clearInterval(timer); subscription.remove(); readCount.current++; };
  }, [refreshCount]));

  function refresh() {
    reload(v => v + 1);
    void refreshCount();
    void refreshTeam(teamId).catch(() => undefined);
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
    setFilter(value.trim().toUpperCase());
    setQuery(value);
    select(undefined);
    setStack([]);
    setNotice("");
    reload(v => v + 1);
  }

  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <Text style={styles.title}>Vận chuyển liên kho</Text>
        <Action label="Làm mới" onPress={refresh} />
      </View>
      {!!pendingCount && <Text accessibilityLiveRegion="polite">
        Tài khoản có {pendingCount} phiếu vận chuyển chưa xem.
      </Text>}
      <View style={styles.row}>
        <TextInput style={[styles.input, { flex: 1 }]} placeholder="Nhập đủ mã phiếu"
          accessibilityLabel="Tìm theo mã phiếu" value={query} maxLength={30}
          autoCapitalize="characters" onChangeText={setQuery} onSubmitEditing={() => search(query)} />
        <Action label="Tìm" onPress={() => search(query)} />
        {!!filter && <Action label="Xóa lọc" onPress={() => search("")} />}
      </View>
      {!!notice && <Text accessibilityLiveRegion="polite" style={styles.route}>{notice}</Text>}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>{error}</Text>
      ) : !page ? (
        <ActivityIndicator />
      ) : page.items.length === 0 ? (
        <Text>{filter ? "Không tìm thấy phiếu của đội với mã này."
          : page.more || cursor ? "Không có phiếu của đội trên trang này." : "Chưa có chuyến vận chuyển."}</Text>
      ) : (
        page.items.map(t => (
          <View key={t.id} style={styles.entry}>
            <Pressable accessibilityRole="button" accessibilityState={{ expanded: selected === t.id }}
              onPress={() => void open(t)}>
              <Text style={styles.action}>
                {t.unread ? "Chưa xem · " : ""}{t.code} · {states[t.status] ?? "Xem phiếu"}
              </Text>
              <Text style={styles.route}>{t.source_name} → {t.destination_name}</Text>
              {t.split_count > 1 && (
                <Text style={styles.route}>Nhóm {t.group_code} · {t.split_count} phiếu</Text>
              )}
            </Pressable>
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
    </View>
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
      if (code !== t.code)
        return setError("Hãy quét hoặc nhập đúng mã phiếu tại kho xuất.");
      const checked = pickupLines(t, counts);
      if (!checked.lines) return setError(checked.error);
      body.code = code;
      body.lines = checked.lines;
    }
    if (action === "reject") {
      if (!reason.trim()) return setError("Cần ghi lý do từ chối.");
      if ([...reason.trim()].length > 1000) return setError("Lý do không được vượt quá 1.000 ký tự.");
      body.reason = reason.trim();
    }
    lock.current = true;
    setBusy(true);
    const fingerprint = action + JSON.stringify(body);
    if (pending.current?.body !== fingerprint)
      pending.current = { body: fingerprint, key: generateUUID() };
    try {
      const result = await LogisticsApi.updateTransfer(t.id, action, body, pending.current.key);
      done(transferFeedback(result));
    } catch (e) {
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
          <Text>Quét mã tại kho xuất hoặc nhập mã phiếu {t.code}.</Text>
          <View style={styles.row}>
            <TextInput
              accessibilityLabel="Mã phiếu"
              style={styles.input}
              autoCapitalize="characters"
              maxLength={30}
              editable={!busy}
              placeholder="Mã phiếu"
              value={code}
              onChangeText={(v) => setCode(v.trim().toUpperCase())}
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
                    setError("Không có quyền dùng máy ảnh. Hãy nhập mã phiếu.");
                } catch {
                  setError("Không thể mở máy ảnh. Hãy nhập mã phiếu.");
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
                if (r.data === t.code) {
                  setCode(r.data);
                  setError("");
                } else {
                  setCode("");
                  setError("Mã không khớp phiếu này.");
                }
              }}
            />
          )}
          <Text>Kiểm đếm hàng và sửa số lượng nếu có chênh lệch.</Text>
        </>
      )}
      {t.lines.slice(nav.offset, nav.offset + LIST_PAGE_SIZE).map((line, i) => (
        <View key={line.item_id} style={styles.row}>
          <Text style={styles.route}>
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
                setCounts(counts.map((n, j) => (j === nav.offset + i ? v : n)))
              }
              style={styles.input}
            />
          )}
        </View>
      ))}
      <ListNav {...nav} />
      {["IN_TRANSIT", "ARRIVED"].includes(t.status) && t.qr_path && (
        <Svg
          width={174}
          height={174}
          viewBox="0 0 29 29"
          accessibilityLabel={"Mã QR " + t.code}
        >
          <Rect width="29" height="29" fill="white" />
          <Path d={t.qr_path} fill="black" />
        </Svg>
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
          <Action label="Quay lại" onPress={() => setDecline(false)} />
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
            <Action label="Từ chối" onPress={() => setDecline(true)} />
          )}
        </>
      )}
    </View>
  );
}

const colors = THEME.colors;
const styles = StyleSheet.create({
  box: {
    padding: 16,
    marginBottom: 16,
    backgroundColor: colors.surface.card,
    borderRadius: 12,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    justifyContent: "space-between",
    gap: 8,
  },
  title: { fontSize: 18, fontWeight: "700", color: colors.text.primary },
  button: { justifyContent: "center", minHeight: 46, paddingHorizontal: 10 },
  action: { color: colors.primary.dark, fontSize: 16, fontWeight: "600" },
  entry: {
    paddingVertical: 12,
    borderTopColor: colors.surface.border,
    borderTopWidth: 1,
  },
  route: {
    color: colors.text.primary,
    fontSize: 16,
    paddingVertical: 6,
    flexShrink: 1,
  },
  fields: { gap: 8 },
  input: {
    fontSize: 16,
    color: colors.text.primary,
    borderWidth: 1,
    borderColor: colors.surface.divider,
    borderRadius: 8,
    paddingHorizontal: 12,
    minWidth: 96,
    minHeight: 46,
  },
  error: { color: colors.emergency.dark },
});
