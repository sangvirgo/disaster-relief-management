import { useEffect, useImperativeHandle, useRef } from 'react';
import { View } from 'react-native';
import type { MapFrameProps } from './MapFrame';

const FRAME_BRIDGE = `<script>
  window.ReactNativeWebView = {
    postMessage: function(message) { parent.postMessage({ relivaMapMessage: message }, '*'); }
  };
  window.addEventListener('message', function(event) {
    const message = event.data;
    if (event.source !== parent || message?.type !== 'RELIVA_MAP_CENTER') return;
    if (Number.isFinite(message.latitude) && Number.isFinite(message.longitude)) {
      window.updateMapLocation?.(message.latitude, message.longitude, 16);
    }
  });
</script>`;

export function MapFrame({ html, title, style, onMessage, ref }: MapFrameProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  useImperativeHandle(ref, () => ({
    center: (latitude, longitude) => {
      frame.current?.contentWindow?.postMessage({ type: 'RELIVA_MAP_CENTER', latitude, longitude }, '*');
    },
  }), []);
  useEffect(() => {
    if (!onMessage) return;
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== 'null') return;
      if (typeof event.data?.relivaMapMessage === 'string') onMessage(event.data.relivaMapMessage);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [onMessage]);
  return (
    <View style={style}>
      <iframe
        ref={frame}
        title={title}
        sandbox="allow-scripts"
        srcDoc={html.replace('<head>', '<head>' + FRAME_BRIDGE)}
        style={{ width: '100%', height: '100%', flex: 1, border: 0 }}
      />
    </View>
  );
}
