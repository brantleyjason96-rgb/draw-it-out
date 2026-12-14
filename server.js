import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import { randomUUID, createHash } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { makeTests } from './testmode.js';

const PORT = process.env.PORT || 3000;
const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const MAX_STU = 60, MAX_ROOMS = +process.env.MAX_ROOMS || 200;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml' };
const ROUTES = { '/': 'index.html', '/teacher': 'teacher.html', '/class': 'class.html', '/sets': 'sets.html', '/tests': 'tests.html', '/gradebook': 'gradebook.html', '/projector': 'projector.html', '/start': 'landing.html', '/join': 'index.html', '/drive-done': 'drive-done.html', '/privacy': 'privacy.html', '/favicon.ico': 'favicon.svg' };

// ---- static files ----
// Text files are compressed once (gzip) and kept in memory with an ETag, so a repeat load on school wifi is a tiny 304 reply.
// An entry is rebuilt when the file's modified time or size changes. The whole public folder is small, so memory is not a concern.
const TEXTY = new Set(['.html', '.js', '.css', '.json', '.txt', '.svg']);
const staticCache = new Map();
function loadStatic(f, cb) {
  fs.stat(f, (err, st) => {
    if (err || !st.isFile()) return cb(null);
    const c = staticCache.get(f);
    if (c && c.mtimeMs === st.mtimeMs && c.size === st.size) return cb(c);
    fs.readFile(f, (e, raw) => {
      if (e) return cb(null);
      const ext = path.extname(f), gz = TEXTY.has(ext) && raw.length > 512 ? zlib.gzipSync(raw, { level: 9 }) : null;
      const hashes = ext === '.html' ? inlineScriptHashes(raw.toString('utf8')) : null;
      const entry = { mtimeMs: st.mtimeMs, size: st.size, ext, raw, hashes, gz: gz && gz.length < raw.length ? gz : null, etag: createHash('sha1').update(raw).digest('base64url').slice(0, 22) };
      staticCache.set(f, entry); cb(entry);
    });
  });
}
// ---- security headers ----
// Content-Security-Policy: scripts only from this site plus the pages' own inline scripts, each allowed by its SHA-256 hash (so no
// 'unsafe-inline' for scripts: an injected script would not match any hash). Styles need 'unsafe-inline' (the pages use style
// attributes). Images may be this site, data: (photos, the QR code) or blob: (a photo being resized). The only network connection
// the page may open is back to this site, including the WebSocket. Nothing may frame these pages.
const inlineScriptHashes = html => [...html.matchAll(/<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)].map(m => "'sha256-" + createHash('sha256').update(m[1]).digest('base64') + "'");
const cspFor = (hashes, host) => { // (connect-src also allows Google's Drive API when Drive backup is set up)
  const h = typeof host === 'string' && /^[A-Za-z0-9.\-:\[\]]{1,100}$/.test(host) ? host : ''; // the Host header is only used when it looks like a host name
  return ["default-src 'self'", "script-src 'self' " + (hashes || []).join(' '), "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "font-src 'self'",
    "connect-src 'self'" + (h ? ' ws://' + h + ' wss://' + h : '') + (driveOn() ? ' ' + G.api : ''), "object-src 'none'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; ');
};
const secure = (req, res) => {
  res.setHeader('X-Frame-Options', 'DENY'); // (frame-ancestors in the CSP says the same for newer browsers)
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  if (process.env.TRUST_PROXY && /https/i.test(String(req.headers['x-forwarded-proto'] || ''))) res.setHeader('Strict-Transport-Security', 'max-age=15552000'); // 6 months, only behind HTTPS
};
const matchEtag = (hdr, tag) => !!hdr && (hdr.trim() === '*' || hdr.split(',').some(x => x.trim().replace(/^W\//, '') === tag));
const CACHE = { '.woff2': 'public, max-age=604800', '.svg': 'public, max-age=86400' }; // everything else is revalidated each time (cheap with the ETag)
const server = http.createServer((req, res) => {
  let p; try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.statusCode = 400; return res.end('Bad request'); }
  if (p.includes('\0')) { res.statusCode = 400; return res.end('Bad request'); } // fs would throw and the request would hang
  if (p === '/healthz') { res.setHeader('Cache-Control', 'no-store'); return res.end(req.method === 'HEAD' ? undefined : 'ok'); } // for an uptime monitor
  if (p.startsWith('/api/move/')) return moveRoute(req, res, p.slice(10));
  if (p.startsWith('/api/drive/')) return driveRoute(req, res, p.slice(11), new URL(req.url, 'http://x').searchParams);
  // /Teacher, /teacher/ and /join all work: page names ignore capitals and a trailing slash
  const route = ROUTES[p] || ROUTES[(p.length > 1 ? p.replace(/\/+$/, '') : p).toLowerCase()];
  const f = path.join(PUB, route || p);
  // a page address (no file extension, or .html) that does not exist gets a friendly page; anything else is a plain 404
  const wantsPage = !path.extname(p) || path.extname(p) === '.html';
  const missing = () => {
    res.statusCode = 404; res.setHeader('X-Content-Type-Options', 'nosniff'); secure(req, res);
    if (!wantsPage) return res.end('Not found');
    fs.readFile(path.join(PUB, 'notfound.html'), (e, d) => { res.setHeader('Content-Type', TYPES['.html']); res.setHeader('Cache-Control', 'no-cache'); if (!e) res.setHeader('Content-Security-Policy', cspFor(inlineScriptHashes(d.toString('utf8')), req.headers.host)); res.end(e ? 'Not found' : d); });
  };
  if (!f.startsWith(PUB + path.sep) || !TYPES[path.extname(f)]) return missing();
  loadStatic(f, entry => {
    if (!entry) return missing();
    const gzip = !!entry.gz && /\bgzip\b/i.test(req.headers['accept-encoding'] || '');
    const tag = '"' + entry.etag + (gzip ? '-gz' : '') + '"';
    res.setHeader('Content-Type', TYPES[entry.ext]);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer'); // class codes and shared-set links are never leaked to other sites
    secure(req, res); if (entry.hashes) res.setHeader('Content-Security-Policy', cspFor(entry.hashes, req.headers.host));
    res.setHeader('Cache-Control', CACHE[entry.ext] || 'no-cache');
    res.setHeader('ETag', tag);
    if (entry.gz) res.setHeader('Vary', 'Accept-Encoding');
    const inm = req.headers['if-none-match'];
    if (matchEtag(inm, '"' + entry.etag + '"') || matchEtag(inm, '"' + entry.etag + '-gz"') || matchEtag(inm, tag)) { res.statusCode = 304; return res.end(); }
    const body = gzip ? entry.gz : entry.raw;
    if (gzip) res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', body.length);
    res.end(req.method === 'HEAD' ? undefined : body);
  });
});

// ---- moving a teacher's data to another computer ----
// The teacher's browser encrypts a full backup with a key made from a one-time code (WebCrypto, AES-GCM), and sends only the
// ciphertext here, filed under a hash of that code. The server never sees the code, so it cannot read the names inside.
// The other computer types the code, fetches the ciphertext once (it is deleted on the first read) and decrypts it.
// Held in memory for 15 minutes; a restart loses it, and the teacher just makes a new code.
const MOVE_MS = 15 * 60e3, MOVE_MAX = +process.env.MOVE_MAX_BYTES || 12e6, MOVE_SLOTS = 25, MOVE_PER_IP = 3, MOVE_MISSES = 30;
const moves = new Map(), moveMiss = new Map(); // id -> { buf, at, ip };  ip -> { n, at } wrong codes tried
function moveRoute(req, res, id) {
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff');
  const end = (s, m) => { res.statusCode = s; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); res.end(m); };
  if (!/^[a-f0-9]{64}$/.test(id)) return end(404, 'Not found');
  const now = Date.now(), ip = ipOf(req);
  moves.forEach((v, k) => { if (now - v.at > MOVE_MS) moves.delete(k); });
  moveMiss.forEach((v, k) => { if (now - v.at > MOVE_MS) moveMiss.delete(k); });
  if (req.method === 'GET') {
    const miss = moveMiss.get(ip);
    if (miss && miss.n >= MOVE_MISSES) return end(429, 'Too many wrong codes. Wait 15 minutes.');
    const v = moves.get(id);
    if (!v || !v.buf) { moveMiss.set(ip, { n: (miss ? miss.n : 0) + 1, at: now }); return end(404, 'Not found'); }
    moves.delete(id); // one pickup only
    res.setHeader('Content-Type', 'application/octet-stream'); res.setHeader('Content-Length', v.buf.length);
    return res.end(v.buf);
  }
  if (req.method !== 'POST') return end(405, 'Method not allowed');
  // a page on this site only: a POST from anywhere else could fill the slots
  const origin = req.headers.origin; if (origin && origin.replace(/^https?:\/\//, '') !== req.headers.host) return end(403, 'Forbidden');
  if (moves.has(id)) return end(409, 'Taken');
  if (moves.size >= MOVE_SLOTS || [...moves.values()].filter(v => v.ip === ip).length >= MOVE_PER_IP) return end(503, 'Busy. Try again in a few minutes.');
  if (+req.headers['content-length'] > MOVE_MAX) return end(413, 'Too big');
  const slot = { buf: null, at: now, ip }; moves.set(id, slot); // the slot is held while the upload arrives, so the limits above count it
  const parts = []; let size = 0, done = false;
  const fail = (st, msg) => { done = true; if (moves.get(id) === slot) moves.delete(id); res.on('finish', () => req.destroy()); end(st, msg); };
  req.on('data', c => { if (done) return; size += c.length; if (size > MOVE_MAX) fail(413, 'Too big'); else parts.push(c); });
  req.on('end', () => {
    if (done) return;
    if (size < 29) return fail(400, 'Empty'); // at least the 12-byte IV, the 16-byte tag and one byte
    done = true; slot.buf = Buffer.concat(parts); slot.at = Date.now(); end(201, 'ok');
  });
  req.on('error', () => { done = true; if (moves.get(id) === slot) moves.delete(id); });
  req.setTimeout(60e3, () => fail(408, 'Too slow'));
}

// ---- Google Drive backup ----
// Each teacher's backup goes into the hidden app folder of their OWN Google Drive (scope drive.appdata: this app sees only
// its own files there, nothing else in their Drive). The browser talks to Drive directly. This server only does the two steps
// that need the app's client secret: swapping the sign-in code for tokens, and swapping the long-lived refresh token for a
// one-hour access token. It stores neither: the refresh token is kept in the teacher's browser.
// Off unless GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are set (README: "Google Drive backup: setting it up").
const G = {
  id: process.env.GOOGLE_CLIENT_ID || '', secret: process.env.GOOGLE_CLIENT_SECRET || '',
  auth: process.env.GOOGLE_AUTH_URL || 'https://accounts.google.com/o/oauth2/v2/auth',
  token: process.env.GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token',
  revoke: process.env.GOOGLE_REVOKE_URL || 'https://oauth2.googleapis.com/revoke',
  api: (process.env.GOOGLE_API_ORIGIN || 'https://www.googleapis.com').replace(/\/+$/, ''),
};
const driveOn = () => !!(G.id && G.secret);
const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata openid email';
const driveHits = new Map(); // ip -> { n, at }: token swaps per address, 10 minutes
function siteOrigin(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/+$/, '');
  const xf = process.env.TRUST_PROXY && String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return ((xf === 'https' || req.socket.encrypted) ? 'https' : 'http') + '://' + req.headers.host;
}
async function googleToken(params) {
  const r = await fetch(G.token, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: G.id, client_secret: G.secret, ...params }), signal: AbortSignal.timeout(15000) });
  let j = {}; try { j = await r.json(); } catch {}
  return { ok: r.ok, j };
}
const emailOf = idt => { try { const e = JSON.parse(Buffer.from(String(idt).split('.')[1], 'base64url').toString()).email; return typeof e === 'string' && e.length <= 120 ? e : ''; } catch { return ''; } };
function readJson(req, max, cb) {
  const parts = []; let size = 0, bad = false;
  req.on('data', c => { size += c.length; if (size > max) { bad = true; req.destroy(); } else parts.push(c); });
  req.on('end', () => { if (bad) return; let j = null; try { j = JSON.parse(Buffer.concat(parts).toString()); } catch {} cb(j); });
  req.on('error', () => {});
}
function driveRoute(req, res, what, qs) {
  res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer');
  const json = (st, o) => { res.statusCode = st; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); };
  const back = frag => { res.statusCode = 302; res.setHeader('Location', '/drive-done#' + new URLSearchParams(frag)); res.end(); }; // the tokens ride in the #fragment, which is never sent to a server or logged
  if (what === 'config') return json(200, { on: driveOn(), api: driveOn() ? G.api : null });
  if (!driveOn()) return json(404, { error: 'Drive backup is not set up on this server.' });
  const state = String(qs.get('s') || qs.get('state') || '');
  if (what === 'start' && req.method === 'GET') { // the popup starts here and goes to Google's sign-in
    if (!/^[A-Za-z0-9]{16,64}$/.test(state)) return json(400, { error: 'bad state' });
    const u = new URL(G.auth);
    Object.entries({ client_id: G.id, redirect_uri: siteOrigin(req) + '/api/drive/back', response_type: 'code', scope: DRIVE_SCOPE, access_type: 'offline', prompt: 'consent', state }).forEach(([k, v]) => u.searchParams.set(k, v));
    res.statusCode = 302; res.setHeader('Location', u.toString()); return res.end();
  }
  if (what === 'back' && req.method === 'GET') { // Google sends the popup back here with a one-time code
    if (!/^[A-Za-z0-9]{16,64}$/.test(state)) return json(400, { error: 'bad state' });
    if (qs.get('error') || !qs.get('code')) return back({ s: state, err: qs.get('error') === 'access_denied' ? 'You said no to Google Drive.' : 'Google did not sign you in.' });
    googleToken({ code: qs.get('code'), redirect_uri: siteOrigin(req) + '/api/drive/back', grant_type: 'authorization_code' }).then(({ ok, j }) => {
      if (!ok || !j.access_token || !j.refresh_token) return back({ s: state, err: 'Google did not finish signing you in. Try again.' });
      if (!String(j.scope || '').includes('drive.appdata')) return back({ s: state, err: 'Tick the box that lets Draw It Out use its own Google Drive folder, then try again.' });
      back({ s: state, rt: j.refresh_token, at: j.access_token, exp: String(Date.now() + (Number(j.expires_in) || 3600) * 1000), em: emailOf(j.id_token) });
    }, () => back({ s: state, err: 'Could not reach Google. Try again.' }));
    return;
  }
  if ((what === 'token' || what === 'revoke') && req.method === 'POST') {
    const origin = req.headers.origin; if (origin && origin.replace(/^https?:\/\//, '') !== req.headers.host) return json(403, { error: 'Forbidden' });
    const ip = ipOf(req), now = Date.now(), h = driveHits.get(ip);
    const n = h && now - h.at < 600e3 ? h.n + 1 : 1; driveHits.set(ip, { n, at: n === 1 ? now : h.at });
    if (driveHits.size > 5000) driveHits.clear();
    if (n > 300) return json(429, { error: 'Too many requests. Wait a few minutes.' }); // a whole school shares one address
    return readJson(req, 4096, async b => {
      const rt = b && typeof b.rt === 'string' && b.rt.length >= 10 && b.rt.length <= 512 ? b.rt : '';
      if (!rt) return json(400, { error: 'bad request' });
      try {
        if (what === 'revoke') { await fetch(G.revoke, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: rt }), signal: AbortSignal.timeout(15000) }).catch(() => {}); return json(200, { ok: true }); }
        const { ok, j } = await googleToken({ refresh_token: rt, grant_type: 'refresh_token' });
        if (!ok) return json(j.error === 'invalid_grant' ? 401 : 502, { error: j.error === 'invalid_grant' ? 'gone' : 'Google did not answer. Try again later.' });
        json(200, { at: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 });
      } catch { json(502, { error: 'Could not reach Google.' }); }
    });
  }
  return json(404, { error: 'Not found' });
}

// ---- rooms: all state in memory (ponytail: lost on restart; add a DB only if that hurts) ----
const rooms = new Map();
const tx = (ws, o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
const cleanCode = c => (typeof c === 'string' ? c.toUpperCase().trim() : '');
const goodCode = c => /^[A-Z0-9]{4,10}$/.test(c);

const PENS = ['pen', 'pencil', 'marker', 'hi'], KINDS = ['rect', 'ellipse', 'tri', 'diamond', 'star'], LINES = ['line', 'arrow'];
const MAX_OBJS = 1500, MAX_PTS = 6000;
const MARKS = ['got', 'almost', 'not'];
const rng = (n, lo, hi) => typeof n === 'number' && n >= lo && n <= hi;
// each student's page is the size of their screen (d = {w,h}); everything must stay on that page
const dm = s => ({ w: s.bw, h: s.bh });
const pt = (a, d) => Array.isArray(a) && a.length === 2 && rng(a[0], -50, d.w + 50) && rng(a[1], -50, d.h + 50);
const dim = n => (Number.isInteger(n) && n >= 300 && n <= 3000 ? n : null);
// Every drawing object is rebuilt field by field, so nothing unexpected is stored or relayed.
function cleanObj(o, d) {
  if (!o || !Number.isInteger(o.id) || o.id < 1 || o.id > 1e9 || !/^#[0-9a-fA-F]{6}$/.test(o.c)) return null;
  const base = { id: o.id, c: o.c };
  if (o.k === 'text') {
    if (typeof o.t !== 'string' || !rng(o.size, 10, 200) || !rng(o.w, 20, d.w) || !rng(o.x, -50, d.w) || !rng(o.y, -50, d.h)) return null;
    return { ...base, k: 'text', x: o.x, y: o.y, w: o.w, size: o.size, t: o.t.slice(0, 300) };
  }
  if (!rng(o.lw, 0.1, 60)) return null;
  const st = { ...base, lw: o.lw, dash: ['solid', 'dashed', 'dotted'].includes(o.dash) ? o.dash : 'solid' };
  if (o.k === 'stroke') {
    if (!PENS.includes(o.pen) || !Array.isArray(o.pts) || !o.pts.length || o.pts.length > MAX_PTS || !o.pts.every(p => pt(p, d))) return null;
    return { ...st, k: 'stroke', pen: o.pen, pts: o.pts.map(p => [p[0], p[1]]) };
  }
  if (o.k === 'line') {
    if (!LINES.includes(o.s) || !Array.isArray(o.pts) || o.pts.length !== 2 || !o.pts.every(p => pt(p, d))) return null;
    return { ...st, k: 'line', s: o.s, pts: o.pts.map(p => [p[0], p[1]]) };
  }
  if (o.k === 'shape') {
    if (!KINDS.includes(o.s) || !rng(o.x, -50, d.w) || !rng(o.y, -50, d.h) || !rng(o.w, 1, d.w + 100) || !rng(o.h, 1, d.h + 100)) return null;
    return { ...st, k: 'shape', s: o.s, x: o.x, y: o.y, w: o.w, h: o.h, fill: ['none', 'light', 'solid'].includes(o.fill) ? o.fill : 'none' };
  }
  return null;
}
// every drawing has a budget of points in all, so one page cannot fill the server's memory (a full page of handwriting is well under it)
const MAX_TOTAL_PTS = +process.env.MAX_TOTAL_PTS || 60000;
const ptsIn = objs => objs.reduce((n, o) => n + (o.pts ? o.pts.length : 2), 0);
const cleanList = (a, d) => { let n = 0; return (Array.isArray(a) ? a.slice(0, MAX_OBJS).map(o => cleanObj(o, d)).filter(Boolean) : []).filter(o => (n += o.pts ? o.pts.length : 2) <= MAX_TOTAL_PTS); };
// Questions may carry <b> <i> <u> <br> and nothing else; any other tag is stripped, stray < > are escaped.
function cleanHtml(s) {
  return String(s || '').slice(0, 2000).split(/(<[^>]*>)/).map(tok => {
    const m = /^<(\/?)(b|i|u)>$/i.exec(tok);
    if (m) return '<' + m[1] + m[2].toLowerCase() + '>';
    if (/^<br\s*\/?>$/i.test(tok)) return '<br>';
    if (/^<[^>]*>$/.test(tok)) return '';
    return tok.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }).join('');
}
const BGS = ['graph', 'lined', 'blank', 'photo', 'orbit', 'rings', 'phases', 'plates']; // the last four are drawn diagrams (public/common.js)
function cleanQ(q = {}) {
  const img = typeof q.img === 'string' && q.img.length < 4e6 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(q.img) ? q.img : null;
  let bg = BGS.includes(q.bg) ? q.bg : 'graph';
  if (bg === 'photo' && !img) bg = 'blank';
  return { question: cleanHtml(q.question), bg, img };
}
// ---- sort questions: cards the student drops into lanes ----
// The answer key (which lane each card belongs in, and each card's idea tag) is kept in r.sk and is only ever sent to hosts.
// Students and the projector get lanes and card text, nothing else.
const MAX_LANES = 6, MAX_CARDS = 24;
const cstr = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);
function cleanSort(m) {
  const s = m && m.sort; if (!s || typeof s !== 'object') return null;
  const lanes = [], lid = new Set();
  (Array.isArray(s.lanes) ? s.lanes : []).slice(0, MAX_LANES).forEach(l => {
    const id = l && typeof l.id === 'string' && /^[A-Za-z0-9]{1,8}$/.test(l.id) && !lid.has(l.id) ? l.id : null, name = id && cstr(l.name, 24);
    if (id && name) { lid.add(id); lanes.push({ id, name }); }
  });
  const cards = [], seen = new Set(), lane = {}, idea = {};
  (Array.isArray(s.cards) ? s.cards : []).slice(0, MAX_CARDS).forEach(c => {
    if (!c || !Number.isInteger(c.id) || c.id < 1 || c.id > 1e6 || seen.has(c.id)) return;
    const text = cstr(c.text, 60); if (!text || !lid.has(c.lane)) return;
    seen.add(c.id); cards.push({ id: c.id, text }); lane[c.id] = c.lane;
    const i = cstr(c.idea, 30); if (i) idea[c.id] = i;
  });
  if (lanes.length < 2 || cards.length < 2) return null;
  return { pub: { question: cleanHtml(m.question), bg: 'blank', img: null, kind: 'sort', sort: { lanes, cards, shuffle: s.shuffle !== false, fb: s.fb === 'now' ? 'now' : 'reveal' } }, key: { lane, idea } };
}
const sortOf = r => (r.q.kind === 'sort' ? r.q.sort : null);
// a student's placements, rebuilt against the live question: { cardId: laneId }
function cleanPlace(r, p) {
  const sq = sortOf(r), out = {}; if (!sq || !p || typeof p !== 'object') return out;
  sq.cards.forEach(c => { if (sq.lanes.some(l => l.id === p[c.id])) out[c.id] = p[c.id]; });
  return out;
}
// ---- movable pieces on a draw question: the student drags pieces on a stage, then draws on top ----
// Positions are stage units (wide 1000x625, tall 625x1000), the centre of the piece. The answer key (where each piece belongs, its idea, and
// how close counts) is kept in r.sk = { pos, idea, tol } and is only ever sent to hosts. Students and the projector get the pieces and their
// start spots. Only when the teacher chose "show outlines" (spots: 'shown') are the answer spots public, on purpose.
const MAX_PIECES = 12, PIECE_A = 108, IMG_MAX = 140000, IMG_TOTAL = 700000;
const PIECE_ARTS = ['earth', 'sun', 'moon', 'arrow', 'card', 'moon-new', 'moon-crescent', 'moon-quarter', 'moon-gibbous', 'moon-full', 'moon-crescent-l', 'moon-quarter-l', 'moon-gibbous-l', 'img'];
// the size of a piece on the board; the same rule as SK.boxOf in public/sortkit.js
const boxOf = p => {
  const s = isNum(p.s) ? Math.min(4, Math.max(.5, p.s)) : 1;
  if (p.art === 'card') return { w: PIECE_A * 1.3 * s, h: PIECE_A * .8 * s };
  if (p.art === 'img' && isNum(p.ar) && p.ar > 0) { const ar = Math.min(5, Math.max(.2, p.ar)); return ar >= 1 ? { w: PIECE_A * s, h: PIECE_A * s / ar } : { w: PIECE_A * s * ar, h: PIECE_A * s }; }
  return { w: PIECE_A * s, h: PIECE_A * s };
};
const imgOk = v => typeof v === 'string' && v.length <= IMG_MAX && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(v);
const ang = v => ((Math.round(v) % 360) + 360) % 360;
const angDiff = (a, b) => { const d = (((a - b) % 360) + 360) % 360; return Math.min(d, 360 - d); };
const STAGES = { wide: { w: 1000, h: 625 }, tall: { w: 625, h: 1000 } };
const isNum = v => typeof v === 'number' && Number.isFinite(v);
function cleanModel(m) {
  if (!m || typeof m !== 'object') return null;
  const stage = m.stage === 'tall' ? 'tall' : 'wide', st = STAGES[stage], cl = (v, a, b) => Math.min(b, Math.max(a, v));
  const pieces = [], seen = new Set(), pos = {}, idea = {}, ka = {}, tols = {}; let imgBytes = 0;
  (Array.isArray(m.pieces) ? m.pieces : []).slice(0, MAX_PIECES).forEach(p => {
    if (!p || !Number.isInteger(p.id) || p.id < 1 || p.id > 1e6 || seen.has(p.id)) return;
    const label = cstr(p.label, 24); if (!label || !isNum(p.x) || !isNum(p.y) || !isNum(p.kx) || !isNum(p.ky)) return;
    let art = PIECE_ARTS.includes(p.art) ? p.art : 'card', img = null;
    if (art === 'img') { if (imgOk(p.img) && imgBytes + p.img.length <= IMG_TOTAL) { img = p.img; imgBytes += img.length; } else art = 'card'; }
    seen.add(p.id);
    const s = isNum(p.s) ? Math.round(cl(p.s, .5, 4) * 20) / 20 : 1, ar = art === 'img' && isNum(p.ar) ? Math.round(cl(p.ar, .2, 5) * 100) / 100 : null;
    const bx = boxOf({ art, s, ar }), cx = v => Math.round(cl(v, bx.w / 2, st.w - bx.w / 2)), cy = v => Math.round(cl(v, bx.h / 2, st.h - bx.h / 2)); // the whole piece stays on the board
    const o = { id: p.id, label, art, x: cx(p.x), y: cy(p.y) };
    if (s !== 1) o.s = s;
    if (img) { o.img = img; if (ar) o.ar = ar; }
    if (p.turn === true) { o.turn = true; o.a = ang(isNum(p.a) ? p.a : 0); ka[p.id] = ang(isNum(p.ka) ? p.ka : 0); }
    pieces.push(o);
    pos[p.id] = { x: cx(p.kx), y: cy(p.ky) };
    if (isNum(p.tl)) tols[p.id] = Math.round(cl(p.tl, 20, 400)); // this piece's own area, when the teacher set one
    const i = cstr(p.idea, 30); if (i) idea[p.id] = i;
  });
  if (pieces.length < 2) return null;
  const spots = m.spots === 'shown' ? 'shown' : 'hidden', tol = isNum(m.tol) ? Math.round(Math.min(150, Math.max(20, m.tol))) : 60, atol = isNum(m.atol) ? Math.round(Math.min(90, Math.max(10, m.atol))) : 30;
  // "Show outlines": students see where pieces go as a shuffled list of plain shapes. Which piece belongs in which outline, and
  // the answer angle of a turning piece, stay here (before, each piece carried its own spot, readable in the browser's tools).
  const outlines = spots === 'shown' ? pieces.map(p => ({ x: pos[p.id].x, y: pos[p.id].y, art: p.art === 'card' || p.art === 'img' ? p.art : 'round', ...(isNum(p.s) ? { s: p.s } : {}), ...(isNum(p.ar) ? { ar: p.ar } : {}) }))
    .map(o => [Math.random(), o]).sort((a, b) => a[0] - b[0]).map(x => x[1]) : undefined;
  return { pub: { stage, spots, fb: m.fb === 'now' ? 'now' : 'reveal', pieces, ...(outlines ? { outlines } : {}) }, key: { pos, idea, tol, tols, ang: ka, atol } };
}
// ---- translations: the teacher's own words for students who read another language (a copy of SK.cleanTr in public/sortkit.js) ----
// tr = { es: { q:'<html>', lanes:{ A:'…' }, cards:{ 1:'…' }, pieces:{ 1:'…' } }, … }. Display text only: it is matched to lanes, cards and pieces by
// id, never graded, and holds nothing from the answer key, so it goes to students and the projector like the question does.
const TR_LANGS = ['es', 'ar', 'ht', 'fr', 'so', 'vi', 'zh', 'pt', 'bn', 'hi', 'ur', 'fa', 'ps', 'ne', 'my', 'sw', 'am', 'ru', 'uk', 'ko', 'tl'];
const TR_MAX = 12, TR_LEN = { q: 2000, lane: 40, card: 120, piece: 48 };
function cleanTr(tr, pub) {
  if (!tr || typeof tr !== 'object' || Array.isArray(tr)) return null;
  const sq = pub.kind === 'sort' ? pub.sort : null;
  const laneIds = new Set(sq ? sq.lanes.map(l => l.id) : []), cardIds = new Set(sq ? sq.cards.map(c => c.id) : []), pieceIds = new Set(pub.model ? pub.model.pieces.map(p => p.id) : []);
  const map = (src, ok, n, key) => {
    const o = {}; if (!src || typeof src !== 'object' || Array.isArray(src)) return o;
    Object.keys(src).forEach(k => { const id = key(k); if (id !== null && ok.has(id) && typeof src[k] === 'string') { const t = cstr(src[k], n); if (t) o[id] = t; } });
    return o;
  };
  const out = {};
  TR_LANGS.forEach(code => {
    const e = Object.prototype.hasOwnProperty.call(tr, code) ? tr[code] : null;
    if (!e || typeof e !== 'object' || Object.keys(out).length >= TR_MAX) return;
    const c = {}, text = typeof e.q === 'string' ? cleanHtml(e.q.slice(0, TR_LEN.q)) : '';
    if (text.replace(/<[^>]*>/g, '').trim()) c.q = text;
    const lanes = map(e.lanes, laneIds, TR_LEN.lane, k => (/^[A-Za-z0-9]{1,8}$/.test(k) ? k : null));
    const cards = map(e.cards, cardIds, TR_LEN.card, k => (/^\d{1,7}$/.test(k) ? +k : null));
    const pieces = map(e.pieces, pieceIds, TR_LEN.piece, k => (/^\d{1,7}$/.test(k) ? +k : null));
    if (Object.keys(lanes).length) c.lanes = lanes; if (Object.keys(cards).length) c.cards = cards; if (Object.keys(pieces).length) c.pieces = pieces;
    if (Object.keys(c).length) out[code] = c;
  });
  return Object.keys(out).length ? out : null;
}
// one door for every question that arrives: { nq, nk } or null when it is not complete
function cleanQuestion(m) {
  let r;
  if (m.kind === 'sort') { const c = cleanSort(m); r = c && { nq: c.pub, nk: c.key }; }
  else {
    const nq = cleanQ(m);
    if (m.model !== undefined && m.model !== null) { const c = cleanModel(m.model); r = c && { nq: { ...nq, model: c.pub }, nk: c.key }; }
    else r = { nq, nk: null };
  }
  if (r && m.tr != null) { const tr = cleanTr(m.tr, r.nq); if (tr) r.nq.tr = tr; }
  return r;
}
const modelOf = r => r.q.model || null;
// a student's moved pieces, rebuilt against the live question: { pieceId: { x, y } } (a piece the student has not moved is not in it)
function cleanPl(r, p) {
  const mq = modelOf(r), out = {}; if (!mq || !p || typeof p !== 'object') return out;
  const st = STAGES[mq.stage];
  mq.pieces.forEach(c => {
    const v = p[c.id]; if (!v || typeof v !== 'object' || !isNum(v.x) || !isNum(v.y)) return;
    const bx = boxOf(c);
    out[c.id] = { x: Math.round(Math.min(st.w - bx.w / 2, Math.max(bx.w / 2, v.x))), y: Math.round(Math.min(st.h - bx.h / 2, Math.max(bx.h / 2, v.y))) };
    if (c.turn) out[c.id].a = ang(isNum(v.a) ? v.a : c.a || 0); // a piece that can turn always carries its angle; one that cannot never does
  });
  return out;
}
const placedAll = (r, s) => { const sq = sortOf(r); return !!sq && sq.cards.every(c => s.sort && s.sort[c.id]); };
// right/wrong for a student: only when the question gives feedback right away, or the teacher pressed Reveal
// right = within reach of its spot, and (for a piece that turns) facing within the angle tolerance
const tolOf = (r, id) => (id in r.sk.tols ? r.sk.tols[id] : r.sk.tol);
const pieceRight = (r, id, p) => { const k = r.sk.pos[id]; if (!k || !p) return false; return Math.hypot(p.x - k.x, p.y - k.y) <= tolOf(r, id) && (!(id in r.sk.ang) || angDiff(p.a || 0, r.sk.ang[id]) <= r.sk.atol); };
function fbOf(r, s) {
  const mq = modelOf(r);
  if (mq) { // pieces: right when the centre is within the teacher's distance of its spot; a wrong piece also learns where it belongs, on Reveal
    if (!r.sk || !(r.revealed || mq.fb === 'now')) return null;
    const ok = {}, where = {};
    Object.keys(s.pl || {}).forEach(id => { const k = r.sk.pos[id], p = s.pl[id]; if (!k) return; ok[id] = pieceRight(r, id, p); if (r.revealed && !ok[id]) { const w = { x: k.x, y: k.y }, pc = mq.pieces.find(q => String(q.id) === String(id)), b = pc ? boxOf(pc) : { w: PIECE_A, h: PIECE_A }; if (id in r.sk.ang) w.a = r.sk.ang[id]; if (tolOf(r, id) > Math.max(b.w, b.h) / 2 + 20) w.r = tolOf(r, id); where[id] = w; } }); // a big area is shown as an area, not as one exact point
    return { t: 'fb', ok, where };
  }
  const sq = sortOf(r); if (!sq || !r.sk || !(r.revealed || sq.fb === 'now')) return null;
  const ok = {}, where = {};
  Object.keys(s.sort || {}).forEach(id => { ok[id] = s.sort[id] === r.sk.lane[id]; if (r.revealed && !ok[id]) where[id] = r.sk.lane[id]; });
  return { t: 'fb', ok, where };
}
// everything a student's page needs to (re)build itself: used on join, on rejoin, and when the teacher undoes a question
const joinedMsg = (r, s) => ({ t: 'joined', id: s.id, tok: s.tok, q: r.q, sort: s.sort || {}, pl: s.pl || {}, done: !!s.done, fb: fbOf(r, s), objs: s.objs, bw: s.bw, bh: s.bh, simple: r.simple, proj: r.picks.includes(s.id), frozen: !!r.frozen, pulse: s.pulse || null, timer: timerView(r), host: [...r.watchers].some(w => w.isHost && w.readyState === 1), teams: r.teams, scores: r.scores, team: s.team || null, ini: s.rid ? s.name : null });
const sendFb = (r, s) => { const f = fbOf(r, s); if (f) tx(s.ws, f); };
// class-wide numbers for the projector: % right per card and per idea (no names, no key)
function sortSummary(r) {
  const sq = sortOf(r); if (!sq || !r.sk) return null;
  const list = [...r.students.values()].filter(s => s.sort && Object.keys(s.sort).length);
  const cards = sq.cards.map(c => ({ id: c.id, text: c.text, pct: list.length ? Math.round(100 * list.filter(s => s.sort[c.id] === r.sk.lane[c.id]).length / list.length) : 0 }));
  const by = {}; sq.cards.forEach(c => { const i = r.sk.idea[c.id]; if (i) (by[i] = by[i] || []).push(cards.find(x => x.id === c.id).pct); });
  return { t: 'sum', n: list.length, cards, ideas: Object.entries(by).map(([name, a]) => ({ name, pct: Math.round(a.reduce((x, y) => x + y, 0) / a.length) })) };
}
// the same numbers for a pieces question: % of the students who moved a piece that have it within reach of its spot (no names, no key)
function modelSummary(r) {
  const mq = modelOf(r); if (!mq || !r.sk) return null;
  const list = [...r.students.values()].filter(s => s.pl && Object.keys(s.pl).length);
  const right = (s, id) => pieceRight(r, id, s.pl[id]);
  const cards = mq.pieces.map(c => ({ id: c.id, text: c.label, pct: list.length ? Math.round(100 * list.filter(s => right(s, c.id)).length / list.length) : 0 }));
  const by = {}; mq.pieces.forEach(c => { const i = r.sk.idea[c.id]; if (i) (by[i] = by[i] || []).push(cards.find(x => x.id === c.id).pct); });
  return { t: 'sum', n: list.length, cards, ideas: Object.entries(by).map(([name, a]) => ({ name, pct: Math.round(a.reduce((x, y) => x + y, 0) / a.length) })) };
}
const classSummary = r => (modelOf(r) ? modelSummary(r) : sortSummary(r));
let sumTimer = new Map();
function pushSummary(r) { // at most twice a second, and only while the teacher has results on the projector
  if (!r.sres || sumTimer.get(r)) return;
  sumTimer.set(r, setTimeout(() => { sumTimer.delete(r); const o = classSummary(r); if (o) toPublic(r, o); }, 500));
}
// ---- marks give points: the teacher's Got it / Almost / Not yet on a drawing gives that student's team points ----
// mpts = { on, got, almost, not }: whole points, 0 to 5 each. Changing a mark takes back what the old mark gave and gives what the new one is worth,
// so the team's score always matches the marks now showing. Points a student earned stay with the team when the next question starts.
const cleanMpts = o => {
  const n = (v, d) => (Number.isInteger(v) && v >= 0 && v <= 5 ? v : d), x = o && typeof o === 'object' ? o : {};
  return { on: x.on !== false, got: n(x.got, 2), almost: n(x.almost, 1), not: n(x.not, 0) };
};
// A sort question has no marks: once the teacher presses Reveal answers, a student's share of cards in the right lane gives their team
// 4 points for 100%, 3 for 75% or more, 2 for 50% or more, 1 for 25% or more, none below that. Cards left unplaced count as wrong.
const SORT_BANDS = [[100, 4], [75, 3], [50, 2], [25, 1]];
function sortPoints(r, s) {
  const sq = sortOf(r); if (!sq || !r.sk || !r.revealed || !sq.cards.length) return 0;
  const pct = 100 * sq.cards.filter(c => s.sort && s.sort[c.id] === r.sk.lane[c.id]).length / sq.cards.length;
  const b = SORT_BANDS.find(x => pct >= x[0]); return b ? b[1] : 0;
}
// `mp` is how many points this student's mark has given, and `mpt` the team that holds them. Safe to call again at any time.
function applyMark(r, s) {
  const m = r.marks[s.id], want = !r.mpts.on ? 0 : sortOf(r) ? sortPoints(r, s) : m && MARKS.includes(m) ? r.mpts[m] : 0, to = s.team && s.team in r.scores ? s.team : null;
  if (s.mp && s.mpt && s.mpt in r.scores) r.scores[s.mpt] = Math.max(0, r.scores[s.mpt] - s.mp); // take back what the old mark gave
  s.mp = 0; s.mpt = null;
  if (want && to) { r.scores[to] = Math.min(9999, (r.scores[to] || 0) + want); s.mp = want; s.mpt = to; }
}
// ---- teams and roster ----
// The roster only ever holds initials and a team. Real names stay in the teacher's browser and are never sent here.
const MAX_TEAMS = 12, MAX_ROSTER = 100;
const trunc = (s, n) => Array.from(String(s == null ? '' : s)).slice(0, n).join(''); // by code point, so an emoji is never cut in half
function cleanTeams(a) {
  const seen = new Set();
  return (Array.isArray(a) ? a : []).slice(0, MAX_TEAMS).map(t => {
    if (!t || typeof t.id !== 'string' || !/^[a-z0-9]{1,8}$/.test(t.id) || seen.has(t.id)) return null;
    seen.add(t.id);
    return { id: t.id, name: trunc(String(t.name || '').replace(/\s+/g, ' ').trim(), 20) || 'Team', color: /^#[0-9a-fA-F]{6}$/.test(t.color) ? t.color : '#2563eb', emoji: trunc(t.emoji, 8) };
  }).filter(Boolean);
}
const cleanName = v => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 20);
// two students with the same nickname get " 2", " 3"… so the teacher can tell their cards apart
function uniqueName(r, name, self) {
  const used = new Set([...r.students.values()].filter(x => x !== self).map(x => String(x.name).toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  for (let n = 2; ; n++) { const suf = ' ' + n, cand = Array.from(name).slice(0, 20 - suf.length).join('').trimEnd() + suf; if (!used.has(cand.toLowerCase())) return cand; }
}
const cleanIni = s => Array.from(String(s || '').replace(/[^\p{L}\p{N}]/gu, '').toUpperCase()).slice(0, 6).join('');
function cleanRoster(a, teams) {
  const ids = new Set(teams.map(t => t.id)), seen = new Set();
  return (Array.isArray(a) ? a : []).slice(0, MAX_ROSTER).map(e => {
    if (!e || typeof e.rid !== 'string' || !/^[a-z0-9]{4,12}$/.test(e.rid) || seen.has(e.rid)) return null;
    const ini = cleanIni(e.ini); if (!ini) return null;
    seen.add(e.rid);
    return { rid: e.rid, ini, team: ids.has(e.team) ? e.team : null, sid: null };
  }).filter(Boolean);
}
const cleanScores = (o, teams) => Object.fromEntries(teams.map(t => [t.id, o && Number.isInteger(o[t.id]) && o[t.id] >= 0 && o[t.id] <= 9999 ? o[t.id] : 0]));
const live = s => !!(s && s.ws && s.ws.readyState === 1);
const entryOf = (r, rid) => r.roster.find(e => e.rid === rid);
const pubRoster = r => r.roster.map(e => ({ rid: e.rid, ini: e.ini, team: e.team }));
// pulse = the student's own red / amber / green confidence on the current drawing: 'r' | 'y' | 'g' | null
const stuView = s => ({ id: s.id, name: s.name, objs: s.objs, bw: s.bw, bh: s.bh, team: s.team || null, rid: s.rid || null, aw: !!s.aw, sort: s.sort || {}, pl: s.pl || {}, done: !!s.done, pulse: s.pulse || null, live: live(s) });
// picks = the drawings on the projector (up to 3, side by side). spot is kept as the first pick for older screens.
// what the marks have earned is for teacher screens only, like the marks themselves
const hostStu = s => ({ ...stuView(s), mp: s.mp || 0 });
// The projector's key: made from the teacher's own key, so the same teacher gets the same one after a server restart. Only the
// teaching screen learns it (in its state) and passes it to the projector window it opens. Without it, a student who knows the
// class code cannot open /projector and watch every classmate's work live.
const projKey = (r, code) => createHash('sha256').update('projector|' + code + '|' + r.key).digest('hex').slice(0, 24);
const stateMsg = (r, host) => ({ t: 'state', pk: host ? projKey(r, r.code) : undefined, mpts: host ? r.mpts : undefined, fresh: !r.qn && !r.restored, qat: r.qat, marks: host ? r.marks : undefined, timer: timerView(r), q: r.q, sk: host ? r.sk : undefined, revealed: !!r.revealed, sres: !!r.sres, simple: r.simple, spot: r.spot, picks: [...r.picks], hide: r.hide, board: r.board, frozen: !!r.frozen, phist: host ? r.phist : undefined, teams: r.teams, roster: pubRoster(r), scores: r.scores, cap: r.cap, students: [...r.students.values()].map(host ? hostStu : stuView) });
// a point belongs to the team the student is on; if the student moves teams the point moves with them
function fixAwards(r) {
  r.students.forEach(s => {
    if (!s.aw || s.aw === s.team) return;
    if (s.aw in r.scores) r.scores[s.aw] = Math.max(0, r.scores[s.aw] - 1);
    if (s.team) { r.scores[s.team]++; s.aw = s.team; } else s.aw = null;
  });
  r.students.forEach(s => applyMark(r, s));
}
function release(r, s, why) {
  delete r.marks[s.id];
  if (s.rid) { const e = entryOf(r, s.rid); if (e && e.sid === s.id) e.sid = null; }
  r.students.delete(s.id); r.picks = r.picks.filter(id => id !== s.id); r.spot = r.picks[0] || null;
  tx(s.ws, { t: 'kicked', why }); s.ws = null;
  toWatchers(r, { t: 'gone', id: s.id }); toWatchers(r, { t: 'spot', spot: r.spot, picks: [...r.picks], hide: r.hide });
}
function applySetup(r, m) {
  r.teams = cleanTeams(m.teams); r.cap = !!m.cap; if (m.mpts !== undefined) r.mpts = cleanMpts(m.mpts);
  const old = new Map(r.roster.map(e => [e.rid, e]));
  r.roster = cleanRoster(m.roster, r.teams).map(e => { const o = old.get(e.rid); if (o) e.sid = o.sid; return e; });
  r.scores = cleanScores(m.scores || r.scores, r.teams);
  r.students.forEach(s => { if (s.rid && !entryOf(r, s.rid)) release(r, s, 'Your teacher updated the class list. Join again.'); });
  r.students.forEach(s => { s.team = s.rid ? entryOf(r, s.rid).team : (r.teams.some(t => t.id === s.team) ? s.team : null); });
  fixAwards(r);
}
// Rename, re-icon, recolour or reorder teams. Identity only: the class list and the points are not replaced.
// A removed team takes its points with it, and its students and class-list entries become "no team".
function setTeams(r, list) {
  r.teams = cleanTeams(list);
  const ids = new Set(r.teams.map(t => t.id));
  r.scores = cleanScores(r.scores, r.teams);
  r.roster.forEach(e => { if (!ids.has(e.team)) e.team = null; });
  r.students.forEach(s => {
    const e = s.rid && entryOf(r, s.rid);
    if (e) s.team = e.team;
    else if (!ids.has(s.team)) s.team = null;
  });
  fixAwards(r);
  pushScores(r);
}
// tell everyone what changed: scores to all, team/award flags to the teacher and projector
function pushScores(r) {
  const o = { t: 'score', teams: r.teams, scores: r.scores, cap: r.cap };
  toPublic(r, o); toHosts(r, { ...o, mpts: r.mpts }); r.students.forEach(s => { tx(s.ws, o); tx(s.ws, { t: 'myteam', team: s.team || null }); });
  const metas = [...r.students.values()].map(s => ({ id: s.id, team: s.team || null, aw: !!s.aw }));
  toPublic(r, { t: 'setup', roster: pubRoster(r), metas }); toHosts(r, { t: 'setup', roster: pubRoster(r), metas: metas.map((m, i) => ({ ...m, mp: [...r.students.values()][i].mp || 0 })) });
}
const toWatchers = (r, o) => { const str = JSON.stringify(o); r.watchers.forEach(w => w.readyState === 1 && w.send(str)); }; // stringify once, not once per watcher
const toHosts = (r, o) => { const str = JSON.stringify(o); r.watchers.forEach(w => w.isHost && w.readyState === 1 && w.send(str)); }; // the answer key goes here and nowhere else
const pushJoin = (r, s) => { toPublic(r, { t: 'join', s: stuView(s) }); toHosts(r, { t: 'join', s: hostStu(s) }); };
const toPublic = (r, o) => { const str = JSON.stringify(o); r.watchers.forEach(w => !w.isHost && w.readyState === 1 && w.send(str)); };
// the host copy of the room state carries the answer key; the projector's copy never does
const broadcastState = r => r.watchers.forEach(w => w.readyState === 1 && w.send(JSON.stringify(stateMsg(r, w.isHost))));
// a student can't edit while their work is on the projector
const lockMsg = (r, s) => tx(s.ws, { t: 'lock', proj: r.picks.includes(s.id) });
// ---- the drawings on the projector: up to 3 at a time, side by side ----
const MAX_PICKS = 3;
// Put up to 3 students' work on the projector. Anyone who comes off is unlocked (told they can draw again).
function setPicks(r, ids, hide) {
  const before = new Set(r.picks);
  r.picks = [...new Set((Array.isArray(ids) ? ids : [ids]).filter(id => typeof id === 'string' && r.students.has(id)))].slice(0, MAX_PICKS);
  r.spot = r.picks[0] || null;
  if (hide !== undefined) r.hide = !!hide;
  toWatchers(r, { t: 'spot', spot: r.spot, picks: [...r.picks], hide: r.hide });
  const touched = new Set([...before, ...r.picks]);
  touched.forEach(id => { const s = r.students.get(id); if (s) lockMsg(r, s); });
}
// ---- freeze: stop the whole class so the teacher has every eye ----
const pushFreeze = r => {
  const o = { t: 'freeze', on: !!r.frozen };
  toWatchers(r, o); r.students.forEach(s => tx(s.ws, o));
};
function setFreeze(r, on, secs) {
  clearTimeout(r.fz); r.fz = null;
  r.frozen = !!on;
  const s = r.frozen && Number.isFinite(secs) ? Math.min(900, Math.max(5, Math.round(secs))) : 0;
  if (s) r.fz = setTimeout(() => { r.frozen = false; r.fz = null; pushFreeze(r); }, s * 1000); // a timed freeze lets go on its own
  pushFreeze(r);
}
// ---- class timer (modelled on freeze) ----
// Times travel as milliseconds REMAINING, never as a clock time, so a Chromebook with a wrong clock still shows the right number;
// every page counts down on its own from the moment the message arrived.
const MIN_TIMER_S = 5, MAX_TIMER_S = 3600;
const timerLeft = r => (!r.timer ? 0 : r.timer.paused ? r.timer.left : Math.max(0, r.timer.endsAt - Date.now()));
const timerView = r => (r.timer ? { left: timerLeft(r), paused: !!r.timer.paused, freeze: !!r.timer.freeze } : null);
function pushTimer(r, o) {
  const m = { t: 'timer', ...(o || timerView(r) || { off: true }) };
  toWatchers(r, m); r.students.forEach(s => tx(s.ws, m));
}
function armTimer(r) {
  clearTimeout(r.tm); r.tm = null;
  if (r.timer && !r.timer.paused) r.tm = setTimeout(() => timerDone(r), timerLeft(r));
}
function timerDone(r) { // sent once; the timer is then gone. A running timer keeps going through a freeze.
  const fz = r.timer && r.timer.freeze; r.timer = null; clearTimeout(r.tm); r.tm = null;
  pushTimer(r, { done: true });
  if (fz) setFreeze(r, true); // the teacher chose "freeze the class when time is up"
}
function stopTimer(r) { if (!r.timer) return; clearTimeout(r.tm); r.tm = null; r.timer = null; pushTimer(r); }
function hostTimer(r, m) {
  if (m.off === true) return stopTimer(r);
  if (typeof m.pause === 'boolean') {
    if (!r.timer) return;
    if (m.pause && !r.timer.paused) { r.timer.left = timerLeft(r); r.timer.paused = true; clearTimeout(r.tm); r.tm = null; }
    else if (!m.pause && r.timer.paused) { r.timer.endsAt = Date.now() + r.timer.left; r.timer.paused = false; armTimer(r); }
    return pushTimer(r);
  }
  if (m.add !== undefined) {
    const ms = Math.round(Number(m.add)) * 1000;
    if (!r.timer || !Number.isFinite(ms) || ms < 1000 || ms > MAX_TIMER_S * 1000) return;
    if (r.timer.paused) r.timer.left = Math.min(MAX_TIMER_S * 1000, r.timer.left + ms);
    else r.timer.endsAt = Math.min(Date.now() + MAX_TIMER_S * 1000, r.timer.endsAt + ms);
    armTimer(r); return pushTimer(r);
  }
  const secs = Math.round(Number(m.secs));
  if (!Number.isFinite(secs) || secs < MIN_TIMER_S || secs > MAX_TIMER_S) return;
  clearTimeout(r.tm);
  r.timer = { endsAt: Date.now() + secs * 1000, left: secs * 1000, paused: false, freeze: m.freeze === true };
  armTimer(r); pushTimer(r);
}
// ---- confidence history, for the report at the end of the lesson ----
const plainQ = q => (String(q.question || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90)
  || (q.kind === 'sort' ? 'Sort question' : q.img ? 'Picture question' : ''));
const pulseCount = s => s.pulse === 'g' || s.pulse === 'y' || s.pulse === 'r' ? s.pulse : null;
// Snapshot the question that is ending, before a new one wipes the colours. Capped so a long day stays small.
function snapshotPulse(r) {
  if (!r.qn) return;
  const c = { g: 0, y: 0, r: 0 }, by = {};
  r.students.forEach(s => { const p = pulseCount(s); if (p) { by[s.id] = p; c[p]++; } });
  r.phist.push({ n: r.qn, q: plainQ(r.q), at: Date.now(), g: c.g, y: c.y, r: c.r, none: r.students.size - c.g - c.y - c.r, by });
  if (r.phist.length > 40) r.phist.shift();
}

// ---- safety net: one bad message or socket must never end every class ----
process.on('uncaughtException', e => console.error('uncaughtException:', e && e.stack || e));
process.on('unhandledRejection', e => console.error('unhandledRejection:', e && e.stack || e));
server.on('clientError', (e, sock) => { try { sock.destroy(); } catch {} });

// ---- limits (items 2-3 of the readiness plan) ----
const UNDO_MS = +process.env.UNDO_MS || 15000;      // how long a replaced question's drawings are kept for Undo
const MSGS_PER_SEC = 60;                                  // per socket; the excess is dropped
const MAX_PER_IP = +process.env.MAX_PER_IP || 150;        // a whole school shares one address, so this is generous
const ROOM_EMPTY_MS = +process.env.ROOM_EMPTY_MS || 10 * 60e3, ROOM_WITH_STUDENTS_MS = 6 * 3600e3, SWEEP_MS = +process.env.SWEEP_MS || 30000; // (the two env overrides are for tests)
// Behind a proxy (Render) the socket address is the proxy's. Set TRUST_PROXY=1 to use the last X-Forwarded-For entry,
// which is the one the proxy itself added; entries to its left can be forged by the client.
const ipOf = req => {
  if (process.env.TRUST_PROXY) { const x = String(req.headers['x-forwarded-for'] || '').split(',').pop().trim(); if (x) return x; }
  return req.socket.remoteAddress || '?';
};
const perIp = new Map();
const newTok = () => randomUUID() + randomUUID();
// Tests mode (self-paced scored tests): see testmode.js
const tests = makeTests({ tx, live, toHosts, cleanQuestion, cleanObj, cleanList, cleanPlace, cleanPl, pieceRight, dm, cstr, isNum, joinedMsg, MAX_OBJS, MAX_PTS, MAX_TOTAL_PTS, ptsIn, randomUUID });
// teacher messages that only make sense for a live, one-question-at-a-time lesson: refused while a test exists
const LIVE_ONLY = new Set(['q', 'restore', 'undoq', 'spot', 'timer', 'freeze', 'reveal', 'reopen', 'sres', 'mark']);

const wss = new WebSocketServer({ server, maxPayload: 6e6 });
wss.on('connection', (ws, req) => {
  let room = null, role = null, me = null;
  ws.isAlive = true;
  ws.on('pong', () => (ws.isAlive = true));
  ws.on('error', e => console.error('socket error:', e && e.message)); // e.g. a frame over maxPayload; the socket is closed, the process lives on

  const ip = ipOf(req);
  const n = (perIp.get(ip) || 0) + 1; perIp.set(ip, n);
  ws.on('close', () => { const k = (perIp.get(ip) || 1) - 1; if (k > 0) perIp.set(ip, k); else perIp.delete(ip); });
  if (n > MAX_PER_IP) { tx(ws, { t: 'err', m: 'Too many connections from this network. Try again in a minute.' }); return ws.close(); }

  let winStart = 0, winN = 0;
  ws.on('message', raw => {
    const now = Date.now();
    if (now - winStart >= 1000) { winStart = now; winN = 0; }
    if (++winN > MSGS_PER_SEC) return; // drop the excess
    try { handle(raw); } catch (e) { console.error('message handler:', e && e.stack || e); }
  });

  function handle(raw) {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;

    if (m.t === 'host' || m.t === 'watch') {
      const code = cleanCode(m.code);
      let r = rooms.get(code);
      if (m.t === 'host') {
        const key = typeof m.key === 'string' && m.key.length >= 8 && m.key.length <= 80 ? m.key : '';
        if (!goodCode(code) || !key) return tx(ws, { t: 'err', m: 'Bad code' });
        if ((ws.hostCode && ws.hostCode !== code) || (room && room !== r)) return tx(ws, { t: 'err', m: 'This connection already runs another class.' }); // one class per socket
        if (!r) {
          if (rooms.size >= MAX_ROOMS) return tx(ws, { t: 'err', m: 'Server busy' });
          r = { code, key, q: cleanQ(), sk: null, mpts: cleanMpts(), revealed: false, sres: false, simple: false, spot: null, picks: [], hide: true, board: false, frozen: false, fz: null, phist: [], teams: [], roster: [], scores: {}, cap: false, qn: 0, qat: 0, marks: {}, students: new Map(), watchers: new Set(), last: Date.now() };
          if (m.setup && typeof m.setup === 'object') applySetup(r, m.setup); // a new room starts from the teacher's saved teams and scores
          rooms.set(code, r);
        } else if (r.key !== key) return tx(ws, { t: 'err', m: 'That code is in use by another teacher. Pick a different one.' });
        role = 'host'; ws.hostCode = code;
      } else {
        if (!r) return tx(ws, { t: 'err', m: 'No class with that code yet' });
        if (m.pk !== projKey(r, code)) return tx(ws, { t: 'err', m: 'Open the projector from the teaching screen (the Projector button).', nokey: true });
        role = 'watch';
      }
      if (room && room !== r) return tx(ws, { t: 'err', m: 'This connection is already in another class.' }); // else it would keep hearing the first class with host rights
      room = r; ws.isHost = role === 'host'; r.watchers.add(ws);
      tx(ws, stateMsg(r, ws.isHost));
      if (ws.isHost) tests.hello(r, ws);
      return;
    }

    if (m.t === 'status') { // the teacher's home page asks whether each class is live and how many students are in it
      const code = cleanCode(m.code), r = rooms.get(code);
      const o = { t: 'status', code, live: !!r, here: r ? [...r.students.values()].filter(live).length : 0 };
      // Scores and team names come back only to a device that holds this class's host key, so the Teams tab and
      // the class cards can show true live standings without exposing them to anyone who guesses a code.
      if (r && typeof m.key === 'string' && m.key === r.key) { o.teams = r.teams; o.scores = r.scores; o.cap = r.cap; }
      return tx(ws, o);
    }

    if (m.t === 'peek') { // student asks which teams / initials are on offer; initials are only revealed one team at a time
      const r = rooms.get(cleanCode(m.code));
      if (!r) return tx(ws, { t: 'err', m: 'Class not found. Check the code.' });
      if (!r.roster.length) return tx(ws, { t: 'peek', roster: false, teams: r.teams.map(t => ({ id: t.id, name: t.name, color: t.color, emoji: t.emoji })) }); // no class list: students may pick a team and type a nickname
      const open = id => r.roster.filter(e => e.team === id && !live(r.students.get(e.sid))).length;
      if (m.team === undefined) {
        const teams = r.teams.filter(t => r.roster.some(e => e.team === t.id)).map(t => ({ id: t.id, name: t.name, color: t.color, emoji: t.emoji, open: open(t.id) }));
        if (r.roster.some(e => !e.team)) teams.push({ id: '', name: 'No team yet', color: '#6b7280', emoji: '', open: open(null) });
        return tx(ws, { t: 'peek', roster: true, teams });
      }
      const tid = m.team || null;
      return tx(ws, { t: 'peek', roster: true, team: tid || '', list: r.roster.filter(e => e.team === tid).map(e => ({ rid: e.rid, ini: e.ini, taken: live(r.students.get(e.sid)) })) });
    }

    if (m.t === 'join') {
      if (role === 'host' || role === 'watch') return tx(ws, { t: 'err', m: 'This connection is already in a class.' });
      const r = rooms.get(cleanCode(m.code));
      if (!r) return tx(ws, { t: 'err', m: 'Class not found. Check the code.', nocls: true });
      // A page that is coming back from a refresh only rejoins on its own while a teacher is still in the class;
      // otherwise it is sent to the join steps, so nobody is left sitting in a room that has finished.
      if (m.resume === true && ![...r.watchers].some(w => w.isHost && w.readyState === 1)) {
        return tx(ws, { t: 'err', m: 'That class has finished. Type the code your teacher gives you.' });
      }
      // The id is only a public label (the teacher's screen and the projector see it). Coming back to a student's work
      // takes their secret token, which is sent only to that student's own page.
      let s = typeof m.id === 'string' ? r.students.get(m.id) : null;
      if (s && !(typeof m.tok === 'string' && s.tok && m.tok === s.tok)) s = null;
      const verified = s;
      if (r.roster.length) { // a class list is loaded: students sign in by picking their initials, never by typing a name
        // A page that is rejoining after a refresh sends the id it already had; the roster entry can come from that,
        // so the student is not asked to pick their initials again.
        const e = (typeof m.rid === 'string' && entryOf(r, m.rid)) || (s && s.rid ? entryOf(r, s.rid) : null);
        if (!e) return tx(ws, { t: 'err', m: 'Pick your initials from the list.', taken: true });
        const es = e.sid ? r.students.get(e.sid) : null;
        if (es && es !== s && live(es)) return tx(ws, { t: 'err', m: 'Those initials are already in use. Ask your teacher if that is you.', taken: true });
        if (es && s && es !== s) release(r, s, ''); // moving onto initials a disconnected student held
        s = es || s;
        if (s && s.rid && s.rid !== e.rid) { const old = entryOf(r, s.rid); if (old && old.sid === s.id) old.sid = null; }
        if (!s) {
          if (r.students.size >= MAX_STU) return tx(ws, { t: 'err', m: 'Class is full' });
          s = { id: randomUUID(), tok: newTok(), objs: [], bw: dim(m.bw) || 800, bh: dim(m.bh) || 500 };
          r.students.set(s.id, s);
        } else if (s !== verified) s.tok = newTok(); // picked up by initials, not by token: the old holder's token stops working
        s.rid = e.rid; e.sid = s.id; s.name = e.ini; s.team = e.team;
      } else {
        let name = cleanName(m.name);
        if (!s) {
          const tm = r.teams.find(t => t.id === m.team); // quick teams: a student can pick a team with no nickname at all
          if (!name && tm) name = tm.name + ' ' + ([...r.students.values()].filter(x => x.team === tm.id).length + 1);
          if (!name) return tx(ws, { t: 'err', m: 'Type a nickname' });
          if (r.students.size >= MAX_STU) return tx(ws, { t: 'err', m: 'Class is full' });
          name = uniqueName(r, name);
          s = { id: randomUUID(), tok: newTok(), name, objs: [], bw: dim(m.bw) || 800, bh: dim(m.bh) || 500, team: tm ? tm.id : null };
          r.students.set(s.id, s);
        } else if (name) s.name = uniqueName(r, name, s);
      }
      // the student's own copy is the source of truth, so a server restart or dropped connection loses nothing.
      // A freshly loaded page (have=false) with nothing drawn must not wipe the saved drawing; it gets it sent back instead.
      if (Array.isArray(m.objs) && (m.objs.length || m.have) && !r.picks.includes(s.id) && !r.test) s.objs = cleanList(m.objs, dm(s));
      if (me && me !== s && me.ws === ws) { me.ws = null; if (room && room.students.get(me.id) === me) toWatchers(room, { t: 'live', id: me.id, on: false }); } // one student per connection: the earlier one lets go of its initials
      s.ws = ws; me = s; room = r; role = 'student';
      // `host` tells a page that is rejoining after a refresh whether a teacher is still in this class, so a student
      // whose lesson has ended is sent back to the join steps instead of sitting in a room nobody is running.
      tx(ws, r.test ? tests.joinedFor(r, s) : joinedMsg(r, s));
      pushJoin(r, s);
      return pushScores(r);
    }

    if (!room) return;

    if (role === 'student') {
      if (room.students.get(me.id) !== me) return; // removed by Clear class
      if (tests.studentMsg(room, me, m)) return; // while a test exists, every answer goes to the test
      if (m.t === 'bye') { // the student left on purpose (the Leave button): no ghost card left behind on the teacher screen
        const r = room; release(r, me, 'You left the class. Join again with the code when your teacher says.');
        me = null; room = null; role = null;
        return;
      }
      if (m.t === 'size') { // the phone was turned or resized: while the page is still empty, it takes the new shape
        const bw = dim(m.bw), bh = dim(m.bh);
        if (bw && bh && !me.objs.length && !room.picks.includes(me.id)) { me.bw = bw; me.bh = bh; tx(me.ws, { t: 'size', bw, bh }); pushJoin(room, me); }
        return;
      }
      if (room.picks.includes(me.id)) return lockMsg(room, me);
      if (room.frozen) return tx(me.ws, { t: 'freeze', on: true }); // frozen: nothing gets through, not even a colour
      if (m.t === 'pulse') { // how confident the student feels about their drawing: red, amber or green (or none)
        const c = ['r', 'y', 'g'].includes(m.c) ? m.c : null;
        if (me.pulse === c) return;
        me.pulse = c; toWatchers(room, { t: 'pulse', id: me.id, c });
      } else if (m.t === 'sort') { // a sort question: the student's whole answer is one small map, card id to lane id
        if (!sortOf(room) || me.done) return;
        me.sort = cleanPlace(room, m.p);
        if (m.done === true && placedAll(room, me)) me.done = true;
        if (room.revealed) { const had = me.mp || 0; applyMark(room, me); if (me.mp !== had) pushScores(room); } // answers already revealed: the team's points follow the answer
        toWatchers(room, { t: 'sort', id: me.id, p: me.sort, done: !!me.done });
        tx(me.ws, { t: 'sorted', p: me.sort, done: !!me.done }); sendFb(room, me); pushSummary(room);
      } else if (m.t === 'place') { // a model question: the student's moved pieces, one small map
        if (!modelOf(room)) return;
        me.pl = cleanPl(room, m.p);
        toWatchers(room, { t: 'pl', id: me.id, p: me.pl }); sendFb(room, me); pushSummary(room);
      } else if (m.t === 'set') { // add a new object or replace one with the same id
        const o = cleanObj(m.o, dm(me)); if (!o) return;
        const i = me.objs.findIndex(x => x.id === o.id);
        if (ptsIn(me.objs) - (i >= 0 ? ptsIn([me.objs[i]]) : 0) + ptsIn([o]) > MAX_TOTAL_PTS) return;
        if (i >= 0) me.objs[i] = o; else if (me.objs.length < MAX_OBJS) me.objs.push(o); else return;
        toWatchers(room, { t: 'set', id: me.id, o });
      } else if (m.t === 'pts') { // more points for a pen stroke that is still being drawn
        const o = me.objs.find(x => x.id === m.oid), p = Array.isArray(m.p) ? m.p.slice(0, 200).filter(p => pt(p, dm(me))) : [];
        if (o && o.k === 'stroke' && p.length && o.pts.length + p.length <= MAX_PTS && ptsIn(me.objs) + p.length <= MAX_TOTAL_PTS) { o.pts.push(...p.map(q => [q[0], q[1]])); toWatchers(room, { t: 'pts', id: me.id, oid: o.id, p }); }
      } else if (m.t === 'del') { if (!Number.isInteger(m.oid) || !me.objs.some(x => x.id === m.oid)) return; me.objs = me.objs.filter(x => x.id !== m.oid); toWatchers(room, { t: 'del', id: me.id, oid: m.oid }); }
      else if (m.t === 'all') { me.objs = cleanList(m.objs, dm(me)); toWatchers(room, { t: 'all', id: me.id, objs: me.objs }); } // undo/redo/reorder
    } else if (role === 'host') {
      if (tests.hostMsg(room, ws, m)) return;
      if (room.test && LIVE_ONLY.has(m.t)) return tx(ws, { t: 'note', m: 'A test is open. End and close it before starting a live lesson.' });
      if (m.t === 'q') {
        const c = cleanQuestion(m);
        if (!c) return tx(ws, { t: 'note', m: m.kind === 'sort' ? 'That sort question is not complete: it needs 2 lanes, and 2 cards that each belong in a lane.' : 'That question with movable pieces is not complete: it needs 2 pieces, each with a label and an answer spot.' });
        const nq = c.nq, nk = c.nk;
        // keep the question that is ending, with every student's work, for 15 seconds so the teacher can undo a misclick
        clearTimeout(room.undoT);
        room.undo = { q: room.q, sk: room.sk, revealed: room.revealed, qn: room.qn, qat: room.qat, marks: { ...room.marks }, phist: room.phist.slice(), scores: { ...room.scores }, stu: new Map([...room.students].map(([id, s]) => [id, { objs: s.objs, sort: s.sort, pl: s.pl, done: s.done, aw: s.aw, mp: s.mp, mpt: s.mpt, pulse: s.pulse }])) };
        room.undoT = setTimeout(() => { room.undo = null; }, UNDO_MS);
        snapshotPulse(room); // the colours for the question that just ended go in the report
        room.q = nq; room.sk = nk; room.revealed = false;
        if (room.sres && (nq.model || room.undo.q.model)) { room.sres = false; toWatchers(room, { t: 'sres', on: false }); } // class results on the projector stay with the question they were turned on for
        room.marks = {}; // the teacher's marks belong to the question that just ended
        room.qn++; room.qat = Date.now(); // when this question started: the teacher page files its lesson record under this time
        // A new question starts with nobody on the projector: the students who were up get their page back so they can draw.
        room.students.forEach(s => { s.objs = []; s.sort = {}; s.pl = {}; s.done = false; s.aw = null; s.mp = 0; s.mpt = null; s.pulse = null; });
        setPicks(room, []);
        stopTimer(room); // a new question starts with no timer (the teacher page can start one with the question)
        if (room.frozen) setFreeze(room, false); // new question = work time
        room.students.forEach(s => { tx(s.ws, { t: 'q', q: room.q }); lockMsg(room, s); }); // a new question: every student can earn a point again
        toPublic(room, { t: 'q', q: room.q }); toHosts(room, { t: 'q', q: room.q, sk: room.sk, phist: room.phist, at: room.qat });
        pushScores(room);
      } else if (m.t === 'restore') { // a teacher page coming back to a brand-new class (the server restarted): put its last question back without touching any drawing
        if (room.qn || room.restored) return;
        const c = cleanQuestion(m); if (!c) return;
        const nq = c.nq, nk = c.nk;
        room.q = nq; room.sk = nk; room.restored = true;
        if (Number.isFinite(m.at) && m.at > 1.6e12 && m.at <= Date.now()) room.qat = Math.round(m.at); // the original start time, so the lesson record stays one record
        room.students.forEach(s => tx(s.ws, { t: 'restore', q: room.q }));
        toPublic(room, { t: 'restore', q: room.q }); toHosts(room, { t: 'restore', q: room.q, sk: room.sk, at: room.qat });
      } else if (m.t === 'undoq') { // put back the question that was just replaced, with everyone's drawings
        const u = room.undo; if (!u) return tx(ws, { t: 'note', m: 'Too late to undo. Send the question again from the list.' });
        clearTimeout(room.undoT); room.undo = null;
        room.q = u.q; room.sk = u.sk; room.revealed = u.revealed; room.qn = u.qn; room.qat = u.qat; room.marks = { ...u.marks }; room.phist = u.phist; // (a copy: at the 40-entry cap, trimming by length would drop the wrong entry)
        Object.keys(room.scores).forEach(t => { if (t in u.scores) room.scores[t] = u.scores[t]; }); // points given in those seconds go too, so scores match the marks and flags put back
        room.students.forEach((s, id) => { const o = u.stu.get(id); if (o) Object.assign(s, { objs: o.objs, sort: o.sort, pl: o.pl, done: o.done, aw: o.aw, mp: o.mp || 0, mpt: o.mpt || null, pulse: o.pulse }); });
        broadcastState(room); // teacher screen and projector rebuild from the room
        room.students.forEach(s => tx(s.ws, { ...joinedMsg(room, s), undo: true })); // each student page re-seeds from the server's copy
        pushScores(room);
      } else if (m.t === 'mode') { // quick mode: students get just the pen and a few colors
        room.simple = !!m.simple;
        room.students.forEach(s => tx(s.ws, { t: 'mode', simple: room.simple }));
        toWatchers(room, { t: 'mode', simple: room.simple });
      } else if (m.t === 'spot') { // up to 3 drawings side by side; ids [] clears the projector
        setPicks(room, m.ids !== undefined ? m.ids : m.id, m.hide);
      } else if (m.t === 'mark') { // the teacher's own mark on a drawing: Got it / Almost / Not yet. Private: hosts only, never students or the projector.
        const s = room.students.get(m.id); if (!s || sortOf(room)) return;
        if (m.m === null || m.m === undefined) delete room.marks[s.id]; else if (MARKS.includes(m.m)) room.marks[s.id] = m.m; else return;
        toHosts(room, { t: 'mark', id: s.id, m: room.marks[s.id] || null });
        const had = s.mp || 0; applyMark(room, s); if (s.mp !== had) pushScores(room); // the team's points follow the mark
        else if (room.mpts.on && room.marks[s.id] && room.mpts[room.marks[s.id]] && !s.team) tx(ws, { t: 'note', m: 'Put this student on a team to give their team points for this mark.' });
      } else if (m.t === 'mpts') { // what Got it / Almost / Not yet are worth, or marks giving no points at all
        room.mpts = cleanMpts(m); room.students.forEach(s => applyMark(room, s)); pushScores(room);
      } else if (m.t === 'timer') { // the class countdown: start, add time, pause or resume, stop
        hostTimer(room, m);
      } else if (m.t === 'freeze') { // stop everything so the teacher has the whole class's attention
        setFreeze(room, m.on, m.secs);
      } else if (m.t === 'reset') { // "Clear class": send everyone back to the join screen (teams, class list and scores are kept)
        tests.close(room);
        room.students.forEach(s => tx(s.ws, { t: 'kicked' }));
        room.undo = null; room.marks = {}; room.students.clear(); room.picks = []; room.spot = null; room.phist = []; room.roster.forEach(e => (e.sid = null));
        setFreeze(room, false); stopTimer(room);
        broadcastState(room);
      } else if (m.t === 'setup') { // teams, class list (initials only) and point rule, all replaced at once
        applySetup(room, m); pushScores(room);
      } else if (m.t === 'teams') { // rename / re-icon / recolour / reorder / add / remove, without touching the class list
        setTeams(room, m.teams);
      } else if (m.t === 'team') { // no class list loaded: put a nickname-joined student on a team (with a class list, the list decides)
        const s = room.students.get(m.id);
        if (s) {
          const tid = room.teams.some(t => t.id === m.team) ? m.team : null, e = s.rid && entryOf(room, s.rid);
          if (e) e.team = tid; // with a class list, the list entry holds the team
          s.team = tid; fixAwards(room); pushScores(room);
        }
      } else if (m.t === 'award') { // +1 to the student's team for this question; on:false takes it back
        const s = room.students.get(m.id); if (!s) return;
        if (m.on && !s.aw) {
          if (!s.team) return tx(ws, { t: 'note', m: 'Put this student on a team first.' });
          if (room.cap && [...room.students.values()].some(x => x.aw === s.team)) return tx(ws, { t: 'note', m: 'That team already scored on this question.' });
          s.aw = s.team; room.scores[s.team] = Math.min(9999, (room.scores[s.team] || 0) + 1); pushScores(room);
        } else if (!m.on && s.aw) {
          if (s.aw in room.scores) room.scores[s.aw] = Math.max(0, room.scores[s.aw] - 1);
          s.aw = null; pushScores(room);
        }
      } else if (m.t === 'adj') { // manual +/- on a team
        if (room.teams.some(t => t.id === m.team) && [1, -1, 5, -5].includes(m.d)) { room.scores[m.team] = Math.min(9999, Math.max(0, room.scores[m.team] + m.d)); pushScores(room); }
      } else if (m.t === 'reveal') { // show students which of their cards (or pieces) were right, and where the wrong ones belong
        if (!sortOf(room) && !modelOf(room)) return;
        room.revealed = !!m.on; toWatchers(room, { t: 'reveal', on: room.revealed });
        room.students.forEach(s => { if (room.revealed) sendFb(room, s); else tx(s.ws, { t: 'fb', ok: {}, where: {}, off: true }); });
        if (sortOf(room)) { // Reveal gives (and hiding takes back) the team points for sort answers
          room.students.forEach(s => applyMark(room, s)); pushScores(room);
          const lost = room.mpts.on && room.revealed ? [...room.students.values()].filter(s => !s.team && sortPoints(room, s) > 0).length : 0;
          if (lost) toHosts(room, { t: 'note', m: lost + (lost === 1 ? ' student has' : ' students have') + ' no team, so their points went to no one.' });
        }
      } else if (m.t === 'reopen') { // let one student change their sort again
        const s = room.students.get(m.id); if (!s || !s.done) return;
        s.done = false; tx(s.ws, { t: 'sorted', p: s.sort || {}, done: false }); toWatchers(room, { t: 'sort', id: s.id, p: s.sort || {}, done: false });
      } else if (m.t === 'sres') { // class-wide sort results on the projector
        room.sres = !!m.on; toWatchers(room, { t: 'sres', on: room.sres });
        const o = room.sres && classSummary(room); if (o) toPublic(room, o);
      } else if (m.t === 'resetscores') {
        room.scores = cleanScores({}, room.teams); room.students.forEach(s => (s.aw = null)); pushScores(room);
      } else if (m.t === 'board') { // projector shows the leaderboard when no one's work is up
        room.board = !!m.on; toWatchers(room, { t: 'board', on: room.board });
      } else if (m.t === 'release') { // free up a student's initials (wrong pick, or a new device)
        const s = room.students.get(m.id); if (s) { release(room, s, 'Your teacher reset your sign-in. Join again.'); pushScores(room); }
      } else if (m.t === 'rename') { // a nickname-joined student only: with a class list, the list decides the name
        const s = room.students.get(m.id); if (!s || s.rid) return;
        const name = cleanName(m.name); if (!name) return tx(ws, { t: 'note', m: 'Type a name.' });
        s.name = uniqueName(room, name, s); pushJoin(room, s);
      }
    }
  }

  ws.on('close', () => {
    if (!room) return;
    room.watchers.delete(ws);
    if (me && me.ws === ws) { me.ws = null; if (room.students.get(me.id) === me) toWatchers(room, { t: 'live', id: me.id, on: false }); } // the card greys out; coming back sends a fresh 'join'
    room.last = Date.now();
  });
});

// keep connections alive through proxies, drop dead ones, forget abandoned classes (10 minutes if nobody joined, 6 hours if students are in it)
setInterval(() => {
  wss.clients.forEach(ws => { if (!ws.isAlive) return ws.terminate(); ws.isAlive = false; ws.ping(); });
  rooms.forEach((r, code) => {
    tests.sweep(r);
    const busy = r.watchers.size || [...r.students.values()].some(live);
    if (busy) r.last = Date.now();
    else if (Date.now() - r.last > (r.students.size ? ROOM_WITH_STUDENTS_MS : ROOM_EMPTY_MS)) { clearTimeout(r.fz); clearTimeout(r.undoT); clearTimeout(r.tm); clearTimeout(r.tpt); rooms.delete(code); }
  });
}, SWEEP_MS);

server.listen(PORT, () => console.log('Draw It Out running on port ' + PORT));
