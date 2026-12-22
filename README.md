# Web de StardestLive

Portada con la descarga de la app y una biblioteca donde los usuarios suben wallpapers en MP4 o MKV. En español e inglés.

La web necesita el servidor de `servidor/`, que resuelve las direcciones sin extensión (`/biblioteca`, `/library`, `/descargar`, `/download`), y PostgreSQL para la biblioteca. Al cambiar de versión de la app, actualiza `APP` en `servidor/index.js`. Los videos, sus vistas previas, las miniaturas y las fotos se guardan como archivos; PostgreSQL guarda las cuentas, las sesiones, los datos de cada video y las denuncias.

## Arrancar con Docker

1. Copia `.env.example` como `.env` y cambia `POSTGRES_PASSWORD`.
2. Ejecuta `docker compose up -d --build`.
3. Abre http://localhost:8080.

## Arrancar sin Docker

Necesitas Node 22.9 o posterior y una base de datos PostgreSQL vacía.

1. Copia `.env.example` como `.env` y pon tu conexión en `DATABASE_URL`.
2. Ejecuta `npm install` y después `npm start`. Las tablas se crean solas.

## Publicar

- Usa HTTPS. Fuera de `localhost`, la sesión no funciona sin él.
- Si hay un proxy delante, pon `DETRAS_DE_PROXY=1`, haz que conserve la cabecera `Host` y que admita peticiones de 10 MB (los videos se suben por partes).
- `CARPETA_DATOS` tiene que estar en un disco permanente. Con el `Dockerfile` es `/datos`: monta ahí un volumen persistente **antes de publicar**, o cada despliegue borrará los wallpapers y las fotos. `docker-compose.yml` ya lo hace. Haz copia de esa carpeta y de la base de datos.
- El servidor crea con ffmpeg una vista previa de cada video, de hasta 45 MB, que no cuenta en `MAX_GB_TOTAL`.
- Ejecuta una sola copia del servidor: las subidas a medias se guardan en su memoria.

## Administrar

`npm run admin -- <usuario>` permite a esa cuenta ver las denuncias y borrar cualquier wallpaper. Con Docker: `docker compose exec web node servidor/admin.js <usuario>`.
