import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, type User } from '../api';
import { fmtMoney, norm, waLink } from '../format';
import { NoPhoto } from '../store/ProductCard';
import { AdminLayout, ErrorMsg, Loading, MoneyInput, Sheet, useLoad } from './common';
import type { AdminProduct, Category } from './Products';

/** Vender en el local: escoger productos, cobrar y listo (queda entregado y pagado). */
export default function Pos({ user }: { user: User }) {
  const { data: products, reload } = useLoad<AdminProduct[]>('/products');
  const { data: cats } = useLoad<Category[]>('/categories');
  const [items, setItems] = useState<Record<number, number>>({});
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<number | null>(null);
  const [pay, setPay] = useState<'efectivo' | 'transferencia'>('efectivo');
  const [discount, setDiscount] = useState<number | null>(null);
  const [received, setReceived] = useState<number | null>(null);
  const [client, setClient] = useState({ customer_name: '', phone: '' });
  const [showClient, setShowClient] = useState(false);
  const [ticket, setTicket] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ number: number; total: number; change: number; text: string; phone: string } | null>(null);

  const list = useMemo(() => {
    const k = norm(q.trim());
    return (products ?? []).filter((p) => p.active && !p.draft && (!cat || p.category_id === cat)
      && (!k || norm(`${p.name} ${p.brand} ${p.barcode ?? ''}`).includes(k)));
  }, [products, q, cat]);
  const chosen = (products ?? []).filter((p) => items[p.id]);
  const subtotal = chosen.reduce((a, p) => a + p.price * items[p.id], 0);
  const total = Math.max(0, subtotal - (discount ?? 0));
  const change = received !== null ? received - total : null;
  const count = Object.values(items).reduce((a, b) => a + b, 0);
  const setQty = (p: AdminProduct, v: number) => setItems((cur) => { const n = { ...cur }; if (v <= 0) delete n[p.id]; else n[p.id] = Math.min(v, p.stock); return n; });

  // Lector de código de barras: escribe el código y Enter
  const onEnter = () => {
    const code = q.trim();
    const hit = (products ?? []).find((p) => p.barcode && p.barcode === code && p.active && !p.draft);
    if (hit) { if (hit.stock > (items[hit.id] ?? 0)) setQty(hit, (items[hit.id] ?? 0) + 1); setQ(''); }
    else if (list.length === 1 && list[0].stock > 0) { setQty(list[0], (items[list[0].id] ?? 0) + 1); setQ(''); }
  };

  const charge = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await api.post<{ id: number; number: number; total: number }>('/orders', {
        delivery_type: 'mostrador', source: 'local', payment_method: pay, discount: discount ?? 0, ...client,
        items: Object.entries(items).map(([id, qty]) => ({ product_id: Number(id), qty })),
      });
      const text = [`Girasol Tienda Naturista · Venta #${r.number}`, ...chosen.map((p) => `• ${items[p.id]} × ${p.name} ${fmtMoney(p.price * items[p.id])}`),
        discount ? `Descuento: -${fmtMoney(discount)}` : '', `Total: ${fmtMoney(r.total)}`, '¡Gracias por tu compra!'].filter(Boolean).join('\n');
      setDone({ number: r.number, total: r.total, change: pay === 'efectivo' && change !== null && change > 0 ? change : 0, text, phone: client.phone });
      setItems({}); setDiscount(null); setReceived(null); setClient({ customer_name: '', phone: '' }); setShowClient(false); setTicket(false);
      reload();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };

  const Ticket = (
    <div className="pos-ticket card">
      <h3>Cuenta {count > 0 && <span className="muted small">· {count} unidad{count === 1 ? '' : 'es'}</span>}</h3>
      {!chosen.length ? <p className="muted">Toca un producto para agregarlo.</p> : (
        <ul className="sum-list">
          {chosen.map((p) => (
            <li key={p.id}>
              <div className="grow"><b>{p.name}</b><div className="muted small">{fmtMoney(p.price)} c/u</div></div>
              <div className="qty"><button onClick={() => setQty(p, items[p.id] - 1)}>−</button><span>{items[p.id]}</span><button disabled={items[p.id] >= p.stock} onClick={() => setQty(p, items[p.id] + 1)}>+</button></div>
              <span className="right" style={{ minWidth: 78 }}>{fmtMoney(p.price * items[p.id])}</span>
            </li>
          ))}
        </ul>
      )}
      <div className="chips">
        {(['efectivo', 'transferencia'] as const).map((s) => <button key={s} className={`chip${pay === s ? ' on' : ''}`} onClick={() => setPay(s)}>{s === 'efectivo' ? 'Efectivo' : 'Transferencia / Nequi'}</button>)}
      </div>
      <div className="two tight">
        <label>Descuento<MoneyInput value={discount} onChange={setDiscount} /></label>
        {pay === 'efectivo' && <label>Recibido<MoneyInput value={received} onChange={setReceived} /></label>}
      </div>
      {pay === 'efectivo' && change !== null && total > 0 && <p className={change < 0 ? 'bad' : 'ok'}><b>{change < 0 ? `Faltan ${fmtMoney(-change)}` : `Vueltas: ${fmtMoney(change)}`}</b></p>}
      {showClient ? (
        <div className="two tight">
          <label>Cliente<input value={client.customer_name} onChange={(e) => setClient({ ...client, customer_name: e.target.value })} /></label>
          <label>Celular<input inputMode="tel" value={client.phone} onChange={(e) => setClient({ ...client, phone: e.target.value })} /></label>
        </div>
      ) : <button className="link small" onClick={() => setShowClient(true)}>+ Anotar cliente (opcional)</button>}
      <div className="row between total"><span>Total</span><b>{fmtMoney(total)}</b></div>
      <ErrorMsg error={err} />
      <button className="btn block big-btn" disabled={busy || !chosen.length || (pay === 'efectivo' && change !== null && change < 0)} onClick={charge}>{busy ? 'Guardando…' : `Cobrar ${fmtMoney(total)}`}</button>
    </div>
  );

  return (
    <AdminLayout user={user} title="Vender en el local" actions={<Link className="btn small ghost" to="/admin/pedidos/nuevo">Pedido por WhatsApp</Link>}>
      <div className="pos">
        <div className="pos-products">
          <input className="input" type="search" autoFocus placeholder="Buscar o escanear código de barras…" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onEnter(); } }} />
          {cats && (
            <div className="chips scroll">
              <button className={`chip small-chip${cat === null ? ' on' : ''}`} onClick={() => setCat(null)}>Todos</button>
              {cats.filter((c) => c.count > 0).map((c) => <button key={c.id} className={`chip small-chip${cat === c.id ? ' on' : ''}`} onClick={() => setCat(cat === c.id ? null : c.id)}>{c.name}</button>)}
            </div>
          )}
          {!products ? <Loading /> : !list.length ? <p className="empty">No hay productos con ese nombre.</p> : (
            <div className="pick-grid">
              {list.map((p) => (
                <button key={p.id} className={`pick${items[p.id] ? ' on' : ''}${p.stock === 0 ? ' out' : ''}`} disabled={p.stock === 0 || (items[p.id] ?? 0) >= p.stock} onClick={() => setQty(p, (items[p.id] ?? 0) + 1)}>
                  {items[p.id] ? <span className="pick-n">{items[p.id]}</span> : null}
                  <div className="cart-thumb">{p.photo ? <img src={p.photo} alt="" /> : <NoPhoto />}</div>
                  <b>{p.name}</b>
                  <span className="muted small">{p.stock === 0 ? 'Agotado' : `quedan ${p.stock}`}</span>
                  <span className="pick-price">{fmtMoney(p.price)}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="pos-side">{Ticket}</div>
      </div>
      {count > 0 && <button className="pos-bar only-mobile" onClick={() => setTicket(true)}><span>Ver cuenta · {count}</span><b>{fmtMoney(total)}</b></button>}
      {ticket && <Sheet title="Cobrar" onClose={() => setTicket(false)}>{Ticket}</Sheet>}
      {done && (
        <Sheet title={`Venta #${done.number} guardada`} onClose={() => setDone(null)}>
          <p className="big-total">{fmtMoney(done.total)}</p>
          {done.change > 0 && <p className="center ok"><b>Vueltas: {fmtMoney(done.change)}</b></p>}
          <div className="row gap">
            {done.phone && <a className="btn wa grow" href={waLink(done.phone, done.text)} target="_blank" rel="noreferrer">Enviar recibo por WhatsApp</a>}
            <button className="btn grow" onClick={() => setDone(null)}>Nueva venta</button>
          </div>
        </Sheet>
      )}
    </AdminLayout>
  );
}
