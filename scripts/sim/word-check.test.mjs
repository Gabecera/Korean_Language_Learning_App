// Run: node --test scripts/sim/word-check.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formMatchesWord, sentenceHasWord } from './word-check.mjs';

// Irregular verbs: the stated form alone must pass (not just the app's matcher)
test('irregular verbs pass on their stated form', () => {
  assert.ok(formMatchesWord('들어요', '듣다', 'verb'), 'ㄷ: 듣다 → 들어요');
  assert.ok(formMatchesWord('도와요', '돕다', 'verb'), 'ㅂ: 돕다 → 도와요');
  assert.ok(formMatchesWord('몰라요', '모르다', 'verb'), '르: 모르다 → 몰라요');
  assert.ok(formMatchesWord('공부해요', '공부하다', 'verb'), '하다: 공부하다 → 공부해요');
});

test('more regular and irregular forms pass', () => {
  assert.ok(formMatchesWord('나아요', '낫다', 'verb'), 'ㅅ: 낫다 → 나아요');
  assert.ok(formMatchesWord('그래요', '그렇다', 'adjective'), 'ㅎ: 그렇다 → 그래요');
  assert.ok(formMatchesWord('뿌예요', '뿌옇다', 'adjective'), 'ㅎ: 뿌옇다 → 뿌예요');
  assert.ok(formMatchesWord('촉발됐어요', '촉발되다', 'verb'), '되 → 됐');
  assert.ok(formMatchesWord('계세요', '계시다', 'verb'), 'honorific: 계시다 → 계세요');
  assert.ok(formMatchesWord('드세요', '드시다', 'verb'), 'honorific: 드시다 → 드세요');
  assert.ok(formMatchesWord('갔어요', '가다', 'verb'));
  assert.ok(formMatchesWord('회의에서', '회의', 'noun'));
});

test('a different word fails', () => {
  assert.ok(!formMatchesWord('변해요', '변화하다', 'verb'), '변하다 is not 변화하다');
  assert.ok(!formMatchesWord('촉발했어요', '촉발되다', 'verb'), '촉발하다 is not 촉발되다');
  assert.ok(!formMatchesWord('오히려', '오히려 그렇다', 'expression'));
  assert.ok(!formMatchesWord('물가가', '물價', 'noun'));
  assert.ok(!formMatchesWord('주목을 받고', '주목받다', 'verb'));
});

test('the form must be in the sentence', () => {
  const w = { word: '모르다', pos: 'verb', form_in_sentence: '몰라요', example_ko: '저는 잘 몰라요.' };
  assert.ok(sentenceHasWord(w));
  assert.ok(!sentenceHasWord({ ...w, example_ko: '저는 잘 알아요.' }));
});
