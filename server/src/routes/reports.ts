import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requirePerm } from '../auth.js';
import { audit, getSettings, notFound } from '../util.js';

const admin = requirePerm('*');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export default async function reportRoutes(app: FastifyInstance) {
  const db = app.db;

  /** Resumen del negocio entre dos fechas (incluidas). */
  app.get('/summary', { preHandler: admin }, async (req) => {
    const q = z.object({ from: day, to: day }).parse(req.query);
    const range = [q.from, q.to];
    const inRange = "o.created_at >= $1::date AND o.created_at < $2::date + 1 AND o.status <> 'cancelado'";
    const { rows: [s] } = await db.query(
      `SELECT count(*) AS orders, COALESCE(SUM(o.subtotal - o.discount),0) AS sales, COALESCE(SUM(o.shipping),0) AS shipping,
              COALESCE(SUM(o.cost_total),0) AS cost, COALESCE(SUM(o.subtotal - o.discount) FILTER (WHERE o.cost_total IS NOT NULL),0) AS sales_with_cost,
              count(*) FILTER (WHERE o.cost_total IS NULL) AS orders_without_cost,
              COALESCE(SUM((SELECT SUM(qty) FROM order_lines l WHERE l.order_id=o.id)),0) AS units
         FROM orders o WHERE ${inRange}`, range);
    const { rows: [e] } = await db.query('SELECT COALESCE(SUM(amount),0) AS total FROM expenses WHERE spent_on BETWEEN $1 AND $2', range);
    const { rows: [pending] } = await db.query("SELECT count(*) AS c, COALESCE(SUM(total),0) AS total FROM orders WHERE NOT paid AND status <> 'cancelado'");
    const { rows: [inv] } = await db.query('SELECT COALESCE(SUM(stock),0) AS units, COALESCE(SUM(stock * COALESCE(avg_cost, ref_cost)),0) AS cost, COALESCE(SUM(stock*price),0) AS retail, count(*) FILTER (WHERE stock>0 AND avg_cost IS NULL AND ref_cost IS NULL) AS without_cost FROM products WHERE active');
    const { rows: top } = await db.query(
      `SELECT l.product_id, l.name, l.brand, SUM(l.qty) AS units, SUM(l.qty*l.unit_price) AS sales
         FROM order_lines l JOIN orders o ON o.id=l.order_id WHERE ${inRange} GROUP BY 1,2,3 ORDER BY units DESC, sales DESC LIMIT 10`, range);
    const { rows: bySource } = await db.query(`SELECT o.delivery_type AS source, count(*) AS c, SUM(o.total) AS total FROM orders o WHERE ${inRange} GROUP BY 1 ORDER BY 2 DESC`, range);
    const { rows: byPay } = await db.query(`SELECT o.payment_method, count(*) AS c, SUM(o.total) AS total FROM orders o WHERE ${inRange} GROUP BY 1 ORDER BY 2 DESC`, range);
    const { rows: byExp } = await db.query('SELECT category, SUM(amount) AS total FROM expenses WHERE spent_on BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 2 DESC', range);
    const sales = Number(s.sales), cost = Number(s.cost), withCost = Number(s.sales_with_cost), expenses = Number(e.total);
    const gross = withCost - cost;
    return {
      orders: s.orders, units: Number(s.units), sales, shipping: Number(s.shipping), cost, gross_profit: gross,
      orders_without_cost: s.orders_without_cost, expenses, net_profit: gross - expenses,
      pending: { orders: pending.c, total: Number(pending.total) },
      inventory: { units: Number(inv.units), cost: Number(inv.cost), retail: Number(inv.retail), without_cost: inv.without_cost },
      top: top.map((t) => ({ ...t, units: Number(t.units), sales: Number(t.sales) })),
      by_source: bySource.map((r) => ({ ...r, total: Number(r.total) })),
      by_payment: byPay.map((r) => ({ ...r, total: Number(r.total) })),
      by_expense: byExp.map((r) => ({ ...r, total: Number(r.total) })),
    };
  });

  /** Lo que hay que mirar hoy: pedidos por atender, agotados, pocos, precios por revisar. */
  app.get('/home', { preHandler: requirePerm('orders.view') }, async (req) => {
    const s = await getSettings(db);
    const { rows: counts } = await db.query("SELECT status, count(*) AS c, SUM(total) AS total FROM orders WHERE status IN ('nuevo','confirmado','enviado') GROUP BY status");
    const { rows: [today] } = await db.query(
      `SELECT count(*) AS c, COALESCE(SUM(total),0) AS total, COALESCE(SUM(total) FILTER (WHERE delivery_type='mostrador'),0) AS counter,
              COALESCE(SUM(total) FILTER (WHERE payment_method='efectivo' OR (payment_method='contraentrega' AND paid)),0) AS cash
         FROM orders WHERE created_at >= current_date AND status<>'cancelado'`);
    const base = { open: Object.fromEntries(counts.map((c) => [c.status, c.c])), today: { orders: today.c, total: Number(today.total), counter: Number(today.counter), cash: Number(today.cash) }, store_open: s.store_open };
    if (!req.user!.permissions.includes('*')) return base;
    const { rows: low } = await db.query('SELECT id, name, brand, stock FROM products WHERE active AND NOT draft AND stock <= $1 ORDER BY stock, name LIMIT 30', [s.low_stock]);
    const { rows: [rev] } = await db.query('SELECT count(*) AS c FROM products WHERE needs_price_review AND active');
    const { rows: [nophoto] } = await db.query('SELECT count(*) AS c FROM products WHERE photo IS NULL AND active AND NOT draft');
    const { rows: [drafts] } = await db.query('SELECT count(*) AS c FROM products WHERE draft');
    const { rows: [exp] } = await db.query(
      `SELECT count(*) FILTER (WHERE l.expires_on < current_date) AS expired, count(*) FILTER (WHERE l.expires_on >= current_date) AS soon
         FROM product_lots l WHERE l.qty>0 AND l.expires_on IS NOT NULL AND l.expires_on <= current_date + $1::int`, [s.expiry_alert_days]);
    const { rows: [pending] } = await db.query("SELECT count(*) AS c, COALESCE(SUM(total),0) AS total FROM orders WHERE NOT paid AND status IN ('enviado','entregado')");
    return { ...base, low_stock: low, price_reviews: rev.c, without_photo: nophoto.c, drafts: drafts.c, expired_lots: exp.expired, expiring_lots: exp.soon, expiry_days: s.expiry_alert_days, pending: { orders: pending.c, total: Number(pending.total) } };
  });

  // ---------- Gastos del negocio ----------
  app.get('/expenses', { preHandler: admin }, async (req) => {
    const q = z.object({ from: day.optional(), to: day.optional() }).parse(req.query);
    const { rows } = await db.query(
      `SELECT e.id, e.spent_on, e.concept, e.category, e.amount, u.name AS user_name FROM expenses e LEFT JOIN users u ON u.id=e.created_by
        WHERE ($1::date IS NULL OR e.spent_on >= $1) AND ($2::date IS NULL OR e.spent_on <= $2) ORDER BY e.spent_on DESC, e.id DESC LIMIT 500`, [q.from ?? null, q.to ?? null]);
    return rows.map((r) => ({ ...r, amount: Number(r.amount) }));
  });

  app.post('/expenses', { preHandler: admin }, async (req) => {
    const b = z.object({ spent_on: day.optional(), concept: z.string().trim().min(1, 'Escribe en qué se gastó').max(120), category: z.string().trim().min(1).max(40), amount: z.number().positive().max(100_000_000) }).parse(req.body);
    const { rows } = await db.query('INSERT INTO expenses (spent_on, concept, category, amount, created_by) VALUES (COALESCE($1::date,current_date),$2,$3,$4,$5) RETURNING id',
      [b.spent_on ?? null, b.concept, b.category, b.amount, req.user!.id]);
    return { id: rows[0].id };
  });

  app.delete('/expenses/:id', { preHandler: admin }, async (req) => {
    const id = Number((req.params as any).id);
    const { rows } = await db.query('DELETE FROM expenses WHERE id=$1 RETURNING *', [id]);
    if (!rows.length) throw notFound('Gasto no encontrado');
    await audit(db, req.user!.id, 'borrar_gasto', 'expense', id, rows[0], null);
    return { ok: true };
  });

  // ---------- Clientes (salen de los pedidos, agrupados por celular) ----------
  app.get('/customers', { preHandler: admin }, async () => {
    const { rows } = await db.query(
      `SELECT phone, (array_agg(customer_name ORDER BY created_at DESC))[1] AS name, (array_agg(city ORDER BY created_at DESC))[1] AS city,
              (array_agg(email ORDER BY created_at DESC) FILTER (WHERE email IS NOT NULL))[1] AS email,
              count(*) AS orders, SUM(total) AS total, max(created_at) AS last_order
         FROM orders WHERE status <> 'cancelado' AND phone <> '' GROUP BY phone ORDER BY max(created_at) DESC`);
    return rows.map((r) => ({ ...r, total: Number(r.total) }));
  });

  /** Copia de seguridad de todo en JSON (sin contraseñas ni fotos). */
  app.get('/export', { preHandler: admin }, async (_req, reply) => {
    const out: Record<string, unknown[]> = {};
    for (const t of ['settings', 'categories', 'products', 'product_lots', 'stock_movements', 'suppliers', 'purchases', 'purchase_lines', 'price_history', 'orders', 'order_lines', 'expenses']) {
      const { rows } = await db.query(t === 'products' ? 'SELECT id, slug, name, brand, category_id, presentation, barcode, description, benefits, usage, ingredients, warnings, invima, needs, badges, price, compare_price, markup_pct, ref_cost, avg_cost, stock, featured, active, draft, created_at FROM products ORDER BY id' : `SELECT * FROM ${t}`);
      out[t] = rows;
    }
    reply.header('Content-Disposition', `attachment; filename="girasol-copia-${new Date().toISOString().slice(0, 10)}.json"`);
    return out;
  });
}
