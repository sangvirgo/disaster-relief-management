import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { TransportProvider } from '../features/volunteer/TransportAccess';
import { Stack } from 'expo-router';
import { useAuthStore } from '../store/authStore';
import { AppBottomNav } from '../components/common/AppBottomNav';
import { AppAlert } from '../components/common/AppAlert';
import { useTeamGpsPublisher } from '../store/teamGps';

export default function RootLayout() {
  useTeamGpsPublisher();
  const restoreSession = useAuthStore((state) => state.restoreSession);

  useEffect(() => {
    void restoreSession();
  }, [restoreSession]);

  return (
    <View style={styles.root}>
      <TransportProvider>
        <View style={styles.stackContainer}>
          <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }} />
        </View>
        <AppBottomNav />
      </TransportProvider>
      <AppAlert />
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  stackContainer: {
    flex: 1,
  },
});
