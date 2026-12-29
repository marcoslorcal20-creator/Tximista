// Cuentas con nombre y contraseña, sin correo. Viven en una base de datos Postgres de Neon (DATABASE_URL), porque el disco
// del servidor gratuito se borra al reiniciar. De la contraseña y de las sesiones solo se guarda la huella.
import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const hash = promisify(scrypt), sha = s => createHash('sha256').update(s).digest('hex'), FIELDS = ['favs', 'home', 'trips', 'follow', 'usual', 'gasto', 'lang', 'at'];
export const nameKey = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/\s+/g, ' ');
const clean = d => { const o = {}; for (const k of FIELDS) if (d?.[k] !== undefined) o[k] = d[k]; return JSON.stringify(o); };
const obj = x => (typeof x === 'string' ? JSON.parse(x) : x);
export class Accounts {
  url = process.env.DATABASE_URL || ''; ok = false; tries = new Map();
  async init() {
    if (!this.url) return this;
    this.end = process.env.DATABASE_HTTP || `https://${new URL(this.url).hostname.replace(/^[^.]+\./, 'api.')}/sql`;
    try { await this.sql(`create table if not exists cuentas (clave text primary key, nombre text not null, sal text not null, huella text not null, sesiones jsonb not null default '[]', datos jsonb not null default '{}', visto timestamptz not null default now())`); for (const c of ['codigo text unique', 'viaje jsonb']) await this.sql('alter table cuentas add column if not exists ' + c); await this.sql('create table if not exists ajustes (clave text primary key, valor jsonb not null)'); this.ok = true; }
    catch (e) { console.error('Cuentas:', e.message); setTimeout(() => this.init(), 60e3).unref(); } return this;
  }
  async sql(query, ...params) {
    const r = await fetch(this.end, { method: 'POST', headers: { 'content-type': 'application/json', 'neon-connection-string': this.url }, body: JSON.stringify({ query, params }), signal: AbortSignal.timeout(12000) }), d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`base de datos ${r.status} ${d.code || ''}`); return d.rows || [];
  }
  // Freno a quien prueba contraseñas: 8 fallos por nombre y conexión, y 40 por nombre, cada 15 minutos
  hits(k) { const t = (this.tries.get(k) || []).filter(x => Date.now() - x < 9e5); if (t.length) this.tries.set(k, t); else this.tries.delete(k); return t; }
  blocked = (k, ip) => this.hits(k + '|' + ip).length >= 8 || this.hits(k).length >= 40;
  fail(...ks) { if (this.tries.size > 20000) this.tries.clear(); for (const k of ks) this.tries.set(k, [...this.hits(k), Date.now()]); }
  async open(k) { const t = randomBytes(24).toString('base64url'); await this.sql(`update cuentas set sesiones = (select coalesce(jsonb_agg(x), '[]') from (select x from jsonb_array_elements($2::jsonb || sesiones) with ordinality z(x, n) order by n limit 10) y), visto = now() where clave = $1 returning clave`, k, JSON.stringify([sha(t)])); return k.length + '.' + Buffer.from(k).toString('base64url') + '.' + t; }
  split(tok) { const [, k, t] = String(tok).split('.'); return t ? [Buffer.from(k, 'base64url').toString(), sha(t)] : null; }
  // Devuelve [código, respuesta]
  async create(name, pass, data, ip) {
    name = name.trim().replace(/\s+/g, ' '); const k = nameKey(name); if (k.length < 3) return [400, { error: 'nombre' }]; if (pass.length < 6) return [400, { error: 'corta' }]; if (this.hits('alta|' + ip).length >= 6) return [429, {}];
    const sal = randomBytes(16).toString('hex'), h = (await hash(pass, sal, 32)).toString('hex'), r = await this.sql('insert into cuentas (clave, nombre, sal, huella, datos) values ($1, $2, $3, $4, $5::jsonb) on conflict do nothing returning clave', k, name, sal, h, clean(data));
    if (!r.length) return [409, { error: 'ocupado' }]; this.fail('alta|' + ip); return [201, { name, tok: await this.open(k) }];
  }
  async enter(name, pass, ip) {
    const k = nameKey(name); if (this.blocked(k, ip)) return [429, {}]; const [u] = await this.sql('select nombre, sal, huella, datos from cuentas where clave = $1', k), h = await hash(pass, u?.sal || 'x', 32);
    if (!u || !timingSafeEqual(h, Buffer.from(u.huella, 'hex'))) { this.fail(k, k + '|' + ip); return [401, { error: 'mal' }]; }
    return [200, { name: u.nombre, tok: await this.open(k), data: obj(u.datos) }];
  }
  async get(tok) { const s = this.split(tok); if (!s) return null; const [u] = await this.sql('select nombre, datos from cuentas where clave = $1 and sesiones ? $2', ...s); return u ? { name: u.nombre, data: obj(u.datos) } : null; }
  async put(tok, d) { const s = this.split(tok); return !!s && (await this.sql('update cuentas set datos = $3::jsonb, visto = now() where clave = $1 and sesiones ? $2 returning clave', ...s, clean(d))).length > 0; }
  // Cambiar la contraseña cierra las demás sesiones
  async pass(tok, pass) { const s = this.split(tok); if (!s) return [401, {}]; if (pass.length < 6) return [400, { error: 'corta' }]; const sal = randomBytes(16).toString('hex'), h = (await hash(pass, sal, 32)).toString('hex'); return (await this.sql('update cuentas set sal = $3, huella = $4, sesiones = jsonb_build_array($2::text) where clave = $1 and sesiones ? $2 returning clave', ...s, sal, h)).length ? [200, {}] : [401, {}]; }
  async close(tok) { const s = this.split(tok); if (s) await this.sql('update cuentas set sesiones = sesiones - $2 where clave = $1 returning clave', ...s); }
  // Código del widget "Tu viaje": solo deja ver la línea y las paradas del viaje en marcha, nunca quién es
  async code(tok, nuevo) { const s = this.split(tok); if (!s) return null; const c = Array.from(randomBytes(8), b => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join(''); return (await this.sql(`update cuentas set codigo = ${nuevo ? '$3' : 'coalesce(codigo, $3)'} where clave = $1 and sesiones ? $2 returning codigo`, ...s, c))[0]?.codigo || null; }
  async ride(tok, v) { const s = this.split(tok); return !!s && (await this.sql('update cuentas set viaje = $3::jsonb where clave = $1 and sesiones ? $2 returning clave', ...s, JSON.stringify(v))).length > 0; }
  // Ajustes del servidor que deben sobrevivir a un reinicio: la llave de los avisos y los móviles apuntados
  async load(k) { return obj((await this.sql('select valor from ajustes where clave = $1', k))[0]?.valor ?? null); }
  async store(k, v, first) { await this.sql(`insert into ajustes (clave, valor) values ($1, $2::jsonb) on conflict (clave) do ${first ? 'nothing' : 'update set valor = excluded.valor'}`, k, JSON.stringify(v)); }
  async byCode(c, ip) { c = String(c).toUpperCase().replace(/[^A-Z0-9]/g, ''); if (this.hits('cod|' + ip).length >= 40) return null; const [u] = c.length === 8 ? await this.sql('select viaje from cuentas where codigo = $1', c) : []; if (!u) { this.fail('cod|' + ip); return null; } return { v: obj(u.viaje) }; }
  async remove(tok) { const s = this.split(tok); return !!s && (await this.sql('delete from cuentas where clave = $1 and sesiones ? $2 returning clave', ...s)).length > 0; }
}
