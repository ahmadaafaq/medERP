/**
 * Dynamic resolution of Backend API & Base URLs.
 * Eliminates hardcoded IP/hostnames across Next.js API routes and server components.
 * Priority order:
 * 1. process.env.NEXT_PUBLIC_API_URL
 * 2. process.env.BACKEND_BASE_URL / process.env.BACKEND_INTERNAL_URL
 * 3. process.env.BACKEND_HOST / BACKEND_PORT (defaults to 127.0.0.1:8081)
 */

export function getBackendBaseUrl(): string {
  const publicApi = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (publicApi && publicApi !== 'undefined' && publicApi !== 'null' && publicApi.startsWith('http')) {
    const clean = publicApi.replace(/\/api\/v1\/?$/, '').replace(/\/$/, '');
    if (!clean.includes('localhost:8081')) {
      return clean;
    }
    return clean.replace('localhost:8081', '127.0.0.1:8081');
  }

  const envUrl = (process.env.BACKEND_BASE_URL || process.env.BACKEND_INTERNAL_URL)?.trim();
  if (envUrl && envUrl !== 'undefined' && envUrl !== 'null' && envUrl.startsWith('http')) {
    const clean = envUrl.replace(/\/:path\*$/, '').replace(/\/api\/v1\/?$/, '').replace(/\/$/, '');
    if (!clean.includes('localhost:8081')) {
      return clean;
    }
    return clean.replace('localhost:8081', '127.0.0.1:8081');
  }

  const host = process.env.BACKEND_HOST || (process.env.NODE_ENV === 'production' ? 'backend' : '127.0.0.1');
  const port = process.env.BACKEND_PORT || '8081';
  return `http://${host}:${port}`;
}

export function getBackendApiUrl(): string {
  const publicApi = process.env.NEXT_PUBLIC_API_URL?.trim();
  if (publicApi && publicApi !== 'undefined' && publicApi !== 'null' && publicApi.startsWith('http')) {
    let clean = publicApi.replace(/\/$/, '');
    if (!clean.endsWith('/api/v1')) {
      clean = `${clean}/api/v1`;
    }
    if (!clean.includes('localhost:8081')) {
      return clean;
    }
    return clean.replace('localhost:8081', '127.0.0.1:8081');
  }
  return `${getBackendBaseUrl()}/api/v1`;
}

export function getBackendWsUrl(): string {
  const wsUrl = process.env.NEXT_PUBLIC_WS_URL?.trim();
  if (wsUrl && wsUrl !== 'undefined' && wsUrl !== 'null' && wsUrl.startsWith('http')) {
    return wsUrl.replace(/\/$/, '');
  }
  return getBackendBaseUrl();
}
