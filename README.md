# Girasol · Tienda naturista

Tienda en línea e inventario de Girasol (Bogotá), en una sola app.

- **Tienda** (`/`): inicio, categorías, ofertas, buscador, ficha del producto (beneficios, modo de uso, ingredientes,
  advertencias, INVIMA), carrito y finalizar compra. Entrega: domicilio en Bogotá con costo por localidad (gratis desde
  $150.000), recoger en el local (gratis) o envío nacional (ciudades principales / resto, gratis desde $250.000).
  Pago: contraentrega o transferencia (nacional solo transferencia, configurable).
- **Panel** (`/admin`): subir fotos de productos (cada foto crea un borrador con el nombre del archivo), completar precio y
  publicar, pegar lista «nombre – precio», crear/editar productos, lotes y vencimientos (se vende primero lo que vence antes),
  vencimientos y dar de baja, vender en el local (lector de código de barras, vueltas, recibo por WhatsApp), pedidos,
  entradas de mercancía con lote, resumen, gastos, clientes, categorías, usuarios y configuración de la tienda.

Mismo esquema que app-farmacia y misaromas: React + Vite, Node + Fastify, PostgreSQL (Neon), Render Free.

## Publicar en Render (gratis)

1. Neon: crear proyecto `girasol` y copiar la cadena de conexión **directa** (con `sslmode=require`).
2. Render → New → Web Service → este repositorio. Plan **Free**.
   - Build: `npm ci --include=dev && npm run build`
   - Start: `npm start`
   - Health check: `/api/health`
   - Variables: `DATABASE_URL`, `NODE_ENV=production`, `DB_POOL_MAX=5`, `APP_TIMEZONE=America/Bogota`
   - Opcionales: avisos de pedido por Telegram (`TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`), WhatsApp (CallMeBot) o correo (Resend);
     casilla «Soy humano» (`TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`).
3. Abrir `https://<servicio>.onrender.com/admin` y crear el primer administrador (solo la primera vez).
   Luego en Más → Usuarios crear a Yonathan Martinez y Claudia Amaya como Administrador.
4. En Más → Tienda en línea revisar WhatsApp, dirección, horario, datos de transferencia y tarifas por localidad.

La base de datos se crea sola al arrancar (carpeta `server/migrations`) con las 9 categorías, la dirección, el horario, el QR de pagos
y los 7 primeros productos con foto (sin precio: salen con «Consulta el precio» hasta ponérselo en el panel).

## Pruebas

`TEST_DATABASE_URL=postgres://... npm test`
