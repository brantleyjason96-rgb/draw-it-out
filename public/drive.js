// Google Drive backup for the teacher pages. Load after tcommon.js.
// When connected, a copy of everything this browser holds (sets, classes, class lists, lesson history, test results) is saved in
// the hidden app folder of the teacher's own Google Drive soon after anything changes: one file a day for each computer, 14 days kept.
// Today also brings in what another computer saved (the newer copy of each set and class list wins; deletions are carried over),
// so working at school and at home stays in step. Google's scope drive.appdata lets this app see only its own files there.
// Kept in this browser: do_drive_rt (the refresh token), do_drive_em (which Google account), do_drive_last (last save),
// do_drive_hash (what was last saved, so an unchanged page saves nothing), do_drive_pulled ({ computer: newest copy already brought in }),
// do_drive_err (why the last try failed), do_dev (a random name for this browser).
const DRIVE = (() => {
  const DAYS = 14, WAIT = 20e3, PREFIX = 'draw-it-out-';
  let cfg = null, at = '', atExp = 0, t = 0, running = false;
  const subs = new Set(), tell_ = () => subs.forEach(f => { try { f(); } catch {} });
  const dev = () => store.do_dev || (store.do_dev = rid8());
  const connected = () => !DEMO && !!store.do_drive_rt;
  const config = async () => {
    if (cfg) return cfg; if (DEMO) return (cfg = { on: false });
    try { cfg = await (await fetch('/api/drive/config', { cache: 'no-store' })).json(); } catch { cfg = { on: false }; }
    return cfg;
  };
  const fail = m => { try { store.do_drive_err = m; } catch {} tell_(); };

  // ---- tokens ----
  async function token() {
    if (at && Date.now() < atExp - 60e3) return at;
    const r = await fetch('/api/drive/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rt: store.do_drive_rt }) });
    if (r.status === 401 || r.status === 400) { forget(); fail('Google Drive was disconnected (the permission was taken back, or it was not used for 6 months). Connect it again.'); throw new Error('gone'); }
    if (!r.ok) throw new Error('token');
    const j = await r.json(); at = j.at; atExp = j.exp; return at;
  }
  function forget() { at = ''; atExp = 0; ['do_drive_rt', 'do_drive_em', 'do_drive_hash', 'do_drive_pulled'].forEach(k => store.removeItem(k)); tell_(); }
  async function api(path, opts = {}) {
    for (let i = 0; i < 2; i++) {
      const r = await fetch(cfg.api + path, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + await token() } });
      if (r.status === 401 && i === 0) { at = ''; continue; } // the access token ran out early: get a new one once
      if (!r.ok) throw new Error('drive ' + r.status);
      return r;
    }
  }

  // ---- files in the app folder ----
  const list = async () => (await (await api('/drive/v3/files?spaces=appDataFolder&pageSize=100&orderBy=modifiedTime%20desc&fields=files(id,name,modifiedTime,size,appProperties)')).json()).files
    .filter(f => f.name.startsWith(PREFIX));
  async function read(id) {
    const buf = new Uint8Array(await (await api('/drive/v3/files/' + encodeURIComponent(id) + '?alt=media')).arrayBuffer());
    const d = JSON.parse(new TextDecoder().decode(await gz(buf, false)));
    if (!isBackup(d)) throw new Error('not a backup'); return d;
  }
  // resumable upload: one request with the details, then the bytes (the one-request kind stops at 5 MB, and test drawings can pass that)
  async function write(existing, name, bytes, props) {
    const meta = { name, appProperties: props, ...(existing ? {} : { parents: ['appDataFolder'] }) };
    const r = await api('/upload/drive/v3/files' + (existing ? '/' + encodeURIComponent(existing.id) : '') + '?uploadType=resumable', { method: existing ? 'PATCH' : 'POST', headers: { 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(meta) });
    const to = r.headers.get('Location'); if (!to || !to.startsWith(cfg.api + '/')) throw new Error('no upload address');
    const up = await fetch(to, { method: 'PUT', headers: { 'Content-Type': 'application/gzip' }, body: bytes });
    if (!up.ok) throw new Error('upload ' + up.status);
  }
  const devOf = f => (f.appProperties && f.appProperties.dev) || '?';
  const hashOf = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join('');

  // ---- save: only when something changed since the last save, one tab at a time ----
  async function save(force) {
    if (!connected() || running || !setsLoaded || !(await config()).on) return false; // (the Gradebook never loads sets, so it never saves)
    const lock = +store.do_drive_lock || 0; if (Date.now() - lock < 90e3) return false; // another tab is saving right now
    running = true; try { store.do_drive_lock = String(Date.now()); } catch {}
    try {
      const data = await buildBackup(true, true), { saved, ...same } = data, text = JSON.stringify(same), h = await hashOf(text);
      if (!force && h === store.do_drive_hash) return false;
      data.dev = dev();
      const day = new Date().toISOString().slice(0, 10), name = PREFIX + day + '-' + dev() + '.json.gz', files = await list(); // each computer its own file, so none saves over another
      await write(files.find(f => f.name === name), name, await gz(new TextEncoder().encode(JSON.stringify(data)), true), { dev: dev(), saved: String(Date.now()) });
      files.filter(f => f.name !== name && devOf(f) === dev()).slice(DAYS - 1).forEach(f => api('/drive/v3/files/' + encodeURIComponent(f.id), { method: 'DELETE' }).catch(() => {})); // keep the newest 14 days
      store.do_drive_hash = h; store.do_drive_last = String(Date.now()); store.do_lastbackup = String(Date.now()); store.removeItem('do_drive_err');
      return true;
    } catch (e) { if (e.message !== 'gone') fail('The last save to Google Drive did not work. It will try again.'); return false; }
    finally { running = false; store.removeItem('do_drive_lock'); tell_(); }
  }
  function soon() { if (!connected()) return; clearTimeout(t); t = setTimeout(() => save(), WAIT); }

  // ---- bring in what other computers saved (Today only: other pages hold their own copy of the data in memory) ----
  const pulledAll = () => { try { const o = JSON.parse(store.do_drive_pulled || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; } };
  const pulledSet = (f) => { const o = pulledAll(); o[devOf(f)] = f.modifiedTime; store.do_drive_pulled = JSON.stringify(o); };
  const newestFromOthers = files => { const seen = new Set(); return files.filter(f => { const d = devOf(f); if (d === dev() || seen.has(d)) return false; seen.add(d); return true; }); }; // files are newest first
  async function pull() {
    if (!connected() || !setsLoaded || !(await config()).on) return null;
    try {
      const fresh = newestFromOthers(await list()).filter(f => f.modifiedTime > (pulledAll()[devOf(f)] || ''));
      if (!fresh.length) return null;
      const said = [];
      for (const f of fresh.reverse()) { said.push(await applyBackup(await read(f.id), true)); pulledSet(f); } // oldest first, so the newest copy has the last word
      soon(); return said[said.length - 1];
    } catch { return null; }
  }

  // ---- connect: a popup to Google, which comes back to /drive-done ----
  function signIn() {
    return new Promise(done => {
      const state = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 57]).join('');
      const w = window.open('/api/drive/start?s=' + state, 'doidrive', 'width=520,height=680');
      if (!w) return done({ err: 'Your browser blocked the Google window. Allow pop-ups for this site and try again.' });
      let over = false, bc = null;
      const finish = m => { if (over) return; over = true; clearInterval(iv); bc && bc.close(); window.removeEventListener('message', onMsg); done(m); };
      const take = m => { if (m && m.s === state) finish(m); };
      const onMsg = e => { if (e.origin === location.origin && e.data && e.data.doiDrive) take(e.data.doiDrive); };
      try { bc = new BroadcastChannel('doi-drive'); bc.onmessage = e => take(e.data); } catch {}
      window.addEventListener('message', onMsg);
      const iv = setInterval(() => { if (w.closed) setTimeout(() => finish({ err: '' }), 800); }, 500);
    });
  }
  async function connect(after) {
    if (!(await config()).on) return;
    const m = await signIn();
    if (m.err !== undefined || !m.rt) { if (m.err) tell(m.err, { title: 'Google Drive was not connected' }); return; }
    store.do_drive_rt = m.rt; store.do_drive_em = m.em || ''; at = m.at; atExp = +m.exp || 0; store.removeItem('do_drive_err'); store.removeItem('do_drive_hash'); tell_();
    // a new computer: offer what is already in Drive before saving over today's file
    try {
      const f = newestFromOthers(await list())[0];
      if (f) {
        const when = new Date(f.modifiedTime).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
        if (await ask('Your Google Drive already has a Draw It Out backup, saved ' + when + '. Bring it onto this computer? What is here is kept; the newer copy of each set and class list wins.', { title: 'Bring in your work?', ok: 'Bring it in', cancel: 'Not now' })) {
          await tell(await applyBackup(await read(f.id), true), { title: 'Your work is on this computer' });
        }
        newestFromOthers(await list()).forEach(pulledSet); // from now on Today brings in only what is newer
      }
    } catch {}
    await save(true);
    await tell('From now on, your work is saved to ' + (store.do_drive_em || 'your Google Drive') + ' a few seconds after it changes. On another computer, press "Back up to Google Drive" with the same account and your work comes along.', { title: 'Google Drive backup is on' });
    after && after();
  }
  async function restoreDialog(after) {
    let files; try { files = await list(); } catch { return tell('Could not reach Google Drive. Check the internet connection and try again.', { title: 'Restore from Google Drive' }); }
    if (!files.length) return tell('There is no backup in Google Drive yet.', { title: 'Restore from Google Drive' });
    const fmt = f => new Date(f.modifiedTime).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + (devOf(f) === dev() ? ' (this computer)' : ' (another computer)');
    const pick = await choose('Pick a saved day. It adds what is missing here and updates anything changed more recently in that copy.', [{ label: 'Cancel', value: null }, ...files.slice(0, 5).reverse().map((f, i, a) => ({ label: fmt(f), value: f, kind: i === a.length - 1 ? 'pri' : '' }))], { title: 'Restore from Google Drive' });
    if (!pick) return;
    try { await tell(await applyBackup(await read(pick.id), true), { title: 'Restored from Google Drive' }); after && after(); }
    catch { tell('That copy could not be read. Try another day.', { title: 'Restore from Google Drive' }); }
  }
  async function disconnect(after) {
    if (!await ask('Your backups stay in Google Drive (to delete them: drive.google.com → Settings → Manage apps → Draw It Out → Delete hidden app data). This computer stops saving there.', { title: 'Stop Google Drive backup?', ok: 'Stop backup', cancel: 'Keep it on' })) return;
    const rt = store.do_drive_rt; forget(); store.removeItem('do_drive_err');
    fetch('/api/drive/revoke', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ rt }) }).catch(() => {});
    after && after();
  }
  function status() {
    const last = +store.do_drive_last || 0, mins = Math.round((Date.now() - last) / 60e3);
    const ago = !last ? 'not saved yet' : mins < 1 ? 'saved just now' : mins < 60 ? 'saved ' + mins + ' min ago' : mins < 1440 ? 'saved ' + Math.round(mins / 60) + ' h ago' : 'saved ' + Math.round(mins / 1440) + ' days ago';
    return { on: connected(), email: store.do_drive_em || '', ago, err: store.do_drive_err || '', busy: running };
  }

  if (!DEMO) {
    // save what is waiting when the page is hidden (a closed lid, a new tab) and every few minutes while open
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && t) { clearTimeout(t); t = 0; save(); } });
    setInterval(() => { if (connected()) save(); }, 5 * 60e3);
  }
  return { config, connected, connect, disconnect, save, soon, pull, restoreDialog, status, onChange: f => subs.add(f) };
})();
window.DRIVE = DRIVE;
