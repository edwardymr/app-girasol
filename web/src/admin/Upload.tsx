import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, ApiError, type User } from '../api';
import { fmtMoney } from '../format';
import { resizePhoto } from '../photo';
import { NoPhoto } from '../store/ProductCard';
import { AdminLayout, ErrorMsg, Loading, MoneyInput, useLoad } from './common';
import type { AdminProduct, Category } from './Products';

interface Done { file: string; thumb: string; name?: string; matched?: boolean; error?: string }

/** Subir muchas fotos de una vez: cada foto queda como un producto por completar (o se le pone al que tenga ese nombre). */
export function UploadPhotos({ user }: { user: User }) {
  const [items, setItems] = useState<Done[]>([]);
  const [busy, setBusy] = useState(false);
  const run = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    const list = [...files];
    for (const file of list) {
      let thumb = '';
      try {
        thumb = await resizePhoto(file, 900, 0.85);
        const r = await api.post<{ name: string; matched: boolean }>('/products/from-photo', { file_name: file.name, data_url: thumb });
        setItems((c) => [{ file: file.name, thumb, name: r.name, matched: r.matched }, ...c]);
      } catch (e) {
        setItems((c) => [{ file: file.name, thumb, error: e instanceof ApiError || e instanceof Error ? e.message : 'No se pudo subir' }, ...c]);
      }
    }
    setBusy(false);
  };
  const created = items.filter((i) => i.name && !i.matched).length;
  return (
    <AdminLayout user={user} title="Subir fotos" back="/admin/productos">
      <label className={`drop${busy ? ' busy' : ''}`}>
        <input type="file" accept="image/*" multiple hidden disabled={busy} onChange={(e) => { run(e.target.files); e.target.value = ''; }} />
        <span className="drop-ico">📷</span>
        <b>{busy ? `Subiendo… (${items.length} listas)` : 'Escoge las fotos de tus productos'}</b>
        <span className="muted small">Puedes escoger muchas a la vez desde el celular o el computador. Si la foto se llama como el producto (ej. «Moringa en polvo.jpg»), el nombre queda listo.</span>
      </label>
      {items.length > 0 && (
        <>
          <div className="row between mt"><h3>{items.length} foto{items.length === 1 ? '' : 's'} subida{items.length === 1 ? '' : 's'}</h3>
            {created > 0 && !busy && <Link className="btn" to="/admin/productos/completar">Completar {created} producto{created === 1 ? '' : 's'} →</Link>}</div>
          <div className="thumb-grid">
            {items.map((i, k) => (
              <div key={k} className={`thumb${i.error ? ' err' : ''}`}>
                {i.thumb ? <img src={i.thumb} alt="" /> : <NoPhoto />}
                <small>{i.error ? i.error : i.matched ? `Foto puesta a «${i.name}»` : i.name}</small>
              </div>
            ))}
          </div>
        </>
      )}
    </AdminLayout>
  );
}

function DraftCard({ p, cats, onDone }: { p: AdminProduct; cats: Category[]; onDone: () => void }) {
  const [f, setF] = useState({ name: p.name === 'Producto nuevo' || p.name.startsWith('Producto nuevo (') ? '' : p.name, price: p.price || null as number | null, category_id: p.category_id, presentation: p.presentation, qty: '', expires_on: '', lot: '' });
  const [photo, setPhoto] = useState(p.photo);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const publish = async () => {
    setBusy(true); setErr(null);
    try {
      await api.post(`/products/${p.id}/publish`, { name: f.name, price: f.price ?? 0, category_id: f.category_id, presentation: f.presentation, qty: Number(f.qty || 0), expires_on: f.expires_on || null, lot: f.lot || null });
      onDone();
    } catch (e) { setErr(e); setBusy(false); }
  };
  const remove = async () => {
    setBusy(true);
    try { await api.del(`/products/${p.id}`); onDone(); } catch (e) { setErr(e); setBusy(false); }
  };
  const changePhoto = async (file?: File) => {
    if (!file) return;
    const data = await resizePhoto(file, 900, 0.85);
    await api.put(`/products/${p.id}/photo`, { data_url: data });
    setPhoto(data);
  };
  return (
    <div className="draft">
      <label className="draft-photo" title="Cambiar foto">{photo ? <img src={photo} alt="" /> : <NoPhoto />}<input type="file" accept="image/*" hidden onChange={(e) => changePhoto(e.target.files?.[0])} /></label>
      <div className="draft-fields">
        <input placeholder="Nombre del producto" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Nombre" />
        <div className="two tight">
          <MoneyInput value={f.price} onChange={(v) => setF({ ...f, price: v })} placeholder="Precio" aria-label="Precio" />
          <input placeholder="Presentación (60 cáps.)" value={f.presentation} onChange={(e) => setF({ ...f, presentation: e.target.value })} aria-label="Presentación" />
        </div>
        <select value={f.category_id ?? ''} onChange={(e) => setF({ ...f, category_id: e.target.value ? Number(e.target.value) : null })} aria-label="Categoría">
          <option value="">Categoría…</option>
          {cats.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <div className="three tight">
          <input inputMode="numeric" placeholder="Cantidad" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/\D/g, '') })} aria-label="Cantidad" />
          <input type="date" value={f.expires_on} onChange={(e) => setF({ ...f, expires_on: e.target.value })} aria-label="Vence" title="Vence" />
          <input placeholder="Lote" value={f.lot} onChange={(e) => setF({ ...f, lot: e.target.value })} aria-label="Lote" />
        </div>
        <ErrorMsg error={err} />
        <div className="row gap">
          <button className="btn small grow" disabled={busy || !f.name.trim() || !f.price} onClick={publish}>Publicar en la tienda</button>
          <button className="btn small ghost danger" disabled={busy} onClick={remove} title="Borrar (se subió por error)">Borrar</button>
        </div>
        <Link to={`/admin/productos/${p.id}`} className="link small">Más detalles…</Link>
      </div>
    </div>
  );
}

/** Productos subidos con foto o desde una lista, que faltan por completar. */
export function Complete({ user }: { user: User }) {
  const { data, reload } = useLoad<AdminProduct[]>('/products');
  const { data: cats } = useLoad<Category[]>('/categories');
  const drafts = (data ?? []).filter((p) => p.draft);
  return (
    <AdminLayout user={user} title={`Por completar${data ? ` (${drafts.length})` : ''}`} back="/admin/productos">
      <p className="muted">Ponle nombre, precio y categoría a cada uno. La cantidad y el vencimiento son opcionales. Al publicarlo aparece en la tienda.</p>
      {!data || !cats ? <Loading /> : !drafts.length ? (
        <div className="empty"><p>No hay productos por completar.</p><Link className="btn" to="/admin/productos/subir-fotos">Subir fotos</Link></div>
      ) : (
        <div className="draft-grid">{drafts.map((p) => <DraftCard key={p.id} p={p} cats={cats} onDone={reload} />)}</div>
      )}
    </AdminLayout>
  );
}

/** "Omega 3 x 60 - $45.900" → { name, price } */
export function parseLine(line: string): { name: string; price: number | null } | null {
  const t = line.replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const m = /^(.*?)[\s\t]*[-–:|=]?[\s\t]*\$?\s*(\d{1,3}(?:[.,]\d{3})+|\d{3,})(?:[.,]00)?\s*(?:cop|pesos)?$/i.exec(t);
  if (!m || !m[1].trim()) return { name: t.replace(/[-–:|]+$/, '').trim(), price: null };
  return { name: m[1].replace(/[-–:|$\s]+$/, '').trim(), price: Number(m[2].replace(/[.,]/g, '')) };
}

export function BulkList({ user }: { user: User }) {
  const { data: cats } = useLoad<Category[]>('/categories');
  const [text, setText] = useState('');
  const [cat, setCat] = useState<number | null>(null);
  const [err, setErr] = useState<unknown>(null);
  const [res, setRes] = useState<{ created: number; updated: number } | null>(null);
  const rows = useMemo(() => text.split(/\r?\n/).map(parseLine).filter(Boolean) as { name: string; price: number | null }[], [text]);
  const save = async () => {
    setErr(null);
    try { setRes(await api.post('/products/bulk', { items: rows.map((r) => ({ ...r, category_id: cat })) })); setText(''); } catch (e) { setErr(e); }
  };
  return (
    <AdminLayout user={user} title="Pegar lista de precios" back="/admin/productos">
      {res && <div className="msg ok">Listo: {res.created} productos nuevos por completar{res.updated ? ` y ${res.updated} precios actualizados` : ''}. <Link to="/admin/productos/completar">Completarlos →</Link></div>}
      <div className="card">
        <p className="muted">Pega un producto por línea con su precio al final. Sirve copiar de Excel o de un mensaje de WhatsApp. Los que ya existen solo cambian de precio.</p>
        <textarea rows={9} placeholder={'Omega 3 x 60 cápsulas - 45.900\nMoringa en polvo 250 g  $28.000\nTé verde con jengibre\t12500'} value={text} onChange={(e) => setText(e.target.value)} />
        <label>Categoría para todos (opcional)
          <select value={cat ?? ''} onChange={(e) => setCat(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Sin categoría por ahora</option>
            {(cats ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      </div>
      {rows.length > 0 && (
        <div className="card">
          <h3>Así quedan ({rows.length})</h3>
          <div className="list compact">
            {rows.slice(0, 200).map((r, i) => <div key={i} className="list-row"><span className="grow">{r.name}</span>{r.price ? <b>{fmtMoney(r.price)}</b> : <span className="bad small">sin precio</span>}</div>)}
          </div>
          <ErrorMsg error={err} />
          <button className="btn block mt" onClick={save}>Crear {rows.length} producto{rows.length === 1 ? '' : 's'}</button>
        </div>
      )}
    </AdminLayout>
  );
}
