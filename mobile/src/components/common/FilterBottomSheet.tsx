import React, { useState } from 'react';
import {
  LayoutAnimation,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { DateTimePicker } from '@expo/ui/community/datetime-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  SlidersHorizontal,
  X,
} from 'lucide-react-native';
import { THEME } from '../../constants/theme';

export interface FilterOption {
  label: string;
  value: string;
}

export interface FilterSection {
  key: string;
  title: string;
  options: FilterOption[];
}

export type DateRangePreset = '' | 'today' | '7d' | '30d' | 'custom';

export interface DateRangeFilter {
  preset: DateRangePreset;
  /** Local date string YYYY-MM-DD */
  from: string;
  /** Local date string YYYY-MM-DD */
  to: string;
}

export const EMPTY_DATE_RANGE: DateRangeFilter = {
  preset: '',
  from: '',
  to: '',
};

const DATE_PRESET_OPTIONS: { label: string; value: DateRangePreset }[] = [
  { label: 'Tất cả thời gian', value: '' },
  { label: 'Hôm nay', value: 'today' },
  { label: '7 ngày qua', value: '7d' },
  { label: '30 ngày qua', value: '30d' },
  { label: 'Chọn khoảng ngày...', value: 'custom' },
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toYmd(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseYmd(ymd: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return new Date();
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function formatYmdVN(ymd: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return '';
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function hasActiveDateRange(range?: DateRangeFilter | null): boolean {
  if (!range || !range.preset) return false;
  if (range.preset === 'custom') return Boolean(range.from || range.to);
  return true;
}

export function formatDateRangeLabel(range?: DateRangeFilter | null): string | null {
  if (!hasActiveDateRange(range) || !range) return null;
  if (range.preset === 'today') return 'Hôm nay';
  if (range.preset === '7d') return '7 ngày qua';
  if (range.preset === '30d') return '30 ngày qua';
  if (range.from && range.to) return `${formatYmdVN(range.from)} – ${formatYmdVN(range.to)}`;
  if (range.from) return `Từ ${formatYmdVN(range.from)}`;
  if (range.to) return `Đến ${formatYmdVN(range.to)}`;
  return null;
}

export function dateRangeToApiBounds(
  range?: DateRangeFilter | null,
): { from?: string; to?: string } {
  if (!hasActiveDateRange(range) || !range) return {};
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfTomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

  if (range.preset === 'today') {
    return { from: startOfToday.toISOString(), to: startOfTomorrow.toISOString() };
  }
  if (range.preset === '7d') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    return { from: start.toISOString(), to: startOfTomorrow.toISOString() };
  }
  if (range.preset === '30d') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
    return { from: start.toISOString(), to: startOfTomorrow.toISOString() };
  }
  const bounds: { from?: string; to?: string } = {};
  if (range.from) {
    const d = parseYmd(range.from);
    bounds.from = new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
  }
  if (range.to) {
    const d = parseYmd(range.to);
    bounds.to = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).toISOString();
  }
  return bounds;
}

export function matchesDateRange(
  isoDate: string | null | undefined,
  range?: DateRangeFilter | null,
): boolean {
  if (!hasActiveDateRange(range) || !range) return true;
  if (!isoDate) return false;
  const parsed = new Date(isoDate);
  const ts = parsed.getTime();
  if (Number.isNaN(ts)) return false;

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999).getTime();

  if (range.preset === 'today') {
    return ts >= startOfToday && ts <= endOfToday;
  }
  if (range.preset === '7d') {
    const start = startOfToday - 6 * 24 * 60 * 60 * 1000;
    return ts >= start && ts <= endOfToday;
  }
  if (range.preset === '30d') {
    const start = startOfToday - 29 * 24 * 60 * 60 * 1000;
    return ts >= start && ts <= endOfToday;
  }
  if (range.preset === 'custom') {
    if (range.from) {
      const fromDate = parseYmd(range.from);
      const start = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate()).getTime();
      if (ts < start) return false;
    }
    if (range.to) {
      const toDate = parseYmd(range.to);
      const end = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate(), 23, 59, 59, 999).getTime();
      if (ts > end) return false;
    }
    return true;
  }
  return true;
}

interface FilterBottomSheetProps {
  visible: boolean;
  title?: string;
  sections: FilterSection[];
  values: Record<string, string>;
  enableDateFilter?: boolean;
  dateFilterTitle?: string;
  dateRange?: DateRangeFilter;
  onApply: (nextValues: Record<string, string>, nextDateRange: DateRangeFilter) => void;
  onClose: () => void;
}

const DATE_DROPDOWN_KEY = '__date_range__';

const FilterSheetContent: React.FC<Omit<FilterBottomSheetProps, 'visible'>> = ({
  title = 'Bộ lọc',
  sections,
  values,
  enableDateFilter = false,
  dateFilterTitle = 'Khoảng thời gian',
  dateRange = EMPTY_DATE_RANGE,
  onApply,
  onClose,
}) => {
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState<Record<string, string>>(values);
  const [draftDate, setDraftDate] = useState<DateRangeFilter>(dateRange);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [pickingField, setPickingField] = useState<'from' | 'to' | null>(null);

  const selectedCount =
    sections.reduce((count, section) => (draft[section.key] ? count + 1 : count), 0) +
    (enableDateFilter && hasActiveDateRange(draftDate) ? 1 : 0);

  const handleReset = () => {
    void Haptics.selectionAsync();
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    const resetValues: Record<string, string> = {};
    for (const section of sections) {
      resetValues[section.key] = '';
    }
    setDraft(resetValues);
    setDraftDate(EMPTY_DATE_RANGE);
    setOpenKey(null);
    setPickingField(null);
  };

  const handleApply = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const normalizedDate: DateRangeFilter =
      draftDate.preset === 'custom' && !draftDate.from && !draftDate.to
        ? EMPTY_DATE_RANGE
        : draftDate;
    onApply(draft, normalizedDate);
    onClose();
  };

  const currentDatePresetLabel =
    DATE_PRESET_OPTIONS.find((opt) => opt.value === draftDate.preset)?.label || 'Tất cả thời gian';

  return (
    <View style={styles.overlay}>
      <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Đóng bộ lọc" />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
        <View style={styles.handleBar} />

        <View style={styles.header}>
          <View style={styles.headerTitleRow}>
            <View style={styles.headerIconBox}>
              <SlidersHorizontal size={16} color={THEME.colors.primary.main} />
            </View>
            <Text style={styles.title}>{title}</Text>
            {selectedCount > 0 ? (
              <View style={styles.countPill}>
                <Text style={styles.countPillText}>{selectedCount}</Text>
              </View>
            ) : null}
          </View>
          <TouchableOpacity
            onPress={onClose}
            style={styles.closeBtn}
            accessibilityRole="button"
            accessibilityLabel="Đóng"
          >
            <X size={18} color={THEME.colors.text.secondary} />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.body}
          contentContainerStyle={styles.bodyContent}
          showsVerticalScrollIndicator={false}
          nestedScrollEnabled
        >
          {sections.map((section) => {
            const selectedValue = draft[section.key] ?? '';
            const selectedOption = section.options.find((opt) => opt.value === selectedValue);
            const isOpen = openKey === section.key;

            return (
              <View key={section.key} style={styles.fieldGroup}>
                <Text style={styles.fieldLabel}>{section.title}</Text>
                <TouchableOpacity
                  style={[styles.dropdownTrigger, isOpen && styles.dropdownTriggerOpen]}
                  onPress={() => {
                    void Haptics.selectionAsync();
                    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                    setPickingField(null);
                    setOpenKey(isOpen ? null : section.key);
                  }}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={`${section.title}: ${selectedOption?.label || 'Tất cả'}`}
                >
                  <Text
                    style={[
                      styles.dropdownValue,
                      Boolean(selectedValue) && styles.dropdownValueActive,
                    ]}
                    numberOfLines={1}
                  >
                    {selectedOption?.label || 'Tất cả'}
                  </Text>
                  {isOpen ? (
                    <ChevronUp size={18} color={THEME.colors.primary.main} />
                  ) : (
                    <ChevronDown size={18} color={THEME.colors.text.secondary} />
                  )}
                </TouchableOpacity>

                {isOpen ? (
                  <View style={styles.dropdownMenu}>
                    <ScrollView
                      style={styles.dropdownScroll}
                      nestedScrollEnabled
                      showsVerticalScrollIndicator
                    >
                      {section.options.map((option, idx) => {
                        const active = selectedValue === option.value;
                        return (
                          <TouchableOpacity
                            key={`${section.key}-${option.value || 'all'}`}
                            style={[
                              styles.dropdownItem,
                              idx > 0 && styles.dropdownItemBorder,
                              active && styles.dropdownItemActive,
                            ]}
                            onPress={() => {
                              void Haptics.selectionAsync();
                              LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                              setDraft((prev) => ({
                                ...prev,
                                [section.key]: option.value,
                              }));
                              setOpenKey(null);
                            }}
                            activeOpacity={0.75}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                          >
                            <Text
                              style={[
                                styles.dropdownItemText,
                                active && styles.dropdownItemTextActive,
                              ]}
                              numberOfLines={1}
                            >
                              {option.label}
                            </Text>
                            {active ? <Check size={16} color={THEME.colors.primary.main} /> : null}
                          </TouchableOpacity>
                        );
                      })}
                    </ScrollView>
                  </View>
                ) : null}
              </View>
            );
          })}

          {enableDateFilter ? (
            <View style={styles.fieldGroup}>
              <Text style={styles.fieldLabel}>{dateFilterTitle}</Text>
              <TouchableOpacity
                style={[
                  styles.dropdownTrigger,
                  openKey === DATE_DROPDOWN_KEY && styles.dropdownTriggerOpen,
                ]}
                onPress={() => {
                  void Haptics.selectionAsync();
                  LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
                  setPickingField(null);
                  setOpenKey(openKey === DATE_DROPDOWN_KEY ? null : DATE_DROPDOWN_KEY);
                }}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel={`${dateFilterTitle}: ${currentDatePresetLabel}`}
              >
                <View style={styles.dateTriggerLeft}>
                  <CalendarDays
                    size={16}
                    color={hasActiveDateRange(draftDate) ? THEME.colors.primary.main : THEME.colors.text.secondary}
                  />
                  <Text
                    style={[
                      styles.dropdownValue,
                      hasActiveDateRange(draftDate) && styles.dropdownValueActive,
                    ]}
                    numberOfLines={1}
                  >
                    {currentDatePresetLabel}
                  </Text>
                </View>
                {openKey === DATE_DROPDOWN_KEY ? (
                  <ChevronUp size={18} color={THEME.colors.primary.main} />
                ) : (
                  <ChevronDown size={18} color={THEME.colors.text.secondary} />
                )}
              </TouchableOpacity>

              {openKey === DATE_DROPDOWN_KEY ? (
                <View style={styles.dropdownMenu}>
                  {DATE_PRESET_OPTIONS.map((option, idx) => {
                    const active = draftDate.preset === option.value;
                    return (
                      <TouchableOpacity
                        key={`date-${option.value || 'all'}`}
                        style={[
                          styles.dropdownItem,
                          idx > 0 && styles.dropdownItemBorder,
                          active && styles.dropdownItemActive,
                        ]}
                        onPress={() => {
                          if (option.value === 'custom') {
                            setDraftDate((prev) => ({
                              preset: 'custom',
                              from: prev.from || toYmd(new Date()),
                              to: prev.to || toYmd(new Date()),
                            }));
                          } else {
                            setDraftDate({ preset: option.value, from: '', to: '' });
                            setPickingField(null);
                          }
                          setOpenKey(null);
                        }}
                        activeOpacity={0.75}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                      >
                        <Text
                          style={[
                            styles.dropdownItemText,
                            active && styles.dropdownItemTextActive,
                          ]}
                        >
                          {option.label}
                        </Text>
                        {active ? <Check size={16} color={THEME.colors.primary.main} /> : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ) : null}

              {draftDate.preset === 'custom' ? (
                <View style={styles.customDateContainer}>
                  <View style={styles.customDateRow}>
                    <TouchableOpacity
                      style={[
                        styles.dateBox,
                        pickingField === 'from' && styles.dateBoxActive,
                      ]}
                      onPress={() => {
                        setOpenKey(null);
                        setPickingField(pickingField === 'from' ? null : 'from');
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.dateBoxLabel}>Từ ngày</Text>
                      <Text style={styles.dateBoxValue}>
                        {draftDate.from ? formatYmdVN(draftDate.from) : 'Chọn ngày'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[
                        styles.dateBox,
                        pickingField === 'to' && styles.dateBoxActive,
                      ]}
                      onPress={() => {
                        setOpenKey(null);
                        setPickingField(pickingField === 'to' ? null : 'to');
                      }}
                      activeOpacity={0.8}
                    >
                      <Text style={styles.dateBoxLabel}>Đến ngày</Text>
                      <Text style={styles.dateBoxValue}>
                        {draftDate.to ? formatYmdVN(draftDate.to) : 'Chọn ngày'}
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {pickingField ? (
                    <View style={styles.pickerBox}>
                      <DateTimePicker
                        style={{ width: '100%' }}
                        value={parseYmd(
                          pickingField === 'from'
                            ? draftDate.from || toYmd(new Date())
                            : draftDate.to || draftDate.from || toYmd(new Date()),
                        )}
                        mode="date"
                        presentation="inline"
                        display="inline"
                        locale="vi_VN"
                        accentColor={THEME.colors.primary.main}
                        onValueChange={(_event, selectedDate) => {
                          if (!selectedDate) return;
                          const ymd = toYmd(selectedDate);
                          setDraftDate((prev) => {
                            if (pickingField === 'from') {
                              const nextTo = prev.to && prev.to < ymd ? ymd : prev.to;
                              return { preset: 'custom', from: ymd, to: nextTo };
                            }
                            const nextFrom = prev.from && prev.from > ymd ? ymd : prev.from;
                            return { preset: 'custom', from: nextFrom, to: ymd };
                          });
                        }}
                      />
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          <TouchableOpacity
            style={[styles.resetBtn, selectedCount === 0 && styles.resetBtnDisabled]}
            onPress={handleReset}
            disabled={selectedCount === 0}
            activeOpacity={0.8}
            accessibilityRole="button"
          >
            <Text style={[styles.resetBtnText, selectedCount === 0 && styles.resetBtnTextDisabled]}>
              Đặt lại
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.applyBtn}
            onPress={handleApply}
            activeOpacity={0.85}
            accessibilityRole="button"
          >
            <Text style={styles.applyBtnText}>
              {selectedCount > 0 ? `Áp dụng (${selectedCount})` : 'Áp dụng'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
};

export const FilterBottomSheet: React.FC<FilterBottomSheetProps> = ({
  visible,
  onClose,
  ...rest
}) => (
  <Modal
    visible={visible}
    transparent
    animationType="slide"
    onRequestClose={onClose}
    statusBarTranslucent
  >
    {visible ? <FilterSheetContent onClose={onClose} {...rest} /> : null}
  </Modal>
);

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.45)',
  },
  backdrop: {
    flex: 1,
  },
  sheet: {
    backgroundColor: THEME.colors.surface.card,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    paddingTop: 10,
    paddingHorizontal: 18,
    maxHeight: '82%',
    ...THEME.shadows.md,
  },
  handleBar: {
    alignSelf: 'center',
    width: 42,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#CBD5E1',
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  headerIconBox: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: THEME.colors.primary.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: THEME.typography.fontSizes.base + 1,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  countPill: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    backgroundColor: THEME.colors.primary.main,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countPillText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: THEME.colors.surface.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: {
    flexGrow: 0,
  },
  bodyContent: {
    paddingVertical: 16,
    gap: 14,
  },
  fieldGroup: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: THEME.colors.text.secondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  dropdownTrigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 46,
    paddingHorizontal: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    backgroundColor: THEME.colors.surface.background,
    gap: 8,
  },
  dropdownTriggerOpen: {
    borderColor: THEME.colors.primary.main,
    backgroundColor: '#FFFFFF',
  },
  dateTriggerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  dropdownValue: {
    fontSize: 14,
    fontWeight: '600',
    color: THEME.colors.text.primary,
    flex: 1,
  },
  dropdownValueActive: {
    color: THEME.colors.primary.dark,
    fontWeight: '700',
  },
  dropdownMenu: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    ...THEME.shadows.sm,
  },
  dropdownScroll: {
    maxHeight: 220,
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  dropdownItemBorder: {
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  dropdownItemActive: {
    backgroundColor: THEME.colors.primary.bg,
  },
  dropdownItemText: {
    fontSize: 14,
    fontWeight: '500',
    color: THEME.colors.text.primary,
    flex: 1,
  },
  dropdownItemTextActive: {
    color: THEME.colors.primary.dark,
    fontWeight: '700',
  },
  customDateContainer: {
    marginTop: 4,
    gap: 10,
  },
  customDateRow: {
    flexDirection: 'row',
    gap: 10,
  },
  dateBox: {
    flex: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    backgroundColor: THEME.colors.surface.background,
  },
  dateBoxActive: {
    borderColor: THEME.colors.primary.main,
    backgroundColor: THEME.colors.primary.bg,
  },
  dateBoxLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.colors.text.secondary,
    marginBottom: 2,
  },
  dateBoxValue: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  pickerBox: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    backgroundColor: '#FFFFFF',
    overflow: 'hidden',
    padding: 4,
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
  },
  resetBtn: {
    flex: 1,
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    backgroundColor: THEME.colors.surface.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resetBtnDisabled: {
    opacity: 0.5,
  },
  resetBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  resetBtnTextDisabled: {
    color: THEME.colors.text.muted,
  },
  applyBtn: {
    flex: 2,
    minHeight: 46,
    borderRadius: 12,
    backgroundColor: THEME.colors.primary.main,
    alignItems: 'center',
    justifyContent: 'center',
    ...THEME.shadows.sm,
  },
  applyBtnText: {
    fontSize: 14,
    fontWeight: '800',
    color: '#FFFFFF',
  },
});
