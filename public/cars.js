// Vehículos en 3D: modelos propios (tools/vehiculos3d.js) ya renderizados a imagen, con ruedas, puertas y cartel aparte
const CARS = {
  esc: s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`),
  // Colores vistos desde arriba, para el mapa: b carrocería, s detalle, k borde; m es el modelo 3D
  look(op, line, rt) {
    if (op === 'Dbus') return { m: 'dbus', b: '#1077c2', s: '#ffffff', k: '#7cc4f2' };
    if (op === 'Lurraldebus') return { m: 'lurralde', b: '#3fb0b9', s: '#ffffff', k: '#93c83e' };
    if (op === 'Irunbus') return { m: 'irun', b: '#d9241f', s: '#14181d', k: '#ffffff' };
    if (op === 'Euskotren') return { m: 'eusko', b: '#eef0f2', s: '#1c2430', k: '#1d9be0' };
    if (/^Renfe C/.test(op)) return { m: 'cerc', b: '#f7f7f8', s: '#d8101f', k: '#d8101f' };
    if (/^Renfe/.test(op)) return { m: 'larga', b: '#f7f7f8', s: '#6d1f7c', k: '#6d1f7c' };
    return rt === 3 ? { m: 'micro', b: '#ffffff', s: '#f0a31c', k: '#f0a31c' } : { m: 'eusko', b: '#eef0f2', s: '#1c2430', k: line[3] };
  },
  M: {"eusko":{"h":330,"m":[0.4568,0.0354,0.0017,0.5604,410.753,93.9967],"f":[821,247],"w":[],"z":0},"irun":{"h":400,"m":[0.6791,0.0577,-0.0011,0.7918,554.7068,151.2824],"f":[880,333],"w":[[169,239],[597,286]],"z":98},"lurralde":{"h":400,"m":[0.6791,0.0577,-0.0011,0.7918,554.7068,151.2824],"f":[880,333],"w":[[191,242],[604,287]],"z":98},"dbus":{"h":400,"m":[0.6791,0.0577,-0.0011,0.7918,554.7068,151.2824],"f":[880,333],"w":[[191,242],[604,287]],"z":98},"micro":{"h":400,"m":[0.6598,0.056,0.0026,0.9384,371.0765,124.3502],"f":[763,340],"w":[[188,258],[531,295]],"z":118},"cerc":{"h":330,"m":[0.4568,0.0354,0.0017,0.5604,410.753,93.9967],"f":[821,247],"w":[],"z":0},"larga":{"h":330,"m":[0.4568,0.0354,0.0017,0.5604,410.753,93.9967],"f":[821,247],"w":[],"z":0}},
  // m3 mide 1000 px de ancho y se escala con --k; así cartel y ruedas siempre encajan
  draw(op, line, head) {
    const k = CARS.look(op, line, line[4]).m, v = CARS.M[k], u = `3d/${k}-`;
    return { k, h: v.h, svg: `<div class="m3" style="height:${v.h}px" aria-hidden="true"><b class="beam" style="left:${v.f[0]}px;top:${v.f[1]}px"></b><img src="${u}base.webp" width="1000" height="${v.h}" alt="" decoding="async"><img class="op" src="${u}open.webp" width="1000" height="${v.h}" alt="" decoding="async">${v.w.map(([x, y], i) => `<i style="left:${x}px;top:${y}px;width:${v.z}px;height:${v.z}px;background:url(${u}strip.webp) 0 ${i * 100}%/400% ${v.w.length * 100}%"></i>`).join('')}<span style="transform:matrix(${v.m})">${CARS.esc((line[1].slice(0, 6) + ' ' + head).toUpperCase().slice(0, 13))}</span></div>` };
  },
};
