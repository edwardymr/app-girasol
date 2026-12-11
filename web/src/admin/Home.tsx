import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, can, type User } from '../api';
import { fmtMoney } from '../format';
import { Logo } from '../brand';
import { AdminLayout, ErrorMsg, Loading, useLoad } from './common';

export default function AdminHome({ user }: { user: User }) {
  const { data: h, error } = useLoad<any>('/home');
  const admin = can(user, '*');
  return (
    <AdminLayout user={user} title={`Hola, ${user.name.split(' ')[0]}`}>
      <ErrorMsg error={error} />
      {!h ? <Loading /> : (
        <>
          {!h.store_open && <div className="card warn">La tienda está <b>cerrada</b>: no recibe pedidos. {admin && <Link to="/admin/configuracion">Abrirla</Link>}</div>}
          <div className="kpis">
            <div className="kpi"><span>Vendido hoy</span><b>{fmtMoney(h.today.total)}</b><small>{h.today.orders} ventas · local {fmtMoney(h.today.counter)}</small></div>
            <Link to="/admin/pedidos" className="kpi link-kpi"><span>Pedidos nuevos</span><b>{h.open.nuevo ?? 0}</b><small>por confirmar</small></Link>
            <Link to="/admin/pedidos" className="kpi link-kpi"><span>Por despachar</span><b>{h.open.confirmado ?? 0}</b><small>confirmados</small></Link>
            <Link to="/admin/pedidos" className="kpi link-kpi"><span>En camino</span><b>{h.open.enviado ?? 0}</b><small>enviados o listos</small></Link>
          </div>
          <div className="row gap wrap-row">
            <Link className="btn" to="/admin/vender">Vender en el local</Link>
            {admin && <Link className="btn ghost" to="/admin/productos/nuevo">+ Producto</Link>}
            {admin && <Link className="btn ghost" to="/admin/productos/subir-fotos">Subir fotos</Link>}
            {admin && <Link className="btn ghost" to="/admin/compras/nueva">Entrada de mercancía</Link>}
          </div>
          {admin && (
            <div className="two-col mt">
              <div className="card">
                <h3>Para revisar</h3>
                {h.drafts > 0 && <p><Link to="/admin/productos/completar">✏️ {h.drafts} productos por completar</Link></p>}
                {h.expired_lots > 0 && <p><Link to="/admin/vencimientos" className="bad">⚠️ {h.expired_lots} lotes vencidos con unidades</Link></p>}
                {h.expiring_lots > 0 && <p><Link to="/admin/vencimientos">⏳ {h.expiring_lots} lotes vencen en los próximos {h.expiry_days} días</Link></p>}
                {h.pending.orders > 0 && <p><Link to="/admin/pedidos">{h.pending.orders} pedidos entregados sin pagar</Link> · {fmtMoney(h.pending.total)}</p>}
                {h.price_reviews > 0 && <p><Link to="/admin/productos">{h.price_reviews} precios por revisar</Link></p>}
                {h.without_photo > 0 && <p><Link to="/admin/productos">{h.without_photo} productos sin foto</Link></p>}
                {!h.drafts && !h.expired_lots && !h.expiring_lots && !h.pending.orders && !h.price_reviews && !h.without_photo && <p className="muted">Todo al día. 🌻</p>}
              </div>
              <div className="card">
                <h3>Se están acabando</h3>
                {!h.low_stock.length ? <p className="muted">Todo bien surtido.</p> : h.low_stock.map((p: any) => (
                  <Link key={p.id} to={`/admin/productos/${p.id}`} className="row between plain-link"><span>{p.name} <small className="muted">{p.brand}</small></span><b className={p.stock === 0 ? 'bad' : ''}>{p.stock === 0 ? 'Agotado' : p.stock}</b></Link>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </AdminLayout>
  );
}

export function Login({ onLogin }: { onLogin: () => void }) {
  const { data: setup } = useLoad<{ needs_setup: boolean }>('/setup');
  const [f, setF] = useState({ username: '', password: '', name: '' });
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const first = setup?.needs_setup;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api.post(first ? '/setup' : '/login', first ? f : { username: f.username, password: f.password }); onLogin(); }
    catch (e) { setErr(e); } finally { setBusy(false); }
  };
  return (
    <div className="login">
      <form className="card login-card" onSubmit={submit}>
        <Logo />
        <h1>{first ? 'Crea tu usuario' : 'Administrar Girasol'}</h1>
        {first && <p className="muted">Es la primera vez: este usuario será el administrador.</p>}
        {first && <label>Tu nombre<input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>}
        <label>Usuario<input required autoCapitalize="none" autoComplete="username" value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></label>
        <label>Contraseña<input required type="password" autoComplete={first ? 'new-password' : 'current-password'} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
        <ErrorMsg error={err} />
        <button className="btn block" disabled={busy}>{first ? 'Crear y entrar' : 'Entrar'}</button>
        <a className="link small center" href="/">← Volver a la tienda</a>
      </form>
    </div>
  );
}
