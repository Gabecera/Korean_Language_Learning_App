import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import { CAPTCHA_ORIGIN, captchaAnswered, captchaHtml, onCaptchaWanted } from '../lib/captcha';

// The hidden web view that runs Cloudflare Turnstile (lib/captcha.ts). Lives in the root layout,
// takes no space and can't be touched; it only exists while a token is wanted, and a new one is
// made each time (a token can be used once).
export function CaptchaHost() {
  const [run, setRun] = useState(0); // 0 = nothing wanted (the web view is removed, so the next one starts fresh)
  useEffect(() => onCaptchaWanted((active) => setRun((n) => (active ? n || 1 : 0))), []);
  if (!run) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: 1, height: 1, opacity: 0, left: -10, top: -10 }}>
      <WebView
        source={{ html: captchaHtml(), baseUrl: CAPTCHA_ORIGIN }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        onMessage={(e) => {
          try {
            const m = JSON.parse(e.nativeEvent.data) as { token?: string; error?: string };
            if (__DEV__ && m.error) console.log('[captcha] widget error', m.error);
            captchaAnswered(m.token);
          } catch {
            captchaAnswered(undefined);
          }
        }}
        onError={() => captchaAnswered(undefined)}
      />
    </View>
  );
}
