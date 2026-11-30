import { Module, MiddlewareConsumer, NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { DatabaseModule } from './database/database.module';
import { AuthModule } from './auth/auth.module';
import { TenantsModule } from './tenants/tenants.module';
import { UsersModule } from './users/users.module';
import { AttendanceModule } from './attendance/attendance.module';
import { HealthModule } from './health/health.module';
import { OnboardingModule } from './onboarding/onboarding.module';
import { ExaminationModule } from './examination/examination.module';
import { FeesModule } from './fees/fees.module';
import { LibraryModule } from './library/library.module';
import { LogbookModule } from './logbook/logbook.module';
import { FilesModule } from './files/files.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { CollegeMasterModule } from './college-master/college-master.module';
import { StudentMasterModule } from './student-master/student-master.module';
import { AdminMasterModule } from './admin-master/admin-master.module';
import { TimetableModule } from './timetable/timetable.module';
import { MedicalTimetableModule } from './medical-timetable/medical-timetable.module';
import { MedicalLogbookModule } from './medical-logbook/medical-logbook.module';
import { LessonModule } from './lesson/lesson.module';
import { RepositoryModule } from './repository/repository.module';
import { PlacementDriveModule } from './placement-drive/placement-drive.module';
import { NoticesModule } from './notices/notices.module';
import { CommunicationModule } from './communication/communication.module';
import { FirmsModule } from './firms/firms.module';
import { InternshipsModule } from './internships/internships.module';
import { IncubationCellModule } from './incubation-cell/incubation-cell.module';
import { StudentCredentialsModule } from './student-credentials/student-credentials.module';
import { ObeModule } from './obe/obe.module';
import { DbSyncModule } from './db-sync/db-sync.module';
import { SrmsModule } from './srms/srms.module';
import { TenantMiddleware } from './common/middleware/tenant.middleware';
import { LoggerModule } from './common/logger/logger.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { TenantIsolationGuard } from './common/guards/tenant-isolation.guard';
import { TenantLicenseGuard } from './common/guards/tenant-license.guard';
import configuration from './config/configuration';
import { validationSchema } from './config/joi.validation';

@Module({
  imports: [
    LoggerModule,
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env.local', '.env', 'backend/.env', '../.env'],
      load: [configuration],
      validationSchema: validationSchema,
    }),
    ThrottlerModule.forRoot([{ ttl: 60000, limit: 120 }]),
    DatabaseModule,
    AuthModule,
    TenantsModule,
    UsersModule,
    AttendanceModule,
    HealthModule,
    OnboardingModule,
    ExaminationModule,
    FeesModule,
    LibraryModule,
    LogbookModule,
    FilesModule,
    AnalyticsModule,
    CollegeMasterModule,
    StudentMasterModule,
    AdminMasterModule,
    TimetableModule,
    MedicalTimetableModule,
    MedicalLogbookModule,
    LessonModule,
    RepositoryModule,
    PlacementDriveModule,
    NoticesModule,
    CommunicationModule,
    FirmsModule,
    InternshipsModule,
    IncubationCellModule,
    StudentCredentialsModule,
    ObeModule,
    DbSyncModule,
    SrmsModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RolesGuard,
    },
    {
      provide: APP_GUARD,
      useClass: TenantIsolationGuard,
    },
    {
      provide: APP_GUARD,
      useClass: TenantLicenseGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(TenantMiddleware).forRoutes('*');
  }
}
