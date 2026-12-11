/**
 * Comprobar que quien hace un pedido en la tienda es una persona y no un robot.
 *
 * Tres capas, de la más barata a la más fuerte:
 *  1. Campo trampa: un campo invisible para las personas; los robots que llenan todo lo llenan.
 *  2. Pase firmado con hora: la página recibe un pase al abrirse. El pedido debe traerlo, sin alterar,
 *     y no puede llegar antes de unos segundos (nadie llena nombre, celular y dirección en 3 segundos).
 *  3. Cloudflare Turnstile (gratis): si están las claves TURNSTILE_SITE_KEY y TURNSTILE_SECRET_KEY,
 *     la página muestra la casilla «Soy humano» y el servidor la confirma con Cloudflare.
 * Además siguen el límite de pedidos por hora por conexión y el de pedidos sin confirmar por celular.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Db } from './db.js';
import { AppError } from './util.js';

const MAX_AGE_MS = 12 * 3600_000;

let cached: string | null = null;
async function secret(db: Db) {
  if (cached) return cached;
  await db.query('INSERT INTO app_secrets (key, value) VALUES ($1,$2) ON CONFLICT (key) DO NOTHING', ['form_secret', randomBytes(32).toString('hex')]);
  const { rows } = await db.query('SELECT value FROM app_secrets WHERE key=$1', ['form_secret']);
  cached = rows[0].value as string;
  return cached;
}
/** Solo para pruebas: otra base de datos, otra clave. */
export function resetSecretCache() { cached = null; }

const sign = (key: string, ts: string) => createHmac('sha256', key).update(`tienda:${ts}`).digest('base64url');

export async function issueFormToken(db: Db, now = Date.now()) {
  const ts = String(now);
  return `${ts}.${sign(await secret(db), ts)}`;
}

const reject = (msg: string, code: string) => new AppError(400, msg, code);

export async function checkFormToken(db: Db, token: string | undefined, minMs: number, now = Date.now()) {
  const [ts, sig] = (token ?? '').split('.');
  if (!ts || !sig || !/^\d{10,16}$/.test(ts)) throw reject('Actualiza la página e intenta de nuevo.', 'bad_form_token');
  const good = Buffer.from(sign(await secret(db), ts));
  const got = Buffer.from(sig);
  if (good.length !== got.length || !timingSafeEqual(good, got)) throw reject('Actualiza la página e intenta de nuevo.', 'bad_form_token');
  const age = now - Number(ts);
  if (age > MAX_AGE_MS) throw reject('La página lleva mucho tiempo abierta. Actualízala e intenta de nuevo.', 'form_expired');
  if (age < minMs) throw reject('Revisa tus datos y vuelve a tocar «Hacer pedido».', 'too_fast');
}

export type CaptchaVerifier = (token: string, ip: string) => Promise<boolean>;

/** Confirma con Cloudflare la casilla «Soy humano». */
export function turnstileVerifier(secretKey: string): CaptchaVerifier {
  return async (token, ip) => {
    try {
      const body = new URLSearchParams({ secret: secretKey, response: token, remoteip: ip });
      const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body, signal: AbortSignal.timeout(8000) });
      const j = (await r.json()) as { success?: boolean };
      return j.success === true;
    } catch {
      return false;
    }
  };
}

export interface HumanCheckOptions {
  /** Tiempo mínimo (ms) entre abrir la tienda y enviar el pedido. 3000 por defecto. */
  minMs?: number;
  /** Clave pública de Turnstile (se muestra en la página). */
  captchaSiteKey?: string | null;
  verifyCaptcha?: CaptchaVerifier | null;
}

export async function checkHuman(db: Db, o: HumanCheckOptions, b: { website?: string | null; form_token?: string; captcha?: string | null }, ip: string) {
  // 1. Campo trampa lleno: es un robot. Mensaje genérico para no darle pistas.
  if (b.website && b.website.trim()) throw reject('No pudimos recibir el pedido. Escríbenos por WhatsApp.', 'rejected');
  // 2. Pase firmado y tiempo mínimo
  await checkFormToken(db, b.form_token, o.minMs ?? 3000);
  // 3. Casilla «Soy humano»
  if (o.verifyCaptcha) {
    if (!b.captcha) throw reject('Marca la casilla «Soy humano» antes de hacer el pedido.', 'captcha_required');
    if (!(await o.verifyCaptcha(b.captcha, ip))) throw reject('No pudimos comprobar la casilla «Soy humano». Márcala otra vez.', 'captcha_failed');
  }
}
