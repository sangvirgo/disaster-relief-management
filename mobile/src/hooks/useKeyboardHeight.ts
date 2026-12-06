import { ComponentRef, RefObject, useCallback, useEffect, useRef, useState } from 'react';
import { Dimensions, Keyboard, Platform, ScrollView, TextInput } from 'react-native';

export type ScrollViewRef = ComponentRef<typeof ScrollView>;

type MeasurableNode = {
  measureInWindow?: (cb: (x: number, y: number, width: number, height: number) => void) => void;
};

type FocusListener = () => void;
const focusListeners = new Set<FocusListener>();

/** Called by inputs (e.g. CompactTextInput) when focused so active ScrollViews can keep them above the keyboard. */
export function notifyInputFocused(): void {
  for (const listener of focusListeners) {
    listener();
  }
}

export interface KeyboardMetrics {
  height: number;
  /** Y coordinate of the top edge of the keyboard in window coordinates (0 when hidden). */
  top: number;
}

/** Tracks the current on-screen keyboard height and top edge across iOS and Android. */
export function useKeyboardMetrics(): KeyboardMetrics {
  const [metrics, setMetrics] = useState<KeyboardMetrics>({ height: 0, top: 0 });

  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvent, (event) => {
      const height = event.endCoordinates?.height ?? 0;
      const screenY = event.endCoordinates?.screenY;
      const windowHeight = Dimensions.get('window').height;
      const top = typeof screenY === 'number' && screenY > 0
        ? screenY
        : Math.max(0, windowHeight - height);
      setMetrics({ height, top });
    });
    const hideSub = Keyboard.addListener(hideEvent, () => {
      setMetrics({ height: 0, top: 0 });
    });

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return metrics;
}

export function useKeyboardHeight(): number {
  return useKeyboardMetrics().height;
}

/**
 * Automatically scrolls a ScrollView so the currently focused TextInput stays clearly visible
 * above the software keyboard — both when the keyboard opens and when switching between inputs.
 */
export function useKeyboardAutoScroll(
  scrollRef: RefObject<ScrollViewRef | null>,
  scrollOffsetRef: RefObject<number>,
  extraOffset = 32,
): KeyboardMetrics {
  const metrics = useKeyboardMetrics();
  const metricsRef = useRef(metrics);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    metricsRef.current = metrics;
  }, [metrics]);

  const scrollFocusedIntoView = useCallback(() => {
    const { height, top } = metricsRef.current;
    if (height <= 0 || top <= 0 || !scrollRef.current) return;

    const focused = (TextInput.State as { currentlyFocusedInput?: () => MeasurableNode | null })
      .currentlyFocusedInput?.();
    if (!focused || typeof focused.measureInWindow !== 'function') return;

    focused.measureInWindow((_x, y, _width, inputHeight) => {
      if (!Number.isFinite(y) || !Number.isFinite(inputHeight)) return;
      const inputBottom = y + inputHeight;
      const overlap = inputBottom + extraOffset - top;
      if (overlap > 0) {
        const nextY = Math.max(0, (scrollOffsetRef.current ?? 0) + overlap);
        scrollRef.current?.scrollTo({ y: nextY, animated: true });
      }
    });
  }, [extraOffset, scrollOffsetRef, scrollRef]);

  // Scroll when keyboard opens or changes height (re-check after Android layout settles)
  useEffect(() => {
    if (metrics.height <= 0) return;
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(scrollFocusedIntoView, Platform.OS === 'android' ? 90 : 40);
    const secondTimer = Platform.OS === 'android'
      ? setTimeout(scrollFocusedIntoView, 240)
      : null;
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (secondTimer) clearTimeout(secondTimer);
    };
  }, [metrics.height, metrics.top, scrollFocusedIntoView]);

  // Also scroll when user taps another input while the keyboard is already open
  useEffect(() => {
    const onFocus = () => {
      if (metricsRef.current.height <= 0) return;
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(scrollFocusedIntoView, 80);
    };
    focusListeners.add(onFocus);
    return () => {
      focusListeners.delete(onFocus);
    };
  }, [scrollFocusedIntoView]);

  return metrics;
}
