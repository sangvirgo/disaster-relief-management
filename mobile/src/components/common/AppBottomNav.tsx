import React, { useEffect, useState } from 'react';
import { AppState, Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { NoticeBadge } from './NoticeBadge';
import { refreshUnreadCount, useUnreadCount } from '../../store/noticeCount';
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
  User,
  X,
} from 'lucide-react-native';
import { THEME } from '../../constants/theme';
import { useAuthStore } from '../../store/authStore';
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
  '/reviewer',
]);

export function shouldShowBottomNav(pathname: string): boolean {
  const normalized = pathname === '' ? '/' : pathname.replace(/\/+$/, '') || '/';
  return BOTTOM_NAV_ROUTES.has(normalized);
}

interface NavTabItem {
  key: string;
  label: string;
  route: '/' | '/tracking' | '/donations' | '/team' | '/missions' | '/notices' | '/reviewer';
  Icon: typeof Home;
}

export const AppBottomNav: React.FC = () => {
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
    isReviewer,
  } = useAuthStore();

  useEffect(() => {
    if (!isAuthenticated || isVolunteerOrLeader() || isReviewer() || !user?.id) {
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
  }, [isAuthenticated, isReviewer, isVolunteerOrLeader, user?.id]);

  const normalizedPath = pathname === '' ? '/' : pathname.replace(/\/+$/, '') || '/';
  const isTeamRole = isAuthenticated && (isVolunteerOrLeader() || teamMemberUserId === user?.id);
  const isReviewerRole = isAuthenticated && !isTeamRole && isReviewer();
  const isRedirectingFromHome =
    normalizedPath === '/' &&
    (isLoading ||
      isTeamRole ||
      isReviewerRole ||
      (isAuthenticated && !isVolunteerOrLeader() && !isReviewer() && Boolean(user?.id) && teamCheckedUserId !== user?.id));
  const visible =
    shouldShowBottomNav(normalizedPath) &&
    !(isAuthenticated && user?.must_change_password) &&
    !isRedirectingFromHome;

  const noticeUserId = visible && (isTeamRole || isReviewerRole) ? user?.id : undefined;
  const unread = useUnreadCount(noticeUserId);
  useEffect(() => {
    if (!noticeUserId) return;
    const refresh = () => {
      if (AppState.currentState === 'active') void refreshUnreadCount(noticeUserId);
    };
    // The notices screen already fetches the total on entry.
    if (normalizedPath !== '/notices') refresh();
    const timer = setInterval(refresh, 30000);
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') void refreshUnreadCount(noticeUserId);
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [noticeUserId, normalizedPath]);

  if (!visible) return null;

  const tabs: NavTabItem[] = isTeamRole
    ? [
        { key: 'team', label: 'Đội cứu hộ', route: '/team', Icon: ShieldAlert },
        { key: 'missions', label: 'Nhiệm vụ', route: '/missions', Icon: ClipboardList },
        { key: 'notices', label: 'Thông báo', route: '/notices', Icon: Bell },
      ]
    : isReviewerRole
      ? [
          { key: 'reviewer', label: 'Duyệt phiếu', route: '/reviewer', Icon: ClipboardCheck },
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

  return (
    <>
      <View style={[styles.outerBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
        <View style={styles.barRow}>
          {tabs.map((tab) => {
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
                accessibilityLabel={tab.key === 'notices' && unread ? `Thông báo, ${unread} chưa đọc` : tab.label}
              >
                <View style={[styles.iconPill, selected && styles.activeIconPill]}>
                  <IconComponent
                    size={20}
                    color={selected ? THEME.colors.primary.main : THEME.colors.text.secondary}
                    strokeWidth={selected ? 2.4 : 2}
                  />
                  {tab.key === 'notices' && <NoticeBadge count={unread} />}
                </View>
                <Text style={[styles.tabLabel, selected && styles.tabLabelActive]} numberOfLines={1}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}

          {/* Tab 4: Tài khoản / Đăng nhập */}
          <TouchableOpacity
            style={styles.tabItem}
            onPress={handleAccountPress}
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityState={{ selected: showAccountModal }}
            accessibilityLabel={isAuthenticated ? 'Tài khoản' : 'Đăng nhập'}
          >
            <View style={[styles.iconPill, showAccountModal && styles.activeIconPill]}>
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
              style={[styles.tabLabel, showAccountModal && styles.tabLabelActive]}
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
              {!isTeamRole && !isReviewerRole && normalizedPath !== '/my-requests' ? (
                <TouchableOpacity
                  style={styles.accountMenuItem}
                  onPress={() => {
                    setShowAccountModal(false);
                    router.push('/my-requests');
                  }}
                  activeOpacity={0.75}
                >
                  <ClipboardList size={18} color={THEME.colors.primary.main} />
                  <Text style={styles.accountMenuLabel}>Yêu cầu cứu trợ của tôi</Text>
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
