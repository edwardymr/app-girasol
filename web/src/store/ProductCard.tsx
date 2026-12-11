import { Link } from 'react-router-dom';
import { BADGES, SunMark } from '../brand';
import { useCart } from '../cart';
import { fmtMoney } from '../format';
import type { Product } from './data';

/** Para los productos que todavía no tienen foto. */
export function NoPhoto() {
  return <div className="no-photo"><SunMark /></div>;
}

export function ProductImage({ p, className }: { p: Pick<Product, 'photo' | 'name'>; className?: string }) {
  return (
    <div className={`p-img ${className ?? ''}`}>
      {p.photo ? <img src={p.photo} alt={p.name} loading="lazy" /> : <NoPhoto />}
    </div>
  );
}

export function addPayload(p: Product) {
  return { product_id: p.id, slug: p.slug, name: p.name, brand: p.brand, price: p.price, photo: p.photo, stock: p.stock };
}

export const discountPct = (p: Pick<Product, 'price' | 'compare_price'>) => (p.compare_price && p.compare_price > p.price ? Math.round((1 - p.price / p.compare_price) * 100) : 0);

export default function ProductCard({ p }: { p: Product }) {
  const cart = useCart();
  const off = discountPct(p);
  return (
    <article className={`p-card${p.in_stock ? '' : ' soldout'}`}>
      <Link to={`/producto/${p.slug}`} className="p-card-link">
        <div className="p-media">
          <ProductImage p={p} />
          <div className="p-tags">
            {!p.in_stock && <span className="tag tag-out">Agotado</span>}
            {p.in_stock && off > 0 && <span className="tag tag-sale">−{off}%</span>}
            {p.badges.slice(0, 1).map((b) => <span key={b} className="tag tag-badge">{BADGES[b]}</span>)}
          </div>
        </div>
        <div className="p-info">
          {p.brand && <span className="p-brand">{p.brand}</span>}
          <h3>{p.name}</h3>
          {p.presentation && <span className="p-meta">{p.presentation}</span>}
        </div>
      </Link>
      <div className="p-foot">
        <div className="p-price">
          <b>{fmtMoney(p.price)}</b>
          {off > 0 && <s>{fmtMoney(p.compare_price)}</s>}
        </div>
        {p.in_stock ? (
          <button className="add-btn" onClick={() => { cart.add(addPayload(p)); cart.setOpen(true); }} aria-label={`Agregar ${p.name} al carrito`}>
            <svg viewBox="0 0 24 24" aria-hidden><path d="M12 5v14M5 12h14" /></svg><span>Agregar</span>
          </button>
        ) : (
          <span className="muted small">Pronto</span>
        )}
      </div>
    </article>
  );
}
