// Gradebook (teacher): every test you have given to an hour, one row per student. Part B (Draw It Out) points only, added to your Part A
// score by you. You type the totals into Skyward yourself; the Entered tick boxes keep your place. Everything here is read from, and saved to,
// THIS browser (IndexedDB 'tests'); real names come from your class list and go nowhere else.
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
const ready = s => !!s && s.graded && (s.done || !!s.edited); // a total you can type into Skyward
let recs = [], who = null; // who: a student key while one student's page is open

// ---- what the table needs ----
function model() {
  const TM = loadTM(code), tests = recs.filter(r => r.code === code).sort((a, b) => a.at - b.at), rows = new Map();
  TM.roster.forEach((e, i) => rows.set(e.rid, { key: e.rid, name: ((e.first || '') + ' ' + (e.last || '')).trim() || e.ini || 'Student', order: i }));
  tests.forEach(t => t.students.forEach(s => { const k = keyOf(s); if (!rows.has(k)) rows.set(k, { key: k, name: s.name || 'Student', order: 1e6 }); })); // seen in a test but not on the list (any more)
  return { tests, rows: [...rows.values()].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name)) };
}
const cellOf = (t, key) => t.students.find(s => keyOf(s) === key);
const possible = t => t.students.reduce((a, s) => Math.max(a, s.of), 0) || t.qs.reduce((a, q) => a + q.pts, 0);
const leftOf = s => s.per.filter(p => p == null).length;
const when = t => new Date(t.at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

// ---- the screen ----
function render() {
  const sc = main.querySelector('.gbscroll'), sx = sc ? sc.scrollLeft : 0, sy = sc ? sc.scrollTop : 0;
  $('#totests').href = '/tests?code=' + code;
  const w = h('div', { className: 'gbwrap' });
  const tabs = h('div', { className: 'gbtabs', role: 'group', 'aria-label': 'Class hours' });
  periods.forEach(p => { const n = recs.filter(r => r.code === p.code).length; tabs.append(h('button', { type: 'button', className: p.code === code ? 'on' : '', textContent: p.name, onclick: () => { code = p.code; store.do_tcode = p.code; who = null; render(); } }, h('small', { textContent: n + (n === 1 ? ' test' : ' tests') }))); });
  w.append(tabs);
  const M = model();
  if (who) w.append(studentPage(M, who)); else if (!M.tests.length) w.append(emptyCard()); else w.append(grid(M));
  main.replaceChildren(w);
  const ns = main.querySelector('.gbscroll'); if (ns) { ns.scrollLeft = sx; ns.scrollTop = sy; }
}
const emptyCard = () => h('div', { className: 'tcard' }, h('h2', { textContent: 'No tests for this hour yet' }),
  h('p', { className: 'tnote', textContent: 'When you give a test with the Tests button on the class screen, each student\'s Part B score appears here when the test is graded. Scores are kept in this browser.' }),
  h('div', {}, h('a', { className: 'b pri', href: '/tests?code=' + code, textContent: 'Give a test', style: 'text-decoration:none' })));

function grid(M) {
  const wrap = h('div', { style: 'display:flex;flex-direction:column;gap:12px' });
  const nReady = M.tests.reduce((a, t) => a + t.students.filter(ready).length, 0), nEnt = M.tests.reduce((a, t) => a + t.students.filter(s => ready(s) && t.entered[keyOf(s)]).length, 0);
  wrap.append(h('div', { className: 'trow sp' }, h('div', { className: 'tnote', textContent: nReady + ' scores ready to type into Skyward · ' + nEnt + ' entered. A score shows only when every question is scored and the student has handed in.' }),
    h('button', { className: 'b', type: 'button', textContent: 'Download this hour (CSV)', onclick: () => downloadGrid(M) })));
  const head = h('tr', {}, h('th', { className: 'sn', textContent: 'Student' }));
  M.tests.forEach(t => {
    const rd = t.students.filter(ready), en = rd.filter(s => t.entered[keyOf(s)]).length;
    head.append(h('th', { className: 'tcol' }, h('span', { className: 'tc', textContent: t.title, title: t.title }), h('span', { className: 'ts', textContent: when(t) + ' · Part B · ' + num(possible(t)) + ' pts' }),
      h('span', { className: 'ts', textContent: rd.length + ' ready · ' + en + ' entered' }),
      h('div', { className: 'tact' }, h('button', { className: 'b sm', type: 'button', textContent: 'Copy scores', title: 'Copies each student\'s points in class-list order, one per line, to paste into a spreadsheet', onclick: () => copyColumn(M, t) }),
        h('button', { className: 'b sm ter danger', type: 'button', textContent: 'Remove', title: 'Delete this test from the Gradebook', onclick: () => removeTest(t) }))));
  });
  head.append(h('th', { className: 'ov', textContent: 'Overall' }));
  const body = h('tbody');
  M.rows.forEach(r => {
    const tr = h('tr', {}, h('td', { className: 'sn' }, h('button', { className: 'nm', type: 'button', textContent: r.name, title: 'Open ' + r.name + '\'s page', onclick: () => { who = r.key; render(); scrollTo(0, 0); } })));
    let sp = 0, so = 0;
    M.tests.forEach(t => {
      const s = cellOf(t, r.key), td = h('td', {});
      if (!s) td.append(h('span', { className: 'dash', textContent: '–', title: 'Not in this test' }));
      else if (!s.done && !s.edited) td.append(h('span', { className: 'schip off', textContent: 'Not handed in' }));
      else if (!s.graded) td.append(h('span', { className: 'schip warn', textContent: 'Grading: ' + leftOf(s) + ' left' }));
      else {
        sp += s.total; so += s.of;
        const k = keyOf(s), on = !!t.entered[k]; td.classList.toggle('entd', on);
        const cb = h('input', { type: 'checkbox', checked: on, id: 'e' + t.id + k, 'aria-label': 'Entered in Skyward: ' + r.name + ', ' + t.title, onchange: e => { if (e.target.checked) t.entered[k] = true; else delete t.entered[k]; testPut(t); render(); } });
        td.append(h('div', { className: 'cell' }, h('span', { className: 'big' }, num(s.total) + ' / ' + num(s.of), h('small', { textContent: pct(s.total, s.of) })), h('label', { className: 'ent', htmlFor: cb.id }, cb, 'Entered')));
      }
      tr.append(td);
    });
    tr.append(h('td', { className: 'ov', textContent: so ? num(sp) + ' / ' + num(so) + ' · ' + pct(sp, so) : '–' }));
    body.append(tr);
  });
  const foot = h('tr', {}, h('td', { className: 'sn', textContent: 'Class average' }));
  M.tests.forEach(t => { const rd = t.students.filter(ready); foot.append(h('td', { textContent: rd.length ? num(rd.reduce((a, s) => a + s.total, 0) / rd.length) + ' / ' + num(possible(t)) + ' · ' + pct(rd.reduce((a, s) => a + s.total, 0) / rd.length, possible(t)) : '–', title: rd.length + ' finished scores' })); });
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
  let any = false;
  const upd = () => { let a = 0, b = 0; M.tests.forEach(t => { const s = cellOf(t, key); if (ready(s)) { a += s.total; b += s.of; } }); sum.textContent = b ? 'All finished tests together: ' + num(a) + ' of ' + num(b) + ' points (' + pct(a, b) + ').' : 'No finished scores yet.'; };
  M.tests.slice().reverse().forEach(t => {
    const s = cellOf(t, key); if (!s) return; any = true;
    const card = h('div', { className: 'tcard' }), tot = h('span', { className: 'big' });
    const paint = () => { tot.textContent = (ready(s) ? num(s.total) + ' / ' + num(s.of) : !s.done && !s.edited ? 'Not handed in' : 'Grading: ' + leftOf(s) + ' left'); };
    paint(); card.append(h('div', { className: 'trow sp' }, h('div', {}, h('b', { textContent: t.title }), h('div', { className: 'tnote', style: 'padding:0;background:none', textContent: when(t) + ' · Part B' })), tot));
    t.qs.forEach((q, i) => {
      const inp = h('input', { className: 'inp pts', type: 'number', min: 0, max: q.pts, step: 0.5, value: s.per[i] == null ? '' : s.per[i], 'aria-label': 'Points for question ' + (i + 1) + ' in ' + t.title });
      inp.onchange = () => {
        const v = inp.value === '' ? null : Math.min(q.pts, Math.max(0, Math.round(+inp.value * 2) / 2));
        s.per[i] = Number.isFinite(v) ? v : null; inp.value = s.per[i] == null ? '' : s.per[i];
        s.total = s.per.reduce((a, p) => a + (p || 0), 0); s.graded = s.per.every(p => p != null); s.edited = true; // an edit here is yours: the record keeps the new points
        testPut(t); paint(); upd();
      };
      card.append(h('div', { className: 'sp-q' }, h('span', { className: 'kchip ' + (q.kind === 'draw' ? 'draw' : 'auto'), textContent: 'Q' + (i + 1) + ' ' + KIND[q.kind] }), h('span', { textContent: q.text || '(no words)' }), h('label', { className: 'trow', style: 'gap:6px' }, inp, ' / ' + num(q.pts)),
        ...(s.c[i] ? [h('div', { className: 'cm', textContent: 'Your comment: ' + s.c[i] })] : [])));
    });
    box.append(card);
  });
  if (!any) box.append(h('p', { className: 'empty', textContent: 'This student is not in any test yet.' }));
  box.append(h('p', { className: 'tnote', textContent: 'You can change a question\'s points here (for example after a conference). Totals update everywhere. Drawings are not kept after a test is closed.' }));
  upd(); return box;
}

// ---- actions ----
function copyColumn(M, t) {
  const lines = M.rows.map(r => { const s = cellOf(t, r.key); return ready(s) ? num(s.total) : ''; });
  const done = () => toast('Copied ' + lines.filter(Boolean).length + ' scores in class-list order. Blank lines are students who are not ready.');
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(lines.join('\n')).then(done, () => toast('Could not copy. Use Download this hour (CSV) instead.'));
  else toast('Could not copy. Use Download this hour (CSV) instead.');
}
async function removeTest(t) {
  if (!await ask('"' + t.title + '" and every score in it will be deleted from this browser. A CSV you saved earlier is not affected.', { title: 'Remove this test?', ok: 'Remove', cancel: 'Keep', danger: true })) return;
  await testDelete(t.id); recs = recs.filter(r => r.id !== t.id); render();
}
function downloadGrid(M) {
  const per = periodOf(code), out = [['Draw It Out: gradebook (Part B points)'], ['Class', per ? per.name + ' (' + code + ')' : code], ['Saved', new Date().toISOString().slice(0, 10)], [],
    ['Student', ...M.tests.map(t => t.title + ' (' + when(t) + ', ' + num(possible(t)) + ' pts)'), 'Overall points', 'Overall possible', 'Overall percent']];
  M.rows.forEach(r => {
    let a = 0, b = 0;
    const cells = M.tests.map(t => { const s = cellOf(t, r.key); if (!ready(s)) return !s ? '' : !s.done && !s.edited ? 'Not handed in' : 'Grading'; a += s.total; b += s.of; return num(s.total); });
    out.push([r.name, ...cells, b ? num(a) : '', b ? num(b) : '', b ? pct(a, b) : '']);
  });
  h('a', { href: URL.createObjectURL(new Blob([SK.csv(out)], { type: 'text/csv' })), download: 'draw-it-out-gradebook-' + code + '-' + new Date().toISOString().slice(0, 10) + '.csv' }).click();
}

const reload = () => testsAll().then(r => { recs = r; recs.forEach(t => { if (!t.entered) t.entered = {}; }); render(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !document.querySelector('.sp-q input:focus')) reload(); }); // coming back from the Tests page picks up new scores
reload();
