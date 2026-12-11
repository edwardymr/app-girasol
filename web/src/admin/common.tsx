import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { api, ApiError, can, type User } from '../api';
import { Logo } from '../brand';

export function useLoad<T>(url: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    try { setData(await api.get<T>(url)); setError(null); } catch (e) { setError(e); } finally { setLoading(false); }
  }, [url]);
  useEffect(() => { reload(); }, [reload]);
  return { data, error, loading, reload, setData };
}

export function ErrorMsg({ error }: { error: unknown }) {
  if (!error) return null;
  const msg = error instanceof ApiError || error instanceof Error ? error.message : String(error);
  return <div className="msg error" role="alert">{msg}</div>;
}
export const Loading = () => <p className="muted">Cargando…</p>;

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="row between"><h3>{title}</h3><button className="btn ghost small" onClick={onClose} aria-label="Cerrar">✕</button></div>
        {children}
      </div>
    </div>
  );
}

const I = {
  home: <svg viewBox="0 0 24 24"><path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z" /></svg>,
  orders: <svg viewBox="0 0 24 24"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6" /></svg>,
  products: <svg viewBox="0 0 24 24"><rect x="7" y="3" width="10" height="3.5" rx="1" /><path d="M6.5 9a2.5 2.5 0 0 1 2.5-2.5h6A2.5 2.5 0 0 1 17.5 9v10a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2z" /><path d="M9.5 13h5" /></svg>,
  pos: <svg viewBox="0 0 24 24"><path d="M4 9.5 5.5 4h13L20 9.5" /><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0a2.7 2.7 0 0 0 5.4 0a2.7 2.7 0 0 0 5.3 0" /><path d="M5 11v9h14v-9M10 20v-5h4v5" /></svg>,
  buy: <svg viewBox="0 0 24 24"><path d="M3 9h18l-2 11H5z" /><path d="m8 9 4-6 4 6" /></svg>,
  money: <svg viewBox="0 0 24 24"><path d="M4 19V9M10 19V5M16 19v-7M22 19H2" /></svg>,
  more: <svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3" /><circle cx="12" cy="12" r="1.3" /><circle cx="19" cy="12" r="1.3" /></svg>,
};

export function AdminLayout({ user, title, back, actions, children }: { user: User; title: string; back?: string; actions?: ReactNode; children: ReactNode }) {
  const nav = useNavigate();
  const admin = can(user, '*');
  // [ruta, ícono, nombre, visible, también en la barra del celular]
  const tabs: [string, ReactNode, string, boolean, boolean][] = [
    ['/admin', I.home, 'Inicio', true, true],
    ['/admin/vender', I.pos, 'Vender', true, true],
    ['/admin/pedidos', I.orders, 'Pedidos', true, true],
    ['/admin/productos', I.products, 'Productos', admin, true],
    ['/admin/compras', I.buy, 'Entradas', admin, false],
    ['/admin/resumen', I.money, 'Resumen', admin, false],
    ['/admin/mas', I.more, 'Más', true, true],
  ];
  return (
    <div className="admin">
      <aside className="a-side">
        <NavLink to="/" className="a-brand" title="Ver la tienda"><Logo /></NavLink>
        {tabs.filter((t) => t[3]).map(([to, ico, label]) => (
          <NavLink key={to} to={to} end={to === '/admin'}><span className="ico">{ico}</span>{label}</NavLink>
        ))}
        <div className="a-user">{user.name}<small>{user.role_name}</small></div>
      </aside>
      <div className="a-body">
        <header className="a-top">
          {back && <button className="back" aria-label="Volver" onClick={() => nav(back)}>←</button>}
          <h1>{title}</h1>
          <div className="a-top-actions">{actions}</div>
        </header>
        <main className="a-main">{children}</main>
      </div>
      <nav className="a-tabs">
        {tabs.filter((t) => t[3] && t[4]).map(([to, ico, label]) => (
          <NavLink key={to} to={to} end={to === '/admin'}><span className="ico">{ico}</span>{label}</NavLink>
        ))}
      </nav>
    </div>
  );
}

export function StatusPill({ s }: { s: string }) {
  const label: Record<string, string> = { nuevo: 'Nuevo', confirmado: 'Confirmado', enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado' };
  return <span className={`st st-${s}`}>{label[s] ?? s}</span>;
}

/** Campo de dinero: muestra puntos de miles mientras se escribe. */
export function MoneyInput({ value, onChange, ...rest }: { value: number | null; onChange: (v: number | null) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'>) {
  const [text, setText] = useState(value === null ? '' : Math.round(value).toLocaleString('es-CO'));
  useEffect(() => {
    const cur = Number(text.replace(/\D/g, '')) || null;
    if (cur !== value) setText(value === null ? '' : Math.round(value).toLocaleString('es-CO'));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <input {...rest} inputMode="numeric" value={text ? `$ ${text}` : ''} placeholder={rest.placeholder ?? '$ 0'}
      onChange={(e) => {
        const d = e.target.value.replace(/\D/g, '');
        const v = d ? Number(d) : null;
        setText(v === null ? '' : v.toLocaleString('es-CO'));
        onChange(v);
      }} />
  );
}
