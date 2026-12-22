import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { mkdir, open, readdir, rename, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { consulta, base, prepararBase } from "./base.js";
import { hayFFmpeg, INTENTOS, pararPrevias, prepararPrevias } from "./previas.js";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DATOS = path.resolve(RAIZ, process.env.CARPETA_DATOS || "datos");
const MB = 1024 ** 2, GB = 1024 ** 3;
const MAX_VIDEO = Number(process.env.MAX_MB_VIDEO || 300) * MB;
const MAX_USUARIO = Number(process.env.MAX_GB_USUARIO || 2) * GB;
const MAX_TOTAL = Number(process.env.MAX_GB_TOTAL || 150) * GB;
const PROXY = process.env.DETRAS_DE_PROXY === "1";
const MAX_FOTO = 512 * 1024;
const PARTE = 8 * MB;
const DIAS_SESION = 30, POR_PAGINA = 24;
const MOTIVOS = ["derechos", "sexual", "violencia", "otro"];
const UUID = "([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})";

const carpeta = (nombre) => path.join(DATOS, nombre);
const archivoVideo = (v) => path.join(carpeta("videos"), `${v.id}.${v.formato}`);
const archivoMiniatura = (id) => path.join(carpeta("miniaturas"), `${id}.jpg`);
const archivoPrevia = (id) => path.join(carpeta("previas"), `${id}.mp4`);
const archivoFoto = (id) => path.join(carpeta("fotos"), `${id}.jpg`);

/** Error que se envía al navegador como un código; la web lo traduce. */
class Fallo extends Error {
  constructor(estado, codigo) { super(codigo); this.estado = estado; }
}

// --- Contraseñas y sesiones ---
const derivar = promisify(scrypt);
const COSTE = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * MB };

async function cifrar(clave) {
  const sal = randomBytes(16);
  return `${sal.toString("base64")}:${(await derivar(clave, sal, 64, COSTE)).toString("base64")}`;
}
async function coincide(clave, guardada) {
  const [sal, hash] = guardada.split(":").map((t) => Buffer.from(t, "base64"));
  return timingSafeEqual(await derivar(clave, sal, 64, COSTE), hash);
}
// Se compara también cuando el correo no existe, para que la respuesta tarde lo mismo.
const CLAVE_FALSA = await cifrar(randomBytes(16).toString("hex"));

const huella = (ficha) => createHash("sha256").update(ficha).digest("hex");
const fichaDe = (req) => /(?:^|;\s*)sesion=([\w-]+)/.exec(req.headers.cookie ?? "")?.[1];
const esLocal = (req) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? "");
const galleta = (req, valor, segundos) =>
  `sesion=${valor}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${segundos}${esLocal(req) ? "" : "; Secure"}`;

async function abrirSesion(req, res, id) {
  const ficha = randomBytes(32).toString("base64url");
  await consulta("DELETE FROM sesiones WHERE caduca < now()");
  await consulta("INSERT INTO sesiones VALUES ($1, $2, now() + $3 * interval '1 day')", [huella(ficha), id, DIAS_SESION]);
  res.setHeader("Set-Cookie", galleta(req, ficha, DIAS_SESION * 86400));
}
async function quienEs(req) {
  const ficha = fichaDe(req);
  if (!ficha) return null;
  const [fila] = await consulta(
    "SELECT u.* FROM sesiones s JOIN usuarios u ON u.id = s.usuario_id WHERE s.hash = $1 AND s.caduca > now()", [huella(ficha)]);
  return fila ?? null;
}
async function exigirSesion(req) {
  const yo = await quienEs(req);
  if (!yo) throw new Fallo(401, "sin_sesion");
  return yo;
}
const publico = (u) => u && { id: u.id, usuario: u.usuario, correo: u.correo, admin: u.es_admin, foto: u.foto };

// --- Límite de intentos ---
const intentos = new Map();
function limitar(clave, maximo, minutos) {
  const ahora = Date.now();
  const dato = intentos.get(clave);
  if (!dato || dato.hasta < ahora) return void intentos.set(clave, { n: 1, hasta: ahora + minutos * 60_000 });
  if (++dato.n > maximo) throw new Fallo(429, "demasiados_intentos");
}
setInterval(() => { for (const [k, d] of intentos) if (d.hasta < Date.now()) intentos.delete(k); }, 60_000).unref();
// El último valor lo añade nuestro proxy; los anteriores los puede inventar el cliente.
const ip = (req) => (PROXY && req.headers["x-forwarded-for"]?.split(",").at(-1).trim()) || req.socket.remoteAddress;

// --- Lectura de peticiones ---
async function cuerpo(req, maximo) {
  const partes = [];
  let total = 0;
  // Sin destroyOnReturn, un error cortaría la conexión antes de poder explicarlo.
  for await (const parte of req.iterator({ destroyOnReturn: false })) {
    total += parte.length;
    if (total > maximo) throw new Fallo(413, "archivo_grande");
    partes.push(parte);
  }
  return Buffer.concat(partes);
}
async function json(req, maximo = 16_384) {
  let datos;
  try { datos = JSON.parse(await cuerpo(req, maximo)); } catch (error) {
    throw error instanceof Fallo ? error : new Fallo(400, "peticion");
  }
  if (!datos || typeof datos !== "object") throw new Fallo(400, "peticion");
  return datos;
}
const texto = (valor) => (typeof valor === "string" ? valor.normalize("NFC") : "");
const esJPEG = (b) => b.length > 4 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

/** Mira el contenido, no el nombre: el archivo tiene que ser de verdad un MP4 o un MKV. */
function formatoDe(inicio) {
  if (inicio.toString("latin1", 4, 8) === "ftyp" && inicio.toString("latin1", 8, 12) !== "qt  ") return "mp4";
  if (inicio.readUInt32BE(0) === 0x1a45dfa3 && inicio.includes("matroska")) return "mkv";
  throw new Fallo(415, "formato");
}

// --- Cuentas ---
async function registrar(req, res) {
  limitar(`registro ${ip(req)}`, 10, 60);
  const datos = await json(req, MB);
  const correo = texto(datos.correo).trim(), usuario = texto(datos.usuario).trim(), clave = texto(datos.clave);
  if (correo.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) throw new Fallo(400, "correo");
  if (!/^[\p{L}\p{N}_.-]{3,24}$/u.test(usuario)) throw new Fallo(400, "usuario");
  if (clave.length < 8 || clave.length > 200) throw new Fallo(400, "clave");
  const foto = datos.foto ? Buffer.from(texto(datos.foto), "base64") : null;
  if (foto && (!esJPEG(foto) || foto.length > MAX_FOTO)) throw new Fallo(400, "foto");

  const id = randomUUID();
  const hash = await cifrar(clave);
  if (foto) await writeFile(archivoFoto(id), foto);
  try {
    const [nuevo] = await consulta("INSERT INTO usuarios (id, correo, usuario, clave, foto) VALUES ($1, $2, $3, $4, $5) RETURNING *", [id, correo, usuario, hash, Boolean(foto)]);
    await abrirSesion(req, res, id);
    return publico(nuevo);
  } catch (error) {
    if (error.code !== "23505") throw error;
    await rm(archivoFoto(id), { force: true });
    throw new Fallo(409, error.constraint === "usuarios_correo" ? "correo_en_uso" : "usuario_en_uso");
  }
}

async function ponerFoto(req) {
  const yo = await exigirSesion(req);
  const foto = await cuerpo(req, MAX_FOTO);
  if (!esJPEG(foto)) throw new Fallo(400, "foto");
  await writeFile(archivoFoto(yo.id), foto);
  await consulta("UPDATE usuarios SET foto = true WHERE id = $1", [yo.id]);
}

async function entrar(req, res) {
  const datos = await json(req);
  const correo = texto(datos.correo).trim().toLowerCase();
  limitar(`entrar ${ip(req)}`, 30, 15);
  limitar(`entrar ${correo}`, 10, 15);
  const [fila] = await consulta("SELECT * FROM usuarios WHERE lower(correo) = $1", [correo]);
  const bien = await coincide(texto(datos.clave).slice(0, 200), fila?.clave ?? CLAVE_FALSA);
  if (!fila || !bien) throw new Fallo(401, "credenciales");
  await abrirSesion(req, res, fila.id);
  return publico(fila);
}

async function salir(req, res) {
  await consulta("DELETE FROM sesiones WHERE hash = $1", [huella(fichaDe(req) ?? "")]);
  res.setHeader("Set-Cookie", galleta(req, "", 0));
}

async function borrarCuenta(req, res) {
  const yo = await exigirSesion(req);
  limitar(`borrar ${yo.id}`, 10, 15);
  const { clave } = await json(req);
  if (!(await coincide(texto(clave).slice(0, 200), yo.clave))) throw new Fallo(401, "clave_mal");
  for (const [id, s] of subidas) if (s.usuario === yo.id) await cancelarSubida(id);
  const videos = await consulta("SELECT id, formato FROM videos WHERE usuario_id = $1", [yo.id]);
  await consulta("DELETE FROM usuarios WHERE id = $1", [yo.id]);
  await Promise.all([...videos.map(quitarArchivos), rm(archivoFoto(yo.id), { force: true })]);
  res.setHeader("Set-Cookie", galleta(req, "", 0));
}

// --- Biblioteca ---
async function listar(req, url) {
  const yo = await quienEs(req);
  const filtro = url.searchParams.get("filtro");
  if (filtro === "mios" && !yo) throw new Fallo(401, "sin_sesion");
  if (filtro === "denunciados" && !yo?.es_admin) throw new Fallo(403, "permiso");
  const pagina = Math.min(Math.max(Math.trunc(Number(url.searchParams.get("pagina"))) || 0, 0), 10_000);
  const buscar = (url.searchParams.get("buscar") ?? "").slice(0, 80).replaceAll("\0", "").replace(/[\\%_]/g, "\\$&");
  const filas = await consulta(`
    SELECT v.id, v.nombre, v.formato, v.bytes, v.miniatura, v.previa, v.falta, NOT v.previa AND NOT v.falta AND v.previa_intentos < $6 AS preparando, v.creado, u.id AS autor_id, u.usuario AS autor, u.foto AS autor_foto,
           (SELECT count(*)::int FROM denuncias d WHERE d.video_id = v.id) AS denuncias,
           (SELECT array_agg(DISTINCT d.motivo) FROM denuncias d WHERE d.video_id = v.id) AS motivos
    FROM videos v JOIN usuarios u ON u.id = v.usuario_id
    WHERE ($1 = '' OR v.nombre ILIKE '%' || $1 || '%' OR u.usuario ILIKE '%' || $1 || '%')
      AND ($2::uuid IS NULL OR v.usuario_id = $2)
      AND (NOT v.falta OR v.usuario_id = $2)
      AND (NOT $3 OR EXISTS (SELECT 1 FROM denuncias d WHERE d.video_id = v.id))
    ORDER BY v.creado DESC, v.id LIMIT $4 OFFSET $5`,
    [buscar, filtro === "mios" ? yo.id : null, filtro === "denunciados", POR_PAGINA + 1, pagina * POR_PAGINA, hayFFmpeg ? INTENTOS : 0]);
  return {
    hayMas: filas.length > POR_PAGINA,
    videos: filas.slice(0, POR_PAGINA).map(({ denuncias, motivos, bytes, ...v }) => ({
      ...v, bytes: Number(bytes),
      ...(yo?.es_admin ? { denuncias, motivos: motivos ?? [] } : {}),
    })),
  };
}

// Los videos llegan por partes: Cloudflare y otros proxies rechazan las peticiones de más de 100 MB.
const subidas = new Map();
const rutaSubida = (id) => path.join(carpeta("temporal"), id);

async function cancelarSubida(id) {
  if (subidas.delete(id)) await rm(rutaSubida(id), { force: true });
}
setInterval(() => {
  for (const [id, s] of subidas) if (Date.now() - s.visto > 30 * 60_000) cancelarSubida(id).catch(console.error);
}, 60_000).unref();

async function empezarSubida(req) {
  const yo = await exigirSesion(req);
  const datos = await json(req);
  const nombre = texto(datos.nombre).replace(/[\p{Cc}\p{Cf}]/gu, "").trim(), { bytes } = datos;
  if (!nombre || nombre.length > 80) throw new Fallo(400, "nombre");
  if (!Number.isSafeInteger(bytes) || bytes < 64) throw new Fallo(415, "formato");
  if (bytes > MAX_VIDEO) throw new Fallo(413, "archivo_grande");
  limitar(`subir ${yo.id}`, 60, 60);
  // Una a la vez por persona: la anterior suele ser de una página que ya se cerró.
  for (const [id, s] of subidas) if (s.usuario === yo.id) await cancelarSubida(id);
  const [uso] = await consulta("SELECT coalesce(sum(bytes), 0) AS total, coalesce(sum(bytes) FILTER (WHERE usuario_id = $1), 0) AS mio FROM videos WHERE NOT falta", [yo.id]);
  const reservado = [...subidas.values()].reduce((suma, s) => suma + s.bytes, 0);
  if (Number(uso.mio) + bytes > MAX_USUARIO) throw new Fallo(413, "sin_espacio_usuario");
  if (Number(uso.total) + reservado + bytes > MAX_TOTAL) throw new Fallo(507, "sin_espacio");
  const id = randomUUID();
  subidas.set(id, { usuario: yo.id, nombre, bytes, recibido: 0, formato: null, ocupada: false, visto: Date.now() });
  await writeFile(rutaSubida(id), "");
  return { id, parte: PARTE };
}

async function miSubida(req, id) {
  const yo = await exigirSesion(req);
  const subida = subidas.get(id);
  if (!subida || subida.usuario !== yo.id) throw new Fallo(404, "subida_perdida");
  subida.visto = Date.now();
  return subida;
}

async function recibirParte(req, id, url) {
  const subida = await miSubida(req, id);
  const desde = Number(url.searchParams.get("desde"));
  // Si no coincide, el navegador pregunta por dónde va y sigue desde ahí.
  if (subida.ocupada || desde !== subida.recibido) throw new Fallo(409, "parte");
  const maximo = Math.min(PARTE, subida.bytes - desde);
  subida.ocupada = true;
  try {
    const archivo = await open(rutaSubida(id), "r+");
    let recibido = 0;
    await pipeline(req.iterator({ destroyOnReturn: false }), async function* (origen) {
      for await (const trozo of origen) {
        recibido += trozo.length;
        if (recibido > maximo) throw new Fallo(413, "archivo_grande");
        yield trozo;
      }
    }, archivo.createWriteStream({ start: desde }));
    if (!subidas.has(id)) throw new Fallo(404, "subida_perdida");
    if (recibido !== maximo) throw new Fallo(400, "parte");
    if (!subida.formato) {
      const lectura = await open(rutaSubida(id));
      try { subida.formato = formatoDe((await lectura.read(Buffer.alloc(64), 0, 64, 0)).buffer); } finally { await lectura.close(); }
    }
    subida.recibido += recibido;
    subida.visto = Date.now();
    return { recibido: subida.recibido };
  } catch (error) {
    if (error.message === "formato") await cancelarSubida(id);
    throw error;
  } finally { subida.ocupada = false; }
}

async function terminarSubida(req, id) {
  const subida = await miSubida(req, id);
  if (subida.ocupada || subida.recibido !== subida.bytes) throw new Fallo(409, "parte");
  subidas.delete(id);
  const video = { id, formato: subida.formato };
  await rename(rutaSubida(id), archivoVideo(video));
  try {
    await consulta("INSERT INTO videos (id, usuario_id, nombre, formato, bytes) VALUES ($1, $2, $3, $4, $5)", [id, subida.usuario, subida.nombre, subida.formato, subida.bytes]);
  } catch (error) {
    await quitarArchivos(video);
    throw error;
  }
  // Volver a subir un wallpaper cuyo archivo se perdió sustituye al antiguo.
  await consulta("DELETE FROM videos WHERE usuario_id = $1 AND falta AND lower(nombre) = lower($2)", [subida.usuario, subida.nombre]);
  // Da tiempo a que llegue la miniatura del navegador antes de crear otra.
  setTimeout(() => prepararPrevias(RUTAS_ARCHIVOS), 3000).unref();
  return { id };
}

async function buscarVideo(id) {
  const [video] = await consulta("SELECT * FROM videos WHERE id = $1", [id]);
  if (!video) throw new Fallo(404, "no_existe");
  return video;
}
const quitarArchivos = (v) => Promise.all([archivoVideo(v), archivoMiniatura(v.id), archivoPrevia(v.id)].map((a) => rm(a, { force: true })));
const RUTAS_ARCHIVOS = { video: archivoVideo, miniatura: archivoMiniatura, previa: archivoPrevia, quitar: quitarArchivos };

/** Compara la base de datos con el disco, para no ofrecer videos que ya no están. Si vuelven, se publican otra vez. */
async function revisarArchivos() {
  if (process.platform === "linux" && existsSync("/.dockerenv") && (await stat(DATOS)).dev === (await stat("/")).dev) {
    console.warn(`ATENCIÓN: ${DATOS} no está en un volumen. Los wallpapers se borrarán en el próximo despliegue.`);
  }
  let faltan = 0;
  for (const v of await consulta("SELECT id, formato, miniatura, previa, falta FROM videos")) {
    const falta = !existsSync(archivoVideo(v)), miniatura = existsSync(archivoMiniatura(v.id)), previa = existsSync(archivoPrevia(v.id));
    faltan += falta;
    if (falta === v.falta && miniatura === v.miniatura && previa === v.previa) continue;
    await consulta("UPDATE videos SET falta = $2, miniatura = $3, previa = $4, previa_intentos = 0 WHERE id = $1", [v.id, falta, miniatura, previa]);
  }
  if (faltan) console.warn(`Faltan los archivos de ${faltan} wallpapers en ${DATOS}. No se muestran en la biblioteca.`);
}

async function ponerMiniatura(req, id) {
  const yo = await exigirSesion(req);
  const video = await buscarVideo(id);
  if (video.usuario_id !== yo.id) throw new Fallo(403, "permiso");
  const imagen = await cuerpo(req, 512 * 1024);
  if (!esJPEG(imagen)) throw new Fallo(415, "foto");
  await writeFile(archivoMiniatura(id), imagen);
  await consulta("UPDATE videos SET miniatura = true WHERE id = $1", [id]);
}

async function borrarVideo(req, id) {
  const yo = await exigirSesion(req);
  const video = await buscarVideo(id);
  if (video.usuario_id !== yo.id && !yo.es_admin) throw new Fallo(403, "permiso");
  await consulta("DELETE FROM videos WHERE id = $1", [id]);
  await quitarArchivos(video);
}

async function denunciar(req, id) {
  const yo = await exigirSesion(req);
  limitar(`denunciar ${yo.id}`, 30, 60);
  const { motivo } = await json(req);
  if (!MOTIVOS.includes(motivo)) throw new Fallo(400, "peticion");
  await buscarVideo(id);
  await consulta("INSERT INTO denuncias VALUES ($1, $2, $3) ON CONFLICT (video_id, usuario_id) DO UPDATE SET motivo = excluded.motivo", [id, yo.id, motivo]);
}

async function descartarDenuncias(req, id) {
  const yo = await exigirSesion(req);
  if (!yo.es_admin) throw new Fallo(403, "permiso");
  await consulta("DELETE FROM denuncias WHERE video_id = $1", [id]);
}

// --- Archivos ---
const TIPOS = {
  ".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".png": "image/png", ".jpg": "image/jpeg", ".mp4": "video/mp4", ".mkv": "video/x-matroska", ".dmg": "application/x-apple-diskimage",
};
// Solo se sirve esto de la carpeta del proyecto: ni el código del servidor ni .env.
const RUTAS = { "/": "index.html", "/biblioteca": "biblioteca.html", "/library": "biblioteca.html" };
const ANTIGUAS = { "/index.html": "/", "/biblioteca.html": "/biblioteca", "/biblioteca/": "/biblioteca", "/library/": "/library" };
const APP = "StardestLive-2.4.0.dmg";
const PUBLICOS = new Set(["estilos.css", "biblioteca.css", "idioma.js", "escenas.js", "web.js", "biblioteca.js"]);

async function enviar(req, res, archivo, cabeceras = {}) {
  const info = await stat(archivo).catch(() => null);
  if (!info?.isFile()) throw new Fallo(404, "no_existe");
  const etiqueta = `"${info.size.toString(36)}-${Math.trunc(info.mtimeMs).toString(36)}"`;
  res.setHeader("Content-Type", TIPOS[path.extname(archivo)] ?? "application/octet-stream");
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("ETag", etiqueta);
  res.setHeader("Cache-Control", "no-cache");
  for (const [k, v] of Object.entries(cabeceras)) res.setHeader(k, v);
  if (req.headers["if-none-match"] === etiqueta) return res.writeHead(304).end();

  let inicio = 0, fin = info.size - 1;
  const rango = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? "");
  const vigente = !req.headers["if-range"] || req.headers["if-range"] === etiqueta;
  if (rango && vigente && (rango[1] || rango[2])) {
    if (rango[1]) {
      inicio = Number(rango[1]);
      if (rango[2]) fin = Math.min(Number(rango[2]), fin);
    } else inicio = Math.max(info.size - Number(rango[2]), 0);
    if (inicio > fin) {
      res.setHeader("Content-Range", `bytes */${info.size}`);
      return res.writeHead(416).end();
    }
    res.setHeader("Content-Range", `bytes ${inicio}-${fin}/${info.size}`);
    res.statusCode = 206;
  }
  res.setHeader("Content-Length", Math.max(fin - inicio + 1, 0));
  if (req.method === "HEAD" || !info.size) return res.end();
  // Quien ve un video corta la descarga a menudo; no es un error.
  await pipeline(createReadStream(archivo, { start: inicio, end: fin }), res).catch(() => {});
}

async function archivos(req, res, url) {
  let m;
  const larga = { "Cache-Control": "public, max-age=86400" };
  if ((m = url.pathname.match(`^/archivos/videos/${UUID}$`))) {
    const video = await buscarVideo(m[1]);
    const descarga = `attachment; filename="wallpaper.${video.formato}"; filename*=UTF-8''${encodeURIComponent(`${video.nombre.replace(/[/\\:]/g, "-")}.${video.formato}`).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)}`;
    return enviar(req, res, archivoVideo(video), url.searchParams.has("descargar") ? { "Content-Disposition": descarga } : {});
  }
  if ((m = url.pathname.match(`^/archivos/previas/${UUID}$`))) return enviar(req, res, archivoPrevia(m[1]), larga);
  if ((m = url.pathname.match(`^/archivos/miniaturas/${UUID}$`))) return enviar(req, res, archivoMiniatura(m[1]), larga);
  if ((m = url.pathname.match(`^/archivos/fotos/${UUID}$`))) return enviar(req, res, archivoFoto(m[1]));
  if (Object.hasOwn(ANTIGUAS, url.pathname)) return res.writeHead(301, { Location: ANTIGUAS[url.pathname] + url.search }).end();
  if (Object.hasOwn(RUTAS, url.pathname)) return enviar(req, res, path.join(RAIZ, RUTAS[url.pathname]));
  if (["/descargar", "/download"].includes(url.pathname)) {
    return enviar(req, res, path.join(RAIZ, "descargas", APP), { "Content-Disposition": `attachment; filename="${APP}"` });
  }
  const nombre = url.pathname.slice(1);
  if (PUBLICOS.has(nombre) || /^(img|descargas)\/[\w-][\w.-]*$/.test(nombre)) return enviar(req, res, path.join(RAIZ, nombre));
  throw new Fallo(404, "no_existe");
}

// --- Rutas ---
async function api(req, res, url) {
  const ruta = `${req.method} ${url.pathname}`;
  // Otra web no puede actuar en nombre de quien tiene la sesión abierta.
  if (req.method !== "GET") {
    let origen;
    try { origen = new URL(req.headers.origin).host; } catch { /* sin origen válido */ }
    if (origen !== req.headers.host) throw new Fallo(403, "permiso");
  }
  switch (ruta) {
    case "GET /api/sesion": return { yo: publico(await quienEs(req)), maximo: MAX_VIDEO };
    case "POST /api/registro": return registrar(req, res);
    case "POST /api/entrar": return entrar(req, res);
    case "POST /api/salir": return salir(req, res);
    case "PUT /api/foto": return ponerFoto(req);
    case "DELETE /api/cuenta": return borrarCuenta(req, res);
    case "GET /api/videos": return listar(req, url);
    case "POST /api/subidas": return empezarSubida(req);
  }
  const s = ruta.match(`^(\\w+) /api/subidas/${UUID}(/fin)?$`);
  switch (s && s[1] + (s[3] ?? "")) {
    case "GET": return { recibido: (await miSubida(req, s[2])).recibido };
    case "PUT": return recibirParte(req, s[2], url);
    case "POST/fin": return terminarSubida(req, s[2]);
    case "DELETE": return miSubida(req, s[2]).then(() => cancelarSubida(s[2]));
  }
  const m = ruta.match(`^(\\w+) /api/videos/${UUID}(/\\w+)?$`);
  switch (m && m[1] + (m[3] ?? "")) {
    case "DELETE": return borrarVideo(req, m[2]);
    case "PUT/miniatura": return ponerMiniatura(req, m[2]);
    case "POST/denuncia": return denunciar(req, m[2]);
    case "DELETE/denuncia": return descartarDenuncias(req, m[2]);
  }
  throw new Fallo(404, "no_existe");
}

const servidor = createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Content-Security-Policy", "default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'");
  try {
    const url = new URL(req.url, "http://web");
    if (url.pathname.startsWith("/api/")) {
      const datos = await api(req, res, url);
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.end(JSON.stringify(datos ?? {}));
    } else if (["GET", "HEAD"].includes(req.method)) await archivos(req, res, url);
    else throw new Fallo(405, "peticion");
  } catch (error) {
    if (res.headersSent || res.destroyed) return res.destroy();
    const conocido = error instanceof Fallo;
    if (!conocido) console.error(error);
    // Puede quedar parte de una subida por leer: se cierra la conexión en vez de recibirla entera.
    res.writeHead(conocido ? error.estado : 500, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", Connection: "close" });
    res.end(JSON.stringify({ error: conocido ? error.message : "servidor" }));
  }
});
servidor.requestTimeout = 60 * 60_000;   // Un video grande con mala conexión tarda.

for (const nombre of ["videos", "miniaturas", "previas", "fotos", "temporal"]) await mkdir(carpeta(nombre), { recursive: true });
// Restos de subidas que se cortaron al apagar el servidor.
for (const resto of await readdir(carpeta("temporal"))) await rm(path.join(carpeta("temporal"), resto), { force: true });
await prepararBase();
await revisarArchivos();
if (!hayFFmpeg) console.warn("No se encuentra ffmpeg: no se crearán vistas previas.");
prepararPrevias(RUTAS_ARCHIVOS);   // También las de los videos subidos antes de que existieran.
const puerto = Number(process.env.PORT || 8080);
servidor.listen(puerto, () => console.log(`StardestLive en http://localhost:${puerto}`));
for (const senal of ["SIGTERM", "SIGINT"]) process.once(senal, () => {
  pararPrevias();
  servidor.close(() => base.end());
  servidor.closeIdleConnections();
});
