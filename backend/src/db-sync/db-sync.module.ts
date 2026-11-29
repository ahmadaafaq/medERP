import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { DbSyncController } from './db-sync.controller';
import { DbSyncService } from './db-sync.service';

@Module({
  imports: [DatabaseModule],
  controllers: [DbSyncController],
  providers: [DbSyncService],
  exports: [DbSyncService],
})
export class DbSyncModule {}
