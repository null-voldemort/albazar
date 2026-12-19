
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
export const STOREFRONT_BASE_URL = (import.meta.env.VITE_STOREFRONT_URL || 'https://albazarbd.com').trim().replace(/\/+$/, '');

if (import.meta.env.PROD) {
  if (!API_BASE_URL) {
    throw new Error('Control production build requires VITE_API_BASE_URL.');
  }
  let parsedApiOrigin: URL;
  try { parsedApiOrigin = new URL(API_BASE_URL); } catch {
    throw new Error('VITE_API_BASE_URL must be a valid HTTPS origin.');
  }
  if (parsedApiOrigin.protocol !== 'https:' || parsedApiOrigin.origin !== API_BASE_URL || parsedApiOrigin.pathname !== '/') {
    throw new Error('VITE_API_BASE_URL must be an HTTPS origin without a path, query, or fragment.');
  }
  let parsedStorefrontOrigin: URL;
  try { parsedStorefrontOrigin = new URL(STOREFRONT_BASE_URL); } catch {
    throw new Error('VITE_STOREFRONT_URL must be a valid HTTPS origin.');
  }
  if (parsedStorefrontOrigin.protocol !== 'https:' || parsedStorefrontOrigin.origin !== STOREFRONT_BASE_URL || parsedStorefrontOrigin.pathname !== '/') {
    throw new Error('VITE_STOREFRONT_URL must be an HTTPS origin without a path, query, or fragment.');
  }
}

/** Resolve API and backend-hosted asset paths for the separate Control origin. */
export function resolveApiUrl(path: string | null | undefined): string {
  if (!path) return '';
  if (/^(?:https?:)?\/\//i.test(path) || !API_BASE_URL || path === '/logo.png') return path;
  return `${API_BASE_URL}${path.startsWith('/') ? path : `/${path}`}`;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('X-Requested-With', 'XMLHttpRequest');

  if (options.body && !(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  let res: Response;
  try {
    res = await fetch(resolveApiUrl(url), {
      ...options,
      headers,
      credentials: 'include',
      mode: 'cors',
    });
  } catch (err) {
    // Let callers cancel requests (AbortController) without turning it into a user-facing error.
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError('Network error. Please check your connection and try again.', 0);
  }

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      // Empty or malformed JSON body; fall through to the status check below.
    }
    if (!res.ok) {
      const message = (data as {error?: unknown} | null)?.error;
      throw new ApiError(typeof message === 'string' && message ? message : 'Request failed.', res.status);
    }
    return data as T;
  }

  if (!res.ok) {
    throw new ApiError('Request failed.', res.status);
  }
  // 204 No Content and other empty bodies resolve to an empty string, as before.
  return (await res.text()) as unknown as T;
}
