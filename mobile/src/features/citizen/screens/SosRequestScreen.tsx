import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import { useAuthStore } from '../../../store/authStore';
import { goBackOrHome } from '../../../navigation/back';
import { SosModeTabs, type SosRequestMode } from '../components/SosModeTabs';
import { CreateSOSScreen } from './CreateSOSScreen';
import { ProxySOSScreen } from './ProxySOSScreen';

interface SosRequestScreenProps {
  initialMode?: SosRequestMode;
}

export const SosRequestScreen: React.FC<SosRequestScreenProps> = ({ initialMode = 'self' }) => {
  const router = useRouter();
  const actorId = useAuthStore((state) => state.user?.id ?? null);
  const authLoading = useAuthStore((state) => state.isLoading);
  const [activeMode, setActiveMode] = useState<SosRequestMode>(initialMode);
  const [mountedSelf, setMountedSelf] = useState(initialMode === 'self');
  const [mountedProxy, setMountedProxy] = useState(initialMode === 'proxy');

  const handleModeChange = (mode: SosRequestMode) => {
    if (mode === 'self' && !mountedSelf) setMountedSelf(true);
    if (mode === 'proxy' && !mountedProxy) setMountedProxy(true);
    setActiveMode(mode);
  };

  return (
    <ScreenContainer
      title="Gửi Yêu Cầu Cứu Nạn"
      subtitle="Báo cho bản thân hoặc người thân gặp nạn"
      onBack={() => goBackOrHome(router)}
    >
      <SosModeTabs activeMode={activeMode} onChange={handleModeChange} />

      {mountedSelf && !authLoading ? (
        <View style={activeMode === 'self' ? styles.visiblePanel : styles.hiddenPanel}>
          <CreateSOSScreen key={actorId ?? 'guest'} embedded />
        </View>
      ) : null}

      {mountedProxy && !authLoading ? (
        <View style={activeMode === 'proxy' ? styles.visiblePanel : styles.hiddenPanel}>
          <ProxySOSScreen key={actorId ?? 'guest'} embedded />
        </View>
      ) : null}
    </ScreenContainer>
  );
};

const styles = StyleSheet.create({
  visiblePanel: {
    display: 'flex',
  },
  hiddenPanel: {
    display: 'none',
  },
});
