# Assessment plan: tests and a built-in Gradebook in Draw It Out

Status: **plan only, nothing built yet.** Mock-up of every screen: `mockups/assessment.html` (Tests tab, test setup, live monitor, student view, grading, Gradebook, one student's page).

Written for a teacher who gives tests in Google Forms today and wants to add whiteboard, sort and Place It questions from Draw It Out. This version replaces an earlier one that merged two exports in a Google Sheet. That was dropped so student data moves as little as possible: scores are filed per student **inside Draw It Out, on the teacher's computer**.

## The idea in one paragraph
Draw It Out gets a **Tests** tab (give a self-paced, scored test) and a **Gradebook** tab. When a test is fully graded, each student's score shows as points out of points possible, in a gradebook organised by hour and student. Scores live in the teacher's browser next to the class list, the same place Lesson history already lives. Nothing about who a student is is sent to the server. A Google Form can still carry Part A of a test; its score is typed or pasted into the Gradebook as an optional column.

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

## How a score stays with the right student
No email or ID matching is needed, because nothing is joined across systems.
1. A student joins the hour's class and **picks their own name** from the class list. The app files everything under that class-list entry.
2. **Name locking:** once someone joins as a name, a second device cannot join as that student until the teacher releases it (the monitor shows "Name used on 2 devices").
3. A live **hand-in roster** shows who is working, who handed in and who never joined, so a wrong-name pick shows up as a missing student.
4. Scores are stored against the class-list entry in the teacher's browser. The server only ever sees anonymous ids and answers, and only while the test runs.

## Gradebook (inside Draw It Out)
- **Hour tabs**, one row per student in class-list order, one column group per test.
- **A score appears only when every question is graded.** Until then the cell says "Grading: 1 left", "Taking it now" or "Not handed in", so a half-finished number is never read as a grade.
- Each cell is points out of possible and a percent (`20 / 25  80%`). A class average of finished scores sits at the bottom.
- **Click a student** for their page: each test, every question's points, Draw comments and a thumbnail of each drawing, and all their scores together.
- **Save for Skyward:** the school gradebook is Skyward, which imports scores from a file, one class section and one assignment at a time (Gradesheet → the assignment's column menu → *Import Assignment Scores*). The button saves one CSV per hour and per test part: `Last name, First name, Score`, no header row. A second option also fills in assignment name, due date, category and points possible, for Skyward's "Import Scores and Create Assignments" template.
  - **Students who are not finished are left out of the file, not left blank.** Skyward's "replace existing scores" option clears the grade of anyone whose score is blank, so a blank row could erase a grade. The dialog lists who was left out and why (still grading, not handed in).
  - The class list needs first and last names stored separately (or split from "Last, First" when the list is loaded).
  - Details come from Skyward's own and third-party help pages and can differ by district (some districts turn teacher import off); confirm the menu and the file format on one real test before relying on it.
- **Part A from a Google Form:** it stays in Google Forms. Its score can go to Skyward as its own assignment (Part A), and Part B goes as another; Skyward does the adding. Seeing a combined total inside Draw It Out is optional (a Part A column you type into), not required.
- Changing a Draw score or comment updates the totals everywhere. Reopening a test for one student takes it out of the Gradebook until it is graded again.
- Included in **Back up everything**; a backup reminder appears after each graded test.

## Build phases

**Phase 1: Assessment mode**
- Off in this mode: team points, Pulse, auto-reveal, leaderboard, projector of student work.
- Students move through questions at their own pace; the whole test is timed; extra time can be set per student.
- Hand in locks the work; the teacher can reopen it for one student.
- Name locking and a live monitor with hand-in status.
- The teacher's browser saves answers as they arrive, so a server restart or a closed laptop does not lose a test. Test this with a forced server restart.

**Phase 2: Scoring**
- Sort and Place It: points per question with partial credit, from the rules already in `server.js` and `sortkit.js`.
- Whiteboard: points scale (0 to 4 or custom), number keys to score, optional comment.
- Grade one question across the whole hour at a time. Unscored drawings come first.

**Phase 3: Gradebook**
- Per-student, per-test records in IndexedDB beside lesson history; the Gradebook tab and student page above; **Save for Skyward** (scores only, and scores plus create-the-assignment).
- Acceptance: save a file for one real class, import it into Skyward, and check that every score lands on the right student with "replace existing scores" both off and on.

**Phase 4: Google Form Part A (optional)**
- A Part A column you can type into for a combined total in the Gradebook.
- Later, if wanted: paste Forms results (name or email, score) and save a Skyward file for Part A too, matched to the class list on this computer.

**Phase 5: Evidence and feedback**
- Save each student's drawing as PNG or PDF, per student or one file per class.
- Optionally release score and comment to students after grading.

## Risks
- **Data lives in one browser.** Clearing browser data or switching computers loses the Gradebook unless it is backed up. Mitigate with autosave during the test, a backup reminder after each graded test, and Back up everything. A paired phone remote keeps no history (existing decision).
- **Skyward is still the system of record.** The app cannot write into it, so you import a file per hour per assignment. Student names are in that file, but it goes only from your computer to Skyward.
- **Skyward import settings vary by district.** Teacher import may be switched off, and the exact file layout should be checked on one real class first.
- **Part A is separate.** A Google Form's score does not arrive by itself; it is imported to Skyward on its own, or typed into the Gradebook for display.
- **Data loss during a test** is the biggest runtime risk; see Phase 1.
- **Impersonation** (picking someone else's name): name locking and the hand-in roster reduce it; fine for classwork, weaker for high-stakes tests.
- **Whiteboard grading time.** Number keys and grading one question across the hour keep it manageable.

## Open questions
1. ~~Which school gradebook?~~ **Skyward**, with Part A in Google Forms (answered).
2. Does your Skyward let teachers use *Import Assignment Scores*? Is it a Skyward Qmlativ or the older Gradebook? Can you send one real exported or example import file so the layout can be matched exactly?
3. Do you want Part A and Part B as two Skyward assignments (Skyward adds them), or one combined assignment? One combined assignment means the Part A score has to come into Draw It Out too.
4. Graded tests or mostly practice quizzes? Graded tests make Phase 1 saving and name locking must-haves.
5. Whiteboard scale: is 0 to 4 OK, or a different scale?
6. Should students see their score and comments? The mock-up defaults to no, with release after grading.
7. Are students on locked-down Chromebooks that block outside sites? Draw It Out would need to be allowed.
8. Does your district need to approve a site students use for graded work? The server stores no names, but sign-off may still be needed.
9. Is it still hosted on the always-on paid plan? A graded test should not run on a sleeping server.
