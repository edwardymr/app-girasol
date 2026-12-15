import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setupApp, client } from './helpers.js';

let ctx: Awaited<ReturnType<typeof setupApp>>;
beforeAll(async () => { ctx = await setupApp(); });
afterAll(async () => { await ctx.app.close(); await ctx.db.end(); });

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const cliente = { customer_name: 'Ana Pérez', phone: '+57 321 315 3479', email: 'ana@example.com', address: 'Calle 45 # 13-20 apto 301' };
const ago = (d: number) => new Date(Date.now() + d * 86400_000).toISOString().slice(0, 10);

describe('Girasol tienda naturista', () => {
  let admin: ReturnType<typeof client>;
  let omega: number, te: number, cats: any[];

  it('crea el administrador y trae categorías listas', async () => {
    admin = client(ctx.app);
    expect(await admin.setup('yonathan', 'clave-segura-1')).toBe(200);
    cats = (await admin.get('/api/categories')).body;
    expect(cats.map((c: any) => c.name)).toContain('Plantas medicinales y tés');
  });

  it('producto con lote y vencimiento al crearlo', async () => {
    const vit = cats.find((c: any) => c.slug === 'vitaminas-y-minerales');
    const r = await admin.post('/api/products', {
      name: 'Omega 3 1000 mg', brand: 'Naturfar', category_id: vit.id, presentation: '60 cápsulas blandas', price: 45900, needs: ['corazon', 'mente'],
      stock: 10, cost: 30000, lot: 'l2301', expires_on: ago(400), invima: 'SD2020-0001234',
    });
    expect(r.status).toBe(200);
    omega = r.body.id;
    const p = (await admin.get(`/api/products/${omega}`)).body;
    expect(p).toMatchObject({ stock: 10, ref_cost: 30000, category_name: 'Vitaminas y minerales' });
    expect(p.lots).toEqual([expect.objectContaining({ lot: 'L2301', qty: 10, expired: false })]);
  });

  it('subir fotos sueltas crea productos por completar, que no salen en la tienda hasta publicarlos', async () => {
    const r = await admin.post('/api/products/from-photo', { file_name: 'te_verde-con-jengibre.jpg', data_url: PNG });
    expect(r.body).toMatchObject({ name: 'Te verde con jengibre', matched: false });
    te = r.body.id;
    const pub = client(ctx.app);
    expect((await pub.get('/api/store/products')).body.map((p: any) => p.id)).not.toContain(te);
    // publicar sin precio: no
    expect((await admin.post(`/api/products/${te}/publish`, { name: 'Té verde con jengibre', price: 0 })).status).toBe(400);
    const tcat = cats.find((c: any) => c.slug === 'plantas-medicinales-y-tes');
    const ok = await admin.post(`/api/products/${te}/publish`, { name: 'Té verde con jengibre', price: 12500, category_id: tcat.id, qty: 4, lot: 'A1', expires_on: ago(20) });
    expect(ok.status).toBe(200);
    const list = (await pub.get('/api/store/products')).body;
    expect(list.find((p: any) => p.id === te)).toMatchObject({ price: 12500, stock: 4, photo: `/img/p/${te}-1.jpg` });
    // segunda foto con el mismo nombre de un producto sin foto: se le pone a ese
    await admin.post('/api/products/bulk', { items: [{ name: 'Moringa en polvo', price: 28000 }, { name: 'Omega 3 1000 mg', price: 46900 }] });
    const m = await admin.post('/api/products/from-photo', { file_name: 'moringa en polvo.png', data_url: PNG });
    expect(m.body.matched).toBe(true);
    expect((await admin.get(`/api/products/${omega}`)).body.price).toBe(46900);
  });

  it('domicilio en Bogotá por localidad, gratis desde $150.000, y recoger en el local', async () => {
    const pub = client(ctx.app);
    let s = (await pub.get('/api/store/shipping?delivery_type=domicilio&zone=chapinero&subtotal=50000')).body;
    expect(s).toMatchObject({ shipping: 11000, is_local: true });
    expect(s.payments).toEqual(['contraentrega', 'transferencia']);
    s = (await pub.get('/api/store/shipping?delivery_type=domicilio&zone=Chapinero&subtotal=150000')).body;
    expect(s.shipping).toBe(0);
    s = (await pub.get('/api/store/shipping?delivery_type=nacional&city=Medell%C3%ADn&subtotal=50000')).body;
    expect(s).toMatchObject({ shipping: 15000, payments: ['transferencia'] });
    s = (await pub.get('/api/store/shipping?delivery_type=nacional&city=Sogamoso&subtotal=50000')).body;
    expect(s.shipping).toBe(22000);
    s = (await pub.get('/api/store/shipping?delivery_type=nacional&city=Bogot%C3%A1%20D.C.&subtotal=50000')).body;
    expect(s.error).toContain('Domicilio en Bogotá');
  });

  it('pedido de la tienda: sale del lote que vence primero; cancelarlo lo devuelve al mismo lote', async () => {
    const pub = client(ctx.app);
    // un segundo lote del omega que vence antes
    const p0 = (await admin.get(`/api/products/${omega}`)).body;
    await admin.post(`/api/products/${omega}/count`, { lots: [{ id: p0.lots[0].id, qty: 10 }, { lot: 'L2200', expires_on: ago(90), qty: 3 }] });
    const cfg = await pub.get('/api/store/config');
    expect(cfg.body.categories.length).toBeGreaterThan(5);
    const r = await pub.post('/api/store/orders', { ...cliente, delivery_type: 'domicilio', zone: 'Chapinero', payment_method: 'contraentrega', items: [{ product_id: omega, qty: 5 }], form_token: cfg.body.form_token });
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(5 * 46900); // > 150.000: domicilio gratis
    let p = (await admin.get(`/api/products/${omega}`)).body;
    expect(p.stock).toBe(8);
    expect(p.lots.map((l: any) => [l.lot, l.qty])).toEqual([['L2301', 8]]); // L2200 (vence antes) se acabó primero
    const v = await pub.get(`/api/store/orders/${r.body.token}`);
    expect(v.body).toMatchObject({ status: 'nuevo', shipping: 0, delivery_type: 'domicilio', zone: 'Chapinero', phone: '3213153479' });
    const o = (await admin.get('/api/orders?status=abiertos')).body.orders[0];
    expect((await admin.post(`/api/orders/${o.id}/status`, { status: 'cancelado' })).status).toBe(200);
    p = (await admin.get(`/api/products/${omega}`)).body;
    expect(p.lots.map((l: any) => [l.lot, l.qty])).toEqual([['L2200', 3], ['L2301', 10]]);
  });

  it('nacional solo con transferencia; recoger en el local sin dirección', async () => {
    const pub = client(ctx.app);
    const cfg = await pub.get('/api/store/config');
    let r = await pub.post('/api/store/orders', { ...cliente, delivery_type: 'nacional', city: 'Cali', payment_method: 'contraentrega', items: [{ product_id: te, qty: 1 }], form_token: cfg.body.form_token });
    expect(r.status).toBe(400);
    r = await pub.post('/api/store/orders', { ...cliente, delivery_type: 'nacional', city: 'Cali', payment_method: 'transferencia', items: [{ product_id: te, qty: 1 }], form_token: cfg.body.form_token });
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(12500 + 15000);
    r = await pub.post('/api/store/orders', { customer_name: 'Luis Gómez', phone: '3001234567', delivery_type: 'recoger', payment_method: 'contraentrega', items: [{ product_id: te, qty: 1 }], form_token: cfg.body.form_token });
    expect(r.status).toBe(200);
    expect(r.body.total).toBe(12500);
    r = await pub.post('/api/store/orders', { ...cliente, delivery_type: 'domicilio', zone: 'Kennedy', payment_method: 'contraentrega', items: [{ product_id: te, qty: 9 }], form_token: cfg.body.form_token });
    expect(r.status).toBe(409);
  });

  it('venta en el local: queda entregada y pagada en efectivo', async () => {
    const r = await admin.post('/api/orders', { delivery_type: 'mostrador', payment_method: 'efectivo', items: [{ product_id: omega, qty: 2 }] });
    expect(r.status).toBe(200);
    const o = (await admin.get(`/api/orders/${r.body.id}`)).body;
    expect(o).toMatchObject({ status: 'entregado', paid: true, source: 'local', customer_name: 'Cliente del local', total: 2 * 46900 });
    const h = (await admin.get('/api/home')).body;
    expect(h.today.counter).toBe(2 * 46900);
    expect(h.expiring_lots).toBeGreaterThan(0); // té vence en 20 días
  });

  it('entrada de mercancía con lote; anularla saca exactamente ese lote', async () => {
    const sup = (await admin.post('/api/suppliers', { name: 'Distribuidora Natural' })).body;
    const r = await admin.post('/api/purchases', { supplier_id: sup.id, campaign: 'FV-889', lines: [{ product_id: omega, qty: 6, unit_cost: 32000, lot: 'L2405', expires_on: ago(600) }] });
    expect(r.status).toBe(200);
    expect(r.body.price_reviews).toEqual([omega]);
    let p = (await admin.get(`/api/products/${omega}`)).body;
    expect(p.lots.find((l: any) => l.lot === 'L2405').qty).toBe(6);
    expect((await admin.post(`/api/purchases/${r.body.id}/void`)).status).toBe(200);
    p = (await admin.get(`/api/products/${omega}`)).body;
    expect(p.lots.find((l: any) => l.lot === 'L2405')).toBeUndefined();
  });

  it('dar de baja un lote vencido', async () => {
    const p = (await admin.get(`/api/products/${te}`)).body;
    await admin.post(`/api/products/${te}/count`, { lots: [{ lot: 'VIEJO', expires_on: ago(-5), qty: 2 }] });
    const exp = (await admin.get('/api/expiring')).body;
    const viejo = exp.find((e: any) => e.lot === 'VIEJO');
    expect(viejo.days_left).toBeLessThan(0);
    expect((await admin.post(`/api/products/${te}/lots/${viejo.lot_id}/discard`, { reason: 'Vencido' })).status).toBe(200);
    expect((await admin.get(`/api/products/${te}`)).body.stock).toBe(p.stock);
  });

  it('borrar un producto por completar subido por error, pero no uno con movimientos', async () => {
    const d = await admin.post('/api/products/from-photo', { file_name: 'IMG_2031.jpg', data_url: PNG });
    expect(d.body.name).toBe('Producto nuevo');
    expect((await admin.del(`/api/products/${d.body.id}`)).status).toBe(200);
    expect((await admin.del(`/api/products/${omega}`)).status).toBe(409);
  });

  it('el vendedor ve pedidos y vende, sin costos', async () => {
    await admin.post('/api/users', { username: 'claudia', name: 'Claudia Amaya', password: 'clave-segura-2', role: 'ventas' });
    const v = client(ctx.app);
    expect(await v.login('claudia', 'clave-segura-2')).toBe(200);
    expect((await v.get('/api/summary?from=2026-01-01&to=2030-12-31')).status).toBe(403);
    expect((await v.get('/api/products')).body[0].ref_cost).toBeUndefined();
    expect((await v.post('/api/orders', { delivery_type: 'mostrador', payment_method: 'transferencia', items: [{ product_id: te, qty: 1 }] })).status).toBe(200);
  });

  it('QR de pagos: sale en la tienda y en el pedido por transferencia; se cambia desde el panel', async () => {
    const pub = client(ctx.app);
    const qr = (await pub.get('/api/store/config')).body.transfer_qr;
    expect(qr).toMatch(/^\/img\/qr-1\.jpg$/);
    const img = await ctx.app.inject({ method: 'GET', url: qr });
    expect(img.statusCode).toBe(200);
    expect(img.headers['content-type']).toBe('image/jpeg');
    const r = await admin.put('/api/settings/transfer-qr', { data_url: PNG });
    expect(r.body.transfer_qr).toBe('/img/qr-2.jpg');
    expect((await admin.get('/api/settings')).body.transfer_qr).toBe('/img/qr-2.jpg');
  });

  it('quitar ejemplos: borra los que no se movieron y oculta los que ya se vendieron', async () => {
    const a = (await admin.post('/api/products', { name: 'Ejemplo sin ventas', price: 1000, stock: 2, lot: 'EJ1' })).body.id;
    await ctx.app.db.query('UPDATE products SET is_demo=true WHERE id = ANY($1)', [[a, te]]);
    const r = await admin.post('/api/products/remove-demo');
    expect(r.body).toEqual({ deleted: 0, hidden: 2 });
    const b = (await admin.post('/api/products/from-photo', { file_name: 'IMG_9.jpg', data_url: PNG })).body.id;
    await ctx.app.db.query('UPDATE products SET is_demo=true WHERE id=$1', [b]);
    expect((await admin.post('/api/products/remove-demo')).body).toEqual({ deleted: 1, hidden: 0 });
    expect((await admin.get(`/api/products/${te}`)).body.active).toBe(false);
  });

  it('catálogo para Meta: solo productos publicados con precio y foto', async () => {
    const r = await ctx.app.inject({ method: 'GET', url: '/feed/meta.csv', headers: { host: 'girasol.test', 'x-forwarded-proto': 'https' } });
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toContain('text/csv');
    const lines = r.body.trim().split('\n');
    expect(lines[0]).toBe('id,title,description,availability,condition,price,sale_price,link,image_link,brand,product_type');
    const { rows } = await ctx.app.db.query('SELECT count(*)::int AS c FROM products WHERE active AND NOT draft AND price > 0 AND photo IS NOT NULL');
    expect(lines.length - 1).toBe(rows[0].c);
    for (const l of lines.slice(1)) { expect(l).toContain(' COP'); expect(l).toContain('https://girasol.test/producto/'); }
  });
});
