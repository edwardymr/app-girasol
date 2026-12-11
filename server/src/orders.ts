import { randomBytes } from 'node:crypto';
import type { Tx } from './db.js';
import { applyMoves, costOf } from './stock.js';
import { badRequest, m2, n, nameKey, type Settings } from './util.js';

export type DeliveryType = 'domicilio' | 'recoger' | 'nacional' | 'mostrador';
export type PaymentMethod = 'contraentrega' | 'transferencia' | 'efectivo';

/** Ciudades con tarifa nacional "principal" (capitales y áreas metropolitanas grandes). */
export const MAIN_CITIES = [
  'Medellín', 'Cali', 'Barranquilla', 'Cartagena', 'Bucaramanga', 'Pereira', 'Manizales', 'Armenia', 'Ibagué', 'Villavicencio',
  'Cúcuta', 'Santa Marta', 'Neiva', 'Tunja', 'Pasto', 'Montería', 'Valledupar', 'Popayán', 'Sincelejo', 'Envigado', 'Itagüí',
  'Bello', 'Sabaneta', 'Soledad', 'Floridablanca', 'Girón', 'Piedecuesta', 'Dosquebradas', 'Palmira', 'Zipaquirá', 'Facatativá', 'Girardot',
];
const MAIN_KEYS = new Set(MAIN_CITIES.map((c) => nameKey(c)));
const cityKey = (c: string) => nameKey(c).replace(/\(.*\)/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
export const isBogota = (c: string) => /^(bogota|bogota d ?c|santafe de bogota)( |$)/.test(cityKey(c));

export interface DeliveryInput { delivery_type: DeliveryType; zone?: string | null; city?: string | null }

/** Costo del envío según cómo se entrega, la localidad (Bogotá) o la ciudad (nacional), y el valor de la compra. */
export function shippingFor(d: DeliveryInput, subtotal: number, s: Settings): { shipping: number; is_local: boolean; free_from: number | null; base: number; error?: string } {
  if (d.delivery_type === 'mostrador') return { shipping: 0, is_local: true, free_from: null, base: 0 };
  if (d.delivery_type === 'recoger') {
    if (!s.pickup_enabled) return { shipping: 0, is_local: true, free_from: null, base: 0, error: 'Por ahora no se puede recoger en el local.' };
    return { shipping: 0, is_local: true, free_from: null, base: 0 };
  }
  if (d.delivery_type === 'domicilio') {
    const zone = Object.keys(s.bogota_rates).find((z) => nameKey(z) === nameKey(d.zone ?? ''));
    if (!zone) return { shipping: 0, is_local: true, free_from: null, base: 0, error: 'Escoge tu localidad.' };
    const base = s.bogota_rates[zone];
    const free = s.free_local_from > 0 && subtotal >= s.free_local_from;
    return { shipping: free ? 0 : base, is_local: true, free_from: s.free_local_from || null, base };
  }
  const city = (d.city ?? '').trim();
  if (!city) return { shipping: 0, is_local: false, free_from: null, base: 0, error: 'Escribe la ciudad.' };
  if (isBogota(city)) return { shipping: 0, is_local: false, free_from: null, base: 0, error: 'Para Bogotá escoge «Domicilio en Bogotá».' };
  const base = MAIN_KEYS.has(cityKey(city)) ? s.national_main_rate : s.national_other_rate;
  const free = s.free_national_from > 0 && subtotal >= s.free_national_from;
  return { shipping: free ? 0 : base, is_local: false, free_from: s.free_national_from || null, base };
}

export function allowedPayments(type: DeliveryType, s: Settings): PaymentMethod[] {
  if (type === 'mostrador') return ['efectivo', 'transferencia'];
  if (type === 'nacional') return s.national_cod ? ['transferencia', 'contraentrega'] : ['transferencia'];
  return ['contraentrega', 'transferencia'];
}

export interface OrderInput {
  source: 'web' | 'local' | 'whatsapp' | 'instagram' | 'otro';
  delivery_type: DeliveryType;
  customer_name: string;
  phone: string;
  email?: string | null;
  document?: string | null;
  address: string;
  zone?: string | null;
  city: string;
  payment_method: PaymentMethod;
  items: { product_id: number; qty: number }[];
  discount?: number;
  /** Envío escrito a mano (solo ventas que registra la tienda); si falta, se calcula. */
  shipping?: number | null;
  customer_note?: string | null;
  ip?: string | null;
}

/** Crea el pedido, descuenta el inventario (por el lote que vence primero) y guarda el costo para la ganancia. */
export async function createOrder(tx: Tx, input: OrderInput, settings: Settings, userId: number | null) {
  const qtyBy = new Map<number, number>();
  for (const it of input.items) qtyBy.set(it.product_id, (qtyBy.get(it.product_id) ?? 0) + it.qty);
  if (!qtyBy.size) throw badRequest('El pedido no tiene productos');
  const ids = [...qtyBy.keys()];
  const { rows: prods } = await tx.query('SELECT id, name, brand, price, avg_cost, ref_cost, active, draft FROM products WHERE id = ANY($1)', [ids]);
  if (prods.length !== ids.length || prods.some((p) => !p.active || p.draft)) throw badRequest('Uno de los productos ya no está disponible. Actualiza la página.', 'product_unavailable');
  if (input.source === 'web' && prods.some((p) => Number(p.price) <= 0)) throw badRequest('Uno de los productos no tiene precio todavía: pregúntanos por WhatsApp.', 'no_price');
  const lines = prods.map((p) => ({
    product_id: p.id as number, name: p.name as string, brand: p.brand as string, qty: qtyBy.get(p.id)!, unit_price: Number(p.price), unit_cost: costOf(p),
  }));
  const subtotal = m2(lines.reduce((a, l) => a + l.qty * l.unit_price, 0));
  const discount = Math.min(m2(input.discount ?? 0), subtotal);
  const ship = shippingFor(input, subtotal - discount, settings);
  if (ship.error && input.shipping == null) throw badRequest(ship.error, 'bad_delivery');
  if (input.source === 'web' && !allowedPayments(input.delivery_type, settings).includes(input.payment_method)) {
    throw badRequest(input.delivery_type === 'nacional' ? 'Para envíos nacionales el pago es por transferencia.' : 'Esa forma de pago no está disponible.', 'payment_not_allowed');
  }
  const shipping = input.shipping ?? ship.shipping;
  const total = m2(subtotal - discount + shipping);
  const costKnown = lines.every((l) => l.unit_cost !== null);
  const costTotal = costKnown ? m2(lines.reduce((a, l) => a + l.qty * (l.unit_cost as number), 0)) : null;
  const token = randomBytes(12).toString('base64url');
  const city = input.delivery_type === 'nacional' ? input.city : settings.store_local_city;
  const { rows } = await tx.query(
    `INSERT INTO orders (public_token, source, delivery_type, customer_name, phone, email, document, address, zone, city, is_local, payment_method,
       subtotal, discount, shipping, total, cost_total, customer_note, created_by, ip)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id, number, public_token`,
    [token, input.source, input.delivery_type, input.customer_name, input.phone, input.email || null, input.document || null,
      input.delivery_type === 'domicilio' || input.delivery_type === 'nacional' ? input.address : '',
      input.delivery_type === 'domicilio' ? (Object.keys(settings.bogota_rates).find((z) => nameKey(z) === nameKey(input.zone ?? '')) ?? input.zone ?? '') : '',
      city, ship.is_local, input.payment_method, subtotal, discount, shipping, total, costTotal, input.customer_note || null, userId, input.ip ?? null],
  );
  const order = rows[0];
  for (const l of lines) {
    await tx.query('INSERT INTO order_lines (order_id, product_id, name, brand, qty, unit_price, unit_cost) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [order.id, l.product_id, l.name, l.brand, l.qty, l.unit_price, l.unit_cost]);
  }
  await applyMoves(tx, lines.map((l) => ({ product_id: l.product_id, qty: -l.qty, kind: 'venta' as const, ref_type: 'order', ref_id: order.id, unit_cost: l.unit_cost })), userId);
  return { id: order.id as number, number: order.number as number, public_token: order.public_token as string, total, shipping, subtotal, lines };
}

export async function loadOrder(tx: Tx | import('./db.js').Db, where: 'id' | 'public_token', value: string | number) {
  const { rows } = await tx.query(`SELECT * FROM orders WHERE ${where}=$1`, [value]);
  if (!rows.length) return null;
  const o = rows[0];
  const { rows: lines } = await tx.query(
    `SELECT l.id, l.product_id, l.name, l.brand, l.qty, l.unit_price, l.unit_cost, p.slug, p.photo_version, p.photo IS NOT NULL AS has_photo
       FROM order_lines l JOIN products p ON p.id=l.product_id WHERE l.order_id=$1 ORDER BY l.id`, [o.id]);
  return {
    ...o,
    subtotal: Number(o.subtotal), discount: Number(o.discount), shipping: Number(o.shipping), total: Number(o.total), cost_total: n(o.cost_total),
    lines: lines.map((l) => ({ ...l, unit_price: Number(l.unit_price), unit_cost: n(l.unit_cost) })),
  };
}

const money = (v: number) => `$${Math.round(v).toLocaleString('es-CO')}`;
export const DELIVERY_LABEL: Record<string, string> = { domicilio: 'Domicilio en Bogotá', recoger: 'Recoger en el local', nacional: 'Envío nacional', mostrador: 'Venta en el local' };
export const PAY_LABEL: Record<string, string> = { contraentrega: 'Contraentrega (efectivo)', transferencia: 'Transferencia', efectivo: 'Efectivo' };

/** Texto del pedido (aviso a la tienda y mensaje de WhatsApp del cliente). */
export function orderText(o: { number: number; customer_name: string; phone: string; address: string; zone?: string; city: string; delivery_type: string; payment_method: string; subtotal: number; discount: number; shipping: number; total: number; customer_note?: string | null; lines: { name: string; brand: string; qty: number; unit_price: number }[] }) {
  const where = o.delivery_type === 'domicilio' ? `${o.address}${o.zone ? ` (${o.zone})` : ''}, Bogotá`
    : o.delivery_type === 'nacional' ? `${o.address}, ${o.city}` : DELIVERY_LABEL[o.delivery_type];
  return [
    `Pedido #${o.number} – Girasol Tienda Naturista`,
    ...o.lines.map((l) => `• ${l.qty} × ${l.name}${l.brand ? ` (${l.brand})` : ''} ${money(l.qty * l.unit_price)}`),
    o.discount ? `Descuento: -${money(o.discount)}` : '',
    o.delivery_type === 'domicilio' || o.delivery_type === 'nacional' ? `Envío: ${o.shipping ? money(o.shipping) : 'Gratis'}` : '',
    `Total: ${money(o.total)}`,
    `Pago: ${PAY_LABEL[o.payment_method] ?? o.payment_method}`,
    `Cliente: ${o.customer_name} · ${o.phone}`,
    `Entrega: ${where}`,
    o.customer_note ? `Nota: ${o.customer_note}` : '',
  ].filter(Boolean).join('\n');
}

export const STATUS_FLOW: Record<string, string[]> = {
  nuevo: ['confirmado', 'enviado', 'entregado', 'cancelado'],
  confirmado: ['enviado', 'entregado', 'cancelado', 'nuevo'],
  enviado: ['entregado', 'cancelado', 'confirmado'],
  entregado: ['enviado', 'cancelado'],
  cancelado: [],
};
