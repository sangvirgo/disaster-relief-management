import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Bell, ChevronRight, PhoneCall, ShieldCheck } from 'lucide-react-native';
import { THEME } from '../../../constants/theme';

interface HomeCurvedHeaderProps {
  greetingName: string;
  roleLabel: string;
  isAuthenticated: boolean;
  unreadNoticesCount: number;
  onPressNotices: () => void;
  onPressHotline: () => void;
}

function formatVietnameseToday(): string {
  const now = new Date();
  const weekdays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const day = String(now.getDate()).padStart(2, '0');
  const month = now.getMonth() + 1;
  return `${weekdays[now.getDay()]}, ${day} Th${month}`;
}

export const HomeCurvedHeader: React.FC<HomeCurvedHeaderProps> = ({
  greetingName,
  roleLabel,
  isAuthenticated,
  unreadNoticesCount,
  onPressNotices,
  onPressHotline,
}) => {
  const insets = useSafeAreaInsets();
  const todayLabel = formatVietnameseToday();

  return (
    <View style={styles.wrapper}>
      <View style={[styles.heroBody, { paddingTop: Math.max(insets.top, 14) + 8 }]}>
        {/* Hàng trên: Ngày + Lời chào + Nút thông báo (chỉ hiện khi đã đăng nhập) */}
        <View style={styles.topRow}>
          <View style={styles.greetingColumn}>
            <Text style={styles.dateText}>{todayLabel}</Text>
            <Text style={styles.greetingText} numberOfLines={1}>
              Xin chào, {greetingName}!
            </Text>
          </View>

          {isAuthenticated ? (
            <TouchableOpacity
              style={styles.bellBtn}
              onPress={onPressNotices}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel="Xem thông báo từ Ban Chỉ Huy"
            >
              <Bell size={20} color={THEME.colors.primary.dark} strokeWidth={2.2} />
              {unreadNoticesCount > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>
                    {unreadNoticesCount > 9 ? '9+' : String(unreadNoticesCount)}
                  </Text>
                </View>
              ) : null}
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Thẻ nổi màu trắng: Đường dây nóng cứu nạn quốc gia */}
        <TouchableOpacity
          style={styles.heroCard}
          onPress={onPressHotline}
          activeOpacity={0.9}
          accessibilityRole="button"
          accessibilityLabel="Mở đường dây nóng cứu nạn quốc gia 112, 113, 114, 115"
        >
          <View style={styles.hotlineRingOuter}>
            <View style={styles.hotlineRingInner}>
              <Text style={styles.hotlineNumber}>112</Text>
            </View>
          </View>

          <View style={styles.heroCardInfo}>
            <Text style={styles.heroCardTitle}>Đường dây nóng cứu nạn</Text>
            <View style={styles.heroMetaRow}>
              <View style={styles.heroMetaItem}>
                <PhoneCall size={12} color={THEME.colors.emergency.main} strokeWidth={2.4} />
                <Text style={styles.heroMetaText}>113 · 114 · 115</Text>
              </View>
              <View style={styles.metaSeparatorDot} />
              <View style={styles.heroMetaItem}>
                <ShieldCheck size={12} color={THEME.colors.primary.main} strokeWidth={2.4} />
                <Text style={styles.heroMetaText} numberOfLines={1}>
                  {roleLabel}
                </Text>
              </View>
            </View>
          </View>

          <ChevronRight size={20} color={THEME.colors.text.muted} strokeWidth={2.2} />
        </TouchableOpacity>
      </View>

      {/* Đường cong mềm chuyển tiếp xuống nền trang */}
      <View style={styles.curveContainer} pointerEvents="none">
        <Svg width="100%" height={28} viewBox="0 0 375 28" preserveAspectRatio="none">
          <Path d="M0 0 H375 V3 Q187.5 32 0 3 Z" fill={THEME.colors.primary.dark} />
        </Svg>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    backgroundColor: THEME.colors.surface.background,
  },
  heroBody: {
    backgroundColor: THEME.colors.primary.dark,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  greetingColumn: {
    flex: 1,
    minWidth: 0,
    marginRight: 12,
  },
  dateText: {
    color: 'rgba(239, 246, 255, 0.85)',
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 3,
  },
  greetingText: {
    color: '#FFFFFF',
    fontSize: 23,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  bellBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    ...THEME.shadows.sm,
  },
  badge: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: THEME.colors.emergency.main,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 2,
    borderColor: THEME.colors.primary.dark,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
  },
  heroCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 22,
    paddingVertical: 12,
    paddingHorizontal: 14,
    ...THEME.shadows.md,
  },
  hotlineRingOuter: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: THEME.colors.emergency.bg,
    borderWidth: 2.5,
    borderColor: THEME.colors.emergency.border,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  hotlineRingInner: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  hotlineNumber: {
    color: THEME.colors.emergency.main,
    fontSize: 15,
    fontWeight: '900',
  },
  heroCardInfo: {
    flex: 1,
    minWidth: 0,
    marginRight: 6,
  },
  heroCardTitle: {
    color: THEME.colors.text.primary,
    fontSize: 15.5,
    fontWeight: '800',
    marginBottom: 4,
  },
  heroMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  heroMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  heroMetaText: {
    color: THEME.colors.text.secondary,
    fontSize: 12,
    fontWeight: '600',
  },
  metaSeparatorDot: {
    width: 3.5,
    height: 3.5,
    borderRadius: 2,
    backgroundColor: THEME.colors.text.muted,
  },
  curveContainer: {
    width: '100%',
    height: 28,
    marginTop: -1,
    backgroundColor: THEME.colors.surface.background,
  },
});
