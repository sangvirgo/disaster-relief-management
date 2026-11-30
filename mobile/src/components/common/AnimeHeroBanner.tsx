import React, { useEffect, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  ImageSourcePropType,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { THEME } from '../../constants/theme';

export type HeroTone = 'primary' | 'emerald' | 'emergency' | 'sky';

const TONE_STYLES: Record<
  HeroTone,
  {
    bg: string;
    border: string;
    badgeBg: string;
    badgeText: string;
    title: string;
    accent: string;
    orb: string;
  }
> = {
  primary: {
    bg: '#EFF6FF',
    border: '#BFDBFE',
    badgeBg: '#DBEAFE',
    badgeText: '#1D4ED8',
    title: '#1E3A8A',
    accent: '#2563EB',
    orb: '#93C5FD',
  },
  emerald: {
    bg: '#ECFDF5',
    border: '#A7F3D0',
    badgeBg: '#D1FAE5',
    badgeText: '#047857',
    title: '#065F46',
    accent: '#10B981',
    orb: '#6EE7B7',
  },
  emergency: {
    bg: '#FEF2F2',
    border: '#FECACA',
    badgeBg: '#FEE2E2',
    badgeText: '#B91C1C',
    title: '#7F1D1D',
    accent: '#DC2626',
    orb: '#FCA5A5',
  },
  sky: {
    bg: '#F0F9FF',
    border: '#BAE6FD',
    badgeBg: '#E0F2FE',
    badgeText: '#0369A1',
    title: '#0C4A6E',
    accent: '#0284C7',
    orb: '#7DD3FC',
  },
};

interface AnimeHeroBannerProps {
  image: ImageSourcePropType;
  badge?: string;
  title: string;
  subtitle?: string;
  tone?: HeroTone;
  children?: React.ReactNode;
}

export const AnimeHeroBanner: React.FC<AnimeHeroBannerProps> = ({
  image,
  badge,
  title,
  subtitle,
  tone = 'primary',
  children,
}) => {
  const palette = TONE_STYLES[tone];
  const [floatAnim] = useState(() => new Animated.Value(0));
  const [sparkleAnim] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const floatLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(floatAnim, {
          toValue: 1,
          duration: 2200,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(floatAnim, {
          toValue: 0,
          duration: 2200,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );

    const sparkleLoop = Animated.loop(
      Animated.sequence([
        Animated.timing(sparkleAnim, {
          toValue: 1,
          duration: 1600,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(sparkleAnim, {
          toValue: 0,
          duration: 1600,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: true,
        }),
      ]),
    );

    floatLoop.start();
    sparkleLoop.start();
    return () => {
      floatLoop.stop();
      sparkleLoop.stop();
    };
  }, [floatAnim, sparkleAnim]);

  const translateY = floatAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [-3.5, 3.5],
  });

  const sparkleOpacity = sparkleAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.3, 0.95],
  });

  const sparkleScale = sparkleAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.85, 1.12],
  });

  return (
    <View style={[styles.card, { backgroundColor: palette.bg, borderColor: palette.border }]}>
      {/* Nền họa tiết sóng & ánh sáng dịu phong cách anime */}
      <View style={styles.bgDecor} pointerEvents="none">
        <Svg width="100%" height="100%" viewBox="0 0 360 140" preserveAspectRatio="none">
          <Circle cx="315" cy="22" r="56" fill={palette.orb} fillOpacity={0.22} />
          <Circle cx="28" cy="126" r="42" fill={palette.orb} fillOpacity={0.18} />
          <Path
            d="M0 112 Q90 88 180 110 T360 104 L360 140 L0 140 Z"
            fill={palette.orb}
            fillOpacity={0.16}
          />
        </Svg>
      </View>

      {/* Ngôi sao lấp lánh nhẹ */}
      <Animated.View
        pointerEvents="none"
        style={[
          styles.sparkleTop,
          { opacity: sparkleOpacity, transform: [{ scale: sparkleScale }] },
        ]}
      >
        <Svg width={18} height={18} viewBox="0 0 24 24">
          <Path
            d="M12 2 L14.4 9.6 L22 12 L14.4 14.4 L12 22 L9.6 14.4 L2 12 L9.6 9.6 Z"
            fill={palette.accent}
            fillOpacity={0.55}
          />
        </Svg>
      </Animated.View>

      <View style={styles.row}>
        <View style={styles.textCol}>
          {badge ? (
            <View style={[styles.badge, { backgroundColor: palette.badgeBg }]}>
              <Text style={[styles.badgeText, { color: palette.badgeText }]}>{badge}</Text>
            </View>
          ) : null}
          <Text style={[styles.title, { color: palette.title }]}>{title}</Text>
          {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>

        <Animated.View style={[styles.artFrame, { transform: [{ translateY }] }]}>
          <Image source={image} style={styles.artImage} resizeMode="cover" />
        </Animated.View>
      </View>

      {children ? <View style={styles.footerSlot}>{children}</View> : null}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    marginBottom: 14,
    overflow: 'hidden',
    ...THEME.shadows.sm,
  },
  bgDecor: StyleSheet.absoluteFill,
  sparkleTop: {
    position: 'absolute',
    top: 10,
    right: 106,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  textCol: {
    flex: 1,
    minWidth: 0,
    gap: 4,
  },
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    marginBottom: 2,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  title: {
    fontSize: 15,
    fontWeight: '800',
    lineHeight: 20,
  },
  subtitle: {
    fontSize: 12,
    color: THEME.colors.text.secondary,
    lineHeight: 17,
  },
  artFrame: {
    width: 88,
    height: 88,
    borderRadius: 18,
    borderWidth: 2.5,
    borderColor: '#FFFFFF',
    overflow: 'hidden',
    backgroundColor: '#FFFFFF',
    ...THEME.shadows.md,
  },
  artImage: {
    width: '100%',
    height: '100%',
  },
  footerSlot: {
    marginTop: 10,
  },
});
