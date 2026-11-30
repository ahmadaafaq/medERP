import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import {
  AppLoggerService,
  redactSensitive,
  redactUrlQuery,
} from '../logger/app-logger.service';
import { getOrSetTraceId } from '../middleware/request-trace.middleware';
import { summarizeBody } from '../interceptors/logging.interceptor';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly fallbackLogger = new Logger(GlobalExceptionFilter.name);

  constructor(private readonly appLogger?: AppLoggerService) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      throw exception;
    }

    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const traceId = getOrSetTraceId(request, response);
    const start = Number((request as any)._reqStartTime) || Date.now();
    const durationMs = Math.max(0, Date.now() - start);
    const safePath = redactUrlQuery(request.originalUrl || request.url);

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let errors: any = null;
    let errorName = 'Error';
    let stack: string | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      errorName = exception.name;
      stack = exception.stack;
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
      } else if (typeof exceptionResponse === 'object' && exceptionResponse !== null) {
        const resp = exceptionResponse as any;
        message = resp.message || exception.message || message;
        errors = Array.isArray(resp.message) ? resp.message : null;
        if (errors) message = 'Validation failed';
      }
    } else if (exception instanceof Error) {
      errorName = exception.name;
      stack = exception.stack;
      if (process.env.NODE_ENV === 'development') {
        message = `${exception.name}: ${exception.message}`;
      }
    }

    const tenant = (request as any).tenant;
    const user = (request as any).user;
    const reqQuery =
      request.query && Object.keys(request.query).length > 0
        ? redactSensitive(request.query)
        : undefined;
    const reqBody = summarizeBody(request);
    const rawErrorMessage =
      exception instanceof Error ? exception.message : String(message);

    if (this.appLogger) {
      this.appLogger.logApiTrace({
        level: status >= 500 ? 'error' : 'warn',
        traceId,
        method: request.method,
        path: safePath,
        statusCode: status,
        durationMs,
        tenantSlug: tenant?.slug || (request as any).tenantSlug,
        tenantId: tenant?.id || user?.tenantId,
        userId: user?.id || user?.sub,
        userRole: user?.role,
        ip: request.ip,
        userAgent: request.headers['user-agent'],
        ...(reqQuery ? { query: reqQuery } : {}),
        ...(reqBody !== undefined ? { body: reqBody } : {}),
        errorName,
        errorMessage: rawErrorMessage,
        ...(status >= 500 || !(exception instanceof HttpException) ? { stack } : {}),
      });
    } else {
      const logLine = `${request.method} ${safePath} -> ${status} [${durationMs}ms] trace=${traceId} msg="${rawErrorMessage}"`;
      if (status >= 500) {
        this.fallbackLogger.error(logLine, stack);
      } else {
        this.fallbackLogger.warn(logLine);
      }
    }

    if (!response.headersSent) {
      response.status(status).json({
        success: false,
        message,
        errors,
        statusCode: status,
        timestamp: new Date().toISOString(),
        path: safePath,
        traceId,
      });
    }
  }
}
