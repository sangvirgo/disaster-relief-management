import { useSyncExternalStore } from 'react';
import {
  Alert as NativeAlert, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View,
  type AlertButton, type AlertOptions,
} from 'react-native';
import { THEME } from '../../constants/theme';

type AlertContent = { title: string; message?: string; buttons: AlertButton[]; options?: AlertOptions };

const alerts: AlertContent[] = [];
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function getSnapshot() { return alerts[0] ?? null; }
function notify() {
  listeners.forEach((listener) => listener());
}

function closeAlert() {
  alerts.shift();
  notify();
}

export const Alert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions) {
    if (Platform.OS !== 'web') {
      NativeAlert.alert(title, message, buttons, options);
      return;
    }
    alerts.push({ title, message, buttons: buttons?.length ? buttons : [{ text: 'Đóng' }], options });
    notify();
  },
};

export function AppAlert() {
  const alert = useSyncExternalStore(subscribe, getSnapshot, () => null);
  if (!alert) return null;

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => {
      if (!alert.options?.cancelable) return;
      closeAlert();
      alert.options.onDismiss?.();
    }}>
      <View style={styles.backdrop}>
        <View style={styles.dialog} accessibilityRole="alert">
          <Text style={styles.title}>{alert.title}</Text>
          {alert.message ? <ScrollView style={styles.messageBody}><Text style={styles.message}>{alert.message}</Text></ScrollView> : null}
          <View style={styles.actions}>
            {alert.buttons.map((button, index) => (
              <TouchableOpacity
                key={index}
                accessibilityRole="button"
                style={[styles.button, button.style === 'destructive' && styles.destructive]}
                onPress={() => { closeAlert(); button.onPress?.(); }}
              >
                <Text style={[styles.label, button.style === 'destructive' && styles.destructiveLabel]}>{button.text || 'Đồng ý'}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16, backgroundColor: '#0F172A88' },
  dialog: { width: '100%', maxWidth: 420, maxHeight: '90%', borderRadius: 16, backgroundColor: THEME.colors.surface.card, padding: 20, gap: 14 },
  title: { fontSize: 18, fontWeight: '700', color: THEME.colors.text.primary },
  messageBody: { flexGrow: 0 },
  message: { fontSize: 15, color: THEME.colors.text.secondary, lineHeight: 22 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8 },
  button: { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 8, backgroundColor: THEME.colors.primary.bg },
  destructive: { backgroundColor: THEME.colors.emergency.bg },
  label: { color: THEME.colors.primary.dark, fontWeight: '700' },
  destructiveLabel: { color: THEME.colors.emergency.main },
});
