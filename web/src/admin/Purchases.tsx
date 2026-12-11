import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, type User } from '../api';
import { fmtDate, fmtMoney, norm, today } from '../format';
import { NoPhoto as Bottle } from '../store/ProductCard';
import { AdminLayout, ErrorMsg, Loading, MoneyInput, Sheet, useLoad } from './common';
import type { AdminProduct } from './Products';

export default function Purchases({ user }: { user: User }) {
  const { data, error } = useLoad<any[]>('/purchases');
  const nav = useNavigate();
  return (
    <AdminLayout user={user} title="Entradas de mercancía" actions={<Link className="btn small" to="/admin/compras/nueva">+ Entrada</Link>}>
      <p className="muted">Las facturas de tus proveedores. Al guardar, las unidades entran al inventario con su lote y vencimiento, y se actualiza el costo.</p>
      <ErrorMsg error={error} />
      {!data ? <Loading /> : !data.length ? <p className="empty">Todavía no hay entradas.</p> : (
        <div className="list">
          {data.map((p) => (
            <button key={p.id} className={`list-row${p.voided ? ' voided' : ''}`} onClick={() => nav(`/admin/compras/${p.id}`)}>
              <div className="grow"><b>{p.supplier_name}{p.campaign ? ` · ${p.campaign}` : ''}</b><div className="muted small">{fmtDate(p.purchased_on)} · {p.units} unidades{p.voided ? ' · ANULADA' : ''}</div></div>
              <b>{fmtMoney(p.total)}</b>
            </button>
          ))}
        </div>
      )}
      <p className="mt"><Link to="/admin/proveedores" className="link">Proveedores →</Link></p>
    </AdminLayout>
  );
}

export function PurchaseDetail({ user }: { user: User }) {
  const { id } = useParams();
  const { data: p, reload } = useLoad<any>(`/purchases/${id}`);
  const [ask, setAsk] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  if (!p) return <AdminLayout user={user} title="Entrada" back="/admin/compras"><Loading /></AdminLayout>;
  return (
    <AdminLayout user={user} title={`${p.supplier_name}${p.campaign ? ' · ' + p.campaign : ''}`} back="/admin/compras">
      <div className="card">
        <p className="muted">{fmtDate(p.purchased_on)} · registró {p.user_name}{p.voided ? ' · ANULADA' : ''}</p>
        {p.notes && <p>{p.notes}</p>}
        <div className="list compact">
          {p.lines.map((l: any) => (
            <div key={l.id} className="list-row"><div className="grow"><b>{l.name}</b><div className="muted small">{l.qty} × {fmtMoney(l.unit_cost)}{l.lot ? ` · lote ${l.lot}` : ''}{l.expires_on ? ` · vence ${fmtDate(l.expires_on)}` : ''}</div></div><b>{fmtMoney(l.qty * l.unit_cost)}</b></div>
          ))}
        </div>
        <div className="row between total"><span>Total</span><b>{fmtMoney(p.total)}</b></div>
      </div>
      <ErrorMsg error={err} />
      {!p.voided && <button className="btn ghost danger" onClick={() => setAsk(true)}>Anular entrada</button>}
      {ask && (
        <Sheet title="¿Anular la entrada?" onClose={() => setAsk(false)}>
          <p>Las unidades de esta entrada salen del inventario (del mismo lote). Úsalo solo si la registraste por error.</p>
          <button className="btn danger block" onClick={async () => { try { await api.post(`/purchases/${id}/void`); setAsk(false); reload(); } catch (e) { setErr(e); setAsk(false); } }}>Sí, anular</button>
        </Sheet>
      )}
    </AdminLayout>
  );
}

export function NewPurchase({ user }: { user: User }) {
  const { data: products } = useLoad<AdminProduct[]>('/products');
  const { data: suppliers } = useLoad<any[]>('/suppliers');
  const nav = useNavigate();
  const [supplier, setSupplier] = useState<number | null>(null);
  const [campaign, setCampaign] = useState('');
  const [date, setDate] = useState(today());
  const [lines, setLines] = useState<Record<number, { qty: number; cost: number | null; lot: string; expires_on: string }>>({});
  const [q, setQ] = useState('');
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: number; reviews: number[] } | null>(null);
  const supName = suppliers?.find((s) => s.id === supplier)?.name;
  const list = useMemo(() => (products ?? []).filter((p) => !p.draft && (!q.trim() ? lines[p.id] || p.stock <= 3 : norm(`${p.name} ${p.brand} ${p.barcode ?? ''}`).includes(norm(q.trim())))), [products, q, lines]);
  void supName;
  const chosen = Object.entries(lines);
  const total = chosen.reduce((a, [, l]) => a + l.qty * (l.cost ?? 0), 0);
  const add = (p: AdminProduct) => setLines((c) => ({ ...c, [p.id]: c[p.id] ? { ...c[p.id], qty: c[p.id].qty + 1 } : { qty: 1, cost: p.ref_cost, lot: '', expires_on: '' } }));
  const setL = (id: number, v: Partial<{ qty: number; cost: number | null; lot: string; expires_on: string }>) => setLines((c) => {
    const n = { ...c, [id]: { ...c[id], ...v } };
    if (n[id].qty <= 0) delete n[id];
    return n;
  });
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const r = await api.post<{ id: number; price_reviews: number[] }>('/purchases', {
        supplier_id: supplier, campaign: campaign || undefined, purchased_on: date,
        lines: chosen.map(([id, l]) => ({ product_id: Number(id), qty: l.qty, unit_cost: l.cost ?? 0, lot: l.lot || null, expires_on: l.expires_on || null })),
      });
      setDone({ id: r.id, reviews: r.price_reviews });
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  if (done) {
    const rev = (products ?? []).filter((p) => done.reviews.includes(p.id));
    return (
      <AdminLayout user={user} title="Entrada guardada" back="/admin/compras">
        <div className="card">
          <p>Las unidades ya están en el inventario, con su lote y vencimiento.</p>
          {rev.length > 0 && <><p><b>{rev.length} producto{rev.length > 1 ? 's' : ''} con precio por revisar</b> (el costo cambió). Revísalos en Productos → «Precio por revisar».</p>
            <ul>{rev.map((p) => <li key={p.id}><Link to={`/admin/productos/${p.id}`}>{p.name}</Link></li>)}</ul></>}
          <button className="btn" onClick={() => nav('/admin/compras')}>Listo</button>
        </div>
      </AdminLayout>
    );
  }
  return (
    <AdminLayout user={user} title="Nueva entrada de mercancía" back="/admin/compras">
      <div className="card">
        <label>Proveedor</label>
        <div className="chips">{(suppliers ?? []).filter((s) => s.active).map((s) => <button key={s.id} className={`chip${supplier === s.id ? ' on' : ''}`} onClick={() => setSupplier(s.id)}>{s.name}</button>)}</div>
        <div className="two">
          <label>N.º de factura<input placeholder="Ej: FV-1234" value={campaign} onChange={(e) => setCampaign(e.target.value)} /></label>
          <label>Fecha<input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
        </div>
      </div>
      <div className="card">
        <h3>Productos</h3>
        <input className="input" type="search" placeholder="Buscar producto o código de barras…" value={q} onChange={(e) => setQ(e.target.value)} />
        {!products ? <Loading /> : (
          <div className="list compact">
            {list.map((p) => {
              const l = lines[p.id];
              return (
                <div key={p.id} className={`list-row${l ? ' on' : ''}`}>
                  <div className="cart-thumb small">{p.photo ? <img src={p.photo} alt="" /> : <Bottle />}</div>
                  <div className="grow"><b>{p.name}</b><div className="muted small">hay {p.stock}{p.ref_cost !== null ? ` · último costo ${fmtMoney(p.ref_cost)}` : ''}</div></div>
                  {l ? (
                    <div className="line-edit">
                      <div className="qty"><button onClick={() => setL(p.id, { qty: l.qty - 1 })}>−</button><span>{l.qty}</span><button onClick={() => setL(p.id, { qty: l.qty + 1 })}>+</button></div>
                      <MoneyInput value={l.cost} onChange={(v) => setL(p.id, { cost: v })} placeholder="Costo c/u" aria-label={`Costo de ${p.name}`} />
                      <input placeholder="Lote" value={l.lot} onChange={(e) => setL(p.id, { lot: e.target.value })} aria-label="Lote" />
                      <input type="date" value={l.expires_on} onChange={(e) => setL(p.id, { expires_on: e.target.value })} aria-label="Vence" title="Vence" />
                    </div>
                  ) : <button className="btn small ghost" onClick={() => add(p)}>Agregar</button>}
                </div>
              );
            })}
          </div>
        )}
        <p className="muted small mt">Sin buscar se muestran los que están por acabarse. ¿Un producto nuevo? Créalo primero en <Link to="/admin/productos/nuevo">Productos → Nuevo</Link>.</p>
      </div>
      <div className="card sticky-foot">
        <div className="row between total"><span>{chosen.reduce((a, [, l]) => a + l.qty, 0)} unidades</span><b>{fmtMoney(total)}</b></div>
        <ErrorMsg error={err} />
        <button className="btn block" disabled={busy || !supplier || !chosen.length || chosen.some(([, l]) => l.cost === null)} onClick={save}>{busy ? 'Guardando…' : chosen.some(([, l]) => l.cost === null) ? 'Escribe el costo de cada producto' : 'Guardar entrada'}</button>
      </div>
    </AdminLayout>
  );
}

export function Suppliers({ user }: { user: User }) {
  const { data, reload } = useLoad<any[]>('/suppliers');
  const [name, setName] = useState('');
  const [err, setErr] = useState<unknown>(null);
  return (
    <AdminLayout user={user} title="Proveedores" back="/admin/compras">
      <div className="list">
        {(data ?? []).map((s) => (
          <div key={s.id} className="list-row">
            <div className="grow"><b>{s.name}</b><div className="muted small">{s.purchases} compras · {fmtMoney(s.total)}</div></div>
            <button className="btn small ghost" onClick={async () => { await api.patch(`/suppliers/${s.id}`, { active: !s.active }); reload(); }}>{s.active ? 'Ocultar' : 'Mostrar'}</button>
          </div>
        ))}
      </div>
      <div className="card">
        <label>Nuevo proveedor<input value={name} placeholder="Ej: Natura, Yanbal, distribuidora…" onChange={(e) => setName(e.target.value)} /></label>
        <ErrorMsg error={err} />
        <button className="btn" disabled={!name.trim()} onClick={async () => { try { await api.post('/suppliers', { name }); setName(''); reload(); } catch (e) { setErr(e); } }}>Agregar</button>
      </div>
    </AdminLayout>
  );
}
