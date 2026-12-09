// API de la web de decks. Todo vive en Netlify Blobs (no hace falta base de datos):
//   doc          → { version, guardado, desde, doc }   el deck.json actual
//   hist/000012  → las últimas 20 versiones
//   icons/x.png  → íconos          applied → qué versión tiene aplicada la PC
import { getStore } from "@netlify/blobs";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { iconoValido, validar } from "../../public/modelo.js";

const HISTORIAL = 20;
const SESION_DIAS = 180;
const env = (k) => Netlify.env.get(k) || "";
const tienda = () => getStore({ name: "decks", consistency: "strong" });
const json = (data, status = 200, headers = {}) =>
  Response.json(data, { status, headers: { "cache-control": "no-store", ...headers } });
const error = (mensaje, status, extra = {}) => json({ error: mensaje, ...extra }, status);

const huella = (s) => createHash("sha256").update(s).digest();
const igual = (a, b) => timingSafeEqual(huella(a), huella(b));
// la firma incluye la contraseña: al cambiarla se cierran las sesiones abiertas
const firmar = (exp) => createHmac("sha256", env("DECK_SESSION_SECRET") + env("DECK_PASSWORD")).update(exp).digest("hex");
const cookie = (valor, maxAge) => `deck=${valor}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

function autorizado(req, context) {
  const bearer = req.headers.get("authorization")?.replace(/^Bearer /, "");
  if (bearer) return env("DECK_SYNC_TOKEN") !== "" && igual(bearer, env("DECK_SYNC_TOKEN"));
  const [exp, firma] = (context.cookies.get("deck") || "").split(".");
  return Boolean(firma) && Number(exp) > Date.now() && igual(firma, firmar(exp));
}

async function guardar(req) {
  const cuerpo = await req.text();
  if (cuerpo.length > 600_000) return error("documento demasiado grande", 413);
  const { base, doc, desde } = JSON.parse(cuerpo);
  const errores = validar(doc);
  if (errores.length) return error("el documento tiene errores", 422, { errores });
  const store = tienda();
  const previo = await store.getWithMetadata("doc", { type: "json" });
  const actual = previo?.data.version ?? 0;
  if (base !== actual) return error("otro equipo guardó antes", 409, { version: actual });
  const nuevo = { version: actual + 1, guardado: new Date().toISOString(), desde: String(desde || "web").slice(0, 40), doc };
  const { modified } = await store.setJSON("doc", nuevo, previo ? { onlyIfMatch: previo.etag } : { onlyIfNew: true });
  if (!modified) return error("otro equipo guardó a la vez; recarga", 409);
  const clave = (v) => `hist/${String(v).padStart(6, "0")}`;
  await store.setJSON(clave(nuevo.version), nuevo);
  if (nuevo.version > HISTORIAL) await store.delete(clave(nuevo.version - HISTORIAL));
  return json({ version: nuevo.version, guardado: nuevo.guardado });
}

export default async (req, context) => {
  if (!env("DECK_PASSWORD") || !env("DECK_SESSION_SECRET"))
    return error("faltan las variables DECK_PASSWORD / DECK_SESSION_SECRET en Netlify", 500);
  const ruta = new URL(req.url).pathname.replace(/^\/api\//, "");
  const metodo = req.method;
  if (metodo === "POST" && ruta === "logout") return json({ ok: true }, 200, { "set-cookie": cookie("", 0) });
  if (!autorizado(req, context)) return error("sin sesión", 401);
  const store = tienda();

  if (ruta === "doc" && metodo === "GET") {
    const [actual, aplicado] = await Promise.all([store.get("doc", { type: "json" }), store.get("applied", { type: "json" })]);
    return json({ ...(actual ?? { version: 0, doc: null }), aplicado });
  }
  if (ruta === "doc" && metodo === "PUT") return guardar(req);
  if (ruta === "applied" && metodo === "POST") {
    const { version, equipo } = await req.json();
    await store.setJSON("applied", { version: Number(version), equipo: String(equipo).slice(0, 40), cuando: new Date().toISOString() });
    return json({ ok: true });
  }
  if (ruta === "versions" && metodo === "GET") {
    const { blobs } = await store.list({ prefix: "hist/" });
    const claves = blobs.map((b) => b.key).sort().reverse();
    const todas = await Promise.all(claves.map((k) => store.get(k, { type: "json" })));
    return json(todas.filter(Boolean).map(({ version, guardado, desde }) => ({ version, guardado, desde })));
  }
  const version = ruta.match(/^versions\/(\d{1,9})$/);
  if (version && metodo === "GET") {
    const v = await store.get(`hist/${version[1].padStart(6, "0")}`, { type: "json" });
    return v ? json(v) : error("no existe esa versión", 404);
  }
  if (ruta === "icons" && metodo === "GET") {
    const { blobs } = await store.list({ prefix: "icons/" });
    return json(blobs.map((b) => ({ nombre: b.key.slice(6), etag: b.etag })));
  }
  if (ruta.startsWith("icons/")) {
    const nombre = ruta.slice(6);
    if (!iconoValido(nombre)) return error("nombre de ícono no permitido", 400);
    if (metodo === "GET") {
      const datos = await store.get(`icons/${nombre}`, { type: "arrayBuffer" });
      if (!datos) return error("no existe", 404);
      return new Response(datos, { headers: { "content-type": "image/png", "cache-control": "private, max-age=300" } });
    }
    if (metodo === "PUT") {
      const datos = await req.arrayBuffer();
      const esPng = Buffer.from(datos.slice(0, 8)).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
      if (!esPng || datos.byteLength > 300_000) return error("tiene que ser un PNG de menos de 300 KB", 400);
      await store.set(`icons/${nombre}`, datos);
      return json({ ok: true });
    }
  }
  return error("no existe", 404);
};

export const config = { path: "/api/*", excludedPath: "/api/login" };
