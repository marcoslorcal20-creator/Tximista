// Une los ficheros en directo de cada operador en un único JSON pequeño para la app.
import { decodeFeed } from './gtfs.mjs';
import { FEEDS } from './feeds.mjs';
import { today, addDays } from './build.mjs';

const EVERY = { veh: 25e3, upd: 25e3, alr: 300e3 }, EMPTY = 120e3, STALE = 600;
const val = x => (x == null ? undefined : Number(x));
const txt = o => { const t = o?.translation || []; return (t.find(x => x.language?.startsWith('es')) || t[0])?.text?.trim() || ''; };

// Renfe publica JSON con nombres distintos: se pasa a la misma forma que el protobuf.
function fromJson(d) {
  return { header: { timestamp: val(d.header?.timestamp) }, entity: (d.entity || []).map(e => ({
    vehicle: e.vehicle && { trip: e.vehicle.trip, position: { lat: e.vehicle.position?.latitude, lon: e.vehicle.position?.longitude }, timestamp: val(e.vehicle.timestamp), vehicle: { id: e.vehicle.vehicle?.id } },
    tripUpdate: e.tripUpdate && { trip: { ...e.tripUpdate.trip, rel: e.tripUpdate.trip?.scheduleRelationship === 'CANCELED' ? 3 : 0 }, delay: val(e.tripUpdate.delay), stopTimeUpdate: (e.tripUpdate.stopTimeUpdate || []).map(u => ({ stopId: u.stopId, rel: u.scheduleRelationship === 'SKIPPED' ? 1 : 0, arrival: u.arrival && { time: val(u.arrival.time), delay: val(u.arrival.delay) }, departure: u.departure && { time: val(u.departure.time), delay: val(u.departure.delay) } })) },
    alert: e.alert && { period: (e.alert.activePeriod || []).map(p => ({ start: val(p.start), end: val(p.end) })), informed: e.alert.informedEntity, header: e.alert.headerText, description: e.alert.descriptionText },
  })) };
}
// Segundos epoch de la medianoche de Madrid de un día AAAAMMDD.
export function midnight(day) {
  const u = Date.UTC(+day.slice(0, 4), day.slice(4, 6) - 1, +day.slice(6)) / 1000;
  const h = +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23' }).format(new Date(u * 1000));
  return u - h * 3600;
}

export class Live {
  constructor(net, ids) {
    this.src = []; this.busy = null; this.load(net, ids);
    for (const f of FEEDS) if (f.rt) for (const k of ['veh', 'upd', 'alr']) if (f.rt[k]) this.src.push({ f, k, url: f.rt[k], next: 0, d: null, ok: 0 });
  }
  load(net, ids) {
    this.net = net; this.ids = ids; this.trip = new Map(); let i = 0;
    net.pats.forEach((p, pi) => { for (let k = 0; k < p.t.length; k += 3) { const [f, id] = ids.trips[i]; this.trip.set(f + '|' + id, [i, pi, k]); i++; } });
  }
  async refresh() {
    const now = Date.now(), due = this.src.filter(s => s.next <= now).sort((a, b) => (a.k === 'alr') - (b.k === 'alr'));
    if (!due.length) return;
    const work = async () => { for (let s; (s = due.shift());) await this.pull(s); };
    await Promise.all([work(), work(), work(), work()]);
  }
  async pull(s) {
    try {
      const get = () => fetch(s.url, { signal: AbortSignal.timeout(9000) });
      const r = await get().catch(() => new Promise(ok => setTimeout(ok, 400)).then(get));
      if (!r.ok) throw new Error('HTTP ' + r.status);
      s.d = s.f.rt.json ? fromJson(await r.json()) : decodeFeed(Buffer.from(await r.arrayBuffer()));
      s.ok = Date.now(); s.err = null;
      s.next = Date.now() + Math.max(EVERY[s.k], s.d.entity?.length ? 0 : EMPTY);
    } catch (e) { s.err = e.message; s.next = Date.now() + 10e3; if (Date.now() - s.ok > 180e3 && s.k !== 'alr') s.d = null; }
  }
  // Responde al momento con lo último y refresca por detrás; solo espera la primera vez.
  async get() {
    this.busy ??= this.refresh().catch(() => {}).finally(() => { this.busy = null; this.out = this.merge(); });
    if (!this.out || Date.now() - this.out.t > 60e3) await Promise.race([this.busy, new Promise(r => setTimeout(r, 3000))]);
    return this.out || this.merge();
  }
  dayOf(tr, start) {
    const now = Date.now() / 1000, t = today(), opts = tr.startDate ? [tr.startDate] : [addDays(t, -1), t];
    let best = null;
    for (const d of opts) { const m = midnight(d), x = Math.abs(m + start * 60 - now); if (!best || x < best.x) best = { x, m, i: Math.round((m - midnight(this.net.day0)) / 86400) }; }
    return best;
  }
  merge() {
    const { net, ids } = this, trips = new Map(), veh = [], alerts = [], ops = {}, now = Date.now() / 1000;
    for (const s of this.src) {
      const id = s.f.id, n = s.d?.entity?.length || 0;
      if (s.k !== 'alr' && n) ops[s.f.n] = 1;
      for (const e of s.d?.entity || []) {
        if (e.tripUpdate) {
          const u = e.tripUpdate, m = this.trip.get(id + '|' + u.trip?.tripId); if (!m) continue;
          const [ti, pi, k] = m, p = net.pats[pi], day = this.dayOf(u.trip, p.t[k + 1]), prof = p.p[p.t[k + 2]];
          if (u.trip.rel === 3) { trips.set(ti, [ti, day.i, [], 1]); continue; }
          const at = []; let a = p.t[k + 1]; for (const x of prof) at.push(a += x);
          const r = []; let pos = 0;
          for (const x of u.stopTimeUpdate || []) {
            const g = ids.stopIds[id]?.[x.stopId]; if (g === undefined || x.rel === 1) continue;
            const j = p.s.indexOf(g, pos); if (j < 0) continue; pos = j;
            const ev = x.departure || x.arrival; if (!ev) continue;
            const d = ev.time ? Math.floor((ev.time - day.m) / 60) - at[j] : ev.delay !== undefined ? Math.round(ev.delay / 60) : null;
            if (d === null || Math.abs(d) > 240) continue;
            if (!r.length || r.at(-1) !== d) r.push(j, d);
          }
          if (!r.length && u.delay !== undefined) r.push(0, Math.round(u.delay / 60));
          if (r.length) trips.set(ti, [ti, day.i, r]);
        } else if (e.vehicle) {
          const v = e.vehicle, m = this.trip.get(id + '|' + v.trip?.tripId), q = v.position;
          if (!q?.lat || !m || (v.timestamp && now - v.timestamp > STALE)) continue;
          veh.push([m[0], this.dayOf(v.trip, net.pats[m[1]].t[m[2] + 1]).i, +q.lat.toFixed(5), +q.lon.toFixed(5), v.timestamp || s.d.header?.timestamp || 0]);
        } else if (e.alert) {
          const a = e.alert; if (a.period?.length && !a.period.some(p => (!p.start || p.start < now + 86400 * 7) && (!p.end || p.end > now))) continue;
          const inf = a.informed || [], lines = [...new Set(inf.map(x => ids.lineIds[id]?.[x.routeId]).filter(x => x !== undefined))];
          if (id.startsWith('renfe') && !lines.length) continue;
          const h = txt(a.header), d = txt(a.description);
          if (h || d) alerts.push({ op: s.f.n, h, d: d === h ? '' : d, lines, start: a.period?.[0]?.start });
        }
      }
    }
    return { v: net.v, t: Date.now(), ops: Object.keys(ops), trips: [...trips.values()], veh, alerts };
  }
}
