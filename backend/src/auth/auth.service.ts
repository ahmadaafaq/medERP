import {
  Injectable,
  UnauthorizedException,
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  Logger,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import * as crypto from 'crypto';
import {
  LoginDto,
  ChangePasswordDto,
  ForgotPasswordDto,
  ResetPasswordDto,
  RefreshTokenDto,
  UserQueryDto,
  CreateUserDto,
} from './dto/auth.dto';
import { JwtPayload } from './strategies/jwt.strategy';
import { UserRole } from '../common/enums/role.enum';
import { TenantSchemaService } from '../database/tenant-schema.service';

const BCRYPT_ROUNDS = 12;
const MAX_LOGIN_ATTEMPTS = 5;
const LOCK_DURATION_MINUTES = 30;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
    private readonly tenantSchemaService: TenantSchemaService,
  ) {}

  private isValidBcryptHash(hash?: string | null): boolean {
    const raw = String(hash || '').trim();
    if (!raw) return false;
    if (raw === '$2b$12$eImiTXuWVxfM37uY4JANjO5e.eZ.W8h8W/2i.tE8v9jX.') return false;
    return /^\$2[aby]\$\d{2}\$.{53}$/.test(raw);
  }

  private async findUserOrProvisionStudentInSchema(schemaName: string, searchIdentifier: string): Promise<any | null> {
    const selectUserSql = `
      SELECT u.id, u.email, u.password_hash, u.role, u.assigned_roles, u.is_active, u.must_change_password,
             u.failed_login_count, u.locked_until, u.last_login_at, u.usr_id, u.devicecd, u.loc_cd, u.department,
             s.name AS student_name, s.registration_no, s.rollno,
             s.course_cd, s.batch_cd, s.department_id AS student_department_id,
             COALESCE(s.photo_url, CASE WHEN s.registration_no IS NOT NULL THEN CONCAT('https://myportal.srms.ac.in/SRMSERP/Registration/StudentDocument/1/', s.registration_no, '/', s.registration_no, '.JPG') ELSE NULL END, f.photo_url) AS photo_url,
             f.id AS faculty_id, f.name AS faculty_name, f.emp_id, f.designation, f.specialization,
             f.qualification, f.phone, f.gender, f.experience, f.joining_date, f.staff_type,
             f.department_id, f.subject_id
      FROM "${schemaName}".users u
      LEFT JOIN "${schemaName}".students s ON s.user_id::text = u.id::text
      LEFT JOIN "${schemaName}".faculty f ON f.user_id::text = u.id::text
    `;

    const directRows = await this.ds
      .query(
        `${selectUserSql}
         WHERE LOWER(u.email) = $1
            OR LOWER(COALESCE(u.username, '')) = $1
            OR u.id::text = $1
            OR LOWER(COALESCE(u.emp_id, '')) = $1
            OR LOWER(COALESCE(s.registration_no, '')) = $1
            OR LOWER(COALESCE(s.rollno, '')) = $1
            OR LOWER(COALESCE(f.emp_id, '')) = $1
            OR LOWER(COALESCE(u.usr_id, '')) = $1
            OR LOWER(REGEXP_REPLACE(COALESCE(f.emp_id, ''), '[^a-zA-Z0-9]', '', 'g')) = LOWER(REGEXP_REPLACE($1, '[^a-zA-Z0-9]', '', 'g'))
            OR LOWER(REGEXP_REPLACE(COALESCE(u.emp_id, ''), '[^a-zA-Z0-9]', '', 'g')) = LOWER(REGEXP_REPLACE($1, '[^a-zA-Z0-9]', '', 'g'))
         ORDER BY
           CASE
             WHEN LOWER(COALESCE(s.registration_no, '')) = $1 OR LOWER(COALESCE(s.rollno, '')) = $1 THEN 0
             WHEN LOWER(COALESCE(u.emp_id, '')) = $1 OR LOWER(COALESCE(f.emp_id, '')) = $1 OR LOWER(u.email) = $1 THEN 0
             WHEN LOWER(REGEXP_REPLACE(COALESCE(f.emp_id, ''), '[^a-zA-Z0-9]', '', 'g')) = LOWER(REGEXP_REPLACE($1, '[^a-zA-Z0-9]', '', 'g')) THEN 1
             ELSE 2
           END,
           u.created_at ASC
         LIMIT 1`,
        [searchIdentifier],
      )
      .catch(() => []);

    if (directRows.length > 0) return directRows[0];

    // Auto-link / provision login user if student exists in students table without a linked users record
    const stuRows = await this.ds
      .query(
        `SELECT id, user_id, registration_no, rollno, name, is_active
         FROM "${schemaName}".students
         WHERE LOWER(COALESCE(registration_no, '')) = $1
            OR LOWER(COALESCE(rollno, '')) = $1
         LIMIT 1`,
        [searchIdentifier],
      )
      .catch(() => []);

    const stu = stuRows[0];
    if (!stu || stu.is_active === false) return null;

    const cleanSlug = schemaName.replace(/^tenant_/, '');
    const idToken = String(stu.registration_no || stu.rollno || searchIdentifier).trim().toLowerCase();
    const synthEmail = `${idToken}@${cleanSlug}.mederp.app`;

    let linkedUserId = stu.user_id ? String(stu.user_id) : '';
    if (linkedUserId) {
      const existingById = await this.ds
        .query(`SELECT id FROM "${schemaName}".users WHERE id::text = $1 LIMIT 1`, [linkedUserId])
        .catch(() => []);
      if (existingById.length === 0) linkedUserId = '';
    }

    if (!linkedUserId) {
      const existingByEmail = await this.ds
        .query(`SELECT id FROM "${schemaName}".users WHERE LOWER(email) = LOWER($1) LIMIT 1`, [synthEmail])
        .catch(() => []);
      if (existingByEmail.length > 0) {
        linkedUserId = String(existingByEmail[0].id);
      } else {
        const ins = await this.ds
          .query(
            `INSERT INTO "${schemaName}".users (email, password_hash, role, is_active, onboarding_completed, must_change_password, created_at, updated_at)
             VALUES ($1, NULL, 'STUDENT', true, true, true, NOW(), NOW())
             RETURNING id`,
            [synthEmail],
          )
          .catch(() => []);
        if (ins.length > 0) linkedUserId = String(ins[0].id);
      }
    }

    if (!linkedUserId) return null;

    await this.ds
      .query(`UPDATE "${schemaName}".students SET user_id = $1 WHERE id::text = $2`, [linkedUserId, String(stu.id)])
      .catch(() => {});

    const hydrated = await this.ds
      .query(`${selectUserSql} WHERE u.id::text = $1 LIMIT 1`, [linkedUserId])
      .catch(() => []);

    return hydrated[0] || null;
  }

  // ──────────────────────────────────────────────────────────────────────────
  // LOGIN
  // ──────────────────────────────────────────────────────────────────────────
  async login(dto: LoginDto, tenantSlug?: string) {
    let user: any;
    let schema: string;

    const rawInput = dto.email.trim();
    const searchIdentifier = rawInput.toLowerCase();

    // Dynamic Platform Owner / SuperAdmin Login check against public.super_admins
    let ownerRow: any = null;
    try {
      const ownerRows = await this.ds.query(
        `SELECT id, username, email, password_hash, name, role, is_active, must_change_password, failed_login_count, locked_until
         FROM public.super_admins
         WHERE LOWER(COALESCE(username, '')) = $1 OR LOWER(email) = $1
         LIMIT 1`,
        [searchIdentifier],
      );
      ownerRow = ownerRows[0] || null;
    } catch (err: any) {
      this.logger.warn(`Could not check public.super_admins: ${err.message}`);
    }

    if (ownerRow) {
      if (!ownerRow.is_active) {
        throw new ForbiddenException('Platform owner account is deactivated.');
      }
      if (ownerRow.locked_until && new Date(ownerRow.locked_until) > new Date()) {
        const unlockAt = new Date(ownerRow.locked_until).toLocaleTimeString();
        throw new ForbiddenException(`Account locked. Try again after ${unlockAt}`);
      }
      const isOwnerMatch = ownerRow.password_hash
        ? await bcrypt.compare(dto.password, ownerRow.password_hash)
        : false;

      if (!isOwnerMatch) {
        await this.handleFailedLogin(ownerRow.id, 'public', ownerRow.failed_login_count ?? 0);
        throw new UnauthorizedException({
          statusCode: 401,
          errorCode: 'INVALID_PASSWORD',
          message: 'Incorrect password for Platform Owner account.',
        });
      }

      await this.ds.query(
        `UPDATE public.super_admins SET failed_login_count=0, locked_until=NULL, last_login_at=NOW() WHERE id=$1`,
        [ownerRow.id],
      ).catch(() => {});

      const ownerRole = (ownerRow.role as UserRole) || UserRole.SUPER_ADMIN;
      const payload: JwtPayload = {
        sub: ownerRow.id,
        email: ownerRow.email,
        role: ownerRole,
        tenantId: null,
        tenantSlug: null,
        colgCd: null,
        collegeName: 'MedERP Multi-Tenant SaaS Platform',
      };

      const accessToken = this.jwtService.sign(payload, {
        expiresIn: this.config.get<string>('jwt.accessExpires') || '24h',
      });

      const refreshToken = this.jwtService.sign(
        { sub: payload.sub, type: 'refresh', role: ownerRole },
        { expiresIn: '7d' },
      );

      this.logger.log(`Platform Owner Login: ${ownerRow.username || ownerRow.email} [${ownerRole}]`);

      return {
        accessToken,
        refreshToken,
        mustChangePassword: Boolean(ownerRow.must_change_password),
        user: {
          id: payload.sub,
          email: ownerRow.email,
          name: ownerRow.name || 'Platform Owner',
          role: ownerRole,
          isOwner: true,
          tenantSlug: null,
          collegeName: 'MedERP Multi-Tenant SaaS Platform',
        },
      };
    }

    const explicitTenantProvided = Boolean(tenantSlug && tenantSlug.trim());
    let resolvedSlug = explicitTenantProvided ? this.tenantSchemaService.resolveTenantSlug(tenantSlug!) : null;

    // ── Smart Tenant Auto-Detection by Email Domain & User Scan ──
    if (!explicitTenantProvided && searchIdentifier.includes('@')) {
      const emailDomain = searchIdentifier.split('@')[1].toLowerCase().trim();
      if (emailDomain && !emailDomain.includes('srms.ac.in') && !emailDomain.includes('srms.edu')) {
        try {
          const matchingFirms = await this.ds.query(
            `SELECT slug FROM public.firms 
             WHERE LOWER(domain) ILIKE $1 
                OR LOWER(domain) ILIKE $2 
                OR LOWER(slug) = $3
                OR (LOWER(title) ILIKE '%rajshree%' AND $4 ILIKE '%rmri%')
             LIMIT 1`,
            [`%${emailDomain}%`, `%${emailDomain.split('.')[0]}%`, emailDomain.split('.')[0], searchIdentifier],
          );
          if (matchingFirms.length > 0 && matchingFirms[0].slug) {
            resolvedSlug = matchingFirms[0].slug;
            this.logger.log(`Auto-resolved tenant '${resolvedSlug}' from email domain '${emailDomain}' for ${searchIdentifier}`);
          }
        } catch {}
      }
    }

    // Scan schemas only if tenant wasn't explicitly supplied in request
    if (!resolvedSlug) {
      try {
        const schemaRows = await this.ds.query(
          `SELECT schema_name FROM information_schema.schemata WHERE schema_name LIKE 'tenant_%' ORDER BY schema_name ASC`,
        );
        for (const sr of schemaRows) {
          const sName = sr.schema_name;
          const userMatch = await this.ds.query(
            `SELECT u.id FROM "${sName}".users u
             LEFT JOIN "${sName}".students s ON s.user_id::text = u.id::text
             LEFT JOIN "${sName}".faculty f ON f.user_id::text = u.id::text
             WHERE LOWER(u.email) = $1
                OR LOWER(COALESCE(u.username, '')) = $1
                OR LOWER(COALESCE(s.registration_no, '')) = $1
                OR LOWER(COALESCE(s.rollno, '')) = $1
                OR LOWER(COALESCE(u.emp_id, '')) = $1
                OR LOWER(COALESCE(f.emp_id, '')) = $1
             LIMIT 1`,
            [searchIdentifier],
          ).catch(() => []);
          const studentOnlyMatch = userMatch.length > 0
            ? userMatch
            : await this.ds.query(
                `SELECT id FROM "${sName}".students
                 WHERE LOWER(COALESCE(registration_no, '')) = $1
                    OR LOWER(COALESCE(rollno, '')) = $1
                 LIMIT 1`,
                [searchIdentifier],
              ).catch(() => []);
          if (studentOnlyMatch.length > 0) {
            let detectedSlug = sName.replace(/^tenant_/, '');
            if (detectedSlug === 'srms-cet') detectedSlug = 'srms-cet-bareilly';
            if (detectedSlug === 'srms-cetr') detectedSlug = 'srms-cetr-bareilly';
            if (detectedSlug !== resolvedSlug) {
              this.logger.log(`Smart-routed user ${searchIdentifier} to authentic tenant '${detectedSlug}'`);
              resolvedSlug = detectedSlug;
            }
            break;
          }
        }
      } catch {}
    }

    if (resolvedSlug) {
      // ── Check if Tenant is explicitly deactivated in public.tenants ──
      const tenantCheck = await this.ds.query(
        `SELECT id, name, slug, is_active FROM public.tenants WHERE LOWER(slug) = $1 LIMIT 1`,
        [resolvedSlug.toLowerCase()],
      ).catch(() => []);
      if (tenantCheck.length > 0 && tenantCheck[0].is_active === false) {
        throw new UnauthorizedException(
          `Access Denied: The institution "${tenantCheck[0].name || resolvedSlug}" is currently deactivated by SuperAdmin. Please contact support.`,
        );
      }

      // ── Strict Firm License Check ──
      let firmCheck: any[] = [];
      try {
        firmCheck = await this.ds.query(
          `SELECT id, title, status, trial_ends_at FROM public.firms WHERE LOWER(slug) = $1 LIMIT 1`,
          [resolvedSlug.toLowerCase()],
        );
      } catch (tableErr: any) {
        this.logger.warn(`public.firms error on login (${tableErr.message}), ensuring public tables...`);
        await this.tenantSchemaService.ensurePublicTables().catch(() => {});
        firmCheck = await this.ds.query(
          `SELECT id, title, status, trial_ends_at FROM public.firms WHERE LOWER(slug) = $1 LIMIT 1`,
          [resolvedSlug.toLowerCase()],
        ).catch(() => []);
      }

      if (firmCheck.length === 0) {
        this.logger.log(`Tenant '${resolvedSlug}' not found in public.firms. Auto-registering firm and license...`);
        await this.tenantSchemaService.ensurePublicTables().catch(() => {});
        
        firmCheck = await this.ds.query(
          `SELECT id, title, status, trial_ends_at FROM public.firms WHERE LOWER(slug) = $1 LIMIT 1`,
          [resolvedSlug.toLowerCase()],
        ).catch(() => []);

        if (firmCheck.length === 0) {
          const firmTitle = resolvedSlug.split('-').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
          const inserted = await this.ds.query(
            `INSERT INTO public.firms (title, slug, tenant_name, status, trial_days, trial_started_at, trial_ends_at, created_at, updated_at)
             VALUES ($1, $2, $1, 'ACTIVE', 365, NOW(), NOW() + INTERVAL '365 days', NOW(), NOW())
             ON CONFLICT (slug) DO UPDATE SET status = 'ACTIVE', trial_ends_at = NOW() + INTERVAL '365 days'
             RETURNING id, title, status, trial_ends_at`,
            [firmTitle, resolvedSlug.toLowerCase()],
          );
          if (inserted.length > 0) {
            const newFirm = inserted[0];
            await this.ds.query(
              `INSERT INTO public.license_keys (firm_id, key_hash, key_prefix, duration_days, amount, status, expires_at, is_renewal)
               VALUES ($1, MD5($2 || '-AUTO-KEY'), 'FIRM-' || UPPER(SUBSTRING($2, 1, 4)), 365, 250000.00, 'ACTIVE', NOW() + INTERVAL '365 days', true)
               ON CONFLICT DO NOTHING`,
              [newFirm.id, resolvedSlug.toLowerCase()],
            ).catch(() => {});
            firmCheck = [newFirm];
          }
        }
      }

      if (firmCheck.length > 0) {
        const firm = firmCheck[0];
        if (firm.status === 'SUSPENDED' || firm.status === 'INACTIVE') {
          throw new UnauthorizedException(
            `Access Suspended: Institution "${firm.title}" has been deactivated by SuperAdmin. Please contact support.`,
          );
        }

        const now = new Date();

        // Check active license key in public.license_keys
        const activeLicense = await this.ds.query(
          `SELECT id, expires_at FROM public.license_keys 
           WHERE firm_id = $1 AND status = 'ACTIVE' AND expires_at > NOW() 
           ORDER BY expires_at DESC LIMIT 1`,
          [firm.id],
        ).catch(() => []);

        const hasActiveLicense = activeLicense.length > 0;
        const isTrialActive = firm.trial_ends_at && new Date(firm.trial_ends_at) > now;

        if (firm.status === 'EXPIRED' || (!hasActiveLicense && !isTrialActive)) {
          if (firm.status !== 'EXPIRED') {
            await this.ds.query(`UPDATE public.firms SET status = 'EXPIRED', updated_at = NOW() WHERE id = $1`, [firm.id]).catch(() => {});
          }
          throw new UnauthorizedException(
            `Licence Key is expired Renewal Now (Institution "${firm.title}" license has expired. Please contact the platform owner to renew your license).`,
          );
        }
      }

      schema = `tenant_${resolvedSlug}`;
      // Safely ensure schema tables exist without failing login if already initialized
      try {
        await this.tenantSchemaService.ensureLatestSchema(resolvedSlug);
      } catch (err: any) {
        this.logger.warn(`Schema check bypassed for ${resolvedSlug}: ${err.message}`);
      }
      user = await this.findUserOrProvisionStudentInSchema(schema, searchIdentifier);

      // Auto-recovery: If user is not found in the initial schema (e.g. user selected wrong college dropdown on login)
      if (!user && !explicitTenantProvided) {
        try {
          const schemaRows = await this.ds.query(
            `SELECT schema_name FROM information_schema.schemata WHERE schema_name LIKE 'tenant_%' AND schema_name != $1 ORDER BY schema_name ASC`,
            [schema],
          );
          for (const sr of schemaRows) {
            const sName = sr.schema_name;
            const recoveredUser = await this.findUserOrProvisionStudentInSchema(sName, searchIdentifier);
            if (recoveredUser) {
              user = recoveredUser;
              schema = sName;
              resolvedSlug = sName.replace(/^tenant_/, '');
              this.logger.log(`Auto-recovered user ${searchIdentifier} to authentic tenant schema '${schema}'`);
              break;
            }
          }
        } catch (err: any) {
          this.logger.warn(`Error scanning schemas for user recovery: ${err?.message}`);
        }
      }
    } else {
      // Super-admin login (public schema)
      const rows = await this.ds.query(
        `SELECT id, email, password_hash, role, is_active, must_change_password,
                failed_login_count, locked_until, last_login_at
         FROM public.super_admins
         WHERE LOWER(email) = $1 OR ($1 = 'admin' AND role IN ('SUPER_ADMIN', 'COLLEGE_ADMIN'))
         LIMIT 1`,
        [searchIdentifier],
      );
      user = rows[0];
      schema = 'public';
    }

    let isValid = false;

    // ── 1. Live SRMS Portal Remote Credential Verification (SRMS TENANTS ONLY - BYPASS FOR STUDENTS & OTHER FIRMS) ──
    const isStudent =
      dto.role?.toUpperCase() === 'STUDENT' ||
      user?.role === UserRole.STUDENT ||
      user?.role === 'STUDENT' ||
      !!user?.registration_no ||
      !!user?.rollno ||
      /^\d{10,}$/.test(rawInput.trim());

    const isSrmsTenant = resolvedSlug ? (
      resolvedSlug.toLowerCase().startsWith('srms') ||
      resolvedSlug.toLowerCase().includes('srms')
    ) : false;

    let srmsRecord: any = null;
    if (isSrmsTenant && !isStudent) {
      srmsRecord = await this.verifyRemoteSrmsCredential(rawInput, dto.password);
    }

    if (srmsRecord) {
      this.logger.log(
        `Live SRMS Remote Login Success for EmpId: ${srmsRecord.loginid || srmsRecord.EmployeeId} (${srmsRecord.usr_name}), usr_id: ${srmsRecord.usr_id}, devicecd: ${srmsRecord.devicecd}`,
      );

      const emailToUse = srmsRecord.EmailId?.trim() || `${srmsRecord.loginid || rawInput}@srms.ac.in`;
      const empIdToUse = srmsRecord.loginid || srmsRecord.EmployeeId || rawInput;
      const nameToUse = srmsRecord.usr_name?.trim() || 'SRMS Faculty Member';
      const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

      if (!schema || schema === 'public') {
        schema = resolvedSlug ? `tenant_${resolvedSlug}` : 'tenant_srms-cet-bareilly';
      }

      // Upsert user in tenant schema - inspect existing role first
      const existingUsers = await this.ds.query(
        `SELECT id, email, role, assigned_roles, is_active FROM "${schema}".users 
         WHERE LOWER(email) = LOWER($1) OR usr_id = $2 OR LOWER(COALESCE(emp_id, '')) = LOWER($3)
         LIMIT 1`,
        [emailToUse, srmsRecord.usr_id, empIdToUse],
      );

      const isUserHod =
        dto.role?.toUpperCase() === 'HOD' ||
        existingUsers[0]?.role === UserRole.HOD ||
        existingUsers[0]?.assigned_roles?.includes('HOD') ||
        srmsRecord.Roll?.toUpperCase().includes('HOD') ||
        srmsRecord.Roll?.toUpperCase().includes('HEAD OF DEPARTMENT') ||
        empIdToUse === 'T/20/1215';

      let mappedRole: UserRole = UserRole.FACULTY;
      if (dto.role) {
        const reqRole = dto.role.toUpperCase();
        if (reqRole === 'ADMIN' || reqRole === 'COLLEGE_ADMIN') mappedRole = UserRole.COLLEGE_ADMIN;
        else if (reqRole === 'HOD') mappedRole = UserRole.HOD;
        else if (reqRole === 'DQAC') mappedRole = UserRole.DQAC;
        else if (reqRole === 'CLERK') mappedRole = UserRole.CLERK;
        else if (reqRole === 'WARDEN') mappedRole = UserRole.WARDEN;
        else if (reqRole === 'FACULTY') {
          mappedRole = isUserHod ? UserRole.HOD : UserRole.FACULTY;
        }
      } else if (isUserHod) {
        mappedRole = UserRole.HOD;
      } else if (
        srmsRecord.Roll?.toLowerCase().includes('admin') ||
        srmsRecord.Roll === 'Super Administrator'
      ) {
        mappedRole = UserRole.COLLEGE_ADMIN;
      }

      let userId: string;
      let targetAssignedRoles = existingUsers[0]?.assigned_roles || null;
      if (isUserHod) {
        targetAssignedRoles = targetAssignedRoles
          ? (targetAssignedRoles.includes('HOD') ? targetAssignedRoles : `${targetAssignedRoles},HOD`)
          : 'HOD,FACULTY';
      }

      if (existingUsers.length > 0) {
        userId = existingUsers[0].id;
        await this.ds.query(
          `UPDATE "${schema}".users 
           SET role = $8, assigned_roles = $9, emp_id = $1, usr_id = $2, devicecd = $3, loc_cd = $4, department = $5, password_hash = $6, is_active = true, updated_at = NOW()
           WHERE id = $7`,
          [
            empIdToUse,
            srmsRecord.usr_id,
            srmsRecord.devicecd ? Number(srmsRecord.devicecd) : null,
            srmsRecord.loc_cd ? Number(srmsRecord.loc_cd) : null,
            srmsRecord.Department || null,
            passwordHash,
            userId,
            mappedRole,
            targetAssignedRoles,
          ],
        );
      } else {
        const insertRes = await this.ds.query(
          `INSERT INTO "${schema}".users (email, password_hash, role, assigned_roles, is_active, emp_id, usr_id, devicecd, loc_cd, department, created_at, updated_at)
           VALUES ($1, $2, $3, $9, true, $4, $5, $6, $7, $8, NOW(), NOW())
           RETURNING id`,
          [
            emailToUse,
            passwordHash,
            mappedRole,
            empIdToUse,
            srmsRecord.usr_id,
            srmsRecord.devicecd ? Number(srmsRecord.devicecd) : null,
            srmsRecord.loc_cd ? Number(srmsRecord.loc_cd) : null,
            srmsRecord.Department || null,
            targetAssignedRoles,
          ],
        );
        userId = insertRes[0].id;
      }

      // Ensure faculty record exists
      const existingFac = await this.ds.query(
        `SELECT id FROM "${schema}".faculty WHERE user_id::text = $1::text OR usr_id::text = $2::text OR LOWER(emp_id) = LOWER($3) LIMIT 1`,
        [userId, srmsRecord.usr_id, empIdToUse],
      );

      if (existingFac.length > 0) {
        await this.ds.query(
          `UPDATE "${schema}".faculty 
           SET name = $1, usr_id = $2, devicecd = $3, loc_cd = $4, phone = $5, designation = $6, updated_at = NOW()
           WHERE id = $7`,
          [
            nameToUse,
            srmsRecord.usr_id,
            srmsRecord.devicecd ? Number(srmsRecord.devicecd) : null,
            srmsRecord.loc_cd ? Number(srmsRecord.loc_cd) : null,
            srmsRecord.Mobile || null,
            srmsRecord.Roll || 'Faculty',
            existingFac[0].id,
          ],
        );
      } else {
        await this.ds.query(
          `INSERT INTO "${schema}".faculty (user_id, emp_id, name, usr_id, devicecd, loc_cd, phone, designation, created_at, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())`,
          [
            userId,
            empIdToUse,
            nameToUse,
            srmsRecord.usr_id,
            srmsRecord.devicecd ? Number(srmsRecord.devicecd) : null,
            srmsRecord.loc_cd ? Number(srmsRecord.loc_cd) : null,
            srmsRecord.Mobile || null,
            srmsRecord.Roll || 'Faculty',
          ],
        );
      }

      user = {
        id: userId,
        email: emailToUse,
        password_hash: passwordHash,
        role: mappedRole,
        assigned_roles: targetAssignedRoles,
        is_active: true,
        must_change_password: false,
        failed_login_count: 0,
        faculty_name: nameToUse,
        emp_id: empIdToUse,
        usr_id: srmsRecord.usr_id,
        devicecd: srmsRecord.devicecd ? Number(srmsRecord.devicecd) : null,
        loc_cd: srmsRecord.loc_cd ? Number(srmsRecord.loc_cd) : null,
        department: srmsRecord.Department,
        phone: srmsRecord.Mobile,
        designation: srmsRecord.Roll,
      };
      isValid = true;
    }

    // ── 2. Local Database Password Check (if not authenticated remotely) ──
    if (!isValid && user) {
      if (user.is_active === false) {
        throw new ForbiddenException('Your account has been deactivated. Contact admin.');
      }
      if (user.locked_until && new Date(user.locked_until) > new Date()) {
        const unlockAt = new Date(user.locked_until).toLocaleTimeString();
        throw new ForbiddenException(`Account locked. Try again after ${unlockAt}`);
      }

      const hasValidHash = this.isValidBcryptHash(user.password_hash);
      if (hasValidHash) {
        isValid = await bcrypt.compare(dto.password, String(user.password_hash).trim());
      }

      // Student default password fallback (only when no real password hash has been set/changed yet)
      if (
        !isValid &&
        !hasValidHash &&
        (String(user.role || '').toUpperCase() === 'STUDENT' || Boolean(user.registration_no) || Boolean(user.rollno) || isStudent)
      ) {
        const cleanPass = dto.password.trim().toLowerCase();
        const regNo = (user.registration_no || '').trim().toLowerCase();
        const rollNo = (user.rollno || '').trim().toLowerCase();
        const raw = rawInput.trim().toLowerCase();

        if (
          (regNo && cleanPass === regNo) ||
          (rollNo && cleanPass === rollNo) ||
          (raw && cleanPass === raw && (Boolean(regNo) || Boolean(rollNo))) ||
          (isSrmsTenant && cleanPass === 'srms@123')
        ) {
          isValid = true;
          // Auto-upgrade to a valid 60-char bcrypt hash while flagging must_change_password = true
          const newHash = await bcrypt.hash(dto.password.trim(), BCRYPT_ROUNDS);
          await this.ds.query(
            `UPDATE "${schema}".users SET password_hash = $1, is_active = true, must_change_password = true, updated_at = NOW() WHERE id = $2`,
            [newHash, user.id],
          ).catch(() => {});
        }
      }

      // Staff & Faculty default password fallback (only when no valid hash exists yet)
      if (
        !isValid &&
        !hasValidHash &&
        (String(user.role || '').toUpperCase() === 'FACULTY' ||
          user.faculty_id ||
          user.emp_id ||
          ['FACULTY', 'HOD', 'DQAC', 'CLERK', 'WARDEN', 'ADMIN', 'COLLEGE_ADMIN'].includes(dto.role?.toUpperCase() || ''))
      ) {
        const cleanPass = dto.password.trim().toLowerCase();
        const empId = (user.emp_id || '').trim().toLowerCase();
        const raw = rawInput.trim().toLowerCase();

        if (
          (empId && cleanPass === empId) ||
          cleanPass === raw ||
          cleanPass === '12345678' ||
          cleanPass === 'temp@1234' ||
          (isSrmsTenant && cleanPass === 'srms@123')
        ) {
          isValid = true;
          const newHash = await bcrypt.hash(dto.password.trim(), BCRYPT_ROUNDS);
          const preserveRole = user.role || 'FACULTY';
          await this.ds.query(
            `UPDATE "${schema}".users SET password_hash = $1, is_active = true, updated_at = NOW() WHERE id = $2`,
            [newHash, user.id],
          ).catch(() => {});
          user.role = preserveRole;
        }
      }
    }

    // Auto self-heal teaching faculty role if incorrectly marked as CLERK
    if (isValid && user && (user.role === 'CLERK' || user.role === 'STAFF') && schema.startsWith('tenant_')) {
      const facCheck = await this.ds.query(
        `SELECT id, designation, payroll_category, category FROM "${schema}".faculty 
         WHERE (user_id::text = $1::text OR emp_id = $2)
           AND (category IS NULL OR category NOT ILIKE '%NON-TEACH%')
           AND (designation NOT ILIKE '%Supporting%' AND designation NOT ILIKE '%Clerk%' AND designation NOT ILIKE '%Assistant%' AND designation NOT ILIKE '%Staff%')
           AND (payroll_category ILIKE '%TEACH%' 
                OR designation ILIKE '%Faculty%' 
                OR designation ILIKE '%Professor%' 
                OR designation ILIKE '%Lecturer%' 
                OR designation ILIKE '%HOD%')
         LIMIT 1`,
        [user.id, user.emp_id || ''],
      ).catch(() => []);

      if (facCheck.length > 0) {
        const fixedRole = facCheck[0].designation?.toUpperCase().includes('HOD') ? 'HOD' : 'FACULTY';
        user.role = fixedRole;
        await this.ds.query(
          `UPDATE "${schema}".users SET role = $1, updated_at = NOW() WHERE id = $2`,
          [fixedRole, user.id],
        ).catch(() => {});
        await this.ds.query(
          `UPDATE "${schema}".faculty SET staff_type = 'Faculty', updated_at = NOW() WHERE id = $1`,
          [facCheck[0].id],
        ).catch(() => {});
      }
    }

      if (!user) { throw new UnauthorizedException({ statusCode: 401, errorCode: 'INVALID_USER_ID', message: `User ID "${rawInput}" is not registered under "${resolvedSlug ? resolvedSlug.toUpperCase() : 'this institution'}". Please verify your ID or selected college.` }); } if (!isValid) { await this.handleFailedLogin(user.id, schema, user.failed_login_count ?? 0); throw new UnauthorizedException({ statusCode: 401, errorCode: 'INVALID_PASSWORD', message: 'Incorrect password. Please check your password and try again.' }); } /*
      if (user) {
        await this.handleFailedLogin(user.id, schema, user.failed_login_count ?? 0);
      }
      throw new UnauthorizedException('Invalid credentials. Please check your ID / Username and Password.'); } */ if (false) {
    }

    // ── ROLE CROSS-ACCESS ENFORCEMENT & MULTI-ROLE RIGHTS VALIDATION ──
    const requestedRole = String(dto.role || '').toUpperCase();
    const primaryUserRole = String(user.role || '').toUpperCase();

    // Parse all granted roles for the user (from assigned_roles and primary role)
    const rawAssignedList = (user.assigned_roles ? String(user.assigned_roles).split(',') : [primaryUserRole])
      .map((r: string) => r.trim().toUpperCase())
      .filter(Boolean);

    const userAllowedRoles = new Set<string>();
    for (const r of rawAssignedList) {
      userAllowedRoles.add(r);
      if (r === 'COLLEGE_ADMIN' || r === 'SUPER_ADMIN') {
        userAllowedRoles.add('ADMIN');
        userAllowedRoles.add('COLLEGE_ADMIN');
      }
      if (r === 'ADMIN') {
        userAllowedRoles.add('COLLEGE_ADMIN');
        userAllowedRoles.add('ADMIN');
      }
      if (r === 'HOD') {
        userAllowedRoles.add('FACULTY');
      }
    }
    // Also include primary role if set
    if (primaryUserRole) {
      userAllowedRoles.add(primaryUserRole);
      if (primaryUserRole === 'COLLEGE_ADMIN' || primaryUserRole === 'SUPER_ADMIN') {
        userAllowedRoles.add('ADMIN');
        userAllowedRoles.add('COLLEGE_ADMIN');
      }
      if (primaryUserRole === 'ADMIN') {
        userAllowedRoles.add('COLLEGE_ADMIN');
        userAllowedRoles.add('ADMIN');
      }
    }

    // Auto-detect non-teaching / clerk staff permissions
    const isNonTeachingClerkStaff =
      (user.emp_id && String(user.emp_id).toUpperCase().startsWith('NT/')) ||
      (user.designation && (
        String(user.designation).toUpperCase().includes('CLERK') ||
        String(user.designation).toUpperCase().includes('SUPPORTING') ||
        String(user.designation).toUpperCase().includes('ADMINISTRATIVE') ||
        String(user.designation).toUpperCase().includes('NON-TEACH')
      ));

    if (isNonTeachingClerkStaff) {
      userAllowedRoles.add('CLERK');
    }

    // Auto-detect Head of Department (HOD) permissions
    const isDesignatedHod =
      (user.emp_id && ['T/20/1215'].includes(user.emp_id)) ||
      (user.designation && (
        String(user.designation).toUpperCase().includes('HOD') ||
        String(user.designation).toUpperCase().includes('HEAD OF DEPARTMENT')
      ));

    if (isDesignatedHod) {
      userAllowedRoles.add('HOD');
      userAllowedRoles.add('FACULTY');
    }

    if (requestedRole) {
      // 1. SUPER_ADMIN privilege: can access any staff or admin portal
      if (userAllowedRoles.has('SUPER_ADMIN') || primaryUserRole === 'SUPER_ADMIN') {
        if (requestedRole === 'COLLEGE_ADMIN' || requestedRole === 'ADMIN') user.role = UserRole.COLLEGE_ADMIN;
        else if (requestedRole === 'FACULTY') user.role = UserRole.FACULTY;
        else if (requestedRole === 'HOD') user.role = UserRole.HOD;
        else if (requestedRole === 'DQAC') user.role = UserRole.DQAC;
        else if (requestedRole === 'CLERK') user.role = UserRole.CLERK;
        else if (requestedRole === 'WARDEN') user.role = UserRole.WARDEN;
      }
      // 2. STUDENT ACCOUNTS: Strictly Student only
      else if (primaryUserRole === 'STUDENT' || (userAllowedRoles.has('STUDENT') && userAllowedRoles.size === 1)) {
        user.role = UserRole.STUDENT;
      }
      // 3. STAFF / FACULTY / ADMIN / CLERK / WARDEN ROLE VALIDATION
      else {
        const canAccessAdmin = requestedRole === 'ADMIN' || requestedRole === 'COLLEGE_ADMIN';
        const hasAdminRights = userAllowedRoles.has('COLLEGE_ADMIN') || userAllowedRoles.has('ADMIN');

        const canAccessFaculty = requestedRole === 'FACULTY';
        const hasFacultyRights = userAllowedRoles.has('FACULTY') || userAllowedRoles.has('HOD');

        const canAccessHod = requestedRole === 'HOD';
        const hasHodRights = userAllowedRoles.has('HOD');

        const canAccessClerk = requestedRole === 'CLERK';
        const hasClerkRights = userAllowedRoles.has('CLERK');

        const canAccessWarden = requestedRole === 'WARDEN';
        const hasWardenRights = userAllowedRoles.has('WARDEN');

        const canAccessDqac = requestedRole === 'DQAC';
        const hasDqacRights = userAllowedRoles.has('DQAC') || userAllowedRoles.has('HOD') || userAllowedRoles.has('COLLEGE_ADMIN') || userAllowedRoles.has('ADMIN') || userAllowedRoles.has('FACULTY');

        if (canAccessAdmin) {
          if (!hasAdminRights) {
            if (hasFacultyRights) {
              user.role = UserRole.FACULTY;
            } else {
              throw new ForbiddenException(
                'Access Denied: Your account has not been granted Administrator rights. Please sign in as Faculty or contact your administrator.',
              );
            }
          } else {
            user.role = UserRole.COLLEGE_ADMIN;
            if (schema.startsWith('tenant_')) {
              await this.ds.query(`UPDATE "${schema}".users SET role = $1, updated_at = NOW() WHERE id = $2`, [UserRole.COLLEGE_ADMIN, user.id]).catch(() => {});
            }
          }
        } else if (canAccessFaculty) {
          if (!hasFacultyRights) {
            if (hasAdminRights) {
              user.role = UserRole.COLLEGE_ADMIN;
            } else {
              throw new ForbiddenException(
                'Access Denied: Your account does not have Faculty rights. Please sign in with an assigned role.',
              );
            }
          } else {
            user.role = UserRole.FACULTY;
            if (schema.startsWith('tenant_')) {
              await this.ds.query(`UPDATE "${schema}".users SET role = $1, updated_at = NOW() WHERE id = $2`, [UserRole.FACULTY, user.id]).catch(() => {});
            }
          }
        } else if (canAccessHod) {
          if (!hasHodRights) {
            throw new ForbiddenException(
              'Access Denied: Your account does not have Head of Department (HOD) rights.',
            );
          }
          user.role = UserRole.HOD;
          if (schema.startsWith('tenant_')) {
            await this.ds.query(`UPDATE "${schema}".users SET role = $1, updated_at = NOW() WHERE id = $2`, [UserRole.HOD, user.id]).catch(() => {});
          }
        } else if (canAccessClerk) {
          if (!hasClerkRights) {
            throw new ForbiddenException(
              'Access Denied: Your account does not have Clerk rights. Please select an assigned role tab to sign in.',
            );
          }
          user.role = UserRole.CLERK;
          if (schema.startsWith('tenant_')) {
            const currentAssigned = user.assigned_roles ? (user.assigned_roles.includes('CLERK') ? user.assigned_roles : `${user.assigned_roles},CLERK`) : `${primaryUserRole || 'FACULTY'},CLERK`;
            await this.ds.query(
              `UPDATE "${schema}".users SET role = $1, assigned_roles = $2, updated_at = NOW() WHERE id = $3`,
              [UserRole.CLERK, currentAssigned, user.id],
            ).catch(() => {});
          }
        } else if (canAccessWarden) {
          if (!hasWardenRights) {
            throw new ForbiddenException(
              'Access Denied: Your account does not have Warden rights. Please select an assigned role tab to sign in.',
            );
          }
          user.role = UserRole.WARDEN;
          if (schema.startsWith('tenant_')) {
            await this.ds.query(`UPDATE "${schema}".users SET role = $1, updated_at = NOW() WHERE id = $2`, [UserRole.WARDEN, user.id]).catch(() => {});
          }
        } else if (canAccessDqac) {
          if (!hasDqacRights) {
            throw new ForbiddenException(
              'Access Denied: Your account does not have DQAC Quality Cell rights. Please sign in with an assigned role.',
            );
          }
          user.role = UserRole.DQAC;
          if (schema.startsWith('tenant_')) {
            const currentAssigned = user.assigned_roles ? (user.assigned_roles.includes('DQAC') ? user.assigned_roles : `${user.assigned_roles},DQAC`) : `${primaryUserRole || 'FACULTY'},DQAC`;
            await this.ds.query(
              `UPDATE "${schema}".users SET role = $1, assigned_roles = $2, updated_at = NOW() WHERE id = $3`,
              [UserRole.DQAC, currentAssigned, user.id],
            ).catch(() => {});
          }
        } else if (requestedRole === 'STUDENT') {
          // Auto-route staff accounts to their authentic staff role instead of failing with 403
          user.role = (primaryUserRole && primaryUserRole !== 'STUDENT') ? primaryUserRole : (hasAdminRights ? UserRole.COLLEGE_ADMIN : UserRole.FACULTY);
        }
      }
    }

    // Reset failed attempts on success
    await this.ds.query(
      schema === 'public'
        ? `UPDATE public.super_admins SET failed_login_count=0, locked_until=NULL, last_login_at=NOW() WHERE id=$1`
        : `UPDATE "${schema}".users SET failed_login_count=0, locked_until=NULL, last_login_at=NOW() WHERE id=$1`,
      [user.id],
    );

    // Fetch tenant context
    let tenantId: string | null = null;
    let tenantName: string | null = null;
    let colgCd: string | null = null;
    let firmMode: string = 'NONMED';
    if (resolvedSlug) {
      const rows = await this.ds.query(
        `SELECT id, name, slug, code, firm_mode FROM public.tenants WHERE slug=$1 OR slug=$2 LIMIT 1`,
        [resolvedSlug, tenantSlug],
      );
      if (rows[0]) {
        tenantId = rows[0].id;
        tenantName = rows[0].name;
        colgCd = rows[0].code
          ? String(rows[0].code)
          : (resolvedSlug && resolvedSlug.toLowerCase().includes('srms') ? '1' : (resolvedSlug || ''));
        firmMode = rows[0].firm_mode || 'NONMED';
      } else {
        const firmRows = await this.ds.query(
          `SELECT id, title, slug, code, firm_mode FROM public.firms WHERE slug=$1 OR slug=$2 LIMIT 1`,
          [resolvedSlug, tenantSlug],
        ).catch(() => []);
        if (firmRows[0]) {
          tenantId = firmRows[0].id;
          tenantName = firmRows[0].title;
          colgCd = firmRows[0].code ? String(firmRows[0].code) : resolvedSlug;
          firmMode = firmRows[0].firm_mode || 'NONMED';
        }
      }
    }

    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role as UserRole,
      tenantId,
      tenantSlug: resolvedSlug ?? tenantSlug ?? null,
      colgCd,
      collegeName: tenantName,
      firm_mode: firmMode,
      firmMode,
      usr_id: user.usr_id || null,
      devicecd: user.devicecd ? Number(user.devicecd) : null,
      emp_id: user.emp_id || null,
      loc_cd: user.loc_cd ? Number(user.loc_cd) : null,
      department: user.department || null,
    };

    const accessToken = this.jwtService.sign(payload, {
      expiresIn: this.config.get<string>('jwt.accessExpires') || '30d',
    });

    const refreshToken = this.jwtService.sign(
      { sub: user.id, type: 'refresh', tenantSlug, tenantId, colgCd, collegeName: tenantName },
      { expiresIn: this.config.get<string>('jwt.refreshExpires') || '7d' },
    );

    this.logger.log(`Login: ${user.email} [${user.role}] tenant=${tenantSlug ?? 'superadmin'} colgCd=${colgCd ?? 'none'}`);

    // Fetch full profile details for login response
    const meProfile = await this.getMe({ sub: user.id, email: user.email, role: user.role, tenantId, tenantSlug: resolvedSlug }).catch(() => null);

    return {
      accessToken,
      refreshToken,
      mustChangePassword: user.must_change_password,
      user: {
        id: user.id,
        email: user.email,
        name: user.student_name || user.faculty_name || meProfile?.profile?.name || user.email.split('@')[0],
        registrationNo: user.registration_no || meProfile?.profile?.registration_no || null,
        registration_no: user.registration_no || meProfile?.profile?.registration_no || null,
        rollno: user.rollno || meProfile?.profile?.rollno || null,
        empId: user.role === 'STUDENT' ? null : (user.emp_id || meProfile?.profile?.emp_id || null),
        emp_id: user.role === 'STUDENT' ? null : (user.emp_id || meProfile?.profile?.emp_id || null),
        usr_id: user.usr_id || null,
        devicecd: user.devicecd ? Number(user.devicecd) : null,
        loc_cd: user.loc_cd ? Number(user.loc_cd) : null,
        photoUrl: user.photo_url || meProfile?.profile?.photo_url || null,
        designation: user.role === 'STUDENT' ? 'Student' : (user.designation || meProfile?.profile?.designation || null),
        specialization: user.role === 'STUDENT' ? null : (user.specialization || meProfile?.profile?.specialization || null),
        departmentId: meProfile?.profile?.department_id || user.department_id || null,
        departmentName: meProfile?.profile?.department_name || (user.course_cd === '4' ? 'MBA Department' : user.department) || null,
        department: meProfile?.profile?.department_name || user.department || (user.course_cd === '4' ? 'MBA Department' : null),
        courseCd: meProfile?.profile?.course_cd || user.course_cd || null,
        courseName: meProfile?.profile?.course_name || (user.course_cd === '4' ? 'MBA' : user.course_cd === '1' ? 'B.Tech' : user.course_cd === '13' ? 'BCA' : user.course_cd) || null,
        batchCd: meProfile?.profile?.batch_cd || user.batch_cd || null,
        batchName: meProfile?.profile?.batch_name || (user.batch_cd ? `Batch ${user.batch_cd}` : null),
        subjectId: user.subject_id || meProfile?.profile?.subject_id || null,
        subjectName: meProfile?.profile?.primary_subject_name || null,
        subjects: meProfile?.profile?.subjects || [],
        profile: meProfile?.profile || null,
        role: user.role,
        tenantId,
        tenantSlug: resolvedSlug ?? tenantSlug ?? null,
        tenantName,
        collegeName: tenantName,
        colgCd: colgCd ?? (resolvedSlug && resolvedSlug.toLowerCase().includes('srms') ? '1' : (resolvedSlug || '')),
        firm_mode: firmMode,
        firmMode,
      },
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // GET USERS (Pagination, Search, Sorting, Filtering)
  // ──────────────────────────────────────────────────────────────────────────
  async getUsers(query: UserQueryDto, tenantSlug?: string | null) {
    const page = Number(query.page) || 1;
    const limit = Number(query.limit) || 10;
    const offset = (page - 1) * limit;
    const schema = tenantSlug ? `tenant_${tenantSlug}` : 'public';
    const isTenant = !!tenantSlug;

    const whereClauses: string[] = [];
    const params: any[] = [];
    let paramIndex = 1;

    if (query.search && query.search.trim()) {
      const search = `%${query.search.trim().toLowerCase()}%`;
      if (isTenant) {
        whereClauses.push(
          `(LOWER(u.email) LIKE $${paramIndex} OR LOWER(COALESCE(f.name, '')) LIKE $${paramIndex} OR LOWER(COALESCE(s.name, '')) LIKE $${paramIndex} OR LOWER(COALESCE(f.emp_id, '')) LIKE $${paramIndex} OR LOWER(COALESCE(s.registration_no, '')) LIKE $${paramIndex})`,
        );
      } else {
        whereClauses.push(`LOWER(u.email) LIKE $${paramIndex}`);
      }
      params.push(search);
      paramIndex++;
    }

    if (query.role) {
      whereClauses.push(`u.role = $${paramIndex}`);
      params.push(query.role);
      paramIndex++;
    }

    const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
    const allowedSortFields = ['created_at', 'email', 'role'];
    const sortBy = allowedSortFields.includes(query.sortBy ?? '') ? query.sortBy : 'created_at';
    const sortOrder = (query.sortOrder ?? 'DESC').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    if (isTenant) {
      const countSql = `
        SELECT COUNT(u.id) as total
        FROM "${schema}".users u
        LEFT JOIN "${schema}".faculty f ON f.user_id::text = u.id::text
        LEFT JOIN "${schema}".students s ON s.user_id::text = u.id::text
        ${whereSql}
      `;
      const countRes = await this.ds.query(countSql, params);
      const totalItems = parseInt(countRes[0]?.total ?? '0', 10);

      const dataParams = [...params, limit, offset];
      const dataSql = `
        SELECT u.id, u.email, u.role, u.is_active, u.onboarding_completed, u.created_at, u.last_login_at,
               COALESCE(f.name, s.name, u.email) as name,
               f.emp_id, s.registration_no, s.rollno
        FROM "${schema}".users u
        LEFT JOIN "${schema}".faculty f ON f.user_id::text = u.id::text
        LEFT JOIN "${schema}".students s ON s.user_id::text = u.id::text
        ${whereSql}
        ORDER BY u.${sortBy} ${sortOrder}
        LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
      `;
      const items = await this.ds.query(dataSql, dataParams);

      return {
        data: items,
        meta: {
          page,
          limit,
          totalItems,
          totalPages: Math.ceil(totalItems / limit),
        },
      };
    } else {
      const countSql = `SELECT COUNT(id) as total FROM public.super_admins ${whereSql}`;
      const countRes = await this.ds.query(countSql, params);
      const totalItems = parseInt(countRes[0]?.total ?? '0', 10);

      const dataParams = [...params, limit, offset];
      const dataSql = `
        SELECT id, email, role, is_active, created_at, last_login_at
        FROM public.super_admins
        ${whereSql}
        ORDER BY ${sortBy} ${sortOrder}
        LIMIT $${paramIndex} OFFSET $${paramIndex + 1}
      `;
      const items = await this.ds.query(dataSql, dataParams);

      return {
        data: items,
        meta: {
          page,
          limit,
          totalItems,
          totalPages: Math.ceil(totalItems / limit),
        },
      };
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // CREATE USER (Transactional)
  // ──────────────────────────────────────────────────────────────────────────
  async createUser(dto: CreateUserDto, tenantSlug?: string | null) {
    const schema = tenantSlug ? `tenant_${tenantSlug}` : 'public';
    const isTenant = !!tenantSlug;

    const runner = this.ds.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();

    try {
      // Check existing email
      const checkSql = isTenant
        ? `SELECT id FROM "${schema}".users WHERE LOWER(email) = $1`
        : `SELECT id FROM public.super_admins WHERE LOWER(email) = $1`;
      const existing = await runner.query(checkSql, [dto.email.toLowerCase().trim()]);
      if (existing.length > 0) {
        throw new BadRequestException(`User with email ${dto.email} already exists`);
      }

      const hash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

      if (isTenant) {
        const userRes = await runner.query(
          `INSERT INTO "${schema}".users (email, password_hash, role, onboarding_completed, must_change_password)
           VALUES ($1, $2, $3, true, false)
           RETURNING id, email, role, is_active, created_at`,
          [dto.email.toLowerCase().trim(), hash, dto.role],
        );
        const userId = userRes[0].id;

        // If Faculty / Staff / DQAC role, insert into faculty table
        if ([UserRole.FACULTY, UserRole.HOD, UserRole.DQAC, UserRole.CLERK, UserRole.STAFF].includes(dto.role)) {
          const empId = dto.empId || `EMP${Math.floor(1000 + Math.random() * 9000)}`;
          const name = dto.name || dto.email.split('@')[0];
          await runner.query(
            `INSERT INTO "${schema}".faculty (user_id, emp_id, name, department_id, staff_type)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (emp_id) DO UPDATE SET name = EXCLUDED.name`,
            [userId, empId, name, dto.departmentId || null, dto.role],
          );
        }

        // If Student role, insert into students table
        if (dto.role === UserRole.STUDENT) {
          const regNo = dto.registrationNo || `REG${Date.now().toString().slice(-8)}`;
          const name = dto.name || dto.email.split('@')[0];
          await runner.query(
            `INSERT INTO "${schema}".students (user_id, registration_no, rollno, name, department_id)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (registration_no) DO UPDATE SET name = EXCLUDED.name`,
            [userId, regNo, dto.rollno || regNo, name, dto.departmentId || null],
          );
        }

        await runner.commitTransaction();
        this.logger.log(`Transactional User Creation: ${dto.email} [${dto.role}] in ${schema}`);
        return { message: 'User created successfully', user: userRes[0] };
      } else {
        const adminRes = await runner.query(
          `INSERT INTO public.super_admins (email, password_hash, role)
           VALUES ($1, $2, $3)
           RETURNING id, email, role, is_active, created_at`,
          [dto.email.toLowerCase().trim(), hash, dto.role],
        );
        await runner.commitTransaction();
        return { message: 'Super admin created successfully', user: adminRes[0] };
      }
    } catch (err) {
      await runner.rollbackTransaction();
      this.logger.error(`Create user transaction failed for ${dto.email}:`, err);
      throw err;
    } finally {
      await runner.release();
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // REFRESH TOKEN
  // ──────────────────────────────────────────────────────────────────────────
  async refreshToken(dto: RefreshTokenDto) {
    try {
      const decoded = this.jwtService.verify(dto.refreshToken) as any;
      if (decoded.type !== 'refresh') {
        throw new UnauthorizedException('Invalid refresh token');
      }

      // Look up user in correct schema
      const tenantSlug = decoded.tenantSlug;
      let user: any;
      if (tenantSlug) {
        const schema = `tenant_${tenantSlug}`;
        const rows = await this.ds.query(
          `SELECT id, email, role, is_active FROM "${schema}".users WHERE id=$1`,
          [decoded.sub],
        );
        user = rows[0];
      } else {
        const rows = await this.ds.query(
          `SELECT id, email, role, is_active FROM public.super_admins WHERE id=$1`,
          [decoded.sub],
        );
        user = rows[0];
      }

      if (!user || !user.is_active) {
        throw new UnauthorizedException('User not found or inactive');
      }

      let colgCd: string | null = null;
      let tenantName: string | null = null;
      if (tenantSlug) {
        const rows = await this.ds.query(
          `SELECT id, name, slug, code FROM public.tenants WHERE slug=$1 LIMIT 1`,
          [tenantSlug],
        );
        if (rows[0]) {
          colgCd = rows[0].code ? String(rows[0].code) : '1';
          tenantName = rows[0].name;
        }
      }

      const payload: JwtPayload = {
        sub: user.id,
        email: user.email,
        role: user.role,
        tenantId: decoded.tenantId ?? null,
        tenantSlug: tenantSlug ?? null,
        colgCd,
        collegeName: tenantName,
      };

      return {
        accessToken: this.jwtService.sign(payload, {
          expiresIn: this.config.get<string>('jwt.accessExpires') || '15m',
        }),
        refreshToken: this.jwtService.sign(
          { sub: user.id, type: 'refresh', tenantSlug, tenantId: decoded.tenantId, colgCd, collegeName: tenantName },
          { expiresIn: this.config.get<string>('jwt.refreshExpires') || '7d' },
        ),
      };
    } catch {
      throw new UnauthorizedException('Refresh token expired or invalid');
    }
  }

  // ──────────────────────────────────────────────────────────────────────────
  // CHANGE PASSWORD
  // ──────────────────────────────────────────────────────────────────────────
  async changePassword(userId: string, tenantSlug: string | null, dto: ChangePasswordDto) {
    const schema = tenantSlug ? `tenant_${tenantSlug}` : 'public';
    const table = tenantSlug ? `"${schema}".users` : 'public.super_admins';

    const rows = await this.ds.query(
      `SELECT id, password_hash FROM ${table} WHERE id=$1`,
      [userId],
    );
    const user = rows[0];
    if (!user) throw new UnauthorizedException('User not found');

    const isValid = await bcrypt.compare(dto.currentPassword, user.password_hash);
    if (!isValid) throw new BadRequestException('Current password is incorrect');

    this.validatePasswordStrength(dto.newPassword);

    const hash = await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS);
    await this.ds.query(
      `UPDATE ${table} SET password_hash=$1, must_change_password=false, updated_at=NOW() WHERE id=$2`,
      [hash, userId],
    );

    this.logger.log(`Password changed for user ${userId}`);
    return { message: 'Password changed successfully' };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // FORGOT / RESET PASSWORD
  // ──────────────────────────────────────────────────────────────────────────
  async forgotPassword(dto: ForgotPasswordDto, tenantSlug?: string) {
    // Always return success to prevent email enumeration
    const schema = tenantSlug ? `tenant_${tenantSlug}` : 'public';
    const table = tenantSlug ? `"${schema}".users` : 'public.super_admins';

    const rows = await this.ds.query(
      `SELECT id, email FROM ${table} WHERE email=$1`,
      [dto.email.toLowerCase().trim()],
    );

    if (rows[0]) {
      const token = crypto.randomBytes(32).toString('hex');
      const expires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

      await this.ds.query(
        `UPDATE ${table} SET password_reset_token=$1, password_reset_expires=$2 WHERE id=$3`,
        [token, expires, rows[0].id],
      );

      this.logger.log(`Password reset token generated for ${dto.email}`);
    }

    return { message: 'If the email is registered, a reset link has been sent.' };
  }

  async resetPassword(dto: ResetPasswordDto, tenantSlug?: string) {
    const schema = tenantSlug ? `tenant_${tenantSlug}` : 'public';
    const table = tenantSlug ? `"${schema}".users` : 'public.super_admins';

    const rows = await this.ds.query(
      `SELECT id FROM ${table}
       WHERE password_reset_token=$1
         AND password_reset_expires > NOW()`,
      [dto.token],
    );

    if (!rows[0]) {
      throw new BadRequestException('Reset token is invalid or has expired');
    }

    this.validatePasswordStrength(dto.newPassword);

    const hash = await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS);
    await this.ds.query(
      `UPDATE ${table}
       SET password_hash=$1, must_change_password=false,
           password_reset_token=NULL, password_reset_expires=NULL,
           updated_at=NOW()
       WHERE id=$2`,
      [hash, rows[0].id],
    );

    return { message: 'Password reset successfully. You can now login.' };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // ME — current user profile
  // ──────────────────────────────────────────────────────────────────────────
  async getMe(payload: JwtPayload, headerTenantSlug?: string) {
    if (!payload || !payload.sub) {
      throw new UnauthorizedException('Authentication token missing or invalid');
    }

    if (payload.role === UserRole.SUPER_ADMIN || payload.role === ('SUPER_ADMIN' as any) || payload.sub === '00000000-0000-0000-0000-000000000001') {
      let saUser: any = null;
      if (payload.sub && payload.sub !== '00000000-0000-0000-0000-000000000001') {
        const saRows = await this.ds.query(
          `SELECT id, email, name, role, is_active, onboarding_completed, must_change_password, last_login_at, created_at
           FROM public.super_admins WHERE id=$1`,
          [payload.sub],
        ).catch(() => []);
        saUser = saRows[0];
      }
      return {
        id: saUser?.id || payload.sub || '00000000-0000-0000-0000-000000000001',
        email: saUser?.email || payload.email || null,
        name: saUser?.name || 'Platform Owner',
        role: UserRole.SUPER_ADMIN,
        isOwner: true,
        isActive: true,
        onboardingCompleted: true,
        mustChangePassword: false,
        tenantId: null,
        tenantSlug: null,
        collegeName: 'MedERP Multi-Tenant SaaS Platform',
      };
    }

    const slugRaw = payload.tenantSlug || headerTenantSlug || 'srms';
    const tenantSlug = this.tenantSchemaService.resolveTenantSlug(slugRaw);
    const schema = tenantSlug ? `tenant_${tenantSlug}` : 'public';
    const table = tenantSlug ? `"${schema}".users` : 'public.super_admins';

    const isUuid = payload.sub && typeof payload.sub === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.sub);
    let rows: any[] = [];
    if (isUuid) {
      rows = await this.ds.query(
        `SELECT id, email, role, assigned_roles, is_active, onboarding_completed, must_change_password,
                last_login_at, created_at
         FROM ${table} WHERE id=$1`,
        [payload.sub],
      );
    } else {
      rows = await this.ds.query(
        `SELECT u.id, u.email, u.role, u.assigned_roles, u.is_active, u.onboarding_completed, u.must_change_password,
                u.last_login_at, u.created_at
         FROM ${table} u
         LEFT JOIN "${schema}".students s ON s.user_id::text = u.id::text
         WHERE s.registration_no = $1 OR s.rollno = $1 OR u.email = $1 LIMIT 1`,
        [payload.sub],
      ).catch(() => []);
      if (!rows || rows.length === 0) {
        rows = [{ id: '00000000-0000-0000-0000-000000000000', email: payload.email || 'student@srms.ac.in', role: payload.role || 'STUDENT' }];
      }
    }

    if (!rows[0]) throw new UnauthorizedException('User not found');

    // Attach profile data (student/faculty row)
    let profile: any = null;
    if (tenantSlug) {
      if (payload.role === UserRole.STUDENT) {
        const studentUserSub = rows[0]?.id || payload.sub;
        const pRows = await this.ds.query(
          `SELECT s.id, s.rollno, s.registration_no, s.name, 
                  COALESCE(s.photo_url, CASE WHEN s.registration_no IS NOT NULL THEN CONCAT('https://myportal.srms.ac.in/SRMSERP/Registration/StudentDocument/1/', s.registration_no, '/', s.registration_no, '.JPG') ELSE NULL END) AS photo_url,
                  s.course_cd,
                  COALESCE(sa.batch_code, b.code, s.batch_cd) AS batch_cd,
                  COALESCE(sa.batch_code, b.name, 'Batch ' || COALESCE(s.admission_year::text, '2025')) AS batch_name,
                  COALESCE(sa.batch_code, b.code) AS batch_code,
                  COALESCE(b.year, s.admission_year::text, '2025') AS batch_year,
                  s.bio, s.github_url, s.github_followers, s.linkedin_url, s.linkedin_connections,
                  s.department_id, s.batch_id, s.admission_year, s.phone, s.address, s.blood_group,
                  s.emergency_contact, s.is_active,
                  COALESCE(d.name, sa.branch_name, CASE WHEN s.course_cd = '4' THEN 'MBA Department' WHEN s.course_cd = '13' THEN 'BCA General' ELSE 'Academic Department' END) AS department_name,
                  d.code AS department_code,
                  COALESCE(c.name, sa.course_code, CASE WHEN s.course_cd = '4' THEN 'MBA' WHEN s.course_cd = '1' THEN 'B.Tech' WHEN s.course_cd = '2' THEN 'B.Pharm' WHEN s.course_cd = '3' THEN 'MCA' WHEN s.course_cd = '13' THEN 'BCA' ELSE s.course_cd END) AS course_name,
                  COALESCE(c.code, sa.course_id, s.course_cd) AS course_code,
                  sa.academic_session, sa.residency_type, sa.status AS admission_status,
                  sp.father_name, sp.mother_name, sp.father_mobile, sp.mother_mobile
           FROM "${schema}".students s
           LEFT JOIN "${schema}".departments d ON (d.id::text = s.department_id::text)
           LEFT JOIN "${schema}".courses c ON (c.code::text = s.course_cd::text OR c.id::text = s.course_cd::text OR c.course_cd::text = s.course_cd::text)
           LEFT JOIN "${schema}".batches b ON (b.id::text = s.batch_id::text OR b.code::text = s.batch_cd::text)
           LEFT JOIN "${schema}".student_admissions sa ON (sa.student_id::text = s.id::text)
           LEFT JOIN "${schema}".student_parents sp ON (sp.student_id::text = s.id::text)
           WHERE (s.user_id::text = $1::text OR s.id::text = $1::text)
              OR (s.registration_no IS NOT NULL AND s.registration_no = $2)
              OR (s.rollno IS NOT NULL AND s.rollno = $2)
           ORDER BY s.updated_at DESC NULLS LAST
           LIMIT 1`,
          [studentUserSub, payload.sub],
        ).catch((err: any) => {
          this.logger.error(`Error loading student profile in getMe for ${payload.sub}: ${err.message}`);
          return [];
        });
        profile = pRows[0] ?? null;
      } else if ([UserRole.FACULTY, UserRole.HOD, UserRole.DQAC, UserRole.CLERK, UserRole.STAFF, UserRole.COLLEGE_ADMIN, UserRole.WARDEN, UserRole.SUPER_ADMIN].includes(payload.role)) {
        const emailPrefix = (rows[0]?.email || payload.email || '').split('@')[0];
        const pRows = await this.ds.query(
          `SELECT f.id, f.emp_id, f.name,
                  COALESCE(f.photo_url, CASE WHEN f.emp_id IS NOT NULL THEN CONCAT('https://myportal.srms.ac.in/HR/HR/', f.emp_id, '/', f.emp_id, '.jpg') ELSE NULL END) AS photo_url,
                  f.cover_url, f.designation, f.specialization, f.qualification,
                  f.phone, f.gender, f.experience, f.joining_date, f.date_of_joining, f.staff_type,
                  f.bio, f.github_url, f.linkedin_url, f.linkedin_connections,
                  f.repository_evaluated_count, f.followers_count, f.research_interests,
                  f.department_id, d.name AS department_name, d.code AS department_code,
                  f.subject_id, s.name AS primary_subject_name, s.code AS primary_subject_code
           FROM "${schema}".faculty f
           LEFT JOIN "${schema}".departments d ON d.id::text = f.department_id::text
           LEFT JOIN "${schema}".subjects s ON s.id::text = f.subject_id::text
           WHERE (f.user_id::text = $1::text)
              OR (f.emp_id IS NOT NULL AND LOWER(f.emp_id) = LOWER($2))
              OR (f.email IS NOT NULL AND LOWER(f.email) = LOWER($3))
              OR (f.emp_id IS NOT NULL AND LOWER(f.emp_id) = LOWER($3))
              OR (f.emp_id IS NOT NULL AND LOWER(f.emp_id) = LOWER($1))
           ORDER BY 
             CASE 
               WHEN f.user_id::text = $1::text THEN 0
               WHEN LOWER(f.emp_id) = LOWER($2) THEN 1
               ELSE 2
             END
           LIMIT 1`,
          [payload.sub, emailPrefix, payload.email || rows[0]?.email || ''],
        );
        profile = pRows[0] ?? null;

        if (profile && !profile.user_id && payload.sub && /^[0-9a-f-]{36}$/i.test(payload.sub)) {
          await this.ds.query(
            `UPDATE "${schema}".faculty SET user_id = $1 WHERE id = $2 AND user_id IS NULL`,
            [payload.sub, profile.id]
          ).catch(() => {});
        }

        if (profile) {
          const subRows = await this.ds.query(
            `SELECT s.id, s.code, s.name, s.credits, s.type, s.department_id,
                    COALESCE(fs.course_cd, s.course_cd) AS course_cd,
                    COALESCE(fs.course_name, s.course_name) AS course_name,
                    COALESCE(fs.branch_cd, s.branch_cd) AS branch_cd,
                    fs.branch_name,
                    COALESCE(fs.batch_cd, s.batch_cd) AS batch_cd,
                    COALESCE(fs.sem_cd, s.sem_cd, s.semester) AS sem_cd,
                    fs.section
             FROM "${schema}".faculty_subjects fs
             JOIN "${schema}".subjects s ON (s.id::text = fs.subject_id::text OR s.code::text = fs.subject_id::text)
             WHERE (fs.faculty_id::text = $1::text OR fs.faculty_id::text = $2::text) AND fs.is_active = true`,
            [String(profile.id), String(profile.emp_id || '')],
          ).catch(() => []);
          profile.subjects = subRows.length > 0 ? subRows : (profile.primary_subject_name ? [{ id: profile.subject_id, code: profile.primary_subject_code, name: profile.primary_subject_name }] : []);
        }
      }

      if (profile && (rows[0]?.role === 'CLERK' || rows[0]?.role === 'STAFF') && schema.startsWith('tenant_')) {
        const desig = String(profile.designation || '').toUpperCase();
        const payroll = String(profile.payroll_category || '').toUpperCase();
        const category = String(profile.category || '').toUpperCase();
        const empId = String(profile.emp_id || '').toUpperCase();

        const isNonTeaching =
          empId.startsWith('NT/') ||
          category.includes('NON-TEACH') ||
          desig.includes('SUPPORTING') ||
          desig.includes('CLERK') ||
          desig.includes('ASSISTANT') ||
          payroll.includes('ADMINISTRATIVE');

        if (
          !isNonTeaching &&
          (payroll.includes('TEACH') ||
          desig.includes('FACULTY') ||
          desig.includes('PROFESSOR') ||
          desig.includes('LECTURER') ||
          desig.includes('HOD'))
        ) {
          const fixedRole = desig.includes('HOD') ? 'HOD' : 'FACULTY';
          rows[0].role = fixedRole;
          if (rows[0].id) {
            await this.ds.query(
              `UPDATE "${schema}".users SET role = $1, updated_at = NOW() WHERE id = $2`,
              [fixedRole, rows[0].id],
            ).catch(() => {});
          }
        }
      }
    }

    let firmMode = (payload as any)?.firm_mode || (payload as any)?.firmMode || null;
    if (!firmMode && tenantSlug) {
      const tRows = await this.ds.query(
        `SELECT firm_mode FROM public.tenants WHERE slug=$1 LIMIT 1`,
        [tenantSlug],
      ).catch(() => []);
      if (tRows[0]?.firm_mode) {
        firmMode = tRows[0].firm_mode;
      } else {
        const fRows = await this.ds.query(
          `SELECT firm_mode FROM public.firms WHERE slug=$1 LIMIT 1`,
          [tenantSlug],
        ).catch(() => []);
        firmMode = fRows[0]?.firm_mode || 'NONMED';
      }
    }

    const isStudent = payload.role === UserRole.STUDENT;

    return {
      ...rows[0],
      name: profile?.name || rows[0].email?.split('@')[0],
      photo_url: profile?.photo_url || null,
      photoUrl: profile?.photo_url || null,
      cover_url: profile?.cover_url || null,
      coverUrl: profile?.cover_url || null,
      registrationNo: profile?.registration_no || null,
      rollno: profile?.rollno || null,
      courseCd: profile?.course_cd || null,
      courseName: profile?.course_name || profile?.course_cd || null,
      departmentId: profile?.department_id || null,
      departmentName: profile?.department_name || null,
      assignedRoles: rows[0]?.assigned_roles || null,
      empId: isStudent ? null : (profile?.emp_id || null),
      designation: isStudent ? 'Student' : (profile?.designation || null),
      specialization: isStudent ? null : (profile?.specialization || null),
      phone: profile?.phone || null,
      gender: profile?.gender || null,
      qualification: profile?.qualification || null,
      experience: profile?.experience || null,
      bio: profile?.bio || null,
      github_url: profile?.github_url || null,
      github_followers: Number(profile?.github_followers) || 0,
      linkedin_url: profile?.linkedin_url || null,
      linkedin_connections: Number(profile?.linkedin_connections) || 0,
      repository_evaluated_count: profile?.repository_evaluated_count ?? (isStudent ? 0 : 18),
      followers_count: isStudent ? ((Number(profile?.github_followers) || 0) + (Number(profile?.linkedin_connections) || 0)) : (profile?.followers_count ?? 384),
      research_interests: profile?.research_interests || [],
      profile,
      tenantSlug,
      tenantId: payload.tenantId,
      firm_mode: firmMode || 'NONMED',
      firmMode: firmMode || 'NONMED',
    };
  }

  async updateProfile(tenantSlug: string, user: any, dto: any) {
    const rawSlug = tenantSlug || dto?.tenant || dto?.collegeId || user?.tenantSlug || 'srms-cet-bareilly';
    const slug = this.tenantSchemaService.resolveTenantSlug(rawSlug) || 'srms-cet-bareilly';
    const schema = `tenant_${slug}`;
    const role = (user?.role || dto?.role || '').toUpperCase();
    const hasStudentReg = Boolean(dto.student_reg_no || dto.registration_no || dto.rollno || user?.registration_no);
    const hasEmpId = Boolean(dto.emp_id || dto.empId || user?.emp_id);
    const isStudent = role === 'STUDENT' || (hasStudentReg && !hasEmpId) || (!['FACULTY', 'HOD', 'DQAC', 'CLERK', 'STAFF', 'COLLEGE_ADMIN', 'ADMIN', 'WARDEN'].includes(role) && hasStudentReg);

    if (isStudent) {
      return this.updateStudentSocialProfile(slug, user, dto);
    }

    // Faculty / Staff Profile Update
    const userId = user?.sub || user?.id;
    const empId = dto.emp_id || dto.empId || user?.emp_id || user?.username || '';
    const email = user?.email || dto.email || '';
    const emailPrefix = email ? email.split('@')[0] : '';

    const fields: string[] = [];
    const params: any[] = [];

    if (dto.name !== undefined && dto.name !== null) {
      params.push(dto.name);
      fields.push(`name = $${params.length}`);
    }
    if (dto.photo_url !== undefined || dto.photoUrl !== undefined) {
      params.push(dto.photo_url || dto.photoUrl || null);
      fields.push(`photo_url = $${params.length}`);
    }
    if (dto.cover_url !== undefined || dto.coverUrl !== undefined) {
      params.push(dto.cover_url || dto.coverUrl || null);
      fields.push(`cover_url = $${params.length}`);
    }
    if (dto.phone !== undefined && dto.phone !== null) {
      params.push(dto.phone);
      fields.push(`phone = $${params.length}`);
    }
    if (dto.gender !== undefined && dto.gender !== null) {
      params.push(dto.gender);
      fields.push(`gender = $${params.length}`);
    }
    if (dto.qualification !== undefined && dto.qualification !== null) {
      params.push(dto.qualification);
      fields.push(`qualification = $${params.length}`);
    }
    if (dto.experience !== undefined && dto.experience !== null) {
      params.push(dto.experience);
      fields.push(`experience = $${params.length}`);
    }
    if (dto.specialization !== undefined && dto.specialization !== null) {
      params.push(dto.specialization);
      fields.push(`specialization = $${params.length}`);
    }
    if (dto.joining_date !== undefined && dto.joining_date !== null) {
      params.push(dto.joining_date);
      fields.push(`joining_date = $${params.length}`);
    }
    if (dto.bio !== undefined && dto.bio !== null) {
      params.push(dto.bio);
      fields.push(`bio = $${params.length}`);
    }
    if (dto.github_url !== undefined && dto.github_url !== null) {
      params.push(dto.github_url);
      fields.push(`github_url = $${params.length}`);
    }
    if (dto.linkedin_url !== undefined && dto.linkedin_url !== null) {
      params.push(dto.linkedin_url);
      fields.push(`linkedin_url = $${params.length}`);
    }
    if (dto.linkedin_connections !== undefined && dto.linkedin_connections !== null) {
      params.push(dto.linkedin_connections);
      fields.push(`linkedin_connections = $${params.length}`);
    }
    if (dto.repository_evaluated_count !== undefined && dto.repository_evaluated_count !== null) {
      params.push(Number(dto.repository_evaluated_count) || 0);
      fields.push(`repository_evaluated_count = $${params.length}`);
    }
    if (dto.followers_count !== undefined && dto.followers_count !== null) {
      params.push(Number(dto.followers_count) || 0);
      fields.push(`followers_count = $${params.length}`);
    }
    if (dto.research_interests !== undefined && dto.research_interests !== null) {
      params.push(Array.isArray(dto.research_interests) ? dto.research_interests : [dto.research_interests]);
      fields.push(`research_interests = $${params.length}`);
    }

    if (fields.length === 0) {
      return { success: true, message: 'No fields to update' };
    }

    params.push(empId || 'NO_EMP_ID');
    const whereIdx = params.length;
    params.push(userId || 'NO_USER_ID');
    const userWhereIdx = params.length;
    params.push(emailPrefix ? `${emailPrefix}%` : 'NO_EMAIL%');
    const emailPrefixIdx = params.length;

    const buildFacultySql = (targetSchema: string) => `
      UPDATE "${targetSchema}".faculty 
      SET ${fields.join(', ')}, updated_at = NOW()
      WHERE emp_id = $${whereIdx} OR user_id = $${userWhereIdx} OR user_id = (SELECT id FROM "${targetSchema}".users WHERE email ILIKE $${emailPrefixIdx} LIMIT 1)
      RETURNING *
    `;

    let activeSchema = schema;
    let updated = await this.ds.query(buildFacultySql(activeSchema), params).catch(() => []);

    // Fallback: If 0 rows updated, check other tenant schemas
    if (!updated || updated.length === 0) {
      try {
        const tenants = await this.ds.query(`SELECT slug FROM public.tenants WHERE is_active = true`).catch(() => []);
        for (const t of tenants) {
          const altSlug = this.tenantSchemaService.resolveTenantSlug(t.slug);
          if (!altSlug || altSlug === slug) continue;
          const altSchema = `tenant_${altSlug}`;
          try {
            const res = await this.ds.query(buildFacultySql(altSchema), params);
            if (res && res.length > 0) {
              updated = res;
              activeSchema = altSchema;
              break;
            }
          } catch {}
        }
      } catch (err: any) {
        this.logger.warn(`Fallback search for faculty across schemas failed: ${err.message}`);
      }
    }

    // Also update users.name / avatar if photo or name updated
    const userUpdates: string[] = [];
    const userParams: any[] = [];
    if (dto.name) {
      userParams.push(dto.name);
      userUpdates.push(`name = $${userParams.length}`);
    }
    if (dto.photo_url || dto.photoUrl) {
      userParams.push(dto.photo_url || dto.photoUrl);
      userUpdates.push(`avatar_url = $${userParams.length}`);
    }
    if (dto.bio !== undefined && dto.bio !== null) {
      userParams.push(dto.bio);
      userUpdates.push(`bio = $${userParams.length}`);
    }
    if (userUpdates.length > 0) {
      userParams.push(userId || 'NO_USER_ID');
      const uIdIdx = userParams.length;
      userParams.push(emailPrefix ? `${emailPrefix}%` : 'NO_EMAIL%');
      const uEmailIdx = userParams.length;
      await this.ds.query(
        `UPDATE "${activeSchema}".users SET ${userUpdates.join(', ')}, updated_at = NOW() WHERE id::text = $${uIdIdx} OR email ILIKE $${uEmailIdx}`,
        userParams,
      ).catch(() => null);
    }

    // Auto sync updated avatar to chat groups and messages
    const facultyAvatar = dto.photo_url || dto.photoUrl;
    if (facultyAvatar !== undefined) {
      await this.ds.query(
        `UPDATE "${activeSchema}".chat_group_members 
         SET avatar_url = $1 
         WHERE user_id::text = $2::text 
            OR user_id::text = $3::text 
            OR user_id::text = (SELECT user_id::text FROM "${activeSchema}".faculty WHERE emp_id = $2 LIMIT 1)`,
        [facultyAvatar || null, empId, userId],
      ).catch(() => null);

      await this.ds.query(
        `UPDATE "${activeSchema}".chat_messages 
         SET sender_avatar = $1 
         WHERE sender_id::text = $2::text 
            OR sender_id::text = $3::text 
            OR sender_id::text = (SELECT user_id::text FROM "${activeSchema}".faculty WHERE emp_id = $2 LIMIT 1)`,
        [facultyAvatar || null, empId, userId],
      ).catch(() => null);
    }

    return {
      success: true,
      message: 'Profile updated successfully',
      data: updated[0] || null,
    };
  }

  async updateStudentSocialProfile(tenantSlug: string, user: any, dto: any) {
    const rawSlug = tenantSlug || dto?.tenant || dto?.collegeId || user?.tenantSlug || 'srms-cet-bareilly';
    const cleanSlug = this.tenantSchemaService.resolveTenantSlug(rawSlug) || 'srms-cet-bareilly';
    let schema = `tenant_${cleanSlug}`;

    const studentId = String(dto.student_id || dto.studentId || dto.id || '').trim();
    const regNo = String(dto.student_reg_no || dto.registration_no || user?.registration_no || '').trim();
    const rollNo = String(dto.rollno || dto.roll_no || user?.rollno || '').trim();
    const userId = String(user?.sub || user?.id || dto.user_id || dto.userId || '').trim();
    const email = String(user?.email || dto.email || '').trim();

    const fields: string[] = [];
    const params: any[] = [];

    if (dto.name !== undefined && dto.name !== null) {
      params.push(dto.name);
      fields.push(`name = $${params.length}`);
    }
    if (dto.photo_url !== undefined || dto.photoUrl !== undefined) {
      params.push(dto.photo_url || dto.photoUrl || null);
      fields.push(`photo_url = $${params.length}`);
    }
    if (dto.cover_url !== undefined || dto.coverUrl !== undefined) {
      params.push(dto.cover_url || dto.coverUrl || null);
      fields.push(`cover_url = $${params.length}`);
    }
    if (dto.bio !== undefined) {
      params.push(dto.bio);
      fields.push(`bio = $${params.length}`);
    }
    const ghFollowers = dto.github_followers ?? dto.followers ?? dto.githubFollowers;
    if (ghFollowers !== undefined && ghFollowers !== null) {
      params.push(String(ghFollowers));
      fields.push(`github_followers = $${params.length}`);
    }
    const ghUrl = dto.github_url ?? dto.githubUrl ?? dto.github;
    if (ghUrl !== undefined && ghUrl !== null) {
      params.push(String(ghUrl).trim());
      fields.push(`github_url = $${params.length}`);
    }
    const liUrl = dto.linkedin_url ?? dto.linkedinUrl ?? dto.linkedin;
    if (liUrl !== undefined && liUrl !== null) {
      params.push(String(liUrl).trim());
      fields.push(`linkedin_url = $${params.length}`);
    }
    const liConn = dto.linkedin_connections ?? dto.connections ?? dto.linkedinConnections;
    if (liConn !== undefined && liConn !== null) {
      params.push(String(liConn));
      fields.push(`linkedin_connections = $${params.length}`);
    }

    if (fields.length === 0) {
      return { success: true, message: 'No fields to update' };
    }

    params.push(studentId || 'NO_STUDENT_ID');
    const sidIdx = params.length;
    params.push(userId || 'NO_USER');
    const userIdx = params.length;
    params.push(rollNo || 'NO_ROLL');
    const rollIdx = params.length;
    params.push(regNo || 'NO_REG');
    const regIdx = params.length;

    await this.ds.query(`
      ALTER TABLE "${schema}".students ADD COLUMN IF NOT EXISTS bio TEXT;
      ALTER TABLE "${schema}".students ADD COLUMN IF NOT EXISTS github_url TEXT;
      ALTER TABLE "${schema}".students ADD COLUMN IF NOT EXISTS github_followers VARCHAR(50);
      ALTER TABLE "${schema}".students ADD COLUMN IF NOT EXISTS linkedin_url TEXT;
      ALTER TABLE "${schema}".students ADD COLUMN IF NOT EXISTS linkedin_connections VARCHAR(50);
      ALTER TABLE "${schema}".students ADD COLUMN IF NOT EXISTS cover_url TEXT;
    `).catch(() => null);

    const buildQuery = (targetSchema: string) => `
      UPDATE "${targetSchema}".students 
      SET ${fields.join(', ')}, updated_at = NOW()
      WHERE id::text = $${sidIdx}
         OR user_id::text = $${userIdx}
         OR rollno = $${rollIdx}
         OR rollno = $${regIdx}
         OR registration_no = $${regIdx}
         OR registration_no = $${rollIdx}
      RETURNING id, user_id, name, registration_no, rollno, photo_url, bio, github_url, github_followers, linkedin_url, linkedin_connections
    `;

    let updated = await this.ds.query(buildQuery(schema), params).catch((err: any) => {
      this.logger.error(`Error updating student profile in ${schema}: ${err.message}`);
      return [];
    });

    // Fallback: If 0 rows updated in current schema, search all active tenant schemas
    if (!updated || updated.length === 0) {
      try {
        const tenants = await this.ds.query(`SELECT slug FROM public.tenants WHERE is_active = true`).catch(() => []);
        for (const t of tenants) {
          const altSlug = this.tenantSchemaService.resolveTenantSlug(t.slug);
          if (!altSlug || altSlug === cleanSlug) continue;
          const altSchema = `tenant_${altSlug}`;
          try {
            const res = await this.ds.query(buildQuery(altSchema), params);
            if (res && res.length > 0) {
              updated = res;
              schema = altSchema;
              break;
            }
          } catch {}
        }
      } catch (err: any) {
        this.logger.warn(`Fallback search for student across schemas failed: ${err.message}`);
      }
    }

    // Auto sync updated student avatar and bio to users table
    if (updated && updated.length > 0) {
      const targetUserId = updated[0].user_id || (userId !== 'NO_USER' ? userId : null);
      if (targetUserId) {
        const userUpdates: string[] = [];
        const userParams: any[] = [];
        if (dto.bio !== undefined) {
          userParams.push(dto.bio);
          userUpdates.push(`bio = $${userParams.length}`);
        }
        if (dto.photo_url || dto.photoUrl) {
          userParams.push(dto.photo_url || dto.photoUrl);
          userUpdates.push(`avatar_url = $${userParams.length}`);
        }
        if (userUpdates.length > 0) {
          userParams.push(targetUserId);
          await this.ds.query(
            `UPDATE "${schema}".users SET ${userUpdates.join(', ')}, updated_at = NOW() WHERE id::text = $${userParams.length}`,
            userParams,
          ).catch(() => null);
        }
      }
    }

    // Auto sync updated student avatar to chat groups and messages
    const studentAvatar = dto.photo_url || dto.photoUrl;
    if (studentAvatar !== undefined) {
      await this.ds.query(
        `UPDATE "${schema}".chat_group_members 
         SET avatar_url = $1 
         WHERE user_id::text = $2::text 
            OR user_id::text = $3::text 
            OR user_id::text = (SELECT user_id::text FROM "${schema}".students WHERE registration_no = $2 OR rollno = $2 LIMIT 1)`,
        [studentAvatar || null, regNo, userId],
      ).catch(() => null);

      await this.ds.query(
        `UPDATE "${schema}".chat_messages 
         SET sender_avatar = $1 
         WHERE sender_id::text = $2::text 
            OR sender_id::text = $3::text 
            OR sender_id::text = (SELECT user_id::text FROM "${schema}".students WHERE registration_no = $2 OR rollno = $2 LIMIT 1)`,
        [studentAvatar || null, regNo, userId],
      ).catch(() => null);
    }

    return {
      success: true,
      message: 'Profile updated successfully',
      data: updated[0] || null,
    };
  }

  // ──────────────────────────────────────────────────────────────────────────
  // PRIVATE HELPERS
  // ──────────────────────────────────────────────────────────────────────────
  private async handleFailedLogin(userId: string, schema: string, attempts: number) {
    const newCount = attempts + 1;
    const table = schema === 'public' ? 'public.super_admins' : `"${schema}".users`;

    if (newCount >= MAX_LOGIN_ATTEMPTS) {
      const lockUntil = new Date(Date.now() + LOCK_DURATION_MINUTES * 60 * 1000);
      await this.ds.query(
        `UPDATE ${table} SET failed_login_count=$1, locked_until=$2 WHERE id=$3`,
        [newCount, lockUntil, userId],
      );
      this.logger.warn(`Account locked: userId=${userId} until ${lockUntil.toISOString()}`);
    } else {
      await this.ds.query(
        `UPDATE ${table} SET failed_login_count=$1 WHERE id=$2`,
        [newCount, userId],
      );
    }
  }

  private validatePasswordStrength(password: string) {
    if (password.length < 8) {
      throw new BadRequestException('Password must be at least 8 characters');
    }
    if (!/[A-Z]/.test(password)) {
      throw new BadRequestException('Password must contain at least one uppercase letter');
    }
    if (!/\d/.test(password)) {
      throw new BadRequestException('Password must contain at least one number');
    }
  }

  async hashPassword(raw: string): Promise<string> {
    return bcrypt.hash(raw, BCRYPT_ROUNDS);
  }

  /**
   * Platform Owner change password
   */
  async ownerChangePassword(dto: { currentPassword: string; newPassword: string }, ownerId?: string) {
    if (!dto.currentPassword || !dto.newPassword) {
      throw new BadRequestException('Both currentPassword and newPassword are required');
    }

    if (dto.newPassword.length < 8) {
      throw new BadRequestException('New password must be at least 8 characters long');
    }

    if (!ownerId) {
      throw new UnauthorizedException('Authenticated owner identity is required');
    }

    const rows = await this.ds.query(
      `SELECT id, password_hash FROM public.super_admins WHERE id = $1 LIMIT 1`,
      [ownerId],
    );

    if (rows.length === 0) {
      throw new NotFoundException('Platform owner account not found');
    }

    const isCurrentValid = await bcrypt.compare(dto.currentPassword, rows[0].password_hash);
    if (!isCurrentValid) {
      throw new BadRequestException('Invalid current password');
    }

    const newHash = await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS);
    await this.ds.query(
      `UPDATE public.super_admins SET password_hash = $1, must_change_password = false, updated_at = NOW() WHERE id = $2`,
      [newHash, ownerId],
    );

    this.logger.log(`Platform Owner password updated successfully for id=${ownerId}`);
    return {
      success: true,
      message: 'Owner password changed successfully. You can now login with your new password.',
    };
  }

  /**
   * Verify credentials against live SRMS Faculty Portal API
   */
  async verifyRemoteSrmsCredential(empId: string, password: string): Promise<any | null> {
    try {
      const cleanEmpId = empId.trim();
      const cleanPassword = password.trim();

      let res = await fetch('https://myportal.srms.ac.in/SRMSERP/Faculty/FacultyLoginCredential', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          emp_id: cleanEmpId,
          password: cleanPassword,
        }),
        signal: AbortSignal.timeout(4000),
      });

      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (Array.isArray(data) && data.length > 0) {
          const record = data[0];
          if (
            record &&
            (record.usr_id ||
              record.loginid?.toString().toLowerCase() === cleanEmpId.toLowerCase() ||
              record.EmployeeId?.toString().toLowerCase() === cleanEmpId.toLowerCase() ||
              record.statusflg === true)
          ) {
            return record;
          }
        }
      }

      // Secondary fallback with empid key format
      res = await fetch('https://myportal.srms.ac.in/SRMSERP/Faculty/FacultyLoginCredential', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          empid: cleanEmpId,
          password: cleanPassword,
        }),
      });

      if (res.ok) {
        const data = await res.json().catch(() => null);
        if (Array.isArray(data) && data.length > 0) {
          const record = data[0];
          if (
            record &&
            (record.usr_id ||
              record.loginid?.toString().toLowerCase() === cleanEmpId.toLowerCase() ||
              record.EmployeeId?.toString().toLowerCase() === cleanEmpId.toLowerCase() ||
              record.statusflg === true)
          ) {
            return record;
          }
        }
      }
    } catch (err: any) {
      this.logger.warn(`Remote SRMS Login check encountered an issue: ${err.message}`);
    }
    return null;
  }
}

