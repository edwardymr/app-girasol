import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { BADGES, Ico, NEEDS } from '../brand';
import { useCart } from '../cart';
import { fmtMoney, waLink } from '../format';
import { Grid } from './Catalog';
import { minLocalRate, useStore, type Product } from './data';
import { addPayload, discountPct, ProductImage } from './ProductCard';

const lines = (t: string) => t.split(/\n+/).map((x) => x.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);

export default function ProductPage() {
  const { key } = useParams();
  const { products, config } = useStore();
  const [p, setP] = useState<Product | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [qty, setQty] = useState(1);
  const [tab, setTab] = useState('descripcion');
  const cart = useCart();

  useEffect(() => {
    setErr(null); setQty(1); setTab('descripcion');
    const local = products?.find((x) => x.slug === key);
    if (local) { setP(local); return; }
    api.get<Product>(`/store/products/${encodeURIComponent(key ?? '')}`).then(setP).catch((e) => setErr(e instanceof ApiError ? e.message : 'No se pudo cargar'));
  }, [key, products]);

  useEffect(() => { if (p) document.title = `${p.name}${p.brand ? ` – ${p.brand}` : ''} | Girasol Tienda Naturista`; return () => { document.title = 'Girasol · Tienda Naturista'; }; }, [p]);

  if (err) return <div className="wrap narrow center"><p className="empty">{err}</p><Link className="btn" to="/tienda">Ver todos los productos</Link></div>;
  if (!p) return <div className="wrap"><div className="pdp skeleton-pdp" /></div>;
  const cat = config?.categories.find((c) => c.id === p.category_id);
  const related = (products ?? []).filter((x) => x.id !== p.id && (x.in_stock || x.ask_price) && (x.category_id === p.category_id || x.needs.some((n) => p.needs.includes(n)))).slice(0, 4);
  const off = discountPct(p);
  const tabs: [string, string, string][] = ([
    ['descripcion', 'Descripción', p.description], ['beneficios', 'Beneficios', p.benefits], ['uso', 'Modo de uso', p.usage],
    ['ingredientes', 'Ingredientes', p.ingredients], ['advertencias', 'Advertencias', p.warnings],
  ] as [string, string, string][]).filter(([, , v]) => v.trim());
  const current = tabs.find((t) => t[0] === tab) ?? tabs[0];
  const wa = config?.whatsapp;
  return (
    <div className="wrap">
      <nav className="crumbs"><Link to="/">Inicio</Link> / <Link to="/tienda">Tienda</Link>{cat && <> / <Link to={`/categoria/${cat.slug}`}>{cat.name}</Link></>} / <span>{p.name}</span></nav>
      <div className="pdp">
        <div className="pdp-img">
          <ProductImage p={p} />
          {!p.in_stock && !p.ask_price && <span className="tag tag-out">Agotado</span>}
          {p.in_stock && off > 0 && <span className="tag tag-sale">−{off}%</span>}
        </div>
        <div className="pdp-info">
          {p.brand && <span className="p-brand">{p.brand}</span>}
          <h1>{p.name}</h1>
          {p.presentation && <p className="pdp-pres">{p.presentation}</p>}
          {(p.badges.length > 0 || p.needs.length > 0) && (
            <div className="pdp-tags">
              {p.badges.map((b) => <span key={b} className="pill leaf">{BADGES[b]}</span>)}
              {p.needs.map((n) => NEEDS[n] && <Link key={n} to={`/tienda?n=${n}`} className="pill">{NEEDS[n].label}</Link>)}
            </div>
          )}
          <div className="pdp-price">
            {p.ask_price ? <span className="ask">Precio por confirmar</span> : <b>{fmtMoney(p.price)}</b>}
            {off > 0 && <><s>{fmtMoney(p.compare_price)}</s><span className="save">Ahorras {fmtMoney((p.compare_price ?? 0) - p.price)}</span></>}
          </div>
          {p.ask_price ? (
            <>
              <p className="muted">Escríbenos y te contamos el precio y si lo tenemos disponible para entrega hoy.</p>
              {wa && <a className="btn wa block" href={waLink(wa, `Hola Girasol, ¿qué precio tiene ${p.name}${p.presentation ? ` (${p.presentation})` : ''}?`)} target="_blank" rel="noreferrer">Preguntar el precio por WhatsApp</a>}
            </>
          ) : p.in_stock ? (
            <>
              <p className={`stock-line${p.stock <= 3 ? ' low' : ''}`}><span className="dot" />{p.stock <= 3 ? `¡Últimas ${p.stock} unidades!` : 'Disponible para entrega inmediata'}</p>
              <div className="pdp-buy">
                <div className="qty big">
                  <button aria-label="Uno menos" onClick={() => setQty(Math.max(1, qty - 1))}>−</button>
                  <span>{qty}</span>
                  <button aria-label="Uno más" disabled={qty >= p.stock} onClick={() => setQty(Math.min(p.stock, qty + 1))}>+</button>
                </div>
                <button className="btn grow" onClick={() => { cart.add(addPayload(p), qty); cart.setOpen(true); }}>Agregar al carrito</button>
              </div>
              {wa && <a className="btn wa-outline block" href={waLink(wa, `Hola Girasol, quiero comprar ${qty} × ${p.name}${p.presentation ? ` (${p.presentation})` : ''}`)} target="_blank" rel="noreferrer">Comprar por WhatsApp</a>}
            </>
          ) : (
            <div className="notice">
              Este producto está agotado por ahora.
              {wa && <> <a href={waLink(wa, `Hola, ¿cuándo vuelve a llegar ${p.name}?`)} target="_blank" rel="noreferrer">Pregúntanos cuándo llega</a>.</>}
            </div>
          )}
          <ul className="pdp-perks">
            <li><span className="ico">{Ico.camion}</span><div><b>Domicilio en Bogotá</b> desde {fmtMoney(minLocalRate(config))}{config?.free_local_from ? `, gratis desde ${fmtMoney(config.free_local_from)}` : ''}</div></li>
            <li><span className="ico">{Ico.billete}</span><div><b>Paga al recibir</b> en efectivo o por transferencia</div></li>
            <li><span className="ico">{Ico.pin}</span><div><b>Envíos a toda Colombia</b> desde {fmtMoney(config?.national_main_rate ?? 15000)}</div></li>
          </ul>
          <button type="button" className="share-btn" onClick={async () => {
            const url = window.location.href; const text = `${p.name} en Girasol Tienda Naturista`;
            if (navigator.share) { try { await navigator.share({ title: p.name, text, url }); } catch { /* cancelado */ } }
            else window.open(`https://wa.me/?text=${encodeURIComponent(`${text}: ${url}`)}`, '_blank', 'noopener');
          }}>↗ Compartir este producto</button>
          {tabs.length > 0 && (
            <div className="pdp-tabs">
              <div className="tab-row" role="tablist">
                {tabs.map(([k, label]) => <button key={k} role="tab" aria-selected={current[0] === k} className={current[0] === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>)}
              </div>
              <div className="tab-body">
                {current[0] === 'beneficios'
                  ? <ul className="benefits">{lines(current[2]).map((t, i) => <li key={i}>{t}</li>)}</ul>
                  : lines(current[2]).map((t, i) => <p key={i}>{t}</p>)}
              </div>
            </div>
          )}
          {p.invima && <p className="muted small">Registro sanitario INVIMA: {p.invima}</p>}
          <p className="disclaimer">Este producto no es un medicamento. No reemplaza una alimentación balanceada ni el tratamiento indicado por tu médico.</p>
        </div>
      </div>
      {related.length > 0 && (
        <section>
          <div className="section-head"><div><span className="kicker">Para ti</span><h2>También te puede interesar</h2></div></div>
          <Grid list={related} />
        </section>
      )}
    </div>
  );
}
