// The Dashboard tab on /teacher: who needs help, where the class is on each tag, and confidence against mastery.
// Everything is worked out in this browser from saved lesson records (tcommon.js) by mastery.js. Nothing is sent anywhere.
// Load after tcommon.js and mastery.js.

const DASH = (() => {
  const RANGES = [['week', 'This week'], ['month', 'Last 30 days'], ['all', 'All']];
  let code = '', rng = (() => { try { return localStorage.do_drange || 'month'; } catch { return 'month'; } })(), lessons = null, open = new Set(), last = null;
  const fmt = at => new Date(at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const word = n => n + ' ' + (n === 1 ? 'time' : 'times');
  const nm = n => (n === 1 ? '1 student' : n + ' students');

  // live questions and closed tests, side by side; a test question is one score per student on the same 0 to 100 scale
  async function load() { const [ls, ts] = await Promise.all([lessonsAll(), testsAll()]); lessons = ls.concat(MK.fromTests(ts)); return lessons; }
  let src = (() => { try { return localStorage.do_dsrc || 'all'; } catch { return 'all'; } })();
  const inSrc = l => src === 'all' || (src === 'test') === !!l.test;
  const classes = () => periods.map(p => ({ code: p.code, name: p.name }));
  const current = () => periods.find(p => p.code === code) || null;

  // ---- the numbers, as text: used by Copy summary and Save as CSV, and checked by the tests
  function summaryText(b, cls, rangeName) {
    const L = [];
    L.push('Dashboard for ' + cls + ' (' + (RANGES.find(r => r[0] === rangeName) || RANGES[1])[1].toLowerCase() + '): ' + b.lessons.length + ' question' + (b.lessons.length === 1 ? '' : 's') + ' asked' + (b.testCount ? ', including ' + b.testCount + (b.testCount === 1 ? ' test' : ' tests') : '') + '.');
    L.push('');
    L.push('Who needs help:');
    if (!b.help.length) L.push('  Nobody is in the Not yet band on a tag or has been red twice.');
    b.help.forEach(h => L.push('  ' + h.name + ': ' + h.reasons.map(r => r.type === 'tag' ? 'Not yet on ' + r.label + ' (' + r.value + '%' + (r.trend ? ', ' + TREND[r.trend][1] : '') + ', last ' + fmt(r.at) + ')' : 'red ' + word(r.count) + ' (last ' + fmt(r.at) + ')').join('; ')));
    if (b.watch.length) { L.push(''); L.push('Keep an eye on (one low score so far): ' + b.watch.map(w => w.name + ' (' + w.reasons.map(r => r.label + ' ' + r.value + '%').join(', ') + ')').join('; ')); }
    L.push('');
    L.push('Mastery by tag, weakest first (students in each band):');
    b.rows.forEach(r => L.push('  ' + r.label + ': ' + r.counts.not + ' Not yet, ' + r.counts.getting + ' Getting there, ' + r.counts.secure + ' Secure' + (r.counts.nodata ? ', ' + r.counts.nodata + ' not enough data' : '')));
    if (b.topIdeas.length) { L.push(''); L.push('Ideas missed most: ' + b.topIdeas.slice(0, 5).map(i => i.idea + ' (' + word(i.misses) + ')').join(', ')); }
    if (b.greenLow.length || b.redHigh.length) {
      L.push('');
      if (b.greenLow.length) L.push('Said green but scored low: ' + b.greenLow.map(x => x.name + ' (' + x.count + ')').join(', '));
      if (b.redHigh.length) L.push('Said red but scored high: ' + b.redHigh.map(x => x.name + ' (' + x.count + ')').join(', '));
    }
    return L.join('\n');
  }
  function csvRows(b, cls) {
    const rows = [['Class', 'Student', 'Tag', 'Data points', 'Mastery %', 'Band', 'Last measured']];
    b.rows.forEach(r => r.people.forEach(p => rows.push([cls, p.name, r.label, p.n, p.value == null ? '' : p.value, p.band ? MK.BAND_WORD[p.band] : 'Not enough data', fmt(p.last)])));
    return rows;
  }

  // ---- drawing the page
  const t = (tag, cls, text) => el(tag, { className: cls || '', textContent: text == null ? '' : text });
  const TREND = { up: ['↑', 'improving'], down: ['↓', 'slipping'] };
  const bandName = b => (b ? MK.BAND_WORD[b] : 'not enough data');
  let showAll = false;

  // one stacked bar of students per band; a narrow piece shows just its count so no label is cut off
  function bar(c) {
    const tot = c.not + c.getting + c.secure, box = el('div', { className: 'mbar', role: 'img' });
    box.setAttribute('aria-label', c.not + ' Not yet, ' + c.getting + ' Getting there, ' + c.secure + ' Secure' + (c.nodata ? ', ' + c.nodata + ' not enough data' : ''));
    if (!tot) { box.append(t('span', 'mseg nodata', 'Not enough data yet')); return box; }
    [['not', c.not, 'Not yet'], ['getting', c.getting, 'Getting there'], ['secure', c.secure, 'Secure']].forEach(([k, n, w]) => {
      if (!n) return; const narrow = n / tot < 0.2, s = t('span', 'mseg ' + k, narrow ? String(n) : n + ' ' + w); s.title = n + ' ' + w; s.style.flex = n + ' 1 0'; box.append(s);
    });
    return box;
  }
  // class average per question, oldest to newest: a trend you can read without a number
  function spark(qs) {
    const pts = qs.filter(q => q.avg != null); if (pts.length < 2) return t('span', 'spark none', pts.length ? pts[0].avg + '%' : '');
    const W = 92, H = 30, x = i => 4 + i * (W - 8) / (pts.length - 1), y = v => H - 4 - v * (H - 8) / 100, NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H); svg.setAttribute('class', 'spark'); svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Class average on each question, oldest to newest: ' + pts.map(q => q.avg + '%').join(', '));
    const line = document.createElementNS(NS, 'polyline'); line.setAttribute('points', pts.map((q, i) => x(i) + ',' + y(q.avg)).join(' ')); line.setAttribute('fill', 'none'); line.setAttribute('stroke', 'currentColor'); line.setAttribute('stroke-width', '2'); line.setAttribute('stroke-linejoin', 'round'); svg.append(line);
    const last = pts[pts.length - 1], dot = document.createElementNS(NS, 'circle'); dot.setAttribute('cx', x(pts.length - 1)); dot.setAttribute('cy', y(last.avg)); dot.setAttribute('r', '3.5'); dot.setAttribute('class', 'sd ' + MK.band(last.avg)); svg.append(dot);
    return svg;
  }
  const trendEl = tr => (tr ? el('span', { className: 'tr ' + tr, title: TREND[tr][1], 'aria-label': TREND[tr][1] }, TREND[tr][0]) : document.createTextNode('')); // never null: el() would print the word
  const names = (list, max) => list.slice(0, max).map(p => p.name).join(', ') + (list.length > max ? ' and ' + (list.length - max) + ' more' : '');

  // ---- 1. the four numbers a teacher wants first
  function tile(cls, label, big, sub) { return el('div', { className: 'dtile ' + cls }, t('span', 'dtl', label), t('b', 'dtv', big), t('span', 'dts', sub)); }
  function tiles(b) {
    const total = b.students.size, weak = b.rows.find(r => r.key !== MK.NOTAG && r.risk >= 0), lat = b.latest, sg = b.signals;
    const nHelp = b.help.length;
    return el('div', { className: 'dtiles' },
      tile(nHelp ? 'bad' : 'good', 'Need help', String(nHelp), nHelp ? 'of ' + nm(total) + ' · start with ' + b.help[0].name : (total ? 'of ' + nm(total) + ' · nobody is Not yet on a skill' : 'no students yet')),
      tile(weak && weak.risk >= 0.5 ? 'bad' : weak && weak.risk >= 0.25 ? 'warn' : 'good', 'Weakest skill', weak ? weak.label : 'Not yet', weak ? weak.counts.not + ' Not yet · ' + weak.counts.getting + ' Getting there · ' + weak.counts.secure + ' Secure' : 'needs two scores per student on a skill'),
      tile(lat && lat.avg != null ? MK.band(lat.avg) === 'secure' ? 'good' : MK.band(lat.avg) === 'not' ? 'bad' : 'warn' : '', 'Last question', lat && lat.avg != null ? lat.avg + '%' : '–', lat ? '“' + (lat.q.length > 46 ? lat.q.slice(0, 45) + '…' : lat.q) + '” · ' + fmt(lat.at) + (lat.avg == null ? ' · no scores' : '') : ''),
      tile('', 'Questions asked', String(b.lessons.length), [b.testCount && b.testCount + (b.testCount === 1 ? ' test' : ' tests'), sg.sort && sg.sort + ' sort', sg.pieces && sg.pieces + ' pieces', sg.draw && sg.draw + ' drawing'].filter(Boolean).join(' · ')));
  }

  // ---- 2. who needs help first: a card per student with the skills behind it
  function helpCard(h) {
    const c = el('div', { className: 'hcard' }, el('div', { className: 'hhd' }, t('b', 'hn', h.name), t('small', 'mut', 'last ' + fmt(h.at))));
    const chips = el('div', { className: 'chips' });
    h.reasons.filter(r => r.type === 'tag').sort((a, b) => a.value - b.value).forEach(r => chips.append(el('span', { className: 'chip not', title: 'Not yet on ' + r.label }, t('span', 'cl', r.label), t('b', '', r.value + '%'), trendEl(r.trend))));
    h.reasons.filter(r => r.type === 'red').forEach(r => chips.append(el('span', { className: 'chip red', title: 'Picked red ' + word(r.count) }, t('span', 'cl', 'Red'), t('b', '', '×' + r.count))));
    c.append(chips); return c;
  }
  function helpSection(b) {
    const sec = el('section', { className: 'dsec', id: 'dhelp' }, t('h2', '', 'Who needs help first'), t('p', 'mut', 'Not yet on a skill (under 50%), or red twice or more. Most skills at the top.'));
    if (!b.help.length) sec.append(t('p', 'dnone', 'Nobody is in the Not yet band on a skill or has been red twice so far.'));
    else {
      const LIM = 6, list = showAll ? b.help : b.help.slice(0, LIM), grid = el('div', { className: 'hgrid' });
      list.forEach(h => grid.append(helpCard(h))); sec.append(grid);
      if (b.help.length > LIM) { const m = el('button', { type: 'button', className: 'b more' }, (showAll ? 'Show fewer' : 'Show all ' + b.help.length + ' students')); m.onclick = () => { showAll = !showAll; render(); }; sec.append(m); }
    }
    if (b.watch.length) {
      const d = el('details', { className: 'watch' }, el('summary', {}, t('b', '', 'Keep an eye on ' + b.watch.length), t('span', 'mut', ' · one low score so far, too early to call it')));
      const box = el('div', { className: 'plist' }); b.watch.forEach(w => box.append(el('div', { className: 'pl' }, t('b', '', w.name), t('span', '', w.reasons.map(r => r.label + ' ' + r.value + '%').join(' · ') + ' · ' + fmt(w.at))))); d.append(box); sec.append(d);
    }
    return sec;
  }

  // ---- 3. students down, skills across: who is struggling with what, in one look
  function gridSection(b) {
    const g = b.grid; if (g.cols.length < 1 || !g.rows.length) return null;
    const sec = el('section', { className: 'dsec', id: 'dgrid' }, t('h2', '', 'Who is struggling with what'),
      el('div', { className: 'legend' }, t('span', 'mut', 'Mastery %.'), t('span', 'lg not', 'Not yet · under 50'), t('span', 'lg getting', 'Getting there · 50 to 79'), t('span', 'lg secure', 'Secure · 80 and up'), t('span', 'lg one', 'One score so far'), t('span', 'mut', '↑ ↓ the newest score is well above or below the rest.')));
    const tbl = el('table', { className: 'hm' }), cap = el('caption', { className: 'sr' }, 'Mastery percent for each student on each skill. Students who need help are listed first.'), head = el('tr');
    head.append(el('th', { scope: 'col', className: 'hm-s' }, 'Student'));
    g.cols.forEach(c => { const th = el('th', { scope: 'col', className: 'hm-c' }), bt = el('button', { type: 'button', title: 'Open ' + c.label + ' below' }, t('span', 'hl', c.label), t('small', 'mut', c.avg == null ? '' : 'avg ' + c.avg + '%')); bt.onclick = () => { open.add(c.key); render(); const e = $('[data-skill="' + CSS.escape(c.key) + '"]'); if (e) { e.scrollIntoView({ behavior: 'smooth', block: 'start' }); const h = e.querySelector('.mhead'); if (h) h.focus({ preventScroll: true }); } }; th.append(bt); head.append(th); });
    tbl.append(cap, el('thead', {}, head));
    const body = el('tbody');
    g.rows.forEach(r => {
      const tr = el('tr', { className: r.help ? 'need' : '' }), th = el('th', { scope: 'row', className: 'hm-s' }, t('span', 'hn', r.name));
      if (r.help) th.append(t('small', 'hflag', 'needs help'));
      tr.append(th);
      r.cells.forEach((c, i) => {
        const td = el('td', { className: 'hc' }), sk = g.cols[i].label;
        if (!c) { td.classList.add('na'); td.append(t('span', '', '–')); td.setAttribute('aria-label', sk + ': no score'); }
        else if (c.value == null) { td.classList.add('one'); if (c.raw != null && c.raw < 50) td.classList.add('low'); td.append(t('span', '', c.raw == null ? '–' : c.raw + '%')); td.title = 'One score so far, too early for a band'; td.setAttribute('aria-label', sk + ': one score so far, ' + c.raw + ' percent'); }
        else { td.classList.add(c.band); td.append(t('b', '', String(c.value)), trendEl(c.trend)); td.title = bandName(c.band) + ' · ' + c.n + ' scores'; td.setAttribute('aria-label', sk + ': ' + c.value + ' percent, ' + bandName(c.band) + (c.trend ? ', ' + TREND[c.trend][1] : '')); }
        tr.append(td);
      });
      body.append(tr);
    });
    tbl.append(body); sec.append(el('div', { className: 'hmwrap', tabIndex: 0, role: 'region', 'aria-label': 'Student by skill table, scrolls sideways' }, tbl));
    return sec;
  }

  // ---- 4. skills, weakest first: the bar, the trend, who is Not yet, and what they missed
  function tagRow(r) {
    const isOpen = open.has(r.key), row = el('div', { className: 'mrow' + (isOpen ? ' open' : ''), 'data-skill': r.key });
    const head = el('button', { type: 'button', className: 'mhead', 'aria-expanded': isOpen ? 'true' : 'false' });
    head.append(el('span', { className: 'mname' }, t('b', '', r.label), t('small', 'mut', r.qs.length + ' question' + (r.qs.length === 1 ? '' : 's') + (r.avg == null ? '' : ' · avg ' + r.avg + '%'))), spark(r.qs), bar(r.counts), icoEl('chev', 'sm'));
    head.onclick = () => { isOpen ? open.delete(r.key) : open.add(r.key); render(); const e = $('[data-skill="' + CSS.escape(r.key) + '"] .mhead'); if (e) e.focus({ preventScroll: true }); };
    row.append(head);
    const not = r.people.filter(p => p.band === 'not'), facts = el('div', { className: 'mfacts' });
    if (not.length) facts.append(el('p', { className: 'mf' }, t('b', 'k not', 'Not yet'), t('span', '', names(not, 8))));
    if (r.ideas.length) facts.append(el('p', { className: 'mf' }, t('b', 'k', 'Often missed'), t('span', '', r.ideas.slice(0, 3).map(i => i.idea).join(' · '))));
    if (facts.childNodes.length) row.append(facts);
    if (r.counts.nodata && (r.counts.not + r.counts.getting + r.counts.secure)) row.append(t('div', 'mut mnote', r.counts.nodata + ' more ' + (r.counts.nodata === 1 ? 'student has' : 'students have') + ' fewer than two data points, so no number yet.'));
    if (isOpen) {
      const det = el('div', { className: 'mdet' });
      if (r.key === MK.NOTAG) det.append(el('p', { className: 'mnote' }, 'These questions have no tag, so they cannot be grouped by skill. ', el('a', { href: '/teacher?tab=sets', textContent: 'Tag them on the Question sets tab' }), '.'));
      const ppl = el('div', { className: 'mcol' }, t('h4', '', 'Students'));
      if (!r.people.length) ppl.append(t('p', 'mut', 'No one has a score on this tag yet.'));
      r.people.forEach(p => ppl.append(el('div', { className: 'mp' }, t('span', 'mpn', p.name), el('span', { className: 'mpv ' + (p.band || 'nodata') }, p.band ? p.value + '% · ' + MK.BAND_WORD[p.band] : 'Not enough data (' + p.n + ')', trendEl(p.trend)), t('small', 'mut', 'last ' + fmt(p.last)))));
      const qsc = el('div', { className: 'mcol' }, t('h4', '', 'Questions behind it'));
      r.qs.slice().reverse().forEach(q => qsc.append(el('div', { className: 'mq' }, t('span', 'mqt', q.q), t('small', 'mut', fmt(q.at) + ' · ' + (q.test ? 'Test' : q.kind === 'sort' ? 'Sort' : q.model ? 'Pieces' : 'Draw') + ' · ' + (q.avg == null ? (q.test ? 'not scored yet' : q.kind === 'sort' ? 'no one placed cards' : q.model ? 'no one moved pieces' : 'no marks, confidence only') : 'class average ' + q.avg + '%')))));
      det.append(ppl, qsc);
      if (r.ideas.length) { const id = el('div', { className: 'mcol' }, t('h4', '', 'Ideas most often missed')); r.ideas.slice(0, 6).forEach(i => id.append(el('div', { className: 'mq' }, t('span', 'mqt', i.idea), t('small', 'mut', 'missed ' + word(i.misses))))); det.append(id); }
      row.append(det);
    }
    return row;
  }
  function skillsSection(b) {
    const sec = el('section', { className: 'dsec', id: 'dtags' }, t('h2', '', 'Skills, weakest first'), t('p', 'mut', 'The line is the class average on each question, oldest to newest. Click a skill for every student, the questions behind it and the ideas missed. The newest three lessons on a skill count double.'));
    b.rows.forEach(r => sec.append(tagRow(r))); return sec;
  }

  // ---- 5. the ideas to reteach
  function ideasSection(b) {
    if (!b.topIdeas.length) return null;
    const sec = el('section', { className: 'dsec', id: 'dideas' }, t('h2', '', 'Ideas to reteach'), t('p', 'mut', 'The ideas students placed wrong most often on sort and pieces questions.'));
    const list = el('div', { className: 'ilist' }), max = b.topIdeas[0].misses;
    b.topIdeas.slice(0, 6).forEach(i => { const r = el('div', { className: 'irow' }, el('div', { className: 'it' }, t('b', '', i.idea), t('small', 'mut', 'missed ' + word(i.misses) + ' by ' + nm(i.students) + (i.tags.length ? ' · ' + i.tags.join(', ') : ''))), el('div', { className: 'ibar', 'aria-hidden': 'true' }, el('span', { style: 'width:' + Math.max(6, Math.round(100 * i.misses / max)) + '%' }))); list.append(r); });
    sec.append(list); return sec;
  }

  function people(list, none, line) {
    const box = el('div', { className: 'plist' });
    if (!list.length) return box.append(t('p', 'mut', none)), box;
    list.forEach(x => box.append(el('div', { className: 'pl' }, t('b', '', x.name), t('span', '', line(x)))));
    return box;
  }
  function confSection(b) {
    const conf = el('section', { className: 'dsec', id: 'dconf' }, t('h2', '', 'Confidence against mastery'), t('p', 'mut', 'The two groups worth a conversation: students who say green but score low, and students who say red but score high.'));
    const none = b.withConf ? 'No one stands out.' : 'Needs a confidence colour and a score on the same question.', ln = x => word(x.count) + ' · last on “' + x.q.slice(0, 50) + '” ' + fmt(x.at);
    conf.append(el('div', { className: 'cgs' }, el('div', { className: 'cg' }, t('h3', '', 'Said green, scored low'), people(b.greenLow, none, ln)), el('div', { className: 'cg' }, t('h3', '', 'Said red, scored high'), people(b.redHigh, none, ln))));
    return conf;
  }

  function render() {
    const root = $('#dashbody'); if (!root || lessons == null) return;
    const sel = $('#dclass'); sel.replaceChildren(...classes().map(c => el('option', { value: c.code, textContent: c.name, selected: c.code === code })));
    $$('#drange button').forEach(b => b.setAttribute('aria-pressed', b.dataset.r === rng ? 'true' : 'false'));
    const hasTests = lessons.some(l => l.test && l.code === code); if (!hasTests) src = 'all';
    $('#dsrcbox').hidden = !hasTests; $$('#dsrc button').forEach(x => x.setAttribute('aria-pressed', x.dataset.s === src ? 'true' : 'false'));
    const cls = current(), b = MK.build(lessons.filter(inSrc), { code, ...MK.range(rng) }); last = { b, cls: cls ? cls.name : '', rng };
    root.replaceChildren();
    const any = lessons.some(l => l.code === code);
    $('#dcsv').disabled = $('#dcopy').disabled = !b.lessons.length;
    // the honest limit stays one click away, and the two things the teacher can act on stay in view
    const sg = b.signals, warn = el('div', { className: 'dwarn' });
    if (sg.drawUnmarked) warn.append(t('p', '', sg.drawUnmarked + ' of the ' + sg.draw + ' drawing question' + (sg.draw === 1 ? '' : 's') + ' in this range ' + (sg.drawUnmarked === 1 ? 'has' : 'have') + ' no marks, so ' + (sg.drawUnmarked === 1 ? 'it shows' : 'they show') + ' confidence only. Marking drawings adds them to mastery.'));
    if (b.nick && cls) warn.append(el('p', { className: 'nick' }, 'Students joined with nicknames, so history is matched by nickname. Add a class list for reliable tracking. ', el('a', { href: '/class?code=' + code + '&setup=1', textContent: 'Teams and class list' }), '.'));
    const how = el('details', { className: 'dhow' }, el('summary', {}, 'What this measures, and what it can’t'), t('p', '', 'This shows what the app measures: sort accuracy, pieces placed in the right spot, the confidence colour each student picks, and the marks you give drawings. A drawing you did not mark counts as confidence only. On a question with pieces, the score is the pieces placed right; the drawing on top is not scored. A closed test counts too: each question is one score per student (points earned out of points possible), the same weight as a live question, and only for students who handed in. Tests count under the tags you gave the questions. A band needs two scores on a skill: under 50 is Not yet, 50 to 79 Getting there, 80 and up Secure.'));
    if (!b.lessons.length) {
      root.append(how, el('div', { className: 'dempty' }, t('b', '', any ? 'Nothing in this date range.' : 'Run a class and this fills in.'), t('p', 'mut', any ? 'Try “Last 30 days” or “All”. Sort questions, pieces questions and marked drawings count toward mastery.' : 'Sort questions, pieces questions and marked drawings count toward mastery.')));
      return;
    }
    root.append(tiles(b));
    if (warn.childNodes.length) root.append(warn);
    root.append(helpSection(b));
    const gs = gridSection(b); if (gs) root.append(gs);
    root.append(skillsSection(b));
    const is = ideasSection(b); if (is) root.append(is);
    root.append(confSection(b), how);
  }

  async function show(want) {
    if (want && periodOf(want)) code = want; else if (!periodOf(code)) code = (periodOf(store.do_tcode) ? store.do_tcode : (periods[0] || {}).code) || '';
    await load(); render();
  }
  function init() {
    $('#dclass').onchange = e => { code = e.target.value; open.clear(); showAll = false; const u = new URL(location.href); u.searchParams.set('class', code); history.replaceState(null, '', u); render(); };
    $$('#dsrc button').forEach(b => (b.onclick = () => { src = b.dataset.s; try { localStorage.do_dsrc = src; } catch {} open.clear(); render(); }));
    $$('#drange button').forEach(b => (b.onclick = () => { rng = b.dataset.r; try { localStorage.do_drange = rng; } catch {} open.clear(); render(); }));
    $('#dcsv').onclick = () => { if (!last) return; const rows = csvRows(last.b, last.cls); const a = el('a', { href: URL.createObjectURL(new Blob([SK.csv(rows)], { type: 'text/csv;charset=utf-8' })), download: 'draw-it-out-' + last.cls.replace(/[^\w]+/g, '-').toLowerCase() + '-mastery.csv' }); a.click(); toast('Saved. The file has student names, so keep it private.'); };
    $('#dcopy').onclick = () => { if (!last) return; const txt = summaryText(last.b, last.cls, last.rng); navigator.clipboard.writeText(txt).then(() => toast('Summary copied.'), () => showCopy('Copy this summary', txt)); };
  }
  return { show, render, init, load, summaryText, csvRows, get lessons() { return lessons; }, set code(c) { code = c; } };
})();
