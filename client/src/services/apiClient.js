const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api';
const TAB_SESSION_KEY = 'spotit.tab-session-id';
const TAB_READY_KEY = 'spotit.tab-session-ready';
let fallbackTabId;

/** A non-secret selector lets the server choose this tab's HttpOnly cookie. */
function getTabSessionId() {
  if (typeof window === 'undefined') return null;

  try {
    let id = window.sessionStorage.getItem(TAB_SESSION_KEY);
    if (!/^[a-f0-9]{32}$/.test(id ?? '')) {
      const bytes = new Uint8Array(16);
      if (window.crypto?.getRandomValues) {
        window.crypto.getRandomValues(bytes);
        id = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
      } else {
        id = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
      }
      window.sessionStorage.setItem(TAB_SESSION_KEY, id);
    }
    return id;
  } catch {
    fallbackTabId ??= Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
    return fallbackTabId;
  }
}

/**
 * Error thrown for any failed API call. `code` matches the server's error
 * codes (e.g. 'NOT_FOUND') or 'NETWORK_ERROR' when the server is unreachable,
 * so the UI can show a translated message via t(`errors.${code}`).
 */
export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Single entry point for talking to the SpotIt API. */
export async function apiRequest(path, { method = 'GET', body, signal } = {}) {
  let response;
  const tabSessionId = getTabSessionId();
  const headers = body === undefined ? {} : { 'Content-Type': 'application/json' };
  if (tabSessionId) {
    headers['X-Spotit-Tab-Id'] = tabSessionId;
    try {
      if (window.sessionStorage.getItem(TAB_READY_KEY) === '1') {
        headers['X-Spotit-Tab-Ready'] = '1';
      }
    } catch {
      // The server can still serve this tab; readiness only prevents legacy-cookie fallback.
    }
  }
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      credentials: 'include', // send the session cookie (Phase 2)
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    if (response.headers.get('X-Spotit-Tab-Ready') === '1' && tabSessionId) {
      try {
        window.sessionStorage.setItem(TAB_READY_KEY, '1');
      } catch {
        // Storage may be unavailable; the active session cookie remains usable.
      }
    }
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server.');
  }

  const isJson = response.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await response.json().catch(() => null) : null;

  if (!response.ok) {
    // A non-JSON 5xx usually means the dev proxy could not reach the API.
    const code = data?.error?.code ?? (response.status >= 500 ? 'NETWORK_ERROR' : 'HTTP_ERROR');
    throw new ApiError(response.status, code, data?.error?.message ?? response.statusText, data?.error?.details);
  }

  return data;
}
