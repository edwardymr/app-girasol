const money = new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 });
export const fmtMoney = (v: number | null | undefined) => (v === null || v === undefined ? '—' : money.format(v));
const asDate = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))) : new Date(s));
export const fmtDate = (s: string | null | undefined) => (s ? asDate(s).toLocaleDateString('es-CO', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const fmtDateTime = (s: string | null | undefined) =>
  s ? new Date(s).toLocaleString('es-CO', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—';

/** Dinero en pesos: ignora puntos de miles y símbolos ("$80.000" -> 80000). */
export function parseMoney(s: string): number | null {
  let t = s.trim().replace(/[$\s]/g, '');
  if (!t) return null;
  const parts = t.split(',');
  if (parts.length > 2) return null;
  t = parts[0].replace(/\./g, '') + (parts[1] !== undefined ? '.' + parts[1] : '');
  if (!/^\d*\.?\d*$/.test(t)) return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}
export const moneyInput = (v: number | null | undefined) => (v === null || v === undefined ? '' : Math.round(v).toLocaleString('es-CO'));

export function today() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function daysAgo(n: number) {
  const d = new Date(Date.now() - n * 86400_000);
  const p = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function monthStart() { return today().slice(0, 8) + '01'; }

export function fmtPhone(digits: string | null | undefined): string {
  const d = (digits ?? '').replace(/\D/g, '');
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6, 10)].filter(Boolean).join(' ');
}
export const waLink = (phone: string, text?: string) => {
  let d = phone.replace(/\D/g, '');
  if (d.length === 10) d = '57' + d;
  return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
};
export const norm = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

export const STATUS: Record<string, string> = { nuevo: 'Nuevo', confirmado: 'Confirmado', enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado' };
export const SOURCE: Record<string, string> = { web: 'Página', local: 'Local', whatsapp: 'WhatsApp', instagram: 'Instagram', otro: 'Otro' };
export const DELIVERY: Record<string, string> = { domicilio: 'Domicilio Bogotá', recoger: 'Recoge en el local', nacional: 'Envío nacional', mostrador: 'Venta en el local' };
export const PAY: Record<string, string> = { contraentrega: 'Contraentrega', transferencia: 'Transferencia', efectivo: 'Efectivo' };
export const MOVE: Record<string, string> = {
  inicial: 'Carga inicial', compra: 'Compra', venta: 'Venta', anulacion_compra: 'Compra anulada', devolucion_venta: 'Pedido cancelado (vuelve)', ajuste: 'Conteo', baja: 'Baja (vencido o dañado)',
};

/** Días que faltan para una fecha AAAA-MM-DD (negativo si ya pasó). */
export function daysUntil(d: string | null | undefined) {
  if (!d) return null;
  const t = new Date(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10))).getTime();
  const now = new Date(); now.setHours(0, 0, 0, 0);
  return Math.round((t - now.getTime()) / 86400_000);
}
export const fmtExpiry = (d: string | null | undefined) => (d ? asDate(d).toLocaleDateString('es-CO', { month: 'short', year: 'numeric' }) : 'Sin fecha');
