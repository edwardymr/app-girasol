import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { Ico, Logo } from '../brand';
import { useCart } from '../cart';
import { fmtMoney, norm, waLink } from '../format';
import { minLocalRate, useStore } from './data';
import { NoPhoto } from './ProductCard';

export { Logo };

export const Icon = {
  search: <svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>,
  bag: <svg viewBox="0 0 24 24"><path d="M5 8h14l-1 12H6z" /><path d="M9 8V6a3 3 0 0 1 6 0v2" /></svg>,
  menu: <svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16" /></svg>,
  close: <svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18" /></svg>,
  wa: <svg viewBox="0 0 24 24"><path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3z" /><path d="M8.8 8.5c.2-.5.5-.5.8-.5h.5c.2 0 .4 0 .5.4l.7 1.6c.1.2 0 .4-.1.6l-.5.6c-.1.1-.2.3 0 .5.3.6.8 1.2 1.3 1.6.6.5 1.2.8 1.6 1 .2.1.4.1.5-.1l.7-.8c.2-.2.4-.2.6-.1l1.5.7c.2.1.4.2.4.4 0 .5-.2 1.2-.8 1.6-.5.3-1.3.5-2.6 0a10 10 0 0 1-4.6-4.2c-.6-1-.7-1.9-.5-2.6z" fill="currentColor" stroke="none" /></svg>,
  ig: <svg viewBox="0 0 24 24"><rect x="3.5" y="3.5" width="17" height="17" rx="5" /><circle cx="12" cy="12" r="4" /><circle cx="17.2" cy="6.8" r=".8" fill="currentColor" /></svg>,
  fb: <svg viewBox="0 0 24 24"><path d="M14 8.5h2.5V5H14a3.5 3.5 0 0 0-3.5 3.5V11H8v3.5h2.5V21H14v-6.5h2.5L17 11h-3V9a.5.5 0 0 1 .5-.5z" /></svg>,
  tt: <svg viewBox="0 0 24 24"><path d="M14 3v11.5a3.5 3.5 0 1 1-3.5-3.5" /><path d="M14 3c.4 2.6 2.2 4.4 5 4.6" /></svg>,
};

function CartDrawer() {
  const cart = useCart();
  const nav = useNavigate();
  const { config } = useStore();
  if (!cart.open) return null;
  const free = config?.free_local_from ?? 0;
  const missing = free > 0 ? Math.max(0, free - cart.subtotal) : 0;
  return (
    <div className="drawer-backdrop" onClick={() => cart.setOpen(false)}>
      <aside className="drawer" role="dialog" aria-label="Tu carrito" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <h2>Tu carrito</h2>
          <button className="icon-btn" aria-label="Cerrar" onClick={() => cart.setOpen(false)}>{Icon.close}</button>
        </div>
        {!cart.items.length ? (
          <div className="drawer-empty">
            <NoPhoto />
            <p>Tu carrito está vacío.</p>
            <button className="btn" onClick={() => { cart.setOpen(false); nav('/tienda'); }}>Ver productos</button>
          </div>
        ) : (
          <>
            {free > 0 && (
              <div className="free-bar">
                <p>{missing > 0 ? <>Te faltan <b>{fmtMoney(missing)}</b> para el domicilio gratis en Bogotá</> : <>¡Tienes <b>domicilio gratis</b> en Bogotá!</>}</p>
                <div className="free-track"><span style={{ width: `${Math.min(100, (cart.subtotal / free) * 100)}%` }} /></div>
              </div>
            )}
            <ul className="cart-list">
              {cart.items.map((i) => (
                <li key={i.product_id}>
                  <div className="cart-thumb">{i.photo ? <img src={i.photo} alt="" /> : <NoPhoto />}</div>
                  <div className="grow">
                    <Link to={`/producto/${i.slug}`} onClick={() => cart.setOpen(false)} className="cart-name">{i.name}</Link>
                    {i.brand && <div className="muted small">{i.brand}</div>}
                    <div className="qty">
                      <button aria-label="Uno menos" onClick={() => (i.qty > 1 ? cart.setQty(i.product_id, i.qty - 1) : cart.remove(i.product_id))}>−</button>
                      <span>{i.qty}</span>
                      <button aria-label="Uno más" disabled={i.qty >= i.stock} onClick={() => cart.setQty(i.product_id, i.qty + 1)}>+</button>
                    </div>
                  </div>
                  <div className="cart-price">
                    <b>{fmtMoney(i.price * i.qty)}</b>
                    <button className="link small" onClick={() => cart.remove(i.product_id)}>Quitar</button>
                  </div>
                </li>
              ))}
            </ul>
            <div className="drawer-foot">
              <div className="row between"><span>Subtotal</span><b>{fmtMoney(cart.subtotal)}</b></div>
              <p className="muted small">El envío se calcula al finalizar: domicilio en Bogotá, recoger en el local o envío nacional.</p>
              <button className="btn block" onClick={() => { cart.setOpen(false); nav('/finalizar'); }}>Finalizar compra</button>
              <button className="link block-link" onClick={() => cart.setOpen(false)}>Seguir comprando</button>
            </div>
          </>
        )}
      </aside>
    </div>
  );
}

/** Buscador con sugerencias mientras se escribe. */
function SearchBar({ onDone }: { onDone?: () => void }) {
  const { products } = useStore();
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const box = useRef<HTMLFormElement>(null);
  const hits = useMemo(() => {
    const k = norm(q.trim());
    if (k.length < 2 || !products) return [];
    return products.filter((p) => norm(`${p.name} ${p.brand} ${p.presentation}`).includes(k)).slice(0, 6);
  }, [q, products]);
  useEffect(() => {
    const h = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', h);
    return () => document.removeEventListener('mousedown', h);
  }, []);
  const go = (to: string) => { setOpen(false); setQ(''); onDone?.(); nav(to); };
  return (
    <form ref={box} className="s-search" role="search" onSubmit={(e) => { e.preventDefault(); if (q.trim()) go(`/tienda?q=${encodeURIComponent(q.trim())}`); }}>
      {Icon.search}
      <input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        placeholder="Busca vitaminas, tés, colágeno, marcas…" aria-label="Buscar productos" />
      {open && hits.length > 0 && (
        <div className="s-suggest">
          {hits.map((p) => (
            <button type="button" key={p.id} onClick={() => go(`/producto/${p.slug}`)}>
              <span className="cart-thumb small">{p.photo ? <img src={p.photo} alt="" /> : <NoPhoto />}</span>
              <span className="grow"><b>{p.name}</b><small>{[p.brand, p.presentation].filter(Boolean).join(' · ')}</small></span>
              <span>{fmtMoney(p.price)}</span>
            </button>
          ))}
          <button type="button" className="s-suggest-all" onClick={() => go(`/tienda?q=${encodeURIComponent(q.trim())}`)}>Ver todos los resultados para «{q.trim()}»</button>
        </div>
      )}
    </form>
  );
}

export default function StoreLayout({ children }: { children: ReactNode }) {
  const cart = useCart();
  const { config, products } = useStore();
  const [menu, setMenu] = useState(false);
  const loc = useLocation();
  useEffect(() => { setMenu(false); window.scrollTo(0, 0); }, [loc.pathname, loc.search]);
  const cats = (config?.categories ?? []).filter((c) => c.count > 0 || !products?.length);
  const hasOffers = (products ?? []).some((p) => p.compare_price && p.compare_price > p.price);
  const wa = config?.whatsapp;
  return (
    <div className="store">
      {config?.announcement && <div className="announce"><span>{config.announcement}</span></div>}
      <header className="s-header">
        <div className="s-header-inner">
          <button className="icon-btn only-mobile" aria-label="Menú" onClick={() => setMenu(true)}>{Icon.menu}</button>
          <Link to="/" aria-label="Girasol tienda naturista, inicio" className="s-logo"><Logo /></Link>
          <div className="s-search-wrap only-desktop"><SearchBar /></div>
          <div className="s-actions">
            {wa && <a className="s-help only-desktop" href={waLink(wa, 'Hola Girasol, quiero una asesoría')} target="_blank" rel="noreferrer">{Icon.wa}<span><small>Asesoría</small>{wa.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3')}</span></a>}
            <button className="cart-btn" aria-label={`Carrito, ${cart.count} productos`} onClick={() => cart.setOpen(true)}>
              {Icon.bag}{cart.count > 0 && <span className="badge">{cart.count}</span>}
              <span className="only-desktop cart-total">{cart.count ? fmtMoney(cart.subtotal) : 'Carrito'}</span>
            </button>
          </div>
        </div>
        <div className="s-search-mobile only-mobile"><SearchBar /></div>
        <nav className="s-cats only-desktop" aria-label="Categorías">
          <div className="s-cats-inner">
            <NavLink to="/tienda" end>Todo</NavLink>
            {cats.slice(0, 6).map((c) => <NavLink key={c.id} to={`/categoria/${c.slug}`}>{c.name}</NavLink>)}
            {hasOffers && <NavLink to="/ofertas" className="hot">Ofertas</NavLink>}
            <NavLink to="/nosotros">Nosotros</NavLink>
          </div>
        </nav>
      </header>

      {menu && (
        <div className="drawer-backdrop" onClick={() => setMenu(false)}>
          <aside className="drawer left" onClick={(e) => e.stopPropagation()} aria-label="Menú">
            <div className="drawer-head"><Logo /><button className="icon-btn" aria-label="Cerrar" onClick={() => setMenu(false)}>{Icon.close}</button></div>
            <nav className="m-nav">
              <NavLink to="/" end>Inicio</NavLink>
              <NavLink to="/tienda" end>Todos los productos</NavLink>
              {hasOffers && <NavLink to="/ofertas">Ofertas</NavLink>}
              <span className="m-label">Categorías</span>
              {cats.map((c) => <NavLink key={c.id} to={`/categoria/${c.slug}`}><span className="ico">{Ico[c.icon] ?? Ico.hoja}</span>{c.name}</NavLink>)}
              <span className="m-label">Ayuda</span>
              <NavLink to="/envios">Envíos y pagos</NavLink>
              <NavLink to="/nosotros">Nosotros y el local</NavLink>
              {wa && <a href={waLink(wa, 'Hola Girasol, quiero una asesoría')} target="_blank" rel="noreferrer">Asesoría por WhatsApp</a>}
            </nav>
          </aside>
        </div>
      )}

      <main className="s-main">{children}</main>

      <footer className="s-footer">
        <div className="s-footer-inner">
          <div className="f-brand">
            <Logo />
            <p>Bienestar natural en {config?.local_city ?? 'Bogotá'}. Productos naturales de marcas confiables, con asesoría cercana.</p>
            <div className="f-social">
              {config?.instagram && <a href={`https://instagram.com/${config.instagram.replace(/^@/, '')}`} target="_blank" rel="noreferrer" aria-label="Instagram">{Icon.ig}</a>}
              {config?.facebook && <a href={config.facebook.startsWith('http') ? config.facebook : `https://facebook.com/${config.facebook}`} target="_blank" rel="noreferrer" aria-label="Facebook">{Icon.fb}</a>}
              {config?.tiktok && <a href={`https://tiktok.com/@${config.tiktok.replace(/^@/, '')}`} target="_blank" rel="noreferrer" aria-label="TikTok">{Icon.tt}</a>}
              {wa && <a href={waLink(wa)} target="_blank" rel="noreferrer" aria-label="WhatsApp">{Icon.wa}</a>}
            </div>
          </div>
          <div>
            <h4>Comprar</h4>
            {cats.slice(0, 6).map((c) => <Link key={c.id} to={`/categoria/${c.slug}`}>{c.name}</Link>)}
          </div>
          <div>
            <h4>Ayuda</h4>
            <Link to="/envios">Envíos y formas de pago</Link>
            <Link to="/nosotros">Quiénes somos</Link>
            {wa && <a href={waLink(wa, 'Hola Girasol, tengo una pregunta')} target="_blank" rel="noreferrer">Escríbenos por WhatsApp</a>}
          </div>
          <div>
            <h4>Visítanos</h4>
            <p className="f-line"><span className="ico">{Ico.pin}</span>{config?.address || config?.local_city || 'Bogotá'}</p>
            {config?.hours && <p className="f-line"><span className="ico">{Ico.reloj}</span>{config.hours}</p>}
            <p className="f-line"><span className="ico">{Ico.camion}</span>Domicilios desde {fmtMoney(minLocalRate(config))}</p>
          </div>
        </div>
        <p className="f-legal">Los productos naturales y suplementos dietarios no son medicamentos y no reemplazan una alimentación balanceada ni un tratamiento médico. Consulta a tu médico si estás en embarazo, lactancia o tomas medicamentos.</p>
        <div className="s-copy">© {new Date().getFullYear()} Girasol Tienda Naturista · <Link to="/admin">Administrar</Link></div>
      </footer>
      {wa && (
        <a className="wa-float" href={waLink(wa, 'Hola Girasol, quiero información sobre un producto')} target="_blank" rel="noreferrer" aria-label="Escríbenos por WhatsApp">{Icon.wa}</a>
      )}
      <CartDrawer />
    </div>
  );
}
