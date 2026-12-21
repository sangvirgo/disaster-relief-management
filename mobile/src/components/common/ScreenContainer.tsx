import React, { useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  RefreshControlProps,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { usePathname } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronLeft } from 'lucide-react-native';
import { THEME } from '../../constants/theme';
import { type ScrollViewRef, useKeyboardAutoScroll } from '../../hooks/useKeyboardHeight';
import { shouldShowBottomNav } from './AppBottomNav';

interface ScreenContainerProps {
  children: React.ReactNode;
  title?: string;
  subtitle?: string;
  scrollable?: boolean;
  /** Disable in native Android modals that resize their window for the keyboard. */
  androidKeyboardInset?: boolean;
  onBack?: () => void;
  headerRight?: React.ReactNode;
  showLogo?: boolean;
  refreshControl?: React.ReactElement<RefreshControlProps>;
}

export const ScreenContainer: React.FC<ScreenContainerProps> = ({
  children,
  title,
  subtitle,
  scrollable = true,
  androidKeyboardInset = true,
  onBack,
  headerRight,
  showLogo,
  refreshControl,
}) => {
  const pathname = usePathname();
  const hasBottomNav = shouldShowBottomNav(pathname);
  const scrollViewRef = useRef<ScrollViewRef>(null);
  const scrollOffsetRef = useRef(0);
  const [enterOpacity] = useState(() => new Animated.Value(0));
  const [enterTranslateY] = useState(() => new Animated.Value(10));
  const { height: keyboardHeight } = useKeyboardAutoScroll(scrollViewRef, scrollOffsetRef, 56);
  const androidKeyboardOffset = Platform.OS === 'android' && androidKeyboardInset ? keyboardHeight : 0;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(enterOpacity, {
        toValue: 1,
        duration: 220,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
      Animated.timing(enterTranslateY, {
        toValue: 0,
        duration: 240,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, [enterOpacity, enterTranslateY]);

  return (
    <SafeAreaView
      style={styles.safeArea}
      edges={hasBottomNav ? ['top', 'right', 'left'] : ['top', 'right', 'bottom', 'left']}
    >
      <StatusBar style="dark" />

      {(title || onBack || headerRight || showLogo) && (
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              {onBack && (
                <TouchableOpacity onPress={onBack} accessibilityRole="button" accessibilityLabel="Quay lại" style={styles.backButton} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                  <ChevronLeft size={26} color={THEME.colors.text.primary} />
                </TouchableOpacity>
              )}
              {showLogo && (
                <Image
                  source={require('../../../assets/reliva-logo.png')}
                  style={styles.headerLogo}
                  resizeMode="contain"
                />
              )}
              <View style={styles.titleBlock}>
                {title && <Text style={styles.title}>{title}</Text>}
                {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
              </View>
            </View>
            {headerRight && <View style={styles.headerRight}>{headerRight}</View>}
          </View>
        </TouchableWithoutFeedback>
      )}

      <Animated.View
        style={[
          styles.keyboardArea,
          { opacity: enterOpacity, transform: [{ translateY: enterTranslateY }] },
        ]}
      >
        <KeyboardAvoidingView
          style={[
            styles.keyboardArea,
            androidKeyboardOffset > 0 ? { paddingBottom: androidKeyboardOffset } : null,
          ]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={0}
        >
          {scrollable ? (
            <ScrollView
              ref={scrollViewRef}
              style={styles.scrollView}
              contentContainerStyle={[
                styles.scrollContent,
                androidKeyboardOffset > 0 ? { paddingBottom: 48 } : null,
              ]}
              onScroll={(event) => {
                scrollOffsetRef.current = event.nativeEvent.contentOffset.y;
              }}
              scrollEventThrottle={16}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
              automaticallyAdjustKeyboardInsets={true}
              refreshControl={refreshControl}
            >
              {children}
            </ScrollView>
          ) : (
            <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
              <View style={styles.content}>
                {children}
              </View>
            </TouchableWithoutFeedback>
          )}
        </KeyboardAvoidingView>
      </Animated.View>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: THEME.colors.surface.background,
  },
  keyboardArea: {
    flex: 1,
    minHeight: 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: THEME.colors.surface.border,
    backgroundColor: THEME.colors.surface.card,
    ...THEME.shadows.sm,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    minWidth: 0,
  },
  titleBlock: {
    flex: 1,
    minWidth: 0,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    marginLeft: 8,
  },
  backButton: {
    marginRight: 10,
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: THEME.colors.surface.background,
    borderWidth: 1,
    borderColor: THEME.colors.surface.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerLogo: {
    width: 28,
    height: 28,
    borderRadius: 7,
    marginRight: 10,
  },
  title: {
    fontSize: THEME.typography.fontSizes.lg,
    fontWeight: '700',
    color: THEME.colors.text.primary,
  },
  subtitle: {
    fontSize: THEME.typography.fontSizes.xs,
    color: THEME.colors.text.secondary,
    marginTop: 2,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    padding: 16,
    paddingBottom: 40,
  },
  content: {
    flex: 1,
    padding: 16,
  },
});
