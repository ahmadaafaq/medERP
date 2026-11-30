import { Controller, Get, Post, Body, Param, HttpCode, HttpStatus } from '@nestjs/common';
import { ApiTags, ApiBearerAuth, ApiOperation } from '@nestjs/swagger';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { DbSyncService, LiveDbConfig } from './db-sync.service';

@ApiTags('SuperAdmin DB Sync & Backups')
@ApiBearerAuth()
@Roles(UserRole.SUPER_ADMIN)
@Controller('db-sync')
export class DbSyncController {
  constructor(private readonly dbSyncService: DbSyncService) {}

  @Post('test-connection')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Test Local & Live PostgreSQL connections and list tenant schemas' })
  testConnection(@Body() body: { liveConfig?: LiveDbConfig }) {
    return this.dbSyncService.testConnection(body?.liveConfig);
  }

  @Get('backups')
  @ApiOperation({ summary: 'List tenant-wise encrypted backup folders under BACKUP_ROOT_DIR (/var/backups/mederp)' })
  listBackups() {
    return this.dbSyncService.listBackups();
  }

  @Post('backup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Create tenant-wise backup (specific tenant or ALL) and update LATEST_BACKUP.json' })
  createBackup(
    @Body()
    body: {
      schema?: string; // 'ALL' or 'tenant_slug'
      source?: 'LOCAL' | 'LIVE';
      includePublic?: boolean;
      liveConfig?: LiveDbConfig;
    },
  ) {
    const source = body?.source || 'LOCAL';
    if (!body?.schema || body.schema === 'ALL') {
      return this.dbSyncService.backupAllTenants(source, body?.liveConfig, body?.includePublic ?? true);
    }
    return this.dbSyncService.createTenantBackup(body.schema, source, body?.liveConfig);
  }

  @Post('restore')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Restore a tenant backup file into Local or Live PostgreSQL' })
  restoreBackup(
    @Body()
    body: {
      schema: string;
      fileName?: string;
      targetEnv?: 'LOCAL' | 'LIVE';
      liveConfig?: LiveDbConfig;
    },
  ) {
    return this.dbSyncService.restoreBackup(
      body.schema,
      body.fileName || 'LATEST_BACKUP.json',
      body.targetEnv || 'LOCAL',
      body.liveConfig,
    );
  }

  @Post('sync')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Bidirectional sync between Local PostgreSQL and Live PostgreSQL with auto-backup' })
  syncDatabases(
    @Body()
    body: {
      direction: 'LOCAL_TO_LIVE' | 'LIVE_TO_LOCAL';
      tenantSlug?: string;
      schema?: string;
      includePublic?: boolean;
      liveConfig: LiveDbConfig;
    },
  ) {
    return this.dbSyncService.syncDatabases(body);
  }

  @Post('start-job')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Start asynchronous DB sync job with live per-tenant progress tracking' })
  startSyncJob(
    @Body()
    body: {
      direction: 'LOCAL_TO_LIVE' | 'LIVE_TO_LOCAL';
      tenantSlug?: string;
      includePublic?: boolean;
      liveConfig: LiveDbConfig;
    },
  ) {
    return this.dbSyncService.startSyncJob(body);
  }

  @Get('job/:jobId')
  @ApiOperation({ summary: 'Poll real-time tenant-wise DB sync progress' })
  getSyncJobStatus(@Param('jobId') jobId: string) {
    return this.dbSyncService.getSyncJobStatus(jobId);
  }
}
