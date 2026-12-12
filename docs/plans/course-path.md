# Course page as a path

✅ Built Dec 12, 2026.

Gabe (Dec 12, 2026): "a better way to organize a course… visually appealing and isn't going to bombard the
user with too many choices." He picked the **path** layout over a unit grid and three tabs.

## The problem today
`src/app/group/[id].tsx` is one long list:
- a big Study button
- the Tricky words and Writing rows
- the Exams section (each exam with up to 3 pills)
- New unit and Multi-select
- every unit header (book chip, counts, offline line, ⋯, Study / Write / Tricky pills)
- every set (Homework, ⋯), followed by **every word** in it

With 3 units of 50 words that is about 170 rows and 40+ buttons on one screen.

## The new page (user groups with units)

```
‹  Add words                         ⋯
서강 4A
150 words · ✓ Ready offline
🎓 Midterm in 8 days · on track ✓          → exam details
[ ▶ Continue: Set 3 homework ]             one GlowButton

 4A ─────────────────────────              book divider (when the book changes)
  ✓  Unit 1 · 직장            50 words     done unit: one line
  │
  🚩 Unit 1 quiz · passed ✓                past exam flag
  │
  ◐  Unit 2 · 건강            2 of 3 sets  current unit: open
  │   ┌────────┐┌────────┐┌────────┐
  │   │ ◯ ✓    ││ ◯ ✓    ││ ◔      │      set cards (side-scroll), ring = homework done
  │   │ Set 1  ││ Set 2  ││ Set 3  │
  │   │12 words││10 words││ 5/8    │
  │   └────────┘└────────┘└────────┘
  │   Study unit · Tricky 4 · Write · ⋯
  │
  🚩 Midterm · Sun Dec 20 · 16 short       upcoming exam flag (amber when short, green on track)
  │
  ○  Unit 3 · 여행            not started  later unit: dimmed
  ┊
  +  New unit

 [ ⚠ Tricky words 12 ]  [ ✎ Writing 3 ]  [ ≡ All words ]     three small tiles
```

### Rules
- **One main action.** The GlowButton is the course's next step:
  - Resume an open homework session ("Resume Set 3 · 5 of 8").
  - Else the course's Tonight set ("Continue: Set 3 homework").
  - Else "Study this course" (the old Study button).
- **The path order.**
  - Units go in their order. A book divider is shown when the book changes (4A → 4B).
  - Each exam is a flag placed after the last unit it covers. A whole-course exam goes at the end; an exam with no
    date goes there too, marked "No date".
  - Events (projects, presentations) aren't tied to units, so they get a small line under the exam pill, like
    "Presentation Thu · vocab light tonight".
- **Unit stops.**
  - **Done** (every set's homework done): green ✓, one line.
  - **Current**: open, with a ring showing sets done. It's the unit with open homework, else the first unfinished
    one, else the newest.
  - **Later / empty**: dimmed ○.
  - Tapping any stop opens it and closes the others (only one open at a time, so the page stays short). Opening
    is a quick spring; with Reduce Motion it just appears.
- **The open unit** shows:
  - its sets as cards you scroll sideways
  - one quiet row: Study unit · Tricky n (only when it has some) · Write · ⋯
  - The ⋯ keeps today's unit menu: Rename, Book, Quiz date, Move, Delete.
- **Set cards.**
  - A ring shows the homework done in that set: green ✓ when it's all done, "Resume 5/8" when a session is open.
  - Tap = the set's page. Hold = the set menu (Rename, Move, Mark all as…, Delete).
- **Exam flags.**
  - Name, date and status from `projection()`: green "on track ✓", amber "16 short", past "passed ✓ / you had 41".
  - Tap = `/exam-details`, which already has Review now and Edit exam.
  - Marking missed words: from its day on, the flag gets one small "Mark missed" pill, as the exam row has now.
- **Bottom tiles.**
  - Tricky words (now count) and Writing (count): only when they have something.
  - All words: always shown.
- **The top ⋯** gathers the rarely used things: Course settings, Add exam or event, New unit, Delete group.
  - "Add words" stays as the glass pill in the top bar.
  - The amber "Delete this group" link at the bottom goes away (it's in ⋯).
- **No word rows on this page.**

### The set page (new, `src/app/set/[id].tsx`, push)
The words, with the editing that used to crowd the course page:

```
‹ Unit 2 · 건강                       ⋯   (Rename, Move, Mark all as…, Delete)
Set 3
Dec 10 · 8 words · 5 of 8 done
[ ▶ Homework ]  /  [ ↻ Resume 5/8 ]  /  done: "Homework done ✓" + Study again capsule
Select                                  (top right, small)
┌ 재화          QUIZ ONLY            ✎ ┐
│ goods, commodities                   │
│ 6 voices                             │
└──────────────────────────────────────┘
…
```

- Word rows are today's (tap = Edit word, hold = move).
- Select mode works as now: Cancel / Track… / Move n to…, with Undo.
- The same screen also opens with `?group=&unit=none` (words with no unit) and `?group=&all=1`. "All words" is the
  old flat list with Select, for moving words between units in one go.
- Built-in groups (no units) keep their simple page: title, GlowButton, word list.

## Files
- `src/app/group/[id].tsx`: rewritten around the path. The header, the GlowButton logic, the path and the tiles
  stay; the word rows, selection, move and track code move out.
- New `src/components/course/`:
  - `course-path.tsx`: the line, stops, book dividers, flags
  - `unit-stop.tsx`
  - `set-card.tsx`
  - `exam-flag.tsx`
- New `src/app/set/[id].tsx`: the set, no-unit or all-words page (registered in `_layout.tsx`, push).
- New `src/lib/word-moves.ts`: `moveTo` / `pickSet` / `trackMenu` / `undoMove`, shared by the set page.
- `src/lib/homework.ts`: `courseNext(group)` for the GlowButton (open session → Tonight set → study).
- CLAUDE.md map.

## Not changing
Data, homework, exams, units, sets, sync and the Groups tab cards. This is layout only, and every action that
exists today is still reachable:

| Action | Where it lives now |
|---|---|
| Homework / Resume | GlowButton, set cards, set page |
| Study unit, Tricky n, Write | Open unit row |
| Exam Review, Edit | Exam details (from a flag) |
| Mark missed | Pill on the flag |
| Shaky / Tricky for an exam | Exam details' Still shaky |
| Multi-select, Track | Set page / All words |
| Course settings, Add exam or event, New unit, Delete group | Top ⋯ |

## Check on the phone
1. A course with 2–3 units: the path shows done / current / later stops, exam flags in the right places, and
   one open unit.
2. Tap another unit: it opens and the other closes.
3. Tap a set card: the set page opens. Do homework from there, then go back: the ring has filled.
4. Hold a set card: its menu. On the set page, Select → Move 2 to… → Undo.
5. Tap a flag: exam details.
6. Light mode, Larger Text, Reduce Motion.
