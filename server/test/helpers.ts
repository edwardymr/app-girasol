import { createPool, migrate, type Db } from '../src/db.js';
import { buildApp } from '../src/app.js';
import type { HumanCheckOptions } from '../src/humancheck.js';
import type { FastifyInstance } from 'fastify';

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgres://app:app@localhost:5432/girasol_test';

export interface Client {
  get: (url: string) => Promise<{ status: number; body: any; headers: any; raw: string }>;
  post: (url: string, body?: unknown) => Promise<{ status: number; body: any }>;
  patch: (url: string, body?: unknown) => Promise<{ status: number; body: any }>;
  put: (url: string, body?: unknown) => Promise<{ status: number; body: any }>;
  del: (url: string) => Promise<{ status: number; body: any }>;
}

export async function setupApp(opts: { storeOrdersPerHour?: number; storeHumanCheck?: HumanCheckOptions; orderNotifiers?: import('../src/notify.js').Notifier[] } = {}): Promise<{ app: FastifyInstance; db: Db }> {
  const db = createPool(TEST_DB);
  await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(db);
  // En las pruebas no se espera el tiempo mínimo de la tienda (salvo que la prueba lo pida)
  const app = await buildApp({ db, serveWeb: false, ...opts, storeHumanCheck: opts.storeHumanCheck ?? { minMs: 0 } });
  return { app, db };
}

export function client(app: FastifyInstance): Client & { login: (u: string, p: string) => Promise<number>; setup: (u: string, p: string) => Promise<number> } {
  let cookie = '';
  const call = async (method: string, url: string, body?: unknown) => {
    const res = await app.inject({
      method: method as any, url,
      headers: { cookie, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      payload: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers['set-cookie'];
    if (sc) {
      const first = Array.isArray(sc) ? sc[0] : sc;
      cookie = first.split(';')[0];
    }
    let parsed: any = res.body;
    try { parsed = JSON.parse(res.body); } catch { /* texto */ }
    return { status: res.statusCode, body: parsed, headers: res.headers, raw: res.body };
  };
  return {
    get: (u) => call('GET', u),
    post: (u, b) => call('POST', u, b ?? {}),
    patch: (u, b) => call('PATCH', u, b ?? {}),
    put: (u, b) => call('PUT', u, b ?? {}),
    del: (u) => call('DELETE', u, {}),
    login: async (username, password) => (await call('POST', '/api/login', { username, password })).status,
    setup: async (username, password) => (await call('POST', '/api/setup', { username, name: 'Admin', password })).status,
  };
}
