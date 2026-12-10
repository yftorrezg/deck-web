import { DECKS, TIPOS, agenteDe, describir, iconoValido, nombreValido, paginaValida, validar, vista } from "./modelo.js";

const $ = (s) => document.querySelector(s);
const clonar = (x) => structuredClone(x);

let modelo = null;      // borrador que se está editando
let guardado = "";      // JSON del último guardado (para saber si hay cambios)
let version = 0;
let aplicado = null;
let iconos = [];        // [{nombre, etag}]
const ver = { deck: "Stream Deck XL", pagina: 0, sel: null, modo: "editar", moviendo: false };

// ───────────────────────── utilidades ─────────────────────────
// Crea elementos sin innerHTML: lo que escribas nunca se interpreta como HTML.
function el(etiqueta, props = {}, ...hijos) {
  const n = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k in n) n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...hijos.filter((h) => h !== null && h !== undefined && h !== false));
  return n;
}

let avisoT;
function avisar(texto) {
  const a = $("#aviso");
  a.textContent = texto;
  a.classList.add("visible");
  clearTimeout(avisoT);
  avisoT = setTimeout(() => a.classList.remove("visible"), 3500);
}

async function api(ruta, opciones = {}) {
  const r = await fetch(`/api/${ruta}`, { credentials: "same-origin", ...opciones });
  if (r.status === 401 && ruta !== "login") { mostrarEntrada(); throw new Error("sin sesión"); }
  const datos = r.headers.get("content-type")?.includes("json") ? await r.json() : null;
  if (!r.ok) {
    const e = new Error(datos?.errores?.join(" · ") || datos?.error || (r.status === 429 ? "demasiados intentos, espera un minuto" : `error ${r.status}`));
    e.status = r.status;
    throw e;
  }
  return datos;
}

const paginas = () => modelo.decks[ver.deck];
const pagina = () => paginas()[ver.pagina] ?? paginas()[0];
const celdaSel = () => (ver.sel ? pagina().filas[ver.sel[0]][ver.sel[1]] : "");
const hayCambios = () => JSON.stringify(modelo) !== guardado;
const agentes = () => modelo.decks["Stream Deck XL"].filter((p) => p.nombre.startsWith("IA-")).map((p) => agenteDe(p.nombre));
const urlIcono = (nombre) => `/api/icons/${nombre}?v=${encodeURIComponent(iconos.find((i) => i.nombre === nombre)?.etag ?? "")}`;
const usos = (nombre) => Object.values(modelo.decks).flat().flatMap((p) => p.filas.flat()).filter((c) => c === nombre).length;

// ───────────────────────── sesión y datos ─────────────────────────
function mostrarEntrada() {
  $("#app").hidden = true;
  $("#entrar").hidden = false;
  $("#clave").focus();
}

async function cargar() {
  const [d, ic] = await Promise.all([api("doc"), api("icons")]);
  $("#entrar").hidden = true;
  if (!d.doc) {
    $("#app").hidden = true;
    avisar("Aún no hay datos. En la PC ejecuta: deck-sync --subir");
    return;
  }
  modelo = d.doc;
  version = d.version;
  aplicado = d.aplicado;
  iconos = ic;
  guardado = JSON.stringify(modelo);
  $("#app").hidden = false;
  pintar();
}

async function guardar() {
  const errores = validar(modelo);
  if (errores.length) return avisar(errores.slice(0, 3).join(" · "));
  $("#guardar").disabled = true;
  try {
    const r = await api("doc", { method: "PUT", headers: { "content-type": "application/json" },
      body: JSON.stringify({ base: version, doc: modelo, desde: /Android|iPhone|iPad/.test(navigator.userAgent) ? "celular" : "web" }) });
    version = r.version;
    guardado = JSON.stringify(modelo);
    avisar("Guardado. Para que llegue a los decks: deck-sync en la PC.");
  } catch (e) {
    avisar(e.status === 409 ? "Otro equipo guardó antes. Descarta tus cambios para ver lo nuevo." : e.message);
  }
  pintar();
}

// ───────────────────────── dibujo ─────────────────────────
function pintar() {
  if (ver.pagina >= paginas().length) ver.pagina = 0;
  $("#decks").replaceChildren(...Object.entries(DECKS).map(([nombre, d]) => el("button", {
    textContent: d.corto, "aria-current": nombre === ver.deck ? "page" : null,
    onclick: () => { Object.assign(ver, { deck: nombre, pagina: 0, sel: null, moviendo: false }); pintar(); },
  })));
  $("#paginas").replaceChildren(...[
    ...paginas().map((p, i) => el("button", {
      textContent: p.nombre, "aria-current": i === ver.pagina ? "page" : null,
      onclick: () => { ver.pagina = i; ver.moviendo = false; pintar(); },
    })),
    ver.modo === "editar" && el("button", { textContent: "+ Página", onclick: () => dialogoPagina(null) }),
    ver.modo === "editar" && el("button", { textContent: "Ajustes de página", onclick: () => dialogoPagina(pagina()) }),
  ].filter(Boolean));
  pintarRejilla();
  pintarEditor();
  pintarEstado();
}

function pintarRejilla() {
  const { cols, soloPantalla } = DECKS[ver.deck];
  const rejilla = $("#rejilla");
  rejilla.style.setProperty("--cols", cols);
  rejilla.replaceChildren(...pagina().filas.flatMap((fila, r) => fila.map((celda, c) => {
    const v = vista(modelo, ver.deck, pagina().nombre, celda);
    const elegida = ver.modo === "editar" && ver.sel?.[0] === r && ver.sel?.[1] === c;
    const b = el("button", {
      className: ["tecla", v.tipo === "libre" && "libre", v.tipo === "sinvalor" && "sinvalor", v.icono && "con-icono",
        c === soloPantalla && "pantalla", elegida && "elegida", ver.moviendo && !elegida && "destino"].filter(Boolean).join(" "),
      "aria-label": `Fila ${r + 1}, columna ${c + 1}: ${celda || "libre"}`,
      draggable: ver.modo === "editar" && Boolean(celda),
      onclick: () => pulsar(r, c),
      ondragstart: (e) => e.dataTransfer.setData("text/plain", `${r},${c}`),
      ondragover: (e) => e.preventDefault(),
      ondrop: (e) => {
        e.preventDefault();
        const origen = e.dataTransfer.getData("text/plain").split(",").map(Number);
        if (origen.length === 2 && ver.modo === "editar") intercambiar(origen, [r, c]);
      },
    });
    if (v.fondo) { b.style.background = v.fondo; b.style.color = v.color; }
    if (v.icono) b.append(el("img", { src: urlIcono(v.icono), alt: "", onerror: (e) => e.target.remove() }));
    if (v.texto) b.append(el("span", { textContent: v.texto }));
    return b;
  })));
  $("#pie").textContent = soloPantalla !== undefined
    ? "La columna 6 del Mirabox es solo pantalla: lo que pongas ahí no se puede pulsar."
    : ver.modo === "probar" ? "Modo probar: toca una tecla para ver qué hace; las de página te llevan a ella." : "";
}

function pulsar(r, c) {
  const celda = pagina().filas[r][c];
  if (ver.modo === "probar") {
    const i = paginas().findIndex((p) => p.nombre === celda);
    if (i >= 0) { ver.pagina = i; return pintar(); }
    return avisar(describir(modelo, ver.deck, pagina().nombre, celda));
  }
  if (ver.moviendo && ver.sel) return intercambiar(ver.sel, [r, c]);
  ver.sel = [r, c];
  pintar();
  if (matchMedia("(max-width: 900px)").matches) $("#editor").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function intercambiar([r1, c1], [r2, c2]) {
  const f = pagina().filas;
  [f[r1][c1], f[r2][c2]] = [f[r2][c2], f[r1][c1]];
  ver.sel = [r2, c2];
  ver.moviendo = false;
  pintar();
}

function pintarEstado() {
  const cambios = hayCambios();
  const pendiente = aplicado?.version !== version;
  const e = $("#estado");
  e.textContent = cambios ? "Cambios sin guardar"
    : pendiente ? `Versión ${version} guardada · falta aplicarla en la PC (deck-sync)`
    : `Versión ${version} · aplicada en la PC`;
  e.classList.toggle("pendiente", cambios || pendiente);
  $("#guardar").disabled = !cambios;
  $("#descartar").hidden = !cambios;
}

// ───────────────────────── editor de la tecla ─────────────────────────
const campo = (titulo, control, clase = "") => el("label", { className: `campo ${clase}` }, el("span", { textContent: titulo }), control);
const opcion = (value, texto, elegido) => el("option", { value, textContent: texto, selected: value === elegido });

function pintarEditor() {
  const caja = $("#editor");
  if (ver.modo === "probar" || !ver.sel) {
    caja.replaceChildren(el("h2", { textContent: ver.modo === "probar" ? "Modo probar" : "Elige una tecla" }),
      el("p", { className: "nota", textContent: ver.modo === "probar"
        ? "Nada se edita ni se ejecuta: solo se simula."
        : "Toca una tecla para cambiarla. En la laptop también puedes arrastrar una sobre otra para intercambiarlas." }));
    return;
  }
  const [r, c] = ver.sel;
  const celda = celdaSel();
  const accion = modelo.catalogo[celda];
  const saltos = paginas().map((p) => p.nombre);
  const porNombre = Object.keys(modelo.catalogo).sort((a, b) => a.localeCompare(b, "es"));
  const categorias = [...new Set(porNombre.map((n) => modelo.catalogo[n].cat ?? "otras"))].sort();

  const selector = el("select", { onchange: (e) => asignar(e.target.value) },
    opcion("", "— libre —", celda),
    el("optgroup", { label: "Ir a una página" }, ...saltos.map((n) => opcion(n, `→ ${n}`, celda))),
    ...categorias.map((cat) => el("optgroup", { label: cat },
      ...porNombre.filter((n) => (modelo.catalogo[n].cat ?? "otras") === cat).map((n) => {
        const a = modelo.catalogo[n];
        const v = a.tipo === "agente" ? a[agenteDe(pagina().nombre)] : null;
        return opcion(n, v ? `${n} (${v})` : n, celda);
      }))));

  caja.replaceChildren(...[
    el("h2", { textContent: `${pagina().nombre} · fila ${r + 1}, columna ${c + 1}` }),
    el("p", { className: "que-hace", textContent: describir(modelo, ver.deck, pagina().nombre, celda) }),
    campo("Acción en esta tecla", selector),
    el("div", { className: "fila" },
      el("button", { textContent: "Nueva acción", onclick: () => dialogoAccion(null) }),
      accion && el("button", { textContent: "Editar acción", onclick: () => dialogoAccion(celda) }),
      el("button", { textContent: ver.moviendo ? "Toca el destino…" : "Mover a…", "aria-pressed": String(ver.moviendo),
        disabled: !celda, onclick: () => { ver.moviendo = !ver.moviendo; pintar(); } }),
      celda && el("button", { className: "peligro", textContent: "Vaciar", onclick: () => asignar("") })),
    paginasHermanas().length > 0 && el("button", {
      textContent: "Copiar esta tecla a las otras páginas de agentes",
      onclick: () => {
        for (const p of paginasHermanas()) p.filas[r][c] = celdaSel();
        avisar(`Copiada a: ${paginasHermanas().map((p) => p.nombre).join(", ")}`);
        pintar();
      },
    }),
  ].filter(Boolean));
}

const paginasHermanas = () => (ver.deck === "Stream Deck XL" && pagina().nombre.startsWith("IA-")
  ? paginas().filter((p) => p.nombre.startsWith("IA-") && p !== pagina()) : []);

function asignar(nombre) {
  const [r, c] = ver.sel;
  pagina().filas[r][c] = nombre;
  pintar();
}

// ───────────────────────── diálogos ─────────────────────────
function abrirDialogo(titulo, ...contenido) {
  const d = $("#dialogo");
  d.replaceChildren(el("form", { method: "dialog", onsubmit: (e) => e.preventDefault() }, el("h2", { textContent: titulo }), ...contenido.filter(Boolean)));
  if (!d.open) d.showModal();
  return d;
}
const cerrar = () => $("#dialogo").close();

async function subirIcono(archivo) {
  const img = await createImageBitmap(archivo);
  const lienzo = el("canvas", { width: 144, height: 144 });
  const escala = Math.min(144 / img.width, 144 / img.height);
  const w = img.width * escala, h = img.height * escala;
  lienzo.getContext("2d").drawImage(img, (144 - w) / 2, (144 - h) / 2, w, h);
  const png = await new Promise((ok) => lienzo.toBlob(ok, "image/png"));
  let base = archivo.name.replace(/\.[^.]*$/, "").normalize("NFD").replace(/[^\w-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "icono";
  while (iconos.some((i) => i.nombre === `${base}.png`)) base += "-2";   // no pisar un ícono que ya existe
  const nombre = `${base}.png`;
  if (!iconoValido(nombre)) throw new Error("nombre de archivo no válido");
  await api(`icons/${nombre}`, { method: "PUT", headers: { "content-type": "image/png" }, body: png });
  iconos.push({ nombre, etag: String(Date.now()) });
  return nombre;
}

function dialogoAccion(original) {
  const enAgente = ver.deck === "Stream Deck XL" && agentes().includes(agenteDe(pagina().nombre));
  const a = original ? clonar(modelo.catalogo[original]) : { tipo: enAgente ? "agente" : "cmd", cat: enAgente ? "ia" : "apps" };
  let nombre = original ?? "";
  const dibujar = () => {
    const t = TIPOS[a.tipo];
    const campos = [];
    if (a.tipo === "agente") {
      campos.push(el("p", { className: "nota", textContent: "«/algo» se escribe y se envía · «captura» pega una captura · lo demás son teclas (ctrl+x n). Vacío = tecla libre en ese agente." }));
      for (const ag of agentes()) {
        campos.push(campo(ag, el("input", { value: a[ag] ?? "", placeholder: "/exit", autocapitalize: "off", spellcheck: false,
          oninput: (e) => { const v = e.target.value.trim(); if (v) a[ag] = v; else delete a[ag]; } }),
          ag === agenteDe(pagina().nombre) ? "actual" : ""));
      }
      campos.push(campo("Palabra corta bajo los atajos (en)", el("input", { value: a.en ?? "", oninput: (e) => poner("en", e.target.value) })));
    } else if (t.campo === "pasos") {
      campos.push(campo("Comandos (uno por línea)", el("textarea", { value: (a.pasos ?? []).join("\n"), spellcheck: false,
        oninput: (e) => { a.pasos = e.target.value.split("\n").map((s) => s.trim()).filter(Boolean); } })));
    } else if (t.campo) {
      campos.push(campo(t.nombre, el("textarea", { value: a[t.campo] ?? "", placeholder: t.ayuda, spellcheck: false, autocapitalize: "off",
        oninput: (e) => {
          const v = e.target.value; // el texto a pegar se guarda tal cual, con sus espacios finales
          a[t.campo] = a.tipo === "pegar" ? v : a.tipo === "atajo" ? v.trim().toLowerCase() : v.trim();
        } })));
      if (a.tipo === "atajo") campos.push(campo("Palabra corta bajo el atajo", el("input", { value: a.en ?? "", oninput: (e) => poner("en", e.target.value) })));
    }

    const selIcono = el("select", { onchange: (e) => { poner("icono", e.target.value); dibujar(); } },
      opcion("", "— sin ícono —", a.icono ?? ""), ...iconos.map((i) => i.nombre).sort().map((n) => opcion(n, n, a.icono)));

    abrirDialogo(original ? `Editar «${original}»` : "Nueva acción",
      original && usos(original) > 1 && el("p", { className: "nota", textContent: `Se usa en ${usos(original)} teclas: el cambio afecta a todas.` }),
      campo("Nombre", el("input", { value: nombre, required: true, maxLength: 40, oninput: (e) => { nombre = e.target.value.trim(); } })),
      campo("Tipo", el("select", { onchange: (e) => { a.tipo = e.target.value; dibujar(); } },
        ...Object.entries(TIPOS).map(([k, v]) => opcion(k, v.nombre, a.tipo)))),
      ...campos,
      a.tipo !== "agente" && campo("Texto en la tecla (vacío = el nombre)",
        el("textarea", { value: a.texto ?? "", oninput: (e) => poner("texto", e.target.value) })),
      campo("Color", el("select", { onchange: (e) => poner("cat", e.target.value) },
        ...Object.keys(modelo.colores).filter((k) => !k.startsWith("nav")).map((k) => opcion(k, k, a.cat ?? "defecto")))),
      campo("Ícono", selIcono),
      a.icono && el("img", { src: urlIcono(a.icono), alt: "", width: 56, height: 56 }),
      campo("Subir imagen", el("input", { type: "file", accept: "image/*", onchange: async (e) => {
        if (!e.target.files[0]) return;
        try { a.icono = await subirIcono(e.target.files[0]); dibujar(); } catch (err) { avisar(err.message); }
      } })),
      el("div", { className: "fila" },
        el("button", { type: "button", className: "principal", textContent: original ? "Aplicar" : "Crear y poner en la tecla", onclick: aceptar }),
        original && el("button", { type: "button", textContent: "Guardar como copia", onclick: () => { const copia = nombre === original ? `${original} 2` : nombre; nombre = copia; original = null; aceptar(); } }),
        el("button", { type: "button", textContent: "Cancelar", onclick: cerrar }),
        original && el("button", { type: "button", className: "peligro", textContent: "Borrar acción", onclick: () => borrarAccion(original) })),
    );
  };
  const poner = (k, v) => { if (v) a[k] = v; else delete a[k]; };

  function aceptar() {
    if (!nombreValido(nombre)) return avisar("Pon un nombre sin emojis (máximo 40 letras).");
    const chocaPagina = Object.values(modelo.decks).flat().some((p) => p.nombre === nombre);
    if (chocaPagina || (nombre !== original && modelo.catalogo[nombre])) return avisar("Ese nombre ya está usado.");
    // solo los campos que corresponden al tipo elegido
    const permitidos = new Set(["tipo", "texto", "icono", "cat", "tip", "en", TIPOS[a.tipo].campo, ...(a.tipo === "agente" ? agentes() : [])]);
    const limpia = Object.fromEntries(Object.entries(a).filter(([k]) => permitidos.has(k)));
    if (a.tipo === "agente") delete limpia.texto;
    const prueba = { ...modelo, decks: {}, catalogo: { [nombre]: limpia } };
    const errores = validar(prueba);
    if (errores.length) return avisar(errores.join(" · "));
    if (original && original !== nombre) { delete modelo.catalogo[original]; renombrarCeldas(Object.values(modelo.decks).flat(), original, nombre); }
    modelo.catalogo[nombre] = limpia;
    if (!original) pagina().filas[ver.sel[0]][ver.sel[1]] = nombre;
    cerrar();
    pintar();
  }
  dibujar();
}

function renombrarCeldas(lista, antes, despues) {
  for (const p of lista) p.filas = p.filas.map((f) => f.map((c) => (c === antes ? despues : c)));
}

function borrarAccion(nombre) {
  if (!confirm(`¿Borrar «${nombre}»? Quedarán libres ${usos(nombre)} teclas.`)) return;
  delete modelo.catalogo[nombre];
  renombrarCeldas(Object.values(modelo.decks).flat(), nombre, "");
  cerrar();
  pintar();
}

function dialogoPagina(p) {
  const esPrimera = p && paginas().indexOf(p) === 0;
  const esXL = ver.deck === "Stream Deck XL";
  const nombre = el("input", { value: p?.nombre ?? "", maxLength: 30, disabled: esPrimera });
  const copiar = el("select", {}, opcion("", "en blanco (con la última fila de la actual)", ""),
    ...paginas().map((q) => opcion(q.nombre, `copia de ${q.nombre}`, "")));
  const procesos = el("input", { value: p?.activa?.procesos?.join(", ") ?? "", placeholder: "agy, btop…", autocapitalize: "off" });
  const clase = el("input", { value: p?.activa?.clase ?? "", placeholder: "org.kde.dolphin", autocapitalize: "off" });

  abrirDialogo(p ? `Página «${p.nombre}»` : "Nueva página",
    campo("Nombre", nombre),
    !p && campo("Empezar", copiar),
    esXL && !esPrimera && campo("Aparece sola con estos programas de la terminal", procesos),
    esXL && !esPrimera && campo("…o al enfocar una ventana de clase", clase),
    esXL && !esPrimera && el("p", { className: "nota", textContent: "Las páginas de agentes se llaman «IA-Nombre». Si no aparece sola, pon en otra página una tecla «→ " + (p?.nombre ?? "Nombre") + "»." }),
    el("div", { className: "fila" },
      el("button", { type: "button", className: "principal", textContent: p ? "Aplicar" : "Crear", onclick: () => {
        const n = nombre.value.trim();
        if (!esPrimera && !paginaValida(n)) return avisar("Nombre no válido (letras, números, espacios, . + -).");
        if (paginas().some((q) => q !== p && q.nombre === n) || modelo.catalogo[n]) return avisar("Ese nombre ya está usado.");
        let q = p;
        if (!q) {
          const base = paginas().find((x) => x.nombre === copiar.value);
          const { filas, cols } = DECKS[ver.deck];
          q = { nombre: n, filas: base ? clonar(base.filas)
            : Array.from({ length: filas }, (_, r) => (r === filas - 1 ? [...pagina().filas[r]] : Array(cols).fill(""))) };
          paginas().push(q);
          ver.pagina = paginas().length - 1;
        } else if (q.nombre !== n) {
          renombrarCeldas(paginas(), q.nombre, n);
          q.nombre = n;
        }
        if (esXL && !esPrimera) {
          const lista = procesos.value.split(",").map((s) => s.trim()).filter(Boolean);
          const activa = { ...(lista.length && { procesos: lista }), ...(clase.value.trim() && { clase: clase.value.trim() }) };
          if (Object.keys(activa).length) q.activa = activa; else delete q.activa;
        }
        ver.sel = null;
        cerrar();
        pintar();
      } }),
      el("button", { type: "button", textContent: "Cancelar", onclick: cerrar }),
      p && !esPrimera && el("button", { type: "button", className: "peligro", textContent: "Borrar página", onclick: () => {
        if (!confirm(`¿Borrar la página «${p.nombre}»?`)) return;
        paginas().splice(paginas().indexOf(p), 1);
        renombrarCeldas(paginas(), p.nombre, "");
        Object.assign(ver, { pagina: 0, sel: null });
        cerrar();
        pintar();
      } })),
  );
}

async function dialogoHistorial() {
  const lista = await api("versions");
  abrirDialogo("Versiones guardadas",
    el("p", { className: "nota", textContent: "Cargar una versión la deja como borrador; no cambia nada hasta que pulses Guardar." }),
    ...lista.map((v) => el("button", { type: "button",
      textContent: `v${v.version} · ${new Date(v.guardado).toLocaleString("es")} · ${v.desde}`,
      onclick: async () => {
        modelo = (await api(`versions/${v.version}`)).doc;
        Object.assign(ver, { pagina: 0, sel: null });
        cerrar();
        pintar();
      } })),
    el("button", { type: "button", textContent: "Cerrar", onclick: cerrar }));
}

// ───────────────────────── arranque ─────────────────────────
$("#entrar").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("#entrar-error").textContent = "";
  try {
    await api("login", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password: $("#clave").value }) });
    $("#clave").value = "";
    await cargar();
  } catch (err) {
    $("#entrar-error").textContent = err.message;
  }
});
$("#guardar").addEventListener("click", guardar);
$("#descartar").addEventListener("click", () => { if (confirm("¿Descartar los cambios sin guardar?")) { ver.sel = null; cargar(); } });
$("#historial").addEventListener("click", () => dialogoHistorial().catch((e) => avisar(e.message)));
$("#salir").addEventListener("click", async () => { await api("logout", { method: "POST" }); modelo = null; mostrarEntrada(); });
for (const b of document.querySelectorAll("[data-modo]")) {
  b.addEventListener("click", () => {
    Object.assign(ver, { modo: b.dataset.modo, moviendo: false });
    document.querySelectorAll("[data-modo]").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
    pintar();
  });
}
addEventListener("beforeunload", (e) => { if (modelo && hayCambios()) e.preventDefault(); });
// al volver a la pestaña, recoger lo que se haya guardado o aplicado en otro equipo
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && modelo && !hayCambios()) cargar().catch(() => {});
});

cargar().catch((e) => { if (e.message !== "sin sesión") { mostrarEntrada(); avisar(e.message); } });
