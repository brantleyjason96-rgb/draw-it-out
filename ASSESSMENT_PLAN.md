# Assessment plan: Google Forms + Draw It Out, one grade per student

Status: **plan only, nothing built yet.** Written for a teacher who gives tests in Google Forms today and wants to add whiteboard, sort and Place It questions from Draw It Out, with scores that land in the gradebook without retyping.

## The idea in one paragraph
Keep Google Forms for the multiple-choice and written parts (**Part A**). Add Draw It Out as **Part B** in a new Assessment mode. The two systems never talk to each other. Both record the student's **school email** (or student ID), and a **merge Sheet** joins them on that value and produces one gradebook-ready row per student.

```
Google Form (Part A)  ──► Form Responses tab ─┐
                                              ├─► Combined ─► Gradebook tab ─► paste into gradebook
Draw It Out (Part B) ──► CSV export ──► DIO tab ─┘      ▲
Class list (with email) ──► CSV ──► Roster tab ─────────┘  (drives who must appear)
```

Mock-up of every screen below (Tests tab, test setup, live monitor, student view, grading, export, merge Sheet): `mockups/assessment.html`.

## What the app does today, and what is missing

**Already there**
- Sort and Place It (movable pieces) questions score themselves (cards right out of cards; pieces right out of pieces, with turn angle).
- Draw questions are teacher-marked: Got it / Almost / Not yet.
- Separate CSV exports exist per question type (`public/sortres.js`, `public/modelres.js`, `public/dashboard.js`, shared `SK.csv` in `public/sortkit.js`).
- Question editor, translations, read-aloud and Build with AI for multilingual learners.
- Privacy design: no student accounts; real names and class lists stay in the teacher's browser; the server holds anonymous student ids.

**Missing for testing**
- The app is live and teacher-paced. It has no self-paced mode, and Reveal answers, team points, Pulse and the leaderboard all work against a test.
- Students are nicknames or initials. There is nothing to match to a Forms email.
- Nothing is kept on the server (in-memory rooms, deleted after 6 hours), so a restart loses a test in progress.
- Draw marks are three buttons with no points, rubric or comment.
- No single gradebook-shaped export.

## How a student's two scores stay matched

The only join key is the student's **school email** (or student ID). Names are shown for reading, never used to match.

1. **Class list.** Add an optional Email/ID column. It is read in the teacher's browser and never sent to the server (same rule as names today).
2. **Google Form.** Set **Collect email addresses → Verified** (Forms restricted to the school domain, students signed in). Google fills the email, so it cannot be mistyped or borrowed. Set **Limit to 1 response**. If using IDs instead, add a required ID question with validation.
3. **Draw It Out.** Students join with the test code and pick their own name from the class list. The server only knows "anonymous student #17 handed in these answers".
4. **Export.** On Export, the teacher's browser replaces each anonymous id with the name and email from the class list (the same join Lesson history does). Emails are trimmed and lowercased in the export so the Sheet can match them exactly.
5. **Merge Sheet.** Looks up each rostered email in the Forms tab and the Draw It Out tab, then adds the two.

### Where it can go wrong, and the fix
| Problem | Effect | Fix |
|---|---|---|
| Student picks the wrong name in Draw It Out | Score lands on another student | Lock a name once someone joins as it; a second person gets "this name is taken, ask your teacher" and the teacher can release it. Hand-in roster shown to the teacher during the test. |
| Did Part A but not Part B (or reverse) | Blank in the merge | Status says **Missing Part B** (or A). The Gradebook tab leaves it blank, never a silent 0. |
| Retook the Form | Two Forms rows for one email | Limit to 1 response. If it happens anyway, the Sheet uses the latest and flags the student. |
| Class-list email differs from the school's | Lookup finds nothing | Checks tab lists every unmatched email on either side. |
| Whiteboard question not yet scored | Part B understated | Export carries an **Unscored** count; status shows **Part B not fully scored**. |
| Two students with the same name | Hard to tell apart | Email is unique; the list shows initials (and ID if added). |

Not planned: sign-in to Draw It Out with Google. It would make matching airtight but needs accounts, OAuth and stored identities, which breaks the app's privacy design. Revisit only if impersonation becomes a real problem on graded tests.

## The merge Sheet (template)

One Sheet per test, made by copying the template. Tabs, in order:

### 1. Setup
Cells the other tabs read. All have defaults so a first test needs only three changes.

| Setting | Default | Notes |
|---|---|---|
| Test name | (blank) | Shown on Gradebook. |
| Forms email column / Forms score column | `B` / `C` | Matches a standard Forms response sheet. Quiz-mode Forms write the score as text like `8 / 10`; the Sheet parses it. |
| Part A points possible | from the Forms score text | Override if you want. |
| Part B points possible | from the Draw It Out export | Override if you want. |
| Gradebook out of | `0` = leave as points added together | Set to e.g. `50` to scale the combined percent to a 50-point assignment. |
| Weights (A / B) | none (points added) | Optional, e.g. 70% / 30%. |
| Missing part counts as | **Blank** | Option: **Zero**. Blank protects against pasting false zeros. |
| Hour to show | **All** | Dropdown of the hours found on the Roster (1, 2, 3 …). Drives the Gradebook tab and the By hour summary. |

### 2. Form Responses
Make this the Form's response destination (Form → Responses → Link to Sheets → *Select existing spreadsheet*), so it fills itself. Nothing to paste.

### 3. DIO (Draw It Out export)
Paste the CSV from Draw It Out → Export → **Merge Sheet format**. Columns, fixed so the lookups never break:

`Email, Name, Q1 … Qn, Part B points, Part B possible, Handed in, Unscored`

### 4. Roster
Paste the class list from Draw It Out → **Export class list**: `Name, Email, Hour`. The hour is the Draw It Out class name (for example "3rd hour"), so the export fills it in. This tab decides who must appear on Combined, so a student who did neither part shows up as **Missing both** instead of vanishing.

### 5. Combined (one row per rostered student)
Formulas, one row per roster line (written once at the top and filled down). Shown with Sheets syntax; Setup cell names stand in for cell addresses.

- **Part A score**: latest Forms response for the email
  `=IFERROR(VALUE(REGEXEXTRACT(XLOOKUP(email, Forms!B:B, Forms!C:C, , 0, -1), "^[\d.]+")), "")`
  (`-1` searches last to first, so a retake uses the most recent row.)
- **Forms responses count**: `=COUNTIF(Forms!B:B, email)`
- **Part B points**: `=IFERROR(XLOOKUP(email, DIO!A:A, DIO!<Part B points column>), "")`
- **Unscored**: `=IFERROR(XLOOKUP(email, DIO!A:A, DIO!<Unscored column>), 0)`
- **Total**: Part A + Part B, honouring the Setup rules for missing parts and weights.
- **Percent**: Total / possible, scaled to "Gradebook out of" if set.
- **Status**, first match wins:
  1. Neither part found → `Missing both`
  2. No Forms row → `Missing Part A`
  3. No Draw It Out row → `Missing Part B`
  4. Unscored > 0 → `Part B not fully scored`
  5. Forms count > 1 → `Check: n Forms responses, using latest`
  6. else `OK`

Conditional formatting colours Status (green OK, amber check, red missing). Combined has an **Hour** column, looked up from the Roster, so every student carries their hour even though neither Forms nor Draw It Out records it.

### 6. By hour
One row per hour, plus an All row: students on the roster, complete (Status OK), missing a part, not fully scored, class average percent, high and low. It reads the **Hour** column on Combined, so it follows the roster and needs no extra pasting.

### 7. Checks
Three short lists, each empty when everything lines up:
- Emails in Forms that are not on the Roster.
- Emails in DIO that are not on the Roster.
- Emails with more than one Forms response.
Plus a one-line summary at the top: `24 of 26 students complete; 1 missing Part B; 1 not fully scored.`

### 8. Gradebook
The tab to copy from. It shows only the hour chosen in **Setup → Hour to show** (or everyone when set to All), sorted by name, so you paste one hour into the gradebook at a time. Columns: `Name, Email/ID, Total, Possible, Percent` (order configurable on Setup to match the real gradebook import). Students whose Status is not `OK` or `Check` are left blank by default, so nothing incomplete is pasted by accident.

### Building and testing the template
- Build it with the Sheets connector if it can create a spreadsheet; otherwise produce an `.xlsx` to upload and convert. Decide at build time.
- Test with a fake 12-student class covering every row of the problem table: all OK, missing A, missing B, missing both, a retake, an email in different case, an email on neither list, an unscored whiteboard, a student with weights applied. The template is not done until each lands in the right Status and the Gradebook tab matches a hand calculation.
- I cannot execute Sheets formulas outside Sheets, so the syntax above (especially `XLOOKUP` with a reverse search and the `REGEXEXTRACT` of the Forms score text) is verified by this test, not assumed.

## Class hours
Each hour is its own class in Draw It Out (its own code, its own class list), and the Roster tab is the single place that says which hour a student is in.

- **One Sheet per test, all hours together.** Students are matched by email, so the hour does not matter to the join. Pull one hour with **Setup → Hour to show**, or look at the **By hour** tab for averages and who is missing in each.
- **Sending the test:** send the same test to each hour's class. Each hour gets its own export, and you paste them one after another into the DIO tab.
- **Student who changes hours or sits another hour's test:** nothing breaks. Their score is found by email, and the Roster decides which hour it counts toward. Move them by editing one Roster row.
- **A student in the Roster but in no hour** shows with a blank Hour and is flagged on Checks.

## Build phases (app)

**Phase 1: Assessment mode**
- Off in this mode: team points, Pulse, auto-reveal, leaderboard, projector of student work.
- Students move through questions at their own pace; the whole test is timed; extra time can be set per student.
- Hand in locks the work; the teacher can reopen it for one student.
- Name locking (see the problem table) and a live hand-in roster.
- The teacher's browser saves answers as they arrive (the way lesson history is saved), so a server restart or a closed laptop does not lose a test. Test this with a forced server restart.

**Phase 2: Scoring**
- Sort and Place It: points per question with partial credit, from the rules already in `server.js` and `sortkit.js`.
- Whiteboard: points scale (0 to 4 or custom), number keys to score, optional comment.
- Grade one question across the whole class at a time. Unscored drawings are flagged until done.

**Phase 3: Exports**
- **Merge Sheet format** CSV exactly as in the DIO tab above, built in the browser from the class list. Reuses `SK.csv` (which already guards against spreadsheet formula injection).
- **Export class list** CSV for the Roster tab: `Name, Email, Hour`. Export one class at a time, or **all classes at once** with the hour filled in for each.
- **Merge Sheet format** exports can be pasted one hour after another into the DIO tab. The tab stacks them, and matching is by email, so the hour never affects the join.
- Optional gradebook presets (generic, Google Classroom, custom column order), once the real gradebook is known.
- Per-question breakdown and the existing idea tags stay in the file for reteaching.

**Phase 4: Merge Sheet template** as specified above.

**Phase 5: Evidence and feedback**
- Save each student's drawing as PNG or PDF (per student, or one file per class).
- Optionally release score and comment to students after grading.

## Risks
- **Data loss during a test** is the biggest risk. Phase 1 browser-side saving plus the restart test covers it.
- **Impersonation** (picking someone else's name). Name locking plus the hand-in roster reduces it; fine for classwork, weaker for high-stakes tests.
- **Whiteboard grading time.** Rubric keys and grading one question across the class keep it manageable.
- **Email mismatches** between the class list and school accounts. The Checks tab catches them on the first test.

## Open questions
1. Which gradebook receives the grades (PowerSchool, Schoology, Google Classroom, other)? It sets the Gradebook tab's column order and the export preset.
2. Graded tests or mostly formative quizzes? Graded tests make Phase 1 saving and name locking mandatory.
3. Do the Forms already collect verified school emails or student IDs?
4. Should Part A and Part B be added as points, or weighted (for example 70/30)?
