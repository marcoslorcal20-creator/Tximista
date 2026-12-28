// Lo próximo de una parada de topo y otra de bus, en pequeño: lo usa el widget del iPhone.
import { T } from './notify.mjs';

const WEB = process.env.WEB_URL || 'https://marcoslorcal20-creator.github.io/Tximista/';
const kind = (s, m) => T.byStop[s].some(([p]) => T.rail(T.net.pats[p].l) === (m === 'tren')), op = l => T.net.ops[T.net.lines[l][0]][0];
const topo = s => T.byStop[s].some(([p]) => op(T.net.pats[p].l) === 'Euskotren');
const near = (from, ok) => { let b, d = Infinity; T.net.stops.forEach((s, i) => { const x = T.dist(from[1], from[2], s[1], s[2]); if (x < d && ok(i)) { b = i; d = x; } }); return b; };
// En un widget caben unas 18 letras: "Sabin Arana Goiri 8 Parean (Hondarribia)" se queda en "Hondarribia"
const corto = n => { const m = n.match(/^(.+?) \(([^)]+)\)$/); return !m ? n : m[1].length > 18 ? m[2] : m[1]; };
export function salidas(q) {
  const get = m => { const v = (q.get(m) || '').slice(0, 80).trim(); return v ? T.find(v, 1, s => kind(s, m))[0] : null; }; let tren = get('tren'), bus = get('bus');
  if (tren === null && bus != null) tren = near(T.net.stops[bus], topo); if (bus === null && tren != null) bus = near(T.net.stops[tren], s => kind(s, 'bus')); // si solo se da una, la otra es la de al lado
  const hacia = T.fold((q.get('hacia') || '').slice(0, 60)), now = T.now(), one = (m, s) => { if (s == null) return null; return { nombre: T.net.stops[s][0].replace(/ \([^)]+\)$/, ''), url: WEB + '#parada-' + s, salidas: T.departures([s], now, now + 1800, 200).filter(x => T.rail(T.net.pats[x.pi].l) === (m === 'tren') && (m === 'bus' || !hacia || T.fold(T.net.pats[x.pi].h).includes(hacia))).slice(0, 24).map(x => { const p = T.net.pats[x.pi], L = T.net.lines[p.l]; return { l: L[1], c: L[3], h: corto(p.h), m: T.zero + Math.round(x.m) * 6e4, d: x.dl === undefined ? '' : x.dl === null ? 'x' : x.dl, u: `${WEB}#viaje-${x.pi}-${x.k}-${x.d}-${x.j}` }; }) }; };
  return { t: Date.now(), tren: one('tren', tren), bus: one('bus', bus) };
}
