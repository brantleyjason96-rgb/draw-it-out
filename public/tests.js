// Teacher page for Tests mode: set a test up from a question set, watch students work, score the drawings, release scores.
// The answer key and every student's answers live on the server only while the test runs. Results are saved in THIS browser
// (IndexedDB 'tests'), next to your class list, which is the only place real names are ever joined to scores.
const sp = new URLSearchParams(location.search);
const code = currentCode((sp.get('code') || '').toUpperCase());
const per = periodOf(code), key = store['do_key_' + code] || hostKey(), TM = loadTM(code);
$('#back').href = '/class?code=' + code; $('#togb').href = '/gradebook?code=' + code; $('#cname').textContent = per.name + ' · ' + code;
const main = $('#main');

// ---- helpers ----
// like el() in tcommon.js, but aria-*, data-* and role are set as attributes (el() would only set properties)
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (/^(aria-|data-)|^role$/.test(k)) e.setAttribute(k, v); else e[k] = v; }
  kids.forEach(k => e.append(k)); return e;
};
const num = n => String(Math.round(n * 100) / 100);
const pct = (a, b) => (b > 0 ? Math.round(100 * a / b) + '%' : '–');
const kindOf = q => (q.kind === 'sort' ? 'sort' : q.model ? 'pieces' : 'draw');
const KIND = { sort: 'Sort', pieces: 'Place it', draw: 'Draw' };
const defPts = q => { const k = kindOf(q); return k === 'sort' ? q.sort.cards.length : k === 'pieces' ? q.model.pieces.length : 4; };
const qPayload = q => ({ question: q.question, bg: q.bg, img: q.bg === 'photo' ? q.img : null, kind: q.kind, sort: q.sort, model: q.model, tr: q.tr });
const rosterOf = s => (s.rid && TM.roster.find(e => e.rid === s.rid)) || null;
const disp = s => { const e = rosterOf(s); return e ? (e.first + (e.last ? ' ' + Array.from(e.last)[0] + '.' : '')).trim() || s.name : s.name; };
const full = s => { const e = rosterOf(s); return e ? (e.first + ' ' + e.last).trim() || s.name : s.name; };
const ord = s => { const i = s.rid ? TM.roster.findIndex(e => e.rid === s.rid) : -1; return i < 0 ? 1e6 : i; };
const byName = (a, b) => ord(a) - ord(b) || disp(a).localeCompare(disp(b));
const chip = (txt, cls) => h('span', { className: 'schip' + (cls ? ' ' + cls : ''), textContent: txt });

// ---- state ----
let T = null, stu = [], tab = 'students', gq = 0, closing = false, connected = false, here = 0;
let left0 = null, leftAt = 0, lastSig = '', setupUpd = null;
let waitFinal = null; // set while Close test waits for the server's latest scores
let savedAt = 0, saveState = 'none', forgot = null; // saveState: 'none' | 'saving' | 'ok' | 'fail'; forgot: a test that ended and was then forgotten by the server
const liveIds = new Map(); // who is in the class right now (for the Set up screen)
const TQ = {}, notes = {}, pending = {}; // TQ[i]: what the server sent for question i; notes[id:q]: teacher comments; pending: a comment typed before its score
const draft = { setId: null, picks: [], title: '', minutes: '', show: true }; // the Set up screen, kept while the page re-renders
let past = [];

const ws = connect(onmsg, () => ws.send({ t: 'host', code, key, setup: { teams: TM.teams, roster: pubRoster(TM), cap: TM.cap, mpts: TM.mpts, scores: TM.scores } }), ok => {
  connected = ok; $('#dot').classList.toggle('ok', ok);
  $('#cnt').textContent = ok ? 'Connected' : 'Connecting… the server may be waking up (up to a minute)';
  if (setupUpd) setupUpd();
});

function onmsg(m) {
  if (m.t === 'err') { $('#cnt').textContent = m.m; return; }
  if (m.t === 'state') {
    liveIds.clear(); m.students.forEach(s => s.live && liveIds.set(s.id, 1)); here = liveIds.size; ws.send({ t: 'tstate' }); // the answer says whether the server has a test
    if (!T) render(); return;
  }
  if (m.t === 'join' || m.t === 'live' || m.t === 'gone') {
    const id = m.t === 'join' ? m.s.id : m.id, on = m.t === 'join' ? m.s.live : m.t === 'live' ? m.on : false;
    if (on) liveIds.set(id, 1); else liveIds.delete(id);
    here = liveIds.size; hereNote(); return;
  }
  if (m.t === 'note') return toast(m.m);
  if (m.t === 'tstate') return onTstate(m);
  if (m.t === 'tq') { TQ[m.i] = m; m.items.forEach(it => { if (it.c) notes[it.id + ':' + m.i] = it.c; }); if (T && tab === 'grade' && m.i === gq) renderGrade(); return; }
  if (m.t === 'tscored') {
    notes[m.id + ':' + m.q] = m.c || ''; const q = TQ[m.q], it = q && q.items.find(x => x.id === m.id); if (it) { it.pts = m.p; it.c = m.c || ''; }
    if (T && tab === 'grade' && m.q === gq) paintScores(); return;
  }
}

function onTstate(m) {
  const had = !!T; T = m.test; stu = m.students || [];
  if (T && T.left != null) { left0 = T.left; leftAt = performance.now(); }
  if (T && waitFinal) waitFinal(); // Close test was waiting for this: the server's latest scores
  if (!T) { // the server has no test: it was closed, or the server restarted and forgot it
    if (!closing) { const d = saved(); if (d && d.ended) { forgot = d; store.removeItem(DEF); } } // an ended test is never started again (see restoreTest)
    if (!closing && restoreTest()) return;
    Object.keys(TQ).forEach(k => delete TQ[k]); closing = false; loadPast().then(render); return;
  }
  if (saved() && T.state === 'ended' && !saved().ended) saveDef({ ended: true, released: !!T.released });
  if (!had) { tab = T.state === 'ended' && T.hasDraw ? 'grade' : 'students'; gq = Math.max(0, T.qs.findIndex(q => q.kind === 'draw')); T.qs.forEach((q, i) => q.kind === 'draw' && ws.send({ t: 'tget', q: i })); }
  const sig = T.state + '|' + !!T.released;
  if (had && lastSig.startsWith('open') && T.state === 'ended' && T.hasDraw) { tab = 'grade'; gq = Math.max(0, T.qs.findIndex(q => q.kind === 'draw')); } // the test just ended: drawings are next
  if (had && sig !== lastSig && T.state === 'ended') T.qs.forEach((q, i) => q.kind === 'draw' && ws.send({ t: 'tget', q: i })); // answers are final now
  persist(); if (tab === 'grade' && had && sig === lastSig) updateTabs(); else render();
  lastSig = sig;
}
// ---- a server restart (the free host restarts now and then) must not end a test ----
// The test as it was started is kept in this browser. If the server comes back with no test, it is started again with the time that is left;
// each student's own device sends back its copy of their answers (see teststu.js). Scores you had already given have to be given again.
const DEF = 'do_testdef_' + code;
const saved = () => { try { return JSON.parse(store[DEF] || 'null'); } catch { return null; } };
const saveDef = o => { try { store[DEF] = JSON.stringify({ ...(saved() || {}), ...o }); } catch { try { store.removeItem(DEF); } catch {} } };
function restoreTest() {
  const d = saved(); if (!d || !d.id || !Array.isArray(d.qs)) return false;
  // A test that had already ended is NOT started again: the server would hold an empty test with no students, and saving that would blank the good record.
  // Its scores were saved on this computer when it ended; the Tests page says so (see forgotCard).
  if (d.ended) { forgot = d; store.removeItem(DEF); return false; }
  if (d.minutes && Date.now() > d.at + d.minutes * 60e3 + 3 * 3600e3) { store.removeItem(DEF); return false; } // long over: not worth bringing back
  const left = d.minutes ? Math.max(1000, d.at + d.minutes * 60e3 - Date.now()) : undefined;
  ws.send({ t: 'tstart', id: d.id, title: d.title, qs: d.qs, minutes: d.minutes, showScores: d.showScores, at: d.at, left });
  if (d.ended) ws.send({ t: 'tend' }); if (d.released) ws.send({ t: 'trelease', on: true });
  toast('The server restarted. Your test is back. Students\' answers return from their own devices as they reconnect.'); return true;
}

// ---- saving: one record per test, kept in this browser ----
let saveT = 0;
let drawsCap = null; // { 'studentKey|questionNumber': 'data:image/jpeg;base64,…' }, taken when the test is closed
function record() {
  const sv = saved(), tg = sv && sv.id === T.id && Array.isArray(sv.tags) ? sv.tags : [];
  const qs = T.qs.map((q, i) => ({ kind: q.kind, pts: q.pts, text: q.text, tags: tg[i] || [] }));
  return {
    id: T.id, code, className: per.name, title: T.title, at: T.startedAt, state: T.state, closed: !!T.closedHere, released: !!T.released, hasDraw: !!T.hasDraw, qs,
    students: stu.slice().sort(byName).map(s => ({ rid: s.rid, name: full(s), per: s.pts, c: T.qs.map((q, i) => notes[s.id + ':' + i] || ''), total: s.total, of: s.of, done: s.done, graded: s.graded })), saved: Date.now(), ...(drawsCap ? { draws: drawsCap } : {})
  };
}
// (the Gradebook keeps which scores you have typed into Skyward on the same record, so a save here keeps them)
async function saveRecord() {
  const old = await testGet(T.id), r = record();
  // never replace a record that has students with one that has none (a server that has just restarted knows nobody yet)
  if (!r.students.length && old && old.students && old.students.length) { saveState = 'ok'; paintSave(); return true; }
  if (old && Array.isArray(old.qs)) r.qs.forEach((q, i) => { if (old.qs[i] && Array.isArray(old.qs[i].tags)) q.tags = old.qs[i].tags; }); // the saved record wins: a tag renamed since the test started stays renamed
  if (old && old.entered) r.entered = old.entered;
  if (old && old.partA) r.partA = old.partA;
  if (old && old.closed) r.closed = true;
  if (!r.draws && old && old.draws) r.draws = old.draws;
  const ok = await testPut(r);
  if (ok) { savedAt = Date.now(); saveState = 'ok'; } else saveState = 'fail';
  paintSave(); return ok;
}
// the "Saved on this computer" line at the top of a test
function paintSave() {
  const e = $('#tsave'); if (!e) return;
  const at = new Date(savedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  e.className = 'schip ' + (saveState === 'ok' ? 'good' : saveState === 'fail' ? 'bad' : 'warn');
  e.textContent = saveState === 'ok' ? 'Saved on this computer at ' + at : saveState === 'fail' ? 'Could not save in this browser. Use Back up everything.' : 'Saving…';
}
function persist() { saveState = 'saving'; paintSave(); clearTimeout(saveT); saveT = setTimeout(() => { if (T) saveRecord(); }, 1200); }
const flush = () => { clearTimeout(saveT); return T ? saveRecord() : Promise.resolve(true); }; // resolves true when the record is safely saved
window.addEventListener('pagehide', () => { if (T) flush(); });
async function loadPast() { past = (await testsAll()).filter(r => r.code === code).sort((a, b) => b.at - a.at); }

// ---- render: one of three screens ----
function render() {
  setupUpd = null;
  if (!T) return setup();
  const w = h('div', { className: 'twrap' });
  const ended = T.state === 'ended';
  const done = stu.filter(s => s.done).length;
  const head = h('div', { className: 'thead' }, h('div', {}, h('h2', { textContent: T.title }), h('div', { className: 'trow', style: 'margin-top:6px' },
    chip(ended ? 'Ended' : 'Open', ended ? '' : 'good'), h('span', { id: 'tsave', className: 'schip' }), h('span', { textContent: done + ' of ' + stu.length + ' handed in' }), T.qs.length + ' questions · ' + num(stu.length ? stu[0].of : T.qs.reduce((a, q) => a + q.pts, 0)) + ' points')));
  const act = h('div', { className: 'trow' });
  if (!ended && T.left != null) act.append(h('span', { className: 'tclock', id: 'tclock', title: 'Time left' }));
  if (!ended) act.append(h('button', { className: 'b pri', textContent: 'End test', onclick: endTest }));
  else {
    act.append(h('button', { className: 'b', textContent: 'Close test', onclick: closeTest }));
  }
  head.append(act); w.append(head);
  if (ended && !T.showScores) w.append(h('div', { className: 'tnote', textContent: 'This test was set so students do not see their scores.' }));
  if (!T.showScores) w.append(h('div', { className: 'tnote', textContent: 'This test was set so students do not see their scores.' }));
  else w.append(h('div', { className: 'tnote', textContent: T.hasDraw ? 'Students see their score and how each question went as soon as they hand in. A drawing you have not scored yet shows as "not graded yet", and their page updates when you score it.' : 'Students see their score and how each question went as soon as they hand in.' }));
  const tabs = h('div', { className: 'ttabs', role: 'tablist' });
  [['students', 'Students'], ...(T.hasDraw ? [['grade', 'Grade questions']] : [])].forEach(([id, label]) => tabs.append(h('button', { textContent: label, className: tab === id ? 'on' : '', role: 'tab', 'aria-selected': String(tab === id), onclick: () => { tab = id; if (id === 'grade') ws.send({ t: 'tget', q: gq }); render(); } })));
  if (T.hasDraw) w.append(tabs); // one tab is no tab: the Gradebook is where totals live now
  const body = h('div', { id: 'tbody', className: 'twrap' }); w.append(body);
  main.replaceChildren(w);
  if (tab === 'grade' && T.hasDraw) renderGrade(); else renderStudents(body);
  tickClock(); paintSave();
}
setInterval(tickClock, 1000);
function tickClock() {
  const c = $('#tclock'); if (!c || left0 == null) return;
  const s = Math.max(0, Math.ceil((left0 - (performance.now() - leftAt)) / 1000));
  c.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); c.classList.toggle('up', s === 0);
}
function updateTabs() { $$('.gq button').forEach((b, i) => { const d = scoredOf(i); b.querySelector('small').textContent = d.text; b.classList.toggle('done', d.done); }); }

// ---- 1. set up ----
function setup() {
  const w = h('div', { className: 'twrap' });
  const set = setById(draft.setId) || activeSet(); draft.setId = set.id;
  if (!draft.picks.length || draft.picks.set !== set.id) {
    draft.picks = set.questions.map(q => ({ on: kindOf(q) !== 'draw', pts: defPts(q) })); // drawing questions are not in tests in this version draft.picks.set = set.id;
    if (!draft.title) draft.title = set.name;
  }
  const qs = set.questions;
  const card = h('div', { className: 'tcard' }, h('h2', { textContent: 'Give a test' }),
    h('p', { className: 'tnote', textContent: 'Students join with your class code as usual. Each one works through the questions at their own pace and hands in. Sort and Place it questions score themselves, so there is nothing for you to grade by hand.' }));
  const sel = h('select', { className: 'inp', id: 'tset', onchange: e => { draft.setId = e.target.value; draft.title = ''; draft.picks = []; setup(); } });
  sets.forEach(s => sel.append(h('option', { value: s.id, textContent: s.name + ' (' + s.questions.length + ')', selected: s.id === set.id })));
  const title = h('input', { className: 'inp', id: 'ttitle', value: draft.title, maxLength: 80, oninput: e => (draft.title = e.target.value) });
  const mins = h('input', { className: 'inp', id: 'tmin', type: 'number', min: 1, max: 180, placeholder: 'No limit', value: draft.minutes, oninput: e => (draft.minutes = e.target.value), style: 'max-width:140px' });
  card.append(h('div', { className: 'trow' },
    h('div', { className: 'tfield', style: 'flex:1;min-width:220px' }, h('label', { htmlFor: 'tset', textContent: 'Question set' }), sel),
    h('div', { className: 'tfield', style: 'flex:1;min-width:220px' }, h('label', { htmlFor: 'ttitle', textContent: 'Test name' }), title),
    h('div', { className: 'tfield' }, h('label', { htmlFor: 'tmin', textContent: 'Time limit (minutes)' }), mins)));
  const sum = h('div', { className: 'tnote', id: 'tsum' });
  const list = h('div', { className: 'qpick' });
  const upd = () => {
    const on = qs.filter((q, i) => draft.picks[i].on && kindOf(q) !== 'draw'), pts = on.reduce((a, q) => a + draft.picks[qs.indexOf(q)].pts, 0), dr = on.filter(q => kindOf(q) === 'draw').length;
    sum.textContent = on.length + ' of ' + qs.length + ' questions · ' + num(pts) + ' points' + (dr ? ' · you will score ' + dr + ' drawing' + (dr === 1 ? '' : 's') : ' · scores itself, nothing for you to grade');
    go.disabled = !on.length || !connected;
  };
  setupUpd = () => upd();
  qs.forEach((q, i) => {
    const k = kindOf(q), p = draft.picks[i];
    const cb = h('input', { type: 'checkbox', checked: p.on, disabled: k === 'draw', title: k === 'draw' ? 'Draw questions are not in tests yet' : '', "aria-label": 'Include question ' + (i + 1), onchange: e => { p.on = e.target.checked; row.classList.toggle('off', !p.on); upd(); } });
    const pts = h('input', { className: 'inp pts', type: 'number', min: 0.5, max: 100, step: 0.5, value: p.pts, "aria-label": 'Points for question ' + (i + 1), oninput: e => { const v = +e.target.value; if (v >= .5 && v <= 100) { p.pts = Math.round(v * 2) / 2; upd(); } } });
    const row = h('div', { className: 'qp' + (p.on ? '' : ' off') }, cb, h('div', { className: 'qx', textContent: (i + 1) + '.  ' + (plain(q.question) || '(no words)') }), h('span', { className: 'kchip ' + (k === 'draw' ? 'draw' : 'auto'), textContent: k === 'draw' ? 'Draw · not in tests yet' : KIND[k] + ' · scores itself' }), h('label', { className: 'trow', style: 'gap:6px' }, pts, h('span', { textContent: 'pts', className: 'tnote', style: 'padding:0;background:none' })));
    list.append(row);
  });
  const go = h('button', { className: 'b pri big', textContent: 'Start test', onclick: () => start(set) });
  const show = h('input', { type: 'checkbox', id: 'tshow', checked: draft.show, onchange: e => (draft.show = e.target.checked) });
  card.append(qs.length ? list : h('p', { className: 'empty', textContent: 'This set has no questions yet. Add some on the Question sets page.' }), sum,
    h('label', { className: 'trow', htmlFor: 'tshow', style: 'gap:8px' }, show, 'Students see their score and how each question went when they hand in.'),
    h('div', { className: 'trow sp' }, h('span', { className: 'tnote', id: 'there' }), go));
  if (forgot) w.append(forgotCard());
  w.append(card); upd();
  if (past.length) w.append(pastCard());
  main.replaceChildren(w); hereNote();
}
function hereNote() { const n = $('#there'); if (n) n.textContent = here ? here + (here === 1 ? ' student is' : ' students are') + ' in the class now.' : 'No students have joined yet. They can still join after you start.'; }
function start(set) {
  const qs = set.questions, out = [];
  const tags = []; // each included question's tags (set tags plus its own), for the Dashboard: kept on this computer, never sent to the server
  qs.forEach((q, i) => { if (draft.picks[i].on && kindOf(q) !== 'draw') { out.push({ ...qPayload(q), pts: draft.picks[i].pts }); tags.push(SK.tagsOf(q, set)); } });
  if (!out.length) return;
  const minutes = +draft.minutes > 0 ? Math.min(180, Math.round(+draft.minutes)) : 0;
  const def = { id: Math.random().toString(36).slice(2, 12), title: draft.title.trim() || set.name, qs: out, minutes, showScores: draft.show, at: Date.now() };
  try { store[DEF] = JSON.stringify({ ...def, tags }); } catch { try { store.removeItem(DEF); } catch {} } // (a test with big photos may not fit: it just cannot be restored)
  ws.send({ t: 'tstart', ...def });
}

// ---- 2. the students ----
// ---- the live monitor: shown while a test is open. Progress only: which questions are answered, never whether they are right. ----
const QUIET_MS = 3 * 60e3;
const mins = ms => Math.max(1, Math.round(ms / 60e3)) + ' min';
// working | quiet | offline | done, for one student right now
function statusOf(s, now) {
  if (s.done) return 'done';
  if (!s.live) return 'offline';
  return now - (s.last || T.startedAt || now) > QUIET_MS ? 'quiet' : 'working';
}
function monitorFacts() {
  const now = Date.now(), n = T.qs.length, joined = new Set(stu.map(s => s.rid).filter(Boolean));
  const absent = TM.roster.filter(e => !joined.has(e.rid));
  const rows = stu.map(s => ({ s, st: statusOf(s, now), idle: now - (s.last || T.startedAt || now) }));
  const count = k => rows.filter(r => r.st === k).length;
  const perQ = T.qs.map((q, i) => ({ done: stu.filter(s => s.ans && s.ans[i]).length, on: stu.filter(s => !s.done && s.cur === i).length }));
  const sorted = rows.slice().sort((a, b) => ({ offline: 0, quiet: 1, working: 2, done: 3 }[a.st] - { offline: 0, quiet: 1, working: 2, done: 3 }[b.st]) || a.s.answered - b.s.answered || byName(a.s, b.s));
  const med = (() => { const v = stu.map(s => s.answered).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : 0; })();
  return { now, n, absent, rows: sorted, perQ, med, working: count('working'), quiet: count('quiet'), offline: count('offline'), done: count('done') };
}
function monitor(body) {
  const F = monitorFacts(), n = F.n, total = stu.length + F.absent.length;
  if (!stu.length && !F.absent.length) return body.append(h('p', { className: 'empty', textContent: 'No students have joined this test yet.' }));
  const tile = (cls, big, label, sub) => h('div', { className: 'mtile ' + cls }, h('b', { textContent: big }), h('span', { className: 'ml', textContent: label }), h('small', { textContent: sub || '' }));
  const need = F.quiet + F.offline + F.absent.length;
  body.append(h('div', { className: 'mtiles' },
    tile('good', F.done + ' of ' + total, 'Handed in', F.done === total ? 'everyone is in' : ''),
    tile('', String(F.working), 'Working now', 'median ' + F.med + ' of ' + n + ' answered'),
    tile(need ? 'warn' : '', String(need), 'Need a look', need ? [F.quiet && F.quiet + ' quiet', F.offline && F.offline + ' offline', F.absent.length && F.absent.length + ' not joined'].filter(Boolean).join(' · ') : 'nobody is stuck'),
    tile('', T.left != null ? mins(T.left - (performance.now() - leftAt)) : 'No limit', 'Time left', T.left != null ? 'students may hand in early' : '')));
  // who to walk over to: offline or quiet, longest first
  const watch = F.rows.filter(r => r.st === 'offline' || r.st === 'quiet');
  if (watch.length || F.absent.length) {
    const box = h('div', { className: 'mwatch', role: 'region', 'aria-label': 'Students who need a look' }, h('h3', { textContent: 'Walk over to' }));
    watch.forEach(r => box.append(h('div', { className: 'mw ' + r.st }, h('b', { textContent: disp(r.s) }), h('span', { textContent: r.st === 'offline' ? 'Offline with ' + r.s.answered + ' of ' + n + ' answered. Their answers are saved; they can rejoin.' : 'No activity for ' + mins(r.idle) + ' · ' + r.s.answered + ' of ' + n + ' answered.' }))));
    if (F.absent.length) box.append(h('div', { className: 'mw' }, h('b', { textContent: 'Not joined' }), h('span', { textContent: F.absent.map(e => (e.first + (e.last ? ' ' + Array.from(e.last)[0] + '.' : '')).trim()).join(', ') })));
    body.append(box);
  }
  // each question: how many have answered it, so a question that holds everyone up stands out
  const lo = Math.min(...F.perQ.map(q => q.done)), hi = Math.max(...F.perQ.map(q => q.done)), slow = stu.length >= 3 && hi - lo >= Math.max(2, 0.25 * stu.length) ? F.perQ.findIndex(q => q.done === lo) : -1;
  const strip = h('div', { className: 'qstrip', role: 'group', 'aria-label': 'Answers so far, by question' });
  T.qs.forEach((q, i) => strip.append(h('div', { className: 'qs' + (i === slow ? ' slow' : '') },
    h('b', { textContent: 'Q' + (i + 1) }), h('span', { className: 'kchip ' + (q.kind === 'draw' ? 'draw' : 'auto'), textContent: KIND[kindOf(q)] }),
    h('div', { className: 'tbar' }, h('i', { style: 'width:' + Math.round(100 * F.perQ[i].done / Math.max(1, stu.length)) + '%' })),
    h('small', { textContent: F.perQ[i].done + ' of ' + stu.length + ' answered' + (F.perQ[i].on ? ' · ' + F.perQ[i].on + ' on it now' : '') + (i === slow ? ' · slowest' : '') }))));
  body.append(h('section', {}, h('h3', { className: 'mh', textContent: 'Questions' }), strip));
  // every student: a dot per question
  const tb = h('tbody');
  F.rows.forEach(r => {
    const s = r.s, dots = h('div', { className: 'qdots', role: 'img', 'aria-label': 'Answered ' + s.answered + ' of ' + n + (s.done ? '' : ', now on question ' + (s.cur + 1)) });
    T.qs.forEach((q, i) => dots.append(h('span', { className: 'qd' + (s.ans && s.ans[i] ? ' on' : '') + (!s.done && s.cur === i ? ' cur' : ''), title: 'Question ' + (i + 1) })));
    const chipFor = { done: chip('Handed in', 'good'), working: chip('Working', 'warn'), quiet: chip('Quiet ' + mins(r.idle), 'bad'), offline: chip('Offline', 'bad') }[r.st];
    const act = h('div', { className: 'trow', style: 'gap:6px' });
    if (T.left != null && !s.done) act.append(h('button', { className: 'b sm', textContent: '+5 min', title: 'Give this student 5 more minutes', onclick: () => ws.send({ t: 'textra', id: s.id, min: 5 }) }));
    if (s.done) act.append(h('button', { className: 'b sm', textContent: 'Reopen', title: 'Let this student change their answers again', onclick: () => ws.send({ t: 'treopen', id: s.id }) }));
    tb.append(h('tr', { className: 'mr ' + r.st }, h('td', { className: 'nm', textContent: disp(s) }), h('td', {}, dots), h('td', {}, chipFor), h('td', {}, act)));
  });
  body.append(h('section', {}, h('h3', { className: 'mh', textContent: 'Students' }), h('p', { className: 'tnote', textContent: 'A filled dot is a question they have answered; a ring is the one they are on. This shows progress only. Scores appear when you end the test.' }),
    h('table', { className: 'ttable mon' }, h('thead', {}, h('tr', {}, ...['Student', 'Questions', 'Status', ''].map(t => h('th', { textContent: t })))), tb)));
}
setInterval(() => { if (T && T.state === 'open' && tab === 'students' && $('#tbody')) renderStudentsPane(); }, 15000); // "quiet for N minutes" changes with no message from the server
function renderStudentsPane() { const b = $('#tbody'); if (b) { b.replaceChildren(); renderStudents(b); } }

function renderStudents(body) {
  if (T.state === 'open') return monitor(body);
  const rows = stu.slice().sort(byName), n = T.qs.length;
  if (!rows.length) return body.append(h('p', { className: 'empty', textContent: 'No students have joined this test yet.' }));
  const tb = h('tbody');
  rows.forEach(s => {
    const status = s.done ? chip('Handed in', 'good') : !s.live ? chip('Offline', 'off') : chip('Working', 'warn');
    const act = h('div', { className: 'trow', style: 'gap:6px' });
    if (T.state === 'open' && T.left != null) act.append(h('button', { className: 'b sm', textContent: '+5 min', title: 'Give this student 5 more minutes', onclick: () => ws.send({ t: 'textra', id: s.id, min: 5 }) }));
    if (T.state === 'open' && s.done) act.append(h('button', { className: 'b sm', textContent: 'Reopen', title: 'Let this student change their answers again', onclick: () => ws.send({ t: 'treopen', id: s.id }) }));
    tb.append(h('tr', {}, h('td', { className: 'nm', textContent: disp(s) }),
      h('td', {}, h('div', { className: 'tbar' + (s.done ? ' done' : '') }, h('i', { style: 'width:' + Math.round(100 * s.answered / n) + '%' })), h('small', { className: 'off', textContent: s.answered + ' of ' + n + ' answered' })),
      h('td', {}, status), h('td', { className: 'n', textContent: num(s.total) + ' / ' + num(s.of) + (s.graded ? '' : '*') }), h('td', {}, act)));
  });
  body.append(h('table', { className: 'ttable' }, h('thead', {}, h('tr', {}, ...['Student', 'Progress', 'Status', T.hasDraw ? 'Score so far' : 'Score', ''].map((t, i) => h('th', { className: i === 3 ? 'n' : '', textContent: t })))), tb),
    h('p', { className: 'tnote', textContent: '* a drawing here has not been scored yet, so the total is not final.' }));
}
function endTest() {
  const left = stu.filter(s => !s.done).length;
  const go = () => ws.send({ t: 'tend' });
  if (!left) return go();
  ask(left + (left === 1 ? ' student has' : ' students have') + ' not handed in. Ending the test hands in whatever they have.', { title: 'End the test?', ok: 'End test', cancel: 'Keep going', danger: true }).then(y => y && go());
}
// Each answered drawing is kept as a small picture (the question's background and the student's drawing together) so you can save it later for a conference.
// The server forgets drawings when the test closes; these pictures live in this browser with the scores.
async function captureDraws() {
  const idx = T.qs.map((q, i) => q.kind === 'draw' ? i : -1).filter(i => i >= 0); if (!idx.length) return;
  idx.forEach(i => !TQ[i] && ws.send({ t: 'tget', q: i }));
  for (let k = 0; k < 40 && idx.some(i => !TQ[i]); k++) await new Promise(r => setTimeout(r, 150));
  const out = {};
  for (const i of idx) {
    const q = TQ[i]; if (!q) continue;
    const im = loadImg(q.question.img, () => {}); if (im && !im.complete) await new Promise(r => { im.onload = im.onerror = r; setTimeout(r, 3000); });
    for (const it of q.items) {
      if (!it.answered || !it.objs || !it.objs.length) continue;
      const s = stu.find(x => x.id === it.id), key = (it.rid || (s && s.rid)) || 'n:' + full(s || it).toLowerCase();
      const w = 720, cv = h('canvas', { width: w, height: Math.max(240, Math.min(1000, Math.round(w * (it.bh || 500) / (it.bw || 800)))) });
      try { paintBoard(cv, it.objs, q.question.bg, im, it.bw || 800, it.bh || 500, null); out[key + '|' + (i + 1)] = cv.toDataURL('image/jpeg', 0.72); } catch {}
    }
  }
  if (Object.keys(out).length) drawsCap = out;
}
// Ask the server for its latest state and wait for the answer (up to 4 seconds). False when it did not answer.
const finalState = () => new Promise(ok => {
  if (!connected) return ok(false);
  const t = setTimeout(() => { waitFinal = null; ok(false); }, 4000);
  waitFinal = () => { clearTimeout(t); waitFinal = null; ok(true); };
  ws.send({ t: 'tstate' });
});
async function closeTest() {
  const un = stu.filter(s => !s.done).length;
  if (!await ask((un ? un + ' student' + (un === 1 ? ' has' : 's have') + ' not handed in. Their answers so far are counted. ' : '') + 'Every score is saved on this computer, a CSV copy goes to your Downloads, and students go back to the class.', { title: 'Close this test?', ok: 'Close test', cancel: 'Not yet' })) return;
  // 1. the server's latest scores, so the saved copy is final
  if (!await finalState() && !await ask('The server did not answer, so the last scores cannot be checked. The copy saved on this computer' + (savedAt ? ' at ' + new Date(savedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : '') + ' is what the Gradebook will use.', { title: 'Close without the latest scores?', ok: 'Close anyway', cancel: 'Wait', danger: true })) return;
  if (T.hasDraw) await captureDraws(); // only a test that was started with drawings before they were taken out
  // 2. saved in this browser, and confirmed. If it cannot be saved the test stays open: the server still has the scores.
  T.closedHere = true;
  if (!await flush()) { T.closedHere = false; return tell('The scores could not be saved in this browser, so the test was not closed. Use Back up everything, free some space, and try again.', { title: 'Not closed' }); }
  closing = true; store.removeItem(DEF);
  downloadResults(record()); toast('Closed. Scores are saved on this computer and a CSV copy is in your Downloads. Open the Gradebook for Part A and Skyward.', { label: 'Gradebook', f: () => { location.href = '/gradebook?code=' + code; }, ms: 14000 });
  ws.send({ t: 'tclose' });
}

// ---- 3. grading ----
const scoredOf = i => {
  const q = TQ[i], Q = T.qs[i]; if (!q) return { text: Q.kind === 'draw' ? '…' : 'auto', done: Q.kind !== 'draw' };
  if (Q.kind !== 'draw') return { text: 'auto', done: true };
  const need = q.items.filter(x => x.answered), sc = need.filter(x => x.pts !== null && x.pts !== undefined).length;
  return { text: sc + ' of ' + need.length, done: sc === need.length };
};
function renderGrade() {
  const body = $('#tbody'); if (!body) return render();
  body.replaceChildren();
  if (gq >= T.qs.length) gq = 0;
  const bar = h('div', { className: 'gq', role: 'group', 'aria-label': 'Questions' });
  T.qs.forEach((Q, i) => { const d = scoredOf(i); bar.append(h('button', { className: (i === gq ? 'on ' : '') + (d.done ? 'done' : ''), type: 'button', onclick: () => { gq = i; if (!TQ[i]) ws.send({ t: 'tget', q: i }); renderGrade(); } }, h('span', { textContent: 'Q' + (i + 1) + ' · ' + KIND[Q.kind] }), h('small', { textContent: d.text }))); });
  body.append(bar);
  const Q = T.qs[gq], q = TQ[gq];
  if (!q) { ws.send({ t: 'tget', q: gq }); return body.append(h('p', { className: 'empty', textContent: 'Loading…' })); }
  body.append(h('div', { className: 'gqx' }));
  body.lastChild.textContent = plain(q.question.question) || '(no words)';
  if (Q.kind !== 'draw') return renderAuto(body, q, Q);
  body.append(h('div', { className: 'trow sp' }, h('div', { className: 'tnote', textContent: 'Out of ' + num(Q.pts) + ' points. Drawings with no score yet come first. Your comment is private: students never see it.' }), h('button', { className: 'b sm', type: 'button', textContent: 'Refresh drawings', onclick: () => ws.send({ t: 'tget', q: gq }) })));
  const im = loadImg(q.question.img, () => body.querySelectorAll('canvas').forEach(c => c._paint && c._paint()));
  const items = q.items.filter(x => x.answered).sort((a, b) => ((a.pts == null) === (b.pts == null) ? byName(a, b) : a.pts == null ? -1 : 1));
  const none = q.items.filter(x => !x.answered && x.done).length;
  const grid = h('div', { className: 'gcards', id: 'gcards' });
  items.forEach(it => grid.append(drawCard(it, q, Q, im)));
  body.append(items.length ? grid : h('p', { className: 'empty', textContent: 'Nobody has drawn anything for this question yet.' }));
  if (none > 0) body.append(h('p', { className: 'tnote', textContent: none + (none === 1 ? ' student has' : ' students have') + ' no answer to this question. They get 0 for it.' }));
  paintScores();
}
function drawCard(it, q, Q, im) {
  const c = h('div', { className: 'gc', "data-id": it.id });
  c.append(h('div', { className: 'gh' }, h('span', { textContent: disp(it) }), it.done ? '' : chip('Not handed in', 'warn')));
  if (it.objs && it.objs.length) {
    const cv = h('canvas', { width: 640, height: Math.max(200, Math.min(900, Math.round(640 * (it.bh || 500) / (it.bw || 800)))), "aria-label": 'Drawing by ' + disp(it) });
    cv._paint = () => paintBoard(cv, it.objs, q.question.bg, im, it.bw, it.bh, null); cv._paint(); c.append(cv);
  } else c.append(h('div', { className: 'blank', textContent: 'No drawing' }));
  const s = h('div', { className: 'gs' }), btns = h('div', { className: 'pbtns', role: 'group', 'aria-label': 'Points for ' + disp(it) });
  const note = h('input', { className: 'inp', placeholder: 'Comment (only you see it)', maxLength: 300, value: notes[it.id + ':' + gq] || '', "aria-label": 'Comment for ' + disp(it) });
  const send = p => { notes[it.id + ':' + gq] = note.value; ws.send({ t: 'tscore', id: it.id, q: gq, p, c: note.value }); it.pts = p; it.c = note.value; paintScores(); };
  note.onchange = () => { if (it.pts != null) send(it.pts); else pending[it.id + ':' + gq] = note.value; };
  if (Q.pts <= 10) {
    const vals = []; for (let v = 0; v <= Math.floor(Q.pts); v++) vals.push(v); if (Q.pts % 1) vals.push(Q.pts);
    vals.forEach(v => btns.append(h('button', { type: 'button', textContent: num(v), "data-v": v, 'aria-pressed': 'false', onclick: () => send(it.pts === v ? null : v) })));
  } else {
    const inp = h('input', { className: 'inp', type: 'number', min: 0, max: Q.pts, step: 0.5, placeholder: '0 – ' + num(Q.pts), style: 'max-width:120px', "aria-label": 'Points for ' + disp(it) });
    inp.onchange = () => { const v = Math.round(+inp.value * 2) / 2; if (inp.value !== '' && v >= 0 && v <= Q.pts) send(v); };
    inp.value = it.pts == null ? '' : it.pts; btns.append(inp);
  }
  s.append(btns, note); c.append(s); return c;
}
function paintScores() {
  const q = TQ[gq]; if (!q) return;
  $$('#gcards .gc').forEach(c => {
    const it = q.items.find(x => x.id === c.dataset.id); if (!it) return; const has = it.pts != null;
    c.classList.toggle('todo', !has); c.classList.toggle('ok', has);
    c.querySelectorAll('.pbtns button').forEach(b => { const on = has && +b.dataset.v === it.pts; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  });
  updateTabs();
}
function renderAuto(body, q, Q) {
  const rows = q.items.slice().sort(byName), tot = rows.length;
  const answered = rows.filter(x => x.answered);
  const avg = answered.length ? answered.reduce((a, x) => a + (x.pts || 0), 0) / answered.length : 0;
  body.append(h('p', { className: 'tnote', textContent: KIND[Q.kind] + ' questions score themselves: partial credit for each ' + (Q.kind === 'sort' ? 'card' : 'piece') + ' in the right place. Worth ' + num(Q.pts) + ' points. Class average (students who answered): ' + num(avg) + ' of ' + num(Q.pts) + ' (' + pct(avg, Q.pts) + ').' }));
  const tb = h('tbody');
  rows.forEach(x => tb.append(h('tr', {}, h('td', { className: 'nm', textContent: disp(x) }), h('td', { className: 'n' + (x.answered ? '' : ' miss'), textContent: x.answered ? x.right + ' of ' + x.total : 'No answer' }), h('td', { className: 'n', textContent: num(x.pts || 0) + ' / ' + num(Q.pts) }))));
  body.append(tot ? h('table', { className: 'ttable' }, h('thead', {}, h('tr', {}, h('th', { textContent: 'Student' }), h('th', { className: 'n', textContent: 'Right' }), h('th', { className: 'n', textContent: 'Points' }))), tb) : h('p', { className: 'empty', textContent: 'No students yet.' }));
}

// ---- 4. results ----
function resultsTable(rows, qs) { // rows: [{ name, per, total, of, done, graded }]
  const head = h('tr', {}, h('th', { textContent: 'Student' }), ...qs.map((q, i) => h('th', { className: 'n', textContent: 'Q' + (i + 1) + ' (' + num(q.pts) + ')', title: KIND[q.kind] })), h('th', { className: 'n', textContent: 'Total' }), h('th', { className: 'n', textContent: '%' }), h('th', { textContent: '' }));
  const tb = h('tbody');
  rows.forEach(r => tb.append(h('tr', {}, h('td', { className: 'nm', textContent: r.name }),
    ...r.per.map(p => h('td', { className: 'n' + (p == null ? ' miss' : ''), textContent: p == null ? '?' : num(p) })),
    h('td', { className: 'n nm', textContent: num(r.total) + ' / ' + num(r.of) }), h('td', { className: 'n', textContent: pct(r.total, r.of) }),
    h('td', {}, r.graded ? (r.done ? '' : chip('Not handed in', 'off')) : chip('Needs scoring', 'warn')))));
  return h('table', { className: 'ttable' }, h('thead', {}, head), tb);
}
function renderResults(body) {
  const r = record();
  if (!r.students.length) return body.append(h('p', { className: 'empty', textContent: 'No students yet.' }));
  const ok = r.students.filter(s => s.graded), avg = ok.length ? ok.reduce((a, s) => a + s.total, 0) / ok.length : 0;
  body.append(h('p', { className: 'tnote', textContent: 'Part B totals, ready to type into Skyward. ' + ok.length + ' of ' + r.students.length + ' are fully scored' + (ok.length ? '. Average ' + num(avg) + ' of ' + num(ok[0].of) + ' (' + pct(avg, ok[0].of) + ').' : '.') }),
    h('div', { className: 'tfoot' }, h('button', { className: 'b', type: 'button', textContent: 'Download results (CSV)', onclick: () => downloadResults(r) })),
    resultsTable(r.students, r.qs), h('p', { className: 'tnote', textContent: 'Saved in this browser as you work. Closing the test also saves a CSV copy to your Downloads, and Back up everything (with class lists) includes these results. Nothing here goes to the server.' }));
}

// ---- a results file: opens in Excel or Google Sheets, and is the copy that lives outside this browser ----
function testCsv(r) {
  const pos = r.students.reduce((a, s) => Math.max(a, s.of), 0) || r.qs.reduce((a, q) => a + q.pts, 0);
  const out = [['Draw It Out: test results'], ['Test', r.title], ['Class', r.className + ' (' + r.code + ')'], ['Date', new Date(r.at).toISOString().slice(0, 10)], ['Points possible', num(pos)], [],
    ['Student', ...r.qs.map((q, i) => 'Q' + (i + 1) + ' (' + num(q.pts) + ') ' + KIND[q.kind]), 'Total', 'Possible', 'Percent', 'Status']];
  r.students.forEach(s => out.push([s.name, ...s.per.map(p => (p == null ? '' : num(p))), num(s.total), num(s.of), s.of ? Math.round(100 * s.total / s.of) + '%' : '', !s.graded ? 'Needs scoring' : s.done ? 'Scored' : 'Not handed in']));
  const cm = []; r.students.forEach(s => s.c.forEach((c, i) => c && cm.push([s.name, 'Q' + (i + 1), c])));
  if (cm.length) out.push([], ['Your comments (students never see these)'], ['Student', 'Question', 'Comment'], ...cm);
  return SK.csv(out);
}
function downloadResults(r) {
  const slug = r.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'test';
  h('a', { href: URL.createObjectURL(new Blob([testCsv(r)], { type: 'text/csv' })), download: 'draw-it-out-' + slug + '-' + r.code + '-' + new Date(r.at).toISOString().slice(0, 10) + '.csv' }).click();
}

// the server restarted after a test ended: say what is safe, instead of starting an empty test again
function forgotCard() {
  const r = past.find(x => x.id === forgot.id), c = h('div', { className: 'tcard' }, h('h2', { textContent: '"' + forgot.title + '" is saved on this computer' }));
  if (!r) c.append(h('p', { className: 'tnote bad', textContent: 'The server restarted after this test ended, and no saved scores were found in this browser. If you have a CSV from the test or a backup file, that is the copy to use.' }));
  else c.append(h('p', { className: 'tnote', textContent: 'The server restarted after this test ended, so it no longer has it. Your scores were saved here at ' + new Date(r.saved).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + ' (' + r.students.filter(s => s.done).length + ' of ' + r.students.length + ' students had handed in). Nothing is lost: Part A and Skyward are on the Gradebook.' }));
  c.append(h('div', { className: 'trow' }, h('a', { className: 'b pri', href: '/gradebook?code=' + code, textContent: 'Open the Gradebook', style: 'text-decoration:none' }),
    ...(r ? [h('button', { className: 'b', type: 'button', textContent: 'Download results (CSV)', onclick: () => downloadResults(r) })] : []),
    h('button', { className: 'b', type: 'button', textContent: 'Dismiss', onclick: () => { forgot = null; setup(); } })));
  return c;
}

// ---- past tests (saved in this browser) ----
function pastCard() {
  const c = h('div', { className: 'tcard' }, h('h2', { textContent: 'Past tests' }));
  past.forEach(r => {
    const ok = r.students.filter(s => s.graded), avg = ok.length ? ok.reduce((a, s) => a + s.total, 0) / ok.length : null, d = new Date(r.at);
    c.append(h('div', { className: 'trow sp', style: 'border-top:1px solid var(--line);padding-top:10px' },
      h('div', {}, h('b', { textContent: r.title }), h('div', { className: 'tnote', style: 'padding:0;background:none', textContent: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + ' · ' + r.students.length + (r.students.length === 1 ? ' student' : ' students') + (avg == null ? '' : ' · average ' + pct(avg, ok[0].of)) })),
      h('div', { className: 'trow', style: 'gap:6px' }, h('a', { className: 'b sm', href: '/gradebook?code=' + code, textContent: 'Gradebook', style: 'text-decoration:none' }), h('button', { className: 'b sm', textContent: 'View', onclick: () => viewPast(r) }))));
  });
  return c;
}
function viewPast(r) {
  const w = h('div', { className: 'twrap' }, h('div', { className: 'thead' }, h('div', {}, h('h2', { textContent: r.title }), h('div', { className: 'tnote', style: 'padding:0;background:none', textContent: new Date(r.at).toLocaleString() })),
    h('div', { className: 'trow' }, h('button', { className: 'b', textContent: 'Download results (CSV)', onclick: () => downloadResults(r) }), h('button', { className: 'b', textContent: 'Back', onclick: render }))), h('div', { className: 'tnote', textContent: 'Saved in this browser.' }), resultsTable(r.students, r.qs));
  main.replaceChildren(w);
}

loadSets().then(loadPast).then(() => { if (!T) render(); });
