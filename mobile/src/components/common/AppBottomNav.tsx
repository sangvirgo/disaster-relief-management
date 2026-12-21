import React, { useEffect, useState } from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTransportAccess } from '../../features/volunteer/TransportAccess';
import { NoticeBadge } from './NoticeBadge';
import { useNoticeRevision, useUnreadCount } from '../../store/noticeCount';
import { useNoticeUpdates } from '../../hooks/useNoticeUpdates';
import { usePathname, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Bell,
  ChevronRight,
  ClipboardCheck,
  ClipboardList,
  HeartHandshake,
  Home,
  KeyRound,
  LogOut,
  Search,
  ShieldAlert,
  ShieldCheck,
  Truck,
  User,
  X,
} from 'lucide-react-native';
import { THEME } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
import { intakeAccess } from '../../features/reviewer/intakeAccess';
import { ResponseApi } from '../../api/responseApi';
import { formatUserDisplayName } from '../../constants/labels';

const BOTTOM_NAV_ROUTES = new Set([
  '/',
  '/tracking',
  '/donations',
  '/my-requests',
  '/notices',
  '/team',
  '/missions',
  '/transfers',
  '/reviewer',
]);

export function shouldShowBottomNav(pathname: string): boolean {
  const normalized = pathname === '' ? '/' : pathname.replace(/\/+$/, '') || '/';
  return BOTTOM_NAV_ROUTES.has(normalized);
}

interface NavTabItem {
  key: string;
  label: string;
  route: '/' | '/tracking' | '/donations' | '/team' | '/missions' | '/transfers' | '/notices' | '/reviewer';
  Icon: typeof Home;
}

export const AppBottomNav: React.FC = () => {
  const transport = useTransportAccess();
  const pathname = usePathname();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [teamMemberUserId, setTeamMemberUserId] = useState<string | null>(null);
  const [teamCheckedUserId, setTeamCheckedUserId] = useState<string | null>(null);

  const {
    user,
    isAuthenticated,
    isLoading,
    logout,
    getUserRoleName,
    isVolunteerOrLeader,
    usesIntakeHome,
    grants,
  } = useAuthStore();

  const noticeUserId = isAuthenticated && !user?.must_change_password ? user?.id : undefined;
  useNoticeUpdates(noticeUserId);
  const noticeRevision = useNoticeRevision(noticeUserId);
  const unread = useUnreadCount(noticeUserId);

  useEffect(() => {
    if (!isAuthenticated || isVolunteerOrLeader() || usesIntakeHome() || !user?.id) {
      return;
    }
    let active = true;
    void ResponseApi.getMyTeams(user.id, 1)
      .then(({ items }) => {
        if (active) setTeamMemberUserId(items.length > 0 ? user.id : null);
      })
      .catch(() => {
        if (active) setTeamMemberUserId(null);
      })
      .finally(() => {
        if (active) setTeamCheckedUserId(user.id);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated, usesIntakeHome, isVolunteerOrLeader, user?.id, noticeRevision]);

  const normalizedPath = pathname === '' ? '/' : pathname.replace(/\/+$/, '') || '/';
  const isTeamRole = isAuthenticated && (isVolunteerOrLeader() || teamMemberUserId === user?.id);
  const isIntakeRole = isAuthenticated && !isTeamRole && usesIntakeHome();
  const isRedirectingFromHome =
    normalizedPath === '/' &&
    (isLoading ||
      isTeamRole ||
      isIntakeRole ||
      (isAuthenticated && !isVolunteerOrLeader() && !usesIntakeHome() && Boolean(user?.id) && teamCheckedUserId !== user?.id));
  const visible =
    shouldShowBottomNav(normalizedPath) &&
    !(isAuthenticated && user?.must_change_password) &&
    !isRedirectingFromHome;

  if (!visible) return null;

  const transportTab: NavTabItem = { key: 'transfers', label: 'Vận chuyển', route: '/transfers', Icon: Truck };
  const intakeTab: NavTabItem = { key: 'reviewer', label: 'Kiểm đếm', route: '/reviewer', Icon: ClipboardCheck };
  const tabs: NavTabItem[] = isTeamRole
    ? [
        { key: 'team', label: 'Đội cứu hộ', route: '/team', Icon: ShieldAlert },
        { key: 'missions', label: 'Nhiệm vụ', route: '/missions', Icon: ClipboardList },
        ...(transport.team ? [transportTab] : []),
        ...(intakeAccess(grants).canCount ? [intakeTab] : []),
        { key: 'notices', label: 'Thông báo', route: '/notices', Icon: Bell },
      ]
    : isIntakeRole
      ? [
          intakeTab,
          { key: 'donations', label: 'Quyên góp', route: '/donations', Icon: HeartHandshake },
          { key: 'notices', label: 'Thông báo', route: '/notices', Icon: Bell },
        ]
      : [
          { key: 'home', label: 'Trang chủ', route: '/', Icon: Home },
          { key: 'tracking', label: 'Tra cứu', route: '/tracking', Icon: Search },
          { key: 'donations', label: 'Quyên góp', route: '/donations', Icon: HeartHandshake },
        ];

  const navigateTab = (target: NavTabItem['route']) => {
    if (normalizedPath === target) return;
    router.replace(target);
  };

  const handleAccountPress = () => {
    if (isAuthenticated && user) {
      setShowAccountModal(true);
    } else {
      router.push('/login');
    }
  };

  const handleLogout = async () => {
    setShowAccountModal(false);
    await logout();
    if (normalizedPath !== '/') router.replace('/');
  };

  const displayName = isAuthenticated && user ? formatUserDisplayName(user) : 'Bạn';
  const roleLabel = isAuthenticated ? getUserRoleName() : 'Khách vãng lai';

  const isCompactBar = tabs.length >= 4;

  return (
    <>
      <View style={[styles.outerBar, isCompactBar && styles.outerBarCompact, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        <View style={styles.barRow}>
          {tabs.map((tab) => {
            const count = tab.key === 'notices' ? unread : tab.key === 'transfers' ? transport.count : 0;
            const selected = normalizedPath === tab.route;
            const IconComponent = tab.Icon;
            return (
              <TouchableOpacity
                key={tab.key}
                style={styles.tabItem}
                onPress={() => navigateTab(tab.route)}
                activeOpacity={0.75}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                accessibilityLabel={count ? `${tab.label}, ${count} chưa xem` : tab.label}
              >
                <View style={[styles.iconPill, isCompactBar && styles.iconPillCompact, selected && styles.activeIconPill]}>
                  <IconComponent
                    size={20}
                    color={selected ? THEME.colors.primary.main : THEME.colors.text.secondary}
                    strokeWidth={selected ? 2.4 : 2}
                  />
                  <NoticeBadge count={count} />
                </View>
                <Text adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.tabLabel, tabs.length > 4 && { fontSize: 10 }, selected && styles.tabLabelActive]} numberOfLines={1}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}

          {/* Tab tài khoản / đăng nhập */}
          <TouchableOpacity
            style={styles.tabItem}
            onPress={handleAccountPress}
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: showAccountModal }}
            accessibilityLabel={isAuthenticated ? 'Tài khoản' : 'Đăng nhập'}
          >
            <View style={[styles.iconPill, isCompactBar && styles.iconPillCompact, showAccountModal && styles.activeIconPill]}>
              <View style={styles.iconWithBadge}>
                <User
                  size={20}
                  color={showAccountModal ? THEME.colors.primary.main : THEME.colors.text.secondary}
                  strokeWidth={showAccountModal ? 2.4 : 2}
                />
                {!isAuthenticated ? <View style={styles.guestDot} /> : null}
              </View>
            </View>
            <Text
              adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.tabLabel, tabs.length > 4 && { fontSize: 10 }, showAccountModal && styles.tabLabelActive]}
              numberOfLines={1}
            >
              {isAuthenticated ? 'Tài khoản' : 'Đăng nhập'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Modal quản lý tài khoản dùng chung */}
      <Modal visible={showAccountModal} transparent={true} animationType="fade" onRequestClose={() => setShowAccountModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeaderBetween}>
              <View style={styles.modalHeaderLeft}>
                <View style={styles.modalHeaderIcon}>
                  <ShieldCheck size={20} color={THEME.colors.primary.main} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.modalTitle} numberOfLines={1}>
                    {displayName}
                  </Text>
                  <Text style={styles.accountRoleText}>{roleLabel}</Text>
                </View>
              </View>
              <TouchableOpacity
                onPress={() => setShowAccountModal(false)}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <X size={20} color={THEME.colors.text.secondary} />
              </TouchableOpacity>
            </View>

            <View style={styles.accountMenuList}>
              {!isTeamRole && !isIntakeRole && normalizedPath !== '/my-requests' ? (
                <TouchableOpacity
                  style={styles.accountMenuItem}
                  onPress={() => {
                    setShowAccountModal(false);
                    router.push('/my-requests');
                  }}
                  activeOpacity={0.75}
                >
                  <ClipboardList size={18} color={THEME.colors.primary.main} />
                  <Text style={styles.accountMenuLabel}>SOS của tôi</Text>
                  <ChevronRight size={17} color={THEME.colors.text.muted} />
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                style={styles.accountMenuItem}
                onPress={() => {
                  setShowAccountModal(false);
                  router.push('/change-password');
                }}
                activeOpacity={0.75}
              >
                <KeyRound size={18} color={THEME.colors.text.secondary} />
                <Text style={styles.accountMenuLabel}>Đổi mật khẩu & Bảo mật</Text>
                <ChevronRight size={17} color={THEME.colors.text.muted} />
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.accountMenuItem, styles.accountMenuLogout]}
                onPress={handleLogout}
                activeOpacity={0.75}
              >
                <LogOut size={18} color={THEME.colors.emergency.main} />
                <Text style={[styles.accountMenuLabel, { color: THEME.colors.emergency.main }]}>
                  Đăng xuất tài khoản
                </Text>
                <ChevronRight size={17} color={THEME.colors.emergency.main} />
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  outerBar: {
    backgroundColor: THEME.colors.surface.card,
    borderTopWidth: 1,
    borderTopColor: THEME.colors.surface.border,
    paddingTop: 8,
    paddingHorizontal: 12,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 8,
  },
  outerBarCompact: {
    paddingHorizontal: 6,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    height: 52,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  iconPill: {
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 999,
  },
  iconPillCompact: {
    paddingHorizontal: 10,
  },
  activeIconPill: {
    backgroundColor: THEME.colors.primary.bg,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
  },
  tabLabelActive: {
    color: THEME.colors.primary.main,
    fontWeight: '800',
  },
  iconWithBadge: {
    position: 'relative',
  },
  guestDot: {
    position: 'absolute',
    top: -1,
    right: -3,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: THEME.colors.warning.main,
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.48)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 24,
    padding: 20,
    width: '100%',
    maxWidth: 420,
    ...THEME.shadows.md,
  },
  modalHeaderBetween: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  modalHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 10,
  },
  modalHeaderIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: THEME.colors.primary.bg,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    flexShrink: 1,
  },
  accountRoleText: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.primary.main,
    marginTop: 2,
  },
  accountMenuList: {
    marginTop: 6,
    gap: 8,
  },
  accountMenuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surface.background,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 14,
    gap: 12,
  },
  accountMenuLogout: {
    backgroundColor: THEME.colors.emergency.bg,
    marginTop: 4,
  },
  accountMenuLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
});
