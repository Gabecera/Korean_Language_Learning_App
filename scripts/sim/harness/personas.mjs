// Each bot's daily habits and life events, as numbers the simulator can use. The words come from the
// course JSON (persona.habits, persona.life_events); `from` quotes the line each setting is based on.
// checkCatalog() makes sure every life event in a course file is handled here.

export const PERSONAS = {
  ava: {
    from: 'Studies right after class, 30–40 min a day, very regular',
    time: '13:30', studyChance: { weekday: 0.97, weekend: 0.9 }, minutes: [30, 40], secPerCard: [7, 10],
    homework: 0.97, examPrep: true, optional: { bonus: 0.4, practice: 0.25, warmup: 0.8 },
    strength: 1.0, companion: 'plant',
  },
  marcus: {
    from: 'Skips most days, crams the night before quizzes and exams, studies after 11 PM',
    time: '23:20', studyChance: { weekday: 0.3, weekend: 0.2 }, minutes: [10, 20], secPerCard: [5, 8],
    homework: 0.45, examPrep: false, optional: { bonus: 0.1, practice: 0, warmup: 0.3 },
    strength: 0.75, companion: 'warrior',
    cram: { minutes: 90 }, // the night before any quiz or exam
    cramSession: [20, 30], // Batch 6: starts that night with the app's Cram (20–30 min) on tomorrow's exam
  },
  priya: {
    from: 'Adds 40–60 new words a day, studies 2+ hours a day in the app at first',
    time: '20:00', studyChance: { weekday: 0.99, weekend: 0.97 }, minutes: [120, 150], secPerCard: [6, 9],
    homework: 1, examPrep: true, optional: { bonus: 0.7, practice: 0.4, warmup: 1 },
    strength: 1.1, companion: 'plant', newPerDay: 50,
  },
  tom: {
    from: '15 minutes on weekday lunch breaks, almost never on weekends',
    time: '12:15', studyChance: { weekday: 0.88, weekend: 0.05 }, minutes: [15, 15], secPerCard: [8, 11],
    homework: 0.9, examPrep: false, optional: { bonus: 0.15, practice: 0, warmup: 0.5 },
    strength: 0.85, companion: 'warrior',
    reviewsPerDay: 40, // Settings → Limit reviews: 40 a day
    makeup: 'spread', // Batch 6: a missed day → "Spread over 3 nights"
  },
  rosa: {
    from: 'Very steady: 20 min every morning, never skips',
    time: '08:00', studyChance: { weekday: 1, weekend: 1 }, minutes: [20, 20], secPerCard: [9, 12],
    homework: 1, examPrep: true, optional: { bonus: 0.3, practice: 0.3, warmup: 1 },
    strength: 0.9, companion: 'plant',
    makeup: 'now', // Batch 6: a missed day → "Make up Tuesday" right away
  },
  danny: {
    from: 'Studies late, usually 11:45 PM–12:10 AM (crosses midnight)',
    time: '23:58', studyChance: { weekday: 0.85, weekend: 0.85 }, minutes: [20, 30], secPerCard: [5, 8],
    homework: 0.85, examPrep: false, optional: { bonus: 0.2, practice: 0, warmup: 0.5 },
    strength: 1.0, companion: 'warrior',
    listening: 0.95, spelling: 0.4, types: true, // heritage speaker: hears it, misspells it
  },
};

// Batch 6 scenarios (Dec 13): things the course files don't make happen, so checks 10 and 11 test something.
// A week's first missed day right after a studied day is the free rest day (streak.ts weekDays), which needs no
// make-up; a make-up is offered for a missed day after an unstudied one, or a second missed day.
//  - Danny skips Tue (the free rest day) and Thu of week 7 (not away) and makes Thursday up right away.
//  - Tom skips Mon of week 8 (he never studies Sundays, so it isn't the rest day) and spreads it over 3 nights.
//  - Priya sets "+10 min a night" for her midterm: nothing is ever short for her, so the bot turns on the
//    pretend-short test switch (Developer tools) from 10 days before the midterm until its day.
export const SCENARIOS = {
  danny: { makeup: 'now', skip: [{ week: 7, days: ['Tue', 'Thu'] }], study: [{ week: 7, days: ['Mon', 'Wed', 'Fri', 'Sat', 'Sun'] }] },
  // Study schedule Batch 5: a lone missed day is spread by itself. Tom skips Tue (the week's free rest day) and
  // Thu (a lone missed day), and leaves Thursday spread
  tom: { makeup: 'spread', skip: [{ week: 8, days: ['Tue', 'Thu'] }], study: [{ week: 8, days: ['Mon', 'Wed', 'Fri'] }] },
  priya: { boost: { minutes: 10, examType: 'midterm', daysBefore: 10 } },
  // Study schedule Batch 3: the teacher moves Quiz 3A-7 two days earlier, the day after it's in the app
  ava: { moveExam: { id: 'ava-ex8', earlier: 2 } },
};

// --adjust (Dec 18): settings a real student would change along the way. Worked out before each study session;
// `s` = { week, due (reviews waiting now), back (first session after the break), bigExamIn (days to the next midterm or
// final, or null), newPerDay, reviewsPerDay }. Returns only what it wants set: vocabBudget (minutes, Course settings),
// newPerDay and reviewsPerDay (Settings; null = no limit). Bots not listed change nothing.
export const ADJUST = {
  // 15-minute lunch breaks. Back after 3 weeks away: 5 new words and no review limit, until the pile is gone
  tom: (s) => ({
    vocabBudget: 15,
    ...(s.back ? { newPerDay: 5, reviewsPerDay: null } : s.newPerDay === 5 && s.due <= 20 ? { newPerDay: 15 } : {}),
  }),
  rosa: () => ({ vocabBudget: 20 }),
  // Burns out in week 5
  priya: (s) => ({ newPerDay: s.week === 5 ? 20 : 50 }),
  // Little time, more in the week before a midterm or the final
  marcus: (s) => ({ vocabBudget: s.bigExamIn !== null && s.bigExamIn <= 7 ? 45 : 20 }),
};

// Life events. `match` finds the catalog line in the course file's persona.life_events.
export const EVENTS = {
  ava: [{ id: 'flu', match: /Flu in week 6/, week: 6, missDays: 3, effort: 0.5 }],
  marcus: [
    { id: 'thanksgiving', match: /Thanksgiving week \(week 13\)/, week: 13, missWeek: true },
    { id: 'all-nighter', match: /all-nighter before each midterm/, allNighter: { minutes: 180 } },
  ],
  priya: [
    { id: 'burnout', match: /Burns out in week 5/, week: 5, days: 6, minutes: 10 },
    { id: 'pledge', match: /Language Pledge/, week: 3, noAppEffect: 'audio side only: the app has no setting for it, so nothing changes' },
  ],
  tom: [
    { id: 'gone', match: /Disappears for 3 weeks/, weeks: [4, 5, 6] },
    { id: 'own-exams', match: /Makes his own midterm and final/, noAppEffect: 'the calendar creates them in the app like the other exams' },
  ],
  rosa: [
    { id: 'hospital', match: /5-day hospital stay in week 7/, week: 7, fromDay: 'Tue', days: 5 }, // misses class + that homework while away; does it late
    { id: 'recovering', match: /Back to normal by week 9/, week: 8, effort: 0.5 },
  ],
  danny: [
    { id: 'import', match: /imports 1,800 words/, day: 1 },
    { id: 'flight', match: /flies NYC → Busan/, week: 4, missDays: 2, to: 'Asia/Seoul' },
    { id: 'listening', match: /Listening answers 95% right/, noAppEffect: 'built into his memory model (listening 95%, spelling 40%)' },
    { id: 'dialect', match: /dialect forms in typed answers/, dialect: 0.15 },
  ],
};

export function checkCatalog(bot, course) {
  const lines = course.persona?.life_events ?? course.life_events ?? [];
  const events = EVENTS[bot] ?? [];
  const missing = lines.filter((l) => !events.some((e) => e.match.test(l)));
  return { lines, missing };
}
