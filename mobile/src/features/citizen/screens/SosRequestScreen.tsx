import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ScreenContainer } from '../../../components/common/ScreenContainer';
import { goBackOrHome } from '../../../navigation/back';
import { SosModeTabs, type SosRequestMode } from '../components/SosModeTabs';
import { CreateSOSScreen } from './CreateSOSScreen';
import { ProxySOSScreen } from './ProxySOSScreen';

interface SosRequestScreenProps {
  initialMode?: SosRequestMode;
}

export const SosRequestScreen: React.FC<SosRequestScreenProps> = ({ initialMode = 'self' }) => {
  const router = useRouter();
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

      {mountedSelf ? (
        <View style={activeMode === 'self' ? styles.visiblePanel : styles.hiddenPanel}>
          <CreateSOSScreen embedded />
        </View>
      ) : null}

      {mountedProxy ? (
        <View style={activeMode === 'proxy' ? styles.visiblePanel : styles.hiddenPanel}>
          <ProxySOSScreen embedded />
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
