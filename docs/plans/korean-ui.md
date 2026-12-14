# Plan: the app in Korean (Settings → LANGUAGE)

Gabe asked (Dec 14, 2026) for a switch in Settings that puts the whole app in Korean.

Decisions:
- **Phased.** Untranslated screens stay English until their part ships.
- **Card study content stays English.** That means word meanings and the example sentences' English translations. Only the app's own text (buttons, labels, messages, alerts, accessibility labels) changes.
- **Style like real Korean apps.** Buttons and labels are nouns ("저장", "숙제 시작", "단어 추가"). Messages use 해요체, or 합니다 where an app would ("앱이 다시 시작됩니다").

## How it works
- `app_settings.uiLanguage` = `en` (default) / `ko`. Use `getUiLanguage` / `setUiLanguage` in settings.ts. It syncs with the other app settings.
- `src/lib/i18n.ts` reads it once at launch:
  - `t('Save', '저장')` returns the text in the app's language.
  - `isKo()`, `language()`.
  - `locale()` = `'ko-KR'` in Korean, else the phone's own. Pass it to every `toLocaleDateString` / `toLocaleString`.
  - `shortDate`, `weekday`, `longDate`.
- Both languages sit side by side in the code. There are no key files, so a missing translation is easy to spot (`grep` for a screen's `<Text>` without `t(`).
- Settings → LANGUAGE (English / 한국어) saves the choice and calls `reloadAppAsync()`. Every screen and module-level string (`WAVE_NAMES`, `REPORT_KIND`, tab labels) is built again.
- Plurals: Korean has none, so write the Korean as `단어 ${n}개` and leave the English `word/words` choice inside the English half.
- A local variable named `t` (for example `const [t, setT] = useState(today())` on Home) shadows the helper. Import it as `t as tr`, or rename the variable.
- The simulator runs in English. Its bots match English labels (`'Easy words'`, `/ exam words? left$/`), so English text must stay exactly as it was.

## Parts
1. ✅ **Switch + everyday screens**:
   - Settings, including the account card and report pills; the tab bar and + menu; the avatar menu.
   - Home: greeting, header pills, streak popover, growth section, watering and training lines, Next / Done cards, make-up card.
   - `today.ts` steps and options, `exam-status.ts` pill, `stats.ts` backlog line.
   - Review tab and `WAVE_NAMES`; Homework tab; Exams tab (`statusText`, `needsLine`, `examHeading`, `examSubtitle`, `relativeDay`, `examWhen`); Groups tab, group cards, offline line.
2. ✅ **Studying**: `review.tsx` (the session, header, rating buttons `SrsButton` (amber now a prop), report menu, done screens), `wave-moment` (Korean subtitles in `koSub()`), `homework-moment`, `foe-meter`, `ready-gain`, `mastery.tsx` + `mastery-step`, `hints.tsx`, `cram.tsx`. Also `formatInterval` (10분 / 4일 / 2개월), `voiceName()` in i18n.ts (Female 2 → 여성 2, translated where shown), `CloseButton`'s default label.
3. ✅ **Exams**: `exam-details.tsx` (milestones card, minutes slider texts, Earned bar, gear names `CHECKPOINTS` / `gearLabel`), `exam-chart` legend and labels, `exam.tsx`, `exam-start.tsx`, `quiz-misses.tsx`, `tricky.tsx`, `trophy.tsx` + `lib/trophy.ts`, `event.tsx`. Also `EXAM_KINDS`, `scopeLabel`, default exam names (퀴즈 N / 중간고사 / 기말고사; `examHeading` doesn't double 중간고사), event kinds and Sick / Trip (병가 / 여행), `exam-time`. Gear: 방패 / 투구 / 검, plant care 비료 / 가지치기 / 지지대.
4. ✅ **Courses**: `group/[id].tsx` and `components/course/*` (path, unit menu, set cards), `set/[id].tsx` + `words-screen`, `course-menus.ts` sheets, `course-settings.tsx`, `homework.ts` titles ("Unit 5 · …"), `scopeLabel`. Also `track-picker` (`TRACKS`) and `keepCost` in stats.ts, since the course menus show them. Default unit name `N과`.
5. ✅ **Adding and writing**: `add-words.tsx`, `paste-list`, `already-in`, `add/[kind].tsx`, `edit-word.tsx`, `write.tsx`, `writing.tsx`, `writing-tips.tsx` (the tips themselves in Korean), the offline style notes in `writing-check.ts`, the check messages in `writing-ai.ts`, AI lookup errors (`explain-word.ts`) and dictionary errors (`krdict.ts`; `mastery.ts` accepts both `Dictionary error` / `사전 오류`). New sets are named `세트 N` in Korean. `josa(word, '은', '는')` in i18n.ts picks the particle. Not done: the AI writing feedback itself (summary, reasons, level comment, next steps) is still English; that needs `check-writing` to take the language and a redeploy.
6. ✅ **The rest**: `progress.tsx` + THIS WEEK (`daily-goal.ts` lines and `ACTION_LABEL`, week chart), `choose-companion`, the Undo toast, error messages from `account.ts` / `restore.ts` and `krdict.ts`, `report-prompt.ts`. `voiceName()` also translates Dictionary and voices inside a label. Developer tools, sync log lines, CAPTCHA test messages and the bot phone card stay English. Still English: the AI writing feedback (needs `check-writing` to take the language and a redeploy), and saved report details (they're data).

After each part, open every screen of that part with Korean on (and once in English) and check that nothing is cut off. Korean is usually shorter, but watch pills with `numberOfLines={1}`.

## Word list (use the same Korean everywhere)
| English | 한국어 |
|---|---|
| Home / Review / Homework / Exams / Groups | 홈 / 복습 / 숙제 / 시험 / 그룹 |
| Settings / Progress | 설정 / 진도 |
| Wave 1 Tricky / 2 Quick check / 3 Words to keep fresh / Bonus | 어려운 단어 / 빠른 확인 / 기억 유지 / 보너스 |
| wave | 웨이브 |
| Repeat / Hard / Okay / Easy | 다시 / 어려움 / 좋음 / 쉬움 |
| Got it / Partly / Missed (real-speech check) | 이해함 / 일부 이해 / 놓침 |
| Flip / Replay / Hint / Report | 뒤집기 / 다시 듣기 / 힌트 / 신고 |
| Female 1 / Male 1 | 여성 1 / 남성 1 |
| Continue | 계속하기 |
| Done for today ✓ | 오늘 할 일 끝 ✓ |
| Easy words | 쉬운 단어 |
| Real-speech check | 실제 말하기 듣기 |
| Weekend catch-up | 주말 따라잡기 |
| Course / Word group / Unit / Set | 과정 / 단어 그룹 / 단원 / 세트 |
| Quiz / Midterm / Final / Exam | 퀴즈 / 중간고사 / 기말고사 / 시험 |
| Expected score / forecast / goal | 예상 점수 / 예상 / 목표 |
| Milestone | 중간 목표 |
| Cram | 벼락치기 |
| Earned so far / Still shaky | 지금까지 얻은 점수 / 아직 불안한 단어 |
| Shield / Helmet / Sword | 방패 / 투구 / 검 |
| Fertilizer / Pruning / Trellis | 비료 / 가지치기 / 지지대 |
| Gold / Silver / Bronze trophy, Finisher ribbon | 금 / 은 / 동 트로피, 완주 리본 |
| Project / Presentation / Away | 프로젝트 / 발표 / 자리 비움 |
| Warm-up | 워밍업 |
| Make up (a missed day) / Mark as away | 보충 / 자리 비움 표시 |
| streak / rest day | 연속 / 쉬는 날 |
| Tricky words (screen) | 어려운 단어 |
| Mark missed words / I didn't miss any | 틀린 단어 표시 / 다 맞았어요 |
| Ready offline | 오프라인 준비 완료 |
| Check my writing | 글 확인 |
| Plant / Warrior | 식물 / 전사 |
| Undo | 실행 취소 |
| Keep / Quiz only / Already know (word tracks) | 기억 유지 / 퀴즈만 / 이미 앎 |
| Course settings / Save settings | 과정 설정 / 설정 저장 |
| Start homework / Resume homework | 숙제 시작 / 숙제 이어서 |
| Add words / One word / Paste a list | 단어 추가 / 한 단어 / 목록 붙여넣기 |
| Writing / Writing tips / Draft | 글쓰기 / 글쓰기 팁 / 임시 저장 |
| Corrections / More natural version / Words to add | 고친 곳 / 더 자연스러운 표현 / 추가할 단어 |
| Cancel / Close / Save / Delete | 취소 / 닫기 / 저장 / 삭제 |
