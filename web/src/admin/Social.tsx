import { useEffect, useState } from 'react';
import { api, type User } from '../api';
import { AdminLayout, ErrorMsg, Loading, useLoad } from './common';

/** Copia un texto y muestra «Copiado» un momento. */
function CopyBtn({ text, label = 'Copiar' }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); } catch {
      const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove();
    }
    setOk(true); setTimeout(() => setOk(false), 1600);
  };
  return <button type="button" className={`btn small${ok ? '' : ' ghost'}`} onClick={copy}>{ok ? '✓ Copiado' : label}</button>;
}

function CopyBox({ title, text, hint }: { title: string; text: string; hint?: string }) {
  return (
    <div className="copy-box">
      <div className="copy-head"><b>{title}</b><CopyBtn text={text} /></div>
      {hint && <p className="muted small">{hint}</p>}
      <p className="pre copy-text">{text}</p>
    </div>
  );
}

const intl = (phone: string) => { const d = phone.replace(/\D/g, ''); return d.length === 10 ? `57${d}` : d; };

export default function Social({ user }: { user: User }) {
  const { data } = useLoad<any>('/settings');
  const [s, setS] = useState<any>(null);
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  useEffect(() => { if (data) setS(data); }, [data]);
  if (!s) return <AdminLayout user={user} title="Redes y WhatsApp" back="/admin/mas"><Loading /></AdminLayout>;

  const site = window.location.origin;
  const wa = s.store_whatsapp ? `https://wa.me/${intl(s.store_whatsapp)}?text=${encodeURIComponent('Hola Girasol, quiero hacer un pedido')}` : '';
  const feed = `${site}/feed/meta.csv`;
  const t = (k: string) => ({ value: s[k] ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement>) => { setOk(false); setS({ ...s, [k]: e.target.value }); } });
  const save = async () => {
    setErr(null);
    try { await api.put('/settings', { instagram: s.instagram, facebook: s.facebook, tiktok: s.tiktok }); setOk(true); } catch (e) { setErr(e); }
  };
  const hours = s.store_hours ? `\n\n🕒 Horario: ${s.store_hours}` : '';
  const where = s.store_address ? `\n📍 ${s.store_address}` : '';
  const quick: [string, string][] = [
    ['/tienda', `Aquí puedes ver todos nuestros productos con precio y hacer tu pedido en 1 minuto 🌻\n${site}`],
    ['/precio', `¡Claro! Te comparto el producto con su precio y beneficios. También puedes verlo y pedirlo aquí: ${site}/tienda`],
    ['/domicilio', `Hacemos domicilios en toda Bogotá 🛵 El valor depende de tu localidad (desde $${Number(Math.min(...Object.values(s.bogota_rates ?? { a: 0 }) as number[])).toLocaleString('es-CO')}) y es GRATIS desde $${Number(s.free_local_from).toLocaleString('es-CO')}. Al pedir en ${site} te sale el valor exacto.`],
    ['/nacional', `Enviamos a toda Colombia 📦 Ciudades principales $${Number(s.national_main_rate).toLocaleString('es-CO')}, otros municipios $${Number(s.national_other_rate).toLocaleString('es-CO')}. Gratis desde $${Number(s.free_national_from).toLocaleString('es-CO')}. El pago es por transferencia antes de despachar.`],
    ['/pago', `Puedes pagar contraentrega (en efectivo al recibir) o por transferencia con nuestro código QR. Al terminar tu pedido en la página te mostramos el QR.`],
    ['/horario', `Nuestro horario:${hours.replace('\n\n🕒 Horario:', '')}${where}`],
    ['/recibido', '¡Recibimos tu pedido! 🌻 Ya lo estamos alistando y te avisamos cuando vaya en camino.'],
    ['/encamino', '¡Tu pedido va en camino! 🛵 Por favor ten el pago listo si es contraentrega. Gracias por comprar en Girasol.'],
  ];
  const welcome = `¡Hola! 🌻 Bienvenido a Girasol Tienda Naturista.\n\nMira todos nuestros productos, precios y haz tu pedido aquí 👉 ${site}\n\nSi prefieres, escríbenos qué necesitas y con gusto te asesoramos.${hours}`;
  const away = `¡Hola! 🌻 Gracias por escribir a Girasol. En este momento estamos fuera de horario, pero puedes hacer tu pedido ya mismo aquí 👉 ${site}\n\nTe respondemos apenas abramos.${hours}`;
  const about = `Tienda naturista en Bogotá 🌻 Vitaminas, suplementos, plantas medicinales y cuidado personal. Domicilios en Bogotá y envíos a toda Colombia.`;
  const bio = `🌻 Tienda naturista en Bogotá\n🛵 Domicilios y envíos a toda Colombia\n💛 Asesoría por WhatsApp\n👇 Compra aquí\n${site}`;

  return (
    <AdminLayout user={user} title="Redes y WhatsApp" back="/admin/mas">
      <div className="card">
        <h3>Tus enlaces</h3>
        <p className="muted small">Ponlos en tus perfiles, estados y publicaciones. Todo lleva a la tienda, donde el cliente ve precios y pide solo.</p>
        <div className="link-row"><div><b>Tienda en línea</b><span>{site}</span></div><CopyBtn text={site} /></div>
        {wa && <div className="link-row"><div><b>Escribir por WhatsApp</b><span>{wa}</span></div><CopyBtn text={wa} /></div>}
      </div>

      <div className="card">
        <h3>Tus redes</h3>
        <p className="muted small">Salen como iconos al pie de la tienda.</p>
        <div className="three">
          <label>Instagram<input placeholder="@girasol.naturista" {...t('instagram')} /></label>
          <label>Facebook<input placeholder="facebook.com/tu-pagina" {...t('facebook')} /></label>
          <label>TikTok<input placeholder="@girasol" {...t('tiktok')} /></label>
        </div>
        <ErrorMsg error={err} />
        <button className="btn" onClick={save}>{ok ? '✓ Guardado' : 'Guardar redes'}</button>
      </div>

      <div className="card">
        <h3>1. WhatsApp que vende solo (gratis)</h3>
        <p className="muted small">Con la app <b>WhatsApp Business</b> en el celular del número de la tienda. Los textos ya tienen tu enlace: solo copia y pega.</p>
        <ol className="howto">
          <li><b>Perfil:</b> Configuración → Herramientas para la empresa → Perfil de empresa. Pega la descripción y en «Sitio web» la tienda.</li>
          <li><b>Mensaje de bienvenida:</b> Herramientas → Mensaje de bienvenida → Activar. Le llega a quien te escribe por primera vez o después de 14 días.</li>
          <li><b>Mensaje de ausencia:</b> Herramientas → Mensaje de ausencia → Activar → «Fuera del horario comercial» (pon tu horario en el perfil).</li>
          <li><b>Respuestas rápidas:</b> Herramientas → Respuestas rápidas → «+». Luego en el chat escribes «/» y escoges la que necesitas.</li>
          <li><b>Etiquetas:</b> Nuevo pedido · Pendiente de pago · Pagado · Enviado · Cliente frecuente. Te ayudan a no perder ningún pedido.</li>
        </ol>
        <CopyBox title="Descripción del perfil" text={about} />
        <CopyBox title="Mensaje de bienvenida" text={welcome} />
        <CopyBox title="Mensaje de ausencia" text={away} />
        <h4>Respuestas rápidas</h4>
        {quick.map(([k, v]) => <CopyBox key={k} title={k} text={v} hint={`Atajo: ${k.slice(1)}`} />)}
      </div>

      <div className="card">
        <h3>2. Catálogo automático en WhatsApp, Instagram y Facebook</h3>
        <p className="muted small">Meta puede leer tus productos de la tienda cada día: precio, foto y disponibilidad se actualizan solos. Solo entran los productos que ya tienen precio y foto.</p>
        <div className="link-row"><div><b>Enlace del catálogo</b><span>{feed}</span></div><CopyBtn text={feed} /></div>
        <ol className="howto">
          <li>En el computador entra a <b>business.facebook.com</b> → Commerce Manager (Administrador de ventas) → Crear catálogo → «Comercio electrónico».</li>
          <li>Catálogo → Fuentes de datos → Agregar artículos → <b>Feed de datos</b> → «Feed programado» → pega el enlace del catálogo → repetir cada día → moneda COP.</li>
          <li>En <b>WhatsApp Business</b>: Herramientas → Catálogo → conecta el catálogo de Meta (la cuenta de WhatsApp debe estar en el mismo portafolio comercial).</li>
          <li>En <b>Instagram y Facebook</b>: conecta el mismo catálogo a tu página. Si Meta habilita las compras para tu cuenta, podrás etiquetar productos en tus publicaciones.</li>
        </ol>
        <p className="muted small">Los nombres de los menús de Meta cambian a veces; si no encuentras uno, búscalo con palabras parecidas.</p>
      </div>

      <div className="card">
        <h3>3. Instagram, Facebook y TikTok</h3>
        <CopyBox title="Biografía (bio)" text={bio} hint="Instagram y TikTok: Editar perfil → Biografía, y el enlace de la tienda en «Enlaces»." />
        <ul className="howto">
          <li>En Instagram y Facebook pon el botón de contacto <b>WhatsApp</b> con el número de la tienda.</li>
          <li>En cada publicación de un producto, comparte su enlace: en la tienda, abre el producto y toca «Compartir».</li>
          <li>Responde los comentarios con el enlace o con «te escribimos al WhatsApp».</li>
        </ul>
      </div>
    </AdminLayout>
  );
}
