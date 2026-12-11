import type { ReactNode } from 'react';

/** Girasol: 16 pétalos en dos capas y un centro de semillas. */
export function SunMark({ className = 'sun-mark', title }: { className?: string; title?: string }) {
  const petal = 'M32 3.5c3.6 6.4 4.4 12.2 0 18.5c-4.4-6.3-3.6-12.1 0-18.5z';
  return (
    <svg viewBox="0 0 64 64" className={className} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true}>
      {title && <title>{title}</title>}
      <g className="petal-b">{Array.from({ length: 8 }, (_, i) => <path key={i} d={petal} transform={`rotate(${i * 45 + 22.5} 32 32)`} />)}</g>
      <g className="petal-a">{Array.from({ length: 8 }, (_, i) => <path key={i} d={petal} transform={`rotate(${i * 45} 32 32)`} />)}</g>
      <circle cx="32" cy="32" r="10.5" className="seed" />
      <g className="seed-dots">
        {[[32, 26.5], [27.2, 29.5], [36.8, 29.5], [28.8, 35], [35.2, 35], [32, 31.6], [32, 37.6]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.15" />)}
      </g>
    </svg>
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`logo${compact ? ' compact' : ''}`}>
      <SunMark />
      <span className="logo-words">
        <span className="logo-name">girasol</span>
        {!compact && <span className="logo-tag">tienda naturista</span>}
      </span>
    </span>
  );
}

const sv = (d: ReactNode) => <svg viewBox="0 0 24 24" aria-hidden>{d}</svg>;

/** Íconos de línea (categorías, necesidades, beneficios). */
export const Ico: Record<string, ReactNode> = {
  hoja: sv(<><path d="M5 19c0-8 5-13 14-14c0 9-5 14-13 14z" /><path d="M5 19 13 11" /></>),
  capsula: sv(<><rect x="3.5" y="8.5" width="17" height="7" rx="3.5" transform="rotate(-35 12 12)" /><path d="m9.6 8.6 4.8 6.8" /></>),
  frasco: sv(<><rect x="7" y="3" width="10" height="3.5" rx="1" /><path d="M6.5 9a2.5 2.5 0 0 1 2.5-2.5h6A2.5 2.5 0 0 1 17.5 9v10a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2z" /><path d="M9.5 13h5M9.5 16h5" /></>),
  te: sv(<><path d="M4 9h12v4a6 6 0 0 1-12 0z" /><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16" /><path d="M8 3c-1 1.3 1 2.2 0 3.6M12 3c-1 1.3 1 2.2 0 3.6" /></>),
  grano: sv(<><path d="M12 21V8" /><path d="M12 8c0-2.5 1.6-4.4 4-5c0 2.5-1.6 4.4-4 5zM12 8c0-2.5-1.6-4.4-4-5c0 2.5 1.6 4.4 4 5z" /><path d="M12 14c0-2.5 1.6-4.4 4-5c0 2.5-1.6 4.4-4 5zM12 14c0-2.5-1.6-4.4-4-5c0 2.5 1.6 4.4 4 5z" /></>),
  semilla: sv(<><path d="M12 3c4.5 3.4 6 7 6 10a6 6 0 0 1-12 0c0-3 1.5-6.6 6-10z" /><path d="M12 9v9" /></>),
  gota: sv(<><path d="M12 3c3.8 4.6 6 8 6 11a6 6 0 0 1-12 0c0-3 2.2-6.4 6-11z" /><path d="M9.2 14.5a3 3 0 0 0 2.8 2.8" /></>),
  aceite: sv(<><path d="M10 3h4v3h-4z" /><path d="M9 6h6l1 3v10a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V9z" /><path d="M12 12c1.2 1.4 1.8 2.4 1.8 3.2a1.8 1.8 0 0 1-3.6 0c0-.8.6-1.8 1.8-3.2z" /></>),
  balanza: sv(<><rect x="4" y="4" width="16" height="16" rx="4" /><path d="M8.5 9.5a5 5 0 0 1 7 0l-2 2.3" /></>),
  rayo: sv(<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z" />),
  escudo: sv(<><path d="M12 3 5 6v5c0 4.5 3 8.3 7 10c4-1.7 7-5.5 7-10V6z" /><path d="m9 12 2 2 4-4" /></>),
  luna: sv(<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5z" />),
  corazon: sv(<path d="M12 20s-7.5-4.4-7.5-10A4.2 4.2 0 0 1 12 7.6A4.2 4.2 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10z" />),
  mente: sv(<><path d="M9 4.5a3 3 0 0 0-3 3a3 3 0 0 0-1.5 5.3A3 3 0 0 0 7 17.5a2.5 2.5 0 0 0 5 .5V6a2 2 0 0 0-3-1.5z" /><path d="M15 4.5a3 3 0 0 1 3 3a3 3 0 0 1 1.5 5.3A3 3 0 0 1 17 17.5a2.5 2.5 0 0 1-5 .5" /></>),
  hueso: sv(<><circle cx="7" cy="7" r="2.5" /><circle cx="17" cy="17" r="2.5" /><path d="m8.8 8.8 6.4 6.4" /></>),
  flor: sv(<><circle cx="12" cy="10" r="2.5" /><path d="M12 7.5c0-2.5 1.2-4 2.5-4s1.5 2.6-2.5 4zM14.5 10c2.5 0 4 1.2 4 2.5s-2.6 1.5-4-2.5zM12 12.5c0 2.5-1.2 4-2.5 4s-1.5-2.6 2.5-4zM9.5 10c-2.5 0-4-1.2-4-2.5s2.6-1.5 4 2.5z" /><path d="M12 13v8" /></>),
  hombre: sv(<><circle cx="10" cy="14" r="5" /><path d="m14 10 6-6M15 4h5v5" /></>),
  estomago: sv(<><path d="M9 3v4a4 4 0 0 0 4 4h1a4 4 0 0 1 4 4v.5A5.5 5.5 0 0 1 12.5 21h-1A5.5 5.5 0 0 1 6 15.5V15" /></>),
  camion: sv(<><path d="M3 6h11v10H3zM14 9h4l3 3v4h-7z" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17" cy="17.5" r="1.8" /></>),
  billete: sv(<><rect x="3" y="6" width="18" height="12" rx="2" /><circle cx="12" cy="12" r="2.6" /><path d="M6.5 9.5v5M17.5 9.5v5" /></>),
  chat: sv(<><path d="M4 5h16v11H9l-5 4z" /><path d="M8 10h8M8 13h5" /></>),
  sello: sv(<><circle cx="12" cy="10" r="6" /><path d="m9.5 10 1.8 1.8 3.4-3.6" /><path d="m8.5 15-1.5 6 5-2.5 5 2.5-1.5-6" /></>),
  tienda: sv(<><path d="M4 9.5 5.5 4h13L20 9.5" /><path d="M4 9.5a2.7 2.7 0 0 0 5.3 0a2.7 2.7 0 0 0 5.4 0a2.7 2.7 0 0 0 5.3 0" /><path d="M5 11v9h14v-9M10 20v-5h4v5" /></>),
  reloj: sv(<><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></>),
  pin: sv(<><path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z" /><circle cx="12" cy="10" r="2.3" /></>),
};

export const CATEGORY_ICONS = ['hoja', 'capsula', 'frasco', 'te', 'grano', 'semilla', 'gota', 'aceite', 'balanza', 'rayo', 'corazon', 'flor'];

export const NEEDS: Record<string, { label: string; icon: string }> = {
  energia: { label: 'Energía y vitalidad', icon: 'rayo' },
  defensas: { label: 'Defensas', icon: 'escudo' },
  digestion: { label: 'Digestión', icon: 'estomago' },
  sueno: { label: 'Sueño y relajación', icon: 'luna' },
  piel: { label: 'Piel, cabello y uñas', icon: 'gota' },
  articulaciones: { label: 'Huesos y articulaciones', icon: 'hueso' },
  peso: { label: 'Control de peso', icon: 'balanza' },
  corazon: { label: 'Corazón y circulación', icon: 'corazon' },
  mente: { label: 'Memoria y concentración', icon: 'mente' },
  mujer: { label: 'Salud femenina', icon: 'flor' },
  hombre: { label: 'Salud masculina', icon: 'hombre' },
  detox: { label: 'Detox y limpieza', icon: 'hoja' },
};

export const BADGES: Record<string, string> = {
  vegano: 'Vegano', organico: 'Orgánico', sin_azucar: 'Sin azúcar', sin_gluten: 'Sin gluten', keto: 'Keto', sin_lactosa: 'Sin lactosa',
};
