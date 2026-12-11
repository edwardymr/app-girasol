import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { can, requirePerm } from '../auth.js';
import { withTx } from '../db.js';
import { createOrder, loadOrder, orderText, STATUS_FLOW } from '../orders.js';
import { reverseMoves } from '../stock.js';
import { audit, badRequest, cleanName, cleanPhone, conflict, getSettings, notFound } from '../util.js';

export default async function orderRoutes(app: FastifyInstance) {
  const db = app.db;

  app.get('/orders', { preHandler: requirePerm('orders.view') }, async (req) => {
    const q = z.object({ status: z.string().optional(), q: z.string().optional(), unpaid: z.string().optional() }).parse(req.query);
    const where: string[] = [];
    const args: unknown[] = [];
    if (q.status === 'abiertos') where.push("o.status IN ('nuevo','confirmado','enviado')");
    else if (q.status) { args.push(q.status); where.push(`o.status=$${args.length}`); }
    if (q.unpaid) where.push("NOT o.paid AND o.status <> 'cancelado'");
    if (q.q?.trim()) {
      args.push(`%${q.q.trim()}%`);
      where.push(`(o.customer_name ILIKE $${args.length} OR o.phone LIKE $${args.length} OR o.number::text = trim($${args.length}, '%#'))`);
    }
    const { rows } = await db.query(
      `SELECT o.id, o.number, o.status, o.source, o.delivery_type, o.zone, o.customer_name, o.phone, o.city, o.is_local, o.payment_method, o.total, o.paid, o.created_at,
              (SELECT string_agg(l.qty || ' × ' || l.name, ', ' ORDER BY l.id) FROM order_lines l WHERE l.order_id=o.id) AS items
         FROM orders o ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY o.created_at DESC LIMIT 300`, args);
    const { rows: counts } = await db.query("SELECT status, count(*) AS c FROM orders GROUP BY status");
    return { orders: rows.map((r) => ({ ...r, total: Number(r.total) })), counts: Object.fromEntries(counts.map((c) => [c.status, c.c])) };
  });

  app.get('/orders/:id', { preHandler: requirePerm('orders.view') }, async (req) => {
    const o = await loadOrder(db, 'id', Number((req.params as any).id));
    if (!o) throw notFound('Pedido no encontrado');
    const { rows: prev } = await db.query("SELECT count(*) AS c FROM orders WHERE phone=$1 AND id<>$2 AND status<>'cancelado'", [o.phone, o.id]);
    const out: any = { ...o, text: orderText(o), previous_orders: prev[0].c };
    delete out.ip;
    if (!can(req.user, '*')) { delete out.cost_total; out.lines = out.lines.map(({ unit_cost, ...l }: any) => l); }
    return out;
  });

  /** Venta en el local (mostrador) o pedido que llega por WhatsApp/Instagram: se registra a mano y descuenta inventario igual. */
  app.post('/orders', { preHandler: requirePerm('orders.create') }, async (req) => {
    const b = z.object({
      source: z.enum(['local', 'whatsapp', 'instagram', 'otro']).default('local'),
      delivery_type: z.enum(['mostrador', 'domicilio', 'recoger', 'nacional']).default('mostrador'),
      customer_name: z.string().trim().max(80).default(''),
      phone: z.string().trim().max(20).default(''),
      email: z.string().trim().max(120).optional().nullable(),
      document: z.string().trim().max(20).optional().nullable(),
      address: z.string().trim().max(200).default(''),
      zone: z.string().trim().max(60).optional().nullable(),
      city: z.string().trim().max(60).default(''),
      payment_method: z.enum(['contraentrega', 'transferencia', 'efectivo']),
      items: z.array(z.object({ product_id: z.number().int().positive(), qty: z.number().int().min(1).max(1000) })).min(1),
      discount: z.number().min(0).default(0),
      shipping: z.number().min(0).nullable().optional(),
      customer_note: z.string().trim().max(300).optional().nullable(),
      status: z.enum(['nuevo', 'confirmado', 'entregado']).optional(),
      paid: z.boolean().optional(),
    }).parse(req.body);
    const counter = b.delivery_type === 'mostrador';
    if (!counter && !b.customer_name) throw badRequest('Escribe el nombre del cliente');
    const s = await getSettings(db);
    const status = b.status ?? (counter ? 'entregado' : 'confirmado');
    const paid = b.paid ?? counter;
    return withTx(db, async (tx) => {
      const o = await createOrder(tx, {
        ...b, phone: cleanPhone(b.phone), customer_name: cleanName(b.customer_name) || 'Cliente del local', city: cleanName(b.city), address: cleanName(b.address),
        shipping: b.shipping ?? (b.delivery_type === 'domicilio' && !b.zone ? 0 : b.delivery_type === 'nacional' && !b.city ? 0 : null),
      }, s, req.user!.id);
      await tx.query(
        `UPDATE orders SET status=$2, paid=$3, paid_at=CASE WHEN $3 THEN now() END, confirmed_at=now(),
           delivered_at=CASE WHEN $2='entregado' THEN now() END WHERE id=$1`, [o.id, status, paid]);
      await audit(tx, req.user!.id, 'crear_pedido', 'order', o.id, null, { number: o.number, total: o.total });
      return { id: o.id, number: o.number, total: o.total };
    });
  });

  /** Cambiar el estado. Al cancelar, las unidades vuelven al inventario. */
  app.post('/orders/:id/status', { preHandler: requirePerm('orders.update') }, async (req) => {
    const id = Number((req.params as any).id);
    const b = z.object({ status: z.enum(['nuevo', 'confirmado', 'enviado', 'entregado', 'cancelado']), paid: z.boolean().optional(), tracking: z.string().trim().max(80).optional() }).parse(req.body);
    return withTx(db, async (tx) => {
      const { rows } = await tx.query('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [id]);
      if (!rows.length) throw notFound('Pedido no encontrado');
      const o = rows[0];
      if (o.status !== b.status && !STATUS_FLOW[o.status].includes(b.status)) {
        throw conflict(o.status === 'cancelado' ? 'Este pedido está cancelado. Haz uno nuevo.' : `No se puede pasar de ${o.status} a ${b.status}`, 'bad_status');
      }
      if (b.status === 'cancelado' && o.status !== 'cancelado') {
        await reverseMoves(tx, 'order', id, 'venta', 'devolucion_venta', req.user!.id, o.status === 'entregado' ? 'Devolución' : 'Pedido cancelado');
      }
      const stamp: Record<string, string> = { confirmado: 'confirmed_at', enviado: 'shipped_at', entregado: 'delivered_at', cancelado: 'cancelled_at' };
      const col = stamp[b.status];
      const paid = b.status === 'cancelado' ? false : b.paid ?? o.paid;
      await tx.query(
        `UPDATE orders SET status=$2, paid=$3, paid_at = CASE WHEN $3 AND NOT paid THEN now() WHEN NOT $3 THEN NULL ELSE paid_at END,
           tracking=COALESCE($4, tracking), updated_at=now() ${col ? `, ${col}=COALESCE(${col}, now())` : ''} WHERE id=$1`,
        [id, b.status, paid, b.tracking || null]);
      await audit(tx, req.user!.id, 'estado_pedido', 'order', id, { status: o.status, paid: o.paid }, b);
      return { ok: true };
    });
  });

  app.patch('/orders/:id', { preHandler: requirePerm('orders.update') }, async (req) => {
    const id = Number((req.params as any).id);
    const b = z.object({
      paid: z.boolean().optional(), tracking: z.string().trim().max(80).nullable().optional(), internal_note: z.string().trim().max(500).nullable().optional(),
      address: z.string().trim().max(200).optional(), phone: z.string().trim().max(20).optional(),
    }).parse(req.body);
    const { rows } = await db.query('SELECT status, paid FROM orders WHERE id=$1', [id]);
    if (!rows.length) throw notFound('Pedido no encontrado');
    if (b.paid && rows[0].status === 'cancelado') throw badRequest('El pedido está cancelado');
    await db.query(
      `UPDATE orders SET paid=COALESCE($2,paid), paid_at = CASE WHEN $2 IS TRUE AND NOT paid THEN now() WHEN $2 IS FALSE THEN NULL ELSE paid_at END,
         tracking = CASE WHEN $3::boolean THEN $4 ELSE tracking END, internal_note = CASE WHEN $5::boolean THEN $6 ELSE internal_note END,
         address=COALESCE($7,address), phone=COALESCE($8,phone), updated_at=now() WHERE id=$1`,
      [id, b.paid ?? null, b.tracking !== undefined, b.tracking ?? null, b.internal_note !== undefined, b.internal_note ?? null, b.address ?? null, b.phone ? cleanPhone(b.phone) : null]);
    await audit(db, req.user!.id, 'editar_pedido', 'order', id, null, b);
    return { ok: true };
  });
}
