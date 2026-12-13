import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Alert } from '../../../components/common/AppAlert';
import { ChevronDown, ChevronRight, Plus, RefreshCw, Search, UserMinus, Users, X } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ResponseApi } from '../../../api/responseApi';
import { CompactTextInput } from '../../../components/common/CompactTextInput';
import { useKeyboardHeight } from '../../../hooks/useKeyboardHeight';
import { getApiErrorMessage, isApiErrorCode, MobileApiError } from '../../../api/client';
import type { TeamMember, TeamMemberCandidate, TeamMembersPage } from '../../../types/api';
import { THEME } from '../../../constants/theme';
import { MOBILE_PAGE_SIZE } from '../../../components/common/ListPaginationFooter';
import type { TeamMembershipRole } from '../utils/teamMembershipRole';

const roleLabels = { LEADER: 'Đội trưởng', MEMBER: 'Thành viên' } as const;

const formatMemberJoinDate = (joinedAt: string): string => {
  const date = new Date(joinedAt);
  if (!Number.isFinite(date.getTime())) return 'Chưa có thông tin';

  return date.toLocaleString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

interface TeamMembersSectionProps {
  teamId: string;
  currentUserId?: string;
  currentUserRole: TeamMembershipRole;
  onCurrentUserRole: (role: TeamMembershipRole) => void;
}

export const TeamMembersSection: React.FC<TeamMembersSectionProps> = ({
  teamId,
  currentUserId,
  currentUserRole,
  onCurrentUserRole,
}) => {
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const [members, setMembers] = useState<TeamMember[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [memberPermissionsLoaded, setMemberPermissionsLoaded] = useState(false);
  const [membersMore, setMembersMore] = useState(false);
  const [membersCursor, setMembersCursor] = useState<string>();
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [loadingMoreMembers, setLoadingMoreMembers] = useState(false);
  const [membersError, setMembersError] = useState<string | null>(null);
  const [membersErrorDiagnostic, setMembersErrorDiagnostic] = useState<string | null>(null);
  const [viewingMember, setViewingMember] = useState<TeamMember | null>(null);
  const [pickerVisible, setPickerVisible] = useState(false);
  const [query, setQuery] = useState('');
  const [searchRetry, setSearchRetry] = useState(0);
  const [candidates, setCandidates] = useState<TeamMemberCandidate[]>([]);
  const [candidateCursor, setCandidateCursor] = useState<string>();
  const [candidatesMore, setCandidatesMore] = useState(false);
  const [searching, setSearching] = useState(false);
  const [loadingMoreCandidates, setLoadingMoreCandidates] = useState(false);
  const [candidateError, setCandidateError] = useState<string | null>(null);
  const [selected, setSelected] = useState<TeamMemberCandidate | null>(null);
  const [adding, setAdding] = useState(false);
  const [removingUserId, setRemovingUserId] = useState<string | null>(null);
  const searchSequence = useRef(0);
  const canManageMembers = memberPermissionsLoaded
    ? canManage
    : currentUserRole !== 'MEMBER';

  const reportCurrentUserRole = useCallback(async (initialPage: TeamMembersPage) => {
    if (!currentUserId) {
      onCurrentUserRole('UNKNOWN');
      return;
    }

    let page = initialPage;
    while (true) {
      const currentMember = page.items.find((member) => member.user_id === currentUserId);
      if (currentMember) {
        onCurrentUserRole(currentMember.member_role);
        return;
      }
      if (!page.more || !page.cursor) {
        onCurrentUserRole('UNKNOWN');
        return;
      }
      page = await ResponseApi.getTeamMembers(teamId, 100, page.cursor);
    }
  }, [currentUserId, onCurrentUserRole, teamId]);

  const loadMembers = useCallback(async (cursor?: string, append = false) => {
    if (append) setLoadingMoreMembers(true);
    else {
      setLoadingMembers(true);
      setMembersError(null);
      setMembersErrorDiagnostic(null);
    }
    try {
      const page: TeamMembersPage = await ResponseApi.getTeamMembers(teamId, MOBILE_PAGE_SIZE, cursor);
      setMembers((current) => append
        ? [...current, ...page.items.filter((item) => !current.some((old) => old.user_id === item.user_id))]
        : page.items);
      setCanManage(page.can_manage_members);
      setMemberPermissionsLoaded(true);
      setMembersMore(page.more);
      setMembersCursor(page.cursor);
      if (!append) {
        void reportCurrentUserRole(page).catch(() => {
          // Giữ vai trò chưa xác định nếu không đọc được các trang thành viên tiếp theo.
        });
      }
    } catch (error) {
      if (!append) {
        if (__DEV__) {
          const apiError = error instanceof MobileApiError ? error : undefined;
          setMembersErrorDiagnostic([
            `Mã lỗi: ${apiError?.code ?? 'UNKNOWN'}`,
            apiError?.status ? `HTTP ${apiError.status}` : null,
            apiError?.correlationId ? `Mã truy vết: ${apiError.correlationId}` : null,
          ].filter(Boolean).join(' · '));
          console.warn('[TEAM_MEMBERS_LIST_FAILED]', {
            code: apiError?.code ?? 'UNKNOWN',
            status: apiError?.status ?? null,
            correlation_id: apiError?.correlationId ?? null,
          });
        }
        setMembersError(isApiErrorCode(error, 'NOT_FOUND')
          ? 'Chưa tải được danh sách thành viên của đội. Vui lòng thử lại sau hoặc liên hệ Ban điều phối.'
          : getApiErrorMessage(error, 'Không thể tải danh sách thành viên.'));
      }
    } finally {
      setLoadingMembers(false);
      setLoadingMoreMembers(false);
    }
  }, [reportCurrentUserRole, teamId]);

  useEffect(() => {
    const timer = setTimeout(() => void loadMembers(), 0);
    return () => clearTimeout(timer);
  }, [loadMembers]);

  useEffect(() => {
    const term = query.trim();
    const sequence = ++searchSequence.current;
    const shouldSearch = pickerVisible && term.length <= 64;
    const timer = setTimeout(() => {
      if (!shouldSearch) {
        setSearching(false);
        return;
      }
      setSearching(true);
      ResponseApi.searchTeamMemberCandidates(teamId, term, MOBILE_PAGE_SIZE)
        .then((page) => {
          if (sequence !== searchSequence.current) return;
          setCandidates(page.items);
          setCandidateCursor(page.cursor);
          setCandidatesMore(page.more);
        })
        .catch((error) => {
          if (sequence === searchSequence.current) {
            setCandidateError(getApiErrorMessage(error, 'Không thể tìm tài khoản. Vui lòng thử lại.'));
          }
        })
        .finally(() => {
          if (sequence === searchSequence.current) setSearching(false);
        });
    }, term.length === 0 ? 0 : 350);
    return () => clearTimeout(timer);
  }, [pickerVisible, query, searchRetry, teamId]);

  const handleQueryChange = (value: string) => {
    searchSequence.current += 1;
    setQuery(value);
    setCandidates([]);
    setCandidateCursor(undefined);
    setCandidatesMore(false);
    setLoadingMoreCandidates(false);
    setSelected(null);
    setCandidateError(null);
    setSearching(false);
  };

  const loadMoreCandidates = async () => {
    if (!candidateCursor || !candidatesMore || searching || loadingMoreCandidates) return;
    const sequence = searchSequence.current;
    setLoadingMoreCandidates(true);
    setCandidateError(null);
    try {
      const page = await ResponseApi.searchTeamMemberCandidates(teamId, query.trim(), MOBILE_PAGE_SIZE, candidateCursor);
      if (sequence !== searchSequence.current) return;
      setCandidates((current) => [
        ...current,
        ...page.items.filter((item) => !current.some((old) => old.user_id === item.user_id)),
      ]);
      setCandidateCursor(page.cursor);
      setCandidatesMore(page.more);
    } catch (error) {
      if (sequence === searchSequence.current) {
        setCandidateError(getApiErrorMessage(error, 'Không thể tải thêm kết quả. Vui lòng thử lại.'));
      }
    } finally {
      if (sequence === searchSequence.current) setLoadingMoreCandidates(false);
    }
  };

  const closePicker = () => {
    searchSequence.current += 1;
    setPickerVisible(false);
    setSearching(false);
    setQuery('');
    setCandidates([]);
    setCandidateCursor(undefined);
    setCandidatesMore(false);
    setCandidateError(null);
    setSelected(null);
  };

  const addSelectedMember = async () => {
    if (!selected || adding) return;
    setAdding(true);
    try {
      const result = await ResponseApi.addTeamMember(teamId, selected.user_id);
      const name = selected.display_name;
      if (result?.outcome === 'INVITED' || selected.candidate_kind === 'CITIZEN') {
        setCandidates((current) =>
          current.map((c) => c.user_id === selected.user_id ? { ...c, pending_invitation: true } : c),
        );
        setSelected(null);
        Alert.alert('Đã gửi lời mời', `Đã gửi lời mời gia nhập đội tới ${name}. Khi họ đồng ý trong mục Thông báo, tài khoản sẽ được cấp quyền Tình nguyện viên và gia nhập đội.`);
      } else {
        closePicker();
        await loadMembers();
        Alert.alert('Đã thêm thành viên', `${name} đã được thêm vào đội.`);
      }
    } catch (error) {
      if (isApiErrorCode(error, 'USER_IN_OTHER_TEAM')) {
        setCandidateError('Tài khoản này vừa tham gia đội khác. Hãy tìm lại danh sách thành viên.');
      } else if (isApiErrorCode(error, 'STATE_TRANSITION_INVALID')) {
        setCandidateError('Tài khoản này hiện không hoạt động. Hãy tìm lại danh sách thành viên.');
      } else {
        setCandidateError(getApiErrorMessage(error, 'Không thể thêm thành viên. Vui lòng thử lại.'));
      }
      await loadMembers();
    } finally {
      setAdding(false);
    }
  };

  const confirmRemoveMember = (member: TeamMember) => {
    if (!canManageMembers || member.member_role === 'LEADER' || removingUserId) return;

    Alert.alert(
      'Xác nhận gỡ thành viên',
      `Gỡ ${member.display_name} khỏi đội cứu hộ?`,
      [
        { text: 'Hủy', style: 'cancel' },
        {
          text: 'Gỡ thành viên',
          style: 'destructive',
          onPress: () => {
            void (async () => {
              setRemovingUserId(member.user_id);
              try {
                await ResponseApi.removeTeamMember(teamId, member.user_id);
                await loadMembers();
                Alert.alert('Đã gỡ thành viên', `${member.display_name} đã được gỡ khỏi đội.`);
              } catch (error) {
                const message = isApiErrorCode(error, 'LEADER_REQUIRED')
                  ? 'Không thể gỡ đội trưởng hiện tại.'
                  : getApiErrorMessage(error, 'Không thể gỡ thành viên. Vui lòng thử lại.');
                Alert.alert('Không thể gỡ thành viên', message);
                await loadMembers();
              } finally {
                setRemovingUserId(null);
              }
            })();
          },
        },
      ]
    );
  };

  const openPicker = () => {
    searchSequence.current += 1;
    setQuery('');
    setCandidates([]);
    setCandidateCursor(undefined);
    setCandidatesMore(false);
    setCandidateError(null);
    setSelected(null);
    setSearching(false);
    setPickerVisible(true);
  };

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Users size={20} color={THEME.colors.primary.main} />
          <Text style={styles.title}>THÀNH VIÊN ĐỘI</Text>
        </View>
        <TouchableOpacity
          onPress={() => void loadMembers()}
          disabled={loadingMembers}
          accessibilityRole="button"
          accessibilityLabel="Tải lại danh sách thành viên"
          style={styles.iconButton}
        >
          <RefreshCw size={17} color={THEME.colors.primary.main} />
        </TouchableOpacity>
      </View>

      {loadingMembers ? (
        <View style={styles.stateRow}>
          <ActivityIndicator size="small" color={THEME.colors.primary.main} />
          <Text style={styles.stateText}>Đang tải danh sách thành viên…</Text>
        </View>
      ) : membersError ? (
        <View style={styles.stateBlock}>
          <Text style={styles.errorText}>{membersError}</Text>
          {__DEV__ && membersErrorDiagnostic ? (
            <Text style={styles.errorDiagnostic}>{membersErrorDiagnostic}</Text>
          ) : null}
          <TouchableOpacity style={styles.smallAction} onPress={() => void loadMembers()} accessibilityRole="button">
            <Text style={styles.smallActionText}>Thử lại</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          {members.length === 0 ? (
            <Text style={styles.stateText}>Đội hiện chưa có thành viên.</Text>
          ) : members.map((member) => (
            <View key={member.user_id} style={styles.memberRow}>
              <TouchableOpacity
                style={styles.memberDetailsButton}
                onPress={() => setViewingMember(member)}
                activeOpacity={0.7}
                accessibilityRole="button"
                accessibilityLabel={`Xem thông tin thành viên ${member.display_name}`}
                accessibilityHint="Mở vai trò, mã tài khoản và thời điểm tham gia đội."
              >
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>{member.display_name.slice(0, 1).toLocaleUpperCase('vi')}</Text>
                </View>
                <View style={styles.memberIdentity}>
                  <Text style={styles.memberName} numberOfLines={1}>{member.display_name}</Text>
                  <Text style={styles.memberDate}>Tham gia {new Date(member.joined_at).toLocaleDateString('vi-VN')}</Text>
                </View>
                <Text style={[styles.role, member.member_role === 'LEADER' && styles.leaderRole]}>
                  {roleLabels[member.member_role]}
                </Text>
                <ChevronRight size={16} color={THEME.colors.text.muted} />
              </TouchableOpacity>
              {canManageMembers && member.member_role !== 'LEADER' ? (
                <TouchableOpacity
                  style={styles.removeButton}
                  onPress={() => confirmRemoveMember(member)}
                  disabled={removingUserId !== null}
                  accessibilityRole="button"
                  accessibilityLabel={`Gỡ ${member.display_name} khỏi đội`}
                >
                  {removingUserId === member.user_id ? (
                    <ActivityIndicator size="small" color={THEME.colors.emergency.main} />
                  ) : (
                    <UserMinus size={17} color={THEME.colors.emergency.main} />
                  )}
                </TouchableOpacity>
              ) : null}
            </View>
          ))}

          {membersMore && membersCursor ? (
            <TouchableOpacity
              style={styles.moreButton}
              onPress={() => void loadMembers(membersCursor, true)}
              disabled={loadingMoreMembers}
              accessibilityRole="button"
            >
              {loadingMoreMembers ? <ActivityIndicator size="small" color={THEME.colors.primary.main} /> : <ChevronDown size={16} color={THEME.colors.primary.main} />}
              <Text style={styles.moreText}>{loadingMoreMembers ? 'Đang tải…' : 'Tải thêm thành viên'}</Text>
            </TouchableOpacity>
          ) : null}
        </>
      )}

      {canManageMembers ? (
        <TouchableOpacity style={styles.addButton} onPress={openPicker} accessibilityRole="button">
          <Plus size={18} color="#FFFFFF" />
          <Text style={styles.addButtonText}>Thêm thành viên</Text>
        </TouchableOpacity>
      ) : null}

      <Modal visible={pickerVisible} animationType="slide" onRequestClose={closePicker}>
        <KeyboardAvoidingView
          style={[
            styles.modal,
            {
              paddingTop: Math.max(insets.top, 16) + 8,
              paddingBottom:
                Platform.OS === 'android' && keyboardHeight > 0
                  ? keyboardHeight + 16
                  : Math.max(insets.bottom, 16) + 12,
            },
          ]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={0}
        >
          <View style={styles.modalHeader}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>Thêm thành viên vào đội</Text>
              <Text style={styles.modalSubtitle}>Hiển thị Tình nguyện viên và Công dân chưa vào đội. Công dân sẽ nhận lời mời qua Thông báo.</Text>
            </View>
            <TouchableOpacity onPress={closePicker} style={styles.iconButton} accessibilityRole="button" accessibilityLabel="Đóng danh sách chọn">
              <X size={20} color={THEME.colors.text.secondary} />
            </TouchableOpacity>
          </View>

          <View style={styles.searchBox}>
            <Search size={18} color={THEME.colors.text.muted} />
            <CompactTextInput
              label="Tìm thành viên"
              containerStyle={{ flex: 1 }}
              outlined={false}
              value={query}
              onChangeText={handleQueryChange}
              placeholder="Tìm theo tên hoặc tên đăng nhập (để trống xem tất cả)"
              placeholderTextColor={THEME.colors.text.muted}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              maxLength={64}
              accessibilityLabel="Tìm tài khoản theo tên hoặc tên đăng nhập"
              style={[styles.searchInput, { flex: 0 }]}
            />
          </View>

          {candidateError ? (
            <View style={styles.inlineError}>
              <Text style={styles.errorText}>{candidateError}</Text>
              <TouchableOpacity
                onPress={() => {
                  setCandidateError(null);
                  setSearchRetry((value) => value + 1);
                }}
                accessibilityRole="button"
              >
                <Text style={styles.smallActionText}>Thử lại</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          {searching && candidates.length === 0 ? (
            <View style={styles.stateRow}>
              <ActivityIndicator size="small" color={THEME.colors.primary.main} />
              <Text style={styles.stateText}>Đang tìm tài khoản…</Text>
            </View>
          ) : null}

          <FlatList
            style={styles.candidateList}
            data={candidates}
            keyExtractor={(item) => item.user_id}
            keyboardShouldPersistTaps="handled"
            renderItem={({ item }) => {
              const isSelected = selected?.user_id === item.user_id;
              const isCitizen = item.candidate_kind === 'CITIZEN';
              const invited = Boolean(item.pending_invitation);
              return (
                <TouchableOpacity
                  style={[styles.candidateRow, isSelected && styles.selectedCandidate, invited && { opacity: 0.6 }]}
                  disabled={invited}
                  onPress={() => !invited && setSelected(isSelected ? null : item)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected, disabled: invited }}
                >
                  <View style={styles.memberIdentity}>
                    <Text style={styles.memberName} numberOfLines={1}>{item.display_name}</Text>
                    <Text style={styles.memberDate}>
                      {/^g_[0-9a-f]{24}$/i.test(item.username) ? 'Đăng nhập Google' : `@${item.username}`} · {isCitizen ? 'Công dân' : 'Tình nguyện viên'}{invited ? ' · Đã gửi lời mời' : ''}
                    </Text>
                  </View>
                  <View style={[styles.radio, isSelected && styles.radioSelected]}>
                    {isSelected ? <View style={styles.radioDot} /> : null}
                  </View>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              !searching && !candidateError ? (
                <Text style={styles.stateText}>
                  {candidatesMore
                    ? 'Trang này chưa có tài khoản phù hợp. Tải thêm kết quả để xem tiếp.'
                    : 'Không tìm thấy tình nguyện viên hoặc công dân chưa tham gia đội.'}
                </Text>
              ) : undefined
            }
            ListFooterComponent={candidatesMore ? (
              <TouchableOpacity style={styles.moreButton} onPress={() => void loadMoreCandidates()} disabled={loadingMoreCandidates || searching} accessibilityRole="button">
                {loadingMoreCandidates ? <ActivityIndicator size="small" color={THEME.colors.primary.main} /> : <ChevronDown size={16} color={THEME.colors.primary.main} />}
                <Text style={styles.moreText}>{loadingMoreCandidates ? 'Đang tải…' : 'Tải thêm kết quả'}</Text>
              </TouchableOpacity>
            ) : undefined}
          />

          {selected ? (
            <TouchableOpacity style={[styles.addButton, adding && styles.disabledButton]} onPress={() => void addSelectedMember()} disabled={adding} accessibilityRole="button">
              {adding ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Plus size={18} color="#FFFFFF" />}
              <Text style={styles.addButtonText}>
                {adding
                  ? (selected.candidate_kind === 'CITIZEN' ? 'Đang gửi lời mời…' : 'Đang thêm…')
                  : (selected.candidate_kind === 'CITIZEN'
                    ? `Gửi lời mời tới ${selected.display_name}`
                    : `Thêm ${selected.display_name}`)}
              </Text>
            </TouchableOpacity>
          ) : null}
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={viewingMember !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setViewingMember(null)}
      >
        <View style={styles.memberDetailOverlay}>
          {viewingMember ? (
            <View style={styles.memberDetailCard} accessibilityViewIsModal>
              <View style={styles.memberDetailHeader}>
                <Text style={styles.memberDetailTitle}>Thông tin thành viên</Text>
                <TouchableOpacity
                  onPress={() => setViewingMember(null)}
                  style={styles.iconButton}
                  accessibilityRole="button"
                  accessibilityLabel="Đóng thông tin thành viên"
                >
                  <X size={20} color={THEME.colors.text.secondary} />
                </TouchableOpacity>
              </View>

              <View style={styles.memberDetailProfile}>
                <View style={styles.memberDetailAvatar}>
                  <Text style={styles.memberDetailAvatarText}>
                    {viewingMember.display_name.slice(0, 1).toLocaleUpperCase('vi')}
                  </Text>
                </View>
                <Text style={styles.memberDetailName}>{viewingMember.display_name}</Text>
                <Text style={[styles.role, styles.memberDetailRole, viewingMember.member_role === 'LEADER' && styles.leaderRole]}>
                  {roleLabels[viewingMember.member_role]}
                </Text>
              </View>

              <View style={styles.memberDetailField}>
                <Text style={styles.memberDetailLabel}>Mã tài khoản</Text>
                <Text style={styles.memberDetailValue}>{viewingMember.user_id}</Text>
              </View>
              <View style={styles.memberDetailField}>
                <Text style={styles.memberDetailLabel}>Tham gia đội lúc</Text>
                <Text style={styles.memberDetailValue}>{formatMemberJoinDate(viewingMember.joined_at)}</Text>
              </View>
            </View>
          ) : null}
        </View>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 16,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: THEME.colors.text.primary, fontSize: 14, fontWeight: '800' },
  iconButton: { padding: 8, borderRadius: 8, backgroundColor: THEME.colors.primary.bg },
  stateRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10 },
  stateBlock: { alignItems: 'flex-start', paddingVertical: 8 },
  stateText: { color: THEME.colors.text.secondary, fontSize: 14, paddingVertical: 10 },
  errorText: { color: THEME.colors.emergency.dark, fontSize: 14, flex: 1 },
  errorDiagnostic: { color: THEME.colors.text.muted, fontSize: 11, paddingTop: 5 },
  smallAction: { marginTop: 8, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 8, backgroundColor: THEME.colors.primary.bg },
  smallActionText: { color: THEME.colors.primary.dark, fontSize: 13, fontWeight: '700' },
  memberRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderTopWidth: 1, borderTopColor: THEME.colors.surface.border, gap: 10 },
  memberDetailsButton: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 2 },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: THEME.colors.primary.bg, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: THEME.colors.primary.dark, fontWeight: '800' },
  memberIdentity: { flex: 1, minWidth: 0 },
  memberName: { color: THEME.colors.text.primary, fontSize: 14, fontWeight: '700' },
  memberDate: { color: THEME.colors.text.muted, fontSize: 12, marginTop: 3 },
  role: { color: THEME.colors.text.secondary, backgroundColor: THEME.colors.surface.background, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 7, fontSize: 11, fontWeight: '700' },
  leaderRole: { color: THEME.colors.primary.dark, backgroundColor: THEME.colors.primary.bg },
  removeButton: { width: 36, height: 36, borderRadius: 8, backgroundColor: THEME.colors.emergency.bg, alignItems: 'center', justifyContent: 'center' },
  moreButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 12 },
  moreText: { color: THEME.colors.primary.dark, fontSize: 13, fontWeight: '700' },
  addButton: { minHeight: 46, marginTop: 12, borderRadius: 10, backgroundColor: THEME.colors.primary.main, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 12 },
  addButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  disabledButton: { opacity: 0.65 },
  modal: { flex: 1, paddingTop: 50, paddingHorizontal: 18, paddingBottom: 22, backgroundColor: THEME.colors.surface.background },
  modalHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, marginBottom: 18 },
  modalTitle: { fontSize: 20, color: THEME.colors.text.primary, fontWeight: '800' },
  modalSubtitle: { fontSize: 13, color: THEME.colors.text.secondary, marginTop: 5 },
  searchBox: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 12, backgroundColor: '#FFFFFF', borderRadius: 10, borderWidth: 1, borderColor: THEME.colors.surface.border, marginBottom: 10 },
  searchInput: { flex: 1, minHeight: 44, color: THEME.colors.text.primary, fontSize: 15 },
  inlineError: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderRadius: 8, backgroundColor: THEME.colors.emergency.bg, marginBottom: 8 },
  candidateRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, borderRadius: 10, borderBottomWidth: 1, borderBottomColor: THEME.colors.surface.border },
  candidateList: { flex: 1 },
  selectedCandidate: { backgroundColor: THEME.colors.primary.bg },
  radio: { width: 21, height: 21, borderRadius: 11, borderWidth: 2, borderColor: THEME.colors.surface.divider, alignItems: 'center', justifyContent: 'center' },
  radioSelected: { borderColor: THEME.colors.primary.main },
  radioDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: THEME.colors.primary.main },
  memberDetailOverlay: { flex: 1, justifyContent: 'center', paddingHorizontal: 20, backgroundColor: 'rgba(15, 23, 42, 0.48)' },
  memberDetailCard: { backgroundColor: THEME.colors.surface.card, borderRadius: 18, padding: 20, borderWidth: 1, borderColor: THEME.colors.surface.border, ...THEME.shadows.sm },
  memberDetailHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  memberDetailTitle: { flex: 1, color: THEME.colors.text.primary, fontSize: 18, fontWeight: '800' },
  memberDetailProfile: { alignItems: 'center', paddingVertical: 18, gap: 8 },
  memberDetailAvatar: { width: 58, height: 58, borderRadius: 29, backgroundColor: THEME.colors.primary.bg, alignItems: 'center', justifyContent: 'center' },
  memberDetailAvatarText: { color: THEME.colors.primary.dark, fontSize: 22, fontWeight: '800' },
  memberDetailName: { maxWidth: '100%', color: THEME.colors.text.primary, fontSize: 18, fontWeight: '800', textAlign: 'center' },
  memberDetailRole: { alignSelf: 'center' },
  memberDetailField: { padding: 12, borderRadius: 10, backgroundColor: THEME.colors.surface.background, marginTop: 8 },
  memberDetailLabel: { color: THEME.colors.text.muted, fontSize: 12, fontWeight: '600', marginBottom: 4 },
  memberDetailValue: { color: THEME.colors.text.primary, fontSize: 13, fontWeight: '700', flexShrink: 1 },
});
