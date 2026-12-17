import { useState } from 'react';
import { ScrollView, Switch, View } from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { ForceSolidGlass } from '../components/glass/accessibility';
import { AuroraBackground } from '../components/glass/aurora-background';
import { Glass } from '../components/glass/glass';
import { GlowButton } from '../components/glass/glow-button';
import { PlayButton } from '../components/glass/play-button';
import { nav } from '../lib/nav';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Development only (Settings → Developer tools → Glass components): the glass redesign's shared pieces
// (Part 1 of docs/plans/futuristic-glass-redesign.md), to check them on the phone before any screen uses them.
export default function GlassTest() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const [solid, setSolid] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [pill, setPill] = useState('1×');
  const [taps, setTaps] = useState(0);

  return (
    <ForceSolidGlass value={solid}>
      <AuroraBackground>
        <ScrollView contentContainerStyle={{ paddingTop: insets.top + 16, paddingHorizontal: 20, paddingBottom: insets.bottom + 32, gap: 18 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <Glass radius={20} style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
              onPress={() => nav.back()} accessibilityLabel="Close">
              <SymbolView name="xmark" size={16} weight="semibold" tintColor={c.ink} />
            </Glass>
            <Glass radius={16} style={{ paddingHorizontal: 14, paddingVertical: 7 }}>
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>Glass components</Text>
            </Glass>
            <View style={{ width: 40 }} />
          </View>

          <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" style={{ ...typography.title, color: c.ink }}>좋은 저녁이에요</Text>

          {/* A card: label, big number, text */}
          <Glass style={{ padding: 18, gap: 4 }}>
            <Text style={{ ...typography.label, color: c.muted }}>Up next · Wave 2</Text>
            <Text style={{ ...typography.bigNumber, color: c.ink }}>82%</Text>
            <Text style={{ ...textStyle.small, color: c.textSecondary }}>Frosted card: light edge, top highlight, soft shadow.</Text>
          </Glass>

          {/* Pills (one selected) and round buttons */}
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            {['1×', '0.75×'].map((p) => (
              <Glass key={p} radius={16} selected={pill === p} onPress={() => setPill(p)} style={{ paddingHorizontal: 16, paddingVertical: 8 }}
                accessibilityState={{ selected: pill === p }}>
                <Text style={{ ...textStyle.label, fontFamily: font.semibold, color: c.ink }}>{p}</Text>
              </Glass>
            ))}
            <Glass radius={20} style={{ height: 40, paddingLeft: 10, paddingRight: 14, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <SymbolView name="flame.fill" size={18} tintColor={c.flame} />
              <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>12</Text>
            </Glass>
            <View style={{ flex: 1 }} />
            <Glass radius={32} style={{ width: 64, height: 64, alignItems: 'center', justifyContent: 'center' }}
              onPress={() => setTaps((n) => n + 1)} accessibilityLabel="Add">
              <SymbolView name="plus" size={26} weight="medium" tintColor={c.ink} />
            </Glass>
          </View>

          {/* A list row: no blur (blur={false}), as in long lists */}
          <Glass blur={false} radius={22} style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text style={{ ...textStyle.small, flex: 1, color: c.ink }}>List row (no blur, solid glass)</Text>
            <SymbolView name="chevron.right" size={14} tintColor={c.muted} />
          </Glass>

          <GlowButton label={taps ? `Continue (${taps})` : 'Continue'} icon="play.fill" onPress={() => setTaps((n) => n + 1)} />
          <GlowButton label="Disabled" onPress={() => {}} disabled />

          {/* Play button: tap to start/stop the ripples (as while audio plays) */}
          <Glass style={{ padding: 24, alignItems: 'center', gap: 14 }}>
            <PlayButton size={104} playing={playing} onPress={() => setPlaying((p) => !p)}
              accessibilityLabel={playing ? 'Stop the ripples' : 'Start the ripples'} />
            <Text style={{ ...textStyle.small, color: c.textSecondary }}>{playing ? 'Playing (tap to stop)' : 'Tap the play button'}</Text>
          </Glass>

          <Glass style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Text style={{ ...textStyle.small, flex: 1, color: c.ink }}>Pretend Reduce Transparency is on</Text>
            <Switch value={solid} onValueChange={setSolid} accessibilityLabel="Pretend Reduce Transparency is on" />
          </Glass>
        </ScrollView>
      </AuroraBackground>
    </ForceSolidGlass>
  );
}
