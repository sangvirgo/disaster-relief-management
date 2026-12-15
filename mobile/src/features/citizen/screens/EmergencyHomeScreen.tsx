import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Alert } from '../../../components/common/AppAlert';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useRouter } from 'expo-router';
import {
  ChevronRight,
  ClipboardList,
  CloudRain,
  KeyRound,
  PhoneCall,
  Search,
  ShieldAlert,
} from 'lucide-react-native';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import { FormFieldError } from '../../../components/common/FormFieldError';
import { SOSButton } from '../../../components/common/SOSButton';
import { THEME } from '../../../constants/theme';
import {
  getTrackingCodeError,
  isValidTrackingCode,
  TRACKING_CODE_MAX_LENGTH,
} from '../../../utils/formValidation';
import { queueTrackingCodeForNavigation } from '../../../navigation/trackingCodeHandoff';
import { resetToRoute } from '../../../navigation/back';
import { useAuthStore } from '../../../store/authStore';
import { ResponseApi } from '../../../api/responseApi';
import { WeatherLocationForecast } from '../../../types/api';
import { formatUserDisplayName } from '../../../constants/labels';
import { HomeCurvedHeader } from '../components/HomeCurvedHeader';

const HOTLINES = [
  { number: '112', label: 'Tìm kiếm cứu nạn & thiên tai', desc: 'Tổng đài ứng cứu sự cố, bão lũ quốc gia' },
  { number: '113', label: 'Công an khẩn cấp', desc: 'An ninh trật tự, hỗ trợ khẩn cấp tại chỗ' },
  { number: '114', label: 'Cứu hỏa & cứu nạn cứu hộ', desc: 'Cháy nổ, mắc kẹt, sập công trình' },
  { number: '115', label: 'Cấp cứu y tế', desc: 'Chấn thương, cấp cứu ngoại viện' },
];

export const EmergencyHomeScreen: React.FC = () => {
  const router = useRouter();

  const [trackingCode, setTrackingCode] = useState('');
  const [trackingCodeError, setTrackingCodeError] = useState<string | undefined>();
  const [unreadNoticesCount, setUnreadNoticesCount] = useState(0);
  const [weatherLocations, setWeatherLocations] = useState<WeatherLocationForecast[]>([]);
  const [showHotlineModal, setShowHotlineModal] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [teamMembershipUserId, setTeamMembershipUserId] = useState<string | null>(null);
  const [teamCheckedUserId, setTeamCheckedUserId] = useState<string | null>(null);

  const {
    user,
    isAuthenticated,
    isLoading: authLoading,
    logout,
    getUserRoleName,
    isCitizen,
    isVolunteerOrLeader,
    isReviewer,
  } = useAuthStore();

  const loadHomeData = useCallback(async () => {
    const tasks: Promise<void>[] = [
      ResponseApi.getWeatherAlerts(true)
        .then((snapshot) => {
          setWeatherLocations((snapshot?.locations ?? []).filter((loc) => loc.alerts.length > 0));
        })
        .catch(() => {
          // Bỏ qua khi chưa tải được cảnh báo thời tiết.
        }),
    ];

    if (
      isAuthenticated &&
      !user?.must_change_password &&
      (isCitizen() || isVolunteerOrLeader() || isReviewer() || teamMembershipUserId === user?.id)
    ) {
      tasks.push(
        ResponseApi.getNotices(undefined, 1)
          .then((res) => {
            if (typeof res?.unread_count === 'number') {
              setUnreadNoticesCount(res.unread_count);
            } else if (res?.items) {
              setUnreadNoticesCount(res.items.filter((n) => !n.read_at).length);
            }
          })
          .catch(() => {
            // Bỏ qua khi chưa tải được thông báo.
          }),
      );
    } else {
      setUnreadNoticesCount(0);
    }

    await Promise.all(tasks);
  }, [
    isAuthenticated,
    isCitizen,
    isReviewer,
    isVolunteerOrLeader,
    teamMembershipUserId,
    user?.id,
    user?.must_change_password,
  ]);

  useFocusEffect(
    useCallback(() => {
      void loadHomeData();
    }, [loadHomeData]),
  );

  const onRefreshHome = async () => {
    setRefreshing(true);
    try {
      await loadHomeData();
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    if (!isAuthenticated || isVolunteerOrLeader() || isReviewer() || !user?.id) return;
    let isCurrentUser = true;
    void ResponseApi.getMyTeams(user.id, 1)
      .then(({ items }) => {
        if (isCurrentUser) setTeamMembershipUserId(items.length > 0 ? user.id : null);
      })
      .catch(() => {
        if (isCurrentUser) setTeamMembershipUserId(null);
      })
      .finally(() => {
        if (isCurrentUser) setTeamCheckedUserId(user.id);
      });
    return () => {
      isCurrentUser = false;
    };
  }, [isAuthenticated, isReviewer, isVolunteerOrLeader, user?.id]);

  const isTeamOrReviewerRole =
    isAuthenticated &&
    Boolean(user) &&
    (isVolunteerOrLeader() || isReviewer() || teamMembershipUserId === user?.id);

  const isCheckingRoleRedirect =
    authLoading ||
    (isAuthenticated &&
      Boolean(user?.id) &&
      !user?.must_change_password &&
      !isVolunteerOrLeader() &&
      !isReviewer() &&
      teamCheckedUserId !== user?.id);

  useEffect(() => {
    if (authLoading || !isAuthenticated || !user) return;
    if (user.must_change_password) {
      resetToRoute(router, '/change-password');
      return;
    }
    if (isVolunteerOrLeader() || teamMembershipUserId === user.id) {
      resetToRoute(router, '/team');
      return;
    }
    if (isReviewer()) {
      resetToRoute(router, '/reviewer');
    }
  }, [authLoading, isAuthenticated, isReviewer, isVolunteerOrLeader, router, teamMembershipUserId, user]);

  const handleTrackSubmit = () => {
    const code = trackingCode.trim().toUpperCase();
    if (!code) {
      setTrackingCodeError('Vui lòng nhập mã tra cứu cứu trợ.');
      return;
    }
    if (!isValidTrackingCode(code)) {
      setTrackingCodeError('Mã tra cứu phải gồm từ 10 đến 16 ký tự hợp lệ.');
      return;
    }
    setTrackingCodeError(undefined);
    queueTrackingCodeForNavigation(code);
    router.push('/tracking');
  };

  const handleLogout = () => {
    Alert.alert(
      'Xác nhận đăng xuất',
      'Bạn có chắc chắn muốn đăng xuất khỏi tài khoản trên thiết bị này?',
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Đăng xuất',
          style: 'destructive',
          onPress: async () => {
            await logout();
            Alert.alert('Đã đăng xuất', 'Bạn đã đăng xuất tài khoản an toàn.');
          },
        },
      ],
    );
  };

  const handleDialHotline = (number: string) => {
    void Linking.openURL(`tel:${number}`).catch(() => {
      Alert.alert('Không thể mở trình gọi điện', `Vui lòng gọi trực tiếp số ${number} trên thiết bị của bạn.`);
    });
  };

  if (isCheckingRoleRedirect || isTeamOrReviewerRole) {
    return (
      <View style={styles.redirectScreen}>
        <StatusBar style="dark" />
        <ActivityIndicator size="large" color={THEME.colors.primary.main} />
      </View>
    );
  }

  if (isAuthenticated && user?.must_change_password) {
    return (
      <ScreenContainer title="Đổi mật khẩu bắt buộc">
        <View style={styles.accessNoticeCard}>
          <KeyRound size={32} color={THEME.colors.warning.main} />
          <Text style={styles.accessNoticeTitle}>Cần đổi mật khẩu trước khi tiếp tục</Text>
          <Text style={styles.accessNoticeBody}>
            Tài khoản này phải cập nhật mật khẩu để tiếp tục sử dụng các chức năng cứu trợ.
          </Text>
          <TouchableOpacity
            style={styles.accessNoticeButton}
            onPress={() => router.replace('/change-password')}
            activeOpacity={0.85}
          >
            <Text style={styles.accessNoticeButtonText}>Đổi mật khẩu</Text>
          </TouchableOpacity>
        </View>
      </ScreenContainer>
    );
  }

  if (
    isAuthenticated &&
    !isCitizen() &&
    !isVolunteerOrLeader() &&
    !isReviewer() &&
    teamMembershipUserId !== user?.id
  ) {
    return (
      <ScreenContainer title="Ứng dụng di động Reliva">
        <View style={styles.accessNoticeCard}>
          <ShieldAlert size={32} color={THEME.colors.warning.main} />
          <Text style={styles.accessNoticeTitle}>Vai trò này chưa được hỗ trợ trên ứng dụng</Text>
          <Text style={styles.accessNoticeBody}>
            Ứng dụng di động dành cho Công dân, Tình nguyện viên và Người duyệt quyên góp.{' '}
            {getUserRoleName()} vui lòng sử dụng cổng điều phối trên Web.
          </Text>
          <TouchableOpacity
            style={styles.accessNoticeButton}
            onPress={handleLogout}
            activeOpacity={0.85}
          >
            <Text style={styles.accessNoticeButtonText}>Đăng xuất</Text>
          </TouchableOpacity>
        </View>
      </ScreenContainer>
    );
  }

  const greetingName = isAuthenticated && user ? formatUserDisplayName(user) : 'Bạn';
  const roleShortLabel = isAuthenticated ? getUserRoleName() : 'Khách vãng lai';
  const isTrackDisabled =
    trackingCode.length > TRACKING_CODE_MAX_LENGTH || !isValidTrackingCode(trackingCode);

  return (
    <View style={styles.root}>
      <StatusBar style="light" />

      <KeyboardAvoidingView
        style={styles.flexArea}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          style={styles.scrollView}
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                void onRefreshHome();
              }}
              tintColor="#FFFFFF"
              colors={[THEME.colors.primary.main, THEME.colors.emergency.main]}
            />
          }
        >
          {/* Phần đầu cong xanh thương hiệu kèm nút thông báo & thẻ đường dây nóng 112 */}
          <HomeCurvedHeader
            greetingName={greetingName}
            roleLabel={roleShortLabel}
            isAuthenticated={isAuthenticated}
            unreadNoticesCount={unreadNoticesCount}
            onPressNotices={() => router.push('/notices')}
            onPressHotline={() => setShowHotlineModal(true)}
          />

          {/* Nút SOS đỏ nổi bật ở vị trí trung tâm */}
          <View style={styles.sosCenterSection}>
            <SOSButton
              onPress={() => router.push('/create-sos')}
              title="GỬI YÊU CẦU CỨU NẠN"
              subTitle="CHẠM ĐỂ BÁO VỊ TRÍ & SỐ NGƯỜI CẦN CỨU"
            />
          </View>

          {/* Lối tắt hỗ trợ nhanh: Đã đăng nhập -> Yêu cầu cứu trợ của tôi (Báo hộ đã tích hợp trong nút SOS) */}
          {isAuthenticated ? (
            <View style={styles.sectionBlock}>
              <TouchableOpacity
                style={styles.singleActionCard}
                onPress={() => router.push('/my-requests')}
                activeOpacity={0.85}
              >
                <View style={[styles.actionIconBox, { backgroundColor: THEME.colors.success.bg, marginBottom: 0 }]}>
                  <ClipboardList size={21} color={THEME.colors.success.dark} strokeWidth={2.2} />
                </View>
                <View style={styles.singleActionInfo}>
                  <Text style={styles.actionTitle}>Yêu cầu cứu trợ của tôi</Text>
                  <Text style={styles.actionDesc}>
                    Theo dõi trạng thái và lịch sử các yêu cầu SOS bạn đã gửi.
                  </Text>
                </View>
                <ChevronRight size={19} color={THEME.colors.text.muted} />
              </TouchableOpacity>
            </View>
          ) : null}

          <View style={styles.sectionBlock}>
            <TouchableOpacity accessibilityRole="button" style={styles.singleActionCard} onPress={() => router.push('/campaigns')}>
              <View style={styles.singleActionInfo}>
                <Text style={styles.actionTitle}>Chiến dịch cứu trợ</Text>
                <Text style={styles.actionDesc}>Xem các chiến dịch và khu vực đang được hỗ trợ.</Text>
              </View>
              <ChevronRight size={19} color={THEME.colors.text.muted} />
            </TouchableOpacity>
          </View>

          {/* Khách vãng lai (chưa đăng nhập): hiện khung Tra cứu tiến độ ngay trên trang chủ */}
          {!isAuthenticated ? (
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionTitle}>Tra cứu tiến độ</Text>
              <View style={styles.trackingCard}>
                <Text style={styles.trackingSubtitle}>
                  Nhập mã tra cứu gồm 10–16 ký tự được cấp khi gửi yêu cầu SOS.
                </Text>

                <View style={styles.trackingInputRow}>
                  <TextInput
                    style={styles.trackingInput}
                    placeholder="Ví dụ: AB12CD34EF"
                    placeholderTextColor={THEME.colors.text.muted}
                    value={trackingCode}
                    onChangeText={(value) => {
                      const normalized = value.toUpperCase();
                      setTrackingCode(normalized);
                      setTrackingCodeError(getTrackingCodeError(normalized));
                    }}
                    onBlur={() => {
                      if (!trackingCode.trim()) {
                        setTrackingCodeError(undefined);
                      } else {
                        setTrackingCodeError(getTrackingCodeError(trackingCode));
                      }
                    }}
                    autoCapitalize="characters"
                    autoCorrect={false}
                    maxLength={TRACKING_CODE_MAX_LENGTH + 1}
                    returnKeyType="search"
                    onSubmitEditing={handleTrackSubmit}
                  />
                  <TouchableOpacity
                    style={[styles.trackingSubmitBtn, isTrackDisabled && styles.trackingSubmitBtnDisabled]}
                    onPress={handleTrackSubmit}
                    disabled={isTrackDisabled}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel="Tra cứu tiến độ cứu trợ"
                  >
                    <Search size={19} color="#FFFFFF" strokeWidth={2.4} />
                  </TouchableOpacity>
                </View>

                {trackingCodeError ? (
                  <View style={styles.errorWrap}>
                    <FormFieldError message={trackingCodeError} />
                  </View>
                ) : null}
              </View>
            </View>
          ) : null}

          {/* Cảnh báo thời tiết khu vực (khi có cảnh báo đang hoạt động) */}
          {weatherLocations.length > 0 ? (
            <View style={styles.sectionBlock}>
              <Text style={styles.sectionTitle}>Cảnh báo thời tiết</Text>
              <View style={styles.weatherCard}>
                {weatherLocations.slice(0, 2).map((loc, idx) => (
                  <View
                    key={loc.id}
                    style={[styles.weatherRow, idx > 0 && styles.weatherRowDivider]}
                  >
                    <View style={styles.weatherIconWrap}>
                      <CloudRain size={17} color={THEME.colors.warning.dark} />
                    </View>
                    <View style={styles.weatherTextCol}>
                      <Text style={styles.weatherTitle} numberOfLines={1}>
                        {loc.name}
                      </Text>
                      <Text style={styles.weatherDesc} numberOfLines={2}>
                        {loc.alerts.map((a) => a.message).join(' · ')}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* Modal đường dây nóng cứu nạn quốc gia */}
      <Modal visible={showHotlineModal} transparent={true} animationType="fade" onRequestClose={() => setShowHotlineModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.modalHeader}>
              <View style={[styles.modalHeaderIcon, { backgroundColor: THEME.colors.emergency.bg }]}>
                <PhoneCall size={20} color={THEME.colors.emergency.main} />
              </View>
              <Text style={styles.modalTitle}>Đường dây nóng khẩn cấp</Text>
            </View>
            <Text style={styles.modalTime}>
              Nguy kịch tức thời, hãy chạm vào số bên dưới để gọi ngay lực lượng chức năng.
            </Text>

            <View style={styles.hotlineList}>
              {HOTLINES.map((item) => (
                <TouchableOpacity
                  key={item.number}
                  style={styles.hotlineRow}
                  onPress={() => handleDialHotline(item.number)}
                  activeOpacity={0.8}
                >
                  <View style={styles.hotlineNumberPill}>
                    <Text style={styles.hotlineNumberText}>{item.number}</Text>
                  </View>
                  <View style={styles.hotlineInfo}>
                    <Text style={styles.hotlineLabel}>{item.label}</Text>
                    <Text style={styles.hotlineDesc}>{item.desc}</Text>
                  </View>
                  <PhoneCall size={16} color={THEME.colors.emergency.main} />
                </TouchableOpacity>
              ))}
            </View>

            <TouchableOpacity
              style={styles.modalSecondaryBtn}
              onPress={() => setShowHotlineModal(false)}
              activeOpacity={0.8}
            >
              <Text style={styles.modalSecondaryBtnText}>Đóng</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: THEME.colors.surface.background,
  },
  flexArea: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
    backgroundColor: THEME.colors.surface.background,
  },
  scrollContent: {
    paddingBottom: 28,
  },
  sosCenterSection: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    marginBottom: 8,
  },
  sectionBlock: {
    paddingHorizontal: 20,
    marginTop: 12,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    marginBottom: 10,
  },
  twoColRow: {
    flexDirection: 'row',
    gap: 12,
  },
  actionCard: {
    flex: 1,
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 20,
    padding: 15,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  singleActionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 20,
    padding: 15,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    gap: 12,
    ...THEME.shadows.sm,
  },
  singleActionInfo: {
    flex: 1,
    minWidth: 0,
  },
  actionIconBox: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  actionTitle: {
    fontSize: 14.5,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    marginBottom: 3,
  },
  actionDesc: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    lineHeight: 16,
  },
  trackingCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  trackingSubtitle: {
    fontSize: 12.5,
    color: THEME.colors.text.secondary,
    lineHeight: 18,
    marginBottom: 12,
  },
  trackingInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    width: '100%',
    gap: 10,
  },
  trackingInput: {
    flex: 1,
    height: 46,
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    paddingHorizontal: 14,
    fontSize: 14,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    letterSpacing: 0.5,
  },
  trackingSubmitBtn: {
    width: 46,
    height: 46,
    borderRadius: 14,
    backgroundColor: THEME.colors.primary.main,
    alignItems: 'center',
    justifyContent: 'center',
  },
  trackingSubmitBtnDisabled: {
    opacity: 0.45,
  },
  errorWrap: {
    alignSelf: 'flex-start',
    marginTop: 6,
  },
  weatherCard: {
    backgroundColor: THEME.colors.warning.bg,
    borderRadius: 20,
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderColor: THEME.colors.warning.border,
  },
  weatherRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingVertical: 10,
  },
  weatherRowDivider: {
    borderTopWidth: 1,
    borderTopColor: THEME.colors.warning.border,
  },
  weatherIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },
  weatherTextCol: {
    flex: 1,
    minWidth: 0,
  },
  weatherTitle: {
    fontSize: 13.5,
    fontWeight: '800',
    color: THEME.colors.warning.dark,
  },
  weatherDesc: {
    fontSize: 12,
    color: THEME.colors.text.primary,
    lineHeight: 17,
    marginTop: 2,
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
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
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
  modalTime: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    lineHeight: 18,
    marginBottom: 14,
  },
  modalSecondaryBtn: {
    backgroundColor: THEME.colors.surface.background,
    paddingVertical: 12,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 12,
  },
  modalSecondaryBtnText: {
    color: THEME.colors.text.primary,
    fontSize: 14,
    fontWeight: '700',
  },
  hotlineList: {
    gap: 10,
  },
  hotlineRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.surface.background,
    borderRadius: 14,
    padding: 12,
    gap: 12,
  },
  hotlineNumberPill: {
    backgroundColor: THEME.colors.emergency.main,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    minWidth: 54,
    alignItems: 'center',
  },
  hotlineNumberText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '900',
  },
  hotlineInfo: {
    flex: 1,
    minWidth: 0,
  },
  hotlineLabel: {
    fontSize: 13.5,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  hotlineDesc: {
    fontSize: 11.5,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  accessNoticeCard: {
    alignItems: 'center',
    backgroundColor: THEME.colors.surface.card,
    borderColor: THEME.colors.surface.border,
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 28,
    padding: 22,
    ...THEME.shadows.sm,
  },
  accessNoticeTitle: {
    color: THEME.colors.text.primary,
    fontSize: THEME.typography.fontSizes.lg,
    fontWeight: '800',
    marginTop: 12,
    textAlign: 'center',
  },
  accessNoticeBody: {
    color: THEME.colors.text.secondary,
    fontSize: THEME.typography.fontSizes.sm,
    lineHeight: 20,
    marginTop: 8,
    textAlign: 'center',
  },
  accessNoticeButton: {
    alignItems: 'center',
    backgroundColor: THEME.colors.primary.main,
    borderRadius: 10,
    marginTop: 18,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  accessNoticeButtonText: {
    color: '#FFFFFF',
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '800',
  },
  redirectScreen: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: THEME.colors.surface.background,
  },
});
