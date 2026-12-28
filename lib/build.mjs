// Descarga los horarios oficiales y los compacta en data/net.json (app) y data/trips.json (servidor).
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzip, eachRow } from './gtfs.mjs';
import { FEEDS } from './feeds.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA = process.env.DATA_DIR || path.join(ROOT, 'data');
const DAYS = 28;
export const today = (d = new Date()) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(d).replaceAll('-', '');
export const addDays = (s, n) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8) + n)).toISOString().slice(0, 10).replaceAll('-', '');
const sec = t => { const [h, m, s] = t.split(':'); return h * 3600 + m * 60 + +(s || 0); };
// Dentro de Gipuzkoa, de forma aproximada (deja fuera Ermua y Ondarroa).
const inG = (la, lo) => la > 42.92 && la < 43.41 && lo > (la > 43.15 ? -2.497 : -2.61) && lo < -1.72;
const SMALL = new Set(['de', 'del', 'la', 'las', 'los', 'el', 'y', 'eta', 'a', 'en']);
const title = s => s.toLowerCase().replace(/[\p{L}\d'’]+/gu, (w, i) => (i && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1)));
const tidy = s => (s = s.replace(/\s+/g, ' ').trim(), s === s.toUpperCase() ? title(s) : s);
const norm = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const dist = (a, b) => Math.hypot((a[1] - b[1]) * 111200, (a[2] - b[2]) * 80900);

async function download(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(45000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { if (i >= tries) throw e; await new Promise(r => setTimeout(r, 1500 * i)); }
  }
}
function simplify(p, tol) {
  const keep = new Uint8Array(p.length), st = [[0, p.length - 1]]; keep[0] = keep[p.length - 1] = 1;
  while (st.length) {
    const [a, b] = st.pop(); let m = 0, k = -1;
    const dx = (p[b][1] - p[a][1]) * 80900, dy = (p[b][0] - p[a][0]) * 111200, L = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const x = (p[i][1] - p[a][1]) * 80900, y = (p[i][0] - p[a][0]) * 111200;
      const t = L ? Math.max(0, Math.min(1, (x * dx + y * dy) / L)) : 0, d = Math.hypot(x - t * dx, y - t * dy);
      if (d > m) { m = d; k = i; }
    }
    if (m > tol) { keep[k] = 1; st.push([a, k], [k, b]); }
  }
  return p.filter((_, i) => keep[i]);
}

export async function build({ local, log = console.log } = {}) {
  const day0 = today(), days = Array.from({ length: DAYS }, (_, i) => addDays(day0, i));
  const net = { day0, days: DAYS, built: Date.now(), ops: [], missing: [], lines: [], stops: [], svcs: [], shapes: [], pats: [] };
  const opIx = new Map(), svcIx = new Map(), byName = new Map(), trips = [], stopIds = {}, lineIds = {};
  await fs.mkdir(path.join(DATA, 'zip'), { recursive: true });

  for (const feed of FEEDS) {
    const cache = path.join(DATA, 'zip', feed.id + '.zip');
    try {
      let buf;
      if (local) buf = await fs.readFile(cache);
      else {
        try { buf = await download(feed.zip); unzip(buf); await fs.writeFile(cache, buf); }
        catch (e) { log(`${feed.id}: descarga fallida (${e.message}), uso la última copia`); buf = await fs.readFile(cache); }
      }
      addFeed(feed, unzip(buf));
    } catch (e) { net.missing.push(feed.id); log(`${feed.id}: SIN DATOS (${e.message})`); }
  }

  function addFeed(feed, z) {
    const file = n => z.get(n)?.();
    const on = new Map(), set = (id, i, v) => { let a = on.get(id); if (!a) on.set(id, a = new Uint8Array(DAYS)); a[i] = v; };
    const DOW = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const dow = days.map(d => DOW[new Date(Date.UTC(+d.slice(0, 4), d.slice(4, 6) - 1, +d.slice(6))).getUTCDay()]);
    eachRow(file('calendar.txt'), g => days.forEach((d, i) => { if (g(dow[i]) === '1' && d >= g('start_date') && d <= g('end_date')) set(g('service_id'), i, 1); }));
    eachRow(file('calendar_dates.txt'), g => { const i = days.indexOf(g('date')); if (i >= 0) set(g('service_id'), i, g('exception_type') === '1' ? 1 : 0); });

    const st = new Map();
    eachRow(file('stops.txt'), g => st.set(g('stop_id'), { n: tidy(g('stop_name')), a: +g('stop_lat'), o: +g('stop_lon'), p: g('parent_station') }));
    const tr = new Map();
    eachRow(file('trips.txt'), g => {
      if (!on.get(g('service_id'))?.includes(1) || (feed.only && !feed.only.test(g('route_id')))) return;
      tr.set(g('trip_id'), { id: g('trip_id'), r: g('route_id'), s: g('service_id'), h: tidy(g('trip_headsign')), d: g('direction_id'), g: g('shape_id'), x: [] });
    });
    eachRow(file('stop_times.txt'), g => {
      const t = tr.get(g('trip_id')); if (!t) return;
      const d = g('departure_time') || g('arrival_time'); if (!d) return;
      t.x.push([+g('stop_sequence'), g('stop_id'), Math.floor(sec(d) / 60), (g('pickup_type') === '1' ? 1 : 0) | (g('drop_off_type') === '1' ? 2 : 0)]);
    });
    const routes = new Map();
    eachRow(file('routes.txt'), g => routes.set(g('route_id'), { s: g('route_short_name'), l: g('route_long_name'), y: +g('route_type'), c: g('route_color'), t: g('route_text_color') }));

    if (!opIx.has(feed.n)) { opIx.set(feed.n, net.ops.length); net.ops.push([feed.n, feed.c, feed.rt ? 1 : 0]); }
    const op = opIx.get(feed.n), smap = stopIds[feed.id] = {}, lmap = lineIds[feed.id] = {}, pat = new Map(), shp = new Map();
    const stopOf = id => {
      if (smap[id] !== undefined) return smap[id];
      const s = st.get(id), q = s.p && st.get(s.p) || s, k = norm(q.n);
      const c = (byName.get(k) || []).find(i => dist(net.stops[i], [0, q.a, q.o]) < 35);
      if (c !== undefined) return smap[id] = c;
      const i = net.stops.length; net.stops.push([q.n, +q.a.toFixed(5), +q.o.toFixed(5)]);
      byName.set(k, [...(byName.get(k) || []), i]);
      return smap[id] = i;
    };
    const lineOf = id => {
      const r = routes.get(id);
      let l = r.l.replace(/\s+/g, ' ').trim(), s = (r.s || '').trim();
      const m = l.match(/^([A-Za-z]{0,3}\d+[A-Za-z]?)\s*-\s*(.+)$/); if (m && norm(m[1]) === norm(s)) l = m[2];
      l = l.split(/\s*[>]\s*/).map(x => (/[a-z][A-Z]/.test(x) || x !== x.toUpperCase() && /[A-Z]/.test(x.slice(1)) ? x : title(x))).join(' – ').replace(/^\s*-|-\s*$/g, '');
      if (s.length > 7) s = title(s);
      if (!s) s = l.slice(0, 8);
      const key = op + '|' + s + (feed.id.startsWith('renfe') ? '' : '|' + id + feed.id);
      let i = lmap[id] ?? net.lines.findIndex(x => x.k === key);
      if (i < 0) {
        const own = feed.id === 'euskotren' && r.c;
        if (feed.id === 'renfe_cercanias') l = 'Irun – Donostia – Brinkola';
        if (feed.id === 'renfe_media' && !l) l = 'Trenes por Donostia e Irun';
        l = l.replace(/(^| – )(\p{Ll})/gu, (_, a, b) => a + b.toUpperCase());
        i = net.lines.length; net.lines.push({ k: key, v: [op, s, l, own ? '#' + r.c : feed.c, r.y] });
      }
      return lmap[id] = i;
    };
    let n = 0;
    for (const t of tr.values()) {
      t.x = t.x.filter(x => st.has(x[1])).sort((a, b) => a[0] - b[0]);
      if (t.x.length < 2) continue;
      if (t.x.filter(x => { const s = st.get(x[1]); return inG(s.a, s.o); }).length < 2) continue;
      const line = lineOf(t.r), ss = t.x.map(x => stopOf(x[1])), last = ss.length - 1;
      const fl = t.x.map((x, i) => (i === 0 ? x[3] & 1 : i === last ? x[3] & 2 : x[3])).join('');
      const key = [line, t.h, ss.join(), t.g, fl].join('|');
      let p = pat.get(key);
      if (!p) {
        let g = -1;
        if (t.g) { if (!shp.has(t.g)) { shp.set(t.g, net.shapes.length); net.shapes.push(null); } g = shp.get(t.g); }
        const end = net.stops[ss[last]][0], h = !t.h || /^\d+$/.test(t.h) || feed.id.startsWith('renfe') ? end : t.h;
        pat.set(key, p = { l: line, h, d: +t.d || 0, s: ss, g, f: /[^0]/.test(fl) ? fl : 0, p: [], t: [], P: new Map() });
        net.pats.push(p);
      }
      const s0 = t.x[0][2]; let prev = s0;
      const prof = t.x.map(x => { const v = Math.max(0, x[2] - prev); prev = Math.max(prev, x[2]); return v; }), pk = prof.join();
      if (!p.P.has(pk)) { p.P.set(pk, p.p.length); p.p.push(prof); }
      const bits = [...on.get(t.s)].join('');
      if (!svcIx.has(bits)) { svcIx.set(bits, net.svcs.length); net.svcs.push(bits); }
      p.t.push([svcIx.get(bits), s0, p.P.get(pk), feed.id, t.id]); n++;
    }
    const pts = new Map();
    eachRow(file('shapes.txt'), g => { const id = g('shape_id'); if (!shp.has(id)) return; let a = pts.get(id); if (!a) pts.set(id, a = []); a.push([+g('shape_pt_lat'), +g('shape_pt_lon'), +g('shape_pt_sequence')]); });
    for (const [id, i] of shp) {
      const a = pts.get(id); if (!a || a.length < 2) continue;
      a.sort((x, y) => x[2] - y[2]);
      let la = 0, lo = 0;
      net.shapes[i] = simplify(a, 6).flatMap(p => { const A = Math.round(p[0] * 1e5), O = Math.round(p[1] * 1e5), r = [A - la, O - lo]; la = A; lo = O; return r; });
    }
    log(`${feed.id}: ${n} viajes`);
  }

  for (const p of net.pats) {
    delete p.P; p.t.sort((a, b) => a[1] - b[1]);
    for (const t of p.t) trips.push([t[3], t[4]]);
    p.t = p.t.flatMap(t => t.slice(0, 3));
  }
  net.lines = net.lines.map(l => l.v);
  if (!net.pats.length) throw new Error('No se ha podido cargar ningún horario');
  // "Irun - Calle larguísima 9, Embajador Aristegi" pasa a "Embajador Aristegi (Irun)"; el oficial se guarda para buscar por calle
  const count = {}; for (const s of net.stops) { const t = s[0].split(' - ')[0]; if (s[0].includes(' - ')) count[t] = (count[t] || 0) + 1; }
  const up = s => s.replace(/(^|[(\- ])(\p{Ll})/gu, (_w, a, b) => a + b.toUpperCase()), pretty = n => {
    const m = n.match(/^(.+?) - (.+)$/); if (!m || !(count[m[1]] >= 4) || /\d/.test(m[1])) return n.replace(/\((\p{Ll}+)\)/gu, (_w, a) => `(${up(a)})`);
    const i = m[2].lastIndexOf(', '), nick = i > 0 ? m[2].slice(i + 2).replace(/\s*\(.*/, '').trim() : ''; return `${/\p{L}{3}/u.test(nick) && !/parean$/i.test(nick) ? nick : m[2]} (${up(m[1])})`;
  };
  for (const s of net.stops) { const p = pretty(s[0]); if (p !== s[0]) { s[3] = s[0]; s[0] = p; } } for (const p of net.pats) p.h = pretty(p.h);
  net.v = net.built.toString(36);
  await fs.writeFile(path.join(DATA, 'trips.json'), JSON.stringify({ v: net.v, trips, stopIds, lineIds }));
  await fs.writeFile(path.join(DATA, 'net.json'), JSON.stringify(net));
  log(`Total: ${net.stops.length} paradas, ${net.lines.length} líneas, ${net.pats.length} recorridos, ${trips.length} viajes; faltan: ${net.missing.join(', ') || 'ninguno'}`);
  return net;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) await build({ local: process.argv.includes('--local') });
