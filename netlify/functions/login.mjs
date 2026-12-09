// Separado de api.mjs para poder limitar los intentos de contraseña por IP.
import { createHash, createHmac, timingSafeEqual } from "node:crypto";

const DIAS = 180;
const huella = (s) => createHash("sha256").update(s).digest();

export default async (req) => {
  const clave = Netlify.env.get("DECK_PASSWORD");
  const secreto = Netlify.env.get("DECK_SESSION_SECRET");
  if (!clave || !secreto) return Response.json({ error: "faltan variables en Netlify" }, { status: 500 });
  const { password } = await req.json().catch(() => ({}));
  if (typeof password !== "string" || !timingSafeEqual(huella(password), huella(clave)))
    return Response.json({ error: "contraseña incorrecta" }, { status: 401 });
  const exp = String(Date.now() + DIAS * 86_400_000);
  const firma = createHmac("sha256", secreto + clave).update(exp).digest("hex");
  return Response.json({ ok: true }, {
    headers: { "set-cookie": `deck=${exp}.${firma}; Path=/api; HttpOnly; Secure; SameSite=Strict; Max-Age=${DIAS * 86_400}` },
  });
};

export const config = {
  path: "/api/login",
  method: "POST",
  rateLimit: { action: "rate_limit", aggregateBy: ["ip", "domain"], windowSize: 60, windowLimit: 6 },
};
