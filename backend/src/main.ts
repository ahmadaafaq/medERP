import { NestFactory, Reflector } from '@nestjs/core';
import { ValidationPipe, Logger } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { AppLoggerService } from './common/logger/app-logger.service';
import { requestTraceMiddleware } from './common/middleware/request-trace.middleware';
import helmet from 'helmet';
import { json, urlencoded } from 'express';

// Enable V8 bytecode caching on Node 22+ to accelerate repeated module loads
try {
  (require('node:module') as { enableCompileCache?: () => void }).enableCompileCache?.();
} catch {}

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true,
  });
  const appLogger = app.get(AppLoggerService);
  app.useLogger(appLogger);
  const logger = new Logger('Bootstrap');
  const isProd = process.env.NODE_ENV === 'production';

  app.use(requestTraceMiddleware);
  app.use(json({ limit: '5mb' }));
  app.use(urlencoded({ extended: true, limit: '5mb' }));

  app.setGlobalPrefix('api/v1');
  app.use(helmet({
    contentSecurityPolicy: isProd ? undefined : false,
    crossOriginResourcePolicy: { policy: 'same-site' },
    frameguard: { action: 'deny' },
  }));

  const rawCors = process.env.CORS_ORIGINS || '';
  const allowedOrigins = rawCors
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  if (!isProd && allowedOrigins.length === 0) {
    allowedOrigins.push('http://localhost:3000', 'http://127.0.0.1:3000');
  }

  app.enableCors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      return callback(new Error(`CORS blocked for origin: ${origin}`), false);
    },
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  const reflector = app.get(Reflector);
  app.useGlobalFilters(new GlobalExceptionFilter(appLogger));
  app.useGlobalInterceptors(
    new LoggingInterceptor(appLogger),
    new TransformInterceptor(reflector),
  );

  if (!isProd) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('UniCampus MedERP API')
      .setDescription('Multi-tenant Medical University ERP Backend API')
      .setVersion('2.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
  }

  const port = process.env.PORT || 3001;
  const httpServer = await app.listen(port, '0.0.0.0');
  // Prevent Node's default 5s server keepAliveTimeout from closing sockets beneath reverse proxies
  httpServer.keepAliveTimeout = 65000;
  httpServer.headersTimeout = 66000;
  httpServer.requestTimeout = 120000;
  logger.log(`🚀 MedERP Backend API running on port ${port} (0.0.0.0)`);
  logger.log(`📝 Structured API & trace logs directory: ${appLogger.getLogDirectory()}`);
  if (!isProd) {
    logger.log(`📄 Swagger Documentation available at http://localhost:${port}/docs`);
  }
}
bootstrap();
