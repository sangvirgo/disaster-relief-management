import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileText,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react-native';
import { THEME } from '../../../constants/theme';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { CatalogItemOption } from '../../../api/logisticsApi';
import { ReceiptCountLinePayload } from '../../../types/api';
import { useKeyboardHeight } from '../../../hooks/useKeyboardHeight';
import { decimalScale, formatDecimalInput, parseNonNegativeDecimal } from '../reviewerLabels';

export interface EditableCountLine {
  item_id: string;
  item_name: string;
  unit_name: string;
  unit_scale: number;
  declared_quantity?: string | null;
  counted_quantity: string;
  accepted_quantity: string;
  held_quantity: string;
  rejected_quantity: string;
  condition_note: string;
  expiry_date: string;
  /** Original held/accepted quantities used for held-release validation. */
  original_held?: string;
  original_accepted?: string;
}

interface ReceiptCountEditorProps {
  mode: 'count' | 'confirm' | 'recount' | 'held-release';
  initialLines: EditableCountLine[];
  catalogItems: CatalogItemOption[];
  driveItemIds?: Set<string>;
  submitting: boolean;
  onSubmit: (lines: ReceiptCountLinePayload[], note?: string) => Promise<void>;
}

const DATE_YMD_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const QUANTITY_FORMAT_REGEX = /^(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;

function normalizeDecimalString(raw: string): string {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return '';
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return cleaned;
  const [rawWhole, rawFraction = ''] = cleaned.split('.');
  const whole = rawWhole.replace(/^0+(?=\d)/, '');
  const fraction = rawFraction.replace(/0+$/, '');
  return fraction ? `${whole}.${fraction}` : whole;
}

function toScaledBigInt(normalized: string, scale: number): bigint {
  const [whole, fraction = ''] = normalized.split('.');
  const paddedFraction = fraction.padEnd(scale, '0').slice(0, scale);
  return BigInt(whole + paddedFraction);
}

function isValidCalendarYmd(ymd: string): boolean {
  const match = DATE_YMD_REGEX.exec(ymd);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

export const ReceiptCountEditor: React.FC<ReceiptCountEditorProps> = ({
  mode,
  initialLines,
  catalogItems,
  driveItemIds,
  submitting,
  onSubmit,
}) => {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const androidKeyboardOffset = Platform.OS === 'android' ? keyboardHeight : 0;
  const [lines, setLines] = useState<EditableCountLine[]>(initialLines);
  const [expandedExtras, setExpandedExtras] = useState<Record<string, boolean>>({});
  const [expandedAdjustments, setExpandedAdjustments] = useState<Record<string, boolean>>({});
  const [note, setNote] = useState('');
  const [pickerVisible, setPickerVisible] = useState(false);
  const [itemSearch, setItemSearch] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const usedItemIds = useMemo(() => new Set(lines.map((l) => l.item_id)), [lines]);

  const availableCatalog = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    const filtered = catalogItems.filter((item) => {
      if (usedItemIds.has(item.id)) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q);
    });
    if (!driveItemIds || driveItemIds.size === 0) return filtered;
    return [...filtered].sort((a, b) => {
      const aInDrive = driveItemIds.has(a.id) ? 0 : 1;
      const bInDrive = driveItemIds.has(b.id) ? 0 : 1;
      return aInDrive - bInDrive;
    });
  }, [catalogItems, driveItemIds, itemSearch, usedItemIds]);

  const toggleExtras = (itemId: string) => {
    setExpandedExtras((prev) => ({ ...prev, [itemId]: !prev[itemId] }));
  };

  const updateLine = (index: number, patch: Partial<EditableCountLine>) => {
    setValidationError(null);
    setLines((prev) =>
      prev.map((line, i) => {
        if (i !== index) return line;
        const next = { ...line, ...patch };
        if (
          mode !== 'held-release' &&
          patch.counted_quantity !== undefined &&
          (line.held_quantity === '0' || line.held_quantity === '') &&
          (line.rejected_quantity === '0' || line.rejected_quantity === '')
        ) {
          next.accepted_quantity = patch.counted_quantity;
        }
        return next;
      }),
    );
  };

  const handleReleaseAllHeld = (index: number) => {
    setValidationError(null);
    setLines((prev) =>
      prev.map((line, i) => {
        if (i !== index) return line;
        const origAccepted = parseNonNegativeDecimal(line.original_accepted ?? line.accepted_quantity) ?? 0;
        const origHeld = parseNonNegativeDecimal(line.original_held ?? line.held_quantity) ?? 0;
        const totalAccepted = Number((origAccepted + origHeld).toFixed(line.unit_scale));
        return {
          ...line,
          accepted_quantity: formatDecimalInput(totalAccepted),
          held_quantity: '0',
        };
      }),
    );
  };

  const handleAddItem = (item: CatalogItemOption) => {
    setValidationError(null);
    setLines((prev) => [
      ...prev,
      {
        item_id: item.id,
        item_name: item.name,
        unit_name: item.unit?.display_name || 'đơn vị',
        unit_scale: Number(item.unit?.scale ?? 0),
        declared_quantity: null,
        counted_quantity: '0',
        accepted_quantity: '0',
        held_quantity: '0',
        rejected_quantity: '0',
        condition_note: '',
        expiry_date: '',
      },
    ]);
    setPickerVisible(false);
    setItemSearch('');
  };

  const handleRemoveItem = (index: number) => {
    setValidationError(null);
    setLines((prev) => prev.filter((_, i) => i !== index));
  };

  const handleValidateAndSubmit = () => {
    if (lines.length === 0) {
      setValidationError('Vui lòng thêm ít nhất một vật phẩm để ghi nhận kiểm đếm.');
      return;
    }

    const payloadLines: ReceiptCountLinePayload[] = [];
    let heldReleasedTotal = 0n;

    for (const line of lines) {
      const rawCounted = line.counted_quantity.trim();
      const rawAccepted = line.accepted_quantity.trim();
      if ((mode === 'confirm' || mode === 'recount') && (!rawCounted || !rawAccepted)) {
        setValidationError(`Vui lòng nhập đủ số lượng Kiểm đếm và Tiếp nhận cho "${line.item_name}".`);
        return;
      }

      const countedStr = normalizeDecimalString(rawCounted || '0');
      const acceptedStr = normalizeDecimalString(rawAccepted || '0');
      const heldStr = normalizeDecimalString(line.held_quantity.trim() || '0');
      const rejectedStr = normalizeDecimalString(line.rejected_quantity.trim() || '0');

      const quantities = [countedStr, acceptedStr, heldStr, rejectedStr];
      if (quantities.some((val) => !QUANTITY_FORMAT_REGEX.test(val) || val.split('.')[0].length > 15)) {
        setValidationError(`Số lượng của "${line.item_name}" không hợp lệ (số không âm, tối đa 15 chữ số nguyên).`);
        return;
      }

      const maxScale = line.unit_scale;
      if (
        decimalScale(countedStr) > maxScale ||
        decimalScale(acceptedStr) > maxScale ||
        decimalScale(heldStr) > maxScale ||
        decimalScale(rejectedStr) > maxScale
      ) {
        setValidationError(
          `"${line.item_name}" chỉ cho phép tối đa ${maxScale} chữ số thập phân theo đơn vị (${line.unit_name}).`,
        );
        return;
      }

      const cUnits = toScaledBigInt(countedStr, maxScale);
      const aUnits = toScaledBigInt(acceptedStr, maxScale);
      const hUnits = toScaledBigInt(heldStr, maxScale);
      const rUnits = toScaledBigInt(rejectedStr, maxScale);
      if (cUnits !== aUnits + hUnits + rUnits) {
        setValidationError(
          `"${line.item_name}": Tiếp nhận + Tạm giữ + Từ chối phải bằng đúng Kiểm đếm (${countedStr}).`,
        );
        return;
      }

      if (mode === 'count' && line.declared_quantity === null && cUnits === 0n) {
        // Bỏ qua vật phẩm ngoài bản khai có số lượng kiểm đếm bằng 0 để tránh gắn cờ ngoài bản khai giả.
        continue;
      }

      if (mode === 'held-release') {
        const origAccStr = normalizeDecimalString(line.original_accepted ?? '0') || '0';
        const origHeldStr = normalizeDecimalString(line.original_held ?? '0') || '0';
        const origAccUnits = toScaledBigInt(origAccStr, maxScale);
        const origHeldUnits = toScaledBigInt(origHeldStr, maxScale);
        const deltaAcc = aUnits - origAccUnits;
        const deltaHeld = origHeldUnits - hUnits;
        if (deltaAcc < 0n || deltaHeld < 0n || deltaAcc !== deltaHeld) {
          setValidationError(
            `"${line.item_name}": Chỉ được chuyển số lượng từ Tạm giữ sang Tiếp nhận, giữ nguyên tổng kiểm đếm và từ chối.`,
          );
          return;
        }
        heldReleasedTotal += deltaAcc;
      }

      const expiry = line.expiry_date.trim();
      if (expiry && !isValidCalendarYmd(expiry)) {
        setExpandedExtras((prev) => ({ ...prev, [line.item_id]: true }));
        setValidationError(`"${line.item_name}": Hạn sử dụng không hợp lệ (định dạng YYYY-MM-DD, ví dụ 2027-06-30).`);
        return;
      }

      if ((hUnits > 0n || rUnits > 0n) && !line.condition_note.trim()) {
        setExpandedExtras((prev) => ({ ...prev, [line.item_id]: true }));
        setValidationError(`"${line.item_name}": Vui lòng ghi rõ tình trạng hàng bị tạm giữ hoặc từ chối.`);
        return;
      }

      if (aUnits > 0n && expiry && expiry < new Date().toISOString().slice(0, 10)) {
        setExpandedExtras((prev) => ({ ...prev, [line.item_id]: true }));
        setValidationError(`"${line.item_name}": Hàng đã hết hạn không thể được tiếp nhận vào kho.`);
        return;
      }

      payloadLines.push({
        item_id: line.item_id,
        counted_quantity: countedStr,
        accepted_quantity: acceptedStr,
        held_quantity: heldStr,
        rejected_quantity: rejectedStr,
        ...(line.condition_note.trim() ? { condition_note: line.condition_note.trim() } : {}),
        ...(expiry ? { expiry_date: expiry } : {}),
      });
    }

    if (payloadLines.length === 0) {
      setValidationError('Vui lòng nhập số lượng lớn hơn 0 cho ít nhất một vật phẩm.');
      return;
    }

    if (payloadLines.length > 50) {
      setValidationError('Mỗi lần kiểm đếm chỉ hỗ trợ tối đa 50 dòng vật phẩm.');
      return;
    }

    if (mode === 'held-release' && heldReleasedTotal <= 0n) {
      setValidationError('Vui lòng chuyển ít nhất một phần hàng Tạm giữ sang Tiếp nhận.');
      return;
    }

    setValidationError(null);
    Keyboard.dismiss();
    void onSubmit(payloadLines, note.trim() || undefined);
  };

  const title =
    mode === 'recount'
      ? 'Đếm lại theo khiếu nại'
      : mode === 'confirm'
      ? 'Xác nhận kiểm đếm độc lập (Lần 2)'
      : mode === 'held-release'
        ? 'Nhập bổ sung hàng tạm giữ'
        : 'Kiểm đếm và nhập kho';

  const subtitle =
    mode === 'recount'
      ? 'Chỉ cần một người duyệt độc lập (không tham gia kiểm đếm ban đầu) đếm lại một lần. Kết quả đếm lại là chốt cuối cùng và tự động điều chỉnh tồn kho đã ghi sổ.'
      : mode === 'confirm'
      ? 'Nhập lại số lượng thực tế bạn tự đếm. Trùng khớp lần 1 sẽ tự động duyệt và ghi sổ kho.'
      : mode === 'held-release'
        ? 'Chuyển phần hàng tạm giữ đủ điều kiện sang Tiếp nhận để ghi nhận bổ sung vào tồn kho ngay.'
        : 'Kiểm đếm = Tiếp nhận + Tạm giữ + Từ chối.\nKhi xác nhận, số hàng tiếp nhận sẽ được ghi nhận vào tồn kho ngay.';

  const submitLabel =
    mode === 'recount'
      ? 'Gửi kết quả đếm lại'
      : mode === 'confirm'
      ? 'Gửi xác nhận độc lập'
      : mode === 'held-release'
        ? 'Xác nhận nhập kho bổ sung'
        : 'Xác nhận kiểm đếm và nhập kho';

  return (
    <View style={styles.container}>
      {/* Header gọn */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.sectionTitle}>{title}</Text>
          <Text style={styles.sectionSubtitle}>{subtitle}</Text>
        </View>
        <View style={styles.countBadge}>
          <Text style={styles.countBadgeText}>{lines.length} mục</Text>
        </View>
      </View>

      {/* Khung danh sách vật phẩm liền mạch */}
      {lines.length > 0 ? (
        <View style={styles.sheetBox}>
          {lines.map((line, index) => {
            const counted = parseNonNegativeDecimal(line.counted_quantity || '0') ?? 0;
            const accepted = parseNonNegativeDecimal(line.accepted_quantity || '0') ?? 0;
            const held = parseNonNegativeDecimal(line.held_quantity || '0') ?? 0;
            const rejected = parseNonNegativeDecimal(line.rejected_quantity || '0') ?? 0;
            const factor = Math.pow(10, line.unit_scale);
            const isBalanced =
              Math.round(counted * factor) ===
              Math.round(accepted * factor) + Math.round(held * factor) + Math.round(rejected * factor);
            const isExtraOpen = Boolean(expandedExtras[line.item_id]);
            const hasExtraData = Boolean(line.condition_note.trim() || line.expiry_date.trim());
            const isLast = index === lines.length - 1;

            return (
              <View
                key={line.item_id}
                style={[
                  styles.itemRow,
                  index % 2 === 1 && styles.itemRowAlt,
                  !isLast && styles.itemRowDivider,
                ]}
              >
                {/* Tên vật phẩm + đơn vị + trạng thái */}
                <View style={styles.itemHeader}>
                  <View style={styles.itemTitleWrap}>
                    <Text style={styles.itemName} numberOfLines={1}>
                      {line.item_name}
                    </Text>
                    <View style={styles.itemMetaRow}>
                      <Text style={styles.itemUnit}>{line.unit_name}</Text>
                      {line.declared_quantity !== null &&
                        line.declared_quantity !== undefined &&
                        mode !== 'confirm' && (
                          <View style={styles.declaredPill}>
                            <Text style={styles.declaredPillText}>
                              Khai báo: {formatDecimalInput(line.declared_quantity)}
                            </Text>
                          </View>
                        )}
                    </View>
                  </View>

                  <View style={styles.itemHeaderRight}>
                    {isBalanced ? (
                      <View style={styles.okPill}>
                        <CheckCircle2 size={12} color={THEME.colors.success.dark} />
                        <Text style={styles.okPillText}>Khớp</Text>
                      </View>
                    ) : (
                      <View style={styles.warnPill}>
                        <AlertTriangle size={12} color={THEME.colors.emergency.main} />
                        <Text style={styles.warnPillText}>Lệch</Text>
                      </View>
                    )}

                    {mode === 'count' && (
                      <TouchableOpacity
                        onPress={() => handleRemoveItem(index)}
                        style={styles.removeBtn}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Trash2 size={15} color={THEME.colors.text.muted} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>

                {mode === 'held-release' && held > 0 && (
                  <TouchableOpacity
                    style={styles.quickReleaseBtn}
                    onPress={() => handleReleaseAllHeld(index)}
                    activeOpacity={0.8}
                  >
                    <CheckCircle2 size={13} color={THEME.colors.success.dark} />
                    <Text style={styles.quickReleaseText}>
                      Chuyển hết {formatDecimalInput(held)} {line.unit_name} tạm giữ → tiếp nhận
                    </Text>
                  </TouchableOpacity>
                )}

                {/* 2 ô số lượng chính (Kiểm đếm & Tiếp nhận) rộng thoáng */}
                <View style={styles.qtyRow}>
                  <View style={styles.qtyCol}>
                    <Text style={styles.qtyLabel}>Kiểm đếm</Text>
                    <TextInput
                      style={[
                        styles.qtyInput,
                        mode === 'held-release' && styles.qtyInputDisabled,
                      ]}
                      keyboardType="decimal-pad"
                      editable={mode !== 'held-release'}
                      value={line.counted_quantity}
                      onChangeText={(text) => updateLine(index, { counted_quantity: text })}
                      placeholder="0"
                      placeholderTextColor={THEME.colors.text.muted}
                      selectTextOnFocus
                    />
                  </View>

                  <View style={styles.qtyCol}>
                    <Text style={[styles.qtyLabel, { color: THEME.colors.success.dark }]}>Tiếp nhận</Text>
                    <TextInput
                      style={[styles.qtyInput, styles.qtyInputSuccess]}
                      keyboardType="decimal-pad"
                      value={line.accepted_quantity}
                      onChangeText={(text) => updateLine(index, { accepted_quantity: text })}
                      placeholder="0"
                      placeholderTextColor={THEME.colors.text.muted}
                      selectTextOnFocus
                    />
                  </View>
                </View>

                {/* Chỉ hiện Tạm giữ / Từ chối khi có số liệu hoặc người dùng bấm mở */}
                {(Boolean(expandedAdjustments[line.item_id]) || held > 0 || rejected > 0 || mode === 'held-release') ? (
                  <View style={[styles.qtyRow, styles.qtyRowSecondary]}>
                    <View style={styles.qtyCol}>
                      <Text style={[styles.qtyLabel, { color: THEME.colors.warning.dark }]}>Tạm giữ</Text>
                      <TextInput
                        style={[styles.qtyInput, styles.qtyInputWarning]}
                        keyboardType="decimal-pad"
                        value={line.held_quantity}
                        onChangeText={(text) => updateLine(index, { held_quantity: text })}
                        placeholder="0"
                        placeholderTextColor={THEME.colors.text.muted}
                        selectTextOnFocus
                      />
                    </View>

                    <View style={styles.qtyCol}>
                      <Text style={[styles.qtyLabel, { color: THEME.colors.emergency.main }]}>Từ chối</Text>
                      <TextInput
                        style={[
                          styles.qtyInput,
                          styles.qtyInputDanger,
                          mode === 'held-release' && styles.qtyInputDisabled,
                        ]}
                        keyboardType="decimal-pad"
                        editable={mode !== 'held-release'}
                        value={line.rejected_quantity}
                        onChangeText={(text) => updateLine(index, { rejected_quantity: text })}
                        placeholder="0"
                        placeholderTextColor={THEME.colors.text.muted}
                        selectTextOnFocus
                      />
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={styles.adjustToggleBtn}
                    onPress={() =>
                      setExpandedAdjustments((prev) => ({ ...prev, [line.item_id]: true }))
                    }
                    activeOpacity={0.75}
                  >
                    <Plus size={13} color={THEME.colors.warning.dark} />
                    <Text style={styles.adjustToggleText}>Có hàng tạm giữ / từ chối</Text>
                  </TouchableOpacity>
                )}

                {!isBalanced && (
                  <Text style={styles.mismatchInline}>
                    Tổng Tiếp nhận + Tạm giữ + Từ chối chưa bằng Kiểm đếm.
                  </Text>
                )}

                {/* Nút mở rộng Tình trạng / HSD gọn gàng (hiện cả ở chế độ confirm khi có hàng tạm giữ / từ chối) */}
                {(mode !== 'confirm' || held > 0 || rejected > 0) && (() => {
                  const forceOpenExtras = (held > 0 || rejected > 0) && !line.condition_note.trim();
                  return (
                  <View style={styles.extraWrap}>
                    {forceOpenExtras ? (
                      <View style={styles.extraToggle}>
                        <View style={styles.extraToggleLeft}>
                          <FileText size={12} color={THEME.colors.warning.dark} />
                          <Text
                            style={[
                              styles.extraToggleText,
                              { color: THEME.colors.warning.dark, fontWeight: '700' },
                            ]}
                            numberOfLines={1}
                          >
                            Bắt buộc ghi tình trạng hàng tạm giữ / từ chối
                          </Text>
                        </View>
                      </View>
                    ) : (
                      <TouchableOpacity
                        style={styles.extraToggle}
                        onPress={() => toggleExtras(line.item_id)}
                        activeOpacity={0.75}
                      >
                        <View style={styles.extraToggleLeft}>
                          <FileText size={12} color={THEME.colors.text.secondary} />
                          <Text style={styles.extraToggleText} numberOfLines={1}>
                            {hasExtraData
                              ? [
                                  line.condition_note.trim() || null,
                                  line.expiry_date.trim() ? `HSD: ${line.expiry_date.trim()}` : null,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')
                              : 'Thêm tình trạng / hạn sử dụng'}
                          </Text>
                        </View>
                        {isExtraOpen ? (
                          <ChevronUp size={14} color={THEME.colors.text.secondary} />
                        ) : (
                          <ChevronDown size={14} color={THEME.colors.text.secondary} />
                        )}
                      </TouchableOpacity>
                    )}

                    {(isExtraOpen || forceOpenExtras) && (
                      <View style={styles.extraFieldsRow}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.miniFieldLabel}>
                            Tình trạng{(held > 0 || rejected > 0) ? ' *' : ''}
                          </Text>
                          <TextInput
                            style={styles.miniInput}
                            value={line.condition_note}
                            onChangeText={(text) => updateLine(index, { condition_note: text })}
                            placeholder="VD: Nguyên thùng"
                            placeholderTextColor={THEME.colors.text.muted}
                            maxLength={200}
                          />
                        </View>
                        <View style={{ width: 122 }}>
                          <View style={styles.miniLabelRow}>
                            <Calendar size={11} color={THEME.colors.text.secondary} />
                            <Text style={styles.miniFieldLabel}>HSD (YYYY-MM-DD)</Text>
                          </View>
                          <TextInput
                            style={styles.miniInput}
                            value={line.expiry_date}
                            onChangeText={(text) => updateLine(index, { expiry_date: text })}
                            placeholder="2027-06-30"
                            placeholderTextColor={THEME.colors.text.muted}
                            maxLength={10}
                          />
                        </View>
                      </View>
                    )}
                  </View>
                  );
                })()}
              </View>
            );
          })}
        </View>
      ) : (
        <View style={styles.emptySheet}>
          <Text style={styles.emptySheetText}>
            Chưa có vật phẩm nào. Nhấn nút bên dưới để chọn từ danh mục.
          </Text>
        </View>
      )}

      {mode === 'count' && availableCatalog.length > 0 && (
        <TouchableOpacity
          style={styles.addItemBtn}
          onPress={() => setPickerVisible(true)}
          activeOpacity={0.8}
        >
          <Plus size={15} color={THEME.colors.primary.main} />
          <Text style={styles.addItemBtnText}>Thêm vật phẩm từ danh mục</Text>
        </TouchableOpacity>
      )}

      {mode !== 'confirm' && (
        <View style={{ marginTop: 10 }}>
          <CompactTextInput
            label="Ghi chú kiểm đếm (tùy chọn)"
            value={note}
            onChangeText={setNote}
            placeholder="Nhập ghi chú chung về lô hàng..."
            multiline
            maxLength={500}
            style={[styles.textInput, styles.textArea]}
          />
        </View>
      )}

      {validationError && (
        <View style={styles.errorBox}>
          <AlertTriangle size={15} color={THEME.colors.emergency.main} />
          <Text style={styles.errorText}>{validationError}</Text>
        </View>
      )}

      <TouchableOpacity
        style={[styles.submitBtn, submitting && { opacity: 0.65 }]}
        onPress={handleValidateAndSubmit}
        disabled={submitting}
        activeOpacity={0.85}
      >
        {submitting ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <>
            <CheckCircle2 size={17} color="#FFFFFF" />
            <Text style={styles.submitBtnText}>{submitLabel}</Text>
          </>
        )}
      </TouchableOpacity>

      <Modal
        visible={pickerVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setPickerVisible(false)}
      >
        <KeyboardAvoidingView
          style={styles.modalBackdrop}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPickerVisible(false)} />
          <View
            style={[
              styles.pickerSheet,
              {
                paddingBottom: Math.max(insets.bottom, 16) + 12 + androidKeyboardOffset,
              },
            ]}
          >
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>Chọn vật phẩm kiểm đếm</Text>
              <TouchableOpacity onPress={() => setPickerVisible(false)} style={styles.closeBtn}>
                <X size={20} color={THEME.colors.text.primary} />
              </TouchableOpacity>
            </View>
            <View style={styles.pickerSearchBox}>
              <Search size={17} color={THEME.colors.text.muted} />
              <TextInput
                style={styles.pickerSearchInput}
                value={itemSearch}
                onChangeText={setItemSearch}
                placeholder="Nhập tên vật phẩm..."
                placeholderTextColor={THEME.colors.text.muted}
                returnKeyType="search"
                accessibilityLabel="Tìm vật phẩm"
              />
              {itemSearch.length > 0 ? (
                <TouchableOpacity
                  onPress={() => setItemSearch('')}
                  style={styles.pickerSearchClear}
                  accessibilityRole="button"
                  accessibilityLabel="Xóa từ khóa tìm kiếm"
                >
                  <X size={15} color={THEME.colors.text.muted} />
                </TouchableOpacity>
              ) : null}
            </View>
            <ScrollView
              style={styles.pickerList}
              contentContainerStyle={styles.pickerListContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator
            >
              {availableCatalog.length === 0 ? (
                <View style={styles.emptyCatalogWrap}>
                  <Text style={styles.emptyCatalogText}>Không còn vật phẩm phù hợp để thêm.</Text>
                </View>
              ) : (
                availableCatalog.map((item) => (
                  <TouchableOpacity
                    key={item.id}
                    style={styles.catalogRow}
                    onPress={() => handleAddItem(item)}
                    activeOpacity={0.75}
                  >
                    <Text style={styles.catalogName}>{item.name}</Text>
                    <Text style={styles.catalogUnit}>{item.unit?.display_name || 'đơn vị'}</Text>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    marginBottom: 14,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  sectionSubtitle: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    marginTop: 3,
    lineHeight: 17,
  },
  countBadge: {
    backgroundColor: THEME.colors.primary.bg,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 3,
  },
  countBadgeText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  sheetBox: {
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
  },
  itemRow: {
    paddingHorizontal: 11,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
  },
  itemRowAlt: {
    backgroundColor: '#FAFCFF',
  },
  itemRowDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  itemHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 8,
  },
  itemTitleWrap: {
    flex: 1,
  },
  itemName: {
    fontSize: 13.5,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  itemMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  itemUnit: {
    fontSize: 11.5,
    color: THEME.colors.text.secondary,
  },
  declaredPill: {
    backgroundColor: THEME.colors.primary.bg,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 1,
  },
  declaredPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  itemHeaderRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  okPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: THEME.colors.success.bg,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  okPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: THEME.colors.success.dark,
  },
  warnPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: THEME.colors.emergency.bg,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  warnPillText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: THEME.colors.emergency.main,
  },
  removeBtn: {
    padding: 3,
  },
  quickReleaseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: THEME.colors.success.bg,
    borderRadius: 8,
    paddingVertical: 6,
    paddingHorizontal: 9,
    marginBottom: 8,
  },
  quickReleaseText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: THEME.colors.success.dark,
    flex: 1,
  },
  qtyRow: {
    flexDirection: 'row',
    gap: 10,
  },
  qtyRowSecondary: {
    marginTop: 8,
  },
  adjustToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 5,
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: THEME.colors.warning.bg,
    borderWidth: 1,
    borderColor: THEME.colors.warning.border,
  },
  adjustToggleText: {
    fontSize: 11.5,
    fontWeight: '700',
    color: THEME.colors.warning.dark,
  },
  qtyCol: {
    flex: 1,
  },
  qtyLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: THEME.colors.text.secondary,
    marginBottom: 3,
    textAlign: 'center',
  },
  qtyInput: {
    height: 36,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 9,
    backgroundColor: '#FFFFFF',
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    paddingHorizontal: 4,
    paddingVertical: 0,
  },
  qtyInputSuccess: {
    borderColor: THEME.colors.success.border,
    backgroundColor: '#F6FEF9',
    color: THEME.colors.success.dark,
  },
  qtyInputWarning: {
    borderColor: THEME.colors.warning.border,
    backgroundColor: '#FFFDF5',
    color: THEME.colors.warning.dark,
  },
  qtyInputDanger: {
    borderColor: THEME.colors.emergency.border,
    backgroundColor: '#FFF8F8',
    color: THEME.colors.emergency.main,
  },
  qtyInputDisabled: {
    backgroundColor: '#F1F5F9',
    color: THEME.colors.text.secondary,
  },
  mismatchInline: {
    fontSize: 11.5,
    color: THEME.colors.emergency.main,
    marginTop: 6,
    fontWeight: '600',
  },
  extraWrap: {
    marginTop: 7,
  },
  extraToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  extraToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
    paddingRight: 8,
  },
  extraToggleText: {
    fontSize: 11.5,
    color: THEME.colors.text.secondary,
    flex: 1,
  },
  extraFieldsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 6,
  },
  miniLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  miniFieldLabel: {
    fontSize: 10.5,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
    marginBottom: 3,
  },
  miniInput: {
    height: 34,
    borderWidth: 1,
    borderColor: '#CBD5E1',
    borderRadius: 8,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 9,
    paddingVertical: 0,
    fontSize: 12.5,
    color: THEME.colors.text.primary,
  },
  emptySheet: {
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
  },
  emptySheetText: {
    fontSize: 13,
    color: THEME.colors.text.secondary,
    textAlign: 'center',
  },
  addItemBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: THEME.colors.primary.main,
    backgroundColor: THEME.colors.primary.bg,
    marginTop: 10,
  },
  addItemBtnText: {
    fontSize: 13,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.colors.emergency.bg,
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  errorText: {
    fontSize: 12.5,
    color: THEME.colors.emergency.main,
    flex: 1,
  },
  submitBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: THEME.colors.primary.main,
    borderRadius: 12,
    paddingVertical: 13,
    marginTop: 12,
  },
  submitBtnText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '700',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
    justifyContent: 'flex-end',
  },
  pickerSheet: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 14,
    height: '72%',
    maxHeight: '86%',
  },
  pickerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  pickerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  closeBtn: {
    padding: 4,
  },
  pickerSearchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    minHeight: 46,
    marginBottom: 8,
  },
  pickerSearchInput: {
    flex: 1,
    paddingVertical: 10,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
  },
  pickerSearchClear: {
    padding: 4,
  },
  pickerList: {
    flex: 1,
  },
  pickerListContent: {
    paddingBottom: 12,
    paddingRight: 16,
    flexGrow: 1,
  },
  catalogRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
  },
  catalogName: {
    fontSize: 14,
    fontWeight: '600',
    color: THEME.colors.text.primary,
    flex: 1,
  },
  catalogUnit: {
    fontSize: 12.5,
    color: THEME.colors.text.secondary,
    marginLeft: 12,
  },
  emptyCatalogWrap: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 32,
  },
  emptyCatalogText: {
    textAlign: 'center',
    color: THEME.colors.text.secondary,
    fontSize: 13,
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
    minHeight: 76,
    textAlignVertical: 'top',
  },
});
