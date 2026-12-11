import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { requirePerm } from '../auth.js';
import { withTx } from '../db.js';
import { applyMoves, checkLotInput, registerPurchaseCost, reverseMoves } from '../stock.js';
import { photoUrl, transferQr } from './store.js';
import {
  SETTING_KEYS, audit, badRequest, cleanName, conflict, getSettings, m2, n, nameKey, notFound, slugify, suggestedPrice,
} from '../util.js';

const admin = requirePerm('*');
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida');

export const NEEDS = ['energia', 'defensas', 'digestion', 'sueno', 'piel', 'articulaciones', 'peso', 'mujer', 'hombre', 'corazon', 'mente', 'detox'] as const;
export const BADGES = ['vegano', 'organico', 'sin_azucar', 'sin_gluten', 'keto', 'sin_lactosa'] as const;

const productBody = z.object({
  name: z.string().trim().min(1, 'Escribe el nombre').max(120),
  brand: z.string().trim().max(60).default(''),
  category_id: z.number().int().positive().nullable().optional(),
  presentation: z.string().trim().max(60).default(''),
  barcode: z.string().trim().max(40).nullable().optional().transform((v) => v || null),
  description: z.string().trim().max(4000).default(''),
  benefits: z.string().trim().max(2000).default(''),
  usage: z.string().trim().max(2000).default(''),
  ingredients: z.string().trim().max(2000).default(''),
  warnings: z.string().trim().max(2000).default(''),
  invima: z.string().trim().max(60).default(''),
  needs: z.array(z.enum(NEEDS)).max(12).default([]),
  badges: z.array(z.enum(BADGES)).max(6).default([]),
  price: z.number().min(0).max(100_000_000),
  compare_price: z.number().min(0).max(100_000_000).nullable().optional(),
  markup_pct: z.number().min(0).max(1000).nullable().optional(),
  featured: z.boolean().default(false),
  active: z.boolean().default(true),
});

const lotBody = z.object({ lot: z.string().trim().max(40).optional().nullable(), expires_on: day.optional().nullable() });

function adminProduct(p: any, s: { default_markup_pct: number; price_rounding: number }) {
  const markup = n(p.markup_pct) ?? s.default_markup_pct;
  const cost = n(p.ref_cost);
  return {
    id: p.id, slug: p.slug, name: p.name, brand: p.brand, category_id: p.category_id, category_name: p.category_name ?? null, presentation: p.presentation,
    barcode: p.barcode, description: p.description, benefits: p.benefits, usage: p.usage, ingredients: p.ingredients, warnings: p.warnings, invima: p.invima,
    needs: p.needs ?? [], badges: p.badges ?? [],
    price: Number(p.price), compare_price: n(p.compare_price), markup_pct: n(p.markup_pct), markup_used: markup,
    ref_cost: cost, avg_cost: n(p.avg_cost), suggested_price: suggestedPrice(cost, markup, s.price_rounding),
    needs_price_review: p.needs_price_review, stock: Number(p.stock), featured: p.featured, active: p.active, draft: p.draft, is_demo: p.is_demo,
    photo: photoUrl({ id: p.id, photo_version: p.photo_version, has_photo: p.has_photo }), sold_30d: Number(p.sold_30d ?? 0),
    next_expiry: p.next_expiry ?? null, lots_count: Number(p.lots_count ?? 0),
  };
}

const SELECT = `SELECT p.*, (p.photo IS NOT NULL) AS has_photo, c.name AS category_name,
  (SELECT COALESCE(SUM(l.qty),0) FROM order_lines l JOIN orders o ON o.id=l.order_id
    WHERE l.product_id=p.id AND o.status<>'cancelado' AND o.created_at > now() - interval '30 days') AS sold_30d,
  (SELECT min(expires_on) FROM product_lots pl WHERE pl.product_id=p.id AND pl.qty>0) AS next_expiry,
  (SELECT count(*) FROM product_lots pl WHERE pl.product_id=p.id AND pl.qty>0) AS lots_count
  FROM products p LEFT JOIN categories c ON c.id=p.category_id`;

async function uniqueSlug(db: any, name: string, exceptId?: number) {
  const base = slugify(name);
  for (let i = 1; ; i++) {
    const slug = i === 1 ? base : `${base}-${i}`;
    const { rows } = await db.query('SELECT 1 FROM products WHERE slug=$1 AND id <> $2', [slug, exceptId ?? 0]);
    if (!rows.length) return slug;
  }
}

/** "omega-3_1000mg IMG.jpg" → "Omega 3 1000mg" */
export function nameFromFile(file: string) {
  const base = file.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[_\-.]+/g, ' ').replace(/\b(img|dsc|photo|foto|whatsapp image|image)\b/gi, ' ')
    .replace(/\s+/g, ' ').trim();
  if (!base || /^\d[\d\s]*$/.test(base)) return '';
  return base.charAt(0).toUpperCase() + base.slice(1);
}

function parsePhoto(dataUrl: string) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m) throw badRequest('La foto debe ser JPG, PNG o WEBP');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 4_000_000) throw badRequest('La foto es muy pesada (máximo 4 MB)');
  return { buf, mime: m[1] };
}

async function freeName(tx: any, wanted: string) {
  const base = cleanName(wanted) || 'Producto nuevo';
  for (let i = 1; ; i++) {
    const name = i === 1 ? base : `${base} (${i})`;
    const { rows } = await tx.query('SELECT 1 FROM products WHERE name_key=$1', [nameKey(name)]);
    if (!rows.length) return name;
  }
}

export default async function catalogRoutes(app: FastifyInstance) {
  const db = app.db;

  // ---------- Categorías ----------
  app.get('/categories', { preHandler: requirePerm('orders.create') }, async () => {
    const { rows } = await db.query(
      'SELECT c.*, (SELECT count(*) FROM products p WHERE p.category_id=c.id) AS count FROM categories c ORDER BY c.sort, c.name');
    return rows;
  });

  const catBody = z.object({ name: z.string().trim().min(1).max(60), icon: z.string().trim().max(20).default('hoja'), sort: z.number().int().optional(), active: z.boolean().optional() });
  app.post('/categories', { preHandler: admin }, async (req) => {
    const b = catBody.parse(req.body);
    const name = cleanName(b.name);
    const { rows: ex } = await db.query('SELECT id FROM categories WHERE name_key=$1', [nameKey(name)]);
    if (ex.length) throw conflict(`Ya existe la categoría ${name}`, 'duplicate');
    const { rows: mx } = await db.query('SELECT COALESCE(max(sort),0)+1 AS s FROM categories');
    const { rows } = await db.query('INSERT INTO categories (name, name_key, slug, icon, sort) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [name, nameKey(name), slugify(name), b.icon, b.sort ?? mx[0].s]);
    return { id: rows[0].id };
  });
  app.patch('/categories/:id', { preHandler: admin }, async (req) => {
    const id = Number((req.params as any).id);
    const b = catBody.partial().parse(req.body);
    const { rows } = await db.query('SELECT * FROM categories WHERE id=$1', [id]);
    if (!rows.length) throw notFound('Categoría no encontrada');
    const c = rows[0];
    const name = b.name ? cleanName(b.name) : c.name;
    await db.query('UPDATE categories SET name=$2, name_key=$3, slug=$4, icon=$5, sort=$6, active=$7 WHERE id=$1',
      [id, name, nameKey(name), name !== c.name ? slugify(name) : c.slug, b.icon ?? c.icon, b.sort ?? c.sort, b.active ?? c.active]);
    return { ok: true };
  });

  // ---------- Productos ----------
  app.get('/products', { preHandler: requirePerm('orders.create') }, async (req) => {
    const s = await getSettings(db);
    const { rows } = await db.query(`${SELECT} ORDER BY p.draft DESC, p.active DESC, p.name`);
    const list = rows.map((p) => adminProduct(p, s));
    if (!req.user!.permissions.includes('*')) return list.map(({ ref_cost, avg_cost, suggested_price, markup_pct, markup_used, ...rest }) => rest);
    return list;
  });

  app.get('/products/:id', { preHandler: admin }, async (req) => {
    const s = await getSettings(db);
    const id = Number((req.params as any).id);
    const { rows } = await db.query(`${SELECT} WHERE p.id=$1`, [id]);
    if (!rows.length) throw notFound('Producto no encontrado');
    const { rows: lots } = await db.query(
      'SELECT id, lot, expires_on, qty, (expires_on < current_date) AS expired FROM product_lots WHERE product_id=$1 AND qty>0 ORDER BY expires_on NULLS LAST, id', [id]);
    return { ...adminProduct(rows[0], s), lots };
  });

  app.post('/products', { preHandler: admin }, async (req) => {
    const b = productBody.extend({
      stock: z.number().int().min(0).max(100000).default(0), cost: z.number().min(0).nullable().optional(),
      lot: z.string().trim().max(40).optional().nullable(), expires_on: day.optional().nullable(),
    }).parse(req.body);
    const name = cleanName(b.name);
    const { rows: ex } = await db.query('SELECT 1 FROM products WHERE name_key=$1', [nameKey(name)]);
    if (ex.length) throw conflict(`Ya existe un producto llamado ${name}`, 'duplicate');
    const id = await withTx(db, async (tx) => {
      const { rows } = await tx.query(
        `INSERT INTO products (slug, name, name_key, brand, category_id, presentation, barcode, description, benefits, usage, ingredients, warnings, invima,
           needs, badges, price, compare_price, markup_pct, featured, active, ref_cost, avg_cost)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$21) RETURNING id`,
        [await uniqueSlug(tx, name), name, nameKey(name), b.brand, b.category_id ?? null, b.presentation, b.barcode, b.description, b.benefits, b.usage,
          b.ingredients, b.warnings, b.invima, b.needs, b.badges, b.price, b.compare_price ?? null, b.markup_pct ?? null, b.featured, b.active, b.cost ?? null],
      );
      const pid = rows[0].id as number;
      if (b.stock > 0) await applyMoves(tx, [{ product_id: pid, qty: b.stock, kind: 'inicial', lot: checkLotInput(b), unit_cost: b.cost ?? null, note: 'Al crear el producto' }], req.user!.id);
      await tx.query("INSERT INTO price_history (product_id, old_price, new_price, reason, created_by) VALUES ($1,NULL,$2,'nuevo',$3)", [pid, b.price, req.user!.id]);
      await audit(tx, req.user!.id, 'crear_producto', 'product', pid, null, { name, price: b.price });
      return pid;
    });
    return { id };
  });

  app.patch('/products/:id', { preHandler: admin }, async (req) => {
    const id = Number((req.params as any).id);
    const b = productBody.partial().extend({ ref_cost: z.number().min(0).nullable().optional(), draft: z.boolean().optional() }).parse(req.body);
    return withTx(db, async (tx) => {
      const { rows } = await tx.query('SELECT * FROM products WHERE id=$1 FOR UPDATE', [id]);
      if (!rows.length) throw notFound('Producto no encontrado');
      const cur = rows[0];
      const name = b.name !== undefined ? cleanName(b.name) : cur.name;
      if (name !== cur.name) {
        const { rows: ex } = await tx.query('SELECT 1 FROM products WHERE name_key=$1 AND id<>$2', [nameKey(name), id]);
        if (ex.length) throw conflict(`Ya existe un producto llamado ${name}`, 'duplicate');
      }
      const v = { ...cur, ...Object.fromEntries(Object.entries(b).filter(([, x]) => x !== undefined)), name };
      if (v.active && !v.draft && Number(v.price) <= 0) throw badRequest('Ponle precio antes de mostrarlo en la tienda', 'no_price');
      const priceChanged = b.price !== undefined && Number(cur.price) !== b.price;
      await tx.query(
        `UPDATE products SET name=$2, name_key=$3, slug=$4, brand=$5, category_id=$6, presentation=$7, barcode=$8, description=$9, benefits=$10, usage=$11,
           ingredients=$12, warnings=$13, invima=$14, needs=$15, badges=$16, price=$17, compare_price=$18, markup_pct=$19, featured=$20, active=$21,
           draft=$22, ref_cost=$23, avg_cost=COALESCE(avg_cost,$23), needs_price_review = CASE WHEN $24 THEN false ELSE needs_price_review END, updated_at=now()
         WHERE id=$1`,
        [id, name, nameKey(name), name !== cur.name ? await uniqueSlug(tx, name, id) : cur.slug, v.brand, v.category_id ?? null, v.presentation, v.barcode ?? null,
          v.description, v.benefits, v.usage, v.ingredients, v.warnings, v.invima, v.needs, v.badges, v.price, v.compare_price ?? null, v.markup_pct ?? null,
          v.featured, v.active, v.draft, v.ref_cost ?? null, priceChanged],
      );
      if (priceChanged) {
        await tx.query("INSERT INTO price_history (product_id, old_price, new_price, reason, created_by) VALUES ($1,$2,$3,'editado',$4)", [id, cur.price, b.price, req.user!.id]);
      }
      await audit(tx, req.user!.id, 'editar_producto', 'product', id, { name: cur.name, price: Number(cur.price) }, b);
      return { ok: true };
    });
  });

  /** Foto del producto (achicada en el celular, como data URL). */
  app.put('/products/:id/photo', { preHandler: admin, bodyLimit: 6_000_000 }, async (req) => {
    const id = Number((req.params as any).id);
    const b = z.object({ data_url: z.string().max(5_500_000).nullable() }).parse(req.body);
    if (b.data_url === null) {
      await db.query('UPDATE products SET photo=NULL, photo_mime=NULL, photo_version=photo_version+1 WHERE id=$1', [id]);
      return { ok: true };
    }
    const { buf, mime } = parsePhoto(b.data_url);
    const { rowCount } = await db.query('UPDATE products SET photo=$2, photo_mime=$3, photo_version=photo_version+1, updated_at=now() WHERE id=$1', [id, buf, mime]);
    if (!rowCount) throw notFound('Producto no encontrado');
    return { ok: true };
  });

  /**
   * Subir fotos sueltas: si el nombre del archivo coincide con un producto sin foto, se le pone; si no, queda un
   * producto "por completar" (oculto en la tienda) con esa foto, para ponerle nombre y precio después.
   */
  app.post('/products/from-photo', { preHandler: admin, bodyLimit: 6_000_000 }, async (req) => {
    const b = z.object({ file_name: z.string().max(200).default(''), data_url: z.string().max(5_500_000) }).parse(req.body);
    const { buf, mime } = parsePhoto(b.data_url);
    const guess = nameFromFile(b.file_name);
    return withTx(db, async (tx) => {
      if (guess) {
        const { rows } = await tx.query('SELECT id, name FROM products WHERE name_key=$1 AND photo IS NULL FOR UPDATE', [nameKey(guess)]);
        if (rows.length) {
          await tx.query('UPDATE products SET photo=$2, photo_mime=$3, photo_version=photo_version+1, updated_at=now() WHERE id=$1', [rows[0].id, buf, mime]);
          return { id: rows[0].id, name: rows[0].name, matched: true };
        }
      }
      const name = await freeName(tx, guess || 'Producto nuevo');
      const { rows } = await tx.query(
        `INSERT INTO products (slug, name, name_key, price, active, draft, photo, photo_mime, photo_version) VALUES ($1,$2,$3,0,false,true,$4,$5,1) RETURNING id`,
        [await uniqueSlug(tx, name), name, nameKey(name), buf, mime]);
      await audit(tx, req.user!.id, 'producto_desde_foto', 'product', rows[0].id, null, { name });
      return { id: rows[0].id, name, matched: false };
    });
  });

  /** Pegar una lista "Nombre – precio" (de Excel o WhatsApp): crea los que no existen como "por completar" y actualiza el precio de los que sí. */
  app.post('/products/bulk', { preHandler: admin }, async (req) => {
    const b = z.object({ items: z.array(z.object({ name: z.string().trim().min(1).max(120), price: z.number().min(0).max(100_000_000).nullable(), category_id: z.number().int().positive().nullable().optional() })).min(1).max(1000) }).parse(req.body);
    return withTx(db, async (tx) => {
      let created = 0, updated = 0;
      for (const it of b.items) {
        const name = cleanName(it.name);
        const { rows } = await tx.query('SELECT id, price FROM products WHERE name_key=$1 FOR UPDATE', [nameKey(name)]);
        if (rows.length) {
          if (it.price !== null && Number(rows[0].price) !== it.price) {
            await tx.query('UPDATE products SET price=$2, updated_at=now() WHERE id=$1', [rows[0].id, it.price]);
            await tx.query("INSERT INTO price_history (product_id, old_price, new_price, reason, created_by) VALUES ($1,$2,$3,'lista',$4)", [rows[0].id, rows[0].price, it.price, req.user!.id]);
            updated++;
          }
          continue;
        }
        await tx.query('INSERT INTO products (slug, name, name_key, price, category_id, active, draft) VALUES ($1,$2,$3,$4,$5,false,true)',
          [await uniqueSlug(tx, name), name, nameKey(name), it.price ?? 0, it.category_id ?? null]);
        created++;
      }
      await audit(tx, req.user!.id, 'lista_productos', 'product', null, null, { created, updated });
      return { created, updated };
    });
  });

  /** Completar un producto subido con foto: nombre, precio, categoría, cantidad con lote/vencimiento, y publicarlo. */
  app.post('/products/:id/publish', { preHandler: admin }, async (req) => {
    const id = Number((req.params as any).id);
    const b = z.object({
      name: z.string().trim().min(1).max(120), price: z.number().positive('Ponle precio'), category_id: z.number().int().positive().nullable().optional(),
      brand: z.string().trim().max(60).optional(), presentation: z.string().trim().max(60).optional(),
      qty: z.number().int().min(0).max(100000).default(0), cost: z.number().min(0).nullable().optional(),
      lot: z.string().trim().max(40).optional().nullable(), expires_on: day.optional().nullable(), publish: z.boolean().default(true),
    }).parse(req.body);
    return withTx(db, async (tx) => {
      const { rows } = await tx.query('SELECT * FROM products WHERE id=$1 FOR UPDATE', [id]);
      if (!rows.length) throw notFound('Producto no encontrado');
      const cur = rows[0];
      const name = cleanName(b.name);
      const { rows: ex } = await tx.query('SELECT 1 FROM products WHERE name_key=$1 AND id<>$2', [nameKey(name), id]);
      if (ex.length) throw conflict(`Ya existe un producto llamado ${name}`, 'duplicate');
      await tx.query(
        `UPDATE products SET name=$2, name_key=$3, slug=$4, price=$5, category_id=COALESCE($6, category_id), brand=COALESCE($7, brand),
           presentation=COALESCE($8, presentation), ref_cost=COALESCE($9, ref_cost), avg_cost=COALESCE(avg_cost, $9), draft=NOT $10, active=$10, updated_at=now()
         WHERE id=$1`,
        [id, name, nameKey(name), name !== cur.name ? await uniqueSlug(tx, name, id) : cur.slug, b.price, b.category_id ?? null, b.brand ?? null,
          b.presentation ?? null, b.cost ?? null, b.publish]);
      if (Number(cur.price) !== b.price) {
        await tx.query("INSERT INTO price_history (product_id, old_price, new_price, reason, created_by) VALUES ($1,$2,$3,'nuevo',$4)", [id, Number(cur.price) || null, b.price, req.user!.id]);
      }
      if (b.qty > 0) await applyMoves(tx, [{ product_id: id, qty: b.qty, kind: 'inicial', lot: checkLotInput(b), unit_cost: b.cost ?? null, note: 'Al publicar' }], req.user!.id);
      return { ok: true };
    });
  });

  /** Quitar los productos de ejemplo: se borran los que nunca se movieron; los que ya se vendieron se ocultan. */
  app.post('/products/remove-demo', { preHandler: admin }, async (req) => withTx(db, async (tx) => {
    const { rows } = await tx.query(
      `SELECT p.id, (EXISTS (SELECT 1 FROM stock_movements WHERE product_id=p.id) OR EXISTS (SELECT 1 FROM order_lines WHERE product_id=p.id)
          OR EXISTS (SELECT 1 FROM purchase_lines WHERE product_id=p.id)) AS used
         FROM products p WHERE p.is_demo FOR UPDATE`);
    const del = rows.filter((r) => !r.used).map((r) => r.id);
    const hide = rows.filter((r) => r.used).map((r) => r.id);
    if (del.length) {
      await tx.query('DELETE FROM price_history WHERE product_id = ANY($1)', [del]);
      await tx.query('DELETE FROM product_lots WHERE product_id = ANY($1)', [del]);
      await tx.query('DELETE FROM products WHERE id = ANY($1)', [del]);
    }
    if (hide.length) await tx.query('UPDATE products SET active=false, featured=false, is_demo=false WHERE id = ANY($1)', [hide]);
    await audit(tx, req.user!.id, 'quitar_ejemplos', 'product', null, null, { borrados: del.length, ocultos: hide.length });
    return { deleted: del.length, hidden: hide.length };
  }));

  /** Borrar un producto "por completar" que se subió por error (solo si nunca se movió). */
  app.delete('/products/:id', { preHandler: admin }, async (req) => {
    const id = Number((req.params as any).id);
    return withTx(db, async (tx) => {
      const { rows } = await tx.query('SELECT draft, name FROM products WHERE id=$1 FOR UPDATE', [id]);
      if (!rows.length) throw notFound('Producto no encontrado');
      const { rows: used } = await tx.query(
        `SELECT (SELECT count(*) FROM stock_movements WHERE product_id=$1) + (SELECT count(*) FROM order_lines WHERE product_id=$1)
          + (SELECT count(*) FROM purchase_lines WHERE product_id=$1) AS c`, [id]);
      if (Number(used[0].c) > 0) throw conflict('Este producto ya tiene movimientos: en vez de borrarlo, ocúltalo de la tienda.', 'in_use');
      await tx.query('DELETE FROM price_history WHERE product_id=$1', [id]);
      await tx.query('DELETE FROM product_lots WHERE product_id=$1', [id]);
      await tx.query('DELETE FROM products WHERE id=$1', [id]);
      await audit(tx, req.user!.id, 'borrar_producto', 'product', id, { name: rows[0].name }, null);
      return { ok: true };
    });
  });

  app.post('/products/:id/price-review', { preHandler: admin }, async (req) => {
    const id = Number((req.params as any).id);
    const b = z.object({ action: z.enum(['apply', 'keep']), price: z.number().min(0).optional() }).parse(req.body);
    const s = await getSettings(db);
    return withTx(db, async (tx) => {
      const { rows } = await tx.query('SELECT * FROM products WHERE id=$1 FOR UPDATE', [id]);
      if (!rows.length) throw notFound('Producto no encontrado');
      const p = rows[0];
      if (b.action === 'apply') {
        const sug = b.price ?? suggestedPrice(n(p.ref_cost), n(p.markup_pct) ?? s.default_markup_pct, s.price_rounding);
        if (sug === null) throw badRequest('Este producto no tiene costo todavía');
        await tx.query('UPDATE products SET price=$2, needs_price_review=false, updated_at=now() WHERE id=$1', [id, sug]);
        await tx.query("INSERT INTO price_history (product_id, old_price, new_price, reason, created_by) VALUES ($1,$2,$3,'sugerido',$4)", [id, p.price, sug, req.user!.id]);
      } else {
        await tx.query('UPDATE products SET needs_price_review=false WHERE id=$1', [id]);
      }
      return { ok: true };
    });
  });

  /**
   * Contar: deja la cantidad real de cada lote (y agrega lotes nuevos). Queda anotado como conteo.
   * lots: [{ id, qty }] para los que ya existen, [{ lot, expires_on, qty }] para nuevos.
   */
  app.post('/products/:id/count', { preHandler: admin }, async (req) => {
    const id = Number((req.params as any).id);
    const b = z.object({
      lots: z.array(z.object({ id: z.number().int().positive().optional(), qty: z.number().int().min(0).max(100000) }).merge(lotBody)).max(50),
      note: z.string().trim().max(200).optional(),
    }).parse(req.body);
    return withTx(db, async (tx) => {
      const { rows: lots } = await tx.query('SELECT id, qty FROM product_lots WHERE product_id=$1', [id]);
      const byId = new Map(lots.map((l) => [l.id, Number(l.qty)]));
      const moves = [];
      for (const l of b.lots) {
        if (l.id) {
          if (!byId.has(l.id)) throw notFound('Lote no encontrado');
          const diff = l.qty - byId.get(l.id)!;
          if (diff) moves.push({ product_id: id, lot_id: l.id, qty: diff, kind: 'ajuste' as const, note: b.note || 'Conteo' });
        } else if (l.qty > 0) {
          moves.push({ product_id: id, lot: checkLotInput(l), qty: l.qty, kind: 'ajuste' as const, note: b.note || 'Conteo' });
        }
      }
      if (moves.length) await applyMoves(tx, moves, req.user!.id);
      return { ok: true, changes: moves.length };
    });
  });

  /** Dar de baja un lote (vencido, dañado): sale del inventario y queda anotado. */
  app.post('/products/:id/lots/:lot/discard', { preHandler: admin }, async (req) => {
    const id = Number((req.params as any).id);
    const lotId = Number((req.params as any).lot);
    const b = z.object({ qty: z.number().int().positive().optional(), reason: z.string().trim().max(200).default('Vencido') }).parse(req.body);
    return withTx(db, async (tx) => {
      const { rows } = await tx.query('SELECT qty FROM product_lots WHERE id=$1 AND product_id=$2 FOR UPDATE', [lotId, id]);
      if (!rows.length) throw notFound('Lote no encontrado');
      const qty = b.qty ?? Number(rows[0].qty);
      if (qty > 0) await applyMoves(tx, [{ product_id: id, lot_id: lotId, qty: -qty, kind: 'baja', note: b.reason }], req.user!.id);
      return { ok: true };
    });
  });

  /** Lotes que vencen pronto o ya vencieron (con existencia). */
  app.get('/expiring', { preHandler: admin }, async (req) => {
    const s = await getSettings(db);
    const days = Number((req.query as any).days ?? s.expiry_alert_days);
    const { rows } = await db.query(
      `SELECT l.id AS lot_id, l.lot, l.expires_on, l.qty, (l.expires_on - current_date) AS days_left, p.id, p.name, p.brand, p.price
         FROM product_lots l JOIN products p ON p.id=l.product_id
        WHERE l.qty>0 AND l.expires_on IS NOT NULL AND l.expires_on <= current_date + $1::int ORDER BY l.expires_on, p.name`, [days]);
    return rows.map((r) => ({ ...r, price: Number(r.price) }));
  });

  app.get('/products/:id/history', { preHandler: admin }, async (req) => {
    const id = Number((req.params as any).id);
    const { rows } = await db.query(
      `SELECT m.id, m.created_at, m.qty, m.kind, m.unit_cost, m.note, m.stock_after, m.ref_type, m.ref_id, u.name AS user_name,
              o.number AS order_number, o.customer_name, pu.campaign, s.name AS supplier_name, pl.lot, pl.expires_on
         FROM stock_movements m LEFT JOIN users u ON u.id=m.created_by
         LEFT JOIN product_lots pl ON pl.id=m.lot_id
         LEFT JOIN orders o ON m.ref_type='order' AND o.id=m.ref_id
         LEFT JOIN purchases pu ON m.ref_type='purchase' AND pu.id=m.ref_id
         LEFT JOIN suppliers s ON s.id=pu.supplier_id
        WHERE m.product_id=$1 ORDER BY m.id DESC LIMIT 300`, [id]);
    const { rows: prices } = await db.query(
      'SELECT h.created_at, h.old_price, h.new_price, h.reason, u.name AS user_name FROM price_history h LEFT JOIN users u ON u.id=h.created_by WHERE h.product_id=$1 ORDER BY h.id DESC LIMIT 50', [id]);
    return { movements: rows.map((r) => ({ ...r, unit_cost: n(r.unit_cost) })), prices: prices.map((p) => ({ ...p, old_price: n(p.old_price), new_price: Number(p.new_price) })) };
  });

  // ---------- Proveedores (marcas / distribuidoras) ----------
  app.get('/suppliers', { preHandler: admin }, async () => {
    const { rows } = await db.query(
      `SELECT s.*, (SELECT count(*) FROM purchases p WHERE p.supplier_id=s.id AND NOT p.voided) AS purchases,
              (SELECT COALESCE(SUM(total),0) FROM purchases p WHERE p.supplier_id=s.id AND NOT p.voided) AS total
         FROM suppliers s ORDER BY s.active DESC, s.name`);
    return rows.map((r) => ({ ...r, total: Number(r.total) }));
  });

  app.post('/suppliers', { preHandler: admin }, async (req) => {
    const b = z.object({ name: z.string().trim().min(1).max(60), phone: z.string().trim().max(20).optional(), notes: z.string().trim().max(300).optional() }).parse(req.body);
    const name = cleanName(b.name);
    const { rows: ex } = await db.query('SELECT id FROM suppliers WHERE name_key=$1', [nameKey(name)]);
    if (ex.length) throw conflict(`Ya existe ${name}`, 'duplicate', { id: ex[0].id });
    const { rows } = await db.query('INSERT INTO suppliers (name, name_key, phone, notes) VALUES ($1,$2,$3,$4) RETURNING id', [name, nameKey(name), b.phone || null, b.notes || null]);
    return { id: rows[0].id };
  });

  app.patch('/suppliers/:id', { preHandler: admin }, async (req) => {
    const id = Number((req.params as any).id);
    const b = z.object({ name: z.string().trim().min(1).max(60).optional(), phone: z.string().trim().max(20).nullable().optional(), notes: z.string().trim().max(300).nullable().optional(), active: z.boolean().optional() }).parse(req.body);
    const { rows } = await db.query('SELECT * FROM suppliers WHERE id=$1', [id]);
    if (!rows.length) throw notFound('Proveedor no encontrado');
    const name = b.name ? cleanName(b.name) : rows[0].name;
    await db.query('UPDATE suppliers SET name=$2, name_key=$3, phone=$4, notes=$5, active=$6 WHERE id=$1',
      [id, name, nameKey(name), b.phone !== undefined ? b.phone : rows[0].phone, b.notes !== undefined ? b.notes : rows[0].notes, b.active ?? rows[0].active]);
    return { ok: true };
  });

  // ---------- Entradas de mercancía (facturas de proveedor, con lote y vencimiento) ----------
  app.get('/purchases', { preHandler: admin }, async () => {
    const { rows } = await db.query(
      `SELECT p.id, p.purchased_on, p.campaign, p.total, p.notes, p.voided, s.name AS supplier_name, u.name AS user_name,
              (SELECT SUM(qty) FROM purchase_lines l WHERE l.purchase_id=p.id) AS units
         FROM purchases p JOIN suppliers s ON s.id=p.supplier_id JOIN users u ON u.id=p.created_by ORDER BY p.purchased_on DESC, p.id DESC LIMIT 200`);
    return rows.map((r) => ({ ...r, total: Number(r.total), units: Number(r.units ?? 0) }));
  });

  app.get('/purchases/:id', { preHandler: admin }, async (req) => {
    const id = Number((req.params as any).id);
    const { rows } = await db.query(
      'SELECT p.*, s.name AS supplier_name, u.name AS user_name FROM purchases p JOIN suppliers s ON s.id=p.supplier_id JOIN users u ON u.id=p.created_by WHERE p.id=$1', [id]);
    if (!rows.length) throw notFound('Compra no encontrada');
    const { rows: lines } = await db.query('SELECT l.*, pr.name, pr.brand, pr.presentation FROM purchase_lines l JOIN products pr ON pr.id=l.product_id WHERE l.purchase_id=$1 ORDER BY l.id', [id]);
    return { ...rows[0], total: Number(rows[0].total), lines: lines.map((l) => ({ ...l, unit_cost: Number(l.unit_cost) })) };
  });

  app.post('/purchases', { preHandler: admin }, async (req) => {
    const b = z.object({
      supplier_id: z.number().int().positive(),
      purchased_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      campaign: z.string().trim().max(40).optional(),
      notes: z.string().trim().max(300).optional(),
      lines: z.array(z.object({ product_id: z.number().int().positive(), qty: z.number().int().min(1).max(10000), unit_cost: z.number().min(0).max(100_000_000) }).merge(lotBody)).min(1).max(300),
    }).parse(req.body);
    const s = await getSettings(db);
    return withTx(db, async (tx) => {
      const total = m2(b.lines.reduce((a, l) => a + l.qty * l.unit_cost, 0));
      const { rows } = await tx.query(
        'INSERT INTO purchases (supplier_id, purchased_on, campaign, total, notes, created_by) VALUES ($1,COALESCE($2::date,current_date),$3,$4,$5,$6) RETURNING id',
        [b.supplier_id, b.purchased_on ?? null, b.campaign || null, total, b.notes || null, req.user!.id]);
      const pid = rows[0].id as number;
      for (const l of b.lines) {
        const lot = checkLotInput(l);
        await tx.query('INSERT INTO purchase_lines (purchase_id, product_id, qty, unit_cost, lot, expires_on) VALUES ($1,$2,$3,$4,$5,$6)', [pid, l.product_id, l.qty, l.unit_cost, lot.lot, lot.expires_on]);
        await registerPurchaseCost(tx, l.product_id, l.qty, l.unit_cost, s);
        await applyMoves(tx, [{ product_id: l.product_id, qty: l.qty, kind: 'compra', lot, ref_type: 'purchase', ref_id: pid, unit_cost: l.unit_cost }], req.user!.id);
      }
      await audit(tx, req.user!.id, 'crear_compra', 'purchase', pid, null, { total });
      const { rows: rev } = await tx.query(
        'SELECT DISTINCT p.id FROM products p JOIN purchase_lines l ON l.product_id=p.id WHERE l.purchase_id=$1 AND p.needs_price_review', [pid]);
      return { id: pid, total, price_reviews: rev.map((r) => r.id) };
    });
  });

  /** Anular una entrada mal registrada: las unidades salen del inventario (si ya se vendieron, no se puede). */
  app.post('/purchases/:id/void', { preHandler: admin }, async (req) => {
    const id = Number((req.params as any).id);
    return withTx(db, async (tx) => {
      const { rows } = await tx.query('SELECT * FROM purchases WHERE id=$1 FOR UPDATE', [id]);
      if (!rows.length) throw notFound('Compra no encontrada');
      if (rows[0].voided) throw conflict('Esta compra ya estaba anulada');
      await reverseMoves(tx, 'purchase', id, 'compra', 'anulacion_compra', req.user!.id);
      await tx.query('UPDATE purchases SET voided=true, voided_at=now() WHERE id=$1', [id]);
      await audit(tx, req.user!.id, 'anular_compra', 'purchase', id, null, null);
      return { ok: true };
    });
  });

  // ---------- Configuración ----------
  app.get('/settings', { preHandler: admin }, async () => ({ ...(await getSettings(db)), transfer_qr: await transferQr(db) }));

  /** QR para pagos por transferencia (imagen achicada en el celular, como data URL). null lo quita. */
  app.put('/settings/transfer-qr', { preHandler: admin, bodyLimit: 6_000_000 }, async (req) => {
    const b = z.object({ data_url: z.string().max(5_500_000).nullable() }).parse(req.body);
    if (b.data_url === null) await db.query(`DELETE FROM store_assets WHERE key='transfer_qr'`);
    else {
      const { buf, mime } = parsePhoto(b.data_url);
      await db.query(`INSERT INTO store_assets (key, data, mime) VALUES ('transfer_qr', $1, $2)
        ON CONFLICT (key) DO UPDATE SET data=EXCLUDED.data, mime=EXCLUDED.mime, version=store_assets.version+1, updated_at=now()`, [buf, mime]);
    }
    await audit(db, req.user!.id, 'cambiar_qr', 'settings', null, null, { removed: b.data_url === null });
    return { transfer_qr: await transferQr(db) };
  });

  app.put('/settings', { preHandler: admin }, async (req) => {
    const money = z.number().min(0).max(10_000_000);
    const b = z.object({
      default_markup_pct: z.number().min(0).max(1000).optional(),
      price_rounding: z.number().int().min(1).max(100000).optional(),
      store_open: z.boolean().optional(),
      store_whatsapp: z.string().trim().max(20).optional(),
      store_local_city: z.string().trim().min(2).max(60).optional(),
      store_address: z.string().trim().max(200).optional(),
      store_hours: z.string().trim().max(200).optional(),
      bogota_rates: z.record(z.string().trim().min(1).max(60), money).optional(),
      free_local_from: money.optional(),
      pickup_enabled: z.boolean().optional(),
      national_main_rate: money.optional(),
      national_other_rate: money.optional(),
      free_national_from: money.optional(),
      national_cod: z.boolean().optional(),
      bank_info: z.string().trim().max(500).optional(),
      announcement: z.string().trim().max(160).optional(),
      hero_title: z.string().trim().max(80).optional(),
      hero_text: z.string().trim().max(300).optional(),
      about_text: z.string().trim().max(3000).optional(),
      instagram: z.string().trim().max(60).optional(),
      facebook: z.string().trim().max(120).optional(),
      tiktok: z.string().trim().max(60).optional(),
      low_stock: z.number().int().min(0).max(1000).optional(),
      expiry_alert_days: z.number().int().min(1).max(365).optional(),
    }).parse(req.body);
    for (const k of SETTING_KEYS) {
      const v = (b as any)[k];
      if (v !== undefined) await db.query('INSERT INTO settings (key, value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value', [k, JSON.stringify(v)]);
    }
    await audit(db, req.user!.id, 'configuracion', 'settings', null, null, b);
    return getSettings(db);
  });
}
