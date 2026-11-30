import { JwtService } from '@nestjs/jwt';
import { Socket } from 'socket.io';
import { JwtPayload } from '../../auth/strategies/jwt.strategy';

export function checkWsCorsOrigin(
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void,
): void {
  if (!origin) return callback(null, true);
  const isProd = process.env.NODE_ENV === 'production';
  const rawCors = process.env.CORS_ORIGINS || '';
  const allowedOrigins = rawCors
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (!isProd && allowedOrigins.length === 0) {
    allowedOrigins.push('http://localhost:3000', 'http://127.0.0.1:3000');
  }

  if (allowedOrigins.includes(origin)) {
    return callback(null, true);
  }
  return callback(new Error(`WebSocket CORS blocked for origin: ${origin}`), false);
}

export function extractSocketToken(client: Socket): string | null {
  const authToken = client.handshake?.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, '').trim();
  }

  const authHeader = client.handshake?.headers?.authorization;
  if (typeof authHeader === 'string' && authHeader.trim()) {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match?.[1]) return match[1].trim();
  }

  const cookieHeader = client.handshake?.headers?.cookie;
  if (typeof cookieHeader === 'string' && cookieHeader.trim()) {
    for (const part of cookieHeader.split(';')) {
      const eq = part.indexOf('=');
      if (eq === -1) continue;
      const name = part.slice(0, eq).trim();
      if (name === 'auth_token') {
        const raw = part.slice(eq + 1).trim();
        if (raw) {
          try {
            return decodeURIComponent(raw);
          } catch {
            return raw;
          }
        }
      }
    }
  }

  return null;
}

export function authenticateSocketClient(
  client: Socket,
  jwtService: JwtService,
): JwtPayload | null {
  const token = extractSocketToken(client);
  if (!token) return null;

  try {
    const payload = jwtService.verify<JwtPayload>(token, {
      issuer: 'unicampus-erp',
      audience: 'unicampus-client',
    });
    if (!payload?.sub) return null;
    (client.data as any).user = payload;
    return payload;
  } catch {
    return null;
  }
}
