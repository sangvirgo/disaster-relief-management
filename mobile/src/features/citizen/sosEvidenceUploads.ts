import type { ImagePickerAsset } from 'expo-image-picker';
import { create } from 'zustand';
import { getApiErrorMessage, isApiErrorCode } from '../../api/client';
import { ResponseApi } from '../../api/responseApi';
import type { CreateSOSResponse } from '../../types/api';
import { getSupportedEvidenceMimeType } from '../../utils/evidence';
import { StorageService } from '../../utils/secureStore';

type EvidenceUpload = { pending: boolean; uploaded: number; failed: number; failureReason?: string };

export const useSosEvidenceUploads = create<Record<string, EvidenceUpload>>(() => ({}));

function recordUpload(id: string, state: EvidenceUpload) {
  useSosEvidenceUploads.setState((current) => {
    const recent = Object.entries(current).filter(([key]) => key !== id);
    const latest = recent.filter(([, upload], index) => upload.pending || index >= recent.length - 20);
    return { ...Object.fromEntries(latest), [id]: state };
  }, true);
}

export async function uploadSosEvidence(response: CreateSOSResponse, assets: ImagePickerAsset[]): Promise<string> {
  const reviewMessage = response.review_lane === 'PROXY_QUOTA_REVIEW'
    ? 'Tài khoản đã chạm hạn mức báo hộ. Hồ sơ đã được tiếp nhận và đang thuộc diện rà soát, với quyền gửi ảnh, video và cập nhật bị giới hạn.'
    : response.review_lane === 'RATE_LIMITED_REVIEW'
      ? 'Hệ thống ghi nhận nhiều yêu cầu gửi liên tiếp. Hồ sơ đã được tiếp nhận và đang thuộc diện rà soát, với quyền gửi ảnh, video và cập nhật bị giới hạn.'
      : '';
  if (!assets.length) return reviewMessage;

  recordUpload(response.id, { pending: true, uploaded: 0, failed: 0 });
  let uploaded = 0;
  const failureReasons = new Set<string>();
  for (const asset of assets) {
    const type = getSupportedEvidenceMimeType(asset);
    if (!type) {
      failureReasons.add('Định dạng tệp chưa được hỗ trợ.');
      continue;
    }
    const extension = type === 'video/mp4' ? 'mp4' : type === 'image/png' ? 'png' : 'jpg';
    try {
      const evidence = await ResponseApi.uploadEvidence(response.id, {
        uri: asset.uri,
        name: asset.fileName || 'minh-chung.' + extension,
        type,
      }, response.tracking_code);
      uploaded += 1;
      await StorageService.saveRequestEvidence(response.id, evidence).catch(() => undefined);
    } catch (error) {
      failureReasons.add(isApiErrorCode(error, 'STATE_TRANSITION_INVALID')
        ? reviewMessage || 'Trạng thái hiện tại của SOS chưa cho phép gửi ảnh hoặc video.'
        : getApiErrorMessage(error, 'Không thể tải tệp lên. Vui lòng thử lại.'));
    }
  }
  const failed = assets.length - uploaded;
  const failureReason = [...failureReasons].join(' ');
  recordUpload(response.id, { pending: false, uploaded, failed, failureReason });
  return failed ? `${failed} tệp ảnh hoặc video chưa tải lên được. ${failureReason}` : '';
}
