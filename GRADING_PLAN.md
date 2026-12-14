# Grading plan: grade after class, in fewer steps

Status: **plan only, nothing built yet.** Builds on `ASSESSMENT_PLAN.md` (Tests mode and the Gradebook are already built).

Goal: give a test during the hour, go teach your next class, and grade the drawings later in the day (or the next morning) without losing anything and without remembering a sequence of buttons.

## Why grading later does not work today

Read from `testmode.js`, `public/tests.js`, `public/gradebook.js` and `server.js`:

1. **Student answers exist only in the server's memory.** The teacher's browser saves totals, comments and (at Close) small JPEG pictures, but never the drawings themselves. The Grade questions screen asks the server for them (`tget`). So grading needs a live server room.
2. **The server forgets.**
   - A room is deleted 6 hours after the last person disconnected (`ROOM_WITH_STUDENTS_MS` in `server.js`). Close the laptop at 10:00 and the test is gone by 4:00.
   - Any server restart (a deploy, or the free plan waking up) also empties it.
   - The "restore after restart" path (`restoreTest` in `tests.js`) brings back the test **with no answers** (students' devices send theirs back only if they reconnect, and by afternoon they will not), loses scores already given, and gives up 3 hours after the time limit ends. A 9:00 test with a 45-minute limit stops being restorable at 12:45.
3. **Close test is a cliff.** It saves lossy 720px JPEGs, deletes the server copy and ends the "grade one question across the class" screen. After that you can only change points one student at a time on a student's page in the Gradebook. Closing with unscored drawings is allowed (it only warns).
4. **The path is long and split across two pages:** Start, End, Grade questions, Close (CSV downloads), open Gradebook, Import Part A, copy totals, type into Skyward, tick Entered. The Tests page also has a Results tab that repeats what the Gradebook shows.
5. **Students leave before grading.** The server can only show a student their score while they are connected, so "scores appear when you finish grading" cannot reach anyone who grades in the afternoon.

## The idea

**Class time collects. Grading is a separate job done from a full copy saved on your computer.**

When a test ends, the teacher page saves every student's answers (full-quality strokes, not pictures) to this browser. After that the server is not needed for anything. Grade whenever you like, even after a restart or a week later.

## Phases

### Phase 1: Save the answers to this computer (the foundation)
- While a test is open, and again the moment it ends, the teacher page pulls each question's answers (`tget` already returns everything: drawings, points, right/total, board size) and stores them on the test's record in IndexedDB (`tests` store) as `answers`.
- Save as students hand in, not only at End, so a crash mid-class loses little.
- A clear status on the Tests page: **"Saved to this computer. You can close the laptop and grade later."** Shown only once every handed-in student's answers are saved.
- Auto-scored questions (Sort, Place It) keep the points the server computed, so they never need the server again.
- Back up everything must include `answers` (the backup validator `cleanTest` in `tcommon.js` has to accept the new field). Check backup file size with a realistic class (about 30 students, 4 drawings).
- Decide whether the JPEG `draws` capture can be dropped: PDF and PNG export could render from the saved strokes instead, which also fixes the lossy quality.

### Phase 2: One Grade screen that reads the saved copy
- New page `/grade?test=ID` (reached from Gradebook and Past tests). It never talks to the server.
- Reuse what works from `renderGrade` / `drawCard`: one question across the whole hour, unscored drawings first, 0 to N buttons, private comment.
- Make it faster:
  - Keyboard: number keys score and **jump to the next ungraded drawing**; arrow keys move.
  - Progress always visible: "14 of 28 scored".
  - A **Next ungraded** button and a "grade in student order" toggle.
  - Scores save the instant you give them (to IndexedDB), so closing the tab mid-grade loses nothing.
  - Cleared scores and comments re-total the student immediately.
- Move the pure scoring and total logic (`qScore` / `totalOf` equivalents for saved data) into one plain file, `public/grading.js`, with tests in `test.js` (the same pattern as `mastery.js`).
- The Gradebook student page edit (`edited` flag in `gradebook.js`) goes away: editing a score uses the same code and the same record.

### Phase 3: A shorter path, one place
The test becomes a four-step strip you can see on its card and in the Gradebook column:

1. **Run** the test (Start, watch, End).
2. **Grade** drawings (the Grade screen; "3 left" is a link straight to the next one).
3. **Part A** (optional): import the Google file.
4. **Skyward**: Copy scores, type, tick Entered.

Changes to get there:
- **Close test stops being a cliff.** After End, a single button, **Finish class part**, saves the copy, frees the server room and tells students the test is over. It does not block grading. The "N unscored drawings" warning goes away because unscored drawings are not lost.
- **Remove the Results tab** from Tests; the Gradebook is the one place for totals. Past tests link to Grade or Gradebook.
- **Gradebook "Grading: 1 left" becomes a link** into that exact drawing.
- Keep the CSV copy and Back up nudge, but move the nudge to when grading is finished, which is when the data is worth protecting.
- Part A import and Entered ticks stay as they are.

### Phase 4: What students see (decision needed, see questions)
Today, a student who handed in sees auto-scored questions immediately and drawings as "pending" until the teacher scores them. If grading happens after they leave, they never see the drawing scores.
- **Recommended:** students see the auto-scored parts at hand-in and a line like "Your teacher will grade your drawings." Real scores reach them the usual way (Skyward, returned feedback). Remove the "Release scores" wording from the plan and README.
- Alternative: build a later release (student opens the class again and sees a score). That needs the server to keep per-student scores for days, which breaks the "nothing about students is kept on the server" design. Not recommended.

### Phase 5: Cleanup and hardening
- `restoreTest` remains only to rescue a **test still running** after a server restart; grading no longer depends on it. Remove its 3-hour cutoff note from the docs.
- Tests: save/restore round trip, grading entirely offline (server stopped), scoring with number keys moves to the next ungraded, totals match `testmode.js` for the same answers (one fixture checked against both), backup and restore keeps `answers`.
- Browser check with Playwright: run a test with three fake students, End, stop the server, grade, confirm the Gradebook totals.
- Update README (Tests section) and mark the status in `ASSESSMENT_PLAN.md`.

## Order and size
1 then 2 is the useful core (grade later works). 3 is mostly moving and deleting UI. 4 is a decision plus copy changes. 5 runs alongside.
Rough effort: Phase 1 small, Phase 2 medium (mostly reusing `renderGrade`), Phase 3 small to medium.

## Risks
- **One browser holds everything.** If you grade on a different computer than the one that ran the test, the answers are not there. See question 1.
- **Size.** Saving full strokes makes records bigger than JPEGs. Check IndexedDB size and backup file size on a real class before dropping `draws`.
- **A student who is still working when you End** gets handed in with what they have (existing behavior); their answers must be saved after that final hand-in, not before.
- **A restart during class** still needs the live-test rescue path; Phase 1 reduces the damage because answers already pulled are safe.

## Questions for you
1. **Where will you grade?** The same school computer that ran the test, or at home on another device? If another device, we add a **Take-home grading file** (download after the test, open it on any computer, grade, and the finished scores come back to the Gradebook). That is a bigger piece of work.
2. **Which Render plan is the live app on, free or starter?** The repo's `render.yaml` says starter. After Phase 1 it matters less for grading, but it still matters for a test that is running.
3. **Do students need to see drawing scores or comments?** (Phase 4: recommended answer is no, they see auto-scored parts only.)
4. **Is "Finish class part" acceptable wording**, or do you want to keep the name "Close test"?
