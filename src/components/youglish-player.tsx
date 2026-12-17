import { useImperativeHandle, useRef, useState, type ComponentType, type Ref } from 'react';
import { View } from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';

import { useTheme } from '../constants/colors';
import { Text } from '@/components/ui/text';
import { textStyle } from '@/constants/typography';

// The package types WebView<P = undefined> with props WebViewProps & P, which TypeScript reduces to
// never (no props allowed). Same component, typed with its real props.
const Web = WebView as unknown as ComponentType<WebViewProps & { ref?: Ref<WebView> }>;

// A YouGlish widget (https://youglish.com/api/doc/js-api) in a WebView: YouTube clips of people
// saying the word. Streams only, nothing is downloaded or kept. Events come back through
// postMessage; commands go in with injectJavaScript.
// YouGlish needs permission for use in a mobile app: only for Gabe's private development use until
// then (course setting youglishVideo). Its terms: "Powered by YouGlish.com" always visible, and the
// player fully visible and at least 200×200.

// components: sum of what the widget shows (1 search box, 4 title, 8 caption, 16 speed, 64 control buttons…)
// 0 counts as "use the default" (everything), so this shows only harmless parts. Tested in step 1.
export const YG_HIDDEN = 64; // the video + its control buttons (no search box, title or captions)

export type YouglishEvent =
  | { type: 'ready' }
  | { type: 'fetchDone'; totalResult: number }
  | { type: 'videoChange'; video: string; trackNumber: number }
  | { type: 'captionChange'; caption: string; id: number; raw?: string } // raw = as YouGlish sent it
  | { type: 'captionConsumed'; id: number }
  | { type: 'state'; state: number } // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering, 5 cued
  | { type: 'speed'; speed: number }
  | { type: 'error'; code: number } // 1 player, 2 outdated browser, 3 timeout
  | { type: 'loadError'; message: string };

export type YouglishHandle = {
  next: () => void;
  previous: () => void;
  replay: () => void;
  play: () => void;
  pause: () => void;
  setSpeed: (rate: number) => void;
};

function page(query: string, components: number, bg: string, ink: string) {
  const q = JSON.stringify(query);
  return `<!DOCTYPE html><html><head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1">
<style>html,body{margin:0;padding:0;background:${bg};overflow:hidden}</style>
</head><body><div id="yg"></div>
<script>
function send(type, data) { window.ReactNativeWebView.postMessage(JSON.stringify(Object.assign({ type: type }, data || {}))); }
window.onerror = function (m) { send('loadError', { message: String(m) }); };
function height() { send('height', { height: document.body.scrollHeight }); }
new ResizeObserver(height).observe(document.body);
var widget = null;
window.onYouglishAPIReady = function () {
  widget = new YG.Widget('yg', {
    components: ${components},
    autoStart: 1,
    backgroundColor: '${bg}', textColor: '${ink}', titleColor: '${ink}', linkColor: '${ink}',
    events: {
      onFetchDone: function (e) { send('fetchDone', { totalResult: e.totalResult }); },
      onVideoChange: function (e) { send('videoChange', { video: e.video, trackNumber: e.trackNumber }); },
      onCaptionChange: function (e) { send('captionChange', { caption: e.caption, id: e.id }); },
      onCaptionConsumed: function (e) { send('captionConsumed', { id: e.id }); },
      onPlayerStateChange: function (e) { send('state', { state: e.state }); },
      onSpeedChange: function (e) { send('speed', { speed: e.speed }); },
      onError: function (e) { send('error', { code: e.code }); }
    }
  });
  send('ready');
  widget.fetch(${q}, 'korean');
};
var s = document.createElement('script');
s.src = 'https://youglish.com/public/emb/widget.js';
s.onerror = function () { send('loadError', { message: 'widget.js did not load' }); };
document.body.appendChild(s);
</script></body></html>`;
}

function decodeCaption(s: string): string {
  try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch { return s; }
}

export function YouglishPlayer({ query, components = YG_HIDDEN, onEvent, ref }: {
  query: string;
  components?: number;
  onEvent: (e: YouglishEvent) => void;
  ref?: Ref<YouglishHandle>;
}) {
  const c = useTheme();
  const web = useRef<WebView>(null);
  const [height, setHeight] = useState(240);
  const [html] = useState(() => page(query, components, c.background, c.ink)); // a new query = a new player (key it)

  const run = (js: string) => web.current?.injectJavaScript(`try { if (widget) { ${js} } } catch (e) {} true;`);
  useImperativeHandle(ref, () => ({
    next: () => run('widget.next();'),
    previous: () => run('widget.previous();'),
    replay: () => run('widget.replay();'),
    play: () => run('widget.play();'),
    pause: () => run('widget.pause();'),
    setSpeed: (rate: number) => run(`widget.setSpeed(${Number(rate)});`),
  }));

  function onMessage(e: WebViewMessageEvent) {
    let msg: { type: string; height?: number };
    try { msg = JSON.parse(e.nativeEvent.data); } catch { return; }
    if (msg.type === 'height') {
      if (msg.height && msg.height > 50) setHeight(msg.height);
      return;
    }
    const ev = msg as YouglishEvent;
    // Captions arrive URL-encoded (%EC%95%BD… = 약…)
    if (ev.type === 'captionChange') {
      ev.raw = ev.caption;
      ev.caption = decodeCaption(ev.caption);
    }
    onEvent(ev);
  }

  return (
    <View style={{ gap: 6 }}>
      <Web
        ref={web}
        source={{ html, baseUrl: 'https://youglish.com' }}
        originWhitelist={['*']}
        javaScriptEnabled
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        scrollEnabled={false}
        // Tapping a link inside the player mustn't take over the screen
        onShouldStartLoadWithRequest={(r) => !r.isTopFrame || r.url === 'about:blank' || r.url.startsWith('https://youglish.com')}
        onMessage={onMessage}
        onError={(e) => onEvent({ type: 'loadError', message: e.nativeEvent.description })}
        style={{ height, backgroundColor: c.background }}
      />
      <Text style={{ ...textStyle.caption, color: c.textSecondary, textAlign: 'center' }}>Powered by YouGlish.com</Text>
    </View>
  );
}
