import { turnstileVerifier } from './humancheck.js';
import { createPool, migrate } from './db.js';
import { notifiersFromEnv } from './notify.js';
import { buildApp } from './app.js';

const url = process.env.DATABASE_URL;
if (!url) {
  console.error('Falta la variable DATABASE_URL');
  process.exit(1);
}

const db = createPool(url);
let host = '?';
try { host = new URL(url).hostname; } catch { /* cadena no estándar */ }

// Conectar y migrar con reintentos (Neon puede tardar unos segundos en despertar).
let applied: string[] = [];
for (let attempt = 1; ; attempt++) {
  try {
    console.log(`Conectando a la base de datos (${host}), intento ${attempt}…`);
    await db.query('SELECT 1');
    applied = await migrate(db);
    break;
  } catch (err: any) {
    console.error(`Error con la base de datos: ${err?.message ?? err}${err?.code ? ` (${err.code})` : ''}`);
    if (attempt >= 4) {
      console.error('No se pudo iniciar. Revisa DATABASE_URL en Render (cadena directa de Neon, con sslmode=require).');
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
}
console.log(applied.length ? `Migraciones aplicadas: ${applied.join(', ')}` : 'Base de datos al día.');

const app = await buildApp({
  db,
  secureCookies: process.env.NODE_ENV === 'production',
  logger: true,
  // Casilla «Soy humano» de Cloudflare Turnstile en la tienda: se activa al poner las dos claves en Render
  storeHumanCheck: {
    captchaSiteKey: process.env.TURNSTILE_SITE_KEY || null,
    verifyCaptcha: process.env.TURNSTILE_SECRET_KEY ? turnstileVerifier(process.env.TURNSTILE_SECRET_KEY) : null,
  },
  // Aviso de cada pedido por correo y/o WhatsApp: se activa al poner las claves en Render
  orderNotifiers: notifiersFromEnv(process.env),
});
console.log(`Avisos de pedido: ${notifiersFromEnv(process.env).map((n) => n.name).join(', ') || 'ninguno'}`);
const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: '0.0.0.0' });
