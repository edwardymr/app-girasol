import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError } from '../api';
import { Ico } from '../brand';
import { useCart } from '../cart';
import { DELIVERY, fmtMoney, norm, PAY, STATUS, waLink } from '../format';
import { useStore, type StoreConfig } from './data';
import { NoPhoto } from './ProductCard';
import Turnstile from './Turnstile';

type Delivery = 'domicilio' | 'recoger' | 'nacional';
type Pay = 'contraentrega' | 'transferencia';
const SAVED = 'girasol-datos';
const cityKey = (c: string) => norm(c).replace(/\(.*\)/g, '').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

/** El mismo cálculo del servidor, para mostrarlo mientras escribe. */
export function shippingQuote(c: StoreConfig, type: Delivery, zone: string, city: string, subtotal: number): { value: number | null; note?: string } {
  if (type === 'recoger') return { value: 0 };
  if (type === 'domicilio') {
    const base = c.bogota_rates[zone];
    if (base === undefined) return { value: null, note: 'Escoge tu localidad' };
    return c.free_local_from > 0 && subtotal >= c.free_local_from ? { value: 0 } : { value: base };
  }
  const k = cityKey(city);
  if (!k) return { value: null, note: 'Escribe tu ciudad' };
  if (/^(bogota|santafe de bogota)( |$)/.test(k)) return { value: null, note: 'Para Bogotá escoge domicilio' };
  const base = c.main_cities.some((m) => cityKey(m) === k) ? c.national_main_rate : c.national_other_rate;
  return c.free_national_from > 0 && subtotal >= c.free_national_from ? { value: 0 } : { value: base };
}

export default function Checkout() {
  const cart = useCart();
  const { config, reload } = useStore();
  const nav = useNavigate();
  const empty = { customer_name: '', phone: '', email: '', address: '', zone: '', city: '', document: '' };
  const [f, setF] = useState(() => { try { return { ...empty, ...JSON.parse(localStorage.getItem(SAVED) ?? '{}') }; } catch { return empty; } });
  const [type, setType] = useState<Delivery>('domicilio');
  const [note, setNote] = useState('');
  const [pay, setPay] = useState<Pay>('contraentrega');
  const [website, setWebsite] = useState('');
  const [captcha, setCaptcha] = useState<string | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const pays: Pay[] = type === 'nacional' ? (config?.national_cod ? ['transferencia', 'contraentrega'] : ['transferencia']) : ['contraentrega', 'transferencia'];
  useEffect(() => { if (!pays.includes(pay)) setPay(pays[0]); }, [type, config]); // eslint-disable-line react-hooks/exhaustive-deps
  const quote = config ? shippingQuote(config, type, f.zone, f.city, cart.subtotal) : { value: null };
  const zones = useMemo(() => Object.keys(config?.bogota_rates ?? {}).sort((a, b) => a.localeCompare(b, 'es')), [config]);

  if (!cart.items.length) {
    return (
      <div className="wrap narrow center">
        <NoPhoto /><h1>Tu carrito está vacío</h1>
        <Link className="btn" to="/tienda">Ver productos</Link>
      </div>
    );
  }

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (config?.captcha_site_key && !captcha) { setErr('Marca la casilla «Soy humano».'); return; }
    setBusy(true);
    try {
      const r = await api.post<{ number: number; token: string }>('/store/orders', {
        ...f, delivery_type: type, payment_method: pay, customer_note: note || null, website, form_token: config?.form_token, captcha,
        items: cart.items.map((i) => ({ product_id: i.product_id, qty: i.qty })),
      });
      localStorage.setItem(SAVED, JSON.stringify(f));
      cart.clear();
      reload();
      nav(`/pedido/${r.token}?nuevo=1`);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : 'No se pudo enviar el pedido. Intenta de nuevo.');
      if (e instanceof ApiError && e.code === 'insufficient_stock') reload();
      setResetKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  };

  const opt = (k: Delivery, icon: string, title: string, sub: string) => (
    <label className={`del-opt${type === k ? ' on' : ''}`}>
      <input type="radio" name="del" checked={type === k} onChange={() => setType(k)} />
      <span className="ico">{Ico[icon]}</span>
      <div><b>{title}</b><span>{sub}</span></div>
    </label>
  );

  return (
    <div className="wrap">
      <div className="page-head left"><h1>Finalizar compra</h1></div>
      <form className="checkout" onSubmit={submit}>
        <div className="checkout-main">
          <section className="card">
            <h2><span className="step">1</span>¿Cómo quieres recibirlo?</h2>
            <div className="del-opts">
              {opt('domicilio', 'camion', 'Domicilio en Bogotá', config?.free_local_from ? `Gratis desde ${fmtMoney(config.free_local_from)}` : 'Según tu localidad')}
              {config?.pickup_enabled && opt('recoger', 'tienda', 'Recoger en el local', 'Sin costo')}
              {opt('nacional', 'pin', 'Envío nacional', 'A cualquier ciudad de Colombia')}
            </div>
            {type === 'recoger' && <p className="notice small">{config?.address ? `Recógelo en ${config.address}. ` : ''}{config?.hours} Te avisamos por WhatsApp cuando esté listo.</p>}
          </section>
          <section className="card">
            <h2><span className="step">2</span>Tus datos</h2>
            <label>Nombre completo<input required minLength={3} autoComplete="name" value={f.customer_name} onChange={set('customer_name')} /></label>
            <div className="two">
              <label>Celular (WhatsApp)<input required inputMode="tel" autoComplete="tel" placeholder="300 123 4567" value={f.phone} onChange={set('phone')} /></label>
              <label>Correo (opcional)<input type="email" autoComplete="email" placeholder="tucorreo@gmail.com" value={f.email} onChange={set('email')} /></label>
            </div>
            {type === 'domicilio' && (
              <>
                <label>Localidad o municipio
                  <select required value={f.zone} onChange={set('zone')}>
                    <option value="">Escoge…</option>
                    {zones.map((z) => <option key={z} value={z}>{z} · {fmtMoney(config!.bogota_rates[z])}</option>)}
                  </select>
                </label>
                <label>Dirección<input required minLength={5} autoComplete="street-address" placeholder="Calle 45 # 13-20, barrio, apto o casa" value={f.address} onChange={set('address')} /></label>
              </>
            )}
            {type === 'nacional' && (
              <>
                <div className="two">
                  <label>Ciudad o municipio<input required list="ciudades" autoComplete="address-level2" placeholder="Ej: Medellín" value={f.city} onChange={set('city')} />
                    <datalist id="ciudades">{config?.main_cities.map((c) => <option key={c} value={c} />)}</datalist></label>
                  <label>Cédula (para la guía)<input inputMode="numeric" value={f.document} onChange={set('document')} /></label>
                </div>
                <label>Dirección completa<input required minLength={5} autoComplete="street-address" placeholder="Dirección, barrio, departamento" value={f.address} onChange={set('address')} /></label>
              </>
            )}
            <label>Nota (opcional)<input value={note} maxLength={300} placeholder="Ej: entregar en portería, después de las 2 p. m." onChange={(e) => setNote(e.target.value)} /></label>
            <input className="trap" tabIndex={-1} autoComplete="off" aria-hidden value={website} onChange={(e) => setWebsite(e.target.value)} name="website" />
          </section>
          <section className="card">
            <h2><span className="step">3</span>Forma de pago</h2>
            {pays.includes('contraentrega') && (
              <label className={`pay-opt${pay === 'contraentrega' ? ' on' : ''}`}>
                <input type="radio" name="pay" checked={pay === 'contraentrega'} onChange={() => setPay('contraentrega')} />
                <div><b>{type === 'recoger' ? 'Pagar en el local' : 'Pagar al recibir'}</b><span>{type === 'recoger' ? 'En efectivo o transferencia cuando lo recojas' : 'En efectivo cuando te llegue el pedido'}</span></div>
              </label>
            )}
            <label className={`pay-opt${pay === 'transferencia' ? ' on' : ''}`}>
              <input type="radio" name="pay" checked={pay === 'transferencia'} onChange={() => setPay('transferencia')} />
              <div><b>Transferencia</b><span>{config?.transfer_qr ? 'Desde la app de tu banco o billetera, con nuestro código QR. Te lo mostramos al terminar.' : 'Nequi, Daviplata o cuenta bancaria. Te mostramos los datos al terminar.'}</span></div>
            </label>
            {type === 'nacional' && !config?.national_cod && <p className="muted small">Para envíos fuera de Bogotá el pago es por transferencia antes de despachar.</p>}
          </section>
        </div>
        <aside className="card summary">
          <h2>Resumen del pedido</h2>
          <ul className="sum-list">
            {cart.items.map((i) => (
              <li key={i.product_id}>
                <div className="cart-thumb small">{i.photo ? <img src={i.photo} alt="" /> : <NoPhoto />}</div>
                <div className="grow"><b>{i.name}</b><div className="muted small">{i.qty} und. × {fmtMoney(i.price)}</div></div>
                <span>{fmtMoney(i.qty * i.price)}</span>
              </li>
            ))}
          </ul>
          <div className="row between"><span>Subtotal</span><span>{fmtMoney(cart.subtotal)}</span></div>
          <div className="row between"><span>{type === 'recoger' ? 'Recoger en el local' : 'Envío'}</span>{quote.value === null ? <span className="muted small">{quote.note}</span> : quote.value === 0 ? <b className="ok">Gratis</b> : <span>{fmtMoney(quote.value)}</span>}</div>
          <div className="row between total"><span>Total</span><b>{fmtMoney(cart.subtotal + (quote.value ?? 0))}</b></div>
          {config?.captcha_site_key && <Turnstile siteKey={config.captcha_site_key} onToken={setCaptcha} resetKey={resetKey} />}
          {err && <div className="msg error" role="alert">{err}</div>}
          {config && !config.open && <div className="msg error">La tienda no está recibiendo pedidos en este momento.</div>}
          <button className="btn block" disabled={busy || (config ? !config.open : false)}>{busy ? 'Enviando…' : 'Confirmar pedido'}</button>
          <p className="muted small center">Te confirmamos por WhatsApp antes de despacharlo.</p>
        </aside>
      </form>
    </div>
  );
}

interface PublicOrder {
  number: number; status: string; created_at: string; customer_name: string; address: string; zone: string; city: string; delivery_type: string; payment_method: string;
  subtotal: number; discount: number; shipping: number; total: number; tracking: string | null; whatsapp: string; bank_info: string; transfer_qr: string | null; text: string;
  store_address: string; store_hours: string;
  lines: { name: string; brand: string; qty: number; unit_price: number; slug: string; photo: string | null }[];
}

export function OrderView() {
  const { token } = useParams();
  const [o, setO] = useState<PublicOrder | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const isNew = new URLSearchParams(location.search).has('nuevo');
  useEffect(() => { api.get<PublicOrder>(`/store/orders/${token}`).then(setO).catch((e) => setErr(e.message)); }, [token]);
  if (err) return <div className="wrap narrow"><p className="empty">{err}</p></div>;
  if (!o) return <div className="wrap narrow"><p className="muted">Cargando…</p></div>;
  const pickup = o.delivery_type === 'recoger';
  const steps = ['nuevo', 'confirmado', 'enviado', 'entregado'];
  const labels: Record<string, string> = pickup ? { ...STATUS, enviado: 'Listo para recoger', entregado: 'Recogido' } : STATUS;
  const at = steps.indexOf(o.status);
  return (
    <div className="wrap narrow">
      <div className="done-head">
        {isNew && <div className="check" aria-hidden>✓</div>}
        <h1>{isNew ? `¡Gracias, ${o.customer_name.split(' ')[0]}!` : `Pedido #${o.number}`}</h1>
        <p>{isNew ? <>Recibimos tu pedido <b>#{o.number}</b>. Te escribiremos por WhatsApp para confirmarlo.</> : `Hecho el ${new Date(o.created_at).toLocaleDateString('es-CO', { day: 'numeric', month: 'long' })}`}</p>
      </div>
      {o.status === 'cancelado' ? <div className="notice">Este pedido fue cancelado.</div> : (
        <ol className="steps">{steps.map((s, i) => <li key={s} className={i <= at ? 'on' : ''}>{labels[s]}</li>)}</ol>
      )}
      {o.tracking && <p className="center">Guía de envío: <b>{o.tracking}</b></p>}
      {o.whatsapp && isNew && (
        <a className="btn block wa" href={waLink(o.whatsapp, `Hola Girasol, acabo de hacer este pedido:\n\n${o.text}`)} target="_blank" rel="noreferrer">Enviar mi pedido por WhatsApp</a>
      )}
      {o.payment_method === 'transferencia' && (
        <div className="card"><h2>Datos para la transferencia</h2>
          {o.transfer_qr && <img className="pay-qr" src={o.transfer_qr} alt="Código QR para pagar a Girasol" />}
          {o.bank_info ? <p className="pre">{o.bank_info}</p> : !o.transfer_qr && <p>Te enviamos los datos por WhatsApp.</p>}
          <p className="muted small">Envía el comprobante por WhatsApp con tu número de pedido #{o.number}.</p></div>
      )}
      <div className="card">
        <ul className="sum-list">
          {o.lines.map((l, i) => (
            <li key={i}>
              <div className="cart-thumb small">{l.photo ? <img src={l.photo} alt="" /> : <NoPhoto />}</div>
              <div className="grow"><b>{l.name}</b><div className="muted small">{l.qty} und.</div></div>
              <span>{fmtMoney(l.qty * l.unit_price)}</span>
            </li>
          ))}
        </ul>
        {o.discount > 0 && <div className="row between"><span>Descuento</span><span>−{fmtMoney(o.discount)}</span></div>}
        {!pickup && <div className="row between"><span>Envío</span><span>{o.shipping ? fmtMoney(o.shipping) : 'Gratis'}</span></div>}
        <div className="row between total"><span>Total</span><b>{fmtMoney(o.total)}</b></div>
        <p className="muted small">{DELIVERY[o.delivery_type]} · Pago: {PAY[o.payment_method]}
          {o.delivery_type === 'domicilio' && <> · {o.address}{o.zone ? ` (${o.zone})` : ''}</>}
          {o.delivery_type === 'nacional' && <> · {o.address}, {o.city}</>}
          {pickup && o.store_address && <> · {o.store_address}</>}</p>
      </div>
      <div className="center"><Link to="/tienda" className="link">Seguir comprando</Link></div>
    </div>
  );
}
