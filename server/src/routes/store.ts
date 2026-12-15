import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { withTx } from '../db.js';
import { checkHuman, issueFormToken, type HumanCheckOptions } from '../humancheck.js';
import { sendAll, type Notifier } from '../notify.js';
import { allowedPayments, createOrder, loadOrder, MAIN_CITIES, orderText, shippingFor } from '../orders.js';
import { AppError, badRequest, cleanName, cleanPhone, getSettings, n, notFound } from '../util.js';

export const PUBLIC_FIELDS = `p.id, p.slug, p.name, p.brand, p.category_id, p.presentation, p.description, p.benefits, p.usage, p.ingredients,
  p.warnings, p.invima, p.needs, p.badges, p.price, p.compare_price, p.stock, p.featured, p.photo_version, (p.photo IS NOT NULL) AS has_photo, p.created_at`;

export const photoUrl = (p: { id: number; photo_version: number; has_photo: boolean }) => (p.has_photo ? `/img/p/${p.id}-${p.photo_version}.jpg` : null);

/** Enlace al QR de pagos (cambia con cada versión) o null si no hay. */
export async function transferQr(db: { query: FastifyInstance['db']['query'] }): Promise<string | null> {
  const { rows } = await db.query<{ version: number }>(`SELECT version FROM store_assets WHERE key='transfer_qr'`);
  return rows.length ? `/img/qr-${rows[0].version}.jpg` : null;
}

export function publicProduct(p: any) {
  return {
    id: p.id, slug: p.slug, name: p.name, brand: p.brand, category_id: p.category_id, presentation: p.presentation, description: p.description,
    benefits: p.benefits, usage: p.usage, ingredients: p.ingredients, warnings: p.warnings, invima: p.invima, needs: p.needs ?? [], badges: p.badges ?? [],
    price: Number(p.price), compare_price: n(p.compare_price), ask_price: Number(p.price) === 0, in_stock: Number(p.stock) > 0 && Number(p.price) > 0, stock: Number(p.stock),
    featured: p.featured, sold: Number(p.sold ?? 0), photo: photoUrl(p), created_at: p.created_at,
  };
}

const hits = new Map<string, number[]>();

export default async function storeRoutes(app: FastifyInstance, opts: { ordersPerHour?: number; human?: HumanCheckOptions; notifiers?: Notifier[] }) {
  const db = app.db;
  const perHour = opts.ordersPerHour ?? 10;
  const human = opts.human ?? {};

  app.get('/store/config', async () => {
    const s = await getSettings(db);
    const qr = await transferQr(db);
    const { rows: cats } = await db.query(
      `SELECT c.id, c.name, c.slug, c.icon, (SELECT count(*) FROM products p WHERE p.category_id=c.id AND p.active AND NOT p.draft) AS count
         FROM categories c WHERE c.active ORDER BY c.sort, c.name`);
    return {
      open: s.store_open, whatsapp: s.store_whatsapp, local_city: s.store_local_city, address: s.store_address, hours: s.store_hours,
      bogota_rates: s.bogota_rates, free_local_from: s.free_local_from, pickup_enabled: s.pickup_enabled,
      national_main_rate: s.national_main_rate, national_other_rate: s.national_other_rate, free_national_from: s.free_national_from,
      national_cod: s.national_cod, main_cities: MAIN_CITIES,
      bank_info: s.bank_info, transfer_qr: qr, announcement: s.announcement, hero_title: s.hero_title, hero_text: s.hero_text, about_text: s.about_text,
      instagram: s.instagram, facebook: s.facebook, tiktok: s.tiktok, categories: cats,
      form_token: await issueFormToken(db), captcha_site_key: human.captchaSiteKey ?? null,
    };
  });

  app.get('/store/products', async () => {
    const { rows } = await db.query(
      `SELECT ${PUBLIC_FIELDS}, COALESCE(s.sold,0) AS sold FROM products p
         LEFT JOIN (SELECT l.product_id, SUM(l.qty) AS sold FROM order_lines l JOIN orders o ON o.id=l.order_id
                     WHERE o.status <> 'cancelado' GROUP BY l.product_id) s ON s.product_id=p.id
        WHERE p.active AND NOT p.draft ORDER BY (p.stock > 0) DESC, p.featured DESC, p.name`);
    return rows.map(publicProduct);
  });

  app.get('/store/products/:key', async (req) => {
    const key = String((req.params as any).key);
    const { rows } = await db.query(`SELECT ${PUBLIC_FIELDS} FROM products p WHERE p.active AND NOT p.draft AND p.slug=$1`, [key]);
    if (!rows.length) throw notFound('Este producto ya no está en la tienda');
    return publicProduct(rows[0]);
  });

  /** Cuánto cuesta el envío (para mostrarlo en el carrito mientras escribe). */
  app.get('/store/shipping', async (req) => {
    const q = z.object({ delivery_type: z.enum(['domicilio', 'recoger', 'nacional']), zone: z.string().optional(), city: z.string().optional(), subtotal: z.coerce.number().default(0) }).parse(req.query);
    const s = await getSettings(db);
    return { ...shippingFor(q, q.subtotal, s), payments: allowedPayments(q.delivery_type, s) };
  });

  app.post('/store/orders', async (req) => {
    const s = await getSettings(db);
    if (!s.store_open) throw new AppError(409, 'La tienda no está recibiendo pedidos en este momento. Escríbenos por WhatsApp.', 'store_closed');
    const body = z.object({
      customer_name: z.string().trim().min(3, 'Escribe tu nombre completo').max(80),
      phone: z.string().trim().max(20),
      email: z.string().trim().max(120).optional().nullable().transform((v) => v || null).pipe(z.string().email('Revisa tu correo').nullable()),
      document: z.string().trim().max(20).optional().nullable(),
      delivery_type: z.enum(['domicilio', 'recoger', 'nacional']),
      address: z.string().trim().max(200).default(''),
      zone: z.string().trim().max(60).optional().nullable(),
      city: z.string().trim().max(60).default(''),
      payment_method: z.enum(['contraentrega', 'transferencia']),
      items: z.array(z.object({ product_id: z.number().int().positive(), qty: z.number().int().min(1).max(20) })).min(1).max(40),
      customer_note: z.string().trim().max(300).optional().nullable(),
      website: z.string().optional().nullable(),
      form_token: z.string().optional(),
      captcha: z.string().optional().nullable(),
    }).parse(req.body);
    if (body.delivery_type !== 'recoger' && body.address.length < 5) throw badRequest('Escribe la dirección completa', 'bad_address');
    if (body.delivery_type === 'nacional' && body.city.length < 3) throw badRequest('Escribe la ciudad', 'bad_city');
    await checkHuman(db, human, body, req.ip);
    const phone = cleanPhone(body.phone);
    if (!/^3\d{9}$/.test(phone)) throw badRequest('Escribe un número de WhatsApp de 10 dígitos que empiece por 3', 'bad_phone');
    const now = Date.now();
    const list = (hits.get(req.ip) ?? []).filter((t) => now - t < 3600_000);
    if (list.length >= perHour) throw new AppError(429, 'Recibimos muchos pedidos desde tu conexión. Escríbenos por WhatsApp.', 'rate_limited');
    list.push(now);
    hits.set(req.ip, list);
    const order = await withTx(db, (tx) => createOrder(tx, {
      source: 'web', delivery_type: body.delivery_type, customer_name: cleanName(body.customer_name), phone, email: body.email, document: body.document,
      address: cleanName(body.address), zone: body.zone, city: cleanName(body.city), payment_method: body.payment_method, items: body.items,
      customer_note: body.customer_note, ip: req.ip,
    }, s, null));
    const full = await loadOrder(db, 'id', order.id);
    if (opts.notifiers?.length && full) {
      void sendAll(opts.notifiers, { subject: `Pedido nuevo #${order.number} – ${full.customer_name}`, text: orderText(full) }, (m) => req.log.warn(m));
    }
    return { number: order.number, token: order.public_token, total: order.total };
  });

  /** Lo que ve el cliente de su pedido (con el enlace que recibe al pedir). */
  app.get('/store/orders/:token', async (req) => {
    const o = await loadOrder(db, 'public_token', String((req.params as any).token));
    if (!o) throw notFound('Pedido no encontrado');
    const s = await getSettings(db);
    return {
      number: o.number, status: o.status, created_at: o.created_at, customer_name: o.customer_name, phone: o.phone, address: o.address, city: o.city,
      zone: o.zone, delivery_type: o.delivery_type, store_address: s.store_address, store_hours: s.store_hours,
      payment_method: o.payment_method, subtotal: o.subtotal, discount: o.discount, shipping: o.shipping, total: o.total, tracking: o.tracking,
      customer_note: o.customer_note,
      lines: o.lines.map((l: any) => ({ name: l.name, brand: l.brand, qty: l.qty, unit_price: l.unit_price, slug: l.slug, photo: photoUrl({ id: l.product_id, photo_version: l.photo_version, has_photo: l.has_photo }) })),
      whatsapp: s.store_whatsapp, bank_info: o.payment_method === 'transferencia' ? s.bank_info : '',
      transfer_qr: o.payment_method === 'transferencia' ? await transferQr(db) : null, text: orderText(o),
    };
  });
}

/** Fotos de productos: /img/p/<id>-<versión>.jpg (la versión cambia con cada foto nueva, así se pueden guardar en caché un año). */
export async function imageRoutes(app: FastifyInstance) {
  app.get('/img/p/:file', async (req, reply) => {
    const m = /^(\d+)-(\d+)\.jpg$/.exec(String((req.params as any).file));
    if (!m) return reply.status(404).send();
    const { rows } = await app.db.query('SELECT photo, photo_mime, photo_version FROM products WHERE id=$1 AND photo IS NOT NULL', [Number(m[1])]);
    if (!rows.length) return reply.status(404).send();
    reply.header('Content-Type', rows[0].photo_mime ?? 'image/jpeg');
    reply.header('Cache-Control', Number(m[2]) === rows[0].photo_version ? 'public, max-age=31536000, immutable' : 'no-cache');
    return reply.send(rows[0].photo);
  });
  /**
   * Catálogo para Meta (Facebook, Instagram y WhatsApp): Commerce Manager lo lee solo cada día desde esta dirección.
   * Solo productos publicados, con precio y con foto. Formato CSV con los campos que pide Meta.
   */
  app.get('/feed/meta.csv', async (req, reply) => {
    const proto = String(req.headers['x-forwarded-proto'] ?? req.protocol).split(',')[0].trim();
    const base = `${proto}://${req.headers['x-forwarded-host'] ?? req.headers.host}`;
    const { rows } = await app.db.query(
      `SELECT p.id, p.slug, p.name, p.brand, p.presentation, p.description, p.price, p.compare_price, p.stock, p.photo_version, c.name AS category
         FROM products p LEFT JOIN categories c ON c.id=p.category_id
        WHERE p.active AND NOT p.draft AND p.price > 0 AND p.photo IS NOT NULL ORDER BY p.name`);
    const esc = (v: unknown) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const money = (v: unknown) => `${Math.round(Number(v))} COP`;
    const head = ['id', 'title', 'description', 'availability', 'condition', 'price', 'sale_price', 'link', 'image_link', 'brand', 'product_type'];
    const lines = rows.map((p) => {
      const onSale = p.compare_price && Number(p.compare_price) > Number(p.price);
      const title = p.presentation ? `${p.name} ${p.presentation}` : p.name;
      return [
        `girasol-${p.id}`, title.slice(0, 150), (p.description || title).slice(0, 9999), Number(p.stock) > 0 ? 'in stock' : 'out of stock', 'new',
        money(onSale ? p.compare_price : p.price), onSale ? money(p.price) : '', `${base}/producto/${p.slug}`,
        `${base}/img/p/${p.id}-${p.photo_version}.jpg`, p.brand || 'Girasol', p.category ?? '',
      ].map(esc).join(',');
    });
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Cache-Control', 'public, max-age=900');
    return reply.send([head.join(','), ...lines].join('\n') + '\n');
  });

  app.get('/img/:file', async (req, reply) => {
    const m = /^qr-(\d+)\.jpg$/.exec(String((req.params as any).file));
    if (!m) return reply.status(404).send();
    const { rows } = await app.db.query(`SELECT data, mime, version FROM store_assets WHERE key='transfer_qr'`);
    if (!rows.length) return reply.status(404).send();
    reply.header('Content-Type', rows[0].mime);
    reply.header('Cache-Control', Number(m[1]) === rows[0].version ? 'public, max-age=31536000, immutable' : 'no-cache');
    return reply.send(rows[0].data);
  });
}
