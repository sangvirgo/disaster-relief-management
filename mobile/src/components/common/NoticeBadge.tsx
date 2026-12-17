import { StyleSheet, Text, View } from 'react-native';
import { THEME } from '../../constants/theme';

export function NoticeBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <View pointerEvents="none" style={styles.badge}>
      <Text style={styles.text}>{count > 9 ? '9+' : count}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute', top: -4, right: 0, minWidth: 18, height: 18,
    paddingHorizontal: 3, borderRadius: 9, alignItems: 'center', justifyContent: 'center',
    backgroundColor: THEME.colors.emergency.main, borderWidth: 1, borderColor: '#FFFFFF',
  },
  text: { color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
});
