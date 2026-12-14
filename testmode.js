// Tests mode: a self-paced, scored test inside a class room (see ASSESSMENT_PLAN.md).
//
// A test is a list of questions, each with a number of points. Every student works through them in any order at their own pace,
// then hands in. Sort and Place It questions score themselves (partial credit); a plain Draw question is scored by the teacher.
//
// Rules this file keeps:
//  - the answer key stays on the server and goes to teacher pages only (students get the question exactly as in a live lesson);
//  - a student is only ever sent their own score and how each of their own questions went (never the key's coordinates, never other students);
//  - while a test exists, students' answers go to the test (never to the live-lesson handlers), and nothing about them is
//    broadcast to the projector or other students; hosts get a small progress summary instead.
//
// It is a factory so it can use the validators in server.js without importing the whole server.
const r2 = v => Math.round(v * 100) / 100;
const MAX_TQ = 40, MAX_MIN = 180, MAX_EXTRA_MIN = 120;

export function makeTests(d) {
  const { tx, live, toHosts, cleanQuestion, cleanObj, cleanList, cleanPlace, cleanPl, pieceRight, dm, cstr, isNum, joinedMsg, MAX_OBJS, MAX_PTS, MAX_TOTAL_PTS, ptsIn, randomUUID } = d;

  const kindOf = nq => (nq.kind === 'sort' ? 'sort' : nq.model ? 'pieces' : 'draw');
  const defPts = (kind, nq) => (kind === 'sort' ? nq.sort.cards.length : kind === 'pieces' ? nq.model.pieces.length : 4);
  const plain = h => String(h || '').replace(/<[^>]*>/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
  // what the existing sort / pieces rules read: a question and its key
  const rv = (t, i) => ({ q: t.qs[i].q, sk: t.qs[i].key });
  const ans = (s, i) => (s.ta || (s.ta = {}))[i] || (s.ta[i] = { objs: [], sort: {}, pl: {} });
  const autoOnly = t => t.qs.every(q => q.kind !== 'draw');
  const hasAnswer = (Q, a) => !!a && (Q.kind === 'sort' ? Object.keys(a.sort).length > 0 : Q.kind === 'pieces' ? Object.keys(a.pl).length > 0 || a.objs.length > 0 : a.objs.length > 0);

  // points for one question: { pts: number|null (null = the teacher has not scored it), of, auto, right?, total? }
  function qScore(t, i, s) {
    const Q = t.qs[i], a = (s.ta && s.ta[i]) || { objs: [], sort: {}, pl: {} };
    if (Q.kind === 'sort') {
      const cards = Q.q.sort.cards, right = cards.filter(c => a.sort[c.id] === Q.key.lane[c.id]).length;
      return { pts: r2(Q.pts * right / cards.length), of: Q.pts, auto: true, right, total: cards.length };
    }
    if (Q.kind === 'pieces') {
      const R = rv(t, i), pieces = Q.q.model.pieces, right = pieces.filter(p => pieceRight(R, p.id, a.pl[p.id])).length;
      return { pts: r2(Q.pts * right / pieces.length), of: Q.pts, auto: true, right, total: pieces.length };
    }
    const sc = s.tsc && s.tsc[i];
    if (!sc && !a.objs.length) return { pts: 0, of: Q.pts, auto: false, blank: true, c: '' }; // nothing drawn: worth nothing, so no one has to open it to say so
    return { pts: sc ? sc.p : null, of: Q.pts, auto: false, c: sc ? sc.c : '' };
  }
  function totalOf(t, s) {
    const per = t.qs.map((_, i) => qScore(t, i, s));
    return { per, pts: r2(per.reduce((x, p) => x + (p.pts || 0), 0)), of: r2(t.qs.reduce((x, q) => x + q.pts, 0)), graded: per.every(p => p.pts !== null) };
  }
  const leftFor = (t, s) => (t.endsAt ? Math.max(0, t.endsAt + (s.tx || 0) - Date.now()) : null);
  const expired = (t, s) => !!t.endsAt && Date.now() > t.endsAt + (s.tx || 0) + 4000; // 4 seconds of grace for strokes already on their way
  // a student's own view of the test. Once they hand in they see their score, and for each question how it went and why
  // (the cards or pieces they missed, or the teacher's comment on a drawing). A drawing the teacher has not scored yet is "pending",
  // and the page updates by itself when it is. Never the key's coordinates.
  function results(t, s) {
    return t.qs.map((Q, i) => {
      const p = qScore(t, i, s), a = (s.ta && s.ta[i]) || { objs: [], sort: {}, pl: {} };
      const o = { kind: Q.kind, q: plain(Q.q.question).slice(0, 120), pts: p.pts, of: p.of, st: p.pts === null ? 'pending' : p.pts >= p.of ? 'right' : p.pts > 0 ? 'part' : 'wrong' };
      if (Q.kind === 'sort') {
        const lane = id => (Q.q.sort.lanes.find(l => l.id === id) || {}).name || '';
        o.right = p.right; o.total = p.total; o.miss = Q.q.sort.cards.filter(c => a.sort[c.id] !== Q.key.lane[c.id]).map(c => ({ t: c.text, to: lane(Q.key.lane[c.id]) }));
      } else if (Q.kind === 'pieces') {
        o.right = p.right; o.total = p.total; o.miss = Q.q.model.pieces.filter(pc => !pieceRight(rv(t, i), pc.id, a.pl[pc.id])).map(pc => ({ t: pc.label }));
      } else { o.c = p.c || ''; o.blank = !!p.blank; }
      return o;
    });
  }
  function view(r, s) {
    const t = r.test; if (!t) return null;
    const tot = totalOf(t, s), shown = t.showScores && s.tdone;
    return {
      id: t.id, title: t.title, state: t.state, n: t.qs.length, qs: t.qs.map(q => ({ kind: q.kind, pts: q.pts })), cur: s.tcur || 0, done: !!s.tdone,
      answered: t.qs.map((Q, i) => hasAnswer(Q, s.ta && s.ta[i])), left: leftFor(t, s),
      score: shown ? { pts: tot.pts, of: tot.of, pending: tot.per.filter(p => p.pts === null).length } : null, res: shown ? results(t, s) : null
    };
  }
  // the message that (re)builds a student's page on the question they are now on
  function joinedFor(r, s, extra) {
    const t = r.test;
    if (!s.tdone && (t.state === 'ended' || expired(t, s))) { s.tdone = true; s.tdoneAt = Date.now(); } // joining after the test has ended: handed in with whatever there is (none)
    const i = s.tcur || 0, Q = t.qs[i], a = ans(s, i), v = view(r, s);
    return { ...joinedMsg(r, s), q: Q.q, sort: a.sort, pl: a.pl, objs: a.objs, fb: null, done: false, proj: false, frozen: false, pulse: null, timer: v.left == null ? null : { left: v.left }, test: v, ...extra };
  }
  const hostState = r => {
    const t = r.test;
    return {
      t: 'tstate',
      test: { id: t.id, title: t.title, state: t.state, minutes: t.minutes, startedAt: t.startedAt, endsAt: t.endsAt, left: t.endsAt ? Math.max(0, t.endsAt - Date.now()) : null, showScores: t.showScores, released: t.released, hasDraw: !autoOnly(t), qs: t.qs.map(q => ({ kind: q.kind, pts: q.pts, text: plain(q.q.question).slice(0, 140) })) },
      students: [...r.students.values()].map(s => {
        const tot = totalOf(t, s);
        return { id: s.id, name: s.name, rid: s.rid || null, live: live(s), cur: s.tcur || 0, answered: t.qs.filter((Q, i) => hasAnswer(Q, s.ta && s.ta[i])).length, ans: t.qs.map((Q, i) => hasAnswer(Q, s.ta && s.ta[i])), last: s.tlast || 0, done: !!s.tdone, doneAt: s.tdoneAt || 0, extra: s.tx || 0, pts: tot.per.map(p => p.pts), total: tot.pts, of: tot.of, graded: tot.graded };
      })
    };
  };
  // hosts hear about progress at most 4 times a second
  function changed(r) { if (!r.test || r.tpt) return; r.tpt = setTimeout(() => { r.tpt = null; if (r.test) toHosts(r, hostState(r)); }, 250); }
  const tellStudent = (r, s) => tx(s.ws, { t: 'tview', test: view(r, s) });

  function handIn(r, s) {
    if (s.tdone) return;
    s.tdone = true; s.tdoneAt = Date.now();
    tx(s.ws, { t: 'tdone', test: view(r, s) }); changed(r);
  }

  // A student's own device keeps a copy of their answers. After a server restart the test is started again from the teacher's page;
  // the student page then sends that copy back, once, and only while the server holds nothing of theirs.
  const hasAny = (t, s) => t.qs.some((Q, i) => hasAnswer(Q, s.ta && s.ta[i]));
  function sync(r, s, m) {
    const t = r.test; if (m.id !== t.id || t.state !== 'open' || s.tdone || hasAny(t, s) || !m.a || typeof m.a !== 'object') return; // never after the test has ended or this student handed in
    t.qs.forEach((Q, k) => {
      const e = m.a[k]; if (!e || typeof e !== 'object') return;
      const a = ans(s, k); a.objs = cleanList(e.o, dm(s));
      if (Q.kind === 'sort') a.sort = cleanPlace(rv(t, k), e.s);
      if (Q.q.model) a.pl = cleanPl(rv(t, k), e.p);
    });
    if (Number.isInteger(m.cur) && m.cur >= 0 && m.cur < t.qs.length) s.tcur = m.cur;
    if (m.done === true && !s.tdone) { s.tdone = true; s.tdoneAt = Date.now(); }
    tx(s.ws, joinedFor(r, s, { undo: true })); changed(r);
  }

  // ---- the student's side ----
  // returns true when the message was dealt with here (every student message is, while a test exists)
  function studentMsg(r, s, m) {
    const t = r.test; if (!t) return false;
    if (m.t === 'bye' || m.t === 'size') return true; // leaving would lose the answers; the page keeps its shape for the whole test
    if (m.t === 'tsync') { sync(r, s, m); return true; }
    if (t.state !== 'open' || s.tdone) return true;
    if (expired(t, s)) { handIn(r, s); return true; }
    const i = s.tcur || 0, Q = t.qs[i], a = ans(s, i), was = hasAnswer(Q, a);
    if (m.t === 'tgo') {
      const j = m.i; if (!Number.isInteger(j) || j < 0 || j >= t.qs.length || j === i) return true;
      s.tcur = j; s.tlast = Date.now(); tx(s.ws, joinedFor(r, s, { undo: true })); changed(r); return true;
    }
    if (m.t === 'tdone') { handIn(r, s); return true; }
    if (m.t === 'set') {
      const o = cleanObj(m.o, dm(s)); if (!o) return true;
      const k = a.objs.findIndex(x => x.id === o.id);
      if (ptsIn(a.objs) - (k >= 0 ? ptsIn([a.objs[k]]) : 0) + ptsIn([o]) > MAX_TOTAL_PTS) return true;
      if (k >= 0) a.objs[k] = o; else if (a.objs.length < MAX_OBJS) a.objs.push(o); else return true;
    } else if (m.t === 'pts') {
      const o = a.objs.find(x => x.id === m.oid), p = Array.isArray(m.p) ? m.p.slice(0, 200).filter(q => Array.isArray(q) && q.length === 2 && isNum(q[0]) && isNum(q[1])) : [];
      if (o && o.k === 'stroke' && p.length && o.pts.length + p.length <= MAX_PTS && ptsIn(a.objs) + p.length <= MAX_TOTAL_PTS) {
        const dd = dm(s), ok = p.filter(q => q[0] >= -50 && q[0] <= dd.w + 50 && q[1] >= -50 && q[1] <= dd.h + 50);
        o.pts.push(...ok.map(q => [q[0], q[1]]));
      }
    } else if (m.t === 'del') a.objs = a.objs.filter(x => x.id !== m.oid);
    else if (m.t === 'all') a.objs = cleanList(m.objs, dm(s));
    else if (m.t === 'sort') { if (Q.kind !== 'sort') return true; a.sort = cleanPlace(rv(t, i), m.p); tx(s.ws, { t: 'sorted', p: a.sort, done: false }); }
    else if (m.t === 'place') { if (!Q.q.model) return true; a.pl = cleanPl(rv(t, i), m.p); }
    else return true; // pulse and anything else: nothing to do in a test
    if (was !== hasAnswer(Q, a)) tellStudent(r, s); // the question numbers on the student's page show which are answered
    changed(r);
    return true;
  }

  // ---- the teacher's side ----
  const note = (ws, m) => tx(ws, { t: 'note', m });
  function start(r, ws, m) {
    if (r.test && r.test.state === 'open') return note(ws, 'A test is already open. End it first.');
    if (!Array.isArray(m.qs) || !m.qs.length) return note(ws, 'Pick at least one question.');
    if (m.qs.length > MAX_TQ) return note(ws, 'A test can have up to ' + MAX_TQ + ' questions.');
    const qs = [];
    for (let k = 0; k < m.qs.length; k++) {
      const c = m.qs[k] && typeof m.qs[k] === 'object' ? cleanQuestion(m.qs[k]) : null;
      if (!c) return note(ws, 'Question ' + (k + 1) + ' is not complete, so the test was not started.');
      const kind = kindOf(c.nq), p = m.qs[k].pts;
      qs.push({ q: c.nq, key: c.nk, kind, pts: isNum(p) && p >= 0.5 && p <= 100 ? Math.round(p * 2) / 2 : defPts(kind, c.nq) });
    }
    const minutes = isNum(m.minutes) && m.minutes > 0 ? Math.min(MAX_MIN, Math.round(m.minutes)) : 0, now = Date.now();
    // after a server restart the teacher's page sends the same test again with what is left of its time (left) and when it began (at)
    const endsAt = minutes ? now + (isNum(m.left) && m.left > 0 ? Math.min(m.left, minutes * 60e3) : minutes * 60e3) : null;
    const at = isNum(m.at) && m.at > 1.6e12 && m.at <= now ? Math.round(m.at) : endsAt ? endsAt - minutes * 60e3 : now;
    r.test = { id: typeof m.id === 'string' && /^[a-z0-9]{6,20}$/.test(m.id) ? m.id : randomUUID().replace(/-/g, '').slice(0, 10), title: cstr(m.title, 80) || 'Test', qs, minutes, startedAt: at, endsAt, state: 'open', released: false, showScores: m.showScores !== false };
    r.students.forEach(s => { s.ta = {}; s.tcur = 0; s.tdone = false; s.tdoneAt = 0; s.tx = 0; s.tsc = {}; });
    r.students.forEach(s => tx(s.ws, joinedFor(r, s, { undo: true })));
    toHosts(r, hostState(r));
  }
  function end(r) {
    const t = r.test; if (!t || t.state !== 'open') return;
    t.state = 'ended'; r.students.forEach(s => handIn(r, s));
    toHosts(r, hostState(r));
  }
  function close(r) {
    if (!r.test) return;
    clearTimeout(r.tpt); r.tpt = null; r.test = null;
    r.students.forEach(s => { delete s.ta; delete s.tcur; delete s.tdone; delete s.tdoneAt; delete s.tx; delete s.tsc; tx(s.ws, { ...joinedMsg(r, s), undo: true, test: null, tclosed: true }); });
    toHosts(r, { t: 'tstate', test: null });
  }
  function release(r, on) {
    const t = r.test; if (!t) return;
    t.released = !!on; r.students.forEach(s => s.tdone && tellStudent(r, s)); toHosts(r, hostState(r));
  }
  function hostMsg(r, ws, m) {
    if (!/^t[a-z]+$/.test(m.t)) return false;
    const t = r.test;
    if (m.t === 'tstart') { start(r, ws, m); return true; }
    if (!t) { if (m.t === 'tget' || m.t === 'tstate') return tx(ws, { t: 'tstate', test: null }), true; return false; }
    if (m.t === 'tstate') tx(ws, hostState(r));
    else if (m.t === 'tend') end(r);
    else if (m.t === 'tclose') close(r);
    else if (m.t === 'trelease') release(r, m.on !== false);
    else if (m.t === 'treopen') { const s = r.students.get(m.id); if (s && s.tdone && t.state === 'open') { s.tdone = false; s.tdoneAt = 0; tx(s.ws, joinedFor(r, s, { undo: true })); changed(r); } }
    else if (m.t === 'textra') {
      const s = r.students.get(m.id), min = Math.round(+m.min);
      if (!s || !t.endsAt || !(min >= 1 && min <= MAX_EXTRA_MIN)) return true;
      s.tx = Math.min(MAX_EXTRA_MIN * 60e3, (s.tx || 0) + min * 60e3); tx(s.ws, { t: 'timer', left: leftFor(t, s) }); tellStudent(r, s); changed(r);
    } else if (m.t === 'tscore') { // the teacher's points (and an optional note) on a Draw question; p:null takes the score back
      const s = r.students.get(m.id), i = m.q;
      if (!s || !Number.isInteger(i) || i < 0 || i >= t.qs.length || t.qs[i].kind !== 'draw') return true;
      s.tsc = s.tsc || {};
      if (m.p === null || m.p === undefined) delete s.tsc[i];
      else if (isNum(m.p) && m.p >= 0 && m.p <= t.qs[i].pts) s.tsc[i] = { p: Math.round(m.p * 2) / 2, c: cstr(m.c, 300) };
      else return true;
      toHosts(r, { t: 'tscored', id: s.id, q: i, p: s.tsc[i] ? s.tsc[i].p : null, c: s.tsc[i] ? s.tsc[i].c : '' });
      if (s.tdone) tellStudent(r, s); // the student's page updates when a drawing gets scored
      changed(r);
    } else if (m.t === 'tget') { // everything the teacher needs to grade one question across the class
      const i = m.q; if (!Number.isInteger(i) || i < 0 || i >= t.qs.length) return true;
      const Q = t.qs[i];
      tx(ws, {
        t: 'tq', i, kind: Q.kind, pts: Q.pts, question: Q.q, items: [...r.students.values()].map(s => {
          const a = (s.ta && s.ta[i]) || { objs: [], sort: {}, pl: {} }, sc = qScore(t, i, s);
          return { id: s.id, name: s.name, rid: s.rid || null, done: !!s.tdone, bw: s.bw, bh: s.bh, answered: hasAnswer(Q, a), pts: sc.pts, c: sc.c || '', right: sc.right, total: sc.total, ...(Q.kind === 'draw' ? { objs: a.objs } : {}), ...(Q.kind === 'pieces' ? { pl: a.pl } : {}) };
        })
      });
    } else return false;
    return true;
  }
  // a teacher page that connects (or reconnects) hears the state of the test at once
  const hello = (r, ws) => { if (r.test) tx(ws, hostState(r)); };
  // run from the server's regular sweep: a student whose time (plus any extra) is up is handed in even if their page went quiet
  function sweep(r) {
    const t = r.test; if (!t || t.state !== 'open' || !t.endsAt) return;
    r.students.forEach(s => { if (!s.tdone && expired(t, s)) handIn(r, s); });
  }
  return { studentMsg, hostMsg, hello, sweep, joinedFor, close };
}
