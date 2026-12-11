import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, can, type User } from '../api';
import { daysAgo, DELIVERY as SOURCE, fmtDate, fmtMoney, monthStart, PAY, today } from '../format';
import { AdminLayout, ErrorMsg, Loading, MoneyInput, useLoad } from './common';

const RANGES: [string, () => [string, string]][] = [
  ['Hoy', () => [today(), today()]],
  ['7 días', () => [daysAgo(6), today()]],
  ['Este mes', () => [monthStart(), today()]],
  ['30 días', () => [daysAgo(29), today()]],
  ['Este año', () => [today().slice(0, 4) + '-01-01', today()]],
];

export default function Summary({ user }: { user: User }) {
  const [r, setR] = useState(2);
  const [from, to] = RANGES[r][1]();
  const { data: s, error } = useLoad<any>(`/summary?from=${from}&to=${to}`);
  return (
    <AdminLayout user={user} title="Resumen" actions={<Link className="btn small ghost" to="/admin/gastos">Gastos</Link>}>
      <div className="chips scroll">{RANGES.map(([label], i) => <button key={label} className={`chip${r === i ? ' on' : ''}`} onClick={() => setR(i)}>{label}</button>)}</div>
      <ErrorMsg error={error} />
      {!s ? <Loading /> : (
        <>
          <div className="kpis">
            <div className="kpi"><span>Ventas</span><b>{fmtMoney(s.sales)}</b><small>{s.orders} pedidos · {s.units} unidades</small></div>
            <div className="kpi"><span>Ganancia de los productos</span><b>{fmtMoney(s.gross_profit)}</b><small>{s.orders_without_cost > 0 ? `${s.orders_without_cost} pedidos sin costo no cuentan` : `costo ${fmtMoney(s.cost)}`}</small></div>
            <div className="kpi"><span>Gastos</span><b>{fmtMoney(s.expenses)}</b><small><Link to="/admin/gastos">Ver y anotar</Link></small></div>
            <div className={`kpi ${s.net_profit >= 0 ? 'good' : 'bad'}`}><span>Te queda</span><b>{fmtMoney(s.net_profit)}</b><small>ganancia − gastos</small></div>
          </div>
          <div className="kpis">
            <div className="kpi"><span>Por cobrar (todo)</span><b>{fmtMoney(s.pending.total)}</b><small><Link to="/admin/pedidos">{s.pending.orders} pedidos sin pagar</Link></small></div>
            <div className="kpi"><span>Inventario al costo</span><b>{fmtMoney(s.inventory.cost)}</b><small>{s.inventory.units} unidades{s.inventory.without_cost > 0 ? ` · ${s.inventory.without_cost} productos sin costo` : ''}</small></div>
            <div className="kpi"><span>Inventario a precio de venta</span><b>{fmtMoney(s.inventory.retail)}</b><small>si vendes todo</small></div>
            <div className="kpi"><span>Envíos cobrados</span><b>{fmtMoney(s.shipping)}</b><small>no cuentan como venta</small></div>
          </div>
          <div className="two-col">
            <div className="card">
              <h3>Lo más vendido</h3>
              {!s.top.length ? <p className="muted">Sin ventas en estas fechas.</p> : s.top.map((t: any) => (
                <div key={t.product_id} className="bar-row">
                  <span className="grow"><Link to={`/admin/productos/${t.product_id}`}>{t.name}</Link> <small className="muted">{t.brand}</small></span>
                  <b>{t.units}</b>
                  <div className="bar" style={{ width: `${(t.units / s.top[0].units) * 100}%` }} />
                </div>
              ))}
            </div>
            <div className="card">
              <h3>Por dónde llegan</h3>
              {s.by_source.map((x: any) => <div key={x.source} className="row between"><span>{SOURCE[x.source]}</span><span>{x.c} · {fmtMoney(x.total)}</span></div>)}
              <h3 className="mt">Cómo pagan</h3>
              {s.by_payment.map((x: any) => <div key={x.payment_method} className="row between"><span>{PAY[x.payment_method]}</span><span>{x.c} · {fmtMoney(x.total)}</span></div>)}
              {s.by_expense.length > 0 && <><h3 className="mt">Gastos</h3>{s.by_expense.map((x: any) => <div key={x.category} className="row between"><span>{x.category}</span><span>{fmtMoney(x.total)}</span></div>)}</>}
            </div>
          </div>
          {can(user, '*') && <p className="muted small">La ganancia se calcula con el costo promedio de cada producto al momento del pedido. Los pedidos cancelados no cuentan.</p>}
        </>
      )}
    </AdminLayout>
  );
}

const CATS = ['Envíos', 'Publicidad', 'Empaques', 'Transporte', 'Otro'];

export function Expenses({ user }: { user: User }) {
  const { data, reload } = useLoad<any[]>(`/expenses?from=${daysAgo(90)}`);
  const [f, setF] = useState({ concept: '', category: 'Envíos', amount: null as number | null, spent_on: today() });
  const [err, setErr] = useState<unknown>(null);
  const add = async () => {
    try { await api.post('/expenses', f); setF({ ...f, concept: '', amount: null }); reload(); } catch (e) { setErr(e); }
  };
  return (
    <AdminLayout user={user} title="Gastos del negocio" back="/admin/resumen">
      <div className="card">
        <label>¿En qué?<input value={f.concept} placeholder="Ej: guía Servientrega pedido #1023" onChange={(e) => setF({ ...f, concept: e.target.value })} /></label>
        <div className="chips">{CATS.map((c) => <button key={c} className={`chip${f.category === c ? ' on' : ''}`} onClick={() => setF({ ...f, category: c })}>{c}</button>)}</div>
        <div className="two">
          <label>Valor<MoneyInput value={f.amount} onChange={(v) => setF({ ...f, amount: v })} /></label>
          <label>Fecha<input type="date" value={f.spent_on} onChange={(e) => setF({ ...f, spent_on: e.target.value })} /></label>
        </div>
        <ErrorMsg error={err} />
        <button className="btn" disabled={!f.concept.trim() || !f.amount} onClick={add}>Anotar gasto</button>
      </div>
      <div className="list">
        {(data ?? []).map((e) => (
          <div key={e.id} className="list-row">
            <div className="grow"><b>{e.concept}</b><div className="muted small">{fmtDate(e.spent_on)} · {e.category}</div></div>
            <b>{fmtMoney(e.amount)}</b>
            <button className="btn small ghost" aria-label="Borrar" onClick={async () => { await api.del(`/expenses/${e.id}`); reload(); }}>✕</button>
          </div>
        ))}
      </div>
    </AdminLayout>
  );
}
