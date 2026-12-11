import argon2 from 'argon2';
import { randomBytes, createHash } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Db } from './db.js';
import { AppError, forbidden } from './util.js';

export const SESSION_COOKIE = 'sid';
const SESSION_DAYS = 14;

export interface CurrentUser {
  id: number;
  username: string;
  name: string;
  role: string;
  role_name: string;
  permissions: string[];
}

declare module 'fastify' {
  interface FastifyRequest {
    user?: CurrentUser;
  }
}

export const hashPassword = (pw: string) => argon2.hash(pw, { type: argon2.argon2id });
export const verifyPassword = (hash: string, pw: string) => argon2.verify(hash, pw).catch(() => false);

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

export async function createSession(db: Db, userId: number): Promise<{ token: string; expires: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400_000);
  await db.query('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1,$2,$3)', [sha256(token), userId, expires]);
  await db.query('DELETE FROM sessions WHERE expires_at < now()');
  return { token, expires };
}

export async function destroySession(db: Db, token: string | undefined) {
  if (token) await db.query('DELETE FROM sessions WHERE token_hash = $1', [sha256(token)]);
}

export async function loadUserFromToken(db: Db, token: string | undefined): Promise<CurrentUser | undefined> {
  if (!token) return undefined;
  const { rows } = await db.query(
    `SELECT u.id, u.username, u.name, u.role, r.name AS role_name, r.permissions
       FROM sessions s JOIN users u ON u.id = s.user_id JOIN roles r ON r.code = u.role
      WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`,
    [sha256(token)],
  );
  return rows[0];
}

export function can(user: CurrentUser | undefined, perm: string): boolean {
  if (!user) return false;
  return user.permissions.includes('*') || user.permissions.includes(perm);
}

export function isAdmin(user: CurrentUser | undefined) {
  return !!user && user.permissions.includes('*');
}

/** preHandler: exige sesión y (opcionalmente) alguno de los permisos indicados. */
export function requirePerm(...perms: string[]) {
  return async (req: FastifyRequest, _reply: FastifyReply) => {
    if (!req.user) throw new AppError(401, 'Inicia sesión para continuar', 'unauthenticated');
    if (perms.length && !perms.some((p) => can(req.user, p))) throw forbidden();
  };
}

/** Limitador simple de intentos de login en memoria (por usuario+IP). */
const attempts = new Map<string, { count: number; until: number }>();
export function checkLoginRate(key: string) {
  const a = attempts.get(key);
  if (a && a.count >= 5 && a.until > Date.now()) {
    throw new AppError(429, 'Demasiados intentos. Espera unos minutos.', 'rate_limited');
  }
}
export function registerLoginFailure(key: string) {
  const a = attempts.get(key);
  const now = Date.now();
  if (!a || a.until < now) attempts.set(key, { count: 1, until: now + 10 * 60_000 });
  else a.count += 1;
}
export function clearLoginFailures(key: string) {
  attempts.delete(key);
}
