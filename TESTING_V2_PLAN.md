# Testing mode, round two: reliable scores, simpler start, two tests at once, a permanent copy

Status: **built** (see "What was built" at the end for where it differs from this plan). Builds on `ASSESSMENT_PLAN.md` and `GRADING_PLAN.md`. Asked for by the two science teachers in the wing.

## What was reported
1. When the server is slow or busy, scores do not reach the Gradebook. **Students who had finished show as "Not handed in".**
2. Starting and finding a test should be more straightforward.
3. **Two different tests at the same time for different students** in one hour (makeups, accommodations). Today this does not work.
4. The teacher's device should always hold a copy of **all scores up to that point**, with a button to purge them later.

## Why finished students show as "Not handed in"
- The saved record is built from the last `tstate` the server pushed to the open Tests page (`record()` in `public/tests.js`). `done` is just copied from that message.
- Pushes are throttled (`changed()` in `testmode.js`), saves are debounced 1.2 s, and **nothing is pulled if the server is slow, asleep or restarted**. A student's hand-in that never arrived is saved as `done: false`, and the Gradebook only counts Part B when `done` is true (`readyB`).
- Close test waits 4 s for the server, then offers "Close anyway" with whatever was last seen (`closeTest`). That stale copy becomes the permanent record.
- A page that was asleep or offline can also overwrite a newer record with an older one (`saveRecord` only protects against an empty student list).

## 1. Scores that cannot be lost (fixes reports 1 and 4)

**a. A merge-only record on the teacher's computer.** The saved record can only move forward:
- `done` never goes from true to false.
- A student's per-question points are replaced only by a newer snapshot (each snapshot carries a server time and a sequence number).
- Answers seen once are kept, even if a later snapshot is empty.
- Every update is also appended to a small history store (`tlog`, IndexedDB version 4), so any mistake can be undone.

**b. Pull as well as push.**
- While a test is open, the server sends a full state every ~5 s even if nothing changed, and the Tests page asks for one on reconnect, on `online`, and when the tab becomes visible.
- The page saves immediately on every change (no 1.2 s wait), and on `pagehide`.

**c. A receipt from each student's device.**
- When a student hands in, their device keeps a small receipt (test id, their answers, hand-in time). It is kept in `localStorage`, not the tab-only `sessionStorage` used now, and not cleared on close until the teacher's copy confirms it.
- If the server has forgotten the test (restart), the teacher's page asks reconnecting devices for receipts, so "handed in" and their answers can be rebuilt.

**d. Close test cannot close on a guess.**
- It waits until every student who is shown as handed in on any device is confirmed, with a progress line ("Waiting for the server: 3 students not confirmed"). No 4 s cut-off.
- If the server will not answer, **"Close and finish later"** saves what there is, marks the record **unconfirmed**, and the Tests page completes it automatically on the next reconnect.

**e. Honest Gradebook wording.** A record that is not final shows "Last updated 10:42. Waiting for the last scores" instead of "Not handed in". Totals stay blank until confirmed (the existing rule that a missing part is never a zero).

## 2. A permanent copy on the teacher's device, and a purge button (report 4)
- The merge-only record and `tlog` in (1) are the "copy of all scores up to that point". They are written on every change, not only at close.
- Ask the browser for **persistent storage** (`navigator.storage.persist()`) so it does not evict the data, and show "Protected on this computer" or a warning.
- Close test keeps downloading the CSV, and adds a **JSON copy that Back up everything can re-import**. Optional: pick a folder once (File System Access API, Chrome and Chromebook) and write each update there.
- **Purge scores** (Gradebook): by test, by hour, or older than a date.
  - It lists what will go, offers a backup download first, and requires typing the word to confirm.
  - It warns if any totals are not ticked **Entered** in Skyward.
  - It removes everything for those tests: records, history, drawings, Skyward ticks, Part A.
  - It never touches class lists or question sets.

## 3. Two different tests at the same time (report 3)

**Why it fails now:** the server keeps one test per class code (`room.test`), and the Tests page keeps one saved definition per code (`do_testdef_<code>`). `start()` also only blocks when a test is *open*, so starting while another has *ended but is not closed* silently replaces it and loses unsaved scores.

**Design**
- Server: `room.tests` is a Map of test id to test. Each student carries a `tid`; their messages, answers, timer and results use only that test. Host messages carry a `tid`. Students and hosts only ever see their own test's data.
- Teacher setup: "Add another test" on the Tests page. Each test is assigned to **named students from the class list** (e.g. Test A: everyone else, Test B: the 4 students who were absent). A student can be in only one test. A student who joins unassigned sees "Waiting for your teacher" and is added to a test by the teacher.
- Teacher monitor: one card per running test with its own timer, progress, End and Close. Each test is saved, closed and purged on its own.
- Saved definitions become `do_testdef_<code>_<testId>`. The Gradebook already supports several tests per hour; each shows as its own column with only its own students.
- A live lesson stays blocked while any test is running.
- **Cost:** this is the biggest change and touches `testmode.js`, `server.js` and the Tests page. It comes after the reliability work.

## 4. Simpler start and find (report 2)
- One Tests screen with three parts: **Start a test**, **Running now**, **Finished**. A finished test shows its status (saved, waiting, closed) and links straight to its Gradebook column.
- **Give as test** button on each question set, and **Run again** on a finished test (same questions, points and time).
- Pre-start roster by name (who has joined, who has not), with assignment to a test built in.
- Starting is blocked with a clear message if a previous test is ended but not yet saved.

## Build order
1. Merge-only record, pull and heartbeat, honest Gradebook wording (stops the "Not handed in" problem; fixes the stale-copy cause).
2. Student receipts, and Close test that waits for confirmation (or "finish later").
3. Persistent storage, JSON copy, and the purge button.
4. Start and find screen, Run again, the overwrite guard.
5. Two tests at once.

## Tests to add (`test.js`)
- Server slow: delay `tstate` by 10 s, then close. The record must not show finished students as not handed in.
- Server restart mid-close: receipts rebuild `done` and the answers.
- An older snapshot arriving late never overwrites a newer record.
- Start while an ended test is unsaved: refused, nothing lost.
- Two tests in one room: no cross-talk of questions, answers, timers or scores; one closes while the other continues.
- Purge: backup offered, Entered warning shown, only the chosen tests removed.

## Risks
- A browser can still clear data (profile reset, shared Chromebook sign-out). Persistent storage plus the JSON file copy and the folder option are the defence; the page says plainly which protection is active.
- Student receipts live on student devices. They hold only their own answers and hand-in time, and are cleared once the teacher's copy confirms them.
- Free hosting still sleeps and restarts. The `/healthz` ping advice in the README still applies; this plan makes a restart harmless rather than preventing it.

## Open questions
1. Should students be assigned to a test **before** it starts (a list you pick), or by a short code per test that they enter?
2. For the purge: always ask, or also offer an automatic "purge a test 30 days after every total is ticked Entered"?
3. Is a folder copy (JSON written to a folder on the school computer) acceptable, or is only the Downloads copy allowed?

## What was built (and where it differs)
All five steps are built and tested (`test.js`: 161 passing; plus browser runs of the whole flow with a real server restart and a server that stops answering).
- **Server (`testmode.js`):** `room.tests` is a Map; each student has a `tid`; a test is for named students (`rids`) or "the rest". Up to 4 at once. Hosts name a test with `tid`. Every `tstate` carries `snap` (the server's clock) and `waiting` (students in no test); the server sends a full state every 5 s (`TEST_BEAT_MS` in tests) and answers `tstate` with the request's `n` so Close test can wait for a real answer. A finished-but-not-closed test for everyone can no longer be replaced.
- **Teacher page (`tests.js`):** one tab per running test plus **+ Another test**; Set up has "Who takes this test?" (everyone not in another test, or students picked from the class list, with who has joined). The saved copy is merge-only (`mergeRecord`), saves run one after another per test, and the page pulls the latest on focus, visibility and reconnect. Close test waits for the server (retrying, with progress), asks about offline or not-yet-reconnected students, and offers **Save and finish later**.
- **Student device (`teststu.js`):** receipt in `localStorage` (36 hours, cleared on close), sent back with the hand-in time after a restart; a waiting card for students in no test.
- **Gradebook:** *Waiting for last scores* for unclosed tests, a "saved, waiting" to-do line, **Restore from a file**, **Purge scores**, a protection line, per-test backup file button.
- **Safety (`tcommon.js`):** `askPersist()`, `FOLDER` (optional backup folder), `testJson`, `restoreTestFile`, `purgeTests`.
- **Dropped from the plan:** the append-only score history store (`tlog`). The merge-only record plus the backup file and optional folder copy cover the same risk without a hidden data store nobody can see; it would be easy to add later.
- **Decisions made on the open questions** (change them if you disagree): students are assigned **before the test starts from the class list** (a late joiner is added from the monitor with *Add to this test*); purge is **always manual, never automatic**; the **folder copy is optional and off until you pick a folder** (the Downloads copy always happens).
- **Not done:** students are not assigned by a per-test code; the Gradebook's to-do card still follows only the newest test of the hour.
