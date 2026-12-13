// The course calendar: which date each homework set and exam falls on, from built/<bot>.json.
// Dates are calendar days ("2026-09-29"), so they stay put when the bot changes time zone.
const DAY = 86_400_000;
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const utc = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);

export function makeCalendar(built, start) {
  const startMs = utc(start);
  const dow = (new Date(startMs).getUTCDay() + 6) % 7; // Mon = 0
  const monday1 = startMs - dow * DAY;
  const dateOf = (week, day) => iso(monday1 + ((week - 1) * 7 + WEEKDAYS.indexOf(day)) * DAY);
  const classDays = (built.term?.class_days ?? []).filter((d) => WEEKDAYS.includes(d));
  const studyDays = classDays.length ? classDays : ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

  const sets = built.homework_sets.map((s) => ({ ...s, date: dateOf(s.week, s.day) }));

  // Exams without a day come after the last lesson of the units they cover: quizzes one per study day
  // from the day after that lesson, in course order; midterms and finals on the week's last study day.
  // (Exams with a day in the course file keep it.)
  const lastLesson = new Map();
  for (const s of sets) if (!lastLesson.has(s.unit) || s.date > lastLesson.get(s.unit)) lastLesson.set(s.unit, s.date);
  const isStudyDay = (d) => studyDays.includes(WEEKDAYS[(new Date(utc(d)).getUTCDay() + 6) % 7]);
  const nextStudyDay = (from) => {
    let d = from;
    for (let i = 0; i < 14 && !isStudyDay(d); i++) d = iso(utc(d) + DAY);
    return d;
  };
  const taken = new Set();
  const dateFor = new Map();
  const ordered = [...built.assessments.filter((a) => !a.day)].sort((x, y) => x.week - y.week || (x.type === 'quiz' ? 0 : 1) - (y.type === 'quiz' ? 0 : 1));
  for (const a of ordered) {
    const weekStart = dateOf(a.week, 'Mon');
    const covered = (a.covers ?? []).map((u) => lastLesson.get(u)).filter(Boolean).sort();
    const afterLesson = covered.length ? iso(utc(covered.at(-1)) + DAY) : weekStart;
    let d = nextStudyDay(afterLesson > weekStart ? afterLesson : weekStart);
    while (a.type === 'quiz' && taken.has(d)) d = nextStudyDay(iso(utc(d) + DAY));
    if (a.type !== 'quiz') { // the week's last study day, unless the last lesson comes after it
      const lastOfWeek = dateOf(a.week, studyDays.at(-1));
      if (lastOfWeek > d) d = lastOfWeek;
    }
    if (a.type === 'quiz') taken.add(d);
    dateFor.set(a.id, d);
  }
  const exams = built.assessments.map((a) => ({ ...a, date: a.day ? dateOf(a.week, a.day) : dateFor.get(a.id) }));

  // Class time (when tests happen): "19:00–21:00 ET" → 19:00; else 10:00
  const m = /(\d{1,2}):(\d{2})/.exec(built.term?.class_time ?? '');
  const classTime = m ? `${m[1].padStart(2, '0')}:${m[2]}` : '10:00';

  return {
    start,
    sets,
    exams,
    classTime,
    dateOf,
    addDays: (isoDate, n) => iso(utc(isoDate) + n * DAY),
    dayNumber: (isoDate) => Math.round((utc(isoDate) - startMs) / DAY) + 1,
    weekOf: (isoDate) => Math.floor((utc(isoDate) - monday1) / DAY / 7) + 1,
    weekday: (isoDate) => WEEKDAYS[(new Date(utc(isoDate)).getUTCDay() + 6) % 7],
    lastDate: exams.filter((a) => a.type === 'final').map((a) => a.date).sort().at(-1) ?? null,
  };
}

// Local time in the current time zone for a calendar day + "HH:MM"
export function localAt(isoDate, hhmm) {
  const [y, mo, d] = isoDate.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi).getTime();
}
// Today's calendar day in the current time zone
export function todayIso(now = Date.now()) {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
