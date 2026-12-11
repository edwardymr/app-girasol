import type { Tx, Db } from './db.js';

export class AppError extends Error {
  constructor(public status: number, message: string, public code = 'error', public details?: unknown) {
    super(message);
  }
}

export const badRequest = (msg: string, code = 'invalid', details?: unknown) => new AppError(400, msg, code, details);
export const notFound = (msg = 'No encontrado') => new AppError(404, msg, 'not_found');
export const conflict = (msg: string, code = 'conflict', details?: unknown) => new AppError(409, msg, code, details);
export const forbidden = (msg = 'No tienes permiso para esta acción') => new AppError(403, msg, 'forbidden');

/** Clave para comparar nombres: minúsculas, sin tildes, espacios normalizados. */
export function nameKey(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

export function slugify(s: string): string {
  return nameKey(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'producto';
}

export function cleanName(s: string): string {
  return s.replace(/\s+/g, ' ').trim();
}

/** numeric (string) -> number, o null. */
export const n = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
export const m2 = (x: number) => Math.round(x * 100) / 100;

/**
 * Precio sugerido = costo × (1 + ganancia/100), redondeado hacia arriba al múltiplo de `rounding` (p. ej. $1.000).
 * La ganancia es un recargo sobre el COSTO.
 */
export function suggestedPrice(cost: number | null, markupPct: number, rounding: number): number | null {
  if (cost === null || cost === undefined) return null;
  const raw = Math.round(cost * (1 + markupPct / 100));
  const r = rounding > 0 ? rounding : 1;
  return Math.ceil(Math.round((raw / r) * 1e6) / 1e6) * r;
}

export async function getSettings(db: Db | Tx) {
  const { rows } = await db.query<{ key: string; value: unknown }>('SELECT key, value FROM settings');
  const s = Object.fromEntries(rows.map((r) => [r.key, r.value])) as Record<string, unknown>;
  const str = (k: string, d = '') => (typeof s[k] === 'string' ? (s[k] as string) : d);
  const num = (k: string, d: number) => (s[k] === undefined || s[k] === null ? d : Number(s[k]));
  const bool = (k: string, d: boolean) => (s[k] === undefined ? d : Boolean(s[k]));
  const rates = (s.bogota_rates && typeof s.bogota_rates === 'object' ? s.bogota_rates : {}) as Record<string, number>;
  return {
    default_markup_pct: num('default_markup_pct', 40),
    price_rounding: num('price_rounding', 100),
    store_open: bool('store_open', true),
    store_whatsapp: str('store_whatsapp'),
    store_local_city: str('store_local_city', 'Bogotá'),
    store_address: str('store_address'),
    store_hours: str('store_hours'),
    bogota_rates: Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, Number(v)])) as Record<string, number>,
    free_local_from: num('free_local_from', 0),
    pickup_enabled: bool('pickup_enabled', true),
    national_main_rate: num('national_main_rate', 15000),
    national_other_rate: num('national_other_rate', 22000),
    free_national_from: num('free_national_from', 0),
    national_cod: bool('national_cod', false),
    bank_info: str('bank_info'),
    announcement: str('announcement'),
    hero_title: str('hero_title'),
    hero_text: str('hero_text'),
    about_text: str('about_text'),
    instagram: str('instagram'),
    facebook: str('facebook'),
    tiktok: str('tiktok'),
    low_stock: num('low_stock', 3),
    expiry_alert_days: num('expiry_alert_days', 60),
  };
}
export type Settings = Awaited<ReturnType<typeof getSettings>>;

export const SETTING_KEYS = [
  'default_markup_pct', 'price_rounding', 'store_open', 'store_whatsapp', 'store_local_city', 'store_address', 'store_hours',
  'bogota_rates', 'free_local_from', 'pickup_enabled', 'national_main_rate', 'national_other_rate', 'free_national_from', 'national_cod',
  'bank_info', 'announcement', 'hero_title', 'hero_text', 'about_text', 'instagram', 'facebook', 'tiktok', 'low_stock', 'expiry_alert_days',
] as const;

export async function audit(tx: Db | Tx, userId: number | null, action: string, entity: string, entityId: number | null, before: unknown, after: unknown) {
  await tx.query(
    'INSERT INTO audit_log (user_id, action, entity, entity_id, before, after) VALUES ($1,$2,$3,$4,$5,$6)',
    [userId, action, entity, entityId, before === undefined ? null : JSON.stringify(before), after === undefined ? null : JSON.stringify(after)],
  );
}

/** "Santa Marta", "santa marta (Magdalena)", "Sta Marta" → es la ciudad local. */
export function isLocalCity(city: string, local: string): boolean {
  const c = nameKey(city).replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  const l = nameKey(local).replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!c || !l) return false;
  if (c === l || c.startsWith(l + ' ')) return true;
  // abreviaturas comunes: "sta marta", "smr"
  const short = l.replace(/^santa /, 'sta ');
  return c === short || c.startsWith(short + ' ');
}

/** Celular colombiano: deja 10 dígitos (quita +57). */
export function cleanPhone(s: string): string {
  let d = s.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('57')) d = d.slice(2);
  return d;
}
