import { useEffect, useImperativeHandle, useMemo, useRef } from 'react';
import { View } from 'react-native';

import { buildMapHtml } from './mapHtml';
import { parseMapEvent, type TruckMapProps } from './types';

export default function TruckMap({ ref, initial, onEvent, style }: TruckMapProps) {
  const frame = useRef<HTMLIFrameElement | null>(null);
  const html = useMemo(() => buildMapHtml(initial), []); // eslint-disable-line react-hooks/exhaustive-deps
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useImperativeHandle(ref, () => ({
    send: (cmd) => frame.current?.contentWindow?.postMessage(JSON.stringify({ ...cmd, __toMap: true }), '*'),
  }));

  useEffect(() => {
    const listener = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const evt = parseMapEvent(e.data);
      if (evt) onEventRef.current(evt);
    };
    window.addEventListener('message', listener);
    return () => window.removeEventListener('message', listener);
  }, []);

  return (
    <View style={style}>
      <iframe
        ref={frame}
        srcDoc={html}
        title="Map"
        style={{ border: 0, width: '100%', height: '100%', display: 'block' }}
      />
    </View>
  );
}
