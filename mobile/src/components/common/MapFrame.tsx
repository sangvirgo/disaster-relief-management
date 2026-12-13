import { useImperativeHandle, useRef, type ReactElement, type Ref } from 'react';
import { type StyleProp, type ViewStyle } from 'react-native';
import { WebView } from 'react-native-webview';

export type MapFrameHandle = { center: (latitude: number, longitude: number) => void };
export type MapFrameProps = {
  html: string;
  title: string;
  style?: StyleProp<ViewStyle>;
  onMessage?: (message: string) => void;
  renderLoading?: () => ReactElement;
  ref?: Ref<MapFrameHandle>;
};

export function MapFrame({ html, title, style, onMessage, renderLoading, ref }: MapFrameProps) {
  const webView = useRef<WebView<object>>(null);
  useImperativeHandle(ref, () => ({
    center: (lat, lng) => {
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      webView.current?.injectJavaScript(`window.updateMapLocation?.(${lat}, ${lng}, 16); true;`);
    },
  }), []);
  return (
    <WebView<object>
      ref={webView}
      accessibilityLabel={title}
      originWhitelist={['*']}
      source={{ html }}
      javaScriptEnabled
      domStorageEnabled
      nestedScrollEnabled
      style={style}
      onMessage={onMessage ? (event) => onMessage(event.nativeEvent.data) : undefined}
      startInLoadingState={Boolean(renderLoading)}
      renderLoading={renderLoading}
    />
  );
}
