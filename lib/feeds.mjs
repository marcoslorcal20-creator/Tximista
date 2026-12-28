// Fuentes oficiales de Gipuzkoa. n: nombre visible, c: color, rt: ficheros en directo (posición, retrasos, avisos).
const M = 'https://opendata.euskadi.eus/transport/moveuskadi/';
const rt = (dir, id, u = 1) => ({ veh: `${M}${dir}/gtfsrt_${id}_vehicle_positions.pb`, upd: u ? `${M}${dir}/gtfsrt_${id}_trip_updates.pb` : null, alr: `${M}${dir}/gtfsrt_${id}_alerts.pb` });
const f = (id, n, c, dir, live = rt(dir, id)) => ({ id, n, c, zip: `${M}${dir}/gtfs_${id}.zip`, rt: live });
const L = 'lurraldebus/', LC = '#12808a';
export const FEEDS = [
  f('dbus', 'Dbus', '#0072bc', 'dbus'),
  f('euskotren', 'Euskotren', '#005a8b', 'euskotren'),
  { id: 'renfe_cercanias', n: 'Renfe Cercanías', c: '#d4001f', zip: 'https://ssl.renfe.com/ftransit/Fichero_CER_FOMENTO/fomento_transit.zip', only: /^61/,
    rt: { json: 1, veh: 'https://gtfsrt.renfe.com/vehicle_positions.json', upd: 'https://gtfsrt.renfe.com/trip_updates.json', alr: 'https://gtfsrt.renfe.com/alerts.json' } },
  f('renfe_media', 'Renfe Larga y Media', '#6d1f7c', 'renfe_media', null),
  f('ekialdebus', 'Lurraldebus', LC, L + 'ekialdebus'),
  f('guipuzkoana', 'Lurraldebus', LC, L + 'guipuzkoana'),
  f('goierrialdea', 'Lurraldebus', LC, L + 'goierrialdea'),
  f('tolosaldea', 'Lurraldebus', LC, L + 'tolosaldea'),
  f('tbh', 'Lurraldebus', LC, L + 'tbh'),
  f('pesa', 'Lurraldebus', LC, L + 'pesa'),
  f('euskotren_bus', 'Lurraldebus', LC, L + 'euskotren_bus'),
  f('irunbus', 'Irunbus', '#cf2420', 'irunbus', null),
  f('errenteriako_urbanoa', 'Errenteria urbano', '#8a5a00', 'errenteria', rt('errenteria', 'errenteriako%20urbanoa', 0)),
  f('hernaniko_hiribusa', 'Hernani urbano', '#8a5a00', 'hernaniko_hiribusa', rt('hernaniko_hiribusa', 'hernaniko_hiribusa', 0)),
  f('muittu_manttangorri_lasarte', 'Lasarte-Oria urbano', '#8a5a00', 'muittu_manttangorri_lasarte', null),
  f('xorrola_oiartzun', 'Oiartzun Xorrola', '#8a5a00', 'oiartzun', rt('oiartzun', 'xorrola%20oiartzun', 0)),
  f('zarauzko_hiribusa', 'Zarautz urbano', '#8a5a00', 'zarauzko_hiribusa', rt('zarauzko_hiribusa', 'zarauzko_hiribusa', 0)),
  f('tolosa', 'Tolosa urbano', '#8a5a00', L + 'tolosa', rt(L + 'tolosa', 'tolosa', 0)),
  f('udalbus_eibar', 'Eibar Udalbus', '#8a5a00', 'eibar', rt('eibar', 'udalbus_eibar', 0)),
  f('arrasate', 'Arrasate urbano', '#8a5a00', 'arrasate', { ...rt('arrasate', 'arrasate', 0), veh: M + 'arrasate/gtfsrt_arrasate_vehicle_position.pb' }),
  f('onati', 'Oñati urbano', '#8a5a00', 'onati', rt('onati', 'onati', 0)),
];
