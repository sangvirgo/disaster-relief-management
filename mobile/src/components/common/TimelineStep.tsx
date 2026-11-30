import React, { useEffect, useState } from 'react';
import { Animated, Easing, View, Text, StyleSheet } from 'react-native';
import { CheckCircle2, Circle, Clock } from 'lucide-react-native';
import { THEME } from '../../constants/theme';

interface TimelineStepProps {
  title: string;
  description?: string;
  timestamp?: string;
  isCompleted: boolean;
  isCurrent: boolean;
  isLast?: boolean;
}

export const TimelineStep: React.FC<TimelineStepProps> = ({
  title,
  description,
  timestamp,
  isCompleted,
  isCurrent,
  isLast = false,
}) => {
  const [pulse] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!isCurrent) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1400,
          easing: Easing.out(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 0,
          useNativeDriver: true,
        }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [isCurrent, pulse]);

  return (
    <View style={styles.container}>
      <View style={styles.leftColumn}>
        <View style={styles.iconContainer}>
          {isCurrent ? (
            <Animated.View
              pointerEvents="none"
              style={[
                styles.currentHalo,
                {
                  transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1.75] }) }],
                  opacity: pulse.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0.35, 0] }),
                },
              ]}
            />
          ) : null}
          {isCompleted ? (
            <CheckCircle2 size={22} color={THEME.colors.success.main} />
          ) : isCurrent ? (
            <Clock size={22} color={THEME.colors.primary.main} />
          ) : (
            <Circle size={20} color={THEME.colors.text.muted} />
          )}
        </View>
        {!isLast && (
          <View
            style={[
              styles.line,
              {
                backgroundColor: isCompleted
                  ? THEME.colors.success.main
                  : THEME.colors.surface.border,
              },
            ]}
          />
        )}
      </View>

      <View style={styles.rightContent}>
        <View style={styles.headerRow}>
          <Text
            style={[
              styles.title,
              isCurrent && styles.activeTitle,
              isCompleted && styles.completedTitle,
            ]}
          >
            {title}
          </Text>
          {timestamp && <Text style={styles.timeText}>{timestamp}</Text>}
        </View>
        {description ? <Text style={styles.description}>{description}</Text> : null}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    minHeight: 64,
  },
  leftColumn: {
    alignItems: 'center',
    width: 32,
  },
  iconContainer: {
    zIndex: 1,
    backgroundColor: THEME.colors.surface.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  currentHalo: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: THEME.colors.primary.light,
  },
  line: {
    width: 2,
    flex: 1,
    marginVertical: 4,
  },
  rightContent: {
    flex: 1,
    marginLeft: 12,
    paddingBottom: 20,
    overflow: 'hidden',
  },
  headerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 8,
  },
  title: {
    flex: 1,
    fontSize: THEME.typography.fontSizes.sm,
    fontWeight: '600',
    color: THEME.colors.text.secondary,
    lineHeight: 20,
  },
  activeTitle: {
    color: THEME.colors.primary.main,
    fontWeight: '700',
    fontSize: THEME.typography.fontSizes.base,
  },
  completedTitle: {
    color: THEME.colors.text.primary,
  },
  timeText: {
    fontSize: 11,
    color: THEME.colors.text.muted,
    flexShrink: 0,
    marginTop: 2,
    textAlign: 'right',
  },
  description: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    marginTop: 4,
    lineHeight: 18,
  },
});
