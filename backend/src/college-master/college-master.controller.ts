import {
  Controller, Get, Post, Put, Delete, Body, Param, Query, UseGuards, Req, Headers,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { CollegeMasterService, SRMS_FIRM_LOCATIONS } from './college-master.service';
import {
  CreateCollegeDto, UpdateCollegeDto,
  CreateCourseDto, UpdateCourseDto,
  CreateBatchDto, UpdateBatchDto,
  CreateBranchDto, UpdateBranchDto,
  CreateSessionDto, UpdateSessionDto,
  CreateProfessionalDto, UpdateProfessionalDto,
  CreateGroupDto, UpdateGroupDto, AssignGroupMembersDto,
  CreateResidencyDto, UpdateResidencyDto,
  CreateSectionDto, UpdateSectionDto,
  UpdateHodScopeDto,
} from './dto/college-master.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { Public } from '../common/decorators/public.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { TenantSlug } from '../common/decorators/tenant.decorator';
import { JwtPayload } from '../auth/strategies/jwt.strategy';
import { UserRole } from '../common/enums/role.enum';
import { RolesGuard } from '../common/guards/roles.guard';

@ApiTags('College Master')
@ApiBearerAuth()
@Controller('college-master')
export class CollegeMasterController {
  constructor(private readonly collegeMasterService: CollegeMasterService) {}

  // ─── 1. COLLEGES ──────────────────────────────────────────────────────────
  @Public()
  @Get('colleges')
  @ApiOperation({ summary: 'List Colleges (Tenants) — tenant-scoped' })
  async listColleges(
    @TenantSlug() tenant: string,
    @CurrentUser() user?: JwtPayload,
    @Query('include_inactive') includeInactive?: string,
    @Query('tenantId') tenantIdQuery?: string,
    @Query('tenant') tenantQuery?: string,
    @Headers('x-tenant-id') tenantIdHeader?: string,
    @Headers('x-tenant-slug') tenantSlugHeader?: string,
  ) {
    const targetTenant = (tenantQuery || tenantIdQuery || tenantIdHeader || tenant || tenantSlugHeader || user?.tenantId || user?.tenantSlug || undefined);
    const data = await this.collegeMasterService.listColleges(user, targetTenant, includeInactive === 'true');
    return { success: true, data };
  }

  @Post('colleges/sync-external')
  @ApiOperation({ summary: 'Sync Colleges from SRMS ERP portal API' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async syncExternalCollegesPost(
    @TenantSlug() tenant: string,
    @CurrentUser() user?: JwtPayload,
    @Query('tenantId') tenantIdQuery?: string,
    @Headers('x-tenant-id') tenantIdHeader?: string,
  ) {
    const targetTenant = (tenantIdQuery || tenantIdHeader || tenant || user?.tenantId || user?.tenantSlug || undefined);
    const data = await this.collegeMasterService.syncExternalColleges(targetTenant);
    return { success: true, message: 'Colleges synced successfully from SRMS portal API and saved to PostgreSQL under tenant', data };
  }

  @Get('colleges/sync-external')
  @ApiOperation({ summary: 'Sync Colleges from SRMS ERP portal API (GET trigger)' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async syncExternalCollegesGet(
    @TenantSlug() tenant: string,
    @CurrentUser() user?: JwtPayload,
    @Query('tenantId') tenantIdQuery?: string,
    @Headers('x-tenant-id') tenantIdHeader?: string,
  ) {
    const targetTenant = (tenantIdQuery || tenantIdHeader || tenant || user?.tenantId || user?.tenantSlug || undefined);
    const data = await this.collegeMasterService.syncExternalColleges(targetTenant);
    return { success: true, message: 'Colleges synced successfully from SRMS portal API and saved to PostgreSQL under tenant', data };
  }

  @Post('colleges')
  @ApiOperation({ summary: 'Create new College under tenant' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async createCollege(
    @Body() dto: CreateCollegeDto,
    @TenantSlug() tenant: string,
    @Query('tenantId') tenantIdQuery?: string,
    @Headers('x-tenant-id') tenantIdHeader?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const targetTenant = (tenantIdQuery || tenantIdHeader || tenant || user?.tenantId || user?.tenantSlug || undefined);
    return this.collegeMasterService.createCollege(dto, targetTenant);
  }

  @Put('colleges/:id')
  @ApiOperation({ summary: 'Update College under tenant' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async updateCollege(
    @Param('id') id: string,
    @Body() dto: UpdateCollegeDto,
    @TenantSlug() tenant: string,
    @Query('tenantId') tenantIdQuery?: string,
    @Headers('x-tenant-id') tenantIdHeader?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const targetTenant = (tenantIdQuery || tenantIdHeader || tenant || user?.tenantId || user?.tenantSlug || undefined);
    return this.collegeMasterService.updateCollege(id, dto, targetTenant);
  }

  @Delete('colleges/:id')
  @ApiOperation({ summary: 'Remove College from tenant (does NOT delete globally)' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async deleteCollege(
    @Param('id') id: string,
    @TenantSlug() tenant: string,
    @Query('tenantId') tenantIdQuery?: string,
    @Headers('x-tenant-id') tenantIdHeader?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const targetTenant = (tenantIdQuery || tenantIdHeader || tenant || user?.tenantId || user?.tenantSlug || undefined);
    return this.collegeMasterService.deleteCollege(id, targetTenant);
  }

  @Post('colleges/:id/restore')
  @ApiOperation({ summary: 'Restore / Reactivate College under tenant' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async restoreCollege(
    @Param('id') id: string,
    @TenantSlug() tenant: string,
    @Query('tenantId') tenantIdQuery?: string,
    @Headers('x-tenant-id') tenantIdHeader?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const targetTenant = (tenantIdQuery || tenantIdHeader || tenant || user?.tenantId || user?.tenantSlug || undefined);
    return this.collegeMasterService.restoreCollege(id, targetTenant);
  }

  // Live Portal Proxy Endpoints
  @Post('proxy/colleges')
  @ApiOperation({ summary: 'Fetch live colleges from SRMS ERP API' })
  async proxyGetCollege() {
    const data = await this.collegeMasterService.fetchLiveColleges();
    return { success: true, data };
  }

  @Post('proxy/courses')
  @ApiOperation({ summary: 'Fetch live courses from SRMS ERP API' })
  async proxyGetCourse(@Body('colgcd') colgcd: string) {
    const data = await this.collegeMasterService.fetchLiveCourses(colgcd);
    return { success: true, data };
  }

  @Post('proxy/branches')
  @ApiOperation({ summary: 'Fetch live branches from SRMS ERP API' })
  async proxyGetBranch(
    @Body('colgcd') colgcd: string,
    @Body('coursecd') coursecd: string,
  ) {
    const data = await this.collegeMasterService.fetchLiveBranches(colgcd, coursecd);
    return { success: true, data };
  }

  @Post('proxy/batches')
  @ApiOperation({ summary: 'Fetch live batches from SRMS OnlineAttend GetBatch API' })
  async proxyGetBatch(
    @Body('colgcd') colgcd: string,
    @Body('coursecd') coursecd: string,
  ) {
    const data = await this.collegeMasterService.fetchLiveBatches(colgcd, coursecd);
    return { success: true, data };
  }

  @Post('proxy/all-subjects')
  @ApiOperation({ summary: 'Fetch live subjects from SRMS AdminAttendance GetAllSubjectDetail API' })
  async proxyGetAllSubjects(
    @Body('colgcd') colgcd: string,
    @Body('coursecd') coursecd: string,
    @Body('branchcd') branchcd: string,
    @Body('batchcd') batchcd: string,
    @Body('semcd') semcd: string,
  ) {
    const data = await this.collegeMasterService.fetchLiveSubjects(colgcd, coursecd, branchcd, batchcd, semcd);
    return { success: true, data };
  }

  @Post('proxy/subjects')
  @ApiOperation({ summary: 'Fetch live subjects alias' })
  async proxyGetSubjectsAlias(
    @Body('colgcd') colgcd: string,
    @Body('coursecd') coursecd: string,
    @Body('branchcd') branchcd: string,
    @Body('batchcd') batchcd: string,
    @Body('semcd') semcd: string,
  ) {
    const data = await this.collegeMasterService.fetchLiveSubjects(colgcd, coursecd, branchcd, batchcd, semcd);
    return { success: true, data };
  }

  @Get('firm-locations')
  @ApiOperation({ summary: 'Get list of configured SRMS Firm Locations and mapping' })
  async getFirmLocations() {
    return { success: true, data: SRMS_FIRM_LOCATIONS };
  }

  @Post('proxy/employees')
  @ApiOperation({ summary: 'Fetch live employee profiles from SRMS HR GETEMPPROFILEDTL API' })
  async proxyGetEmployees(@Body('locid') locid: string) {
    const data = await this.collegeMasterService.fetchLiveEmployees(locid || '7');
    return { success: true, count: data.length, data };
  }

  @Get('proxy/employees')
  @ApiOperation({ summary: 'Fetch live employee profiles from SRMS HR GETEMPPROFILEDTL API (GET)' })
  async proxyGetEmployeesGet(@Query('locid') locid: string) {
    const data = await this.collegeMasterService.fetchLiveEmployees(locid || '7');
    return { success: true, count: data.length, data };
  }

  @Post('employees/sync-external')
  @ApiOperation({ summary: 'Sync Employees / Faculty from SRMS HR API into database' })
  async syncExternalEmployeesPost(
    @Body('locid') bodyLocid?: string,
    @Body('tenant') bodyTenant?: string,
    @Query('locid') queryLocid?: string,
    @Query('tenant') queryTenant?: string,
    @Headers('x-tenant-slug') headerTenant?: string,
  ) {
    const target = bodyLocid || queryLocid || '7';
    const targetTenant = bodyTenant || queryTenant || headerTenant || undefined;
    const data = await this.collegeMasterService.syncExternalEmployees(target, targetTenant);
    return {
      success: true,
      message: `Synced ${data.length} staff members successfully from SRMS HR API into PostgreSQL (Default password: '12345678')`,
      count: data.length,
      data,
    };
  }

  @Get('employees/sync-external')
  @ApiOperation({ summary: 'Sync Employees / Faculty from SRMS HR API into database (GET)' })
  async syncExternalEmployeesGet(
    @Query('locid') locid?: string,
    @Query('tenant') tenant?: string,
    @Headers('x-tenant-slug') headerTenant?: string,
  ) {
    const target = locid || '7';
    const targetTenant = tenant || headerTenant || undefined;
    const data = await this.collegeMasterService.syncExternalEmployees(target, targetTenant);
    return {
      success: true,
      message: `Synced ${data.length} staff members successfully from SRMS HR API into PostgreSQL (Default password: '12345678')`,
      count: data.length,
      data,
    };
  }

  // ─── 2. COURSES ───────────────────────────────────────────────────────────
  @Post('courses/sync-external')
  @ApiOperation({ summary: 'Sync Courses sequentially from external SRMS Portal API' })
  async syncExternalCoursesPost(
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.syncExternalCourses(effectiveTenant);
    return { success: true, message: 'Courses synced successfully from SRMS portal API', data };
  }

  @Get('courses/sync-external')
  @ApiOperation({ summary: 'Sync Courses sequentially from external SRMS Portal API (GET)' })
  async syncExternalCoursesGet(
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.syncExternalCourses(effectiveTenant);
    return { success: true, message: 'Courses synced successfully from SRMS portal API', data };
  }

  @Get('courses')
  @ApiOperation({ summary: 'List Courses — tenant-scoped' })
  async listCourses(
    @TenantSlug() tenant: string,
    @CurrentUser() user?: JwtPayload,
    @Query('include_inactive') includeInactive?: string,
  ) {
    const data = await this.collegeMasterService.listCourses(tenant, user, includeInactive === 'true');
    return { success: true, data };
  }

  @Post('courses')
  @ApiOperation({ summary: 'Create Course' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async createCourse(
    @Body() dto: CreateCourseDto,
    @TenantSlug() tenant: string,
  ) {
    return this.collegeMasterService.createCourse(dto, tenant);
  }

  @Put('courses/:id')
  @ApiOperation({ summary: 'Update Course' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async updateCourse(
    @Param('id') id: string,
    @Body() dto: UpdateCourseDto,
    @TenantSlug() tenant: string,
  ) {
    return this.collegeMasterService.updateCourse(id, dto, tenant);
  }

  @Delete('courses/:id')
  @ApiOperation({ summary: 'Delete Course' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async deleteCourse(
    @Param('id') id: string,
    @TenantSlug() tenant: string,
  ) {
    return this.collegeMasterService.deleteCourse(id, tenant);
  }

  // ─── 3. BATCHES ───────────────────────────────────────────────────────────
  @Post('batches/sync-external')
  @ApiOperation({ summary: 'Sync Batches from external SRMS OnlineAttend GetBatch API' })
  async syncExternalBatchesPost(
    @Query('tenant') tenant?: string,
    @Query('coursecd') coursecd?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.syncExternalBatches(effectiveTenant, coursecd);
    return { success: true, message: 'Batches synced successfully from SRMS GetBatch API to PostgreSQL', data };
  }

  @Get('batches/sync-external')
  @ApiOperation({ summary: 'Sync Batches from external SRMS OnlineAttend GetBatch API (GET trigger)' })
  async syncExternalBatchesGet(
    @Query('tenant') tenant?: string,
    @Query('coursecd') coursecd?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.syncExternalBatches(effectiveTenant, coursecd);
    return { success: true, message: 'Batches synced successfully from SRMS GetBatch API to PostgreSQL', data };
  }

  @Get('batches')
  @ApiOperation({ summary: 'List Batches — tenant-scoped' })
  async listBatches(
    @Query('tenant') tenant?: string,
    @Query('course_cd') courseCd?: string,
    @Query('courseId') courseId?: string,
    @Query('coursecd') coursecd?: string,
    @Query('branch_cd') branchCd?: string,
    @Query('branchcd') branchcd?: string,
    @Query('department_id') departmentId?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const targetCourse = courseCd || courseId || coursecd;
    const targetBranch = branchCd || branchcd || departmentId;
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.listBatches(effectiveTenant, targetCourse, user, targetBranch);
    return { success: true, data };
  }

  @Post('batches')
  @ApiOperation({ summary: 'Create Batch' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async createBatch(
    @Body() dto: CreateBatchDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.createBatch(dto, effectiveTenant);
  }

  @Put('batches/:id')
  @ApiOperation({ summary: 'Update Batch' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async updateBatch(
    @Param('id') id: string,
    @Body() dto: UpdateBatchDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.updateBatch(id, dto, effectiveTenant);
  }

  @Delete('batches/:id')
  @ApiOperation({ summary: 'Delete Batch' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async deleteBatch(
    @Param('id') id: string,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.deleteBatch(id, effectiveTenant);
  }

  // ─── 4. BRANCHES ──────────────────────────────────────────────────────────
  @Post('branches/sync-external')
  @ApiOperation({ summary: 'Sync Branches/Departments from external SRMS GetBranch API' })
  async syncExternalBranchesPost(
    @Query('tenant') tenant?: string,
    @Query('coursecd') coursecd?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.syncExternalBranches(effectiveTenant, coursecd);
    return { success: true, message: 'Departments & Branches synced successfully from SRMS GetBranch API to PostgreSQL', data };
  }

  @Get('branches/sync-external')
  @ApiOperation({ summary: 'Sync Branches/Departments from external SRMS GetBranch API (GET trigger)' })
  async syncExternalBranchesGet(
    @Query('tenant') tenant?: string,
    @Query('coursecd') coursecd?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.syncExternalBranches(effectiveTenant, coursecd);
    return { success: true, message: 'Departments & Branches synced successfully from SRMS GetBranch API to PostgreSQL', data };
  }

  @Get('branches')
  @ApiOperation({ summary: 'List Branches/Departments — tenant-scoped' })
  async listBranches(
    @Query('tenant') tenant?: string,
    @Query('course_cd') courseCd?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.listBranches(effectiveTenant, courseCd, user);
    return { success: true, data };
  }

  @Get('departments')
  @ApiOperation({ summary: 'List Departments/Branches (alias) — tenant-scoped' })
  async listDepartments(
    @Query('tenant') tenant?: string,
    @Query('course_cd') courseCd?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.listBranches(effectiveTenant, courseCd, user);
    return { success: true, data };
  }

  @Post('branches')
  @ApiOperation({ summary: 'Create Branch/Department' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async createBranch(
    @Body() dto: CreateBranchDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.createBranch(dto, effectiveTenant);
  }

  @Put('branches/:id')
  @ApiOperation({ summary: 'Update Branch/Department' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async updateBranch(
    @Param('id') id: string,
    @Body() dto: UpdateBranchDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.updateBranch(id, dto, effectiveTenant);
  }

  @Delete('branches/:id')
  @ApiOperation({ summary: 'Delete Branch/Department' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async deleteBranch(
    @Param('id') id: string,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.deleteBranch(id, effectiveTenant);
  }

  // ─── 5. ACADEMIC SESSIONS ──────────────────────────────────────────────────
  @Post('sessions/sync-external')
  @ApiOperation({ summary: 'Sync Academic Sessions from external SRMS GetSession API' })
  async syncExternalSessionsPost(
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.syncExternalSessions(effectiveTenant);
    return { success: true, message: 'Academic Sessions synced successfully from SRMS GetSession API to PostgreSQL', data };
  }

  @Get('sessions/sync-external')
  @ApiOperation({ summary: 'Sync Academic Sessions from external SRMS GetSession API (GET trigger)' })
  async syncExternalSessionsGet(
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.syncExternalSessions(effectiveTenant);
    return { success: true, message: 'Academic Sessions synced successfully from SRMS GetSession API to PostgreSQL', data };
  }

  @Get('sessions')
  @ApiOperation({ summary: 'List Academic Sessions — tenant-scoped' })
  async listSessions(
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.listSessions(effectiveTenant, user);
    return { success: true, data };
  }

  @Post('sessions')
  @ApiOperation({ summary: 'Create Academic Session' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async createSession(
    @Body() dto: CreateSessionDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.createSession(dto, effectiveTenant);
  }

  @Put('sessions/:id')
  @ApiOperation({ summary: 'Update Academic Session' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async updateSession(
    @Param('id') id: string,
    @Body() dto: UpdateSessionDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.updateSession(id, dto, effectiveTenant);
  }

  @Delete('sessions/:id')
  @ApiOperation({ summary: 'Delete Academic Session' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async deleteSession(
    @Param('id') id: string,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.deleteSession(id, effectiveTenant);
  }

  // ─── 6. PROFESSIONAL PHASES ───────────────────────────────────────────────
  @Get('professionals')
  @ApiOperation({ summary: 'List Professional Phases — tenant-scoped' })
  async listProfessionals(
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.listProfessionals(effectiveTenant, user);
    return { success: true, data };
  }

  @Post('professionals')
  @ApiOperation({ summary: 'Create Professional Phase' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async createProfessional(
    @Body() dto: CreateProfessionalDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.createProfessional(dto, effectiveTenant);
  }

  @Put('professionals/:id')
  @ApiOperation({ summary: 'Update Professional Phase' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async updateProfessional(
    @Param('id') id: string,
    @Body() dto: UpdateProfessionalDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.updateProfessional(id, dto, effectiveTenant);
  }

  @Delete('professionals/:id')
  @ApiOperation({ summary: 'Delete Professional Phase' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async deleteProfessional(
    @Param('id') id: string,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.deleteProfessional(id, effectiveTenant);
  }

  // ─── 8. GROUPS MASTER ─────────────────────────────────────────────────────
  @Get('groups')
  @ApiOperation({ summary: 'List Student Batch Sub-Groups — tenant-scoped' })
  async listGroups(
    @Query('tenant') tenant?: string,
    @Query('batchId') batchId?: string,
    @Query('departmentId') departmentId?: string,
    @Query('sectionId') sectionId?: string,
    @Query('courseId') courseId?: string,
    @Query('semester') semester?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.listGroups(
      effectiveTenant,
      batchId,
      departmentId,
      user,
      sectionId,
      courseId,
      semester,
    );
    return { success: true, data };
  }

  @Post('groups')
  @ApiOperation({ summary: 'Create Student Batch Sub-Group' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async createGroup(
    @Body() dto: CreateGroupDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.createGroup(dto, effectiveTenant);
  }

  @Put('groups/:id')
  @ApiOperation({ summary: 'Update Student Batch Sub-Group' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async updateGroup(
    @Param('id') id: string,
    @Body() dto: UpdateGroupDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.updateGroup(id, dto, effectiveTenant);
  }

  @Delete('groups/:id')
  @ApiOperation({ summary: 'Delete Student Batch Sub-Group' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async deleteGroup(
    @Param('id') id: string,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.deleteGroup(id, effectiveTenant);
  }

  @Get('groups/:id/members')
  @ApiOperation({ summary: 'List enrolled students in a group' })
  async getGroupMembers(
    @Param('id') id: string,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.getGroupMembers(id, effectiveTenant);
    return { success: true, data };
  }

  @Post('groups/:id/members')
  @ApiOperation({ summary: 'Assign / allocate students to a group (by ID array or roll number range)' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async assignGroupMembers(
    @Param('id') id: string,
    @Body() dto: AssignGroupMembersDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.assignGroupMembers(id, dto, effectiveTenant);
  }

  @Delete('groups/:id/members/:studentId')
  @ApiOperation({ summary: 'Remove a student from a group' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async removeGroupMember(
    @Param('id') id: string,
    @Param('studentId') studentId: string,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.removeGroupMember(id, studentId, effectiveTenant);
  }

  @Get('groups/batch-students/:batchId')
  @ApiOperation({ summary: 'Get all students of a batch with their group memberships for allocation' })
  async getBatchStudentsForGroupAllocation(
    @Param('batchId') batchId: string,
    @Query('tenant') tenant?: string,
    @Query('subjectId') subjectId?: string,
    @Query('groupType') groupType?: string,
    @Query('currentGroupId') currentGroupId?: string,
    @Query('courseId') courseId?: string,
    @Query('departmentId') departmentId?: string,
    @Query('groupCode') groupCode?: string,
    @Query('sectionId') sectionId?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.getBatchStudentsForGroupAllocation(
      batchId, effectiveTenant, subjectId, groupType, currentGroupId, courseId, departmentId, groupCode, sectionId,
    );
    return { success: true, data };
  }

  // ─── 9. RESIDENCIES MASTER ────────────────────────────────────────────────
  @Get('residencies')
  @ApiOperation({ summary: 'List Residency Categories — tenant-scoped' })
  async listResidencies(
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.listResidencies(effectiveTenant, user);
    return { success: true, data };
  }

  @Post('residencies')
  @ApiOperation({ summary: 'Create Residency Category' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async createResidency(
    @Body() dto: CreateResidencyDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.createResidency(dto, effectiveTenant);
  }

  @Put('residencies/:id')
  @ApiOperation({ summary: 'Update Residency Category' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async updateResidency(
    @Param('id') id: string,
    @Body() dto: UpdateResidencyDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.updateResidency(id, dto, effectiveTenant);
  }

  @Delete('residencies/:id')
  @ApiOperation({ summary: 'Delete Residency Category' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async deleteResidency(
    @Param('id') id: string,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.deleteResidency(id, effectiveTenant);
  }

  // ─── 10. HOD SCOPE LINKER ──────────────────────────────────────────────────
  @Get('hod-scope')
  @ApiOperation({ summary: 'Get HOD Scope (HODs, Courses, and Departments with Linkage)' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN, UserRole.CLERK)
  async getHodScopes(
    @Query('tenant') tenant?: string,
    @Query('college_id') collegeId?: string,
    @Query('colg_cd') colgCd?: string,
    @Query('all_faculty') allFaculty?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : (tenant || collegeId);
    return this.collegeMasterService.getHodScopes(effectiveTenant, user, collegeId, colgCd, allFaculty === 'true');
  }

  @Post('hod-scope')
  @ApiOperation({ summary: 'Update HOD Academic Scope (Link/Unlink Courses & Branches)' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN, UserRole.CLERK)
  async updateHodScope(
    @Body() dto: UpdateHodScopeDto,
    @Query('tenant') tenant?: string,
    @Query('college_id') collegeId?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : (tenant || collegeId);
    return this.collegeMasterService.updateHodScope(dto, effectiveTenant, user);
  }

  // ─── 11. SECTIONS MASTER ───────────────────────────────────────────────────
  @Get('sections')
  @ApiOperation({ summary: 'List sections (optionally filtered by batch, course, branch, semester)' })
  async listSections(
    @Query('batchId') batchId?: string,
    @Query('courseId') courseId?: string,
    @Query('departmentId') departmentId?: string,
    @Query('semester') semester?: string,
    @Query('onlyLinked') onlyLinked?: string,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    const data = await this.collegeMasterService.listSections(
      batchId,
      effectiveTenant,
      user,
      courseId,
      departmentId,
      semester,
      onlyLinked === 'true',
    );
    return { success: true, data };
  }

  @Post('sections')
  @ApiOperation({ summary: 'Create section' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async createSection(
    @Body() dto: CreateSectionDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.createSection(dto, effectiveTenant);
  }

  @Put('sections/:id')
  @ApiOperation({ summary: 'Update section' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async updateSection(
    @Param('id') id: string,
    @Body() dto: UpdateSectionDto,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.updateSection(id, dto, effectiveTenant);
  }

  @Delete('sections/:id')
  @ApiOperation({ summary: 'Delete section' })
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async deleteSection(
    @Param('id') id: string,
    @Query('tenant') tenant?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const effectiveTenant = (user && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) ? user.tenantSlug : tenant;
    return this.collegeMasterService.deleteSection(id, effectiveTenant);
  }
}
