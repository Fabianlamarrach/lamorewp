// Da (o quita) el rol superadmin a una cuenta ya registrada en el sitio.
//
//   npm run db:admin -- correo@ejemplo.com           -> la convierte en superadmin
//   npm run db:admin -- correo@ejemplo.com --pareja  -> la vuelve a pareja
//   npm run db:admin -- correo@ejemplo.com --local   -> lo mismo en el Supabase local (supabase start)
//
// Producción: lee SUPABASE_ACCESS_TOKEN y SUPABASE_PROJECT_REF del entorno o de .env.
// Local: no necesita nada; saca la URL y la clave de servicio de `supabase status`.

import { readFileSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = join(root, ".env");
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !(m[1] in process.env)) process.env[m[1]] = m[2];
  }
}

const email = (process.argv[2] || "").trim().toLowerCase();
const role = process.argv.includes("--pareja") ? "pareja" : "superadmin";
if (!/^[^\s@']+@[^\s@']+\.[^\s@']+$/.test(email)) {
  console.error("Uso: npm run db:admin -- correo@ejemplo.com [--pareja] [--local]");
  process.exit(1);
}

if (process.argv.includes("--local")) {
  let status;
  try {
    status = JSON.parse(execFileSync("supabase", ["status", "-o", "json"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }));
  } catch {
    console.error("Supabase local no está en marcha. Arráncalo con: npm run local:start");
    process.exit(1);
  }
  const key = status.SERVICE_ROLE_KEY;
  const res = await fetch(`${status.API_URL}/rest/v1/profiles?email=eq.${encodeURIComponent(email)}&select=email,role`, {
    method: "PATCH",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "return=representation" },
    body: JSON.stringify({ role }),
  });
  const rows = await res.json();
  if (!res.ok) {
    console.error(`Supabase local ${res.status}: ${JSON.stringify(rows)}`);
    process.exit(1);
  }
  if (!rows.length) {
    console.error(`No hay ninguna cuenta con el correo ${email} en local. Regístrala primero en http://127.0.0.1:8000/registro.html`);
    process.exit(1);
  }
  console.log(`[local] ${rows[0].email} ahora es ${rows[0].role}.`);
  process.exit(0);
}

const token = process.env.SUPABASE_ACCESS_TOKEN;
const ref = process.env.SUPABASE_PROJECT_REF;
if (!token || !ref) {
  console.error("Faltan SUPABASE_ACCESS_TOKEN o SUPABASE_PROJECT_REF (en .env o en el entorno).");
  process.exit(1);
}

const res = await fetch(`https://api.supabase.com/v1/projects/${ref}/database/query`, {
  method: "POST",
  headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify({
    query: `update public.profiles set role = '${role}' where email = '${email}' returning email, role;`,
  }),
});
const text = await res.text();
if (!res.ok) {
  console.error(`Supabase ${res.status}: ${text}`);
  process.exit(1);
}
const rows = JSON.parse(text);
if (!rows.length) {
  console.error(`No hay ninguna cuenta con el correo ${email}. Regístrala primero en el sitio.`);
  process.exit(1);
}
console.log(`${rows[0].email} ahora es ${rows[0].role}.`);
