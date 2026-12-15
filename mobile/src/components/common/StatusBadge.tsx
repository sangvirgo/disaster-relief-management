import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { RequestStatus, MissionStatus, PriorityLevel } from '../../types/api';
import { REQUEST_STATUS_LABELS, MISSION_STATUS_LABELS, PRIORITY_LABELS } from '../../constants/labels';
import { THEME } from '../../constants/theme';

interface StatusBadgeProps {
  status?: RequestStatus;
  missionStatus?: MissionStatus;
  priority?: PriorityLevel;
  labelOverride?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({ status, missionStatus, priority, labelOverride }) => {
  let label = '';
  let color = THEME.colors.text.secondary;
  let bg = THEME.colors.surface.border;

  if (priority && PRIORITY_LABELS[priority]) {
    label = PRIORITY_LABELS[priority].badge;
    color = PRIORITY_LABELS[priority].color;
    bg = PRIORITY_LABELS[priority].bg;
  } else if (status && REQUEST_STATUS_LABELS[status]) {
    label = REQUEST_STATUS_LABELS[status].label;
    color = REQUEST_STATUS_LABELS[status].color;
    bg = REQUEST_STATUS_LABELS[status].bg;
  } else if (missionStatus && MISSION_STATUS_LABELS[missionStatus]) {
    label = MISSION_STATUS_LABELS[missionStatus].label;
    color = MISSION_STATUS_LABELS[missionStatus].color;
    bg = MISSION_STATUS_LABELS[missionStatus].bg;
  }

  if (!label) return null;

  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <View style={[styles.dot, { backgroundColor: color }]} />
      <Text style={[styles.text, { color }]} numberOfLines={1}>{labelOverride ?? label}</Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: 'rgba(15, 23, 42, 0.08)',
    alignSelf: 'flex-start',
    maxWidth: '100%',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginRight: 6,
  },
  text: {
    fontSize: 11.5,
    fontWeight: '700',
    flexShrink: 1,
  },
});
