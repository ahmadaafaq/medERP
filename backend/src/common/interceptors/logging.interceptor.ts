import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  Logger,
} from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { Request, Response } from 'express';
import {
  AppLoggerService,
  redactSensitive,
  redactUrlQuery,
} from '../logger/app-logger.service';
import { getOrSetTraceId } from '../middleware/request-trace.middleware';

@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly fallbackLogger = new Logger('HTTP');

  constructor(private readonly appLogger?: AppLoggerService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const request = context.switchToHttp().getRequest<Request>();
    const response = context.switchToHttp().getResponse<Response>();
    const traceId = getOrSetTraceId(request, response);
    const start = Number((request as any)._reqStartTime) || Date.now();
    const safePath = redactUrlQuery(request.originalUrl || request.url);

    return next.handle().pipe(
      tap({
        next: () => {
          const durationMs = Date.now() - start;
          const statusCode = response.statusCode || 200;
          const tenant = (request as any).tenant;
          const user = (request as any).user;
          const reqBody = summarizeBody(request);
          const reqQuery =
            request.query && Object.keys(request.query).length > 0
              ? redactSensitive(request.query)
              : undefined;

          if (this.appLogger) {
            this.appLogger.logApiTrace({
              level: statusCode >= 400 ? 'warn' : 'info',
              traceId,
              method: request.method,
              path: safePath,
              statusCode,
              durationMs,
              tenantSlug: tenant?.slug || (request as any).tenantSlug,
              tenantId: tenant?.id || user?.tenantId,
              userId: user?.id || user?.sub,
              userRole: user?.role,
              ip: request.ip,
              userAgent: request.headers['user-agent'],
              ...(reqQuery ? { query: reqQuery } : {}),
              ...(reqBody !== undefined ? { body: reqBody } : {}),
            });
          } else {
            this.fallbackLogger.log(
              `${request.method} ${safePath} -> ${statusCode} [${durationMs}ms] trace=${traceId} tenant=${tenant?.id || '-'} user=${user?.id || '-'}`,
            );
          }

          // Tag flag so GlobalExceptionFilter does not emit duplicate trace if an error bubbles
          (request as any)._traceLogged = true;
        },
        error: () => {
          // GlobalExceptionFilter handles full error & trace logging with exact mapped HTTP status
        },
      }),
    );
  }
}

export function summarizeBody(request: Request): unknown {
  if (!request.body || typeof request.body !== 'object') return undefined;
  const keys = Object.keys(request.body);
  if (keys.length === 0) return undefined;
  const contentType = String(request.headers['content-type'] || '');
  if (contentType.includes('multipart/form-data')) {
    return '[multipart/form-data]';
  }
  try {
    const redacted = redactSensitive(request.body);
    const serialized = JSON.stringify(redacted);
    if (serialized.length > 2048) {
      return `${serialized.slice(0, 2048)}...[truncated ${serialized.length} chars]`;
    }
    return redacted;
  } catch {
    return '[Unserializable body]';
  }
}
