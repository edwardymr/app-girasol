import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, can, type User } from '../api';
import { fmtDate, fmtMoney, fmtPhone, waLink } from '../format';
import { CATEGORY_ICONS, Ico } from '../brand';
import { resizePhoto } from '../photo';
import { AdminLayout, ErrorMsg, Loading, MoneyInput, Sheet, useLoad } from './common';

export default function More({ user, onLogout }: { user: User; onLogout: () => void }) {
  const admin = can(user, '*');
  return (
    <AdminLayout user={user} title="Más">
      <div className="menu-grid">
        {admin && <Link to="/admin/compras" className="menu-item"><b>Entradas de mercancía</b><span>Facturas de proveedores, con lote y vencimiento</span></Link>}
        {admin && <Link to="/admin/vencimientos" className="menu-item"><b>Vencimientos</b><span>Lo que vence pronto y lo vencido</span></Link>}
        {admin && <Link to="/admin/resumen" className="menu-item"><b>Resumen</b><span>Ventas, ganancia, gastos e inventario</span></Link>}
        {admin && <Link to="/admin/configuracion" className="menu-item"><b>Tienda, envíos y pagos</b><span>WhatsApp, local, domicilios por localidad, envíos nacionales</span></Link>}
        {admin && <Link to="/admin/redes" className="menu-item"><b>Redes y WhatsApp</b><span>Textos listos, enlaces y catálogo para Meta</span></Link>}
        {admin && <Link to="/admin/categorias" className="menu-item"><b>Categorías</b><span>Las secciones de la tienda</span></Link>}
        {admin && <Link to="/admin/clientes" className="menu-item"><b>Clientes</b><span>Quién te ha comprado y cuánto</span></Link>}
        {admin && <Link to="/admin/gastos" className="menu-item"><b>Gastos</b><span>Arriendo, servicios, domicilios, publicidad</span></Link>}
        {admin && <Link to="/admin/proveedores" className="menu-item"><b>Proveedores</b><span>Laboratorios y distribuidoras</span></Link>}
        {admin && <Link to="/admin/usuarios" className="menu-item"><b>Usuarios</b><span>Quién entra a la administración</span></Link>}
        <Link to="/admin/clave" className="menu-item"><b>Cambiar mi contraseña</b><span>{user.name}</span></Link>
        {admin && <a href="/api/export" className="menu-item"><b>Copia de seguridad</b><span>Descarga todo en un archivo</span></a>}
        <a href="/" className="menu-item"><b>Ver la tienda</b><span>Como la ven tus clientes</span></a>
        <button className="menu-item" onClick={onLogout}><b>Salir</b><span>Cerrar sesión en este equipo</span></button>
      </div>
    </AdminLayout>
  );
}

function QrSetting() {
  const { data } = useLoad<any>('/settings');
  const [qr, setQr] = useState<string | null | undefined>(undefined);
  const [err, setErr] = useState<unknown>(null);
  const cur = qr === undefined ? data?.transfer_qr ?? null : qr;
  const send = async (data_url: string | null) => {
    setErr(null);
    try { setQr((await api.put<{ transfer_qr: string | null }>('/settings/transfer-qr', { data_url })).transfer_qr); } catch (e) { setErr(e); }
  };
  return (
    <div className="qr-set">
      <b>Código QR para pagar</b>
      {cur ? <img className="pay-qr" src={cur} alt="QR de pagos" /> : <p className="muted small">Sin QR. Los clientes solo ven el texto de arriba.</p>}
      <div className="row-btns">
        <label className="btn small ghost">{cur ? 'Cambiar QR' : 'Subir QR'}
          <input type="file" accept="image/*" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) send(await resizePhoto(f, 900, 0.9, false)); }} />
        </label>
        {cur && <button className="btn small ghost" onClick={() => send(null)}>Quitar</button>}
      </div>
      <ErrorMsg error={err} />
    </div>
  );
}

export function StoreSettings({ user }: { user: User }) {
  const { data } = useLoad<any>('/settings');
  const [s, setS] = useState<any>(null);
  const [err, setErr] = useState<unknown>(null);
  const [ok, setOk] = useState(false);
  const [newZone, setNewZone] = useState('');
  useEffect(() => { if (data) setS(data); }, [data]);
  if (!s) return <AdminLayout user={user} title="Tienda, envíos y pagos" back="/admin/mas"><Loading /></AdminLayout>;
  const up = (v: any) => { setOk(false); setS({ ...s, ...v }); };
  const t = (k: string) => ({ value: s[k] ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => up({ [k]: e.target.value }) });
  const money = (k: string, ph?: string) => <MoneyInput value={s[k]} onChange={(v) => up({ [k]: v ?? 0 })} placeholder={ph} />;
  const rates: [string, number][] = Object.entries(s.bogota_rates ?? {}).sort((a: any, b: any) => a[0].localeCompare(b[0], 'es')) as any;
  const setRate = (z: string, v: number | null) => up({ bogota_rates: { ...s.bogota_rates, [z]: v ?? 0 } });
  const save = async () => {
    setErr(null);
    try { setS(await api.put('/settings', s)); setOk(true); } catch (e) { setErr(e); }
  };
  return (
    <AdminLayout user={user} title="Tienda, envíos y pagos" back="/admin/mas">
      <div className="card">
        <label className="check-row"><input type="checkbox" checked={s.store_open} onChange={(e) => up({ store_open: e.target.checked })} /> La tienda en línea recibe pedidos</label>
        <label>WhatsApp de la tienda<input inputMode="tel" placeholder="321 315 3479" {...t('store_whatsapp')} /></label>
        <p className="muted small">Sale el botón verde en la página y los clientes te mandan su pedido por ahí.</p>
        <div className="two">
          <label>Dirección del local<input placeholder="Ej: Calle 53 # 20-15, Galerías" {...t('store_address')} /></label>
          <label>Horario<input {...t('store_hours')} /></label>
        </div>
        <div className="three">
          <label>Instagram<input placeholder="@girasol" {...t('instagram')} /></label>
          <label>Facebook<input placeholder="facebook.com/…" {...t('facebook')} /></label>
          <label>TikTok<input placeholder="@girasol" {...t('tiktok')} /></label>
        </div>
      </div>
      <div className="card">
        <h3>Inicio de la tienda</h3>
        <label>Anuncio de arriba<input {...t('announcement')} /></label>
        <label>Título grande<input {...t('hero_title')} /></label>
        <label>Texto debajo del título<textarea rows={2} {...t('hero_text')} /></label>
      </div>
      <div className="card">
        <h3>Domicilios en Bogotá</h3>
        <p className="muted small">El cliente escoge su localidad y se le cobra este valor. Ajústalos según qué tan lejos queda del local.</p>
        <label>Domicilio gratis en compras desde{money('free_local_from', 'Nunca gratis')}</label>
        <div className="rates-edit">
          {rates.map(([z, v]) => (
            <div key={z} className="rate-row">
              <span className="grow">{z}</span>
              <MoneyInput value={v} onChange={(x) => setRate(z, x)} aria-label={`Domicilio a ${z}`} />
              <button className="link small bad" onClick={() => { const r = { ...s.bogota_rates }; delete r[z]; up({ bogota_rates: r }); }} aria-label={`Quitar ${z}`}>Quitar</button>
            </div>
          ))}
        </div>
        <div className="row gap mt">
          <input className="grow" placeholder="Agregar barrio, localidad o municipio" value={newZone} onChange={(e) => setNewZone(e.target.value)} />
          <button className="btn small ghost" disabled={!newZone.trim()} onClick={() => { setRate(newZone.trim(), 10000); setNewZone(''); }}>Agregar</button>
        </div>
        <label className="check-row mt"><input type="checkbox" checked={s.pickup_enabled} onChange={(e) => up({ pickup_enabled: e.target.checked })} /> Permitir «Recoger en el local» (gratis)</label>
      </div>
      <div className="card">
        <h3>Envíos nacionales</h3>
        <div className="two">
          <label>Ciudades principales{money('national_main_rate')}</label>
          <label>Otros municipios{money('national_other_rate')}</label>
        </div>
        <label>Envío nacional gratis desde{money('free_national_from', 'Nunca gratis')}</label>
        <label className="check-row"><input type="checkbox" checked={s.national_cod} onChange={(e) => up({ national_cod: e.target.checked })} /> Aceptar contraentrega en envíos nacionales</label>
        <p className="muted small">Si no se marca, fuera de Bogotá se paga por transferencia antes de enviar (lo más seguro).</p>
      </div>
      <div className="card">
        <h3>Pagos</h3>
        <label>Datos para transferencia<textarea rows={3} placeholder="Ej: Nequi 321 315 3479 · Bancolombia ahorros 123-456789-00 a nombre de …" {...t('bank_info')} /></label>
        <p className="muted small">Solo los ve quien escoge transferencia al terminar su pedido.</p>
        <QrSetting />
      </div>
      <div className="card">
        <h3>Precios e inventario</h3>
        <div className="two">
          <label>% de ganancia general<input inputMode="numeric" value={s.default_markup_pct} onChange={(e) => up({ default_markup_pct: Number(e.target.value.replace(/\D/g, '') || 0) })} /></label>
          <label>Redondear precios a<MoneyInput value={s.price_rounding} onChange={(v) => up({ price_rounding: v ?? 1 })} /></label>
        </div>
        <div className="two">
          <label>Avisar cuando queden<input inputMode="numeric" value={s.low_stock} onChange={(e) => up({ low_stock: Number(e.target.value.replace(/\D/g, '') || 0) })} /></label>
          <label>Avisar vencimientos con (días)<input inputMode="numeric" value={s.expiry_alert_days} onChange={(e) => up({ expiry_alert_days: Number(e.target.value.replace(/\D/g, '') || 1) })} /></label>
        </div>
      </div>
      <div className="card">
        <h3>Página «Quiénes somos»</h3>
        <textarea rows={6} {...t('about_text')} />
      </div>
      <ErrorMsg error={err} />
      {ok && <div className="msg ok">Guardado. Ya se ve en la tienda.</div>}
      <div className="sticky-foot"><button className="btn block" onClick={save}>Guardar</button></div>
    </AdminLayout>
  );
}

export function Categories({ user }: { user: User }) {
  const { data, reload } = useLoad<any[]>('/categories');
  const [name, setName] = useState('');
  const [edit, setEdit] = useState<any>(null);
  const [err, setErr] = useState<unknown>(null);
  const add = async () => { setErr(null); try { await api.post('/categories', { name, icon: 'hoja' }); setName(''); reload(); } catch (e) { setErr(e); } };
  const save = async (c: any, v: any) => { setErr(null); try { await api.patch(`/categories/${c.id}`, v); setEdit(null); reload(); } catch (e) { setErr(e); } };
  return (
    <AdminLayout user={user} title="Categorías" back="/admin/mas">
      <p className="muted">Son las secciones de la tienda. Las que no tienen productos no se muestran.</p>
      <ErrorMsg error={err} />
      <div className="list">
        {(data ?? []).map((c, i, arr) => (
          <div key={c.id} className={`list-row${c.active ? '' : ' voided'}`}>
            <span className="cat-ico small">{Ico[c.icon] ?? Ico.hoja}</span>
            <div className="grow"><b>{c.name}</b><div className="muted small">{c.count} productos{c.active ? '' : ' · oculta'}</div></div>
            <button className="btn small ghost" disabled={i === 0} onClick={() => save(c, { sort: arr[i - 1].sort - 1 })} aria-label="Subir">↑</button>
            <button className="btn small ghost" onClick={() => setEdit({ ...c })}>Editar</button>
          </div>
        ))}
      </div>
      <div className="card">
        <h3>Nueva categoría</h3>
        <div className="row gap"><input className="grow" placeholder="Ej: Bebés y niños" value={name} onChange={(e) => setName(e.target.value)} /><button className="btn" disabled={!name.trim()} onClick={add}>Agregar</button></div>
      </div>
      {edit && (
        <Sheet title="Editar categoría" onClose={() => setEdit(null)}>
          <label>Nombre<input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
          <label>Ícono</label>
          <div className="icon-pick">{CATEGORY_ICONS.map((k) => <button key={k} className={edit.icon === k ? 'on' : ''} onClick={() => setEdit({ ...edit, icon: k })} aria-label={k}>{Ico[k]}</button>)}</div>
          <label className="check-row"><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Mostrar en la tienda</label>
          <button className="btn block mt" onClick={() => save(edit, { name: edit.name, icon: edit.icon, active: edit.active })}>Guardar</button>
        </Sheet>
      )}
    </AdminLayout>
  );
}

export function Expiring({ user }: { user: User }) {
  const [days, setDays] = useState(60);
  const { data, reload } = useLoad<any[]>(`/expiring?days=${days}`);
  const [err, setErr] = useState<unknown>(null);
  const expired = (data ?? []).filter((r) => r.days_left < 0);
  const soon = (data ?? []).filter((r) => r.days_left >= 0);
  const discard = async (r: any) => { setErr(null); try { await api.post(`/products/${r.id}/lots/${r.lot_id}/discard`, { reason: 'Vencido' }); reload(); } catch (e) { setErr(e); } };
  const row = (r: any) => (
    <div key={r.lot_id} className="list-row">
      <div className="grow"><Link to={`/admin/productos/${r.id}`}><b>{r.name}</b></Link><div className="muted small">Lote {r.lot || 'sin número'} · vence {fmtDate(r.expires_on)} · {r.qty} und. · {fmtMoney(r.qty * r.price)}</div></div>
      <span className={`st ${r.days_left < 0 ? 'st-unpaid' : r.days_left <= 30 ? 'st-nuevo' : 'st-confirmado'}`}>{r.days_left < 0 ? `Venció hace ${-r.days_left} d` : r.days_left === 0 ? 'Vence hoy' : `${r.days_left} días`}</span>
      {r.days_left < 0 && <button className="btn small ghost danger" onClick={() => discard(r)}>Dar de baja</button>}
    </div>
  );
  return (
    <AdminLayout user={user} title="Vencimientos" back="/admin/mas">
      <div className="chips">{[30, 60, 90, 180].map((d) => <button key={d} className={`chip${days === d ? ' on' : ''}`} onClick={() => setDays(d)}>Próximos {d} días</button>)}</div>
      <ErrorMsg error={err} />
      {!data ? <Loading /> : !data.length ? <p className="empty">Nada vence en los próximos {days} días. 🌻</p> : (
        <>
          {expired.length > 0 && <><h3>Vencidos: sácalos de la estantería ({expired.length})</h3><div className="list">{expired.map(row)}</div></>}
          {soon.length > 0 && <><h3>Vencen pronto: ponlos adelante o en oferta ({soon.length})</h3><div className="list">{soon.map(row)}</div></>}
        </>
      )}
    </AdminLayout>
  );
}

export function Customers({ user }: { user: User }) {
  const { data } = useLoad<any[]>('/customers');
  const [q, setQ] = useState('');
  const list = (data ?? []).filter((c) => !q.trim() || `${c.name} ${c.phone} ${c.city}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <AdminLayout user={user} title="Clientes" back="/admin/mas">
      <input className="input" type="search" placeholder="Buscar…" value={q} onChange={(e) => setQ(e.target.value)} />
      {!data ? <Loading /> : !list.length ? <p className="empty">Todavía no hay clientes.</p> : (
        <div className="list">
          {list.map((c) => (
            <div key={c.phone} className="list-row">
              <div className="grow"><b>{c.name}</b><div className="muted small">{fmtPhone(c.phone)} · {c.city} · última compra {fmtDate(c.last_order)}</div></div>
              <div className="right"><b>{fmtMoney(c.total)}</b><div className="muted small">{c.orders} pedido{c.orders > 1 ? 's' : ''}</div></div>
              <a className="btn small wa" href={waLink(c.phone)} target="_blank" rel="noreferrer">WhatsApp</a>
            </div>
          ))}
        </div>
      )}
    </AdminLayout>
  );
}

export function Users({ user }: { user: User }) {
  const { data, reload } = useLoad<any[]>('/users');
  const [f, setF] = useState({ name: '', username: '', password: '', role: 'ventas' });
  const [err, setErr] = useState<unknown>(null);
  return (
    <AdminLayout user={user} title="Usuarios" back="/admin/mas">
      <div className="list">
        {(data ?? []).map((u) => (
          <div key={u.id} className="list-row">
            <div className="grow"><b>{u.name}</b><div className="muted small">{u.username} · {u.role_name}{u.active ? '' : ' · desactivado'}</div></div>
            {u.id !== user.id && <button className="btn small ghost" onClick={async () => { await api.patch(`/users/${u.id}`, { active: !u.active }); reload(); }}>{u.active ? 'Desactivar' : 'Activar'}</button>}
          </div>
        ))}
      </div>
      <div className="card">
        <h3>Nuevo usuario</h3>
        <label>Nombre<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
        <div className="two">
          <label>Usuario<input autoCapitalize="none" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></label>
          <label>Contraseña<input type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
        </div>
        <div className="chips">
          <button className={`chip${f.role === 'ventas' ? ' on' : ''}`} onClick={() => setF({ ...f, role: 'ventas' })}>Vendedor (solo pedidos)</button>
          <button className={`chip${f.role === 'admin' ? ' on' : ''}`} onClick={() => setF({ ...f, role: 'admin' })}>Administrador (todo)</button>
        </div>
        <ErrorMsg error={err} />
        <button className="btn" onClick={async () => { setErr(null); try { await api.post('/users', f); setF({ name: '', username: '', password: '', role: 'ventas' }); reload(); } catch (e) { setErr(e); } }}>Crear</button>
      </div>
    </AdminLayout>
  );
}

export function ChangePassword({ user }: { user: User }) {
  const [f, setF] = useState({ current: '', password: '' });
  const [err, setErr] = useState<unknown>(null);
  const nav = useNavigate();
  return (
    <AdminLayout user={user} title="Cambiar contraseña" back="/admin/mas">
      <div className="card">
        <label>Contraseña actual<input type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></label>
        <label>Contraseña nueva (mínimo 8)<input type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
        <ErrorMsg error={err} />
        <button className="btn" onClick={async () => { try { await api.post('/me/password', f); nav('/admin/mas'); } catch (e) { setErr(e); } }}>Guardar</button>
      </div>
    </AdminLayout>
  );
}
