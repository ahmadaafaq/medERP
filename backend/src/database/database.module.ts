import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule, ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import { TenantSchemaService } from './tenant-schema.service';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const dbSslEnabled =
          process.env.DB_SSL === 'true' ||
          process.env.DB_SSL === '1' ||
          process.env.DB_SSL_MODE === 'require' ||
          process.env.DB_SSL_MODE === 'verify-full';
        const caPath = process.env.DB_SSL_CA || process.env.CA_CERT_PATH;
        const sslConfig = dbSslEnabled
          ? {
              rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false',
              ...(caPath && fs.existsSync(caPath) ? { ca: fs.readFileSync(caPath, 'utf8') } : {}),
            }
          : undefined;

        return {
          type: 'postgres',
          host: config.get<string>('database.host'),
          port: config.get<number>('database.port'),
          username: config.get<string>('database.user'),
          password: config.get<string>('database.pass'),
          database: config.get<string>('database.name'),
          ...(sslConfig ? { ssl: sslConfig } : {}),
          // We manage schemas manually — auto-load entities for registered modules
          autoLoadEntities: true,
          synchronize: false,
          logging: config.get<string>('app.env') === 'development' ? ['error', 'warn'] : ['error'],
          // Connection pool
          extra: {
            max: 25,
            min: 1,
            idleTimeoutMillis: 30000,
            connectionTimeoutMillis: 30000,
            statement_timeout: 45000,
            keepAlive: true,
            keepAliveInitialDelayMillis: 10000,
            ...(sslConfig ? { ssl: sslConfig } : {}),
          },
          // Search path defaults to public; per-request schema is set via SET search_path
          schema: 'public',
        };
      },
    }),
  ],
  providers: [TenantSchemaService],
  exports: [TenantSchemaService],
})
export class DatabaseModule {}
