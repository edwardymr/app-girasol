import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  hashPassword, verifyPassword, createSession, destroySession, SESSION_COOKIE, requirePerm,
  checkLoginRate, registerLoginFailure, clearLoginFailures,
} from '../auth.js';
import { AppError, audit, badRequest, conflict, notFound } from '../util.js';

const password = z.string().min(8, 'La contraseña debe tener al menos 8 caracteres').max(200);
const username = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9._-]{3,40}$/, 'Usa de 3 a 40 letras, números, punto, guion o guion bajo, sin espacios');

export default async function authRoutes(app: FastifyInstance) {
  const db = app.db;

  const setCookie = (reply: any, token: string, expires: Date) =>
    reply.setCookie(SESSION_COOKIE, token, {
      httpOnly: true, sameSite: 'lax', secure: app.secureCookies, path: '/', expires,
    });

  /** Estado inicial: ¿hay que crear el primer administrador? */
  app.get('/setup', async () => {
    const { rows } = await db.query('SELECT count(*) AS c FROM users');
    return { needs_setup: rows[0].c === 0 };
  });

  /** Crea el primer administrador. Solo funciona si no existe ningún usuario. */
  app.post('/setup', async (req, reply) => {
    const body = z.object({ username, name: z.string().trim().min(1).max(80), password }).parse(req.body);
    const hash = await hashPassword(body.password);
    const client = await db.connect();
    try {
      await client.query('BEGIN');
      await client.query('LOCK TABLE users IN EXCLUSIVE MODE');
      const { rows: c } = await client.query('SELECT count(*) AS c FROM users');
      if (c[0].c > 0) throw conflict('La aplicación ya fue configurada', 'already_setup');
      const { rows } = await client.query(
        "INSERT INTO users (username, name, password_hash, role, is_partner) VALUES ($1,$2,$3,'admin',true) RETURNING id",
        [body.username, body.name, hash],
      );
      await audit(client, rows[0].id, 'crear_admin_inicial', 'user', rows[0].id, null, { username: body.username });
      await client.query('COMMIT');
      const s = await createSession(db, rows[0].id);
      setCookie(reply, s.token, s.expires);
      return { ok: true };
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  });

  app.post('/login', async (req, reply) => {
    const body = z.object({ username: z.string().trim().toLowerCase(), password: z.string() }).parse(req.body);
    const key = `${body.username}|${req.ip}`;
    checkLoginRate(key);
    const { rows } = await db.query('SELECT id, password_hash, active FROM users WHERE username=$1', [body.username]);
    const u = rows[0];
    const ok = u && u.active && (await verifyPassword(u.password_hash, body.password));
    if (!ok) {
      registerLoginFailure(key);
      throw new AppError(401, 'Usuario o contraseña incorrectos', 'bad_credentials');
    }
    clearLoginFailures(key);
    const s = await createSession(db, u.id);
    setCookie(reply, s.token, s.expires);
    return { ok: true };
  });

  app.post('/logout', async (req, reply) => {
    await destroySession(db, req.cookies[SESSION_COOKIE]);
    reply.clearCookie(SESSION_COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/me', { preHandler: requirePerm() }, async (req) => ({ user: req.user }));

  app.post('/me/password', { preHandler: requirePerm() }, async (req) => {
    const body = z.object({ current: z.string(), password }).parse(req.body);
    const { rows } = await db.query('SELECT password_hash FROM users WHERE id=$1', [req.user!.id]);
    if (!(await verifyPassword(rows[0].password_hash, body.current))) throw badRequest('La contraseña actual no es correcta');
    await db.query('UPDATE users SET password_hash=$2 WHERE id=$1', [req.user!.id, await hashPassword(body.password)]);
    await audit(db, req.user!.id, 'cambiar_contrasena', 'user', req.user!.id, null, null);
    return { ok: true };
  });

  // ---- Usuarios (solo administrador) ----
  app.get('/roles', { preHandler: requirePerm('users.manage') }, async () => {
    const { rows } = await db.query('SELECT code, name, permissions FROM roles ORDER BY code');
    return rows;
  });

  app.get('/users', { preHandler: requirePerm('users.manage') }, async () => {
    const { rows } = await db.query(
      `SELECT u.id, u.username, u.name, u.role, r.name AS role_name, u.active, u.is_partner, u.created_at
         FROM users u JOIN roles r ON r.code=u.role ORDER BY u.active DESC, u.name`,
    );
    return rows;
  });

  app.post('/users', { preHandler: requirePerm('users.manage') }, async (req) => {
    const body = z.object({ username, name: z.string().trim().min(1).max(80), password, role: z.string(), is_partner: z.boolean().default(false) }).parse(req.body);
    const { rows: r } = await db.query('SELECT 1 FROM roles WHERE code=$1', [body.role]);
    if (!r.length) throw badRequest('Rol no válido');
    const { rows: ex } = await db.query('SELECT 1 FROM users WHERE username=$1', [body.username]);
    if (ex.length) throw conflict('Ese nombre de usuario ya existe', 'duplicate');
    const { rows } = await db.query(
      'INSERT INTO users (username, name, password_hash, role, is_partner) VALUES ($1,$2,$3,$4,$5) RETURNING id',
      [body.username, body.name, await hashPassword(body.password), body.role, body.is_partner],
    );
    await audit(db, req.user!.id, 'crear_usuario', 'user', rows[0].id, null, { username: body.username, role: body.role });
    return { id: rows[0].id };
  });

  app.patch('/users/:id', { preHandler: requirePerm('users.manage') }, async (req) => {
    const id = Number((req.params as any).id);
    const body = z
      .object({ name: z.string().trim().min(1).max(80).optional(), role: z.string().optional(), active: z.boolean().optional(), password: password.optional(), is_partner: z.boolean().optional() })
      .parse(req.body);
    const { rows: cur } = await db.query('SELECT id, name, role, active FROM users WHERE id=$1', [id]);
    if (!cur.length) throw notFound('Usuario no encontrado');
    if (id === req.user!.id && (body.active === false || (body.role && body.role !== 'admin'))) {
      throw badRequest('No puedes desactivar ni quitarte el rol de administrador a ti mismo');
    }
    if (body.role) {
      const { rows: r } = await db.query('SELECT 1 FROM roles WHERE code=$1', [body.role]);
      if (!r.length) throw badRequest('Rol no válido');
    }
    await db.query(
      `UPDATE users SET name=COALESCE($2,name), role=COALESCE($3,role), active=COALESCE($4,active),
         password_hash=COALESCE($5,password_hash), is_partner=COALESCE($6,is_partner) WHERE id=$1`,
      [id, body.name ?? null, body.role ?? null, body.active ?? null, body.password ? await hashPassword(body.password) : null, body.is_partner ?? null],
    );
    if (body.active === false) await db.query('DELETE FROM sessions WHERE user_id=$1', [id]);
    await audit(db, req.user!.id, 'editar_usuario', 'user', id, cur[0], { ...body, password: body.password ? '***' : undefined });
    return { ok: true };
  });
}
