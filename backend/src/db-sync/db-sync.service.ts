import {
  Injectable,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { Client } = require('pg');
type PgClient = any;
import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import { TenantSchemaService } from '../database/tenant-schema.service';

export interface LiveDbConfig {
  host: string;
  port: number | string;
  user: string;
  password: string;
  database: string;
  ssl?: boolean;
}

interface TableMeta {
  tableName: string;
  columns: Array<{ name: string; dataType: string; udtName: string }>;
  primaryKeys: string[];
  dependsOn: string[];
}

export interface SyncSchemaProgress {
  schema: string;
  slug: string;
  status: 'PENDING' | 'BACKING_UP' | 'SYNCING' | 'DONE' | 'ERROR';
  progressPct: number;
  tablesTotal: number;
  tablesSynced: number;
  rowsSynced: number;
  currentTable?: string;
  preSyncBackup?: string;
  durationMs: number;
  error?: string;
}

export interface SyncJobState {
  jobId: string;
  direction: 'LOCAL_TO_LIVE' | 'LIVE_TO_LOCAL';
  status: 'RUNNING' | 'COMPLETED' | 'FAILED';
  startedAt: string;
  finishedAt?: string;
  totalSchemas: number;
  completedSchemas: number;
  overallPct: number;
  totalRowsSynced: number;
  error?: string;
  schemas: SyncSchemaProgress[];
}

@Injectable()
export class DbSyncService {
  private readonly logger = new Logger(DbSyncService.name);
  private backupRoot: string =
    process.env.BACKUP_ROOT_DIR || '/var/backups/mederp';
  private readonly syncJobs = new Map<string, SyncJobState>();

  constructor(
    @InjectDataSource() private readonly localDs: DataSource,
    private readonly tenantSchemaService: TenantSchemaService,
  ) {
    try {
      this.ensureDir(this.backupRoot);
    } catch (err: any) {
      const fallbackDir = path.join(process.cwd(), 'backups', 'mederp');
      this.logger.warn(
        `Backup directory '${this.backupRoot}' not writable (${err?.message}); falling back to '${fallbackDir}'.`,
      );
      this.backupRoot = fallbackDir;
      try {
        this.ensureDir(this.backupRoot);
      } catch (fallbackErr: any) {
        this.logger.warn(`Fallback backup directory error: ${fallbackErr?.message}`);
      }
    }
  }

  private getBackupEncryptionKey(): Buffer {
    const rawKey = process.env.BACKUP_ENCRYPTION_KEY || process.env.JWT_SECRET;
    if (!rawKey || rawKey.trim().length < 16) {
      throw new BadRequestException(
        'BACKUP_ENCRYPTION_KEY (or JWT_SECRET) is required for backup encryption/decryption.',
      );
    }
    return crypto.createHash('sha256').update(rawKey).digest();
  }

  private encryptBackupPayload(plaintextJson: string): string {
    const key = this.getBackupEncryptionKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintextJson, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return JSON.stringify({
      format: 'mederp-aes-256-gcm-v1',
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: encrypted.toString('base64'),
    });
  }

  private decryptBackupPayload(rawText: string): any {
    const parsed = JSON.parse(rawText);
    if (parsed && parsed.format === 'mederp-aes-256-gcm-v1') {
      const key = this.getBackupEncryptionKey();
      const iv = Buffer.from(parsed.iv, 'base64');
      const tag = Buffer.from(parsed.tag, 'base64');
      const ciphertext = Buffer.from(parsed.ciphertext, 'base64');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      return JSON.parse(decrypted);
    }
    return parsed;
  }

  private ensureDir(dirPath: string) {
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
    }
  }

  private assertValidIdentifier(name: string, label = 'identifier'): string {
    if (!name || !/^[a-zA-Z0-9_-]+$/.test(name)) {
      throw new BadRequestException(`Invalid ${label}: "${name}"`);
    }
    return name;
  }

  private sanitizeHost(rawHost: string): string {
    let h = String(rawHost || '').trim();
    if (!h) return '';
    // Strip accidental URL protocols (http://, https://, postgres://, postgresql://) & paths/ports
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(h)) {
      try {
        const u = new URL(h);
        if (u.hostname) return u.hostname;
      } catch {}
    }
    h = h.replace(/^[a-zA-Z]+:\/\//, '').split('/')[0];
    if (h.includes('@')) h = h.split('@').pop() || h;
    if (h.includes(':') && !h.startsWith('[')) h = h.split(':')[0];
    return h.trim();
  }

  private async connectRemote(cfg: LiveDbConfig): Promise<PgClient> {
    const cleanHost = this.sanitizeHost(cfg?.host);
    if (!cleanHost || !cfg?.user || !cfg?.database) {
      throw new BadRequestException('Live PostgreSQL host, user, and database are required.');
    }
    const caPath = process.env.DB_SSL_CA || process.env.CA_CERT_PATH;
    const sslOptions = cfg.ssl
      ? {
          rejectUnauthorized: process.env.DB_SSL_REJECT_UNAUTHORIZED !== 'false',
          ...(caPath && fs.existsSync(caPath) ? { ca: fs.readFileSync(caPath, 'utf8') } : {}),
        }
      : undefined;

    const client = new Client({
      host: cleanHost,
      port: parseInt(String(cfg.port || 5432), 10) || 5432,
      user: String(cfg.user).trim(),
      password: String(cfg.password ?? ''),
      database: String(cfg.database).trim(),
      ssl: sslOptions,
      connectionTimeoutMillis: 10000,
    });
    await client.connect();
    return client;
  }

  private async queryTarget(
    target: 'LOCAL' | PgClient,
    sql: string,
    params: any[] = [],
  ): Promise<any[]> {
    if (target === 'LOCAL') {
      return this.localDs.query(sql, params);
    }
    const res = await target.query(sql, params);
    return res.rows || [];
  }

  private async listSchemas(target: 'LOCAL' | PgClient): Promise<string[]> {
    const rows = await this.queryTarget(
      target,
      `SELECT schema_name FROM information_schema.schemata
       WHERE schema_name LIKE 'tenant\\_%' ESCAPE '\\'
       ORDER BY schema_name ASC`,
    );
    return rows.map((r: any) => String(r.schema_name));
  }

  private async getSchemaStats(target: 'LOCAL' | PgClient) {
    const schemas = await this.listSchemas(target);
    const stats: Array<{ schema: string; slug: string; tables: number; estimatedRows: number }> = [];
    for (const schema of schemas) {
      const rows = await this.queryTarget(
        target,
        `SELECT COUNT(*)::int AS tables,
                COALESCE(SUM(n_live_tup), 0)::bigint AS estimated_rows
         FROM pg_stat_user_tables
         WHERE schemaname = $1`,
        [schema],
      ).catch(() => [{ tables: 0, estimated_rows: 0 }]);
      stats.push({
        schema,
        slug: schema.replace(/^tenant_/, ''),
        tables: Number(rows[0]?.tables || 0),
        estimatedRows: Number(rows[0]?.estimated_rows || 0),
      });
    }
    return stats;
  }

  async testConnection(liveCfg?: LiveDbConfig) {
    const localVerRows = await this.localDs.query(`SELECT version()`).catch(() => []);
    const localSchemas = await this.getSchemaStats('LOCAL');

    let liveStatus: any = { connected: false, message: 'Live DB credentials not provided.' };
    if (liveCfg?.host && liveCfg?.user && liveCfg?.database) {
      let client: PgClient | null = null;
      try {
        client = await this.connectRemote(liveCfg);
        const verRows = await this.queryTarget(client, `SELECT version()`);
        const liveSchemas = await this.getSchemaStats(client);
        liveStatus = {
          connected: true,
          version: verRows[0]?.version || 'PostgreSQL',
          schemas: liveSchemas,
        };
      } catch (err: any) {
        liveStatus = {
          connected: false,
          message: err?.message || 'Failed to connect to Live PostgreSQL.',
        };
      } finally {
        if (client) await client.end().catch(() => {});
      }
    }

    return {
      backupRoot: this.backupRoot,
      local: {
        connected: true,
        host: process.env.DB_HOST || 'localhost',
        port: process.env.DB_PORT || '5432',
        database: process.env.DB_NAME || 'unicampus_erp',
        version: localVerRows[0]?.version || 'PostgreSQL',
        schemas: localSchemas,
      },
      live: liveStatus,
    };
  }

  private async getOrderedTables(target: 'LOCAL' | PgClient, schema: string): Promise<TableMeta[]> {
    this.assertValidIdentifier(schema, 'schema');

    const tableRows = await this.queryTarget(
      target,
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = $1 AND table_type = 'BASE TABLE'
       ORDER BY table_name ASC`,
      [schema],
    );

    const colRows = await this.queryTarget(
      target,
      `SELECT table_name, column_name, data_type, udt_name
       FROM information_schema.columns
       WHERE table_schema = $1
       ORDER BY table_name, ordinal_position`,
      [schema],
    );

    const pkRows = await this.queryTarget(
      target,
      `SELECT tc.table_name, kcu.column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
       WHERE tc.table_schema = $1 AND tc.constraint_type = 'PRIMARY KEY'
       ORDER BY tc.table_name, kcu.ordinal_position`,
      [schema],
    );

    const fkRows = await this.queryTarget(
      target,
      `SELECT tc.table_name AS child_table, ccu.table_name AS parent_table
       FROM information_schema.table_constraints tc
       JOIN information_schema.constraint_column_usage ccu
         ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
       WHERE tc.table_schema = $1 AND tc.constraint_type = 'FOREIGN KEY'
         AND ccu.table_schema = $1 AND tc.table_name <> ccu.table_name`,
      [schema],
    ).catch(() => []);

    const map = new Map<string, TableMeta>();
    for (const t of tableRows) {
      map.set(t.table_name, {
        tableName: t.table_name,
        columns: [],
        primaryKeys: [],
        dependsOn: [],
      });
    }
    for (const c of colRows) {
      const m = map.get(c.table_name);
      if (m) m.columns.push({ name: c.column_name, dataType: c.data_type, udtName: c.udt_name });
    }
    for (const p of pkRows) {
      const m = map.get(p.table_name);
      if (m && !m.primaryKeys.includes(p.column_name)) m.primaryKeys.push(p.column_name);
    }
    for (const fk of fkRows) {
      const m = map.get(fk.child_table);
      if (m && map.has(fk.parent_table) && !m.dependsOn.includes(fk.parent_table)) {
        m.dependsOn.push(fk.parent_table);
      }
    }

    // Topological sort (parents before children)
    const visited = new Set<string>();
    const visiting = new Set<string>();
    const ordered: TableMeta[] = [];

    const visit = (name: string) => {
      if (visited.has(name) || visiting.has(name)) return;
      visiting.add(name);
      const node = map.get(name);
      if (node) {
        for (const dep of node.dependsOn) visit(dep);
        visiting.delete(name);
        visited.add(name);
        ordered.push(node);
      }
    };
    for (const name of map.keys()) visit(name);
    return ordered;
  }

  private normalizeCellValue(val: any, col: { dataType: string; udtName: string }): any {
    if (val === null || val === undefined) return null;
    if (col.dataType === 'json' || col.dataType === 'jsonb') {
      return typeof val === 'string' ? val : JSON.stringify(val);
    }
    return val;
  }

  private async upsertTableRows(
    target: 'LOCAL' | PgClient,
    schema: string,
    meta: TableMeta,
    rows: any[],
  ): Promise<number> {
    if (rows.length === 0 || meta.columns.length === 0) return 0;

    // Intersect columns with what actually exists in target table
    const targetColRows = await this.queryTarget(
      target,
      `SELECT column_name, data_type, udt_name FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2`,
      [schema, meta.tableName],
    );
    if (targetColRows.length === 0) return 0;

    const targetColMap = new Map<string, { dataType: string; udtName: string }>();
    for (const c of targetColRows) {
      targetColMap.set(c.column_name, { dataType: c.data_type, udtName: c.udt_name });
    }

    const activeCols = meta.columns.filter((c) => targetColMap.has(c.name));
    if (activeCols.length === 0) return 0;

    const pks = meta.primaryKeys.filter((pk) => targetColMap.has(pk));
    const colListSql = activeCols.map((c) => `"${this.assertValidIdentifier(c.name, 'column')}"`).join(', ');
    const updateCols = activeCols.filter((c) => !pks.includes(c.name));
    const conflictSql =
      pks.length > 0
        ? updateCols.length > 0
          ? `ON CONFLICT (${pks.map((pk) => `"${pk}"`).join(', ')}) DO UPDATE SET ${updateCols
              .map((c) => `"${c.name}" = EXCLUDED."${c.name}"`)
              .join(', ')}`
          : `ON CONFLICT (${pks.map((pk) => `"${pk}"`).join(', ')}) DO NOTHING`
        : '';

    let synced = 0;
    const BATCH = 100;
    for (let i = 0; i < rows.length; i += BATCH) {
      const chunk = rows.slice(i, i + BATCH);
      const params: any[] = [];
      const tuples: string[] = [];

      for (const row of chunk) {
        const placeholders: string[] = [];
        for (const col of activeCols) {
          const targetType = targetColMap.get(col.name) || col;
          params.push(this.normalizeCellValue(row[col.name], targetType));
          placeholders.push(`$${params.length}`);
        }
        tuples.push(`(${placeholders.join(', ')})`);
      }

      const sql = `INSERT INTO "${schema}"."${meta.tableName}" (${colListSql}) VALUES ${tuples.join(', ')} ${conflictSql}`;
      try {
        await this.queryTarget(target, sql, params);
        synced += chunk.length;
      } catch (batchErr: any) {
        // Fallback row-by-row if a single row hits a unique/FK edge case
        for (const row of chunk) {
          const singleParams: any[] = [];
          const singlePh = activeCols.map((col) => {
            const targetType = targetColMap.get(col.name) || col;
            singleParams.push(this.normalizeCellValue(row[col.name], targetType));
            return `$${singleParams.length}`;
          });
          const singleSql = `INSERT INTO "${schema}"."${meta.tableName}" (${colListSql}) VALUES (${singlePh.join(', ')}) ${conflictSql}`;
          try {
            await this.queryTarget(target, singleSql, singleParams);
            synced += 1;
          } catch (rowErr: any) {
            this.logger.warn(`Skip row in ${schema}.${meta.tableName}: ${rowErr?.message}`);
          }
        }
      }
    }
    return synced;
  }

  /**
   * Create tenant-wise encrypted backup under BACKUP_ROOT_DIR (/var/backups/mederp/<schema>/)
   * Always updates LATEST_BACKUP.json.enc + keeps last 5 timestamped backups.
   */
  async createTenantBackup(
    schema: string,
    source: 'LOCAL' | 'LIVE' = 'LOCAL',
    liveCfg?: LiveDbConfig,
    existingRemoteClient?: PgClient,
  ) {
    this.assertValidIdentifier(schema, 'schema');
    let ownRemoteClient: PgClient | null = null;
    try {
      const target: 'LOCAL' | PgClient =
        source === 'LIVE'
          ? (existingRemoteClient || (ownRemoteClient = await this.connectRemote(liveCfg!)))
          : 'LOCAL';

      const tables = await this.getOrderedTables(target, schema);
      const dump: Record<string, any[]> = {};
      let totalRows = 0;

      for (const meta of tables) {
        const rows = await this.queryTarget(target, `SELECT * FROM "${schema}"."${meta.tableName}"`).catch(() => []);
        dump[meta.tableName] = rows;
        totalRows += rows.length;
      }

      const tenantDir = path.join(this.backupRoot, schema);
      this.ensureDir(tenantDir);

      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
      const payload = JSON.stringify(
        {
          schema,
          source,
          createdAt: now.toISOString(),
          tableCount: tables.length,
          totalRows,
          tables: dump,
        },
        null,
        2,
      );

      const versionedPath = path.join(tenantDir, `backup_${source.toLowerCase()}_${stamp}.json.enc`);
      const latestPath = path.join(tenantDir, 'LATEST_BACKUP.json.enc');
      const encryptedPayload = this.encryptBackupPayload(payload);

      fs.writeFileSync(versionedPath, encryptedPayload, { encoding: 'utf8', mode: 0o600 });
      fs.writeFileSync(latestPath, encryptedPayload, { encoding: 'utf8', mode: 0o600 });

      // Prune old timestamped backups (keep latest 5)
      const files = fs
        .readdirSync(tenantDir)
        .filter((f) => f.startsWith('backup_') && (f.endsWith('.json.enc') || f.endsWith('.json')))
        .sort()
        .reverse();
      for (const oldFile of files.slice(5)) {
        fs.unlinkSync(path.join(tenantDir, oldFile));
      }

      return {
        schema,
        source,
        totalRows,
        tableCount: tables.length,
        versionedPath,
        latestPath,
      };
    } finally {
      if (ownRemoteClient) await ownRemoteClient.end().catch(() => {});
    }
  }

  async backupAllTenants(source: 'LOCAL' | 'LIVE' = 'LOCAL', liveCfg?: LiveDbConfig, includePublic = true) {
    let remotePgClient: PgClient | null = null;
    try {
      const target: 'LOCAL' | PgClient =
        source === 'LIVE' ? (remotePgClient = await this.connectRemote(liveCfg!)) : 'LOCAL';
      const schemas = await this.listSchemas(target);
      if (includePublic) schemas.unshift('public');

      const results: any[] = [];
      for (const schema of schemas) {
        const res = await this.createTenantBackup(schema, source, liveCfg);
        results.push(res);
      }
      return {
        success: true,
        backupRoot: this.backupRoot,
        backups: results,
      };
    } finally {
      if (remotePgClient) await remotePgClient.end().catch(() => {});
    }
  }

  async listBackups() {
    this.ensureDir(this.backupRoot);
    const dirs = fs.readdirSync(this.backupRoot, { withFileTypes: true }).filter((d) => d.isDirectory());

    const tenants = dirs.map((d) => {
      const folderPath = path.join(this.backupRoot, d.name);
      const files = fs
        .readdirSync(folderPath)
        .filter((f) => f.endsWith('.json.enc') || f.endsWith('.json'))
        .map((f) => {
          const full = path.join(folderPath, f);
          const stat = fs.statSync(full);
          return {
            fileName: f,
            sizeBytes: stat.size,
            modifiedAt: stat.mtime.toISOString(),
            isLatest: f === 'LATEST_BACKUP.json.enc' || f === 'LATEST_BACKUP.json',
          };
        })
        .sort((a, b) => (a.isLatest ? -1 : b.isLatest ? 1 : b.modifiedAt.localeCompare(a.modifiedAt)));

      return {
        schema: d.name,
        slug: d.name.replace(/^tenant_/, ''),
        folderPath,
        files,
      };
    });

    return {
      backupRoot: this.backupRoot,
      tenants,
    };
  }

  async restoreBackup(
    schema: string,
    fileName = 'LATEST_BACKUP.json.enc',
    targetEnv: 'LOCAL' | 'LIVE' = 'LOCAL',
    liveCfg?: LiveDbConfig,
  ) {
    this.assertValidIdentifier(schema, 'schema');
    if (fileName.includes('..') || fileName.includes('/') || fileName.includes('\\')) {
      throw new BadRequestException('Invalid backup filename.');
    }

    let filePath = path.join(this.backupRoot, schema, fileName);
    if (!fs.existsSync(filePath) && fileName === 'LATEST_BACKUP.json.enc') {
      const legacyPath = path.join(this.backupRoot, schema, 'LATEST_BACKUP.json');
      if (fs.existsSync(legacyPath)) {
        filePath = legacyPath;
      }
    }
    if (!fs.existsSync(filePath)) {
      throw new BadRequestException(`Backup file not found: ${filePath}`);
    }

    const parsed = this.decryptBackupPayload(fs.readFileSync(filePath, 'utf8'));
    const tableDump: Record<string, any[]> = parsed?.tables || {};

    let remotePgClient: PgClient | null = null;
    try {
      const target: 'LOCAL' | PgClient =
        targetEnv === 'LIVE' ? (remotePgClient = await this.connectRemote(liveCfg!)) : 'LOCAL';

      if (targetEnv === 'LOCAL' && schema.startsWith('tenant_')) {
        await this.tenantSchemaService.provisionSchema(schema.replace(/^tenant_/, '')).catch(() => {});
      }

      const ordered = await this.getOrderedTables(target, schema);
      let rowsRestored = 0;
      for (const meta of ordered) {
        const rows = tableDump[meta.tableName];
        if (Array.isArray(rows) && rows.length > 0) {
          rowsRestored += await this.upsertTableRows(target, schema, meta, rows);
        }
      }

      return {
        success: true,
        schema,
        targetEnv,
        fileName,
        rowsRestored,
      };
    } finally {
      if (remotePgClient) await remotePgClient.end().catch(() => {});
    }
  }

  private async ensureDestTableFromSource(
    sourceTarget: 'LOCAL' | PgClient,
    destTarget: 'LOCAL' | PgClient,
    schema: string,
    tableName: string,
    primaryKeys: string[],
  ): Promise<boolean> {
    this.assertValidIdentifier(schema, 'schema');
    this.assertValidIdentifier(tableName, 'table');

    const destTableCheck = await this.queryTarget(
      destTarget,
      `SELECT 1 FROM information_schema.tables WHERE table_schema = $1 AND table_name = $2`,
      [schema, tableName],
    ).catch(() => []);
    if (destTableCheck.length > 0) return true;

    const colDefs = await this.queryTarget(
      sourceTarget,
      `SELECT a.attname AS column_name,
              pg_catalog.format_type(a.atttypid, a.atttypmod) AS full_type,
              a.attnotnull AS not_null
       FROM pg_catalog.pg_attribute a
       JOIN pg_catalog.pg_class c ON c.oid = a.attrelid
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1 AND c.relname = $2 AND a.attnum > 0 AND NOT a.attisdropped
       ORDER BY a.attnum`,
      [schema, tableName],
    ).catch(() => []);

    if (colDefs.length === 0) return false;

    const colSql = colDefs.map((c: any) => {
      const colName = this.assertValidIdentifier(c.column_name, 'column');
      const fullType = String(c.full_type || 'text').replace(new RegExp(`"${schema}"\\.`, 'g'), '');
      return `"${colName}" ${fullType}`;
    });
    if (primaryKeys.length > 0) {
      const pkCols = primaryKeys.map((pk) => `"${this.assertValidIdentifier(pk, 'column')}"`).join(', ');
      colSql.push(`PRIMARY KEY (${pkCols})`);
    }

    try {
      await this.queryTarget(
        destTarget,
        `CREATE TABLE IF NOT EXISTS "${schema}"."${tableName}" (${colSql.join(', ')})`,
      );
      return true;
    } catch (err: any) {
      this.logger.warn(`Could not auto-create "${schema}"."${tableName}" on destination: ${err?.message}`);
      return false;
    }
  }

  private async syncSingleSchemaWithClient(params: {
    schema: string;
    direction: 'LOCAL_TO_LIVE' | 'LIVE_TO_LOCAL';
    sourceTarget: 'LOCAL' | PgClient;
    destTarget: 'LOCAL' | PgClient;
    liveConfig: LiveDbConfig;
    remotePgClient: PgClient;
    progressEntry?: SyncSchemaProgress;
    onProgress?: () => void;
  }) {
    const {
      schema,
      direction,
      sourceTarget,
      destTarget,
      liveConfig,
      remotePgClient,
      progressEntry,
      onProgress,
    } = params;
    const destBackupSource: 'LOCAL' | 'LIVE' = direction === 'LOCAL_TO_LIVE' ? 'LIVE' : 'LOCAL';
    const backupRemoteClient = destBackupSource === 'LIVE' ? remotePgClient : undefined;
    const t0 = Date.now();

    const markProgress = (patch: Partial<SyncSchemaProgress>) => {
      if (!progressEntry) return;
      Object.assign(progressEntry, patch);
      progressEntry.durationMs = Date.now() - t0;
      onProgress?.();
    };

    try {
      this.assertValidIdentifier(schema, 'schema');
      markProgress({ status: 'BACKING_UP', progressPct: 5, currentTable: 'Pre-sync backup' });

      // Ensure destination schema exists
      if (schema.startsWith('tenant_')) {
        const slug = schema.replace(/^tenant_/, '');
        if (destTarget === 'LOCAL') {
          await this.tenantSchemaService.provisionSchema(slug).catch(() => {});
        } else {
          await this.queryTarget(destTarget, `CREATE SCHEMA IF NOT EXISTS "${schema}"`);
        }
      }

      // Automatic pre-sync backup of destination schema (using already-open remote connection)
      let preSyncBackup: string | undefined;
      const destHasSchema = await this.queryTarget(
        destTarget,
        `SELECT 1 FROM information_schema.schemata WHERE schema_name = $1`,
        [schema],
      ).catch(() => []);
      if (destHasSchema.length > 0) {
        const bRes = await this.createTenantBackup(
          schema,
          destBackupSource,
          destBackupSource === 'LIVE' ? liveConfig : undefined,
          backupRemoteClient,
        ).catch(() => null);
        preSyncBackup = bRes?.latestPath;
      }

      const sourceTables = await this.getOrderedTables(sourceTarget, schema);
      let tablesSynced = 0;
      let rowsSynced = 0;
      const tablesTotal = sourceTables.length;
      markProgress({
        status: 'SYNCING',
        tablesTotal,
        tablesSynced: 0,
        progressPct: tablesTotal === 0 ? 95 : 10,
        preSyncBackup,
        currentTable: sourceTables[0]?.tableName || undefined,
      });

      for (const meta of sourceTables) {
        markProgress({ currentTable: meta.tableName });

        if (destTarget !== 'LOCAL') {
          const tableReady = await this.ensureDestTableFromSource(
            sourceTarget,
            destTarget,
            schema,
            meta.tableName,
            meta.primaryKeys,
          );
          if (!tableReady) {
            tablesSynced++;
            const pct = tablesTotal > 0 ? Math.min(95, 10 + Math.round((tablesSynced / tablesTotal) * 85)) : 95;
            markProgress({ tablesSynced, rowsSynced, progressPct: pct });
            continue;
          }
        }

        const rows = await this.queryTarget(
          sourceTarget,
          `SELECT * FROM "${schema}"."${meta.tableName}"`,
        ).catch(() => []);

        if (rows.length > 0) {
          const count = await this.upsertTableRows(destTarget, schema, meta, rows);
          rowsSynced += count;
        }
        tablesSynced++;
        const pct = tablesTotal > 0 ? Math.min(95, 10 + Math.round((tablesSynced / tablesTotal) * 85)) : 95;
        markProgress({ tablesSynced, rowsSynced, progressPct: pct });
      }

      // Also save fresh latest backup of the newly synced data
      await this.createTenantBackup(
        schema,
        destBackupSource,
        destBackupSource === 'LIVE' ? liveConfig : undefined,
        backupRemoteClient,
      ).catch(() => null);

      const finalDuration = Date.now() - t0;
      markProgress({
        status: 'DONE',
        progressPct: 100,
        tablesSynced,
        tablesTotal,
        rowsSynced,
        preSyncBackup,
        currentTable: undefined,
        durationMs: finalDuration,
      });

      return {
        schema,
        tablesSynced,
        rowsSynced,
        preSyncBackup,
        durationMs: finalDuration,
      };
    } catch (schemaErr: any) {
      const errMsg = schemaErr?.message || 'Schema sync failed';
      const finalDuration = Date.now() - t0;
      markProgress({
        status: 'ERROR',
        progressPct: 100,
        error: errMsg,
        currentTable: undefined,
        durationMs: finalDuration,
      });
      return {
        schema,
        tablesSynced: 0,
        rowsSynced: 0,
        durationMs: finalDuration,
        error: errMsg,
      };
    }
  }

  private async resolveSchemasList(
    sourceTarget: 'LOCAL' | PgClient,
    tenantSlug?: string,
    includePublic = true,
  ): Promise<string[]> {
    let schemasToSync: string[] = [];
    if (tenantSlug && tenantSlug !== 'ALL') {
      const cleanSlug = this.tenantSchemaService.resolveTenantSlug(tenantSlug);
      schemasToSync = [`tenant_${cleanSlug}`];
    } else {
      schemasToSync = await this.listSchemas(sourceTarget);
    }
    if (includePublic && !schemasToSync.includes('public')) {
      schemasToSync.unshift('public');
    }
    return schemasToSync;
  }

  private pruneOldJobs() {
    const cutoff = Date.now() - 60 * 60 * 1000;
    for (const [id, job] of this.syncJobs.entries()) {
      const ts = new Date(job.startedAt).getTime();
      if (job.status !== 'RUNNING' && ts < cutoff) {
        this.syncJobs.delete(id);
      }
    }
  }

  async startSyncJob(params: {
    direction: 'LOCAL_TO_LIVE' | 'LIVE_TO_LOCAL';
    tenantSlug?: string;
    includePublic?: boolean;
    liveConfig: LiveDbConfig;
  }) {
    const { direction, tenantSlug, includePublic = true, liveConfig } = params;
    if (!['LOCAL_TO_LIVE', 'LIVE_TO_LOCAL'].includes(direction)) {
      throw new BadRequestException('direction must be LOCAL_TO_LIVE or LIVE_TO_LOCAL');
    }

    this.pruneOldJobs();
    const remotePgClient = await this.connectRemote(liveConfig);
    const sourceTarget: 'LOCAL' | PgClient = direction === 'LOCAL_TO_LIVE' ? 'LOCAL' : remotePgClient;
    const destTarget: 'LOCAL' | PgClient = direction === 'LOCAL_TO_LIVE' ? remotePgClient : 'LOCAL';

    let schemasToSync: string[] = [];
    try {
      schemasToSync = await this.resolveSchemasList(sourceTarget, tenantSlug, includePublic);
    } catch (err) {
      await remotePgClient.end().catch(() => {});
      throw err;
    }

    const jobId = crypto.randomUUID();
    const job: SyncJobState = {
      jobId,
      direction,
      status: 'RUNNING',
      startedAt: new Date().toISOString(),
      totalSchemas: schemasToSync.length,
      completedSchemas: 0,
      overallPct: 0,
      totalRowsSynced: 0,
      schemas: schemasToSync.map((schema) => ({
        schema,
        slug: schema === 'public' ? 'public' : schema.replace(/^tenant_/, ''),
        status: 'PENDING',
        progressPct: 0,
        tablesTotal: 0,
        tablesSynced: 0,
        rowsSynced: 0,
        durationMs: 0,
      })),
    };
    this.syncJobs.set(jobId, job);

    const recomputeOverall = () => {
      const total = job.schemas.length || 1;
      const pctSum = job.schemas.reduce((sum, s) => sum + s.progressPct, 0);
      job.overallPct = Math.round(pctSum / total);
      job.completedSchemas = job.schemas.filter((s) => s.status === 'DONE' || s.status === 'ERROR').length;
      job.totalRowsSynced = job.schemas.reduce((sum, s) => sum + (s.rowsSynced || 0), 0);
    };

    // Execute sync asynchronously without holding HTTP connection open (zero proxy timeout)
    setImmediate(async () => {
      try {
        for (const entry of job.schemas) {
          await this.syncSingleSchemaWithClient({
            schema: entry.schema,
            direction,
            sourceTarget,
            destTarget,
            liveConfig,
            remotePgClient,
            progressEntry: entry,
            onProgress: recomputeOverall,
          });
          recomputeOverall();
        }
        job.status = 'COMPLETED';
        job.overallPct = 100;
        job.finishedAt = new Date().toISOString();
      } catch (err: any) {
        job.status = 'FAILED';
        job.error = err?.message || 'Sync job failed';
        job.finishedAt = new Date().toISOString();
      } finally {
        await remotePgClient.end().catch(() => {});
      }
    });

    return {
      success: true,
      jobId,
      backupRoot: this.backupRoot,
      job,
    };
  }

  getSyncJobStatus(jobId: string) {
    const job = this.syncJobs.get(jobId);
    if (!job) {
      throw new BadRequestException(`Sync job "${jobId}" not found or expired.`);
    }
    return {
      success: true,
      backupRoot: this.backupRoot,
      job,
    };
  }

  /**
   * Bidirectional Sync: LOCAL_TO_LIVE or LIVE_TO_LOCAL (supports optional single schema)
   * Automatically creates a pre-sync encrypted tenant backup under BACKUP_ROOT_DIR/<schema>/
   */
  async syncDatabases(params: {
    direction: 'LOCAL_TO_LIVE' | 'LIVE_TO_LOCAL';
    tenantSlug?: string; // 'ALL' or specific slug
    schema?: string;
    includePublic?: boolean;
    liveConfig: LiveDbConfig;
  }) {
    const { direction, tenantSlug, schema: explicitSchema, includePublic = true, liveConfig } = params;
    if (!['LOCAL_TO_LIVE', 'LIVE_TO_LOCAL'].includes(direction)) {
      throw new BadRequestException('direction must be LOCAL_TO_LIVE or LIVE_TO_LOCAL');
    }

    const remotePgClient = await this.connectRemote(liveConfig);
    try {
      const sourceTarget: 'LOCAL' | PgClient = direction === 'LOCAL_TO_LIVE' ? 'LOCAL' : remotePgClient;
      const destTarget: 'LOCAL' | PgClient = direction === 'LOCAL_TO_LIVE' ? remotePgClient : 'LOCAL';

      const schemasToSync = explicitSchema
        ? [explicitSchema]
        : await this.resolveSchemasList(sourceTarget, tenantSlug, includePublic);

      const report: Array<{
        schema: string;
        tablesSynced: number;
        rowsSynced: number;
        preSyncBackup?: string;
        durationMs: number;
        error?: string;
      }> = [];

      for (const schema of schemasToSync) {
        const res = await this.syncSingleSchemaWithClient({
          schema,
          direction,
          sourceTarget,
          destTarget,
          liveConfig,
          remotePgClient,
        });
        report.push(res);
      }

      return {
        success: true,
        direction,
        backupRoot: this.backupRoot,
        report,
      };
    } finally {
      await remotePgClient.end().catch(() => {});
    }
  }
}
