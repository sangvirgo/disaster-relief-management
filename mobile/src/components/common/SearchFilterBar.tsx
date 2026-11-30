import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Search, SlidersHorizontal, X } from 'lucide-react-native';
import { THEME } from '../../constants/theme';

export interface ActiveFilterChip {
  key: string;
  label: string;
  onRemove: () => void;
}

interface SearchFilterBarProps {
  value: string;
  onChangeText: (text: string) => void;
  onSubmit?: () => void;
  onClearText?: () => void;
  placeholder?: string;
  maxLength?: number;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  disabled?: boolean;
  showFilterButton?: boolean;
  activeFilterCount?: number;
  filterLoading?: boolean;
  onPressFilter?: () => void;
  activeChips?: ActiveFilterChip[];
  onClearAllFilters?: () => void;
}

export const SearchFilterBar: React.FC<SearchFilterBarProps> = ({
  value,
  onChangeText,
  onSubmit,
  onClearText,
  placeholder = 'Tìm kiếm...',
  maxLength = 64,
  autoCapitalize = 'none',
  disabled = false,
  showFilterButton = false,
  activeFilterCount = 0,
  filterLoading = false,
  onPressFilter,
  activeChips = [],
  onClearAllFilters,
}) => {
  const hasFilters = activeFilterCount > 0;

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <View style={[styles.inputBox, disabled && styles.inputBoxDisabled]}>
          <Search size={18} color={THEME.colors.text.muted} style={styles.searchIcon} />
          <TextInput
            style={styles.input}
            value={value}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={THEME.colors.text.muted}
            maxLength={maxLength}
            autoCapitalize={autoCapitalize}
            autoCorrect={false}
            editable={!disabled}
            returnKeyType="search"
            onSubmitEditing={onSubmit}
            accessibilityLabel={placeholder}
          />
          {value.length > 0 ? (
            <TouchableOpacity
              onPress={() => {
                onChangeText('');
                onClearText?.();
              }}
              style={styles.clearIconBtn}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel="Xóa từ khóa tìm kiếm"
            >
              <X size={14} color={THEME.colors.text.secondary} />
            </TouchableOpacity>
          ) : null}
        </View>

        {showFilterButton && onPressFilter ? (
          <TouchableOpacity
            style={[styles.filterBtn, hasFilters && styles.filterBtnActive]}
            onPress={onPressFilter}
            disabled={disabled || filterLoading}
            activeOpacity={0.8}
            accessibilityRole="button"
            accessibilityLabel="Mở bộ lọc"
          >
            {filterLoading ? (
              <ActivityIndicator size="small" color={hasFilters ? '#FFFFFF' : THEME.colors.primary.main} />
            ) : (
              <SlidersHorizontal size={18} color={hasFilters ? '#FFFFFF' : THEME.colors.text.primary} />
            )}
            {hasFilters ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{activeFilterCount}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        ) : null}
      </View>

      {activeChips.length > 0 ? (
        <View style={styles.chipsRow}>
          {activeChips.map((chip) => (
            <TouchableOpacity
              key={chip.key}
              style={styles.chip}
              onPress={chip.onRemove}
              activeOpacity={0.75}
              accessibilityRole="button"
              accessibilityLabel={`Bỏ lọc ${chip.label}`}
            >
              <Text style={styles.chipText} numberOfLines={1}>{chip.label}</Text>
              <X size={12} color={THEME.colors.primary.dark} />
            </TouchableOpacity>
          ))}
          {onClearAllFilters && activeChips.length > 1 ? (
            <TouchableOpacity onPress={onClearAllFilters} style={styles.clearAllBtn} accessibilityRole="button">
              <Text style={styles.clearAllText}>Xóa tất cả</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginBottom: 12,
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  inputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surface.card,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 12,
    minHeight: 44,
    paddingHorizontal: 12,
    ...THEME.shadows.sm,
  },
  inputBoxDisabled: {
    opacity: 0.65,
  },
  searchIcon: {
    marginRight: 8,
  },
  input: {
    flex: 1,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
    paddingVertical: 8,
  },
  clearIconBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: THEME.colors.surface.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },
  filterBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: THEME.colors.surface.card,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...THEME.shadows.sm,
  },
  filterBtnActive: {
    backgroundColor: THEME.colors.primary.main,
    borderColor: THEME.colors.primary.main,
  },
  badge: {
    position: 'absolute',
    top: -4,
    right: -4,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: THEME.colors.emergency.main,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: '#FFFFFF',
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 6,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    backgroundColor: THEME.colors.primary.bg,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    maxWidth: '100%',
  },
  chipText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.primary.dark,
    flexShrink: 1,
  },
  clearAllBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
  },
  clearAllText: {
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.text.secondary,
  },
});
