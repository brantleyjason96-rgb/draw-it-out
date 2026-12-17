// The student side of a test (index.html). Needs i18n.js (LANG) and timerkit.js (TK).
// While a test is open the page works as it always does (draw, sort, place pieces); this file adds the strip with the question
// numbers and the Hand in button, and the screen a student sees after handing in. The server decides what a student may see:
// a score and how each question went once they hand in (a drawing not graded yet is marked as such).
const TS = (() => {
  let test = null, send = () => {}, grab = () => null, confirming = false, sentEnd = false, bar = null, ov = null, opener = null, ready = false, waiting = false;
  const synced = {}; // test ids this page has already sent its copy for (so a refused copy is never sent again)
  const SK = id => 'do_ta_' + id;
  // This device's own copy of the answers, and of the hand-in. It is a receipt: if the server forgets the test (a restart) the teacher's page starts it again
  // and this copy goes back, so a student who had handed in is still handed in. It is kept in localStorage (a closed tab or a restarted Chromebook keeps it),
  // removed when the teacher closes the test, and in any case after 36 hours.
  const KEEP_MS = 36 * 3600e3;
  const load = id => { try { const o = JSON.parse(localStorage[SK(id)] || 'null'); return o && o.t && Date.now() - o.t > KEEP_MS ? null : o; } catch { return null; } };
  const has = e => !!e && ((e.o && e.o.length) || Object.keys(e.s || {}).length || Object.keys(e.p || {}).length);
  function capture(done) {
    if (!test || !ready || (test.done && !done)) return;
    const st = load(test.id) || { a: {}, cur: 0, done: false };
    if (!test.done) { const g = grab(); if (g) st.a[test.cur] = { o: g.o, s: g.s, p: g.p }; st.cur = test.cur; }
    if ((done || test.done) && !st.done) { st.done = true; st.at = Date.now(); }
    st.t = Date.now();
    try { const j = JSON.stringify(st); if (j.length < 1.5e6) localStorage[SK(test.id)] = j; } catch {}
  }
  const forget = () => { try { Object.keys(localStorage).filter(k => k.startsWith('do_ta_')).forEach(k => localStorage.removeItem(k)); } catch {} };
  const prune = () => { try { Object.keys(localStorage).filter(k => k.startsWith('do_ta_')).forEach(k => { let o = null; try { o = JSON.parse(localStorage[k]); } catch {} if (!o || !o.t || Date.now() - o.t > KEEP_MS) localStorage.removeItem(k); }); } catch {} };
  const t = s => LANG.t(s);
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const num = n => String(Math.round(n * 100) / 100);

  function ensure() {
    if (bar) return;
    bar = mk('div'); bar.id = 'tbar'; bar.hidden = true; bar.setAttribute('role', 'navigation'); bar.setAttribute('aria-label', 'Test questions');
    $('#qbox').after(bar);
    ov = mk('div'); ov.id = 'tov'; ov.hidden = true; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true'); document.body.append(ov);
    ov.addEventListener('keydown', e => { if (e.key === 'Escape' && confirming) { confirming = false; render(); } });
  }
  const go = i => { if (test && !test.done && i >= 0 && i < test.n && i !== test.cur) { capture(); send({ t: 'tgo', i }); } };

  function renderBar() {
    bar.textContent = '';
    const prev = mk('button', 'tnav', '‹'); prev.type = 'button'; prev.setAttribute('aria-label', t('Previous question')); prev.disabled = test.cur === 0; prev.onclick = () => go(test.cur - 1);
    const next = mk('button', 'tnav', '›'); next.type = 'button'; next.setAttribute('aria-label', t('Next question')); next.disabled = test.cur >= test.n - 1; next.onclick = () => go(test.cur + 1);
    const list = mk('div', 'tqs');
    for (let i = 0; i < test.n; i++) {
      const b = mk('button', 'tq' + (i === test.cur ? ' on' : '') + (test.answered[i] ? ' ans' : ''), String(i + 1)); b.type = 'button';
      b.setAttribute('aria-label', t('Question') + ' ' + (i + 1) + ' / ' + test.n + (test.answered[i] ? ', ' + t('answered') : ''));
      if (i === test.cur) b.setAttribute('aria-current', 'step');
      b.onclick = () => go(i); list.append(b);
    }
    const hand = mk('button', 'btn thand', t('Hand in')); hand.type = 'button'; hand.id = 'thand';
    hand.onclick = () => { opener = hand; confirming = true; render(); };
    const pts = test.qs[test.cur] ? test.qs[test.cur].pts : 0;
    const pp = mk('span', 'tpts', num(pts) + ' ' + t(pts === 1 ? 'point' : 'points'));
    bar.append(prev, list, next, pp, hand);
    const on = list.querySelector('.on'); if (on && on.scrollIntoView) on.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }

  // one line per question: how it went, and why (the teacher's comment on a drawing, or the cards / pieces that were missed)
  const MARK = { right: ['\u2713', 'Correct'], part: ['\u25D0', 'Partly right'], wrong: ['\u2717', 'Not right'], pending: ['\u2026', 'Not graded yet'] };
  function results(res) {
    const ul = mk('ul', 'tres');
    res.forEach((r, i) => {
      const m = MARK[r.st], li = mk('li', 'tr-' + r.st), head = mk('div', 'trh');
      head.append(mk('span', 'tmk', m[0]), mk('b', null, t('Question') + ' ' + (i + 1) + ': ' + t(m[1])), mk('span', 'tpt', r.pts == null ? '' : num(r.pts) + ' / ' + num(r.of)));
      li.append(head);
      if (r.q) li.append(mk('div', 'tq', r.q));
      if (r.kind === 'draw') {
        if (r.blank) li.append(mk('div', 'tw', t('No drawing was handed in.')));
        else if (r.c) li.append(mk('div', 'tw', t('Your teacher wrote:') + ' ' + r.c));
        else if (r.st === 'pending') li.append(mk('div', 'tw', t('Your teacher has not graded this drawing yet.')));
      } else if (r.miss && r.miss.length) {
        li.append(mk('div', 'tw', r.kind === 'sort' ? t('These belong somewhere else:') : t('These were not in the right place:')));
        const mu = mk('ul', 'tmiss'); r.miss.forEach(x => mu.append(mk('li', null, r.kind === 'sort' && x.to ? x.t + ' \u2192 ' + x.to : x.t))); li.append(mu);
      }
      ul.append(li);
    });
    return ul;
  }

  function card() {
    ov.textContent = '';
    const c = mk('div', 'tcard');
    if (confirming) {
      const left = test.answered.filter(a => !a).length;
      const h = mk('h2', null, t('Hand in your test?')); h.tabIndex = -1; h.id = 'tovh';
      c.append(h, mk('p', null, left ? left + ' ' + t(left === 1 ? 'question has no answer yet.' : 'questions have no answer yet.') : t('You answered every question.')), mk('p', 'tsm', t('You cannot change your answers after you hand in.')));
      const row = mk('div', 'trow');
      const keep = mk('button', 'btn ghost', t('Keep working')); keep.type = 'button'; keep.onclick = () => { confirming = false; render(); };
      const ok = mk('button', 'btn', t('Hand in')); ok.type = 'button'; ok.onclick = () => { ok.disabled = true; send({ t: 'tdone' }); };
      row.append(keep, ok); c.append(row);
    } else {
      const h = mk('h2', null, t('Your test is handed in.')); h.tabIndex = -1; h.id = 'tovh'; c.append(h);
      if (test.score) {
        const s = mk('div', 'tscore'); s.append(mk('b', null, num(test.score.pts)), mk('span', null, ' / ' + num(test.score.of) + ' ' + t('points')));
        c.append(mk('p', 'tsm', t('Your score')), s);
        if (test.score.pending) c.append(mk('p', 'tnote', t('Your teacher has not graded every drawing yet, so this score may go up. It will update on this page.')));
        if (test.res) c.append(results(test.res));
        c.append(mk('p', 'tsm', t('You can close this page.')));
      } else c.append(mk('p', null, t('Your teacher has your test.')), mk('p', 'tsm', t('You can close this page.')));
    }
    ov.append(c);
  }

  function render() {
    ensure();
    if (!test) { bar.hidden = true; confirming = false; ov.hidden = !waiting; document.body.classList.toggle('tshut', waiting); if (waiting) { ov.textContent = ''; const c = mk('div', 'tcard'), h = mk('h2', null, t('Your teacher will start your test soon.')); h.tabIndex = -1; c.append(h, mk('p', 'tsm', t('Keep this page open.'))); ov.append(c); } return; }
    bar.hidden = false; renderBar();
    const show = confirming || test.done;
    if (test.done) confirming = false;
    const was = ov.hidden; ov.hidden = !show; document.body.classList.toggle('tshut', show);
    if (show) { card(); if (was || confirming) { const h = $('#tovh'); h && h.focus(); } }
    else if (!was && opener && opener.isConnected) opener.focus();
  }

  return {
    init(sendFn, grabFn) {
      send = sendFn; grab = grabFn || grab;
      prune(); setInterval(() => capture(), 4000); addEventListener('pagehide', () => capture()); document.addEventListener('visibilitychange', () => document.hidden && capture());
      TK.onTick(x => { // the time is up: hand in (the server hands in too, even if this page is closed)
        if (!test || test.done || !x.running || x.paused) return;
        if (x.secs <= 0) { if (!sentEnd) { sentEnd = true; send({ t: 'tdone' }); } } else sentEnd = false;
      });
    },
    // every 'joined' message: a test is open for this student, or it is not
    joined(m) {
      test = m.test || null; waiting = !test && !!m.twait; confirming = false; sentEnd = false; ready = false; document.body.classList.toggle('intest', !!test);
      if (test) {
        // a restarted server has none of this student's answers: send back the copy kept on this device, once
        const st = load(test.id);
        if (st && !synced[test.id] && !test.answered.some(Boolean) && (st.done || Object.values(st.a).some(has))) { synced[test.id] = true; send({ t: 'tsync', id: test.id, a: st.a, cur: st.cur, done: st.done, at: st.at }); setTimeout(() => (ready = true), 3000); }
        else ready = true;
        Object.keys(localStorage).filter(k => k.startsWith('do_ta_') && k !== SK(test.id)).forEach(k => localStorage.removeItem(k)); // an older test's copy
      } else if (m.tclosed) forget(); // the teacher closed the test on purpose (a restarted server also says "no test", and must not wipe this copy)
      render();
    },
    msg(m) { if (m.t !== 'tview' && m.t !== 'tdone') return false; test = m.test; if (m.t === 'tdone') capture(true); render(); return true; },
    active: () => !!test
  };
})();
