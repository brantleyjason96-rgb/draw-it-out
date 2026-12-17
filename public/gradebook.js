// Gradebook (teacher): every test you have given to an hour, one row per student. Part B is the Draw It Out score. Part A is the Google Forms
// score, imported from a file and matched to students BY EMAIL, here on this computer. The two are simply added. You type the totals into
// Skyward yourself; the Entered tick boxes keep your place. Everything is read from, and saved to, THIS browser (IndexedDB 'tests');
// names and emails come from your class list and go nowhere else.
const sp = new URLSearchParams(location.search);
let code = currentCode((sp.get('code') || '').toUpperCase());
const main = $('#main');
// like el() in tcommon.js, but aria-* / data-* / role are attributes
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (/^(aria-|data-)|^role$/.test(k)) e.setAttribute(k, v); else e[k] = v; }
  kids.forEach(k => e.append(k)); return e;
};
const num = n => String(Math.round(n * 100) / 100);
const pct = (a, b) => (b > 0 ? Math.round(100 * a / b) + '%' : '–');
const KIND = { sort: 'Sort', pieces: 'Place it', draw: 'Draw' };
const keyOf = s => s.rid || 'n:' + String(s.name).toLowerCase();
const readyB = s => !!s && s.graded && (s.done || !!s.edited); // Part B can be counted
let recs = [], who = null, imp = null, purge = null, persisted = null; // who: a student key (one student's page); imp: the Part A import in progress; purge: the Purge screen
// a test that was never closed may simply not have its last scores yet (the server was slow): say that, not "Not handed in"
const notIn = t => (t.closed ? 'Not handed in' : 'Waiting for last scores');

// ---- what the table needs ----
function model() {
  const TM = loadTM(code), tests = recs.filter(r => r.code === code).sort((a, b) => a.at - b.at), rows = new Map();
  TM.roster.forEach((e, i) => rows.set(e.rid, { key: e.rid, name: ((e.first || '') + ' ' + (e.last || '')).trim() || e.ini || 'Student', order: i }));
  tests.forEach(t => t.students.forEach(s => { const k = keyOf(s); if (!rows.has(k)) rows.set(k, { key: k, name: s.name || 'Student', order: 1e6 }); })); // seen in a test but not on the list (any more)
  return { TM, tests, rows: [...rows.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)) };
}
const cellOf = (t, key) => t.students.find(s => keyOf(s) === key);
const possibleB = t => t.students.reduce((a, s) => Math.max(a, s.of), 0) || t.qs.reduce((a, q) => a + q.pts, 0);
const possible = t => possibleB(t) + (t.partA ? t.partA.possible : 0);
const leftOf = s => s.per.filter(p => p == null).length;
const when = t => new Date(t.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
// Everything about one student in one test: each part, and the total only when BOTH parts are in (a missing part is never counted as zero)
function calc(t, key) {
  const s = cellOf(t, key), A = t.partA, a = A ? A.scores[key] : null, aOk = !A || (!!a && a.p != null), bOk = readyB(s);
  const out = { s, a, hasA: !!A, aOk, bOk, ready: false };
  if (s && aOk && bOk) { out.ready = true; out.total = (A ? a.p : 0) + s.total; out.of = (A ? A.possible : 0) + s.of; }
  return out;
}
const totalOf = (t, key) => { const c = calc(t, key); return c.ready ? { total: c.total, of: c.of } : null; };

// ---- drawings (kept as small pictures when a test is closed) ----
const drawOf = (t, key, i) => (t.draws && t.draws[key + '|' + (i + 1)]) || null;
const hasDraws = t => !!t.draws && Object.keys(t.draws).length > 0;
const fileSafe = x => String(x).replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) || 'drawings';
function saveBlob(blob, name) { const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
function pageFor(t, name, i, key) {
  const s = cellOf(t, key), q = t.qs[i], pts = s && s.per[i] != null ? num(s.per[i]) + ' / ' + num(q.pts) : 'not scored', cm = s && s.c[i] ? 'Comment: ' + s.c[i] : '';
  return { title: name, lines: [t.title + ' · ' + when(t) + ' · ' + (t.className || ''), 'Question ' + (i + 1) + ': ' + (q.text || '(no words)'), 'Points: ' + pts + (cm ? '   ' + cm : '')], img: drawOf(t, key, i), foot: 'Draw It Out · saved ' + new Date().toISOString().slice(0, 10) };
}
function savePdf(pages, name) { if (!pages.length) return toast('There are no drawings to save here.'); saveBlob(PDFK.build(pages), name + '.pdf'); toast('Saved ' + pages.length + (pages.length === 1 ? ' page' : ' pages') + ' to your Downloads.'); }
function savePng(url, name) {
  const im = new Image(); im.onload = () => { const cv = h('canvas', { width: im.naturalWidth, height: im.naturalHeight }); cv.getContext('2d').drawImage(im, 0, 0); cv.toBlob(b => saveBlob(b, name + '.png')); }; im.src = url;
}
const drawIdx = t => t.qs.map((q, i) => q.kind === 'draw' ? i : -1).filter(i => i >= 0);
function classPdf(M, t) { // one page per drawing, question by question, students in class-list order
  const pages = []; drawIdx(t).forEach(i => M.rows.forEach(r => { if (drawOf(t, r.key, i)) pages.push(pageFor(t, r.name, i, r.key)); }));
  savePdf(pages, 'draw-it-out-' + fileSafe(t.title) + '-' + fileSafe(t.className || code) + '-drawings');
}
function studentPdf(M, key, name, tests) { // every drawing this student has in the Gradebook (or in one test), newest test first
  const pages = []; (tests || M.tests.slice().reverse()).forEach(t => drawIdx(t).forEach(i => { if (drawOf(t, key, i)) pages.push(pageFor(t, name, i, key)); }));
  savePdf(pages, 'draw-it-out-' + fileSafe(name) + '-drawings');
}

// ---- the screen ----
function render() {
  const sc = main.querySelector('.gbscroll'), sx = sc ? sc.scrollLeft : 0, sy = sc ? sc.scrollTop : 0;
  $('#totests').href = '/tests?code=' + code;
  const w = h('div', { className: 'gbwrap' });
  const tabs = h('div', { className: 'gbtabs', role: 'group', 'aria-label': 'Class hours' });
  periods.forEach(p => { const n = recs.filter(r => r.code === p.code).length; tabs.append(h('button', { type: 'button', className: p.code === code ? 'on' : '', textContent: p.name, onclick: () => { code = p.code; store.do_tcode = p.code; who = null; imp = null; purge = null; render(); } }, h('small', { textContent: n + (n === 1 ? ' test' : ' tests') }))); });
  w.append(tabs);
  const M = model();
  if (!imp && !who && !purge) w.append(safeRow());
  if (purge) w.append(purgePage(M)); else if (imp) w.append(importPage(M)); else if (who) w.append(studentPage(M, who)); else if (!M.tests.length) w.append(emptyCard()); else { w.append(todoCard(M)); w.append(grid(M)); }
  main.replaceChildren(w);
  const ns = main.querySelector('.gbscroll'); if (ns) { ns.scrollLeft = sx; ns.scrollTop = sy; }
}
const emptyCard = () => h('div', { className: 'tcard' }, h('h2', { textContent: 'No tests for this hour yet' }),
  h('p', { className: 'tnote', textContent: 'When you give a test with the Tests button on the class screen, each student\'s Part B score appears here when the test is graded. Scores are kept in this browser.' }),
  h('div', {}, h('a', { className: 'b pri', href: '/tests?code=' + code, textContent: 'Give a test', style: 'text-decoration:none' })));
const chip = (txt, cls) => h('span', { className: 'schip' + (cls ? ' ' + cls : ''), textContent: txt });

// ---- the newest test's to-do card: what is left to do, in order. It is the first thing on the page. ----
const clock = ms => new Date(ms).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
function todoCard(M) {
  const t = M.tests[M.tests.length - 1], n = t.students.length, handed = t.students.filter(s => s.done).length;
  const rd = M.rows.filter(r => totalOf(t, r.key)), en = rd.filter(r => t.entered[r.key]).length, notReady = M.rows.filter(r => cellOf(t, r.key)).length - rd.length;
  const item = (ok, kids) => h('li', { className: 'td-i' + (ok ? ' ok' : '') }, h('span', { className: 'td-m', 'aria-hidden': 'true', textContent: ok ? '✓' : '○' }), h('span', { className: 'td-t' }, ...kids));
  const act = (label, fn, pri) => h('button', { className: 'b sm' + (pri ? ' pri' : ''), type: 'button', textContent: label, onclick: fn });
  const strong = x => h('b', { textContent: x }), mut = x => h('span', { className: 'td-s', textContent: ' ' + x });
  const done = t.pending && !t.closed ? item(false, [strong('Saved, waiting for the last scores.'), mut('The server was slow when this test was closed. What is saved here is from ' + clock(t.saved) + ' (' + handed + ' of ' + n + ' handed in). Open the Tests page: it asks the server again and finishes the save.')])
    : !t.closed && t.state !== 'ended' ? item(false, [strong('This test did not finish.'), mut('The scores here are what the Tests page last saw, at ' + clock(t.saved) + ' (' + handed + ' of ' + n + ' handed in). Open the Tests page to finish it.')])
    : item(true, [t.closed ? 'Test closed. Scores are saved on this computer.' : 'Test ended. Scores are saved on this computer.', mut(handed + ' of ' + n + ' handed in' + (t.closed ? '' : '. It can still be closed from the Tests page.'))]);
  const list = h('ul', { className: 'td-l' }, done,
    t.partA ? item(true, ['Part A added.', mut(Object.values(t.partA.scores).filter(v => v.p != null).length + ' scores from ' + t.partA.source)]) : item(false, [strong('Add Part A'), mut('from the Google Form (optional). Without it, the total is Part B only.')]),
    item(rd.length > 0 && en === rd.length, [strong('Enter totals in Skyward'), mut(en + ' of ' + rd.length + ' entered' + (notReady > 0 ? ' · ' + notReady + ' not ready yet' : ''))]));
  const acts = (li, ...b) => { const x = h('span', { className: 'td-a' }, ...b); li.append(x); };
  const lis = list.children;
  if (!t.closed) acts(lis[0], h('a', { className: 'b sm', href: '/tests?code=' + code, textContent: 'Open the Tests page', style: 'text-decoration:none' }));
  if (t.closed) acts(lis[0], act('Backup file', () => downloadTestJson(t)));
  acts(lis[1], act(t.partA ? 'Change' : 'Import file…', () => { imp = newImport(t); render(); scrollTo(0, 0); }, !t.partA));
  acts(lis[2], act('Copy totals', () => copyColumn(M, t)), act('Download this hour (CSV)', () => downloadGrid(M)));
  return h('section', { className: 'todo', 'aria-label': 'To do for ' + t.title }, h('h2', { textContent: 'To do for ' + t.title }), h('div', { className: 'td-sub', textContent: when(t) + ' · ' + (t.partA ? 'Part A + B' : 'Part B') + ' · ' + num(possible(t)) + ' points' }), list);
}

function grid(M) {
  const wrap = h('div', { style: 'display:flex;flex-direction:column;gap:12px' });
  let nReady = 0, nEnt = 0; M.tests.forEach(t => M.rows.forEach(r => { if (totalOf(t, r.key)) { nReady++; if (t.entered[r.key]) nEnt++; } }));
  wrap.append(h('div', { className: 'trow sp' }, h('div', { className: 'tnote', textContent: nReady + ' totals ready to type into Skyward · ' + nEnt + ' entered. A total shows only when every part is in: all questions scored, handed in, and Part A imported if you imported one.' })));
  const head = h('tr', {}, h('th', { className: 'sn', textContent: 'Student' }));
  M.tests.forEach(t => {
    const rd = M.rows.filter(r => totalOf(t, r.key)), en = rd.filter(r => t.entered[r.key]).length;
    head.append(h('th', { className: 'tcol' + (t.partA ? ' wide' : '') }, h('span', { className: 'tc', textContent: t.title, title: t.title }),
      h('span', { className: 'ts', textContent: when(t) + ' · ' + (t.partA ? 'Part A + B · ' : 'Part B · ') + num(possible(t)) + ' pts' }),
      h('span', { className: 'ts', textContent: rd.length + ' ready · ' + en + ' entered' }),
      ...(t.partA ? [h('span', { className: 'ts', textContent: 'Part A: ' + Object.values(t.partA.scores).filter(v => v.p != null).length + ' scores from ' + t.partA.source })] : []),
      h('div', { className: 'tact' }, h('button', { className: 'b sm', type: 'button', textContent: t.partA ? 'Part A…' : 'Import Part A', title: 'Add the Google Forms score from a file (matched by email, read on this computer)', onclick: () => { imp = newImport(t); render(); scrollTo(0, 0); } }),
        ...(hasDraws(t) ? [h('button', { className: 'b sm', type: 'button', textContent: 'Drawings (PDF)', title: 'One PDF with every student\'s drawing for this test, a page each', onclick: () => classPdf(M, t) })] : []),
        h('button', { className: 'b sm', type: 'button', textContent: 'Copy totals', title: 'Copies each student\'s total in class-list order, one per line, to paste into a spreadsheet', onclick: () => copyColumn(M, t) }),
        h('button', { className: 'b sm ter danger', type: 'button', textContent: 'Remove', title: 'Delete this test from the Gradebook', onclick: () => removeTest(t) }))));
  });
  head.append(h('th', { className: 'ov', textContent: 'Overall' }));
  const body = h('tbody');
  M.rows.forEach(r => {
    const tr = h('tr', {}, h('td', { className: 'sn' }, h('button', { className: 'nm', type: 'button', textContent: r.name, title: 'Open ' + r.name + '\'s page', onclick: () => { who = r.key; render(); scrollTo(0, 0); } })));
    let ap = 0, ao = 0;
    M.tests.forEach(t => {
      const c = calc(t, r.key), td = h('td', {});
      if (!c.s && !c.hasA) td.append(h('span', { className: 'dash', textContent: '–', title: 'Not in this test' }));
      else {
        const parts = h('div', { className: 'cell' });
        if (c.hasA) parts.append(h('div', { className: 'ln' }, h('span', { className: 'lb', textContent: 'A' }), c.aOk ? h('span', { textContent: num(c.a.p) + ' / ' + num(t.partA.possible) }) : chip(c.a && c.a.s === 'Not done' ? 'Part A not done' : 'Missing Part A', 'warn')));
        if (c.hasA || !c.bOk) parts.append(h('div', { className: 'ln' }, ...(c.hasA ? [h('span', { className: 'lb', textContent: 'B' })] : []), c.bOk ? h('span', { textContent: num(c.s.total) + ' / ' + num(c.s.of) }) : !c.s ? chip('No Part B', 'off') : !c.s.done && !c.s.edited ? chip(notIn(t), t.closed ? 'off' : 'warn') : chip('Grading: ' + leftOf(c.s) + ' left', 'warn')));
        if (c.ready) {
          ap += c.total; ao += c.of;
          const k = r.key, on = !!t.entered[k]; td.classList.toggle('entd', on);
          const cb = h('input', { type: 'checkbox', checked: on, id: 'e' + t.id + k, 'aria-label': 'Entered in Skyward: ' + r.name + ', ' + t.title, onchange: e => { if (e.target.checked) t.entered[k] = true; else delete t.entered[k]; testPut(t); render(); } });
          parts.append(h('span', { className: 'big' }, (c.hasA ? 'Total ' : '') + num(c.total) + ' / ' + num(c.of), h('small', { textContent: pct(c.total, c.of) })), h('label', { className: 'ent', htmlFor: cb.id }, cb, 'Entered'));
        }
        td.append(parts);
      }
      tr.append(td);
    });
    tr.append(h('td', { className: 'ov', textContent: ao ? num(ap) + ' / ' + num(ao) + ' · ' + pct(ap, ao) : '–' }));
    body.append(tr);
  });
  const foot = h('tr', {}, h('td', { className: 'sn', textContent: 'Class average' }));
  M.tests.forEach(t => { const rd = M.rows.map(r => totalOf(t, r.key)).filter(Boolean), avg = rd.length ? rd.reduce((a, x) => a + x.total, 0) / rd.length : 0; foot.append(h('td', { textContent: rd.length ? num(avg) + ' / ' + num(possible(t)) + ' · ' + pct(avg, possible(t)) : '–', title: rd.length + ' finished totals' })); });
  foot.append(h('td', { className: 'ov' }));
  wrap.append(h('div', { className: 'gbscroll' }, h('table', { className: 'gbt' }, h('thead', {}, head), body, h('tfoot', {}, foot))));
  return wrap;
}

// ---- one student ----
function studentPage(M, key) {
  const row = M.rows.find(r => r.key === key), box = h('div', { className: 'twrap' });
  if (!row) { who = null; return h('div'); }
  box.append(h('div', { className: 'thead' }, h('h2', { textContent: row.name }), h('button', { className: 'b', type: 'button', textContent: 'Back to the hour', onclick: () => { who = null; render(); } })));
  const sum = h('div', { className: 'tnote' }); box.append(sum);
  if (M.tests.some(t => drawIdx(t).some(i => drawOf(t, key, i)))) box.append(h('div', { className: 'trow' }, h('button', { className: 'b', type: 'button', textContent: 'Save all drawings (PDF)', onclick: () => studentPdf(M, key, row.name) }), h('span', { className: 'tnote', style: 'padding:0;background:none', textContent: 'For a conference or a grade question. Saved to your Downloads.' })));
  let any = false;
  const upd = () => { let a = 0, b = 0; M.tests.forEach(t => { const x = totalOf(t, key); if (x) { a += x.total; b += x.of; } }); sum.textContent = b ? 'All finished tests together: ' + num(a) + ' of ' + num(b) + ' points (' + pct(a, b) + ').' : 'No finished totals yet.'; };
  M.tests.slice().reverse().forEach(t => {
    const s = cellOf(t, key), a = t.partA && t.partA.scores[key]; if (!s && !a) return; any = true;
    const card = h('div', { className: 'tcard' }), tot = h('span', { className: 'big' });
    const paint = () => { const c = calc(t, key); tot.textContent = c.ready ? num(c.total) + ' / ' + num(c.of) : !c.aOk ? 'Missing Part A' : !s ? 'No Part B' : !s.done && !s.edited ? notIn(t) : 'Grading: ' + leftOf(s) + ' left'; };
    paint(); card.append(h('div', { className: 'trow sp' }, h('div', {}, h('b', { textContent: t.title }), h('div', { className: 'tnote', style: 'padding:0;background:none', textContent: when(t) + (t.partA ? ' · Part A + Part B' : ' · Part B') })), tot));
    const stale = () => { delete t.entered[key]; }; // the number you typed into Skyward has changed
    if (t.partA) {
      const inp = h('input', { className: 'inp pts', type: 'number', min: 0, step: 0.5, value: a && a.p != null ? a.p : '', 'aria-label': 'Part A points in ' + t.title });
      inp.onchange = () => { const v = inp.value === '' ? null : Math.max(0, Math.round(+inp.value * 2) / 2); const ok = Number.isFinite(v); t.partA.scores[key] = { p: ok ? v : null, s: (a && a.s) || '' }; inp.value = ok ? v : ''; stale(); testPut(t); paint(); upd(); };
      card.append(h('div', { className: 'sp-q' }, h('span', { className: 'kchip auto', textContent: 'Part A' }), h('span', { textContent: 'Google Forms (' + t.partA.source + ')' + (a && a.s === 'Not done' ? ' · marked not done' : '') }), h('label', { className: 'trow', style: 'gap:6px' }, inp, ' / ' + num(t.partA.possible))));
    }
    if (s) t.qs.forEach((q, i) => {
      const inp = h('input', { className: 'inp pts', type: 'number', min: 0, max: q.pts, step: 0.5, value: s.per[i] == null ? '' : s.per[i], 'aria-label': 'Points for question ' + (i + 1) + ' in ' + t.title });
      inp.onchange = () => {
        const v = inp.value === '' ? null : Math.min(q.pts, Math.max(0, Math.round(+inp.value * 2) / 2));
        s.per[i] = Number.isFinite(v) ? v : null; inp.value = s.per[i] == null ? '' : s.per[i];
        s.total = s.per.reduce((x, p) => x + (p || 0), 0); s.graded = s.per.every(p => p != null); s.edited = true; // an edit here is yours: the record keeps the new points
        stale(); testPut(t); paint(); upd();
      };
      card.append(h('div', { className: 'sp-q' }, h('span', { className: 'kchip ' + (q.kind === 'draw' ? 'draw' : 'auto'), textContent: 'Q' + (i + 1) + ' ' + KIND[q.kind] }), h('span', { textContent: q.text || '(no words)' }), h('label', { className: 'trow', style: 'gap:6px' }, inp, ' / ' + num(q.pts)),
        ...(s.c[i] ? [h('div', { className: 'cm', textContent: 'Your comment: ' + s.c[i] })] : [])));
      const url = q.kind === 'draw' ? drawOf(t, key, i) : null;
      if (url) card.append(h('div', { className: 'dthumb' }, h('img', { src: url, alt: 'Drawing by ' + row.name + ' for question ' + (i + 1) }), h('div', { className: 'trow' }, h('button', { className: 'b sm', type: 'button', textContent: 'Save picture (PNG)', onclick: () => savePng(url, 'draw-it-out-' + fileSafe(row.name) + '-' + fileSafe(t.title) + '-q' + (i + 1)) }))));
    });
    box.append(card);
  });
  if (!any) box.append(h('p', { className: 'empty', textContent: 'This student is not in any test yet.' }));
  box.append(h('p', { className: 'tnote', textContent: 'You can change points here (for example after a conference). Totals update everywhere, and the Entered tick for that test is cleared so you re-enter it. Drawings are not kept after a test is closed.' }));
  upd(); return box;
}


// ---- keeping scores safe: the protection line, Restore from a file, and Purge ----
// Nothing here ever deletes by itself. Purge deletes only the tests you tick, after you have a backup, and only the saved results (not class lists or question sets).
function safeRow() {
  const row = h('div', { className: 'tsafe' }, chip(persisted ? 'Scores protected on this computer' : 'The browser may clear saved scores: keep a backup file', persisted ? 'good' : 'warn'));
  const file = h('input', { type: 'file', accept: '.json,application/json', multiple: true, hidden: true, onchange: async e => {
    let n = 0, bad = 0; for (const f of e.target.files) { const k = await restoreTestFile(await f.text()); if (k < 0) bad++; else n += k; }
    e.target.value = ''; toast(n ? 'Restored ' + n + (n === 1 ? ' test.' : ' tests.') : bad ? 'That is not a Draw It Out backup file.' : 'Nothing new: those tests are already here.'); reload();
  } });
  row.append(h('button', { className: 'b sm', type: 'button', textContent: 'Restore from a file…', title: 'Add back tests from a backup file saved when a test was closed', onclick: () => file.click() }), file,
    h('button', { className: 'b sm ter danger', type: 'button', textContent: 'Purge scores…', title: 'Delete finished tests from this computer, after a backup', onclick: () => { purge = { sel: new Set(), backed: false }; render(); scrollTo(0, 0); } }));
  return row;
}
const readyNotEntered = (t, M) => M.rows.filter(r => totalOf(t, r.key) && !t.entered[r.key]).length;
function purgePage(M) {
  const box = h('div', { className: 'twrap' }), tests = recs.filter(r => r.code === code).sort((a, b) => b.at - a.at);
  box.append(h('div', { className: 'thead' }, h('h2', { textContent: 'Purge saved scores' }), h('button', { className: 'b', type: 'button', textContent: 'Back to the Gradebook', onclick: () => { purge = null; render(); } })));
  const card = h('div', { className: 'tcard' }); box.append(card);
  card.append(h('p', { className: 'tnote', textContent: 'Purging deletes the saved scores of the tests you tick from this computer, for good: points, Part A, drawings and the Entered ticks. Class lists, question sets and lesson history are not touched. Download a backup first; it can be put back with Restore from a file.' }));
  if (!tests.length) { card.append(h('p', { className: 'empty', textContent: 'No saved tests for this hour.' })); return box; }
  const list = h('div', { className: 'qpick' }), sum = h('div', { className: 'tnote', id: 'psum' }), warn = h('div', { className: 'tnote warn', hidden: true });
  const boxes = new Map();
  tests.forEach(t => {
    const rd = M.rows.filter(r => totalOf(t, r.key)).length, en = M.rows.filter(r => totalOf(t, r.key) && t.entered[r.key]).length;
    const cb = h('input', { type: 'checkbox', id: 'pg' + t.id, checked: purge.sel.has(t.id), 'aria-label': 'Purge ' + t.title, onchange: e => { e.target.checked ? purge.sel.add(t.id) : purge.sel.delete(t.id); purge.backed = false; upd(); } }); boxes.set(t.id, cb);
    list.append(h('label', { className: 'qp', htmlFor: cb.id }, cb, h('div', { className: 'qx', textContent: t.title + ' · ' + new Date(t.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) + ' · ' + t.students.length + ' students' }),
      chip(t.closed ? 'Closed' : t.pending ? 'Waiting for last scores' : 'Not closed', t.closed ? 'good' : 'warn'), h('span', { className: 'tnote', style: 'padding:0;background:none', textContent: en + ' of ' + rd + ' entered' })));
  });
  const days = h('select', { className: 'inp', 'aria-label': 'Older than', style: 'max-width:160px' }, ...[14, 30, 60, 90, 180].map(d => h('option', { value: d, textContent: 'older than ' + d + ' days', selected: d === 30 })));
  card.append(h('div', { className: 'trow' },
    h('button', { className: 'b sm', type: 'button', textContent: 'Tick all', onclick: () => { tests.forEach(t => { purge.sel.add(t.id); boxes.get(t.id).checked = true; }); purge.backed = false; upd(); } }),
    h('button', { className: 'b sm', type: 'button', textContent: 'Tick none', onclick: () => { purge.sel.clear(); boxes.forEach(c => (c.checked = false)); purge.backed = false; upd(); } }),
    days, h('button', { className: 'b sm', type: 'button', textContent: 'Tick those', onclick: () => { const lim = Date.now() - +days.value * 864e5; tests.forEach(t => { if (t.at < lim) { purge.sel.add(t.id); boxes.get(t.id).checked = true; } }); purge.backed = false; upd(); } })), list, sum, warn);
  const own = h('input', { type: 'checkbox', id: 'pown', onchange: upd }), pbk = h('span', { id: 'pbk', className: 'tnote', style: 'padding:0;background:none' });
  const bk = h('button', { className: 'b', type: 'button', textContent: 'Download a backup of the ticked tests', onclick: () => {
    const sel = tests.filter(t => purge.sel.has(t.id)); if (!sel.length) return;
    saveBlobFile(JSON.stringify({ doi: 'tests', v: 1, tests: sel }), 'application/json', 'draw-it-out-scores-backup-' + code + '-' + new Date().toISOString().slice(0, 10) + '.json'); purge.backed = true; upd();
  } });
  const typed = h('input', { className: 'inp', id: 'ptype', placeholder: 'Type PURGE', autocomplete: 'off', style: 'max-width:180px', oninput: () => upd(), 'aria-label': 'Type PURGE to confirm' });
  const go = h('button', { className: 'b pri danger', type: 'button', textContent: 'Purge ticked tests', disabled: true, onclick: async () => {
    const ids = [...purge.sel]; go.disabled = true; const n = await purgeTests(ids); purge = null; toast('Purged ' + n + (n === 1 ? ' test' : ' tests') + ' from this computer.'); reload();
  } });
  card.append(h('div', { className: 'trow' }, bk, pbk),
    h('label', { className: 'trow', htmlFor: 'pown', style: 'gap:8px' }, own, 'I already have a copy of these scores (a CSV, a backup file, or Skyward).'),
    h('div', { className: 'trow' }, h('label', { htmlFor: 'ptype', textContent: 'To confirm:' }), typed, go));
  function upd() {
    const sel = tests.filter(t => purge.sel.has(t.id)), n = sel.length;
    const unent = sel.reduce((a, t) => a + readyNotEntered(t, M), 0), open = sel.filter(t => !t.closed).length;
    sum.textContent = n ? n + (n === 1 ? ' test' : ' tests') + ' ticked · ' + sel.reduce((a, t) => a + t.students.length, 0) + ' student records' : 'Tick the tests to purge.';
    warn.hidden = !(unent || open); warn.textContent = [unent && unent + ' total' + (unent === 1 ? ' is' : 's are') + ' not ticked Entered in Skyward yet.', open && open + (open === 1 ? ' test was' : ' tests were') + ' never closed, so its scores may be incomplete.'].filter(Boolean).join(' ');
    pbk.textContent = purge.backed ? 'Backup downloaded.' : '';
    go.disabled = !n || !(purge.backed || own.checked) || typed.value.trim().toUpperCase() !== 'PURGE';
  }
  upd(); return box;
}

// ---- Part A import ----
// A Google Forms results file has Email Address + Score ("8 / 10"). A Google Classroom grades file has Email Address + Grade + Assignment State
// (its Grade column is empty until the Form's scores have been imported into Classroom). Rows are matched to students by email.
function csvRows(text) {
  const rows = []; let row = [], cur = '', q = false; text = String(text).replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  row.push(cur); rows.push(row);
  return rows.map(r => r.map(x => x.trim())).filter(r => r.some(x => x));
}
// one score cell: "8 / 10", "85%", "8" or something that is not a score at all ("Done")
function parseScore(raw) {
  const t = String(raw == null ? '' : raw).trim(); if (!t) return null;
  let m = t.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/); if (m) return { p: +m[1], of: +m[2] };
  m = t.match(/^(\d+(?:\.\d+)?)\s*%$/); if (m) return { pct: +m[1] };
  m = t.match(/^\d+(?:\.\d+)?$/); if (m) return { p: +t };
  return null;
}
const letters = s => String(s || '').toLowerCase().replace(/[^a-z]/g, '');
// School emails look like: two digits, part of the last name, the first initial. A guess for one student, always shown for you to check.
function suggest(email, cands) {
  const rest = email.split('@')[0].toLowerCase().replace(/^\d+/, ''); if (rest.length < 3) return null;
  const nm = rest.slice(0, -1), fi = rest.slice(-1), hit = cands.filter(e => letters(e.last).startsWith(nm) && letters(e.first).startsWith(fi));
  return hit.length === 1 ? hit[0] : null;
}
const newImport = t => ({ t, file: '', list: null, emailCol: -1, scoreCol: -1, stateCol: -1, timeCol: -1, possible: '', msg: '', remember: true, pick: {} });
function readImport(text) {
  const rows = csvRows(text); imp.msg = ''; imp.list = null; imp.pick = {};
  if (rows.length < 2) { imp.msg = 'That file has no rows. Choose the Google Forms results file or the Classroom grades file (a CSV).'; return render(); }
  const head = rows[0].map(x => x.toLowerCase()), find = re => head.findIndex(x => re.test(x));
  imp.cols = rows[0]; imp.data = rows.slice(1);
  imp.emailCol = find(/e-?mail/); imp.stateCol = find(/assignment state|^state$|status/); imp.timeCol = find(/timestamp|submitted|turned in/);
  // the score column: a "Grade" or "Score" column that actually has something in it
  const cand = head.map((x, i) => (/^(grade|score|points|total score)/.test(x) ? i : -1)).filter(i => i >= 0), filled = cand.filter(i => imp.data.some(r => parseScore(r[i])));
  imp.scoreCol = filled.length ? filled[0] : (cand.length ? cand[0] : -1);
  imp.noScores = !filled.length;
  const ofs = {}; imp.data.forEach(r => { const s = imp.scoreCol >= 0 ? parseScore(r[imp.scoreCol]) : null; if (s && s.of) ofs[s.of] = (ofs[s.of] || 0) + 1; });
  const best = Object.keys(ofs).sort((a, b) => ofs[b] - ofs[a])[0]; imp.possible = best ? best : (imp.t.partA ? String(imp.t.partA.possible) : '');
  imp.source = imp.scoreCol >= 0 && /^score/.test(head[imp.scoreCol]) ? 'Forms' : 'Classroom';
  mapRows(); render();
}
// each distinct email once (the latest, if a student sent the Form twice), matched to the class list
function mapRows() {
  const M = model(), roster = M.TM.roster, byEmail = new Map(roster.filter(e => e.email).map(e => [e.email, e]));
  const free = roster.filter(e => !e.email), latest = new Map(); let dups = 0;
  imp.data.forEach(r => {
    const em = cleanEmail(r[imp.emailCol]); if (!em) return;
    const prev = latest.get(em); if (prev) { dups++; if (imp.timeCol >= 0 && String(prev[imp.timeCol]) > String(r[imp.timeCol])) return; }
    latest.set(em, r);
  });
  imp.dups = dups; imp.list = [...latest.entries()].map(([em, r]) => {
    const raw = imp.scoreCol >= 0 ? r[imp.scoreCol] : '', sc = parseScore(raw), st = imp.stateCol >= 0 ? r[imp.stateCol] : '';
    const m = byEmail.get(em) || null, sug = m ? null : suggest(em, free);
    if (!(em in imp.pick)) imp.pick[em] = m ? m.rid : sug ? sug.rid : '';
    return { em, raw, sc, st: /not done|missing/i.test(st) ? 'Not done' : /done|turned in|returned/i.test(st) ? 'Done' : '', how: m ? 'matched' : sug ? 'suggested' : 'none' };
  });
  imp.badEmails = imp.data.filter(r => !cleanEmail(r[imp.emailCol])).length;
}
function importPage(M) {
  const t = imp.t, box = h('div', { className: 'twrap' });
  box.append(h('div', { className: 'thead' }, h('div', {}, h('h2', { textContent: 'Part A for ' + t.title }), h('div', { className: 'tnote', style: 'padding:0;background:none', textContent: 'Part B is ' + num(possibleB(t)) + ' points. Part A is added to it.' })),
    h('button', { className: 'b', type: 'button', textContent: 'Cancel', onclick: () => { imp = null; render(); } })));
  box.append(h('div', { className: 'tnote', textContent: 'Choose the results file from your Google Form (Responses, then Download responses as .csv) or the grades file from Google Classroom. The file is read on this computer and matched to your class list by email. Nothing is uploaded.' }));
  const file = h('input', { type: 'file', accept: '.csv,text/csv', id: 'pafile', 'aria-label': 'Part A results file' });
  file.onchange = async e => { const f = e.target.files[0]; if (!f) return; imp.file = f.name; readImport(await f.text()); };
  box.append(h('div', { className: 'tcard' }, h('label', { htmlFor: 'pafile', className: 'lb', textContent: 'Results file (CSV)' }), file, ...(imp.msg ? [h('div', { className: 'tnote bad', textContent: imp.msg })] : [])));
  if (!imp.list) return box;
  const card = h('div', { className: 'tcard' }); box.append(card);
  if (imp.emailCol < 0) { card.append(h('div', { className: 'tnote bad', textContent: 'There is no email column in that file, so students cannot be matched. In Google Forms, turn on "Collect email addresses" (Settings, Responses) for the next test. For this one, choose the Classroom grades file instead, or type Part A on each student\'s page.' })); return box; }
  if (imp.noScores) { card.append(h('div', { className: 'tnote bad', textContent: 'That file has no scores in it (the ' + (imp.scoreCol >= 0 ? '"' + imp.cols[imp.scoreCol] + '"' : 'Grade') + ' column is empty). Google Classroom only fills Grade after the Form\'s scores are imported into the assignment. Use the Form\'s own responses file (it has a Score column), or import the grades into Classroom first.' })); return box; }
  const matched = imp.list.filter(x => imp.pick[x.em]);
  card.append(h('p', { textContent: 'Found ' + imp.list.length + ' students in "' + imp.file + '" (email: ' + imp.cols[imp.emailCol] + ', score: ' + imp.cols[imp.scoreCol] + '). ' + matched.length + ' are matched to your class list.' + (imp.dups ? ' ' + imp.dups + (imp.dups === 1 ? ' student sent it twice; the latest is used.' : ' repeats; the latest of each student is used.') : '') + (imp.badEmails ? ' ' + imp.badEmails + (imp.badEmails === 1 ? ' row has' : ' rows have') + ' no valid email and ' + (imp.badEmails === 1 ? 'is' : 'are') + ' skipped.' : '') }));
  const pts = h('input', { className: 'inp', type: 'number', min: 1, max: 1000, step: 0.5, value: imp.possible, id: 'papts', style: 'max-width:140px', oninput: e => { imp.possible = e.target.value; refreshBtn(); } });
  card.append(h('div', { className: 'tfield' }, h('label', { htmlFor: 'papts', textContent: 'Points possible on Part A' }), pts, h('span', { className: 'ts', textContent: 'Filled in from the file when it says "8 / 10". Percent scores are turned into points with this number.' })));
  const roster = M.TM.roster, tb = h('tbody'), nameOf = e => ((e.first || '') + ' ' + (e.last || '')).trim() || e.ini || 'Student';
  imp.list.forEach(x => {
    const sel = h('select', { className: 'inp', 'aria-label': 'Student for ' + x.em });
    sel.append(h('option', { value: '', textContent: '— skip this row —' })); roster.forEach(e => sel.append(h('option', { value: e.rid, textContent: nameOf(e), selected: imp.pick[x.em] === e.rid })));
    sel.onchange = () => { imp.pick[x.em] = sel.value; refreshBtn(); };
    const scoreTxt = x.sc ? (x.sc.p != null ? num(x.sc.p) + (x.sc.of ? ' / ' + num(x.sc.of) : '') : x.sc.pct + '%') : (x.st || x.raw || 'No score');
    tb.append(h('tr', {}, h('td', { textContent: x.em }), h('td', { className: 'n' + (x.sc ? '' : ' miss'), textContent: scoreTxt }), h('td', {}, sel), h('td', {}, x.how === 'matched' ? chip('Matched', 'good') : x.how === 'suggested' ? chip('Check', 'warn') : chip('No match', 'off'))));
  });
  card.append(h('div', { className: 'gbscroll', style: 'max-height:420px' }, h('table', { className: 'ttable' }, h('thead', {}, h('tr', {}, h('th', { textContent: 'Email in the file' }), h('th', { className: 'n', textContent: 'Part A' }), h('th', { textContent: 'Student on your class list' }), h('th', { textContent: '' }))), tb)));
  if (imp.list.some(x => x.how === 'suggested')) card.append(h('div', { className: 'tnote warn', textContent: '"Check" rows are guesses from the email (two digits, part of the last name, the first initial). Look at each before you import.' }));
  const none = h('div', { id: 'pamiss' }); card.append(none);
  const rem = h('input', { type: 'checkbox', id: 'parem', checked: imp.remember, onchange: e => (imp.remember = e.target.checked) });
  card.append(h('label', { className: 'trow', htmlFor: 'parem', style: 'gap:8px' }, rem, 'Remember these emails on my class list (this computer only), so next time students match by themselves.'));
  const sum = h('span', { className: 'tnote' }), go = h('button', { className: 'b pri big', type: 'button', textContent: 'Import Part A', onclick: doImport });
  card.append(h('div', { className: 'trow sp' }, sum, go));
  function refreshBtn() {
    const m = imp.list.filter(x => imp.pick[x.em]), p = +imp.possible, seen = {}; let twice = 0;
    m.forEach(x => { seen[imp.pick[x.em]] = (seen[imp.pick[x.em]] || 0) + 1; if (seen[imp.pick[x.em]] === 2) twice++; });
    const lf = roster.filter(e => !m.some(x => imp.pick[x.em] === e.rid));
    none.replaceChildren(...(lf.length ? [h('div', { className: 'tnote', textContent: lf.length + ' on your class list are not in the file, so their Part A stays blank: ' + lf.slice(0, 12).map(nameOf).join(', ') + (lf.length > 12 ? '…' : '') })] : []));
    const over = p > 0 ? m.filter(x => x.sc && (x.sc.p != null ? x.sc.p : x.sc.pct * p / 100) > p).length : 0;
    sum.textContent = m.length + ' will be imported' + (twice ? ' · ' + twice + ' students are picked for two rows (the later row is used)' : '') + (over ? ' · ' + over + ' score(s) are higher than the points possible' : '') + (p > 0 ? '' : ' · enter the points possible');
    go.disabled = !m.length || !(p > 0);
  }
  refreshBtn(); return box;
}
async function doImport() {
  const t = imp.t, M = model(), p = +imp.possible; if (!(p > 0)) return;
  const scores = {}, roster = M.TM.roster; let n = 0;
  imp.list.forEach(x => {
    const rid = imp.pick[x.em]; if (!rid) return;
    let pts = null; if (x.sc) pts = x.sc.p != null ? x.sc.p : Math.round(x.sc.pct * p / 100 * 2) / 2; // a percent becomes points out of Part A's total
    scores[rid] = { p: pts, s: x.st }; n++;
  });
  if (t.partA || Object.keys(t.entered).length) { if (!await ask('Part A changes every total for this test, so the Entered ticks for it will be cleared. Your Part B points are not touched.', { title: 'Import Part A for ' + t.title + '?', ok: 'Import', cancel: 'Cancel' })) return; }
  if (imp.remember) { imp.list.forEach(x => { const rid = imp.pick[x.em], e = rid && roster.find(y => y.rid === rid); if (e && e.email !== x.em) e.email = x.em; }); saveTM(code, M.TM); }
  t.partA = { possible: p, source: imp.source, at: Date.now(), scores }; t.entered = {};
  await testPut(t); imp = null; render(); toast('Part A imported for ' + n + ' students. Totals are Part A plus Part B.');
}

// ---- actions ----
function copyColumn(M, t) {
  const lines = M.rows.map(r => { const x = totalOf(t, r.key); return x ? num(x.total) : ''; });
  const done = () => toast('Copied ' + lines.filter(Boolean).length + ' totals in class-list order. Blank lines are students who are not ready.');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(lines.join('\n')).then(done, () => toast('Could not copy. Use Download this hour (CSV) instead.'));
  else toast('Could not copy. Use Download this hour (CSV) instead.');
}
async function removeTest(t) {
  if (!await ask('"' + t.title + '" and every score in it, Part A included, will be deleted from this browser. A CSV you saved earlier is not affected.', { title: 'Remove this test?', ok: 'Remove', cancel: 'Keep', danger: true })) return;
  await testDelete(t.id); recs = recs.filter(r => r.id !== t.id); render();
}
function downloadGrid(M) {
  const per = periodOf(code), head = ['Student'];
  M.tests.forEach(t => { const lab = t.title + ' (' + when(t) + ')'; if (t.partA) head.push(lab + ' Part A /' + num(t.partA.possible), lab + ' Part B /' + num(possibleB(t)), lab + ' Total /' + num(possible(t))); else head.push(lab + ' Part B /' + num(possibleB(t))); });
  // standards: each question's tags. One column per question (standards in the header), then one percent column per standard.
  const qText = q => String(q.text || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const stdOf = t => t.qs.map(q => SK.cleanTags(q.tags || []).tags);
  const stdCols = M.tests.map(t => {
    const by = new Map(); stdOf(t).forEach((tg, i) => tg.forEach(x => { const k = SK.tagKey(x); if (!by.has(k)) by.set(k, { label: x, qi: [] }); by.get(k).qi.push(i); }));
    return [...by.values()];
  });
  M.tests.forEach((t, ti) => {
    const lab = t.title + ' (' + when(t) + ')', sd = stdOf(t);
    t.qs.forEach((q, i) => { const tx = qText(q); head.push(lab + ' Q' + (i + 1) + (tx ? ': ' + (tx.length > 90 ? tx.slice(0, 90).trim() + '...' : tx) : '') + ' [' + (sd[i].length ? sd[i].join('; ') : 'no standard') + '] /' + num(q.pts)); });
    stdCols[ti].forEach(c => head.push(lab + ' Standard ' + c.label + ' % (Q' + c.qi.map(i => i + 1).join(', Q') + ')'));
  });
  const out = [['Draw It Out: gradebook'], ['Class', per ? per.name + ' (' + code + ')' : code], ['Saved', new Date().toISOString().slice(0, 10)], [], ['Question key'], ['Test', 'Question', 'Points', 'Standards', 'Question text']];
  M.tests.forEach((t, ti) => { const sd = stdOf(t); t.qs.forEach((q, i) => out.push([t.title + ' (' + when(t) + ')', 'Q' + (i + 1), num(q.pts), sd[i].join('; ') || 'no standard', qText(q)])); });
  out.push([], []);
  const nBase = head.length - M.tests.reduce((n, t, ti) => n + t.qs.length + stdCols[ti].length, 0);
  out.push([...head.slice(0, nBase), 'Overall points', 'Overall possible', 'Overall percent', ...head.slice(nBase)]);
  const stdSum = M.tests.map((t, ti) => stdCols[ti].map(() => ({ e: 0, f: 0 })));
  M.rows.forEach(r => {
    let a = 0, b = 0; const cells = [];
    M.tests.forEach(t => {
      const c = calc(t, r.key), A = c.hasA ? (c.aOk ? num(c.a.p) : c.a && c.a.s === 'Not done' ? 'Not done' : 'Missing') : null;
      const B = c.bOk ? num(c.s.total) : !c.s ? '' : !c.s.done && !c.s.edited ? notIn(t) : 'Grading';
      if (c.hasA) cells.push(A, B, c.ready ? num(c.total) : ''); else cells.push(B);
      if (c.ready) { a += c.total; b += c.of; }
    });
    const extra = [];
    M.tests.forEach((t, ti) => {
      const c = calc(t, r.key), per = c.s && readyB(c.s) ? c.s.per : null;
      t.qs.forEach((q, i) => extra.push(per && per[i] != null ? num(per[i]) : ''));
      stdCols[ti].forEach((sc, si) => {
        let e = 0, f = 0; if (per) sc.qi.forEach(i => { if (per[i] != null && t.qs[i].pts > 0) { e += per[i]; f += t.qs[i].pts; } });
        if (f) { stdSum[ti][si].e += e; stdSum[ti][si].f += f; }
        extra.push(f ? pct(e, f) : '');
      });
    });
    out.push([r.name, ...cells, b ? num(a) : '', b ? num(b) : '', b ? pct(a, b) : '', ...extra]);
  });
  // class average per standard (points earned over points possible, students who handed in only)
  const avg = [];
  M.tests.forEach((t, ti) => { t.qs.forEach(() => avg.push('')); stdCols[ti].forEach((c, si) => avg.push(pct(stdSum[ti][si].e, stdSum[ti][si].f))); });
  if (stdCols.some(x => x.length)) out.push([], ['Class average by standard', ...head.slice(1, nBase).map(() => ''), '', '', '', ...avg]);
  h('a', { href: URL.createObjectURL(new Blob([SK.csv(out)], { type: 'text/csv' })), download: 'draw-it-out-gradebook-' + code + '-' + new Date().toISOString().slice(0, 10) + '.csv' }).click();
}

let first = true;
const reload = () => testsAll().then(r => {
  recs = r; recs.forEach(t => { if (!t.entered) t.entered = {}; });
  if (first) { first = false; if (!sp.get('code')) { const newest = recs.filter(x => periodOf(x.code)).sort((a, b) => b.at - a.at)[0]; if (newest) code = newest.code; } } // no hour in the link: open on the hour with the newest test
  render();
});
askPersist().then(v => { persisted = v; if (!imp && !who && !purge) render(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !imp && !purge && !document.querySelector('.sp-q input:focus')) reload(); }); // coming back from the Tests page picks up new scores
reload();
