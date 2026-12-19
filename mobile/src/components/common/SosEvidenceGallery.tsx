import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Play, RefreshCw } from 'lucide-react-native';
import { ResponseApi } from '../../api/responseApi';
import { THEME } from '../../constants/theme';
import type { MissionEvidenceItem } from '../../types/api';
import type { EvidenceLinks } from '../../utils/evidenceLinks';

interface GalleryProps<T extends MissionEvidenceItem> {
  title: string;
  hideTitle?: boolean;
  items: readonly T[];
  trackingCode?: string;
  links?: EvidenceLinks;
  onOpen: (item: T) => void;
}

function EvidenceTile<T extends MissionEvidenceItem>({ item, label, trackingCode, links, onOpen }: {
  item: T;
  label: string;
  trackingCode?: string;
  links?: EvidenceLinks;
  onOpen: (item: T) => void;
}) {
  const video = item.detected_mime === 'video/mp4';
  const [uri, setUri] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (video) return;
    let active = true;
    const download = links ? links.get(item.id) : ResponseApi.getEvidenceDownloadUrl(item.id, trackingCode);
    void download.then(result => {
      if (!active) return;
      if (result.url) setUri(result.url);
      else setFailed(true);
    }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [item.id, trackingCode, links, video, attempt]);

  return (
    <TouchableOpacity
      style={styles.tile}
      accessibilityRole="button"
      accessibilityLabel={`${failed ? 'Tải lại ảnh' : video ? 'Phát video' : 'Phóng to ảnh'} ${label}`}
      onPress={() => {
        if (!failed) return onOpen(item);
        setUri(undefined);
        setLoaded(false);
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
      </> : <>
        {!loaded && <ActivityIndicator color={THEME.colors.primary.main} />}
        {uri && <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover"
          onLoad={() => setLoaded(true)}
          onError={() => { links?.discard(item.id); setFailed(true); }} />}
      </>}
    </TouchableOpacity>
  );
}

export function SosEvidenceGallery<T extends MissionEvidenceItem>({ title, hideTitle, items, trackingCode, links, onOpen }: GalleryProps<T>) {
  // Warm one link for the active group without fetching any video bytes.
  const firstVideo = items.find((item) => item.detected_mime === 'video/mp4')?.id;
  useEffect(() => {
    if (links && firstVideo) void links.get(firstVideo).catch(() => undefined);
  }, [firstVideo, links]);
  if (!items.length) return null;
  return (
    <View style={styles.group}>
      {!hideTitle && <Text style={styles.title}>{title} ({items.length})</Text>}
      <ScrollView horizontal contentContainerStyle={styles.row} showsHorizontalScrollIndicator={false}>
        {items.map((item, index) => (
          <EvidenceTile key={item.id} item={item} label={`${index + 1}, ${title}`} trackingCode={trackingCode} links={links} onOpen={onOpen} />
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
  caption: { color: THEME.colors.primary.main, fontSize: 12, fontWeight: '600' },
});
