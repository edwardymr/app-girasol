import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

export interface CartItem { product_id: number; slug: string; name: string; brand: string; price: number; photo: string | null; qty: number; stock: number }
interface Cart {
  items: CartItem[]; count: number; subtotal: number; open: boolean;
  setOpen: (v: boolean) => void;
  add: (p: Omit<CartItem, 'qty'>, qty?: number) => void;
  setQty: (id: number, qty: number) => void;
  remove: (id: number) => void;
  clear: () => void;
}
const Ctx = createContext<Cart | null>(null);
const KEY = 'girasol-carrito';

export function CartProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<CartItem[]>(() => {
    try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
  });
  const [open, setOpen] = useState(false);
  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(items)); }, [items]);
  const value = useMemo<Cart>(() => ({
    items, open, setOpen,
    count: items.reduce((a, i) => a + i.qty, 0),
    subtotal: items.reduce((a, i) => a + i.qty * i.price, 0),
    add: (p, qty = 1) => setItems((cur) => {
      const ex = cur.find((i) => i.product_id === p.product_id);
      if (ex) return cur.map((i) => (i.product_id === p.product_id ? { ...i, ...p, qty: Math.min(i.qty + qty, p.stock) } : i));
      return [...cur, { ...p, qty: Math.min(qty, p.stock) }];
    }),
    setQty: (id, qty) => setItems((cur) => cur.map((i) => (i.product_id === id ? { ...i, qty: Math.max(1, Math.min(qty, i.stock)) } : i))),
    remove: (id) => setItems((cur) => cur.filter((i) => i.product_id !== id)),
    clear: () => setItems([]),
  }), [items, open]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart() {
  const c = useContext(Ctx);
  if (!c) throw new Error('CartProvider');
  return c;
}
