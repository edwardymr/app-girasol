import { Link } from 'react-router-dom';
import { Ico, NEEDS, SunMark } from '../brand';
import { fmtMoney, waLink } from '../format';
import { Grid, Skeleton, StoreError } from './Catalog';
import { minLocalRate, useStore, type Product, type StoreConfig } from './data';
import { ProductImage } from './ProductCard';

export function bestSellers(products: Product[]) {
  return [...products].filter((p) => p.in_stock || p.ask_price).sort((a, b) => Number(b.featured) - Number(a.featured) || b.sold - a.sold || a.name.localeCompare(b.name, 'es'));
}

export function Perks({ config }: { config: StoreConfig | null }) {
  const items: [string, string, string][] = [
    ['camion', 'Domicilios en Bogotá', config?.free_local_from ? `Gratis desde ${fmtMoney(config.free_local_from)}` : `Desde ${fmtMoney(minLocalRate(config))}`],
    ['pin', 'Envíos a toda Colombia', `Desde ${fmtMoney(config?.national_main_rate ?? 15000)}`],
    ['billete', 'Paga como prefieras', 'Contraentrega o transferencia'],
    ['chat', 'Asesoría cercana', 'Te ayudamos por WhatsApp'],
  ];
  return (
    <div className="perks">
      {items.map(([i, t, s]) => <div key={t} className="perk"><span className="perk-ico">{Ico[i]}</span><div><b>{t}</b><small>{s}</small></div></div>)}
    </div>
  );
}

export default function Home() {
  const { products, config } = useStore();
  const best = products ? bestSellers(products).slice(0, 8) : null;
  const hero = (products ?? []).filter((p) => p.photo && (p.in_stock || p.ask_price)).sort((a, b) => Number(b.featured) - Number(a.featured) || b.sold - a.sold).slice(0, 2);
  const cats = (config?.categories ?? []).filter((c) => c.count > 0 || !products?.length);
  const needs = Object.entries(NEEDS).filter(([k]) => !products?.length || products.some((p) => p.needs.includes(k)));
  const offers = (products ?? []).filter((p) => p.in_stock && p.compare_price && p.compare_price > p.price).slice(0, 4);
  const fresh = products && products.length > 10 ? [...products].filter((p) => p.in_stock || p.ask_price).sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 4) : [];
  const wa = config?.whatsapp;
  return (
    <>
      <section className="hero">
        <div className="hero-inner">
          <div className="hero-text">
            <span className="eyebrow"><SunMark className="eyebrow-sun" />Tienda naturista · {config?.local_city ?? 'Bogotá'}</span>
            <h1>{config?.hero_title || 'Bienestar natural, todos los días'}</h1>
            <p>{config?.hero_text}</p>
            <div className="hero-cta">
              <Link className="btn" to="/tienda">Ver productos</Link>
              {wa && <a className="btn ghost" href={waLink(wa, 'Hola Girasol, quiero una asesoría')} target="_blank" rel="noreferrer">Pide asesoría</a>}
            </div>
          </div>
          <div className="hero-art" aria-hidden>
            <div className="hero-sun"><SunMark /></div>
            {hero.map((p, i) => (
              <div key={p.id} className={`hero-card hero-card${i}`}>
                <ProductImage p={p} />
                <div><b>{p.name}</b><span>{fmtMoney(p.price)}</span></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="wrap tight"><Perks config={config} /></section>

      {cats.length > 0 && (
        <section className="wrap">
          <div className="section-head"><div><span className="kicker">Categorías</span><h2>Explora la tienda</h2></div><Link to="/tienda" className="link">Ver todo →</Link></div>
          <div className="cat-grid">
            {cats.map((c) => (
              <Link key={c.id} to={`/categoria/${c.slug}`} className="cat-tile">
                <span className="cat-ico">{Ico[c.icon] ?? Ico.hoja}</span>
                <b>{c.name}</b>
                {c.count > 0 && <small>{c.count} producto{c.count === 1 ? '' : 's'}</small>}
              </Link>
            ))}
          </div>
        </section>
      )}

      <section className="wrap">
        <div className="section-head"><div><span className="kicker">Favoritos</span><h2>Lo más vendido</h2></div><Link to="/tienda" className="link">Ver todo →</Link></div>
        <StoreError />
        {best ? (best.length ? <Grid list={best} /> : <p className="empty">Muy pronto encontrarás aquí nuestros productos.</p>) : <Skeleton />}
      </section>

      <section className="needs-band">
        <div className="wrap">
          <div className="section-head center-head"><div><span className="kicker">Bienestar</span><h2>¿Qué necesitas hoy?</h2><p className="muted">Encuentra productos según lo que quieres cuidar.</p></div></div>
          <div className="needs">
            {needs.map(([k, n]) => <Link key={k} to={`/tienda?n=${k}`} className="need"><span className="need-ico">{Ico[n.icon]}</span>{n.label}</Link>)}
          </div>
        </div>
      </section>

      {offers.length > 0 && (
        <section className="wrap">
          <div className="section-head"><div><span className="kicker">Precios especiales</span><h2>Ofertas</h2></div><Link to="/ofertas" className="link">Ver todas →</Link></div>
          <Grid list={offers} />
        </section>
      )}

      <section className="wrap">
        <div className="visit">
          <div className="visit-text">
            <span className="kicker light">Te esperamos</span>
            <h2>Visita nuestro local o pide a domicilio</h2>
            <p>{config?.address ? `${config.address}, ${config.local_city}.` : `Estamos en ${config?.local_city ?? 'Bogotá'}.`} {config?.hours}</p>
            <div className="hero-cta">
              {wa && <a className="btn sun" href={waLink(wa, 'Hola Girasol, quiero hacer un pedido')} target="_blank" rel="noreferrer">Escríbenos por WhatsApp</a>}
              <Link className="btn ghost light" to="/envios">Envíos y pagos</Link>
            </div>
          </div>
          <div className="visit-art" aria-hidden><SunMark /></div>
        </div>
      </section>

      {fresh.length > 0 && (
        <section className="wrap">
          <div className="section-head"><div><span className="kicker">Nuevo</span><h2>Recién llegados</h2></div></div>
          <Grid list={fresh} />
        </section>
      )}
    </>
  );
}

export function About() {
  const { config } = useStore();
  const wa = config?.whatsapp;
  return (
    <div className="wrap narrow">
      <div className="page-head">
        <SunMark className="page-sun" />
        <h1>Quiénes somos</h1>
        <p>Como el girasol, siempre buscando la luz</p>
      </div>
      <div className="about">
        {(config?.about_text ?? '').split(/\n+/).map((t, i) => <p key={i}>{t}</p>)}
        <div className="about-grid">
          <div><span className="perk-ico">{Ico.sello}</span><b>Productos confiables</b><span>Marcas reconocidas y con registro sanitario.</span></div>
          <div><span className="perk-ico">{Ico.chat}</span><b>Asesoría cercana</b><span>Te ayudamos a escoger lo que necesitas.</span></div>
          <div><span className="perk-ico">{Ico.tienda}</span><b>Local en {config?.local_city ?? 'Bogotá'}</b><span>{config?.address || 'Visítanos o pide a domicilio.'}</span></div>
        </div>
        {config?.hours && <p className="center muted mt">{config.hours}</p>}
        {wa && <div className="center"><a className="btn" href={waLink(wa, 'Hola Girasol')} target="_blank" rel="noreferrer">Escríbenos por WhatsApp</a></div>}
      </div>
    </div>
  );
}

export function Shipping() {
  const { config } = useStore();
  if (!config) return <div className="wrap narrow"><p className="muted">Cargando…</p></div>;
  const rates = Object.entries(config.bogota_rates).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0], 'es'));
  return (
    <div className="wrap narrow">
      <div className="page-head"><h1>Envíos y formas de pago</h1><p>Así te hacemos llegar tu pedido</p></div>
      <div className="info-cards">
        <div className="card">
          <h2><span className="ico">{Ico.camion}</span>Domicilio en Bogotá</h2>
          <p>Entregamos el mismo día o al día siguiente hábil, según la hora del pedido. Pagas al recibir (efectivo) o por transferencia.</p>
          {config.free_local_from > 0 && <p className="ok"><b>Gratis en compras desde {fmtMoney(config.free_local_from)}.</b></p>}
          <div className="rates">{rates.map(([z, v]) => <div key={z}><span>{z}</span><b>{fmtMoney(v)}</b></div>)}</div>
        </div>
        {config.pickup_enabled && (
          <div className="card">
            <h2><span className="ico">{Ico.tienda}</span>Recoge en el local</h2>
            <p>Sin costo. Haz tu pedido y recógelo en {config.address || 'nuestro local'}. {config.hours}</p>
          </div>
        )}
        <div className="card">
          <h2><span className="ico">{Ico.pin}</span>Envíos nacionales</h2>
          <p>Enviamos a toda Colombia con transportadora. Te compartimos el número de guía por WhatsApp.</p>
          <div className="rates">
            <div><span>Ciudades principales</span><b>{fmtMoney(config.national_main_rate)}</b></div>
            <div><span>Otros municipios</span><b>{fmtMoney(config.national_other_rate)}</b></div>
          </div>
          {config.free_national_from > 0 && <p className="ok small">Gratis en compras desde {fmtMoney(config.free_national_from)}.</p>}
          <p className="muted small">Pago {config.national_cod ? 'por transferencia o contraentrega' : 'por transferencia antes del envío'}. Tiempo estimado: 2 a 5 días hábiles.</p>
        </div>
      </div>
    </div>
  );
}
