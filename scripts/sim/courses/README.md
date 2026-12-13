# Bot course catalog

One file per bot student. Each file holds the **real-world facts** about that bot's course
(school, level, weeks, class days, units, quizzes, exams) plus the bot's persona and life events.
The course builder reads these and writes each bot's words, sentences, homework, quizzes and exams.

| Bot | Course | File |
|---|---|---|
| Ava, 24 | Sogang KLEC KGP200, Level 3 (10 weeks, 20 hrs/week) | ava-sogang-klec-3.json |
| Marcus, 19 | Rutgers 01:574:101 Elementary Korean (15 weeks, 2 midterms + final) | marcus-rutgers-kor101.json |
| Priya, 27 | Middlebury 8-week Immersion, Level 1 | priya-middlebury-immersion-1.json |
| Tom, 45 | Yonsei First Step Korean on Coursera (self-paced, 6 modules) | tom-yonsei-first-step-coursera.json |
| Rosa, 62 | KCCNY Online King Sejong Institute Korean 1A (Tuesdays) | rosa-king-sejong-1a-kccny.json |
| Danny, 58 (outlier) | KIIP Stage 4 (중급 2) + day-1 import of 1,800 words | danny-kiip-level4.json |

## Rules for the builder
- `"known": true` = taken from a source in `sources`. `"modeled": true` or anything listed in
  `modeled_fields` = filled in to look realistic; keep it, but mark generated content as modeled.
- Write words and sentences fresh to fit each unit's topics and level. Do not copy textbook word lists.
- `vocab_target` numbers are estimates.
- Every source has a URL and what it was used for.
