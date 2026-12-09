import { auth } from './firebase';

function readCsrfCookie(): string {
  if (typeof document === 'undefined') return '';
  for (const part of document.cookie.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    if (part.slice(0, eq).trim() === 'koharu_csrf') {
      return decodeURIComponent(part.slice(eq + 1).trim());
    }
  }
  return '';
}

let cachedCsrfToken = '';

export async function ensureCsrfToken(): Promise<string> {
  const fromCookie = readCsrfCookie();
  if (fromCookie) {
    cachedCsrfToken = fromCookie;
    return fromCookie;
  }
  if (cachedCsrfToken) return cachedCsrfToken;

  try {
    const resp = await fetch('/api/csrf', { credentials: 'include' });
    if (resp.ok) {
      const data = (await resp.json()) as { csrfToken?: string };
      if (data.csrfToken) {
        cachedCsrfToken = data.csrfToken;
        return data.csrfToken;
      }
    }
  } catch {
    // Backend unavailable in static-only mode
  }
  return '';
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    extraHeaders?: Record<string, string>;
  } = {}
): Promise<{ ok: true; data: T } | { ok: false; unavailable: boolean; status: number; error: string; code?: string }> {
  const method = (options.method || 'GET').toUpperCase();
  const headers: Record<string, string> = {
    ...(options.extraHeaders || {}),
  };

  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const currentUser = auth.currentUser;
  if (currentUser) {
    try {
      const idToken = await currentUser.getIdToken();
      headers.Authorization = `Bearer ${idToken}`;
    } catch {
      // Ignore token refresh errors; server will enforce 401 if required
    }
  }

  if (method !== 'GET' && method !== 'HEAD') {
    const csrf = await ensureCsrfToken();
    if (csrf) {
      headers['X-CSRF-Token'] = csrf;
    }
  }

  try {
    const resp = await fetch(path, {
      method,
      headers,
      credentials: 'include',
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });

    if (resp.status === 404 && !resp.headers.get('content-type')?.includes('application/json')) {
      return { ok: false, unavailable: true, status: 404, error: 'Backend API unavailable' };
    }

    const payload = (await resp.json().catch(() => ({}))) as { error?: string; code?: string };
    if (!resp.ok) {
      return {
        ok: false,
        unavailable: false,
        status: resp.status,
        error: payload.error || `Request failed (${resp.status})`,
        code: payload.code,
      };
    }

    return { ok: true, data: payload as T };
  } catch {
    return { ok: false, unavailable: true, status: 0, error: 'Backend API unreachable' };
  }
}

let lastExchangedUid: string | null = null;

export async function exchangeFirebaseSession(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  if (lastExchangedUid === user.uid) return;
  try {
    const idToken = await user.getIdToken();
    const res = await apiRequest('/api/auth/session', {
      method: 'POST',
      body: { idToken },
    });
    if (res.ok) {
      lastExchangedUid = user.uid;
    }
  } catch {
    // Graceful no-op when running in static Vite preview without Express server
  }
}

export function resetExchangedSessionState(): void {
  lastExchangedUid = null;
}
