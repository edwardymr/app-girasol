import type { Tx } from './db.js';
import { badRequest, conflict, n, notFound, suggestedPrice, type Settings } from './util.js';

export type MovementKind = 'inicial' | 'compra' | 'venta' | 'anulacion_compra' | 'devolucion_venta' | 'ajuste' | 'baja';

export interface Move {
  product_id: number;
  qty: number; // con signo
  kind: MovementKind;
  /** Lote exacto (entradas y salidas). */
  lot_id?: number | null;
  /** Entrada a un lote por número y vencimiento (se crea si no existe). Sin lot_id ni lot: "sin lote". */
  lot?: { lot: string; expires_on: string | null } | null;
  ref_type?: string | null;
  ref_id?: number | null;
  unit_cost?: number | null;
  note?: string | null;
}

async function findOrCreateLot(tx: Tx, productId: number, lot: string, expires: string | null): Promise<number> {
  const { rows } = await tx.query(
    `SELECT id FROM product_lots WHERE product_id=$1 AND lot=$2 AND COALESCE(expires_on,'9999-12-31'::date)=COALESCE($3::date,'9999-12-31'::date) FOR UPDATE`,
    [productId, lot, expires]);
  if (rows.length) return rows[0].id;
  const ins = await tx.query('INSERT INTO product_lots (product_id, lot, expires_on) VALUES ($1,$2,$3) RETURNING id', [productId, lot, expires]);
  return ins.rows[0].id;
}

/**
 * Aplica movimientos de inventario en la transacción. Bloquea los productos en orden de id, verifica que ninguno
 * quede en negativo, reparte las salidas sin lote por el que vence primero (primero los no vencidos),
 * actualiza lotes y existencia y anota el libro (un renglón por lote).
 */
export async function applyMoves(tx: Tx, moves: Move[], userId: number | null) {
  const ids = [...new Set(moves.map((m) => m.product_id))].sort((a, b) => a - b);
  const stock = new Map<number, { name: string; stock: number }>();
  for (const id of ids) {
    const { rows } = await tx.query('SELECT id, name, stock FROM products WHERE id=$1 FOR UPDATE', [id]);
    if (!rows.length) throw notFound('Producto no encontrado');
    stock.set(id, { name: rows[0].name, stock: Number(rows[0].stock) });
  }
  const net = new Map<number, number>();
  for (const m of moves) net.set(m.product_id, (net.get(m.product_id) ?? 0) + m.qty);
  const short = [...net].filter(([id, d]) => stock.get(id)!.stock + d < 0)
    .map(([id, d]) => ({ product_id: id, name: stock.get(id)!.name, available: stock.get(id)!.stock, requested: -d }));
  if (short.length) {
    const s = short[0];
    throw conflict(
      short.length === 1
        ? s.available === 0 ? `${s.name} está agotado.` : `De ${s.name} solo quedan ${s.available}.`
        : `No alcanza el inventario de ${short.map((x) => x.name).join(', ')}.`,
      'insufficient_stock', { shortages: short },
    );
  }
  // Entradas primero (así una corrección que mueve de un lote a otro no se queda sin existencia en medio)
  const ordered = [...moves].sort((a, b) => Number(b.qty > 0) - Number(a.qty > 0));
  for (const m of ordered) {
    if (m.qty === 0) continue;
    const cur = stock.get(m.product_id)!;
    const parts: { lot_id: number; qty: number }[] = [];
    if (m.qty > 0) {
      const lotId = m.lot_id ?? await findOrCreateLot(tx, m.product_id, (m.lot?.lot ?? '').trim(), m.lot?.expires_on || null);
      parts.push({ lot_id: lotId, qty: m.qty });
    } else if (m.lot_id) {
      const { rows } = await tx.query('SELECT qty FROM product_lots WHERE id=$1 AND product_id=$2 FOR UPDATE', [m.lot_id, m.product_id]);
      if (!rows.length) throw notFound('Lote no encontrado');
      if (Number(rows[0].qty) + m.qty < 0) throw conflict(`De ese lote de ${cur.name} solo quedan ${rows[0].qty}.`, 'insufficient_stock');
      parts.push({ lot_id: m.lot_id, qty: m.qty });
    } else {
      const { rows: lots } = await tx.query(
        `SELECT id, qty FROM product_lots WHERE product_id=$1 AND qty > 0
          ORDER BY (expires_on IS NOT NULL AND expires_on < current_date), expires_on NULLS LAST, id FOR UPDATE`, [m.product_id]);
      let left = -m.qty;
      for (const l of lots) {
        if (!left) break;
        const take = Math.min(left, Number(l.qty));
        parts.push({ lot_id: l.id, qty: -take });
        left -= take;
      }
      if (left > 0) throw conflict(`El inventario de ${cur.name} no cuadra con sus lotes. Haz un conteo.`, 'lots_mismatch');
    }
    for (const p of parts) {
      cur.stock += p.qty;
      await tx.query('UPDATE product_lots SET qty = qty + $2 WHERE id=$1', [p.lot_id, p.qty]);
      await tx.query(
        `INSERT INTO stock_movements (product_id, lot_id, qty, kind, ref_type, ref_id, unit_cost, note, stock_after, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [m.product_id, p.lot_id, p.qty, m.kind, m.ref_type ?? null, m.ref_id ?? null, m.unit_cost ?? null, m.note ?? null, cur.stock, userId],
      );
    }
  }
  for (const [id, d] of net) if (d !== 0) await tx.query('UPDATE products SET stock = stock + $2, updated_at=now() WHERE id=$1', [id, d]);
}

/** Devuelve lo que salió con una referencia (pedido cancelado, compra anulada) a los mismos lotes. */
export async function reverseMoves(tx: Tx, refType: string, refId: number, kind: MovementKind, newKind: MovementKind, userId: number | null, note?: string) {
  const { rows } = await tx.query(
    `SELECT product_id, lot_id, SUM(qty)::int AS qty, MAX(unit_cost) AS unit_cost FROM stock_movements
      WHERE ref_type=$1 AND ref_id=$2 AND kind=$3 GROUP BY product_id, lot_id`, [refType, refId, kind]);
  await applyMoves(tx, rows.filter((r) => r.qty !== 0).map((r) => ({
    product_id: r.product_id, lot_id: r.lot_id, qty: -r.qty, kind: newKind, ref_type: refType, ref_id: refId, unit_cost: n(r.unit_cost), note: note ?? null,
  })), userId);
}

export function checkLotInput(l: { lot?: string | null; expires_on?: string | null }) {
  if (l.expires_on && !/^\d{4}-\d{2}-\d{2}$/.test(l.expires_on)) throw badRequest('Fecha de vencimiento inválida');
  return { lot: (l.lot ?? '').trim().toUpperCase(), expires_on: l.expires_on || null };
}

/**
 * Entrada por compra: costo promedio ponderado y último costo. Si el precio sugerido es distinto del de la tienda,
 * el producto queda "por revisar": el precio NUNCA cambia solo. Llamar ANTES de aplicar el movimiento de la compra.
 */
export async function registerPurchaseCost(tx: Tx, productId: number, qty: number, unitCost: number, settings: Settings) {
  const { rows } = await tx.query('SELECT stock, avg_cost, price, markup_pct FROM products WHERE id=$1 FOR UPDATE', [productId]);
  const p = rows[0];
  const stock = Number(p.stock);
  const prevAvg = n(p.avg_cost);
  const avg = prevAvg === null || stock <= 0 ? unitCost : (stock * prevAvg + qty * unitCost) / (stock + qty);
  const markup = n(p.markup_pct) ?? settings.default_markup_pct;
  const sug = suggestedPrice(unitCost, markup, settings.price_rounding);
  const review = sug !== null && sug !== Number(p.price);
  await tx.query('UPDATE products SET avg_cost=$2, ref_cost=$3, needs_price_review = needs_price_review OR $4, updated_at=now() WHERE id=$1',
    [productId, Math.round(avg * 100) / 100, unitCost, review]);
}

export function costOf(p: { avg_cost: unknown; ref_cost: unknown }): number | null {
  return n(p.avg_cost) ?? n(p.ref_cost);
}
