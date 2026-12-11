// Mastery and the dashboard's numbers, worked out from saved lesson records (see tcommon.js). Pure functions: no page, no storage.
// The honest limit: the app can only show what it measures. Three signals exist:
//   sort accuracy (right or wrong per card), confidence (the student's own red / amber / green) and the teacher's marks on drawings.
// A drawing has no right answer the app can score, so a drawing counts toward mastery only when the teacher marked it.
// A drawing with movable pieces is different: where the pieces went can be scored (pieces right out of all pieces, like Sort cards), so that
// is its score. The drawing on top is still marked by the teacher, but a lesson gives one data point per student: pieces first, the mark only
// when the student moved no piece.
const MK = (() => {
  const MARK_SCORE = { got: 100, almost: 50, not: 0 };
  const CONF = { g: 3, y: 2, r: 1 };
  const NOTAG = '';                                    // the key of the "Untagged" row
  const bandOf = v => (v == null ? null : v < 50 ? 'not' : v < 80 ? 'getting' : 'secure');
  const BAND_WORD = { not: 'Not yet', getting: 'Getting there', secure: 'Secure' };

  // One lesson's score for one student, 0 to 100, or null when there is nothing to score.
  // `how` is the lesson record, or just its kind ('sort' | 'draw') for a lesson without pieces.
  function score(st, how) {
    if (st.pct != null) return st.pct;                 // a test question: points earned out of points possible, already a percent
    const kind = typeof how === 'string' ? how : how && how.kind, model = !!(how && typeof how === 'object' && how.model);
    if (kind === 'sort') return st.sortPlaced > 0 && st.sortTotal > 0 ? 100 * st.sortRight / st.sortTotal : null; // a student who placed nothing has no score, not a zero
    if (model && st.placePlaced > 0 && st.placeTotal > 0) return 100 * st.placeRight / st.placeTotal;
    return st.mark && st.mark in MARK_SCORE ? MARK_SCORE[st.mark] : null;
  }
  // Average of a student's data points on one tag, the most recent three counted double. pts = [{ at, score }].
  // Fewer than two data points is "not enough data": no number, no band.
  function mastery(pts) {
    const a = pts.slice().sort((x, y) => x.at - y.at), n = a.length;
    if (n < 2) return { n, value: null, band: null };
    let sum = 0, w = 0; a.forEach((p, i) => { const k = i >= n - 3 ? 2 : 1; sum += k * p.score; w += k; });
    const value = Math.round(sum / w);
    return { n, value, band: bandOf(value) };
  }
  // the lesson's tags, or the one "no tag" key
  const keysOf = l => { const t = (l.tags || []).map(SK.tagKey).filter(Boolean); return t.length ? [...new Set(t)] : [NOTAG]; };
  const labelOf = (l, k) => (k === NOTAG ? 'Untagged' : (l.tags || []).find(t => SK.tagKey(t) === k) || k);

  // Closed tests become lesson-shaped records, one per question, so they feed the same mastery, grid and help list.
  // A student counts on a question only when they handed in and that question has points; no score is not a zero. Equal weight with a live question.
  function fromTests(tests) {
    const out = [];
    (tests || []).forEach(t => {
      if (!t || t.state !== 'ended' || !Array.isArray(t.qs)) return;
      t.qs.forEach((q, i) => {
        if (!(q.pts > 0)) return;
        const students = (t.students || []).filter(s => s.done && s.per && s.per[i] != null).map(s => ({ key: s.rid || String(s.name || '').toLowerCase().trim(), name: s.name, pct: Math.max(0, Math.min(100, 100 * s.per[i] / q.pts)), pulse: null, mark: null, sortRight: null, sortTotal: null, sortPlaced: null, missedIdeas: [] })).filter(s => s.key);
        out.push({ id: t.id + ':' + i, code: t.code, className: t.className, at: t.at, q: (t.title ? t.title + ': ' : '') + q.text, kind: 'test', test: t.title || 'Test', testId: t.id, tags: q.tags || [], nick: false, students });
      });
    });
    return out;
  }
  // Is the latest score well above or below what came before? pts in time order or not; needs two or more. 'up' / 'down' at a 20-point swing, else null.
  function trendOf(pts) {
    const a = pts.slice().sort((x, y) => (x.at || 0) - (y.at || 0)); if (a.length < 2) return null;
    const last = a[a.length - 1].score, before = a.slice(0, -1), prev = before.reduce((x, p) => x + p.score, 0) / before.length;
    return last - prev >= 20 ? 'up' : prev - last >= 20 ? 'down' : null;
  }

  // Date ranges: 'week' = since Monday this week, 'month' = the last 30 days, 'all'.
  function range(name, now = Date.now()) {
    if (name === 'all') return { from: 0, to: Infinity };
    const d = new Date(now);
    if (name === 'week') { const m = new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)); return { from: m.getTime(), to: Infinity }; }
    return { from: now - 30 * 864e5, to: Infinity };
  }

  // lessons: all saved records. opts: { code, from, to }. Returns everything the dashboard shows.
  function build(lessons, opts = {}) {
    const from = opts.from || 0, to = opts.to == null ? Infinity : opts.to;
    const ls = lessons.filter(l => (!opts.code || l.code === opts.code) && l.at >= from && l.at <= to).sort((a, b) => a.at - b.at);
    const students = new Map();                         // key -> { key, name, tags: Map(tagKey -> { label, pts }), red: [at], conf: [{ at, pulse, score, q }] }
    const tags = new Map();                             // tagKey -> { key, label, lessons:[], ... }
    const stu = (k, name) => { let s = students.get(k); if (!s) { s = { key: k, name, tags: new Map(), red: [], conf: [] }; students.set(k, s); } if (name) s.name = name; return s; };
    const sig = { sort: 0, pieces: 0, marked: 0, draw: 0, drawUnmarked: 0 };
    ls.forEach(l => {
      const keys = keysOf(l);
      keys.forEach(k => { let t = tags.get(k); if (!t) { t = { key: k, label: labelOf(l, k), lessons: [] }; tags.set(k, t); } t.lessons.push(l); });
      let anyMark = false;
      l.students.forEach(st => {
        const s = stu(st.key, st.name), sc = score(st, l);
        if (st.mark) anyMark = true;
        if (st.pulse === 'r') s.red.push(l.at);
        if (st.pulse) s.conf.push({ at: l.at, pulse: st.pulse, score: sc, q: l.q, tags: keys.map(k => labelOf(l, k)) });
        if (sc == null) return;
        keys.forEach(k => { let e = s.tags.get(k); if (!e) { e = { label: labelOf(l, k), pts: [] }; s.tags.set(k, e); } e.pts.push({ at: l.at, score: sc, q: l.q }); });
      });
      if (l.test) { /* counted in testCount */ } else if (l.kind === 'sort') sig.sort++; else if (l.model) sig.pieces++; else { sig.draw++; if (anyMark) sig.marked++; else sig.drawUnmarked++; }
    });
    // per tag: each student's number and band, the questions behind it, the ideas most often missed
    const rows = [...tags.values()].map(t => {
      const people = [];
      students.forEach(s => { const e = s.tags.get(t.key); if (!e) return; const m = mastery(e.pts); people.push({ key: s.key, name: s.name, n: m.n, value: m.value, band: m.band, raw: m.n === 1 ? Math.round(e.pts[0].score) : null, trend: trendOf(e.pts), last: Math.max(...e.pts.map(p => p.at)) }); });
      const counts = { not: 0, getting: 0, secure: 0, nodata: 0 };
      people.forEach(p => { counts[p.band || 'nodata']++; });
      const asked = new Map();                          // idea -> { misses, of }
      t.lessons.filter(l => l.kind === 'sort' || l.model).forEach(l => l.students.forEach(st => { if (!(st.sortPlaced > 0 || st.placePlaced > 0)) return; (st.missedIdeas || []).forEach(i => { const o = asked.get(i) || { idea: i, misses: 0 }; o.misses++; asked.set(i, o); }); }));
      const ideas = [...asked.values()].sort((a, b) => b.misses - a.misses || a.idea.localeCompare(b.idea));
      const qs = t.lessons.map(l => { const sc = l.students.map(st => score(st, l)).filter(x => x != null); return { id: l.id, q: l.q, at: l.at, kind: l.kind, test: !!l.test, model: !!l.model, n: sc.length, avg: sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : null }; });
      const vals = people.filter(p => p.value != null).map(p => p.value), banded = vals.length;
      const avg = banded ? Math.round(vals.reduce((a, b) => a + b, 0) / banded) : null;
      const risk = banded ? (2 * counts.not + counts.getting) / (2 * banded) : -1;   // 1 = everyone Not yet, 0 = everyone Secure, -1 = no numbers yet
      return { key: t.key, label: t.label, people: people.sort((a, b) => (a.value ?? 1e3) - (b.value ?? 1e3) || a.name.localeCompare(b.name)), counts, ideas, qs, avg, risk, trend: trendOf(qs.filter(q => q.avg != null).map(q => ({ score: q.avg }))) };
    }).sort((a, b) => (a.key === NOTAG) - (b.key === NOTAG) || b.risk - a.risk || b.qs.length - a.qs.length || a.label.localeCompare(b.label)); // weakest skill first, Untagged last
    // who needs help: Not yet on any tag, or red twice or more
    const help = [];
    students.forEach(s => {
      const reasons = [];
      s.tags.forEach((e, k) => { if (k === NOTAG) return; const m = mastery(e.pts); if (m.band === 'not') reasons.push({ type: 'tag', label: e.label, value: m.value, trend: trendOf(e.pts), at: Math.max(...e.pts.map(p => p.at)) }); });
      if (s.red.length >= 2) reasons.push({ type: 'red', count: s.red.length, at: Math.max(...s.red) });
      if (reasons.length) help.push({ key: s.key, name: s.name, reasons, at: Math.max(...reasons.map(r => r.at)) });
    });
    help.sort((a, b) => b.reasons.length - a.reasons.length || b.at - a.at || a.name.localeCompare(b.name));
    // keep an eye on: one score so far, and it is low. Too early for a band, so not in "needs help", but worth a look.
    const helpKeys = new Set(help.map(h => h.key)), watch = [];
    students.forEach(s => {
      if (helpKeys.has(s.key)) return; const reasons = [];
      s.tags.forEach((e, k) => { if (k === NOTAG || e.pts.length !== 1 || e.pts[0].score >= 50) return; reasons.push({ label: e.label, value: Math.round(e.pts[0].score), at: e.pts[0].at, q: e.pts[0].q }); });
      if (reasons.length) watch.push({ key: s.key, name: s.name, reasons, at: Math.max(...reasons.map(r => r.at)) });
    });
    watch.sort((a, b) => b.reasons.length - a.reasons.length || b.at - a.at || a.name.localeCompare(b.name));
    // the ideas missed most across every sort and pieces question, each lesson counted once even when it has two tags
    const idea = new Map();
    ls.filter(l => l.kind === 'sort' || l.model).forEach(l => {
      const tl = keysOf(l).filter(k => k !== NOTAG).map(k => labelOf(l, k));
      l.students.forEach(st => { if (!(st.sortPlaced > 0 || st.placePlaced > 0)) return; (st.missedIdeas || []).forEach(i => { let o = idea.get(i); if (!o) { o = { idea: i, misses: 0, who: new Set(), tags: new Set() }; idea.set(i, o); } o.misses++; o.who.add(st.key); tl.forEach(x => o.tags.add(x)); }); });
    });
    const topIdeas = [...idea.values()].map(o => ({ idea: o.idea, misses: o.misses, students: o.who.size, tags: [...o.tags] })).sort((a, b) => b.misses - a.misses || a.idea.localeCompare(b.idea));
    // the student-by-skill grid: skills across (weakest first), students down (needs help first, then lowest average)
    const cols = rows.filter(r => r.key !== NOTAG && r.people.length).map(r => ({ key: r.key, label: r.label, avg: r.avg, not: r.counts.not }));
    const cell = new Map(); rows.forEach(r => r.people.forEach(p => cell.set(r.key + '\u0000' + p.key, p)));
    const helpAt = new Map(help.map((h, i) => [h.key, i])), watchKeys = new Set(watch.map(w => w.key));
    const gridRows = [...students.values()].map(s => {
      const cells = cols.map(c => cell.get(c.key + '\u0000' + s.key) || null), vals = cells.filter(c => c && c.value != null).map(c => c.value);
      return { key: s.key, name: s.name, cells, avg: vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null, help: helpAt.has(s.key), watch: watchKeys.has(s.key) };
    }).filter(g => g.cells.some(Boolean)).sort((a, b) => (b.help - a.help) || (b.help ? helpAt.get(a.key) - helpAt.get(b.key) : (b.watch - a.watch) || ((a.avg ?? 1e3) - (b.avg ?? 1e3))) || a.name.localeCompare(b.name));
    // the newest question and how the class did on it
    const lastL = ls[ls.length - 1], lsc = lastL ? lastL.students.map(st => score(st, lastL)).filter(x => x != null) : [];
    const latest = lastL ? { q: lastL.q, at: lastL.at, n: lsc.length, avg: lsc.length ? Math.round(lsc.reduce((a, b) => a + b, 0) / lsc.length) : null } : null;
    // confidence against mastery: green but scored low, red but scored high (the two groups worth a conversation)
    const greenLow = [], redHigh = [];
    students.forEach(s => {
      const gl = s.conf.filter(c => c.pulse === 'g' && c.score != null && c.score < 50), rh = s.conf.filter(c => c.pulse === 'r' && c.score != null && c.score >= 80);
      if (gl.length) greenLow.push({ key: s.key, name: s.name, count: gl.length, at: Math.max(...gl.map(c => c.at)), q: gl[gl.length - 1].q });
      if (rh.length) redHigh.push({ key: s.key, name: s.name, count: rh.length, at: Math.max(...rh.map(c => c.at)), q: rh[rh.length - 1].q });
    });
    const byCount = (a, b) => b.count - a.count || b.at - a.at || a.name.localeCompare(b.name); greenLow.sort(byCount); redHigh.sort(byCount);
    const withConf = [...students.values()].filter(s => s.conf.some(c => c.score != null)).length;
    return { lessons: ls, testCount: new Set(ls.filter(l => l.test).map(l => l.testId)).size, students, rows, help, watch, topIdeas, grid: { cols, rows: gridRows }, latest, greenLow, redHigh, signals: sig, withConf, nick: ls.length > 0 && ls.some(l => l.nick) };
  }

  // ---- sessions and tests: the two things a teacher clicks into on the Dashboard ----
  const mean = a => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
  const dayKey = at => { const d = new Date(at); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
  const bandCounts = vals => { const c = { not: 0, getting: 0, secure: 0 }; vals.forEach(v => { if (v != null) c[bandOf(v)]++; }); return c; };
  const topIdeas = m => [...m].map(([idea, misses]) => ({ idea, misses })).sort((a, b) => b.misses - a.misses || a.idea.localeCompare(b.idea));

  // One class's live questions on one calendar day. `lessons` may include test-derived records: they are left out here.
  function sessions(lessons, opts = {}) {
    const from = opts.from || 0, to = opts.to == null ? Infinity : opts.to, byDay = new Map();
    lessons.filter(l => !l.test && (!opts.code || l.code === opts.code) && l.at >= from && l.at <= to).sort((a, b) => a.at - b.at)
      .forEach(l => { const k = dayKey(l.at); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(l); });
    return [...byDay.entries()].map(([k, ls]) => session(k, ls)).sort((a, b) => b.at - a.at);
  }
  function session(k, ls) {
    const who = new Map(), pulse = { r: 0, y: 0, g: 0 }, all = [], ideas = new Map();
    const qs = ls.map(l => {
      const pl = { r: 0, y: 0, g: 0 }, v = [], low = [], idea = new Map();
      l.students.forEach(st => {
        const sc = score(st, l); let w = who.get(st.key); if (!w) who.set(st.key, w = { key: st.key, name: st.name, sc: [], red: 0 });
        if (st.pulse && pl[st.pulse] != null) { pl[st.pulse]++; pulse[st.pulse]++; if (st.pulse === 'r') w.red++; }
        if (sc != null) { v.push(sc); all.push(sc); w.sc.push(sc); if (sc < 50) low.push({ name: st.name, value: Math.round(sc) }); }
        if (sc != null) (st.missedIdeas || []).forEach(i => { idea.set(i, (idea.get(i) || 0) + 1); ideas.set(i, (ideas.get(i) || 0) + 1); });
      });
      return { id: l.id, q: l.q, at: l.at, kind: l.kind, model: !!l.model, tags: l.tags || [], avg: mean(v), n: v.length, pulse: pl, low: low.sort((a, b) => a.value - b.value || a.name.localeCompare(b.name)), ideas: topIdeas(idea) };
    });
    const students = [...who.values()].map(w => ({ key: w.key, name: w.name, avg: mean(w.sc), n: w.sc.length, red: w.red })).filter(x => x.avg != null || x.red)
      .sort((a, b) => (a.avg ?? 1e3) - (b.avg ?? 1e3) || b.red - a.red || a.name.localeCompare(b.name));
    return { type: 'live', id: 'live:' + k, day: k, at: ls[ls.length - 1].at, qs, students, avg: mean(all), pulse, help: students.filter(x => x.avg != null && x.avg < 50), ideas: topIdeas(ideas), bands: bandCounts(students.map(x => x.avg)) };
  }

  // One closed test, from its saved record. Only students who handed in count, and a question with no score yet is left out, never a zero.
  function testView(t) {
    const possible = t.qs.reduce((a, q) => a + (q.pts || 0), 0);
    const qs = t.qs.map((q, i) => ({ i, text: q.text, kind: q.kind, pts: q.pts, tags: q.tags || [], n: 0, pct: null }));
    const ppl = (t.students || []).map(s => {
      let earned = 0, of = 0;
      const per = qs.map((q, i) => { const p = s.done && s.per && s.per[i] != null && q.pts > 0 ? s.per[i] : null; if (p != null) { earned += p; of += q.pts; } return p; });
      return { key: s.rid || String(s.name || '').toLowerCase().trim(), name: s.name, done: !!s.done, per, earned, of, pct: of ? Math.round(100 * earned / of) : null, partial: of > 0 && of < possible };
    });
    qs.forEach((q, i) => { const g = ppl.filter(p => p.per[i] != null); q.n = g.length; q.pct = g.length && q.pts > 0 ? Math.round(100 * g.reduce((a, p) => a + p.per[i], 0) / (g.length * q.pts)) : null; });
    const byLow = (a, b) => a.pct - b.pct || a.name.localeCompare(b.name);
    const people = ppl.filter(p => p.pct != null).sort(byLow).concat(ppl.filter(p => p.pct == null).sort((a, b) => a.name.localeCompare(b.name)));
    // per skill: each student's points over that skill's questions, weakest skill first
    const sk = new Map();
    qs.forEach((q, i) => (q.tags.length ? q.tags : ['']).forEach(tg => { const key = tg ? SK.tagKey(tg) : NOTAG; if (!sk.has(key)) sk.set(key, { key, label: tg || 'Untagged', qi: [] }); sk.get(key).qi.push(i); }));
    const skills = [...sk.values()].map(o => {
      const pp = ppl.map(p => { let e = 0, f = 0; o.qi.forEach(i => { if (p.per[i] != null) { e += p.per[i]; f += qs[i].pts; } }); return f ? { key: p.key, name: p.name, pct: Math.round(100 * e / f) } : null; }).filter(Boolean).sort(byLow);
      return { key: o.key, label: o.label, questions: o.qi.length, avg: mean(pp.map(p => p.pct)), people: pp, low: pp.filter(p => p.pct < 50), bands: bandCounts(pp.map(p => p.pct)) };
    }).sort((a, b) => (a.key === NOTAG) - (b.key === NOTAG) || (a.avg ?? 1e3) - (b.avg ?? 1e3) || a.label.localeCompare(b.label));
    const bins = [0, 0, 0, 0, 0]; people.forEach(p => { if (p.pct != null) bins[Math.min(4, Math.floor(p.pct / 20))]++; });
    const scored = people.filter(p => p.pct != null);
    return { type: 'test', id: 'test:' + t.id, testId: t.id, title: t.title || 'Test', at: t.at, code: t.code, qs, people, skills, bins, possible,
      avg: mean(scored.map(p => p.pct)), handedIn: ppl.filter(p => p.done).length, total: ppl.length, notIn: ppl.filter(p => !p.done).map(p => p.name), bands: bandCounts(scored.map(p => p.pct)),
      hardest: qs.filter(q => q.pct != null).sort((a, b) => a.pct - b.pct).slice(0, 3) };
  }
  // closed tests for one class in a date range, newest first
  function testViews(tests, opts = {}) {
    const from = opts.from || 0, to = opts.to == null ? Infinity : opts.to;
    return (tests || []).filter(t => t && t.state === 'ended' && Array.isArray(t.qs) && (!opts.code || t.code === opts.code) && t.at >= from && t.at <= to).map(testView).sort((a, b) => b.at - a.at);
  }
  // the strip on a class card: "4 need help · Rock cycle 62% secure"
  function strip(lessons, code, now = Date.now()) {
    const b = build(lessons, { code, ...range('month', now) }); if (!b.lessons.length) return null;
    const top = b.rows.filter(r => r.key !== NOTAG && r.people.some(p => p.band)).sort((x, y) => y.qs.length - x.qs.length)[0];
    const pct = top ? Math.round(100 * top.counts.secure / Math.max(1, top.counts.not + top.counts.getting + top.counts.secure)) : null;
    return { help: b.help.length, tag: top ? top.label : null, secure: pct, lessons: b.lessons.length };
  }
  return { score, mastery, trendOf, fromTests, sessions, testView, testViews, band: bandOf, BAND_WORD, range, build, strip, NOTAG, CONF, MARK_SCORE };
})();
