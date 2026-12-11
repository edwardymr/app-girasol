import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ZodError } from 'zod';
import type { Db } from './db.js';
import { AppError } from './util.js';
import { loadUserFromToken, SESSION_COOKIE } from './auth.js';
import authRoutes from './routes/auth.js';
import catalogRoutes from './routes/catalog.js';
import orderRoutes from './routes/orders.js';
import reportRoutes from './routes/reports.js';
import storeRoutes, { imageRoutes } from './routes/store.js';
import type { HumanCheckOptions } from './humancheck.js';
import type { Notifier } from './notify.js';

declare module 'fastify' {
  interface FastifyInstance {
    db: Db;
  }
}

export interface AppOptions {
  db: Db;
  secureCookies?: boolean;
  serveWeb?: boolean;
  logger?: boolean;
  /** Pedidos por hora que acepta la tienda desde una misma IP (10 por defecto). */
  storeOrdersPerHour?: number;
  /** Verificación de que quien pide en la tienda es una persona. */
  storeHumanCheck?: HumanCheckOptions;
  /** Avisos de pedido nuevo (correo, WhatsApp). */
  orderNotifiers?: Notifier[];
}

export async function buildApp(opts: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false, trustProxy: true, bodyLimit: 1_000_000 });
  app.decorate('db', opts.db);
  app.decorate('secureCookies', opts.secureCookies ?? false);
  await app.register(cookie);

  app.addHook('onRequest', async (req) => {
    if (req.url.startsWith('/api/')) {
      req.user = await loadUserFromToken(opts.db, req.cookies[SESSION_COOKIE]);
    }
  });

  // Protección CSRF básica: las escrituras deben venir como JSON (no se pueden enviar desde un formulario ajeno).
  app.addHook('preHandler', async (req) => {
    if (req.url.startsWith('/api/') && !['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      const ct = req.headers['content-type'] ?? '';
      if (!ct.startsWith('application/json')) {
        throw new AppError(415, 'Las solicitudes deben enviarse como JSON', 'unsupported_media_type');
      }
    }
  });

  app.setErrorHandler((err, req, reply) => {
    if (err instanceof AppError) {
      return reply.status(err.status).send({ error: err.message, code: err.code, details: err.details });
    }
    if (err instanceof ZodError) {
      const first = err.issues[0];
      const path = first?.path.join('.') ?? '';
      return reply.status(400).send({
        error: first ? `Dato inválido${path ? ` en "${path}"` : ''}: ${first.message}` : 'Datos inválidos',
        code: 'validation',
        details: err.issues,
      });
    }
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ error: e.message, code: e.code ?? 'bad_request' });
    }
    if (e.code === '23505') {
      return reply.status(409).send({ error: 'Ya existe un registro con esos datos', code: 'duplicate' });
    }
    req.log.error(err);
    return reply.status(500).send({ error: 'Error interno. Intenta de nuevo.', code: 'internal' });
  });

  await app.register(authRoutes, { prefix: '/api' });
  await app.register(catalogRoutes, { prefix: '/api' });
  await app.register(orderRoutes, { prefix: '/api' });
  await app.register(reportRoutes, { prefix: '/api' });
  await app.register(imageRoutes);
  await app.register(storeRoutes, { prefix: '/api', ordersPerHour: opts.storeOrdersPerHour, human: opts.storeHumanCheck, notifiers: opts.orderNotifiers });

  app.get('/api/health', async () => {
    await opts.db.query('SELECT 1');
    return { ok: true };
  });

  const webDist = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'web', 'dist');
  if (opts.serveWeb !== false && existsSync(webDist)) {
    await app.register(fastifyStatic, { root: webDist, wildcard: false });
    // SPA: cualquier ruta que no sea /api devuelve index.html
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: 'No encontrado', code: 'not_found' });
      return reply.sendFile('index.html');
    });
  }

  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    secureCookies: boolean;
  }
}
