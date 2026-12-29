// Tximista: node server.mjs  (sin dependencias, Node 20+)
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { gzipSync, brotliCompressSync, constants } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { build, DATA, today } from './lib/build.mjs';
import { Live } from './lib/live.mjs';
import { Push, validSub } from './lib/push.mjs';
import { Notify } from './lib/notify.mjs';
import { salidas, viaje } from './lib/salidas.mjs';
import { Accounts } from './lib/accounts.mjs';

const PUB = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public'), PORT = process.env.PORT || 8080;
const TYPE = { '.webp': 'image/webp', '.woff2': 'font/woff2', '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml' };
let netBody, netEtag, live, notify, building = null;
await fs.mkdir(DATA, { recursive: true });
const accounts = await new Accounts().init(), push = await new Push().init(accounts);

async function load() {
  const raw = await fs.readFile(path.join(DATA, 'net.json')), net = JSON.parse(raw), ids = JSON.parse(await fs.readFile(path.join(DATA, 'trips.json')));
  if (ids.v !== net.v) throw new Error('datos a medias');
  netBody = { br: brotliCompressSync(raw, { params: { [constants.BROTLI_PARAM_QUALITY]: 9 } }), gzip: gzipSync(raw), raw };
  netEtag = `"${net.v}"`;
  if (live) { live.load(net, ids); live.out = null; } else live = new Live(net, ids);
  notify ??= await new Notify(live, push).init(); notify.load(net);
}
// Con DATA_URL los horarios llegan ya preparados (los hace GitHub cada noche) y basta un servidor pequeño
const dataUrl = f => new URL(f, process.env.DATA_URL.replace(/\/?$/, '/'));
let dataTag = null; // para notar que GitHub ha publicado horarios nuevos sin descargarlos
const tagOf = async () => (await fetch(dataUrl('net.json'), { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(20000) })).headers.get('last-modified');
async function fetchData() {
  const tag = await tagOf();
  const get = async f => { const r = await fetch(dataUrl(f), { cache: 'no-store', signal: AbortSignal.timeout(60000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); };
  const [net, trips] = await Promise.all([get('net.json'), get('trips.json')]); if (JSON.parse(net).v !== JSON.parse(trips).v) throw new Error('datos a medias');
  await fs.writeFile(path.join(DATA, 'net.json'), net); await fs.writeFile(path.join(DATA, 'trips.json'), trips); dataTag = tag;
}
const rebuild = () => (building ??= (process.env.DATA_URL ? fetchData() : build()).then(load).catch(e => console.error('Actualización fallida:', e.message)).finally(() => { building = null; }));
try { await load(); } catch { console.log('Primera descarga de horarios (1-2 minutos)...'); await rebuild(); }
if (!live) { console.error('No hay horarios. Revisa la conexión y vuelve a arrancar.'); process.exit(1); }
const stale = () => live.net.day0 !== today() || live.net.missing.length && Date.now() - live.net.built > 3600e3;
if (stale()) rebuild();
setInterval(() => { if (stale() && new Date().getMinutes() % 20 === 0) rebuild(); }, 60e3).unref();
if (process.env.DATA_URL) setInterval(() => tagOf().then(t => { if (t && t !== dataTag) rebuild(); }).catch(() => {}), +process.env.DATA_CHECK || 300e3).unref();

let ticking = false;
const beat = async () => { if (ticking) return; ticking = true; try { await notify.tick(); } catch (e) { console.error('Ciclo:', e.message); } ticking = false; };
beat(); setInterval(beat, 20e3);

const readBody = req => new Promise((ok, no) => { let n = 0; const c = []; req.on('data', d => { n += d.length; if (n > 65536) { no(Object.assign(new Error('grande'), { code: 413 })); req.destroy(); } else c.push(d); }); req.on('end', () => { try { ok(JSON.parse(Buffer.concat(c).toString() || '{}')); } catch { no(Object.assign(new Error('json'), { code: 400 })); } }); req.on('error', no); });
const str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : ''), arr = (x, n) => (Array.isArray(x) ? x.slice(0, n) : []);
const point = p => Array.isArray(p) && Number.isFinite(p[1]) && Number.isFinite(p[2]) ? [str(p[0], 90), p[1], p[2]] : null;
async function api(req, p) { // devuelve [código, objeto] o undefined
  const code = (req.headers.authorization || '').replace(/^Bearer /, '');
  if (p === '/api/comentario' && req.method === 'POST') { // buzón: se guarda en data/comentarios.txt, con tope de tamaño
    const text = str((await readBody(req)).text, 2000).trim(), f = path.join(DATA, 'comentarios.txt'), z = await fs.stat(f).catch(() => ({ size: 0 })); if (!text) return [400, {}]; if (z.size > 1e6) return [429, {}];
    await fs.appendFile(f, new Date().toISOString() + '\n' + text + '\n\n'); return [201, {}];
  }
  if (['/api/cuenta', '/api/entrar', '/api/clave', '/api/salir'].includes(p)) {
    if (!accounts.ok) return [503, {}]; const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (p === '/api/entrar' && req.method === 'POST') { const b = await readBody(req), n = str(b.name, 40), w = str(b.pass, 200); return b.nueva ? accounts.create(n, w, b.data, ip) : accounts.enter(n, w, ip); }
    if (p === '/api/clave' && req.method === 'POST') return accounts.pass(code, str((await readBody(req)).pass, 200));
    if (p === '/api/salir' && req.method === 'POST') { await accounts.close(code); return [200, {}]; }
    if (p === '/api/cuenta') {
      if (req.method === 'GET') { const a = await accounts.get(code); return a ? [200, a] : [401, {}]; }
      if (req.method === 'PUT') return await accounts.put(code, await readBody(req)) ? [200, {}] : [401, {}];
      if (req.method === 'DELETE') return await accounts.remove(code) ? [200, {}] : [401, {}];
    } return;
  }
  if (p === '/api/viaje') {
    if (!accounts.ok) return [503, {}]; const q = new URL(req.url, 'http://x').searchParams, ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
    if (req.method === 'GET' && !code) { await live.get(); if (!q.get('c')) return [200, viaje(live)]; const r = await accounts.byCode(q.get('c'), ip); return [200, r ? viaje(live, r.v || {}) : { t: Date.now(), estado: 'codigo' }]; }
    if (req.method === 'GET') { const c = await accounts.code(code); return c ? [200, { codigo: c }] : [401, {}]; }
    if (req.method !== 'POST') return; const b = await readBody(req); if (b.nuevo) { const c = await accounts.code(code, true); return c ? [200, { codigo: c }] : [401, {}]; }
    const trip = b.v === live.net.v && live.ids.trips[b.i]?.join('|'); if (!b.fin && !(trip && /^\d{4}-\d\d-\d\d$/.test(b.day) && b.e > b.j)) return [400, {}];
    if (!await accounts.ride(code, b.fin ? {} : { trip, day: b.day, j: b.j | 0, e: b.e | 0 })) return [401, {}]; return [200, { codigo: await accounts.code(code) }];
  }
  if (p === '/api/push') {
    if (req.method === 'GET') return [200, { key: push.key.pub }];
    const b = await readBody(req); if (!validSub(b.sub)) return [400, {}]; const id = push.id(b.sub.endpoint);
    if (req.method === 'DELETE') { delete push.subs[id]; await push.save(); return [200, {}]; }
    if (req.method !== 'POST') return;
    if (!push.subs[id] && Object.keys(push.subs).length >= 5000) return [429, {}];
    const was = push.subs[id];
    push.subs[id] = { sub: { endpoint: b.sub.endpoint, keys: { p256dh: b.sub.keys.p256dh, auth: b.sub.keys.auth } }, lang: b.lang === 'eu' ? 'eu' : 'es', lines: arr(b.lines, 60).map(x => str(x, 80)),
      alarms: arr(b.alarms, 20).map(a => ({ trip: str(a.trip, 200) || (a.v === live.net.v && live.ids.trips[a.i]?.join('|')) || '', i: a.i | 0, v: str(a.v, 20), d: a.d | 0, day: /^\d{4}-\d\d-\d\d$/.test(a.day) ? a.day : '', j: a.j | 0, min: Math.max(1, Math.min(60, a.min | 0)), off: !!a.off, pre: Math.max(0, Math.min(200, a.pre | 0)), go: Math.max(0, Math.min(60, a.go | 0)) })).filter(a => a.day && a.trip),
      usual: arr(b.usual, 10).map(u => ({ id: str(u.id, 20), line: str(u.line, 80), h: str(u.h, 90), n: str(u.n, 90), la: +u.la || 0, lo: +u.lo || 0, time: /^\d\d:\d\d$/.test(u.time) ? u.time : '', days: arr(u.days, 7).filter(Number.isInteger), on: !!u.on, sent: was?.usual?.find(x => x.id === u.id && x.time === u.time)?.sent })).filter(u => u.time && u.id),
      links: arr(b.links, 10).map(l => { const end = (x, t) => ({ trip: str(t, 200) || (l.v === live.net.v && live.ids.trips[x?.i]?.join('|')) || '', day: /^\d{4}-\d\d-\d\d$/.test(x?.day) ? x.day : '', j: x?.j | 0 }), a = end(l.a, l.ta), c = end(l.b, l.tb); return { a, b: c, walk: Math.max(0, Math.min(60, l.walk | 0)), sent: !!was?.links?.find(y => y.a.trip === a.trip && y.b.trip === c.trip && y.a.day === a.day)?.sent }; }).filter(l => l.a.trip && l.b.trip && l.a.day && l.b.day),
      trips: arr(b.trips, 12).map(t => ({ id: str(String(t.id), 20), name: str(t.name, 40), a: point(t.a), b: point(t.b), time: /^\d\d:\d\d$/.test(t.time) ? t.time : '08:00', days: arr(t.days, 7).filter(Number.isInteger), min: Math.max(1, Math.min(60, t.min | 0)), on: !!t.on, sent: was?.trips?.find(x => x.id === String(t.id) && x.time === t.time)?.sent })).filter(t => t.a && t.b) };
    await push.save(); if (b.test) return [200, { status: await push.send(id, { title: 'Tximista', body: b.lang === 'eu' ? 'Jakinarazpenak martxan daude.' : 'Las notificaciones ya funcionan.', url: '#perfil', tag: 'test' }) }];
    return [200, { alarms: push.subs[id].alarms, links: push.subs[id].links.map(l => ({ ta: l.a.trip, tb: l.b.trip })) }];
  }
}

const send = (req, res, code, type, body, head = {}) => {
  const ae = req.headers['accept-encoding'] || '';
  let b = body, enc;
  if (body.raw) { enc = /\bbr\b/.test(ae) ? 'br' : /gzip/.test(ae) ? 'gzip' : null; b = enc ? body[enc] : body.raw; }
  else if (b.length > 800 && /gzip/.test(ae) && type !== 'image/png') { b = gzipSync(b); enc = 'gzip'; }
  res.writeHead(code, { 'content-type': type + (type.startsWith('image/p') ? '' : '; charset=utf-8'), 'content-length': b.length, vary: 'accept-encoding', 'x-content-type-options': 'nosniff', ...(enc && { 'content-encoding': enc }), ...head });
  res.end(req.method === 'HEAD' ? undefined : b);
};
http.createServer(async (req, res) => {
  try {
    let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    if (p.startsWith('/api/') || p === '/data/net.json') { // la web puede estar en otra dirección (GitHub Pages); no se usan cookies
      res.setHeader('access-control-allow-origin', '*'); if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': 'GET, POST, PUT, DELETE', 'access-control-max-age': '86400' }); return res.end(); }
    }
    if (['/api/cuenta', '/api/entrar', '/api/clave', '/api/salir', '/api/viaje', '/api/push', '/api/comentario'].includes(p)) { const r = await api(req, p) || [405, {}]; return send(req, res, r[0], TYPE['.json'], Buffer.from(JSON.stringify(r[1])), { 'cache-control': 'no-store' }); }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(req, res, 405, 'text/plain', Buffer.from('No permitido'));
    if (p === '/api/puntual') return send(req, res, 200, TYPE['.json'], Buffer.from(JSON.stringify(notify.stats.days)), { 'cache-control': 'no-store' });
    if (p === '/api/salidas') { await live.get(); return send(req, res, 200, TYPE['.json'], Buffer.from(JSON.stringify(salidas(new URL(req.url, 'http://x').searchParams))), { 'cache-control': 'no-store' }); }
    if (p === '/api/live') return send(req, res, 200, TYPE['.json'], Buffer.from(JSON.stringify({ ...await live.get(), cuentas: accounts.ok })), { 'cache-control': 'no-store' });
    if (p === '/api/estado') return send(req, res, 200, TYPE['.json'], Buffer.from(JSON.stringify(live.src.map(s => ({ op: s.f.id, tipo: s.k, elementos: s.d?.entity?.length ?? null, haceSeg: s.ok ? Math.round((Date.now() - s.ok) / 1000) : null, error: s.err || null })))), { 'cache-control': 'no-store' });
    if (p === '/data/net.json') {
      if (req.headers['if-none-match'] === netEtag) { res.writeHead(304, { etag: netEtag }); return res.end(); }
      return send(req, res, 200, TYPE['.json'], netBody, { etag: netEtag, 'cache-control': 'no-cache', 'last-modified': new Date(live.net.built || Date.now()).toUTCString() });
    }
    if (p === '/') p = '/index.html';
    const file = path.join(PUB, p);
    if (!file.startsWith(PUB + path.sep)) return send(req, res, 404, 'text/plain', Buffer.from('No existe'));
    send(req, res, 200, TYPE[path.extname(file)] || 'application/octet-stream', await fs.readFile(file), { 'cache-control': 'no-cache' });
  } catch (e) {
    if (!res.headersSent) send(req, res, typeof e.code === 'number' ? e.code : ['ENOENT', 'EISDIR'].includes(e.code) || e instanceof URIError ? 404 : 500, 'text/plain', Buffer.from('No disponible'));
  }
}).listen(PORT, () => console.log(`Tximista en http://localhost:${PORT}`));
