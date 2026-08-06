const TOKEN_KEY = 'syscheck.token';
const SERVER_KEY = 'syscheck.server';

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(t: string | null) {
  if (t) localStorage.setItem(TOKEN_KEY, t);
  else localStorage.removeItem(TOKEN_KEY);
}

// เปิดผ่านเครื่องแม่ข่ายเอง -> ใช้ origin เดิม (ไม่ต้องตั้งค่า IP)
// ตอนพัฒนา (vite dev) -> ปล่อยว่างให้ proxy จัดการ
export function getServerUrl(): string {
  const manual = localStorage.getItem(SERVER_KEY);
  if (manual) return manual.replace(/\/$/, '');
  return '';
}
export function setServerUrl(url: string | null) {
  if (url) localStorage.setItem(SERVER_KEY, url);
  else localStorage.removeItem(SERVER_KEY);
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers: Record<string, string> = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((options.headers as Record<string, string>) || {}),
  };
  if (options.body != null) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${getServerUrl()}${path}`, { ...options, headers });
  if (!res.ok) {
    let msg = `เกิดข้อผิดพลาด (${res.status})`;
    try {
      const data = await res.json();
      if (data.error) msg = data.error;
    } catch {
      /* ไม่มีรายละเอียดเพิ่ม */
    }
    if (res.status === 401) {
      setToken(null);
      if (!location.hash.startsWith('#/login')) location.hash = '#/login';
    }
    throw new Error(msg);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body ? JSON.stringify(body) : undefined }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body: body ? JSON.stringify(body) : undefined }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
};
