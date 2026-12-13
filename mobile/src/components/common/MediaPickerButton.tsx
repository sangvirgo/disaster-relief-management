import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  GestureResponderEvent,
  Image,
  LayoutChangeEvent,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Alert } from './AppAlert';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { requireOptionalNativeModule } from 'expo-modules-core';
import * as ImagePicker from 'expo-image-picker';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  Crop,
  FolderOpen,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  RotateCcw,
  Video,
  X,
  Zap,
  ZapOff,
} from 'lucide-react-native';
import { THEME } from '../../constants/theme';

// Nạp an toàn module native qua requireOptionalNativeModule để không bao giờ gây màn hình đỏ.
type ExpoCameraModule = typeof import('expo-camera');
type MediaLibraryLegacyModule = typeof import('expo-media-library/legacy');
type ExpoImageManipulatorModule = typeof import('expo-image-manipulator');

let cachedCameraModule: ExpoCameraModule | null | undefined;
let cachedMediaLibrary: MediaLibraryLegacyModule | null | undefined;
let cachedManipulatorModule: ExpoImageManipulatorModule | null | undefined;

function getExpoCameraModule(): ExpoCameraModule | null {
  if (cachedCameraModule !== undefined) return cachedCameraModule;
  if (!requireOptionalNativeModule('ExpoCamera')) {
    cachedCameraModule = null;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedCameraModule = require('expo-camera') as ExpoCameraModule;
  } catch {
    cachedCameraModule = null;
  }
  return cachedCameraModule;
}

function getMediaLibraryModule(): MediaLibraryLegacyModule | null {
  if (cachedMediaLibrary !== undefined) return cachedMediaLibrary;
  if (!requireOptionalNativeModule('ExpoMediaLibrary')) {
    cachedMediaLibrary = null;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedMediaLibrary = require('expo-media-library/legacy') as MediaLibraryLegacyModule;
  } catch {
    cachedMediaLibrary = null;
  }
  return cachedMediaLibrary;
}

function getManipulatorModule(): ExpoImageManipulatorModule | null {
  if (cachedManipulatorModule !== undefined) return cachedManipulatorModule;
  if (!requireOptionalNativeModule('ExpoImageManipulator')) {
    cachedManipulatorModule = null;
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedManipulatorModule = require('expo-image-manipulator') as ExpoImageManipulatorModule;
  } catch {
    cachedManipulatorModule = null;
  }
  return cachedManipulatorModule;
}

interface GalleryItem {
  id: string;
  uri: string;
  filename: string;
  width: number;
  height: number;
  mediaType: string;
  duration: number;
}

interface AlbumOption {
  id: string | null;
  title: string;
  assetCount?: number;
}

interface CapturedPhoto {
  uri: string;
  width: number;
  height: number;
  fileName?: string;
  fromCamera?: boolean;
}

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type AspectPreset = 'free' | '1:1' | '4:3' | '3:4';
type ModalMode = 'camera' | 'gallery' | 'preview';

interface MediaPickerButtonProps {
  onCapturePhoto: (asset: ImagePicker.ImagePickerAsset) => void | Promise<void>;
  onPickLibrary: () => void | Promise<void>;
  label?: string;
  subLabel?: string;
  imagesOnly?: boolean;
  disabled?: boolean;
  loading?: boolean;
  variant?: 'box' | 'compact';
}

const MIN_CROP_SIZE = 72;
const GRID_COLUMNS = 3;
const GRID_GAP = 2;

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const MediaPickerButton: React.FC<MediaPickerButtonProps> = ({
  onCapturePhoto,
  onPickLibrary,
  label,
  subLabel,
  imagesOnly = false,
  disabled = false,
  loading = false,
  variant = 'box',
}) => {
  const insets = useSafeAreaInsets();
  const cameraModule = getExpoCameraModule();
  const CameraViewComp = cameraModule?.CameraView ?? null;

  const tileSize = useMemo(
    () => Math.floor((Dimensions.get('window').width - GRID_GAP * (GRID_COLUMNS - 1)) / GRID_COLUMNS),
    [],
  );

  const cameraRef = useRef<{
    takePictureAsync: (opts?: { quality?: number }) => Promise<{ uri: string; width: number; height: number } | undefined>;
  } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [mode, setMode] = useState<ModalMode>('camera');
  const [cameraGranted, setCameraGranted] = useState(false);
  const [libraryGranted, setLibraryGranted] = useState(false);
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [flash, setFlash] = useState<'off' | 'on'>('off');
  const [capturing, setCapturing] = useState(false);
  const [shutterFlash, setShutterFlash] = useState(false);

  // Dữ liệu thư viện ảnh (dùng chung cho dải ảnh gần đây trên camera & lưới 3 cột)
  const [assets, setAssets] = useState<GalleryItem[]>([]);
  const [loadingGrid, setLoadingGrid] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [endCursor, setEndCursor] = useState<string | undefined>();
  const [hasNextPage, setHasNextPage] = useState(false);
  const [albums, setAlbums] = useState<AlbumOption[]>([{ id: null, title: 'Thư viện' }]);
  const [selectedAlbum, setSelectedAlbum] = useState<AlbumOption>({ id: null, title: 'Thư viện' });
  const [showAlbumDropdown, setShowAlbumDropdown] = useState(false);

  // Trạng thái xem trước & cắt ảnh tùy chọn
  const [capturedPhoto, setCapturedPhoto] = useState<CapturedPhoto | null>(null);
  const [isCropping, setIsCropping] = useState(false);
  const [applyingCrop, setApplyingCrop] = useState(false);
  const [aspectPreset, setAspectPreset] = useState<AspectPreset>('free');

  const [stageSize, setStageSize] = useState({ width: 0, height: 0 });
  const [cropRect, setCropRect] = useState<CropRect>({ x: 0, y: 0, w: 0, h: 0 });
  const dragOriginRef = useRef<{ pageX: number; pageY: number; rect: CropRect }>({
    pageX: 0,
    pageY: 0,
    rect: { x: 0, y: 0, w: 0, h: 0 },
  });

  const buttonLabel = label ?? (imagesOnly ? 'Thêm hình ảnh' : 'Thêm ảnh / video');
  const isDisabled = disabled || loading;

  const imageBounds = useMemo(() => {
    if (!capturedPhoto || stageSize.width <= 0 || stageSize.height <= 0) {
      return { x: 0, y: 0, w: 0, h: 0 };
    }
    const imgRatio = capturedPhoto.width / Math.max(capturedPhoto.height, 1);
    const stageRatio = stageSize.width / Math.max(stageSize.height, 1);
    let w = stageSize.width;
    let h = stageSize.height;
    if (imgRatio > stageRatio) {
      h = stageSize.width / imgRatio;
    } else {
      w = stageSize.height * imgRatio;
    }
    return {
      x: (stageSize.width - w) / 2,
      y: (stageSize.height - h) / 2,
      w,
      h,
    };
  }, [capturedPhoto, stageSize]);

  const loadGalleryPage = useCallback(
    async (albumId: string | null, afterCursor?: string) => {
      const ml = getMediaLibraryModule();
      if (!ml) return;

      if (afterCursor) setLoadingMore(true);
      else setLoadingGrid(true);

      try {
        const mediaTypes = imagesOnly
          ? [ml.MediaType.photo]
          : [ml.MediaType.photo, ml.MediaType.video];
        const page = await ml.getAssetsAsync({
          first: 36,
          after: afterCursor,
          album: albumId ?? undefined,
          mediaType: mediaTypes,
          sortBy: [[ml.SortBy.creationTime, false]],
        });

        const mapped: GalleryItem[] = page.assets.map((item) => ({
          id: item.id,
          uri: item.uri,
          filename: item.filename,
          width: item.width || 1080,
          height: item.height || 1440,
          mediaType: item.mediaType,
          duration: item.duration || 0,
        }));

        setAssets((prev) => (afterCursor ? [...prev, ...mapped] : mapped));
        setEndCursor(page.endCursor);
        setHasNextPage(page.hasNextPage);
      } catch {
        // Bỏ qua nếu chưa tải được danh sách ảnh.
      } finally {
        setLoadingGrid(false);
        setLoadingMore(false);
      }
    },
    [imagesOnly],
  );

  const loadAlbums = useCallback(async () => {
    const ml = getMediaLibraryModule();
    if (!ml) return;
    try {
      const list = await ml.getAlbumsAsync({ includeSmartAlbums: true });
      const nonEmpty: AlbumOption[] = list
        .filter((a) => a.assetCount > 0)
        .sort((a, b) => b.assetCount - a.assetCount)
        .slice(0, 12)
        .map((a) => ({ id: a.id, title: a.title, assetCount: a.assetCount }));
      setAlbums([{ id: null, title: 'Thư viện' }, ...nonEmpty]);
    } catch {
      setAlbums([{ id: null, title: 'Thư viện' }]);
    }
  }, []);

  const ensureLibraryLoaded = useCallback(async () => {
    const ml = getMediaLibraryModule();
    if (!ml) return;
    try {
      const perm = await ml.requestPermissionsAsync();
      setLibraryGranted(perm.granted);
      if (perm.granted) {
        await Promise.all([loadGalleryPage(null), loadAlbums()]);
      }
    } catch {
      setLibraryGranted(false);
    }
  }, [loadAlbums, loadGalleryPage]);

  const requestCameraPermissionSafe = async (): Promise<boolean> => {
    try {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      setCameraGranted(perm.granted);
      return perm.granted;
    } catch {
      return false;
    }
  };

  const handleOpenCamera = async () => {
    setCapturedPhoto(null);
    setIsCropping(false);
    setShowAlbumDropdown(false);
    setSelectedAlbum({ id: null, title: 'Thư viện' });
    setMode('camera');
    setModalOpen(true);

    // Xin quyền camera và nạp sẵn dải ảnh gần đây kiểu Facebook
    await requestCameraPermissionSafe();
    void ensureLibraryLoaded();
  };

  const handleCloseAll = () => {
    setIsCropping(false);
    setCapturedPhoto(null);
    setShowAlbumDropdown(false);
    setModalOpen(false);
  };

  const handleOpenSystemLibrary = () => {
    setModalOpen(false);
    setCapturedPhoto(null);
    setIsCropping(false);
    setTimeout(() => {
      void onPickLibrary();
    }, 150);
  };

  const handleOpenGalleryGrid = () => {
    const ml = getMediaLibraryModule();
    // Trên Android 13+, nếu bản APK chưa có quyền READ_MEDIA_IMAGES thì mở thẳng trình chọn ảnh gốc của điện thoại.
    if (!ml || !libraryGranted || assets.length === 0) {
      handleOpenSystemLibrary();
      return;
    }
    setMode('gallery');
  };

  const handleSelectAlbum = (album: AlbumOption) => {
    setSelectedAlbum(album);
    setShowAlbumDropdown(false);
    setEndCursor(undefined);
    setHasNextPage(false);
    void loadGalleryPage(album.id);
  };

  const handleSelectGalleryItem = async (item: GalleryItem) => {
    const ml = getMediaLibraryModule();
    let usableUri = item.uri;
    if (ml) {
      try {
        const info = await ml.getAssetInfoAsync(item.id);
        if (info?.localUri) {
          usableUri = info.localUri;
        }
      } catch {
        // Dùng lại item.uri nếu không lấy được localUri.
      }
    }

    if (item.mediaType === 'video') {
      const asset = {
        uri: usableUri,
        width: item.width,
        height: item.height,
        fileName: item.filename || `reliva-${item.id}.mp4`,
        mimeType: 'video/mp4',
        type: 'video',
      } as ImagePicker.ImagePickerAsset;
      setModalOpen(false);
      setTimeout(() => {
        void onCapturePhoto(asset);
      }, 100);
      return;
    }

    setCapturedPhoto({
      uri: usableUri,
      width: item.width,
      height: item.height,
      fileName: item.filename || `reliva-${item.id}.jpg`,
      fromCamera: false,
    });
    setIsCropping(false);
    setMode('preview');
  };

  const launchSystemCameraIntoPreview = async () => {
    try {
      const granted = await requestCameraPermissionSafe();
      if (!granted) {
        Alert.alert('Quyền máy ảnh', 'Vui lòng cấp quyền máy ảnh để chụp ảnh.');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 0.85,
      });
      if (!result.canceled && result.assets[0]) {
        const asset = result.assets[0];
        setCapturedPhoto({
          uri: asset.uri,
          width: asset.width || 1080,
          height: asset.height || 1440,
          fileName: asset.fileName ?? undefined,
          fromCamera: true,
        });
        setIsCropping(false);
        setMode('preview');
      }
    } catch {
      Alert.alert('Thông báo', 'Không thể mở máy ảnh.');
    }
  };

  const handleShutter = async () => {
    if (!CameraViewComp) {
      await launchSystemCameraIntoPreview();
      return;
    }
    if (!cameraRef.current || capturing) return;
    setCapturing(true);
    setShutterFlash(true);
    setTimeout(() => setShutterFlash(false), 110);
    try {
      const photo = await cameraRef.current.takePictureAsync({
        quality: 0.85,
      });
      if (photo?.uri) {
        setCapturedPhoto({
          uri: photo.uri,
          width: photo.width || 1080,
          height: photo.height || 1440,
          fromCamera: true,
        });
        setIsCropping(false);
        setMode('preview');
      }
    } catch {
      Alert.alert('Thông báo', 'Không thể chụp ảnh. Vui lòng thử lại.');
    } finally {
      setCapturing(false);
    }
  };

  const initCropRect = (preset: AspectPreset = 'free') => {
    const b = imageBounds;
    if (b.w <= 0 || b.h <= 0) return;

    if (preset === 'free') {
      const padX = b.w * 0.06;
      const padY = b.h * 0.06;
      setCropRect({
        x: b.x + padX,
        y: b.y + padY,
        w: Math.max(b.w - padX * 2, MIN_CROP_SIZE),
        h: Math.max(b.h - padY * 2, MIN_CROP_SIZE),
      });
      return;
    }

    const targetRatio = preset === '1:1' ? 1 : preset === '4:3' ? 4 / 3 : 3 / 4;
    let w = b.w * 0.88;
    let h = w / targetRatio;
    if (h > b.h * 0.88) {
      h = b.h * 0.88;
      w = h * targetRatio;
    }
    setCropRect({
      x: b.x + (b.w - w) / 2,
      y: b.y + (b.h - h) / 2,
      w,
      h,
    });
  };

  const handleCropMoveGrant = (e: GestureResponderEvent) => {
    dragOriginRef.current = {
      pageX: e.nativeEvent.pageX,
      pageY: e.nativeEvent.pageY,
      rect: cropRect,
    };
  };

  const handleCropMove = (e: GestureResponderEvent) => {
    const { pageX, pageY, rect } = dragOriginRef.current;
    const dx = e.nativeEvent.pageX - pageX;
    const dy = e.nativeEvent.pageY - pageY;
    const nextX = Math.min(Math.max(rect.x + dx, imageBounds.x), imageBounds.x + imageBounds.w - rect.w);
    const nextY = Math.min(Math.max(rect.y + dy, imageBounds.y), imageBounds.y + imageBounds.h - rect.h);
    setCropRect({ ...rect, x: nextX, y: nextY });
  };

  const handleCornerResizeGrant = (e: GestureResponderEvent) => {
    dragOriginRef.current = {
      pageX: e.nativeEvent.pageX,
      pageY: e.nativeEvent.pageY,
      rect: cropRect,
    };
  };

  const handleCornerResizeMove = (corner: 'tl' | 'tr' | 'bl' | 'br', e: GestureResponderEvent) => {
    const { pageX, pageY, rect } = dragOriginRef.current;
    const dx = e.nativeEvent.pageX - pageX;
    const dy = e.nativeEvent.pageY - pageY;
    const b = imageBounds;

    let { x, y, w, h } = rect;
    if (corner === 'br') {
      w = Math.min(Math.max(rect.w + dx, MIN_CROP_SIZE), b.x + b.w - rect.x);
      h = Math.min(Math.max(rect.h + dy, MIN_CROP_SIZE), b.y + b.h - rect.y);
    } else if (corner === 'bl') {
      const maxDx = rect.w - MIN_CROP_SIZE;
      const minDx = b.x - rect.x;
      const clampedDx = Math.min(Math.max(dx, minDx), maxDx);
      x = rect.x + clampedDx;
      w = rect.w - clampedDx;
      h = Math.min(Math.max(rect.h + dy, MIN_CROP_SIZE), b.y + b.h - rect.y);
    } else if (corner === 'tr') {
      const maxDy = rect.h - MIN_CROP_SIZE;
      const minDy = b.y - rect.y;
      const clampedDy = Math.min(Math.max(dy, minDy), maxDy);
      y = rect.y + clampedDy;
      h = rect.h - clampedDy;
      w = Math.min(Math.max(rect.w + dx, MIN_CROP_SIZE), b.x + b.w - rect.x);
    } else {
      const maxDx = rect.w - MIN_CROP_SIZE;
      const minDx = b.x - rect.x;
      const clampedDx = Math.min(Math.max(dx, minDx), maxDx);
      const maxDy = rect.h - MIN_CROP_SIZE;
      const minDy = b.y - rect.y;
      const clampedDy = Math.min(Math.max(dy, minDy), maxDy);
      x = rect.x + clampedDx;
      w = rect.w - clampedDx;
      y = rect.y + clampedDy;
      h = rect.h - clampedDy;
    }

    setAspectPreset('free');
    setCropRect({ x, y, w, h });
  };

  const handleStartCrop = () => {
    if (!getManipulatorModule()) {
      Alert.alert(
        'Cần cập nhật bản cài đặt',
        'Hãy cài file app-debug.apk mới để sử dụng tính năng cắt ảnh trực tiếp.',
      );
      return;
    }
    setAspectPreset('free');
    setIsCropping(true);
    initCropRect('free');
  };

  const handleApplyCrop = async () => {
    const manipulator = getManipulatorModule();
    if (!capturedPhoto || applyingCrop || !manipulator) return;
    const b = imageBounds;
    const r = cropRect;
    if (b.w <= 0 || b.h <= 0 || r.w <= 0 || r.h <= 0) {
      setIsCropping(false);
      return;
    }

    const scaleX = capturedPhoto.width / b.w;
    const scaleY = capturedPhoto.height / b.h;
    const originX = Math.max(0, Math.round((r.x - b.x) * scaleX));
    const originY = Math.max(0, Math.round((r.y - b.y) * scaleY));
    const width = Math.min(capturedPhoto.width - originX, Math.max(1, Math.round(r.w * scaleX)));
    const height = Math.min(capturedPhoto.height - originY, Math.max(1, Math.round(r.h * scaleY)));

    setApplyingCrop(true);
    try {
      const rendered = await manipulator.ImageManipulator.manipulate(capturedPhoto.uri)
        .crop({ originX, originY, width, height })
        .renderAsync();
      const saved = await rendered.saveAsync({
        format: manipulator.SaveFormat.JPEG,
        compress: 0.85,
      });
      setCapturedPhoto({
        ...capturedPhoto,
        uri: saved.uri,
        width: saved.width,
        height: saved.height,
      });
      setIsCropping(false);
    } catch {
      Alert.alert('Không thể cắt ảnh', 'Vui lòng thử lại hoặc dùng ảnh gốc.');
    } finally {
      setApplyingCrop(false);
    }
  };

  const handleConfirmPhoto = () => {
    if (!capturedPhoto) return;
    const lowerName = (capturedPhoto.fileName || '').toLowerCase();
    const mimeType = lowerName.endsWith('.png') ? 'image/png' : 'image/jpeg';
    const asset = {
      uri: capturedPhoto.uri,
      width: capturedPhoto.width,
      height: capturedPhoto.height,
      fileName: capturedPhoto.fileName || 'reliva-photo.jpg',
      mimeType,
      type: 'image',
    } as ImagePicker.ImagePickerAsset;

    setModalOpen(false);
    setCapturedPhoto(null);
    setIsCropping(false);
    setTimeout(() => {
      void onCapturePhoto(asset);
    }, 100);
  };

  const handleStageLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    setStageSize({ width, height });
  };

  const latestThumbUri = assets[0]?.uri;

  return (
    <>
      {variant === 'compact' ? (
        <TouchableOpacity
          style={[styles.compactBtn, isDisabled && styles.disabledBtn]}
          onPress={() => {
            void handleOpenCamera();
          }}
          disabled={isDisabled}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={buttonLabel}
        >
          {loading ? (
            <ActivityIndicator size="small" color={THEME.colors.primary.main} />
          ) : (
            <>
              <Camera size={14} color={THEME.colors.primary.main} strokeWidth={2.4} />
              <Text style={styles.compactBtnText}>{buttonLabel}</Text>
            </>
          )}
        </TouchableOpacity>
      ) : (
        <TouchableOpacity
          style={[styles.boxBtn, isDisabled && styles.disabledBtn]}
          onPress={() => {
            void handleOpenCamera();
          }}
          disabled={isDisabled}
          activeOpacity={0.82}
          accessibilityRole="button"
          accessibilityLabel={buttonLabel}
        >
          {loading ? (
            <ActivityIndicator size="small" color={THEME.colors.primary.main} />
          ) : (
            <View style={styles.boxInner}>
              <View style={styles.boxIconBadge}>
                <Camera size={18} color={THEME.colors.primary.main} strokeWidth={2.2} />
                <View style={styles.plusDot}>
                  <Plus size={10} color="#FFFFFF" strokeWidth={3} />
                </View>
              </View>
              <View style={styles.boxTextCol}>
                <Text style={styles.boxLabel}>{buttonLabel}</Text>
                {subLabel ? <Text style={styles.boxSubLabel}>{subLabel}</Text> : null}
              </View>
            </View>
          )}
        </TouchableOpacity>
      )}

      {/* Trải nghiệm Camera + Dải ảnh gần đây + Thư viện 3 cột + Cắt tùy chọn kiểu Facebook */}
      <Modal
        visible={modalOpen}
        animationType="slide"
        statusBarTranslucent
        onRequestClose={handleCloseAll}
      >
        {mode === 'preview' && capturedPhoto ? (
          /* === 1. MÀN HÌNH XEM TRƯỚC & CẮT ẢNH TÙY CHỌN (KIỂU FACEBOOK) === */
          <View style={styles.cameraModalRoot}>
            <View style={[styles.topOverlayBar, { paddingTop: Math.max(insets.top, 16) + 6 }]}>
              <TouchableOpacity
                style={styles.iconCircleDark}
                onPress={
                  isCropping
                    ? () => setIsCropping(false)
                    : () => setMode(capturedPhoto.fromCamera ? 'camera' : 'gallery')
                }
                activeOpacity={0.8}
              >
                <ChevronLeft size={24} color="#FFFFFF" />
              </TouchableOpacity>

              <Text style={styles.topTitle}>
                {isCropping ? 'Cắt ảnh' : 'Xem trước'}
              </Text>

              {!isCropping ? (
                <TouchableOpacity
                  style={styles.cropTopPill}
                  onPress={handleStartCrop}
                  activeOpacity={0.8}
                >
                  <Crop size={16} color="#FFFFFF" strokeWidth={2.2} />
                  <Text style={styles.cropTopPillText}>Cắt</Text>
                </TouchableOpacity>
              ) : (
                <View style={styles.topSpacer} />
              )}
            </View>

            <View style={styles.previewStage} onLayout={handleStageLayout}>
              <Image
                source={{ uri: capturedPhoto.uri }}
                style={styles.previewImage}
                resizeMode="contain"
              />

              {isCropping && cropRect.w > 0 && cropRect.h > 0 ? (
                <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
                  <View style={[styles.maskBand, { top: 0, left: 0, right: 0, height: cropRect.y }]} />
                  <View
                    style={[
                      styles.maskBand,
                      { top: cropRect.y, left: 0, width: cropRect.x, height: cropRect.h },
                    ]}
                  />
                  <View
                    style={[
                      styles.maskBand,
                      {
                        top: cropRect.y,
                        left: cropRect.x + cropRect.w,
                        right: 0,
                        height: cropRect.h,
                      },
                    ]}
                  />
                  <View
                    style={[
                      styles.maskBand,
                      { top: cropRect.y + cropRect.h, left: 0, right: 0, bottom: 0 },
                    ]}
                  />

                  <View
                    style={[
                      styles.cropBox,
                      {
                        left: cropRect.x,
                        top: cropRect.y,
                        width: cropRect.w,
                        height: cropRect.h,
                      },
                    ]}
                    onStartShouldSetResponder={() => true}
                    onMoveShouldSetResponder={() => true}
                    onResponderGrant={handleCropMoveGrant}
                    onResponderMove={handleCropMove}
                  >
                    {/* Lưới 3x3 căn bố cục */}
                    <View style={[styles.gridLineV, { left: '33.3%' }]} pointerEvents="none" />
                    <View style={[styles.gridLineV, { left: '66.6%' }]} pointerEvents="none" />
                    <View style={[styles.gridLineH, { top: '33.3%' }]} pointerEvents="none" />
                    <View style={[styles.gridLineH, { top: '66.6%' }]} pointerEvents="none" />

                    {/* 4 góc kéo tự do */}
                    <View
                      style={[styles.cornerTouch, styles.cornerTouchTL]}
                      onStartShouldSetResponder={() => true}
                      onMoveShouldSetResponder={() => true}
                      onResponderTerminationRequest={() => false}
                      onResponderGrant={handleCornerResizeGrant}
                      onResponderMove={(e) => handleCornerResizeMove('tl', e)}
                    >
                      <View style={[styles.cornerMark, styles.cornerTL]} />
                    </View>
                    <View
                      style={[styles.cornerTouch, styles.cornerTouchTR]}
                      onStartShouldSetResponder={() => true}
                      onMoveShouldSetResponder={() => true}
                      onResponderTerminationRequest={() => false}
                      onResponderGrant={handleCornerResizeGrant}
                      onResponderMove={(e) => handleCornerResizeMove('tr', e)}
                    >
                      <View style={[styles.cornerMark, styles.cornerTR]} />
                    </View>
                    <View
                      style={[styles.cornerTouch, styles.cornerTouchBL]}
                      onStartShouldSetResponder={() => true}
                      onMoveShouldSetResponder={() => true}
                      onResponderTerminationRequest={() => false}
                      onResponderGrant={handleCornerResizeGrant}
                      onResponderMove={(e) => handleCornerResizeMove('bl', e)}
                    >
                      <View style={[styles.cornerMark, styles.cornerBL]} />
                    </View>
                    <View
                      style={[styles.cornerTouch, styles.cornerTouchBR]}
                      onStartShouldSetResponder={() => true}
                      onMoveShouldSetResponder={() => true}
                      onResponderTerminationRequest={() => false}
                      onResponderGrant={handleCornerResizeGrant}
                      onResponderMove={(e) => handleCornerResizeMove('br', e)}
                    >
                      <View style={[styles.cornerMark, styles.cornerBR]} />
                    </View>
                  </View>
                </View>
              ) : null}
            </View>

            {isCropping ? (
              <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
                <View style={styles.presetRow}>
                  {(['free', '1:1', '4:3', '3:4'] as AspectPreset[]).map((preset) => (
                    <TouchableOpacity
                      key={preset}
                      style={[
                        styles.presetChip,
                        aspectPreset === preset && styles.presetChipActive,
                      ]}
                      onPress={() => {
                        setAspectPreset(preset);
                        initCropRect(preset);
                      }}
                      activeOpacity={0.8}
                    >
                      <Text
                        style={[
                          styles.presetChipText,
                          aspectPreset === preset && styles.presetChipTextActive,
                        ]}
                      >
                        {preset === 'free' ? 'Tự do' : preset}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={styles.previewActionsRow}>
                  <TouchableOpacity
                    style={styles.secondaryActionBtn}
                    onPress={() => setIsCropping(false)}
                    disabled={applyingCrop}
                    activeOpacity={0.8}
                  >
                    <Text style={styles.secondaryActionText}>Hủy</Text>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.primaryActionBtn}
                    onPress={() => {
                      void handleApplyCrop();
                    }}
                    disabled={applyingCrop}
                    activeOpacity={0.85}
                  >
                    {applyingCrop ? (
                      <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                      <>
                        <Check size={18} color="#FFFFFF" strokeWidth={2.6} />
                        <Text style={styles.primaryActionText}>Xong</Text>
                      </>
                    )}
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
                <View style={styles.previewActionsRow}>
                  <TouchableOpacity
                    style={styles.secondaryActionBtn}
                    onPress={() => setMode(capturedPhoto.fromCamera ? 'camera' : 'gallery')}
                    activeOpacity={0.8}
                  >
                    <View style={styles.inlineBtnRow}>
                      <RotateCcw size={16} color="#FFFFFF" />
                      <Text style={styles.secondaryActionText}>
                        {capturedPhoto.fromCamera ? 'Chụp lại' : 'Chọn lại'}
                      </Text>
                    </View>
                  </TouchableOpacity>

                  <TouchableOpacity
                    style={styles.primaryActionBtn}
                    onPress={handleConfirmPhoto}
                    activeOpacity={0.85}
                  >
                    <Check size={18} color="#FFFFFF" strokeWidth={2.6} />
                    <Text style={styles.primaryActionText}>Sử dụng ảnh</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        ) : mode === 'gallery' ? (
          /* === 2. THƯ VIỆN ẢNH LƯỚI 3 CỘT KIỂU FACEBOOK (CÓ NÚT MÁY ẢNH GÓC PHẢI) === */
          <View style={[styles.galleryRoot, { paddingTop: Math.max(insets.top, 12) }]}>
            <View style={styles.galleryHeader}>
              <TouchableOpacity
                style={styles.galleryBackBtn}
                onPress={() => setMode('camera')}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              >
                <ChevronLeft size={26} color={THEME.colors.text.primary} />
              </TouchableOpacity>
              <Text style={styles.galleryHeaderTitle}>Thư viện ảnh</Text>
              <TouchableOpacity
                style={styles.galleryBackBtn}
                onPress={handleOpenSystemLibrary}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityLabel="Mở trình chọn tệp hệ thống"
              >
                <FolderOpen size={20} color={THEME.colors.primary.main} />
              </TouchableOpacity>
            </View>

            <View style={styles.gallerySubBar}>
              <TouchableOpacity
                style={styles.albumPickerBtn}
                onPress={() => setShowAlbumDropdown((prev) => !prev)}
                activeOpacity={0.75}
              >
                <Text style={styles.albumPickerText} numberOfLines={1}>
                  {selectedAlbum.title}
                </Text>
                <ChevronDown size={18} color={THEME.colors.text.primary} />
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.cameraIconBtn}
                onPress={() => setMode('camera')}
                activeOpacity={0.75}
                accessibilityRole="button"
                accessibilityLabel="Quay lại màn hình chụp ảnh"
              >
                <Camera size={24} color={THEME.colors.text.primary} strokeWidth={2.2} />
              </TouchableOpacity>
            </View>

            {showAlbumDropdown ? (
              <View style={styles.albumDropdown}>
                {albums.map((album) => {
                  const isSelected = album.id === selectedAlbum.id;
                  return (
                    <TouchableOpacity
                      key={album.id ?? 'all'}
                      style={[styles.albumRow, isSelected && styles.albumRowActive]}
                      onPress={() => handleSelectAlbum(album)}
                      activeOpacity={0.75}
                    >
                      <Text style={[styles.albumRowTitle, isSelected && styles.albumRowTitleActive]}>
                        {album.title}
                      </Text>
                      {album.assetCount !== undefined ? (
                        <Text style={styles.albumRowCount}>{album.assetCount}</Text>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}

            {!libraryGranted ? (
              <View style={styles.emptyGallery}>
                <ImageIcon size={40} color={THEME.colors.text.muted} />
                <Text style={styles.emptyGalleryTitle}>Chưa có quyền truy cập thư viện</Text>
                <Text style={styles.emptyGalleryDesc}>
                  Cấp quyền để xem lưới ảnh ngay tại đây hoặc mở trình chọn tệp hệ thống.
                </Text>
                <TouchableOpacity
                  style={styles.fallbackSystemBtn}
                  onPress={handleOpenSystemLibrary}
                  activeOpacity={0.85}
                >
                  <Text style={styles.fallbackSystemBtnText}>Mở trình chọn hệ thống</Text>
                </TouchableOpacity>
              </View>
            ) : loadingGrid ? (
              <View style={styles.emptyGallery}>
                <ActivityIndicator size="large" color={THEME.colors.primary.main} />
                <Text style={styles.emptyGalleryDesc}>Đang tải thư viện ảnh...</Text>
              </View>
            ) : (
              <FlatList
                data={assets}
                keyExtractor={(item) => item.id}
                numColumns={GRID_COLUMNS}
                columnWrapperStyle={styles.gridRow}
                contentContainerStyle={{ paddingBottom: Math.max(insets.bottom, 16) }}
                onEndReachedThreshold={0.4}
                onEndReached={() => {
                  if (hasNextPage && !loadingMore && endCursor) {
                    void loadGalleryPage(selectedAlbum.id, endCursor);
                  }
                }}
                ListFooterComponent={
                  loadingMore ? (
                    <View style={styles.footerLoader}>
                      <ActivityIndicator size="small" color={THEME.colors.primary.main} />
                    </View>
                  ) : undefined
                }
                ListEmptyComponent={
                  <View style={styles.emptyGallery}>
                    <ImageIcon size={38} color={THEME.colors.text.muted} />
                    <Text style={styles.emptyGalleryTitle}>Không có ảnh trong mục này</Text>
                  </View>
                }
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={{ width: tileSize, height: tileSize, position: 'relative' }}
                    onPress={() => {
                      void handleSelectGalleryItem(item);
                    }}
                    activeOpacity={0.8}
                  >
                    <Image
                      source={{ uri: item.uri }}
                      style={styles.gridTileImage}
                      resizeMode="cover"
                    />
                    {item.mediaType === 'video' ? (
                      <View style={styles.videoBadge}>
                        <Video size={11} color="#FFFFFF" />
                        <Text style={styles.videoBadgeText}>{formatDuration(item.duration)}</Text>
                      </View>
                    ) : null}
                  </TouchableOpacity>
                )}
              />
            )}
          </View>
        ) : (
          /* === 3. MÀN HÌNH CAMERA TRỰC TIẾP + DẢI ẢNH GẦN ĐÂY KIỂU FACEBOOK === */
          <View style={styles.cameraModalRoot}>
            {!cameraGranted && CameraViewComp ? (
              <View style={styles.permissionWrap}>
                <TouchableOpacity
                  style={[styles.closePermBtn, { top: Math.max(insets.top, 16) + 8 }]}
                  onPress={handleCloseAll}
                >
                  <X size={22} color="#FFFFFF" />
                </TouchableOpacity>
                <Camera size={46} color="#FFFFFF" />
                <Text style={styles.permTitle}>Cần quyền truy cập máy ảnh</Text>
                <Text style={styles.permDesc}>
                  Cho phép ứng dụng mở máy ảnh chụp trực tiếp, hoặc mở thư viện để chọn ảnh có sẵn.
                </Text>
                <TouchableOpacity
                  style={styles.permPrimaryBtn}
                  onPress={() => {
                    void requestCameraPermissionSafe();
                  }}
                  activeOpacity={0.85}
                >
                  <Text style={styles.permPrimaryText}>Cấp quyền máy ảnh</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.permSecondaryBtn}
                  onPress={handleOpenGalleryGrid}
                  activeOpacity={0.8}
                >
                  <ImageIcon size={18} color="#FFFFFF" />
                  <Text style={styles.permSecondaryText}>Mở thư viện ảnh</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.liveCameraWrap}>
                {CameraViewComp ? (
                  <CameraViewComp
                    ref={cameraRef as never}
                    style={StyleSheet.absoluteFill}
                    facing={facing}
                    flash={flash}
                  />
                ) : (
                  <View style={styles.fallbackStage}>
                    <Camera size={50} color="rgba(255, 255, 255, 0.72)" />
                    <Text style={styles.fallbackTitle}>Chạm nút tròn bên dưới để chụp ảnh</Text>
                    <Text style={styles.fallbackDesc}>
                      Hoặc chọn tệp từ thư viện ở góc trái.
                    </Text>
                  </View>
                )}

                {shutterFlash ? <View style={styles.shutterFlashOverlay} pointerEvents="none" /> : null}

                {/* Thanh trên: Đóng (trái) · Flash & Đảo cam (phải) */}
                <View style={[styles.topOverlayBar, { paddingTop: Math.max(insets.top, 16) + 6 }]}>
                  <TouchableOpacity
                    style={styles.iconCircleDark}
                    onPress={handleCloseAll}
                    activeOpacity={0.8}
                    accessibilityLabel="Đóng máy ảnh"
                  >
                    <X size={22} color="#FFFFFF" />
                  </TouchableOpacity>

                  {CameraViewComp ? (
                    <View style={styles.topRightActions}>
                      <TouchableOpacity
                        style={styles.iconCircleDark}
                        onPress={() => setFlash((prev) => (prev === 'off' ? 'on' : 'off'))}
                        activeOpacity={0.8}
                        accessibilityLabel="Bật tắt đèn flash"
                      >
                        {flash === 'on' ? (
                          <Zap size={20} color="#FACC15" />
                        ) : (
                          <ZapOff size={20} color="#FFFFFF" />
                        )}
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <View style={styles.topSpacer} />
                  )}
                </View>

                {/* Khối điều khiển dưới: Dải ảnh gần đây lướt ngang + Thanh nút chụp */}
                <View style={styles.cameraFooterContainer}>
                  {assets.length > 0 ? (
                    <FlatList
                      data={assets.slice(0, 18)}
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      keyExtractor={(item) => item.id}
                      contentContainerStyle={styles.recentStripContent}
                      renderItem={({ item }) => (
                        <TouchableOpacity
                          style={styles.recentThumbWrap}
                          onPress={() => {
                            void handleSelectGalleryItem(item);
                          }}
                          activeOpacity={0.8}
                        >
                          <Image
                            source={{ uri: item.uri }}
                            style={styles.recentThumbImg}
                            resizeMode="cover"
                          />
                          {item.mediaType === 'video' ? (
                            <View style={styles.recentVideoDot}>
                              <Video size={10} color="#FFFFFF" />
                            </View>
                          ) : null}
                        </TouchableOpacity>
                      )}
                    />
                  ) : null}

                  <View
                    style={[
                      styles.cameraControlsBar,
                      { paddingBottom: Math.max(insets.bottom, 20) + 10 },
                    ]}
                  >
                    {/* Góc trái: Ảnh thu nhỏ mới nhất mở Thư viện ảnh lưới 3 cột */}
                    <TouchableOpacity
                      style={styles.sideControlBtn}
                      onPress={handleOpenGalleryGrid}
                      activeOpacity={0.8}
                      accessibilityLabel="Mở thư viện ảnh trên máy"
                    >
                      <View style={styles.galleryThumbBtn}>
                        {latestThumbUri ? (
                          <Image
                            source={{ uri: latestThumbUri }}
                            style={styles.galleryThumbPreview}
                            resizeMode="cover"
                          />
                        ) : (
                          <ImageIcon size={22} color="#FFFFFF" />
                        )}
                      </View>
                      <Text style={styles.sideControlLabel}>Thư viện</Text>
                    </TouchableOpacity>

                    {/* Giữa: Nút chụp ảnh */}
                    <TouchableOpacity
                      style={styles.shutterOuter}
                      onPress={() => {
                        void handleShutter();
                      }}
                      disabled={capturing}
                      activeOpacity={0.85}
                      accessibilityLabel="Chụp ảnh"
                    >
                      <View style={styles.shutterInner}>
                        {capturing ? (
                          <ActivityIndicator size="small" color={THEME.colors.primary.main} />
                        ) : null}
                      </View>
                    </TouchableOpacity>

                    {/* Góc phải: Đảo camera trước/sau */}
                    {CameraViewComp ? (
                      <TouchableOpacity
                        style={styles.sideControlBtn}
                        onPress={() => setFacing((prev) => (prev === 'back' ? 'front' : 'back'))}
                        activeOpacity={0.8}
                        accessibilityLabel="Đảo camera trước sau"
                      >
                        <View style={styles.galleryThumbBtn}>
                          <RefreshCw size={20} color="#FFFFFF" />
                        </View>
                        <Text style={styles.sideControlLabel}>Đảo cam</Text>
                      </TouchableOpacity>
                    ) : (
                      <View style={styles.sideControlBtn} />
                    )}
                  </View>
                </View>
              </View>
            )}
          </View>
        )}
      </Modal>
    </>
  );
};

const styles = StyleSheet.create({
  boxBtn: {
    width: '100%',
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: THEME.colors.primary.border,
    backgroundColor: THEME.colors.primary.bg,
    borderRadius: 14,
    paddingVertical: 14,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxInner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  boxIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  plusDot: {
    position: 'absolute',
    right: -3,
    bottom: -3,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: THEME.colors.primary.main,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  boxTextCol: {
    alignItems: 'flex-start',
  },
  boxLabel: {
    fontSize: 14,
    fontWeight: '800',
    color: THEME.colors.primary.main,
  },
  boxSubLabel: {
    fontSize: 11.5,
    color: THEME.colors.text.secondary,
    marginTop: 1,
  },
  compactBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderColor: THEME.colors.primary.border,
    backgroundColor: THEME.colors.primary.bg,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
  },
  compactBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: THEME.colors.primary.main,
  },
  disabledBtn: {
    opacity: 0.5,
  },
  cameraModalRoot: {
    flex: 1,
    backgroundColor: '#000000',
  },
  liveCameraWrap: {
    flex: 1,
    justifyContent: 'space-between',
  },
  shutterFlashOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(255, 255, 255, 0.7)',
    zIndex: 20,
  },
  fallbackStage: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
    backgroundColor: '#0F172A',
  },
  fallbackTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'center',
    marginTop: 16,
  },
  fallbackDesc: {
    color: 'rgba(255, 255, 255, 0.68)',
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
    marginTop: 8,
  },
  topOverlayBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
    zIndex: 10,
  },
  topRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  topTitle: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '700',
  },
  topSpacer: {
    width: 40,
  },
  iconCircleDark: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(0, 0, 0, 0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cropTopPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
  },
  cropTopPillText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  cameraFooterContainer: {
    backgroundColor: 'rgba(0, 0, 0, 0.48)',
    paddingTop: 10,
  },
  recentStripContent: {
    paddingHorizontal: 12,
    paddingBottom: 12,
    gap: 8,
  },
  recentThumbWrap: {
    width: 62,
    height: 62,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.55)',
    position: 'relative',
  },
  recentThumbImg: {
    width: '100%',
    height: '100%',
  },
  recentVideoDot: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    borderRadius: 6,
    padding: 3,
  },
  cameraControlsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingHorizontal: 24,
    paddingTop: 8,
  },
  sideControlBtn: {
    alignItems: 'center',
    gap: 6,
    width: 72,
  },
  galleryThumbBtn: {
    width: 48,
    height: 48,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryThumbPreview: {
    width: '100%',
    height: '100%',
  },
  sideControlLabel: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  shutterOuter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
  },
  shutterInner: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryRoot: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  galleryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
  },
  galleryBackBtn: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  galleryHeaderTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: THEME.colors.text.primary,
  },
  gallerySubBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
  },
  albumPickerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    maxWidth: '75%',
  },
  albumPickerText: {
    fontSize: 17,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  cameraIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  albumDropdown: {
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: THEME.colors.surface.border,
    paddingVertical: 4,
    maxHeight: 260,
  },
  albumRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  albumRowActive: {
    backgroundColor: THEME.colors.primary.bg,
  },
  albumRowTitle: {
    fontSize: 14.5,
    fontWeight: '600',
    color: THEME.colors.text.primary,
  },
  albumRowTitleActive: {
    color: THEME.colors.primary.main,
    fontWeight: '800',
  },
  albumRowCount: {
    fontSize: 12.5,
    color: THEME.colors.text.muted,
    fontWeight: '600',
  },
  gridRow: {
    gap: GRID_GAP,
    marginBottom: GRID_GAP,
  },
  gridTileImage: {
    width: '100%',
    height: '100%',
    backgroundColor: THEME.colors.surface.background,
  },
  videoBadge: {
    position: 'absolute',
    right: 5,
    bottom: 5,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  videoBadgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
  emptyGallery: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 10,
  },
  emptyGalleryTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: THEME.colors.text.primary,
    textAlign: 'center',
  },
  emptyGalleryDesc: {
    fontSize: 13,
    color: THEME.colors.text.secondary,
    textAlign: 'center',
    lineHeight: 19,
  },
  fallbackSystemBtn: {
    marginTop: 8,
    backgroundColor: THEME.colors.primary.main,
    paddingHorizontal: 18,
    paddingVertical: 12,
    borderRadius: 12,
  },
  fallbackSystemBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  footerLoader: {
    paddingVertical: 16,
    alignItems: 'center',
  },
  previewStage: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#000000',
  },
  previewImage: {
    width: '100%',
    height: '100%',
  },
  maskBand: {
    position: 'absolute',
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
  },
  cropBox: {
    position: 'absolute',
    borderWidth: 1.5,
    borderColor: '#FFFFFF',
  },
  gridLineV: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  gridLineH: {
    position: 'absolute',
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: 'rgba(255, 255, 255, 0.35)',
  },
  cornerTouch: {
    position: 'absolute',
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cornerTouchTL: { top: -14, left: -14 },
  cornerTouchTR: { top: -14, right: -14 },
  cornerTouchBL: { bottom: -14, left: -14 },
  cornerTouchBR: { bottom: -14, right: -14 },
  cornerMark: {
    width: 18,
    height: 18,
    borderColor: '#FFFFFF',
  },
  cornerTL: {
    borderTopWidth: 3.5,
    borderLeftWidth: 3.5,
  },
  cornerTR: {
    borderTopWidth: 3.5,
    borderRightWidth: 3.5,
  },
  cornerBL: {
    borderBottomWidth: 3.5,
    borderLeftWidth: 3.5,
  },
  cornerBR: {
    borderBottomWidth: 3.5,
    borderRightWidth: 3.5,
  },
  bottomBar: {
    backgroundColor: '#111827',
    paddingHorizontal: 18,
    paddingTop: 14,
  },
  presetRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 14,
  },
  presetChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  presetChipActive: {
    backgroundColor: THEME.colors.primary.main,
  },
  presetChipText: {
    color: 'rgba(255, 255, 255, 0.8)',
    fontSize: 12.5,
    fontWeight: '700',
  },
  presetChipTextActive: {
    color: '#FFFFFF',
  },
  previewActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  inlineBtnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  secondaryActionBtn: {
    flex: 1,
    paddingVertical: 13,
    borderRadius: 14,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryActionText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  primaryActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 13,
    paddingHorizontal: 18,
    borderRadius: 14,
    backgroundColor: THEME.colors.primary.main,
  },
  primaryActionText: {
    color: '#FFFFFF',
    fontSize: 14.5,
    fontWeight: '800',
  },
  permissionWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    backgroundColor: '#0F172A',
  },
  closePermBtn: {
    position: 'absolute',
    left: 18,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  permTitle: {
    color: '#FFFFFF',
    fontSize: 19,
    fontWeight: '800',
    marginTop: 16,
    textAlign: 'center',
  },
  permDesc: {
    color: 'rgba(255, 255, 255, 0.78)',
    fontSize: 13.5,
    lineHeight: 20,
    marginTop: 8,
    textAlign: 'center',
  },
  permPrimaryBtn: {
    marginTop: 22,
    width: '100%',
    backgroundColor: THEME.colors.primary.main,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  permPrimaryText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  permSecondaryBtn: {
    marginTop: 12,
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: 'rgba(255, 255, 255, 0.14)',
    paddingVertical: 13,
    borderRadius: 14,
  },
  permSecondaryText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});
