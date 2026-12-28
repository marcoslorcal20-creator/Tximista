// Datos, cálculo de salidas y planificador. Los tiempos son minutos desde la medianoche del primer día de datos.
const T = {
  net: null, live: null, trips: new Map(), dead: new Map(), base: [], at: [], byStop: [], walk: [], alt: 0,
  load(net) {
    T.net = net; T.idx = null; T.base = []; T.byStop = net.stops.map(() => []); let n = 0;
    net.pats.forEach((p, i) => {
      T.base.push(n); n += p.t.length / 3;
      p.c = p.p.map(a => { let s = 0; return a.map(x => (s += x)); });
      p.s.forEach((s, j) => T.byStop[s].push([i, j]));
    });
    // Medianoche de Madrid del primer día
    T.zero = T.midnight(net.day0);
    const cell = new Map(), K = 0.006, key = (a, b) => a + ',' + b;
    net.stops.forEach((s, i) => { const k = key(Math.floor(s[1] / K), Math.floor(s[2] / K)); cell.has(k) ? cell.get(k).push(i) : cell.set(k, [i]); });
    T.near = (la, lo, max) => {
      const r = [], a = Math.floor(la / K), o = Math.floor(lo / K), w = Math.ceil(max / 480);
      for (let x = a - w; x <= a + w; x++) for (let y = o - w; y <= o + w; y++) for (const i of cell.get(key(x, y)) || []) { const d = T.dist(la, lo, net.stops[i][1], net.stops[i][2]); if (d <= max) r.push([i, d]); }
      return r.sort((x, y) => x[1] - y[1]);
    };
    T.walk = net.stops.map((s, i) => T.near(s[1], s[2], 450).filter(x => x[0] !== i));
  },
  midnight(d) {
    const u = Date.UTC(+d.slice(0, 4), d.slice(4, 6) - 1, +d.slice(6));
    const h = +new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Madrid', hour: '2-digit', hourCycle: 'h23' }).format(new Date(u));
    return u - h * 36e5;
  },
  dist: (a, b, c, d) => Math.hypot((a - c) * 111200, (b - d) * 80900),
  walkMin: m => Math.max(1, Math.ceil(m * 1.3 / 75)),
  now: () => (Date.now() - T.zero) / 60000,
  // Igual en castellano que en euskera: Aristegui = Aristegi, Chingudi = Txingudi, Vidasoa = Bidasoa
  fold: s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/gu(?=[ei])/g, 'g').replace(/qu/g, 'k').replace(/c(?=[ei])/g, 'z').replace(/ch|tx|ts|tz/g, 'x').replace(/c/g, 'k').replace(/v/g, 'b').replace(/y/g, 'i').replace(/h/g, ''),
  rail: l => T.net.lines[l][4] !== 3,
  find(q, max = 25, ok = () => true) {
    const N = T.net, w = T.fold(q).split(/[^a-z0-9ñ]+/).filter(Boolean); if (!w.length) return []; T.idx ??= N.stops.map(s => T.fold(s[0] + ' ' + (s[3] || '')));
    return T.idx.map((n, i) => [i, n]).filter(([i, n]) => w.every(x => n.includes(x)) && ok(i)).map(([i, n]) => [i, (n.startsWith(w[0]) ? 0 : 1) * 40 + N.stops[i][0].length - Math.min(30, T.byStop[i].length) - (T.byStop[i].some(([p]) => T.rail(N.pats[p].l)) ? 25 : 0)]).sort((a, b) => a[1] - b[1]).slice(0, max).map(x => x[0]);
  },
  hm(m) { m = ((Math.floor(m) % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); },
  // Fecha AAAA-MM-DD del día n de los datos
  day(n) { const s = T.net.day0; return new Date(Date.UTC(+s.slice(0, 4), s.slice(4, 6) - 1, +s.slice(6) + n)).toISOString().slice(0, 10); },
  setLive(l) {
    T.live = l; T.trips = new Map(); T.veh = new Map();
    if (!l || l.v !== T.net.v) { T.live = null; return; }
    for (const [i, d, r, x] of l.trips) T.trips.set(i + ':' + d, x ? null : r);
    const old = T.glide, t0 = Date.now(); T.glide = new Map();
    for (const [i, d, la, lo, t] of l.veh) {
      const k = i + ':' + d; T.veh.set(k, [la, lo, t]);
      const pi = T.patOf(i), L = T.project(pi, la, lo); if (L === null) continue;
      const ts = t ? (t > 1e11 ? t : t * 1000) : l.t; if (t0 - ts > 9e5) continue; // un GPS de hace más de 15 min no vale
      const o = old.get(k), g = { pi, k: (i - T.base[pi]) * 3, d, L, ts, e: 0, t: t0 }; if (o && o.L === L && o.ts === ts) { T.glide.set(k, o); continue; }
      if (o) { const e = T.slide(o) - T.slide(g); g.e = Math.abs(e) > 1500 ? 0 : e; } T.glide.set(k, g);
    }
  },
  veh: new Map(), glide: new Map(),
  // El GPS llega con minutos de retraso: se avanza desde la última posición al ritmo del horario, y el error se corrige poco a poco
  slide(g, t = Date.now()) {
    const p = T.net.pats[g.pi], c = p.c[p.t[g.k + 2]], at = T.shape(g.pi).at, n = at.length, start = g.d * 1440 + p.t[g.k + 1] + c[0]; let j = 0; while (j < n - 2 && at[j + 1] <= g.L) j++;
    let w = at[j + 1] - at[j], m = c[j] + (w > 0 ? Math.max(0, Math.min(1, (g.L - at[j]) / w)) : 0) * (c[j + 1] - c[j]), age = (t - g.ts) / 6e4;
    if (g.L - at[0] < 80) age = Math.min(age, (t - T.zero) / 6e4 - start); m += Math.max(0, Math.min(8, age));
    j = 0; while (j < n - 2 && c[j + 1] <= m) j++; w = c[j + 1] - c[j]; const L = Math.max(g.L, at[j] + (w > 0 ? Math.max(0, Math.min(1, (m - c[j]) / w)) : 1) * (at[j + 1] - at[j]));
    return L + g.e * Math.max(0, 1 - (t - g.t) / 45000);
  },
  patOf(i) { let a = 0, b = T.base.length - 1; while (a < b) { const m = (a + b + 1) >> 1; T.base[m] <= i ? (a = m) : (b = m - 1); } return a; },
  // Metros recorridos a lo largo de la línea para un punto GPS; null si está fuera del recorrido
  project(pi, la, lo) {
    const { g, L } = T.shape(pi); let bd = 160, bl = null;
    for (let i = 0; i < g.length - 1; i++) {
      const dx = (g[i + 1][1] - g[i][1]) * 80900, dy = (g[i + 1][0] - g[i][0]) * 111200, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((lo - g[i][1]) * 80900 * dx + (la - g[i][0]) * 111200 * dy) / l2)) : 0;
      const d = T.dist(la, lo, g[i][0] + t * (g[i + 1][0] - g[i][0]), g[i][1] + t * (g[i + 1][1] - g[i][1])); if (d < bd) { bd = d; bl = L[i] + t * (L[i + 1] - L[i]); }
    } return bl;
  },
  // Punto exacto (lat, lon) a L metros del inicio
  point(pi, L) {
    const G = T.shape(pi); let a = 0, b = G.L.length - 2; while (a < b) { const m = (a + b + 1) >> 1; G.L[m] <= L ? (a = m) : (b = m - 1); }
    const q = G.L[a + 1] - G.L[a], u = q ? Math.max(0, Math.min(1, (L - G.L[a]) / q)) : 0;
    return [G.g[a][0] + u * (G.g[a + 1][0] - G.g[a][0]), G.g[a][1] + u * (G.g[a + 1][1] - G.g[a][1])];
  },
  // Dónde está un viaje: metros, tramo c (última parada pasada), fracción f y si es GPS real. null si no circula
  pos(pi, k, d, now = T.now(), t = T.times(pi, k, d)) {
    const key = T.base[pi] + k / 3 + ':' + d, g = T.glide.get(key), at = T.shape(pi).at, n = at.length;
    if (g) { const L = T.slide(g); let c = 0; while (c < n - 2 && at[c + 1] <= L) c++; const w = at[c + 1] - at[c]; return { L, c, f: w > 0 ? Math.max(0, Math.min(1, (L - at[c]) / w)) : 0, real: true, age: (Date.now() - g.ts) / 1000 }; }
    if (now < t[0].r || now > t[n - 1].r + .5) return null;
    let c = 0; while (c < n - 2 && t[c + 1].r <= now) c++;
    const w = t[c + 1].r - t[c].r, f = w > 0 ? Math.max(0, Math.min(1, (now - t[c].r) / w)) : 1; return { L: at[c] + f * (at[c + 1] - at[c]), c, f, real: false };
  },
  on: (svc, d) => d >= 0 && T.net.svcs[svc][d] === '1',
  // Retraso en minutos en la parada j; undefined si no hay directo; null si está cancelado
  delay(i, d, j) {
    const r = T.trips.get(i + ':' + d); if (!r) return r;
    let v = r[1]; for (let k = 0; k < r.length && r[k] <= j; k += 2) v = r[k + 1]; return v;
  },
  // Salidas de un conjunto de paradas entre dos momentos
  departures(stops, from, to, max = 40, arr = false) {
    const out = [], set = new Set(), P = T.net.pats;
    for (const s of stops) for (const [pi, j] of T.byStop[s]) {
      const p = P[pi]; if (arr ? !j || (p.f && p.f[j] & 2) : j === p.s.length - 1 || (p.f && p.f[j] & 1)) continue;
      for (let d = Math.floor(from / 1440) - 1; d <= Math.floor(to / 1440); d++) for (let k = 0; k < p.t.length; k += 3) {
        const m = d * 1440 + p.t[k + 1] + p.c[p.t[k + 2]][j];
        if (m > to || m < from - 90 || !T.on(p.t[k], d)) continue;
        const i = T.base[pi] + k / 3, dl = T.delay(i, d, j), r = m + (dl || 0);
        if (r < from || set.has(i + ':' + d + j)) continue;
        set.add(i + ':' + d + j); out.push({ pi, k, d, j, i, m, r, dl, s });
      }
    }
    return out.sort((a, b) => a.r - b.r).slice(0, max);
  },
  times(pi, k, d) {
    const p = T.net.pats[pi], i = T.base[pi] + k / 3, b = d * 1440 + p.t[k + 1];
    return p.c[p.t[k + 2]].map((c, j) => { const dl = T.delay(i, d, j); return { m: b + c, r: b + c + (dl || 0), dl }; });
  },
  // RAPTOR: llegada más temprana con hasta 3 transbordos
  raptor(from, to, start) {
    const N = T.net.stops.length, P = T.net.pats, best = new Float64Array(N).fill(Infinity), R = [], end = new Map(to);
    let mark = new Set(), goal = Infinity; const found = [];
    const r0 = new Float64Array(N).fill(Infinity), b0 = new Map();
    for (const [s, w] of from) { r0[s] = best[s] = start + w; b0.set(s, { walk0: w }); mark.add(s); }
    R.push([r0, b0]);
    for (let n = 1; n <= 4 && mark.size; n++) {
      const prev = R[n - 1][0], cur = Float64Array.from(prev), back = new Map(), q = new Map(), nm = new Set();
      for (const s of mark) for (const [pi, j] of T.byStop[s]) if (!q.has(pi) || q.get(pi) > j) q.set(pi, j);
      for (const [pi, j0] of q) {
        const p = P[pi]; let tr = null, bj = 0, tt = null;
        for (let j = j0; j < p.s.length; j++) {
          const s = p.s[j], f = p.f ? +p.f[j] : 0;
          if (tr && !(f & 2)) { const a = tt[j]; if (a < best[s] && a < goal) { best[s] = cur[s] = a; back.set(s, { pi, k: tr[0], d: tr[1], b: bj, e: j, from: p.s[bj] }); nm.add(s); } }
          if (!(f & 1) && prev[s] < Infinity && (!tr || prev[s] < tt[j])) {
            const need = prev[s] + (n > 1 && R[n - 1][1].get(s)?.pi !== undefined ? 1 : 0), e = T.catchTrip(pi, j, need);
            if (e && (!tr || e[2] < tt[j])) { tr = e; bj = j; const i = T.base[pi] + e[0] / 3, b = e[1] * 1440 + p.t[e[0] + 1]; tt = p.c[p.t[e[0] + 2]].map((c, x) => b + c + (T.delay(i, e[1], x) || 0)); }
          }
        }
      }
      for (const s of [...nm]) { if (back.get(s).pi === undefined) continue; for (const [z, m] of T.walk[s]) { const a = cur[s] + T.walkMin(m); if (a < best[z] && a < goal) { best[z] = cur[z] = a; back.set(z, { w: s, m: T.walkMin(m), ride: back.get(s) }); nm.add(z); } } }
      R.push([cur, back]);
      let g = null; for (const s of nm) { const w = end.get(s); if (w !== undefined && cur[s] + w < goal) { goal = cur[s] + w; g = s; } }
      if (g !== null) found.push([n, g, goal]);
      mark = nm;
    }
    return found.map(([n, s, arr]) => {
      const legs = [{ walk: end.get(s), a: s, b: null }];
      while (n > 0) {
        let b = R[n][1].get(s); if (!b) { n--; continue; }
        if (b.w !== undefined) { legs.unshift({ walk: b.m, a: b.w, b: s }); s = b.w; b = b.ride; }
        legs.unshift({ ...b }); s = b.from; n--;
      }
      const w = R[0][1].get(s).walk0; legs.unshift({ walk: w, a: null, b: s });
      const f = legs.find(l => l.pi !== undefined), dep = T.times(f.pi, f.k, f.d)[f.b].r;
      return { legs, dep: dep - w, arr, n: legs.filter(l => l.pi !== undefined).length };
    });
  },
  catchTrip(pi, j, t) {
    const p = T.net.pats[pi]; let b = null;
    for (let d = Math.max(0, Math.floor(t / 1440) - 1); d <= Math.floor(t / 1440) + (t % 1440 > 1080 ? 1 : 0); d++) for (let k = 0; k < p.t.length; k += 3) {
      const m = d * 1440 + p.t[k + 1] + p.c[p.t[k + 2]][j]; if (m < t - 60 || (b && m > b[2] + 60) || !T.on(p.t[k], d)) continue;
      const dl = T.delay(T.base[pi] + k / 3, d, j); if (dl === null) continue;
      const r = m + (dl || 0); if (r >= t && (!b || r < b[2])) b = [k, d, r];
    }
    return b;
  },
  plan(a, b, when, arrive) {
    const acc = p => { let r = T.near(p[1], p[2], 900); if (!r.length) r = T.near(p[1], p[2], 2500); return r.map(([s, m]) => [s, m < 15 ? 0 : T.walkMin(m)]); };
    const A = acc(a), B = acc(b), direct = T.dist(a[1], a[2], b[1], b[2]), out = new Map();
    let t = arrive ? when - Math.max(60, direct / 1000 * 3 + 75) : when;
    for (let i = 0; i < (arrive ? 14 : 5); i++) {
      const r = T.raptor(A, B, t); if (!r.length) break;
      for (const o of r) if (!arrive || o.arr <= when) out.set(o.legs.map(l => (l.pi === undefined ? 'w' : l.pi + '.' + l.k + '.' + l.d + '.' + l.b)).join(), o);
      const next = Math.min(...r.map(o => o.dep)) + 1; if (next <= t) t++; else t = next;
      if (arrive && t > when) break;
    }
    let l = [...out.values()];
    l = l.filter(o => !l.some(x => x !== o && x.dep >= o.dep && x.arr <= o.arr && x.n <= o.n && (x.dep > o.dep || x.arr < o.arr || x.n < o.n)));
    l.sort(arrive ? (x, y) => y.dep - x.dep : (x, y) => x.arr - y.arr || x.n - y.n);
    return { list: l.slice(0, 6), walk: direct < 1800 ? T.walkMin(direct) : 0 };
  },
  shape(pi) {
    const p = T.net.pats[pi]; if (p.G) return p.G;
    const f = T.net.shapes[p.g], S = T.net.stops; let g = [];
    if (f) { let a = 0, o = 0; for (let i = 0; i < f.length; i += 2) g.push([(a += f[i]) / 1e5, (o += f[i + 1]) / 1e5]); } else g = p.s.map(s => [S[s][1], S[s][2]]);
    const L = [0]; for (let i = 1; i < g.length; i++) L.push(L[i - 1] + T.dist(...g[i - 1], ...g[i]));
    // Distancia de cada parada a lo largo del recorrido, siempre creciente
    let k = 0; const at = p.s.map(s => {
      let bd = Infinity, bk = k, bl = L[k]; const y = S[s][1], x = S[s][2];
      for (let i = k; i < g.length - 1; i++) {
        const dx = (g[i + 1][1] - g[i][1]) * 80900, dy = (g[i + 1][0] - g[i][0]) * 111200, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, ((x - g[i][1]) * 80900 * dx + (y - g[i][0]) * 111200 * dy) / l2)) : 0;
        const d = T.dist(y, x, g[i][0] + t * (g[i + 1][0] - g[i][0]), g[i][1] + t * (g[i + 1][1] - g[i][1]));
        if (d < bd - 1) { bd = d; bk = i; bl = L[i] + t * (L[i + 1] - L[i]); } else if (bd < 40 && L[i] - bl > 400) break;
      }
      k = bk; return bl;
    });
    return (p.G = { g, L, at });
  },
  running(now) {
    const out = [], d1 = Math.floor(now / 1440);
    T.net.pats.forEach((p, pi) => { for (let d = d1 - 1; d <= d1; d++) for (let k = 0; k < p.t.length; k += 3) {
      const a = d * 1440 + p.t[k + 1]; if (a > now + 5 || a + p.c[p.t[k + 2]].at(-1) < now - 45 || !T.on(p.t[k], d)) continue;
      const i = T.base[pi] + k / 3, key = i + ':' + d; if (T.trips.get(key) === null) continue;
      const q = T.pos(pi, k, d, now), v = T.veh.get(key); if (!q && !v) continue;
      const at = q ? T.point(pi, q.L) : v; out.push({ pi, k, d, i, la: at[0], lo: at[1], real: !!v, c: q?.c, f: q?.f });
    } });
    return out;
  },
};
