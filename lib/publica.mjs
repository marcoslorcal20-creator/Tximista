// Prepara los horarios de la web. Un cambio de código no vuelve a descargarlos si los publicados son de hoy,
// y si un operador no responde se conservan los publicados en vez de dejar la app sin él.
import fs from 'node:fs/promises';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { build, DATA, today } from './build.mjs';

const WEB = process.env.WEB_URL || 'https://marcoslorcal20-creator.github.io/Tximista/';
const get = async f => { const r = await fetch(new URL('data/' + f, WEB), { cache: 'no-store', signal: AbortSignal.timeout(40000) }); if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); };
const old = await Promise.all([get('net.json'), get('trips.json')]).then(([net, trips]) => ({ net, trips, n: JSON.parse(net), v: JSON.parse(trips).v })).catch(() => null);
const good = old && old.n.v === old.v && !old.n.missing.length;
const keep = async why => { console.log('Se conservan los horarios publicados: ' + why); await fs.mkdir(DATA, { recursive: true }); await fs.writeFile(path.join(DATA, 'net.json'), old.net); await fs.writeFile(path.join(DATA, 'trips.json'), old.trips); };
const same = () => { try { execSync('git diff --quiet HEAD^ HEAD -- lib/build.mjs lib/feeds.mjs lib/gtfs.mjs'); return true; } catch { return false; } };
if (process.env.GITHUB_EVENT_NAME === 'push' && good && old.n.day0 === today() && same()) await keep('son de hoy');
else {
  const net = await build().catch(e => { if (!good) throw e; return { missing: [e.message] }; });
  if (net.missing.length && good && (Date.now() - old.n.built) < 7 * 864e5) await keep('ahora falta ' + net.missing.join(', '));
}
process.exit(0);
