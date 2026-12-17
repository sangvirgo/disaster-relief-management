import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Switch,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  Modal,
} from 'react-native';
import { Alert } from '../../../components/common/AppAlert';
import { useFocusEffect, useRouter } from 'expo-router';
import { NoticeBadge } from '../../../components/common/NoticeBadge';
import { refreshUnreadCount, useUnreadCount } from '../../../store/noticeCount';
import * as Location from 'expo-location';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { FormFieldError } from '../../../components/common/FormFieldError';
import { CopyableInfoModal } from '../../../components/common/CopyableInfoModal';
import { LocationPickerModal } from '../../../components/common/LocationPickerModal';
import { TeamMembersSection } from '../components/TeamMembersSection';
import { useAuthStore } from '../../../store/authStore';
import { useLocation } from '../../../hooks/useLocation';
import { ResponseApi } from '../../../api/responseApi';
import { getApiErrorMessage, getApiFieldErrors, isApiErrorCode } from '../../../api/client';
import { GeoLocation, RescueTeamDetail, Mission, TeamSkillOption } from '../../../types/api';
import { THEME } from '../../../constants/theme';
import { reverseGeocodeCoordinates } from '../../../utils/locationGeocoding';
import { RESCUE_TEAM_KIND_LABELS, RESCUE_SKILL_LABELS, formatUserDisplayName } from '../../../constants/labels';
import { getTeamRoleFromMissionList, type TeamMembershipRole } from '../utils/teamMembershipRole';
import {
  Radio,
  ListTodo,
  LogOut,
  MapPin,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ChevronRight,
  Compass,
  Award,
  HeartHandshake,
  UserCheck,
  Copy,
  Info,
  PackageCheck,
  Flag,
  Bell,
} from 'lucide-react-native';

export const TeamDashboardScreen: React.FC = () => {
  const router = useRouter();
  const {
    user,
    logout,
    isLoading: authLoading,
    isAuthenticated,
  } = useAuthStore();
  const { location, refreshLocation } = useLocation();
  const userId = user?.id;
  const unread = useUnreadCount(userId);

  const [team, setTeam] = useState<RescueTeamDetail | null>(null);
  const [missions, setMissions] = useState<Mission[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const hasLoadedOnce = useRef(false);
  const [isUpdatingPosition, setIsUpdatingPosition] = useState<boolean>(false);
  const [isSharingPosition, setIsSharingPosition] = useState<boolean>(false);
  const [sharingStatusMessage, setSharingStatusMessage] = useState<string | null>(null);
  const gpsShareTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const [isAvailable, setIsAvailable] = useState<boolean>(true);
  const [updatingAvailability, setUpdatingAvailability] = useState(false);
  const updatingAvailabilityRef = useRef(false);
  const [showUserIdModal, setShowUserIdModal] = useState<boolean>(false);
  const [teamSkills, setTeamSkills] = useState<TeamSkillOption[]>([]);
  const [membershipRole, setMembershipRole] = useState<TeamMembershipRole>('UNKNOWN');
  const [showTeamProfileModal, setShowTeamProfileModal] = useState(false);
  const [teamNameDraft, setTeamNameDraft] = useState('');
  const [teamSkillDraft, setTeamSkillDraft] = useState<string[]>([]);
  const [teamSkillsChanged, setTeamSkillsChanged] = useState(false);
  const [teamProfileError, setTeamProfileError] = useState<string | undefined>();
  const [isSavingTeamProfile, setIsSavingTeamProfile] = useState(false);
  const [showPositionPicker, setShowPositionPicker] = useState(false);
  const [teamPositionAreaResult, setTeamPositionAreaResult] = useState<{
    coordinatesKey: string;
    address: string | null;
  } | null>(null);
  const teamRole = membershipRole === 'UNKNOWN'
    ? getTeamRoleFromMissionList(missions, team?.id)
    : membershipRole;
  const isTeamLeader = teamRole === 'LEADER';
  const teamHasActiveMission = Boolean(team?.busy) || missions.some((mission) =>
    mission.team.id === team?.id && ['OFFERED', 'ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(mission.status),
  );
  const teamHasPendingOffer = missions.some((mission) => mission.team.id === team?.id && mission.status === 'OFFERED');
  const availabilityBlocked = isAvailable ? teamHasPendingOffer : teamHasActiveMission;
  const teamCoordinates = team?.position?.location?.coordinates;
  const teamLongitude = teamCoordinates?.[0] ?? null;
  const teamLatitude = teamCoordinates?.[1] ?? null;
  const teamCoordinatesKey = teamLongitude === null || teamLatitude === null
    ? null
    : `${teamLongitude},${teamLatitude}`;
  const teamPositionArea = teamCoordinatesKey && teamPositionAreaResult?.coordinatesKey === teamCoordinatesKey
    ? teamPositionAreaResult.address
    : null;
  const isResolvingTeamPositionArea = Boolean(
    teamCoordinatesKey && teamPositionAreaResult?.coordinatesKey !== teamCoordinatesKey,
  );
  useEffect(() => {
    const coordinatesKey = teamCoordinatesKey;
    if (
      coordinatesKey === null ||
      teamLongitude === null ||
      teamLatitude === null ||
      teamPositionAreaResult?.coordinatesKey === coordinatesKey
    ) return;

    let isCurrentPosition = true;
    void reverseGeocodeCoordinates(teamLongitude, teamLatitude)
      .then((address) => {
        if (isCurrentPosition) setTeamPositionAreaResult({ coordinatesKey, address });
      })
      .catch(() => {
        if (isCurrentPosition) setTeamPositionAreaResult({ coordinatesKey, address: null });
      });

    return () => {
      isCurrentPosition = false;
    };
  }, [teamCoordinatesKey, teamLatitude, teamLongitude, teamPositionAreaResult?.coordinatesKey]);

  const loadTeamData = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const [teamsPage, skillsResult] = await Promise.all([
        ResponseApi.getMyTeams(userId),
        ResponseApi.getTeamSkills().catch(() => ({ items: [] as TeamSkillOption[] })),
      ]);
      setTeamSkills(skillsResult.items);
      const teamsData = teamsPage.items;
      // GET /missions/mine chỉ áp dụng cho tài khoản đã thuộc ít nhất một đội.
      // Tải riêng view 'new', 'active', 'history' để tránh mất nhiệm vụ mới khi đội có >50 nhiệm vụ cũ.
      const missionsData = teamsData.length > 0
        ? await Promise.all([
          ResponseApi.getMyMissions(50, undefined, { view: 'new' }),
          ResponseApi.getMyMissions(50, undefined, { view: 'active' }),
          ResponseApi.getMyMissions(50, undefined, { view: 'history' }),
        ]).then(([newPage, activePage, historyPage]) => {
          const merged = [...newPage.items, ...activePage.items, ...historyPage.items];
          return merged.filter((m, idx, arr) => arr.findIndex((x) => x.id === m.id) === idx);
        })
        : [];

      if (teamsData.length > 0) {
        const firstTeam = teamsData[0];
        setMembershipRole('UNKNOWN');
        setTeam(firstTeam);
        setIsAvailable(firstTeam.availability === 'AVAILABLE');

        // Lấy chi tiết kỹ năng và cấu hình đội từ GET /response/teams/:id
        try {
          const detail = await ResponseApi.getTeamDetail(firstTeam.id);
          if (detail) {
            setTeam(detail);
          }
        } catch {
          // Giữ nguyên firstTeam nếu API chi tiết không hỗ trợ
        }
      } else {
        setTeam(null);
      }
      setMissions(missionsData);
    } catch (e) {
      setLoadError(getApiErrorMessage(e, 'Không thể tải thông tin đội và nhiệm vụ. Vui lòng thử lại.'));
    } finally {
      setLoading(false);
    }
  }, [userId]);

  const handleCurrentMemberRole = useCallback((role: TeamMembershipRole) => {
    setMembershipRole(role);
  }, []);

  const recordTeamPositionLocally = useCallback((updatedLocation: GeoLocation) => {
    setTeam((current) => current ? {
      ...current,
      position: {
        location: { type: 'Point', coordinates: updatedLocation.coordinates },
        age_s: 0,
        accuracy_m: updatedLocation.accuracy_m ?? null,
        source: updatedLocation.source,
      },
    } : current);
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (authLoading) return;
      if (!isAuthenticated) {
        router.replace('/');
        return;
      }
      if (user?.must_change_password) {
        router.replace('/change-password');
        return;
      }
      if (!hasLoadedOnce.current) {
        hasLoadedOnce.current = true;
      }
      void loadTeamData();
    }, [authLoading, isAuthenticated, loadTeamData, router, user?.must_change_password]),
  );

  const onRefreshTeam = async () => {
    if (userId) void refreshUnreadCount(userId);
    setRefreshing(true);
    try {
      await loadTeamData();
    } finally {
      setRefreshing(false);
    }
  };

  // The team leader updates the team's availability.
  const handleToggleAvailability = async (nextValue: boolean) => {
    if (!team || !isTeamLeader || availabilityBlocked || updatingAvailabilityRef.current) return;
    updatingAvailabilityRef.current = true;
    setUpdatingAvailability(true);
    try {
      const updated = await ResponseApi.updateTeamAvailability(
        team.id,
        team.version,
        nextValue ? 'AVAILABLE' : 'UNAVAILABLE'
      );
      setTeam(updated);
      setIsAvailable(updated.availability === 'AVAILABLE');
    } catch (err) {
      if (isApiErrorCode(err, 'TEAM_BUSY')) {
        await loadTeamData();
        Alert.alert(
          'Đội đang có nhiệm vụ',
          nextValue ? 'Đội chỉ có thể bật lại trạng thái sẵn sàng khi nhiệm vụ hiện tại kết thúc.'
            : 'Hãy nhận hoặc từ chối lời mời đang chờ trước khi tạm dừng nhận nhiệm vụ mới.',
        );
      } else if (isApiErrorCode(err, 'VERSION_CONFLICT')) {
        await loadTeamData();
        Alert.alert('Trạng thái đội đã thay đổi', 'Thông tin mới nhất của đội đã được tải. Hãy kiểm tra lại trước khi cập nhật.');
      } else if (isApiErrorCode(err, 'FORBIDDEN')) {
        Alert.alert(
          'Chưa được phép cập nhật',
          'Chỉ đội trưởng đang hoạt động hoặc điều phối viên có thẩm quyền mới được cập nhật trạng thái đội.'
        );
      } else {
        Alert.alert(
          'Lỗi cập nhật trạng thái',
          getApiErrorMessage(err, 'Không thể cập nhật trạng thái sẵn sàng của đội.')
        );
      }
    } finally {
      updatingAvailabilityRef.current = false;
      setUpdatingAvailability(false);
    }
  };

  const stopGpsSharing = useCallback((showStoppedMessage = false) => {
    if (gpsShareTimerRef.current) {
      clearInterval(gpsShareTimerRef.current);
      gpsShareTimerRef.current = null;
    }
    setIsSharingPosition(false);
    setSharingStatusMessage(showStoppedMessage ? 'Đã ngừng phát tín hiệu GPS tự động.' : null);
  }, []);

  useEffect(() => {
    return () => {
      if (gpsShareTimerRef.current) {
        clearInterval(gpsShareTimerRef.current);
        gpsShareTimerRef.current = null;
      }
    };
  }, []);

  const sendLiveGpsOnce = useCallback(async (teamId: string, silent = false): Promise<boolean> => {
    let nextLocation: GeoLocation | null = location;
    const isFreshLocation = (loc: GeoLocation | null): boolean => {
      if (!loc || loc.source !== 'GPS' || !loc.captured_at) return false;
      const ageMs = Date.now() - Date.parse(loc.captured_at);
      return Number.isFinite(ageMs) && ageMs >= 0 && ageMs <= 60_000;
    };

    try {
      const existingPerm = await Location.getForegroundPermissionsAsync();
      const perm = existingPerm.status === 'granted'
        ? existingPerm
        : await Location.requestForegroundPermissionsAsync();

      if (perm.status === 'granted') {
        // Ưu tiên lấy nhanh vị trí đệm gần nhất (<= 60 giây) để tránh chờ khóa vệ tinh lâu.
        const lastKnown = await Location.getLastKnownPositionAsync({
          maxAge: 60_000,
          requiredAccuracy: 250,
        }).catch(() => null);

        if (lastKnown?.coords) {
          nextLocation = {
            type: 'Point',
            coordinates: [lastKnown.coords.longitude, lastKnown.coords.latitude],
            source: 'GPS',
            accuracy_m: typeof lastKnown.coords.accuracy === 'number' ? Math.round(lastKnown.coords.accuracy) : undefined,
            captured_at: new Date(lastKnown.timestamp || Date.now()).toISOString(),
          };
        }

        // Chỉ chờ GPS mới tối đa 3.5 giây nếu chưa có vị trí tươi (< 60 giây); hết giờ thì dùng vị trí đệm ngay.
        if (!isFreshLocation(nextLocation)) {
          const fresh = await Promise.race([
            Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 3500)),
          ]);
          if (fresh?.coords) {
            nextLocation = {
              type: 'Point',
              coordinates: [fresh.coords.longitude, fresh.coords.latitude],
              source: 'GPS',
              accuracy_m: typeof fresh.coords.accuracy === 'number' ? Math.round(fresh.coords.accuracy) : undefined,
              captured_at: new Date(fresh.timestamp || Date.now()).toISOString(),
            };
          } else if (!nextLocation) {
            const fallbackLow = await Promise.race([
              Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Low }).catch(() => null),
              new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
            ]);
            if (fallbackLow?.coords) {
              nextLocation = {
                type: 'Point',
                coordinates: [fallbackLow.coords.longitude, fallbackLow.coords.latitude],
                source: 'GPS',
                accuracy_m: typeof fallbackLow.coords.accuracy === 'number' ? Math.round(fallbackLow.coords.accuracy) : undefined,
                captured_at: new Date(fallbackLow.timestamp || Date.now()).toISOString(),
              };
            }
          }
        }
      }
    } catch {
      // Fallback sang vị trí GPS gần nhất từ hook useLocation
    }

    if (!nextLocation) {
      if (!silent) {
        Alert.alert('Chưa có vị trí GPS', 'Đang cập nhật GPS, vui lòng thử lại sau vài giây hoặc ghim vị trí trên bản đồ.');
        refreshLocation();
      }
      return false;
    }

    await ResponseApi.updateTeamPosition(teamId, nextLocation);
    recordTeamPositionLocally(nextLocation);
    const nowTime = new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    setSharingStatusMessage(`Đã phát tín hiệu GPS lúc ${nowTime} · tự động cập nhật mỗi 2 phút khi giữ màn hình mở.`);
    return true;
  }, [location, recordTeamPositionLocally, refreshLocation]);

  // Đội trưởng phát tín hiệu vị trí GPS di quân hiện tại của Đội (tự động gửi mỗi 2 phút cho đến khi bấm Ngừng)
  const handleBroadcastPosition = async () => {
    if (!isTeamLeader || !team) return;

    setIsUpdatingPosition(true);
    try {
      const sent = await sendLiveGpsOnce(team.id, false);
      if (!sent) return;
      if (gpsShareTimerRef.current) clearInterval(gpsShareTimerRef.current);
      setIsSharingPosition(true);
      const activeTeamId = team.id;
      gpsShareTimerRef.current = setInterval(() => {
        void sendLiveGpsOnce(activeTeamId, true).catch(() => undefined);
      }, 120_000);
      Alert.alert(
        'Đang phát tín hiệu GPS',
        'Đã gửi tọa độ hiện tại của đội lên bản đồ điều phối và bật tự động cập nhật mỗi 2 phút. Bạn có thể bấm "Ngừng phát tín hiệu GPS" bất kỳ lúc nào.',
      );
    } catch (err: any) {
      if (isApiErrorCode(err, 'FORBIDDEN')) {
        Alert.alert(
          'Chưa được phép cập nhật',
          'Chỉ đội trưởng đang hoạt động hoặc điều phối viên có thẩm quyền mới được cập nhật vị trí đội.'
        );
      } else {
        Alert.alert('Lỗi cập nhật', getApiErrorMessage(err, 'Không thể cập nhật vị trí.'));
      }
    } finally {
      setIsUpdatingPosition(false);
    }
  };

  const handleManualPositionConfirm = async (
    coordinates: [number, number],
    addressNote?: string,
    detectedAddress?: string,
  ) => {
    if (!team || !isTeamLeader) return;
    setShowPositionPicker(false);
    setIsUpdatingPosition(true);
    const manualLocation: GeoLocation = {
      type: 'Point',
      coordinates,
      source: 'MANUAL_PIN',
      captured_at: new Date().toISOString(),
    };
    try {
      await ResponseApi.updateTeamPosition(team.id, manualLocation, addressNote);
      recordTeamPositionLocally(manualLocation);
      if (detectedAddress?.trim()) {
        setTeamPositionAreaResult({
          coordinatesKey: `${coordinates[0]},${coordinates[1]}`,
          address: detectedAddress.trim(),
        });
      }
      Alert.alert('Đã cập nhật vị trí', 'Vị trí ghim thủ công của đội đã được ghi nhận.');
    } catch (err: any) {
      Alert.alert('Lỗi cập nhật', getApiErrorMessage(err, 'Không thể cập nhật vị trí đội.'));
    } finally {
      setIsUpdatingPosition(false);
    }
  };

  const openTeamProfileEditor = () => {
    if (!team || !isTeamLeader) return;
    setTeamNameDraft(team.name);
    setTeamSkillDraft([...team.skills]);
    setTeamSkillsChanged(false);
    setTeamProfileError(undefined);
    setShowTeamProfileModal(true);
  };

  const toggleTeamSkill = (code: string) => {
    setTeamSkillsChanged(true);
    setTeamSkillDraft((current) => current.includes(code)
      ? current.filter((item) => item !== code)
      : [...current, code]);
  };

  const handleSaveTeamProfile = async () => {
    if (!team || !isTeamLeader) return;
    const name = teamNameDraft.trim().normalize('NFC');
    if (!name) {
      setTeamProfileError('Vui lòng nhập tên đội cứu hộ.');
      return;
    }
    if (name.length > 200) {
      setTeamProfileError('Tên đội không được vượt quá 200 ký tự.');
      return;
    }
    setTeamProfileError(undefined);
    setIsSavingTeamProfile(true);
    try {
      const updated = await ResponseApi.updateTeamProfile(team.id, team.version, {
        name,
        ...(teamSkillsChanged ? { skill_codes: teamSkillDraft } : {}),
      });
      setTeam(updated);
      setTeamNameDraft(updated.name);
      setTeamSkillDraft([...updated.skills]);
      setTeamSkillsChanged(false);
      setShowTeamProfileModal(false);
      Alert.alert('Đã lưu hồ sơ đội', 'Tên đội và kỹ năng chuyên môn đã được cập nhật.');
    } catch (err: any) {
      if (isApiErrorCode(err, 'VERSION_CONFLICT')) {
        await loadTeamData();
        setShowTeamProfileModal(false);
        Alert.alert('Hồ sơ đội đã thay đổi', 'Dữ liệu mới đã được tải. Hãy mở lại phần chỉnh sửa trước khi lưu.');
      } else {
        const fieldErrors = getApiFieldErrors(err, { name: 'teamProfile', skill_codes: 'teamProfile' });
        setTeamProfileError(Object.values(fieldErrors).join(' ') || getApiErrorMessage(err, 'Không thể cập nhật hồ sơ đội.'));
      }
    } finally {
      setIsSavingTeamProfile(false);
    }
  };

  const handleCopyUserId = () => {
    if (!user?.id) return;
    setShowUserIdModal(true);
  };

  const handleLogout = async () => {
    stopGpsSharing(false);
    await logout();
    router.replace('/');
  };

  if (loading) {
    return (
      <ScreenContainer title="Không Gian Tác Chiến">
        <View style={styles.centerLoading}>
          <ActivityIndicator size="large" color={THEME.colors.primary.main} />
          <Text style={styles.loadingText}>Đang tải thông tin lực lượng cứu trợ...</Text>
        </View>
      </ScreenContainer>
    );
  }

  if (loadError) {
    return (
      <ScreenContainer title="Bảng Tác Chiến Đội Cứu Hộ">
        <View style={styles.centerLoading}>
          <Text style={styles.loadingText}>{loadError}</Text>
          <TouchableOpacity style={styles.viewMissionsBtn} onPress={loadTeamData}>
            <Text style={styles.viewMissionsText}>Thử tải lại</Text>
          </TouchableOpacity>
        </View>
      </ScreenContainer>
    );
  }

  // =========================================================================
  // TRƯỜNG HỢP 1: TÌNH NGUYỆN VIÊN TỰ DO (CHƯA ĐƯỢC BIÊN CHẾ VÀO ĐỘI CỨU HỘ)
  // =========================================================================
  if (!team) {
    return (
      <ScreenContainer
        title="Đội Cứu Hộ"
        subtitle={`Xin chào, ${formatUserDisplayName(user, 'Bạn')}`}
        scrollable={false}
        headerRight={
          <TouchableOpacity onPress={handleLogout} style={styles.logoutBtn}>
            <LogOut size={20} color={THEME.colors.emergency.main} />
          </TouchableOpacity>
        }
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => { void onRefreshTeam(); }}
              colors={[THEME.colors.primary.main]}
            />
          }
        >
          {/* Thẻ định danh Tình nguyện viên */}
          <View style={styles.volunteerCard}>
            <View style={styles.volunteerHeaderRow}>
              <View style={styles.volunteerIconBox}>
                <HeartHandshake size={28} color={THEME.colors.primary.main} />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={styles.volunteerName} numberOfLines={1}>
                  {formatUserDisplayName(user, 'Người dùng')}
                </Text>
                <View style={styles.freeBadgeRow}>
                  <View style={styles.freeVolunteerBadge}>
                  <Text style={styles.freeVolunteerBadgeText}>🤝 Chưa tham gia đội cứu hộ</Text>
                  </View>
                </View>
              </View>
            </View>

            {/* Mã ID tài khoản cá nhân */}
            <View style={styles.userIdSection}>
              <View style={styles.userIdRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.userIdLabel}>MÃ ID TÀI KHOẢN (ĐỊNH DANH HỆ THỐNG):</Text>
                  <Text style={styles.userIdValue} selectable={true}>
                    {user?.id || 'Chưa xác định'}
                  </Text>
                </View>
                <TouchableOpacity style={styles.copyBtn} onPress={handleCopyUserId} activeOpacity={0.8}>
                  <Copy size={16} color={THEME.colors.primary.main} />
                  <Text style={styles.copyBtnText}>Xem / Sao chép</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>

          {/* Thông báo trạng thái biên chế thực địa */}
          <View style={styles.noticeBox}>
            <View style={styles.noticeHeaderRow}>
              <Info size={20} color={THEME.colors.warning.dark} />
              <Text style={styles.noticeTitle}>CHƯA ĐƯỢC GHI DANH VÀO ĐỘI CỨU HỘ</Text>
            </View>
            <Text style={styles.noticeDesc}>
              Tài khoản của bạn chưa được ghi danh vào Đội cứu hộ nào.
            </Text>
            <Text style={styles.noticeGuidance}>
              • Để tham gia tác chiến cứu nạn thực địa: Hãy gửi <Text style={{ fontWeight: '700' }}>Mã ID tài khoản</Text> ở trên cho Đội trưởng đội cứu nạn tại địa bàn của bạn hoặc Ban chỉ huy PCTT địa phương để được ghi danh vào đội.
            </Text>
          </View>

          {/* Các hoạt động tình nguyện viên có thể tham gia ngay */}
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <UserCheck size={20} color={THEME.colors.primary.main} />
              <Text style={styles.cardTitle}>HOẠT ĐỘNG TÌNH NGUYỆN CỨU TRỢ</Text>
            </View>
            <Text style={styles.cardDesc}>
              Trong thời gian chờ phân công đội cơ động, bạn có thể tham gia các hoạt động hậu cần và tiếp tế cứu trợ:
            </Text>

            {/* Mục 1: Khai báo quyên góp & Hỗ trợ nhu yếu phẩm */}
            <TouchableOpacity
              style={styles.activityItem}
              onPress={() => router.push('/donations')}
              activeOpacity={0.85}
            >
              <View style={[styles.activityIconBox, { backgroundColor: '#ECFDF5' }]}>
                <PackageCheck size={22} color={THEME.colors.success.main} />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={styles.activityTitle}>Quyên Góp & Tiếp Nhận Cứu Trợ</Text>
                <Text style={styles.activityDesc}>
                  Khai báo hàng tiếp tế, bàn giao nhu yếu phẩm cứu trợ tại kho và xem báo cáo minh bạch.
                </Text>
              </View>
              <ChevronRight size={18} color={THEME.colors.text.muted} />
            </TouchableOpacity>

            {/* Mục 2: Tra cứu chiến dịch cứu trợ mở */}
            <TouchableOpacity
              style={styles.activityItem}
              onPress={() => router.push('/campaigns')}
              activeOpacity={0.85}
            >
              <View style={[styles.activityIconBox, { backgroundColor: '#EFF6FF' }]}>
                <Flag size={22} color={THEME.colors.primary.main} />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={styles.activityTitle}>Chiến Dịch Cứu Trợ Vùng Lũ</Text>
                <Text style={styles.activityDesc}>
                  Theo dõi danh sách các chiến dịch cứu trợ đang mở tiếp tế lương thực trên địa bàn.
                </Text>
              </View>
              <ChevronRight size={18} color={THEME.colors.text.muted} />
            </TouchableOpacity>

            {/* Mục 3: Bản tin điều phối & Cảnh báo khẩn */}
            <TouchableOpacity
              style={styles.activityItem}
              onPress={() => router.push('/notices')}
              activeOpacity={0.85}
            >
              <View style={[styles.activityIconBox, { backgroundColor: '#FEF3C7' }]}>
                <Bell size={22} color={THEME.colors.warning.main} />
                <NoticeBadge count={unread} />
              </View>
              <View style={{ flex: 1, marginLeft: 12 }}>
                <Text style={styles.activityTitle}>Bản Tin Chỉ Đạo Điều Phối</Text>
                <Text style={styles.activityDesc}>
                  Cập nhật các chỉ đạo khẩn cấp từ Ban chỉ huy Phòng chống thiên tai địa phương.
                </Text>
              </View>
              <ChevronRight size={18} color={THEME.colors.text.muted} />
            </TouchableOpacity>
          </View>
        </ScrollView>
      </ScreenContainer>
    );
  }

  // =========================================================================
  // TRƯỜNG HỢP 2 & 3: ĐÃ GIA NHẬP ĐỘI (ĐỘI TRƯỞNG HOẶC THÀNH VIÊN ĐỘI)
  // =========================================================================
  const offeredCount = missions.filter((m) => m.status === 'OFFERED').length;
  const activeCount = missions.filter((m) => ['ACCEPTED', 'EN_ROUTE', 'ON_SCENE'].includes(m.status)).length;
  const completedCount = missions.filter((m) => ['COMPLETED', 'PARTIALLY_COMPLETED'].includes(m.status)).length;

  return (
    <ScreenContainer
      title="Bảng Tác Chiến Đội Cứu Hộ"
      subtitle={`Xin chào, ${formatUserDisplayName(user, 'Đồng chí')}`}
      scrollable={false}
      headerRight={
        <TouchableOpacity onPress={handleLogout} style={styles.logoutBtn}>
          <LogOut size={20} color={THEME.colors.emergency.main} />
        </TouchableOpacity>
      }
    >
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { void onRefreshTeam(); }}
            colors={[THEME.colors.primary.main]}
          />
        }
      >
        {/* 1. THÔNG TIN ĐỘI & VAI TRÒ TÁC CHIẾN */}
        <View style={styles.teamCard}>
          <View style={styles.teamPlainHeader}>
            <View style={styles.teamRolePill}>
              <Text style={styles.teamRolePillText}>
                {teamRole === 'LEADER'
                  ? 'ĐỘI TRƯỞNG CỨU HỘ'
                  : teamRole === 'MEMBER'
                    ? 'THÀNH VIÊN ĐỘI CỨU HỘ'
                    : 'ĐỘI CỨU HỘ CƠ ĐỘNG'}
              </Text>
            </View>
            <Text style={styles.teamPlainTitle}>{team.name}</Text>
            <Text style={styles.teamPlainSub}>
              Lực lượng: {RESCUE_TEAM_KIND_LABELS[team.kind] || 'Lực lượng cứu hộ'}
            </Text>
          </View>

          {/* Danh sách kỹ năng chuyên môn của đội */}
          {team.skills && team.skills.length > 0 && (
            <View style={styles.skillsSection}>
              <View style={styles.skillsHeaderRow}>
                <Award size={14} color={THEME.colors.primary.main} />
                <Text style={styles.skillsTitle}>KỸ NĂNG TÁC CHIẾN CHUYÊN MÔN</Text>
              </View>
              <View style={styles.skillsList}>
                {team.skills.map((skillItem, idx) => {
                  const label = teamSkills.find((skill) => skill.code === skillItem)?.display_name
                    || RESCUE_SKILL_LABELS[skillItem]
                    || 'Kỹ năng chuyên môn khác';
                  return (
                    <View key={`${skillItem}-${idx}`} style={styles.skillChip}>
                      <Text style={styles.skillChipText}>{label}</Text>
                    </View>
                  );
                })}
              </View>
            </View>
          )}

          {isTeamLeader && (
            <TouchableOpacity
              style={styles.profileEditButton}
              onPress={openTeamProfileEditor}
              activeOpacity={0.8}
            >
              <Text style={styles.profileEditButtonText}>Chỉnh sửa tên đội và kỹ năng</Text>
            </TouchableOpacity>
          )}

          {/* Trạng thái sẵn sàng nhận lệnh của đội */}
          <View style={styles.availabilityRow}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={styles.availTitle}>Trực chiến nhận nhiệm vụ</Text>
              <Text style={styles.availSubtitle}>
                {isAvailable
                  ? 'Đội đang sẵn sàng nhận phân công nhiệm vụ mới'
                  : 'Đội đang tạm dừng nhận nhiệm vụ'}
              </Text>
            </View>

            {isTeamLeader ? (
              <Switch
                value={isAvailable}
                onValueChange={handleToggleAvailability}
                disabled={availabilityBlocked || updatingAvailability}
                trackColor={{ false: '#CBD5E1', true: THEME.colors.success.light }}
                thumbColor={isAvailable ? THEME.colors.success.main : '#FFFFFF'}
              />
            ) : (
              <Text style={styles.availabilityValue}>
                {isAvailable ? 'Sẵn sàng' : 'Tạm dừng'}
              </Text>
            )}
          </View>


          <Text style={styles.memberNote}>
            {isTeamLeader
              ? availabilityBlocked
                ? isAvailable ? 'Hãy xử lý lời mời đang chờ trước khi tạm dừng nhận nhiệm vụ mới.'
                  : 'Chờ nhiệm vụ hiện tại kết thúc để bật lại trạng thái sẵn sàng.'
                : 'Tạm dừng chỉ ảnh hưởng đến việc nhận nhiệm vụ mới.'
              : 'Chỉ đội trưởng mới có thể thay đổi trạng thái sẵn sàng của đội.'}
          </Text>
        </View>

        {teamRole === 'MEMBER' ? (
          <View style={styles.roleNotice}>
            <Info size={18} color={THEME.colors.primary.main} />
            <Text style={styles.roleNoticeText}>
              Bạn là thành viên đội cứu hộ. Bạn có thể theo dõi nhiệm vụ; đội trưởng phụ trách cập nhật trạng thái, vị trí và thành viên của đội.
            </Text>
          </View>
        ) : teamRole === 'UNKNOWN' ? (
          <View style={styles.roleNotice}>
            <Info size={18} color={THEME.colors.warning.dark} />
            <Text style={styles.roleNoticeText}>
              Chưa xác định được vai trò của bạn trong đội. Các thao tác quản lý chỉ hiển thị khi hệ thống xác nhận bạn là đội trưởng.
            </Text>
          </View>
        ) : null}
        <TeamMembersSection
          key={team.id}
          teamId={team.id}
          currentUserId={user?.id}
          currentUserRole={teamRole}
          onCurrentUserRole={handleCurrentMemberRole}
        />

        {/* 2. TỌA ĐỘ VỊ TRÍ DI QUÂN CỦA ĐỘI */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <MapPin size={20} color={THEME.colors.primary.main} />
            <Text style={styles.cardTitle}>TỌA ĐỘ VỊ TRÍ DI QUÂN CỦA ĐỘI</Text>
          </View>
          <Text style={styles.cardDesc}>
            {isTeamLeader
              ? 'Tọa độ đã ghi nhận chỉ hiển thị với điều phối viên. Đội trưởng có thể gửi GPS hiện tại hoặc ghim vị trí mới; ứng dụng không bật theo dõi nền.'
              : 'Tọa độ đội chỉ hiển thị với điều phối viên có thẩm quyền.'}
          </Text>

          {isTeamLeader && (
            <>
              {isSharingPosition ? (
                <TouchableOpacity
                  style={styles.stopBeaconButton}
                  onPress={() => stopGpsSharing(true)}
                  activeOpacity={0.85}
                >
                  <Radio size={20} color="#FFFFFF" />
                  <Text style={styles.beaconButtonText}>Ngừng phát tín hiệu GPS</Text>
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[styles.beaconButton, isUpdatingPosition && { opacity: 0.7 }]}
                  onPress={handleBroadcastPosition}
                  disabled={isUpdatingPosition}
                  activeOpacity={0.85}
                >
                  {isUpdatingPosition ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <>
                      <Radio size={20} color="#FFFFFF" />
                      <Text style={styles.beaconButtonText}>Phát tín hiệu GPS hiện tại</Text>
                    </>
                  )}
                </TouchableOpacity>
              )}
              {sharingStatusMessage ? (
                <Text style={[styles.memberNote, isSharingPosition && { color: THEME.colors.success.dark, fontStyle: 'normal', fontWeight: '600' }]}>
                  {sharingStatusMessage}
                </Text>
              ) : null}
              <TouchableOpacity
                style={[styles.manualPositionButton, isUpdatingPosition && { opacity: 0.7 }]}
                onPress={() => setShowPositionPicker(true)}
                disabled={isUpdatingPosition}
                activeOpacity={0.85}
              >
                <MapPin size={18} color={THEME.colors.primary.main} />
                <Text style={styles.manualPositionButtonText}>Ghim vị trí đội trên bản đồ</Text>
              </TouchableOpacity>
            </>
          )}
          {teamCoordinatesKey ? (
            <View style={styles.teamPositionInfo}>
              <Text style={styles.teamPositionCoordinates}>
                Đã ghi nhận vị trí hiện tại của đội
              </Text>
              <View style={styles.teamPositionAddressRow}>
                {isResolvingTeamPositionArea ? (
                  <ActivityIndicator size="small" color={THEME.colors.primary.main} />
                ) : (
                  <Compass size={15} color={THEME.colors.primary.main} />
                )}
                <Text style={styles.teamPositionAddressText}>
                  {isResolvingTeamPositionArea
                    ? 'Đang tra cứu tên địa bàn...'
                    : teamPositionArea
                      ? `Địa bàn: ${teamPositionArea}`
                      : 'Chưa tra được tên địa bàn. Tọa độ đội vẫn được hiển thị.'}
                </Text>
              </View>
            </View>
          ) : (
            <Text style={styles.teamPositionUnavailable}>
              {team.position
                ? 'Đội đã ghi nhận vị trí, nhưng tọa độ đã lưu chỉ hiển thị với điều phối viên.'
                : 'Đội chưa có vị trí di chuyển được ghi nhận.'}
            </Text>
          )}
          {teamCoordinatesKey && team.position?.age_s != null ? (
            <Text style={styles.memberNote}>
              Lần cập nhật gần nhất: {team.position.age_s} giây trước · {
                team.position.source === 'MANUAL_PIN'
                  ? 'ghim thủ công'
                  : team.position.source === 'COORDINATOR_REPORTED'
                    ? 'điều phối viên ghi nhận'
                    : 'GPS'
              }
            </Text>
          ) : null}
        </View>

        {/* 3. THỐNG KÊ NHIỆM VỤ ĐƯỢC GIAO */}
        <View style={styles.card}>
          <View style={styles.cardHeaderRow}>
            <ListTodo size={20} color={THEME.colors.primary.main} />
            <Text style={styles.cardTitle}>NHIỆM VỤ CỨU TRỢ CỦA ĐỘI</Text>
          </View>

          <View style={styles.statsGrid}>
            <TouchableOpacity
              style={[styles.statBox, { backgroundColor: THEME.colors.warning.bg }]}
              onPress={() => router.push({ pathname: '/missions', params: { tab: 'OFFERED' } })}
              activeOpacity={0.8}
            >
              <AlertTriangle size={20} color={THEME.colors.warning.main} />
              <Text style={[styles.statNumber, { color: THEME.colors.warning.dark }]}>{offeredCount}</Text>
              <Text style={styles.statLabel}>Mới nhận</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.statBox, { backgroundColor: THEME.colors.primary.bg }]}
              onPress={() => router.push({ pathname: '/missions', params: { tab: 'ACTIVE' } })}
              activeOpacity={0.8}
            >
              <Clock size={20} color={THEME.colors.primary.main} />
              <Text style={[styles.statNumber, { color: THEME.colors.primary.dark }]}>{activeCount}</Text>
              <Text style={styles.statLabel}>Đang thực hiện</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.statBox, { backgroundColor: THEME.colors.success.bg }]}
              onPress={() => router.push({ pathname: '/missions', params: { tab: 'COMPLETED' } })}
              activeOpacity={0.8}
            >
              <CheckCircle2 size={20} color={THEME.colors.success.main} />
              <Text style={[styles.statNumber, { color: THEME.colors.success.dark }]}>{completedCount}</Text>
              <Text style={styles.statLabel}>Hoàn thành</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.viewMissionsBtn}
            onPress={() => router.push('/missions')}
            activeOpacity={0.85}
          >
            <Text style={styles.viewMissionsText}>Mở Danh Sách Nhiệm Vụ Phối Hợp</Text>
            <ChevronRight size={18} color={THEME.colors.primary.main} />
          </TouchableOpacity>
        </View>

      </ScrollView>

      <Modal visible={showTeamProfileModal} transparent animationType="fade" onRequestClose={() => setShowTeamProfileModal(false)}>
        <View style={styles.modalOverlay}>
          <KeyboardAvoidingView style={styles.profileModalBox} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={0}>
            <View style={styles.modalHeaderRow}>
              <Text style={styles.modalTitle}>Chỉnh sửa hồ sơ đội</Text>
            </View>
            <ScrollView
              style={styles.profileFormScroll}
              contentContainerStyle={styles.profileFormContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              showsVerticalScrollIndicator={false}
            >
              <CompactTextInput
                label="Tên đội cứu hộ"
                required
                style={styles.modalInput}
                value={teamNameDraft}
                onChangeText={(value) => {
                  setTeamNameDraft(value);
                  setTeamProfileError(undefined);
                }}
                placeholder="Nhập tên đội"
                placeholderTextColor={THEME.colors.text.muted}
                maxLength={200}
                editable={!isSavingTeamProfile}
              />
              <Text style={styles.skillPickerHeading}>KỸ NĂNG CHUYÊN MÔN</Text>
              {teamSkills.length > 0 ? teamSkills.map((skill) => {
                const selected = teamSkillDraft.includes(skill.code);
                return (
                  <TouchableOpacity
                    key={skill.code}
                    style={[styles.skillOption, selected && styles.skillOptionSelected]}
                    onPress={() => toggleTeamSkill(skill.code)}
                    disabled={isSavingTeamProfile}
                    activeOpacity={0.8}
                  >
                    <View style={[styles.skillCheckbox, selected && styles.skillCheckboxSelected]}>
                      {selected ? <Text style={styles.skillCheckboxMark}>✓</Text> : null}
                    </View>
                    <Text style={[styles.skillOptionText, selected && styles.skillOptionTextSelected]}>
                      {skill.display_name || RESCUE_SKILL_LABELS[skill.code] || skill.code}
                    </Text>
                  </TouchableOpacity>
                );
              }) : (
                <Text style={styles.skillLoadHint}>
                  Chưa tải được danh mục kỹ năng. Bạn vẫn có thể lưu tên đội; danh sách kỹ năng sẽ được giữ nguyên.
                </Text>
              )}
              <FormFieldError message={teamProfileError} />
              <View style={styles.modalButtonRow}>
                <TouchableOpacity
                  style={styles.modalCancelBtn}
                  onPress={() => setShowTeamProfileModal(false)}
                  disabled={isSavingTeamProfile}
                >
                  <Text style={styles.modalCancelText}>Hủy</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.modalSubmitBtn, (isSavingTeamProfile || !teamNameDraft.trim()) && { opacity: 0.5 }]}
                  onPress={handleSaveTeamProfile}
                  disabled={isSavingTeamProfile || !teamNameDraft.trim()}
                >
                  {isSavingTeamProfile
                    ? <ActivityIndicator size="small" color="#FFFFFF" />
                    : <Text style={styles.modalSubmitText}>Lưu hồ sơ đội</Text>}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </KeyboardAvoidingView>
        </View>
      </Modal>
      <LocationPickerModal
        visible={showPositionPicker}
        initialCoordinates={location?.coordinates}
        title="Ghim vị trí đội cứu hộ"
        confirmButtonText="Cập nhật vị trí đội"
        onClose={() => setShowPositionPicker(false)}
        onConfirm={handleManualPositionConfirm}
      />
      {showUserIdModal && user?.id ? (
        <CopyableInfoModal
          visible
          title="Mã ID tình nguyện viên"
          description="Dùng mã tài khoản này để Đội trưởng đội cứu nạn hoặc Ban chỉ huy PCTT ghi danh bạn vào đội cứu hộ cơ động."
          helperText="Chỉ chia sẻ mã này với đơn vị có thẩm quyền ghi danh tình nguyện viên."
          credentials={[
            { key: 'volunteer-account-id', label: 'Mã tài khoản', value: user.id },
          ]}
          onClose={() => setShowUserIdModal(false)}
        />
      ) : null}
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  centerLoading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  loadingText: {
    marginTop: 12,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.secondary,
  },
  logoutBtn: {
    padding: 6,
  },

  // THẺ TÌNH NGUYỆN VIÊN TỰ DO
  volunteerCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  volunteerHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
    paddingBottom: 14,
  },
  volunteerIconBox: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: THEME.colors.primary.bg,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
  },
  volunteerName: {
    fontSize: THEME.typography.fontSizes.base + 1,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  freeBadgeRow: {
    flexDirection: 'row',
    marginTop: 4,
  },
  freeVolunteerBadge: {
    backgroundColor: '#FEF3C7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  freeVolunteerBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#B45309',
  },
  userIdSection: {
    paddingTop: 12,
  },
  userIdRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  userIdLabel: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.colors.text.muted,
    letterSpacing: 0.5,
  },
  userIdValue: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.text.primary,
    marginTop: 2,
    fontFamily: 'monospace',
  },
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: THEME.colors.primary.bg,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    marginLeft: 8,
  },
  copyBtnText: {
    fontSize: 11,
    fontWeight: '700',
    color: THEME.colors.primary.main,
    marginLeft: 4,
  },

  // THÔNG BÁO BIÊN CHẾ
  noticeBox: {
    backgroundColor: '#FFFBEB',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#FDE68A',
  },
  noticeHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  noticeTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#92400E',
    marginLeft: 6,
    letterSpacing: 0.5,
  },
  noticeDesc: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    color: '#78350F',
    lineHeight: 19,
    marginBottom: 8,
  },
  noticeGuidance: {
    fontSize: THEME.typography.fontSizes.xs,
    color: '#92400E',
    lineHeight: 18,
  },

  // DANH SÁCH HOẠT ĐỘNG
  activityItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
  },
  activityIconBox: {
    width: 44,
    height: 44,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  activityTitle: {
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  activityDesc: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    marginTop: 2,
    lineHeight: 16,
  },

  // THẺ ĐỘI CỨU HỘ
  teamCard: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  teamHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
    paddingBottom: 12,
  },
  teamIconBox: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: THEME.colors.primary.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  teamName: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '800',
    color: THEME.colors.text.primary,
    flex: 1,
    marginRight: 6,
  },
  teamKind: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  roleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    borderWidth: 1,
  },
  roleBadgeLeader: {
    backgroundColor: '#FEF3C7',
    borderColor: '#FDE68A',
  },
  roleBadgeMember: {
    backgroundColor: '#EFF6FF',
    borderColor: '#BFDBFE',
  },
  roleBadgeUnknown: {
    backgroundColor: THEME.colors.warning.bg,
    borderColor: THEME.colors.warning.light,
  },
  roleBadgeText: {
    fontSize: 10,
    fontWeight: '700',
  },
  roleBadgeTextLeader: {
    color: '#B45309',
  },
  roleBadgeTextMember: {
    color: '#1D4ED8',
  },
  roleBadgeTextUnknown: {
    color: THEME.colors.warning.dark,
  },
  roleNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: '#EFF6FF',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#BFDBFE',
    padding: 12,
    marginBottom: 14,
  },
  roleNoticeText: {
    flex: 1,
    marginLeft: 8,
    color: THEME.colors.text.secondary,
    fontSize: THEME.typography.fontSizes.xs,
    lineHeight: 18,
  },
  skillsSection: {
    marginTop: 10,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
  },
  skillsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  skillsTitle: {
    fontSize: 10,
    fontWeight: '800',
    color: THEME.colors.text.muted,
    marginLeft: 6,
    letterSpacing: 0.5,
  },
  skillsList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  skillChip: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  skillChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#1D4ED8',
  },
  availabilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 12,
  },
  availTitle: {
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  availSubtitle: {
    fontSize: 11,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  availabilityValue: {
    color: THEME.colors.text.primary,
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '700',
  },
  statusTagReadonly: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
  },
  statusTagTextReadonly: {
    fontSize: 11,
    fontWeight: '700',
  },
  memberNote: {
    fontSize: 10,
    color: THEME.colors.text.muted,
    fontStyle: 'italic',
    marginTop: 6,
  },
  profileEditButton: {
    alignSelf: 'flex-start',
    borderRadius: 9,
    borderWidth: 1,
    borderColor: THEME.colors.primary.main,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 10,
  },
  profileEditButtonText: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },

  // THẺ CHUNG
  card: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardTitle: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '800',
    color: THEME.colors.text.secondary,
    letterSpacing: 0.5,
    marginLeft: 6,
  },
  cardDesc: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    lineHeight: 18,
    marginBottom: 12,
  },
  teamPositionInfo: {
    backgroundColor: THEME.colors.primary.bg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    padding: 12,
    marginBottom: 8,
  },
  teamPositionCoordinates: {
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  teamPositionAddressRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 7,
  },
  teamPositionAddressText: {
    flex: 1,
    marginLeft: 7,
    color: THEME.colors.primary.dark,
    fontSize: THEME.typography.fontSizes.xs,
    lineHeight: 18,
  },
  teamPositionUnavailable: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.muted,
    fontStyle: 'italic',
    marginBottom: 8,
  },
  beaconButton: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.primary.main,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    ...THEME.shadows.md,
  },
  stopBeaconButton: {
    flexDirection: 'row',
    backgroundColor: THEME.colors.emergency.main,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    ...THEME.shadows.md,
  },
  beaconButtonText: {
    color: '#FFFFFF',
    fontWeight: '700',
    fontSize: THEME.typography.fontSizes.sm,
    marginLeft: 8,
  },
  manualPositionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 46,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: THEME.colors.primary.main,
    marginTop: 10,
  },
  manualPositionButtonText: {
    color: THEME.colors.primary.main,
    fontWeight: '700',
    fontSize: THEME.typography.fontSizes.sm,
    marginLeft: 8,
  },
  teamPositionSyncedBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F8FAFC',
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  teamPositionSyncedText: {
    fontSize: 11,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
    marginLeft: 8,
    flex: 1,
  },
  statsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 6,
    marginBottom: 14,
  },
  statBox: {
    flex: 1,
    padding: 12,
    borderRadius: 12,
    alignItems: 'center',
    marginHorizontal: 4,
  },
  statNumber: {
    fontSize: THEME.typography.fontSizes.xl,
    fontWeight: '900',
    marginTop: 4,
  },
  statLabel: {
    fontSize: 10,
    fontWeight: '700',
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  viewMissionsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    backgroundColor: THEME.colors.primary.bg,
    borderRadius: 10,
  },
  viewMissionsText: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '700',
    color: THEME.colors.primary.main,
    marginRight: 4,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalBox: {
    width: '100%',
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 16,
    padding: 20,
    ...THEME.shadows.md,
  },
  profileModalBox: {
    width: '100%',
    maxHeight: '88%',
    flexShrink: 1,
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 16,
    padding: 20,
    ...THEME.shadows.md,
  },
  profileFormScroll: {
    flexShrink: 1,
    minHeight: 0,
  },
  profileFormContent: {
    paddingBottom: 8,
  },
  modalHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  modalTitle: {
    fontSize: THEME.typography.fontSizes.base,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  modalSubtitle: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    lineHeight: 18,
    marginBottom: 14,
  },
  modalInput: {
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: THEME.typography.fontSizes.sm,
    color: THEME.colors.text.primary,
    marginBottom: 16,
  },
  modalButtonRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 10,
  },
  modalCancelBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: THEME.colors.surface.border,
  },
  modalCancelText: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
  },
  modalSubmitBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: THEME.colors.primary.main,
  },
  modalSubmitText: {
    fontSize: THEME.typography.fontSizes.xs + 1,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  skillPickerHeading: {
    color: THEME.colors.text.secondary,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.4,
    marginBottom: 8,
  },
  skillOption: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 9,
    paddingHorizontal: 10,
    marginBottom: 6,
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  skillOptionSelected: {
    backgroundColor: THEME.colors.primary.bg,
    borderColor: THEME.colors.primary.main,
  },
  skillCheckbox: {
    width: 20,
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 5,
    borderWidth: 1,
    borderColor: THEME.colors.text.muted,
    marginRight: 10,
  },
  skillCheckboxSelected: {
    backgroundColor: THEME.colors.primary.main,
    borderColor: THEME.colors.primary.main,
  },
  skillCheckboxMark: {
    color: '#FFFFFF',
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '800',
  },
  skillOptionText: {
    flex: 1,
    fontSize: THEME.typography.fontSizes.xs + 1,
    color: THEME.colors.text.primary,
  },
  skillOptionTextSelected: {
    fontWeight: '700',
    color: THEME.colors.primary.dark,
  },
  skillLoadHint: {
    color: THEME.colors.text.secondary,
    fontSize: THEME.typography.fontSizes.xs,
    lineHeight: 18,
    paddingVertical: 8,
  },
  teamPlainHeader: {
    marginBottom: 10,
  },
  teamRolePill: {
    alignSelf: 'flex-start',
    backgroundColor: THEME.colors.primary.bg,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    marginBottom: 6,
  },
  teamRolePillText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: THEME.colors.primary.dark,
    letterSpacing: 0.4,
  },
  teamPlainTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  teamPlainSub: {
    fontSize: 12.5,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
});
