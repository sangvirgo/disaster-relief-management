import React, { useEffect, useState } from 'react';
import { View, Text, Pressable, StyleSheet, Animated, Easing } from 'react-native';
import * as Haptics from 'expo-haptics';
import { AlertTriangle } from 'lucide-react-native';
import { THEME } from '../../constants/theme';

interface SOSButtonProps {
  onPress: () => void;
  title?: string;
  subTitle?: string;
}

export const SOSButton: React.FC<SOSButtonProps> = ({
  onPress,
  title = 'GỬI YÊU CẦU CỨU NẠN',
  subTitle = 'CHẠM ĐỂ BÁO CỨU HỘ KHẨN CẤP',
}) => {
  const [ring1] = useState(() => new Animated.Value(0));
  const [ring2] = useState(() => new Animated.Value(0));
  const [pressScale] = useState(() => new Animated.Value(1));

  useEffect(() => {
    const createWave = (anim: Animated.Value, delay: number) =>
      Animated.loop(
        Animated.sequence([
          Animated.delay(delay),
          Animated.timing(anim, {
            toValue: 1,
            duration: 2000,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }),
          Animated.timing(anim, {
            toValue: 0,
            duration: 0,
            useNativeDriver: true,
          }),
        ]),
      );

    const wave1 = createWave(ring1, 0);
    const wave2 = createWave(ring2, 1000);
    wave1.start();
    wave2.start();
    return () => {
      wave1.stop();
      wave2.stop();
    };
  }, [ring1, ring2]);

  const handlePressIn = () => {
    Animated.spring(pressScale, {
      toValue: 0.93,
      useNativeDriver: true,
      speed: 35,
      bounciness: 6,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(pressScale, {
      toValue: 1,
      useNativeDriver: true,
      speed: 24,
      bounciness: 10,
    }).start();
  };

  const handlePress = () => {
    // Rung haptic mạnh khi ấn nút khẩn cấp
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
    onPress();
  };

  const wave1Style = {
    transform: [{ scale: ring1.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1.42] }) }],
    opacity: ring1.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.42, 0] }),
  };

  const wave2Style = {
    transform: [{ scale: ring2.interpolate({ inputRange: [0, 1], outputRange: [0.95, 1.42] }) }],
    opacity: ring2.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.34, 0] }),
  };

  return (
    <View style={styles.container}>
      {/* Hai vòng sóng radar lan tỏa liên tục */}
      <Animated.View style={[styles.radarWave, wave1Style]} pointerEvents="none" />
      <Animated.View style={[styles.radarWave, wave2Style]} pointerEvents="none" />

      {/* Nút bấm SOS trung tâm có độ nảy lò xo */}
      <Animated.View style={{ transform: [{ scale: pressScale }] }}>
        <Pressable
          style={styles.sosButton}
          onPress={handlePress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          accessibilityRole="button"
          accessibilityLabel={title}
        >
          <AlertTriangle size={36} color={THEME.colors.text.inverse} strokeWidth={2.5} />
          <Text style={styles.buttonText}>{title}</Text>
          <Text style={styles.subText}>{subTitle}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 20,
    height: 220,
  },
  radarWave: {
    position: 'absolute',
    width: 200,
    height: 200,
    borderRadius: 100,
    backgroundColor: THEME.colors.emergency.light,
  },
  sosButton: {
    width: 180,
    height: 180,
    borderRadius: 90,
    backgroundColor: THEME.colors.emergency.main,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    ...THEME.shadows.emergency,
    borderWidth: 4,
    borderColor: '#FFFFFF',
  },
  buttonText: {
    color: THEME.colors.text.inverse,
    fontSize: THEME.typography.fontSizes.sm + 1,
    fontWeight: '900',
    textAlign: 'center',
    marginTop: 6,
    letterSpacing: 0.5,
  },
  subText: {
    color: '#FEE2E2',
    fontSize: 9,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 4,
    letterSpacing: 0.2,
  },
});
