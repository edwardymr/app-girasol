import type React from 'react';
import { useCallback, useEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { api, type User } from './api';
import { CartProvider } from './cart';
import AdminHome, { Login } from './admin/Home';
import Social from './admin/Social';
import More, { Categories, ChangePassword, Customers, Expiring, StoreSettings, Users } from './admin/More';
import Orders, { NewOrder, OrderDetail } from './admin/Orders';
import Products, { ProductEdit } from './admin/Products';
import Pos from './admin/Pos';
import { BulkList, Complete, UploadPhotos } from './admin/Upload';
import Purchases, { NewPurchase, PurchaseDetail, Suppliers } from './admin/Purchases';
import Summary, { Expenses } from './admin/Summary';
import Catalog from './store/Catalog';
import Checkout, { OrderView } from './store/Checkout';
import { StoreProvider } from './store/data';
import Home, { About, Shipping } from './store/Home';
import StoreLayout from './store/Layout';
import ProductPage from './store/ProductPage';

function Admin() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const load = useCallback(() => { api.get<{ user: User }>('/me').then((r) => setUser(r.user)).catch(() => setUser(null)); }, []);
  useEffect(() => {
    load();
    const h = () => setUser(null);
    window.addEventListener('session-expired', h);
    return () => window.removeEventListener('session-expired', h);
  }, [load]);
  if (user === undefined) return <div className="login"><p className="muted">Cargando…</p></div>;
  if (!user) return <Login onLogin={load} />;
  const admin = user.permissions.includes('*');
  const logout = async () => { await api.post('/logout').catch(() => {}); setUser(null); };
  const only = (el: React.ReactElement) => (admin ? el : <Navigate to="/admin" replace />);
  return (
    <Routes>
      <Route index element={<AdminHome user={user} />} />
      <Route path="pedidos" element={<Orders user={user} />} />
      <Route path="pedidos/nuevo" element={<NewOrder user={user} />} />
      <Route path="pedidos/:id" element={<OrderDetail user={user} />} />
      <Route path="vender" element={<Pos user={user} />} />
      <Route path="productos" element={only(<Products user={user} />)} />
      <Route path="productos/subir-fotos" element={only(<UploadPhotos user={user} />)} />
      <Route path="productos/completar" element={only(<Complete user={user} />)} />
      <Route path="productos/lista" element={only(<BulkList user={user} />)} />
      <Route path="vencimientos" element={only(<Expiring user={user} />)} />
      <Route path="categorias" element={only(<Categories user={user} />)} />
      <Route path="productos/:id" element={only(<ProductEdit user={user} />)} />
      <Route path="compras" element={only(<Purchases user={user} />)} />
      <Route path="compras/nueva" element={only(<NewPurchase user={user} />)} />
      <Route path="compras/:id" element={only(<PurchaseDetail user={user} />)} />
      <Route path="proveedores" element={only(<Suppliers user={user} />)} />
      <Route path="resumen" element={only(<Summary user={user} />)} />
      <Route path="gastos" element={only(<Expenses user={user} />)} />
      <Route path="clientes" element={only(<Customers user={user} />)} />
      <Route path="configuracion" element={only(<StoreSettings user={user} />)} />
      <Route path="redes" element={only(<Social user={user} />)} />
      <Route path="usuarios" element={only(<Users user={user} />)} />
      <Route path="clave" element={<ChangePassword user={user} />} />
      <Route path="mas" element={<More user={user} onLogout={logout} />} />
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  );
}

function Store() {
  return (
    <StoreLayout>
      <Routes>
        <Route index element={<Home />} />
        <Route path="tienda" element={<Catalog />} />
        <Route path="categoria/:slug" element={<Catalog />} />
        <Route path="ofertas" element={<Catalog offers />} />
        <Route path="nosotros" element={<About />} />
        <Route path="envios" element={<Shipping />} />
        <Route path="producto/:key" element={<ProductPage />} />
        <Route path="finalizar" element={<Checkout />} />
        <Route path="pedido/:token" element={<OrderView />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </StoreLayout>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/admin/*" element={<Admin />} />
        <Route path="/*" element={<StoreProvider><CartProvider><Store /></CartProvider></StoreProvider>} />
      </Routes>
    </BrowserRouter>
  );
}
