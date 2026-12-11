import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, can, type User } from '../api';
import { BADGES, NEEDS } from '../brand';
import { daysUntil, fmtDateTime, fmtExpiry, fmtMoney, MOVE, norm } from '../format';
import { resizePhoto } from '../photo';
import { NoPhoto } from '../store/ProductCard';
import { AdminLayout, ErrorMsg, Loading, MoneyInput, Sheet, useLoad } from './common';

export interface Lot { id: number; lot: string; expires_on: string | null; qty: number; expired: boolean }
export interface AdminProduct {
  id: number; slug: string; name: string; brand: string; category_id: number | null; category_name: string | null; presentation: string; barcode: string | null;
  description: string; benefits: string; usage: string; ingredients: string; warnings: string; invima: string; needs: string[]; badges: string[];
  price: number; compare_price: number | null; markup_pct: number | null; markup_used: number; ref_cost: number | null; avg_cost: number | null;
  suggested_price: number | null; needs_price_review: boolean; stock: number; featured: boolean; active: boolean; draft: boolean; is_demo?: boolean; photo: string | null;
  sold_30d: number; next_expiry: string | null; lots_count: number; lots?: Lot[];
}
export interface Category { id: number; name: string; slug: string; icon: string; sort: number; active: boolean; count: number }

export function ExpiryTag({ d }: { d: string | null }) {
  const left = daysUntil(d);
  if (left === null) return null;
  if (left < 0) return <span className="st st-cancelado bad-bg">Vencido</span>;
  if (left <= 60) return <span className="st st-nuevo">Vence en {left} días</span>;
  return null;
}

type Filter = 'todos' | 'completar' | 'pocos' | 'vencer' | 'revisar' | 'sinfoto' | 'ocultos';

export default function Products({ user }: { user: User }) {
  const { data, error, reload } = useLoad<AdminProduct[]>('/products');
  const { data: cats } = useLoad<Category[]>('/categories');
  const [q, setQ] = useState('');
  const [f, setF] = useState<Filter>('todos');
  const [cat, setCat] = useState<number | null>(null);
  const [count, setCount] = useState<AdminProduct | null>(null);
  const nav = useNavigate();
  const soon = (p: AdminProduct) => { const d = daysUntil(p.next_expiry); return d !== null && d <= 60; };
  const test: Record<Filter, (p: AdminProduct) => boolean> = {
    todos: (p) => p.active && !p.draft, completar: (p) => p.draft, pocos: (p) => p.active && !p.draft && p.stock <= 3, vencer: (p) => p.stock > 0 && soon(p),
    revisar: (p) => p.needs_price_review, sinfoto: (p) => !p.draft && p.active && !p.photo, ocultos: (p) => !p.active && !p.draft,
  };
  const list = useMemo(() => (data ?? []).filter((p) => test[f](p) && (!cat || p.category_id === cat)
    && (!q.trim() || norm(`${p.name} ${p.brand} ${p.barcode ?? ''}`).includes(norm(q.trim())))), [data, q, f, cat]); // eslint-disable-line react-hooks/exhaustive-deps
  const cnt = (k: Filter) => (data ?? []).filter(test[k]).length;
  const units = (data ?? []).filter((p) => p.active).reduce((a, p) => a + p.stock, 0);
  const demos = (data ?? []).filter((p) => p.is_demo).length;
  const [busy, setBusy] = useState(false);
  const removeDemo = async () => {
    if (!window.confirm(`¿Quitar los ${demos} productos de ejemplo de la tienda? Tus productos no se tocan.`)) return;
    setBusy(true);
    try { await api.post('/products/remove-demo'); reload(); } finally { setBusy(false); }
  };
  const chip = (k: Filter, label: string, show = true) => show && <button key={k} className={`chip${f === k ? ' on' : ''}`} onClick={() => setF(k)}>{label}</button>;
  return (
    <AdminLayout user={user} title="Productos" actions={<Link className="btn small" to="/admin/productos/nuevo">+ Nuevo</Link>}>
      <div className="quick-grid">
        <Link to="/admin/productos/subir-fotos" className="quick"><span className="quick-ico">📷</span><b>Subir fotos</b><small>Escoge muchas fotos y se crean los productos</small></Link>
        <Link to="/admin/productos/lista" className="quick"><span className="quick-ico">📝</span><b>Pegar lista de precios</b><small>Nombre y precio, desde Excel o WhatsApp</small></Link>
        <Link to="/admin/productos/completar" className={`quick${cnt('completar') ? ' hot' : ''}`}><span className="quick-ico">✏️</span><b>Por completar ({cnt('completar')})</b><small>Ponles nombre, precio y cantidad</small></Link>
      </div>
      {demos > 0 && can(user, '*') && (
        <div className="card demo-note">
          <div><b>Hay {demos} productos de ejemplo en la tienda</b><p className="muted small">Están para que veas cómo se ve. Quítalos cuando subas los tuyos.</p></div>
          <button className="btn small ghost" disabled={busy} onClick={removeDemo}>Quitar ejemplos</button>
        </div>
      )}
      <input className="input" type="search" placeholder="Buscar por nombre, marca o código…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips scroll">
        {chip('todos', `En la tienda · ${units} unidades`)}
        {chip('completar', `Por completar (${cnt('completar')})`, cnt('completar') > 0)}
        {chip('pocos', `Pocos o agotados (${cnt('pocos')})`)}
        {chip('vencer', `Por vencer (${cnt('vencer')})`)}
        {chip('revisar', `Precio por revisar (${cnt('revisar')})`, cnt('revisar') > 0)}
        {chip('sinfoto', `Sin foto (${cnt('sinfoto')})`)}
        {chip('ocultos', 'Ocultos')}
      </div>
      {cats && (
        <div className="chips scroll">
          <button className={`chip small-chip${cat === null ? ' on' : ''}`} onClick={() => setCat(null)}>Todas las categorías</button>
          {cats.filter((c) => c.count > 0).map((c) => <button key={c.id} className={`chip small-chip${cat === c.id ? ' on' : ''}`} onClick={() => setCat(cat === c.id ? null : c.id)}>{c.name}</button>)}
        </div>
      )}
      <ErrorMsg error={error} />
      {!data ? <Loading /> : !list.length ? <p className="empty">No hay productos aquí. <Link to="/admin/productos/nuevo">Crea uno</Link> o <Link to="/admin/productos/subir-fotos">sube fotos</Link>.</p> : (
        <div className="list">
          {list.map((p) => (
            <div key={p.id} className="list-row">
              <button className="row gap grow plain" onClick={() => nav(p.draft ? '/admin/productos/completar' : `/admin/productos/${p.id}`)}>
                <div className="cart-thumb">{p.photo ? <img src={p.photo} alt="" /> : <NoPhoto />}</div>
                <div className="grow left">
                  <b>{p.name}</b>
                  <div className="muted small">{[p.brand, p.presentation, p.category_name].filter(Boolean).join(' · ') || (p.draft ? 'Falta completar' : 'Sin categoría')}</div>
                  <div className="small row gap wrap-row">{p.price ? fmtMoney(p.price) : <span className="bad">Sin precio</span>}{p.ref_cost !== null && <span className="muted">costo {fmtMoney(p.ref_cost)}</span>}
                    {p.needs_price_review && <span className="st st-nuevo">Sugerido {fmtMoney(p.suggested_price)}</span>}<ExpiryTag d={p.next_expiry} /></div>
                </div>
              </button>
              {!p.draft && (
                <button className={`stock-btn${p.stock === 0 ? ' out' : p.stock <= 3 ? ' low' : ''}`} onClick={() => setCount(p)} title="Contar">
                  <b>{p.stock}</b><small>unidades</small>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
      {count && <LotsSheet productId={count.id} name={count.name} onClose={() => setCount(null)} onDone={() => { setCount(null); reload(); }} />}
    </AdminLayout>
  );
}

/** Contar el inventario por lote y agregar lotes nuevos. */
export function LotsSheet({ productId, name, onClose, onDone }: { productId: number; name: string; onClose: () => void; onDone: () => void }) {
  const { data: p } = useLoad<AdminProduct>(`/products/${productId}`);
  const [qty, setQty] = useState<Record<number, string>>({});
  const [nl, setNl] = useState({ lot: '', expires_on: '', qty: '' });
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      const lots: any[] = (p?.lots ?? []).filter((l) => qty[l.id] !== undefined && qty[l.id] !== '').map((l) => ({ id: l.id, qty: Number(qty[l.id]) }));
      if (Number(nl.qty) > 0) lots.push({ lot: nl.lot, expires_on: nl.expires_on || null, qty: Number(nl.qty) });
      await api.post(`/products/${productId}/count`, { lots });
      onDone();
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <Sheet title={`Inventario de ${name}`} onClose={onClose}>
      {!p ? <Loading /> : (
        <>
          <p className="muted small">Escribe cuántas unidades hay de verdad en cada lote. Queda anotado como conteo.</p>
          {p.lots!.length === 0 && <p className="muted">No hay unidades. Agrega un lote abajo.</p>}
          {p.lots!.map((l) => (
            <div key={l.id} className="lot-row">
              <div className="grow"><b>{l.lot || 'Sin lote'}</b><div className="muted small">Vence: {fmtExpiry(l.expires_on)} {l.expired && <span className="bad">· vencido</span>}</div></div>
              <input className="lot-qty" inputMode="numeric" placeholder={String(l.qty)} value={qty[l.id] ?? ''} onChange={(e) => setQty({ ...qty, [l.id]: e.target.value.replace(/\D/g, '') })} aria-label={`Cantidad del lote ${l.lot}`} />
            </div>
          ))}
          <h3 className="mt">Agregar unidades de otro lote</h3>
          <div className="three">
            <label>Lote<input value={nl.lot} placeholder="Opcional" onChange={(e) => setNl({ ...nl, lot: e.target.value })} /></label>
            <label>Vence<input type="date" value={nl.expires_on} onChange={(e) => setNl({ ...nl, expires_on: e.target.value })} /></label>
            <label>Cantidad<input inputMode="numeric" value={nl.qty} onChange={(e) => setNl({ ...nl, qty: e.target.value.replace(/\D/g, '') })} /></label>
          </div>
          <ErrorMsg error={err} />
          <button className="btn block mt" disabled={busy} onClick={save}>Guardar</button>
        </>
      )}
    </Sheet>
  );
}

const EMPTY = {
  name: '', brand: '', category_id: null as number | null, presentation: '', barcode: '', description: '', benefits: '', usage: '', ingredients: '',
  warnings: '', invima: '', needs: [] as string[], badges: [] as string[], price: null as number | null, compare_price: null as number | null,
  markup_pct: null as number | null, featured: false, active: true, ref_cost: null as number | null, stock: 0, lot: '', expires_on: '',
};

export function ProductEdit({ user }: { user: User }) {
  const { id } = useParams();
  const isNew = id === 'nuevo';
  const { data: p, reload } = useLoad<AdminProduct>(isNew ? null : `/products/${id}`);
  const { data: hist, reload: reloadHist } = useLoad<any>(isNew ? null : `/products/${id}/history`);
  const { data: all } = useLoad<AdminProduct[]>('/products');
  const { data: cats } = useLoad<Category[]>('/categories');
  const nav = useNavigate();
  const [form, setForm] = useState<typeof EMPTY | null>(isNew ? EMPTY : null);
  const [newPhoto, setNewPhoto] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [tab, setTab] = useState<'datos' | 'historial'>('datos');
  const [lots, setLots] = useState(false);
  const [discard, setDiscard] = useState<Lot | null>(null);
  if (!isNew && p && !form) setForm({ ...EMPTY, ...p, barcode: p.barcode ?? '', ref_cost: p.ref_cost } as any);
  const brands = [...new Set((all ?? []).map((x) => x.brand).filter(Boolean))];
  if (!form) return <AdminLayout user={user} title="Producto" back="/admin/productos"><Loading /></AdminLayout>;
  const set = (k: keyof typeof EMPTY, v: unknown) => setForm({ ...form, [k]: v });
  const txt = (k: keyof typeof EMPTY) => ({ value: String(form[k] ?? ''), onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k, e.target.value) });
  const toggle = (k: 'needs' | 'badges', v: string) => set(k, form[k].includes(v) ? form[k].filter((x) => x !== v) : [...form[k], v]);

  const save = async () => {
    setBusy(true); setErr(null); setMsg('');
    try {
      const { stock, ref_cost, lot, expires_on, ...rest } = form;
      const body = { ...rest, price: form.price ?? 0, barcode: form.barcode || null };
      if (isNew) {
        const r = await api.post<{ id: number }>('/products', { ...body, stock, cost: ref_cost, lot: lot || null, expires_on: expires_on || null });
        if (newPhoto) await api.put(`/products/${r.id}/photo`, { data_url: newPhoto });
        nav(`/admin/productos/${r.id}`, { replace: true });
      } else {
        await api.patch(`/products/${id}`, { ...body, ref_cost, draft: false });
        setMsg('Guardado'); setForm(null); await reload(); reloadHist();
      }
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const photo = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setErr(null);
    try {
      const data = await resizePhoto(file, 900, 0.85);
      if (isNew) setNewPhoto(data);
      else { await api.put(`/products/${id}/photo`, { data_url: data }); setForm(null); await reload(); }
    } catch (e) { setErr(e); } finally { setBusy(false); }
  };
  const review = async (action: 'apply' | 'keep') => { await api.post(`/products/${id}/price-review`, { action }); setForm(null); await reload(); reloadHist(); };
  const markup = form.markup_pct ?? p?.markup_used ?? 40;
  const margin = form.price && form.ref_cost ? Math.round(((form.price - form.ref_cost) / form.ref_cost) * 100) : null;
  const shown = newPhoto ?? p?.photo;

  return (
    <AdminLayout user={user} title={isNew ? 'Nuevo producto' : form.name || 'Producto'} back="/admin/productos"
      actions={!isNew && p?.active ? <a className="btn small ghost" href={`/producto/${p.slug}`} target="_blank" rel="noreferrer">Ver en tienda</a> : undefined}>
      {!isNew && (
        <div className="chips">
          <button className={`chip${tab === 'datos' ? ' on' : ''}`} onClick={() => setTab('datos')}>Datos</button>
          <button className={`chip${tab === 'historial' ? ' on' : ''}`} onClick={() => setTab('historial')}>Historial</button>
        </div>
      )}
      {tab === 'historial' && hist ? (
        <div className="card">
          <h3>Movimientos del inventario</h3>
          <div className="list compact">
            {hist.movements.map((m: any) => (
              <div key={m.id} className="list-row">
                <div className="grow">
                  <b>{MOVE[m.kind]}</b>
                  <div className="muted small">{fmtDateTime(m.created_at)}{m.lot ? ` · lote ${m.lot}` : ''}{m.order_number ? ` · Pedido #${m.order_number} ${m.customer_name}` : ''}{m.supplier_name ? ` · ${m.supplier_name}${m.campaign ? ' ' + m.campaign : ''}` : ''}{m.note ? ` · ${m.note}` : ''}{m.user_name ? ` · ${m.user_name}` : ''}</div>
                </div>
                <div className="right"><b className={m.qty > 0 ? 'ok' : 'bad'}>{m.qty > 0 ? '+' : ''}{m.qty}</b><div className="muted small">quedan {m.stock_after}</div></div>
              </div>
            ))}
          </div>
          <h3 className="mt">Cambios de precio</h3>
          {hist.prices.map((h: any, i: number) => <p key={i} className="small">{fmtDateTime(h.created_at)} · {h.old_price !== null ? `${fmtMoney(h.old_price)} → ` : ''}<b>{fmtMoney(h.new_price)}</b> <span className="muted">({h.reason})</span></p>)}
        </div>
      ) : (
        <>
          {p?.needs_price_review && (
            <div className="card warn">
              <b>Precio por revisar.</b> Con el último costo ({fmtMoney(p.ref_cost)}) y {p.markup_used}% de ganancia, el precio sugerido es <b>{fmtMoney(p.suggested_price)}</b>. Hoy está en {fmtMoney(p.price)}.
              <div className="row gap mt"><button className="btn small" onClick={() => review('apply')}>Usar {fmtMoney(p.suggested_price)}</button><button className="btn small ghost" onClick={() => review('keep')}>Dejar {fmtMoney(p.price)}</button></div>
            </div>
          )}
          <div className="card">
            <h3>Lo básico</h3>
            <div className="photo-row">
              <div className="photo-box">{shown ? <img src={shown} alt="" /> : <NoPhoto />}</div>
              <div>
                <label className="btn small ghost">{shown ? 'Cambiar foto' : 'Tomar o subir foto'}<input type="file" accept="image/*" hidden onChange={(e) => photo(e.target.files?.[0])} /></label>
                <p className="muted small">Se acomoda sola: cuadrada y liviana.</p>
              </div>
            </div>
            <label>Nombre del producto<input placeholder="Ej: Colágeno hidrolizado con biotina" {...txt('name')} /></label>
            <div className="two">
              <label>Precio de venta<MoneyInput value={form.price} onChange={(v) => set('price', v)} /></label>
              <label>Presentación<input placeholder="Ej: 60 cápsulas, 500 g, 30 ml" {...txt('presentation')} /></label>
            </div>
            <label>Categoría</label>
            <div className="chips">{(cats ?? []).filter((c) => c.active).map((c) => <button key={c.id} className={`chip${form.category_id === c.id ? ' on' : ''}`} onClick={() => set('category_id', form.category_id === c.id ? null : c.id)}>{c.name}</button>)}</div>
            {isNew && (
              <div className="three">
                <label>Cantidad que tienes<input inputMode="numeric" value={form.stock || ''} placeholder="0" onChange={(e) => set('stock', Number(e.target.value.replace(/\D/g, '') || 0))} /></label>
                <label>Vence<input type="date" {...txt('expires_on')} /></label>
                <label>Lote<input placeholder="Opcional" {...txt('lot')} /></label>
              </div>
            )}
            <label className="check-row mt"><input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} /> Mostrar en la tienda</label>
          </div>

          {!isNew && p && (
            <div className="card">
              <div className="row between"><h3>Inventario: {p.stock} unidades</h3><button className="btn small ghost" onClick={() => setLots(true)}>Contar o agregar lote</button></div>
              {!p.lots!.length ? <p className="muted">No hay unidades. Usa «Contar o agregar lote» o registra una entrada de mercancía.</p> : (
                <div className="list compact">
                  {p.lots!.map((l) => (
                    <div key={l.id} className="list-row">
                      <div className="grow"><b>{l.lot || 'Sin lote'}</b> <ExpiryTag d={l.expires_on} /><div className="muted small">Vence: {fmtExpiry(l.expires_on)}</div></div>
                      <b>{l.qty}</b>
                      <button className="btn small ghost danger" onClick={() => setDiscard(l)}>Dar de baja</button>
                    </div>
                  ))}
                </div>
              )}
              <p className="muted small">Al vender, la app saca primero del lote que vence antes.</p>
            </div>
          )}

          <div className="card">
            <button className="row between plain block-btn" onClick={() => setMore(!more)} aria-expanded={more}>
              <h3>Más detalles <span className="muted small">(opcional: marca, descripción, beneficios, costo…)</span></h3><span>{more ? '−' : '+'}</span>
            </button>
            {more && (
              <>
                <div className="two">
                  <label>Marca o laboratorio<input list="brands" {...txt('brand')} /><datalist id="brands">{brands.map((b) => <option key={b} value={b} />)}</datalist></label>
                  <label>Código de barras<input inputMode="numeric" {...txt('barcode')} /></label>
                </div>
                <div className="two">
                  <label>Precio antes (para mostrar oferta)<MoneyInput value={form.compare_price} onChange={(v) => set('compare_price', v)} placeholder="Opcional" /></label>
                  <label>Registro INVIMA<input placeholder="Ej: SD2021-0001234" {...txt('invima')} /></label>
                </div>
                <div className="two">
                  <label>Costo{isNew ? ' (opcional)' : ''}<MoneyInput value={form.ref_cost} onChange={(v) => set('ref_cost', v)} placeholder="Lo que te cuesta" /></label>
                  <label>% de ganancia<input inputMode="numeric" placeholder={`${p?.markup_used ?? 40} (general)`} value={form.markup_pct ?? ''} onChange={(e) => set('markup_pct', e.target.value === '' ? null : Number(e.target.value.replace(/\D/g, '')))} /></label>
                </div>
                {form.ref_cost !== null && <p className="muted small">Con {markup}% el precio sería {fmtMoney(Math.ceil((form.ref_cost * (1 + markup / 100)) / 100) * 100)}.{margin !== null && <> Hoy ganas {margin}% sobre el costo ({fmtMoney((form.price ?? 0) - form.ref_cost)} por unidad).</>}</p>}
                <label>Descripción<textarea rows={3} placeholder="Qué es y para quién es" {...txt('description')} /></label>
                <label>Beneficios <span className="muted">(uno por línea)</span><textarea rows={3} placeholder={'Apoya las defensas\nAporta energía'} {...txt('benefits')} /></label>
                <label>Modo de uso<textarea rows={2} placeholder="Ej: tomar 1 cápsula al día con el desayuno" {...txt('usage')} /></label>
                <label>Ingredientes<textarea rows={2} {...txt('ingredients')} /></label>
                <label>Advertencias<textarea rows={2} placeholder="Ej: no recomendado en embarazo" {...txt('warnings')} /></label>
                <label>¿Para qué sirve? (ayuda a encontrarlo en la tienda)</label>
                <div className="chips">{Object.entries(NEEDS).map(([k, n]) => <button key={k} className={`chip${form.needs.includes(k) ? ' on' : ''}`} onClick={() => toggle('needs', k)}>{n.label}</button>)}</div>
                <label>Sellos</label>
                <div className="chips">{Object.entries(BADGES).map(([k, l]) => <button key={k} className={`chip${form.badges.includes(k) ? ' on' : ''}`} onClick={() => toggle('badges', k)}>{l}</button>)}</div>
                <label className="check-row"><input type="checkbox" checked={form.featured} onChange={(e) => set('featured', e.target.checked)} /> Destacar en el inicio de la tienda</label>
              </>
            )}
          </div>
          <ErrorMsg error={err} />
          {msg && <div className="msg ok">{msg}</div>}
          <div className="sticky-foot"><button className="btn block" disabled={busy || !form.name.trim() || form.price === null} onClick={save}>{busy ? 'Guardando…' : isNew ? 'Crear producto' : 'Guardar cambios'}</button></div>
        </>
      )}
      {lots && p && <LotsSheet productId={p.id} name={p.name} onClose={() => setLots(false)} onDone={() => { setLots(false); setForm(null); reload(); reloadHist(); }} />}
      {discard && (
        <Sheet title="Dar de baja el lote" onClose={() => setDiscard(null)}>
          <p>Salen <b>{discard.qty}</b> unidades del lote <b>{discard.lot || 'sin lote'}</b> (vence {fmtExpiry(discard.expires_on)}). Úsalo para vencidos o dañados.</p>
          <button className="btn danger block" onClick={async () => {
            try { await api.post(`/products/${id}/lots/${discard.id}/discard`, { reason: discard.expired ? 'Vencido' : 'Baja' }); setDiscard(null); setForm(null); reload(); reloadHist(); }
            catch (e) { setErr(e); setDiscard(null); }
          }}>Sí, dar de baja</button>
        </Sheet>
      )}
    </AdminLayout>
  );
}
