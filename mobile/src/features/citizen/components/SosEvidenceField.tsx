import React from 'react';
import { Image, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Alert } from '../../../components/common/AppAlert';
import * as ImagePicker from 'expo-image-picker';
import { ImageIcon, Video, X } from 'lucide-react-native';
import { MediaPickerButton } from '../../../components/common/MediaPickerButton';
import { THEME } from '../../../constants/theme';
import { getEvidenceSizeLimitBytes, getSupportedEvidenceMimeType, MAX_SOS_EVIDENCE_BYTES, MAX_SOS_EVIDENCE_FILES } from '../../../utils/evidence';
import { ResponseApi } from '../../../api/responseApi';
import type { CreateSOSResponse } from '../../../types/api';

export function SosEvidenceField({ selectedEvidence, setSelectedEvidence, disabled }: {
  selectedEvidence: ImagePicker.ImagePickerAsset[];
  setSelectedEvidence: React.Dispatch<React.SetStateAction<ImagePicker.ImagePickerAsset[]>>;
  disabled: boolean;
}) {
  const addSelectedEvidence = (assets: ImagePicker.ImagePickerAsset[]) => {
    if (disabled) return;
    const remaining = MAX_SOS_EVIDENCE_FILES - selectedEvidence.length;
    if (remaining <= 0) {
      Alert.alert('Đã đủ số tệp', `Mỗi yêu cầu chỉ đính kèm tối đa ${MAX_SOS_EVIDENCE_FILES} ảnh/video.`);
      return;
    }
    const valid: ImagePicker.ImagePickerAsset[] = [];
    const selectedUris = new Set(selectedEvidence.map((asset) => asset.uri));
    let totalBytes = selectedEvidence.reduce((sum, asset) => sum + (asset.fileSize ?? 0), 0);
    for (const asset of assets.slice(0, remaining)) {
      if (selectedUris.has(asset.uri)) continue;
      const mimeType = getSupportedEvidenceMimeType(asset);
      if (!mimeType) {
        Alert.alert('Định dạng chưa hỗ trợ', 'Chỉ hỗ trợ ảnh JPEG, PNG hoặc video MP4.');
        continue;
      }
      if (asset.fileSize !== undefined && asset.fileSize > getEvidenceSizeLimitBytes(mimeType)) {
        Alert.alert(
          'Tệp quá lớn',
          mimeType === 'video/mp4'
            ? 'Video MP4 phải có dung lượng không quá 50 MB.'
            : 'Ảnh phải có dung lượng không quá 10 MB.',
        );
        continue;
      }
      const bytes = asset.fileSize ?? 0;
      if (totalBytes + bytes > MAX_SOS_EVIDENCE_BYTES) {
        Alert.alert('Tệp chưa được thêm', 'Tổng dung lượng minh chứng của một SOS không được vượt quá 100 MB.');
        continue;
      }
      totalBytes += bytes;
      selectedUris.add(asset.uri);
      valid.push(asset);
    }
    if (valid.length > 0) {
      setSelectedEvidence((prev) => [...prev, ...valid].slice(0, MAX_SOS_EVIDENCE_FILES));
    }
  };

  const pickEvidenceFromLibrary = async () => {
    const remaining = MAX_SOS_EVIDENCE_FILES - selectedEvidence.length;
    if (disabled || remaining <= 0) return;
    try {
      if (Platform.OS === 'ios') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          Alert.alert('Cần quyền thư viện', 'Hãy cho phép truy cập thư viện để chọn ảnh hoặc video.');
          return;
        }
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: remaining,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
        quality: 0.8,
      });
      if (!result.canceled && result.assets.length > 0) {
        addSelectedEvidence(result.assets);
      }
    } catch {
      Alert.alert('Thông báo', 'Không thể mở thư viện ảnh và video.');
    }
  };

  return (
    <View style={styles.card}>
      <View style={styles.cardHeaderRow}>
        <ImageIcon size={18} color={THEME.colors.primary.main} />
        <Text style={styles.cardTitle}>ẢNH / VIDEO HIỆN TRƯỜNG (TÙY CHỌN)</Text>
        <Text style={styles.evidenceLimitText}>
          {selectedEvidence.length}/{MAX_SOS_EVIDENCE_FILES}
        </Text>
      </View>

      <MediaPickerButton
        onCapturePhoto={(asset) => addSelectedEvidence([asset])}
        onPickLibrary={pickEvidenceFromLibrary}
        label="Thêm ảnh / video hiện trường"
        subLabel="Chụp trực tiếp hoặc chọn từ thư viện"
        disabled={disabled || selectedEvidence.length >= MAX_SOS_EVIDENCE_FILES}
      />

      {selectedEvidence.length > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.evidencePreviewRow}
        >
          {selectedEvidence.map((asset, index) => {
            const isVideo = getSupportedEvidenceMimeType(asset) === 'video/mp4';
            return (
              <View key={`${asset.uri}-${index}`} style={styles.evidenceThumbBox}>
                {isVideo ? (
                  <View style={styles.evidenceVideoThumb}>
                    <Video size={22} color="#FFFFFF" />
                    <Text style={styles.evidenceVideoLabel}>Video</Text>
                  </View>
                ) : (
                  <Image source={{ uri: asset.uri }} style={styles.evidenceThumbImg} resizeMode="cover" />
                )}
                <TouchableOpacity
                  style={styles.evidenceRemoveBtn}
                  onPress={() => {
                    setSelectedEvidence((prev) => prev.filter((_, idx) => idx !== index));
                  }}
                  accessibilityRole="button"
                  accessibilityLabel="Bỏ tệp đã chọn"
                  disabled={disabled}
                  activeOpacity={0.8}
                >
                  <X size={13} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
}

export async function uploadSosEvidence(response: CreateSOSResponse, assets: ImagePicker.ImagePickerAsset[]): Promise<string> {
  let failedCount = 0;
  for (const asset of assets) {
    const mimeType = getSupportedEvidenceMimeType(asset);
    if (!mimeType) {
      failedCount += 1;
      continue;
    }
    const extension = mimeType === 'video/mp4' ? 'mp4' : mimeType === 'image/png' ? 'png' : 'jpg';
    try {
      await ResponseApi.uploadEvidence(response.id, {
        uri: asset.uri,
        name: asset.fileName || 'minh-chung.' + extension,
        type: mimeType,
      }, response.tracking_code);
    } catch {
      failedCount += 1;
    }
  }
  return failedCount > 0
    ? `${failedCount} tệp minh chứng chưa tải lên được. Bạn có thể bổ sung trong mục Tra cứu tiến độ.`
    : '';
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: THEME.colors.surface.card,
    borderRadius: 14,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    ...THEME.shadows.sm,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  cardTitle: {
    fontSize: THEME.typography.fontSizes.xs,
    fontWeight: '800',
    color: THEME.colors.text.secondary,
    letterSpacing: 0.5,
    marginLeft: 6,
  },
  evidenceLimitText: {
    marginLeft: 'auto',
    fontSize: 12,
    fontWeight: '700',
    color: THEME.colors.text.muted,
  },
  evidencePreviewRow: {
    paddingTop: 12,
    gap: 10,
  },
  evidenceThumbBox: {
    width: 78,
    height: 78,
    borderRadius: 12,
    overflow: 'hidden',
    position: 'relative',
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
  },
  evidenceThumbImg: {
    width: '100%',
    height: '100%',
  },
  evidenceVideoThumb: {
    flex: 1,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  evidenceVideoLabel: {
    color: '#FFFFFF',
    fontSize: 10.5,
    fontWeight: '700',
  },
  evidenceRemoveBtn: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
