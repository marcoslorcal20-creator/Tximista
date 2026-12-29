// Decide qué avisar: salidas, bajadas, trayectos habituales e incidencias de tus líneas. Lleva también la puntualidad.
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { DATA, today } from './build.mjs';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const T = vm.runInThisContext(await fs.readFile(path.join(ROOT, 'public/core.js'), 'utf8') + ';T');
const sha = s => createHash('sha256').update(s).digest('hex').slice(0, 16);

export class Notify {
  constructor(live, push) { this.live = live; this.push = push; this.seen = null; this.stats = { days: {}, trips: {} }; }
  async init() { try { this.stats = JSON.parse(await fs.readFile(path.join(DATA, 'stats.json'))); } catch {} return this; }
  load(net) { T.load(net); this.key = l => net.ops[net.lines[l][0]][0] + '|' + net.lines[l][1]; }
  async tick() {
    const out = await this.live.get(); T.setLive(out); this.measure(out); await this.alerts(out); await this.alarms();
  }
  // Un viaje cuenta una vez al día con su último retraso conocido; "a su hora" es hasta 3 min tarde
  measure(out) {
    const day = today(), S = this.stats; if (S.day !== day) { S.day = day; S.trips = {}; }
    for (const [i, d, r, x] of out.trips) {
      const pi = T.patOf(i), p = T.net.pats[pi], k = (i - T.base[pi]) * 3; if (T.day(d).replaceAll('-', '') !== day) continue;
      const pos = T.pos(pi, k, d); if (!pos && !x) continue;
      S.trips[this.live.ids.trips[i].join('|')] = [this.key(p.l), x ? 99 : T.delay(i, d, Math.min(p.s.length - 1, pos.c + 1))];
    }
    const agg = {}; for (const [l, v] of Object.values(S.trips)) { const a = (agg[l] ??= [0, 0, 0]); a[0]++; if (v <= 3) a[1]++; a[2] += Math.max(0, Math.min(v, 60)); }
    S.days[day] = agg; for (const d of Object.keys(S.days).sort().slice(0, -7)) delete S.days[d];
    if (!(Date.now() - this.saved < 120e3)) { this.saved = Date.now(); fs.writeFile(path.join(DATA, 'stats.json'), JSON.stringify(S)).catch(() => {}); }
  }
  async alerts(out) {
    const ids = out.alerts.map(a => [sha(a.op + a.h + a.d), a]); if (!ids.length && !this.seen) return;
    if (!this.seen) { this.seen = new Set(ids.map(x => x[0])); return; } // lo que ya estaba al arrancar no se reenvía
    for (const [id, a] of ids) {
      if (this.seen.has(id)) continue; this.seen.add(id); const keys = a.lines.map(this.key);
      for (const [s, v] of Object.entries(this.push.subs)) { const k = keys.find(x => v.lines?.includes(x)); if (k) await this.push.send(s, { title: `${k.split('|')[1]}: ${v.lang === 'eu' ? 'gorabehera' : 'incidencia'}`, body: (a.h || a.d).slice(0, 240), url: '#avisos', tag: id }); }
    }
  }
  async alarms() {
    const now = T.now(), day = today(); let dirty = false;
    for (const [id, v] of Object.entries(this.push.subs)) {
      const eu = v.lang === 'eu', keep = [];
      for (const a of v.alarms || []) {
        const m = this.live.trip.get(a.trip), d = Math.round((Date.parse(a.day) - Date.parse(T.day(0))) / 864e5); dirty = true;
        if (!m || !(d >= -1) || !T.net.pats[m[1]].s[a.j]) continue;
        const x = T.times(m[1], m[2], d)[a.j], p = T.net.pats[m[1]], L = T.net.lines[p.l][1], st = T.net.stops[p.s[a.j]][0], left = Math.floor(x.r - now), url = `#viaje-${m[1]}-${m[2]}-${d}-${a.j}`;
        if (x.dl === null) { await this.push.send(id, { title: eu ? `${L} bertan behera` : `${L} cancelado`, body: eu ? `${T.hm(x.m)}: ${st}` : `El de las ${T.hm(x.m)} en ${st}`, url, tag: a.trip }); continue; }
        if (left < -2) continue;
        if (left > a.min) { keep.push(a); continue; }
        const late = x.dl > 0 ? ` (+${x.dl} min)` : '';
        if (a.pre) { const f = T.times(m[1], m[2], d)[a.pre], to = T.net.stops[p.s[a.pre]]?.[0]; if (f) await this.push.send(id, { title: eu ? `2 geltoki falta dira: ${to}` : `Quedan 2 paradas para ${to}`, body: eu ? `${L}: ${T.hm(f.r)}${late}` : `${L}: llegas a las ${T.hm(f.r)}${late}`, url: `#viaje-${m[1]}-${m[2]}-${d}-${a.j}-${a.pre}`, tag: a.trip + 'off' }); continue; }
        await this.push.send(id, a.off
          ? { title: eu ? `Jaitsi hemen: ${st}` : `Bájate en ${st}`, body: eu ? `${L}: ${Math.max(0, left)} min barru iritsiko zara${late}` : `${L}: llegas en ${Math.max(0, left)} min${late}`, url, tag: a.trip + 'off' }
          : a.go ? { title: eu ? `Irten orain: ${L}, ${T.hm(x.r)}` : `Sal ya: ${L} a las ${T.hm(x.r)}`, body: eu ? `${a.go} min oinez: ${st}${late}` : `${a.go} min andando hasta ${st}${late}`, url, tag: a.trip }
          : { title: eu ? `${L}: ${Math.max(0, left)} min` : `${L} en ${Math.max(0, left)} min`, body: eu ? `${st}, ${T.hm(x.r)}${late}` : `Pasa por ${st} a las ${T.hm(x.r)}${late}`, url, tag: a.trip });
      }
      if (v.alarms?.length) v.alarms = keep;
      const td = Math.floor(now / 1440), wd = (new Date(Date.parse(T.day(td))).getUTCDay() + 6) % 7;
      // El de siempre: avisa si hoy no sale, se cancela o va tarde (y otra vez si el retraso crece 5 min)
      for (const u of v.usual || []) {
        const [h, m] = u.time.split(':'), at = td * 1440 + +h * 60 + +m; if (!u.on || !u.days.includes(wd) || now < at - 60 || now > at + 30) continue;
        const r = T.usual(u, td), s = u.sent?.day === day ? u.sent : null, L = u.line.split('|')[1]; if (!r || !['none', 'off', 'late'].includes(r.st) || (s && (s.st !== 'late' || (r.st === 'late' && r.x.dl < s.dl + 5)))) continue;
        u.sent = { day, st: r.st, dl: r.x?.dl || 0 }; dirty = true; const nx = r.next ? (eu ? `Hurrengoa, ${T.hm(r.next.r)}.` : `El siguiente, a las ${T.hm(r.next.r)}.`) : '';
        await this.push.send(id, { title: r.st === 'late' ? (eu ? `${L} ${r.x.dl} min berandu` : `Tu ${L} va ${r.x.dl} min tarde`) : r.st === 'off' ? (eu ? `${L} bertan behera` : `Tu ${L} de las ${u.time} está cancelado`) : (eu ? `Gaur ez da ateratzen: ${L}, ${u.time}` : `Hoy no sale tu ${L} de las ${u.time}`), body: r.st === 'late' ? (eu ? `${u.n}: ${T.hm(r.x.r)}` : `Pasa por ${u.n} a las ${T.hm(r.x.r)}`) : `${u.n}. ${nx}`, url: '#trayectos', tag: 'u' + u.id });
      }
      // Transbordos vigilados: un aviso si con los retrasos de ahora ya no da tiempo
      if (v.links?.length) {
        const left = []; for (const l of v.links) {
          const leg = x => { const m = this.live.trip.get(x.trip), d = Math.round((Date.parse(x.day) - Date.parse(T.day(0))) / 864e5); return m && d >= -1 && T.net.pats[m[1]].s[x.j] !== undefined ? { pi: m[1], k: m[2], d, e: x.j, b: x.j } : null; }, a = leg(l.a), b = leg(l.b); if (!a || !b) { dirty = true; continue; }
          const y = T.times(b.pi, b.k, b.d)[b.b], x = T.times(a.pi, a.k, a.d); if (now > Math.max(y.r, x[a.e].r) + 5) { dirty = true; continue; } left.push(l); if (l.sent || now < x[0].r - 30) continue;
          const g = T.gap(a, b, l.walk); if (g !== null && g >= 0) continue; l.sent = true; dirty = true; const p = T.net.pats[b.pi], L = T.net.lines[p.l][1], s = p.s[b.b], alt = T.departures([s], x[a.e].r + l.walk, x[a.e].r + l.walk + 180, 60).find(z => z.dl !== null && T.net.pats[z.pi].l === p.l && T.net.pats[z.pi].h === p.h);
          await this.push.send(id, { title: g === null ? (eu ? 'Aldaketa kolokan: bat bertan behera' : 'Transbordo en peligro: uno está cancelado') : (eu ? `Ez zara iristen: ${L}, ${T.hm(y.r)}` : `No llegas al ${L} de las ${T.hm(y.r)}`), body: alt ? (eu ? `${T.net.stops[s][0]}: hurrengoa ${T.hm(alt.r)}` : `El siguiente en ${T.net.stops[s][0]}, a las ${T.hm(alt.r)}`) : T.net.stops[s][0], url: '#ruta', tag: 'x' + l.b.trip });
        } v.links = left;
      }
      for (const j of v.trips || []) {
        const dow = (new Date(Date.parse(T.day(Math.floor(now / 1440)))).getUTCDay() + 6) % 7, [h, m] = j.time.split(':'), at = Math.floor(now / 1440) * 1440 + +h * 60 + +m;
        if (!j.on || !j.days.includes(dow) || j.sent === day || now < at - j.min - 5 || now > at + 90) continue;
        const o = T.plan(j.a, j.b, Math.max(now, at), false).list[0]; if (!o || o.dep - now > j.min) continue;
        j.sent = day; dirty = true; const f = o.legs.find(l => l.pi !== undefined), n = Math.max(0, Math.floor(o.dep - now));
        await this.push.send(id, { title: eu ? `${j.name}: irten ${n} min barru` : `${j.name}: sal en ${n} min`, body: eu ? `${T.net.lines[T.net.pats[f.pi].l][1]}, iritsiera ${T.hm(o.arr)}` : `${T.net.lines[T.net.pats[f.pi].l][1]}, llegas a las ${T.hm(o.arr)}`, url: '#trayectos', tag: 'j' + j.id });
      }
    }
    if (dirty) await this.push.save();
  }
}
