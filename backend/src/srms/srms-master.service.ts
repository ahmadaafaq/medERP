import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { TenantSchemaService } from '../database/tenant-schema.service';
import { AttendanceService } from '../attendance/attendance.service';
import {
  SRMS_COLLEGE_SLUG_MAP,
  assertValidSchemaSlug,
  isSrmsTenant,
  srmsPost,
} from './srms-http.client';
import { UserRole } from '../common/enums/role.enum';
import { JwtPayload } from '../auth/strategies/jwt.strategy';
import { classifySubjectShortTag } from '../common/utils/student-identifier.util';

const COURSE_NAME_MAP: Record<string, string> = {
  '1': 'B.Tech (Bachelor of Technology)',
  '2': 'B.Pharm (Bachelor of Pharmacy)',
  '3': 'MCA (Master of Computer Applications)',
  '4': 'MBA (Master of Business Administration)',
  '5': 'M.Tech (Master of Technology)',
  '6': 'M.Pharm (Master of Pharmacy)',
  '7': 'B.Tech (Lateral Entry)',
  '8': 'B.Pharma (Lateral Entry)',
  '9': 'MCA (Lateral Entry)',
  '10': 'M.Sc (Master of Science)',
  '11': 'BA.LL.B',
  '12': 'BBA (Bachelor of Business Administration)',
  '13': 'BCA (Bachelor of Computer Applications)',
  '14': 'MCA (Master of Computer Applications)',
  '15': 'MBA (Master of Business Administration)',
  '16': 'MBBS (Bachelor of Medicine, Bachelor of Surgery)',
  MBBS: 'MBBS (Bachelor of Medicine, Bachelor of Surgery)',
  BCA: 'BCA (Bachelor of Computer Applications)',
  BTECH: 'B.Tech (Bachelor of Technology)',
  MCA: 'MCA (Master of Computer Applications)',
  MBA: 'MBA (Master of Business Administration)',
  BBA: 'BBA (Bachelor of Business Administration)',
  BPHARM: 'B.Pharm (Bachelor of Pharmacy)',
  MPHARM: 'M.Pharm (Master of Pharmacy)',
  MTECH: 'M.Tech (Master of Technology)',
};

const DEFAULT_COURSE_BRANCHES: Record<
  string,
  { branch_cd: string; branch_name: string }[]
> = {
  '1': [
    { branch_cd: '1', branch_name: '(CSE)' },
    { branch_cd: '2', branch_name: '(IT)' },
    { branch_cd: '3', branch_name: '(ME)' },
    { branch_cd: '4', branch_name: 'CSE(DATA SCIENCE)' },
    { branch_cd: '5', branch_name: '(ECE)' },
    { branch_cd: '6', branch_name: 'B.TECH.' },
    { branch_cd: '7', branch_name: '(EN)' },
    { branch_cd: '8', branch_name: 'CSE(AI & ML)' },
  ],
  '2': [{ branch_cd: '1', branch_name: 'B.PHARM. Department' }],
  '3': [{ branch_cd: '1', branch_name: 'MCA Department' }],
  '4': [{ branch_cd: '1', branch_name: 'MBA Department' }],
  '5': [
    { branch_cd: '1', branch_name: 'CAD/CAM' },
    { branch_cd: '2', branch_name: 'SOFTWARE ENGG' },
    { branch_cd: '3', branch_name: 'MICROWAVE ENGG' },
    { branch_cd: '4', branch_name: 'ELECTRIC DRIVES' },
    { branch_cd: '5', branch_name: 'COMPUTER SCIENCE & ENGINEERING' },
    { branch_cd: '6', branch_name: 'ELECTRONICS & COMMUNICATION ENGINEERING' },
    { branch_cd: '7', branch_name: 'ELECTRICAL ENGINEERING' },
  ],
  '6': [{ branch_cd: '1', branch_name: 'PHARMACEUTICS' }],
  '7': [
    { branch_cd: '1', branch_name: '(CS)' },
    { branch_cd: '2', branch_name: '(IT)' },
    { branch_cd: '3', branch_name: '(ME)' },
    { branch_cd: '4', branch_name: '(EE)' },
    { branch_cd: '5', branch_name: '(EC)' },
    { branch_cd: '6', branch_name: '(EL)' },
    { branch_cd: '7', branch_name: '(EN)' },
  ],
  '8': [{ branch_cd: '1', branch_name: 'B.Pharma (Lateral Entry) Department' }],
  '9': [{ branch_cd: '1', branch_name: 'MCA (Lateral Entry) Department' }],
  '11': [{ branch_cd: '1', branch_name: 'BA.LL.B Department' }],
  '12': [{ branch_cd: '1', branch_name: 'BBA Department' }],
  '13': [{ branch_cd: '1', branch_name: 'BCA Department' }],
};

const FALLBACK_SRMS_COLLEGES = [
  { colg_cd: '1', colg_name: 'SRMS CET,BAREILLY' },
  { colg_cd: '2', colg_name: 'SRMS CETR,BAREILLY' },
  { colg_cd: '3', colg_name: 'SRMS CET, UNNAO' },
  { colg_cd: '4', colg_name: 'SRMS COLLEGE OF LAW' },
  { colg_cd: '5', colg_name: 'SRMS IBS, LUCKNOW' },
  { colg_cd: '6', colg_name: 'SRMS IAHS,BAREILLY' },
  { colg_cd: '7', colg_name: 'SRMS TRUST, BAREILLY' },
  { colg_cd: '8', colg_name: 'SRMS NURSING SCHOOL' },
  { colg_cd: '9', colg_name: 'SRMS NURSING COLLEGE' },
  { colg_cd: '10', colg_name: 'SRMS RIDDHIMA,BAREILLY' },
  { colg_cd: '11', colg_name: 'SRMS IMS,BAREILLY' },
  { colg_cd: '12', colg_name: 'SRMS COLLEGE OF NURSING & PARAMEDICAL SCIENCES,UNNAO' },
  { colg_cd: '13', colg_name: 'SRMS QUIZ PANEL' },
  { colg_cd: '14', colg_name: 'SRMS CRICKET ACADEMY' },
];

@Injectable()
export class SrmsMasterService {
  private readonly logger = new Logger(SrmsMasterService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly tenantSchemaService: TenantSchemaService,
    private readonly attendanceService: AttendanceService,
  ) { }

  public resolveScopedSlug(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    colgcd?: string,
    requestedTenant?: string,
  ): string {
    const isSuper = user?.role === UserRole.SUPER_ADMIN;
    let raw = isSuper
      ? requestedTenant || verifiedSlug || ''
      : verifiedSlug || user?.tenantSlug || '';

    raw = raw.toLowerCase().trim().replace(/^tenant_/, '').replace(/^tenant-/, '');
    if (isSuper && (!raw || raw === 'all' || raw === '1' || raw === '2' || raw === '11')) {
      const cd = String(colgcd || raw || '1').trim();
      raw = SRMS_COLLEGE_SLUG_MAP[cd] || 'srms-cet-bareilly';
    }
    const resolved = this.tenantSchemaService.resolveTenantSlug(raw) || raw;
    return assertValidSchemaSlug(resolved);
  }

  private generateCollegeSlug(colgCd: string, colgName: string): string {
    if (colgCd === '11' || colgName.includes('IMS') || colgName.includes('Medical')) {
      return 'srms-ims';
    }
    const clean = colgName
      .toLowerCase()
      .replace(/[&,]/g, ' ')
      .replace(/[^a-z0-9\s-]/g, '')
      .trim()
      .replace(/\s+/g, '-');
    return clean || `srms-college-${colgCd}`;
  }

  private async ensureTenantCollegesTable(slug: string): Promise<void> {
    const schema = `tenant_${slug}`;
    await this.tenantSchemaService.ensureTableAndColumns(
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
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id UUID,
        code VARCHAR(50),
        colg_cd VARCHAR(50),
        name VARCHAR(255) NOT NULL,
        slug VARCHAR(100),
        domain VARCHAR(255),
        plan VARCHAR(50) DEFAULT 'enterprise',
        primary_color VARCHAR(50) DEFAULT '#5B4BFF',
        logo_url TEXT,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )`,
    );
  }

  private async resolveTenantMeta(slug: string) {
    const rows = await this.dataSource
      .query(
        `SELECT id, name, slug, code, domain, is_active FROM public.tenants WHERE LOWER(slug) = LOWER($1) LIMIT 1`,
        [slug],
      )
      .catch(() => []);
    if (rows.length > 0) return rows[0];

    const firmRows = await this.dataSource
      .query(
        `SELECT id, title AS name, slug, code, domain, (status = 'ACTIVE') AS is_active FROM public.firms WHERE LOWER(slug) = LOWER($1) LIMIT 1`,
        [slug],
      )
      .catch(() => []);
    return firmRows[0] || null;
  }

  async getColleges(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    params: {
      tenant?: string;
      sync?: boolean;
      includeInactive?: boolean;
    },
  ) {
    const isSuper = user?.role === UserRole.SUPER_ADMIN;
    const requested = (params.tenant || '').trim().toLowerCase();

    if (isSuper && (requested === 'all' || (!verifiedSlug && !requested))) {
      const activeFilter = params.includeInactive ? '' : 'WHERE t.is_active = true';
      const rows = await this.dataSource
        .query(
          `SELECT DISTINCT ON (t.code) t.id, t.code, t.name, t.slug, t.domain, t.plan, t.primary_color, t.logo_url, t.is_active
           FROM public.tenants t
           ${activeFilter}
           ORDER BY t.code, (CASE WHEN t.code ~ '^[0-9]+$' THEN t.code::int ELSE 999 END) ASC, t.name ASC`,
        )
        .catch(() => []);

      return (rows || []).map((c: any) => ({
        colg_cd: String(c.code || '1'),
        code: String(c.code || '1'),
        id: String(c.id || c.code || '1'),
        colg_name: c.name,
        name: c.name,
        slug: c.slug,
        logo_url: c.logo_url,
        is_active: c.is_active ?? true,
      }));
    }

    const slug = this.resolveScopedSlug(verifiedSlug, user, undefined, params.tenant);
    const schema = `tenant_${slug}`;
    const meta = await this.resolveTenantMeta(slug);
    const isSrms = isSrmsTenant(slug);
    const activeFilter = params.includeInactive ? '' : 'WHERE is_active = true';

    await this.ensureTenantCollegesTable(slug);

    if (params.sync && isSrms) {
      try {
        const data = await srmsPost('Home/GetCollege', {});
        if (Array.isArray(data) && data.length > 0) {
          for (const item of data) {
            const cd = String(item.colg_cd).trim();
            const name = String(item.colg_name).trim();
            const itemSlug = this.generateCollegeSlug(cd, name);
            const domain =
              itemSlug === 'srms-ims' ? 'srms.mederp.app' : `${itemSlug}.mederp.app`;
            const existing = await this.tenantSchemaService
              .queryInTenant(
                slug,
                `SELECT id FROM "${schema}".colleges WHERE code = $1 OR colg_cd = $1 OR slug = $2 LIMIT 1`,
                [cd, itemSlug],
              )
              .catch(() => []);

            if (existing.length > 0) {
              await this.tenantSchemaService
                .queryInTenant(
                  slug,
                  `UPDATE "${schema}".colleges SET name = $1, code = $2, colg_cd = $2, slug = $3, domain = COALESCE(domain, $4), updated_at = NOW() WHERE id = $5`,
                  [name, cd, itemSlug, domain, existing[0].id],
                )
                .catch(() => { });
            } else {
              await this.tenantSchemaService
                .queryInTenant(
                  slug,
                  `INSERT INTO "${schema}".colleges (tenant_id, name, code, colg_cd, slug, domain, plan, primary_color, is_active) VALUES ($1, $2, $3, $3, $4, $5, 'enterprise', '#5B4BFF', true)`,
                  [meta?.id || null, name, cd, itemSlug, domain],
                )
                .catch(() => { });
            }
          }
        }
      } catch (err: any) {
        this.logger.warn(`SRMS Home/GetCollege sync error: ${err?.message}`);
      }
    }

    const countRes = await this.tenantSchemaService
      .queryInTenant(slug, `SELECT COUNT(*)::int AS count FROM "${schema}".colleges`)
      .catch(() => [{ count: 0 }]);

    if (Number(countRes[0]?.count || 0) === 0) {
      if (isSrms) {
        for (const c of FALLBACK_SRMS_COLLEGES) {
          const cd = String(c.colg_cd).trim();
          const name = String(c.colg_name).trim();
          const itemSlug = this.generateCollegeSlug(cd, name);
          const domain = itemSlug === 'srms-ims' ? 'srms.mederp.app' : `${itemSlug}.mederp.app`;
          await this.tenantSchemaService
            .queryInTenant(
              slug,
              `INSERT INTO "${schema}".colleges (tenant_id, code, colg_cd, name, slug, domain, plan, primary_color, is_active) VALUES ($1, $2, $2, $3, $4, $5, 'enterprise', '#5B4BFF', true)`,
              [meta?.id || null, cd, name, itemSlug, domain],
            )
            .catch(() => { });
        }
      } else {
        const cd = meta?.code || slug;
        const name = meta?.name || 'Main Campus';
        await this.tenantSchemaService
          .queryInTenant(
            slug,
            `INSERT INTO "${schema}".colleges (tenant_id, code, colg_cd, name, slug, domain, plan, primary_color, is_active) VALUES ($1, $2, $2, $3, $4, $5, 'enterprise', '#5B4BFF', true)`,
            [meta?.id || null, cd, name, slug, `${slug}.mederp.app`],
          )
          .catch(() => { });
      }
    }

    let tenantRows = await this.tenantSchemaService
      .queryInTenant(
        slug,
        `SELECT id, code, colg_cd, name, slug, domain, plan, primary_color, logo_url, is_active
         FROM "${schema}".colleges ${activeFilter}
         ORDER BY (CASE WHEN code ~ '^[0-9]+$' THEN code::int ELSE 999 END) ASC, name ASC`,
      )
      .catch(() => []);

    if (isSrms) {
      tenantRows = tenantRows.filter((r: any) => {
        const nameLower = (r.name || '').toLowerCase();
        const slugLower = (r.slug || '').toLowerCase();
        const cd = String(r.code || r.colg_cd || '').trim();
        return (
          slugLower.includes('srms') ||
          nameLower.includes('srms') ||
          nameLower.includes('shri ram murti') ||
          ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '13', '14'].includes(cd)
        );
      });
    } else {
      tenantRows = tenantRows.filter((r: any) => {
        const nameLower = (r.name || '').toLowerCase();
        const slugLower = (r.slug || '').toLowerCase();
        return (
          !slugLower.includes('srms') &&
          !nameLower.includes('srms') &&
          !nameLower.includes('shri ram murti')
        );
      });
    }

    return tenantRows.map((c: any) => ({
      colg_cd: String(c.colg_cd || c.code || meta?.code || slug),
      code: String(c.code || c.colg_cd || meta?.code || slug),
      id: String(c.id || c.code || meta?.code || slug),
      colg_name: c.name,
      name: c.name,
      slug: c.slug,
      domain: c.domain,
      plan: c.plan,
      primary_color: c.primary_color,
      logo_url: c.logo_url,
      is_active: c.is_active ?? true,
    }));
  }

  async handleCollegesPost(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    body: Record<string, any>,
  ) {
    const slug = this.resolveScopedSlug(verifiedSlug, user, undefined, body.tenant || body.tenantSlug);
    const schema = `tenant_${slug}`;
    const action = String(body.action || '').toLowerCase().trim();
    const meta = await this.resolveTenantMeta(slug);
    await this.ensureTenantCollegesTable(slug);

    if (action === 'deactivate' || action === 'delete') {
      const targetId = String(body.id || body.code || body.slug || '').trim();
      if (!targetId) throw new BadRequestException('Missing target college id');
      await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE "${schema}".colleges SET is_active = false, updated_at = NOW() WHERE id::text = $1 OR code = $1 OR colg_cd = $1 OR slug = $1`,
        [targetId],
      );
      return { success: true, message: `College deactivated in ${schema}.colleges`, is_active: false };
    }

    if (action === 'restore' || action === 'activate') {
      const targetId = String(body.id || body.code || body.slug || '').trim();
      if (!targetId) throw new BadRequestException('Missing target college id');
      await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE "${schema}".colleges SET is_active = true, updated_at = NOW() WHERE id::text = $1 OR code = $1 OR colg_cd = $1 OR slug = $1`,
        [targetId],
      );
      return { success: true, message: `College reactivated in ${schema}.colleges`, is_active: true };
    }

    if (action === 'create' || (body.name && !body.action && !body.sync)) {
      const name = String(body.name || '').trim();
      const code = String(body.code || body.colg_cd || '').trim() || null;
      let colSlug = String(body.slug || '').toLowerCase().trim();
      if (!colSlug) {
        colSlug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      }
      const domain = body.domain?.trim() || `${colSlug}.mederp.app`;
      const plan = body.plan || 'enterprise';
      const primaryColor = body.primaryColor || body.primary_color || '#5B4BFF';
      const inserted = await this.tenantSchemaService.queryInTenant(
        slug,
        `INSERT INTO "${schema}".colleges (tenant_id, code, colg_cd, name, slug, domain, plan, primary_color, is_active)
         VALUES ($1, $2, $2, $3, $4, $5, $6, $7, true) RETURNING *`,
        [meta?.id || null, code, name, colSlug, domain, plan, primaryColor],
      );
      if (inserted.length > 0) return { success: true, data: inserted[0] };
      throw new BadRequestException('Failed to create college');
    }

    if (action === 'update') {
      const targetId = String(body.id || body.code || body.slug || '').trim();
      if (!targetId) throw new BadRequestException('Missing target college id');
      await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE "${schema}".colleges
         SET name = COALESCE($1, name),
             code = COALESCE($2, code),
             colg_cd = COALESCE($2, colg_cd),
             domain = COALESCE($3, domain),
             plan = COALESCE($4, plan),
             primary_color = COALESCE($5, primary_color),
             is_active = COALESCE($6, is_active),
             updated_at = NOW()
         WHERE id::text = $7 OR code = $7 OR colg_cd = $7 OR slug = $7`,
        [
          body.name ?? null,
          body.code ?? null,
          body.domain ?? null,
          body.plan ?? null,
          body.primaryColor || body.primary_color || null,
          body.isActive ?? body.is_active ?? null,
          targetId,
        ],
      );
      return { success: true, message: `College updated in ${schema}.colleges` };
    }

    return this.getColleges(verifiedSlug, user, {
      tenant: body.tenant || body.tenantSlug,
      sync: Boolean(body.sync),
    });
  }

  async deactivateCollege(verifiedSlug: string, user: JwtPayload | undefined, targetId: string, tenant?: string) {
    if (!targetId) throw new BadRequestException('Missing college ID');
    const slug = this.resolveScopedSlug(verifiedSlug, user, undefined, tenant);
    const schema = `tenant_${slug}`;
    await this.ensureTenantCollegesTable(slug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE "${schema}".colleges SET is_active = false, updated_at = NOW() WHERE id::text = $1 OR code = $1 OR colg_cd = $1 OR slug = $1`,
      [targetId],
    );
    return { success: true, message: `College deactivated in ${schema}.colleges`, is_active: false };
  }

  async getCourses(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    colgcd?: string,
    requestedTenant?: string,
    includeInactive = false,
  ) {
    const cd = String(colgcd || '1').trim();
    const targetSlug = this.resolveScopedSlug(verifiedSlug, user, cd, requestedTenant);
    const schema = `tenant_${targetSlug}`;
    const isSrms = isSrmsTenant(targetSlug);

    try {
      const dbCourses = await this.tenantSchemaService.queryInTenant<any>(
        targetSlug,
        `SELECT course_cd, code, course_name, is_active, sort_order
         FROM (
           SELECT DISTINCT ON (COALESCE(NULLIF(TRIM(c.course_cd), ''), NULLIF(TRIM(c.code), ''), c.id::text))
             COALESCE(NULLIF(TRIM(c.course_cd), ''), NULLIF(TRIM(c.code), ''), c.id::text)::text AS course_cd,
             COALESCE(NULLIF(TRIM(c.code), ''), NULLIF(TRIM(c.course_cd), ''), c.id::text)::text AS code,
             c.name AS course_name,
             COALESCE(c.is_active, true) AS is_active,
             (CASE WHEN COALESCE(c.course_cd, c.code) ~ '^[0-9]+$' THEN COALESCE(c.course_cd, c.code)::int ELSE 9999 END) AS sort_order
           FROM "${schema}".courses c
           WHERE ($1::boolean = true OR COALESCE(c.is_active, true) = true)
           ORDER BY
             COALESCE(NULLIF(TRIM(c.course_cd), ''), NULLIF(TRIM(c.code), ''), c.id::text),
             COALESCE(c.is_active, true) DESC,
             c.created_at ASC,
             c.name ASC
         ) deduped
         ORDER BY sort_order ASC, course_name ASC`,
        [includeInactive],
      );
      if (Array.isArray(dbCourses) && dbCourses.length > 0) {
        return dbCourses.map((c) => {
          const code = String(c.course_cd || c.code || '1').trim();
          const validName = c.course_name || COURSE_NAME_MAP[code] || `Course ${code}`;
          return {
            colg_cd: cd,
            course_cd: code,
            code,
            course_name: validName,
            name: validName,
            is_active: c.is_active,
          };
        });
      }
    } catch (err: any) {
      this.logger.warn(`Courses query failed on ${schema}: ${err?.message}`);
    }

    if (isSrms) {
      try {
        const data = await srmsPost('erpadmin/GetCourse', { colgcd: cd, colg_cd: cd });
        if (Array.isArray(data) && data.length > 0) {
          const seenCodes = new Set<string>();
          const result: any[] = [];
          for (const c of data) {
            const rawFlag = String(c.active_flg ?? '1').trim();
            const rawSts = String(c.ACTIVESTS || '').toUpperCase();
            const rowActive = rawFlag !== '0' && !rawSts.includes('IN ACTIVE') && !rawSts.includes('INACTIVE');
            if (!includeInactive && !rowActive) continue;
            const code = String(c.course_cd || c.crs_cd || c.code || c.id || '1').trim();
            if (seenCodes.has(code)) continue;
            seenCodes.add(code);
            const rawName = (c.course_name || c.crs_name || c.name || c.crsdesc || c.coursename || '').trim();
            const validName =
              rawName && !/^course\s*\d+$/i.test(rawName) && rawName !== '-' && rawName !== 'null'
                ? rawName
                : COURSE_NAME_MAP[code] || `Course ${code}`;
            result.push({
              ...c,
              colg_cd: c.colg_cd || cd,
              course_cd: code,
              code,
              course_name: validName,
              name: validName,
              is_active: rowActive,
            });
          }
          if (result.length > 0) return result;
        }
      } catch (err: any) {
        this.logger.warn(`SRMS GetCourse failed: ${err?.message}`);
      }

      return [
        { colg_cd: cd, course_cd: '1', code: '1', course_name: 'B.Tech (Bachelor of Technology)', name: 'B.Tech (Bachelor of Technology)', is_active: true },
        { colg_cd: cd, course_cd: '2', code: '2', course_name: 'B.Pharm (Bachelor of Pharmacy)', name: 'B.Pharm (Bachelor of Pharmacy)', is_active: true },
        { colg_cd: cd, course_cd: '3', code: '3', course_name: 'MCA (Master of Computer Applications)', name: 'MCA (Master of Computer Applications)', is_active: true },
        { colg_cd: cd, course_cd: '4', code: '4', course_name: 'MBA (Master of Business Administration)', name: 'MBA (Master of Business Administration)', is_active: true },
        { colg_cd: cd, course_cd: '5', code: '5', course_name: 'M.Tech (Master of Technology)', name: 'M.Tech (Master of Technology)', is_active: true },
        { colg_cd: cd, course_cd: '6', code: '6', course_name: 'M.Pharm (Master of Pharmacy)', name: 'M.Pharm (Master of Pharmacy)', is_active: true },
        { colg_cd: cd, course_cd: '12', code: '12', course_name: 'BBA (Bachelor of Business Administration)', name: 'BBA (Bachelor of Business Administration)', is_active: true },
        { colg_cd: cd, course_cd: '13', code: '13', course_name: 'BCA (Bachelor of Computer Applications)', name: 'BCA (Bachelor of Computer Applications)', is_active: true },
      ];
    }

    return [];
  }

  async getBranches(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    colgcd?: string,
    coursecd?: string,
    requestedTenant?: string,
  ) {
    const cd = String(colgcd || '1').trim();
    const crs = String(coursecd || '').trim();
    const targetSlug = this.resolveScopedSlug(verifiedSlug, user, cd, requestedTenant);
    const schema = `tenant_${targetSlug}`;
    const isSrms = isSrmsTenant(targetSlug);

    try {
      const dbBranches = await this.tenantSchemaService.queryInTenant<any>(
        targetSlug,
        `SELECT DISTINCT
           COALESCE(d.branch_cd, d.code)::text AS branch_cd,
           d.name::text AS branch_name,
           d.course_cd::text AS course_cd,
           $2::text AS colg_cd,
           (CASE WHEN COALESCE(d.branch_cd, d.code) ~ '^[0-9]+$' THEN COALESCE(d.branch_cd, d.code)::int ELSE 999 END) AS sort_order
         FROM "${schema}".departments d
         WHERE ($1 = '' OR $1 = 'all' OR d.course_cd::text = $1::text)
         ORDER BY sort_order ASC, branch_name ASC`,
        [crs, cd],
      );
      if (Array.isArray(dbBranches) && dbBranches.length > 0) {
        return dbBranches.map((b) => ({
          colg_cd: b.colg_cd || cd,
          course_cd: b.course_cd || crs,
          branch_cd: String(b.branch_cd),
          code: String(b.branch_cd),
          branch_name: b.branch_name,
          name: b.branch_name,
        }));
      }
    } catch (err: any) {
      this.logger.warn(`Branches query failed on ${schema}: ${err?.message}`);
    }

    if (isSrms) {
      try {
        const data = await srmsPost('erpadmin/GetBranch', { colgcd: cd, coursecd: crs });
        if (Array.isArray(data) && data.length > 0) {
          const courseFiltered = data.filter((b: any) => {
            const bCourse = String(b.course_cd || b.coursecd || b.course_id || '').trim();
            return !bCourse || bCourse === String(crs);
          });
          const targetList = courseFiltered.length > 0 ? courseFiltered : data;
          const seen = new Set<string>();
          const deduplicated: any[] = [];
          for (const item of targetList) {
            const bCode = String(item.branch_cd || item.code || item.id || '1').trim();
            let bName = String(item.branch_name || item.name || '').trim();
            if (!bName || bName === '-' || bName === 'null') {
              bName = DEFAULT_COURSE_BRANCHES[crs]?.[0]?.branch_name || `${item.course_name || 'Department'}`.trim();
            }
            const key = `${bCode}:::${bName.toLowerCase()}`;
            if (!seen.has(key)) {
              seen.add(key);
              deduplicated.push({
                colg_cd: String(item.colg_cd || cd),
                course_cd: String(item.course_cd || crs),
                branch_cd: bCode,
                code: bCode,
                branch_name: bName,
                name: bName,
              });
            }
          }
          if (deduplicated.length > 0) return deduplicated;
        }
      } catch (err: any) {
        this.logger.warn(`SRMS GetBranch failed: ${err?.message}`);
      }

      if (DEFAULT_COURSE_BRANCHES[crs]) {
        return DEFAULT_COURSE_BRANCHES[crs].map((b) => ({
          colg_cd: cd,
          course_cd: crs,
          branch_cd: b.branch_cd,
          code: b.branch_cd,
          branch_name: b.branch_name,
          name: b.branch_name,
        }));
      }
    }

    return [];
  }

  async getBatches(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    colgcd?: string,
    coursecd?: string,
    branchcd?: string,
    requestedTenant?: string,
  ) {
    const cd = colgcd || '1';
    const crs = coursecd && coursecd !== 'all' ? coursecd : '';
    const br = branchcd && branchcd !== 'all' ? branchcd : '';
    const targetSlug = this.resolveScopedSlug(verifiedSlug, user, cd, requestedTenant);
    const schema = `tenant_${targetSlug}`;
    const isSrms = isSrmsTenant(targetSlug);

    try {
      const queryParams: any[] = [];
      let sql = `
        SELECT DISTINCT
          b.id::text AS id,
          COALESCE(b.batch_cd, b.code, b.year::text)::text AS batch_cd,
          COALESCE(b.name, 'Batch ' || b.year::text, b.year::text)::text AS batch_name,
          COALESCE(b.name, 'Batch ' || b.year::text, b.year::text)::text AS name,
          b.code::text AS code,
          b.year::text AS year,
          COALESCE(b.course_cd, '')::text AS course_cd,
          b.is_active,
          b.year AS sort_year
        FROM "${schema}".batches b
        LEFT JOIN "${schema}".courses c ON c.course_cd::text = b.course_cd::text OR c.code::text = b.course_cd::text
        WHERE 1=1
      `;

      if (crs) {
        queryParams.push(crs);
        sql += ` AND (b.course_cd::text = $${queryParams.length}::text OR c.code::text = $${queryParams.length}::text OR c.course_cd::text = $${queryParams.length}::text)`;
      }

      if (br) {
        queryParams.push(br);
        const brIdx = queryParams.length;
        sql += ` AND (
          b.department_id IS NULL
          OR b.department_id::text = ''
          OR b.department_id::text = $${brIdx}::text
          OR b.department_id::text IN (
            SELECT d.id::text FROM "${schema}".departments d
            WHERE d.code::text = $${brIdx}::text OR d.branch_cd::text = $${brIdx}::text OR d.id::text = $${brIdx}::text
          )
          OR b.id::text IN (
            SELECT DISTINCT ts.batch_id::text FROM "${schema}".timetable_slots ts
            WHERE ts.batch_id IS NOT NULL
              ${crs ? `AND ts.course_cd::text = $1::text` : ''}
              AND (ts.branch_cd::text = $${brIdx}::text OR ts.branch_cd::text IN (
                SELECT d2.branch_cd::text FROM "${schema}".departments d2
                WHERE d2.id::text = $${brIdx}::text OR d2.code::text = $${brIdx}::text
              ))
          )
        )`;
      }

      sql += ` ORDER BY sort_year DESC, b.code ASC`;
      const dbBatches = await this.tenantSchemaService.queryInTenant<any>(targetSlug, sql, queryParams);
      if (Array.isArray(dbBatches) && dbBatches.length > 0) {
        return dbBatches.map((b) => ({
          id: b.id || String(b.batch_cd || b.code || b.year),
          colg_cd: cd,
          course_cd: b.course_cd || crs,
          batch_cd: b.batch_cd || b.code || b.year,
          code: String(b.code || b.batch_cd || b.year),
          batch_name: String(b.batch_name || b.name || (b.year ? `Batch ${b.year}` : b.code)),
          name: String(b.name || b.batch_name || (b.year ? `Batch ${b.year}` : b.code)),
          year: Number(b.year) || Number(String(b.batch_name || '').replace(/[^0-9]/g, '')) || 2026,
          active_flg: b.is_active ? '1' : '0',
          curr_bat_Cd: Number(b.batch_cd || b.code || 1) || 1,
        }));
      }
    } catch (err: any) {
      this.logger.warn(`Batches query failed on ${schema}: ${err?.message}`);
    }

    if (isSrms) {
      for (const endpoint of ['Registration/GetBatch', 'OnlineAttend/GetBatch']) {
        try {
          const postPayload: Record<string, string> = { colgcd: String(cd), coursecd: String(crs) };
          if (br) postPayload.branchcd = br;
          const data = await srmsPost(endpoint, postPayload);
          if (Array.isArray(data) && data.length > 0) {
            const mapped = data.map((b: any) => {
              const bCd = String(b.batch_cd || b.code || b.batch_name || '1');
              const bNm = String(b.batch_name || b.name || b.year || bCd);
              return {
                ...b,
                id: bCd,
                code: bCd,
                batch_cd: Number(bCd) || bCd,
                batch_name: bNm,
                name: bNm,
                year: Number(b.year || bNm) || 2025,
                colg_cd: cd,
                course_cd: crs,
              };
            });
            mapped.sort((a, b) => (Number(b.year) || Number(b.batch_cd) || 0) - (Number(a.year) || Number(a.batch_cd) || 0));
            return mapped;
          }
        } catch (err: any) {
          this.logger.warn(`SRMS ${endpoint} failed: ${err?.message}`);
        }
      }
    }

    return [];
  }

  private getMaxSemestersForCourse(colgcd: string, coursecd: string): number {
    const crs = String(coursecd || '').trim().toUpperCase();
    const colg = String(colgcd || '').trim();
    if (colg === '2') {
      if (crs === '1' || crs === '2') return 8;
      if (crs === '3' || crs === '4') return 6;
    }
    if (crs === '1' || crs === '2' || crs === 'BTECH' || crs === 'BPHARM') return 8;
    if (['3', '4', '5', '6', 'MBA', 'MCA', 'MTECH', 'MPHARM'].includes(crs)) return 4;
    if (crs === '11' || crs === 'BALLB') return 10;
    if (['12', '13', 'BBA', 'BCA'].includes(crs)) return 6;
    if (['7', '8', '9'].includes(crs)) return 6;
    if (crs === '16' || crs === 'MBBS') return 9;
    return 8;
  }

  private getOrdinalSemName(n: number): string {
    const ords = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
    return `${ords[n - 1] || `${n}th`} Semester`;
  }

  private generateDefaultSemesters(maxSem: number) {
    const list = [];
    for (let i = 1; i <= maxSem; i++) {
      list.push({
        id: String(i),
        code: String(i),
        sem_cd: i,
        name: `Semester ${i}`,
        SemName: this.getOrdinalSemName(i),
      });
    }
    return list;
  }

  async getSemesters(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    params: { colgcd?: string; coursecd?: string; branchcd?: string; batchcd?: string; tenant?: string },
  ) {
    const cd = params.colgcd || '1';
    const crs = params.coursecd || '1';
    const br = params.branchcd || '1';
    const bat = params.batchcd || '18';
    const targetSlug = this.resolveScopedSlug(verifiedSlug, user, cd, params.tenant);
    const schema = `tenant_${targetSlug}`;
    const maxAllowed = this.getMaxSemestersForCourse(cd, crs);

    if (isSrmsTenant(targetSlug)) {
      try {
        const list = await this.attendanceService.getPortalSemesters(targetSlug, {
          colgcd: cd,
          coursecd: crs,
          ddl_branch: br,
          ddl_batch: bat,
        });
        if (Array.isArray(list) && list.length > 0) {
          const seen = new Set<number>();
          const dedup: any[] = [];
          for (const item of list) {
            const num = Number(item.sem_cd || item.code || item.id);
            if (!isNaN(num) && num >= 1 && num <= maxAllowed && !seen.has(num)) {
              seen.add(num);
              dedup.push({
                id: String(num),
                code: String(num),
                sem_cd: num,
                name: `Semester ${num}`,
                SemName: item.SemName || this.getOrdinalSemName(num),
              });
            }
          }
          dedup.sort((a, b) => a.sem_cd - b.sem_cd);
          if (dedup.length > 0) return dedup;
        }
      } catch (err: any) {
        this.logger.warn(`getPortalSemesters fallback: ${err?.message}`);
      }
    }

    try {
      const phases = await this.tenantSchemaService
        .queryInTenant<any>(
          targetSlug,
          `SELECT phase_order AS sem_cd, name AS "SemName" FROM "${schema}".professional_phases ORDER BY phase_order ASC`,
        )
        .catch(() => []);
      if (Array.isArray(phases) && phases.length > 0) {
        const seen = new Set<number>();
        const dedup: any[] = [];
        for (const p of phases) {
          const num = Number(p.sem_cd);
          if (!isNaN(num) && num >= 1 && num <= maxAllowed && !seen.has(num)) {
            seen.add(num);
            dedup.push({
              id: String(num),
              code: String(num),
              sem_cd: num,
              name: `Semester ${num}`,
              SemName: p.SemName || this.getOrdinalSemName(num),
            });
          }
        }
        dedup.sort((a, b) => a.sem_cd - b.sem_cd);
        if (dedup.length > 0) return dedup;
      }
    } catch { }

    return this.generateDefaultSemesters(maxAllowed);
  }

  async getSessions(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    colgcd?: string,
    requestedTenant?: string,
  ) {
    const cd = colgcd || '1';
    const targetSlug = this.resolveScopedSlug(verifiedSlug, user, cd, requestedTenant);
    const schema = `tenant_${targetSlug}`;

    try {
      const dbSessions = await this.tenantSchemaService.queryInTenant<any>(
        targetSlug,
        `SELECT DISTINCT
           COALESCE(s.session_cd, s.code, s.id::text)::text AS session_cd,
           COALESCE(s.name, s.session_name, s.code)::text AS session_name,
           s.is_current,
           s.is_active
         FROM "${schema}".sessions s
         ORDER BY session_name DESC`,
      );
      if (Array.isArray(dbSessions) && dbSessions.length > 0) {
        return dbSessions.map((s) => ({
          colg_cd: cd,
          session_cd: String(s.session_cd),
          code: String(s.session_cd),
          session_name: s.session_name,
          name: s.session_name,
          active_flg: s.is_active ? '1' : '0',
          current_flg: s.is_current ? '1' : '0',
          paymentsession: 0,
        }));
      }
    } catch (err: any) {
      this.logger.warn(`Sessions query failed on ${schema}: ${err?.message}`);
    }

    if (isSrmsTenant(targetSlug)) {
      try {
        const data = await srmsPost('FeeAdmin/GetSession', { colgcd: cd, colg_cd: cd });
        if (Array.isArray(data) && data.length > 0) return data;
      } catch (err: any) {
        this.logger.warn(`SRMS GetSession failed: ${err?.message}`);
      }
    }

    return [];
  }

  async getAllSubjects(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    params: {
      colgcd?: string;
      coursecd?: string;
      branchcd?: string;
      batchcd?: string;
      semcd?: string;
      seccd?: string;
      tenant?: string;
    },
  ) {
    const targetSlug = this.resolveScopedSlug(verifiedSlug, user, params.colgcd, params.tenant);
    const isSrms = isSrmsTenant(targetSlug);
    const schema = `tenant_${targetSlug}`;

    let cleanColgCd = '1';
    const rawCd = String(params.colgcd || '').trim();
    if (rawCd && /^\d+$/.test(rawCd)) cleanColgCd = rawCd;
    else if (targetSlug.includes('cetr')) cleanColgCd = '2';
    else if (targetSlug.includes('ims')) cleanColgCd = '11';
    else if (targetSlug.includes('unnao')) cleanColgCd = '3';
    else if (targetSlug.includes('law')) cleanColgCd = '4';
    else if (targetSlug.includes('ibs')) cleanColgCd = '5';
    else if (targetSlug.includes('iahs')) cleanColgCd = '6';
    else if (targetSlug.includes('nursing-school')) cleanColgCd = '8';
    else if (targetSlug.includes('nursing')) cleanColgCd = '9';

    let cleanCourseCd = '1';
    const crsDigits = String(params.coursecd || '').trim().match(/\d+/);
    if (crsDigits && !String(params.coursecd || '').includes('-')) cleanCourseCd = crsDigits[0];

    let cleanBranchCd = '1';
    const brDigits = String(params.branchcd || '').trim().match(/\d+/);
    if (brDigits && !String(params.branchcd || '').includes('-')) cleanBranchCd = brDigits[0];

    let cleanBatchCd = '17';
    const rawBat = String(params.batchcd || '').trim();
    if (rawBat === '2024') cleanBatchCd = '17';
    else {
      const batDigits = rawBat.match(/\d+/);
      if (batDigits && !rawBat.includes('-')) cleanBatchCd = batDigits[0];
    }

    let cleanSemCd = '5';
    const semDigits = String(params.semcd || '').trim().match(/\d+/);
    if (semDigits) cleanSemCd = semDigits[0];

    if (isSrms) {
      try {
        const data = await srmsPost('AdminAttendance/GetAllSubjectDetail', {
          colgcd: cleanColgCd,
          coursecd: cleanCourseCd,
          branchcd: cleanBranchCd,
          batchcd: cleanBatchCd,
          semcd: cleanSemCd,
        });
        if (Array.isArray(data) && data.length > 0) return data;
      } catch (err: any) {
        this.logger.warn(`SRMS GetAllSubjectDetail failed: ${err?.message}`);
      }
    }

    try {
      const linkedRows = await this.tenantSchemaService
        .queryInTenant<any>(
          targetSlug,
          `SELECT DISTINCT ON (s.id)
             s.id,
             COALESCE(s.code, s.id::text)::text AS sub_cd,
             s.name AS sub_name,
             s.sub_addinfo,
             CASE
               WHEN f.name IS NOT NULL THEN s.name || ' (' || COALESCE(s.code, '') || ' - Linked: ' || f.name || ')'
               ELSE s.name || ' (' || COALESCE(s.code, '') || ')'
             END AS mst_sub_name,
             COALESCE(s.type, 'THEORY') AS type,
             s.course_cd,
             s.branch_cd,
             s.department_id,
             s.batch_cd,
             s.batch_id,
             s.semester,
             s.sem_cd,
             s.is_active,
             f.name AS faculty_name
           FROM "${schema}".subjects s
           LEFT JOIN "${schema}".faculty_subjects fs ON fs.subject_id::text = s.id::text AND fs.is_active = true
           LEFT JOIN "${schema}".faculty f ON f.id::text = fs.faculty_id::text
           WHERE COALESCE(s.is_active, true) = true
             AND ($1 = '' OR s.course_cd::text = $1::text)
             AND ($2 = '' OR s.branch_cd::text = $2::text OR s.department_id::text = $2::text)
             AND ($3 = '' OR s.semester::text = $3::text OR s.semester::text = ('Semester ' || $3) OR s.semester::text = ('Sem ' || $3) OR s.sem_cd::text = $3::text)
             AND ($4 = '' OR NULLIF(TRIM(COALESCE(s.batch_cd::text, '')), '') IS NULL OR s.batch_cd::text = $4::text OR s.batch_id::text = $4::text)
           ORDER BY s.id, fs.created_at DESC`,
          [cleanCourseCd, cleanBranchCd, cleanSemCd, cleanBatchCd],
        )
        .catch(() => [] as any[]);

      if (Array.isArray(linkedRows) && linkedRows.length > 0) {
        const anyHasBatch = linkedRows.some((r: any) => Boolean(r.batch_cd || r.batch_id));
        const scopedLinked =
          anyHasBatch && cleanBatchCd
            ? linkedRows.filter(
              (r: any) =>
                String(r.batch_cd || '') === cleanBatchCd ||
                String(r.batch_id || '') === cleanBatchCd ||
                (!r.batch_cd && !r.batch_id),
            )
            : linkedRows;
        return scopedLinked.map((s: any) => ({
          id: s.id,
          colg_cd: Number(cleanColgCd) || 1,
          sub_cd: String(s.sub_cd || s.id),
          sub_name: s.sub_name,
          mst_sub_name: s.mst_sub_name || s.sub_name,
          sub_addinfo: s.sub_addinfo || s.sub_cd,
          course_cd: Number(cleanCourseCd) || 1,
          branch_cd: Number(cleanBranchCd) || 1,
          batch_cd: Number(s.batch_cd || cleanBatchCd) || 17,
          sem_cd: Number(cleanSemCd) || 5,
          elective_flg: 0,
          active_flg: s.is_active ? 1 : 0,
          Sub_flg: 1,
          course_name: s.course_name || '',
          batch_name: cleanBatchCd || '',
          branch_name: s.department_name || '',
          semester_name: String(cleanSemCd || s.semester || ''),
          ElectiveSts: 'N',
          ActiveSts: s.is_active ? 'Y' : 'N',
          SubTyp: classifySubjectShortTag(s),
          type: s.type || 'THEORY',
          faculty_name: s.faculty_name,
        }));
      }

      const dbSubjects = await this.tenantSchemaService
        .queryInTenant<any>(
          targetSlug,
          `SELECT DISTINCT
             s.id,
             COALESCE(s.code, s.id::text)::text AS sub_cd,
             s.name AS sub_name,
             s.sub_addinfo,
             COALESCE(s.type, 'THEORY') AS type,
             s.course_cd,
             s.branch_cd,
             s.department_id,
             s.batch_cd,
             s.batch_id,
             s.semester,
             s.sem_cd,
             s.is_active
           FROM "${schema}".subjects s
           WHERE COALESCE(s.is_active, true) = true
             AND ($1 = '' OR s.course_cd::text = $1::text)
             AND ($2 = '' OR s.branch_cd::text = $2::text OR s.department_id::text = $2::text)
             AND ($3 = '' OR s.semester::text = $3::text OR s.semester::text = ('Semester ' || $3) OR s.semester::text = ('Sem ' || $3) OR s.sem_cd::text = $3::text)
             AND ($4 = '' OR NULLIF(TRIM(COALESCE(s.batch_cd::text, '')), '') IS NULL OR s.batch_cd::text = $4::text OR s.batch_id::text = $4::text)
           ORDER BY sub_name ASC`,
          [cleanCourseCd, cleanBranchCd, cleanSemCd, cleanBatchCd],
        )
        .catch(() =>
          this.tenantSchemaService
            .queryInTenant<any>(
              targetSlug,
              `SELECT DISTINCT
                 s.id,
                 COALESCE(s.code, s.id::text)::text AS sub_cd,
                 s.name AS sub_name,
                 NULL::text AS sub_addinfo,
                 COALESCE(s.type, 'THEORY') AS type,
                 s.department_id,
                 s.batch_id,
                 s.is_active
               FROM "${schema}".subjects s
               WHERE COALESCE(s.is_active, true) = true
                 AND ($1 = '' OR s.department_id::text = $1::text)
               ORDER BY sub_name ASC`,
              [String(params.branchcd || '').trim()],
            )
            .catch(() => []),
        );

      if (Array.isArray(dbSubjects) && dbSubjects.length > 0) {
        return dbSubjects.map((s) => ({
          id: s.id,
          colg_cd: Number(cleanColgCd) || 1,
          sub_cd: String(s.sub_cd || s.id),
          sub_name: s.sub_name,
          mst_sub_name: s.sub_name,
          sub_addinfo: s.sub_addinfo || s.sub_cd,
          course_cd: Number(cleanCourseCd) || 1,
          branch_cd: Number(cleanBranchCd) || 1,
          batch_cd: Number(s.batch_cd || cleanBatchCd) || 17,
          sem_cd: Number(cleanSemCd) || 5,
          elective_flg: 0,
          active_flg: s.is_active ? 1 : 0,
          Sub_flg: 1,
          course_name: '',
          batch_name: cleanBatchCd || '',
          branch_name: '',
          semester_name: String(cleanSemCd || s.semester || ''),
          ElectiveSts: 'N',
          ActiveSts: s.is_active ? 'Y' : 'N',
          SubTyp: classifySubjectShortTag(s),
          type: s.type || 'THEORY',
        }));
      }
    } catch (err: any) {
      this.logger.warn(`Subjects query failed on ${schema}: ${err?.message}`);
    }

    return [];
  }

  async getTimetableSubjects(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    params: {
      course: string;
      branch: number;
      batch: number;
      semester: number;
      section: number;
      colgcd: number;
      tenant?: string;
    },
  ) {
    const slug = this.resolveScopedSlug(verifiedSlug, user, String(params.colgcd), params.tenant);
    const schema = `tenant_${slug}`;

    if (!isSrmsTenant(slug)) {
      const brStr = params.branch > 0 ? String(params.branch) : '';
      const batStr = params.batch > 0 ? String(params.batch) : '';
      const semStr = params.semester > 0 ? String(params.semester) : '';
      const secStr = params.section > 0 ? String(params.section) : '';

      let dbSubs = await this.tenantSchemaService
        .queryInTenant<any>(
          slug,
          `SELECT
            COALESCE(s.code, fs.subject_id) AS id,
            COALESCE(s.code, fs.subject_id) AS code,
            COALESCE(s.code, fs.subject_id) AS sub_cd,
            COALESCE(s.code, fs.subject_id) AS linkcd,
            COALESCE(s.name, fs.subject_id) AS name,
            CASE
              WHEN COALESCE(f.name, u.name) IS NOT NULL THEN COALESCE(s.name, fs.subject_id) || ' (' || COALESCE(f.name, u.name) || ')'
              ELSE COALESCE(s.name, fs.subject_id)
            END AS sub_name,
            COALESCE(f.name, u.name, '') AS "EmpName",
            COALESCE(f.name, u.name, '') AS faculty_name,
            COALESCE(f.emp_id, u.emp_id, fs.faculty_id, '') AS empid,
            COALESCE(f.emp_id, u.emp_id, fs.faculty_id, '') AS faculty_code,
            COALESCE(f.id, u.id, fs.faculty_id, '') AS faculty_id,
            'N' AS electivests,
            COALESCE(fs.course_cd, s.course_cd) AS course_cd,
            COALESCE(fs.branch_cd, s.branch_cd) AS branch_cd,
            COALESCE(fs.batch_cd, s.batch_cd) AS batch_cd,
            COALESCE(fs.sem_cd, s.sem_cd) AS sem_cd,
            COALESCE(fs.section, '1') AS section
          FROM "${schema}".faculty_subjects fs
          JOIN "${schema}".subjects s ON (s.id::text = fs.subject_id::text OR s.code::text = fs.subject_id::text)
          LEFT JOIN "${schema}".faculty f ON (f.id::text = fs.faculty_id::text OR f.emp_id::text = fs.faculty_id::text)
          LEFT JOIN "${schema}".users u ON (u.emp_id::text = f.emp_id::text OR u.id::text = fs.faculty_id::text OR u.emp_id::text = fs.faculty_id::text)
          WHERE fs.is_active = true
            AND ($1 = '' OR $1 = '0' OR $1 = 'all' OR fs.course_cd = $1 OR s.course_cd = $1 OR s.course_id::text = $1)
            AND ($2 = '' OR COALESCE(fs.branch_cd, s.branch_cd, '') = '' OR COALESCE(fs.branch_cd, s.branch_cd) = $2)
            AND ($3 = '' OR COALESCE(fs.batch_cd, s.batch_cd, '') = '' OR COALESCE(fs.batch_cd, s.batch_cd) = $3)
            AND ($4 = '' OR COALESCE(fs.sem_cd, s.sem_cd, '') = '' OR regexp_replace(COALESCE(fs.sem_cd, s.sem_cd, ''), '\\D', '', 'g') = $4)
            AND ($5 = '' OR COALESCE(fs.section, '') = '' OR fs.section = $5)
          UNION ALL
          SELECT
            s.code AS id,
            s.code,
            s.code AS sub_cd,
            s.code AS linkcd,
            s.name,
            s.name AS sub_name,
            '' AS "EmpName",
            '' AS faculty_name,
            '' AS empid,
            '' AS faculty_code,
            '' AS faculty_id,
            'N' AS electivests,
            s.course_cd,
            s.branch_cd,
            s.batch_cd,
            s.sem_cd,
            '1' AS section
          FROM "${schema}".subjects s
          WHERE s.is_active IS NOT FALSE
            AND ($1 = '' OR $1 = '0' OR $1 = 'all' OR s.course_cd = $1 OR s.course_id::text = $1)
            AND ($2 = '' OR COALESCE(s.branch_cd, '') = '' OR s.branch_cd = $2)
            AND ($3 = '' OR COALESCE(s.batch_cd, '') = '' OR s.batch_cd = $3)
            AND ($4 = '' OR COALESCE(s.sem_cd, '') = '' OR regexp_replace(COALESCE(s.sem_cd, ''), '\\D', '', 'g') = $4)
            AND NOT EXISTS (
              SELECT 1 FROM "${schema}".faculty_subjects fs2
              WHERE (fs2.subject_id::text = s.id::text OR fs2.subject_id::text = s.code::text) AND fs2.is_active = true
            )
          ORDER BY name ASC`,
          [params.course, brStr, batStr, semStr, secStr],
        )
        .catch(() => []);

      if (!dbSubs || dbSubs.length === 0) {
        dbSubs = await this.tenantSchemaService
          .queryInTenant<any>(
            slug,
            `SELECT id, code, name AS sub_name, name, code AS sub_cd, code AS linkcd, 'N' AS electivests, course_cd, branch_cd, batch_cd, sem_cd
             FROM "${schema}".subjects
             WHERE ($1 = '' OR $1 = '0' OR $1 = 'all' OR course_cd = $1 OR course_id::text = $1)
               AND ($2 = '' OR COALESCE(branch_cd, '') = '' OR branch_cd = $2)
               AND ($3 = '' OR COALESCE(sem_cd, '') = '' OR regexp_replace(COALESCE(sem_cd, ''), '\\D', '', 'g') = $3)
             ORDER BY name ASC`,
            [params.course, brStr, semStr],
          )
          .catch(() => []);
      }

      return { success: true, data: dbSubs };
    }

    const data = await srmsPost(
      'https://myportal.srms.ac.in/timetable/services/EmployeeInfo.asmx/Loadsubject',
      {
        course: params.course,
        branch: params.branch,
        batch: params.batch,
        semester: params.semester,
        section: params.section,
        colgcd: params.colgcd,
      },
    );
    let parsedData = data;
    if (data && data.d !== undefined) {
      try {
        parsedData = typeof data.d === 'string' ? JSON.parse(data.d) : data.d;
      } catch {
        parsedData = data.d;
      }
    }
    return {
      success: true,
      data: Array.isArray(parsedData) ? parsedData : [],
      raw: data,
    };
  }
}
