export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public details?: any) {
    super(message);
  }
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${url}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Sin conexión con el servidor. Revisa tu internet e intenta de nuevo.', 'network');
  }
  const text = await res.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    if (res.status === 401 && url !== '/login' && url !== '/me') window.dispatchEvent(new Event('session-expired'));
    throw new ApiError(res.status, data?.error ?? `Error ${res.status}`, data?.code, data?.details);
  }
  return data as T;
}

export const api = {
  get: <T = any>(url: string) => request<T>('GET', url),
  post: <T = any>(url: string, body: unknown = {}) => request<T>('POST', url, body),
  patch: <T = any>(url: string, body: unknown) => request<T>('PATCH', url, body),
  put: <T = any>(url: string, body: unknown) => request<T>('PUT', url, body),
  // Se envía {} como JSON para pasar la protección CSRF (las escrituras deben ser JSON)
  del: <T = any>(url: string) => request<T>('DELETE', url, {}),
};

export interface User {
  id: number; username: string; name: string; role: string; role_name: string; permissions: string[];
}

export function can(user: User | null | undefined, perm: string) {
  return !!user && (user.permissions.includes('*') || user.permissions.includes(perm));
}
