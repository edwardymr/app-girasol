-- Girasol, tienda naturista (Bogotá): tienda en línea + local + inventario con lotes y vencimientos.
-- Dinero en pesos colombianos numeric(14,2). Cantidades en unidades (enteros).

CREATE TABLE settings (
  key   text PRIMARY KEY,
  value jsonb NOT NULL
);

-- Tarifas de domicilio por localidad (se ajustan en Administración → Tienda y envíos).
INSERT INTO settings (key, value) VALUES
  ('default_markup_pct', '40'),
  ('price_rounding', '100'),
  ('store_open', 'true'),
  ('store_whatsapp', '"3213153479"'),
  ('store_local_city', '"Bogotá"'),
  ('store_address', '"Cra. 78F # 42-08 Sur, Kennedy, Bogotá"'),
  ('store_hours', '"Lunes a jueves 12:00 m. a 8:30 p. m. · Viernes 12:00 m. a 5:30 p. m. · Sábado 6:00 p. m. a 9:00 p. m. · Domingos y festivos 12:00 m. a 8:00 p. m."'),
  ('bogota_rates', '{"Kennedy":6000,"Bosa":8000,"Puente Aranda":8000,"Fontibón":8000,"Tunjuelito":8000,"Teusaquillo":10000,"Antonio Nariño":10000,"Los Mártires":10000,"Engativá":10000,"Rafael Uribe Uribe":10000,"Ciudad Bolívar":10000,"Chapinero":11000,"Santa Fe":11000,"La Candelaria":11000,"Barrios Unidos":11000,"San Cristóbal":12000,"Suba":13000,"Usaquén":13000,"Usme":13000,"Soacha":14000,"Mosquera":14000,"Funza":14000,"Cota":18000,"Chía":18000}'),
  ('free_local_from', '150000'),
  ('pickup_enabled', 'true'),
  ('national_main_rate', '15000'),
  ('national_other_rate', '22000'),
  ('free_national_from', '250000'),
  ('national_cod', 'false'),
  ('bank_info', '"Escanea el código QR desde la app de tu banco o billetera digital y envíanos el comprobante por WhatsApp."'),
  ('announcement', '"Domicilios en Bogotá · Envíos a toda Colombia · Paga contraentrega"'),
  ('hero_title', '"Bienestar natural, todos los días"'),
  ('hero_text', '"Suplementos, plantas medicinales, alimentos saludables y cuidado personal seleccionados con cariño. Te asesoramos por WhatsApp."'),
  ('about_text', '"En Girasol creemos que el bienestar empieza con lo natural. Como el girasol que sigue al sol, buscamos lo mejor de la naturaleza para acompañarte cada día: suplementos, plantas medicinales, alimentos saludables y cuidado personal de marcas confiables, con registro sanitario y asesoría cercana.\n\nVisítanos en nuestro local en Bogotá o haz tu pedido en línea: te lo llevamos a domicilio o lo enviamos a cualquier ciudad de Colombia."'),
  ('instagram', '""'),
  ('facebook', '""'),
  ('tiktok', '""'),
  ('low_stock', '3'),
  ('expiry_alert_days', '60');

CREATE TABLE roles (
  code        text PRIMARY KEY,
  name        text NOT NULL,
  permissions text[] NOT NULL
);

INSERT INTO roles (code, name, permissions) VALUES
  ('admin', 'Administrador', ARRAY['*']),
  ('ventas', 'Vendedor', ARRAY['orders.view', 'orders.create', 'orders.update']);

CREATE TABLE users (
  id            serial PRIMARY KEY,
  username      text NOT NULL UNIQUE,
  name          text NOT NULL,
  password_hash text NOT NULL,
  role          text NOT NULL REFERENCES roles(code),
  active        boolean NOT NULL DEFAULT true,
  is_partner    boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    int NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app_secrets (
  key   text PRIMARY KEY,
  value text NOT NULL
);

CREATE TABLE categories (
  id         serial PRIMARY KEY,
  name       text NOT NULL,
  name_key   text NOT NULL UNIQUE,
  slug       text NOT NULL UNIQUE,
  icon       text NOT NULL DEFAULT 'hoja',
  sort       int NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true
);

INSERT INTO categories (name, name_key, slug, icon, sort) VALUES
  ('Vitaminas y minerales', 'vitaminas y minerales', 'vitaminas-y-minerales', 'capsula', 1),
  ('Suplementos', 'suplementos', 'suplementos', 'frasco', 2),
  ('Plantas medicinales y tés', 'plantas medicinales y tes', 'plantas-medicinales-y-tes', 'te', 3),
  ('Alimentos saludables', 'alimentos saludables', 'alimentos-saludables', 'grano', 4),
  ('Superalimentos', 'superalimentos', 'superalimentos', 'semilla', 5),
  ('Cuidado personal', 'cuidado personal', 'cuidado-personal', 'gota', 6),
  ('Aceites esenciales', 'aceites esenciales', 'aceites-esenciales', 'aceite', 7),
  ('Control de peso', 'control de peso', 'control-de-peso', 'balanza', 8),
  ('Deportes y proteína', 'deportes y proteina', 'deportes-y-proteina', 'rayo', 9);

CREATE TABLE products (
  id                 serial PRIMARY KEY,
  slug               text NOT NULL UNIQUE,
  name               text NOT NULL,
  name_key           text NOT NULL UNIQUE,
  brand              text NOT NULL DEFAULT '',
  category_id        int REFERENCES categories(id),
  presentation       text NOT NULL DEFAULT '',   -- "60 cápsulas", "500 g", "30 ml"
  barcode            text,
  description        text NOT NULL DEFAULT '',
  benefits           text NOT NULL DEFAULT '',   -- una por línea
  usage              text NOT NULL DEFAULT '',   -- modo de uso
  ingredients        text NOT NULL DEFAULT '',
  warnings           text NOT NULL DEFAULT '',
  invima             text NOT NULL DEFAULT '',   -- registro sanitario
  needs              text[] NOT NULL DEFAULT '{}',  -- energía, defensas, digestión…
  badges             text[] NOT NULL DEFAULT '{}',  -- vegano, sin azúcar…
  price              numeric(14,2) NOT NULL DEFAULT 0 CHECK (price >= 0),
  compare_price      numeric(14,2),
  markup_pct         numeric(7,2),
  ref_cost           numeric(14,2),
  avg_cost           numeric(14,2),
  needs_price_review boolean NOT NULL DEFAULT false,
  stock              int NOT NULL DEFAULT 0 CHECK (stock >= 0),
  featured           boolean NOT NULL DEFAULT false,
  active             boolean NOT NULL DEFAULT true,
  draft              boolean NOT NULL DEFAULT false, -- subido con foto, falta completarlo
  photo              bytea,
  photo_mime         text,
  photo_version      int NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON products (category_id);
CREATE UNIQUE INDEX ON products (barcode) WHERE barcode IS NOT NULL;

-- Lotes: la existencia del producto es la suma de sus lotes. "Sin lote" = lot '' y sin vencimiento.
CREATE TABLE product_lots (
  id         serial PRIMARY KEY,
  product_id int NOT NULL REFERENCES products(id),
  lot        text NOT NULL DEFAULT '',
  expires_on date,
  qty        int NOT NULL DEFAULT 0 CHECK (qty >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX product_lots_key ON product_lots (product_id, lot, COALESCE(expires_on, '9999-12-31'::date));

CREATE TABLE stock_movements (
  id         bigserial PRIMARY KEY,
  product_id int NOT NULL REFERENCES products(id),
  lot_id     int REFERENCES product_lots(id),
  qty        int NOT NULL,
  kind       text NOT NULL CHECK (kind IN ('inicial', 'compra', 'venta', 'anulacion_compra', 'devolucion_venta', 'ajuste', 'baja')),
  ref_type   text,
  ref_id     int,
  unit_cost  numeric(14,2),
  note       text,
  stock_after int NOT NULL,
  created_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON stock_movements (product_id, created_at);
CREATE INDEX ON stock_movements (ref_type, ref_id);

CREATE FUNCTION stock_movements_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'El historial de inventario no se puede cambiar';
END $$ LANGUAGE plpgsql;
CREATE TRIGGER stock_movements_no_update BEFORE UPDATE OR DELETE ON stock_movements
  FOR EACH ROW EXECUTE FUNCTION stock_movements_immutable();

CREATE TABLE suppliers (
  id         serial PRIMARY KEY,
  name       text NOT NULL,
  name_key   text NOT NULL UNIQUE,
  phone      text,
  notes      text,
  active     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE purchases (
  id           serial PRIMARY KEY,
  purchased_on date NOT NULL DEFAULT current_date,
  supplier_id  int NOT NULL REFERENCES suppliers(id),
  campaign     text,                 -- número de factura
  total        numeric(14,2) NOT NULL,
  notes        text,
  voided       boolean NOT NULL DEFAULT false,
  voided_at    timestamptz,
  created_by   int NOT NULL REFERENCES users(id),
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE purchase_lines (
  id          serial PRIMARY KEY,
  purchase_id int NOT NULL REFERENCES purchases(id),
  product_id  int NOT NULL REFERENCES products(id),
  qty         int NOT NULL CHECK (qty > 0),
  unit_cost   numeric(14,2) NOT NULL CHECK (unit_cost >= 0),
  lot         text NOT NULL DEFAULT '',
  expires_on  date
);

CREATE TABLE price_history (
  id         bigserial PRIMARY KEY,
  product_id int NOT NULL REFERENCES products(id),
  old_price  numeric(14,2),
  new_price  numeric(14,2) NOT NULL,
  reason     text NOT NULL,
  created_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE SEQUENCE order_number_seq START 1001;

CREATE TABLE orders (
  id             serial PRIMARY KEY,
  number         int NOT NULL UNIQUE DEFAULT nextval('order_number_seq'),
  public_token   text NOT NULL UNIQUE,
  source         text NOT NULL CHECK (source IN ('web', 'local', 'whatsapp', 'instagram', 'otro')),
  delivery_type  text NOT NULL CHECK (delivery_type IN ('domicilio', 'recoger', 'nacional', 'mostrador')),
  status         text NOT NULL DEFAULT 'nuevo' CHECK (status IN ('nuevo', 'confirmado', 'enviado', 'entregado', 'cancelado')),
  customer_name  text NOT NULL,
  phone          text NOT NULL,
  email          text,
  document       text,
  address        text NOT NULL DEFAULT '',
  zone           text NOT NULL DEFAULT '',      -- localidad de Bogotá
  city           text NOT NULL DEFAULT '',
  is_local       boolean NOT NULL,
  payment_method text NOT NULL CHECK (payment_method IN ('contraentrega', 'transferencia', 'efectivo')),
  subtotal       numeric(14,2) NOT NULL,
  discount       numeric(14,2) NOT NULL DEFAULT 0,
  shipping       numeric(14,2) NOT NULL DEFAULT 0,
  total          numeric(14,2) NOT NULL,
  cost_total     numeric(14,2),
  paid           boolean NOT NULL DEFAULT false,
  paid_at        timestamptz,
  tracking       text,
  customer_note  text,
  internal_note  text,
  created_by     int REFERENCES users(id),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  confirmed_at   timestamptz,
  shipped_at     timestamptz,
  delivered_at   timestamptz,
  cancelled_at   timestamptz,
  ip             text
);
CREATE INDEX ON orders (status, created_at);
CREATE INDEX ON orders (phone);

CREATE TABLE order_lines (
  id         serial PRIMARY KEY,
  order_id   int NOT NULL REFERENCES orders(id),
  product_id int NOT NULL REFERENCES products(id),
  name       text NOT NULL,
  brand      text NOT NULL DEFAULT '',
  qty        int NOT NULL CHECK (qty > 0),
  unit_price numeric(14,2) NOT NULL,
  unit_cost  numeric(14,2)
);

CREATE TABLE expenses (
  id         serial PRIMARY KEY,
  spent_on   date NOT NULL DEFAULT current_date,
  concept    text NOT NULL,
  category   text NOT NULL DEFAULT 'Otro',
  amount     numeric(14,2) NOT NULL CHECK (amount > 0),
  created_by int REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id         bigserial PRIMARY KEY,
  user_id    int REFERENCES users(id),
  action     text NOT NULL,
  entity     text NOT NULL,
  entity_id  int,
  before     jsonb,
  after      jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
