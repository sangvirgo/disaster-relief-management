import type { ImagePickerAsset } from 'expo-image-picker';
import { create } from 'zustand';
import { ResponseApi } from '../../api/responseApi';
import type { CreateSOSResponse } from '../../types/api';
import { getSupportedEvidenceMimeType } from '../../utils/evidence';
import { StorageService } from '../../utils/secureStore';

type EvidenceUpload = { pending: boolean; uploaded: number; failed: number };

export const useSosEvidenceUploads = create<Record<string, EvidenceUpload>>(() => ({}));

function recordUpload(id: string, state: EvidenceUpload) {
  useSosEvidenceUploads.setState((current) => {
    const recent = Object.entries(current).filter(([key]) => key !== id);
    const latest = recent.filter(([, upload], index) => upload.pending || index >= recent.length - 20);
    return { ...Object.fromEntries(latest), [id]: state };
  }, true);
}

export async function uploadSosEvidence(response: CreateSOSResponse, assets: ImagePickerAsset[]): Promise<string> {
  const reviewMessage = response.review_lane && response.review_lane !== 'NORMAL'
    ? 'SOS này được đưa vào diện rà soát. Hệ thống giới hạn việc gửi ảnh, video và bổ sung thông tin đối với hồ sơ thuộc diện này.'
    : '';
  if (!assets.length) return reviewMessage;

  recordUpload(response.id, { pending: true, uploaded: 0, failed: 0 });
  let uploaded = 0;
  for (const asset of assets) {
    const type = getSupportedEvidenceMimeType(asset);
    if (!type) continue;
    const extension = type === 'video/mp4' ? 'mp4' : type === 'image/png' ? 'png' : 'jpg';
    try {
      const evidence = await ResponseApi.uploadEvidence(response.id, {
        uri: asset.uri,
        name: asset.fileName || 'minh-chung.' + extension,
        type,
      }, response.tracking_code);
      uploaded += 1;
      await StorageService.saveRequestEvidence(response.id, evidence).catch(() => undefined);
    } catch {
      // Keep uploading the other attachments when one file fails.
    }
  }
  const failed = assets.length - uploaded;
  recordUpload(response.id, { pending: false, uploaded, failed });
  return failed ? [`${failed} tệp ảnh hoặc video chưa tải lên được.`, reviewMessage].filter(Boolean).join(' ') : '';
}
