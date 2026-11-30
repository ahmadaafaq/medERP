import {
  Controller,
  Get,
  Post,
  Patch,
  Put,
  Delete,
  Param,
  Query,
  Body,
  Req,
  HttpCode,
  HttpStatus,
  BadRequestException,
  ForbiddenException,
  Header,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Request } from 'express';
import { FirmsService } from './firms.service';
import { LicensingService } from './licensing.service';
import { FilesService } from '../files/files.service';
import { CreateFirmDto } from './dto/create-firm.dto';
import { UpdateFirmDto } from './dto/update-firm.dto';
import {
  GenerateLicenseKeyDto,
  ApplyLicenseKeyDto,
  RenewLicenseKeyDto,
} from './dto/license-key.dto';
import { CreateTransactionDto } from './dto/transaction.dto';
import { UpdateRolePermissionsDto } from './dto/role-permission.dto';
import { Roles } from '../common/decorators/roles.decorator';
import { UserRole } from '../common/enums/role.enum';
import { Public } from '../common/decorators/public.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { JwtPayload } from '../auth/strategies/jwt.strategy';
import { MenuRole } from '../database/entities/menu-registry.entity';

const ALL_AUTHENTICATED_ROLES: UserRole[] = [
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

@ApiTags('Firms')
@ApiBearerAuth()
@Controller('firms')
export class FirmsController {
  constructor(
    private readonly firmsService: FirmsService,
    private readonly licensingService: LicensingService,
    private readonly filesService: FilesService,
  ) {}

  private assertFirmAccess(firm: { id: string; slug: string }, user: JwtPayload): void {
    if (!user) {
      throw new ForbiddenException('Access denied');
    }
    if (user.role === UserRole.SUPER_ADMIN) {
      return;
    }
    const matchesTenant =
      (user.tenantId && firm.id === user.tenantId) ||
      (user.tenantSlug && firm.slug?.toLowerCase() === user.tenantSlug.toLowerCase());
    if (!matchesTenant) {
      throw new ForbiddenException('Access denied: cross-tenant firm access is prohibited');
    }
  }

  /**
   * Status endpoint used by Next.js middleware
   * GET /api/firms/:slug/status
   */
  @Get(':slug/status')
  @Public()
  async getFirmStatus(@Param('slug') slug: string) {
    return await this.firmsService.getFirmStatusBySlug(slug);
  }

  @Get('status')
  @Public()
  async getFirmStatusByQuery(@Query('slug') slug: string, @Query('tenant') tenant: string) {
    const s = slug || tenant || 'srms-cet-bareilly';
    return await this.firmsService.getFirmStatusBySlug(s);
  }

  /**
   * Pre-signed S3 upload URL for branding images (Logo, Cover, Banner)
   * POST /api/firms/upload-url
   */
  @Post('upload-url')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async getUploadUrl(
    @Body()
    body: {
      file_name: string;
      file_type: string;
      upload_type: 'logo' | 'cover' | 'banner';
      file_size_bytes?: number;
      tenant_slug?: string;
    },
    @CurrentUser() user: JwtPayload,
    @Req() req: Request,
  ) {
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/svg+xml'];
    if (!allowedMimeTypes.includes(body.file_type)) {
      throw new BadRequestException(
        `Invalid file type '${body.file_type}'. Only JPEG, PNG, WEBP, and SVG images are allowed.`,
      );
    }

    const maxSizeBytes = body.upload_type === 'banner' ? 10 * 1024 * 1024 : 5 * 1024 * 1024;
    if (body.file_size_bytes && body.file_size_bytes > maxSizeBytes) {
      const limitMb = maxSizeBytes / (1024 * 1024);
      throw new BadRequestException(
        `File size exceeds limit of ${limitMb}MB for ${body.upload_type} upload.`,
      );
    }

    const candidateSlug =
      user.role === UserRole.SUPER_ADMIN
        ? body.tenant_slug || req.tenant?.slug || user.tenantSlug || 'platform'
        : req.tenant?.slug || user.tenantSlug || '';

    const cleanSlug = candidateSlug.toLowerCase().trim();
    if (!cleanSlug || !/^[a-z0-9-]+$/.test(cleanSlug)) {
      throw new BadRequestException('Valid tenant slug is required for branding uploads.');
    }

    const presigned = await this.filesService.generateUploadPresignedUrl(
      cleanSlug,
      `firms-${body.upload_type}`,
      body.file_name,
      body.file_type,
    );

    const download = await this.filesService
      .generateDownloadPresignedUrl(cleanSlug, presigned.key)
      .catch(() => null);

    return {
      upload_url: presigned.uploadUrl,
      public_url: download?.downloadUrl || null,
      file_key: presigned.key,
      expires_in_seconds: presigned.expiresInSeconds,
      max_size_bytes: maxSizeBytes,
    };
  }

  /**
   * Create Firm (Steps 1–4)
   * POST /api/firms
   */
  @Post()
  @Roles(UserRole.SUPER_ADMIN)
  @HttpCode(HttpStatus.CREATED)
  async createFirm(@Body() dto: CreateFirmDto) {
    return await this.firmsService.createFirm(dto);
  }

  /**
   * List all registered firms (?public=true for login branding selector; full list restricted to SUPER_ADMIN)
   * GET /api/firms
   */
  @Get()
  @Public()
  async findAll(
    @Query('public') isPublic?: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    const shouldFilterPublic = isPublic === 'true' || isPublic === '1';
    if (!shouldFilterPublic && user?.role !== UserRole.SUPER_ADMIN) {
      throw new ForbiddenException('Access denied: full firm listing requires SUPER_ADMIN privileges');
    }
    return await this.firmsService.findAll(shouldFilterPublic);
  }

  /**
   * Fetch single firm detail (tenant-scoped; billing fields limited to SUPER_ADMIN / COLLEGE_ADMIN)
   * GET /api/firms/:id
   */
  @Get(':id')
  @Roles(...ALL_AUTHENTICATED_ROLES)
  async findOne(@Param('id') id: string, @CurrentUser() user: JwtPayload) {
    const firm = await this.firmsService.findOne(id);
    this.assertFirmAccess(firm, user);

    const canSeeBilling =
      user.role === UserRole.SUPER_ADMIN ||
      user.role === UserRole.COLLEGE_ADMIN;
    if (!canSeeBilling && firm) {
      const { license_keys, transactions, ...safeFirm } = firm;
      return safeFirm;
    }
    return firm;
  }

  /**
   * Toggle firm active/suspended status
   * PATCH /api/firms/:id/toggle-active
   */
  @Patch(':id/toggle-active')
  @Roles(UserRole.SUPER_ADMIN)
  async toggleActive(@Param('id') id: string) {
    return await this.firmsService.toggleActive(id);
  }

  /**
   * Update firm branding/identity/theme
   * PATCH /api/firms/:id
   */
  @Patch(':id')
  @Roles(UserRole.SUPER_ADMIN)
  async updateFirm(@Param('id') id: string, @Body() dto: UpdateFirmDto) {
    return await this.firmsService.update(id, dto);
  }

  /**
   * Update firm branding/identity/theme
   * PUT /api/firms/:id
   */
  @Put(':id')
  @Roles(UserRole.SUPER_ADMIN)
  async updateFirmPut(@Param('id') id: string, @Body() dto: UpdateFirmDto) {
    return await this.firmsService.update(id, dto);
  }

  /**
   * Fetch currently selected menus for this firm + role
   * GET /api/firms/:id/role-permissions?role=STUDENT
   */
  @Get(':id/role-permissions')
  @Roles(...ALL_AUTHENTICATED_ROLES)
  @Header('Cache-Control', 'no-store, no-cache, must-revalidate')
  async getFirmPermissions(
    @Param('id') id: string,
    @CurrentUser() user: JwtPayload,
    @Query('role') role?: string,
  ) {
    if (user.role !== UserRole.SUPER_ADMIN) {
      const firm = await this.firmsService.findOne(id);
      this.assertFirmAccess(firm, user);
    }
    return await this.firmsService.getFirmPermissions(id, role);
  }

  /**
   * Save selected menu_keys for a role
   * PUT /api/firms/:id/role-permissions
   */
  @Put(':id/role-permissions')
  @Roles(UserRole.SUPER_ADMIN)
  async updateFirmPermissions(
    @Param('id') id: string,
    @Body() dto: UpdateRolePermissionsDto,
  ) {
    return await this.firmsService.updateFirmPermissions(id, dto);
  }

  /**
   * Generate License Key — returns plaintext key ONCE
   * POST /api/firms/:id/license-keys/generate
   */
  @Post(':id/license-keys/generate')
  @Roles(UserRole.SUPER_ADMIN)
  async generateLicenseKey(
    @Param('id') id: string,
    @Body() dto: GenerateLicenseKeyDto,
  ) {
    return await this.licensingService.generateLicenseKey(id, dto);
  }

  /**
   * Apply License Key
   * POST /api/firms/:id/license-keys/apply
   */
  @Post(':id/license-keys/apply')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async applyLicenseKey(
    @Param('id') id: string,
    @Body() dto: ApplyLicenseKeyDto,
    @CurrentUser() user: JwtPayload,
  ) {
    if (user.role !== UserRole.SUPER_ADMIN) {
      const firm = await this.firmsService.findOne(id);
      this.assertFirmAccess(firm, user);
    }
    return await this.licensingService.applyLicenseKey(id, dto);
  }

  /**
   * Renew License Key
   * POST /api/firms/:id/license-keys/renew
   */
  @Post(':id/license-keys/renew')
  @Roles(UserRole.SUPER_ADMIN)
  async renewLicenseKey(
    @Param('id') id: string,
    @Body() dto: RenewLicenseKeyDto,
  ) {
    return await this.licensingService.renewLicenseKey(id, dto);
  }

  /**
   * License keys history (key_prefix only, never plaintext or hash)
   * GET /api/firms/:id/license-keys
   */
  @Get(':id/license-keys')
  @Roles(UserRole.SUPER_ADMIN)
  async getFirmLicenseKeys(@Param('id') id: string) {
    return await this.licensingService.getFirmLicenseKeys(id);
  }

  /**
   * Get transaction and renewal receipt history
   * GET /api/firms/:id/transactions
   */
  @Get(':id/transactions')
  @Roles(UserRole.SUPER_ADMIN, UserRole.ADMIN, UserRole.COLLEGE_ADMIN)
  async getFirmTransactions(
    @Param('id') id: string,
    @CurrentUser() user: JwtPayload,
  ) {
    if (user.role !== UserRole.SUPER_ADMIN) {
      const firm = await this.firmsService.findOne(id);
      this.assertFirmAccess(firm, user);
    }
    return await this.licensingService.getFirmTransactions(id);
  }

  /**
   * Record transaction detail
   * POST /api/firms/:id/transactions
   */
  @Post(':id/transactions')
  @Roles(UserRole.SUPER_ADMIN)
  async createTransaction(
    @Param('id') id: string,
    @Body() dto: CreateTransactionDto,
  ) {
    return await this.licensingService.recordTransaction(id, dto);
  }

  /**
   * Update transaction details (duration days, amount, payment method, status, ref)
   * PATCH /api/firms/:id/transactions/:txId
   */
  @Patch(':id/transactions/:txId')
  @Roles(UserRole.SUPER_ADMIN)
  async updateTransaction(
    @Param('id') id: string,
    @Param('txId') txId: string,
    @Body() dto: { duration_days?: number; amount?: number; payment_method?: string; status?: string; transaction_ref?: string },
  ) {
    return await this.licensingService.updateTransaction(id, txId, dto);
  }

  /**
   * Delete / Revoke License Key
   * DELETE /api/firms/:id/license-keys/:keyId
   */
  @Delete(':id/license-keys/:keyId')
  @Roles(UserRole.SUPER_ADMIN)
  async deleteLicenseKey(
    @Param('id') id: string,
    @Param('keyId') keyId: string,
  ) {
    return await this.licensingService.deleteLicenseKey(id, keyId);
  }

  /**
   * Delete transaction receipt
   * DELETE /api/firms/:id/transactions/:txId
   */
  @Delete(':id/transactions/:txId')
  @Roles(UserRole.SUPER_ADMIN)
  async deleteTransaction(
    @Param('id') id: string,
    @Param('txId') txId: string,
  ) {
    return await this.licensingService.deleteTransaction(id, txId);
  }

  /**
   * Provision or update Firm Admin credentials
   * POST /api/firms/:id/admins
   */
  @Post(':id/admins')
  @Roles(UserRole.SUPER_ADMIN)
  async provisionAdmin(
    @Param('id') id: string,
    @Body() dto: { email: string; password: string; name?: string; phone?: string; username?: string },
  ) {
    return await this.firmsService.provisionAdmin(id, dto);
  }

  /**
   * Get all Admin accounts for firm
   * GET /api/firms/:id/admins
   */
  @Get(':id/admins')
  @Roles(UserRole.SUPER_ADMIN)
  async getFirmAdmins(@Param('id') id: string) {
    return await this.firmsService.getFirmAdmins(id);
  }

  /**
   * Delete / De-register firm
   * DELETE /api/firms/:id
   */
  @Delete(':id')
  @Roles(UserRole.SUPER_ADMIN)
  async deleteFirm(@Param('id') id: string) {
    return await this.firmsService.deleteFirm(id);
  }

  /**
   * Remove single permission menu right
   * DELETE /api/firms/:id/permissions/:role/:menuKey
   */
  @Delete(':id/permissions/:role/:menuKey')
  @Roles(UserRole.SUPER_ADMIN)
  async deleteFirmPermission(
    @Param('id') id: string,
    @Param('role') role: MenuRole,
    @Param('menuKey') menuKey: string,
  ) {
    return await this.firmsService.deleteFirmPermission(id, role, menuKey);
  }
}
