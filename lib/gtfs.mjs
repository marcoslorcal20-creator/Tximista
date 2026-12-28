// Lectura de ZIP, CSV y GTFS-Realtime (protobuf) sin dependencias.
import { inflateRawSync } from 'node:zlib';

export function unzip(buf) {
  let e = buf.length - 22;
  while (e >= 0 && buf.readUInt32LE(e) !== 0x06054b50) e--;
  if (e < 0) throw new Error('ZIP no válido');
  const files = new Map();
  let p = buf.readUInt32LE(e + 16);
  for (let i = buf.readUInt16LE(e + 10); i > 0; i--) {
    const method = buf.readUInt16LE(p + 10), size = buf.readUInt32LE(p + 20);
    const n = buf.readUInt16LE(p + 28), x = buf.readUInt16LE(p + 30), c = buf.readUInt16LE(p + 32);
    const at = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + n).split('/').pop();
    const start = at + 30 + buf.readUInt16LE(at + 26) + buf.readUInt16LE(at + 28);
    const raw = buf.subarray(start, start + size);
    files.set(name, () => (method ? inflateRawSync(raw) : raw));
    p += 46 + n + x + c;
  }
  return files;
}

// Llama a fn(get) por fila; get('columna') devuelve el valor o ''.
export function eachRow(buf, fn) {
  if (!buf) return;
  const s = buf.toString('utf8').replace(/^\uFEFF/, '');
  let cols = null, row = [], i = 0;
  const get = k => { const c = cols.get(k); return c === undefined ? '' : (row[c] ?? '').trim(); };
  while (i < s.length) {
    row = [];
    for (;;) {
      let v;
      if (s[i] === '"') {
        v = ''; i++;
        for (;;) {
          const q = s.indexOf('"', i);
          if (q < 0) { v += s.slice(i); i = s.length; break; }
          v += s.slice(i, q); i = q + 1;
          if (s[i] === '"') { v += '"'; i++; } else break;
        }
      } else {
        let j = i;
        while (j < s.length && s[j] !== ',' && s[j] !== '\n' && s[j] !== '\r') j++;
        v = s.slice(i, j); i = j;
      }
      row.push(v);
      if (s[i] === ',') { i++; continue; }
      while (s[i] === '\r' || s[i] === '\n') i++;
      break;
    }
    if (!cols) cols = new Map(row.map((k, n) => [k.trim(), n]));
    else if (row.length > 1) fn(get);
  }
}

// Decodificador protobuf mínimo guiado por esquema: {nº: [nombre, tipo, repetido]}
const TEXT = { 1: ['text', 's'], 2: ['language', 's'] }, TS = { 1: ['translation', TEXT, 1] };
const TRIP = { 1: ['tripId', 's'], 2: ['startTime', 's'], 3: ['startDate', 's'], 4: ['rel', 'i'], 5: ['routeId', 's'] };
const EV = { 1: ['delay', 'i'], 2: ['time', 'i'] };
const FEED = { 1: ['header', { 3: ['timestamp', 'i'] }], 2: ['entity', {
  1: ['id', 's'],
  3: ['tripUpdate', { 1: ['trip', TRIP], 2: ['stopTimeUpdate', { 1: ['seq', 'i'], 2: ['arrival', EV], 3: ['departure', EV], 4: ['stopId', 's'], 5: ['rel', 'i'] }, 1], 4: ['timestamp', 'i'], 5: ['delay', 'i'] }],
  4: ['vehicle', { 1: ['trip', TRIP], 2: ['position', { 1: ['lat', 'f'], 2: ['lon', 'f'], 3: ['bearing', 'f'] }], 3: ['seq', 'i'], 4: ['status', 'i'], 5: ['timestamp', 'i'], 7: ['stopId', 's'], 8: ['vehicle', { 1: ['id', 's'], 2: ['label', 's'] }] }],
  5: ['alert', { 1: ['period', { 1: ['start', 'i'], 2: ['end', 'i'] }, 1], 5: ['informed', { 1: ['agencyId', 's'], 2: ['routeId', 's'], 4: ['trip', TRIP], 5: ['stopId', 's'] }, 1], 10: ['header', TS], 11: ['description', TS], 8: ['url', TS] }],
}, 1] };

export function decodeFeed(buf) { return msg(buf, 0, buf.length, FEED); }

function msg(b, p, end, schema) {
  const o = {};
  const varint = () => {
    let r = 0n, sh = 0n, x;
    do { if (p >= end) throw new Error('protobuf cortado'); x = b[p++]; r |= BigInt(x & 127) << sh; sh += 7n; } while (x & 128);
    return Number(BigInt.asIntN(64, r));
  };
  while (p < end) {
    const tag = varint(), f = schema[Math.floor(tag / 8)], w = tag & 7;
    let v;
    if (w === 0) v = varint();
    else if (w === 5) { v = b.readFloatLE(p); p += 4; }
    else if (w === 1) { v = b.readDoubleLE(p); p += 8; }
    else if (w === 2) {
      const n = varint();
      if (p + n > end) throw new Error('protobuf cortado');
      if (f) v = f[1] === 's' ? b.toString('utf8', p, p + n) : typeof f[1] === 'object' ? msg(b, p, p + n, f[1]) : undefined;
      p += n;
    } else throw new Error('protobuf no válido');
    if (f && v !== undefined) { if (f[2]) (o[f[0]] ??= []).push(v); else o[f[0]] = v; }
  }
  return o;
}
