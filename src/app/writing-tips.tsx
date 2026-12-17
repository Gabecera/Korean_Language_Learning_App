import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { typography, useTheme } from '../constants/colors';
import { AuroraBackground } from '../components/glass/aurora-background';
import { CloseButton, chipStyle, chipText, glassCard } from '../components/glass/form';
import { nav } from '../lib/nav';
import { t as tr } from '../lib/i18n';
import { Text } from '@/components/ui/text';
import { textStyle, font } from '@/constants/typography';

// Short tips for writing practice (/writing-tips?style=haeyo|handa), opened from 💡 on the writing screen.

type Tip = { title: string; body: string; examples: string[] };

const TIPS: Record<'haeyo' | 'handa', { intro: string; tips: Tip[] }> = {
  haeyo: {
    intro: tr('해요체 is polite and friendly: how you’d talk to a teacher, a coworker or someone you just met. Every sentence ends in …요.', '해요체는 공손하고 친근한 말투예요. 선생님, 동료, 처음 만난 사람에게 말할 때처럼요. 모든 문장이 …요로 끝나요.'),
    tips: [
      { title: tr('End every sentence with 요', '모든 문장을 요로 끝내기'), body: tr('Present -아/어요, past -았/었어요, future -(으)ㄹ 거예요.', '현재 -아/어요, 과거 -았/었어요, 미래 -(으)ㄹ 거예요.'), examples: ['주말에 친구를 만나요.', '어제 늦게 퇴근했어요.', '내일은 집에서 쉴 거예요.'] },
      { title: '이다 → 예요 / 이에요', body: tr('After a vowel 예요, after a consonant 이에요. Past: 였어요 / 이었어요.', '모음 뒤에는 예요, 자음 뒤에는 이에요. 과거: 였어요 / 이었어요.'), examples: ['제 친구는 의사예요.', '오늘은 일요일이에요.'] },
      { title: tr('Join ideas instead of stopping', '끊지 말고 이어 쓰기'), body: tr('Two short sentences often read better as one: -고 (and), -아/어서 (so, then), -(으)니까 (because), -는데 (background, but).', '짧은 두 문장은 한 문장으로 이으면 더 자연스러울 때가 많아요: -고 (나열), -아/어서 (이유, 순서), -(으)니까 (이유), -는데 (배경, 대조).'), examples: ['비가 와서 우산을 샀어요.', '시간이 없는데 할 일이 많아요.'] },
      { title: tr('죠 for “you know / right?”', '“그렇죠?”의 죠'), body: tr('-죠 (= -지요) checks something the reader probably agrees with. Use it once, not in every sentence.', '-죠 (= -지요)는 읽는 사람도 동의할 만한 것을 확인할 때 써요. 매 문장이 아니라 한 번만 쓰세요.'), examples: ['요즘 날씨가 정말 덥죠?'] },
      { title: tr('Watch out for', '주의할 점'), body: tr('합니다 style (-ㅂ니다) is polite too, but it’s a different, more formal style; keep to one. A sentence ending in -다 is 한다체.', '합니다체 (-ㅂ니다)도 공손하지만 더 격식 있는 다른 말투예요. 하나만 쓰세요. -다로 끝나는 문장은 한다체예요.'), examples: [] },
    ],
  },
  handa: {
    intro: tr('한다체 is the plain written style of diaries, essays, news and TOPIK 쓰기. No 요, and use 나 / 우리, not 저 / 저희.', '한다체는 일기, 에세이, 뉴스, TOPIK 쓰기에서 쓰는 기본 문어체예요. 요를 쓰지 않고, 저 / 저희 대신 나 / 우리를 써요.'),
    tips: [
      { title: tr('Verbs: -ㄴ다 / -는다', '동사: -ㄴ다 / -는다'), body: tr('After a vowel (or ㄹ, which drops) -ㄴ다, after a consonant -는다.', '모음 뒤 (또는 탈락하는 ㄹ 뒤)에는 -ㄴ다, 자음 뒤에는 -는다.'), examples: ['나는 매일 아침 운동을 한다.', '동생은 밥을 빨리 먹는다.', '그는 서울에 산다.'] },
      { title: tr('Adjectives and 이다: just -다', '형용사와 이다: 그냥 -다'), body: tr('Adjectives stay in their dictionary form. 이다 stays 이다 (after a vowel often just -다).', '형용사는 기본형 그대로 써요. 이다도 그대로 이다예요 (모음 뒤에서는 보통 -다만).'), examples: ['오늘은 날씨가 좋다.', '그것은 나의 꿈이다.'] },
      { title: tr('Past and future', '과거와 미래'), body: tr('Past -았/었다, future or guess -(으)ㄹ 것이다 (spoken: -(으)ㄹ 거다).', '과거 -았/었다, 미래나 추측 -(으)ㄹ 것이다 (말할 때: -(으)ㄹ 거다).'), examples: ['어제 친구와 영화를 봤다.', '내일은 비가 올 것이다.'] },
      { title: tr('Questions and suggestions', '질문과 제안'), body: tr('Questions in writing: -(으)ㄴ가?, -는가?, -(으)ㄹ까? Suggestions: -자.', '글에서 질문: -(으)ㄴ가?, -는가?, -(으)ㄹ까? 제안: -자.'), examples: ['행복이란 무엇인가?', '우리 모두 함께 노력하자.'] },
      { title: tr('Watch out for', '주의할 점'), body: tr('반말 endings (-아/어, -지, -야) and spoken endings (-거든, -잖아, -네) don’t belong in 한다체 writing. Neither do 요 or -ㅂ니다.', '반말 어미 (-아/어, -지, -야)와 말할 때 쓰는 어미 (-거든, -잖아, -네)는 한다체 글에 맞지 않아요. 요나 -ㅂ니다도 마찬가지예요.'), examples: [] },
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
        <Text maxFontSizeMultiplier={1.3} lineBreakStrategyIOS="hangul-word" accessibilityRole="header" style={{ flex: 1, ...typography.title, color: c.ink }}>{tr('Writing tips', '글쓰기 팁')}</Text>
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
        <Text style={{ ...textStyle.small, lineHeight: 22, color: c.textSecondary }}>{t.intro}</Text>
        {t.tips.map((tip) => (
          <View key={tip.title} style={[glassCard(c), { gap: 6 }]}>
            <Text style={{ ...textStyle.small, fontFamily: font.semibold, color: c.ink }}>{tip.title}</Text>
            <Text style={{ ...textStyle.small, color: c.ink }}>{tip.body}</Text>
            {tip.examples.map((ex) => (
              <Text key={ex} style={{ ...textStyle.small, color: c.textSecondary }}>· {ex}</Text>
            ))}
          </View>
        ))}
      </ScrollView>
    </AuroraBackground>
  );
}
