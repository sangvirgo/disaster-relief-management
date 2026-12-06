import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { MapPin, Users } from 'lucide-react-native';
import { THEME } from '../../../constants/theme';

export type SosRequestMode = 'self' | 'proxy';

interface SosModeTabsProps {
  activeMode: SosRequestMode;
  onChange: (mode: SosRequestMode) => void;
}

export const SosModeTabs: React.FC<SosModeTabsProps> = ({ activeMode, onChange }) => {
  const handleSelect = (mode: SosRequestMode) => {
    if (mode === activeMode) return;
    void Haptics.selectionAsync();
    onChange(mode);
  };

  return (
    <View style={styles.tabContainer}>
      <TouchableOpacity
        style={[styles.tabButton, activeMode === 'self' && styles.tabButtonActive]}
        onPress={() => handleSelect('self')}
        activeOpacity={0.85}
        accessibilityRole="tab"
        accessibilityState={{ selected: activeMode === 'self' }}
      >
        <MapPin
          size={15}
          color={activeMode === 'self' ? THEME.colors.primary.main : THEME.colors.text.secondary}
          strokeWidth={2.2}
        />
        <Text style={[styles.tabText, activeMode === 'self' && styles.tabTextActive]}>
          Cứu nạn bản thân
        </Text>
      </TouchableOpacity>

      <TouchableOpacity
        style={[styles.tabButton, activeMode === 'proxy' && styles.tabButtonActive]}
        onPress={() => handleSelect('proxy')}
        activeOpacity={0.85}
        accessibilityRole="tab"
        accessibilityState={{ selected: activeMode === 'proxy' }}
      >
        <Users
          size={15}
          color={activeMode === 'proxy' ? THEME.colors.primary.main : THEME.colors.text.secondary}
          strokeWidth={2.2}
        />
        <Text style={[styles.tabText, activeMode === 'proxy' && styles.tabTextActive]}>
          Báo hộ người thân
        </Text>
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  tabContainer: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.surface.border,
    padding: 4,
    borderRadius: 12,
    marginBottom: 14,
  },
  tabButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 9,
  },
  tabButtonActive: {
    backgroundColor: THEME.colors.surface.card,
    ...THEME.shadows.sm,
  },
  tabText: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
  },
  tabTextActive: {
    color: THEME.colors.primary.main,
    fontWeight: '800',
  },
});
