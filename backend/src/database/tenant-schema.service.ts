import { Injectable, Logger, NotFoundException, OnApplicationBootstrap } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, QueryRunner } from 'typeorm';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';

/**
 * TenantSchemaService — manages per-tenant PostgreSQL schema lifecycle.
 *
 * Each tenant gets an isolated schema: tenant_{slug}
 * All tables in the per-tenant schema are identical in structure.
 */
@Injectable()
export class TenantSchemaService implements OnApplicationBootstrap {
  private readonly logger = new Logger(TenantSchemaService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
  ) { }

  public getDataSource(): DataSource {
    return this.dataSource;
  }

  public resolveTenantSlug(slug?: string): string {
    if (!slug) return '';
    const s = slug.toLowerCase().trim().replace(/^tenant_/, '').replace(/^tenant-/, '');
    if (s === 'all' || s === '') return '';
    if (s === 'srms' || s === 'srms-cet' || s === 'cet' || s === '1') return 'srms-cet-bareilly';
    if (s === 'srms-ims' || s === 'ims' || s === '2') return 'srms-ims';
    if (s === 'srms-cetr' || s === 'srms-cetr-bareilly') return 'srms-cetr-bareilly';
    if (s === 'srms-ibs' || s === 'srms-ibs-lucknow') return 'srms-ibs-lucknow';
    if (s === 'srms-law' || s === 'srms-college-of-law') return 'srms-college-of-law';
    return s;
  }

  private static readonly provisionedSchemas = new Set<string>();
  private static readonly ensuredSchemas = new Set<string>();
  private static readonly inFlightProvisioning = new Map<string, Promise<void>>();
  private static readonly inFlightEnsureSchema = new Map<string, Promise<void>>();
  private static readonly ensuredTableColumns = new Set<string>();
  private static readonly inFlightTableChecks = new Map<string, Promise<void>>();

  private isSafePgIdentifier(ident: string): boolean {
    return /^[a-zA-Z0-9_-]+$/.test(ident);
  }

  /**
   * Ensures a schema/table and its required columns exist without acquiring
   * AccessExclusiveLocks when columns are already present. Memoized per process
   * with single-flight deduplication across concurrent requests.
   */
  public async ensureTableAndColumns(
    tableSchema: string,
    tableName: string,
    columns: Array<{ name: string; ddl: string }>,
    createTableSql?: string,
  ): Promise<void> {
    if (!this.isSafePgIdentifier(tableSchema) || !this.isSafePgIdentifier(tableName)) {
      throw new Error(`Unsafe schema or table identifier: ${tableSchema}.${tableName}`);
    }

    const cacheKey = `${tableSchema}.${tableName}:${columns
      .map((c) => c.name.toLowerCase())
      .sort()
      .join(',')}`;
    if (TenantSchemaService.ensuredTableColumns.has(cacheKey)) {
      return;
    }

    const existingFlight = TenantSchemaService.inFlightTableChecks.get(cacheKey);
    if (existingFlight) {
      return await existingFlight;
    }

    const promise = (async () => {
      try {
        if (tableSchema !== 'public') {
          const schemaRows: Array<{ schema_name: string }> = await this.dataSource.query(
            `SELECT schema_name FROM information_schema.schemata WHERE schema_name = $1 LIMIT 1`,
            [tableSchema],
          );
          if (schemaRows.length === 0) {
            await this.dataSource.query(`CREATE SCHEMA IF NOT EXISTS "${tableSchema}";`);
          }
        }

        let colRows: Array<{ column_name: string }> = await this.dataSource.query(
          `SELECT column_name
           FROM information_schema.columns
           WHERE table_schema = $1 AND table_name = $2`,
          [tableSchema, tableName],
        );

        if (colRows.length === 0 && createTableSql) {
          await this.dataSource.query(createTableSql);
          colRows = await this.dataSource.query(
            `SELECT column_name
             FROM information_schema.columns
             WHERE table_schema = $1 AND table_name = $2`,
            [tableSchema, tableName],
          );
        }

        if (colRows.length === 0) {
          // Table does not exist yet and no CREATE statement was supplied — skip blind ALTER TABLE
          return;
        }

        const existingSet = new Set(colRows.map((r) => String(r.column_name).toLowerCase()));
        const missingCols = columns.filter((col) => !existingSet.has(col.name.toLowerCase()));

        if (missingCols.length > 0) {
          const runner = this.dataSource.createQueryRunner();
          await runner.connect();
          try {
            await runner.query(`SET lock_timeout = '5000ms'`).catch(() => {});
            for (const col of missingCols) {
              await runner.query(
                `ALTER TABLE "${tableSchema}"."${tableName}" ADD COLUMN IF NOT EXISTS ${col.ddl};`,
              );
            }
          } finally {
            await runner.query(`RESET lock_timeout`).catch(() => {});
            await runner.release();
          }
        }

        TenantSchemaService.ensuredTableColumns.add(cacheKey);
      } catch (err: any) {
        this.logger.warn(`ensureTableAndColumns(${tableSchema}.${tableName}) warning: ${err.message}`);
      } finally {
        TenantSchemaService.inFlightTableChecks.delete(cacheKey);
      }
    })();

    TenantSchemaService.inFlightTableChecks.set(cacheKey, promise);
    return await promise;
  }

  /**
   * Provision a new tenant schema with all required tables.
   * Called during onboarding → college setup wizard.
   */
  async provisionSchema(slug: string): Promise<void> {
    const resolvedSlug = this.resolveTenantSlug(slug);
    if (!resolvedSlug) return;
    if (TenantSchemaService.provisionedSchemas.has(resolvedSlug)) {
      return;
    }

    if (TenantSchemaService.inFlightProvisioning.has(resolvedSlug)) {
      return await TenantSchemaService.inFlightProvisioning.get(resolvedSlug);
    }

    const promise = (async () => {
      const schema = `tenant_${resolvedSlug}`;
      this.logger.log(`Provisioning schema: ${schema}`);

      const existingCore: Array<{ table_name: string }> = await this.dataSource
        .query(
          `SELECT table_name FROM information_schema.tables WHERE table_schema = $1 AND table_name = 'students' LIMIT 1`,
          [schema],
        )
        .catch(() => []);

      if (existingCore.length > 0) {
        // Already provisioned schema: run lock-safe upgrade path instead of holding a multi-table DDL transaction
        try {
          await this.ensureLatestSchema(resolvedSlug);
          TenantSchemaService.provisionedSchemas.add(resolvedSlug);
          await this.dataSource
            .query(
              `UPDATE public.tenants SET schema_provisioned = true, updated_at = NOW() WHERE LOWER(slug) IN ($1, $2) AND schema_provisioned IS DISTINCT FROM true`,
              [resolvedSlug, slug.toLowerCase().trim()],
            )
            .catch(() => {});
        } finally {
          TenantSchemaService.inFlightProvisioning.delete(resolvedSlug);
        }
        return;
      }

      const runner: QueryRunner = this.dataSource.createQueryRunner();
      await runner.connect();

      try {
        // Phase 1: Create schema and tables in a dedicated DDL transaction and commit immediately to release table locks
        await runner.startTransaction();
        await runner.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
        await runner.query(`SET search_path TO "${schema}"`);
        await this.createTenantTables(runner, schema);
        await runner.commitTransaction();

        // Phase 2: Seed default data outside the DDL transaction so data updates never retain AccessExclusiveLocks
        await runner.query(`SET search_path TO "${schema}"`);
        await this.seedDefaultData(runner, resolvedSlug);

        TenantSchemaService.provisionedSchemas.add(resolvedSlug);
        TenantSchemaService.ensuredSchemas.add(resolvedSlug);

        // Mark tenant schema as provisioned in public schema
        await this.dataSource.query(
          `UPDATE public.tenants SET schema_provisioned = true, updated_at = NOW() WHERE LOWER(slug) IN ($1, $2)`,
          [resolvedSlug, slug.toLowerCase().trim()],
        );

        this.logger.log(`Schema provisioned successfully: ${schema}`);
      } catch (err) {
        if (runner.isTransactionActive) {
          await runner.rollbackTransaction().catch(() => {});
        }
        this.logger.error(`Failed to provision schema ${schema}:`, err);
        throw err;
      } finally {
        await runner.release();
        TenantSchemaService.inFlightProvisioning.delete(resolvedSlug);
      }
    })();

    TenantSchemaService.inFlightProvisioning.set(resolvedSlug, promise);
    return await promise;
  }

  /**
   * Get a query runner scoped to a specific tenant's schema.
   */
  async getTenantRunner(slug: string): Promise<QueryRunner> {
    const resolvedSlug = this.resolveTenantSlug(slug);
    const schema = `tenant_${resolvedSlug}`;
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    await runner.query(`SET search_path TO "${schema}", public`);
    return runner;
  }

  /**
   * Execute a raw query in a tenant's schema context.
   */
  async queryInTenant<T = any>(slug: string, sql: string, params: any[] = []): Promise<T[]> {
    const resolvedSlug = this.resolveTenantSlug(slug);
    const schema = `tenant_${resolvedSlug}`;

    // Fast-path: If the SQL query is already explicitly schema-qualified, run directly on connection pool
    if (sql.includes(`"${schema}"`) || (resolvedSlug && sql.includes(schema))) {
      return await this.dataSource.query(sql, params);
    }

    const runner = this.dataSource.createQueryRunner();
    await runner.connect();
    try {
      await runner.query(`SET search_path TO "${schema}", public`);
      return await runner.query(sql, params);
    } finally {
      try {
        await runner.release();
      } catch (e) { }
    }
  }

  async onApplicationBootstrap() {
    this.logger.log('Ensuring public tables, enums, firms, and licenses exist...');
    try {
      await this.ensurePublicTables();
    } catch (err: any) {
      this.logger.error('Failed to ensure public tables on startup:', err.message);
    }

    // Run primary tenant verification and cross-tenant column upgrades right after startup
    // so HTTP listeners bind immediately without blocking on multi-schema DDL checks.
    setImmediate(async () => {
      try {
        await this.ensureLatestSchema('srms-cet-bareilly');
        this.logger.log('Primary tenant schema successfully verified.');
      } catch (err: any) {
        this.logger.warn(`Primary schema upgrade note: ${err.message}`);
      }

      try {
        await this.autoMigrateQuestionBankColumns();
      } catch (err: any) {
        this.logger.warn(`autoMigrateQuestionBankColumns warning: ${err.message}`);
      }
    });
  }

  /**
   * Auto-migrate question_bank columns (image_url, etc.) across all existing tenant schemas
   */
  async autoMigrateQuestionBankColumns(): Promise<void> {
    try {
      const schemas: { schema_name: string }[] = await this.dataSource.query(
        `SELECT schema_name FROM information_schema.schemata WHERE schema_name LIKE 'tenant_%'`
      );
      const colStatusRows: { table_schema: string; table_name: string; column_name: string }[] = await this.dataSource.query(
        `SELECT table_schema, table_name, column_name
         FROM information_schema.columns
         WHERE table_schema LIKE 'tenant_%'
           AND (
             (table_name = 'question_bank' AND column_name = 'sub_topic_code')
             OR (table_name = 'examination_papers' AND column_name = 'dqac_status')
           )`,
      ).catch(() => []);
      const migratedSet = new Set(colStatusRows.map((r) => `${r.table_schema}:${r.table_name}`));
      let migratedCount = 0;

      for (const s of schemas) {
        const schema = s.schema_name;
        if (migratedSet.has(`${schema}:question_bank`) && migratedSet.has(`${schema}:examination_papers`)) {
          continue;
        }
        migratedCount++;
        await this.dataSource.query(`
          DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'question_bank') THEN
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS image_url TEXT;
              ALTER TABLE "${schema}".question_bank ALTER COLUMN image_url TYPE TEXT;
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS created_by UUID;
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS subtopic_id UUID;
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS subtopic_name VARCHAR(255);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS unit_id UUID;
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS unit_name VARCHAR(255);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS topic_id UUID;
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS topic_code VARCHAR(100);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS competency_id UUID;
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS semester VARCHAR(50);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS section VARCHAR(50);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS unit_code VARCHAR(100);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS sub_topic_code VARCHAR(100);
            END IF;
            IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'examination_papers') THEN
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'DRAFT';
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS department_id UUID;
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS semester VARCHAR(50);
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS section VARCHAR(50);
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS academic_year VARCHAR(50);
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS version INT DEFAULT 1;
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS hod_remarks TEXT;
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS question_remarks JSONB DEFAULT '{}'::jsonb;
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS created_by UUID;
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS faculty_id UUID;
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS paper_set VARCHAR(50) DEFAULT 'Set A';
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS target_sections JSONB DEFAULT '["All"]'::jsonb;
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS dqac_remarks TEXT;
              ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS dqac_status VARCHAR(50);
            END IF;
          EXCEPTION WHEN OTHERS THEN NULL; END $$;
        `).catch(() => {});
      }
      this.logger.log(
        `Question bank columns verified across ${schemas.length} tenant schemas (${migratedCount} upgraded).`,
      );
    } catch (err: any) {
      this.logger.warn(`autoMigrateQuestionBankColumns error: ${err.message}`);
    }
  }

  /**
   * Ensure public tables, enums, default SaaS firms, super admins, and license keys exist
   */
  async ensurePublicTables(): Promise<void> {
    const runner = this.dataSource.createQueryRunner();
    await runner.connect();

    try {
      // 1. Create Enums in public schema
      await runner.query(`
        DO $$ BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'firm_mode_enum') THEN
            CREATE TYPE firm_mode_enum AS ENUM ('MED', 'NONMED');
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'firm_status_enum') THEN
            CREATE TYPE firm_status_enum AS ENUM ('ACTIVE', 'TRIAL', 'SUSPENDED', 'EXPIRED');
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'firm_level_type_enum') THEN
            CREATE TYPE firm_level_type_enum AS ENUM ('STANDARD', 'ENTERPRISE', 'CUSTOM');
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'license_status_enum') THEN
            CREATE TYPE license_status_enum AS ENUM ('ACTIVE', 'EXPIRED', 'REVOKED');
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'transaction_status_enum') THEN
            CREATE TYPE transaction_status_enum AS ENUM ('PENDING', 'SUCCESS', 'FAILED', 'REFUNDED');
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'menu_role_enum') THEN
            CREATE TYPE menu_role_enum AS ENUM ('SUPERADMIN', 'ADMIN', 'CLERK', 'FACULTY', 'WARDEN', 'STUDENT', 'HOD', 'DQAC');
          ELSE
            BEGIN
              ALTER TYPE menu_role_enum ADD VALUE IF NOT EXISTS 'HOD';
              ALTER TYPE menu_role_enum ADD VALUE IF NOT EXISTS 'DQAC';
            EXCEPTION
              WHEN others THEN NULL;
            END;
          END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'applicable_firm_mode_enum') THEN
            CREATE TYPE applicable_firm_mode_enum AS ENUM ('MED', 'NONMED', 'BOTH');
          END IF;
        END $$;
      `);

      // 2. Create public.tenants
      await runner.query(`
        CREATE TABLE IF NOT EXISTS public.tenants (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          name VARCHAR(255) NOT NULL,
          slug VARCHAR(100) NOT NULL UNIQUE,
          domain VARCHAR(255) UNIQUE,
          colg_cd VARCHAR(50),
          firm_mode VARCHAR(50) DEFAULT 'NONMED',
          timetable_module_type VARCHAR(50) DEFAULT 'ENGINEERING',
          schema_provisioned BOOLEAN DEFAULT true,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
        ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);
        ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS firm_mode VARCHAR(50) DEFAULT 'NONMED';
        ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS timetable_module_type VARCHAR(50) DEFAULT 'ENGINEERING';
        ALTER TABLE public.tenants ADD COLUMN IF NOT EXISTS domain VARCHAR(255);
      `);

      // 3. Create public.firms
      await runner.query(`
        CREATE TABLE IF NOT EXISTS public.firms (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          title VARCHAR(255) NOT NULL,
          slug VARCHAR(100) NOT NULL UNIQUE,
          tenant_name VARCHAR(255) NOT NULL,
          domain VARCHAR(255) UNIQUE,
          logo_url VARCHAR(1000),
          cover_url VARCHAR(1000),
          banner_url VARCHAR(1000),
          level_type firm_level_type_enum NOT NULL DEFAULT 'STANDARD',
          theme_color VARCHAR(20) NOT NULL DEFAULT '#5B4BFF',
          firm_mode firm_mode_enum NOT NULL DEFAULT 'NONMED',
          timetable_module_type VARCHAR(50) DEFAULT 'ENGINEERING',
          status firm_status_enum NOT NULL DEFAULT 'ACTIVE',
          trial_days INTEGER DEFAULT 365,
          trial_started_at TIMESTAMPTZ DEFAULT NOW(),
          trial_ends_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '365 days'),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        ALTER TABLE public.firms ADD COLUMN IF NOT EXISTS timetable_module_type VARCHAR(50) DEFAULT 'ENGINEERING';
        CREATE INDEX IF NOT EXISTS idx_firms_slug ON public.firms (slug);
        CREATE INDEX IF NOT EXISTS idx_firms_status ON public.firms (status);
      `);

      // 4. Create public.license_keys
      await runner.query(`
        CREATE TABLE IF NOT EXISTS public.license_keys (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
          key_hash VARCHAR(255) NOT NULL,
          key_prefix VARCHAR(20) NOT NULL,
          duration_days INTEGER NOT NULL DEFAULT 365,
          amount NUMERIC(10,2) NOT NULL DEFAULT 250000.00,
          issued_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '365 days'),
          status license_status_enum NOT NULL DEFAULT 'ACTIVE',
          is_renewal BOOLEAN NOT NULL DEFAULT FALSE,
          renewed_from_key_id UUID REFERENCES public.license_keys(id) ON DELETE SET NULL,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT uq_license_keys_firm_prefix UNIQUE (firm_id, key_prefix)
        );
        CREATE INDEX IF NOT EXISTS idx_license_keys_firm_id ON public.license_keys (firm_id);
        CREATE INDEX IF NOT EXISTS idx_license_keys_status ON public.license_keys (status);
        DO $$ BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'uq_license_keys_firm_prefix'
          ) THEN
            ALTER TABLE public.license_keys ADD CONSTRAINT uq_license_keys_firm_prefix UNIQUE (firm_id, key_prefix);
          END IF;
        END $$;
      `);

      // 5. Create public.transactions
      await runner.query(`
        CREATE TABLE IF NOT EXISTS public.transactions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
          license_key_id UUID REFERENCES public.license_keys(id) ON DELETE SET NULL,
          amount NUMERIC(10,2) NOT NULL DEFAULT 250000.00,
          currency VARCHAR(10) NOT NULL DEFAULT 'INR',
          payment_method VARCHAR(100) NOT NULL DEFAULT 'Bank Transfer / Platform Billing',
          transaction_ref VARCHAR(255) NOT NULL,
          status transaction_status_enum NOT NULL DEFAULT 'SUCCESS',
          paid_at TIMESTAMPTZ DEFAULT NOW(),
          duration_days INTEGER DEFAULT 365,
          expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '365 days'),
          is_renewal BOOLEAN DEFAULT TRUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT uq_transactions_firm_ref UNIQUE (firm_id, transaction_ref)
        );
        CREATE INDEX IF NOT EXISTS idx_transactions_firm_id ON public.transactions (firm_id);
        CREATE INDEX IF NOT EXISTS idx_transactions_ref ON public.transactions (transaction_ref);
        DO $$ BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM pg_constraint WHERE conname = 'uq_transactions_firm_ref'
          ) THEN
            ALTER TABLE public.transactions ADD CONSTRAINT uq_transactions_firm_ref UNIQUE (firm_id, transaction_ref);
          END IF;
        END $$;
      `);

      // 6. Create public.super_admins
      await runner.query(`
        CREATE TABLE IF NOT EXISTS public.super_admins (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          username VARCHAR(100) UNIQUE,
          email VARCHAR(255) NOT NULL UNIQUE,
          password_hash VARCHAR(255) NOT NULL,
          name VARCHAR(255) NOT NULL DEFAULT 'NORNX Platform Owner',
          role VARCHAR(50) NOT NULL DEFAULT 'SUPER_ADMIN',
          is_active BOOLEAN NOT NULL DEFAULT true,
          must_change_password BOOLEAN NOT NULL DEFAULT false,
          failed_login_count INTEGER NOT NULL DEFAULT 0,
          locked_until TIMESTAMPTZ,
          last_login_at TIMESTAMPTZ,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

      // 7. Create public.menu_registry & firm_role_permissions
      await runner.query(`
        CREATE TABLE IF NOT EXISTS public.menu_registry (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          role menu_role_enum NOT NULL,
          menu_key VARCHAR(150) NOT NULL,
          menu_label VARCHAR(150) NOT NULL,
          route_path VARCHAR(255) NOT NULL,
          parent_menu_key VARCHAR(150),
          sort_order INTEGER NOT NULL DEFAULT 0,
          applicable_firm_mode applicable_firm_mode_enum NOT NULL DEFAULT 'BOTH',
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT uq_menu_registry_role_key UNIQUE (role, menu_key)
        );

        CREATE TABLE IF NOT EXISTS public.firm_role_permissions (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          firm_id UUID NOT NULL REFERENCES public.firms(id) ON DELETE CASCADE,
          role menu_role_enum NOT NULL,
          menu_key VARCHAR(150) NOT NULL,
          is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT uq_firm_role_permissions UNIQUE (firm_id, role, menu_key)
        );
      `);

      // 8. Seed initial Super Admin dynamically from env (or generated bootstrap password) if missing
      await runner.query(`
        CREATE UNIQUE INDEX IF NOT EXISTS uq_super_admins_email ON public.super_admins (email);
      `).catch(() => { });

      try {
        const existingAdmins = await runner.query(
          `SELECT id, password_hash FROM public.super_admins LIMIT 1`,
        );
        const envEmail = (process.env.SUPERADMIN_INITIAL_EMAIL || 'owner@unicampus.local').trim().toLowerCase();
        const envUsername = (process.env.SUPERADMIN_INITIAL_USERNAME || 'superadmin').trim().toLowerCase();
        const envName = (process.env.SUPERADMIN_INITIAL_NAME || 'Platform Owner').trim();
        const envPass = process.env.SUPERADMIN_INITIAL_PASSWORD?.trim();

        if (existingAdmins.length === 0) {
          const initialPass = envPass || crypto.randomBytes(16).toString('base64url');
          const hash = await bcrypt.hash(initialPass, 12);
          await runner.query(
            `INSERT INTO public.super_admins (username, email, password_hash, name, role, is_active, must_change_password, created_at, updated_at)
             VALUES ($1, $2, $3, $4, 'SUPER_ADMIN', true, $5, NOW(), NOW())
             ON CONFLICT (email) DO NOTHING`,
            [envUsername, envEmail, hash, envName, !envPass],
          );
          if (!envPass) {
            this.logger.warn(`Bootstrap SuperAdmin created (${envEmail}). Generated one-time password: ${initialPass} — change immediately!`);
          }
        } else if (
          envPass &&
          existingAdmins[0].password_hash === '$2b$10$7Z2vQx8H9D0W5n4m2P3q.uN7Z8r7O6P5Q4R3S2T1U0V9W8X7Y6Z'
        ) {
          const hash = await bcrypt.hash(envPass, 12);
          await runner.query(
            `UPDATE public.super_admins SET password_hash = $1, updated_at = NOW() WHERE id = $2`,
            [hash, existingAdmins[0].id],
          );
        }
      } catch (saErr: any) {
        this.logger.warn(`SuperAdmin bootstrap check skipped: ${saErr?.message}`);
      }

      // 9. Seed default Firms & License Keys
      const defaultFirms = [
        {
          id: 'f888b64c-c336-4434-bdf8-1032c075c5fc',
          title: 'SRMS CET,BAREILLY',
          slug: 'srms-cet-bareilly',
          tenant_name: 'SRMS CET,BAREILLY',
          domain: 'srms.ac.in',
          firm_mode: 'NONMED',
        },
        {
          id: 'b2c3d4e5-f6a7-8b9c-0d1e-2f3a4b5c6d7e',
          title: 'SRMS CET',
          slug: 'srms-cet',
          tenant_name: 'SRMS College of Engineering & Technology',
          domain: 'cet.srms.ac.in',
          firm_mode: 'NONMED',
        },
        {
          id: 'c3d4e5f6-a7b8-9c0d-1e2f-3a4b5c6d7e8f',
          title: 'SRMS Institute of Medical Sciences',
          slug: 'srms-ims',
          tenant_name: 'SRMS Institute of Medical Sciences',
          domain: 'ims.srms.ac.in',
          firm_mode: 'MED',
        },
        {
          id: 'd4e5f6a7-b89c-0d1e-2f3a-4b5c6d7e8f9a',
          title: 'UniCampus Medical College & Hospital',
          slug: 'unicamp-med',
          tenant_name: 'UniCampus Medical College & Hospital',
          domain: 'unicampus.edu',
          firm_mode: 'MED',
        },
      ];

      // Ensure unique index on tenants & firms slug (deduplicating existing records first)
      try {
        await runner.query(`
          DELETE FROM public.tenants a USING public.tenants b 
          WHERE a.ctid < b.ctid AND a.slug = b.slug;
        `);
        await runner.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_tenants_slug ON public.tenants (slug);`);
      } catch { }

      try {
        await runner.query(`
          DELETE FROM public.firms a USING public.firms b 
          WHERE a.ctid < b.ctid AND a.slug = b.slug;
        `);
        await runner.query(`CREATE UNIQUE INDEX IF NOT EXISTS uq_firms_slug ON public.firms (slug);`);
      } catch { }

      const existingDefaultFirms = await runner.query(
        `SELECT slug FROM public.firms WHERE slug = ANY($1)`,
        [defaultFirms.map((f) => f.slug)],
      ).catch(() => []);
      const existingFirmSlugs = new Set(existingDefaultFirms.map((r: any) => r.slug));

      for (const f of defaultFirms) {
        if (existingFirmSlugs.has(f.slug)) continue;
        // Insert tenant
        await runner.query(`
          INSERT INTO public.tenants (id, name, slug, domain, colg_cd, firm_mode, schema_provisioned, is_active)
          SELECT '${f.id}', '${f.title}', '${f.slug}', '${f.domain}', '1', '${f.firm_mode}', true, true
          WHERE NOT EXISTS (SELECT 1 FROM public.tenants WHERE slug = '${f.slug}');
        `).catch(() => { });

        // Insert firm
        await runner.query(`
          INSERT INTO public.firms (
            id, title, slug, tenant_name, domain, level_type, theme_color, firm_mode, status,
            trial_days, trial_started_at, trial_ends_at, created_at, updated_at
          ) SELECT
            '${f.id}', '${f.title}', '${f.slug}', '${f.tenant_name}', '${f.domain}',
            'STANDARD', '#5B4BFF', '${f.firm_mode}', 'ACTIVE',
            365, NOW(), NOW() + INTERVAL '365 days', NOW(), NOW()
          WHERE NOT EXISTS (SELECT 1 FROM public.firms WHERE slug = '${f.slug}');
        `).catch(() => { });

        const firmRow = await runner.query(`SELECT id FROM public.firms WHERE slug = $1 LIMIT 1`, [f.slug]);
        const actualFirmId = firmRow[0]?.id || f.id;

        // Insert active license key with ON CONFLICT check
        await runner.query(`
          INSERT INTO public.license_keys (
            firm_id, key_hash, key_prefix, duration_days, amount, issued_at, expires_at, status, is_renewal
          ) VALUES (
            '${actualFirmId}',
            MD5('${f.slug}-DEFAULT-LICENSE-KEY'),
            'FIRM-${f.slug.toUpperCase().slice(0, 4)}',
            365,
            250000.00,
            NOW(),
            NOW() + INTERVAL '365 days',
            'ACTIVE',
            true
          )
          ON CONFLICT (firm_id, key_prefix) DO NOTHING;
        `);

        // Insert transaction receipt with ON CONFLICT check
        await runner.query(`
          INSERT INTO public.transactions (
            firm_id, amount, currency, payment_method, transaction_ref, status, paid_at, duration_days, expires_at, is_renewal
          ) VALUES (
            '${actualFirmId}',
            250000.00,
            'INR',
            'NORNX Platform Billing / Bank Wire',
            'NRX-INIT-${f.slug.toUpperCase().slice(0, 4)}',
            'SUCCESS',
            NOW(),
            365,
            NOW() + INTERVAL '365 days',
            true
          )
          ON CONFLICT (firm_id, transaction_ref) DO NOTHING;
        `);
      }
    } finally {
      await runner.release();
    }
  }

  async ensureLatestSchema(slug: string): Promise<void> {
    const resolvedSlug = this.resolveTenantSlug(slug);
    if (!resolvedSlug) return;
    if (TenantSchemaService.ensuredSchemas.has(resolvedSlug)) {
      return;
    }

    if (TenantSchemaService.inFlightEnsureSchema.has(resolvedSlug)) {
      return await TenantSchemaService.inFlightEnsureSchema.get(resolvedSlug);
    }

    const promise = (async () => {
      const schema = `tenant_${resolvedSlug}`;
      const runner = this.dataSource.createQueryRunner();
      await runner.connect();
      try {
        await runner.query(`CREATE SCHEMA IF NOT EXISTS "${schema}"`);
        await runner.query(`SET search_path TO "${schema}", public`);

        // 1. Check if core tables exist in tenant schema, if not create and seed them
        const coreTableExists = await runner.query(
          `SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = 'students'`,
          [schema]
        );
        if (coreTableExists.length === 0) {
          this.logger.log(`Core tables (students, etc.) missing in ${schema}. Provisioning all tenant tables...`);
          await this.createTenantTables(runner, schema);
          await this.seedDefaultData(runner, resolvedSlug);
        }

        // Alter users table to add username, name, phone, emp_id, usr_id, devicecd, loc_cd, department, must_change_password if missing
        await runner.query(`
        ALTER TABLE "${schema}".users 
          ADD COLUMN IF NOT EXISTS username VARCHAR(100),
          ADD COLUMN IF NOT EXISTS name VARCHAR(255),
          ADD COLUMN IF NOT EXISTS phone VARCHAR(20),
          ADD COLUMN IF NOT EXISTS emp_id VARCHAR(50),
          ADD COLUMN IF NOT EXISTS usr_id VARCHAR(50),
          ADD COLUMN IF NOT EXISTS devicecd BIGINT,
          ADD COLUMN IF NOT EXISTS loc_cd INT,
          ADD COLUMN IF NOT EXISTS department VARCHAR(100),
          ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN DEFAULT false,
          ADD COLUMN IF NOT EXISTS failed_login_count INT DEFAULT 0,
          ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ,
          ADD COLUMN IF NOT EXISTS onboarding_completed BOOLEAN DEFAULT true,
          ADD COLUMN IF NOT EXISTS onboarding_step INT DEFAULT 0,
          ADD COLUMN IF NOT EXISTS assigned_roles TEXT;
      `).catch(() => { });

        // Alter faculty table to add usr_id, devicecd, loc_cd, employment_status and all HR sync columns if missing
        await runner.query(`
        ALTER TABLE "${schema}".faculty 
          ADD COLUMN IF NOT EXISTS usr_id VARCHAR(50),
          ADD COLUMN IF NOT EXISTS devicecd BIGINT,
          ADD COLUMN IF NOT EXISTS loc_cd INT,
          ADD COLUMN IF NOT EXISTS email VARCHAR(200),
          ADD COLUMN IF NOT EXISTS phone VARCHAR(50),
          ADD COLUMN IF NOT EXISTS designation VARCHAR(100),
          ADD COLUMN IF NOT EXISTS qualification VARCHAR(200),
          ADD COLUMN IF NOT EXISTS specialization VARCHAR(200),
          ADD COLUMN IF NOT EXISTS experience VARCHAR(50),
          ADD COLUMN IF NOT EXISTS gender VARCHAR(20),
          ADD COLUMN IF NOT EXISTS photo_url TEXT,
          ADD COLUMN IF NOT EXISTS cover_url TEXT,
          ADD COLUMN IF NOT EXISTS bio TEXT,
          ADD COLUMN IF NOT EXISTS github_url VARCHAR(255),
          ADD COLUMN IF NOT EXISTS linkedin_url VARCHAR(255),
          ADD COLUMN IF NOT EXISTS linkedin_connections VARCHAR(50),
          ADD COLUMN IF NOT EXISTS repository_evaluated_count INT DEFAULT 18,
          ADD COLUMN IF NOT EXISTS followers_count INT DEFAULT 384,
          ADD COLUMN IF NOT EXISTS research_interests TEXT[] DEFAULT '{}',
          ADD COLUMN IF NOT EXISTS date_of_joining DATE,
          ADD COLUMN IF NOT EXISTS joining_date DATE,
          ADD COLUMN IF NOT EXISTS date_of_birth DATE,
          ADD COLUMN IF NOT EXISTS date_of_leaving DATE,
          ADD COLUMN IF NOT EXISTS employment_status VARCHAR(50) DEFAULT 'ACTIVE',
          ADD COLUMN IF NOT EXISTS staff_type VARCHAR(50) DEFAULT 'Faculty',
          ADD COLUMN IF NOT EXISTS blood_group VARCHAR(20),
          ADD COLUMN IF NOT EXISTS caste VARCHAR(50),
          ADD COLUMN IF NOT EXISTS pan_no VARCHAR(50),
          ADD COLUMN IF NOT EXISTS aadhaar_no VARCHAR(50),
          ADD COLUMN IF NOT EXISTS uan VARCHAR(50),
          ADD COLUMN IF NOT EXISTS bank_ac_no VARCHAR(50),
          ADD COLUMN IF NOT EXISTS current_basic NUMERIC(14,2),
          ADD COLUMN IF NOT EXISTS device_cd VARCHAR(50),
          ADD COLUMN IF NOT EXISTS salgrade VARCHAR(50),
          ADD COLUMN IF NOT EXISTS father_name VARCHAR(200),
          ADD COLUMN IF NOT EXISTS spouse_name VARCHAR(200),
          ADD COLUMN IF NOT EXISTS address TEXT,
          ADD COLUMN IF NOT EXISTS perm_addr TEXT,
          ADD COLUMN IF NOT EXISTS city VARCHAR(100),
          ADD COLUMN IF NOT EXISTS state VARCHAR(100),
          ADD COLUMN IF NOT EXISTS perm_city VARCHAR(100),
          ADD COLUMN IF NOT EXISTS perm_state VARCHAR(100),
          ADD COLUMN IF NOT EXISTS homephone VARCHAR(50),
          ADD COLUMN IF NOT EXISTS permanent_tel_no VARCHAR(50),
          ADD COLUMN IF NOT EXISTS highest_education VARCHAR(200),
          ADD COLUMN IF NOT EXISTS category VARCHAR(100),
          ADD COLUMN IF NOT EXISTS payroll_category VARCHAR(100);
      `).catch(() => { });

        // Alter students table
        await runner.query(`ALTER TABLE "${schema}".students ALTER COLUMN rollno DROP NOT NULL;`).catch(() => { });
        await runner.query(`ALTER TABLE "${schema}".students ADD COLUMN IF NOT EXISTS registration_no VARCHAR(50) UNIQUE;`).catch(() => { });

        // Create student_admissions
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_admissions (
          student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
          college_id UUID,
          college_name VARCHAR(200),
          course_id UUID,
          course_code VARCHAR(50),
          professional_id VARCHAR(50),
          professional_phase VARCHAR(100),
          session_id UUID,
          academic_session VARCHAR(100),
          batch_id UUID,
          batch_code VARCHAR(50),
          branch_id UUID,
          residency_type VARCHAR(50),
          admission_type VARCHAR(50),
          admission_date DATE,
          status VARCHAR(50) DEFAULT 'ACTIVE'
        );
      `);

        await runner.query(`
        ALTER TABLE "${schema}".student_admissions 
          ADD COLUMN IF NOT EXISTS group_id UUID,
          ADD COLUMN IF NOT EXISTS group_code VARCHAR(50),
          ADD COLUMN IF NOT EXISTS group_name VARCHAR(100),
          ADD COLUMN IF NOT EXISTS branch_id UUID,
          ADD COLUMN IF NOT EXISTS branch_code VARCHAR(50),
          ADD COLUMN IF NOT EXISTS branch_name VARCHAR(100);
      `);

        await runner.query(`
        ALTER TABLE "${schema}".students 
          ADD COLUMN IF NOT EXISTS group_id UUID,
          ADD COLUMN IF NOT EXISTS branch_id UUID;
      `);

        // Create student_academic_details
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_academic_details (
          student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
          class_10_board VARCHAR(100),
          class_10_percentage NUMERIC(5,2),
          class_12_board VARCHAR(100),
          class_12_physics NUMERIC(5,2),
          class_12_chemistry NUMERIC(5,2),
          class_12_biology NUMERIC(5,2),
          class_12_english NUMERIC(5,2),
          class_12_percentage NUMERIC(5,2)
        );
      `);

        // Create student_neet_details
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_neet_details (
          student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
          neet_roll_no VARCHAR(50),
          neet_score NUMERIC(6,2),
          neet_percentile NUMERIC(5,2),
          neet_air_rank INT,
          neet_category_rank INT
        );
      `);

        // Create student_parents
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_parents (
          student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
          father_name VARCHAR(200),
          father_occupation VARCHAR(100),
          father_mobile VARCHAR(20),
          mother_name VARCHAR(200),
          mother_occupation VARCHAR(100),
          mother_mobile VARCHAR(20),
          annual_income NUMERIC(12,2)
        );
      `);

        // Create student_addresses
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_addresses (
          student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
          permanent_address_1 TEXT,
          permanent_address_2 TEXT,
          permanent_city VARCHAR(100),
          permanent_district VARCHAR(100),
          permanent_state VARCHAR(100),
          permanent_pincode VARCHAR(20),
          same_as_permanent BOOLEAN DEFAULT false
        );
      `);

        // Create student_documents
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_documents (
          student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
          passport_photo_url TEXT,
          student_signature_url TEXT,
          parent_signature_url TEXT,
          aadhaar_card_url TEXT,
          class_10_marksheet_url TEXT,
          class_12_marksheet_url TEXT,
          neet_score_card_url TEXT
        );
      `);

        // Create student_fees
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_fees (
          student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
          paid_fees NUMERIC(12,2) DEFAULT 0,
          pending_fees NUMERIC(12,2) DEFAULT 0,
          total_fees NUMERIC(12,2) DEFAULT 0
        );
      `);

        // Create student_hostel
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_hostel (
          student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
          hostel_required BOOLEAN DEFAULT false,
          hostel_name VARCHAR(100),
          room_number VARCHAR(50)
        );
      `);

        // Create student_transport
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_transport (
          student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
          bus_required BOOLEAN DEFAULT false,
          transport_route VARCHAR(100)
        );
      `);

        // Create student_library
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_library (
          student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
          library_card_no VARCHAR(50),
          rfid_tag VARCHAR(50)
        );
      `);

        // Create student_medical
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_medical (
          student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
          medical_history TEXT,
          vaccination_status VARCHAR(100),
          fitness_certificate_url TEXT
        );
      `);

        // Create student_bank_accounts
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_bank_accounts (
          student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
          bank_name VARCHAR(150),
          account_number VARCHAR(50),
          ifsc_code VARCHAR(20)
        );
      `);

        // Create student_emergency_contacts
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_emergency_contacts (
          student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
          contact_name VARCHAR(200),
          relationship VARCHAR(100),
          phone VARCHAR(20)
        );
      `);

        // ── Student Tables Integrity & Batch Code Normalization ─────────────
        await runner.query(`
          DO $$
          BEGIN
            -- 1. Deduplicate & ensure PRIMARY KEY on student_admissions
            IF NOT EXISTS (
              SELECT 1 FROM pg_constraint c
              JOIN pg_namespace n ON n.oid = c.connamespace
              WHERE n.nspname = '${schema}' 
                AND conrelid = '${schema}.student_admissions'::regclass 
                AND contype = 'p'
            ) THEN
              WITH ranked AS (
                SELECT ctid, ROW_NUMBER() OVER (PARTITION BY student_id ORDER BY ctid DESC) as rn
                FROM "${schema}".student_admissions
              )
              DELETE FROM "${schema}".student_admissions
              WHERE ctid IN (SELECT ctid FROM ranked WHERE rn > 1);

              ALTER TABLE "${schema}".student_admissions ADD PRIMARY KEY (student_id);
            END IF;

            -- 2. Deduplicate & ensure PRIMARY KEY on student_addresses
            IF NOT EXISTS (
              SELECT 1 FROM pg_constraint c
              JOIN pg_namespace n ON n.oid = c.connamespace
              WHERE n.nspname = '${schema}' 
                AND conrelid = '${schema}.student_addresses'::regclass 
                AND contype = 'p'
            ) THEN
              WITH ranked AS (
                SELECT ctid, ROW_NUMBER() OVER (PARTITION BY student_id ORDER BY ctid DESC) as rn
                FROM "${schema}".student_addresses
              )
              DELETE FROM "${schema}".student_addresses
              WHERE ctid IN (SELECT ctid FROM ranked WHERE rn > 1);

              ALTER TABLE "${schema}".student_addresses ADD PRIMARY KEY (student_id);
            END IF;

            -- 3. Deduplicate & ensure PRIMARY KEY on student_academic_details
            IF NOT EXISTS (
              SELECT 1 FROM pg_constraint c
              JOIN pg_namespace n ON n.oid = c.connamespace
              WHERE n.nspname = '${schema}' 
                AND conrelid = '${schema}.student_academic_details'::regclass 
                AND contype = 'p'
            ) THEN
              WITH ranked AS (
                SELECT ctid, ROW_NUMBER() OVER (PARTITION BY student_id ORDER BY ctid DESC) as rn
                FROM "${schema}".student_academic_details
              )
              DELETE FROM "${schema}".student_academic_details
              WHERE ctid IN (SELECT ctid FROM ranked WHERE rn > 1);

              ALTER TABLE "${schema}".student_academic_details ADD PRIMARY KEY (student_id);
            END IF;

            -- 4. Clean any synthetic B20* batch codes into standard format (e.g. 2024 Batch)
            UPDATE "${schema}".student_admissions
            SET batch_code = regexp_replace(batch_code, '^B(20\\d\\d).*$', '\\1 Batch')
            WHERE batch_code LIKE 'B20%';
          END $$;
        `).catch(() => { });

        // ── Colleges (added in tenant institutional migration) ───────────────
        await this.ensureTableAndColumns(
          schema,
          'colleges',
          [
            { name: 'tenant_id', ddl: 'tenant_id UUID' },
            { name: 'code', ddl: 'code VARCHAR(50)' },
            { name: 'colg_cd', ddl: 'colg_cd VARCHAR(50)' },
            { name: 'name', ddl: 'name VARCHAR(255)' },
            { name: 'slug', ddl: 'slug VARCHAR(100)' },
            { name: 'domain', ddl: 'domain VARCHAR(255)' },
            { name: 'plan', ddl: "plan VARCHAR(50) DEFAULT 'enterprise'" },
            { name: 'primary_color', ddl: "primary_color VARCHAR(50) DEFAULT '#5B4BFF'" },
            { name: 'logo_url', ddl: 'logo_url TEXT' },
            { name: 'is_active', ddl: 'is_active BOOLEAN DEFAULT true' },
            { name: 'updated_at', ddl: 'updated_at TIMESTAMPTZ DEFAULT NOW()' },
          ],
          `CREATE TABLE IF NOT EXISTS "${schema}".colleges (
            id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
            tenant_id     UUID,
            code          VARCHAR(50),
            colg_cd       VARCHAR(50),
            name          VARCHAR(255) NOT NULL,
            slug          VARCHAR(100),
            domain        VARCHAR(255),
            plan          VARCHAR(50)  DEFAULT 'enterprise',
            primary_color VARCHAR(50)  DEFAULT '#5B4BFF',
            logo_url      TEXT,
            is_active     BOOLEAN      DEFAULT true,
            created_at    TIMESTAMPTZ  DEFAULT NOW(),
            updated_at    TIMESTAMPTZ  DEFAULT NOW()
          )`,
        );

        // ── Courses (added in later migration) ───────────────────────────────
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".courses (
          id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
          code               VARCHAR(30) UNIQUE NOT NULL,
          name               VARCHAR(200) NOT NULL,
          degree_level       VARCHAR(50) DEFAULT 'UG',
          duration_years     NUMERIC(4,1) DEFAULT 4.0,
          professional_phase VARCHAR(100) DEFAULT 'Semester 1 (1st Year)',
          academic_system    VARCHAR(50) DEFAULT 'semester',
          course_cd          VARCHAR(50),
          course_type        VARCHAR(50),
          is_active          BOOLEAN     DEFAULT true,
          created_at         TIMESTAMPTZ DEFAULT NOW()
        );
      `);
        await runner.query(`
        ALTER TABLE "${schema}".courses ADD COLUMN IF NOT EXISTS academic_system VARCHAR(50) DEFAULT 'semester';
        ALTER TABLE "${schema}".courses ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
        ALTER TABLE "${schema}".courses ADD COLUMN IF NOT EXISTS course_type VARCHAR(50);
        ALTER TABLE "${schema}".courses ADD COLUMN IF NOT EXISTS professional_phase VARCHAR(100) DEFAULT 'Semester 1 (1st Year)';
        ALTER TABLE "${schema}".courses ALTER COLUMN duration_years TYPE NUMERIC(4,1) USING NULLIF(regexp_replace(duration_years::text, '[^0-9.]', '', 'g'), '')::numeric(4,1);
      `);

        // ── Academic Sessions (added in later migration) ──────────────────────
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".academic_sessions (
          id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
          code         VARCHAR(50),
          session_cd   VARCHAR(50),
          colg_cd      VARCHAR(50)  DEFAULT '1',
          name         VARCHAR(100) NOT NULL,
          start_date   DATE         NOT NULL,
          end_date     DATE         NOT NULL,
          is_current   BOOLEAN      DEFAULT false,
          is_active    BOOLEAN      DEFAULT true,
          created_at   TIMESTAMPTZ  DEFAULT NOW()
        );
        ALTER TABLE "${schema}".academic_sessions ADD COLUMN IF NOT EXISTS code VARCHAR(50);
        ALTER TABLE "${schema}".academic_sessions ADD COLUMN IF NOT EXISTS session_cd VARCHAR(50);
        ALTER TABLE "${schema}".academic_sessions ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50) DEFAULT '1';
      `);

        // ── Professional Linkers ──────────────────────────────────────────────
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".professional_linkers (
          id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
          code               VARCHAR(50) NOT NULL,
          name               VARCHAR(200) NOT NULL,
          course_cd          VARCHAR(50),
          professional_phase VARCHAR(100),
          academic_session   VARCHAR(100),
          description        TEXT,
          is_active          BOOLEAN     DEFAULT true,
          created_at         TIMESTAMPTZ DEFAULT NOW()
        );
      `);

        // ── Topic Master ──────────────────────────────────────────────────────
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".topics (
          id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
          subject_id        UUID,
          subject_code      VARCHAR(50),
          unit_id           UUID,
          unit_code         VARCHAR(50),
          linker_id         UUID,
          course_cd         VARCHAR(50),
          branch_cd         VARCHAR(50),
          batch_year        VARCHAR(20),
          bloom_level       VARCHAR(50) DEFAULT 'KL-2 (Understand)',
          code              VARCHAR(50) NOT NULL,
          name              VARCHAR(200) NOT NULL,
          description       TEXT,
          hours             INT         DEFAULT 1,
          learning_method   VARCHAR(100),
          assessment_method VARCHAR(100),
          is_active         BOOLEAN     DEFAULT true,
          created_at        TIMESTAMPTZ DEFAULT NOW(),
          updated_at        TIMESTAMPTZ DEFAULT NOW()
        );
      `);

        // Migrate existing topics tables — add all columns added after initial schema creation
        await runner.query(`
        ALTER TABLE "${schema}".topics
          ADD COLUMN IF NOT EXISTS subject_code      VARCHAR(50),
          ADD COLUMN IF NOT EXISTS unit_id           UUID,
          ADD COLUMN IF NOT EXISTS unit_code         VARCHAR(50),
          ADD COLUMN IF NOT EXISTS course_cd         VARCHAR(50),
          ADD COLUMN IF NOT EXISTS branch_cd         VARCHAR(50),
          ADD COLUMN IF NOT EXISTS batch_year        VARCHAR(20),
          ADD COLUMN IF NOT EXISTS bloom_level       VARCHAR(50) DEFAULT 'KL-2 (Understand)',
          ADD COLUMN IF NOT EXISTS learning_method   VARCHAR(100),
          ADD COLUMN IF NOT EXISTS assessment_method VARCHAR(100),
          ADD COLUMN IF NOT EXISTS updated_at        TIMESTAMPTZ DEFAULT NOW();
      `).catch(() => { });

        // ── Competency Master ─────────────────────────────────────────────────
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".competencies (
          id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
          subject_id        UUID,
          subject_code      VARCHAR(50),
          unit_id           UUID,
          unit_code         VARCHAR(50),
          topic_id          UUID,
          topic_code        VARCHAR(50),
          linker_id         UUID,
          course_cd         VARCHAR(50),
          branch_cd         VARCHAR(50),
          batch_year        VARCHAR(20),
          bloom_level       VARCHAR(50) DEFAULT 'KL-2 (Understand)',
          code              VARCHAR(50) NOT NULL,
          name              VARCHAR(200),
          description       TEXT        NOT NULL,
          domain            VARCHAR(50) DEFAULT 'Knowledge',
          level             VARCHAR(50) DEFAULT 'Knows How',
          learning_method   VARCHAR(100),
          assessment_method VARCHAR(100),
          is_core           BOOLEAN     DEFAULT true,
          is_active         BOOLEAN     DEFAULT true,
          created_at        TIMESTAMPTZ DEFAULT NOW(),
          updated_at        TIMESTAMPTZ DEFAULT NOW()
        );
      `);

        // Migrate existing competencies tables — add all columns added after initial schema creation
        await runner.query(`
        ALTER TABLE "${schema}".competencies
          ADD COLUMN IF NOT EXISTS subject_code      VARCHAR(50),
          ADD COLUMN IF NOT EXISTS unit_id           UUID,
          ADD COLUMN IF NOT EXISTS unit_code         VARCHAR(50),
          ADD COLUMN IF NOT EXISTS topic_code        VARCHAR(50),
          ADD COLUMN IF NOT EXISTS course_cd         VARCHAR(50),
          ADD COLUMN IF NOT EXISTS branch_cd         VARCHAR(50),
          ADD COLUMN IF NOT EXISTS batch_year        VARCHAR(20),
          ADD COLUMN IF NOT EXISTS name              VARCHAR(200),
          ADD COLUMN IF NOT EXISTS bloom_level       VARCHAR(50) DEFAULT 'KL-2 (Understand)',
          ADD COLUMN IF NOT EXISTS learning_method   VARCHAR(100),
          ADD COLUMN IF NOT EXISTS assessment_method VARCHAR(100),
          ADD COLUMN IF NOT EXISTS updated_at        TIMESTAMPTZ DEFAULT NOW();
      `).catch(() => { });

        // ── Professional Phases ───────────────────────────────────────────────
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".professional_phases (
          id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
          college_id       VARCHAR(50),
          course_cd        VARCHAR(50) DEFAULT 'MBBS',
          name             VARCHAR(200) NOT NULL,
          phase_order      INT         DEFAULT 1,
          academic_system  VARCHAR(50) DEFAULT 'professional',
          is_active        BOOLEAN     DEFAULT true,
          created_at       TIMESTAMPTZ DEFAULT NOW()
        );
      `);

        // ── Student Phase Progressions (Promotion History) ────────────────────
        await runner.query(`
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'students') THEN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.table_constraints 
              WHERE table_schema = '${schema}' AND table_name = 'students' 
              AND constraint_type IN ('PRIMARY KEY', 'UNIQUE')
            ) THEN
              ALTER TABLE "${schema}".students ADD CONSTRAINT "pk_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_students_id" PRIMARY KEY (id);
            END IF;
          END IF;
        END $$;
      `).catch(() => { });

        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".student_phase_progressions (
          id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
          student_id       UUID,
          batch_id         VARCHAR(50),
          from_phase_id    VARCHAR(50),
          from_phase_name  VARCHAR(200),
          to_phase_id      VARCHAR(50),
          to_phase_name    VARCHAR(200),
          academic_year    VARCHAR(50),
          is_active        BOOLEAN     DEFAULT true,
          promoted_at      TIMESTAMPTZ DEFAULT NOW()
        );
      `).catch(() => { });

        await runner.query(`
        DO $$ BEGIN
          IF NOT EXISTS (
            SELECT 1 FROM information_schema.table_constraints 
            WHERE table_schema = '${schema}' AND table_name = 'student_phase_progressions' AND constraint_type = 'FOREIGN KEY'
          ) THEN
            ALTER TABLE "${schema}".student_phase_progressions 
            ADD CONSTRAINT "fk_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_spp_student" FOREIGN KEY (student_id) REFERENCES "${schema}".students(id) ON DELETE CASCADE;
          END IF;
        END $$;
      `).catch(() => { });

        // ── Delivery Types Master ──
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".delivery_types (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          code VARCHAR(10) UNIQUE NOT NULL,
          name VARCHAR(50) NOT NULL,
          is_active BOOLEAN DEFAULT true NOT NULL
        );
      `);

        // Seed standard NMC delivery types
        const existingDTypes = await runner.query(`SELECT id FROM "${schema}".delivery_types LIMIT 1`);
        if (existingDTypes.length === 0) {
          await runner.query(`
          INSERT INTO "${schema}".delivery_types (code, name) VALUES
            ('TH', 'Theory'),
            ('PR', 'Practical'),
            ('AE', 'AETCOM'),
            ('PD', 'Pandemic Module'),
            ('CP', 'Clinical Posting');
        `);
        }

        // ── Subject Offerings Junction Table ──
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".subject_offerings (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          subject_id UUID,
          prof_id UUID,
          dtype_id UUID,
          batch_year INTEGER NOT NULL,
          hours_allotted INTEGER DEFAULT 0 NOT NULL,
          is_active BOOLEAN DEFAULT true NOT NULL
        );
      `).catch(() => { });

        // Alter attendance_sessions & subjects tables inside safe PL/pgSQL block
        await runner.query(`
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'attendance_sessions') THEN
            ALTER TABLE "${schema}".attendance_sessions ADD COLUMN IF NOT EXISTS offering_id UUID;
          END IF;
          IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'subjects') THEN
            ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS is_longitudinal BOOLEAN DEFAULT false;
          END IF;
        EXCEPTION WHEN OTHERS THEN NULL;
        END $$;
      `);

        // ── Units Master (Medical Curriculum) ──
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".units (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          subject_id UUID REFERENCES "${schema}".subjects(id) ON DELETE CASCADE,
          unit_number INT DEFAULT 1,
          name VARCHAR(255) NOT NULL,
          description TEXT,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_units_subject ON "${schema}".units (subject_id);
      `);

        // Alter topics table to add unit_id
        await runner.query(`
        ALTER TABLE "${schema}".topics 
        ADD COLUMN IF NOT EXISTS unit_id UUID REFERENCES "${schema}".units(id) ON DELETE SET NULL;
      `);

        // ── Medical Schedule Entries (Parallel Medical Timetable Module) ──
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".medical_schedule_entries (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          course_id VARCHAR(50) DEFAULT 'MBBS',
          course_name VARCHAR(100) DEFAULT 'MBBS',
          department_id UUID,
          department_name VARCHAR(200),
          professional_year_id UUID,
          professional_year_name VARCHAR(100),
          subject_id UUID,
          subject_name VARCHAR(200),
          linked_subject_id UUID,
          linked_subject_name VARCHAR(200),
          faculty_id UUID,
          faculty_name VARCHAR(200),
          faculty_emp_id VARCHAR(50),
          unit_id UUID,
          unit_name VARCHAR(255),
          topic_id UUID,
          topic_name VARCHAR(255),
          competency_ids JSONB DEFAULT '[]'::jsonb,
          competency_codes VARCHAR(255),
          room VARCHAR(100),
          day_of_week INT NOT NULL,
          start_time VARCHAR(20) NOT NULL,
          end_time VARCHAR(20) NOT NULL,
          session_type VARCHAR(50) DEFAULT 'Lecture',
          delivery_type_id UUID,
          notes TEXT,
          created_by UUID,
          updated_by UUID,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_med_sched_dept_prof ON "${schema}".medical_schedule_entries (department_id, professional_year_id);
        CREATE INDEX IF NOT EXISTS idx_med_sched_faculty ON "${schema}".medical_schedule_entries (faculty_id);
        CREATE INDEX IF NOT EXISTS idx_med_sched_day_time ON "${schema}".medical_schedule_entries (day_of_week, start_time, end_time);
      `);

        // Alter topics and competencies to add linker_id column
        await runner.query(`
        ALTER TABLE "${schema}".topics 
        ADD COLUMN IF NOT EXISTS linker_id UUID;
      `).catch(() => { });
        await runner.query(`
        ALTER TABLE "${schema}".competencies 
        ADD COLUMN IF NOT EXISTS linker_id UUID;
      `).catch(() => { });

        // Alter faculty table for Staff Master
        await runner.query(`
        ALTER TABLE "${schema}".faculty 
        ADD COLUMN IF NOT EXISTS subject_id UUID,
        ADD COLUMN IF NOT EXISTS gender VARCHAR(20),
        ADD COLUMN IF NOT EXISTS experience VARCHAR(100),
        ADD COLUMN IF NOT EXISTS staff_type VARCHAR(50) DEFAULT 'Faculty';
      `).catch(() => { });

        // Create faculty_subjects table for Subject Linker
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".faculty_subjects (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          faculty_id UUID NOT NULL,
          subject_id UUID NOT NULL,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          CONSTRAINT uq_faculty_subject UNIQUE (faculty_id, subject_id)
        );
      `).catch(() => { });

        // ── My Repository Tables ────────────────────────────────────────────────
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".repositories (
          repo_id                SERIAL PRIMARY KEY,
          colg_cd                VARCHAR(20) NOT NULL DEFAULT '1',
          course_cd              VARCHAR(20) NOT NULL,
          branch_cd              VARCHAR(20) NOT NULL,
          batch_cd               VARCHAR(20) NOT NULL,
          sem_cd                 VARCHAR(20) NOT NULL DEFAULT '1',
          student_reg_no         VARCHAR(50) NOT NULL,
          student_name           VARCHAR(200),
          title                  VARCHAR(255) NOT NULL,
          description            TEXT NOT NULL,
          repo_link              TEXT NOT NULL,
          tech_stack             TEXT[] NOT NULL DEFAULT '{}',
          status                 VARCHAR(50) NOT NULL DEFAULT 'Pending Review',
          is_placement_eligible  BOOLEAN NOT NULL DEFAULT false,
          score                  NUMERIC(5,2),
          grade                  VARCHAR(10),
          submitted_at           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".repository_reviews (
          review_id      SERIAL PRIMARY KEY,
          repo_id        INT NOT NULL REFERENCES "${schema}".repositories(repo_id) ON DELETE CASCADE,
          faculty_empid  VARCHAR(50) NOT NULL,
          faculty_name   VARCHAR(200),
          remarks        TEXT NOT NULL,
          score          NUMERIC(5,2) NOT NULL,
          grade          VARCHAR(10),
          reviewed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

        // ── Placement Drive Tables ──────────────────────────────────────────────
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".placement_drives (
          drive_id               SERIAL PRIMARY KEY,
          colg_cd                VARCHAR(20) NOT NULL DEFAULT '1',
          company_name           VARCHAR(200) NOT NULL,
          role                   VARCHAR(200) NOT NULL,
          package_ctc            VARCHAR(100),
          description            TEXT NOT NULL,
          eligibility_course_cd  VARCHAR(20) NOT NULL,
          eligibility_branch_cd  VARCHAR(20),
          eligibility_batch_cd   VARCHAR(20) NOT NULL,
          min_score_required     NUMERIC(5,2) DEFAULT 0.00,
          drive_date             DATE NOT NULL,
          deadline_date          TIMESTAMPTZ NOT NULL,
          status                 VARCHAR(50) NOT NULL DEFAULT 'Open',
          created_by_empid       VARCHAR(50) NOT NULL,
          created_at             TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at             TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);

        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".placement_applications (
          application_id    SERIAL PRIMARY KEY,
          drive_id          INT NOT NULL,
          student_reg_no    VARCHAR(50) NOT NULL,
          student_name      VARCHAR(200),
          resume_link       TEXT NOT NULL,
          cover_note        TEXT,
          applied_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          status            VARCHAR(50) NOT NULL DEFAULT 'Applied',
          selected_company  VARCHAR(200),
          selected_role     VARCHAR(200),
          remarks           TEXT,
          updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          CONSTRAINT uq_student_drive_app UNIQUE (drive_id, student_reg_no)
        );
      `);

        // ── Notices & Circulars Tables ──────────────────────────────────────────
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".notices (
          id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          college_id               UUID,
          title                    VARCHAR(255) NOT NULL,
          body                     TEXT NOT NULL,
          priority                 VARCHAR(20) DEFAULT 'normal',
          category                 VARCHAR(50) DEFAULT 'announcement',
          created_by               UUID,
          creator_name             VARCHAR(200),
          creator_role             VARCHAR(100),
          status                   VARCHAR(20) DEFAULT 'sent',
          scheduled_at             TIMESTAMPTZ,
          expires_at               TIMESTAMPTZ,
          requires_acknowledgement BOOLEAN DEFAULT false,
          created_at               TIMESTAMPTZ DEFAULT NOW(),
          updated_at               TIMESTAMPTZ DEFAULT NOW()
        );
      `);

        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".notice_attachments (
          id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          notice_id    UUID REFERENCES "${schema}".notices(id) ON DELETE CASCADE,
          file_name    VARCHAR(255) NOT NULL,
          file_type    VARCHAR(50),
          file_url     TEXT NOT NULL,
          file_size_kb INT DEFAULT 0,
          created_at   TIMESTAMPTZ DEFAULT NOW()
        );
      `);

        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".notice_targets (
          id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          notice_id    UUID REFERENCES "${schema}".notices(id) ON DELETE CASCADE,
          target_type  VARCHAR(50) NOT NULL,
          target_value VARCHAR(255) NOT NULL,
          target_label VARCHAR(255),
          created_at   TIMESTAMPTZ DEFAULT NOW()
        );
      `);

        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".notice_recipients (
          id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          notice_id       UUID REFERENCES "${schema}".notices(id) ON DELETE CASCADE,
          user_id         UUID REFERENCES "${schema}".users(id) ON DELETE CASCADE,
          is_read         BOOLEAN DEFAULT false,
          read_at         TIMESTAMPTZ,
          acknowledged    BOOLEAN DEFAULT false,
          acknowledged_at TIMESTAMPTZ,
          created_at      TIMESTAMPTZ DEFAULT NOW()
        );
      `);

        await runner.query(`
        DO $$ BEGIN
          CREATE UNIQUE INDEX IF NOT EXISTS uq_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_noticerec 
          ON "${schema}".notice_recipients (notice_id, user_id);
        EXCEPTION WHEN OTHERS THEN NULL; END $$;
      `).catch(() => { });

        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".notice_group_templates (
          id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          name         VARCHAR(200) NOT NULL,
          description  TEXT,
          created_by   UUID,
          target_rules JSONB DEFAULT '[]'::jsonb,
          is_active    BOOLEAN DEFAULT true,
          created_at   TIMESTAMPTZ DEFAULT NOW(),
          updated_at   TIMESTAMPTZ DEFAULT NOW()
        );
      `);

        // ── Batch & Department Chat Communication Tables ──────────────────────
        await runner.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".chat_groups (
          id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          college_id      VARCHAR(255),
          department_id   VARCHAR(255),
          department_name VARCHAR(255),
          batch_year      VARCHAR(100) NOT NULL DEFAULT '2025',
          batch_id        VARCHAR(255),
          batch_code      VARCHAR(100),
          name            VARCHAR(255) NOT NULL DEFAULT 'Batch Group',
          description     TEXT,
          is_active       BOOLEAN DEFAULT true,
          created_at      TIMESTAMPTZ DEFAULT NOW(),
          updated_at      TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS "${schema}".chat_group_members (
          id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          chat_group_id UUID REFERENCES "${schema}".chat_groups(id) ON DELETE CASCADE,
          user_id       VARCHAR(255) NOT NULL DEFAULT 'FAC001',
          role          VARCHAR(50) NOT NULL DEFAULT 'STUDENT',
          name          VARCHAR(255),
          avatar_url    TEXT,
          joined_at     TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE(chat_group_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS "${schema}".chat_messages (
          id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          chat_group_id UUID REFERENCES "${schema}".chat_groups(id) ON DELETE CASCADE,
          sender_id     VARCHAR(255),
          sender_name   VARCHAR(255) NOT NULL DEFAULT 'Faculty Member',
          sender_role   VARCHAR(50) NOT NULL DEFAULT 'FACULTY',
          sender_avatar TEXT,
          body          TEXT,
          created_at    TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS "${schema}".chat_attachments (
          id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          message_id   UUID REFERENCES "${schema}".chat_messages(id) ON DELETE CASCADE,
          file_name    VARCHAR(255) NOT NULL,
          file_type    VARCHAR(50) DEFAULT 'other',
          file_url     TEXT NOT NULL,
          file_size_kb INT DEFAULT 0,
          created_at   TIMESTAMPTZ DEFAULT NOW()
        );

        CREATE TABLE IF NOT EXISTS "${schema}".chat_read_state (
          id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          chat_group_id        UUID REFERENCES "${schema}".chat_groups(id) ON DELETE CASCADE,
          user_id              VARCHAR(255) NOT NULL,
          last_read_message_id UUID,
          updated_at           TIMESTAMPTZ DEFAULT NOW(),
          UNIQUE(chat_group_id, user_id)
        );
      `);

        // Column migrations for chat tables
        await runner.query(`
        DO $$ 
        BEGIN 
          BEGIN
            ALTER TABLE "${schema}".chat_groups ADD COLUMN IF NOT EXISTS batch_year VARCHAR(100) DEFAULT '2025';
            ALTER TABLE "${schema}".chat_groups ADD COLUMN IF NOT EXISTS batch_code VARCHAR(100);
            ALTER TABLE "${schema}".chat_groups ADD COLUMN IF NOT EXISTS department_id VARCHAR(255);
            ALTER TABLE "${schema}".chat_groups ADD COLUMN IF NOT EXISTS department_name VARCHAR(255);
            ALTER TABLE "${schema}".chat_groups ADD COLUMN IF NOT EXISTS college_id VARCHAR(255);
            ALTER TABLE "${schema}".chat_groups ADD COLUMN IF NOT EXISTS batch_id VARCHAR(255);
            ALTER TABLE "${schema}".chat_groups ADD COLUMN IF NOT EXISTS name VARCHAR(255) DEFAULT 'Batch Group';
            ALTER TABLE "${schema}".chat_groups ADD COLUMN IF NOT EXISTS description TEXT;
            ALTER TABLE "${schema}".chat_groups ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
            ALTER TABLE "${schema}".chat_groups ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
            ALTER TABLE "${schema}".chat_groups ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
          EXCEPTION WHEN OTHERS THEN NULL;
          END;

          BEGIN
            ALTER TABLE "${schema}".chat_groups ALTER COLUMN department_id TYPE VARCHAR(255) USING department_id::text;
          EXCEPTION WHEN OTHERS THEN NULL;
          END;
          BEGIN
            ALTER TABLE "${schema}".chat_groups ALTER COLUMN batch_id TYPE VARCHAR(255) USING batch_id::text;
          EXCEPTION WHEN OTHERS THEN NULL;
          END;
          BEGIN
            ALTER TABLE "${schema}".chat_groups ALTER COLUMN college_id TYPE VARCHAR(255) USING college_id::text;
          EXCEPTION WHEN OTHERS THEN NULL;
          END;
          BEGIN
            ALTER TABLE "${schema}".chat_group_members DROP CONSTRAINT IF EXISTS chat_group_members_chat_group_id_user_id_key;
            ALTER TABLE "${schema}".chat_group_members ALTER COLUMN user_id TYPE VARCHAR(255) USING user_id::text;
            ALTER TABLE "${schema}".chat_group_members ADD CONSTRAINT chat_group_members_chat_group_id_user_id_key UNIQUE(chat_group_id, user_id);
          EXCEPTION WHEN OTHERS THEN NULL;
          END;
          BEGIN
            ALTER TABLE "${schema}".chat_messages ALTER COLUMN sender_id TYPE VARCHAR(255) USING sender_id::text;
          EXCEPTION WHEN OTHERS THEN NULL;
          END;
          BEGIN
            ALTER TABLE "${schema}".chat_read_state DROP CONSTRAINT IF EXISTS chat_read_state_chat_group_id_user_id_key;
            ALTER TABLE "${schema}".chat_read_state ALTER COLUMN user_id TYPE VARCHAR(255) USING user_id::text;
            ALTER TABLE "${schema}".chat_read_state ADD CONSTRAINT chat_read_state_chat_group_id_user_id_key UNIQUE(chat_group_id, user_id);
          EXCEPTION WHEN OTHERS THEN NULL;
          END;
        END $$;
      `).catch(() => { });

        // Ensure question_bank columns exist
        await runner.query(`
          DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'question_bank') THEN
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS image_url TEXT;
              ALTER TABLE "${schema}".question_bank ALTER COLUMN image_url TYPE TEXT;
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS created_by UUID;
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS subtopic_id UUID;
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS subtopic_name VARCHAR(255);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS unit_id UUID;
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS unit_name VARCHAR(255);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS topic_id UUID;
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS topic_code VARCHAR(100);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS competency_id UUID;
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS semester VARCHAR(50);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS section VARCHAR(50);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS unit_code VARCHAR(100);
              ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS sub_topic_code VARCHAR(100);
            END IF;
          EXCEPTION WHEN OTHERS THEN NULL; END $$;
        `).catch(() => { });

        try {
          await this.ensureMedicalLogbookTables(runner, schema);
        } catch (tableErr: any) {
          this.logger.warn(`Non-fatal warning in ensureMedicalLogbookTables for ${slug}: ${tableErr.message}`);
        }

        try {
          await this.ensureAttendanceAndAcademicPolicyTables(runner, schema);
        } catch (tableErr: any) {
          this.logger.warn(`Non-fatal warning in ensureAttendanceAndAcademicPolicyTables for ${slug}: ${tableErr.message}`);
        }

        try {
          await this.seedDefaultData(runner, slug);
        } catch (seedErr: any) {
          this.logger.warn(`Non-fatal warning in seedDefaultData for ${slug}: ${seedErr.message}`);
        }
        TenantSchemaService.ensuredSchemas.add(resolvedSlug);
        TenantSchemaService.provisionedSchemas.add(resolvedSlug);
      } catch (err) {
        this.logger.error(`Failed to ensure latest schema for ${slug}:`, err);
        throw err;
      } finally {
        await runner.release();
        TenantSchemaService.inFlightEnsureSchema.delete(resolvedSlug);
      }
    })();

    TenantSchemaService.inFlightEnsureSchema.set(resolvedSlug, promise);
    return await promise;
  }

  private async createTenantTables(runner: QueryRunner, schema: string): Promise<void> {
    // ── Users ──────────────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".users (
        id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        email               VARCHAR(200) UNIQUE NOT NULL,
        username            VARCHAR(100),
        password_hash       VARCHAR(200) NOT NULL,
        name                VARCHAR(255),
        phone               VARCHAR(20),
        role                VARCHAR(50)  NOT NULL,
        emp_id              VARCHAR(50),
        usr_id              VARCHAR(50),
        devicecd            BIGINT,
        loc_cd              INT,
        department          VARCHAR(100),
        is_active           BOOLEAN      DEFAULT true,
        onboarding_completed BOOLEAN     DEFAULT false,
        onboarding_step     INT          DEFAULT 0,
        must_change_password BOOLEAN     DEFAULT true,
        failed_login_count  INT          DEFAULT 0,
        locked_until        TIMESTAMPTZ,
        last_login_at       TIMESTAMPTZ,
        password_reset_token VARCHAR(200),
        password_reset_expires TIMESTAMPTZ,
        created_at          TIMESTAMPTZ  DEFAULT NOW(),
        updated_at          TIMESTAMPTZ  DEFAULT NOW()
      )
    `);

    // ── Colleges (Tenant Institutional Master) ─────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".colleges (
        id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id     UUID,
        code          VARCHAR(50),
        colg_cd       VARCHAR(50),
        name          VARCHAR(255) NOT NULL,
        slug          VARCHAR(100),
        domain        VARCHAR(255),
        plan          VARCHAR(50)  DEFAULT 'enterprise',
        primary_color VARCHAR(50)  DEFAULT '#5B4BFF',
        logo_url      TEXT,
        is_active     BOOLEAN      DEFAULT true,
        created_at    TIMESTAMPTZ  DEFAULT NOW(),
        updated_at    TIMESTAMPTZ  DEFAULT NOW()
      );
    `).catch(() => { });

    // ── Departments ────────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".departments (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        name        VARCHAR(200) NOT NULL,
        code        VARCHAR(50)  NOT NULL,
        type        VARCHAR(50)  DEFAULT 'ACADEMIC',
        hod_user_id UUID,
        branch_cd   VARCHAR(50),
        course_cd   VARCHAR(50),
        course_name VARCHAR(200),
        colg_cd     VARCHAR(50),
        is_active   BOOLEAN      DEFAULT true,
        created_at  TIMESTAMPTZ  DEFAULT NOW()
      )
    `).catch(() => { });

    await runner.query(`ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS course_name VARCHAR(200);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);`).catch(() => { });

    // ── Faculty ────────────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".faculty (
        id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id         UUID        UNIQUE,
        emp_id          VARCHAR(50)  UNIQUE NOT NULL,
        usr_id          VARCHAR(50),
        devicecd        BIGINT,
        loc_cd          INT,
        name            VARCHAR(200) NOT NULL,
        department_id   UUID,
        subject_id      UUID,
        designation     VARCHAR(100),
        qualification   TEXT,
        specialization  VARCHAR(200),
        joining_date    DATE,
        photo_url       TEXT,
        phone           VARCHAR(20),
        gender          VARCHAR(20),
        experience      VARCHAR(100),
        staff_type      VARCHAR(50)  DEFAULT 'Faculty',
        employment_status VARCHAR(50) DEFAULT 'ACTIVE',
        is_active       BOOLEAN      DEFAULT true,
        created_at      TIMESTAMPTZ  DEFAULT NOW(),
        updated_at      TIMESTAMPTZ  DEFAULT NOW()
      )
    `).catch(() => { });
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_faculty_emp_id ON "${schema}".faculty(emp_id)`).catch(() => { });
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_faculty_dept ON "${schema}".faculty(department_id)`).catch(() => { });

    // ── Batches ────────────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".batches (
        id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        code          VARCHAR(20)  NOT NULL,
        year          INT          NOT NULL,
        course_cd     VARCHAR(20)  NOT NULL,
        department_id UUID,
        start_date    DATE,
        end_date      DATE,
        is_active     BOOLEAN      DEFAULT true,
        CONSTRAINT unq_batches_code UNIQUE (code)
      )
    `).catch(() => { });

    // Clean up duplicate batches keeping only the oldest record per code
    await runner.query(`
      DELETE FROM "${schema}".batches
      WHERE id IN (
        SELECT id FROM (
          SELECT id, ROW_NUMBER() OVER (PARTITION BY code ORDER BY id ASC) as rnum
          FROM "${schema}".batches
        ) t
        WHERE t.rnum > 1
      );
    `).catch(() => { });

    // ── Groups Master (Batch Sub-Groups like A, B, C, D) ───────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".groups_master (
        id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        code          VARCHAR(50)  NOT NULL,
        name          VARCHAR(200) NOT NULL,
        college_id    UUID,
        course_id     UUID,
        batch_id      UUID,
        department_id UUID,
        capacity      INT          DEFAULT 50,
        is_active     BOOLEAN      DEFAULT true,
        created_at    TIMESTAMPTZ  DEFAULT NOW(),
        updated_at    TIMESTAMPTZ  DEFAULT NOW()
      )
    `).catch(() => { });

    // ── Students ───────────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".students (
        id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id           UUID        UNIQUE,
        rollno            VARCHAR(50)  UNIQUE,
        registration_no   VARCHAR(50)  UNIQUE NOT NULL,
        name              VARCHAR(200) NOT NULL,
        batch_cd          VARCHAR(20),
        course_cd         VARCHAR(20),
        department_id     UUID,
        batch_id          UUID,
        admission_year    INT,
        photo_url         TEXT,
        phone             VARCHAR(20),
        gender            VARCHAR(20),
        mobile_number     VARCHAR(30),
        branch_id         VARCHAR(50),
        attendance_percentage NUMERIC(5,2) DEFAULT 0,
        address           TEXT,
        blood_group       VARCHAR(5),
        emergency_contact VARCHAR(20),
        is_active         BOOLEAN      DEFAULT true,
        created_at        TIMESTAMPTZ  DEFAULT NOW(),
        updated_at        TIMESTAMPTZ  DEFAULT NOW()
      )
    `).catch(() => { });

    await runner.query(`
      DO $$ BEGIN
        ALTER TABLE "${schema}".students ADD COLUMN IF NOT EXISTS gender VARCHAR(20);
        ALTER TABLE "${schema}".students ADD COLUMN IF NOT EXISTS mobile_number VARCHAR(30);
        ALTER TABLE "${schema}".students ADD COLUMN IF NOT EXISTS branch_id VARCHAR(50);
        ALTER TABLE "${schema}".students ADD COLUMN IF NOT EXISTS photo_url TEXT;
        ALTER TABLE "${schema}".students ADD COLUMN IF NOT EXISTS attendance_percentage NUMERIC(5,2) DEFAULT 0;
      EXCEPTION WHEN OTHERS THEN NULL;
      END $$;
    `).catch(() => { });

    await runner.query(`CREATE INDEX IF NOT EXISTS idx_students_rollno ON "${schema}".students(rollno)`).catch(() => { });
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_students_dept ON "${schema}".students(department_id)`).catch(() => { });
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_students_batch ON "${schema}".students(batch_id)`).catch(() => { });

    // Create student_admissions
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_admissions (
        student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
        college_id UUID,
        college_name VARCHAR(200),
        course_id UUID,
        course_code VARCHAR(50),
        professional_id VARCHAR(50),
        professional_phase VARCHAR(100),
        session_id UUID,
        academic_session VARCHAR(100),
        batch_id UUID,
        batch_code VARCHAR(50),
        branch_id UUID,
        residency_type VARCHAR(50),
        admission_type VARCHAR(50),
        admission_date DATE,
        status VARCHAR(50) DEFAULT 'ACTIVE'
      );
    `);

    // Create student_academic_details
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_academic_details (
        student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
        class_10_board VARCHAR(100),
        class_10_percentage NUMERIC(5,2),
        class_12_board VARCHAR(100),
        class_12_physics NUMERIC(5,2),
        class_12_chemistry NUMERIC(5,2),
        class_12_biology NUMERIC(5,2),
        class_12_english NUMERIC(5,2),
        class_12_percentage NUMERIC(5,2)
      );
    `);

    // Create student_neet_details
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_neet_details (
        student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
        neet_roll_no VARCHAR(50),
        neet_score NUMERIC(6,2),
        neet_percentile NUMERIC(5,2),
        neet_air_rank INT,
        neet_category_rank INT
      );
    `);

    // Create student_parents
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_parents (
        student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
        father_name VARCHAR(200),
        father_occupation VARCHAR(100),
        father_mobile VARCHAR(20),
        mother_name VARCHAR(200),
        mother_occupation VARCHAR(100),
        mother_mobile VARCHAR(20),
        annual_income NUMERIC(12,2)
      );
    `);

    // Create student_addresses
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_addresses (
        student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
        permanent_address_1 TEXT,
        permanent_address_2 TEXT,
        permanent_city VARCHAR(100),
        permanent_district VARCHAR(100),
        permanent_state VARCHAR(100),
        permanent_pincode VARCHAR(20),
        same_as_permanent BOOLEAN DEFAULT false
      );
    `);

    // Create student_documents
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_documents (
        student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
        passport_photo_url TEXT,
        student_signature_url TEXT,
        parent_signature_url TEXT,
        aadhaar_card_url TEXT,
        class_10_marksheet_url TEXT,
        class_12_marksheet_url TEXT,
        neet_score_card_url TEXT
      );
    `);

    // Create student_fees
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_fees (
        student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
        paid_fees NUMERIC(12,2) DEFAULT 0,
        pending_fees NUMERIC(12,2) DEFAULT 0,
        total_fees NUMERIC(12,2) DEFAULT 0
      );
    `);

    // Create student_hostel
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_hostel (
        student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
        hostel_required BOOLEAN DEFAULT false,
        hostel_name VARCHAR(100),
        room_number VARCHAR(50)
      );
    `);

    // Create student_transport
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_transport (
        student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
        bus_required BOOLEAN DEFAULT false,
        transport_route VARCHAR(100)
      );
    `);

    // Create student_library
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_library (
        student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
        library_card_no VARCHAR(50),
        rfid_tag VARCHAR(50)
      );
    `);

    // Create student_medical
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_medical (
        student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
        medical_history TEXT,
        vaccination_status VARCHAR(100),
        fitness_certificate_url TEXT
      );
    `);

    // Create student_bank_accounts
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_bank_accounts (
        student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
        bank_name VARCHAR(150),
        account_number VARCHAR(50),
        ifsc_code VARCHAR(20)
      );
    `);

    // Create student_emergency_contacts
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_emergency_contacts (
        student_id UUID PRIMARY KEY REFERENCES "${schema}".students(id) ON DELETE CASCADE,
        contact_name VARCHAR(200),
        relationship VARCHAR(100),
        phone VARCHAR(20)
      );
    `);

    // ── Subjects ───────────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".subjects (
        id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        code            VARCHAR(30)  UNIQUE NOT NULL,
        name            VARCHAR(200) NOT NULL,
        department_id   UUID        REFERENCES "${schema}".departments(id),
        batch_id        UUID        REFERENCES "${schema}".batches(id),
        credits         INT          DEFAULT 0,
        type            VARCHAR(20),
        is_longitudinal BOOLEAN      DEFAULT false,
        is_active       BOOLEAN      DEFAULT true
      )
    `);

    // ── Faculty Subjects junction ──────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".faculty_subjects (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        faculty_id  UUID        NOT NULL,
        subject_id  UUID        NOT NULL REFERENCES "${schema}".subjects(id) ON DELETE CASCADE,
        is_active   BOOLEAN      DEFAULT true,
        created_at  TIMESTAMPTZ  DEFAULT NOW(),
        CONSTRAINT uq_faculty_subject UNIQUE (faculty_id, subject_id)
      )
    `);

    // ── Professional Phases ────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".professional_phases (
        id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        college_id       VARCHAR(50),
        course_cd        VARCHAR(50) DEFAULT 'MBBS',
        name             VARCHAR(200) NOT NULL,
        phase_order      INT         DEFAULT 1,
        academic_system  VARCHAR(50) DEFAULT 'professional',
        is_active        BOOLEAN     DEFAULT true,
        created_at       TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // ── Delivery Types Master ──────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".delivery_types (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        code        VARCHAR(10)  UNIQUE NOT NULL,
        name        VARCHAR(50)  NOT NULL,
        is_active   BOOLEAN      DEFAULT true NOT NULL
      )
    `);

    // ── Subject Offerings Junction ──────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".subject_offerings (
        id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        subject_id     UUID,
        prof_id        UUID,
        dtype_id       UUID,
        batch_year     INTEGER     NOT NULL,
        hours_allotted INTEGER     DEFAULT 0 NOT NULL,
        is_active      BOOLEAN     DEFAULT true NOT NULL
      )
    `).catch(() => { });

    // ── Attendance Sessions ────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".attendance_sessions (
        id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        faculty_id    UUID,
        subject_id    UUID,
        batch_id      UUID,
        offering_id   UUID,
        session_date  DATE         NOT NULL,
        session_time  TIME,
        session_type  VARCHAR(20),
        created_by    UUID,
        created_at    TIMESTAMPTZ  DEFAULT NOW()
      )
    `).catch(() => { });
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_att_sess_date ON "${schema}".attendance_sessions(session_date)`).catch(() => { });

    // ── Attendance Records ─────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".attendance_records (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id  UUID,
        student_id  UUID,
        status      VARCHAR(10)  NOT NULL DEFAULT 'ABSENT',
        marked_at   TIMESTAMPTZ  DEFAULT NOW(),
        marked_by   UUID,
        UNIQUE(session_id, student_id)
      )
    `).catch(() => { });
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_att_rec_student ON "${schema}".attendance_records(student_id)`);

    // ── Faculty Punch Logs ─────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".faculty_punch_logs (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        faculty_id  UUID,
        punch_time  TIMESTAMPTZ  NOT NULL,
        punch_type  VARCHAR(10),
        device_id   VARCHAR(50),
        created_at  TIMESTAMPTZ  DEFAULT NOW()
      )
    `);

    // ── Logbook Activity Types ─────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".logbook_activity_types (
        id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        code          VARCHAR(50)  NOT NULL,
        name          VARCHAR(200) NOT NULL,
        subject_id    UUID,
        category      VARCHAR(50),
        max_required  INT          DEFAULT 1,
        activity_type VARCHAR(20),
        is_active     BOOLEAN      DEFAULT true
      )
    `).catch(() => { });

    // ── Logbook Entries ────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".logbook_entries (
        id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id        UUID,
        activity_type_id  UUID,
        faculty_id        UUID,
        entry_date        DATE         NOT NULL,
        description       TEXT,
        batch_year        INT,
        month_number      INT,
        year              INT,
        created_at        TIMESTAMPTZ  DEFAULT NOW(),
        updated_at        TIMESTAMPTZ  DEFAULT NOW()
      )
    `).catch(() => { });
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_lb_entry_student ON "${schema}".logbook_entries(student_id)`).catch(() => { });

    // ── Logbook Verifications ──────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".logbook_verifications (
        id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        entry_id      UUID,
        verifier_id   UUID        NOT NULL,
        verifier_role VARCHAR(50),
        status        VARCHAR(20)  DEFAULT 'PENDING',
        verified_at   TIMESTAMPTZ,
        remarks       TEXT,
        created_at    TIMESTAMPTZ  DEFAULT NOW()
      )
    `).catch(() => { });

    // ── Examination Papers ─────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".examination_papers (
        id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        code           VARCHAR(50)  UNIQUE NOT NULL,
        name           VARCHAR(200) NOT NULL,
        subject_id     UUID,
        batch_id       UUID,
        exam_date      DATE,
        max_marks      NUMERIC(6,2),
        passing_marks  NUMERIC(6,2),
        type           VARCHAR(50),
        duration_minutes INT       DEFAULT 60,
        sections       JSONB       DEFAULT '[]'::jsonb,
        is_active      BOOLEAN     DEFAULT true,
        created_at     TIMESTAMPTZ  DEFAULT NOW(),
        updated_at     TIMESTAMPTZ  DEFAULT NOW()
      )
    `).catch(() => { });

    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS duration_minutes INT DEFAULT 60;`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS sections JSONB DEFAULT '[]'::jsonb;`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'DRAFT';`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS department_id UUID;`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS semester VARCHAR(50);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS section VARCHAR(50);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS academic_year VARCHAR(50);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS version INT DEFAULT 1;`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS hod_remarks TEXT;`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS question_remarks JSONB DEFAULT '{}'::jsonb;`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS created_by UUID;`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS faculty_id UUID;`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS paper_set VARCHAR(50) DEFAULT 'Set A';`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS target_sections JSONB DEFAULT '["All"]'::jsonb;`).catch(() => { });

    // ── Examination Competencies ───────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".examination_competencies (
        id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        paper_id         UUID,
        code             VARCHAR(50),
        name             VARCHAR(200),
        max_marks        NUMERIC(6,2),
        weight_percentage NUMERIC(5,2)
      )
    `).catch(() => { });

    // ── Student Results ────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_results (
        id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id      UUID,
        paper_id        UUID,
        marks_obtained  NUMERIC(6,2),
        is_pass         BOOLEAN,
        attempt_number  INT          DEFAULT 1,
        entered_by      UUID,
        created_at      TIMESTAMPTZ  DEFAULT NOW(),
        UNIQUE(student_id, paper_id, attempt_number)
      )
    `).catch(() => { });
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_results_student ON "${schema}".student_results(student_id)`).catch(() => { });
    await runner.query(`DO $$ BEGIN CREATE UNIQUE INDEX IF NOT EXISTS uq_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_res_stud_paper_att ON "${schema}".student_results(student_id, paper_id, attempt_number); EXCEPTION WHEN OTHERS THEN NULL; END $$;`).catch(() => { });

    await runner.query(`ALTER TABLE "${schema}".student_results ADD COLUMN IF NOT EXISTS question_marks JSONB DEFAULT '{}'::jsonb;`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".student_results ADD COLUMN IF NOT EXISTS sub_part_marks JSONB DEFAULT '{}'::jsonb;`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".student_results ADD COLUMN IF NOT EXISTS practical_mark NUMERIC(6,2) DEFAULT 0;`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".student_results ADD COLUMN IF NOT EXISTS eval_status VARCHAR(50) DEFAULT 'EVALUATED';`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".student_results ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();`).catch(() => { });

    // ── Timetable Drafts (HOD Workflow) ──────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".timetable_drafts (
        id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
        title          VARCHAR(255) NOT NULL,
        department_id  UUID,
        batch_id       UUID,
        semester       VARCHAR(50),
        academic_year  VARCHAR(50),
        slots          JSONB        DEFAULT '[]'::jsonb,
        status         VARCHAR(50)  DEFAULT 'DRAFT',
        notes          TEXT,
        hod_remarks    TEXT,
        created_by     UUID,
        created_at     TIMESTAMPTZ  DEFAULT NOW(),
        updated_at     TIMESTAMPTZ  DEFAULT NOW()
      )
    `).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS hod_remarks TEXT;`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS status VARCHAR(50) DEFAULT 'DRAFT';`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);`).catch(() => { });
    await runner.query(`ALTER TABLE "${schema}".timetable_drafts ADD COLUMN IF NOT EXISTS section VARCHAR(50);`).catch(() => { });

    // ── Competency Results ─────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_competency_results (
        id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id      UUID,
        competency_id   UUID,
        marks_obtained  NUMERIC(6,2)
      )
    `).catch(() => { });

    // ── Question Bank ──────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".question_bank (
        id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        college_id         UUID,
        department_id      UUID,
        subject_id         UUID,
        professional_phase VARCHAR(100),
        topic              VARCHAR(250),
        mode               VARCHAR(20)  NOT NULL,
        question_text      TEXT        NOT NULL,
        option_a           TEXT,
        option_b           TEXT,
        option_c           TEXT,
        option_d           TEXT,
        correct_option     VARCHAR(20),
        difficulty_level   VARCHAR(20)  DEFAULT 'Medium',
        competency_code    VARCHAR(100),
        has_sub_questions  BOOLEAN      DEFAULT false,
        sub_questions      JSONB        DEFAULT '[]'::jsonb,
        max_marks          NUMERIC(5,2) DEFAULT 1.00,
        image_url          TEXT,
        created_by         UUID,
        subtopic_id        UUID,
        subtopic_name      VARCHAR(255),
        unit_id            UUID,
        unit_name          VARCHAR(255),
        topic_id           UUID,
        topic_code         VARCHAR(100),
        competency_id      UUID,
        colg_cd            VARCHAR(50),
        course_cd          VARCHAR(50),
        branch_cd          VARCHAR(50),
        batch_cd           VARCHAR(50),
        semester           VARCHAR(50),
        section            VARCHAR(50),
        unit_code          VARCHAR(100),
        sub_topic_code     VARCHAR(100),
        is_active          BOOLEAN      DEFAULT true,
        created_at         TIMESTAMPTZ  DEFAULT NOW()
      )
    `).catch(() => { });
    await runner.query(`
      DO $$ BEGIN
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS topic VARCHAR(250);
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS semester VARCHAR(50);
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS section VARCHAR(50);
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS unit_code VARCHAR(100);
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS sub_topic_code VARCHAR(100);
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS image_url TEXT;
        ALTER TABLE "${schema}".question_bank ALTER COLUMN image_url TYPE TEXT;
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS created_by UUID;
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS subtopic_id UUID;
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS subtopic_name VARCHAR(255);
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS unit_id UUID;
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS unit_name VARCHAR(255);
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS topic_id UUID;
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS topic_code VARCHAR(100);
        ALTER TABLE "${schema}".question_bank ADD COLUMN IF NOT EXISTS competency_id UUID;
        ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS paper_set VARCHAR(50) DEFAULT 'Set A';
        ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS target_sections JSONB DEFAULT '["All"]'::jsonb;
        ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS dqac_remarks TEXT;
        ALTER TABLE "${schema}".examination_papers ADD COLUMN IF NOT EXISTS dqac_status VARCHAR(50);
      EXCEPTION WHEN OTHERS THEN NULL; END $$;
    `).catch(() => { });

    // ── Timetable Slots ────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".timetable_slots (
        id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        faculty_id      UUID,
        subject_id      UUID,
        department_id   UUID,
        batch_id        UUID,
        day_of_week     INT          NOT NULL,
        start_time      TIME         NOT NULL,
        end_time        TIME         NOT NULL,
        room            VARCHAR(50),
        slot_type       VARCHAR(50),
        effective_from  DATE,
        effective_until DATE,
        group_name      VARCHAR(100),
        topic           VARCHAR(255),
        competency_codes VARCHAR(255)
      )
    `).catch(() => { });

    // ── Leave Types ────────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".leave_types (
        id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        code              VARCHAR(20)  UNIQUE NOT NULL,
        name              VARCHAR(100) NOT NULL,
        max_days_per_year INT          DEFAULT 0
      )
    `).catch(() => { });

    // ── Leave Applications ─────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".leave_applications (
        id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        faculty_id      UUID,
        leave_type_id   UUID,
        from_date       DATE         NOT NULL,
        to_date         DATE         NOT NULL,
        reason          TEXT,
        status          VARCHAR(20)  DEFAULT 'PENDING',
        approved_by     UUID,
        applied_at      TIMESTAMPTZ  DEFAULT NOW(),
        actioned_at     TIMESTAMPTZ
      )
    `).catch(() => { });

    // ── Salary Records ─────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".salary_records (
        id                  UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        faculty_id          UUID,
        month               INT          NOT NULL,
        year                INT          NOT NULL,
        basic               NUMERIC(10,2),
        da                  NUMERIC(10,2),
        hra                 NUMERIC(10,2),
        other_allowances    NUMERIC(10,2),
        pf_deduction        NUMERIC(10,2),
        tax_deduction       NUMERIC(10,2),
        net_salary          NUMERIC(10,2),
        created_at          TIMESTAMPTZ  DEFAULT NOW(),
        UNIQUE(faculty_id, month, year)
      )
    `);

    // ── Library Books ──────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".library_books (
        id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        title             TEXT        NOT NULL,
        author            TEXT,
        isbn              VARCHAR(100),
        category          VARCHAR(200),
        publisher         TEXT,
        copies_total      INT          DEFAULT 1,
        copies_available  INT          DEFAULT 1,
        cover_url         TEXT,
        is_ebook          BOOLEAN      DEFAULT false,
        ebook_s3_key      TEXT,
        is_active         BOOLEAN      DEFAULT true,
        ttl_id            VARCHAR(100),
        titleid           VARCHAR(100),
        pdf_url           TEXT,
        external_link     TEXT,
        raw_cover         TEXT,
        raw_pdf           TEXT,
        raw_link          TEXT,
        colg_cd           VARCHAR(20)  DEFAULT '1',
        has_digital_media BOOLEAN      DEFAULT false,
        created_at        TIMESTAMPTZ  DEFAULT NOW(),
        updated_at        TIMESTAMPTZ  DEFAULT NOW()
      )
    `);
    await runner.query(`
      ALTER TABLE "${schema}".library_books ALTER COLUMN title TYPE TEXT;
      ALTER TABLE "${schema}".library_books ALTER COLUMN author TYPE TEXT;
      ALTER TABLE "${schema}".library_books ALTER COLUMN publisher TYPE TEXT;
      ALTER TABLE "${schema}".library_books ALTER COLUMN isbn TYPE VARCHAR(100);
      ALTER TABLE "${schema}".library_books ADD COLUMN IF NOT EXISTS ttl_id VARCHAR(100);
      ALTER TABLE "${schema}".library_books ADD COLUMN IF NOT EXISTS titleid VARCHAR(100);
      ALTER TABLE "${schema}".library_books ADD COLUMN IF NOT EXISTS pdf_url TEXT;
      ALTER TABLE "${schema}".library_books ADD COLUMN IF NOT EXISTS external_link TEXT;
      ALTER TABLE "${schema}".library_books ADD COLUMN IF NOT EXISTS raw_cover TEXT;
      ALTER TABLE "${schema}".library_books ADD COLUMN IF NOT EXISTS raw_pdf TEXT;
      ALTER TABLE "${schema}".library_books ADD COLUMN IF NOT EXISTS raw_link TEXT;
      ALTER TABLE "${schema}".library_books ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(20) DEFAULT '1';
      ALTER TABLE "${schema}".library_books ADD COLUMN IF NOT EXISTS has_digital_media BOOLEAN DEFAULT false;
      ALTER TABLE "${schema}".library_books ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
      ALTER TABLE "${schema}".library_books ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint 
          WHERE conname = 'uq_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_library_books_ttl_id'
            AND connamespace = '${schema}'::regnamespace
        ) THEN
          ALTER TABLE "${schema}".library_books 
          ADD CONSTRAINT "uq_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_library_books_ttl_id" UNIQUE (ttl_id);
        END IF;
      END $$;
      CREATE INDEX IF NOT EXISTS "idx_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_library_books_digital"
        ON "${schema}".library_books (has_digital_media, is_active);
    `).catch(() => { });

    // ── Library Circulation ────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".library_circulation (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        book_id     UUID,
        student_id  UUID,
        issued_at   TIMESTAMPTZ  DEFAULT NOW(),
        due_date    DATE,
        returned_at TIMESTAMPTZ,
        fine_amount NUMERIC(8,2) DEFAULT 0
      )
    `).catch(() => { });

    // ── Chat Groups ────────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".chat_groups (
        id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        name          VARCHAR(200) NOT NULL,
        batch_id      UUID,
        department_id UUID,
        created_by    UUID,
        created_at    TIMESTAMPTZ  DEFAULT NOW()
      )
    `).catch(() => { });

    // ── Chat Messages ──────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".chat_messages (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        group_id    UUID,
        sender_id   UUID,
        content     TEXT,
        file_url    TEXT,
        file_type   VARCHAR(50),
        sent_at     TIMESTAMPTZ  DEFAULT NOW(),
        is_deleted  BOOLEAN      DEFAULT false
      )
    `).catch(() => { });
    await runner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = '${schema}' AND table_name = 'chat_messages' AND column_name = 'chat_group_id')
           AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = '${schema}' AND table_name = 'chat_messages' AND column_name = 'created_at') THEN
          CREATE INDEX IF NOT EXISTS "idx_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_cm_g" ON "${schema}".chat_messages(chat_group_id, created_at DESC);
        ELSIF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = '${schema}' AND table_name = 'chat_messages' AND column_name = 'group_id')
              AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = '${schema}' AND table_name = 'chat_messages' AND column_name = 'sent_at') THEN
          CREATE INDEX IF NOT EXISTS "idx_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_cm_g" ON "${schema}".chat_messages(group_id, sent_at DESC);
        END IF;
      END $$;
    `).catch(() => { });

    // ── Notifications ──────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".notifications (
        id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        recipient_id  UUID,
        title         VARCHAR(200) NOT NULL,
        body          TEXT,
        type          VARCHAR(50),
        is_read       BOOLEAN      DEFAULT false,
        created_at    TIMESTAMPTZ  DEFAULT NOW()
      )
    `).catch(() => { });
    await runner.query(`CREATE INDEX IF NOT EXISTS idx_notif_recipient ON "${schema}".notifications(recipient_id, is_read, created_at DESC)`).catch(() => { });

    // ── Fee Structure ──────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".fees_structure (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        course_cd   VARCHAR(20),
        batch_id    UUID,
        fee_type    VARCHAR(100),
        amount      NUMERIC(10,2),
        due_date    DATE,
        is_active   BOOLEAN      DEFAULT true
      )
    `).catch(() => { });

    // ── Student Fee Records ────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_fee_records (
        id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id        UUID,
        fee_structure_id  UUID,
        amount_paid       NUMERIC(10,2),
        payment_date      DATE,
        payment_mode      VARCHAR(50),
        receipt_no        VARCHAR(100) UNIQUE,
        created_at        TIMESTAMPTZ  DEFAULT NOW()
      )
    `).catch(() => { });

    // ── Hostel Blocks ──────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".hostel_blocks (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        name        VARCHAR(100) NOT NULL,
        type        VARCHAR(20),
        warden_id   UUID,
        total_rooms INT
      )
    `).catch(() => { });

    // ── Hostel Rooms ───────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".hostel_rooms (
        id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        block_id    UUID,
        room_number VARCHAR(20)  NOT NULL,
        capacity    INT          DEFAULT 2,
        occupied    INT          DEFAULT 0,
        room_type   VARCHAR(20)
      )
    `).catch(() => { });

    // ── Hostel Allotments ──────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".hostel_allotments (
        id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id     UUID,
        room_id        UUID,
        allotted_from  DATE,
        allotted_until DATE,
        is_active      BOOLEAN      DEFAULT true
      )
    `).catch(() => { });

    // ── Courses ────────────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".courses (
        id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        code               VARCHAR(30) UNIQUE NOT NULL,
        name               VARCHAR(200) NOT NULL,
        degree_level       VARCHAR(50) DEFAULT 'UG',
        duration_years     INT         DEFAULT 5,
        professional_phase VARCHAR(100) DEFAULT '1st Professional (Phase I)',
        is_active          BOOLEAN     DEFAULT true,
        created_at         TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // ── Academic Sessions ──────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".academic_sessions (
        id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        code         VARCHAR(50),
        session_cd   VARCHAR(50),
        colg_cd      VARCHAR(50)  DEFAULT '1',
        name         VARCHAR(100) NOT NULL,
        start_date   DATE         NOT NULL,
        end_date     DATE         NOT NULL,
        is_current   BOOLEAN      DEFAULT false,
        is_active    BOOLEAN      DEFAULT true,
        created_at   TIMESTAMPTZ  DEFAULT NOW()
      );
      ALTER TABLE "${schema}".academic_sessions ADD COLUMN IF NOT EXISTS code VARCHAR(50);
      ALTER TABLE "${schema}".academic_sessions ADD COLUMN IF NOT EXISTS session_cd VARCHAR(50);
      ALTER TABLE "${schema}".academic_sessions ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50) DEFAULT '1';
    `);

    // ── Professional Linkers ───────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".professional_linkers (
        id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        code               VARCHAR(50) NOT NULL,
        name               VARCHAR(200) NOT NULL,
        course_cd          VARCHAR(50),
        professional_phase VARCHAR(100),
        academic_session   VARCHAR(100),
        description        TEXT,
        is_active          BOOLEAN     DEFAULT true,
        created_at         TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // ── Topic Master ───────────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".topics (
        id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        subject_id        UUID,
        subject_code      VARCHAR(50),
        unit_id           UUID,
        unit_code         VARCHAR(50),
        linker_id         UUID,
        course_cd         VARCHAR(50),
        branch_cd         VARCHAR(50),
        batch_year        VARCHAR(20),
        bloom_level       VARCHAR(50) DEFAULT 'KL-2 (Understand)',
        code              VARCHAR(50) NOT NULL,
        name              VARCHAR(200) NOT NULL,
        description       TEXT,
        hours             INT         DEFAULT 1,
        learning_method   VARCHAR(100),
        assessment_method VARCHAR(100),
        is_active         BOOLEAN     DEFAULT true,
        created_at        TIMESTAMPTZ DEFAULT NOW(),
        updated_at        TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // ── Competency Master ──────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".competencies (
        id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        subject_id        UUID,
        subject_code      VARCHAR(50),
        unit_id           UUID,
        unit_code         VARCHAR(50),
        topic_id          UUID,
        topic_code        VARCHAR(50),
        linker_id         UUID,
        course_cd         VARCHAR(50),
        branch_cd         VARCHAR(50),
        batch_year        VARCHAR(20),
        bloom_level       VARCHAR(50) DEFAULT 'KL-2 (Understand)',
        code              VARCHAR(50) NOT NULL,
        name              VARCHAR(200),
        description       TEXT        NOT NULL,
        domain            VARCHAR(50) DEFAULT 'Knowledge',
        level             VARCHAR(50) DEFAULT 'Knows How',
        learning_method   VARCHAR(100),
        assessment_method VARCHAR(100),
        is_core           BOOLEAN     DEFAULT true,
        is_active         BOOLEAN     DEFAULT true,
        created_at        TIMESTAMPTZ DEFAULT NOW(),
        updated_at        TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // ── Professional Phases ────────────────────────────────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".professional_phases (
        id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        college_id       VARCHAR(50),
        course_cd        VARCHAR(50) DEFAULT 'MBBS',
        name             VARCHAR(200) NOT NULL,
        phase_order      INT         DEFAULT 1,
        academic_system  VARCHAR(50) DEFAULT 'professional',
        is_active        BOOLEAN     DEFAULT true,
        created_at       TIMESTAMPTZ DEFAULT NOW()
      )
    `);

    // ── Student Phase Progressions (Promotion History) ─────────────────────
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".student_phase_progressions (
        id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id       UUID,
        batch_id         VARCHAR(50),
        from_phase_id    VARCHAR(50),
        from_phase_name  VARCHAR(200),
        to_phase_id      VARCHAR(50),
        to_phase_name    VARCHAR(200),
        academic_year    VARCHAR(50),
        is_active        BOOLEAN     DEFAULT true,
        promoted_at      TIMESTAMPTZ DEFAULT NOW()
      )
    `).catch(() => { });

    await runner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM information_schema.table_constraints 
          WHERE table_schema = '${schema}' AND table_name = 'student_phase_progressions' AND constraint_type = 'FOREIGN KEY'
        ) THEN
          ALTER TABLE "${schema}".student_phase_progressions 
          ADD CONSTRAINT "fk_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_spp_student" FOREIGN KEY (student_id) REFERENCES "${schema}".students(id) ON DELETE CASCADE;
        END IF;
      END $$;
    `).catch(() => { });

    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".lessons (
        id SERIAL PRIMARY KEY,
        colg_cd VARCHAR(20) NOT NULL,
        course_cd VARCHAR(20) NOT NULL,
        branch_cd VARCHAR(20) NOT NULL,
        batch_cd VARCHAR(20) NOT NULL,
        sem_cd VARCHAR(20) NOT NULL,
        subject_id VARCHAR(100),
        unit_id VARCHAR(100),
        topic_id VARCHAR(100),
        subtopic_id VARCHAR(100),
        empid VARCHAR(50) NOT NULL,
        faculty_name VARCHAR(150),
        title VARCHAR(255) NOT NULL,
        description TEXT,
        file_name VARCHAR(255) NOT NULL,
        file_type VARCHAR(100) NOT NULL,
        file_size BIGINT NOT NULL,
        file_path VARCHAR(500) NOT NULL,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_lessons_academic ON "${schema}".lessons(colg_cd, course_cd, branch_cd, batch_cd, sem_cd);
      CREATE INDEX IF NOT EXISTS idx_lessons_faculty ON "${schema}".lessons(empid);

      -- ── Placement Drives (Batch Import & Tracking) ───────────────────────────
      CREATE TABLE IF NOT EXISTS "${schema}".placement_drives (
        id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        title             VARCHAR(255) NOT NULL,
        imported_by       VARCHAR(100),
        source_file_name  VARCHAR(255),
        imported_at       TIMESTAMPTZ DEFAULT NOW(),
        status            VARCHAR(50) DEFAULT 'upcoming',
        created_at        TIMESTAMPTZ DEFAULT NOW(),
        updated_at        TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS "${schema}".drive_companies (
        id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        drive_id            UUID,
        company_name        VARCHAR(255) NOT NULL,
        role                VARCHAR(255),
        package_min         NUMERIC(10,2),
        package_max         NUMERIC(10,2),
        package_ctc         VARCHAR(100),
        eligible_branches   TEXT[] DEFAULT '{}',
        eligible_batches    TEXT[] DEFAULT '{}',
        drive_date          DATE,
        deadline_date       DATE,
        logo_url            VARCHAR(500),
        description         TEXT,
        extra_fields        JSONB DEFAULT '{}'::jsonb,
        status              VARCHAR(50) DEFAULT 'active',
        created_at          TIMESTAMPTZ DEFAULT NOW(),
        updated_at          TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS "${schema}".drive_applications (
        id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        drive_company_id    UUID,
        student_id          VARCHAR(100),
        student_reg_no      VARCHAR(100),
        student_name        VARCHAR(255),
        branch_cd           VARCHAR(100),
        batch_cd            VARCHAR(100),
        resume_link         VARCHAR(500),
        status              VARCHAR(50) DEFAULT 'applied',
        offer_package       NUMERIC(10,2),
        applied_at          TIMESTAMPTZ DEFAULT NOW(),
        updated_at          TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE INDEX IF NOT EXISTS idx_drive_apps_company ON "${schema}".drive_applications(drive_company_id);
      CREATE INDEX IF NOT EXISTS idx_drive_apps_student ON "${schema}".drive_applications(student_reg_no);

      -- ── Internship Programs, Applications & Digital Certificates ────────────
      CREATE TABLE IF NOT EXISTS "${schema}".internship_programs (
        id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        title                 VARCHAR(255) NOT NULL,
        category              VARCHAR(50) NOT NULL,
        duration              VARCHAR(50) NOT NULL,
        fee_type              VARCHAR(20) NOT NULL DEFAULT 'FREE',
        fee_amount            NUMERIC(10,2) DEFAULT 0,
        description           TEXT,
        seats_available       INT DEFAULT 50,
        application_deadline  DATE,
        published_by          VARCHAR(100),
        status                VARCHAR(50) DEFAULT 'published',
        created_at            TIMESTAMPTZ DEFAULT NOW(),
        updated_at            TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS "${schema}".internship_applications (
        id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        program_id          UUID,
        student_id          VARCHAR(100),
        student_reg_no      VARCHAR(100),
        student_name        VARCHAR(255),
        course_cd           VARCHAR(100),
        batch_cd            VARCHAR(100),
        applied_at          TIMESTAMPTZ DEFAULT NOW(),
        status              VARCHAR(50) DEFAULT 'applied',
        locked              BOOLEAN DEFAULT false,
        payment_status      VARCHAR(50) DEFAULT 'not_required',
        completed_at        TIMESTAMPTZ,
        remarks             TEXT,
        created_at          TIMESTAMPTZ DEFAULT NOW(),
        updated_at          TIMESTAMPTZ DEFAULT NOW()
      );

      CREATE TABLE IF NOT EXISTS "${schema}".certificates (
        id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        application_id      UUID,
        certificate_no      VARCHAR(100) UNIQUE NOT NULL,
        internship_name     VARCHAR(255) NOT NULL,
        applicant_name      VARCHAR(255) NOT NULL,
        course              VARCHAR(100),
        batch               VARCHAR(100),
        issued_date         DATE DEFAULT CURRENT_DATE,
        approved_by         VARCHAR(255) DEFAULT 'Prof. (Dr.) Prabhakar Gupta',
        pdf_url             VARCHAR(500),
        created_at          TIMESTAMPTZ DEFAULT NOW()
      );
    `);

    await this.ensureMedicalLogbookTables(runner, schema);

    this.logger.log(`All tables created in schema: ${schema}`);
  }

  public async ensureMedicalLogbookTables(runner: QueryRunner, schema: string): Promise<void> {
    // 1. Medical Activity Types Master
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".medical_activity_types (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        code VARCHAR(50) UNIQUE NOT NULL,
        name VARCHAR(100) NOT NULL,
        description TEXT,
        sort_order INT DEFAULT 0,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_med_act_types_code ON "${schema}".medical_activity_types(code);
    `).catch(() => {});

    // Seed default activity types if empty
    try {
      const existingTypes = await runner.query(`SELECT id FROM "${schema}".medical_activity_types LIMIT 1`).catch(() => []);
      if (existingTypes.length === 0) {
        await runner.query(`
          INSERT INTO "${schema}".medical_activity_types (code, name, description, sort_order) VALUES
            ('PRACTICAL', 'Practical', 'Standard Laboratory and Clinical Practicals', 1),
            ('LAB', 'Lab', 'Laboratory Investigation and Testing', 2),
            ('CERTIFICATE', 'Certificate', 'Certification Modules and Skill Assessments', 3),
            ('SKILLS', 'Skills', 'Clinical Skills and Simulation Training', 4),
            ('AETCOM', 'AETCOM', 'Attitude, Ethics and Communication Module', 5),
            ('VERTICAL_INT', 'Vertical Integration', 'Inter-departmental and Clinical Correlation', 6),
            ('ORIENTATION', 'Orientation', 'Foundation Course and Institutional Orientation', 7)
          ON CONFLICT (code) DO NOTHING;
        `).catch(() => {});
      }
    } catch (e) {}

    // 2. Status Rubrics Master (F / M / C)
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".medical_logbook_status_rubrics (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        code VARCHAR(20) UNIQUE NOT NULL,
        label VARCHAR(100) NOT NULL,
        description TEXT,
        sort_order INT DEFAULT 0,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_med_rubrics_code ON "${schema}".medical_logbook_status_rubrics(code);
    `).catch(() => {});

    // Seed default status rubrics if empty
    try {
      const existingRubrics = await runner.query(`SELECT id FROM "${schema}".medical_logbook_status_rubrics LIMIT 1`).catch(() => []);
      if (existingRubrics.length === 0) {
        await runner.query(`
          INSERT INTO "${schema}".medical_logbook_status_rubrics (code, label, description, sort_order) VALUES
            ('C', 'Competent / Completed', 'Student has met competency criteria and completed the task successfully', 1),
            ('M', 'Meets Expectations / Moderate', 'Student has completed task with moderate proficiency', 2),
            ('F', 'Follow-up Needed / Facilitated', 'Student requires remediation or repeated demonstration', 3)
          ON CONFLICT (code) DO NOTHING;
        `).catch(() => {});
      }
    } catch (e) {}

    // 3. Activity Master
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".medical_activity_master (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        course_id VARCHAR(50),
        branch_id VARCHAR(50),
        batch_id VARCHAR(50),
        professional_year_id VARCHAR(50),
        cbme_year_id VARCHAR(50),
        subject_id VARCHAR(50),
        unit_id VARCHAR(50),
        topic_id VARCHAR(50),
        competency_id VARCHAR(50),
        activity_name TEXT NOT NULL,
        activity_type_id UUID,
        activity_type_code VARCHAR(50),
        is_active BOOLEAN DEFAULT true,
        created_by VARCHAR(100),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_by VARCHAR(100),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_med_act_master_comp ON "${schema}".medical_activity_master(competency_id);
      CREATE INDEX IF NOT EXISTS idx_med_act_master_prof ON "${schema}".medical_activity_master(professional_year_id);
      CREATE INDEX IF NOT EXISTS idx_med_act_master_subj ON "${schema}".medical_activity_master(subject_id);
      CREATE INDEX IF NOT EXISTS idx_med_act_master_act ON "${schema}".medical_activity_master(is_active);
    `).catch(() => {});

    // 4. Seminar Master
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".medical_seminar_master (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        course_id VARCHAR(50),
        branch_id VARCHAR(50),
        batch_id VARCHAR(50),
        professional_year_id VARCHAR(50),
        cbme_year_id VARCHAR(50),
        subject_id VARCHAR(50),
        unit_id VARCHAR(50),
        topic_id VARCHAR(50),
        competency_id VARCHAR(50),
        category VARCHAR(100) NOT NULL,
        title VARCHAR(300) NOT NULL,
        seminar_date DATE,
        venue VARCHAR(200),
        presenter_name VARCHAR(200),
        remarks TEXT,
        is_active BOOLEAN DEFAULT true,
        created_by VARCHAR(100),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_by VARCHAR(100),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_med_sem_master_cat ON "${schema}".medical_seminar_master(category);
      CREATE INDEX IF NOT EXISTS idx_med_sem_master_prof ON "${schema}".medical_seminar_master(professional_year_id);
      CREATE INDEX IF NOT EXISTS idx_med_sem_master_act ON "${schema}".medical_seminar_master(is_active);
    `).catch(() => {});

    // 5. Logbook Sessions (UG & PG)
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".medical_logbook_sessions (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        activity_master_id UUID,
        activity_type_id UUID,
        session_date DATE NOT NULL,
        group_id VARCHAR(50),
        group_name VARCHAR(100),
        professional_year_id VARCHAR(50),
        subject_id VARCHAR(50),
        program_level VARCHAR(10) DEFAULT 'UG',
        metadata JSONB DEFAULT '{}',
        created_by VARCHAR(100),
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_med_log_sess_date ON "${schema}".medical_logbook_sessions(session_date);
      CREATE INDEX IF NOT EXISTS idx_med_log_sess_group ON "${schema}".medical_logbook_sessions(group_id);
      CREATE INDEX IF NOT EXISTS idx_med_log_sess_prof ON "${schema}".medical_logbook_sessions(professional_year_id);
      CREATE INDEX IF NOT EXISTS idx_med_log_sess_prog ON "${schema}".medical_logbook_sessions(program_level);
    `).catch(() => {});

    // 6. Logbook Student Records (UG)
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".medical_logbook_student_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        session_id UUID NOT NULL,
        student_id VARCHAR(100) NOT NULL,
        rollno VARCHAR(50),
        student_name VARCHAR(255),
        status_code VARCHAR(20) DEFAULT 'C',
        remarks TEXT,
        score NUMERIC(5,2),
        record_status VARCHAR(20) DEFAULT 'Pending',
        verified_by VARCHAR(100),
        verified_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW(),
        CONSTRAINT uq_session_student UNIQUE (session_id, student_id)
      );
      CREATE INDEX IF NOT EXISTS idx_med_log_rec_sess ON "${schema}".medical_logbook_student_records(session_id);
      CREATE INDEX IF NOT EXISTS idx_med_log_rec_stu ON "${schema}".medical_logbook_student_records(student_id);
      CREATE INDEX IF NOT EXISTS idx_med_log_rec_stat ON "${schema}".medical_logbook_student_records(record_status);
    `).catch(() => {});

    // 7. PG Logbook Records (Distinct Post-Graduate Tracking)
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".medical_pg_logbook_records (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id VARCHAR(100),
        student_name VARCHAR(255),
        rollno VARCHAR(50),
        pg_year VARCHAR(20) DEFAULT 'JR-1',
        department_id VARCHAR(50),
        category VARCHAR(100) NOT NULL,
        title VARCHAR(300) NOT NULL,
        case_date DATE NOT NULL,
        patient_details VARCHAR(255),
        procedure_type VARCHAR(100),
        faculty_id VARCHAR(50),
        faculty_name VARCHAR(200),
        score NUMERIC(5,2),
        remarks TEXT,
        record_status VARCHAR(20) DEFAULT 'Pending',
        verified_by VARCHAR(100),
        verified_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_med_pg_rec_year ON "${schema}".medical_pg_logbook_records(pg_year);
      CREATE INDEX IF NOT EXISTS idx_med_pg_rec_cat ON "${schema}".medical_pg_logbook_records(category);
      CREATE INDEX IF NOT EXISTS idx_med_pg_rec_stat ON "${schema}".medical_pg_logbook_records(record_status);
      CREATE INDEX IF NOT EXISTS idx_med_pg_rec_stu ON "${schema}".medical_pg_logbook_records(student_id);
    `).catch(() => {});
  }


  public async ensureAttendanceAndAcademicPolicyTables(runner: QueryRunner, schema: string): Promise<void> {
    // 1. Extend professional_phases (supports MBBS 12/18 mo phases, Pharmacy, Engineering year systems)
    await runner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'professional_phases') THEN
          ALTER TABLE "${schema}".professional_phases ADD COLUMN IF NOT EXISTS duration_months INT DEFAULT 12;
          ALTER TABLE "${schema}".professional_phases ADD COLUMN IF NOT EXISTS start_date DATE;
          ALTER TABLE "${schema}".professional_phases ADD COLUMN IF NOT EXISTS end_date DATE;
          ALTER TABLE "${schema}".professional_phases ADD COLUMN IF NOT EXISTS phase_code VARCHAR(50);
        END IF;
      EXCEPTION WHEN OTHERS THEN NULL; END $$;
    `).catch(() => {});

    // 2. Extend subjects with attendance_status flag ('NO_LONGITUDINAL', 'IS_LONGITUDINAL', 'COMBINED')
    await runner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'subjects') THEN
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS attendance_status VARCHAR(30) DEFAULT 'NO_LONGITUDINAL';
        END IF;
      EXCEPTION WHEN OTHERS THEN NULL; END $$;
    `).catch(() => {});

    // 3. Subject Merge Mappings (Per-phase / semester / academic hierarchy merge mapping)
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".subject_merge_mappings (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        phase_id VARCHAR(100),
        major_subject_id VARCHAR(100) NOT NULL,
        child_subject_id VARCHAR(100) NOT NULL,
        merge_mode VARCHAR(20) NOT NULL DEFAULT 'COMBINE',
        colg_cd VARCHAR(50),
        course_cd VARCHAR(50),
        branch_cd VARCHAR(50),
        batch_cd VARCHAR(50),
        semester_cd VARCHAR(50),
        phase_cd VARCHAR(50),
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      ALTER TABLE "${schema}".subject_merge_mappings ALTER COLUMN phase_id DROP NOT NULL;
      ALTER TABLE "${schema}".subject_merge_mappings ALTER COLUMN major_subject_id TYPE VARCHAR(100);
      ALTER TABLE "${schema}".subject_merge_mappings ALTER COLUMN child_subject_id TYPE VARCHAR(100);
      ALTER TABLE "${schema}".subject_merge_mappings ALTER COLUMN phase_id TYPE VARCHAR(100);
      ALTER TABLE "${schema}".subject_merge_mappings ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);
      ALTER TABLE "${schema}".subject_merge_mappings ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
      ALTER TABLE "${schema}".subject_merge_mappings ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
      ALTER TABLE "${schema}".subject_merge_mappings ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);
      ALTER TABLE "${schema}".subject_merge_mappings ADD COLUMN IF NOT EXISTS semester_cd VARCHAR(50);
      ALTER TABLE "${schema}".subject_merge_mappings ADD COLUMN IF NOT EXISTS phase_cd VARCHAR(50);
      ALTER TABLE "${schema}".subject_merge_mappings ADD COLUMN IF NOT EXISTS sec_cd VARCHAR(50);
      ALTER TABLE "${schema}".subject_merge_mappings ADD COLUMN IF NOT EXISTS child_batch_cd VARCHAR(50);
      ALTER TABLE "${schema}".subject_merge_mappings ADD COLUMN IF NOT EXISTS child_semester_cd VARCHAR(50);
      ALTER TABLE "${schema}".subject_merge_mappings ADD COLUMN IF NOT EXISTS child_sec_cd VARCHAR(50);

      CREATE INDEX IF NOT EXISTS idx_sub_merge_phase ON "${schema}".subject_merge_mappings(phase_id);
      CREATE INDEX IF NOT EXISTS idx_sub_merge_major ON "${schema}".subject_merge_mappings(major_subject_id);
      CREATE INDEX IF NOT EXISTS idx_sub_merge_child ON "${schema}".subject_merge_mappings(child_subject_id);
      CREATE INDEX IF NOT EXISTS idx_sub_merge_colg ON "${schema}".subject_merge_mappings(colg_cd);
      CREATE INDEX IF NOT EXISTS idx_sub_merge_course ON "${schema}".subject_merge_mappings(course_cd);
      CREATE INDEX IF NOT EXISTS idx_sub_merge_branch ON "${schema}".subject_merge_mappings(branch_cd);
      CREATE INDEX IF NOT EXISTS idx_sub_merge_batch ON "${schema}".subject_merge_mappings(batch_cd);
      CREATE INDEX IF NOT EXISTS idx_sub_merge_sem ON "${schema}".subject_merge_mappings(semester_cd);
    `).catch(() => {});

    // 4. Sections Master (Batch Sections 1..10 scoped by College -> Course -> Branch -> Batch -> Semester/Phase)
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".sections (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        college_id UUID,
        course_id UUID,
        department_id UUID,
        batch_id UUID NOT NULL,
        phase_id UUID,
        semester VARCHAR(50),
        code VARCHAR(20) NOT NULL,
        name VARCHAR(100) NOT NULL,
        capacity INT DEFAULT 60,
        is_default BOOLEAN DEFAULT false,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      ALTER TABLE "${schema}".sections ADD COLUMN IF NOT EXISTS college_id UUID;
      ALTER TABLE "${schema}".sections ADD COLUMN IF NOT EXISTS course_id UUID;
      ALTER TABLE "${schema}".sections ADD COLUMN IF NOT EXISTS department_id UUID;
      ALTER TABLE "${schema}".sections ADD COLUMN IF NOT EXISTS phase_id UUID;
      ALTER TABLE "${schema}".sections ADD COLUMN IF NOT EXISTS semester VARCHAR(50);
      DROP INDEX IF EXISTS "${schema}".uq_batch_section_code_idx;
      DO $$ BEGIN
        CREATE UNIQUE INDEX IF NOT EXISTS uq_batch_dept_sem_section_code_idx
          ON "${schema}".sections (batch_id, COALESCE(department_id::text, ''), COALESCE(semester, ''), code);
      EXCEPTION WHEN OTHERS THEN NULL; END $$;
      CREATE INDEX IF NOT EXISTS idx_sections_batch ON "${schema}".sections(batch_id);
      CREATE INDEX IF NOT EXISTS idx_sections_dept ON "${schema}".sections(department_id);

      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'students') THEN
          ALTER TABLE "${schema}".students ADD COLUMN IF NOT EXISTS section_id UUID;
        END IF;
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'student_admissions') THEN
          ALTER TABLE "${schema}".student_admissions ADD COLUMN IF NOT EXISTS section_id UUID;
        END IF;
      EXCEPTION WHEN OTHERS THEN NULL; END $$;
    `).catch(() => {});

    // 5. Extend groups_master and create student_group_members (Practical, Clinical, Community groups)
    await runner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'groups_master') THEN
          ALTER TABLE "${schema}".groups_master ADD COLUMN IF NOT EXISTS group_type VARCHAR(30) DEFAULT 'PRACTICAL';
          ALTER TABLE "${schema}".groups_master ADD COLUMN IF NOT EXISTS subject_id UUID;
          ALTER TABLE "${schema}".groups_master ADD COLUMN IF NOT EXISTS phase_id UUID;
          ALTER TABLE "${schema}".groups_master ADD COLUMN IF NOT EXISTS semester VARCHAR(50);
          ALTER TABLE "${schema}".groups_master ADD COLUMN IF NOT EXISTS section_id UUID;
        END IF;
      EXCEPTION WHEN OTHERS THEN NULL; END $$;

      CREATE TABLE IF NOT EXISTS "${schema}".student_group_members (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID NOT NULL,
        group_id UUID NOT NULL,
        group_type VARCHAR(30) NOT NULL DEFAULT 'PRACTICAL',
        from_date DATE,
        to_date DATE,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_stud_grp_stud ON "${schema}".student_group_members(student_id);
      CREATE INDEX IF NOT EXISTS idx_stud_grp_grp ON "${schema}".student_group_members(group_id);
      CREATE INDEX IF NOT EXISTS idx_stud_grp_type ON "${schema}".student_group_members(group_type);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_stud_grp_unique ON "${schema}".student_group_members(student_id, group_id);
      CREATE INDEX IF NOT EXISTS idx_groups_master_subj ON "${schema}".groups_master(subject_id);
      CREATE INDEX IF NOT EXISTS idx_groups_master_phase ON "${schema}".groups_master(phase_id);
      CREATE INDEX IF NOT EXISTS idx_groups_master_section ON "${schema}".groups_master(section_id);
    `).catch(() => {});

    // 6. Clinical Posting Rotations (Groups rotating through departments with date bounds)
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".clinical_posting_rotations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        batch_id UUID NOT NULL,
        phase_id UUID,
        group_id UUID NOT NULL,
        department_id UUID NOT NULL,
        posting_name VARCHAR(200),
        start_date DATE NOT NULL,
        end_date DATE NOT NULL,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_clin_rot_batch ON "${schema}".clinical_posting_rotations(batch_id);
      CREATE INDEX IF NOT EXISTS idx_clin_rot_phase ON "${schema}".clinical_posting_rotations(phase_id);
      CREATE INDEX IF NOT EXISTS idx_clin_rot_grp ON "${schema}".clinical_posting_rotations(group_id);
      CREATE INDEX IF NOT EXISTS idx_clin_rot_dept ON "${schema}".clinical_posting_rotations(department_id);
      CREATE INDEX IF NOT EXISTS idx_clin_rot_dates ON "${schema}".clinical_posting_rotations(start_date, end_date);
    `).catch(() => {});

    // 7. Extend attendance_sessions, attendance_records, and timetable_slots
    await runner.query(`
      DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'attendance_sessions') THEN
          ALTER TABLE "${schema}".attendance_sessions ADD COLUMN IF NOT EXISTS group_id UUID;
          ALTER TABLE "${schema}".attendance_sessions ADD COLUMN IF NOT EXISTS group_type VARCHAR(30);
          ALTER TABLE "${schema}".attendance_sessions ADD COLUMN IF NOT EXISTS phase_id UUID;
          ALTER TABLE "${schema}".attendance_sessions ADD COLUMN IF NOT EXISTS section_id UUID;
          ALTER TABLE "${schema}".attendance_sessions ADD COLUMN IF NOT EXISTS timetable_slot_id UUID;
          ALTER TABLE "${schema}".attendance_sessions ADD COLUMN IF NOT EXISTS topic_covered TEXT;
        END IF;

        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'attendance_records') THEN
          ALTER TABLE "${schema}".attendance_records ADD COLUMN IF NOT EXISTS leave_type_id UUID;
          ALTER TABLE "${schema}".attendance_records ADD COLUMN IF NOT EXISTS is_excused BOOLEAN DEFAULT false;
          ALTER TABLE "${schema}".attendance_records ADD COLUMN IF NOT EXISTS is_condoned BOOLEAN DEFAULT false;
          ALTER TABLE "${schema}".attendance_records ADD COLUMN IF NOT EXISTS remarks TEXT;
        END IF;

        IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = '${schema}' AND table_name = 'timetable_slots') THEN
          ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS group_id UUID;
          ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS section_id UUID;
          ALTER TABLE "${schema}".timetable_slots ADD COLUMN IF NOT EXISTS phase_id UUID;
        END IF;
      EXCEPTION WHEN OTHERS THEN NULL; END $$;
    `).catch(() => {});

    // 8. Attendance Policies (Regulator-agnostic: AICTE, NMC, PCI, NBA)
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".attendance_policies (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        college_id VARCHAR(50),
        course_cd VARCHAR(50) NOT NULL,
        academic_system VARCHAR(50) DEFAULT 'semester',
        regulator VARCHAR(50) DEFAULT 'AICTE',
        min_theory_pct NUMERIC(5,2) DEFAULT 75.00,
        min_practical_pct NUMERIC(5,2) DEFAULT 80.00,
        min_clinical_pct NUMERIC(5,2) DEFAULT 80.00,
        min_aggregate_pct NUMERIC(5,2) DEFAULT 75.00,
        eval_mode VARCHAR(30) DEFAULT 'SEPARATE',
        condonation_floor_pct NUMERIC(5,2) DEFAULT 65.00,
        condonation_max_pct NUMERIC(5,2) DEFAULT 75.00,
        excuse_leaves_mode VARCHAR(30) DEFAULT 'EXCLUDE_DENOMINATOR',
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      DO $$ BEGIN
        CREATE UNIQUE INDEX IF NOT EXISTS uq_policy_course_idx ON "${schema}".attendance_policies (course_cd, academic_system);
      EXCEPTION WHEN OTHERS THEN NULL; END $$;
      CREATE INDEX IF NOT EXISTS idx_att_policy_course ON "${schema}".attendance_policies(course_cd);
    `).catch(() => {});

    // Seed default policies if empty (covering Engineering, Management, Pharmacy, and Medical)
    try {
      const existingPolicies = await runner.query(`SELECT id FROM "${schema}".attendance_policies LIMIT 1`).catch(() => []);
      if (existingPolicies.length === 0) {
        await runner.query(`
          INSERT INTO "${schema}".attendance_policies 
            (course_cd, academic_system, regulator, min_theory_pct, min_practical_pct, min_clinical_pct, min_aggregate_pct, eval_mode, condonation_floor_pct, condonation_max_pct, excuse_leaves_mode)
          VALUES
            ('DEFAULT', 'semester', 'AICTE', 75.00, 75.00, 75.00, 75.00, 'SEPARATE', 65.00, 75.00, 'EXCLUDE_DENOMINATOR'),
            ('B.Tech', 'semester', 'AICTE', 75.00, 75.00, 75.00, 75.00, 'SEPARATE', 65.00, 75.00, 'EXCLUDE_DENOMINATOR'),
            ('MBA', 'semester', 'AICTE', 75.00, 75.00, 75.00, 75.00, 'AGGREGATE', 65.00, 75.00, 'EXCLUDE_DENOMINATOR'),
            ('B.Pharm', 'semester', 'PCI', 80.00, 80.00, 80.00, 80.00, 'SEPARATE', 70.00, 80.00, 'EXCLUDE_DENOMINATOR'),
            ('MBBS', 'professional', 'NMC', 75.00, 80.00, 80.00, 75.00, 'SEPARATE', 65.00, 75.00, 'EXCLUDE_DENOMINATOR')
          ON CONFLICT (course_cd, academic_system) DO NOTHING;
        `).catch(() => {});
      }
    } catch (e) {}

    // 9. Attendance Record Audits (Complete audit trail of edits/modifications)
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".attendance_record_audits (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        record_id UUID NOT NULL,
        session_id UUID NOT NULL,
        student_id UUID NOT NULL,
        old_status VARCHAR(20) NOT NULL,
        new_status VARCHAR(20) NOT NULL,
        changed_by UUID,
        reason VARCHAR(500),
        ip_address VARCHAR(50),
        created_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_att_audit_record ON "${schema}".attendance_record_audits(record_id);
      CREATE INDEX IF NOT EXISTS idx_att_audit_student ON "${schema}".attendance_record_audits(student_id);
      CREATE INDEX IF NOT EXISTS idx_att_audit_session ON "${schema}".attendance_record_audits(session_id);
    `).catch(() => {});

    // 10. Attendance Condonation Workflow
    await runner.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".attendance_condonations (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        student_id UUID NOT NULL,
        academic_period_id UUID,
        course_cd VARCHAR(50),
        batch_id UUID,
        phase_id UUID,
        shortage_percentage NUMERIC(5,2) NOT NULL,
        requested_by UUID,
        hod_approved BOOLEAN DEFAULT false,
        hod_approved_by UUID,
        hod_approved_at TIMESTAMPTZ,
        principal_approved BOOLEAN DEFAULT false,
        principal_approved_by UUID,
        principal_approved_at TIMESTAMPTZ,
        fee_required BOOLEAN DEFAULT false,
        fee_amount NUMERIC(10,2) DEFAULT 0,
        fee_paid BOOLEAN DEFAULT false,
        fee_receipt_no VARCHAR(100),
        status VARCHAR(30) DEFAULT 'PENDING',
        remarks TEXT,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      );
      CREATE INDEX IF NOT EXISTS idx_att_condon_student ON "${schema}".attendance_condonations(student_id);
      CREATE INDEX IF NOT EXISTS idx_att_condon_batch ON "${schema}".attendance_condonations(batch_id);
    `).catch(() => {});
  }

  private async linkUnlinkedEntitiesToUsers(
    runner: QueryRunner,
    schema: string,
    opts: {
      table: 'students' | 'faculty';
      role: 'STUDENT' | 'FACULTY';
      emailExprSql: string;
      nonEmptyExprSql: string;
      passwordHash: string;
    },
  ): Promise<void> {
    if (!this.isSafePgIdentifier(schema)) return;
    const colRows: Array<{ data_type: string }> = await runner
      .query(
        `SELECT data_type FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 AND column_name = 'user_id' LIMIT 1`,
        [schema, opts.table],
      )
      .catch(() => []);
    const targetCast = colRows[0]?.data_type === 'uuid' ? 'uuid' : 'text';

    await runner
      .query(
        `INSERT INTO "${schema}".users (email, password_hash, role, onboarding_completed, must_change_password)
         SELECT DISTINCT
           ${opts.emailExprSql},
           $1,
           $2,
           true,
           false
         FROM "${schema}".${opts.table} t
         WHERE t.user_id IS NULL
           AND ${opts.nonEmptyExprSql}
         ON CONFLICT (email) DO NOTHING`,
        [opts.passwordHash, opts.role],
      )
      .catch(() => {});

    await runner
      .query(
        `WITH matched AS (
           SELECT DISTINCT ON (u.id) t.id::text AS entity_id, u.id::${targetCast} AS user_id
           FROM "${schema}".${opts.table} t
           JOIN "${schema}".users u
             ON LOWER(u.email) = ${opts.emailExprSql}
           WHERE t.user_id IS NULL
             AND ${opts.nonEmptyExprSql}
             AND NOT EXISTS (
               SELECT 1 FROM "${schema}".${opts.table} t2 WHERE t2.user_id::text = u.id::text
             )
           ORDER BY u.id, t.id ASC
         )
         UPDATE "${schema}".${opts.table} t
         SET user_id = m.user_id
         FROM matched m
         WHERE t.id::text = m.entity_id
           AND t.user_id IS NULL`,
      )
      .catch(() => {});
  }

  private async seedDefaultData(runner: QueryRunner, slug: string): Promise<void> {
    const resolvedSlug = this.resolveTenantSlug(slug);
    const schema = `tenant_${resolvedSlug}`;

    // Add missing timetable_slots columns if updating existing schemas (catalog-checked to avoid redundant locks)
    await this.ensureTableAndColumns(schema, 'timetable_slots', [
      { name: 'group_name', ddl: 'group_name VARCHAR(100)' },
      { name: 'topic', ddl: 'topic VARCHAR(255)' },
      { name: 'competency_codes', ddl: 'competency_codes VARCHAR(255)' },
      { name: 'status', ddl: "status VARCHAR(50) DEFAULT 'APPROVED'" },
      { name: 'draft_id', ddl: 'draft_id UUID' },
    ]);

    // Seed default leave types
    try {
      await runner.query(`
        DO $$ BEGIN
          CREATE UNIQUE INDEX IF NOT EXISTS leave_types_code_uq_idx ON "${schema}".leave_types (code);
        EXCEPTION WHEN OTHERS THEN NULL; END $$;
      `).catch(() => { });
      const existingLT = await runner.query(`SELECT id FROM "${schema}".leave_types LIMIT 1`).catch(() => []);
      if (existingLT.length === 0) {
        await runner.query(`
          INSERT INTO "${schema}".leave_types (code, name, max_days_per_year) VALUES
            ('CL',  'Casual Leave',          12),
            ('SL',  'Sick Leave',            10),
            ('EL',  'Earned Leave',          30),
            ('ML',  'Maternity Leave',       180),
            ('COL', 'Compensatory Off Leave', 0);
        `).catch(() => { });
      }
    } catch (e) { }

    // Seed default delivery types
    try {
      await runner.query(`
        DO $$ BEGIN
          CREATE UNIQUE INDEX IF NOT EXISTS delivery_types_code_uq_idx ON "${schema}".delivery_types (code);
        EXCEPTION WHEN OTHERS THEN NULL; END $$;
      `).catch(() => { });
      const existingDT = await runner.query(`SELECT id FROM "${schema}".delivery_types LIMIT 1`).catch(() => []);
      if (existingDT.length === 0) {
        await runner.query(`
          INSERT INTO "${schema}".delivery_types (code, name) VALUES
            ('TH',  'Theory'),
            ('PR',  'Practical'),
            ('AE',  'AETCOM'),
            ('PD',  'Pandemic Module'),
            ('CP',  'Clinical Posting');
        `).catch(() => { });
      }
    } catch (e) { }

    // ── Seed Demo Records ONLY for baseline Demo Tenants (srms-cet-bareilly, srms-ims) ──
    const isDemoSeedTenant = resolvedSlug === 'srms-cet-bareilly' || resolvedSlug === 'srms-ims';
    if (!isDemoSeedTenant) {
      this.logger.log(`Tenant '${resolvedSlug}' initialized with clean schema (zero sample data).`);
      return;
    }

    // Safely ensure unique indexes exist before inserting seed data
    await runner.query(`DO $$ BEGIN CREATE UNIQUE INDEX IF NOT EXISTS "uq_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_users_email" ON "${schema}".users (email); EXCEPTION WHEN OTHERS THEN NULL; END $$;`).catch(() => { });
    await runner.query(`DO $$ BEGIN CREATE UNIQUE INDEX IF NOT EXISTS "uq_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_fac_emp_id" ON "${schema}".faculty (emp_id); EXCEPTION WHEN OTHERS THEN NULL; END $$;`).catch(() => { });

    const defaultPasswordHash = await bcrypt.hash('Password@123', 10);

    // 1. College Admin (admin / admin@123)
    await runner.query(`
      INSERT INTO "${schema}".users (email, password_hash, role, onboarding_completed, must_change_password)
      SELECT 'admin@srms.edu', $1, 'COLLEGE_ADMIN', true, false
      WHERE NOT EXISTS (SELECT 1 FROM "${schema}".users WHERE email = 'admin@srms.edu');
    `, [defaultPasswordHash]).catch(() => { });

    // 2. Clerk (1234 / 1234)
    await runner.query(`
      INSERT INTO "${schema}".users (email, password_hash, role, onboarding_completed, must_change_password)
      SELECT 'clerk@srms.edu', $1, 'CLERK', true, false
      WHERE NOT EXISTS (SELECT 1 FROM "${schema}".users WHERE email = 'clerk@srms.edu');
    `, [defaultPasswordHash]).catch(() => { });

    // 3. Warden (warden / warden123)
    await runner.query(`
      INSERT INTO "${schema}".users (email, password_hash, role, onboarding_completed, must_change_password)
      SELECT 'warden@srms.edu', $1, 'WARDEN', true, false
      WHERE NOT EXISTS (SELECT 1 FROM "${schema}".users WHERE email = 'warden@srms.edu');
    `, [defaultPasswordHash]).catch(() => { });

    const isMedicalTenant = ['srms-ims', 'unicamp-med', 'aiims-delhi', 'aiims-jodhpur', 'kmc-manipal', 'rajshreemri'].includes(resolvedSlug);

    if (isMedicalTenant) {
      // 4. Medical Faculty (Dr. Sanjay Singh & Dr. Aparna Tyagi)
      try {
        let facRes1 = await runner.query(`
          INSERT INTO "${schema}".users (email, password_hash, role, onboarding_completed, must_change_password)
          SELECT 'sanjay.singh@srms.edu', $1, 'FACULTY', true, false
          WHERE NOT EXISTS (SELECT 1 FROM "${schema}".users WHERE LOWER(email) = 'sanjay.singh@srms.edu')
          RETURNING id;
        `, [defaultPasswordHash]).catch(() => []);

        const facUserId1 = facRes1[0]?.id || (await runner.query(`SELECT id FROM "${schema}".users WHERE email='sanjay.singh@srms.edu'`))[0]?.id;
        if (facUserId1) {
          await runner.query(`
            INSERT INTO "${schema}".faculty (user_id, emp_id, name, designation, specialization, photo_url)
            SELECT $1, 'EMP1001', 'Dr. Sanjay Singh', 'Professor & HOD', 'Physiology & Biophysics', '/avatars/dr_sanjay_singh.png'
            WHERE NOT EXISTS (SELECT 1 FROM "${schema}".faculty WHERE emp_id = 'EMP1001' OR user_id = $1);
          `, [facUserId1]).catch(() => { });
        }

        let facRes2 = await runner.query(`
          INSERT INTO "${schema}".users (email, password_hash, role, onboarding_completed, must_change_password)
          SELECT 'aparna.tyagi@srms.edu', $1, 'FACULTY', true, false
          WHERE NOT EXISTS (SELECT 1 FROM "${schema}".users WHERE LOWER(email) = 'aparna.tyagi@srms.edu')
          RETURNING id;
        `, [defaultPasswordHash]).catch(() => []);

        const facUserId2 = facRes2[0]?.id || (await runner.query(`SELECT id FROM "${schema}".users WHERE email='aparna.tyagi@srms.edu'`))[0]?.id;
        if (facUserId2) {
          const existingFac2 = await runner.query(`SELECT id FROM "${schema}".faculty WHERE user_id = $1 OR emp_id = 'EMP1002'`, [facUserId2]);
          if (existingFac2.length === 0) {
            await runner.query(`
              INSERT INTO "${schema}".faculty (user_id, emp_id, name, designation, specialization, photo_url)
              SELECT $1, 'EMP1002', 'Dr. Aparna Tyagi', 'Associate Professor', 'Human Anatomy & Histology', '/avatars/dr_sarah_sharma.png'
              WHERE NOT EXISTS (SELECT 1 FROM "${schema}".faculty WHERE emp_id = 'EMP1002' OR user_id = $1);
            `, [facUserId2]).catch(() => { });
          }
        }
      } catch (e) { }

      // 5. Medical Students (Rahul Verma & Kabir Rao Deshmukh)
      try {
        let studRes = await runner.query(`
          INSERT INTO "${schema}".users (email, password_hash, role, onboarding_completed, must_change_password)
          SELECT 'rahul.verma@srms.edu', $1, 'STUDENT', true, false
          WHERE NOT EXISTS (SELECT 1 FROM "${schema}".users WHERE LOWER(email) = 'rahul.verma@srms.edu')
          RETURNING id;
        `, [defaultPasswordHash]).catch(() => []);

        const studUserId = studRes[0]?.id || (await runner.query(`SELECT id FROM "${schema}".users WHERE email='rahul.verma@srms.edu'`))[0]?.id;
        if (studUserId) {
          const existingStudent = await runner.query(`SELECT id FROM "${schema}".students WHERE user_id = $1 OR registration_no = '2023MBBS045' LIMIT 1`, [studUserId]);
          if (existingStudent.length === 0) {
            await runner.query(`
              INSERT INTO "${schema}".students (user_id, rollno, registration_no, name, batch_cd, course_cd)
              VALUES ($1, 'MBBS2023045', '2023MBBS045', 'Rahul Verma', '2023-MBBS', 'MBBS');
            `, [studUserId]);
          }
        }
      } catch (e) { }
    } else {
      // 4. Engineering Faculty (Dr. Prabhakar Gupta, Dr. Anuj Kumar, Er. Shailesh Saxena)
      try {
        // Clean up any rogue MBBS data if it exists in non-medical tenant schemas
        await runner.query(`
          DELETE FROM "${schema}".students WHERE course_cd = 'MBBS' OR registration_no IN ('2023MBBS045', '20260008') OR name IN ('Rahul Verma', 'Kabir Rao Deshmukh');
          DELETE FROM "${schema}".batches WHERE code ILIKE '%MBBS%' OR course_cd = 'MBBS';
          DELETE FROM "${schema}".professional_phases WHERE course_cd = 'MBBS';
          DELETE FROM "${schema}".notice_group_templates WHERE name ILIKE '%MBBS%';
        `).catch(() => { });

        const engFaculty = [
          { email: 'prabhakar.gupta@srms.ac.in', name: 'Dr. Prabhakar Gupta', emp_id: 'CET-FAC-001', designation: 'Professor & Dean Academics', dept: 'CSE', spec: 'Computer Networks & Distributed Systems', photo: '/avatars/dr_sanjay_singh.png', phone: '9876500001', gender: 'Male', exp: '18 Years Exp.', staff_type: 'Faculty' },
          { email: 'anuj.kumar@srms.ac.in', name: 'Dr. Anuj Kumar', emp_id: 'CET-FAC-002', designation: 'Professor & HOD', dept: 'CSE', spec: 'Artificial Intelligence & Machine Learning', photo: '/avatars/dr_sarah_sharma.png', phone: '9876500002', gender: 'Male', exp: '14 Years Exp.', staff_type: 'Faculty' },
          { email: 'sovan.mohanty@srms.ac.in', name: 'Dr. Sovan Mohanty', emp_id: 'CET-FAC-003', designation: 'Associate Professor', dept: 'ECE', spec: 'VLSI Design & Signal Processing', photo: '/avatars/dr_sanjay_singh.png', phone: '9876500003', gender: 'Male', exp: '10 Years Exp.', staff_type: 'Faculty' },
          { email: 'shailesh.saxena@srms.ac.in', name: 'Er. Shailesh Saxena', emp_id: 'CET-FAC-004', designation: 'Assistant Professor', dept: 'BCA', spec: 'Database Systems & Web Technologies', photo: '/avatars/dr_sarah_sharma.png', phone: '9876500004', gender: 'Male', exp: '8 Years Exp.', staff_type: 'Faculty' },
          { email: 'shorab.ahmad@srms.ac.in', name: 'Dr. Shorab Ahmad', emp_id: '202516224', designation: 'Assistant Professor', dept: 'BCA', spec: 'Web Technologies, Python & Database Systems', photo: '/avatars/dr_sanjay_singh.png', phone: '8630153458', gender: 'Male', exp: '6 Years Exp.', staff_type: 'Faculty' },
        ];

        for (const f of engFaculty) {
          let uRes = await runner.query(`SELECT id FROM "${schema}".users WHERE LOWER(email) = $1`, [f.email.toLowerCase()]);
          let uId = uRes[0]?.id;

          if (!uId) {
            const createRes = await runner.query(`
              INSERT INTO "${schema}".users (email, password_hash, role, onboarding_completed, must_change_password)
              SELECT $1, $2, 'FACULTY', true, false
              WHERE NOT EXISTS (SELECT 1 FROM "${schema}".users WHERE LOWER(email) = $1)
              RETURNING id;
            `, [f.email.toLowerCase(), defaultPasswordHash]).catch(() => []);
            uId = createRes[0]?.id || (await runner.query(`SELECT id FROM "${schema}".users WHERE LOWER(email) = $1`, [f.email.toLowerCase()]))[0]?.id;
          }

          const deptRes = await runner.query(`SELECT id FROM "${schema}".departments WHERE code = $1 LIMIT 1`, [f.dept]);
          const deptId = deptRes[0]?.id || null;

          if (uId) {
            await runner.query(`
              INSERT INTO "${schema}".faculty (user_id, emp_id, name, designation, specialization, department_id, photo_url, phone, gender, experience, staff_type)
              VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
              ON CONFLICT (emp_id) DO UPDATE SET 
                name = EXCLUDED.name, 
                designation = EXCLUDED.designation, 
                specialization = EXCLUDED.specialization,
                department_id = EXCLUDED.department_id,
                photo_url = EXCLUDED.photo_url,
                phone = COALESCE(EXCLUDED.phone, "${schema}".faculty.phone),
                gender = COALESCE(EXCLUDED.gender, "${schema}".faculty.gender),
                experience = COALESCE(EXCLUDED.experience, "${schema}".faculty.experience),
                staff_type = COALESCE(EXCLUDED.staff_type, "${schema}".faculty.staff_type);
            `, [uId, f.emp_id, f.name, f.designation, f.spec, deptId, f.photo, f.phone || null, f.gender || 'Male', f.exp || null, f.staff_type || 'Faculty']);
          }
        }
      } catch (e) { }
    }

    // 7 & 8. Set-based auto-link for any unlinked students & faculty (type-safe across text/uuid schemas)
    try {
      await this.linkUnlinkedEntitiesToUsers(runner, schema, {
        table: 'students',
        role: 'STUDENT',
        emailExprSql: "LOWER(TRIM(t.registration_no)) || '@srms.ac.in'",
        nonEmptyExprSql: "t.registration_no IS NOT NULL AND TRIM(t.registration_no) <> ''",
        passwordHash: defaultPasswordHash,
      });

      await this.linkUnlinkedEntitiesToUsers(runner, schema, {
        table: 'faculty',
        role: 'FACULTY',
        emailExprSql: "LOWER(regexp_replace(t.emp_id, '[^a-zA-Z0-9]', '', 'g')) || '@srms.edu'",
        nonEmptyExprSql: "t.emp_id IS NOT NULL AND regexp_replace(t.emp_id, '[^a-zA-Z0-9]', '', 'g') <> ''",
        passwordHash: defaultPasswordHash,
      });
    } catch (e) { }

    // 9. Seed authentic timetable slots & competencies / subtopics depending on college type
    try {
      const isMedical = resolvedSlug.includes('ims') || resolvedSlug.includes('iahs') || resolvedSlug.includes('nursing');

      if (isMedical) {
        // Medical Courses
        await runner.query(`
          INSERT INTO "${schema}".courses (code, name, is_active)
          SELECT * FROM (VALUES
            ('MBBS', 'Bachelor of Medicine and Bachelor of Surgery', true),
            ('BAMS', 'Bachelor of Ayurvedic Medicine and Surgery', true),
            ('MD-MED', 'Doctor of Medicine (General Medicine)', true),
            ('MS-SUR', 'Master of Surgery (General Surgery)', true)
          ) AS v(code, name, is_active)
          WHERE NOT EXISTS (
            SELECT 1 FROM "${schema}".courses c WHERE c.code = v.code
          );
        `).catch(() => { });

        // Medical Departments
        await runner.query(`
          INSERT INTO "${schema}".departments (name, code, type, is_active)
          SELECT * FROM (VALUES
            ('Department of Anatomy', 'ANA', 'PRE_CLINICAL', true),
            ('Department of Physiology', 'PHY', 'PRE_CLINICAL', true),
            ('Department of Biochemistry', 'BIO', 'PRE_CLINICAL', true),
            ('Department of Pathology', 'PAT', 'PARA_CLINICAL', true),
            ('Department of Pharmacology', 'PHA', 'PARA_CLINICAL', true),
            ('Department of Microbiology', 'MIC', 'PARA_CLINICAL', true),
            ('Department of Forensic Medicine & Toxicology', 'FMT', 'PARA_CLINICAL', true),
            ('Department of Community Medicine', 'COM', 'CLINICAL', true),
            ('Department of General Medicine', 'MED', 'CLINICAL', true),
            ('Department of General Surgery', 'SUR', 'CLINICAL', true),
            ('Department of Rachana Sharir (Anatomy)', 'RAC', 'AYUSH', true),
            ('Department of Kriya Sharir (Physiology)', 'KRI', 'AYUSH', true),
            ('Department of Dravyaguna Vigyan (Pharmacology)', 'DRA', 'AYUSH', true),
            ('Department of Samhita & Siddhant', 'SAM', 'AYUSH', true)
          ) AS v(name, code, type, is_active)
          WHERE NOT EXISTS (
            SELECT 1 FROM "${schema}".departments d WHERE d.code = v.code
          );
        `).catch(() => { });

        // Professional Phases (Medical & BAMS)
        await runner.query(`
          INSERT INTO "${schema}".professional_phases (name, course_cd, phase_order, academic_system, is_active)
          SELECT * FROM (VALUES
            ('1st Professional MBBS', 'MBBS', 1, 'professional', true),
            ('2nd Professional MBBS', 'MBBS', 2, 'professional', true),
            ('3rd Professional MBBS (Part I)', 'MBBS', 3, 'professional', true),
            ('3rd Professional MBBS (Part II)', 'MBBS', 4, 'professional', true),
            ('1st Professional BAMS', 'BAMS', 1, 'professional', true),
            ('2nd Professional BAMS', 'BAMS', 2, 'professional', true),
            ('3rd Professional BAMS', 'BAMS', 3, 'professional', true),
            ('Final Professional BAMS', 'BAMS', 4, 'professional', true)
          ) AS v(name, course_cd, phase_order, academic_system, is_active)
          WHERE NOT EXISTS (
            SELECT 1 FROM "${schema}".professional_phases p WHERE p.name = v.name AND p.course_cd = v.course_cd
          );
        `).catch(() => { });

        // Medical Subjects
        await runner.query(`
          INSERT INTO "${schema}".subjects (name, code, credits, type, is_active)
          SELECT * FROM (VALUES
            ('Human Anatomy & Histology', 'ANA101', 4, 'THEORY', true),
            ('Human Physiology & Organ Systems', 'PHY101', 4, 'THEORY', true),
            ('Medical Biochemistry & Molecular Biology', 'BIO101', 4, 'THEORY', true),
            ('General & Systemic Pathology', 'PAT201', 4, 'THEORY', true),
            ('Medical Pharmacology & Therapeutics', 'PHA201', 4, 'THEORY', true),
            ('Medical Microbiology & Immunology', 'MIC201', 4, 'THEORY', true),
            ('Rachana Sharir (Ayurvedic Anatomy)', 'RAC101', 4, 'THEORY', true),
            ('Kriya Sharir (Ayurvedic Physiology)', 'KRI101', 4, 'THEORY', true)
          ) AS v(name, code, credits, type, is_active)
          WHERE NOT EXISTS (
            SELECT 1 FROM "${schema}".subjects s WHERE s.code = v.code
          );
        `).catch(() => { });

        // Link subjects to departments
        await runner.query(`
          UPDATE "${schema}".subjects SET department_id = (SELECT id FROM "${schema}".departments WHERE code='ANA' LIMIT 1) WHERE code='ANA101' AND department_id IS NULL;
          UPDATE "${schema}".subjects SET department_id = (SELECT id FROM "${schema}".departments WHERE code='PHY' LIMIT 1) WHERE code='PHY101' AND department_id IS NULL;
          UPDATE "${schema}".subjects SET department_id = (SELECT id FROM "${schema}".departments WHERE code='BIO' LIMIT 1) WHERE code='BIO101' AND department_id IS NULL;
          UPDATE "${schema}".subjects SET department_id = (SELECT id FROM "${schema}".departments WHERE code='PAT' LIMIT 1) WHERE code='PAT201' AND department_id IS NULL;
          UPDATE "${schema}".subjects SET department_id = (SELECT id FROM "${schema}".departments WHERE code='PHA' LIMIT 1) WHERE code='PHA201' AND department_id IS NULL;
          UPDATE "${schema}".subjects SET department_id = (SELECT id FROM "${schema}".departments WHERE code='MIC' LIMIT 1) WHERE code='MIC201' AND department_id IS NULL;
          UPDATE "${schema}".subjects SET department_id = (SELECT id FROM "${schema}".departments WHERE code='RAC' LIMIT 1) WHERE code='RAC101' AND department_id IS NULL;
          UPDATE "${schema}".subjects SET department_id = (SELECT id FROM "${schema}".departments WHERE code='KRI' LIMIT 1) WHERE code='KRI101' AND department_id IS NULL;
        `).catch(() => { });

        // Seed Units for Anatomy and Physiology
        const anaSubId = (await runner.query(`SELECT id FROM "${schema}".subjects WHERE code='ANA101'`))[0]?.id;
        const phySubId = (await runner.query(`SELECT id FROM "${schema}".subjects WHERE code='PHY101'`))[0]?.id;

        if (anaSubId) {
          await runner.query(`
            INSERT INTO "${schema}".units (subject_id, unit_order, code, name, description)
            SELECT $1, v.unit_order, 'U' || v.unit_order, v.name, v.description FROM (VALUES
              (1, 'General Anatomy & Musculoskeletal System', 'Basic anatomy principles, bones, joints and muscles'),
              (2, 'Upper Limb Anatomy & Neurovasculature', 'Pectoral region, axilla, arm, forearm, hand and nerve plexuses'),
              (3, 'Thorax & Cardiovascular Anatomy', 'Thoracic wall, mediastinum, heart and lungs'),
              (4, 'Head, Neck & Neuroanatomy', 'Cranial cavity, brain, spinal cord and autonomic nervous system')
            ) AS v(unit_order, name, description)
            WHERE NOT EXISTS (
              SELECT 1 FROM "${schema}".units u WHERE u.subject_id = $1 AND (u.unit_order = v.unit_order OR u.code = 'U' || v.unit_order)
            );
          `, [anaSubId]).catch(() => { });
        }

        if (phySubId) {
          await runner.query(`
            INSERT INTO "${schema}".units (subject_id, unit_order, code, name, description)
            SELECT $1, v.unit_order, 'U' || v.unit_order, v.name, v.description FROM (VALUES
              (1, 'General Physiology & Cellular Transport', 'Cell membrane dynamics, resting membrane potential and action potential'),
              (2, 'Nerve-Muscle Physiology & Reflexes', 'Neuromuscular transmission, muscle contraction mechanisms and reflexes'),
              (3, 'Cardiovascular System Physiology', 'Cardiac cycle, blood pressure regulation, cardiac output and ECG'),
              (4, 'Respiratory & Renal Physiology', 'Pulmonary mechanics, gas exchange, GFR and countercurrent mechanisms')
            ) AS v(unit_order, name, description)
            WHERE NOT EXISTS (
              SELECT 1 FROM "${schema}".units u WHERE u.subject_id = $1 AND (u.unit_order = v.unit_order OR u.code = 'U' || v.unit_order)
            );
          `, [phySubId]).catch(() => { });
        }

        // Seed Topics
        const anaUnit2 = (await runner.query(`SELECT id FROM "${schema}".units WHERE subject_id = $1 AND (unit_order = 2 OR code = 'U2') LIMIT 1`, [anaSubId]).catch(() => []))[0]?.id;
        const phyUnit2 = (await runner.query(`SELECT id FROM "${schema}".units WHERE subject_id = $1 AND (unit_order = 2 OR code = 'U2') LIMIT 1`, [phySubId]).catch(() => []))[0]?.id;
        const phyUnit3 = (await runner.query(`SELECT id FROM "${schema}".units WHERE subject_id = $1 AND (unit_order = 3 OR code = 'U3') LIMIT 1`, [phySubId]).catch(() => []))[0]?.id;

        if (anaUnit2 && anaSubId) {
          await runner.query(`
            INSERT INTO "${schema}".topics (subject_id, unit_id, code, name, description, hours)
            SELECT $1, $2, v.code, v.name, v.description, v.hours FROM (VALUES
              ('TOP-AN-01', 'Brachial Plexus & Axillary Region', 'Formation of brachial plexus, relations and cords', 2),
              ('TOP-AN-02', 'Scapular Region & Rotator Cuff', 'Supraspinatus, Infraspinatus, Teres Minor, Subscapularis', 2),
              ('TOP-AN-03', 'Osteology of Clavicle, Scapula and Humerus', 'Bony landmarks and muscle attachments', 2)
            ) AS v(code, name, description, hours)
            WHERE NOT EXISTS (
              SELECT 1 FROM "${schema}".topics t WHERE t.subject_id = $1 AND t.code = v.code
            );
          `, [anaSubId, anaUnit2]).catch(() => { });
        }

        if (phyUnit2 && phySubId) {
          await runner.query(`
            INSERT INTO "${schema}".topics (subject_id, unit_id, code, name, description, hours)
            SELECT $1, $2, v.code, v.name, v.description, v.hours FROM (VALUES
              ('TOP-PY-01', 'Neuromuscular Junction & Synaptic Transmission', 'Acetylcholine release, end-plate potential, NMJ blockers', 2),
              ('TOP-PY-02', 'Excitation-Contraction Coupling in Skeletal Muscle', 'Sarcoplasmic reticulum, calcium release, cross-bridge cycle', 2),
              ('TOP-PY-03', 'Spirometry & Mechanics of Pulmonary Ventilation', 'Lung volumes, capacities and spirometric evaluation', 3)
            ) AS v(code, name, description, hours)
            WHERE NOT EXISTS (
              SELECT 1 FROM "${schema}".topics t WHERE t.subject_id = $1 AND t.code = v.code
            );
          `, [phySubId, phyUnit2]).catch(() => { });
        }

        if (phyUnit3 && phySubId) {
          await runner.query(`
            INSERT INTO "${schema}".topics (subject_id, unit_id, code, name, description, hours)
            SELECT $1, $2, v.code, v.name, v.description, v.hours FROM (VALUES
              ('TOP-PY-04', 'Cardiac Action Potential & Conduction System', 'SA node pacemaker potential, AV node delay, Purkinje fibers', 2),
              ('TOP-PY-05', 'Electrocardiogram (ECG) Waves & Clinical Interpretation', 'P-QRS-T complex, vector analysis, arrhythmias', 3)
            ) AS v(code, name, description, hours)
            WHERE NOT EXISTS (
              SELECT 1 FROM "${schema}".topics t WHERE t.subject_id = $1 AND t.code = v.code
            );
          `, [phySubId, phyUnit3]).catch(() => { });
        }

        // Competencies
        await runner.query(`
          DO $$ BEGIN
            CREATE UNIQUE INDEX IF NOT EXISTS competencies_code_uidx ON "${schema}".competencies (code);
          EXCEPTION WHEN OTHERS THEN NULL; END $$;
        `).catch(() => { });

        const topAn01 = (await runner.query(`SELECT id FROM "${schema}".topics WHERE code='TOP-AN-01'`))[0]?.id;
        const topAn02 = (await runner.query(`SELECT id FROM "${schema}".topics WHERE code='TOP-AN-02'`))[0]?.id;
        const topAn03 = (await runner.query(`SELECT id FROM "${schema}".topics WHERE code='TOP-AN-03'`))[0]?.id;
        const topPy01 = (await runner.query(`SELECT id FROM "${schema}".topics WHERE code='TOP-PY-01'`))[0]?.id;
        const topPy02 = (await runner.query(`SELECT id FROM "${schema}".topics WHERE code='TOP-PY-02'`))[0]?.id;
        const topPy03 = (await runner.query(`SELECT id FROM "${schema}".topics WHERE code='TOP-PY-03'`))[0]?.id;
        const topPy04 = (await runner.query(`SELECT id FROM "${schema}".topics WHERE code='TOP-PY-04'`))[0]?.id;

        if (anaSubId && phySubId) {
          await runner.query(`
            INSERT INTO "${schema}".competencies (subject_id, topic_id, code, description, domain, level, is_core, is_active)
            SELECT v.subject_id::uuid, v.topic_id::uuid, v.code, v.description, v.domain, v.level, v.is_core, v.is_active FROM (VALUES
              ('${anaSubId}', ${topAn03 ? `'${topAn03}'::uuid` : 'NULL::uuid'}, 'AN1.1', 'Describe osteology of upper limb, clavicle, scapula and humerus attachments', 'KNOWLEDGE', 'KNOWS', true, true),
              ('${anaSubId}', ${topAn01 ? `'${topAn01}'::uuid` : 'NULL::uuid'}, 'AN2.3', 'Describe brachial plexus formation, branches and clinical nerve injury syndromes', 'KNOWLEDGE', 'KNOWS_HOW', true, true),
              ('${anaSubId}', ${topAn02 ? `'${topAn02}'::uuid` : 'NULL::uuid'}, 'AN10.1', 'Describe scapular region muscles, rotator cuff and shoulder abduction', 'KNOWLEDGE', 'KNOWS', true, true),
              ('${phySubId}', ${topPy02 ? `'${topPy02}'::uuid` : 'NULL::uuid'}, 'PY2.1', 'Describe excitation-contraction coupling in skeletal muscle and neuromuscular junction transmission', 'KNOWLEDGE', 'KNOWS_HOW', true, true),
              ('${phySubId}', ${topPy03 ? `'${topPy03}'::uuid` : 'NULL::uuid'}, 'PY2.5', 'Perform and interpret spirometry and pulmonary function tests in normal subjects', 'SKILL', 'PERFORMS', true, true),
              ('${phySubId}', ${topPy04 ? `'${topPy04}'::uuid` : 'NULL::uuid'}, 'PY3.1', 'Describe cardiac action potential, conduction system of heart and normal ECG waves', 'KNOWLEDGE', 'KNOWS_HOW', true, true),
              ('${phySubId}', ${topPy01 ? `'${topPy01}'::uuid` : 'NULL::uuid'}, 'PY5.1', 'Describe synaptic transmission, neurotransmitters and receptor mechanisms', 'KNOWLEDGE', 'KNOWS_HOW', true, true)
            ) AS v(subject_id, topic_id, code, description, domain, level, is_core, is_active)
            WHERE NOT EXISTS (
              SELECT 1 FROM "${schema}".competencies c WHERE c.code = v.code
            );
          `).catch(() => { });
        }

        const phyDept = (await runner.query(`SELECT id FROM "${schema}".departments WHERE code='PHY'`))[0]?.id;
        const anaDept = (await runner.query(`SELECT id FROM "${schema}".departments WHERE code='ANA'`))[0]?.id;
        const sarahFacId = (await runner.query(`SELECT id FROM "${schema}".faculty WHERE emp_id='EMP1001' OR name LIKE '%Sarah%' LIMIT 1`))[0]?.id;
        const aparnaFacId = (await runner.query(`SELECT id FROM "${schema}".faculty WHERE emp_id='EMP1002' OR name LIKE '%Aparna%' LIMIT 1`))[0]?.id;
        const mbbsBatch = (await runner.query(`SELECT id FROM "${schema}".batches WHERE code='2023-MBBS' OR code='2025' OR course_cd='MBBS' LIMIT 1`))[0]?.id;

        // Ensure faculty department IDs are linked properly
        if (sarahFacId && phyDept) {
          await runner.query(`UPDATE "${schema}".faculty SET department_id = $1 WHERE id = $2`, [phyDept, sarahFacId]).catch(() => { });
        }
        if (aparnaFacId && anaDept) {
          await runner.query(`UPDATE "${schema}".faculty SET department_id = $1 WHERE id = $2`, [anaDept, aparnaFacId]).catch(() => { });
        }

        // Purge unregistered or non-Anatomy/Physiology dummy slots
        await runner.query(`
          DELETE FROM "${schema}".timetable_slots 
          WHERE subject_id NOT IN ($1, $2) OR faculty_id NOT IN ($3, $4) OR faculty_id IS NULL;
        `, [phySubId, anaSubId, sarahFacId || '00000000-0000-0000-0000-000000000000', aparnaFacId || '00000000-0000-0000-0000-000000000000']).catch(() => { });

        const countRes = await runner.query(`SELECT COUNT(*) as count FROM "${schema}".timetable_slots`);
        if (parseInt(countRes[0]?.count || '0', 10) === 0 && mbbsBatch && phySubId && anaSubId && sarahFacId && aparnaFacId) {
          await runner.query(`
            INSERT INTO "${schema}".timetable_slots
              (department_id, subject_id, batch_id, faculty_id, day_of_week, start_time, end_time, room, slot_type, topic, competency_codes)
            VALUES
              ($1, $2, $5, $3, 1, '09:00:00'::TIME, '10:00:00'::TIME, 'Lecture Hall 1', 'LECTURE', 'Excitation-Contraction Coupling in Muscle', 'PY2.1'),
              ($1, $2, $5, $3, 1, '14:00:00'::TIME, '16:00:00'::TIME, 'Physiology Lab A', 'PRACTICAL', 'Spirometry & Pulmonary Function Tests', 'PY2.5'),
              ($6, $7, $5, $4, 1, '10:00:00'::TIME, '11:00:00'::TIME, 'Dissection Hall 2', 'LECTURE', 'Upper Limb Osteology & Scapula Attachments', 'AN1.1'),

              ($6, $7, $5, $4, 2, '09:00:00'::TIME, '10:00:00'::TIME, 'Dissection Hall 1', 'LECTURE', 'Brachial Plexus Anatomy & Nerve Lesions', 'AN2.3'),
              ($1, $2, $5, $3, 2, '10:00:00'::TIME, '11:00:00'::TIME, 'Lecture Hall 1', 'LECTURE', 'Cardiac Action Potential & ECG Waves', 'PY3.1'),

              ($1, $2, $5, $3, 3, '10:00:00'::TIME, '11:00:00'::TIME, 'Lecture Hall 1', 'LECTURE', 'Renal Clearance & Glomerular Filtration', 'PY4.2'),
              ($6, $7, $5, $4, 4, '10:00:00'::TIME, '11:00:00'::TIME, 'Dissection Hall 1', 'LECTURE', 'Scapular Region & Shoulder Abduction', 'AN10.1'),
              ($1, $2, $5, $3, 5, '10:00:00'::TIME, '12:00:00'::TIME, 'Physiology Lab B', 'PRACTICAL', 'Synaptic Transmission & Neurotransmitters', 'PY5.1');
          `, [
            phyDept, phySubId, sarahFacId, aparnaFacId, mbbsBatch,
            anaDept, anaSubId
          ]);
        }
      } else {
        // Engineering / Management schemas (SRMS CET, CETR, IBS, Law, etc.)
        await runner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "uq_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_sub_code" ON "${schema}".subjects (code);`).catch(() => { });
        await runner.query(`CREATE INDEX IF NOT EXISTS "idx_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_unt_code" ON "${schema}".units (code);`).catch(() => { });
        await runner.query(`CREATE INDEX IF NOT EXISTS "idx_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_top_code" ON "${schema}".topics (code);`).catch(() => { });
        await runner.query(`CREATE UNIQUE INDEX IF NOT EXISTS "uq_${schema.replace(/[^a-zA-Z0-9]/g, '_')}_cmp_code" ON "${schema}".competencies (code);`).catch(() => { });

        // Purge any accidental medical Anatomy/Physiology records from engineering schemas
        await runner.query(`
          DELETE FROM "${schema}".competencies 
          WHERE code LIKE 'AN%' OR code LIKE 'PY1%' OR code LIKE 'PY2%' OR code LIKE 'PY3%' OR code LIKE 'PY4%' OR code LIKE 'PY5%'
             OR description ILIKE '%osteology%' OR description ILIKE '%brachial%' OR description ILIKE '%scapular%';
        `).catch(() => { });

        await runner.query(`
          DELETE FROM "${schema}".subjects 
          WHERE code IN ('ANA101', 'PHY101') OR name ILIKE '%Human Anatomy%' OR name ILIKE '%Human Physiology%';
        `).catch(() => { });
      }
    } catch (e) {
      this.logger.error('Error seeding default timetable_slots/academic structures:', e);
    }

    this.logger.log(`Default data seeded for schema: ${schema}`);
  }
}


