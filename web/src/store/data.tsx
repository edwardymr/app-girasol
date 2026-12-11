import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { api } from '../api';

export interface Product {
  id: number; slug: string; name: string; brand: string; category_id: number | null; presentation: string; description: string;
  benefits: string; usage: string; ingredients: string; warnings: string; invima: string; needs: string[]; badges: string[];
  price: number; compare_price: number | null; ask_price?: boolean; in_stock: boolean; stock: number; featured: boolean; sold: number; photo: string | null; created_at: string;
}
export interface Category { id: number; name: string; slug: string; icon: string; count: number }
export interface StoreConfig {
  open: boolean; whatsapp: string; local_city: string; address: string; hours: string;
  bogota_rates: Record<string, number>; free_local_from: number; pickup_enabled: boolean;
  national_main_rate: number; national_other_rate: number; free_national_from: number; national_cod: boolean; main_cities: string[];
  bank_info: string; transfer_qr: string | null; announcement: string; hero_title: string; hero_text: string; about_text: string;
  instagram: string; facebook: string; tiktok: string; categories: Category[]; form_token: string; captcha_site_key: string | null;
}
interface StoreData { config: StoreConfig | null; products: Product[] | null; error: unknown; reload: () => void }
const Ctx = createContext<StoreData>({ config: null, products: null, error: null, reload: () => {} });

export function StoreProvider({ children }: { children: ReactNode }) {
  const [config, setConfig] = useState<StoreConfig | null>(null);
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const load = () => {
    Promise.all([api.get<StoreConfig>('/store/config'), api.get<Product[]>('/store/products')])
      .then(([c, p]) => { setConfig(c); setProducts(p); setError(null); })
      .catch(setError);
  };
  useEffect(load, []);
  return <Ctx.Provider value={{ config, products, error, reload: load }}>{children}</Ctx.Provider>;
}
export const useStore = () => useContext(Ctx);

export const minLocalRate = (c: StoreConfig | null) => (c ? Math.min(...Object.values(c.bogota_rates)) : 0);
