import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, can, type User } from '../api';
import { DELIVERY, fmtDateTime, fmtMoney, fmtPhone, norm, PAY, SOURCE, waLink } from '../format';
import { NoPhoto as Bottle } from '../store/ProductCard';
import { AdminLayout, ErrorMsg, Loading, MoneyInput, Sheet, StatusPill, useLoad } from './common';

interface OrderRow { id: number; number: number; status: string; source: string; delivery_type: string; zone: string; customer_name: string; phone: string; city: string; is_local: boolean; payment_method: string; total: number; paid: boolean; created_at: string; items: string }

const FILTERS: [string, string][] = [['abiertos', 'Por atender'], ['nuevo', 'Nuevos'], ['enviado', 'Enviados'], ['entregado', 'Entregados'], ['cancelado', 'Cancelados'], ['', 'Todos']];

export default function Orders({ user }: { user: User }) {
  const [f, setF] = useState('abiertos');
  const [unpaid, setUnpaid] = useState(false);
  const [q, setQ] = useState('');
  const url = `/orders?${new URLSearchParams({ ...(f ? { status: f } : {}), ...(unpaid ? { unpaid: '1' } : {}), ...(q.trim() ? { q: q.trim() } : {}) })}`;
  const { data, error } = useLoad<{ orders: OrderRow[]; counts: Record<string, number> }>(url);
  const nav = useNavigate();
  return (
    <AdminLayout user={user} title="Pedidos" actions={<Link className="btn small" to="/admin/pedidos/nuevo">+ Venta</Link>}>
      <input className="input" type="search" placeholder="Buscar por nombre, celular o número…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips scroll">
        {FILTERS.map(([k, label]) => (
          <button key={k} className={`chip${f === k ? ' on' : ''}`} onClick={() => setF(k)}>
            {label}{k && k !== 'abiertos' && data?.counts[k] ? ` (${data.counts[k]})` : ''}
          </button>
        ))}
        <button className={`chip${unpaid ? ' on' : ''}`} onClick={() => setUnpaid(!unpaid)}>Sin pagar</button>
      </div>
      <ErrorMsg error={error} />
      {!data ? <Loading /> : !data.orders.length ? <p className="empty">No hay pedidos aquí.</p> : (
        <div className="list">
          {data.orders.map((o) => (
            <button key={o.id} className="list-row" onClick={() => nav(`/admin/pedidos/${o.id}`)}>
              <div className="grow">
                <div className="row gap"><b>#{o.number}</b><StatusPill s={o.status} />{!o.paid && o.status !== 'cancelado' && <span className="st st-unpaid">Sin pagar</span>}</div>
                <div>{o.customer_name} <span className="muted small">· {DELIVERY[o.delivery_type]}{o.zone ? ` (${o.zone})` : o.delivery_type === 'nacional' ? ` (${o.city})` : ''}{o.source !== 'web' && o.source !== 'local' ? ` · ${SOURCE[o.source]}` : ''}</span></div>
                <div className="muted small ellipsis">{o.items}</div>
              </div>
              <div className="right">
                <b>{fmtMoney(o.total)}</b>
                <div className="muted small">{fmtDateTime(o.created_at)}</div>
                <div className="muted small">{PAY[o.payment_method]}</div>
              </div>
            </button>
          ))}
        </div>
      )}
    </AdminLayout>
  );
}

const NEXT: Record<string, [string, string][]> = {
  nuevo: [['confirmado', 'Confirmar'], ['enviado', 'Marcar enviado'], ['entregado', 'Entregado']],
  confirmado: [['enviado', 'Marcar enviado'], ['entregado', 'Entregado']],
  enviado: [['entregado', 'Entregado']],
  entregado: [],
  cancelado: [],
};
const NEXT_PICKUP: Record<string, [string, string][]> = {
  nuevo: [['confirmado', 'Confirmar'], ['enviado', 'Listo para recoger'], ['entregado', 'Ya lo recogió']],
  confirmado: [['enviado', 'Listo para recoger'], ['entregado', 'Ya lo recogió']],
  enviado: [['entregado', 'Ya lo recogió']],
  entregado: [],
  cancelado: [],
};

export function OrderDetail({ user }: { user: User }) {
  const { id } = useParams();
  const { data: o, error, reload } = useLoad<any>(`/orders/${id}`);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<null | 'enviado' | 'entregado' | 'cancelar'>(null);
  const [tracking, setTracking] = useState('');
  const [paidNow, setPaidNow] = useState(true);
  const [note, setNote] = useState<string | null>(null);

  const change = async (status: string, extra: Record<string, unknown> = {}) => {
    setBusy(true); setErr(null);
    try { await api.post(`/orders/${id}/status`, { status, ...extra }); setAsk(null); await reload(); } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const patch = async (body: Record<string, unknown>) => {
    setBusy(true); setErr(null);
    try { await api.patch(`/orders/${id}`, body); await reload(); } catch (e) { setErr(e); } finally { setBusy(false); }
  };

  if (!o) return <AdminLayout user={user} title="Pedido" back="/admin/pedidos"><ErrorMsg error={error} /><Loading /></AdminLayout>;
  const first = o.customer_name.split(' ')[0];
  const pickup = o.delivery_type === 'recoger';
  const confirmMsg = pickup
    ? `Hola ${first}, te saluda Girasol Tienda Naturista. Recibimos tu pedido #${o.number} por ${fmtMoney(o.total)} para recoger en el local. Te avisamos cuando esté listo.`
    : `Hola ${first}, te saluda Girasol Tienda Naturista. Recibimos tu pedido #${o.number} por ${fmtMoney(o.total)}. ¿Nos confirmas la dirección ${o.address}${o.zone ? ` (${o.zone})` : ''}, ${o.city}?`;
  const shippedMsg = pickup
    ? `Hola ${first}, tu pedido #${o.number} ya está listo para recoger en Girasol. ¡Te esperamos!`
    : `Hola ${first}, tu pedido #${o.number} de Girasol ya va en camino${o.tracking ? `. Guía: ${o.tracking}` : ''}. ¡Gracias por tu compra!`;
  return (
    <AdminLayout user={user} title={`Pedido #${o.number}`} back="/admin/pedidos">
      <div className="card">
        <div className="row gap wrap-row"><StatusPill s={o.status} />{o.status !== 'cancelado' && (o.paid ? <span className="st st-paid">Pagado</span> : <span className="st st-unpaid">Sin pagar</span>)}<span className="muted small">{SOURCE[o.source]} · {fmtDateTime(o.created_at)}</span></div>
        <h2 className="mt">{o.customer_name}</h2>
        <p><span className="pill">{DELIVERY[o.delivery_type]}</span> {o.address}{o.zone ? ` (${o.zone})` : ''}{o.address && o.delivery_type === 'nacional' ? `, ${o.city}` : ''}{o.document ? ` · CC ${o.document}` : ''}</p>
        <p>{o.phone && <a href={waLink(o.phone)} target="_blank" rel="noreferrer">{fmtPhone(o.phone)}</a>}{o.email && <> · {o.email}</>}</p>
        {o.previous_orders > 0 && <p className="muted small">Ya ha comprado {o.previous_orders} {o.previous_orders === 1 ? 'vez' : 'veces'}.</p>}
        {o.customer_note && <p className="notice">Nota del cliente: {o.customer_note}</p>}
        {o.phone && (
          <div className="row gap wrap-row mt">
            <a className="btn small wa" href={waLink(o.phone, confirmMsg)} target="_blank" rel="noreferrer">WhatsApp: confirmar</a>
            {['enviado', 'entregado'].includes(o.status) && <a className="btn small ghost" href={waLink(o.phone, shippedMsg)} target="_blank" rel="noreferrer">WhatsApp: va en camino</a>}
          </div>
        )}
      </div>

      <div className="card">
        <ul className="sum-list">
          {o.lines.map((l: any) => (
            <li key={l.id}>
              <div className="cart-thumb small">{l.has_photo ? <img src={`/img/p/${l.product_id}-${l.photo_version}.jpg`} alt="" /> : <Bottle />}</div>
              <div className="grow"><b>{l.name}</b><div className="muted small">{l.brand} · {l.qty} × {fmtMoney(l.unit_price)}</div></div>
              <span>{fmtMoney(l.qty * l.unit_price)}</span>
            </li>
          ))}
        </ul>
        <div className="row between"><span>Subtotal</span><span>{fmtMoney(o.subtotal)}</span></div>
        {o.discount > 0 && <div className="row between"><span>Descuento</span><span>−{fmtMoney(o.discount)}</span></div>}
        <div className="row between"><span>Envío</span><span>{o.shipping ? fmtMoney(o.shipping) : 'Gratis'}</span></div>
        <div className="row between total"><span>Total</span><b>{fmtMoney(o.total)}</b></div>
        <p className="muted small">{PAY[o.payment_method]}</p>
        {can(user, '*') && o.cost_total !== null && <p className="muted small">Costo {fmtMoney(o.cost_total)} · Ganancia <b>{fmtMoney(o.subtotal - o.discount - o.cost_total)}</b></p>}
      </div>

      <ErrorMsg error={err} />
      {o.status !== 'cancelado' && (
        <div className="card">
          <h3>¿Qué sigue?</h3>
          <div className="row gap wrap-row">
            {(pickup ? NEXT_PICKUP : NEXT)[o.status].map(([s, label]) => (
              <button key={s} className="btn" disabled={busy} onClick={() => (s === 'enviado' || s === 'entregado' ? (setTracking(o.tracking ?? ''), setPaidNow(true), setAsk(s)) : change(s))}>{label}</button>
            ))}
            <button className="btn ghost danger" disabled={busy} onClick={() => setAsk('cancelar')}>{o.status === 'entregado' ? 'Devolución' : 'Cancelar pedido'}</button>
            {o.status === 'entregado' && !o.paid && <button className="btn" disabled={busy} onClick={() => patch({ paid: true })}>Ya me pagaron</button>}
            {o.paid && <button className="btn ghost small" disabled={busy} onClick={() => patch({ paid: false })}>Marcar sin pagar</button>}
          </div>
          <label className="mt">Guía de envío
            <div className="row gap"><input defaultValue={o.tracking ?? ''} onBlur={(e) => e.target.value !== (o.tracking ?? '') && patch({ tracking: e.target.value || null })} placeholder="Número de guía (envíos nacionales)" /></div>
          </label>
          <label>Nota interna
            <textarea rows={2} value={note ?? o.internal_note ?? ''} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== null && note !== (o.internal_note ?? '') && patch({ internal_note: note || null })} placeholder="Solo la ve la tienda" />
          </label>
        </div>
      )}

      {ask === 'cancelar' && (
        <Sheet title="¿Cancelar el pedido?" onClose={() => setAsk(null)}>
          <p>Los productos vuelven al inventario, al mismo lote. Esto no se puede deshacer.</p>
          <button className="btn danger block" disabled={busy} onClick={() => change('cancelado')}>Sí, cancelar #{o.number}</button>
        </Sheet>
      )}
      {(ask === 'enviado' || ask === 'entregado') && (
        <Sheet title={ask === 'enviado' ? 'Marcar enviado' : 'Marcar entregado'} onClose={() => setAsk(null)}>
          {ask === 'enviado' && o.delivery_type === 'nacional' && <label>Guía de envío (opcional)<input value={tracking} onChange={(e) => setTracking(e.target.value)} /></label>}
          {!o.paid && (ask === 'entregado' || o.payment_method === 'transferencia') && (
            <label className="check-row"><input type="checkbox" checked={paidNow} onChange={(e) => setPaidNow(e.target.checked)} /> Ya recibí el pago de {fmtMoney(o.total)}</label>
          )}
          <button className="btn block" disabled={busy} onClick={() => change(ask, { tracking: tracking || undefined, ...(!o.paid && (ask === 'entregado' || o.payment_method === 'transferencia') ? { paid: paidNow } : {}) })}>Guardar</button>
        </Sheet>
      )}
    </AdminLayout>
  );
}

/** Pedido que llega por WhatsApp o Instagram: se registra aquí y descuenta inventario (las ventas del local van en «Vender»). */
export function NewOrder({ user }: { user: User }) {
  const { data: products } = useLoad<any[]>('/products');
  const { data: cfg } = useLoad<any>('/store/config');
  const nav = useNavigate();
  const [items, setItems] = useState<Record<number, number>>({});
  const [q, setQ] = useState('');
  const [c, setC] = useState({ customer_name: '', phone: '', address: '', zone: '', city: '' });
  const [source, setSource] = useState<'whatsapp' | 'instagram' | 'otro'>('whatsapp');
  const [del, setDel] = useState<'domicilio' | 'recoger' | 'nacional'>('domicilio');
  const [pay, setPay] = useState<'contraentrega' | 'transferencia'>('contraentrega');
  const [discount, setDiscount] = useState<number | null>(null);
  const [shipping, setShipping] = useState<number | null>(null);
  const [status, setStatus] = useState<'confirmado' | 'entregado'>('confirmado');
  const [paid, setPaid] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const avail = useMemo(() => (products ?? []).filter((p) => p.active && !p.draft && (p.stock > 0 || items[p.id])
    && (!q.trim() || norm(`${p.name} ${p.brand}`).includes(norm(q.trim())))), [products, q, items]);
  const chosen = (products ?? []).filter((p) => items[p.id]);
  const subtotal = chosen.reduce((a, p) => a + p.price * items[p.id], 0);
  const auto = del === 'domicilio' && cfg?.bogota_rates?.[c.zone] !== undefined ? (cfg.free_local_from && subtotal - (discount ?? 0) >= cfg.free_local_from ? 0 : cfg.bogota_rates[c.zone]) : del === 'recoger' ? 0 : null;
  const ship = shipping ?? auto;
  const total = subtotal - (discount ?? 0) + (ship ?? 0);
  const setQty = (p: any, v: number) => setItems((cur) => { const n = { ...cur }; if (v <= 0) delete n[p.id]; else n[p.id] = Math.min(v, p.stock); return n; });

  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await api.post<{ id: number }>('/orders', {
        ...c, source, delivery_type: del, payment_method: pay, discount: discount ?? 0, shipping: shipping ?? (auto === null ? 0 : null), status, paid,
        items: Object.entries(items).map(([id, qty]) => ({ product_id: Number(id), qty })),
      });
      nav(`/admin/pedidos/${r.id}`, { replace: true });
    } catch (e) { setErr(e); setBusy(false); }
  };

  return (
    <AdminLayout user={user} title="Pedido por WhatsApp" back="/admin/pedidos">
      <p className="muted">Para pedidos que llegan por WhatsApp o Instagram. Descuenta el inventario igual que la página. Las ventas en el local van en <a href="/admin/vender">Vender</a>.</p>
      <div className="card">
        <h3>Productos</h3>
        <input className="input" type="search" placeholder="Buscar producto…" value={q} onChange={(e) => setQ(e.target.value)} />
        {!products ? <Loading /> : (
          <div className="pick-grid">
            {avail.map((p) => (
              <button key={p.id} className={`pick${items[p.id] ? ' on' : ''}`} disabled={(items[p.id] ?? 0) >= p.stock} onClick={() => setQty(p, (items[p.id] ?? 0) + 1)}>
                {items[p.id] ? <span className="pick-n">{items[p.id]}</span> : null}
                <div className="cart-thumb">{p.photo ? <img src={p.photo} alt="" /> : <Bottle />}</div>
                <b>{p.name}</b><span className="muted small">quedan {p.stock}</span><span className="pick-price">{fmtMoney(p.price)}</span>
              </button>
            ))}
          </div>
        )}
        {chosen.length > 0 && (
          <ul className="sum-list mt">
            {chosen.map((p) => (
              <li key={p.id}><span className="grow">{p.name}</span>
                <div className="qty"><button onClick={() => setQty(p, items[p.id] - 1)}>−</button><span>{items[p.id]}</span><button disabled={items[p.id] >= p.stock} onClick={() => setQty(p, items[p.id] + 1)}>+</button></div>
                <span>{fmtMoney(p.price * items[p.id])}</span></li>
            ))}
          </ul>
        )}
      </div>
      <div className="card">
        <h3>Cliente y entrega</h3>
        <div className="chips">{(['whatsapp', 'instagram', 'otro'] as const).map((s) => <button key={s} className={`chip${source === s ? ' on' : ''}`} onClick={() => setSource(s)}>{SOURCE[s]}</button>)}</div>
        <div className="two">
          <label>Nombre<input value={c.customer_name} onChange={(e) => setC({ ...c, customer_name: e.target.value })} /></label>
          <label>Celular<input inputMode="tel" value={c.phone} onChange={(e) => setC({ ...c, phone: e.target.value })} /></label>
        </div>
        <div className="chips">{(['domicilio', 'recoger', 'nacional'] as const).map((d) => <button key={d} className={`chip${del === d ? ' on' : ''}`} onClick={() => { setDel(d); if (d === 'nacional') setPay('transferencia'); }}>{DELIVERY[d]}</button>)}</div>
        {del === 'domicilio' && (
          <div className="two">
            <label>Localidad<select value={c.zone} onChange={(e) => setC({ ...c, zone: e.target.value })}><option value="">Escoge…</option>{Object.keys(cfg?.bogota_rates ?? {}).sort().map((z) => <option key={z} value={z}>{z} · {fmtMoney(cfg.bogota_rates[z])}</option>)}</select></label>
            <label>Dirección<input value={c.address} onChange={(e) => setC({ ...c, address: e.target.value })} /></label>
          </div>
        )}
        {del === 'nacional' && (
          <div className="two">
            <label>Ciudad<input value={c.city} onChange={(e) => setC({ ...c, city: e.target.value })} /></label>
            <label>Dirección<input value={c.address} onChange={(e) => setC({ ...c, address: e.target.value })} /></label>
          </div>
        )}
      </div>
      <div className="card">
        <h3>Pago</h3>
        <div className="chips">{(['contraentrega', 'transferencia'] as const).map((s) => <button key={s} className={`chip${pay === s ? ' on' : ''}`} onClick={() => setPay(s)}>{PAY[s]}</button>)}</div>
        <div className="two">
          <label>Descuento<MoneyInput value={discount} onChange={setDiscount} /></label>
          <label>Envío<MoneyInput value={shipping} onChange={setShipping} placeholder={auto !== null ? `Automático: ${fmtMoney(auto)}` : 'Escríbelo'} /></label>
        </div>
        <div className="chips">
          <button className={`chip${status === 'confirmado' ? ' on' : ''}`} onClick={() => setStatus('confirmado')}>Por entregar</button>
          <button className={`chip${status === 'entregado' ? ' on' : ''}`} onClick={() => setStatus('entregado')}>Ya entregado</button>
        </div>
        <label className="check-row"><input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} /> Ya me pagaron</label>
        <div className="row between total"><span>Total</span><b>{fmtMoney(total)}</b></div>
        <ErrorMsg error={err} />
        <button className="btn block" disabled={busy || !chosen.length || !c.customer_name.trim()} onClick={save}>{busy ? 'Guardando…' : 'Guardar pedido'}</button>
      </div>
    </AdminLayout>
  );
}
