# Assessment plan: tests and a built-in Gradebook in Draw It Out

Status: **plan only, nothing built yet.** Mock-up of every screen: `mockups/assessment.html` (Tests tab, test setup, live monitor, student view and score screens, grading, Gradebook with the Classroom import, one student's page).

Written for a teacher who gives tests in Google Forms and Google Classroom and wants to add whiteboard, sort and Place It questions from Draw It Out. Scores are filed per student **inside Draw It Out, on the teacher's computer**; the teacher types finished totals into Skyward by hand.

## Decisions so far
- **Gradebook:** Skyward, entered by hand. Nothing is exported to Skyward.
- **Part A:** stays in Google Forms / Google Classroom; its scores are imported into the Draw It Out Gradebook.
- **Totals:** Part A and Part B points are simply **added**. No weighting or scaling.
- **Tests:** both graded tests and practice quizzes.
- **Whiteboard scale:** 0 to 4 points is right.
- **Students see their scores:** after the teacher finishes grading drawings. If a test has no teacher-graded part, the score shows right away. In both cases a student sees **the score only, never which questions they got wrong**.
- **Student devices:** locked down to one tab during tests.
- **Hosting:** the free plan only, for now (see Hosting).

## The idea in one paragraph
Draw It Out gets a **Tests** tab (give a self-paced, scored test) and a **Gradebook** tab. When a test is fully graded, each student's Part B score shows as points out of points possible. Part A scores are imported from Google, matched to the class list by email on the teacher's computer, and added to Part B to give one total per student. Scores live in the teacher's browser next to the class list, where Lesson history already lives. Nothing about who a student is is sent to the server.

## What the app does today, and what is missing

**Already there**
- Sort and Place It (movable pieces) questions score themselves (cards right out of cards; pieces right out of pieces, with turn angle).
- Draw questions are teacher-marked: Got it / Almost / Not yet.
- Class lists, lesson history and mastery are saved in the teacher's browser (IndexedDB); **Back up everything** exports them.
- Question editor, translations and read-aloud for multilingual learners.
- Privacy design: no student accounts; real names stay in the teacher's browser; the server holds anonymous student ids.

**Missing for testing**
- The app is live and teacher-paced. It has no self-paced mode, and Reveal answers, team points and Pulse all work against a test.
- Nothing is kept on the server (in-memory rooms, deleted after 6 hours), so a restart loses a test in progress.
- Draw marks are three buttons with no points, rubric or comment.
- No gradebook: scores are per question and per lesson, not per student per test.
- No way to send a student their own score.

## How a score stays with the right student
1. A student joins the hour's class and **picks their own name** from the class list. The app files everything under that class-list entry.
2. **Name locking:** once someone joins as a name, a second device cannot join as that student until the teacher releases it (the monitor shows "Name used on 2 devices"). With one-tab lockdown this is a second safeguard.
3. A live **hand-in roster** shows who is working, who handed in and who never joined, so a wrong-name pick shows up as a missing student.
4. Scores are stored against the class-list entry in the teacher's browser. The server only sees anonymous ids and answers.
5. **Part A is matched by email** (see below), so the class list needs an email for each student.

## Importing Part A (what a real Google Classroom file looks like)
A sample export of a Classroom assignment ("Unit 4 Quiz 4") showed:
- Columns: `Last Name, First Name, Email Address, Grade, Assignment State, Comments`.
- **The name columns were empty. Only the email address identifies a student**, so matching must be by email.
- **The Grade column was empty for all 30 students.** Classroom had only `Done` (26) and `Not done` (4). Scores for a linked Google Form usually need to be imported into the Classroom assignment before they appear in this export. This should be confirmed with the teacher's own Classroom.
- Therefore the import accepts **two file types**: the Classroom grades file (`Email Address`, `Grade`, `Assignment State`) and the **Google Form's own results file** (`Email Address`, `Score`, where Score is text like `8 / 10`). If the Grade column is empty, the dialog says so plainly and does not import anything.

How the import works:
- Read on this computer and matched to the class list by email. Nothing is uploaded.
- The dialog reports how many matched, lists emails not on the class list (pick the student or skip the row), and lists class-list students missing from the file.
- `Not done` students show "Not done" in Part A instead of a blank.
- The teacher chooses which test and part the scores are for, and the points possible.
- **Student emails in this school follow a pattern** (two digits, then part of the last name, then the first initial). The class list import can offer to fill in emails from names for the teacher to confirm; hyphens, repeated names and nicknames need a manual pick. Student emails are never written into the repository, the mock-up or the plan.

## Gradebook (inside Draw It Out)
- **Hour tabs**, one row per student in class-list order, one column group per test.
- **Part B appears only when every question is graded.** Until then the cell says "Grading: 1 left", "Taking it now" or "Not handed in".
- **Total = Part A + Part B** (points added), shown as points out of possible and a percent. A missing part leaves the total blank rather than a false score.
- **You type totals into Skyward yourself.** An **Entered** tick box on each ready row lets you stop and resume, with counts of totals ready and entered. A class average of finished scores sits at the bottom.
- **Click a student** for their page: each test, every question's points, Draw comments and a thumbnail of each drawing, and all their scores together.
- Changing a Draw score or comment updates totals everywhere. Reopening a test for one student takes it out of the Gradebook until it is graded again.
- Included in **Back up everything**; a backup reminder appears after each graded test.

## What students see after handing in
- **Every question scores itself:** the score shows right away, for example `20 / 25  80%`, with a note that it is Part B and the teacher adds it to the rest.
- **The test has drawings:** "Your teacher is still grading your drawings. Your score will show here when it is ready." The score appears when the teacher finishes grading that test (a deliberate step, so scores are not sent while grading is half done).
- **Never shown to students:** which questions were wrong, the answer key, or the Part A or total score. The teacher's drawing comments are off by default and can be turned on per test.
- **How it works:** the teacher's browser sends only the finished score to the server, keyed to the student's anonymous id (the server already holds teacher marks the same way). The student sees it while their page is open and the class still exists; the classroom lasts up to 6 hours after the last activity. It is not a permanent record. The Gradebook is the record.

## Build phases

**Update (grading later): drawing questions are out of tests for now, Close test waits for the final scores to be saved on this computer, and the Gradebook opens on a to-do card; see `GRADING_PLAN.md`.**

**Status: all five phases are built** (Phase 5, drawing export: `captureDraws` in `public/tests.js`, `public/pdfkit.js`, the buttons in `public/gradebook.js`). Older note: Phases 1 to 4 (Phase 4, the Part A import, is in `public/gradebook.js`) (Phase 3: `public/gradebook.html`, `gradebook.js`, `gradebook.css`) (`testmode.js`, `public/tests.html`, `public/tests.js`, `public/teststu.js`; 14 server tests). The Part A import has been tried in a browser with made-up files, not yet with a real Classroom or Forms file. The Results tab on the Tests page already shows each student's Part B total out of the possible points, and the record is saved in this browser (IndexedDB `tests`), so Phase 3 starts from real data. Differences from the text below:
- Drawings are scored with a row of buttons (0 up to the question's points), not number keys.
- A test restores itself after a server restart (the teacher page starts it again with the time that is left; each student device sends its own answers back once). Points the teacher had already given have to be given again. The teacher's browser does not keep a copy of student answers; it keeps the test, the totals and the comments.
- The words on the student's test screens are English only for now; the `i18n.js` table does not cover them yet.
- Drawings are not kept after the test is closed (the saved record has points and comments only).
- Closing a test also saves a CSV to Downloads, and the backup file (with class lists) includes saved test results.

**Phase 1: Assessment mode**
- Off in this mode: team points, Pulse, auto-reveal, leaderboard, projector of student work.
- Students move through questions at their own pace; the whole test is timed; extra time can be set per student.
- Hand in locks the work; the teacher can reopen it for one student.
- Name locking and a live monitor with hand-in status.
- **Safe against a lost connection or a restarted server** (important on free hosting): each student's device keeps its own copy of the answers and sends them again when it reconnects; the teacher's browser also saves answers as they arrive. Test this with a forced server restart in the middle of a test.

**Phase 2: Scoring and score release**
- Sort and Place It: points per question with partial credit, from the rules already in `server.js` and `sortkit.js`.
- Whiteboard: points 0 to 4 (or custom), number keys to score, optional comment. Grade one question across the whole hour at a time; unscored drawings come first.
- Score release as above: immediate for fully auto-scored tests, after "Finish grading" for tests with drawings. Score only.

**Phase 3: Gradebook**
- Per-student, per-test records in IndexedDB beside lesson history; the Gradebook tab, student page, hour tabs, "Entered" tick boxes and counts.
- Part B only at first, so the Gradebook is useful before the Classroom import exists.

**Phase 4: Import Part A and add**
- Class list gets an email column (with fill-from-names help).
- Import the Classroom grades file or the Form results file, matched by email, with the checks above.
- Totals = Part A + Part B.
- Acceptance: import one real file for one real class and check every total by hand against a calculator; confirm the Grade column is filled after the teacher imports the quiz grades into Classroom.

**Phase 5: Evidence**
- Save each student's drawing as PNG or PDF, per student or one file per class.

## Hosting (free plan only)
The README says the free Render plan sleeps after about 15 minutes idle and that a restart drops live classes. Nothing about a free plan loses **finished** scores: they live in the teacher's browser. What it can hurt is a **test in progress**:
- A sleeping server takes time to wake, and a restart empties the room. Answers not yet saved in the teacher's browser, and any waiting score release, are lost.
- Mitigations planned: students' devices keep and resend their own answers (Phase 1); a free uptime monitor pinging `/healthz` every 5 minutes (the README already describes one) so the server does not sleep during the school day; the teacher opens the class a few minutes before the test starts.
- Free-plan limits (monthly hours, occasional restarts) should be checked on the account. If tests become high-stakes, the starter plan (about $7 a month per the README) is the safe option.

## Risks
- **Data lives in one browser.** Clearing browser data or switching computers loses the Gradebook unless backed up. Mitigate with a backup reminder after each graded test and Back up everything. A paired phone remote keeps no history (existing decision).
- **During a test, answers are on the server** until they reach the teacher's browser. The teacher's laptop must stay awake and on the class page; student-side copies are the fallback.
- **Skyward is entered by hand**; the Entered tick boxes make that easy to pause and resume.
- **One-tab lockdown and Part A.** If students are locked to one tab, the Google Form and Draw It Out cannot be open together. Test the whole path once: the Form's last page links to the Draw It Out address, and the lockdown tool allows both sites.
- **A name that does not match** (nickname, hyphen, repeated name) needs a manual pick; the import lists these rather than guessing.
- **Score release needs the class still open.** A student who closes the page and comes back the next day may not see their score; the teacher has it in the Gradebook.
- **Whiteboard grading time.** Number keys and grading one question across the hour keep it manageable.

## Open questions
1. After you import the quiz grades into the Classroom assignment (or if you download the Google Form's own results file instead), does the file show a score for each student? Please send one with names changed or removed.
2. Should your drawing comments ever be shown to students with their score? (Default: off.)
3. Does your district need to approve a site students use for graded work? The server stores no names, but sign-off may still be needed.
4. Which lockdown tool do students use, and can it allow both the Google Form and the Draw It Out address?
