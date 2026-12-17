import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Query,
  Body,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { Roles } from '../common/decorators/roles.decorator';
import { SkipTransform } from '../common/decorators/skip-transform.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { TenantSlug } from '../common/decorators/tenant.decorator';
import { UserRole } from '../common/enums/role.enum';
import { JwtPayload } from '../auth/strategies/jwt.strategy';
import { SrmsMasterService } from './srms-master.service';
import { SrmsTimetableService } from './srms-timetable.service';
import { SrmsOperationsService } from './srms-operations.service';

const ALL_ROLES: UserRole[] = [
  UserRole.SUPER_ADMIN,
  UserRole.COLLEGE_ADMIN,
  UserRole.ADMIN,
  UserRole.HOD,
  UserRole.DQAC,
  UserRole.FACULTY,
  UserRole.CLERK,
  UserRole.STUDENT,
  UserRole.STAFF,
  UserRole.WARDEN,
];

const TIMETABLE_MANAGE_ROLES: UserRole[] = [
  UserRole.SUPER_ADMIN,
  UserRole.COLLEGE_ADMIN,
  UserRole.ADMIN,
  UserRole.HOD,
  UserRole.CLERK,
  UserRole.FACULTY,
];

const ADMIN_ROLES: UserRole[] = [
  UserRole.SUPER_ADMIN,
  UserRole.COLLEGE_ADMIN,
  UserRole.ADMIN,
];

const ADMIN_CLERK_ROLES: UserRole[] = [
  UserRole.SUPER_ADMIN,
  UserRole.COLLEGE_ADMIN,
  UserRole.ADMIN,
  UserRole.HOD,
  UserRole.CLERK,
];

@ApiTags('SRMS & Portal Integrations')
@ApiBearerAuth()
@SkipTransform()
@Controller('srms')
export class SrmsController {
  constructor(
    private readonly masterService: SrmsMasterService,
    private readonly timetableService: SrmsTimetableService,
    private readonly operationsService: SrmsOperationsService,
  ) {}

  // ─── MASTER DATA ──────────────────────────────────────────────────────────

  @Get('colleges')
  @Roles(...ALL_ROLES)
  getColleges(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query('tenant') tenant?: string,
    @Query('tenantSlug') tenantSlug?: string,
    @Query('sync') sync?: string,
    @Query('include_inactive') includeInactive?: string,
    @Query('all') all?: string,
  ) {
    return this.masterService.getColleges(verifiedSlug, user, {
      tenant: tenant || tenantSlug,
      sync: sync === 'true',
      includeInactive: includeInactive === 'true' || all === 'true',
    });
  }

  @Post('colleges')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postColleges(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
  ) {
    const action = String(body.action || '').toLowerCase().trim();
    const isMutation =
      ['deactivate', 'delete', 'restore', 'activate', 'create', 'update'].includes(action) ||
      Boolean(body.name && !body.action && !body.sync);
    if (
      isMutation &&
      !ADMIN_ROLES.includes(user.role)
    ) {
      throw new ForbiddenException('College mutation requires administrator privileges');
    }
    return this.masterService.handleCollegesPost(verifiedSlug, user, body);
  }

  @Delete('colleges')
  @Roles(...ADMIN_ROLES)
  deleteColleges(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query('id') id?: string,
    @Query('code') code?: string,
    @Query('slug') slugParam?: string,
    @Query('tenant') tenant?: string,
    @Query('tenantSlug') tenantSlug?: string,
  ) {
    const targetId = id || code || slugParam || '';
    if (!targetId) throw new BadRequestException('Missing college ID');
    return this.masterService.deactivateCollege(
      verifiedSlug,
      user,
      targetId,
      tenant || tenantSlug,
    );
  }

  @Get('courses')
  @Roles(...ALL_ROLES)
  getCourses(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string>,
  ) {
    return this.masterService.getCourses(
      verifiedSlug,
      user,
      query.colgcd || query.colg_cd,
      query.tenant || query.tenantSlug,
      query.include_inactive === 'true',
    );
  }

  @Post('courses')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postCourses(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
  ) {
    return this.masterService.getCourses(
      verifiedSlug,
      user,
      String(body.colgcd || body.colg_cd || '').trim(),
      String(body.tenant || body.tenantSlug || '').trim(),
      body.include_inactive === true || String(body.include_inactive) === 'true',
    );
  }

  @Get('branches')
  @Roles(...ALL_ROLES)
  getBranches(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string>,
  ) {
    return this.masterService.getBranches(
      verifiedSlug,
      user,
      query.colgcd || query.colg_cd,
      query.coursecd || query.course_cd || query.course,
      query.tenant || query.tenantSlug,
    );
  }

  @Post('branches')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postBranches(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
  ) {
    return this.masterService.getBranches(
      verifiedSlug,
      user,
      String(body.colgcd || body.colg_cd || '').trim(),
      String(body.coursecd || body.course_cd || '').trim(),
      String(body.tenant || body.tenantSlug || '').trim(),
    );
  }

  @Get('batches')
  @Roles(...ALL_ROLES)
  getBatches(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string>,
  ) {
    return this.masterService.getBatches(
      verifiedSlug,
      user,
      query.colgcd || query.colg_cd,
      query.coursecd || query.course_cd || query.course,
      query.branchcd || query.branch_cd || query.department_id || query.departmentId,
      query.tenant || query.tenantSlug,
    );
  }

  @Post('batches')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postBatches(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
  ) {
    return this.masterService.getBatches(
      verifiedSlug,
      user,
      String(body.colgcd || body.colg_cd || '').trim(),
      String(body.coursecd || body.course_cd || '').trim(),
      String(body.branchcd || body.branch_cd || body.department_id || body.departmentId || '').trim(),
      String(body.tenant || body.tenantSlug || '').trim(),
    );
  }

  @Get('semesters')
  @Roles(...ALL_ROLES)
  getSemesters(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string>,
  ) {
    return this.masterService.getSemesters(verifiedSlug, user, {
      colgcd: query.colgcd || query.colg_cd || '1',
      coursecd: query.coursecd || query.course_cd || '1',
      branchcd: query.branchcd || query.branch_cd || query.ddl_branch || '1',
      batchcd: query.batchcd || query.batch_cd || query.ddl_batch || '18',
      tenant: query.tenant || query.tenantSlug,
    });
  }

  @Post('semesters')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postSemesters(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
  ) {
    return this.masterService.getSemesters(verifiedSlug, user, {
      colgcd: String(body.colgcd || body.colg_cd || '1'),
      coursecd: String(body.coursecd || body.course_cd || '1'),
      branchcd: String(body.branchcd || body.branch_cd || body.ddl_branch || '1'),
      batchcd: String(body.batchcd || body.batch_cd || body.ddl_batch || '18'),
      tenant: String(body.tenant || body.tenantSlug || ''),
    });
  }

  @Get('sessions')
  @Roles(...ALL_ROLES)
  getSessions(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string>,
  ) {
    return this.masterService.getSessions(
      verifiedSlug,
      user,
      query.colgcd || query.colg_cd,
      query.tenant || query.tenantSlug,
    );
  }

  @Post('sessions')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postSessions(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
  ) {
    return this.masterService.getSessions(
      verifiedSlug,
      user,
      String(body.colgcd || body.colg_cd || '').trim(),
      String(body.tenant || body.tenantSlug || '').trim(),
    );
  }

  @Get('all-subjects')
  @Roles(...ALL_ROLES)
  getAllSubjects(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string>,
  ) {
    return this.masterService.getAllSubjects(verifiedSlug, user, {
      colgcd: query.colgcd || query.colg_cd,
      coursecd: query.coursecd || query.course_cd,
      branchcd: query.branchcd || query.branch_cd,
      batchcd: query.batchcd || query.batch_cd,
      semcd: query.semcd || query.sem_cd,
      seccd: query.seccd || query.sec_cd || query.section,
      tenant: query.tenant || query.tenantSlug,
    });
  }

  @Post('all-subjects')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postAllSubjects(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
  ) {
    return this.masterService.getAllSubjects(verifiedSlug, user, {
      colgcd: String(body.colgcd || body.colg_cd || '').trim(),
      coursecd: String(body.coursecd || body.course_cd || '').trim(),
      branchcd: String(body.branchcd || body.branch_cd || '').trim(),
      batchcd: String(body.batchcd || body.batch_cd || '').trim(),
      semcd: String(body.semcd || body.sem_cd || '').trim(),
      seccd: String(body.seccd || body.sec_cd || body.section || '').trim(),
      tenant: String(body.tenant || body.tenantSlug || '').trim(),
    });
  }

  @Get('subjects')
  @Roles(...ALL_ROLES)
  getSubjectsAlias(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string>,
  ) {
    return this.getAllSubjects(verifiedSlug, user, query);
  }

  @Post('subjects')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postSubjectsAlias(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
  ) {
    return this.postAllSubjects(verifiedSlug, user, body);
  }

  @Get('timetable-subjects')
  @Roles(...ALL_ROLES)
  getTimetableSubjects(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string>,
  ) {
    return this.masterService.getTimetableSubjects(verifiedSlug, user, {
      course: String(query.course || query.course_cd || '13').trim(),
      branch: Number(query.branch || query.branch_cd || 1),
      batch: Number(query.batch || query.batch_cd || 2),
      semester: Number(query.semester || query.sem_cd || 3),
      section: Number(query.section || query.sec_cd || 1),
      colgcd: Number(query.colgcd || query.colg_cd || 1),
      tenant: query.tenant || query.tenantSlug,
    });
  }

  @Post('timetable-subjects')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postTimetableSubjects(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
  ) {
    return this.masterService.getTimetableSubjects(verifiedSlug, user, {
      course: String(body.course || body.course_cd || '13').trim(),
      branch: Number(body.branch || body.branch_cd || 1),
      batch: Number(body.batch || body.batch_cd || 2),
      semester: Number(body.semester || body.sem_cd || 3),
      section: Number(body.section || body.sec_cd || 1),
      colgcd: Number(body.colgcd || body.colg_cd || 1),
      tenant: body.tenant || body.tenantSlug,
    });
  }

  // ─── TIMETABLE OPERATIONS ─────────────────────────────────────────────────

  @Get('timetable-schedule')
  @Roles(...ALL_ROLES)
  getTimetableSchedule(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, string>,
  ) {
    return this.timetableService.getTimetableSchedule(verifiedSlug, user, query);
  }

  @Post('add-event')
  @Roles(...TIMETABLE_MANAGE_ROLES)
  async postAddEvent(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
    @Query('tenant') queryTenant: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.timetableService.addEvent(verifiedSlug, user, body, queryTenant);
    res.status(result.statusCode);
    return result.payload;
  }

  @Delete('add-event')
  @Roles(...TIMETABLE_MANAGE_ROLES)
  deleteAddEvent(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query('id') id?: string,
    @Query('colgcd') colgcd?: string,
    @Query('tenant') queryTenant?: string,
  ) {
    if (!id) throw new BadRequestException('Event ID required for rollback deletion');
    return this.timetableService.rollbackDeleteAddEvent(
      verifiedSlug,
      user,
      id,
      colgcd || '1',
      queryTenant,
    );
  }

  @Post('update-event')
  @HttpCode(HttpStatus.OK)
  @Roles(...TIMETABLE_MANAGE_ROLES)
  postUpdateEvent(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
    @Query('tenant') queryTenant?: string,
  ) {
    if (!body?.id && !body?.eventId) {
      throw new BadRequestException('Event ID is required for update');
    }
    return this.timetableService.updateEvent(verifiedSlug, user, body, queryTenant);
  }

  @Put('update-event')
  @Roles(...TIMETABLE_MANAGE_ROLES)
  putUpdateEvent(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
    @Query('tenant') queryTenant?: string,
  ) {
    return this.postUpdateEvent(verifiedSlug, user, body, queryTenant);
  }

  @Post('delete-event')
  @HttpCode(HttpStatus.OK)
  @Roles(...TIMETABLE_MANAGE_ROLES)
  postDeleteEvent(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
    @Query('tenant') queryTenant?: string,
  ) {
    if (!body?.id && !body?.eventId && !body?.postgres_id && !body?.postgresId) {
      throw new BadRequestException('Event ID is required for deletion');
    }
    return this.timetableService.deleteEvent(verifiedSlug, user, body, queryTenant);
  }

  @Delete('delete-event')
  @Roles(...TIMETABLE_MANAGE_ROLES)
  deleteDeleteEvent(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
    @Query('tenant') queryTenant?: string,
  ) {
    return this.postDeleteEvent(verifiedSlug, user, body, queryTenant);
  }

  @Post('copy-lecture')
  @HttpCode(HttpStatus.OK)
  @Roles(...TIMETABLE_MANAGE_ROLES)
  copyLecture(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
    @Query('tenant') queryTenant?: string,
  ) {
    if (!body.FromDate || !body.ToDate || !body.FromDate1new || !body.ToDate1new) {
      throw new BadRequestException('FromDate, ToDate, FromDate1new, ToDate1new are required (YYYY-MM-DD).');
    }
    return this.timetableService.copyLecture(verifiedSlug, user, body, queryTenant);
  }

  @Get('load-camera')
  @Roles(...ALL_ROLES)
  getLoadCamera(@Query('colgcd') colgcd?: string, @Query('colg_cd') colg_cd?: string) {
    return this.timetableService.loadCamera(Number(colgcd || colg_cd || 1));
  }

  @Post('load-camera')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postLoadCamera(@Body() body: Record<string, any> = {}) {
    return this.timetableService.loadCamera(Number(body.colgcd || body.colg_cd || 1));
  }

  // ─── ATTENDANCE, PUNCHES, LIBRARY & SYNC ──────────────────────────────────

  @Get('emp-punches')
  @Roles(...ALL_ROLES)
  getEmpPunches(
    @Query() query: Record<string, string>,
    @CurrentUser() user: JwtPayload,
    @Req() req: Request,
  ) {
    const cookies = (req as any).cookies || {};
    const empid = String(
      query.empid || query.emp_id || cookies.empid || cookies.emp_id || user?.emp_id || 'T/99/1203',
    ).trim();
    const devicecd = String(
      query.DEVICECD || query.devicecd || cookies.devicecd || user?.devicecd || '30103',
    ).trim();
    return this.operationsService.getEmpPunches(empid, devicecd);
  }

  @Post('emp-punches')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postEmpPunches(
    @Body() body: Record<string, any> = {},
    @CurrentUser() user: JwtPayload,
    @Req() req: Request,
  ) {
    const cookies = (req as any).cookies || {};
    const empid = String(
      body.empid || body.emp_id || cookies.empid || cookies.emp_id || user?.emp_id || 'T/99/1203',
    ).trim();
    const devicecd = String(
      body.DEVICECD || body.devicecd || cookies.devicecd || user?.devicecd || '30103',
    ).trim();
    return this.operationsService.getEmpPunches(empid, devicecd);
  }

  @Post('daily-punch')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postDailyPunch(@Body() body: Record<string, any> = {}) {
    const todayStr = new Date().toISOString().split('T')[0];
    return this.operationsService.getDailyPunch(
      String(body.LocId || body.locId || '7'),
      String(body.date || todayStr),
      String(body.punch_typ || body.punch_type || '1'),
    );
  }

  @Post('leave-view')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postLeaveView(@Body() body: Record<string, any> = {}) {
    const currentYear = String(new Date().getFullYear());
    const frmyr = String(body.frmyr || currentYear);
    return this.operationsService.getLeaveView(
      String(body.LocId || body.locId || '7'),
      frmyr,
      String(body.toyr || frmyr),
    );
  }

  @Post('lecture-status')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postLectureStatus(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
  ) {
    return this.operationsService.getLectureStatus(verifiedSlug, user, body);
  }

  @Get('attendance-date-range')
  @Roles(...ALL_ROLES)
  getAttendanceDateRange(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, any>,
  ) {
    return this.operationsService.getAttendanceDateRange(verifiedSlug, user, query);
  }

  @Get('student-attendance')
  @Roles(...ALL_ROLES)
  getStudentAttendance(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, any>,
  ) {
    return this.operationsService.getStudentAttendance(verifiedSlug, user, query);
  }

  @Post('student-attendance')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postStudentAttendance(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
  ) {
    return this.operationsService.getStudentAttendance(verifiedSlug, user, body);
  }

  @Post('student-individual-attendance')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postStudentIndividualAttendance(@Body() body: Record<string, any> = {}) {
    return this.operationsService.getStudentIndividualAttendance(body);
  }

  @Get('library')
  @Roles(...ALL_ROLES)
  getLibrary(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, any>,
  ) {
    return this.operationsService.searchLibrary(verifiedSlug, user, query);
  }

  @Post('library')
  @HttpCode(HttpStatus.OK)
  @Roles(...ALL_ROLES)
  postLibrary(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
  ) {
    return this.operationsService.searchLibrary(verifiedSlug, user, body);
  }

  @Get('students/sync')
  @Roles(...ADMIN_CLERK_ROLES)
  getSyncStudents(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: Record<string, any>,
  ) {
    return this.operationsService.syncStudents(verifiedSlug, user, query);
  }

  @Post('students/sync')
  @HttpCode(HttpStatus.OK)
  @Roles(...ADMIN_CLERK_ROLES)
  postSyncStudents(
    @TenantSlug() verifiedSlug: string,
    @CurrentUser() user: JwtPayload,
    @Body() body: Record<string, any> = {},
  ) {
    return this.operationsService.syncStudents(verifiedSlug, user, body);
  }
}
