// Lo que comparten la web y la función de Netlify. Es el espejo de deck_modelo.py / deck-aplicar.py
// (en la PC): si cambias una regla allí, cámbiala aquí.
export const DECKS = {
  "Stream Deck XL": { cols: 8, filas: 4, corto: "XL" },
  "Mirabox": { cols: 6, filas: 3, corto: "Mirabox", soloPantalla: 5 }, // columna 6: no se puede pulsar
  "Fifine": { cols: 5, filas: 3, corto: "D6" },
};
export const TIPOS = {
  agente: { nombre: "Comando de agente IA", campo: null },
  cmd: { nombre: "Comando de terminal", campo: "cmd", ayuda: "uwsm app -- programa" },
  web: { nombre: "Abrir una web", campo: "url", ayuda: "https://…" },
  appweb: { nombre: "App web (app-web.sh)", campo: "app", ayuda: "youtube, whatsapp, drive…" },
  carpeta: { nombre: "Abrir carpeta", campo: "ruta", ayuda: "/home/yafer/…" },
  hypr: { nombre: "Orden de Hyprland", campo: "dsp", ayuda: "hl.dsp.window.close()" },
  teclas: { nombre: "Simular teclas", campo: "teclas", ayuda: "[k(Super,Press),k(uni('1')),k(Super,Release)]" },
  atajo: { nombre: "Atajo de teclado", campo: "atajo", ayuda: "ctrl+shift+t" },
  pegar: { nombre: "Pegar un texto", campo: "pegar", ayuda: "El texto que se pegará (no pulsa Enter)" },
  multi: { nombre: "Varias acciones", campo: "pasos", ayuda: "un comando por línea" },
  brillo: { nombre: "Brillo del deck", campo: null },
};
const NOMBRE_PAGINA = /^[\p{L}\p{N}_][\p{L}\p{N}_ .+-]{0,29}$/u;
const NOMBRE_ICONO = /^\w[\w.-]{0,80}\.png$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const TECLA = "(?:[a-z0-9]|f(?:[1-9]|1[0-2])|escape|backspace|tab|enter|space|home|up|pageup|left|right|end|down|pagedown|insert|delete|[-=\\[\\];'`\\\\,./])";
const COMBO = `(?:(?:ctrl|shift|alt|super)\\+)*${TECLA}`;
const ATAJO = new RegExp(`^${COMBO}(?: ${COMBO})*$`);
const DECORATIVO = /[\p{So}\p{Sk}\p{Mn}\p{Me}\p{Cf}\p{Co}\p{Cs}]/gu;

export const limpiar = (s) => s.replace(DECORATIVO, "").replace(/\s+/g, " ").trim();
export const iconoValido = (n) => NOMBRE_ICONO.test(n);
export const paginaValida = (n) => NOMBRE_PAGINA.test(n) && limpiar(n) === n && n !== "Default";
export const nombreValido = (n) => n.length > 0 && n.length <= 40 && limpiar(n) === n && n !== "·" && n !== "__proto__";
export const agenteDe = (pagina) => pagina.replace(/^IA-/, "");
const esObjeto = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const tiene = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export function validar(m) {
  if (!esObjeto(m) || m.formato !== 1) return ["formato de deck.json desconocido"];
  const { colores, catalogo, decks } = m;
  if (![colores, catalogo, decks].every(esObjeto)) return ["faltan «colores», «catalogo» o «decks»"];
  const e = [];
  for (const [k, v] of Object.entries(colores)) if (!COLOR.test(v)) e.push(`color «${k}» inválido`);
  for (const [nombre, c] of Object.entries(catalogo)) {
    if (!nombreValido(nombre)) e.push(`nombre de acción no permitido: «${nombre}»`);
    if (!esObjeto(c) || !tiene(TIPOS, c.tipo)) { e.push(`«${nombre}»: tipo desconocido`); continue; }
    for (const [k, v] of Object.entries(c)) {
      if (k === "pasos") {
        if (!(Array.isArray(v) && v.length && v.every((p) => typeof p === "string"))) e.push(`«${nombre}»: faltan los pasos`);
      } else if (typeof v !== "string") e.push(`«${nombre}»: «${k}» debe ser texto`);
    }
    const campo = TIPOS[c.tipo].campo;
    if (campo && !c[campo]?.length) e.push(`«${nombre}»: falta «${campo}»`);
    if (c.tipo === "atajo" && typeof c.atajo === "string" && c.atajo && !ATAJO.test(c.atajo))
      e.push(`«${nombre}»: atajo no válido (ejemplo: ctrl+shift+t)`);
    if (c.icono && !iconoValido(c.icono)) e.push(`«${nombre}»: nombre de ícono no permitido`);
  }
  for (const [deck, paginas] of Object.entries(decks)) {
    if (!tiene(DECKS, deck)) { e.push(`deck desconocido: ${deck}`); continue; }
    const { cols, filas } = DECKS[deck];
    if (!Array.isArray(paginas) || !paginas.length) { e.push(`${deck}: no tiene páginas`); continue; }
    const nombres = paginas.map((p) => p?.nombre);
    if (new Set(nombres).size !== nombres.length) e.push(`${deck}: hay páginas con el mismo nombre`);
    paginas.forEach((p, i) => {
      const n = String(p?.nombre ?? "");
      if (!(paginaValida(n) || (i === 0 && n === "Default"))) e.push(`${deck}: nombre de página no permitido: «${n}»`);
      const f = p?.filas;
      if (!(Array.isArray(f) && f.length === filas &&
            f.every((x) => Array.isArray(x) && x.length === cols && x.every((c) => typeof c === "string")))) {
        e.push(`${deck}/${n}: debe ser ${filas}×${cols}`); return;
      }
      f.forEach((fila, r) => fila.forEach((celda, c) => {
        if (celda && !tiene(catalogo, celda) && !nombres.includes(celda))
          e.push(`${deck}/${n} F${r + 1}·C${c + 1}: «${celda}» no existe`);
      }));
    });
  }
  return e;
}

// Igual que partir() en deck-aplicar.py: dos líneas por el espacio más cercano al medio.
export function partir(texto) {
  if (texto.includes("\n") || texto.length <= 9 || !texto.includes(" ")) return texto;
  const medio = texto.length / 2;
  let mejor = -1;
  [...texto].forEach((ch, i) => { if (ch === " " && (mejor < 0 || Math.abs(i - medio) < Math.abs(mejor - medio))) mejor = i; });
  return texto.slice(0, mejor) + "\n" + texto.slice(mejor + 1);
}

// Igual que etiqueta_comando() en deck-aplicar.py.
export function etiquetaComando(valor, en) {
  if (valor.startsWith("/")) return valor.length > 10 ? valor.replace("-", "-\n") : valor;
  const nombres = { escape: "Esc", captura: "Ctrl+V" };
  const mayus = (p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase();
  const teclas = valor.split(/\s+/).filter(Boolean).map((c) => nombres[c] ?? c.split("+").map(mayus).join("+")).join(" ");
  return en && en.toLowerCase() !== teclas.toLowerCase() ? `${teclas}\n${en}` : teclas;
}

// Igual que etiqueta_atajo() en deck-aplicar.py.
export function etiquetaAtajo(atajo, en) {
  const nombres = { escape: "Esc", left: "←", right: "→", up: "↑", down: "↓", pageup: "PgUp", pagedown: "PgDn",
    delete: "Supr", backspace: "⌫", space: "Espacio" };
  const mayus = (t) => nombres[t] ?? t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
  const partes = atajo.split(/\s+/).filter(Boolean).map((c) => c.split("+").map(mayus));
  let texto = partes.map((p) => p.join("+")).join(" ");
  if (texto.length > 9 && partes.length === 1 && partes[0].length > 1) texto = `${partes[0].slice(0, -1).join("+")}\n+ ${partes[0].at(-1)}`;
  else if (texto.length > 9 && partes.length > 1) texto = partes.map((p) => p.join("+")).join("\n");
  return en ? `${texto}\n${en}` : texto;
}

// Qué se ve en una tecla: { texto, fondo, color, icono, tipo }
export function vista(m, deck, pagina, celda) {
  const paginas = m.decks[deck];
  if (!celda) return { tipo: "libre" };
  if (paginas.some((p) => p.nombre === celda)) {
    const activa = celda === pagina;
    return { tipo: "nav", texto: partir(celda), fondo: activa ? m.colores.nav_activo : m.colores.nav,
             color: activa ? m.colores.nav_activo_texto : "#FFFFFF" };
  }
  const c = m.catalogo[celda];
  if (!c) return { tipo: "libre" };
  let texto = c.texto ?? celda;
  if (c.tipo === "atajo" && c.texto === undefined) texto = etiquetaAtajo(c.atajo, c.en);
  if (c.tipo === "agente") {
    const valor = c[agenteDe(pagina)];
    if (!valor) return { tipo: "sinvalor", texto: celda };
    texto = etiquetaComando(valor, c.en);
  }
  return { tipo: c.tipo, texto: partir(texto), fondo: m.colores[c.cat] ?? m.colores.defecto, color: "#FFFFFF",
           icono: c.icono };
}

// Frase que explica lo que hace la tecla al pulsarla.
export function describir(m, deck, pagina, celda) {
  if (!celda) return "Tecla libre.";
  if (m.decks[deck].some((p) => p.nombre === celda)) return `Salta a la página «${celda}».`;
  const c = m.catalogo[celda];
  if (!c) return "Acción desconocida.";
  if (c.tipo === "agente") {
    const agente = agenteDe(pagina), v = c[agente];
    if (!v) return `Sin valor para ${agente}: la tecla queda libre en esta página.`;
    if (v === "captura") return `Captura una región y la pega en ${agente}.`;
    return v.startsWith("/") ? `Escribe ${v} y pulsa Enter en ${agente}.` : `Pulsa ${v} en ${agente}.`;
  }
  if (c.tipo === "atajo") return `Pulsa ${c.atajo} en la ventana enfocada.`;
  if (c.tipo === "pegar") return `Pega este texto (sin Enter): ${c.pegar}`;
  if (c.tipo === "brillo") return "Apaga o enciende las pantallas del deck.";
  if (c.tipo === "multi") return `Ejecuta en cadena: ${c.pasos?.join("  ·  ")}`;
  return `${TIPOS[c.tipo].nombre}: ${c[TIPOS[c.tipo].campo]}`;
}
