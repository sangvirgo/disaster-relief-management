import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Play, RefreshCw } from 'lucide-react-native';
import { ResponseApi } from '../../api/responseApi';
import { THEME } from '../../constants/theme';
import type { MissionEvidenceItem } from '../../types/api';

interface GalleryProps<T extends MissionEvidenceItem> {
  title: string;
  hideTitle?: boolean;
  items: readonly T[];
  trackingCode?: string;
  onOpen: (item: T) => void;
}

function EvidenceTile<T extends MissionEvidenceItem>({ item, label, trackingCode, onOpen }: {
  item: T;
  label: string;
  trackingCode?: string;
  onOpen: (item: T) => void;
}) {
  const video = item.detected_mime === 'video/mp4';
  const [uri, setUri] = useState<string>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (video) return;
    let active = true;
    // Signed URLs are short-lived. Keep previews local and request a fresh URL on open.
    void ResponseApi.getEvidenceDownloadUrl(item.id, trackingCode).then(result => {
      if (!active) return;
      if (result.url) setUri(result.url);
      else setFailed(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [item.id, trackingCode, video, attempt]);

  return (
    <TouchableOpacity
      style={styles.tile}
      accessibilityRole="button"
      accessibilityLabel={`${failed ? 'Tải lại ảnh' : video ? 'Phát video' : 'Phóng to ảnh'} ${label}`}
      onPress={() => {
        if (!failed) return onOpen(item);
        setUri(undefined);
        setFailed(false);
        setAttempt(value => value + 1);
      }}
    >
      {video ? <>
        <Play size={24} color={THEME.colors.primary.main} />
        <Text style={styles.caption}>Video MP4</Text>
      </> : failed ? <>
        <RefreshCw size={20} color={THEME.colors.primary.main} />
        <Text style={styles.caption}>Tải lại ảnh</Text>
      </> : uri ? (
        <Image source={{ uri }} style={styles.image} resizeMode="cover" onError={() => setFailed(true)} />
      ) : <ActivityIndicator color={THEME.colors.primary.main} />}
    </TouchableOpacity>
  );
}

export function SosEvidenceGallery<T extends MissionEvidenceItem>({ title, hideTitle, items, trackingCode, onOpen }: GalleryProps<T>) {
  if (!items.length) return null;
  return (
    <View style={styles.group}>
      {!hideTitle && <Text style={styles.title}>{title} ({items.length})</Text>}
      <ScrollView horizontal contentContainerStyle={styles.row} showsHorizontalScrollIndicator={false}>
        {items.map((item, index) => (
          <EvidenceTile key={item.id} item={item} label={`${index + 1}, ${title}`} trackingCode={trackingCode} onOpen={onOpen} />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { marginTop: 12, gap: 8 },
  title: { color: THEME.colors.text.primary, fontSize: THEME.typography.fontSizes.sm, fontWeight: '700' },
  row: { gap: 8 },
  tile: {
    width: 88, height: 88, borderRadius: 10, overflow: 'hidden', borderWidth: 1,
    borderColor: THEME.colors.surface.border, backgroundColor: THEME.colors.primary.bg,
    alignItems: 'center', justifyContent: 'center', gap: 4,
  },
  image: { width: '100%', height: '100%' },
  caption: { color: THEME.colors.primary.main, fontSize: 12, fontWeight: '600' },
});
