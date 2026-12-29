// Notificaciones Web Push (VAPID + cifrado aes128gcm, RFC 8291) sin dependencias.
import { createECDH, createHash, createHmac, createCipheriv, createPrivateKey, randomBytes, sign } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { DATA } from './build.mjs';

const b64 = b => Buffer.from(b).toString('base64url'), un = s => Buffer.from(s, 'base64url');
const hkdf = (salt, ikm, info, n) => createHmac('sha256', createHmac('sha256', salt).update(ikm).digest()).update(info).update(Buffer.from([1])).digest().subarray(0, n);
// Solo servidores de avisos conocidos: evita que alguien use el servidor para llamar a otras direcciones.
const HOSTS = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9.-]+\.notify\.windows\.com)$/;

export function encrypt(sub, text, salt = randomBytes(16), me = createECDH('prime256v1')) {
  me.generateKeys();
  const ua = un(sub.keys.p256dh), auth = un(sub.keys.auth), pub = me.getPublicKey();
  const ikm = hkdf(auth, me.computeSecret(ua), Buffer.concat([Buffer.from('WebPush: info\0'), ua, pub]), 32);
  const c = createCipheriv('aes-128-gcm', hkdf(salt, ikm, 'Content-Encoding: aes128gcm\0', 16), hkdf(salt, ikm, 'Content-Encoding: nonce\0', 12));
  const body = Buffer.concat([c.update(Buffer.concat([Buffer.from(text), Buffer.from([2])])), c.final(), c.getAuthTag()]);
  const rs = Buffer.alloc(5); rs.writeUInt32BE(4096); rs[4] = pub.length;
  return Buffer.concat([salt, rs, pub, body]);
}
export const validSub = s => { try { const u = new URL(s.endpoint); return u.protocol === 'https:' && !u.port && HOSTS.test(u.hostname) && un(s.keys.p256dh).length === 65 && un(s.keys.auth).length === 16; } catch { return false; } };

export class Push {
  // db guarda la llave y los móviles: el disco del servidor gratuito se borra al reiniciar, y con otra llave los avisos dejan de llegar
  async init(db) {
    const f = path.join(DATA, 'vapid.json');
    try { this.key = JSON.parse(await fs.readFile(f)); }
    catch { const e = createECDH('prime256v1'); e.generateKeys(); this.key = { pub: b64(e.getPublicKey()), priv: b64(e.getPrivateKey()) }; await fs.writeFile(f, JSON.stringify(this.key), { mode: 0o600 }); }
    for (let i = 0; db?.url && !this.db && i < 5; i++) try { if (!db.ok) await db.init(); if (!db.ok) throw new Error('sin base de datos'); await db.store('vapid', this.key, true); this.key = await db.load('vapid'); this.db = db; } catch (e) { console.error('Avisos:', e.message); await new Promise(r => setTimeout(r, 2000)); }
    const p = un(this.key.pub); this.jwk = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: this.key.priv, x: b64(p.subarray(1, 33)), y: b64(p.subarray(33)) } });
    this.file = path.join(DATA, 'push.json'); try { this.subs = JSON.parse(await fs.readFile(this.file)); } catch { this.subs = {}; }
    if (this.db) try { this.subs = { ...this.subs, ...await this.db.load('avisos') }; this.last = JSON.stringify(this.subs); } catch (e) { console.error('Avisos:', e.message); }
    return this;
  }
  async save() { await fs.writeFile(this.file + '.tmp', JSON.stringify(this.subs)); await fs.rename(this.file + '.tmp', this.file); const s = JSON.stringify(this.subs); if (this.db && s !== this.last) try { await this.db.store('avisos', this.subs); this.last = s; } catch (e) { console.error('Avisos sin guardar:', e.message); } }
  id = e => createHash('sha256').update(e).digest('hex').slice(0, 32);
  jwt(aud) {
    const h = b64('{"typ":"JWT","alg":"ES256"}') + '.' + b64(JSON.stringify({ aud, exp: Math.floor(Date.now() / 1000) + 43200, sub: process.env.CONTACT || 'https://localhost' }));
    return h + '.' + b64(sign('sha256', Buffer.from(h), { key: this.jwk, dsaEncoding: 'ieee-p1363' }));
  }
  async send(id, msg) {
    const s = this.subs[id]; if (!s) return;
    try {
      const u = new URL(s.sub.endpoint), r = await fetch(u, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), body: encrypt(s.sub, JSON.stringify(msg)), headers: { 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '600', urgency: 'high', authorization: `vapid t=${this.jwt(u.origin)}, k=${this.key.pub}` } });
      if (r.status === 404 || r.status === 410) { delete this.subs[id]; await this.save(); } else if (!r.ok) console.error('Aviso rechazado:', r.status);
      return r.status;
    } catch (e) { console.error('Aviso no enviado:', e.message); }
  }
}
