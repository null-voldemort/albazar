import {toCustomerMessage} from './customerMessage';

// Seller workspace keeps its detailed messages; everything else is customer-facing.
const isCustomerFacing = (url: string) => !/^\/api\/seller/.test(url);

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
    res = await fetch(url, {
      ...options,
      headers,
      credentials: 'include',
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
      const raw = typeof message === 'string' && message ? message : 'Request failed.';
      throw new ApiError(isCustomerFacing(url) ? toCustomerMessage(raw, res.status) : raw, res.status);
    }
    return data as T;
  }

  if (!res.ok) {
    throw new ApiError('Request failed.', res.status);
  }
  // 204 No Content and other empty bodies resolve to an empty string, as before.
  return (await res.text()) as unknown as T;
}
