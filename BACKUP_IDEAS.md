# Better backups: brainstorm

Status: brainstorm, nothing built yet. Written 2026-11-30.

## Where things stand today

- **Everything a teacher owns lives in one browser.** Question sets, folders and tags are in IndexedDB (`doi`, store `k`). Lesson history is in the `lessons` store. Class periods, team lists with student names, and scores are in localStorage (`public/tcommon.js`).
- **The server keeps nothing.** Live rooms are in memory only. There is no disk in `render.yaml` and no database. This is on purpose: "no database, no accounts, no student names on the server" (`READINESS_PLAN.md`).
- **The only backup is a manual download.** **Back up now** saves `draw-it-out-backup-YYYY-MM-DD.json`. Its two options are *Questions only* and *Include class lists*. **Restore** merges the file in and never deletes anything. A banner nags after 14 days or 5 lessons (`teacher.html`).
- **`navigator.storage.persist()` is never called**, so the browser may clear the data when the device runs low on space.

**What can lose data today:**

- Clearing browser data or a Chromebook powerwash.
- A new or swapped device, or a different browser profile.
- Storage eviction.
- A teacher deleting a set by mistake.
- Backup files that sit in Downloads and are never moved anywhere safe.

## Ideas, from cheapest to biggest

### 1. Quick wins (keep the current privacy design)

| Idea | What it protects against | Effort |
| --- | --- | --- |
| Call `navigator.storage.persist()` on the Today page, and show "Storage: protected / may be cleared" next to the backup row | Browser eviction | Small |
| **Rolling snapshots inside the browser.** Keep the last 5 to 10 copies of sets, folders and tags in IndexedDB, taken before anything destructive (delete set, restore, tag merge or delete) and once a day. Add a "Bring back an earlier version" list. | Mistakes such as a deleted set or a bad merge. Does **not** help if the device is lost. | Small to medium |
| **Nudge at the right moment.** After **Clear class** or the last question of a lesson, offer a one-click "Back up questions now". Count changes since the last backup, not just days. | Forgetting | Small |
| **Check a backup right after making it.** Re-read the file and show "12 sets, 184 questions, 5 classes saved". Add a file version and checksum. | Silent bad files | Small |
| **Restore preview.** Show what the file holds and what is new before merging. Offer an optional "replace everything" for a brand-new device. | Confusion on a new device | Small |

### 2. Automatic backup to a folder the teacher picks

- Use the File System Access API (`showDirectoryPicker`). The teacher picks a folder once, ideally their **Google Drive** folder in the Chromebook Files app. The app then writes a dated backup there after each lesson or once a day, and keeps the last N.
- **Pros:** fully automatic, and the data lands in the teacher's own Drive. The server still never sees it.
- **Cons:**
  - Chrome and Edge only (fine for Chromebooks; not Safari or Firefox).
  - The browser asks for permission again in each new session, which is one click.
- **Test first:** whether a ChromeOS Drive folder can be picked and written to from the browser.

### 3. Encrypted cloud backup on our server

- The browser encrypts the backup with a passphrase the teacher chooses (WebCrypto: PBKDF2 to derive the key, AES-GCM to encrypt). The server stores only an unreadable blob under a random backup ID.
- To restore on any device, the teacher enters the backup code and passphrase.
- **Pros:** works on any device and any browser, with no Google sign-in. The server cannot read student names.
- **Cons:**
  - A forgotten passphrase means the data is gone.
  - It needs real storage: a Render disk (paid, one instance) or object storage such as S3 or Cloudflare R2.
  - It needs a size limit and rate limits.
  - It changes the "nothing on the server" story, so the privacy text and any district review need updating.

### 4. Questions-only cloud library (no names at all)

- Store **question sets only**, unencrypted, under a library key. Question sets hold no student data.
- This could share storage with idea 3. Sets would follow a teacher to any device, and class lists would stay in the browser or a folder backup.

### 5. Device-to-device move

- On a new device, show a short code or QR. The old device sends its backup through the server, kept in memory only, gone after 10 minutes and used once.
- This solves "new Chromebook" without storing anything, but both devices must be on at once.

### 6. Google Drive API sync (bigger)

- Use OAuth and the Drive `appDataFolder` in the teacher's own school account.
- It is seamless once set up. It needs a Google Cloud project, a consent screen and probably district approval. It is also the first outside service the app would call.

## Suggested order

1. **Now:** `persist()`, the end-of-lesson nudge and the post-backup check. These are small and change no privacy rules.
2. **Next:** rolling in-browser snapshots (undo for mistakes) and the automatic folder backup to Google Drive on Chromebooks (device loss).
3. **Later, after a privacy decision:** the encrypted cloud backup (idea 3) or the questions-only library (idea 4).

## Open questions

- Do teachers use one school Chromebook, or switch between devices? This decides whether idea 2 is enough.
- What does the district allow for student names in teacher-owned Google Drive? In a third-party server, even encrypted?
- Is one teacher using this, or a department? Sharing pushes toward idea 4.
- How much history matters? Is losing lesson history acceptable as long as question sets are safe?
