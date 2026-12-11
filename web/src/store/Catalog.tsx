import { useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Ico, NEEDS } from '../brand';
import { norm } from '../format';
import { useStore, type Product } from './data';
import ProductCard from './ProductCard';

export function Grid({ list }: { list: Product[] }) {
  return <div className="p-grid">{list.map((p) => <ProductCard key={p.id} p={p} />)}</div>;
}

export function StoreError() {
  const { error, reload } = useStore();
  if (!error) return null;
  return <div className="notice">No pudimos cargar los productos. Revisa tu internet. <button className="link" onClick={reload}>Intentar de nuevo</button></div>;
}

export function Skeleton() {
  return <div className="p-grid">{Array.from({ length: 8 }, (_, i) => <div key={i} className="p-card skeleton" />)}</div>;
}

const SORTS: Record<string, [string, (a: Product, b: Product) => number]> = {
  relevancia: ['Recomendados', (a, b) => Number(b.in_stock || !!b.ask_price) - Number(a.in_stock || !!a.ask_price) || Number(b.featured) - Number(a.featured) || b.sold - a.sold || a.name.localeCompare(b.name, 'es')],
  vendidos: ['Más vendidos', (a, b) => b.sold - a.sold],
  menor: ['Precio: menor a mayor', (a, b) => a.price - b.price],
  mayor: ['Precio: mayor a menor', (a, b) => b.price - a.price],
  nuevos: ['Más nuevos', (a, b) => b.created_at.localeCompare(a.created_at)],
  nombre: ['Nombre A–Z', (a, b) => a.name.localeCompare(b.name, 'es')],
};

export default function Catalog({ offers = false }: { offers?: boolean }) {
  const { products, config } = useStore();
  const { slug } = useParams();
  const [sp, setSp] = useSearchParams();
  const [showFilters, setShowFilters] = useState(false);
  const cat = config?.categories.find((c) => c.slug === slug) ?? null;
  const need = sp.get('n') ?? '', brand = sp.get('m') ?? '', q = sp.get('q') ?? '', sort = sp.get('o') ?? 'relevancia', stockOnly = sp.get('d') === '1';
  const base = useMemo(() => (products ?? []).filter((p) => (!cat || p.category_id === cat.id) && (!offers || (p.compare_price && p.compare_price > p.price))), [products, cat, offers]);
  const maxAll = useMemo(() => Math.max(0, ...base.map((p) => p.price)), [base]);
  const max = Number(sp.get('max') ?? 0) || maxAll;
  const brands = useMemo(() => [...new Set(base.map((p) => p.brand).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es')), [base]);
  const needs = useMemo(() => Object.keys(NEEDS).filter((k) => base.some((p) => p.needs.includes(k))), [base]);
  const set = (k: string, v: string) => { const n = new URLSearchParams(sp); if (v) n.set(k, v); else n.delete(k); setSp(n, { replace: true }); };

  const list = useMemo(() => {
    if (!products) return null;
    const k = norm(q.trim());
    return base
      .filter((p) => (!need || p.needs.includes(need)) && (!brand || p.brand === brand) && p.price <= max && (!stockOnly || p.in_stock || p.ask_price)
        && (!k || norm(`${p.name} ${p.brand} ${p.presentation} ${p.description} ${p.benefits}`).includes(k)))
      .sort(SORTS[sort]?.[1] ?? SORTS.relevancia[1]);
  }, [products, base, need, brand, q, max, sort, stockOnly]);

  const active = [need, brand, q, sp.get('max'), stockOnly ? '1' : ''].filter(Boolean).length;
  const title = offers ? 'Ofertas' : cat ? cat.name : q ? `Resultados para «${q}»` : need ? NEEDS[need]?.label ?? 'Productos' : 'Todos los productos';
  return (
    <div className="wrap">
      <nav className="crumbs"><Link to="/">Inicio</Link> / {cat || offers ? <><Link to="/tienda">Tienda</Link> / <span>{title}</span></> : <span>Tienda</span>}</nav>
      <div className="cat-head">
        {cat && <span className="cat-ico big">{Ico[cat.icon] ?? Ico.hoja}</span>}
        <div><h1>{title}</h1>{list && <p className="muted">{list.length} producto{list.length === 1 ? '' : 's'}</p>}</div>
      </div>
      {!cat && !offers && config && (
        <div className="chips scroll cat-chips">
          {config.categories.filter((c) => c.count > 0).map((c) => <Link key={c.id} className="chip" to={`/categoria/${c.slug}${q ? `?q=${encodeURIComponent(q)}` : ''}`}>{c.name}</Link>)}
        </div>
      )}
      <div className="catalog">
        <aside className={`filters${showFilters ? ' open' : ''}`}>
          {config && (
            <div className="filter-group">
              <h4>Categorías</h4>
              <div className="f-list">
                <Link to={`/tienda${sp.toString() ? `?${sp}` : ''}`} className={!cat && !offers ? 'on' : ''}>Todas</Link>
                {config.categories.filter((c) => c.count > 0).map((c) => <Link key={c.id} to={`/categoria/${c.slug}${sp.toString() ? `?${sp}` : ''}`} className={cat?.id === c.id ? 'on' : ''}>{c.name}<small>{c.count}</small></Link>)}
              </div>
            </div>
          )}
          {needs.length > 0 && (
            <div className="filter-group">
              <h4>Para qué lo necesitas</h4>
              <div className="chips">{needs.map((k) => <button key={k} className={`chip${need === k ? ' on' : ''}`} onClick={() => set('n', need === k ? '' : k)}>{NEEDS[k].label}</button>)}</div>
            </div>
          )}
          {brands.length > 1 && (
            <div className="filter-group">
              <h4>Marca</h4>
              <div className="chips">{brands.map((b) => <button key={b} className={`chip${brand === b ? ' on' : ''}`} onClick={() => set('m', brand === b ? '' : b)}>{b}</button>)}</div>
            </div>
          )}
          {maxAll > 0 && (
            <div className="filter-group">
              <h4>Precio hasta <b>${Math.round(max / 1000)} mil</b></h4>
              <input type="range" min={Math.min(...base.map((p) => p.price))} max={maxAll} step={500} value={max}
                onChange={(e) => set('max', Number(e.target.value) >= maxAll ? '' : e.target.value)} aria-label="Precio máximo" />
            </div>
          )}
          <label className="check-row"><input type="checkbox" checked={stockOnly} onChange={(e) => set('d', e.target.checked ? '1' : '')} /> Solo disponibles</label>
          {active > 0 && <button className="link mt" onClick={() => setSp(new URLSearchParams(), { replace: true })}>Quitar filtros</button>}
        </aside>
        <section className="grow">
          <div className="toolbar">
            <button className="btn ghost small only-mobile" onClick={() => setShowFilters(!showFilters)}>Filtros{active ? ` (${active})` : ''}</button>
            {q && <span className="pill">«{q}» <button className="link" aria-label="Quitar búsqueda" onClick={() => set('q', '')}>✕</button></span>}
            {need && <span className="pill">{NEEDS[need]?.label} <button className="link" aria-label="Quitar" onClick={() => set('n', '')}>✕</button></span>}
            <label className="sort">
              <span className="muted small">Ordenar por</span>
              <select value={sort} onChange={(e) => set('o', e.target.value === 'relevancia' ? '' : e.target.value)}>
                {Object.entries(SORTS).map(([k, [label]]) => <option key={k} value={k}>{label}</option>)}
              </select>
            </label>
          </div>
          <StoreError />
          {!list ? <Skeleton /> : list.length ? <Grid list={list} /> : (
            <div className="empty">
              <p>No encontramos productos con esos filtros.</p>
              {config?.whatsapp && <p className="small">¿Buscas algo en especial? <a href={`https://wa.me/57${config.whatsapp}?text=${encodeURIComponent(`Hola Girasol, ¿tienen ${q || 'este producto'}?`)}`} target="_blank" rel="noreferrer">Pregúntanos por WhatsApp</a>.</p>}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
