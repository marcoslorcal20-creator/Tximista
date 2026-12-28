// Cuentas sin correo ni contraseña: un código secreto guarda y recupera tus cosas. Solo se almacena su huella.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { DATA } from './build.mjs';

const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', FIELDS = ['name', 'favs', 'home', 'trips', 'follow', 'usual', 'gasto', 'lang', 'at'];
const norm = c => String(c).toUpperCase().replace(/[^A-Z0-9]/g, '');
export class Accounts {
  recent = [];
  async init() { this.dir = path.join(DATA, 'cuentas'); await fs.mkdir(this.dir, { recursive: true }); return this; }
  file = c => path.join(this.dir, createHash('sha256').update(norm(c)).digest('hex') + '.json');
  async create(name) {
    this.recent = this.recent.filter(t => Date.now() - t < 3600e3); if (this.recent.length >= 200) return null; this.recent.push(Date.now());
    const code = [...randomBytes(16)].map(b => ABC[b % 32]).join('').match(/.{4}/g).join('-'), data = { name, at: 0 };
    await fs.writeFile(this.file(code), JSON.stringify(data)); return { code, ...data };
  }
  async get(c) { if (norm(c).length !== 16) return null; try { return JSON.parse(await fs.readFile(this.file(c))); } catch { return null; } }
  async put(c, d) { const o = {}; for (const k of FIELDS) if (d[k] !== undefined) o[k] = d[k]; await fs.writeFile(this.file(c), JSON.stringify(o)); }
  async remove(c) { await fs.rm(this.file(c), { force: true }); }
}
