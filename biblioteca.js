const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const ERRORES = {
  correo: ["Escribe un correo válido, como nombre@ejemplo.com.", "Enter a valid email, like name@example.com."],
  usuario: ["El usuario debe tener de 3 a 24 letras, números, puntos o guiones.", "Usernames need 3 to 24 letters, numbers, dots or hyphens."],
  clave: ["La contraseña debe tener al menos 8 caracteres.", "The password needs at least 8 characters."],
  foto: ["Elige una foto de perfil en JPEG, PNG o WebP.", "Choose a profile photo in JPEG, PNG or WebP."],
  correo_en_uso: ["Ya hay una cuenta con ese correo. Entra con ella.", "There's already an account with that email. Sign in instead."],
  usuario_en_uso: ["Ese usuario ya existe. Elige otro.", "That username is taken. Choose another."],
  credenciales: ["El correo o la contraseña no coinciden.", "The email or password doesn't match."],
  clave_mal: ["La contraseña no coincide.", "The password doesn't match."],
  sin_sesion: ["Tu sesión ha caducado. Entra de nuevo.", "Your session has expired. Sign in again."],
  permiso: ["No tienes permiso para hacer esto.", "You don't have permission to do this."],
  demasiados_intentos: ["Demasiados intentos. Espera unos minutos.", "Too many attempts. Wait a few minutes."],
  nombre: ["Escribe un nombre para el wallpaper.", "Enter a name for the wallpaper."],
  archivo: ["Elige un archivo MP4 o MKV.", "Choose an MP4 or MKV file."],
  formato: ["Este archivo no es un MP4 ni un MKV.", "This file isn't an MP4 or MKV."],
  archivo_grande: ["El archivo es demasiado grande.", "The file is too large."],
  derechos: ["Confirma que puedes compartir este video.", "Confirm that you can share this video."],
  subida_perdida: ["La subida se interrumpió. Vuelve a publicarlo.", "The upload was interrupted. Publish it again."],
  parte: ["La subida se interrumpió. Vuelve a publicarlo.", "The upload was interrupted. Publish it again."],
  sin_espacio_usuario: ["No te queda espacio. Borra algún wallpaper tuyo.", "You're out of space. Delete one of your wallpapers."],
  sin_espacio: ["La biblioteca está llena y no admite más videos por ahora.", "The library is full and can't take more videos for now."],
  no_existe: ["Este wallpaper ya no está en la biblioteca.", "This wallpaper is no longer in the library."],
  red: ["No hay conexión con la biblioteca. Inténtalo de nuevo.", "Can't reach the library. Try again."],
};
const mensaje = (codigo) => L(...(ERRORES[codigo] ?? ["Algo falló en el servidor. Inténtalo de nuevo.", "Something failed on the server. Try again."]));
const mostrarError = (raiz, codigo) => { raiz.querySelector(".error").textContent = codigo ? mensaje(codigo) : ""; };

async function pedir(metodo, ruta, datos) {
  let respuesta;
  try {
    respuesta = await fetch(`api/${ruta}`, {
      method: metodo,
      body: datos === undefined || datos instanceof Blob ? datos : JSON.stringify(datos),
    });
  } catch { throw new Error("red"); }
  const cuerpo = await respuesta.json().catch(() => null);
  if (!cuerpo) throw new Error("red");
  if (!respuesta.ok) {
    if (cuerpo.error === "sin_sesion" && yo) { yo = null; pintarCuenta(); }
    throw new Error(cuerpo.error);
  }
  return cuerpo;
}

let yo = null, maximo = 0;
const tamano = (bytes) => {
  const mb = Math.max(bytes / 1024 ** 2, 0.1);
  return `${mb.toLocaleString(Idioma.actual, { maximumFractionDigits: mb < 10 ? 1 : 0 })} MB`;
};
/** La foto de la persona o, si no tiene, su inicial. */
function pintarAvatar(el, { id, usuario, foto }) {
  if (!foto) return void (el.textContent = [...usuario][0].toUpperCase());
  const imagen = new Image();
  imagen.alt = "";
  imagen.src = `archivos/fotos/${id}?${versionFoto}`;
  el.replaceChildren(imagen);
}
let versionFoto = "";

const quieto = matchMedia("(prefers-reduced-motion: reduce)");
new Escenas.Scene($("#stage-scene"), "aurora");

// --- Lista ---
let actual = null;   // El wallpaper que llena la página.
const lista = { videos: [], pagina: 0, hayMas: false, filtro: "", estado: "cargando" };
let peticion = 0;

async function cargar(mas = false) {
  const esta = ++peticion;
  const pagina = mas ? lista.pagina + 1 : 0;
  try {
    const datos = await pedir("GET", `videos?${new URLSearchParams({ pagina, filtro: lista.filtro, buscar: $("#search").value.trim() })}`);
    if (esta !== peticion) return;
    const vistos = new Set(mas ? lista.videos.map((v) => v.id) : []);
    Object.assign(lista, {
      videos: [...(mas ? lista.videos : []), ...datos.videos.filter((v) => !vistos.has(v.id))],
      pagina, hayMas: datos.hayMas, estado: "listo",
    });
  } catch (error) {
    if (esta !== peticion) return;
    if (error.message === "sin_sesion" || error.message === "permiso") return elegirFiltro("");
    if (!mas) Object.assign(lista, { videos: [], hayMas: false });
    lista.estado = "error";
  }
  const nuevo = actual && lista.videos.find((v) => v.id === actual.id);
  if (nuevo) {
    const llegoPrevia = ilegible && nuevo.previa && !actual.previa;
    actual = nuevo;
    if (llegoPrevia) ponerVideo();
  }
  if (actual) pintarElegido();
  else elegir(lista.videos[0] ?? null);
  pintarLista();
}

// Mientras falte una vista previa que se echa de menos, vuelve a preguntar de vez en cuando.
let vigilancia;
function vigilarPrevias() {
  clearTimeout(vigilancia);
  const falta = lista.pagina === 0 && lista.videos.some((v) => v.preparando && (!v.miniatura || (ilegible && v.id === actual?.id)));
  if (!falta) return;
  vigilancia = setTimeout(() => {
    // Repintar la lista quitaría el foco a quien la recorre con el teclado.
    if (document.hidden || $("#grid").contains(document.activeElement)) vigilarPrevias();
    else cargar();
  }, 10_000);
}

function tarjeta(video) {
  const li = document.createElement("li"), boton = document.createElement("button");
  const cartel = document.createElement("span"), nombre = document.createElement("strong"), autor = document.createElement("small");
  boton.className = "card";
  boton.type = "button";
  cartel.className = "poster";
  if (video.miniatura) {
    const imagen = new Image();
    imagen.loading = "lazy";
    imagen.alt = "";
    imagen.src = `archivos/miniaturas/${video.id}`;
    cartel.append(imagen);
  } else cartel.textContent = video.formato.toUpperCase();
  nombre.textContent = video.nombre;
  autor.textContent = video.autor;
  boton.append(cartel, nombre, autor);
  boton.setAttribute("aria-pressed", video.id === actual?.id);
  boton.addEventListener("click", () => {
    elegir(video);
    scrollTo({ top: 0, behavior: quieto.matches ? "instant" : "smooth" });
    $("#now-title").focus({ preventScroll: true });
  });
  li.append(boton);
  return li;
}

function pintarLista() {
  $("#grid").replaceChildren(...lista.videos.map(tarjeta));
  $("#more").hidden = !lista.hayMas;
  vigilarPrevias();
  let texto = "";
  if (lista.estado === "error") texto = mensaje("red");
  else if (lista.estado === "listo" && !lista.videos.length) {
    if ($("#search").value.trim()) texto = L("Ningún wallpaper coincide con la búsqueda.", "No wallpapers match your search.");
    else if (lista.filtro === "mios") texto = L("Aún no has subido ningún wallpaper.", "You haven't uploaded any wallpapers yet.");
    else if (lista.filtro === "denunciados") texto = L("No hay wallpapers denunciados.", "There are no reported wallpapers.");
  }
  $("#empty").textContent = texto;
  // Sin nada que enseñar, la escena de fondo ocupa toda la página.
  $("#shelf").hidden = !lista.videos.length && !lista.filtro && !$("#search").value.trim();
}

function elegirFiltro(filtro) {
  lista.filtro = filtro;
  $$("[data-scope]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.scope === filtro));
  return cargar();
}
$$("[data-scope]").forEach((b) => b.addEventListener("click", () => elegirFiltro(b.dataset.scope)));
$("#more").addEventListener("click", () => cargar(true));
let espera;
$("#search").addEventListener("input", () => {
  clearTimeout(espera);
  espera = setTimeout(cargar, 250);
});

// --- Ventanas ---
$$("dialog").forEach((dialogo) => {
  dialogo.addEventListener("click", (event) => { if (event.target.closest("[data-close]")) dialogo.close(); });
});

// --- Cuenta ---
function pintarCuenta() {
  $("#sign-in").hidden = Boolean(yo);
  $("#account").hidden = $("#scope").hidden = !yo;
  $("[data-scope=denunciados]").hidden = !yo?.admin;
  if (yo) pintarAvatar($("#account-photo"), yo);
  if (lista.estado !== "cargando") pintarElegido();
}

let modo = "entrar", trasEntrar = null, fotoNueva = "";
const cuenta = $("#auth-form");

function cambiarModo(nuevo) {
  modo = nuevo;
  const registro = modo === "registro";
  $$("[data-mode]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === modo));
  cuenta.querySelectorAll("[data-only]").forEach((el) => { el.hidden = !registro; });
  $("#auth-title").textContent = cuenta.querySelector("[type=submit]").textContent =
    registro ? L("Crear cuenta", "Create account") : L("Entrar", "Sign in");
  $("#photo-label").textContent = fotoNueva ? L("Cambiar foto", "Change photo") : L("Añadir foto (opcional)", "Add photo (optional)");
  cuenta.clave.autocomplete = registro ? "new-password" : "current-password";
}
$$("[data-mode]").forEach((b) => b.addEventListener("click", () => { mostrarError(cuenta); cambiarModo(b.dataset.mode); }));

function pedirCuenta(despues = null) {
  trasEntrar = despues;
  mostrarError(cuenta);
  cambiarModo("entrar");
  $("#auth").showModal();
  cuenta.correo.focus();
}
$("#sign-in").addEventListener("click", () => pedirCuenta());

// La foto se recorta y se reduce aquí; así tampoco viajan sus datos de ubicación.
async function recortar(archivo) {
  const imagen = await createImageBitmap(archivo);
  const lado = Math.min(imagen.width, imagen.height), lienzo = document.createElement("canvas");
  lienzo.width = lienzo.height = 256;
  const pincel = lienzo.getContext("2d");
  pincel.fillStyle = "#ffffff";
  pincel.fillRect(0, 0, 256, 256);
  pincel.drawImage(imagen, (imagen.width - lado) / 2, (imagen.height - lado) / 2, lado, lado, 0, 0, 256, 256);
  return lienzo;
}
$("#photo").addEventListener("change", async (event) => {
  const [archivo] = event.target.files;
  if (!archivo) return;
  try {
    const url = (await recortar(archivo)).toDataURL("image/jpeg", 0.88);
    fotoNueva = url.split(",")[1];
    $("#photo-preview").src = url;
    $("#photo-preview").hidden = false;
    mostrarError(cuenta);
  } catch { mostrarError(cuenta, "foto"); }
  event.target.value = "";
  cambiarModo(modo);
});

cuenta.addEventListener("submit", async (event) => {
  event.preventDefault();
  const boton = cuenta.querySelector("[type=submit]");
  const correo = cuenta.correo.value.trim(), usuario = cuenta.usuario.value.trim(), clave = cuenta.clave.value;
  const fallo = (codigo, campo) => {
    mostrarError(cuenta, codigo);
    for (const el of [cuenta.correo, cuenta.usuario, cuenta.clave]) el.setAttribute("aria-invalid", el === campo);
    campo?.focus();
  };
  fallo();
  if (!cuenta.correo.checkValidity()) return fallo("correo", cuenta.correo);
  if (modo === "registro") {
    if (usuario.length < 3) return fallo("usuario", cuenta.usuario);
    if (clave.length < 8) return fallo("clave", cuenta.clave);
  }
  boton.disabled = true;
  try {
    yo = await pedir("POST", modo, modo === "registro" ? { correo, usuario, clave, foto: fotoNueva } : { correo, clave });
    cuenta.reset();
    fotoNueva = "";
    $("#photo-preview").hidden = true;
    $("#auth").close();
    pintarCuenta();
    cargar();
    trasEntrar?.();
  } catch (error) {
    const campo = { correo: "correo", correo_en_uso: "correo", usuario: "usuario", usuario_en_uso: "usuario", clave: "clave", credenciales: "clave" }[error.message];
    fallo(error.message, campo && cuenta[campo]);
  } finally { boton.disabled = false; }
});

const perfil = $("#profile-form");
function pintarPerfil() {
  if (!yo) return;
  $("#profile-name").textContent = yo.usuario;
  $("#profile-email").textContent = yo.correo;
  $("#profile-photo-label").textContent = yo.foto ? L("Cambiar foto", "Change photo") : L("Añadir foto", "Add photo");
  pintarAvatar($("#profile-photo"), yo);
}
$("#new-photo").addEventListener("change", async (event) => {
  const [archivo] = event.target.files;
  event.target.value = "";
  if (!archivo) return;
  mostrarError(perfil);
  try {
    const lienzo = await recortar(archivo).catch(() => { throw new Error("foto"); });
    await pedir("PUT", "foto", await new Promise((r) => lienzo.toBlob(r, "image/jpeg", 0.88)));
    yo.foto = true;
    versionFoto = Date.now();
    pintarPerfil();
    pintarCuenta();
    cargar();
  } catch (error) { mostrarError(perfil, error.message); }
});
$("#account").addEventListener("click", () => {
  pintarPerfil();
  perfil.reset();
  perfil.querySelector("details").open = false;
  mostrarError(perfil);
  $("#profile").showModal();
});
function cerrarSesion() {
  yo = null;
  $("#profile").close();
  pintarCuenta();
  elegirFiltro("");
}
$("#sign-out").addEventListener("click", async () => {
  try { await pedir("POST", "salir"); cerrarSesion(); } catch (error) { mostrarError(perfil, error.message); }
});
perfil.addEventListener("submit", async (event) => {
  event.preventDefault();
  try { await pedir("DELETE", "cuenta", { clave: perfil.clave.value }); cerrarSesion(); } catch (error) { mostrarError(perfil, error.message); }
});

// --- Subir ---
const subida = $("#upload-form");
let archivo = null, envio = null, nombrePuesto = "";

function pintarArchivo() {
  $("#file-label").textContent = archivo ? archivo.name : L("Elige o arrastra un video", "Choose or drop a video");
  $("#file-hint").textContent = archivo ? tamano(archivo.size) : L(`MP4 o MKV, hasta ${tamano(maximo)}`, `MP4 or MKV, up to ${tamano(maximo)}`);
}
async function elegirArchivo(nuevo) {
  if (!nuevo || envio) return;
  archivo = null;
  let fallo = "";
  const inicio = new Uint8Array(await nuevo.slice(0, 64).arrayBuffer());
  const letras = String.fromCharCode(...inicio);
  if (!/\.(mp4|mkv)$/i.test(nuevo.name) || !(letras.startsWith("\x1a\x45\xdf\xa3") && letras.includes("matroska") || letras.slice(4, 8) === "ftyp" && letras.slice(8, 12) !== "qt  ")) fallo = "formato";
  else if (nuevo.size > maximo) fallo = "archivo_grande";
  else archivo = nuevo;
  mostrarError(subida, fallo);
  if (archivo && (!subida.nombre.value || subida.nombre.value === nombrePuesto)) {
    subida.nombre.value = nombrePuesto = archivo.name.replace(/\.\w+$/, "").replace(/[_]+/g, " ").slice(0, 80);
  }
  pintarArchivo();
}
$("#video-file").addEventListener("change", (event) => { elegirArchivo(event.target.files[0]); event.target.value = ""; });
const zona = $("#drop");
for (const tipo of ["dragenter", "dragover"]) zona.addEventListener(tipo, (e) => { e.preventDefault(); zona.classList.add("over"); });
for (const tipo of ["dragleave", "drop"]) zona.addEventListener(tipo, () => zona.classList.remove("over"));
zona.addEventListener("drop", (e) => { e.preventDefault(); elegirArchivo(e.dataTransfer.files[0]); });

function abrirSubida() {
  subida.reset();
  archivo = null;
  mostrarError(subida);
  pintarArchivo();
  $("#upload").showModal();
}
$$("[data-upload]").forEach((b) => b.addEventListener("click", () => (yo ? abrirSubida() : pedirCuenta(abrirSubida))));
$("#upload").addEventListener("close", cancelarEnvio);

/** Un fotograma del video, o null si el navegador no puede reproducirlo (pasa con muchos MKV). */
async function miniatura(origen) {
  const video = document.createElement("video"), url = URL.createObjectURL(origen);
  const evento = (nombre) => new Promise((bien, mal) => {
    video.addEventListener(nombre, bien, { once: true });
    video.addEventListener("error", mal, { once: true });
    setTimeout(mal, 8000);
  });
  try {
    video.muted = true;
    video.preload = "auto";
    video.playsInline = true;
    const listo = evento("loadeddata");
    video.src = url;
    await listo;
    if (!video.videoWidth) return null;
    const buscado = evento("seeked");
    video.currentTime = Math.min(1, (Number.isFinite(video.duration) ? video.duration : 0) / 2);
    await buscado;
    const lienzo = document.createElement("canvas");
    lienzo.width = 640;
    lienzo.height = 400;
    const escala = Math.max(640 / video.videoWidth, 400 / video.videoHeight);
    const w = video.videoWidth * escala, h = video.videoHeight * escala;
    lienzo.getContext("2d").drawImage(video, (640 - w) / 2, (400 - h) / 2, w, h);
    return await new Promise((r) => lienzo.toBlob(r, "image/jpeg", 0.82));
  } catch { return null; } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
const REPETIBLES = ["red", "servidor", "parte"];

// fetch no informa del progreso de una subida; XMLHttpRequest sí.
function enviarParte(id, desde, trozo, alAvanzar) {
  return new Promise((bien, mal) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", `api/subidas/${id}?desde=${desde}`);
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => alAvanzar(desde + e.loaded);
    xhr.onload = () => (xhr.status === 200 ? bien(xhr.response.recibido) : mal(new Error(xhr.response?.error ?? "servidor")));
    xhr.onerror = () => mal(new Error("red"));
    xhr.onabort = () => mal(new Error("cancelado"));
    envio.xhr = xhr;
    xhr.send(trozo);
  });
}
/** Sube el archivo por partes. Si una falla, espera y sigue desde donde se quedó. */
async function enviarVideo(nombre) {
  const este = envio;
  const { id, parte } = await pedir("POST", "subidas", { nombre, bytes: archivo.size });
  este.id = id;
  let recibido = 0, fallos = 0;
  const avanzar = (bytes) => {
    const parcial = Math.min(bytes / archivo.size, 1);
    $("#progress").value = parcial;
    const porcentaje = Math.floor(parcial * 100);
    subida.querySelector("[type=submit]").textContent = L(`Subiendo ${porcentaje} %`, `Uploading ${porcentaje}%`);
  };
  while (recibido < archivo.size) {
    if (este.cancelada) throw new Error("cancelado");
    try {
      recibido = await enviarParte(id, recibido, archivo.slice(recibido, recibido + parte), avanzar);
      fallos = 0;
    } catch (error) {
      if (!REPETIBLES.includes(error.message) || ++fallos > 5) throw error;
      await pausa(1000 * 2 ** (fallos - 1));
      recibido = await pedir("GET", `subidas/${id}`).then((r) => r.recibido, (e) => {
        if (REPETIBLES.includes(e.message)) return recibido;
        throw e;
      });
    }
  }
  if (este.cancelada) throw new Error("cancelado");
  await pedir("POST", `subidas/${id}/fin`);
  este.id = null;
  return { id };
}
function cancelarEnvio() {
  if (!envio || envio.cancelada) return;
  envio.cancelada = true;
  envio.xhr?.abort();
  if (envio.id) pedir("DELETE", `subidas/${envio.id}`).catch(() => {});
}
subida.addEventListener("submit", async (event) => {
  event.preventDefault();
  const nombre = subida.nombre.value.trim(), boton = subida.querySelector("[type=submit]");
  if (boton.disabled) return;
  const fallo = !archivo ? "archivo" : !nombre ? "nombre" : !subida.derechos.checked ? "derechos" : "";
  mostrarError(subida, fallo);
  if (fallo) return;
  boton.disabled = true;
  envio = {};
  $("#progress").value = 0;
  $("#progress").hidden = false;
  try {
    const imagen = await miniatura(archivo);
    if (!$("#upload").open) return;
    const { id } = await enviarVideo(nombre);
    // Sin miniatura el wallpaper se publica igual.
    if (imagen) await pedir("PUT", `videos/${id}/miniatura`, imagen).catch(() => {});
    envio = null;
    $("#upload").close();
    $("#search").value = "";
    actual = null;   // La lista se abre con el que se acaba de publicar.
    elegirFiltro("");
  } catch (error) {
    if (error.message === "sin_sesion") { yo = null; pintarCuenta(); }
    if (error.message !== "cancelado") mostrarError(subida, error.message);
  } finally {
    envio = null;
    boton.textContent = L("Publicar", "Publish");
    boton.disabled = false;
    $("#progress").hidden = true;
  }
});

// --- Escenario: el wallpaper elegido llena la página, como en la app ---
const video = $("#stage-video"), cartel = $("#stage-poster");
const MOTIVOS = { derechos: ["derechos", "copyright"], sexual: ["contenido sexual", "sexual content"], violencia: ["violencia u odio", "violence or hate"], otro: ["otro", "other"] };
let ilegible = false;   // El navegador no puede reproducir el elegido.

function sincronizar() {
  const texto = Escenas.paused ? L("Reanudar el fondo", "Resume wallpaper") : L("Pausar el fondo", "Pause wallpaper");
  const boton = $("#pause");
  boton.toggleAttribute("data-paused", Escenas.paused);
  boton.setAttribute("aria-label", texto);
  boton.title = texto;
  if (video.hidden) return;
  if (Escenas.paused || document.hidden) video.pause();
  else video.play().catch(() => {});
}
$("#pause").addEventListener("click", () => { Escenas.paused = !Escenas.paused; sincronizar(); });
document.addEventListener("visibilitychange", sincronizar);

function ponerVideo() {
  ilegible = false;
  cartel.hidden = !actual?.miniatura;
  if (actual?.miniatura) cartel.src = `archivos/miniaturas/${actual.id}`;
  video.hidden = !actual;
  // La vista previa pesa menos y la entiende cualquier navegador; la descarga siempre es el original.
  if (actual?.falta) { video.hidden = true; video.removeAttribute("src"); video.load(); }
  else if (actual) video.src = `archivos/${actual.previa ? "previas" : "videos"}/${actual.id}`;
  else { video.removeAttribute("src"); video.load(); }
  sincronizar();
}
function elegir(nuevo) {
  const cambia = nuevo?.id !== actual?.id || !nuevo;
  actual = nuevo;
  if (cambia) {
    mostrarError($("#now"));
    $("#now-report").disabled = false;
    $("#now-report").textContent = L("Denunciar", "Report");
    ponerVideo();
  }
  $$(".card").forEach((c, i) => c.setAttribute("aria-pressed", lista.videos[i]?.id === nuevo?.id));
  pintarElegido();
}
video.addEventListener("error", () => {
  if (!video.hasAttribute("src")) return;
  video.hidden = true;
  ilegible = true;
  pintarElegido();
  vigilarPrevias();
});

function pintarElegido() {
  $("#now").hidden = false;
  $("#now-actions").hidden = $(".author").hidden = !actual;
  $("#now-first").hidden = Boolean(actual) || lista.estado === "error";
  if (!actual) {
    const fallo = lista.estado === "error";
    $("#now-title").textContent = fallo ? L("La biblioteca no responde", "The library isn't responding") : L("Sube el primer wallpaper", "Upload the first wallpaper");
    $("#now-note").textContent = fallo ? L("Recarga la página en unos minutos.", "Reload the page in a few minutes.")
      : L("Aún no hay ninguno. Comparte un video MP4 o MKV y cualquiera podrá descargarlo.", "There are none yet. Share an MP4 or MKV video and anyone can download it.");
    return;
  }
  const mio = yo?.id === actual.autor_id, denuncias = yo?.admin && actual.denuncias;
  $("#now-title").textContent = actual.nombre;
  $("#now-meta").textContent = `${actual.autor}, ${actual.formato.toUpperCase()}, ${tamano(actual.bytes)}`;
  pintarAvatar($("#now-photo"), { id: actual.autor_id, usuario: actual.autor, foto: actual.autor_foto });
  $("#now-note").textContent = [
    actual.falta && L("El archivo ya no está en el servidor y solo tú ves este wallpaper. Súbelo otra vez con el mismo nombre para recuperarlo.", "The file is no longer on the server, and only you can see this wallpaper. Upload it again with the same name to restore it."),
    ilegible && actual.preparando && L("Preparando la vista previa. Aparecerá aquí en unos minutos.", "Preparing the preview. It will appear here in a few minutes."),
    ilegible && !actual.preparando && L("Tu navegador no puede reproducir este archivo. Descárgalo para usarlo en StardestLive.", "Your browser can't play this file. Download it to use it in StardestLive."),
    denuncias && `${L("Denuncias", "Reports")}: ${denuncias} (${actual.motivos.map((m) => L(...MOTIVOS[m])).join(", ")})`,
  ].filter(Boolean).join(" ");
  $("#now-download").hidden = actual.falta;
  $("#now-download").href = `archivos/videos/${actual.id}?descargar`;
  $("#now-delete").hidden = !(mio || yo?.admin);
  $("#now-report").hidden = mio;
  $("#now-dismiss").hidden = !denuncias;
}

$("#now-delete").addEventListener("click", () => { mostrarError($("#confirm")); $("#confirm").showModal(); });
$("#confirm-delete").addEventListener("click", async () => {
  try {
    await pedir("DELETE", `videos/${actual.id}`);
    $("#confirm").close();
    actual = null;
    $("#search").value = "";
    elegirFiltro("");
  } catch (error) { mostrarError($("#confirm"), error.message); }
});
$("#now-dismiss").addEventListener("click", async () => {
  try {
    await pedir("DELETE", `videos/${actual.id}/denuncia`);
    actual = { ...actual, denuncias: 0, motivos: [] };
    cargar();
  } catch (error) { mostrarError($("#now"), error.message); }
});

const denuncia = $("#report-form");
function abrirDenuncia() { denuncia.reset(); mostrarError(denuncia); $("#report").showModal(); }
$("#now-report").addEventListener("click", () => (yo ? abrirDenuncia() : pedirCuenta(abrirDenuncia)));
denuncia.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await pedir("POST", `videos/${actual.id}/denuncia`, { motivo: denuncia.motivo.value });
    $("#report").close();
    $("#now-report").disabled = true;
    $("#now-report").textContent = L("Denuncia enviada", "Report sent");
  } catch (error) { mostrarError(denuncia, error.message); }
});

// --- Inicio ---
addEventListener("idioma", () => {
  $$(".error").forEach((el) => { el.textContent = ""; });
  cambiarModo(modo);
  pintarArchivo();
  pintarPerfil();
  pintarLista();
  if (lista.estado !== "cargando") pintarElegido();
  sincronizar();
});
cambiarModo("entrar");
sincronizar();
(async () => {
  try {
    ({ yo, maximo } = await pedir("GET", "sesion"));
  } catch {
    lista.estado = "error";
    return elegir(null);
  }
  pintarCuenta();
  pintarArchivo();
  cargar();
})();
