// Español en el HTML; el inglés va al lado, en data-en (texto) y data-en-<atributo>.
const Idioma = (() => {
  const guardado = () => { try { return localStorage.getItem("idioma"); } catch { return null; } };
  const guardar = (idioma) => { try { localStorage.setItem("idioma", idioma); } catch { /* navegación privada */ } };
  // La biblioteca tiene una dirección por idioma, y la dirección manda sobre lo guardado.
  const RUTAS = { es: "/biblioteca", en: "/library" };
  const deRuta = Object.keys(RUTAS).find((idioma) => RUTAS[idioma] === location.pathname);
  const pedido = [new URLSearchParams(location.search).get("lang"), deRuta, guardado(), navigator.language?.slice(0, 2)].find(Boolean);
  let actual = pedido === "es" ? "es" : "en";
  const ATRIBUTOS = ["aria-label", "title", "placeholder", "content", "href"];
  const originales = new Map();

  function aplicar(raiz = document) {
    document.documentElement.lang = actual;
    for (const el of raiz.querySelectorAll("[data-en]")) {
      if (!originales.has(el)) originales.set(el, el.textContent);
      el.textContent = actual === "en" ? el.dataset.en : originales.get(el);
    }
    for (const nombre of ATRIBUTOS) for (const el of raiz.querySelectorAll(`[data-en-${nombre}]`)) {
      const clave = `data-es-${nombre}`;
      if (!el.hasAttribute(clave)) el.setAttribute(clave, el.getAttribute(nombre));
      el.setAttribute(nombre, el.getAttribute(`data-${actual}-${nombre}`));
    }
  }

  function ajustarRuta() {
    guardar(actual);
    const url = new URL(location.href);
    url.searchParams.delete("lang");
    if (deRuta) url.pathname = RUTAS[actual];
    if (url.href !== location.href) history.replaceState(null, "", url);
  }

  function cambiar(nuevo) {
    actual = nuevo;
    ajustarRuta();
    aplicar();
    dispatchEvent(new Event("idioma"));
  }

  if (deRuta || location.search.includes("lang=")) ajustarRuta();
  aplicar();
  const boton = document.querySelector("#language");
  boton.addEventListener("click", () => cambiar(actual === "es" ? "en" : "es"));
  return { get actual() { return actual; } };
})();
/** Texto en el idioma actual. */
const L = (es, en) => (Idioma.actual === "en" ? en : es);
