import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react-native';
import { THEME } from '../../../constants/theme';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { CatalogItemOption } from '../../../api/logisticsApi';
import { ReceiptCountLinePayload } from '../../../types/api';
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
  mode: 'count' | 'confirm' | 'held-release';
  initialLines: EditableCountLine[];
  catalogItems: CatalogItemOption[];
  submitting: boolean;
  onSubmit: (lines: ReceiptCountLinePayload[], note?: string) => Promise<void>;
}

const DATE_YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export const ReceiptCountEditor: React.FC<ReceiptCountEditorProps> = ({
  mode,
  initialLines,
  catalogItems,
  submitting,
  onSubmit,
}) => {
  const insets = useSafeAreaInsets();
  const [lines, setLines] = useState<EditableCountLine[]>(initialLines);
  const [note, setNote] = useState('');
  const [pickerVisible, setPickerVisible] = useState(false);
  const [itemSearch, setItemSearch] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const usedItemIds = useMemo(() => new Set(lines.map((l) => l.item_id)), [lines]);

  const availableCatalog = useMemo(() => {
    const q = itemSearch.trim().toLowerCase();
    return catalogItems.filter((item) => {
      if (usedItemIds.has(item.id)) return false;
      if (!q) return true;
      return item.name.toLowerCase().includes(q);
    });
  }, [catalogItems, itemSearch, usedItemIds]);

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
    let heldReleasedTotal = 0;

    for (const line of lines) {
      const countedStr = line.counted_quantity.trim().replace(',', '.') || '0';
      const acceptedStr = line.accepted_quantity.trim().replace(',', '.') || '0';
      const heldStr = line.held_quantity.trim().replace(',', '.') || '0';
      const rejectedStr = line.rejected_quantity.trim().replace(',', '.') || '0';

      const counted = parseNonNegativeDecimal(countedStr);
      const accepted = parseNonNegativeDecimal(acceptedStr);
      const held = parseNonNegativeDecimal(heldStr);
      const rejected = parseNonNegativeDecimal(rejectedStr);

      if (counted === null || accepted === null || held === null || rejected === null) {
        setValidationError(`Số lượng của "${line.item_name}" không hợp lệ. Vui lòng nhập số không âm.`);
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

      const factor = Math.pow(10, maxScale);
      const cUnits = Math.round(counted * factor);
      const sumUnits = Math.round(accepted * factor) + Math.round(held * factor) + Math.round(rejected * factor);
      if (cUnits !== sumUnits) {
        setValidationError(
          `"${line.item_name}": Tiếp nhận + Tạm giữ + Từ chối phải bằng đúng Kiểm đếm (${countedStr}).`,
        );
        return;
      }

      if (mode === 'held-release') {
        const origAcc = parseNonNegativeDecimal(line.original_accepted ?? '0') ?? 0;
        const origHeld = parseNonNegativeDecimal(line.original_held ?? '0') ?? 0;
        const deltaAcc = Math.round((accepted - origAcc) * factor);
        const deltaHeld = Math.round((origHeld - held) * factor);
        if (deltaAcc < 0 || deltaHeld < 0 || deltaAcc !== deltaHeld) {
          setValidationError(
            `"${line.item_name}": Chỉ được chuyển số lượng từ Tạm giữ sang Tiếp nhận, giữ nguyên tổng kiểm đếm và từ chối.`,
          );
          return;
        }
        heldReleasedTotal += deltaAcc;
      }

      const expiry = line.expiry_date.trim();
      if (expiry && !DATE_YMD_REGEX.test(expiry)) {
        setValidationError(`"${line.item_name}": Hạn sử dụng phải theo định dạng YYYY-MM-DD (ví dụ 2027-06-30).`);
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

    if (mode === 'held-release' && heldReleasedTotal <= 0) {
      setValidationError('Vui lòng chuyển ít nhất một phần hàng Tạm giữ sang Tiếp nhận.');
      return;
    }

    setValidationError(null);
    void onSubmit(payloadLines, note.trim() || undefined);
  };

  const title =
    mode === 'confirm'
      ? 'Xác nhận kiểm đếm độc lập (Lần 2)'
      : mode === 'held-release'
        ? 'Cập nhật chuyển hàng tạm giữ sang tiếp nhận'
        : 'Ghi nhận số liệu kiểm đếm';

  const subtitle =
    mode === 'confirm'
      ? 'Nhập lại số lượng thực tế bạn tự kiểm đếm độc lập. Nếu trùng khớp hoàn toàn với lần 1, hệ thống sẽ tự động duyệt và ghi sổ kho.'
      : mode === 'held-release'
        ? 'Chuyển phần hàng tạm giữ đủ điều kiện sang Tiếp nhận. Sau khi gửi, cần một người duyệt khác duyệt và nhập bổ sung.'
        : 'Đảm bảo: Kiểm đếm = Tiếp nhận + Tạm giữ + Từ chối cho từng vật phẩm.';

  const submitLabel =
    mode === 'confirm'
      ? 'Gửi xác nhận độc lập'
      : mode === 'held-release'
        ? 'Gửi kiểm đếm bổ sung'
        : 'Lưu kết quả kiểm đếm';

  return (
    <View style={styles.container}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.sectionSubtitle}>{subtitle}</Text>

      {lines.map((line, index) => {
        const counted = parseNonNegativeDecimal(line.counted_quantity || '0') ?? 0;
        const accepted = parseNonNegativeDecimal(line.accepted_quantity || '0') ?? 0;
        const held = parseNonNegativeDecimal(line.held_quantity || '0') ?? 0;
        const rejected = parseNonNegativeDecimal(line.rejected_quantity || '0') ?? 0;
        const factor = Math.pow(10, line.unit_scale);
        const isBalanced =
          Math.round(counted * factor) ===
          Math.round(accepted * factor) + Math.round(held * factor) + Math.round(rejected * factor);
        const origHeldNum = parseNonNegativeDecimal(line.original_held ?? line.held_quantity) ?? 0;

        return (
          <View key={line.item_id} style={styles.lineCard}>
            <View style={styles.lineHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.itemName}>{line.item_name}</Text>
                <Text style={styles.itemUnit}>
                  Đơn vị: {line.unit_name}
                  {line.declared_quantity !== null && line.declared_quantity !== undefined && mode !== 'confirm'
                    ? ` · Khai báo: ${formatDecimalInput(line.declared_quantity)}`
                    : ''}
                </Text>
              </View>
              {mode === 'count' && (
                <TouchableOpacity
                  onPress={() => handleRemoveItem(index)}
                  style={styles.removeBtn}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Trash2 size={16} color={THEME.colors.emergency.main} />
                </TouchableOpacity>
              )}
            </View>

            {mode === 'held-release' && origHeldNum > 0 && (
              <TouchableOpacity
                style={styles.quickReleaseBtn}
                onPress={() => handleReleaseAllHeld(index)}
                activeOpacity={0.8}
              >
                <CheckCircle2 size={14} color={THEME.colors.success.dark} />
                <Text style={styles.quickReleaseText}>
                  Chuyển hết {formatDecimalInput(origHeldNum)} {line.unit_name} tạm giữ sang tiếp nhận
                </Text>
              </TouchableOpacity>
            )}

            <View style={styles.qtyGrid}>
              <View style={styles.qtyCell}>
                <CompactTextInput
                  label="Kiểm đếm"
                  required
                  keyboardType="decimal-pad"
                  editable={mode !== 'held-release'}
                  value={line.counted_quantity}
                  onChangeText={(text) => updateLine(index, { counted_quantity: text })}
                  placeholder="0"
                />
              </View>
              <View style={styles.qtyCell}>
                <CompactTextInput
                  label="Tiếp nhận"
                  required
                  keyboardType="decimal-pad"
                  value={line.accepted_quantity}
                  onChangeText={(text) => updateLine(index, { accepted_quantity: text })}
                  placeholder="0"
                />
              </View>
              <View style={styles.qtyCell}>
                <CompactTextInput
                  label="Tạm giữ"
                  required
                  keyboardType="decimal-pad"
                  value={line.held_quantity}
                  onChangeText={(text) => updateLine(index, { held_quantity: text })}
                  placeholder="0"
                />
              </View>
              <View style={styles.qtyCell}>
                <CompactTextInput
                  label="Từ chối"
                  required
                  keyboardType="decimal-pad"
                  editable={mode !== 'held-release'}
                  value={line.rejected_quantity}
                  onChangeText={(text) => updateLine(index, { rejected_quantity: text })}
                  placeholder="0"
                />
              </View>
            </View>

            {!isBalanced && (
              <View style={styles.mismatchHint}>
                <AlertTriangle size={13} color={THEME.colors.emergency.main} />
                <Text style={styles.mismatchHintText}>
                  Tiếp nhận + Tạm giữ + Từ chối phải bằng đúng Kiểm đếm.
                </Text>
              </View>
            )}

            {mode !== 'confirm' && (
              <View style={styles.extraFieldsRow}>
                <View style={{ flex: 1 }}>
                  <CompactTextInput
                    label="Tình trạng (tùy chọn)"
                    value={line.condition_note}
                    onChangeText={(text) => updateLine(index, { condition_note: text })}
                    placeholder="Ví dụ: Còn nguyên thùng"
                    maxLength={200}
                  />
                </View>
                <View style={{ width: 132 }}>
                  <CompactTextInput
                    label="Hạn SD (YYYY-MM-DD)"
                    value={line.expiry_date}
                    onChangeText={(text) => updateLine(index, { expiry_date: text })}
                    placeholder="2027-06-30"
                    maxLength={10}
                  />
                </View>
              </View>
            )}
          </View>
        );
      })}

      {mode !== 'held-release' && catalogItems.length > 0 && (
        <TouchableOpacity
          style={styles.addItemBtn}
          onPress={() => setPickerVisible(true)}
          activeOpacity={0.8}
        >
          <Plus size={16} color={THEME.colors.primary.main} />
          <Text style={styles.addItemBtnText}>Thêm vật phẩm từ danh mục</Text>
        </TouchableOpacity>
      )}

      {mode !== 'confirm' && (
        <View style={{ marginTop: 10 }}>
          <CompactTextInput
            label="Ghi chú kiểm đếm (tùy chọn)"
            value={note}
            onChangeText={setNote}
            placeholder="Nhập ghi chú về tình trạng hàng hóa..."
            multiline
            maxLength={500}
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
          <Text style={styles.submitBtnText}>{submitLabel}</Text>
        )}
      </TouchableOpacity>

      <Modal
        visible={pickerVisible}
        transparent
        animationType="slide"
        statusBarTranslucent
        onRequestClose={() => setPickerVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPickerVisible(false)} />
          <View style={[styles.pickerSheet, { paddingBottom: Math.max(insets.bottom, 16) + 12 }]}>
            <View style={styles.pickerHeader}>
              <Text style={styles.pickerTitle}>Chọn vật phẩm kiểm đếm</Text>
              <TouchableOpacity onPress={() => setPickerVisible(false)} style={styles.closeBtn}>
                <X size={20} color={THEME.colors.text.primary} />
              </TouchableOpacity>
            </View>
            <View style={styles.pickerSearchBox}>
              <Search size={16} color={THEME.colors.text.muted} />
              <CompactTextInput
                label="Tìm vật phẩm"
                containerStyle={{ flex: 1 }}
                value={itemSearch}
                onChangeText={setItemSearch}
                placeholder="Nhập tên vật phẩm..."
              />
            </View>
            <ScrollView
              style={styles.pickerList}
              contentContainerStyle={{ paddingBottom: 8 }}
              keyboardShouldPersistTaps="always"
              keyboardDismissMode="none"
            >
              {availableCatalog.length === 0 ? (
                <Text style={styles.emptyCatalogText}>Không còn vật phẩm phù hợp để thêm.</Text>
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
        </View>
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
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  sectionSubtitle: {
    fontSize: 12.5,
    color: THEME.colors.text.secondary,
    marginTop: 4,
    marginBottom: 12,
    lineHeight: 18,
  },
  lineCard: {
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  lineHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  itemName: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  itemUnit: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  removeBtn: {
    padding: 4,
    marginLeft: 8,
  },
  quickReleaseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: THEME.colors.success.bg,
    borderRadius: 8,
    paddingVertical: 7,
    paddingHorizontal: 10,
    marginBottom: 10,
  },
  quickReleaseText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.success.dark,
    flex: 1,
  },
  qtyGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  qtyCell: {
    width: '48%',
  },
  mismatchHint: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 8,
  },
  mismatchHintText: {
    fontSize: 12,
    color: THEME.colors.emergency.main,
    flex: 1,
  },
  extraFieldsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  addItemBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: THEME.colors.primary.main,
    backgroundColor: THEME.colors.primary.bg,
    marginTop: 2,
  },
  addItemBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: THEME.colors.primary.main,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: THEME.colors.emergency.bg,
    borderRadius: 12,
    padding: 10,
    marginTop: 10,
  },
  errorText: {
    fontSize: 12.5,
    color: THEME.colors.emergency.main,
    flex: 1,
  },
  submitBtn: {
    backgroundColor: THEME.colors.primary.main,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    justifyContent: 'center',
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
    maxHeight: '78%',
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
    marginBottom: 8,
  },
  pickerList: {
    flexGrow: 0,
    maxHeight: 360,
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
    marginLeft: 8,
  },
  emptyCatalogText: {
    textAlign: 'center',
    paddingVertical: 20,
    color: THEME.colors.text.secondary,
    fontSize: 13,
  },
});
