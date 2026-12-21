import { apiClient } from './client';
import { evidenceForm } from './evidenceForm';
import {
  DonationDrive,
  DonationDeclarationPayload,
  DonationTrackingDetail,
  DonationEvidenceReference,
  ReviseDonationDeclarationPayload,
  PublicDonationReportSummary,
  PublicDriveContributionsPage,
  EvidenceDownload,
  CollectionPage,
  DonationSummary,
  StaffDonationDelivery,
  DonationReceiptDetail,
  ReceiptCountLinePayload,
  ReceiptReviewDecision,
  DonationDisputeItem,
  OperationsIntakeDashboard,
  DonationDeliveryStatus,
} from '../types/api';
import { generateUUID } from '../utils/secureStore';

/** Supply requests (2026-11-26): the team asks for goods from its mission; the warehouse hands them over against a code. */
export type SupplyStatus = 'READY' | 'HANDED_OVER' | 'CANCELLED' | 'EXPIRED';
export interface SupplyTeamRequest {
  returns?: { request_id: string; status: 'REQUESTED' | 'CONFIRMED' }[];
  id: string;
  mission_id: string;
  request_id?: string;
  routed_delivery?: boolean;
  delivered_at?: string | null;
  team_name: string;
  status: SupplyStatus;
  pickup_code: string | null;
  warehouse: { id: string; name: string; address_note: string | null; location: { lat: number; lng: number } | null };
  expires_at: string;
  handed_over_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  version: number;
  created_at: string;
  has_shortfall: boolean;
  lines: {
    request_id?: string;
    delivered_at?: string | null;
    item_id: string;
    item_name: string;
    unit_code?: string;
    unit_name: string;
    requested_quantity: string;
    reserved_quantity: string;
    shortfall_quantity: string;
  }[];
}
export interface MissionSupply { items: SupplyTeamRequest[]; can_request: boolean; can_settle?: boolean; more?: boolean; cursor?: string }
export interface SupplySuggestionLine {
  item_id: string; item_name: string; unit_name: string; quantity: string; basis: 'AI_TEXT' | 'NORM' | 'CONFIRMED';
}
export interface MissionSupplySuggestion {
  lines: SupplySuggestionLine[];
  warehouse_preview: { id: string; name: string } | null;
}
export interface CatalogItemOption { id: string; name: string; status: string; unit?: { display_name?: string; scale?: number } }

export interface DonationDisputeResolution {
  id: string;
  status: 'OPEN' | 'RECOUNT_ALLOWED' | 'RESOLVED';
  delivery_id: string;
  resolution_note: string | null;
  opened_at: string;
  resolved_at: string | null;
  recount_matched?: boolean | null;
}

export type CarrierAction = 'accept' | 'reject' | 'pickup' | 'arrive';

export interface TransferEvent {
  action: string;
  status: string | null;
  reason: string | null;
  created_at: string;
}

export interface TransferSlip {
  id: string;
  group_code: string;
  split_count: number;
  supply_gap_id?: string | null;
  team_id: string | null;
  code: string;
  version: number;
  unread?: boolean;
  source_name: string | null;
  destination_name: string;
  status: string;
  reason: string | null;
  created_at?: string;
  updated_at?: string;
  dispatched_at?: string | null;
  received_at?: string | null;
  events?: TransferEvent[];
  can_reveal: 'PICKUP' | 'RECEIPT' | null;
  actions: string[];
  lines: {
    item_id: string;
    item_name: string;
    unit_code: string;
    unit_name?: string;
    issued_quantity: string | null;
    unit_scale: number;
    team_quantity: string | null;
    received_quantity: string | null;
    damaged_quantity: string | null;
    lost_quantity: string | null;
  }[];
}

export const LogisticsApi = {
  async getTransfer(id:string) {
    return (await apiClient.get<TransferSlip>(`/logistics/transfers/${id}`)).data;
  },

  async getTransferHandover(id:string) {
    return (await apiClient.get<{stage:'PICKUP'|'RECEIPT';handover_code:string;qr_path:string}>(`/logistics/transfers/${id}/handover-code`)).data;
  },
  async getTransfers(limit: number, cursor?: string, q?: string, status?: string) {
    return (await apiClient.get<CollectionPage<TransferSlip>>('/logistics/transfers', {
      params: { limit, cursor, q, ...(status ? { status } : {}) },
    })).data;
  },

  async getPendingTransferCount() {
    return (await apiClient.get<{ count: number }>('/logistics/transfers/pending/count')).data.count;
  },

  async markTransferSeen(id: string, version: number) {
    await apiClient.post(`/logistics/transfers/${id}/seen`, { expected_version: version });
  },

  async updateTransfer(id: string, command: CarrierAction, body: { expected_version: number; reason?: string;
    handover_code?: string; lines?: { item_id: string; quantity: string }[] }, key: string) {
    return (await apiClient.post<TransferSlip>(`/logistics/transfers/${id}/${command}`, body, {
      headers: { 'Idempotency-Key': key },
    })).data;
  },

  async getMissionSupply(missionId: string, requestId?: string, cursor?: string): Promise<MissionSupply> {
    const params: Record<string, string> = { mission_id: missionId };
    if (requestId) params.request_id = requestId;
    if (cursor) params.cursor = cursor;
    const response = await apiClient.get<MissionSupply>('/logistics/supply-requests', { params });
    return response.data;
  },

  async getSupplySuggestion(missionId: string, requestId?: string): Promise<MissionSupplySuggestion> {
    const params: Record<string, string> = { mission_id: missionId };
    if (requestId) params.request_id = requestId;
    const response = await apiClient.get<MissionSupplySuggestion>('/logistics/supply-requests/suggestion', { params });
    return response.data;
  },

  async getCatalogItems(): Promise<CatalogItemOption[]> {
    const items: CatalogItemOption[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 10; page += 1) {
      const response = await apiClient.get<{
        items: CatalogItemOption[];
        next_cursor?: string | null;
        more?: boolean;
        cursor?: string | null;
      }>('/logistics/items', {
        params: { status: 'ACTIVE', limit: 100, ...(cursor ? { cursor } : {}) },
      });
      items.push(...response.data.items);
      cursor = response.data.next_cursor ?? (response.data.more ? response.data.cursor ?? undefined : undefined);
      if (!cursor) break;
    }
    return items.filter((item) => item.status === 'ACTIVE');
  },

  async createSupplyRequest(
    missionId: string,
    lines: { request_id?: string; item_id: string; quantity: string }[],
    idempotencyKey: string,
    options?: { request_id?: string; warehouse_id?: string },
  ): Promise<SupplyTeamRequest> {
    const payload: Record<string, unknown> = { mission_id: missionId, lines };
    if (options?.request_id) payload.request_id = options.request_id;
    if (options?.warehouse_id) payload.warehouse_id = options.warehouse_id;
    const response = await apiClient.post<SupplyTeamRequest>('/logistics/supply-requests', payload, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return response.data;
  },

  async deliverSupplyRequest(
    id: string,
    version: number,
    reason: string,
    idempotencyKey: string,
    requestId?: string,
  ): Promise<SupplyTeamRequest> {
    const payload: Record<string, unknown> = { expected_version: version, reason };
    if (requestId) payload.request_id = requestId;
    const response = await apiClient.post<SupplyTeamRequest>(
      `/logistics/supply-requests/${id}/deliver`,
      payload,
      { headers: { 'Idempotency-Key': idempotencyKey } },
    );
    return response.data;
  },

  async settleSupplyRequest(id: string, action: 'deliver' | 'returns', body: { expected_version: number; request_id: string; reason: string }, idempotencyKey: string): Promise<void> {
    await apiClient.post(`/logistics/supply-requests/${id}/${action}`, body, { headers: { 'Idempotency-Key': idempotencyKey } });
  },

  async cancelSupplyRequest(id: string, version: number, reason: string, idempotencyKey: string): Promise<SupplyTeamRequest> {
    const response = await apiClient.post<SupplyTeamRequest>(`/logistics/supply-requests/${id}/cancel`, { expected_version: version, reason }, {
      headers: { 'Idempotency-Key': idempotencyKey },
    });
    return response.data;
  },

  // Lấy danh sách các đợt tiếp nhận quyên góp cứu trợ đang mở
  async getPublicDonationDrives(
    limit = 50,
    cursor?: string,
    position?: { lat: number; lng: number } | null,
  ): Promise<CollectionPage<DonationDrive>> {
    const response = await apiClient.get<CollectionPage<DonationDrive>>(
      '/logistics/public/donation-drives',
      { params: { limit, ...(cursor ? { cursor } : {}), ...(position ? { lat: position.lat, lng: position.lng } : {}) } }
    );
    return response.data;
  },

  // Chi tiết đợt quyên góp
  async getDonationDriveDetail(driveId: string): Promise<DonationDrive> {
    const response = await apiClient.get<DonationDrive>(`/logistics/public/donation-drives/${driveId}`);
    return response.data;
  },

  // Danh sách các lượt đóng góp đã nhập kho công khai của một đợt quyên góp
  async getPublicDriveContributions(
    driveId: string,
    limit = 20,
    cursor?: string,
  ): Promise<PublicDriveContributionsPage> {
    const response = await apiClient.get<PublicDriveContributionsPage>(
      `/logistics/public/donation-drives/${driveId}/contributions`,
      { params: { limit, ...(cursor ? { cursor } : {}) } },
    );
    return response.data;
  },

  // Người hảo tâm khai báo hàng cứu trợ đã bàn giao (Hỗ trợ Khách hoặc Đã đăng nhập)
  async declareDonation(
    driveId: string,
    payload: DonationDeclarationPayload,
    donationSecret: string,
    idempotencyKey: string
  ): Promise<{ id: string; public_code: string; status: 'DECLARED'; declaration_revision: number }> {
    const headers: Record<string, string> = {
      'Idempotency-Key': idempotencyKey,
    };
    headers['X-Donation-Secret'] = donationSecret;

    const response = await apiClient.post(`/logistics/public/donation-drives/${driveId}/deliveries`, payload, {
      headers,
    });
    return response.data;
  },

  // Tra cứu tiến độ tiếp nhận và kiểm đếm biên nhận hàng cứu trợ
  async trackDonation(donationIdOrCode: string, donationSecret?: string): Promise<DonationTrackingDetail> {
    const headers: Record<string, string> = {};
    if (donationSecret) {
      headers['X-Donation-Secret'] = donationSecret;
    }

    const response = await apiClient.get<DonationTrackingDetail>(`/logistics/public/donations/${encodeURIComponent(donationIdOrCode)}`, {
      headers,
    });
    return response.data;
  },

  // Tải ảnh kiện hàng hoặc biên lai bàn giao quyên góp (POST /logistics/public/donations/:id/evidence)
  async uploadDonationEvidence(
    donationId: string,
    file: { uri: string; name: string; type: string },
    donationSecret?: string,
    disputeId?: string
  ): Promise<DonationEvidenceReference> {
    const formData = await evidenceForm(file);

    const headers: Record<string, string> = {
      'Content-Type': 'multipart/form-data',
      'Idempotency-Key': generateUUID(),
    };
    if (donationSecret) {
      headers['X-Donation-Secret'] = donationSecret;
    }

    const params: Record<string, string> = {};
    if (disputeId) {
      params.dispute_id = disputeId;
    }

    const response = await apiClient.post<DonationEvidenceReference>(`/logistics/public/donations/${donationId}/evidence`, formData, {
      headers,
      params,
    });
    return response.data;
  },

  // Lưu biên nhận quyên góp vào tài khoản công dân đã đăng nhập (POST /logistics/public/donations/:id/claim)
  async claimDonation(donationId: string, donationSecret?: string): Promise<any> {
    const headers: Record<string, string> = {
      'Idempotency-Key': generateUUID(),
    };
    if (donationSecret) {
      headers['X-Donation-Secret'] = donationSecret;
    }

    const response = await apiClient.post(
      `/logistics/public/donations/${donationId}/claim`,
      {},
      { headers }
    );
    return response.data;
  },

  // Danh sách phiếu quyên góp của tài khoản đã đăng nhập (GET /logistics/public/donations/mine)
  async getMyDonations(
    limit = 50,
    cursor?: string,
    filters?: { q?: string; status?: string },
  ): Promise<CollectionPage<DonationSummary>> {
    const params: Record<string, string | number> = { limit };
    if (cursor) params.cursor = cursor;
    if (filters?.q?.trim()) params.q = filters.q.trim();
    if (filters?.status) params.status = filters.status;
    const response = await apiClient.get<CollectionPage<DonationSummary>>('/logistics/public/donations/mine', {
      params,
    });
    return response.data;
  },

  // Tra cứu hàng loạt phiếu của khách bằng cặp (id, mã bí mật) (POST /logistics/public/donations/lookup)
  async lookupGuestDonations(items: { id: string; secret: string }[]): Promise<{ items: DonationSummary[]; unavailable: string[] }> {
    const response = await apiClient.post<{ items: DonationSummary[]; unavailable: string[] }>(
      '/logistics/public/donations/lookup',
      { items },
    );
    return response.data;
  },

  // Mở khiếu nại kiểm đếm nếu phát hiện sai sót kiểm đếm tại kho (POST /logistics/public/donations/:id/disputes)
  async openDonationDispute(donationId: string, reason: string, donationSecret?: string): Promise<any> {
    const headers: Record<string, string> = {
      'Idempotency-Key': generateUUID(),
    };
    if (donationSecret) {
      headers['X-Donation-Secret'] = donationSecret;
    }

    const response = await apiClient.post(
      `/logistics/public/donations/${donationId}/disputes`,
      { reason: reason.trim() },
      { headers }
    );
    return response.data;
  },

  // Chỉnh sửa bản khai số lượng hiện vật trước khi thủ kho kiểm đếm (POST /logistics/public/donations/:id/declarations)
  async reviseDonationDeclaration(
    donationId: string,
    payload: ReviseDonationDeclarationPayload,
    donationSecret?: string,
    idempotencyKey = generateUUID(),
  ): Promise<{ id: string; status: string; declaration_revision: number; version: number }> {
    const headers: Record<string, string> = {
      'Idempotency-Key': idempotencyKey,
    };
    if (donationSecret) {
      headers['X-Donation-Secret'] = donationSecret;
    }

    const response = await apiClient.post(
      `/logistics/public/donations/${donationId}/declarations`,
      payload,
      { headers }
    );
    return response.data;
  },

  // Báo cáo tổng hợp quyên góp công khai (Minh bạch) (GET /logistics/public/donation-reports/summary)
  async getPublicDonationReportSummary(filter: {
    drive_id?: string;
    campaign_id?: string;
    warehouse_id?: string;
    limit?: number;
    cursor?: string;
  }): Promise<PublicDonationReportSummary> {
    const response = await apiClient.get<PublicDonationReportSummary>(
      '/logistics/public/donation-reports/summary',
      { params: filter }
    );
    return response.data;
  },

  // Lấy link tải / xem ảnh kiện hàng quyên góp đã upload (GET /logistics/evidence/:id/download)
  async getDonationEvidenceDownloadUrl(
    evidenceId: string,
    donationSecret?: string
  ): Promise<EvidenceDownload> {
    const headers: Record<string, string> = {};
    if (donationSecret) {
      headers['X-Donation-Secret'] = donationSecret;
    }

    const response = await apiClient.get<EvidenceDownload>(`/logistics/evidence/${evidenceId}/download`, {
      headers,
    });
    return response.data;
  },

  // ==================== REVIEWER (KIỂM ĐẾM & DUYỆT QUYÊN GÓP) ====================

  // Thống kê tổng quan tiếp nhận & duyệt quyên góp (GET /logistics/dashboard/operations)
  async getOperationsDashboard(): Promise<OperationsIntakeDashboard> {
    const response = await apiClient.get<OperationsIntakeDashboard>('/logistics/dashboard/operations');
    return response.data;
  },

  // Danh sách phiếu bàn giao quyên góp trong phạm vi người duyệt (GET /logistics/donation-deliveries)
  async getDonationDeliveries(params: {
    status?: DonationDeliveryStatus;
    q?: string;
    drive_id?: string;
    from?: string;
    to?: string;
    cursor?: string;
    limit?: number;
  } = {}): Promise<CollectionPage<StaffDonationDelivery>> {
    const query: Record<string, string | number> = { limit: params.limit ?? 20 };
    if (params.status) query.status = params.status;
    if (params.q?.trim()) query.q = params.q.trim();
    if (params.drive_id) query.drive_id = params.drive_id;
    if (params.from) query.from = params.from;
    if (params.to) query.to = params.to;
    if (params.cursor) query.cursor = params.cursor;
    const response = await apiClient.get<CollectionPage<StaffDonationDelivery>>('/logistics/donation-deliveries', {
      params: query,
    });
    return response.data;
  },

  // Tạo biên nhận kiểm đếm cho phiếu bàn giao DECLARED (POST /logistics/donation-receipts)
  async createDonationReceipt(
    deliveryId: string,
    warehouseId: string,
    idempotencyKey = generateUUID(),
  ): Promise<DonationReceiptDetail> {
    const response = await apiClient.post<DonationReceiptDetail>(
      '/logistics/donation-receipts',
      { delivery_id: deliveryId, warehouse_id: warehouseId },
      { headers: { 'Idempotency-Key': idempotencyKey } },
    );
    return response.data;
  },

  // Xem chi tiết biên nhận kiểm đếm (GET /logistics/donation-receipts/:id)
  async getDonationReceipt(receiptId: string): Promise<DonationReceiptDetail> {
    const response = await apiClient.get<DonationReceiptDetail>(`/logistics/donation-receipts/${receiptId}`);
    return response.data;
  },

  // Ghi nhận kết quả kiểm đếm lần 1 / kiểm đếm lại / tách hàng tạm giữ (POST /logistics/donation-receipts/:id/counts)
  async recordReceiptCount(
    receiptId: string,
    payload: {
      expected_version: number;
      lines: ReceiptCountLinePayload[];
      note?: string;
    },
    idempotencyKey = generateUUID(),
  ): Promise<DonationReceiptDetail> {
    const response = await apiClient.post<DonationReceiptDetail>(
      `/logistics/donation-receipts/${receiptId}/counts`,
      payload,
      { headers: { 'Idempotency-Key': idempotencyKey } },
    );
    return response.data;
  },

  // Xác nhận kiểm đếm độc lập lần 2 (blind count) (POST /logistics/donation-receipts/:id/confirmations)
  async confirmReceiptCount(
    receiptId: string,
    payload: {
      expected_version: number;
      count_revision: number;
      declaration_revision: number;
      lines: ReceiptCountLinePayload[];
    },
    idempotencyKey = generateUUID(),
  ): Promise<DonationReceiptDetail> {
    const response = await apiClient.post<DonationReceiptDetail>(
      `/logistics/donation-receipts/${receiptId}/confirmations`,
      payload,
      { headers: { 'Idempotency-Key': idempotencyKey } },
    );
    return response.data;
  },

  // Duyệt / Từ chối / Yêu cầu đếm lại biên nhận (POST /logistics/donation-receipts/:id/review)
  async reviewDonationReceipt(
    receiptId: string,
    payload: {
      expected_version: number;
      count_revision: number;
      declaration_revision: number;
      decision: ReceiptReviewDecision;
      reason?: string;
    },
    idempotencyKey = generateUUID(),
  ): Promise<DonationReceiptDetail> {
    const response = await apiClient.post<DonationReceiptDetail>(
      `/logistics/donation-receipts/${receiptId}/review`,
      payload,
      { headers: { 'Idempotency-Key': idempotencyKey } },
    );
    return response.data;
  },

  // Ghi sổ nhập kho biên nhận đã duyệt (POST /logistics/donation-receipts/:id/post)
  async postDonationReceipt(
    receiptId: string,
    expectedVersion: number,
    idempotencyKey = generateUUID(),
  ): Promise<DonationReceiptDetail> {
    const response = await apiClient.post<DonationReceiptDetail>(
      `/logistics/donation-receipts/${receiptId}/post`,
      { expected_version: expectedVersion },
      { headers: { 'Idempotency-Key': idempotencyKey } },
    );
    return response.data;
  },

  // Nhập bổ sung hàng tạm giữ đã được duyệt (POST /logistics/donation-receipts/:id/release-held)
  async releaseHeldDonation(
    receiptId: string,
    payload: {
      expected_version: number;
      count_revision: number;
      declaration_revision: number;
      reason: string;
    },
    idempotencyKey = generateUUID(),
  ): Promise<DonationReceiptDetail> {
    const response = await apiClient.post<DonationReceiptDetail>(
      `/logistics/donation-receipts/${receiptId}/release-held`,
      payload,
      { headers: { 'Idempotency-Key': idempotencyKey } },
    );
    return response.data;
  },

  // Danh sách khiếu nại kiểm đếm (GET /logistics/donation-disputes)
  async getDonationDisputes(params: {
    status?: 'OPEN' | 'RECOUNT_ALLOWED' | 'RESOLVED';
    q?: string;
    from?: string;
    to?: string;
    cursor?: string;
    limit?: number;
  } = {}): Promise<CollectionPage<DonationDisputeItem>> {
    const query: Record<string, string | number> = { limit: params.limit ?? 20 };
    if (params.status) query.status = params.status;
    if (params.q?.trim()) query.q = params.q.trim();
    if (params.from) query.from = params.from;
    if (params.to) query.to = params.to;
    if (params.cursor) query.cursor = params.cursor;
    const response = await apiClient.get<CollectionPage<DonationDisputeItem>>('/logistics/donation-disputes', {
      params: query,
    });
    return response.data;
  },

  // Xử lý khiếu nại kiểm đếm (POST /logistics/donation-disputes/:id/resolve)
  // decision: CLOSE = đã giải quyết xong; ALLOW_RECOUNT = cho phép đếm lại (chỉ một người đếm lại một lần).
  async resolveDonationDispute(
    disputeId: string,
    resolutionNote: string,
    decision: 'CLOSE' | 'ALLOW_RECOUNT' = 'CLOSE',
    idempotencyKey = generateUUID(),
  ): Promise<DonationDisputeResolution> {
    const response = await apiClient.post<DonationDisputeResolution>(
      `/logistics/donation-disputes/${disputeId}/resolve`,
      { decision, resolution_note: resolutionNote.trim() },
      { headers: { 'Idempotency-Key': idempotencyKey } },
    );
    return response.data;
  },

  // Đếm lại một lần theo khiếu nại đã được cho phép (POST /logistics/donation-disputes/:id/recount)
  async recountDonationDispute(
    disputeId: string,
    payload: { lines: ReceiptCountLinePayload[]; note?: string },
    idempotencyKey = generateUUID(),
  ): Promise<DonationDisputeResolution> {
    const response = await apiClient.post<DonationDisputeResolution>(
      `/logistics/donation-disputes/${disputeId}/recount`,
      payload,
      { headers: { 'Idempotency-Key': idempotencyKey } },
    );
    return response.data;
  },
};
