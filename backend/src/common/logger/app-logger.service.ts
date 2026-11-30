import { Injectable, LoggerService } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import * as winston from 'winston';
import DailyRotateFile = require('winston-daily-rotate-file');

const SENSITIVE_KEY_PATTERN =
  /password|passwd|pwd|passcode|token|access_token|refresh_token|id_token|authorization|auth_header|cookie|set-cookie|secret|api_?key|otp|pin|private_?key|jwt|session|credential|ssn|cvv|card_number|bank_account/i;

const SENSITIVE_QUERY_KEYS = new Set([
  'token',
  'access_token',
  'refresh_token',
  'jwt',
  'auth',
  'authorization',
  'password',
  'pwd',
  'secret',
  'apikey',
  'api_key',
  'key',
  'otp',
  'pin',
]);

export function redactSensitive(
  value: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet(),
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    if (value.length > 4000) return `${value.slice(0, 4000)}...[truncated]`;
    return value;
  }
  if (typeof value !== 'object') return value;
  if (Buffer.isBuffer(value)) return `[Buffer(${value.length} bytes)]`;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message,
      stack: value.stack,
    };
  }
  if (seen.has(value as object)) return '[Circular]';
  if (depth >= 6) return '[MaxDepth]';

  seen.add(value as object);

  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => redactSensitive(item, depth + 1, seen));
  }

  const output: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      output[key] = '[REDACTED]';
    } else {
      output[key] = redactSensitive(val, depth + 1, seen);
    }
  }
  return output;
}

export function redactUrlQuery(rawUrl: string): string {
  if (!rawUrl || !rawUrl.includes('?')) return rawUrl;
  const qIndex = rawUrl.indexOf('?');
  const basePath = rawUrl.slice(0, qIndex);
  const query = rawUrl.slice(qIndex + 1);
  const redactedParams = query
    .split('&')
    .map((part) => {
      const eq = part.indexOf('=');
      if (eq === -1) return part;
      const key = decodeURIComponent(part.slice(0, eq));
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase()) || SENSITIVE_KEY_PATTERN.test(key)) {
        return `${part.slice(0, eq)}=[REDACTED]`;
      }
      return part;
    })
    .join('&');
  return `${basePath}?${redactedParams}`;
}

export function resolveDefaultLogDir(): string {
  const configured = process.env.LOG_DIR?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  const cwd = process.cwd();
  if (fs.existsSync(path.join(cwd, 'backend', 'package.json'))) {
    return path.join(cwd, 'backend', 'logs');
  }
  return path.join(cwd, 'logs');
}

export interface ApiTraceLogEntry {
  level?: 'info' | 'warn' | 'error';
  traceId: string;
  method: string;
  path: string;
  statusCode: number;
  durationMs: number;
  tenantSlug?: string;
  tenantId?: string;
  userId?: string;
  userRole?: string;
  ip?: string;
  userAgent?: string;
  query?: unknown;
  body?: unknown;
  errorName?: string;
  errorMessage?: string;
  stack?: string;
}

@Injectable()
export class AppLoggerService implements LoggerService {
  private readonly logger: winston.Logger;
  private readonly apiTraceLogger: winston.Logger;
  public readonly logDir: string;

  constructor() {
    this.logDir = resolveDefaultLogDir();
    fs.mkdirSync(this.logDir, { recursive: true });

    const isProd = process.env.NODE_ENV === 'production';
    const level = process.env.LOG_LEVEL || (isProd ? 'info' : 'debug');
    const maxSize = process.env.LOG_MAX_SIZE || '20m';
    const maxFiles = process.env.LOG_MAX_FILES || '30d';
    const errorMaxFiles = process.env.LOG_ERROR_MAX_FILES || '90d';
    const useJsonConsole = isProd || process.env.LOG_FORMAT === 'json';

    const sanitizeFormat = winston.format((info) => {
      const sanitized: Record<string | symbol, unknown> = {};
      for (const sym of Object.getOwnPropertySymbols(info)) {
        sanitized[sym] = (info as any)[sym];
      }
      for (const [key, val] of Object.entries(info)) {
        if (SENSITIVE_KEY_PATTERN.test(key)) {
          sanitized[key] = '[REDACTED]';
        } else {
          sanitized[key] = typeof val === 'object' ? redactSensitive(val) : val;
        }
      }
      return sanitized as winston.Logform.TransformableInfo;
    });

    const jsonFileFormat = winston.format.combine(
      winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
      winston.format.errors({ stack: true }),
      sanitizeFormat(),
      winston.format.json(),
    );

    const consoleFormat = useJsonConsole
      ? jsonFileFormat
      : winston.format.combine(
          winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSS' }),
          winston.format.errors({ stack: true }),
          sanitizeFormat(),
          winston.format.colorize({ level: true }),
          winston.format.printf((info) => {
            const { timestamp, level: lvl, message, context, traceId, stack, ...rest } = info;
            const ctxPart = context ? `[${context}] ` : '';
            const tracePart = traceId ? `[trace:${traceId}] ` : '';
            const extraKeys = Object.keys(rest).filter((k) => typeof k === 'string' && k !== 'service');
            const metaPart = extraKeys.length > 0 ? ` ${JSON.stringify(rest)}` : '';
            const stackPart = stack ? `\n${stack}` : '';
            return `${timestamp} ${lvl} ${ctxPart}${tracePart}${message}${metaPart}${stackPart}`;
          }),
        );

    this.logger = winston.createLogger({
      level,
      defaultMeta: { service: 'mederp-api' },
      transports: [
        new winston.transports.Console({ format: consoleFormat }),
        new DailyRotateFile({
          dirname: this.logDir,
          filename: 'app-%DATE%.log',
          datePattern: 'YYYY-MM-DD',
          zippedArchive: true,
          maxSize,
          maxFiles,
          level,
          format: jsonFileFormat,
        }),
        new DailyRotateFile({
          dirname: this.logDir,
          filename: 'error-%DATE%.log',
          datePattern: 'YYYY-MM-DD',
          zippedArchive: true,
          maxSize,
          maxFiles: errorMaxFiles,
          level: 'error',
          format: jsonFileFormat,
        }),
      ],
    });

    this.apiTraceLogger = winston.createLogger({
      level: 'info',
      defaultMeta: { service: 'mederp-api', stream: 'api-trace' },
      transports: [
        new DailyRotateFile({
          dirname: this.logDir,
          filename: 'api-trace-%DATE%.log',
          datePattern: 'YYYY-MM-DD',
          zippedArchive: true,
          maxSize,
          maxFiles,
          level: 'info',
          format: jsonFileFormat,
        }),
      ],
    });
  }

  getLogDirectory(): string {
    return this.logDir;
  }

  private parseParams(optionalParams: any[]): {
    context?: string;
    stack?: string;
    meta: Record<string, unknown>;
  } {
    const params = [...optionalParams];
    let context: string | undefined;
    let stack: string | undefined;
    const meta: Record<string, unknown> = {};

    if (params.length > 0 && typeof params[params.length - 1] === 'string') {
      context = params.pop();
    }

    for (const param of params) {
      if (param === undefined || param === null) continue;
      if (param instanceof Error) {
        stack = stack || param.stack;
        meta.errorName = param.name;
        meta.errorMessage = param.message;
      } else if (typeof param === 'object') {
        Object.assign(meta, redactSensitive(param) as Record<string, unknown>);
      } else if (typeof param === 'string') {
        if (!stack && (param.includes('\n    at ') || param.includes('Error:'))) {
          stack = param;
        } else {
          meta.detail = meta.detail ? `${meta.detail} | ${param}` : param;
        }
      }
    }

    return { context, stack, meta };
  }

  log(message: any, ...optionalParams: any[]): void {
    const { context, meta } = this.parseParams(optionalParams);
    this.logger.info(String(message), { context, ...meta });
  }

  error(message: any, ...optionalParams: any[]): void {
    const { context, stack, meta } = this.parseParams(optionalParams);
    this.logger.error(String(message), {
      context,
      ...(stack ? { stack } : {}),
      ...meta,
    });
  }

  warn(message: any, ...optionalParams: any[]): void {
    const { context, meta } = this.parseParams(optionalParams);
    this.logger.warn(String(message), { context, ...meta });
  }

  debug(message: any, ...optionalParams: any[]): void {
    const { context, meta } = this.parseParams(optionalParams);
    this.logger.debug(String(message), { context, ...meta });
  }

  verbose(message: any, ...optionalParams: any[]): void {
    const { context, meta } = this.parseParams(optionalParams);
    this.logger.verbose(String(message), { context, ...meta });
  }

  fatal(message: any, ...optionalParams: any[]): void {
    const { context, stack, meta } = this.parseParams(optionalParams);
    this.logger.error(`[FATAL] ${String(message)}`, {
      context,
      fatal: true,
      ...(stack ? { stack } : {}),
      ...meta,
    });
  }

  logApiTrace(entry: ApiTraceLogEntry): void {
    const lvl = entry.level || (entry.statusCode >= 500 ? 'error' : entry.statusCode >= 400 ? 'warn' : 'info');
    const summary = `${entry.method} ${entry.path} -> ${entry.statusCode} [${entry.durationMs}ms]`;
    const payload = {
      context: 'HTTP',
      traceId: entry.traceId,
      method: entry.method,
      path: entry.path,
      statusCode: entry.statusCode,
      durationMs: entry.durationMs,
      tenantSlug: entry.tenantSlug || '-',
      tenantId: entry.tenantId || '-',
      userId: entry.userId || '-',
      userRole: entry.userRole || '-',
      ip: entry.ip || '-',
      ...(entry.userAgent ? { userAgent: entry.userAgent } : {}),
      ...(entry.query !== undefined ? { query: redactSensitive(entry.query) } : {}),
      ...(entry.body !== undefined ? { body: redactSensitive(entry.body) } : {}),
      ...(entry.errorName ? { errorName: entry.errorName } : {}),
      ...(entry.errorMessage ? { errorMessage: entry.errorMessage } : {}),
      ...(entry.stack ? { stack: entry.stack } : {}),
    };

    // Always record in dedicated api-trace-%DATE%.log
    this.apiTraceLogger.info(summary, payload);

    // Also mirror into app-%DATE%.log (and error-%DATE%.log for error level)
    this.logger.log(lvl, summary, payload);
  }
}
