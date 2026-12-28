// Mapa propio en canvas: calles de OpenStreetMap si hay conexión, y siempre la red de transporte.
const M = {
  z: 12.5, c: [43.3125, -1.975], veh: [], sel: null, me: null, tiles: new Map(), bad: 0, ok: 0, on: false,
  px: (la, lo, z) => { const s = 256 * 2 ** z, r = Math.sin(la * Math.PI / 180); return [(lo + 180) / 360 * s, (0.5 - Math.log((1 + r) / (1 - r)) / (4 * Math.PI)) * s]; },
  ll: (x, y, z) => { const s = 256 * 2 ** z; return [Math.atan(Math.sinh(Math.PI * (1 - 2 * y / s))) * 180 / Math.PI, x / s * 360 - 180]; },
  init(pick) {
    const cv = M.cv = document.getElementById('map'); M.g = cv.getContext('2d'); M.cv2 = document.getElementById('mapv'); M.g2 = M.cv2.getContext('2d'); M.pick = pick;
    const P = new Map(); let moved = 0, pinch = 0;
    M.ro = new ResizeObserver(() => M.draw()); M.ro.observe(cv);
    cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); P.set(e.pointerId, [e.offsetX, e.offsetY]); if (P.size === 1) moved = 0; pinch = 0; };
    cv.onpointermove = e => {
      const o = P.get(e.pointerId); if (!o) return; const n = [e.offsetX, e.offsetY];
      if (P.size === 1) { moved += Math.hypot(n[0] - o[0], n[1] - o[1]); M.pan(o[0] - n[0], o[1] - n[1]); }
      P.set(e.pointerId, n);
      if (P.size === 2) { moved = 99; const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) M.zoom(Math.log2(d / pinch), (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; }
    };
    cv.onpointerup = cv.onpointercancel = e => { if (P.delete(e.pointerId) && e.type === 'pointerup' && moved < 8) M.tap(e.offsetX, e.offsetY); pinch = 0; };
    cv.addEventListener('wheel', e => { e.preventDefault(); M.zoom(-e.deltaY / 300, e.offsetX, e.offsetY); }, { passive: false });
  },
  pan(dx, dy) { const [x, y] = M.px(...M.c, M.z); M.c = M.ll(x + dx, y + dy, M.z); M.draw(); },
  zoom(d, x = M.cv.clientWidth / 2, y = M.cv.clientHeight / 2) {
    const z = Math.max(9, Math.min(18, M.z + d)), w = x - M.cv.clientWidth / 2, h = y - M.cv.clientHeight / 2, [cx, cy] = M.px(...M.c, M.z), p = M.ll(cx + w, cy + h, M.z), [nx, ny] = M.px(...p, z);
    M.c = M.ll(nx - w, ny - h, z); M.z = z; M.draw();
  },
  go(la, lo, z = 16) { M.c = [la, lo]; M.z = z; M.draw(); },
  fit(g) { let a = 90, b = -90, c = 180, d = -180; for (const [y, x] of g) { a = Math.min(a, y); b = Math.max(b, y); c = Math.min(c, x); d = Math.max(d, x); } const [x0, y0] = M.px(b, c, 0), [x1, y1] = M.px(a, d, 0); M.z = Math.max(9, Math.min(15.5, Math.log2(Math.min((M.cv.clientWidth - 60) / (x1 - x0 || 1e-6), (M.cv.clientHeight - 180) / (y1 - y0 || 1e-6))))); M.c = [(a + b) / 2, (c + d) / 2]; M.draw(); },
  draw() { if (M.on && !M.raf) M.raf = requestAnimationFrame(() => { M.raf = 0; M.paint(); }); },
  tile(z, x, y) {
    const k = z + '/' + x + '/' + y; let t = M.tiles.get(k);
    if (!t) { t = new Image(); t.onload = () => { t.ok = 1; M.ok++; document.getElementById('attr').innerHTML = '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'; M.draw(); }; t.onerror = () => { M.bad++; }; t.crossOrigin = 'anonymous'; t.src = 'https://tile.openstreetmap.org/' + k + '.png'; M.tiles.set(k, t); if (M.tiles.size > 300) M.tiles.delete(M.tiles.keys().next().value); }
    return t.ok ? t : null;
  },
  paint() {
    const { cv, g } = M, W = cv.clientWidth, H = cv.clientHeight, R = Math.min(devicePixelRatio || 1, 2.5); if (!W) return;
    if (cv.width !== Math.round(W * R) || cv.height !== Math.round(H * R)) { cv.width = Math.round(W * R); cv.height = Math.round(H * R); }
    const ink = getComputedStyle(document.body).color, dark = M.dark = +ink.match(/\d+/)[0] > 128, bg = dark ? '#1a1d20' : '#f1f3f7';
    g.setTransform(R, 0, 0, R, 0, 0); g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const [cx, cy] = M.px(...M.c, M.z), ox = cx - W / 2, oy = cy - H / 2;
    if (!(M.bad > 5 && !M.ok)) {
      const z = Math.min(18, Math.round(M.z + (R > 1.5 ? .4 : 0))), s = 256 * 2 ** (M.z - z);
      for (let x = Math.floor(ox / s); x * s < ox + W; x++) for (let y = Math.floor(oy / s); y * s < oy + H; y++) { const t = M.tile(z, x, y); if (t) g.drawImage(t, x * s - ox, y * s - oy, s + .5, s + .5); }
      if (M.ok) { // calles en gris suave; en oscuro, invertidas
        const mix = (op, c, a = 1) => { g.globalCompositeOperation = op; g.globalAlpha = a; g.fillStyle = c; g.fillRect(0, 0, W, H); };
        mix('saturation', '#808080'); if (dark) { mix('difference', '#fff'); mix('source-over', '#1a1d20', .7); } else mix('source-over', '#fff', .45); g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      }
    }
    // Las coordenadas de la red se proyectan una sola vez (zoom 0) y luego solo se escalan
    const K = 2 ** M.z, X = p => p[0] * K - ox, Y = p => p[1] * K - oy, N = T.net;
    M.lines ??= (() => { const seen = new Set(), r = []; N.pats.forEach((p, i) => { if (!N.shapes[p.g] && N.lines[p.l][4] !== 3) return; const k = p.g >= 0 ? p.g : 'p' + i; if (!seen.has(k)) { seen.add(k); const q = T.shape(i).g.map(a => M.px(a[0], a[1], 0)); r.push([q, N.lines[p.l][3], N.lines[p.l][4] !== 3]); } }); return r.sort((a, b) => a[2] - b[2]); })();
    M.pts ??= N.stops.map(s => M.px(s[1], s[2], 0));
    const stroke = q => { g.beginPath(); let lx = 1e9, ly = 0; for (let i = 0; i < q.length; i++) { const x = X(q[i]), y = Y(q[i]); if (i && i < q.length - 1 && Math.abs(x - lx) + Math.abs(y - ly) < 2) continue; i ? g.lineTo(x, y) : g.moveTo(x, y); lx = x; ly = y; } g.stroke(); };
    g.lineJoin = g.lineCap = 'round';
    for (const [q, c, rail] of M.lines) { g.globalAlpha = M.sel?.legs ? .1 : rail ? .8 : .22; g.strokeStyle = rail ? (dark ? '#b4bbc1' : c) : dark ? '#c8ccd6' : '#5b6270'; g.lineWidth = rail ? 3 : 1.3; stroke(q); }
    g.globalAlpha = 1;
    for (const l of M.sel?.legs || []) { const q = l.g.map(a => M.px(a[0], a[1], 0)); g.strokeStyle = dark ? '#111315' : '#fff'; g.lineWidth = 9; stroke(q); g.strokeStyle = l.c; g.lineWidth = 5; if (l.dash) g.setLineDash([2, 9]); stroke(q); g.setLineDash([]); }
    const dot = (x, y, r, f, s, w) => { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = f; g.fill(); if (s) { g.strokeStyle = s; g.lineWidth = w; g.stroke(); } };
    const inside = (x, y) => x > -20 && y > -20 && x < W + 20 && y < H + 20;
    const text = (t, x, y) => { g.lineWidth = 4; g.strokeStyle = bg; g.strokeText(t, x, y); g.fillStyle = ink; g.fillText(t, x, y); };
    g.textBaseline = 'middle'; const used = [];
    if (!M.ok && M.z < 14) { g.font = '600 13px Sans,system-ui,sans-serif'; g.textAlign = 'center'; for (const [n, a, o] of M.towns) { const q = M.px(a, o, 0), x = X(q), y = Y(q) - 14, w = g.measureText(n).width / 2 + 6; if (!inside(x, y) || used.some(u => Math.abs(u[0] - x) < u[2] + w && Math.abs(u[1] - y) < 18)) continue; used.push([x, y, w]); text(n, x, y); } }
    if (M.z >= 13 && !M.sel?.legs) {
      M.sc ??= T.byStop.map(b => { const o = [...new Set(b.map(([p]) => N.lines[N.pats[p].l][0]))]; return { c: o.slice(0, 2).map(x => N.ops[x][1]), o, r: b.some(([p]) => N.lines[N.pats[p].l][4] !== 3), b: b.some(([p]) => N.lines[N.pats[p].l][4] === 3) }; });
      const big = M.z >= 15.3, r = big ? 13 : M.z > 14.4 ? 5.5 : 3.6, near = []; g.font = '650 13px Sans,system-ui,sans-serif'; g.textAlign = 'left';
      M.pts.forEach((p, i) => { const x = X(p), y = Y(p), c = M.sc[i]; if (!inside(x, y) || !M.show(c.r && !c.b ? 2 : c.b && !c.r ? 1 : 0) || (M.op >= 0 && !c.o.includes(M.op)) || !c.c.length) return; near.push([x, y, i, c]); });
      for (const [x, y, , c] of near) { const small = big && used.some(u => Math.hypot(u[0] - x, u[1] - y) < 28); let f = c.c[0]; if (c.c[1]) { f = g.createLinearGradient(x - 8, y - 8, x + 8, y + 8); f.addColorStop(.35, c.c[0]); f.addColorStop(.65, c.c[1]); } dot(x, y, small ? 6 : r, f, big && !small ? '#fff' : dark ? '#0b101a' : '#fff', big && !small ? 2.6 : 1.4); if (big && !small) { used.push([x, y, 0]); g.strokeStyle = '#fff'; g.lineWidth = 1.3; g.beginPath(); g.roundRect(x - 5.5, y - 5, 11, 8.5, 2); g.moveTo(x - 5.5, y - .5); g.lineTo(x + 5.5, y - .5); g.moveTo(x - 3, y + 3.5); g.lineTo(x - (c.r ? 5 : 3), y + 5.5); g.moveTo(x + 3, y + 3.5); g.lineTo(x + (c.r ? 5 : 3), y + 5.5); g.stroke(); } }
      if (M.z >= 15.6) { const lab = []; for (const [x, y, i] of near) { let n = N.stops[i][0]; if (n.length > 25) n = n.slice(0, 24) + '…'; const w = g.measureText(n).width + 22, bx = Math.max(6, Math.min(W - w - 6, x - w / 2)), by = y + 19; if (lab.some(u => bx < u[0] + u[2] && u[0] < bx + w && Math.abs(u[1] - by) < 31) || near.some(u => u[2] !== i && u[0] > bx - 8 && u[0] < bx + w + 8 && u[1] > by - 10 && u[1] < by + 36)) continue; lab.push([bx, by, w]); g.beginPath(); g.roundRect(bx, by, w, 27, 14); g.fillStyle = dark ? '#1b1e21ee' : '#ffffffee'; g.fill(); g.strokeStyle = dark ? '#ffffff1f' : '#0000001a'; g.lineWidth = 1; g.stroke(); g.fillStyle = ink; g.fillText(n, bx + 11, by + 14); } }
    }
    for (const s of M.sel?.stops || []) { const x = X(M.pts[s]), y = Y(M.pts[s]); dot(x, y, 9, dark ? '#fff' : '#0b0c0f', dark ? '#0b0c0f' : '#fff', 3); dot(x, y, 3.5, dark ? '#0b0c0f' : '#fff'); }
    if (M.me) { const q = M.px(...M.me, 0); dot(X(q), Y(q), 24, '#2f86e033'); dot(X(q), Y(q), 9, '#2f86e0', '#fff', 3.5); }
    M.cars();
  },
  towns: [['Donostia', 43.318, -1.981], ['Irun', 43.339, -1.789], ['Hondarribia', 43.362, -1.792], ['Errenteria', 43.312, -1.899], ['Hernani', 43.266, -1.975], ['Andoain', 43.219, -2.021], ['Tolosa', 43.135, -2.075], ['Beasain', 43.049, -2.201], ['Zumarraga', 43.088, -2.316], ['Azpeitia', 43.183, -2.265], ['Zarautz', 43.284, -2.17], ['Zumaia', 43.297, -2.256], ['Deba', 43.295, -2.353], ['Eibar', 43.184, -2.472], ['Bergara', 43.118, -2.413], ['Arrasate', 43.065, -2.489], ['Oñati', 43.033, -2.411]],
  // Vehículos en una capa aparte: se redibuja varias veces por segundo sin repintar el mapa
  cars() {
    const { cv, cv2, g2: g } = M, W = cv.clientWidth, H = cv.clientHeight, R = Math.min(devicePixelRatio || 1, 2.5), N = T.net; if (!W) return;
    if (cv2.width !== cv.width || cv2.height !== cv.height) { cv2.width = cv.width; cv2.height = cv.height; }
    g.setTransform(R, 0, 0, R, 0, 0); g.clearRect(0, 0, W, H); M.hit = []; if (M.hideCars) return;
    const [cx, cy] = M.px(...M.c, M.z), ox = cx - W / 2, oy = cy - H / 2, now = T.now(), f = M.sel?.follow;
    g.font = '700 12px Sans,system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const v of M.veh) {
      const p = N.pats[v.pi], L = N.lines[p.l]; if ((M.sel?.line !== undefined && p.l !== M.sel.line) || (!M.sel?.follow && (!M.show(L[4] === 3 ? 1 : 2) || (M.op >= 0 && L[0] !== M.op)))) continue;
      const me = f && v.pi === f.pi && v.k === f.k && v.d === f.d, q0 = M.px(v.la, v.lo, M.z); if (!me && (q0[0] - ox < -90 || q0[1] - oy < -90 || q0[0] - ox > W + 90 || q0[1] - oy > H + 90)) continue;
      const q = T.pos(v.pi, v.k, v.d, now); if (q) [v.la, v.lo] = T.point(v.pi, q.L);
      const [mx, my] = M.px(v.la, v.lo, M.z), x = mx - ox, y = my - oy; M.hit.push([x, y, v]);
      if (me) { const t = Date.now() % 1800 / 1800; g.beginPath(); g.arc(x, y, 14 + 18 * t, 0, 7); g.globalAlpha = 1 - t; g.strokeStyle = L[3]; g.lineWidth = 3; g.stroke(); g.globalAlpha = 1; }
      if (M.z < 12 && !me) { g.beginPath(); g.arc(x, y, v.real ? 4.5 : 3.2, 0, 7); g.fillStyle = L[3]; g.fill(); g.strokeStyle = M.dark ? '#0b0c0f' : '#fff'; g.lineWidth = 1.5; g.stroke(); continue; }
      if (M.z >= 14.6) {
        const S = T.shape(v.pi), at = q ? q.L : 0, a = T.point(v.pi, Math.max(0, at - 18)), b = T.point(v.pi, Math.min(S.L.at(-1), at + 18)), o = CARS.look(N.ops[L[0]][0], L, L[4]), rail = L[4] !== 3, k = Math.min(1.7, .9 + (M.z - 14.6) * .35), l = (rail ? 46 : 32) * k, h = 12 * k;
        g.save(); g.translate(x, y); g.rotate(Math.atan2(-(b[0] - a[0]) * 111200, (b[1] - a[1]) * 80900) || 0); g.beginPath(); g.roundRect(-l / 2, -h / 2 + 1.5, l, h, 4 * k); g.fillStyle = '#0003'; g.fill(); g.beginPath(); g.roundRect(-l / 2, -h / 2, l, h, 3.5 * k); g.fillStyle = o.b; g.fill(); g.strokeStyle = rail ? o.k : o.b === '#ffffff' ? o.s : '#fff'; g.lineWidth = 1.6; g.stroke();
        g.fillStyle = '#1c2733'; g.beginPath(); g.roundRect(l / 2 - 6 * k, -h / 2 + 1.5, 4 * k, h - 3, 1.5); g.fill(); g.fillStyle = o.b === '#ffffff' || rail ? o.s : '#ffffffb0'; g.fillRect(-l / 2 + 5 * k, -h / 4, l * .28, h / 2); g.fillRect(l * .02, -h / 4, l * .16, h / 2); g.restore();
        const lab = L[1].slice(0, 5), lw = g.measureText(lab).width + 12; g.beginPath(); g.roundRect(x - lw / 2, y - 19 - h / 2 - 5, lw, 19, 9); g.fillStyle = L[3]; g.fill(); g.strokeStyle = M.dark ? '#0b0c0f' : '#fff'; g.lineWidth = 1.5; g.stroke(); g.fillStyle = '#fff'; g.fillText(lab, x, y - 14 - h / 2); continue;
      }
      const n = L[1].length > 6 ? L[1].slice(0, 5) : L[1], w = g.measureText(n).width + 16, solid = v.real || me;
      g.beginPath(); g.roundRect(x - w / 2, y - 12, w, 24, L[4] === 3 ? 12 : 6); g.fillStyle = solid ? L[3] : M.dark ? '#0b0c0f' : '#fff'; g.fill(); g.strokeStyle = solid ? (M.dark ? '#0b0c0f' : '#fff') : L[3]; g.lineWidth = 2; g.stroke(); g.fillStyle = solid || M.dark ? '#fff' : L[3]; g.fillText(n, x, y + .5);
    }
  },
  kind: 0, show: k => !M.kind || !k || M.kind === k,
  loop() { if (M.on && !document.hidden) M.cars(); setTimeout(() => requestAnimationFrame(M.loop), matchMedia('(prefers-reduced-motion:reduce)').matches ? 1000 : 90); },
  tap(x, y) {
    let b = null, bd = 24; for (const [a, c, v] of M.hit || []) { const d = Math.hypot(a - x, c - y); if (d < bd) { bd = d; b = { v }; } }
    if (!b && M.z >= 14) { const [cx, cy] = M.px(...M.c, M.z), K = 2 ** M.z, W = M.cv.clientWidth / 2, H = M.cv.clientHeight / 2; M.pts.forEach((p, i) => { const d = Math.hypot(p[0] * K - cx + W - x, p[1] * K - cy + H - y); if (d < bd) { bd = d; b = { s: i }; } }); }
    if (!b) { const [cx, cy] = M.px(...M.c, M.z); b = { at: M.ll(cx + x - M.cv.clientWidth / 2, cy + y - M.cv.clientHeight / 2, M.z) }; }
    M.pick(b);
  },
};
