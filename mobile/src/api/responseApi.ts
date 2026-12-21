import { apiClient } from './client';
import { evidenceForm } from './evidenceForm';
import {
  CreateSOSPayload,
  CreateProxySOSPayload,
  CreateSOSResponse,
  RequestTrackingDetail,
  ReporterOutcome,
  MyRequestItem,
  Mission,
  MissionDetail,
  MissionProgressTarget,
  MissionRouteView,
  MissionRouteActionPayload,
  RescueTeam,
  RescueTeamDetail,
  GeoLocation,
  ReporterEventPage,
  EvidenceDownload,
  CollectionPage,
  PublicCampaign,
  NoticeItem,
  TeamMemberItem,
  TeamSkillOption,
  TeamMemberCandidate,
  TeamMembersPage,
  WeatherPointForecast,
  WeatherSnapshot,
  RequestStatus,
  MissionStatus,
  RequestSupplementPayload,
  RequestReportUpdatePayload,
  RequestEvidenceReference,
} from '../types/api';
import { generateUUID } from '../utils/secureStore';

export const ResponseApi = {
  async incidentCategories() {
    return (await apiClient.get<{ items: { code: string; display_name: string }[] }>('/response/incident-categories')).data;
  },

  // === GỬI YÊU CẦU CỨU NẠN (INTAKE) ===

  // 1. Gửi SOS cho bản thân / tại chỗ (Hỗ trợ Khách hoặc Đã đăng nhập)
  async createSelfSOS(
    payload: CreateSOSPayload,
    trackingSecret: string | undefined,
    idempotencyKey: string
  ): Promise<CreateSOSResponse> {
    const headers: Record<string, string> = { 'Idempotency-Key': idempotencyKey };
    if (trackingSecret) headers['X-Tracking-Secret'] = trackingSecret;
    const response = await apiClient.post<CreateSOSResponse>('/response/requests', payload, {
      headers,
    });
    return response.data;
  },

  // 2. Báo cứu hộ cho người thân từ xa (Yêu cầu đăng nhập tài khoản)
  async createProxySOS(payload: CreateProxySOSPayload, idempotencyKey?: string): Promise<CreateSOSResponse> {
    const response = await apiClient.post<CreateSOSResponse>('/response/requests/proxy', payload, {
      headers: {
        'Idempotency-Key': idempotencyKey || generateUUID(),
      },
    });
    return response.data;
  },

  // === TRA CỨU TIẾN ĐỘ & BỔ SUNG THÔNG TIN ===

  // Tra cứu chi tiết yêu cầu bằng mã theo dõi
  async trackRequest(trackingCode: string): Promise<RequestTrackingDetail> {
    const response = await apiClient.get<RequestTrackingDetail>('/response/requests/track', {
      headers: { 'X-Tracking-Code': trackingCode },
    });
    return response.data;
  },

  async reportOutcome(requestId: string, trackingCode: string, outcome: ReporterOutcome, key: string): Promise<void> {
    await apiClient.post(`/response/requests/${requestId}/reporter-outcome`, { outcome }, {
      headers: { 'X-Tracking-Code': trackingCode, 'Idempotency-Key': key },
    });
  },

  // Bổ sung thông tin cho yêu cầu cứu hộ đang xử lý
  async supplementRequest(
    requestId: string,
    payload: RequestSupplementPayload,
    trackingCode?: string,
    idempotencyKey?: string
  ): Promise<any> {
    const headers: Record<string, string> = {
      'Idempotency-Key': idempotencyKey || generateUUID(),
    };
    if (trackingCode) {
      headers['X-Tracking-Code'] = trackingCode;
    }

    const response = await apiClient.post(`/response/requests/${requestId}/supplements`, payload, {
      headers,
    });
    return response.data;
  },

  // Update supplied SOS facts before verification; omitted facts stay unchanged.
  async updateReport(
    requestId: string,
    payload: RequestReportUpdatePayload,
    trackingCode?: string,
    idempotencyKey?: string,
  ): Promise<{ id: string; version: number }> {
    const headers: Record<string, string> = {
      'Idempotency-Key': idempotencyKey || generateUUID(),
    };
    if (trackingCode) headers['X-Tracking-Code'] = trackingCode;
    const response = await apiClient.put<{ id: string; version: number }>(
      `/response/requests/${requestId}/report`,
      payload,
      { headers },
    );
    return response.data;
  },

  // Danh sách và tìm kiếm yêu cầu cứu trợ của tài khoản đã đăng nhập.
  async getMyRequests(
    limit = 50,
    cursor?: string,
    q?: string,
    status?: RequestStatus,
  ): Promise<{ items: MyRequestItem[]; more: boolean; cursor?: string }> {
    const params: Record<string, any> = { limit };
    if (cursor) params.cursor = cursor;
    if (status) params.status = status;
    if (q) {
      const response = await apiClient.post<{ items: MyRequestItem[]; more: boolean; cursor?: string }>(
        '/response/requests/mine/search', { ...params, q }
      );
      return response.data;
    }
    const response = await apiClient.get<{ items: MyRequestItem[]; more: boolean; cursor?: string }>('/response/requests/mine', {
      params,
    });
    return response.data;
  },

  // Gắn yêu cầu cứu trợ ẩn danh vào tài khoản công dân đã đăng nhập (POST /response/requests/claim)
  async claimRequest(
    trackingCode: string,
    idempotencyKey?: string
  ): Promise<{ id: string; tracking_code: string }> {
    const response = await apiClient.post<{ id: string; tracking_code: string }>(
      '/response/requests/claim',
      {
        tracking_code: trackingCode,
      },
      {
        headers: {
          'Idempotency-Key': idempotencyKey || generateUUID(),
        },
      }
    );
    return response.data;
  },

  // Tải lên ảnh / video bằng chứng hiện trường của người dân (POST /response/requests/:id/evidence)
  async uploadEvidence(
    requestId: string,
    file: { uri: string; name: string; type: string },
    trackingCode?: string,
    idempotencyKey?: string
  ): Promise<RequestEvidenceReference> {
    const formData = await evidenceForm(file);

    const headers: Record<string, string> = {
      'Content-Type': 'multipart/form-data',
      'Idempotency-Key': idempotencyKey || generateUUID(),
    };
    if (trackingCode) headers['X-Tracking-Code'] = trackingCode;

    const response = await apiClient.post<RequestEvidenceReference>(`/response/requests/${requestId}/evidence`, formData, {
      headers,
      timeout: 120000,
    });
    return response.data;
  },

  // === NHIỆM VỤ ĐỘI CỨU HỘ (MISSIONS) ===

  // Lấy danh sách nhiệm vụ phân công cho đội của tôi
  async getMyMissions(
    limit = 50,
    cursor?: string,
    filters?: { view?: 'all' | 'new' | 'active' | 'history'; status?: MissionStatus; q?: string; from?: string; to?: string },
  ): Promise<CollectionPage<Mission>> {
    const params: Record<string, any> = { limit };
    if (cursor) params.cursor = cursor;
    if (filters?.view) params.view = filters.view;
    if (filters?.status) params.status = filters.status;
    if (filters?.q?.trim()) params.q = filters.q.trim();
    if (filters?.from) params.from = filters.from;
    if (filters?.to) params.to = filters.to;
    const response = await apiClient.get<CollectionPage<Mission>>('/response/missions/mine', { params });
    return response.data;
  },

  // Chi tiết nhiệm vụ cứu nạn
  async getMissionDetail(missionId: string): Promise<MissionDetail> {
    const response = await apiClient.get<MissionDetail>(`/response/missions/${missionId}`);
    return response.data;
  },

  // Lịch trình tuyến và danh sách điểm của nhiệm vụ theo tuyến (GET /response/missions/:id/route)
  async getMissionRoute(missionId: string): Promise<MissionRouteView> {
    const response = await apiClient.get<MissionRouteView>(`/response/missions/${missionId}/route`);
    return response.data;
  },

  // Thực hiện thao tác trên nhiệm vụ theo tuyến (POST /response/missions/:id/route-actions)
  async executeMissionRouteAction(
    missionId: string,
    payload: MissionRouteActionPayload,
    idempotencyKey?: string,
  ): Promise<{ id: string; status: MissionStatus; version: number }> {
    const response = await apiClient.post<{ id: string; status: MissionStatus; version: number }>(
      `/response/missions/${missionId}/route-actions`,
      payload,
      {
        headers: {
          'Idempotency-Key': idempotencyKey || generateUUID(),
        },
      },
    );
    return response.data;
  },

  // Đội trưởng tiếp nhận nhiệm vụ (POST /response/missions/:id/accept)
  async acceptMission(missionId: string, expectedVersion: number, idempotencyKey?: string): Promise<void> {
    await apiClient.post(
      `/response/missions/${missionId}/accept`,
      {
        expected_version: expectedVersion,
      },
      {
        headers: {
          'Idempotency-Key': idempotencyKey || generateUUID(),
        },
      }
    );
  },

  // Đội trưởng từ chối nhiệm vụ (POST /response/missions/:id/decline)
  async declineMission(
    missionId: string,
    expectedVersion: number,
    reason: string,
    idempotencyKey?: string
  ): Promise<void> {
    await apiClient.post(
      `/response/missions/${missionId}/decline`,
      {
        expected_version: expectedVersion,
        reason,
      },
      {
        headers: {
          'Idempotency-Key': idempotencyKey || generateUUID(),
        },
      }
    );
  },

  // Cập nhật bước tiến độ nhiệm vụ (POST /response/missions/:id/transition)
  async transitionMission(
    missionId: string,
    expectedVersion: number,
    toStatus: MissionProgressTarget,
    note?: string,
    outcomeNote?: string,
    idempotencyKey?: string
  ): Promise<void> {
    const payload: any = {
      expected_version: expectedVersion,
      to: toStatus,
      note,
    };
    if (outcomeNote) {
      payload.result = { outcome_note: outcomeNote };
    }

    await apiClient.post(`/response/missions/${missionId}/transition`, payload, {
      headers: {
        'Idempotency-Key': idempotencyKey || generateUUID(),
      },
    });
  },

  // Tải lên ảnh / video bằng chứng cứu nạn của Đội cứu hộ (POST /response/missions/:id/evidence)
  async uploadMissionEvidence(
    missionId: string,
    file: { uri: string; name: string; type: string },
    idempotencyKey?: string,
    stopId?: string,
  ): Promise<any> {
    const formData = await evidenceForm(file);

    const headers: Record<string, string> = {
      'Content-Type': 'multipart/form-data',
      'Idempotency-Key': idempotencyKey || generateUUID(),
    };

    const params = stopId ? { stop_id: stopId } : undefined;
    const response = await apiClient.post(`/response/missions/${missionId}/evidence`, formData, {
      headers,
      params,
      timeout: 120000,
    });
    return response.data;
  },

  // === ĐỘI CỨU HỘ & TỌA ĐỘ GPS (TEAMS) ===

  // Lấy thông tin đội của tôi
  async getMyTeams(userId: string, limit = 50, cursor?: string): Promise<CollectionPage<RescueTeam>> {
    const response = await apiClient.get<CollectionPage<RescueTeam>>('/response/teams', {
      params: { limit, member_user_id: userId, ...(cursor ? { cursor } : {}) },
    });
    return response.data;
  },

  async getTeamSkills(): Promise<{ items: TeamSkillOption[] }> {
    const response = await apiClient.get<{ items: TeamSkillOption[] }>('/response/skills');
    return response.data;
  },

  // Cập nhật vị trí di quân hiện tại của Đội cứu hộ (PUT /response/teams/:id/position)
  async updateTeamPosition(teamId: string, location: GeoLocation, note?: string): Promise<void> {
    await apiClient.put(`/response/teams/${teamId}/position`, {
      location: {
        type: 'Point',
        coordinates: location.coordinates,
        source: location.source || 'GPS',
      },
      accuracy_m: location.accuracy_m,
      captured_at: location.captured_at || new Date().toISOString(),
      note,
    });
  },

  // Cập nhật trạng thái sẵn sàng của Đội cứu hộ (PATCH /response/teams/:id)
  async updateTeamAvailability(
    teamId: string,
    expectedVersion: number,
    availability: 'AVAILABLE' | 'UNAVAILABLE',
    idempotencyKey?: string
  ): Promise<RescueTeamDetail> {
    const response = await apiClient.patch<RescueTeamDetail>(
      `/response/teams/${teamId}`,
      {
        expected_version: expectedVersion,
        availability,
      },
      {
        headers: {
          'Idempotency-Key': idempotencyKey || generateUUID(),
        },
      }
    );
    return response.data;
  },

  async updateTeamProfile(
    teamId: string,
    expectedVersion: number,
    patch: { name?: string; vehicle_plates?: string[]; skill_codes?: string[] },
    idempotencyKey?: string,
  ): Promise<RescueTeamDetail> {
    const response = await apiClient.patch<RescueTeamDetail>(
      `/response/teams/${teamId}`,
      { expected_version: expectedVersion, ...patch },
      { headers: { 'Idempotency-Key': idempotencyKey || generateUUID() } },
    );
    return response.data;
  },

  // === THÔNG BÁO ĐIỀU PHỐI (NOTICES) & CHIẾN DỊCH (CAMPAIGNS) ===

  // Lấy danh sách thông báo điều phối khẩn cho tài khoản đã đăng nhập (GET /response/notices)
  async getNotices(
    unread?: boolean,
    limit = 50,
    cursor?: string,
    q?: string,
  ): Promise<{ items: NoticeItem[]; more: boolean; cursor?: string; unread_count?: number }> {
    const params: Record<string, any> = { limit };
    if (unread !== undefined) params.unread = unread ? 'true' : 'false';
    if (cursor) params.cursor = cursor;
    if (q?.trim()) params.q = q.trim();
    const response = await apiClient.get<{
      items: NoticeItem[];
      more: boolean;
      cursor?: string;
      unread_count?: number;
    }>(
      '/response/notices',
      { params }
    );
    return response.data;
  },

  // Đánh dấu đã đọc thông báo (POST /response/notices/:id/read)
  async markNoticeRead(noticeId: string): Promise<{ id: string; read_at: string }> {
    const response = await apiClient.post<{ id: string; read_at: string }>(`/response/notices/${noticeId}/read`);
    return response.data;
  },

  async markAllNoticesRead(): Promise<{ count: number }> {
    const response = await apiClient.post<{ count: number }>('/response/notices/read-all');
    return response.data;
  },

  // Lấy danh sách chiến dịch cứu trợ mở công khai (GET /response/public/campaigns)
  async getPublicCampaigns(limit = 50, cursor?: string): Promise<CollectionPage<PublicCampaign>> {
    const params: Record<string, any> = { limit };
    if (cursor) params.cursor = cursor;
    const response = await apiClient.get<CollectionPage<PublicCampaign>>('/response/public/campaigns', {
      params,
    });
    return response.data;
  },

  // Cảnh báo thời tiết công khai theo các khu vực (GET /response/weather/alerts).
  async getWeatherAlerts(activeOnly = true): Promise<WeatherSnapshot> {
    const response = await apiClient.get<WeatherSnapshot>('/response/weather/alerts', {
      params: activeOnly ? { active_only: 'true' } : undefined,
    });
    return response.data;
  },

  // Dự báo công khai cho vị trí người dân đã chọn (GET /response/weather/at).
  async getWeatherAt(latitude: number, longitude: number): Promise<WeatherPointForecast> {
    const response = await apiClient.get<WeatherPointForecast>('/response/weather/at', {
      // Dùng cùng ô dự báo 0,1° với backend; không gửi tọa độ SOS chính xác cho dự báo.
      params: {
        latitude: Math.round(latitude * 10) / 10,
        longitude: Math.round(longitude * 10) / 10,
      },
    });
    return response.data;
  },

  // Lấy danh sách sự kiện chi tiết của Yêu cầu cứu hộ (GET /response/requests/:id/events)
  async getRequestEvents(
    requestId: string,
    trackingCode?: string,
    cursor?: string,
    limit = 50
  ): Promise<ReporterEventPage> {
    const headers: Record<string, string> = {};
    if (trackingCode) headers['X-Tracking-Code'] = trackingCode;

    const params: Record<string, any> = { limit };
    if (cursor) params.cursor = cursor;

    const response = await apiClient.get<ReporterEventPage>(`/response/requests/${requestId}/events`, {
      headers,
      params,
    });
    return response.data;
  },

  // Lấy link tải / xem ảnh bằng chứng cứu hộ an toàn 60s (GET /response/evidence/:id/download)
  async getEvidenceDownloadUrl(
    evidenceId: string,
    trackingCode?: string
  ): Promise<EvidenceDownload> {
    const headers: Record<string, string> = {};
    if (trackingCode) headers['X-Tracking-Code'] = trackingCode;

    const response = await apiClient.get<EvidenceDownload>(`/response/evidence/${evidenceId}/download`, {
      headers,
    });
    return response.data;
  },

  // Lấy thông tin chi tiết đầy đủ của Đội cứu hộ (GET /response/teams/:id)
  async getTeamDetail(teamId: string): Promise<RescueTeamDetail> {
    const response = await apiClient.get<RescueTeamDetail>(`/response/teams/${teamId}`);
    return response.data;
  },

  async getTeamMembers(teamId: string, limit = 50, cursor?: string): Promise<TeamMembersPage> {
    const response = await apiClient.get<TeamMembersPage>(`/response/teams/${teamId}/members`, {
      params: { limit, ...(cursor ? { cursor } : {}) },
    });
    return response.data;
  },

  async searchTeamMemberCandidates(
    teamId: string,
    query = '',
    limit = 50,
    cursor?: string
  ): Promise<CollectionPage<TeamMemberCandidate>> {
    const trimmed = query.trim();
    const response = await apiClient.get<CollectionPage<TeamMemberCandidate>>(
      `/response/teams/${teamId}/member-candidates`,
      { params: { ...(trimmed ? { query: trimmed } : {}), limit, ...(cursor ? { cursor } : {}) } }
    );
    return response.data;
  },

  // Đội trưởng thêm thành viên hoặc gửi lời mời gia nhập (POST /response/teams/:id/members).
  async addTeamMember(
    teamId: string,
    userId: string,
    idempotencyKey?: string
  ): Promise<TeamMemberItem & { outcome?: 'ADDED' | 'INVITED'; invitation_id?: string }> {
    const response = await apiClient.post<TeamMemberItem & { outcome?: 'ADDED' | 'INVITED'; invitation_id?: string }>(
      `/response/teams/${teamId}/members`,
      { user_id: userId.trim() },
      {
        headers: {
          'Idempotency-Key': idempotencyKey || generateUUID(),
        },
      }
    );
    return response.data;
  },

  async acceptTeamInvitation(
    invitationId: string,
    idempotencyKey?: string,
  ): Promise<{ invitation_id: string; team_id: string; team_name: string; status: 'ACCEPTED'; role_granted: 'VOLUNTEER' }> {
    const response = await apiClient.post<{
      invitation_id: string;
      team_id: string;
      team_name: string;
      status: 'ACCEPTED';
      role_granted: 'VOLUNTEER';
    }>(
      `/response/teams/invitations/${invitationId}/accept`,
      {},
      { headers: { 'Idempotency-Key': idempotencyKey || generateUUID() } },
    );
    return response.data;
  },

  async declineTeamInvitation(
    invitationId: string,
    idempotencyKey?: string,
  ): Promise<{ invitation_id: string; team_id: string; status: 'DECLINED' }> {
    const response = await apiClient.post<{ invitation_id: string; team_id: string; status: 'DECLINED' }>(
      `/response/teams/invitations/${invitationId}/decline`,
      {},
      { headers: { 'Idempotency-Key': idempotencyKey || generateUUID() } },
    );
    return response.data;
  },

  // Đội trưởng xóa thành viên khỏi đội (POST /response/teams/:id/members/:user_id/remove)
  async removeTeamMember(
    teamId: string,
    userId: string,
    idempotencyKey?: string
  ): Promise<void> {
    await apiClient.post(
      `/response/teams/${teamId}/members/${userId.trim()}/remove`,
      {},
      {
        headers: {
          'Idempotency-Key': idempotencyKey || generateUUID(),
        },
      }
    );
  },
};
