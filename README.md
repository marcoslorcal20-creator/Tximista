# Tximista

Transporte público de Gipuzkoa en directo. App web instalable en el móvil, sin anuncios.

## Arrancar

Necesita Node 20 o posterior. No hay nada más que instalar.

    node server.mjs

Abre http://localhost:8080. La primera vez descarga los horarios (1-2 minutos); después se actualizan solos cada día.

## Usarla en el móvil

Súbela a un alojamiento que ejecute Node o Docker (incluye `Dockerfile`) y tenga HTTPS. Abre la dirección en el móvil y elige "Añadir a pantalla de inicio". La ubicación, los avisos y la instalación solo funcionan con HTTPS.

## Datos que hay que conservar

La carpeta `data/` guarda comentarios recibidos (`comentarios.txt`), suscripciones de avisos, su clave y la puntualidad. Usa un disco persistente (variable `DATA_DIR`) o se perderán al reiniciar. Pon en `CONTACT` tu dirección web (`https://...`) o `mailto:...`: los servicios de notificaciones la piden y Apple rechaza una no válida. Con HTTPS y una sola instancia del servidor funcionan los avisos.

## Piezas

- `lib/feeds.mjs`: operadores y direcciones de sus datos.
- `lib/build.mjs`: descarga y compacta los horarios (GTFS).
- `lib/live.mjs`: une posiciones, retrasos y avisos (GTFS-Realtime).
- `public/`: la app. `core.js` calcula salidas y rutas, `map.js` dibuja el mapa.
- `public/cars.js`: dibujos de cada bus y tren; los colores por operador están en `look()`.
- `lib/notify.mjs` y `lib/push.mjs`: notificaciones con la app cerrada y puntualidad por línea.
- `lib/accounts.mjs`: cuentas con nombre y contraseña, sin correo. Se guardan en una base de datos Postgres gratuita de Neon (variable `DATABASE_URL`); sin ella, la app funciona igual y guarda solo en el móvil.
- `/api/estado`: qué operadores están dando directo.

Datos: Open Data Euskadi (Moveuskadi) y Renfe Data. Mapa: OpenStreetMap. App no oficial, sin relación con Garraio ni con los operadores.

## Vehículos en 3D

Las imágenes de `public/3d` salen de `tools/vehiculos3d.js` (three.js). Para rehacerlas: `npm i three esbuild playwright`, empaquetar ese archivo como `m.out.js` y ejecutar `node render.cjs`. La app no carga three.js.

## Web en GitHub y directo aparte

- **Web**: `.github/workflows/web.yml` la publica en GitHub Pages y renueva los horarios cada noche. En el repositorio: Settings, Pages, Source: GitHub Actions. GitHub pausa las tareas diarias tras 60 días sin cambios en el repositorio.
- **Directo**: los operadores no dejan leer sus datos desde una web, hace falta este servidor. `render.yaml` lo crea en Render: New, Blueprint, elegir el repositorio. Antes, pon en `DATA_URL` la dirección de la web acabada en `/data/`: así recoge los horarios ya preparados y cabe en 512 MB (prepararlos él mismo necesita cerca de 1 GB). Después, pon su dirección en `<meta name="tx-server">` de `public/index.html`.
- El plan gratuito de Render se duerme sin visitas (el directo tarda en volver) y borra `data/` al reiniciar: avisos y puntualidad no se conservan. Para eso hace falta un disco persistente.
