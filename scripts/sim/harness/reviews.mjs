// reviews.md: each bot's review of the app, built from templates (no AI) out of its report card
// checks and its diary. Stars start at 5 and lose points for each complaint the evidence supports.
import { expectedStreak } from './report.mjs';

const utc = (iso) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const short = (d) => new Date(utc(d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const has = (diary, kind, re) => diary.filter((e) => e.kind === kind && (!re || re.test(e.note)));
const NAME = (b) => b[0].toUpperCase() + b.slice(1);

// Each complaint: how much evidence a bot has for it, from its checks and diary.
// heavy = −1 star, light = −½ star. `but` finishes "Good, but …".
const COMPLAINTS = [
  {
    key: 'streak', heavy: true,
    title: 'My streak doesn\'t match my nights',
    but: 'my streak doesn\'t match my nights',
    ask: 'Count a late-night session for the night it started, not the date on the clock.',
    evidence: (r) => {
      const done = new Set(r.days.filter((d) => d.done).map((d) => d.date));
      return r.days.filter((d) => expectedStreak(done, d.date) !== d.streak).length;
    },
    unit: 'day(s) where the app\'s streak differs from the rule',
  },
  {
    key: 'forecast', heavy: true,
    title: 'The exam forecast doesn\'t match my scores',
    but: 'the exam forecast doesn\'t match my scores',
    ask: 'Make the exam forecast match how I actually do on the test.',
    evidence: (r) => r.exams.filter((e) => e.forecast != null && Math.abs(e.forecast - e.score) > 0.15).length,
    unit: 'exam(s) more than 15 points off',
  },
  {
    key: 'limit', heavy: true,
    title: 'It went past my daily review limit',
    but: 'it went past my review limit',
    ask: 'Never show more reviews than the limit I set.',
    evidence: (r) => r.limits.byDate.filter((d) => d.new > r.limits.newPerDay || (r.limits.reviewsPerDay != null && d.reviews > r.limits.reviewsPerDay && !d.examYes)).length,
    unit: 'day(s) over a limit',
  },
  {
    key: 'pile', heavy: (r, d) => has(d, 'big-pile').some((e) => e.reported),
    title: 'Too many cards waiting at once',
    but: 'some days there are too many cards waiting',
    ask: 'After a break, spread the waiting cards over a few days.',
    evidence: (r, d) => has(d, 'big-pile').length,
    unit: 'day(s) with a big pile',
  },
  {
    key: 'slow', min: 3,
    title: 'I never have time to finish',
    but: 'I often run out of time',
    ask: 'Let me say how many minutes I have tonight, and fit the plan to that.',
    evidence: (r, d) => has(d, 'slow').length,
    unit: 'session(s) that ran out of time',
  },
  {
    key: 'quiz-early',
    title: 'It asks about my quiz before I\'ve taken it',
    but: 'it asks about quizzes before I\'ve taken them',
    ask: 'Only ask for missed quiz words after the quiz has happened.',
    evidence: (r, d) => has(d, 'confusing', /before I'd taken it/).length,
    unit: 'quiz(zes) asked about too early',
  },
  {
    key: 'already-have', min: 3,
    title: 'It won\'t add the words my class teaches',
    but: 'it won\'t add some of my class\'s words',
    ask: 'Let me add a word to my course even when it\'s already in another group.',
    evidence: (r, d) => has(d, 'already-have').length,
    unit: 'word(s) refused as "already in" another group',
  },
  {
    key: 'rough', min: 2,
    title: 'Some sessions are a wall of Repeats',
    but: 'some sessions are a wall of Repeats',
    ask: 'When I\'m missing a lot, mix in words I know.',
    evidence: (r, d) => has(d, 'confusing', /answers were Repeat/).length,
    unit: 'session(s) with mostly Repeat',
  },
  {
    key: 'lost-streak', min: 2,
    title: 'I keep losing my streak',
    but: 'I keep losing my streak',
    ask: 'Let me keep my streak through a planned break.',
    evidence: (r, d) => has(d, 'streak', /Lost my/).length,
    unit: 'streak(s) lost',
  },
  {
    key: 'homework', min: 5,
    title: 'Homework piles up',
    but: 'homework piles up',
    ask: 'Show me which homework I missed and let me let it go.',
    evidence: (r, d) => has(d, 'missed-homework').length,
    unit: 'homework set(s) missed',
  },
];

// How bad a diary moment is (higher = worse); good news isn't a complaint
function severity(e) {
  if (e.reported) return 6;
  if (e.kind === 'streak' && /Lost my/.test(e.note)) return 4;
  if (e.kind === 'confusing') return 4;
  if (e.kind === 'exam') {
    const s = Number(/scored (\d+)%/.exec(e.note)?.[1] ?? 100);
    return s < 50 ? 4 : s < 70 ? 2 : 0;
  }
  if (e.kind === 'big-pile') return 3;
  if (['slow', 'already-have', 'missed-homework'].includes(e.kind)) return 2;
  return 0;
}
function worstMoments(diary) {
  const ranked = diary.map((e, i) => ({ ...e, i, sev: severity(e) })).filter((e) => e.sev > 0)
    .sort((a, b) => b.sev - a.sev || a.i - b.i);
  // Different kinds first, so three slow sessions don't crowd out the rest
  const out = [];
  for (const e of ranked) if (out.length < 3 && !out.some((x) => x.kind === e.kind)) out.push(e);
  for (const e of ranked) if (out.length < 3 && !out.includes(e)) out.push(e);
  return out.sort((a, b) => a.i - b.i);
}

function review(r, diary) {
  const found = COMPLAINTS.map((c) => {
    const n = Number(c.evidence(r, diary)) || 0;
    const heavy = typeof c.heavy === 'function' ? c.heavy(r, diary) : !!c.heavy;
    return { ...c, n, heavy, counts: n >= (c.min ?? 1) };
  }).filter((c) => c.counts).sort((a, b) => Number(b.heavy) - Number(a.heavy) || b.n - a.n);
  const trophies = has(diary, 'trophy').map((e) => /A (\w+) trophy/.exec(e.note)?.[1]);
  let stars = 5 - found.reduce((s, c) => s + (c.heavy ? 1 : 0.5), 0) + (trophies.includes('gold') ? 0.5 : 0);
  stars = Math.max(1, Math.min(5, Math.round(stars)));
  const top = found[0];
  const title = stars === 5 || !top ? 'Exactly what I needed'
    : stars === 4 ? `Good, but ${top.but}`
      : stars === 3 ? `Useful, but ${top.but}`
        : top.title;
  return { bot: r.bot, stars, title, moments: worstMoments(diary), ask: top?.ask ?? 'Nothing big: keep it as it is.', found, trophies };
}

export function reviewsMd({ meta, reports, diaries }) {
  const all = reports.map((r) => review(r, diaries[r.bot] ?? []));
  const L = [`# Bot reviews · seed ${meta.seed}`, '', `Run ${meta.runId}. Built from each bot's report card checks and diary with fixed templates (no AI): 5 stars, minus 1 for each big complaint and ½ for each smaller one, plus ½ for a gold trophy.`, ''];
  for (const v of all) {
    L.push(`## ${NAME(v.bot)} · ${'★'.repeat(v.stars)}${'☆'.repeat(5 - v.stars)} (${v.stars}/5)`, '', `**"${v.title}"**`, '');
    if (v.moments.length) {
      L.push('Worst moments:');
      for (const m of v.moments) L.push(`- Day ${m.day} (${short(m.date)}): ${m.note}`);
      L.push('');
    }
    L.push(`What I'd change: ${v.ask}`, '');
    if (v.found.length) L.push(`<sub>Evidence: ${v.found.map((c) => `${c.n} ${c.unit}`).join('; ')}${v.trophies.length ? `. Trophies: ${v.trophies.join(', ')}` : ''}.</sub>`, '');
  }
  // Top complaints: most bots first, then the most evidence
  const tally = COMPLAINTS.map((c) => {
    const who = all.filter((v) => v.found.some((f) => f.key === c.key));
    return { c, who, n: who.reduce((s, v) => s + v.found.find((f) => f.key === c.key).n, 0) };
  }).filter((t) => t.who.length).sort((a, b) => b.who.length - a.who.length || b.n - a.n).slice(0, 3);
  L.push('## Top 3 complaints', '');
  tally.forEach((t, i) => L.push(`${i + 1}. **${t.c.title}**: ${t.who.map((v) => NAME(v.bot)).join(', ')} (${t.n} ${t.c.unit} in all). Ask: ${t.c.ask}`));
  L.push('');
  return `${L.join('\n')}\n`;
}
