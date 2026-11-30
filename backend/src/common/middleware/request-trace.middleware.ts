import { Request, Response, NextFunction } from 'express';
import { randomUUID } from 'crypto';

const SAFE_TRACE_ID_REGEX = /^[a-zA-Z0-9._-]{4,64}$/;

export function getOrSetTraceId(request: Request, response?: Response): string {
  const existing = (request as any).traceId;
  if (typeof existing === 'string' && existing.length > 0) {
    if (response && !response.headersSent) {
      response.setHeader('x-request-id', existing);
    }
    return existing;
  }

  const incomingHeader = request.headers['x-request-id'];
  const candidate = Array.isArray(incomingHeader) ? incomingHeader[0] : incomingHeader;
  const traceId =
    typeof candidate === 'string' && SAFE_TRACE_ID_REGEX.test(candidate.trim())
      ? candidate.trim()
      : randomUUID();

  (request as any).traceId = traceId;
  if (!(request as any)._reqStartTime) {
    (request as any)._reqStartTime = Date.now();
  }
  if (response && !response.headersSent) {
    response.setHeader('x-request-id', traceId);
  }
  return traceId;
}

export function requestTraceMiddleware(req: Request, res: Response, next: NextFunction): void {
  (req as any)._reqStartTime = Date.now();
  getOrSetTraceId(req, res);
  next();
}
