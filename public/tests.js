// Teacher page for Tests mode: set a test up from a question set, watch students work, release scores. Several tests can run at once in one class
// (each for its own named students), see TESTING_V2_PLAN.md.
// The answer key and every student's answers live on the server only while a test runs. Results are saved in THIS browser
// (IndexedDB 'tests'), next to your class list, which is the only place real names are ever joined to scores.
//
// How the saved copy stays right (the Gradebook reads it):
//  - every update from the server is saved at once, and the server also sends a full update every few seconds, so a slow or lost message is caught up;
//  - a saved copy only moves forward: an older update never replaces a newer one, and a student who handed in stays handed in (see mergeRecord);
//  - Close test waits for the server to confirm, or saves and lets you finish later.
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
const r2 = v => Math.round(v * 100) / 100;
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
const clock = ms => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const skey = s => s.rid || 'n:' + String(s.name).toLowerCase();

// ---- state ----
// One entry per test this page knows about (X, by test id). cur is the test on screen: an id, 'new' (the Set up screen) or null (not heard from the server yet).
const X = new Map();
const newX = id => ({ id, T: null, stu: [], tab: 'students', gq: 0, TQ: {}, notes: {}, pending: {}, left0: null, leftAt: 0, lastSig: '', savedAt: 0, saveState: 'none', saveT: 0, drawsCap: null, snap: 0, reopened: new Set(), closing: false, closedHere: false, later: false });
const wantNew = !!(sp.get('set') || sp.get('rerun'));
let cur = wantNew ? 'new' : null, starting = false, connected = false, setupUpd = null, setsReady = false;
const cx = () => X.get(cur) || null;
const studs = new Map(); // everyone in the class right now: id -> { id, rid, name, live }
let waitingList = []; // students in no test while tests run (the server tells us)
const forgots = []; // tests that ended and were then forgotten by the server (it restarted)
let past = [], safe = { persist: false, folder: 'none', fname: '' };
const draft = { setId: sp.get('set') || null, picks: [], title: '', minutes: '', show: true, who: null, rids: new Set() }; // the Set up screen, kept while the page re-renders
const nonces = new Map(); let nonce = 0; // answers we are waiting for (Close test)

const ws = connect(onmsg, () => ws.send({ t: 'host', code, key, setup: { teams: TM.teams, roster: pubRoster(TM), cap: TM.cap, mpts: TM.mpts, scores: TM.scores } }), ok => {
  connected = ok; $('#dot').classList.toggle('ok', ok);
  $('#cnt').textContent = ok ? 'Connected' : 'Connecting… the server may be waking up (up to a minute)';
  if (setupUpd) setupUpd(); if (cur && cur !== 'new') paintStrip();
});
// ask for the latest from the server whenever this page might have missed something
const pull = () => { if (connected) ws.send({ t: 'tstate' }); };
document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(); });
addEventListener('online', pull); addEventListener('focus', pull);

function onmsg(m) {
  if (m.t === 'err') { $('#cnt').textContent = m.m; return; }
  if (m.t === 'state') {
    studs.clear(); m.students.forEach(s => studs.set(s.id, { id: s.id, rid: s.rid || null, name: s.name, live: !!s.live }));
    pull(); if (cur === 'new') hereNote(); else if (cur === null) render(); return;
  }
  if (m.t === 'join' || m.t === 'live' || m.t === 'gone') {
    if (m.t === 'join') studs.set(m.s.id, { id: m.s.id, rid: m.s.rid || null, name: m.s.name, live: !!m.s.live });
    else if (m.t === 'gone') studs.delete(m.id); else { const s = studs.get(m.id); if (s) s.live = !!m.on; }
    if (cur === 'new') { hereNote(); if (setupUpd) setupUpd(); } return;
  }
  if (m.t === 'note') return toast(m.m);
  if (m.t === 'tstate') return onTstate(m);
  if (m.t === 'tq') { const x = X.get(m.tid); if (!x) return; x.TQ[m.i] = m; m.items.forEach(it => { if (it.c) x.notes[it.id + ':' + m.i] = it.c; }); if (x === cx() && x.tab === 'grade' && m.i === x.gq) renderGrade(); return; }
  if (m.t === 'tscored') {
    const x = X.get(m.tid); if (!x) return;
    x.notes[m.id + ':' + m.q] = m.c || ''; const q = x.TQ[m.q], it = q && q.items.find(y => y.id === m.id); if (it) { it.pts = m.p; it.c = m.c || ''; }
    if (x === cx() && x.tab === 'grade' && m.q === x.gq) paintScores(); return;
  }
}

function onTstate(m) {
  if (!m.test) { // no test named: either one was closed, or the server has none at all (it restarted and forgot them)
    if (m.closed) {
      dropDef(m.closed); const x = X.get(m.closed); X.delete(m.closed);
      if (x && x.closing) { /* our own Close: the screen is moved on by closeTest */ }
      if (cur === m.closed) cur = X.size ? [...X.keys()][0] : 'new';
      loadPast().then(render); return;
    }
    const lost = [...X.values()].filter(x => x.T && !x.closing);
    lost.forEach(x => { const d = saved(x.id); if (d && d.ended) forgots.push(d); X.delete(x.id); });
    if (restoreTests()) return; // started again: the server answers with the tests
    [...X.keys()].forEach(id => !(X.get(id).closing) && X.delete(id));
    if (!cur || cur !== 'new') cur = X.size ? [...X.keys()][0] : 'new';
    loadPast().then(() => { render(); resolveNonce(m); }); return;
  }
  const id = m.test.id; let x = X.get(id), isNew = false;
  if (!x) { x = newX(id); X.set(id, x); isNew = true; }
  if (m.snap && m.snap < x.snap) { resolveNonce(m); return; } // an older update that arrived late: ignore it
  const had = !!x.T, prevState = x.T && x.T.state;
  x.snap = m.snap || Date.now(); x.T = m.test; x.stu = m.students || []; waitingList = m.waiting || [];
  x.stu.forEach(s => { if (s.done) x.reopened.delete(skey(s)); });
  if (x.T.left != null) { x.left0 = x.T.left; x.leftAt = performance.now(); }
  const d = saved(id); if (d && x.T.state === 'ended' && !d.ended) saveDef(id, { ended: true, released: !!x.T.released });
  if (isNew) {
    x.gq = Math.max(0, x.T.qs.findIndex(q => q.kind === 'draw'));
    x.tab = x.T.state === 'ended' && x.T.hasDraw ? 'grade' : 'students';
    x.T.qs.forEach((q, i) => q.kind === 'draw' && ws.send({ t: 'tget', tid: id, q: i }));
    if (starting || cur === null) { cur = id; starting = false; }
  }
  const sig = x.T.state + '|' + !!x.T.released;
  if (had && prevState === 'open' && x.T.state === 'ended' && x.T.hasDraw) { x.tab = 'grade'; x.gq = Math.max(0, x.T.qs.findIndex(q => q.kind === 'draw')); }
  if (had && sig !== x.lastSig && x.T.state === 'ended') x.T.qs.forEach((q, i) => q.kind === 'draw' && ws.send({ t: 'tget', tid: id, q: i })); // answers are final now
  persist(x); resolveNonce(m);
  const same = sig === x.lastSig; x.lastSig = sig;
  if (x !== cx()) { paintStrip(); return; }
  if (x.tab === 'grade' && had && same) { updateTabs(); paintStrip(); } else render();
}
function resolveNonce(m) { if (m && m.n && nonces.has(m.n)) { const f = nonces.get(m.n); if (!m.test || f.id === m.test.id) { nonces.delete(m.n); f.ok(m); } } }

// ---- a server restart (the free host restarts now and then) must not end a test ----
// Each test as it was started is kept in this browser. If the server comes back with no tests, they are started again with the time that is left;
// each student's own device sends back its copy of their answers and hand-in (see teststu.js).
const DEF = 'do_testdef_' + code;
const defs = () => { try { const o = JSON.parse(store[DEF] || 'null'); return o && o.id && Array.isArray(o.qs) ? { [o.id]: o } : o && typeof o === 'object' ? o : {}; } catch { return {}; } }; // (one test per class was the old shape)
const putDefs = o => { try { if (Object.keys(o).length) store[DEF] = JSON.stringify(o); else store.removeItem(DEF); } catch { try { store.removeItem(DEF); } catch {} } };
const saved = id => defs()[id] || null;
const saveDef = (id, o) => { const all = defs(); all[id] = { ...(all[id] || {}), ...o }; putDefs(all); };
const dropDef = id => { const all = defs(); delete all[id]; putDefs(all); };
function restoreTests() {
  const all = defs(); let n = 0;
  Object.values(all).forEach(d => {
    if (!d || !d.id || !Array.isArray(d.qs)) return dropDef(d && d.id);
    // A test that had already ended is NOT started again: the server would hold an empty test with no students, and saving that would blank the good record.
    // Its scores were saved on this computer when it ended; the Tests page says so (see forgotCard).
    if (d.ended) { if (!forgots.some(f => f.id === d.id)) forgots.push(d); dropDef(d.id); return; }
    if (d.minutes && Date.now() > d.at + d.minutes * 60e3 + 3 * 3600e3) return dropDef(d.id); // long over: not worth bringing back
    const left = d.minutes ? Math.max(1000, d.at + d.minutes * 60e3 - Date.now()) : undefined;
    ws.send({ t: 'tstart', id: d.id, title: d.title, qs: d.qs, minutes: d.minutes, showScores: d.showScores, at: d.at, left, rids: d.rids, rest: d.rest });
    if (d.released) ws.send({ t: 'trelease', tid: d.id, on: true });
    n++;
  });
  if (n) toast('The server restarted. Your ' + (n === 1 ? 'test is' : n + ' tests are') + ' back. Students\' answers return from their own devices as they reconnect.');
  return n > 0;
}

// ---- saving: one record per test, kept in this browser ----
// The record a test is saved as. Part B only; the Gradebook adds Part A. (see also mergeRecord)
function record(x) {
  const T = x.T, sv = saved(x.id), tg = sv && Array.isArray(sv.tags) ? sv.tags : [];
  const qs = T.qs.map((q, i) => ({ kind: q.kind, pts: q.pts, text: q.text, tags: tg[i] || [] }));
  return {
    id: T.id, code, className: per.name, title: T.title, at: T.startedAt, state: T.state, closed: !!x.closedHere, released: !!T.released, hasDraw: !!T.hasDraw, qs, minutes: T.minutes || 0, snap: x.snap,
    ...(sv && sv.setId ? { setId: sv.setId } : {}), ...(sv && Array.isArray(sv.defPts) ? { defPts: sv.defPts } : {}),
    students: x.stu.slice().sort(byName).map(s => ({ rid: s.rid, name: full(s), per: s.pts, c: T.qs.map((q, i) => x.notes[s.id + ':' + i] || ''), total: s.total, of: s.of, answered: s.answered, done: s.done, graded: s.graded })),
    saved: Date.now(), ...(x.drawsCap ? { draws: x.drawsCap } : {})
  };
}
// A saved copy only ever moves forward. A newer update from the server replaces an older one, but:
//  - an update older than what is saved is ignored;
//  - a student who handed in stays handed in, with their points, even if the server (just restarted) has forgotten them for now;
//  - a student with fewer answers than before is a server that has lost them, not a student who erased them (unless you reopened their test).
function mergeRecord(old, r, x) {
  if (!old) return r;
  if (Number.isFinite(old.snap) && r.snap < old.snap) return { ...old, saved: Date.now() };
  const byKey = new Map(old.students.map(s => [skey(s), s])), seen = new Set();
  const students = r.students.map(s => {
    const k = skey(s), o = byKey.get(k); seen.add(k); if (!o) return s;
    const re = x.reopened.has(k);
    if (!re && ((o.done && !s.done) || (o.answered || 0) > (s.answered || 0))) return { ...o, done: !!o.done || !!s.done };
    return s;
  });
  old.students.forEach(o => { if (!seen.has(skey(o))) students.push(o); }); // seen before, not here yet (a student who has not reconnected since a restart)
  return { ...r, students };
}
// (the Gradebook keeps which scores you have typed into Skyward on the same record, so a save here keeps them)
// saves of one test run one after another (each reads the saved copy, merges, writes), so a slow earlier save can never overwrite a later one
const saveRecord = x => (x.q = (x.q || Promise.resolve()).then(() => doSave(x), () => doSave(x)));
async function doSave(x) {
  if (!x.T) return true;
  const old = await testGet(x.id); let r = record(x);
  // never replace a record that has students with one that has none (a server that has just restarted knows nobody yet)
  if (!r.students.length && old && old.students && old.students.length && !r.closed && !x.later) { x.saveState = 'ok'; paintSave(); return true; } // (closing is still saved: the merge keeps the students already on file)
  r = mergeRecord(old, r, x);
  if (old && Array.isArray(old.qs)) r.qs.forEach((q, i) => { if (old.qs[i] && Array.isArray(old.qs[i].tags)) q.tags = old.qs[i].tags; }); // the saved record wins: a tag renamed since the test started stays renamed
  if (old && old.entered) r.entered = old.entered;
  if (old && old.partA) r.partA = old.partA;
  if (old && old.closed) r.closed = true;
  if (x.later || (old && old.pending && !r.closed)) r.pending = true; else delete r.pending;
  if (!r.draws && old && old.draws) r.draws = old.draws;
  const ok = await testPut(r);
  if (ok) { x.savedAt = Date.now(); x.saveState = 'ok'; FOLDER.write(testFileName(r, 'json'), testJson(r)); } else x.saveState = 'fail';
  paintSave(); return ok;
}
// the "Saved on this computer" line at the top of a test
function paintSave() {
  const x = cx(), e = $('#tsave'); if (!e || !x) return;
  const at = new Date(x.savedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  e.className = 'schip ' + (x.saveState === 'ok' ? 'good' : x.saveState === 'fail' ? 'bad' : 'warn');
  e.textContent = x.saveState === 'ok' ? 'Saved on this computer at ' + at : x.saveState === 'fail' ? 'Could not save in this browser. Use Back up everything.' : 'Saving…';
}
// saved a moment after each update (updates that come together are saved together); the page also saves when it is closed or hidden
function persist(x) { x.saveState = 'saving'; if (x === cx()) paintSave(); clearTimeout(x.saveT); x.saveT = setTimeout(() => { if (x.T) saveRecord(x); }, 300); }
const flush = x => { clearTimeout(x.saveT); return x.T ? saveRecord(x) : Promise.resolve(true); }; // resolves true when the record is safely saved
const flushAll = () => X.forEach(x => x.T && flush(x));
addEventListener('pagehide', flushAll); document.addEventListener('visibilitychange', () => document.hidden && flushAll());
async function loadPast() { past = (await testsAll()).filter(r => r.code === code && !X.has(r.id)).sort((a, b) => b.at - a.at); }
async function loadSafe() { safe = { persist: await askPersist(), folder: await FOLDER.status(), fname: await FOLDER.name() }; paintSafe(); }

// ---- render: the strip of tests, then the Set up screen or one test ----
function paintStrip() {
  const s = $('#tstrip'); if (!s) return;
  s.replaceChildren();
  [...X.values()].filter(x => x.T).forEach(x => {
    const T = x.T, done = x.stu.filter(y => y.done).length;
    s.append(h('button', { type: 'button', className: 'tt' + (x.id === cur ? ' on' : ''), 'aria-pressed': String(x.id === cur), onclick: () => { cur = x.id; render(); } },
      h('b', { textContent: T.title }), h('small', { textContent: (T.state === 'ended' ? 'Ended' : 'Open') + ' · ' + done + ' of ' + x.stu.length + ' in' + (T.rest ? '' : ' · named students') })));
  });
  s.append(h('button', { type: 'button', className: 'tt add' + (cur === 'new' ? ' on' : ''), textContent: X.size ? '+ Another test' : 'Give a test', onclick: () => { cur = 'new'; render(); } }));
}
function render() {
  setupUpd = null;
  if (cur === null || (cur === 'new' && !setsReady)) return main.replaceChildren(h('p', { className: 'empty', textContent: cur === null ? 'Connecting…' : 'Loading your question sets…' }));
  if (cur !== 'new' && !cx()) cur = X.size ? [...X.keys()][0] : 'new';
  const w = h('div', { className: 'twrap' });
  const strip = h('div', { className: 'tstrip', id: 'tstrip', role: 'group', 'aria-label': 'Tests in this class' });
  w.append(strip, h('div', { className: 'tsafe', id: 'tsafe' }));
  const view = h('div', { id: 'tview', className: 'twrap' }); w.append(view);
  main.replaceChildren(w); paintStrip(); paintSafe();
  if (cur === 'new') return setup(view);
  testView(view, cx());
}
function testView(view, x) {
  const T = x.T, w = view;
  const ended = T.state === 'ended', done = x.stu.filter(s => s.done).length;
  const who = T.rest ? 'Everyone not in another test' : x.stu.length + (x.stu.length === 1 ? ' named student' : ' named students');
  const head = h('div', { className: 'thead' }, h('div', {}, h('h2', { textContent: T.title }), h('div', { className: 'trow', style: 'margin-top:6px' },
    chip(ended ? 'Ended' : 'Open', ended ? '' : 'good'), h('span', { id: 'tsave', className: 'schip' }), h('span', { textContent: done + ' of ' + x.stu.length + ' handed in' }), T.qs.length + ' questions · ' + num(x.stu.length ? x.stu[0].of : T.qs.reduce((a, q) => a + q.pts, 0)) + ' points · ' + who)));
  const act = h('div', { className: 'trow' });
  if (!ended && T.left != null) act.append(h('span', { className: 'tclock', id: 'tclock', title: 'Time left' }));
  if (!ended) act.append(h('button', { className: 'b pri', textContent: 'End test', onclick: () => endTest(x) }));
  else act.append(h('button', { className: 'b', textContent: 'Close test', onclick: () => closeTest(x) }));
  head.append(act); w.append(head);
  w.append(h('div', { id: 'tprog', className: 'tnote warn', hidden: true, role: 'status' }));
  if (!T.showScores) w.append(h('div', { className: 'tnote', textContent: 'This test was set so students do not see their scores.' }));
  else w.append(h('div', { className: 'tnote', textContent: T.hasDraw ? 'Students see their score and how each question went as soon as they hand in. A drawing you have not scored yet shows as "not graded yet", and their page updates when you score it.' : 'Students see their score and how each question went as soon as they hand in.' }));
  const tabs = h('div', { className: 'ttabs', role: 'tablist' });
  [['students', 'Students'], ...(T.hasDraw ? [['grade', 'Grade questions']] : [])].forEach(([id, label]) => tabs.append(h('button', { textContent: label, className: x.tab === id ? 'on' : '', role: 'tab', 'aria-selected': String(x.tab === id), onclick: () => { x.tab = id; if (id === 'grade') ws.send({ t: 'tget', tid: x.id, q: x.gq }); render(); } })));
  if (T.hasDraw) w.append(tabs); // one tab is no tab: the Gradebook is where totals live now
  const body = h('div', { id: 'tbody', className: 'twrap' }); w.append(body);
  if (x.tab === 'grade' && T.hasDraw) renderGrade(); else renderStudents(body, x);
  tickClock(); paintSave();
}
function paintSafe() {
  const e = $('#tsafe'); if (!e) return;
  e.replaceChildren(chip(safe.persist ? 'Scores protected on this computer' : 'The browser may clear saved scores: use Back up everything', safe.persist ? 'good' : 'warn'));
  if (FOLDER.supported) {
    if (safe.folder === 'ok') e.append(chip('Also copied to the folder "' + safe.fname + '"', 'good'), h('button', { className: 'b sm', type: 'button', textContent: 'Change folder', onclick: async () => { await FOLDER.pick(); loadSafe(); } }));
    else if (safe.folder === 'ask') e.append(chip('Backup folder "' + safe.fname + '" needs your OK again', 'warn'), h('button', { className: 'b sm', type: 'button', textContent: 'Allow', onclick: async () => { await FOLDER.allow(); loadSafe(); flushAll(); } }));
    else e.append(h('button', { className: 'b sm', type: 'button', textContent: 'Also copy scores to a folder…', title: 'Every save is also written to a folder you pick, as a file Restore can read back', onclick: async () => { if (await FOLDER.pick()) { toast('Scores will also be saved in that folder.'); flushAll(); } loadSafe(); } }));
  }
}
setInterval(tickClock, 1000);
function tickClock() {
  const x = cx(), c = $('#tclock'); if (!c || !x || x.left0 == null) return;
  const s = Math.max(0, Math.ceil((x.left0 - (performance.now() - x.leftAt)) / 1000));
  c.textContent = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); c.classList.toggle('up', s === 0);
}
function updateTabs() { const x = cx(); $$('.gq button').forEach((b, i) => { const d = scoredOf(i); b.querySelector('small').textContent = d.text; b.classList.toggle('done', d.done); }); }

// ---- 1. set up ----
const taken = rid => { // is this student already in a running test? (their work stays where it is)
  for (const x of X.values()) { if (!x.T) continue; if (x.T.rids && x.T.rids.includes(rid)) return x; const s = x.stu.find(y => y.rid === rid); if (s && (s.done || s.answered > 0)) return x; }
  return null;
};
function setup(view) {
  const w = view; w.replaceChildren();
  const set = setById(draft.setId) || activeSet(); draft.setId = set.id;
  if (!draft.picks.length || draft.picks.set !== set.id) {
    const rr = sp.get('rerun') && !draft.rerunDone ? past.find(r => r.id === sp.get('rerun')) || null : null; draft.rerunDone = true;
    draft.picks = set.questions.map((q, i) => ({ on: kindOf(q) !== 'draw' && (!rr || !rr.defPts || rr.setId !== set.id || rr.defPts[i] > 0), pts: rr && rr.defPts && rr.setId === set.id && rr.defPts[i] > 0 ? rr.defPts[i] : defPts(q) })); // drawing questions are not in tests in this version
    draft.picks.set = set.id;
    if (rr && rr.setId === set.id) { draft.title = draft.title || rr.title; if (!draft.minutes && rr.minutes) draft.minutes = String(rr.minutes); }
    if (!draft.title) draft.title = set.name;
  }
  const restRunning = [...X.values()].some(x => x.T && x.T.rest);
  if (!draft.who || (draft.who === 'all' && restRunning)) draft.who = restRunning ? 'some' : 'all';
  const qs = set.questions;
  const card = h('div', { className: 'tcard' }, h('h2', { textContent: X.size ? 'Give another test' : 'Give a test' }),
    h('p', { className: 'tnote', textContent: 'Students join with your class code as usual. Each one works through the questions at their own pace and hands in. Sort and Place it questions score themselves, so there is nothing for you to grade by hand.' }));
  const sel = h('select', { className: 'inp', id: 'tset', onchange: e => { draft.setId = e.target.value; draft.title = ''; draft.picks = []; setup(view); } });
  sets.forEach(s => sel.append(h('option', { value: s.id, textContent: s.name + ' (' + s.questions.length + ')', selected: s.id === set.id })));
  const title = h('input', { className: 'inp', id: 'ttitle', value: draft.title, maxLength: 80, oninput: e => (draft.title = e.target.value) });
  const mins = h('input', { className: 'inp', id: 'tmin', type: 'number', min: 1, max: 180, placeholder: 'No limit', value: draft.minutes, oninput: e => (draft.minutes = e.target.value), style: 'max-width:140px' });
  card.append(h('div', { className: 'trow' },
    h('div', { className: 'tfield', style: 'flex:1;min-width:220px' }, h('label', { htmlFor: 'tset', textContent: 'Question set' }), sel),
    h('div', { className: 'tfield', style: 'flex:1;min-width:220px' }, h('label', { htmlFor: 'ttitle', textContent: 'Test name' }), title),
    h('div', { className: 'tfield' }, h('label', { htmlFor: 'tmin', textContent: 'Time limit (minutes)' }), mins)));
  const sum = h('div', { className: 'tnote', id: 'tsum' });
  const list = h('div', { className: 'qpick' });
  const go = h('button', { className: 'b pri big', textContent: 'Start test', onclick: () => start(set) });
  const upd = () => {
    const on = qs.filter((q, i) => draft.picks[i].on && kindOf(q) !== 'draw'), pts = on.reduce((a, q) => a + draft.picks[qs.indexOf(q)].pts, 0), dr = on.filter(q => kindOf(q) === 'draw').length;
    sum.textContent = on.length + ' of ' + qs.length + ' questions · ' + num(pts) + ' points' + (dr ? ' · you will score ' + dr + ' drawing' + (dr === 1 ? '' : 's') : ' · scores itself, nothing for you to grade');
    go.disabled = !on.length || !connected || (draft.who === 'some' && !draft.rids.size);
  };
  setupUpd = () => upd();
  qs.forEach((q, i) => {
    const k = kindOf(q), p = draft.picks[i];
    const cb = h('input', { type: 'checkbox', checked: p.on, disabled: k === 'draw', title: k === 'draw' ? 'Draw questions are not in tests yet' : '', "aria-label": 'Include question ' + (i + 1), onchange: e => { p.on = e.target.checked; row.classList.toggle('off', !p.on); upd(); } });
    const pts = h('input', { className: 'inp pts', type: 'number', min: 0.5, max: 100, step: 0.5, value: p.pts, "aria-label": 'Points for question ' + (i + 1), oninput: e => { const v = +e.target.value; if (v >= .5 && v <= 100) { p.pts = Math.round(v * 2) / 2; upd(); } } });
    const row = h('div', { className: 'qp' + (p.on ? '' : ' off') }, cb, h('div', { className: 'qx', textContent: (i + 1) + '.  ' + (plain(q.question) || '(no words)') }), h('span', { className: 'kchip ' + (k === 'draw' ? 'draw' : 'auto'), textContent: k === 'draw' ? 'Draw · not in tests yet' : KIND[k] + ' · scores itself' }), h('label', { className: 'trow', style: 'gap:6px' }, pts, h('span', { textContent: 'pts', className: 'tnote', style: 'padding:0;background:none' })));
    list.append(row);
  });
  const show = h('input', { type: 'checkbox', id: 'tshow', checked: draft.show, onchange: e => (draft.show = e.target.checked) });
  card.append(qs.length ? list : h('p', { className: 'empty', textContent: 'This set has no questions yet. Add some on the Question sets page.' }), sum,
    h('label', { className: 'trow', htmlFor: 'tshow', style: 'gap:8px' }, show, 'Students see their score and how each question went when they hand in.'));
  card.append(whoCard(upd));
  card.append(h('div', { className: 'trow sp' }, h('span', { className: 'tnote', id: 'there' }), go));
  forgots.forEach(f => w.append(forgotCard(f)));
  w.append(card); upd();
  if (waitingList.length) w.append(h('div', { className: 'tnote warn', textContent: waitingList.map(s => disp(s)).join(', ') + (waitingList.length === 1 ? ' is' : ' are') + ' in the class and in no test yet. Pick who takes this test, or add them from a running test.' }));
  if (past.length) w.append(pastCard());
  hereNote();
}
// who takes this test: everyone not in another test, or students you name from the class list
function whoCard(upd) {
  const c = h('div', { className: 'twho' }), restRunning = [...X.values()].some(x => x.T && x.T.rest);
  c.append(h('h3', { textContent: 'Who takes this test?' }));
  const all = h('input', { type: 'radio', name: 'twho', id: 'twho-all', checked: draft.who === 'all', disabled: restRunning, onchange: () => { draft.who = 'all'; upd(); roster.hidden = true; } });
  const some = h('input', { type: 'radio', name: 'twho', id: 'twho-some', checked: draft.who === 'some', onchange: () => { draft.who = 'some'; upd(); roster.hidden = false; } });
  c.append(h('label', { className: 'trow', htmlFor: 'twho-all', style: 'gap:8px' }, all, h('span', {}, 'Everyone not in another test', restRunning ? h('small', { className: 'off', textContent: '  (a test for everyone is already running)' }) : '')),
    h('label', { className: 'trow', htmlFor: 'twho-some', style: 'gap:8px' }, some, 'Only the students I pick'));
  const roster = h('div', { className: 'twrost' }); roster.hidden = draft.who !== 'some';
  if (!TM.roster.length) roster.append(h('p', { className: 'tnote', textContent: 'This class has no class list yet, so students cannot be picked by name. Add one on the Today page (Teams and class list); until then a test goes to everyone.' }));
  const liveRids = new Set([...studs.values()].filter(s => s.live && s.rid).map(s => s.rid));
  TM.roster.forEach(e => {
    const nm = (e.first + ' ' + (e.last || '')).trim() || e.ini || 'Student', other = taken(e.rid);
    const cb = h('input', { type: 'checkbox', id: 'rr' + e.rid, checked: draft.rids.has(e.rid), disabled: !!other, onchange: ev => { ev.target.checked ? draft.rids.add(e.rid) : draft.rids.delete(e.rid); upd(); cnt.textContent = draft.rids.size + ' picked'; } });
    roster.append(h('label', { className: 'rr' + (other ? ' off' : ''), htmlFor: cb.id }, cb, h('span', { className: 'dotc' + (liveRids.has(e.rid) ? ' ok' : ''), title: liveRids.has(e.rid) ? 'In the class now' : 'Not joined', 'aria-hidden': 'true' }), h('span', { textContent: nm }), other ? chip('In ' + other.T.title, 'off') : ''));
  });
  const cnt = h('span', { className: 'tnote', style: 'padding:0;background:none', textContent: draft.rids.size + ' picked' });
  if (TM.roster.length) roster.prepend(h('div', { className: 'trow' },
    h('button', { className: 'b sm', type: 'button', textContent: 'Everyone free', onclick: () => { TM.roster.forEach(e => !taken(e.rid) && draft.rids.add(e.rid)); setupRefresh(); } }),
    h('button', { className: 'b sm', type: 'button', textContent: 'Nobody', onclick: () => { draft.rids.clear(); setupRefresh(); } }),
    h('button', { className: 'b sm', type: 'button', textContent: 'Only those not in the class yet', title: 'Students who have not joined with your code', onclick: () => { draft.rids.clear(); TM.roster.forEach(e => !taken(e.rid) && !liveRids.has(e.rid) && draft.rids.add(e.rid)); setupRefresh(); } }), cnt));
  c.append(roster); return c;
}
const setupRefresh = () => { const v = $('#tview'); if (v && cur === 'new') { v.replaceChildren(); setup(v); } };
function hereNote() {
  const n = $('#there'); if (!n) return;
  const here = [...studs.values()].filter(s => s.live).length;
  n.textContent = here ? here + (here === 1 ? ' student is' : ' students are') + ' in the class now.' : 'No students have joined yet. They can still join after you start.';
}
function start(set) {
  const qs = set.questions, out = [];
  const tags = []; // each included question's tags (set tags plus its own), for the Dashboard: kept on this computer, never sent to the server
  qs.forEach((q, i) => { if (draft.picks[i].on && kindOf(q) !== 'draw') { out.push({ ...qPayload(q), pts: draft.picks[i].pts }); tags.push(SK.tagsOf(q, set)); } });
  if (!out.length) return;
  const rids = draft.who === 'some' ? [...draft.rids] : [], rest = draft.who === 'all';
  if (!rest && !rids.length) return toast('Pick at least one student.');
  const minutes = +draft.minutes > 0 ? Math.min(180, Math.round(+draft.minutes)) : 0;
  const def = { id: Math.random().toString(36).slice(2, 12), title: draft.title.trim() || set.name, qs: out, minutes, showScores: draft.show, at: Date.now(), rids, rest };
  saveDef(def.id, { ...def, tags, setId: set.id, defPts: draft.picks.map(p => (p.on ? p.pts : 0)) }); // (a test with big photos may not fit: it just cannot be restored)
  starting = true; ws.send({ t: 'tstart', ...def });
  setTimeout(() => { if (starting) { starting = false; dropDef(def.id); } }, 6000); // the server said no (it sends a note): nothing is kept for a test that never started
  draft.title = ''; draft.picks = []; draft.rids = new Set(); draft.who = null;
}

// ---- 2. the students ----
// ---- the live monitor: shown while a test is open. Progress only: which questions are answered, never whether they are right. ----
const QUIET_MS = 3 * 60e3;
const mins = ms => Math.max(1, Math.round(ms / 60e3)) + ' min';
// working | quiet | offline | done, for one student right now
function statusOf(x, s, now) {
  if (s.done) return 'done';
  if (!s.live) return 'offline';
  return now - (s.last || x.T.startedAt || now) > QUIET_MS ? 'quiet' : 'working';
}
function monitorFacts(x) {
  const T = x.T, stu = x.stu, now = Date.now(), n = T.qs.length, joined = new Set(stu.map(s => s.rid).filter(Boolean));
  const named = new Set([...X.values()].filter(y => y !== x && y.T).flatMap(y => y.T.rids || [])); // students named in other tests are theirs, not missing from this one
  const mineRids = T.rest ? TM.roster.map(e => e.rid).filter(r => !named.has(r)) : (T.rids || []);
  const absent = TM.roster.filter(e => mineRids.includes(e.rid) && !joined.has(e.rid) && !waitingList.some(w => w.rid === e.rid));
  const rows = stu.map(s => ({ s, st: statusOf(x, s, now), idle: now - (s.last || T.startedAt || now) }));
  const count = k => rows.filter(r => r.st === k).length;
  const perQ = T.qs.map((q, i) => ({ done: stu.filter(s => s.ans && s.ans[i]).length, on: stu.filter(s => !s.done && s.cur === i).length }));
  const sorted = rows.slice().sort((a, b) => ({ offline: 0, quiet: 1, working: 2, done: 3 }[a.st] - { offline: 0, quiet: 1, working: 2, done: 3 }[b.st]) || a.s.answered - b.s.answered || byName(a.s, b.s));
  const med = (() => { const v = stu.map(s => s.answered).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : 0; })();
  return { now, n, absent, rows: sorted, perQ, med, working: count('working'), quiet: count('quiet'), offline: count('offline'), done: count('done') };
}
function monitor(body, x) {
  const T = x.T, stu = x.stu, F = monitorFacts(x), n = F.n, total = stu.length + F.absent.length;
  if (waitingList.length && T.state === 'open') {
    const box = h('div', { className: 'mwatch', role: 'region', 'aria-label': 'Students in no test' }, h('h3', { textContent: 'In the class, in no test' }));
    waitingList.forEach(s => box.append(h('div', { className: 'mw' }, h('b', { textContent: disp(s) }), h('span', { textContent: s.live ? 'Waiting for you to add them.' : 'Offline.' }), h('button', { className: 'b sm', type: 'button', textContent: 'Add to this test', onclick: () => ws.send({ t: 'tassign', tid: x.id, id: s.id }) }))));
    body.append(box);
  }
  if (!stu.length && !F.absent.length) return body.append(h('p', { className: 'empty', textContent: 'No students have joined this test yet.' }));
  const tile = (cls, big, label, sub) => h('div', { className: 'mtile ' + cls }, h('b', { textContent: big }), h('span', { className: 'ml', textContent: label }), h('small', { textContent: sub || '' }));
  const need = F.quiet + F.offline + F.absent.length;
  body.append(h('div', { className: 'mtiles' },
    tile('good', F.done + ' of ' + total, 'Handed in', F.done === total ? 'everyone is in' : ''),
    tile('', String(F.working), 'Working now', 'median ' + F.med + ' of ' + n + ' answered'),
    tile(need ? 'warn' : '', String(need), 'Need a look', need ? [F.quiet && F.quiet + ' quiet', F.offline && F.offline + ' offline', F.absent.length && F.absent.length + ' not joined'].filter(Boolean).join(' · ') : 'nobody is stuck'),
    tile('', T.left != null ? mins(T.left - (performance.now() - x.leftAt)) : 'No limit', 'Time left', T.left != null ? 'students may hand in early' : '')));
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
    if (T.left != null && !s.done) act.append(h('button', { className: 'b sm', textContent: '+5 min', title: 'Give this student 5 more minutes', onclick: () => ws.send({ t: 'textra', tid: x.id, id: s.id, min: 5 }) }));
    if (s.done) act.append(h('button', { className: 'b sm', textContent: 'Reopen', title: 'Let this student change their answers again', onclick: () => { x.reopened.add(skey(s)); ws.send({ t: 'treopen', tid: x.id, id: s.id }); } }));
    tb.append(h('tr', { className: 'mr ' + r.st }, h('td', { className: 'nm', textContent: disp(s) }), h('td', {}, dots), h('td', {}, chipFor), h('td', {}, act)));
  });
  body.append(h('section', {}, h('h3', { className: 'mh', textContent: 'Students' }), h('p', { className: 'tnote', textContent: 'A filled dot is a question they have answered; a ring is the one they are on. This shows progress only. Scores appear when you end the test.' }),
    h('table', { className: 'ttable mon' }, h('thead', {}, h('tr', {}, ...['Student', 'Questions', 'Status', ''].map(t => h('th', { textContent: t })))), tb)));
}
setInterval(() => { const x = cx(); if (x && x.T && x.T.state === 'open' && x.tab === 'students' && $('#tbody')) renderStudentsPane(); }, 15000); // "quiet for N minutes" changes with no message from the server
function renderStudentsPane() { const b = $('#tbody'); if (b) { b.replaceChildren(); renderStudents(b, cx()); } }

function renderStudents(body, x) {
  if (x.T.state === 'open') return monitor(body, x);
  const T = x.T, rows = x.stu.slice().sort(byName), n = T.qs.length;
  if (!rows.length) return body.append(h('p', { className: 'empty', textContent: 'No students have joined this test yet.' }));
  const tb = h('tbody');
  rows.forEach(s => {
    const status = s.done ? chip('Handed in', 'good') : !s.live ? chip('Offline', 'off') : chip('Working', 'warn');
    tb.append(h('tr', {}, h('td', { className: 'nm', textContent: disp(s) }),
      h('td', {}, h('div', { className: 'tbar' + (s.done ? ' done' : '') }, h('i', { style: 'width:' + Math.round(100 * s.answered / n) + '%' })), h('small', { className: 'off', textContent: s.answered + ' of ' + n + ' answered' })),
      h('td', {}, status), h('td', { className: 'n', textContent: num(s.total) + ' / ' + num(s.of) + (s.graded ? '' : '*') }), h('td', {})));
  });
  body.append(h('table', { className: 'ttable' }, h('thead', {}, h('tr', {}, ...['Student', 'Progress', 'Status', T.hasDraw ? 'Score so far' : 'Score', ''].map((t, i) => h('th', { className: i === 3 ? 'n' : '', textContent: t })))), tb),
    h('p', { className: 'tnote', textContent: '* a drawing here has not been scored yet, so the total is not final.' }));
}
function endTest(x) {
  const left = x.stu.filter(s => !s.done).length;
  const go = () => ws.send({ t: 'tend', tid: x.id });
  if (!left) return go();
  ask(left + (left === 1 ? ' student has' : ' students have') + ' not handed in. Ending the test hands in whatever they have.', { title: 'End the test?', ok: 'End test', cancel: 'Keep going', danger: true }).then(y => y && go());
}
// Each answered drawing is kept as a small picture (the question's background and the student's drawing together) so you can save it later for a conference.
// The server forgets drawings when the test closes; these pictures live in this browser with the scores.
async function captureDraws(x) {
  const T = x.T, TQ = x.TQ, idx = T.qs.map((q, i) => q.kind === 'draw' ? i : -1).filter(i => i >= 0); if (!idx.length) return;
  idx.forEach(i => !TQ[i] && ws.send({ t: 'tget', tid: x.id, q: i }));
  for (let k = 0; k < 40 && idx.some(i => !TQ[i]); k++) await new Promise(r => setTimeout(r, 150));
  const out = {};
  for (const i of idx) {
    const q = TQ[i]; if (!q) continue;
    const im = loadImg(q.question.img, () => {}); if (im && !im.complete) await new Promise(r => { im.onload = im.onerror = r; setTimeout(r, 3000); });
    for (const it of q.items) {
      if (!it.answered || !it.objs || !it.objs.length) continue;
      const s = x.stu.find(y => y.id === it.id), key = (it.rid || (s && s.rid)) || 'n:' + full(s || it).toLowerCase();
      const w = 720, cv = h('canvas', { width: w, height: Math.max(240, Math.min(1000, Math.round(w * (it.bh || 500) / (it.bw || 800)))) });
      try { paintBoard(cv, it.objs, q.question.bg, im, it.bw || 800, it.bh || 500, null); out[key + '|' + (i + 1)] = cv.toDataURL('image/jpeg', 0.72); } catch {}
    }
  }
  if (Object.keys(out).length) x.drawsCap = out;
}
// Ask the server for the latest state of ONE test and wait for its answer. Resolves the answer, or null after `ms` with no answer.
function finalState(x, ms) {
  return new Promise(ok => {
    if (!connected) return ok(null);
    const n = 'n' + (++nonce), t = setTimeout(() => { nonces.delete(n); ok(null); }, ms);
    nonces.set(n, { id: x.id, ok: m => { clearTimeout(t); ok(m); } });
    ws.send({ t: 'tstate', tid: x.id, n });
  });
}
const progress = txt => { const e = $('#tprog'); if (!e) return; e.hidden = !txt; e.textContent = txt || ''; };
// Close test never closes on a guess: it waits for the server's latest scores. If the server will not answer, you can save what there is and finish later.
async function closeTest(x) {
  if (x.closing) return;
  const un = x.stu.filter(s => !s.done).length;
  if (!await ask((un ? un + ' student' + (un === 1 ? ' has' : 's have') + ' not handed in. Their answers so far are counted. ' : '') + 'Every score is saved on this computer, a CSV and a backup file go to your Downloads, and students go back to the class.', { title: 'Close "' + x.T.title + '"?', ok: 'Close test', cancel: 'Not yet' })) return;
  x.closing = true;
  try {
    // 1. the server's latest scores (it may be slow: keep asking, and say so)
    let got = null;
    for (let round = 1; !got; round++) {
      for (let k = 1; k <= 6 && !got; k++) { progress('Waiting for the server’s latest scores… (try ' + ((round - 1) * 6 + k) + ')'); got = await finalState(x, 6000); }
      if (got) break;
      progress('');
      if (!await ask('The server is not answering, so the last scores cannot be checked. What is saved on this computer' + (x.savedAt ? ' (at ' + clock(x.savedAt) + ')' : '') + ' stays safe. You can keep waiting, or save now and finish later: the Gradebook will say it is waiting for the last scores, and this page catches up when the server answers.', { title: 'The server is slow', ok: 'Save and finish later', cancel: 'Keep waiting' })) continue;
      x.later = true; x.closing = false;
      if (!await flush(x)) return tell('The scores could not be saved in this browser. Use Back up everything, free some space, and try again.', { title: 'Not saved' });
      downloadResults(record(x)); downloadTestJson(record(x)); render();
      return toast('Saved on this computer. The test is not closed yet: open this page again when the server is back, or see the Gradebook.', { label: 'Gradebook', f: () => { location.href = '/gradebook?code=' + code; }, ms: 14000 });
    }
    progress('');
    // students on file who the server does not know yet (it restarted and they have not reconnected): their hand-ins arrive when they do
    const prev = await testGet(x.id), missing = prev ? prev.students.filter(p => p.rid && !x.stu.some(y => y.rid === p.rid)).length : 0;
    if (missing && !await ask(missing + (missing === 1 ? ' student from this test has' : ' students from this test have') + ' not reconnected since the server restarted. What is saved on this computer for them is kept, but anything they did since then arrives when they reconnect. Close now, or wait a little?', { title: 'Some students have not reconnected', ok: 'Close now', cancel: 'Wait', danger: true })) { x.closing = false; return; }
    // students shown offline and not handed in: they may have handed in on their own device; it arrives when they reconnect
    const off = x.stu.filter(s => !s.done && !s.live).length;
    if (off && !await ask(off + (off === 1 ? ' student is' : ' students are') + ' offline and not handed in. If they handed in on their own device, that arrives when they reconnect. Close now and count what the server has, or wait a little?', { title: 'Some students are offline', ok: 'Close now', cancel: 'Wait', danger: true })) { x.closing = false; return; }
    if (x.T.hasDraw) await captureDraws(x); // only a test that was started with drawings before they were taken out
    // 2. saved in this browser, and confirmed. If it cannot be saved the test stays open: the server still has the scores.
    x.closedHere = true; x.later = false;
    if (!await flush(x)) { x.closedHere = false; x.closing = false; return tell('The scores could not be saved in this browser, so the test was not closed. Use Back up everything, free some space, and try again.', { title: 'Not closed' }); }
    const rec = record(x); downloadResults(rec); downloadTestJson(rec);
    toast('Closed. Scores are saved on this computer, with a CSV and a backup file in your Downloads. Open the Gradebook for Part A and Skyward.', { label: 'Gradebook', f: () => { location.href = '/gradebook?code=' + code; }, ms: 14000 });
    ws.send({ t: 'tclose', tid: x.id });
  } finally { if (X.has(x.id)) x.closing = false; progress(''); }
}

// ---- 3. grading ----
const scoredOf = i => {
  const x = cx(), q = x.TQ[i], Q = x.T.qs[i]; if (!q) return { text: Q.kind === 'draw' ? '…' : 'auto', done: Q.kind !== 'draw' };
  if (Q.kind !== 'draw') return { text: 'auto', done: true };
  const need = q.items.filter(y => y.answered), sc = need.filter(y => y.pts !== null && y.pts !== undefined).length;
  return { text: sc + ' of ' + need.length, done: sc === need.length };
};
function renderGrade() {
  const x = cx(), T = x.T, body = $('#tbody'); if (!body) return render();
  body.replaceChildren();
  if (x.gq >= T.qs.length) x.gq = 0;
  const bar = h('div', { className: 'gq', role: 'group', 'aria-label': 'Questions' });
  T.qs.forEach((Q, i) => { const d = scoredOf(i); bar.append(h('button', { className: (i === x.gq ? 'on ' : '') + (d.done ? 'done' : ''), type: 'button', onclick: () => { x.gq = i; if (!x.TQ[i]) ws.send({ t: 'tget', tid: x.id, q: i }); renderGrade(); } }, h('span', { textContent: 'Q' + (i + 1) + ' · ' + KIND[Q.kind] }), h('small', { textContent: d.text }))); });
  body.append(bar);
  const Q = T.qs[x.gq], q = x.TQ[x.gq];
  if (!q) { ws.send({ t: 'tget', tid: x.id, q: x.gq }); return body.append(h('p', { className: 'empty', textContent: 'Loading…' })); }
  body.append(h('div', { className: 'gqx' }));
  body.lastChild.textContent = plain(q.question.question) || '(no words)';
  if (Q.kind !== 'draw') return renderAuto(body, q, Q);
  body.append(h('div', { className: 'trow sp' }, h('div', { className: 'tnote', textContent: 'Out of ' + num(Q.pts) + ' points. Drawings with no score yet come first. Your comment is private: students never see it.' }), h('button', { className: 'b sm', type: 'button', textContent: 'Refresh drawings', onclick: () => ws.send({ t: 'tget', tid: x.id, q: x.gq }) })));
  const im = loadImg(q.question.img, () => body.querySelectorAll('canvas').forEach(c => c._paint && c._paint()));
  const items = q.items.filter(y => y.answered).sort((a, b) => ((a.pts == null) === (b.pts == null) ? byName(a, b) : a.pts == null ? -1 : 1));
  const none = q.items.filter(y => !y.answered && y.done).length;
  const grid = h('div', { className: 'gcards', id: 'gcards' });
  items.forEach(it => grid.append(drawCard(x, it, q, Q, im)));
  body.append(items.length ? grid : h('p', { className: 'empty', textContent: 'Nobody has drawn anything for this question yet.' }));
  if (none > 0) body.append(h('p', { className: 'tnote', textContent: none + (none === 1 ? ' student has' : ' students have') + ' no answer to this question. They get 0 for it.' }));
  paintScores();
}
function drawCard(x, it, q, Q, im) {
  const gq = x.gq, notes = x.notes, pending = x.pending;
  const c = h('div', { className: 'gc', "data-id": it.id });
  c.append(h('div', { className: 'gh' }, h('span', { textContent: disp(it) }), it.done ? '' : chip('Not handed in', 'warn')));
  if (it.objs && it.objs.length) {
    const cv = h('canvas', { width: 640, height: Math.max(200, Math.min(900, Math.round(640 * (it.bh || 500) / (it.bw || 800)))), "aria-label": 'Drawing by ' + disp(it) });
    cv._paint = () => paintBoard(cv, it.objs, q.question.bg, im, it.bw, it.bh, null); cv._paint(); c.append(cv);
  } else c.append(h('div', { className: 'blank', textContent: 'No drawing' }));
  const s = h('div', { className: 'gs' }), btns = h('div', { className: 'pbtns', role: 'group', 'aria-label': 'Points for ' + disp(it) });
  const note = h('input', { className: 'inp', placeholder: 'Comment (only you see it)', maxLength: 300, value: notes[it.id + ':' + gq] || '', "aria-label": 'Comment for ' + disp(it) });
  const send = p => { notes[it.id + ':' + gq] = note.value; ws.send({ t: 'tscore', tid: x.id, id: it.id, q: gq, p, c: note.value }); it.pts = p; it.c = note.value; paintScores(); };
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
  const x = cx(), q = x && x.TQ[x.gq]; if (!q) return;
  $$('#gcards .gc').forEach(c => {
    const it = q.items.find(y => y.id === c.dataset.id); if (!it) return; const has = it.pts != null;
    c.classList.toggle('todo', !has); c.classList.toggle('ok', has);
    c.querySelectorAll('.pbtns button').forEach(b => { const on = has && +b.dataset.v === it.pts; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  });
  updateTabs();
}
function renderAuto(body, q, Q) {
  const rows = q.items.slice().sort(byName), tot = rows.length;
  const answered = rows.filter(y => y.answered);
  const avg = answered.length ? answered.reduce((a, y) => a + (y.pts || 0), 0) / answered.length : 0;
  body.append(h('p', { className: 'tnote', textContent: KIND[Q.kind] + ' questions score themselves: partial credit for each ' + (Q.kind === 'sort' ? 'card' : 'piece') + ' in the right place. Worth ' + num(Q.pts) + ' points. Class average (students who answered): ' + num(avg) + ' of ' + num(Q.pts) + ' (' + pct(avg, Q.pts) + ').' }));
  const tb = h('tbody');
  rows.forEach(y => tb.append(h('tr', {}, h('td', { className: 'nm', textContent: disp(y) }), h('td', { className: 'n' + (y.answered ? '' : ' miss'), textContent: y.answered ? y.right + ' of ' + y.total : 'No answer' }), h('td', { className: 'n', textContent: num(y.pts || 0) + ' / ' + num(Q.pts) }))));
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
function forgotCard(f) {
  const r = past.find(y => y.id === f.id), c = h('div', { className: 'tcard' }, h('h2', { textContent: '"' + f.title + '" is saved on this computer' }));
  if (!r) c.append(h('p', { className: 'tnote bad', textContent: 'The server restarted after this test ended, and no saved scores were found in this browser. If you have a CSV or backup file from the test, that is the copy to use (Gradebook, Restore from a file).' }));
  else c.append(h('p', { className: 'tnote', textContent: 'The server restarted after this test ended, so it no longer has it. Your scores were saved here at ' + new Date(r.saved).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) + ' (' + r.students.filter(s => s.done).length + ' of ' + r.students.length + ' students had handed in). Nothing is lost: Part A and Skyward are on the Gradebook.' }));
  c.append(h('div', { className: 'trow' }, h('a', { className: 'b pri', href: '/gradebook?code=' + code, textContent: 'Open the Gradebook', style: 'text-decoration:none' }),
    ...(r ? [h('button', { className: 'b', type: 'button', textContent: 'Download results (CSV)', onclick: () => downloadResults(r) })] : []),
    h('button', { className: 'b', type: 'button', textContent: 'Dismiss', onclick: () => { forgots.splice(forgots.indexOf(f), 1); render(); } })));
  return c;
}

// ---- finished tests (saved in this browser) ----
function pastCard() {
  const c = h('div', { className: 'tcard' }, h('h2', { textContent: 'Finished tests' }));
  past.forEach(r => {
    const ok = r.students.filter(s => s.graded), avg = ok.length ? ok.reduce((a, s) => a + s.total, 0) / ok.length : null, d = new Date(r.at);
    const state = r.closed ? '' : r.pending ? 'Saved · waiting for the last scores' : 'Not closed';
    c.append(h('div', { className: 'trow sp', style: 'border-top:1px solid var(--line);padding-top:10px' },
      h('div', {}, h('b', { textContent: r.title }), h('div', { className: 'tnote', style: 'padding:0;background:none', textContent: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + ' · ' + r.students.length + (r.students.length === 1 ? ' student' : ' students') + (avg == null ? '' : ' · average ' + pct(avg, ok[0].of)) + (state ? ' · ' + state : '') })),
      h('div', { className: 'trow', style: 'gap:6px' },
        ...(r.setId && setById(r.setId) ? [h('button', { className: 'b sm', type: 'button', textContent: 'Run again', title: 'Same questions, points and time limit', onclick: () => runAgain(r) })] : []),
        h('a', { className: 'b sm', href: '/gradebook?code=' + code, textContent: 'Gradebook', style: 'text-decoration:none' }), h('button', { className: 'b sm', textContent: 'View', onclick: () => viewPast(r) }))));
  });
  return c;
}
function runAgain(r) {
  const set = setById(r.setId); if (!set) return;
  draft.setId = set.id; draft.title = r.title; draft.minutes = r.minutes ? String(r.minutes) : ''; draft.who = null; draft.rids = new Set();
  draft.picks = set.questions.map((q, i) => ({ on: kindOf(q) !== 'draw' && !(r.defPts && r.defPts[i] === 0), pts: r.defPts && r.defPts[i] > 0 ? r.defPts[i] : defPts(q) })); draft.picks.set = set.id;
  cur = 'new'; render();
}
function viewPast(r) {
  const w = h('div', { className: 'twrap' }, h('div', { className: 'thead' }, h('div', {}, h('h2', { textContent: r.title }), h('div', { className: 'tnote', style: 'padding:0;background:none', textContent: new Date(r.at).toLocaleString() })),
    h('div', { className: 'trow' }, h('button', { className: 'b', textContent: 'Download results (CSV)', onclick: () => downloadResults(r) }), h('button', { className: 'b', textContent: 'Download backup file', onclick: () => downloadTestJson(r) }), h('button', { className: 'b', textContent: 'Back', onclick: render }))), h('div', { className: 'tnote', textContent: 'Saved in this browser.' }), resultsTable(r.students, r.qs));
  main.replaceChildren(w);
}

loadSets().then(loadPast).then(() => { setsReady = true; if (cur === 'new') render(); }); loadSafe();
