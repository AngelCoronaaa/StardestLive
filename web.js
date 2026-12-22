const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

// --- Escenas ---
const hero = new Escenas.Scene($("#hero-scene"), "olas");
const scenes = new Map($$("canvas[data-play]").map((c) => [c.id, new Escenas.Scene(c, c.dataset.play)]));

// --- Pausa general ---
const video = $("#hero-video");
const pauseButton = $("#pause");
let heroVisible = true;

function syncPlayback() {
  const label = Escenas.paused ? "Reanudar los fondos" : "Pausar los fondos";
  pauseButton.toggleAttribute("data-paused", Escenas.paused);
  pauseButton.setAttribute("aria-label", label);
  pauseButton.title = label;
  if (video.hidden) return;
  if (Escenas.paused || !heroVisible) video.pause();
  else video.play().catch(() => {});
}
pauseButton.addEventListener("click", () => {
  Escenas.paused = !Escenas.paused;
  syncPlayback();
});
syncPlayback();

// --- Estantería de la portada ---
const cells = $$(".cell");
const ownCell = $("#own-video");
const ownName = ownCell.querySelector(".cell-name");
const note = $("#shelf-note");
const defaultNote = note.textContent;
let videoURL;

function select(cell) {
  cells.forEach((c) => c.setAttribute("aria-pressed", c === cell));
  $(".stage").toggleAttribute("data-bright", ["dunas", "nevada", undefined].includes(cell.dataset.scene));
}

function closeVideo() {
  video.hidden = true;
  video.removeAttribute("src");
  video.load();
  if (videoURL) URL.revokeObjectURL(videoURL);
  videoURL = null;
  ownName.textContent = "Elegir video…";
  hero.setPlaying(true);
}

function showScene(cell) {
  closeVideo();
  hero.show(cell.dataset.scene);
  select(cell);
  note.textContent = defaultNote;
}

let attempt = 0;
async function openVideo(file) {
  if (!file) return;
  const current = ++attempt;
  const url = URL.createObjectURL(file);
  const probe = document.createElement("video");
  probe.muted = true;
  const ok = await new Promise((resolve) => {
    probe.onloadeddata = () => resolve(probe.videoWidth > 0);
    probe.onerror = () => resolve(false);
    probe.preload = "auto";
    probe.src = url;
  });
  probe.removeAttribute("src");
  if (!ok || current !== attempt) {
    URL.revokeObjectURL(url);
    if (current === attempt) note.textContent = "Tu navegador no puede reproducir este archivo. Prueba con un MP4.";
    return;
  }
  closeVideo();
  videoURL = url;
  video.src = url;
  video.hidden = false;
  hero.setPlaying(false);
  ownName.textContent = file.name;
  select(ownCell);
  note.textContent = "El video se queda en tu navegador. No se sube a ningún sitio.";
  syncPlayback();
}

const picker = $("#file");
cells.forEach((cell) => cell.addEventListener("click", () => {
  if (cell === ownCell) return picker.click();
  attempt++;
  showScene(cell);
}));
picker.addEventListener("change", () => {
  openVideo(picker.files[0]);
  picker.value = "";
});

// Igual que en la app, también se puede arrastrar el archivo.
const hasFiles = (event) => event.dataTransfer?.types.includes("Files");
addEventListener("dragover", (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  document.body.classList.add("dropping");
});
addEventListener("dragleave", (event) => { if (!event.relatedTarget) document.body.classList.remove("dropping"); });
addEventListener("drop", (event) => {
  if (!hasFiles(event)) return;
  event.preventDefault();
  document.body.classList.remove("dropping");
  scrollTo({ top: 0 });
  openVideo(event.dataTransfer.files[0]);
});

// --- Barra: cambia de aspecto fuera de la portada y ofrece la descarga cuando no hay otra a la vista ---
const toolbar = $(".toolbar");
new IntersectionObserver(([entry]) => {
  heroVisible = entry.isIntersecting;
  toolbar.dataset.over = heroVisible ? "media" : "page";
  syncPlayback();
}, { rootMargin: "-68px 0px 0px 0px" }).observe($(".hero"));

const inView = new Set();
const downloads = new IntersectionObserver((entries) => {
  for (const entry of entries) inView[entry.isIntersecting ? "add" : "delete"](entry.target);
  $("#toolbar-download").hidden = inView.size > 0;
});
["#hero-download", "#install-download"].forEach((id) => downloads.observe($(id)));

// --- Encuadre: las mismas reglas que Placement.swift ---
const frame = $("#frame"), movable = $("#movable"), zoom = $("#zoom");
const place = { x: 0, y: 0, zoom: 1 };
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);
// Espacio libre a cada lado, en fracciones de la pantalla.
const room = () => ({ x: (movable.offsetWidth * place.zoom / frame.clientWidth - 1) / 2, y: (place.zoom - 1) / 2 });

function drawPlace() {
  const free = room();
  const dx = place.x * free.x * frame.clientWidth, dy = -place.y * free.y * frame.clientHeight;
  movable.style.transform = `translate(${dx}px, ${dy}px) scale(${place.zoom})`;
  zoom.value = place.zoom;
  const percent = `${Math.round(place.zoom * 100)} %`;
  $("#zoom-value").textContent = percent;
  zoom.setAttribute("aria-valuetext", percent);
  $("#reset").disabled = !place.x && !place.y && place.zoom === 1;
}

function move(dx, dy, makingRoom) {
  let free = room();
  if (makingRoom && ((dx && free.x < 0.01) || (dy && free.y < 0.01))) {
    place.zoom = Math.min(place.zoom + 0.15, 3);
    free = room();
  }
  if (free.x > 0.001) place.x = clamp(place.x + dx / free.x, -1, 1);
  if (free.y > 0.001) place.y = clamp(place.y + dy / free.y, -1, 1);
  drawPlace();
}

const STEP = 0.03;
$$("[data-move]").forEach((button) => button.addEventListener("click", () => {
  const [x, y] = button.dataset.move.split(",").map(Number);
  move(x * STEP, y * STEP, true);
}));
const KEYS = { ArrowUp: [0, 1], ArrowDown: [0, -1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] };
frame.addEventListener("keydown", (event) => {
  const direction = KEYS[event.key];
  if (!direction || event.metaKey || event.altKey || event.ctrlKey) return;
  event.preventDefault();
  move(direction[0] * STEP, direction[1] * STEP, true);
});
frame.addEventListener("pointerdown", (event) => {
  if (event.button) return;
  frame.setPointerCapture(event.pointerId);
  let { clientX: x, clientY: y } = event;
  const drag = (e) => {
    move((e.clientX - x) / frame.clientWidth, -(e.clientY - y) / frame.clientHeight, false);
    ({ clientX: x, clientY: y } = e);
  };
  const end = () => {
    frame.removeEventListener("pointermove", drag);
    frame.removeEventListener("pointerup", end);
    frame.removeEventListener("pointercancel", end);
  };
  frame.addEventListener("pointermove", drag);
  frame.addEventListener("pointerup", end);
  frame.addEventListener("pointercancel", end);
});
zoom.addEventListener("input", () => { place.zoom = Number(zoom.value); drawPlace(); });
$("#reset").addEventListener("click", () => { Object.assign(place, { x: 0, y: 0, zoom: 1 }); drawPlace(); });
new ResizeObserver(drawPlace).observe(frame);

// --- Pantallas ---
$$("[data-display]").forEach((menu) => {
  const update = () => scenes.get(menu.dataset.display).show(menu.value);
  menu.addEventListener("change", update);
  update();   // El navegador puede recordar otra opción al recargar.
});

// --- Pantalla de bloqueo ---
const lock = scenes.get("lock-scene");
lock.setPlaying(false);
$$("[data-lock]").forEach((button) => button.addEventListener("click", () => {
  const mode = button.dataset.lock;
  $$("[data-lock]").forEach((b) => b.setAttribute("aria-pressed", b === button));
  $$("[data-lock-note]").forEach((p) => { p.hidden = p.dataset.lockNote !== mode; });
  lock.setPlaying(mode === "animated");
}));
function tellTime() {
  const now = new Date();
  $("#date").textContent = now.toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" });
  $("#time").textContent = now.toLocaleTimeString("es", { hour: "numeric", minute: "2-digit" });
}
tellTime();
setInterval(tellTime, 10_000);
