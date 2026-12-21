import React, { useCallback, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import Svg, { Path, Rect } from "react-native-svg";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useFocusEffect } from "expo-router";
import { apiClient, getApiErrorMessage } from "../../../api/client";
import {
  ListNav,
  LIST_PAGE_SIZE,
  useCursorNav,
} from "../../../components/common/ListNav";
import { THEME } from "../../../constants/theme";
import { generateUUID } from "../../../utils/secureStore";

type Slip = {
  id: string;
  code: string;
  version: number;
  source_name: string;
  destination_name: string;
  status: string;
  qr_path: string;
  actions: string[];
  lines: {
    item_id: string;
    item_name: string;
    unit_code: string;
    unit_name?: string;
    issued_quantity: string;
    unit_scale: number;
    team_quantity: string | null;
  }[];
};
type Page = { items: Slip[]; more: boolean; cursor?: string };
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

export function TransportTasks() {
  const [page, setPage] = useState<Page>();
  const [stack, setStack] = useState([""]);
  const [revision, reload] = useState(0);
  const [error, setError] = useState("");
  const [selected, select] = useState<string>();
  const cursor = stack[stack.length - 1];
  const nav = useCursorNav(
    (stack.length + (page?.more ? 1 : 0)) * LIST_PAGE_SIZE,
  );
  useFocusEffect(
    useCallback(() => {
      let live = true;
      setError("");
      setPage(undefined);
      apiClient
        .get<Page>("/logistics/transfers", {
          params: { limit: LIST_PAGE_SIZE, cursor: cursor || undefined },
        })
        .then((r) => {
          if (live) setPage(r.data);
        })
        .catch((e) => {
          if (live)
            setError(getApiErrorMessage(e, "Không tải được phiếu vận chuyển."));
        });
      return () => {
        live = false;
      };
    // Reload on explicit refresh and after a confirmed action as well as on focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [cursor, revision]),
  );
  return (
    <View style={styles.box}>
      <View style={styles.row}>
        <Text style={styles.title}>Vận chuyển liên kho</Text>
        <Action label="Làm mới" onPress={() => reload((v) => v + 1)} />
      </View>
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : !page ? (
        <ActivityIndicator />
      ) : page.items.length === 0 ? (
        <Text>Chưa có chuyến vận chuyển.</Text>
      ) : (
        page.items.map((t) => (
          <View key={t.id} style={styles.entry}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: selected === t.id }}
              onPress={() => select(selected === t.id ? undefined : t.id)}
            >
              <Text style={styles.action}>
                {t.code} · {states[t.status] ?? "Xem phiếu"}
              </Text>
              <Text style={styles.route}>
                {t.source_name} → {t.destination_name}
              </Text>
            </Pressable>
            {selected === t.id && (
              <TaskDetails
                key={t.version}
                t={t}
                done={() => reload((v) => v + 1)}
              />
            )}
          </View>
        ))
      )}
      <ListNav
        page={stack.length - 1}
        pageCount={nav.pageCount}
        onPrev={() => setStack(stack.slice(0, -1))}
        onNext={() => {
          if (page?.cursor) setStack([...stack, page.cursor]);
        }}
      />
    </View>
  );
}

function TaskDetails({ t, done }: { t: Slip; done: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [decline, setDecline] = useState(false);
  const [counts, setCounts] = useState(
    t.lines.map((l) => String(Number(l.team_quantity ?? l.issued_quantity))),
  );
  const [code, setCode] = useState("");
  const [scan, setScan] = useState(false);
  const [, requestPermission] = useCameraPermissions();
  const lock = useRef(false);
  const pending = useRef<{ key: string; body: string } | null>(null);
  const pickup = t.actions.includes("pickup");
  const mismatch = t.lines.some(
    (l, i) => Number(l.issued_quantity) !== Number(counts[i].replace(",", ".")),
  );
  const nav = useCursorNav(t.lines.length);
  async function submit(action: string) {
    if (lock.current) return;
    setError("");
    const body: Record<string, unknown> = { expected_version: t.version };
    if (action === "pickup") {
      if (code !== t.code)
        return setError("Hãy quét hoặc nhập đúng mã phiếu tại kho xuất.");
      if (
        counts.some((raw, i) => {
          const v = raw.trim().replace(",", ".");
          return (
            !/^\d+(\.\d+)?$/.test(v) ||
            Number(v) > 9999 ||
            (v.split(".")[1] || "").replace(/0+$/, "").length >
              t.lines[i].unit_scale
          );
        })
      )
        return setError("Kiểm tra số lượng từng vật phẩm và đơn vị.");
      body.code = code;
      body.lines = t.lines.map((l, i) => ({
        item_id: l.item_id,
        quantity: String(Number(counts[i].replace(",", "."))),
      }));
    }
    if (action === "reject") {
      if (!reason.trim()) return setError("Cần ghi lý do từ chối.");
      body.reason = reason.trim();
    }
    lock.current = true;
    setBusy(true);
    const fingerprint = action + JSON.stringify(body);
    if (pending.current?.body !== fingerprint)
      pending.current = { body: fingerprint, key: generateUUID() };
    try {
      await apiClient.post(
        "/logistics/transfers/" + t.id + "/" + action,
        body,
        { headers: { "Idempotency-Key": pending.current.key } },
      );
      done();
    } catch (e) {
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
      {pickup && (
        <>
          <Text>Quét mã tại kho xuất hoặc nhập mã trên phiếu.</Text>
          <View style={styles.row}>
            <TextInput
              accessibilityLabel="Mã phiếu"
              style={styles.input}
              autoCapitalize="characters"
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
                } else setError("Mã không khớp phiếu này.");
              }}
            />
          )}
          <Text>Kiểm đếm hàng và sửa số lượng nếu có chênh lệch.</Text>
        </>
      )}
      {t.lines.slice(nav.offset, nav.offset + LIST_PAGE_SIZE).map((line, i) => (
        <View key={line.item_id} style={styles.row}>
          <Text style={styles.route}>
            {line.item_name} · {Number(line.issued_quantity)} {line.unit_name || line.unit_code}
          </Text>
          {pickup && (
            <TextInput
              accessibilityLabel={"Số lượng " + line.item_name}
              keyboardType="decimal-pad"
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
