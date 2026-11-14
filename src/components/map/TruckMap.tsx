import { useImperativeHandle, useMemo, useRef, type ComponentType, type Ref } from 'react';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import { buildMapHtml } from './mapHtml';
import { parseMapEvent, type TruckMapProps } from './types';

type WebViewHandle = { injectJavaScript: (script: string) => void };

// react-native-webview 14 types its class as WebView<P = undefined>, and
// `Props & undefined` collapses to never under current TypeScript.
const TypedWebView = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebViewHandle> }>;

export default function TruckMap({ ref, initial, onEvent, style }: TruckMapProps) {
  const webview = useRef<WebViewHandle>(null);
  // The page is built once; later position changes go through commands.
  const html = useMemo(() => buildMapHtml(initial), []); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(ref, () => ({
    send: (cmd) => {
      webview.current?.injectJavaScript(`window.__mapCommand && window.__mapCommand(${JSON.stringify(cmd)}); true;`);
    },
  }));

  return (
    <TypedWebView
      ref={webview}
      style={style}
      originWhitelist={['*']}
      source={{ html, baseUrl: 'https://localhost/' }}
      onMessage={(e: WebViewMessageEvent) => {
        const evt = parseMapEvent(e.nativeEvent.data);
        if (evt) onEvent(evt);
      }}
      javaScriptEnabled
      domStorageEnabled
      scrollEnabled={false}
      bounces={false}
      overScrollMode="never"
      setSupportMultipleWindows={false}
      webviewDebuggingEnabled={__DEV__}
    />
  );
}
