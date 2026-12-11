import pg from 'pg';
import { readdir, readFile } from 'node:fs/promises';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// numeric -> string por defecto; lo dejamos así y convertimos de forma explícita.
// int8 (count, bigserial) -> number
pg.types.setTypeParser(20, (v) => Number(v));
// date -> "AAAA-MM-DD" tal cual (sin convertir a medianoche UTC, que en Colombia mostraría el día anterior)
pg.types.setTypeParser(1082, (v) => v);

export type Db = pg.Pool;
export type Tx = pg.PoolClient;

export function createPool(connectionString: string): Db {
  const pool = new pg.Pool({
    connectionString,
    max: Number(process.env.DB_POOL_MAX ?? 10),
    // Si la base no responde, fallar con un error claro en vez de quedarse esperando para siempre.
    connectionTimeoutMillis: Number(process.env.DB_CONNECT_TIMEOUT_MS ?? 15000),
    ssl: /sslmode=require/.test(connectionString) ? { rejectUnauthorized: false } : undefined,
  });
  // Todas las fechas "de hoy" y "de esta semana" se calculan en hora de Colombia.
  // Se fija con SET al abrir cada conexión (funciona también en bases administradas como Neon).
  const tz = process.env.APP_TIMEZONE || 'America/Bogota';
  pool.on('connect', (client) => { client.query(`SET TIME ZONE '${tz.replace(/'/g, '')}'`).catch(() => {}); });
  return pool;
}

export async function withTx<T>(db: Db, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'migrations');

export async function migrate(db: Db): Promise<string[]> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  const files = (await readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();
  const { rows } = await db.query<{ name: string }>('SELECT name FROM schema_migrations');
  const done = new Set(rows.map((r) => r.name));
  const applied: string[] = [];
  for (const file of files) {
    if (done.has(file)) continue;
    const sql = await readFile(join(migrationsDir, file), 'utf8');
    console.log(`Aplicando migración ${file}…`);
    await withTx(db, async (tx) => {
      // No esperar indefinidamente por bloqueos de otra instancia que siga encendida.
      await tx.query("SET LOCAL lock_timeout = '30s'");
      await tx.query(sql);
      await tx.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    });
    applied.push(file);
  }
  return applied;
}
