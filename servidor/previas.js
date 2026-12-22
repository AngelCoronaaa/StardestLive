// Crea una versión ligera de cada video que cualquier navegador puede reproducir, y su miniatura si falta.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { rename, rm } from "node:fs/promises";
import ffmpegIncluido from "ffmpeg-static";
import { consulta } from "./base.js";

const FFMPEG = process.env.FFMPEG || ffmpegIncluido;
export const hayFFmpeg = Boolean(FFMPEG && existsSync(FFMPEG));
export const INTENTOS = 3;

let enCurso = null;

function ffmpeg(argumentos, minutos) {
  return new Promise((bien, mal) => {
    const proceso = spawn(FFMPEG, ["-hide_banner", "-loglevel", "error", "-nostdin", "-y", ...argumentos], { stdio: ["ignore", "ignore", "pipe"] });
    enCurso = proceso;
    let errores = "";
    proceso.stderr.on("data", (d) => { errores = (errores + d).slice(-600); });
    const reloj = setTimeout(() => proceso.kill("SIGKILL"), minutos * 60_000);
    proceso.on("error", (error) => { clearTimeout(reloj); mal(error); });
    proceso.on("close", (codigo) => {
      clearTimeout(reloj);
      enCurso = null;
      if (codigo === 0) bien(); else mal(new Error(errores.trim() || `ffmpeg terminó con ${codigo}`));
    });
  });
}

async function crear(video, rutas) {
  // El formato va fijado y solo se leen archivos: un video manipulado no puede hacer que ffmpeg abra direcciones.
  const entrada = ["-protocol_whitelist", "file", "-threads", "2", "-f", video.formato === "mkv" ? "matroska" : "mov", "-i", rutas.video(video)];
  const previa = rutas.previa(video.id), borrador = `${previa}.tmp`;
  try {
    await ffmpeg([...entrada, "-map", "0:v:0", "-an", "-sn", "-dn", "-t", "60",
      "-vf", "scale=w='min(1920,iw)':h='min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,format=yuv420p",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "24", "-maxrate", "6M", "-bufsize", "12M", "-fpsmax", "60",
      "-threads", "2", "-movflags", "+faststart", "-f", "mp4", borrador], 20);
    await rename(borrador, previa);
    if (!video.miniatura) {
      const miniatura = rutas.miniatura(video.id);
      await ffmpeg(["-i", previa, "-vf", "thumbnail=60,scale=640:400:force_original_aspect_ratio=increase,crop=640:400",
        "-frames:v", "1", "-update", "1", "-q:v", "4", "-f", "image2", `${miniatura}.tmp`], 2);
      await rename(`${miniatura}.tmp`, miniatura);
    }
  } finally {
    await rm(borrador, { force: true });
    await rm(`${rutas.miniatura(video.id)}.tmp`, { force: true });
  }
  const filas = await consulta("UPDATE videos SET previa = true, miniatura = true WHERE id = $1 RETURNING id", [video.id]);
  if (!filas.length) await rutas.quitar(video);   // Lo borraron mientras se preparaba.
}

let trabajando = false, parado = false;
/** Prepara, de uno en uno, los videos que aún no tienen vista previa. */
export async function prepararPrevias(rutas) {
  if (!hayFFmpeg || trabajando || parado) return;
  trabajando = true;
  try {
    while (!parado) {
      // El intento se apunta antes de empezar, para no repetir sin fin un video que tumbe el servidor.
      const [video] = await consulta(`
        UPDATE videos SET previa_intentos = previa_intentos + 1
        WHERE id = (SELECT id FROM videos WHERE NOT previa AND NOT falta AND previa_intentos < $1 ORDER BY previa_intentos, creado DESC LIMIT 1)
        RETURNING id, formato, miniatura, nombre`, [INTENTOS]);
      if (!video) break;
      try { await crear(video, rutas); } catch (error) {
        if (parado) await consulta("UPDATE videos SET previa_intentos = previa_intentos - 1 WHERE id = $1", [video.id]);
        else console.error(`Vista previa de ${video.id}:`, error.message);
      }
    }
  } catch (error) { console.error("Vistas previas:", error.message); } finally { trabajando = false; }
}
export function pararPrevias() { parado = true; enCurso?.kill("SIGKILL"); }
