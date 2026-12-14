# Grading plan (this version): close the test, finish later from the Gradebook

Status: **steps 1 to 3 built** (saved-on-this-computer status and a safer Close test; the Gradebook to-do card; drawings and the Results tab hidden). Remaining: final read-through and any changes from using it. Mock-ups: `mockups/grading-b-gradebook-first.html` (clickable) and the canvas "Test and grading workflow" (also shows the option that was not chosen, concept A). Builds on `ASSESSMENT_PLAN.md`.

## Decisions
- Grading and finishing happen **on the same school computer** that ran the test.
- Hosting stays on the **free plan** (sleeps after about 15 minutes idle; a restart empties every room).
- **No drawing questions in this version.** Tests use Sort and Place It only, so every score is calculated automatically. Nothing is graded by hand.
- The button keeps its name: **Close test**.
- **The Gradebook opens on the newest test's to-do card** for the selected hour, with the table below it.
- **Every Close test downloads a CSV** of the scores to Downloads (not optional), as a copy outside the browser.
- Layout is **concept B, Gradebook first**: Close test is the last thing done in class; everything after it is on the Gradebook, using the standard Gradebook table with **Entered** tick boxes. No one-student-at-a-time Skyward mode.

## The problem that is left
With no drawings, "grading later" means: add Part A, then type totals into Skyward. The risk is the **free server forgetting the test before the teacher's browser has the final scores.**

What the code does today (`public/tests.js`, `testmode.js`, `server.js`):
- Scores are calculated on the server. The teacher's browser saves a record (to IndexedDB) each time the server sends an update, but **only while the Tests page is open and connected**.
- If the laptop is closed, or the page is closed, before the test ends, the saved record is stale: students who handed in later (or whose time ran out on the server) show as not handed in, and the server forgets the room after 6 hours or any restart. Free hosting also sleeps and restarts.
- Close test is optional, so nothing tells the teacher the final scores are safe.

## What to build

### 1. Make "saved on this computer" true, and say so
- **End and Close test pull the final scores** from the server and save them before anything else happens. Close is not allowed to finish until the save is confirmed (it already waits for `flush`; extend it to wait for a final state update).
- Show a clear status on the Tests page: **"Saved on this computer"** (with the time), or a warning "Waiting for the last scores. Keep this page open."
- If the Tests page reconnects later and the server still has an ended test, **catch up automatically** and save.
- If the server has forgotten the test, say plainly what was saved (the last state seen) and how many students it covers, instead of leaving the Gradebook to show "Not handed in" without explanation.
- Free-plan help: keep the README's uptime-monitor advice (ping `/healthz` every 5 minutes during the school day) so the server does not sleep mid-test.

### 2. Close test (one step, then you are free)
- The dialog says what happens: every score is saved on this computer, a CSV goes to Downloads, students go back to the class. Warns how many have not handed in (their answers so far count).
- After closing, show how the class did: the average, and each question's class average with the weakest flagged (useful for reteaching, already available from the data).
- The line "After this you can close the laptop. Part A and Skyward are on your Gradebook" points to the next place.

### 3. Gradebook gets a to-do list per test
- A card at the top of each hour: test closed and saved, **Add Part A** (optional), **Enter totals in Skyward** with "n of N entered", **Copy scores** and **Download CSV** buttons.
- **Part A is optional.** If none is added, the total is Part B only. The to-do text says so. Totals stay blank until a needed part is in (existing rule: a missing part is never a zero).
- The table, Entered tick boxes, the class average line, Copy scores and CSV already exist and stay as they are.
- Part A import stays as built (match by email, review the ones to check).

### 4. Take drawings out of this version (hide, do not delete)
- Tests setup lists only Sort and Place It questions. A Draw question in a set shows "Draw questions are not in tests yet" and cannot be picked.
- Hide the Grade questions tab, the scoring buttons and comments, the drawing capture at close, and the Drawings PDF/PNG buttons in the Gradebook. Leave the code in place, switched off, so it can return later.
- Remove the **Results** tab from the Tests page (the Gradebook is the one place for totals); keep Past tests linking to the Gradebook.
- Old tests that contain drawings still open in the Gradebook.

### 5. Tests and checks
- Server tests: an ended test is still readable by the teacher page; a reconnecting teacher page receives the final state.
- Browser check (Playwright): three fake students finish, End, close the teacher page before Close, reopen, confirm the saved record has everyone; then restart the server and confirm the Gradebook still shows the scores.
- Close test refuses to finish until the save is confirmed (simulate a failed save).
- Update the README Tests section and mark status in `ASSESSMENT_PLAN.md`.

## Not in this version
Drawing questions and grading them, grading on another computer or at home, a Skyward one-at-a-time mode, students seeing scores later (they already see their score at hand-in, since every question scores itself).

## Risks
- **Closing the laptop before the final scores arrive.** The status line and the Close test check are the safeguard; the browser test above covers it.
- **Free hosting wakes slowly** (up to a minute). The Tests page already says so while connecting.
- **One browser holds everything.** Back up everything after each test; the existing reminder stays.

## Open questions
None. Ready to build.
