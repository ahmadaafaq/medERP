import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { AttendanceModule } from '../attendance/attendance.module';
import { LibraryModule } from '../library/library.module';
import { StudentMasterModule } from '../student-master/student-master.module';
import { SrmsController } from './srms.controller';
import { SrmsMasterService } from './srms-master.service';
import { SrmsTimetableService } from './srms-timetable.service';
import { SrmsOperationsService } from './srms-operations.service';

@Module({
  imports: [DatabaseModule, AttendanceModule, LibraryModule, StudentMasterModule],
  controllers: [SrmsController],
  providers: [SrmsMasterService, SrmsTimetableService, SrmsOperationsService],
  exports: [SrmsMasterService, SrmsTimetableService, SrmsOperationsService],
})
export class SrmsModule {}
