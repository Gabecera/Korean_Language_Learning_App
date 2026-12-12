import { useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { CloseButton, chipStyle, chipText, glassCard } from '../components/glass/form';
import { nav } from '../lib/nav';

// Short tips for writing practice (/writing-tips?style=haeyo|handa), opened from 💡 on the writing screen.

type Tip = { title: string; body: string; examples: string[] };

const TIPS: Record<'haeyo' | 'handa', { intro: string; tips: Tip[] }> = {
  haeyo: {
    intro: '해요체 is polite and friendly: how you’d talk to a teacher, a coworker or someone you just met. Every sentence ends in …요.',
    tips: [
      { title: 'End every sentence with 요', body: 'Present -아/어요, past -았/었어요, future -(으)ㄹ 거예요.', examples: ['주말에 친구를 만나요.', '어제 늦게 퇴근했어요.', '내일은 집에서 쉴 거예요.'] },
      { title: '이다 → 예요 / 이에요', body: 'After a vowel 예요, after a consonant 이에요. Past: 였어요 / 이었어요.', examples: ['제 친구는 의사예요.', '오늘은 일요일이에요.'] },
      { title: 'Join ideas instead of stopping', body: 'Two short sentences often read better as one: -고 (and), -아/어서 (so, then), -(으)니까 (because), -는데 (background, but).', examples: ['비가 와서 우산을 샀어요.', '시간이 없는데 할 일이 많아요.'] },
      { title: '죠 for “you know / right?”', body: '-죠 (= -지요) checks something the reader probably agrees with. Use it once, not in every sentence.', examples: ['요즘 날씨가 정말 덥죠?'] },
      { title: 'Watch out for', body: '합니다 style (-ㅂ니다) is polite too, but it’s a different, more formal style; keep to one. A sentence ending in -다 is 한다체.', examples: [] },
    ],
  },
  handa: {
    intro: '한다체 is the plain written style of diaries, essays, news and TOPIK 쓰기. No 요, and use 나 / 우리, not 저 / 저희.',
    tips: [
      { title: 'Verbs: -ㄴ다 / -는다', body: 'After a vowel (or ㄹ, which drops) -ㄴ다, after a consonant -는다.', examples: ['나는 매일 아침 운동을 한다.', '동생은 밥을 빨리 먹는다.', '그는 서울에 산다.'] },
      { title: 'Adjectives and 이다: just -다', body: 'Adjectives stay in their dictionary form. 이다 stays 이다 (after a vowel often just -다).', examples: ['오늘은 날씨가 좋다.', '그것은 나의 꿈이다.'] },
      { title: 'Past and future', body: 'Past -았/었다, future or guess -(으)ㄹ 것이다 (spoken: -(으)ㄹ 거다).', examples: ['어제 친구와 영화를 봤다.', '내일은 비가 올 것이다.'] },
      { title: 'Questions and suggestions', body: 'Questions in writing: -(으)ㄴ가?, -는가?, -(으)ㄹ까? Suggestions: -자.', examples: ['행복이란 무엇인가?', '우리 모두 함께 노력하자.'] },
      { title: 'Watch out for', body: '반말 endings (-아/어, -지, -야) and spoken endings (-거든, -잖아, -네) don’t belong in 한다체 writing. Neither do 요 or -ㅂ니다.', examples: [] },
    ],
  },
};

export default function WritingTipsScreen() {
  const c = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ style?: string }>();
  const [style, setStyle] = useState<'haeyo' | 'handa'>(params.style === 'handa' ? 'handa' : 'haeyo');
  const t = TIPS[style];

  return (
    <AuroraBackground variant="session">
      <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, gap: 12 }}>
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ flex: 1, ...typography.title, color: c.ink }}>Writing tips</Text>
        <CloseButton c={c} onPress={() => nav.back()} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 0, gap: 14, paddingBottom: insets.bottom + 24 }}>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(['haeyo', 'handa'] as const).map((s) => {
            const on = s === style;
            return (
              <Pressable key={s} onPress={() => setStyle(s)} accessibilityState={{ selected: on }}
                style={[chipStyle(c, on), { flex: 1, alignItems: 'center', paddingVertical: 9 }]}>
                <Text style={chipText(c, on)}>{s === 'haeyo' ? '해요체' : '한다체'}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={{ fontSize: 15, lineHeight: 22, color: c.textSecondary }}>{t.intro}</Text>
        {t.tips.map((tip) => (
          <View key={tip.title} style={[glassCard(c), { gap: 6 }]}>
            <Text style={{ fontSize: 16, fontWeight: '700', color: c.ink }}>{tip.title}</Text>
            <Text style={{ fontSize: 15, lineHeight: 21, color: c.ink }}>{tip.body}</Text>
            {tip.examples.map((ex) => (
              <Text key={ex} style={{ fontSize: 16, color: c.textSecondary }}>· {ex}</Text>
            ))}
          </View>
        ))}
      </ScrollView>
    </AuroraBackground>
  );
}
