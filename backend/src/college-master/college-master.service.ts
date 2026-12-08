import {
  Injectable, NotFoundException, BadRequestException, Logger, OnApplicationBootstrap,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { srmsFetch } from '../srms/srms-http.client';
import * as bcrypt from 'bcrypt';
import { TenantSchemaService } from '../database/tenant-schema.service';
import {
  CreateCollegeDto, UpdateCollegeDto,
  CreateCourseDto, UpdateCourseDto,
  CreateBatchDto, UpdateBatchDto,
  CreateBranchDto, UpdateBranchDto,
  CreateSessionDto, UpdateSessionDto,
  CreateProfessionalDto, UpdateProfessionalDto,
  CreateGroupDto, UpdateGroupDto, AssignGroupMembersDto,
  CreateResidencyDto, UpdateResidencyDto,
  CreateSectionDto, UpdateSectionDto, UpdateHodScopeDto,
} from './dto/college-master.dto';
import { UserRole } from '../common/enums/role.enum';

export interface ResolvedTenantContext {
  tenantId: string;
  tenantName: string;
  tenantSlug: string;
  tenantCode: string;
  isSrms: boolean;
  isActive: boolean;
}

export const SRMS_FIRM_LOCATIONS = [
  { locid: '1', name: 'SRMS IMS, BAREILLY', code: '1', slug: 'srms-ims' },
  { locid: '2', name: 'SRMS FIMC, LUCKNOW', code: '2', slug: 'srms-fimc' },
  { locid: '3', name: 'SRMS CET, UNNAO', code: '3', slug: 'srms-cet-unnao' },
  { locid: '4', name: 'SRMS IBS, LUCKNOW', code: '4', slug: 'srms-ibs-lucknow' },
  { locid: '5', name: 'SRMS LRT, UNNAO', code: '5', slug: 'srms-lrt-unnao' },
  { locid: '6', name: 'SRMS UNNAO HOSPITAL', code: '6', slug: 'srms-unnao-hospital' },
  { locid: '7', name: 'SRMS CET, BAREILLY', code: '1', slug: 'srms-cet-bareilly' },
  { locid: '8', name: 'SRMS CETR, BAREILLY', code: '2', slug: 'srms-cetr-bareilly' },
  { locid: '9', name: 'SRMS TRUST, BAREILLY', code: '9', slug: 'srms-trust-bareilly' },
  { locid: '10', name: 'UTOPIAN TECHNOLOGIES LTD.', code: '10', slug: 'utopian-technologies' },
  { locid: '11', name: 'SRMS STEP2LIFE', code: '11', slug: 'srms-step2life' },
  { locid: '12', name: 'SRMS COLLEGE OF PHARMACY', code: '12', slug: 'srms-pharmacy' },
  { locid: '14', name: 'SRMS NURSING UNNAO', code: '14', slug: 'srms-college-of-nursing-paramedical-sciences-unnao' },
  { locid: '15', name: 'SRMS COLLEGE OF LAW', code: '4', slug: 'srms-college-of-law' },
  { locid: '16', name: 'SRMS RIDDHIMA', code: '10', slug: 'srms-riddhima-bareilly' },
  { locid: '17', name: 'SRMS IAHS,BAREILLY', code: '6', slug: 'srms-iahs-bareilly' },
  { locid: '18', name: 'SRMS NURSING COLG., BLY', code: '9', slug: 'srms-nursing-college' },
  { locid: '19', name: 'SWF', code: '19', slug: 'swf' },
  { locid: '20', name: 'SRMS CRICKET ACADEMY', code: '14', slug: 'srms-cricket-academy' },
  { locid: '21', name: 'SHREE CONSTRUCTIONS', code: '21', slug: 'shree-constructions' },
  { locid: '22', name: 'SHREE CONSTRUCT-STIPEND', code: '22', slug: 'shree-construct-stipend' },
  { locid: '99', name: 'OTHERS', code: '99', slug: 'others' },
  { locid: '9999', name: '--Select--', code: '9999', slug: 'select' },
];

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

// Uses shared resilient srmsFetch() imported from ../srms/srms-http.client

function parseDotNetDate(dateStr: any): string | null {
  if (!dateStr) return null;
  if (typeof dateStr !== 'string') return null;
  const str = dateStr.trim();
  if (!str || str === 'null' || str === 'undefined' || str === '01/01/1900') return null;

  // 1. Handle /Date(123456789)/
  const match = str.match(/\/Date\((\-?\d+)\)\//);
  if (match) {
    const timestamp = parseInt(match[1], 10);
    if (timestamp < 0) return null;
    const date = new Date(timestamp);
    return isNaN(date.getTime()) ? null : date.toISOString().split('T')[0];
  }

  // 2. Handle DD/MM/YYYY or DD-MM-YYYY
  const ddmmyyyy = str.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (ddmmyyyy) {
    const day = ddmmyyyy[1].padStart(2, '0');
    const month = ddmmyyyy[2].padStart(2, '0');
    const year = ddmmyyyy[3];
    return `${year}-${month}-${day}`;
  }

  // 3. Handle YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    return str;
  }

  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d.toISOString().split('T')[0];
}

const DEFAULT_COLLEGE_COURSES: Record<string, Array<{
  code: string;
  name: string;
  degree_level: string;
  duration_years: number;
  course_cd?: string;
  course_type?: string;
}>> = {
  '1': [ // SRMS CET, BAREILLY
    { code: 'BTECH-CS', name: 'B.Tech in Computer Science & Engineering', degree_level: 'UG', duration_years: 4, course_cd: '1', course_type: 'UG' },
    { code: 'BTECH-IT', name: 'B.Tech in Information Technology', degree_level: 'UG', duration_years: 4, course_cd: '2', course_type: 'UG' },
    { code: 'BTECH-ME', name: 'B.Tech in Mechanical Engineering', degree_level: 'UG', duration_years: 4, course_cd: '3', course_type: 'UG' },
    { code: 'BTECH-EE', name: 'B.Tech in Electrical & Electronics Engineering', degree_level: 'UG', duration_years: 4, course_cd: '4', course_type: 'UG' },
    { code: 'BTECH-EC', name: 'B.Tech in Electronics & Communication Engineering', degree_level: 'UG', duration_years: 4, course_cd: '5', course_type: 'UG' },
    { code: 'BPHARM', name: 'Bachelor of Pharmacy (B.Pharm)', degree_level: 'UG', duration_years: 4, course_cd: '6', course_type: 'UG' },
    { code: 'MBA', name: 'Master of Business Administration (MBA)', degree_level: 'PG', duration_years: 2, course_cd: '7', course_type: 'PG' },
    { code: 'MCA', name: 'Master of Computer Applications (MCA)', degree_level: 'PG', duration_years: 2, course_cd: '8', course_type: 'PG' },
    { code: 'MTECH-CS', name: 'M.Tech in Computer Science & Engineering', degree_level: 'PG', duration_years: 2, course_cd: '9', course_type: 'PG' },
  ],
  '2': [ // SRMS CETR, BAREILLY
    { code: 'BTECH-CSE', name: 'B.Tech in Computer Science & Engineering', degree_level: 'UG', duration_years: 4, course_cd: '1', course_type: 'UG' },
    { code: 'BTECH-AIML', name: 'B.Tech Artificial Intelligence & Machine Learning', degree_level: 'UG', duration_years: 4, course_cd: '2', course_type: 'UG' },
  ],
  '3': [ // SRMS CET, UNNAO
    { code: 'BTECH-CS-UNN', name: 'B.Tech Computer Science & Engineering (Unnao)', degree_level: 'UG', duration_years: 4, course_cd: '1', course_type: 'UG' },
    { code: 'BTECH-AIML-UNN', name: 'B.Tech AI & Data Science (Unnao)', degree_level: 'UG', duration_years: 4, course_cd: '2', course_type: 'UG' },
  ],
  '4': [ // SRMS COLLEGE OF LAW
    { code: 'BA-LLB', name: 'B.A. LL.B. (Integrated 5 Years Honours)', degree_level: 'UG', duration_years: 5, course_cd: '1', course_type: 'UG' },
    { code: 'LLB', name: 'Bachelor of Laws (LL.B. 3 Years)', degree_level: 'UG', duration_years: 3, course_cd: '2', course_type: 'UG' },
  ],
  '5': [ // SRMS IBS, LUCKNOW
    { code: 'PGDM', name: 'Post Graduate Diploma in Management (PGDM)', degree_level: 'PG', duration_years: 2, course_cd: '1', course_type: 'PG' },
    { code: 'BBA', name: 'Bachelor of Business Administration (BBA)', degree_level: 'UG', duration_years: 3, course_cd: '2', course_type: 'UG' },
    { code: 'BCOM-HONS', name: 'Bachelor of Commerce (B.Com Honours)', degree_level: 'UG', duration_years: 3, course_cd: '3', course_type: 'UG' },
  ],
  '6': [ // SRMS IAHS, BAREILLY
    { code: 'BPT', name: 'Bachelor of Physiotherapy (BPT)', degree_level: 'UG', duration_years: 4.5, course_cd: '1', course_type: 'UG' },
    { code: 'BMLT', name: 'B.Sc. in Medical Laboratory Technology (BMLT)', degree_level: 'UG', duration_years: 3, course_cd: '2', course_type: 'UG' },
    { code: 'BOPTOM', name: 'Bachelor of Clinical Optometry (B.Optom)', degree_level: 'UG', duration_years: 4, course_cd: '3', course_type: 'UG' },
    { code: 'BRIT', name: 'B.Sc. in Radio-Imaging & Radiology (BRIT)', degree_level: 'UG', duration_years: 3, course_cd: '4', course_type: 'UG' },
    { code: 'BOTT', name: 'B.Sc. in Operation Theatre Technology (BOTT)', degree_level: 'UG', duration_years: 3, course_cd: '5', course_type: 'UG' },
  ],
  '7': [ // SRMS TRUST, BAREILLY
    { code: 'TRUST-RES', name: 'Trust Academic Research & Foundation', degree_level: 'UG', duration_years: 1, course_cd: '1', course_type: 'UG' },
  ],
  '8': [ // SRMS NURSING SCHOOL
    { code: 'GNM', name: 'General Nursing and Midwifery (GNM)', degree_level: 'Diploma', duration_years: 3, course_cd: '1', course_type: 'UG' },
    { code: 'ANM', name: 'Auxiliary Nurse Midwife (ANM)', degree_level: 'Diploma', duration_years: 2, course_cd: '2', course_type: 'UG' },
  ],
  '9': [ // SRMS NURSING COLLEGE
    { code: 'BSC-NURSING', name: 'B.Sc. Nursing (Basic 4 Years Degree)', degree_level: 'UG', duration_years: 4, course_cd: '1', course_type: 'UG' },
    { code: 'PB-BSC-NURSING', name: 'Post Basic B.Sc. Nursing', degree_level: 'UG', duration_years: 2, course_cd: '2', course_type: 'UG' },
    { code: 'MSC-NURSING', name: 'M.Sc. Nursing (Medical Surgical / Obstetrics)', degree_level: 'PG', duration_years: 2, course_cd: '3', course_type: 'PG' },
  ],
  '10': [ // SRMS RIDDHIMA, BAREILLY
    { code: 'DIP-DANCE', name: 'Diploma in Classical Dance (Kathak & Folk)', degree_level: 'Diploma', duration_years: 2, course_cd: '1', course_type: 'UG' },
    { code: 'DIP-VOCAL', name: 'Diploma in Classical Music & Vocal Arts', degree_level: 'Diploma', duration_years: 2, course_cd: '2', course_type: 'UG' },
    { code: 'CERT-FINEARTS', name: 'Certificate in Fine Arts & Visual Design', degree_level: 'Diploma', duration_years: 1, course_cd: '3', course_type: 'UG' },
  ],
  '11': [ // SRMS IMS, BAREILLY (NMC Medical College -> Professional phase based!)
    { code: 'MBBS', name: 'M.B.B.S.', degree_level: 'UG', duration_years: 5.5, course_cd: '1', course_type: 'UG' },
    { code: 'MD-MED', name: 'M.D. (General Medicine)', degree_level: 'PG', duration_years: 3, course_cd: '2', course_type: 'PG' },
    { code: 'MS-SURG', name: 'M.S. (General Surgery)', degree_level: 'PG', duration_years: 3, course_cd: '3', course_type: 'PG' },
    { code: 'MD-PATH', name: 'M.D. (Pathology)', degree_level: 'PG', duration_years: 3, course_cd: '4', course_type: 'PG' },
    { code: 'MD-RADIO', name: 'M.D. (Radio-Diagnosis)', degree_level: 'PG', duration_years: 3, course_cd: '5', course_type: 'PG' },
    { code: 'MD-PED', name: 'M.D. (Pediatrics)', degree_level: 'PG', duration_years: 3, course_cd: '6', course_type: 'PG' },
  ],
  '12': [ // SRMS COLLEGE OF NURSING & PARAMEDICAL SCIENCES, UNNAO
    { code: 'BSC-NUR-UNN', name: 'B.Sc. Nursing (Unnao Campus)', degree_level: 'UG', duration_years: 4, course_cd: '1', course_type: 'UG' },
    { code: 'BMLT-UNN', name: 'B.Sc. in Medical Laboratory Technology (Unnao)', degree_level: 'UG', duration_years: 3, course_cd: '2', course_type: 'UG' },
    { code: 'DMLT-UNN', name: 'Diploma in Medical Laboratory Technology', degree_level: 'Diploma', duration_years: 2, course_cd: '3', course_type: 'UG' },
  ],
  '13': [ // SRMS QUIZ PANEL
    { code: 'QUIZ-PANEL', name: 'Inter-Collegiate Quiz & Scientific Competitions', degree_level: 'Certificate', duration_years: 1, course_cd: '1', course_type: 'UG' },
  ],
  '14': [ // SRMS CRICKET ACADEMY
    { code: 'CRICKET-ACAD', name: 'Cricket Excellence Training & Athletics Development', degree_level: 'Certificate', duration_years: 1, course_cd: '1', course_type: 'UG' },
  ],
};

function generateCollegeSlug(colgCd: string, colgName: string): string {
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

@Injectable()
export class CollegeMasterService implements OnApplicationBootstrap {
  private readonly logger = new Logger(CollegeMasterService.name);
  private static readonly inFlightCollegeSeed = new Map<string, Promise<void>>();
  private static readonly verifiedCourseNumericType = new Set<string>();

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly tenantSchemaService: TenantSchemaService,
  ) {}

  private async ensureCourseSchemaReady(schema: string, academicSystem = 'semester'): Promise<void> {
    await this.tenantSchemaService.ensureTableAndColumns(
      schema,
      'courses',
      [
        { name: 'academic_system', ddl: `academic_system VARCHAR(50) DEFAULT '${academicSystem === 'professional' ? 'professional' : 'semester'}'` },
        { name: 'course_cd', ddl: 'course_cd VARCHAR(50)' },
        { name: 'course_type', ddl: 'course_type VARCHAR(50)' },
      ],
      `CREATE TABLE IF NOT EXISTS "${schema}".courses (
        id                 UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
        code               VARCHAR(50) UNIQUE NOT NULL,
        name               VARCHAR(200) NOT NULL,
        degree_level       VARCHAR(50) DEFAULT 'UG',
        duration_years     NUMERIC(4,1) DEFAULT 4.0,
        professional_phase VARCHAR(100) DEFAULT 'Semester 1 (1st Year)',
        academic_system    VARCHAR(50) DEFAULT 'semester',
        course_cd          VARCHAR(50),
        course_type        VARCHAR(50),
        is_active          BOOLEAN     DEFAULT true,
        created_at         TIMESTAMPTZ DEFAULT NOW()
      )`,
    );

    if (!CollegeMasterService.verifiedCourseNumericType.has(schema)) {
      const colInfo = await this.ds
        .query(
          `SELECT data_type FROM information_schema.columns WHERE table_schema = $1 AND table_name = 'courses' AND column_name = 'duration_years' LIMIT 1`,
          [schema],
        )
        .catch(() => []);
      if (colInfo.length > 0 && colInfo[0].data_type !== 'numeric') {
        await this.ds
          .query(
            `ALTER TABLE "${schema}".courses ALTER COLUMN duration_years TYPE NUMERIC(4,1) USING NULLIF(regexp_replace(duration_years::text, '[^0-9.]', '', 'g'), '')::numeric(4,1);`,
          )
          .catch(() => {});
      }
      CollegeMasterService.verifiedCourseNumericType.add(schema);
    }
  }

  private async ensureSectionColumns(slug: string): Promise<void> {
    const schema = `tenant_${slug}`;
    await this.tenantSchemaService.ensureTableAndColumns(schema, 'sections', [
      { name: 'college_id', ddl: 'college_id UUID' },
      { name: 'course_id', ddl: 'course_id UUID' },
      { name: 'department_id', ddl: 'department_id UUID' },
      { name: 'phase_id', ddl: 'phase_id UUID' },
      { name: 'semester', ddl: 'semester VARCHAR(50)' },
    ]);
  }

  async onApplicationBootstrap() {
    // Only perform initial external sync if public.tenants query succeeds AND is genuinely empty
    setTimeout(async () => {
      try {
        const count = await this.ds.query(`SELECT COUNT(*)::int AS count FROM public.tenants WHERE code IS NOT NULL AND code != ''`);
        if (Number(count[0]?.count || 0) === 0) {
          await this.syncExternalColleges();
          await this.syncExternalCourses();
          await this.syncExternalSessions();
        }
      } catch (err: any) {
        this.logger.error('Error during initial sync:', err?.message || err);
      }
    }, 5000);
  }

  async resolveTenantContext(user?: any, identifier?: string | null): Promise<ResolvedTenantContext | null> {
    const raw = (identifier || user?.tenantId || user?.tenantSlug || '').trim();
    if (!raw || raw === 'all') return null;

    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw);
    const resolvedSlug = this.tenantSchemaService.resolveTenantSlug(raw);

    let rows: any[] = [];
    if (isUuid) {
      rows = await this.ds.query(
        `SELECT id, name, slug, code, domain, is_active FROM public.tenants WHERE id::text = $1 LIMIT 1`,
        [raw],
      ).catch(() => []);
    } else {
      rows = await this.ds.query(
        `SELECT id, name, slug, code, domain, is_active FROM public.tenants
         WHERE LOWER(slug) = LOWER($1) OR LOWER(slug) = LOWER($2) OR LOWER(code) = LOWER($1)
         LIMIT 1`,
        [raw, resolvedSlug],
      ).catch(() => []);
    }

    if (rows.length === 0) {
      const firmRes = await this.ds.query(
        `SELECT id, title AS name, slug, code, domain, (status = 'ACTIVE') AS is_active FROM public.firms
         WHERE id::text = $1 OR LOWER(slug) = LOWER($1) OR LOWER(slug) = LOWER($2) OR LOWER(code) = LOWER($1)
         LIMIT 1`,
        [raw, resolvedSlug],
      ).catch(() => []);
      rows = firmRes;
    }

    if (rows.length === 0) {
      if (user?.tenantId || user?.tenantSlug) {
        rows = await this.ds.query(
          `SELECT id, name, slug, code, domain, is_active FROM public.tenants
           WHERE id::text = $1 OR LOWER(slug) = LOWER($2)
           LIMIT 1`,
          [user.tenantId || null, user.tenantSlug || null],
        ).catch(() => []);
      }
    }

    if (rows.length === 0) {
      const cleanSlug = raw.toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/(^-|-$)/g, '');
      const cleanName = user?.collegeName || user?.tenantName || cleanSlug.split('-').map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      rows = await this.ds.query(
        `INSERT INTO public.tenants (name, slug, code, domain, plan, is_active, schema_provisioned)
         VALUES ($1, $2, $2, $3, 'enterprise', true, true)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
         RETURNING id, name, slug, code, domain, is_active`,
        [cleanName, cleanSlug, `${cleanSlug}.mederp.app`],
      ).catch(() => []);
    }

    if (rows.length === 0) return null;

    const row = rows[0];
    const nameLower = (row.name || '').toLowerCase();
    const slugLower = (row.slug || '').toLowerCase();
    const isSrms = nameLower.includes('srms') || slugLower.includes('srms') || nameLower.includes('shri ram murti');

    return {
      tenantId: row.id,
      tenantName: row.name,
      tenantSlug: row.slug,
      tenantCode: row.code || '',
      isSrms,
      isActive: row.is_active ?? true,
    };
  }

  async seedSrmsCollegesForTenant(schema: string, tenantId?: string): Promise<void> {
    const flightKey = `srms:${schema}`;
    if (CollegeMasterService.inFlightCollegeSeed.has(flightKey)) {
      return await CollegeMasterService.inFlightCollegeSeed.get(flightKey);
    }
    const promise = (async () => {
      try {
        for (const c of FALLBACK_SRMS_COLLEGES) {
          const cd = String(c.colg_cd).trim();
          const name = String(c.colg_name).trim();
          const slug = generateCollegeSlug(cd, name);
          const domain = slug === 'srms-ims' ? 'srms.mederp.app' : `${slug}.mederp.app`;

          await this.ds.query(
            `INSERT INTO "${schema}".colleges (tenant_id, code, colg_cd, name, slug, domain, plan, primary_color, is_active)
             SELECT $1, $2, $2, $3, $4, $5, 'enterprise', '#5B4BFF', true
             WHERE NOT EXISTS (
               SELECT 1 FROM "${schema}".colleges WHERE code = $2 OR colg_cd = $2 OR slug = $4
             )`,
            [tenantId || null, cd, name, slug, domain],
          );
        }
      } finally {
        CollegeMasterService.inFlightCollegeSeed.delete(flightKey);
      }
    })();
    CollegeMasterService.inFlightCollegeSeed.set(flightKey, promise);
    return await promise;
  }

  async seedNonSrmsCollegeForTenant(schema: string, ctx: ResolvedTenantContext): Promise<void> {
    const flightKey = `non-srms:${schema}`;
    if (CollegeMasterService.inFlightCollegeSeed.has(flightKey)) {
      return await CollegeMasterService.inFlightCollegeSeed.get(flightKey);
    }
    const promise = (async () => {
      try {
        const cd = ctx.tenantCode || ctx.tenantSlug;
        const name = ctx.tenantName || 'Main Campus';
        const slug = ctx.tenantSlug;
        const domain = `${slug}.mederp.app`;

        await this.ds.query(
          `INSERT INTO "${schema}".colleges (tenant_id, code, colg_cd, name, slug, domain, plan, primary_color, is_active)
           SELECT $1, $2, $2, $3, $4, $5, 'enterprise', '#5B4BFF', true
           WHERE NOT EXISTS (
             SELECT 1 FROM "${schema}".colleges WHERE code = $2 OR colg_cd = $2 OR slug = $4
           )`,
          [ctx.tenantId || null, cd, name, slug, domain],
        );
      } finally {
        CollegeMasterService.inFlightCollegeSeed.delete(flightKey);
      }
    })();
    CollegeMasterService.inFlightCollegeSeed.set(flightKey, promise);
    return await promise;
  }

  private async resolveTenantSlug(collegeIdOrSlug?: string): Promise<string> {
    if (!collegeIdOrSlug || collegeIdOrSlug === 'all') return 'srms-ims';
    const clean = String(collegeIdOrSlug).trim();
    if (clean === 'srms') return 'srms-ims';
    try {
      const rows = await this.ds.query(
        `SELECT slug FROM public.tenants
         WHERE LOWER(slug) = LOWER($1) OR LOWER(code) = LOWER($1) OR id::text = $1
         LIMIT 1`,
        [clean],
      );
      if (rows.length > 0 && rows[0].slug) {
        return rows[0].slug;
      }
    } catch (e) {
      // Fallback
    }
    return clean.toLowerCase();
  }

  private async getCollegeIdBySlug(slug: string): Promise<string | null> {
    const rows = await this.ds.query(`SELECT id FROM public.tenants WHERE slug = $1`, [slug]);
    return rows.length > 0 ? rows[0].id : null;
  }

  // ─── 1. COLLEGES (PUBLIC.TENANTS) ─────────────────────────────────────────
  async syncExternalColleges(targetTenantIdentifier?: string | null): Promise<any[]> {
    const ctx = await this.resolveTenantContext(undefined, targetTenantIdentifier);
    if (!ctx || !ctx.isSrms) {
      this.logger.warn(`syncExternalColleges skipped: tenant ${targetTenantIdentifier} is not an SRMS tenant.`);
      return ctx ? this.listColleges(undefined, ctx.tenantSlug, true) : [];
    }

    const schema = `tenant_${ctx.tenantSlug}`;
    await this.ensureCollegesTable(schema);

    // Fetch external SRMS colleges
    let externalList: Array<{ colg_cd: string; colg_name: string }> = [];
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 6000);
      const res = await srmsFetch('https://myportal.srms.ac.in/SRMSERP/Home/GetCollege', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        externalList = await res.json();
      }
    } catch (err: any) {
      this.logger.warn(`External GetCollege fetch failed: ${err.message}. Using fallback SRMS colleges list.`);
    }

    if (!Array.isArray(externalList) || externalList.length === 0) {
      externalList = FALLBACK_SRMS_COLLEGES;
    }

    for (const item of externalList) {
      const cd = String(item.colg_cd).trim();
      const name = String(item.colg_name).trim();
      const slug = generateCollegeSlug(cd, name);
      const domain = slug === 'srms-ims' ? 'srms.mederp.app' : `${slug}.mederp.app`;

      const existingInTenant = await this.ds.query(
        `SELECT id FROM "${schema}".colleges WHERE code = $1 OR colg_cd = $1 OR slug = $2 LIMIT 1`,
        [cd, slug],
      ).catch(() => []);

      if (existingInTenant.length > 0) {
        await this.ds.query(
          `UPDATE "${schema}".colleges
           SET name = $1,
               code = $2,
               colg_cd = $2,
               slug = $3,
               domain = COALESCE(domain, $4),
               updated_at = NOW()
           WHERE id = $5`,
          [name, cd, slug, domain, existingInTenant[0].id],
        ).catch(() => {});
      } else {
        await this.ds.query(
          `INSERT INTO "${schema}".colleges (tenant_id, name, code, colg_cd, slug, domain, plan, primary_color, is_active)
           VALUES ($1, $2, $3, $3, $4, $5, 'enterprise', '#5B4BFF', true)`,
          [ctx.tenantId || null, name, cd, slug, domain],
        ).catch(() => {});
      }
    }

    this.logger.log(`Successfully synced ${externalList.length} SRMS colleges into ${schema}.colleges.`);
    return this.listColleges(undefined, ctx.tenantSlug, true);
  }

  async fetchLiveColleges(): Promise<any[]> {
    const res = await srmsFetch('https://myportal.srms.ac.in/SRMSERP/Home/GetCollege', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (!res.ok) {
      throw new Error(`SRMS Portal API error (${res.status})`);
    }
    return await res.json();
  }

  async fetchLiveCourses(colgcd: string): Promise<any[]> {
    const res = await srmsFetch('https://myportal.srms.ac.in/SRMSERP/erpadmin/GetCourse', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ colgcd: String(colgcd).trim() }),
    });
    if (!res.ok) {
      throw new Error(`SRMS Portal API error (${res.status})`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async fetchLiveBranches(colgcd: string, coursecd: string): Promise<any[]> {
    const res = await srmsFetch('https://myportal.srms.ac.in/SRMSERP/erpadmin/GetBranch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ colgcd: String(colgcd).trim(), coursecd: String(coursecd).trim() }),
    });
    if (!res.ok) {
      throw new Error(`SRMS Portal API error (${res.status})`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async fetchLiveBatches(colgcd: string, coursecd: string): Promise<any[]> {
    const res = await srmsFetch('https://myportal.srms.ac.in/SRMSERP/OnlineAttend/GetBatch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ colgcd: String(colgcd).trim(), coursecd: String(coursecd).trim() }),
    });
    if (!res.ok) {
      throw new Error(`SRMS Portal API error (${res.status})`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  async fetchLiveSubjects(colgcd: string, coursecd: string, branchcd: string, batchcd: string, semcd: string): Promise<any[]> {
    const payload = {
      colgcd: String(colgcd || '1').trim(),
      coursecd: String(coursecd || '13').trim(),
      branchcd: String(branchcd || '1').trim(),
      batchcd: String(batchcd || '2').trim(),
      semcd: String(semcd || '3').trim(),
    };
    const res = await srmsFetch('https://myportal.srms.ac.in/SRMSERP/AdminAttendance/GetAllSubjectDetail', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`SRMS Portal API error (${res.status})`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  /**
   * Fetch live employees / staff from SRMS HR API:
   * URL: https://myportal.srms.ac.in/HR/HR/GETEMPPROFILEDTL
   * Payload: { locid: "7" } (e.g. locid 7 = SRMS CET, BAREILLY)
   */
  async fetchLiveEmployees(locid: string): Promise<any[]> {
    const payload = { locid: String(locid || '7').trim() };
    const res = await srmsFetch('https://myportal.srms.ac.in/HR/HR/GETEMPPROFILEDTL', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(`SRMS HR Portal API error (${res.status})`);
    }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  }

  /**
   * Helper: Convert raw ALL-CAPS or irregular text to clean Title Case with double-space trimming
   */
  private toTitleCase(str?: string | null): string {
    if (!str) return '';
    const clean = str.replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    const minorWords = new Set(['and', 'or', 'of', 'in', 'at', 'the', 'for', 'to', '&']);
    return clean
      .toLowerCase()
      .split(' ')
      .map((word, index) => {
        if (!word) return '';
        if (/^(dr|prof|mr|ms|mrs|phd|er|adv)\.?$/i.test(word)) {
          const base = word.replace(/\./g, '');
          return base.charAt(0).toUpperCase() + base.slice(1).toLowerCase() + '.';
        }
        if (index > 0 && minorWords.has(word)) {
          return word;
        }
        return word.charAt(0).toUpperCase() + word.slice(1);
      })
      .join(' ');
  }

  /**
   * Helper: Normalize legacy free-text designation into standard title
   */
  private normalizeDesignation(raw?: string | null): string {
    if (!raw) return 'Assistant Professor';
    const clean = raw.replace(/\s+/g, ' ').trim().toUpperCase();
    if (clean.includes('ASST') || clean.includes('ASSISTANT')) {
      return 'Assistant Professor';
    }
    if (clean.includes('ASSO') || clean.includes('ASSOCIATE')) {
      return 'Associate Professor';
    }
    if (clean.includes('HOD') || clean.includes('HEAD OF')) {
      return 'Head of Department (HOD)';
    }
    if (clean.includes('DEAN') || clean.includes('DIRECTOR') || clean.includes('PRINCIPAL')) {
      return 'Dean / Director / Principal';
    }
    if (clean === 'PROFESSOR' || clean.includes('PROF')) {
      return 'Professor';
    }
    if (clean.includes('LECTURER')) {
      return 'Lecturer';
    }
    if (clean.includes('SR. RESIDENT') || clean.includes('SENIOR RESIDENT')) {
      return 'Senior Resident';
    }
    if (clean.includes('JR. RESIDENT') || clean.includes('JUNIOR RESIDENT')) {
      return 'Junior Resident';
    }
    if (clean.includes('TUTOR') || clean.includes('DEMONSTRATOR')) {
      return 'Tutor / Demonstrator';
    }
    if (clean.includes('LAB') || clean.includes('TECH')) {
      return 'Lab Instructor / Technician';
    }
    if (clean.includes('CLERK') || clean.includes('OFFICE ASST') || clean.includes('OFFICE ASSISTANT')) {
      return 'Junior Clerk / Office Assistant';
    }
    if (clean.includes('ACCOUNTANT')) {
      return 'Accountant';
    }
    if (clean.includes('SYSTEM') || clean.includes('ADMIN') || clean.includes('IT IN-CHARGE')) {
      return 'System Administrator / IT In-charge';
    }
    return this.toTitleCase(raw);
  }

  /**
   * Helper: Normalize department name
   */
  private normalizeDepartmentName(raw?: string | null): string {
    if (!raw) return 'General';
    const clean = raw.replace(/\s+/g, ' ').trim().toUpperCase();
    if (clean.includes('COMP') || clean.includes('CSE') || clean.includes('CS & ENGG') || clean.includes('COMPUTER SCI')) {
      return 'Computer Science & Engineering';
    }
    if (clean.includes('INFO') || clean.includes('IT')) {
      return 'Information Technology';
    }
    if (clean.includes('MECH') || clean.includes('ME')) {
      return 'Mechanical Engineering';
    }
    if (clean.includes('ELECTR') && (clean.includes('COMM') || clean.includes('EC'))) {
      return 'Electronics & Communication Engineering';
    }
    if (clean.includes('ELECTR') && (clean.includes('EE') || clean.includes('EEE'))) {
      return 'Electrical & Electronics Engineering';
    }
    if (clean.includes('PHARM')) {
      return 'Faculty of Pharmacy';
    }
    if (clean.includes('BBA') || (clean.includes('MANAGEMENT') && clean.includes('UG'))) {
      return 'BBA Department';
    }
    if (clean.includes('MBA') || clean.includes('BUSINESS') || (clean.includes('MANAGEMENT') && clean.includes('PG'))) {
      return 'Master of Business Administration (MBA)';
    }
    if (clean.includes('MCA')) {
      return 'Master of Computer Applications (MCA)';
    }
    if (clean.includes('BASIC') || clean.includes('SCIENCE')) {
      return 'Basic Science & Humanities';
    }
    if (clean.includes('CIVIL')) {
      return 'Civil Engineering';
    }
    if (clean.includes('ANAT')) {
      return 'Anatomy';
    }
    if (clean.includes('PHYSIO')) {
      return 'Physiology';
    }
    if (clean.includes('BIOCHEM')) {
      return 'Biochemistry';
    }
    if (clean.includes('PATH')) {
      return 'Pathology';
    }
    if (clean.includes('MICRO')) {
      return 'Microbiology';
    }
    if (clean.includes('PHARMACOL')) {
      return 'Pharmacology';
    }
    if (clean.includes('MEDICINE') || clean.includes('GENERAL MED')) {
      return 'General Medicine';
    }
    if (clean.includes('SURGERY') || clean.includes('GENERAL SURG')) {
      return 'General Surgery';
    }
    if (clean.includes('PEDIA') || clean.includes('PAED')) {
      return 'Pediatrics';
    }
    return this.toTitleCase(raw);
  }

  /**
   * Helper: Calculate experience string from Date of Joining
   */
  private calculateExperience(dojStr?: string | null): string {
    if (!dojStr) return '2 Years';
    const dojDate = new Date(dojStr);
    if (isNaN(dojDate.getTime())) return '2 Years';
    const diffMs = Date.now() - dojDate.getTime();
    if (diffMs < 0) return 'Less than 1 Year';
    const diffYears = Math.floor(diffMs / (365.25 * 24 * 60 * 60 * 1000));
    const diffMonths = Math.floor((diffMs % (365.25 * 24 * 60 * 60 * 1000)) / (30.44 * 24 * 60 * 60 * 1000));
    if (diffYears <= 0) {
      return diffMonths > 0 ? `${diffMonths} Months` : 'Less than 1 Year';
    }
    return `${diffYears} Year${diffYears > 1 ? 's' : ''}${diffMonths > 0 ? ` ${diffMonths} Mo` : ''}`;
  }

  /**
   * Helper: Resolve full photo URL from imgpath or EmpID
   */
  private resolvePhotoUrl(empId: string, rawImgPath?: string | null): string {
    if (rawImgPath && typeof rawImgPath === 'string') {
      const trimmed = rawImgPath.trim();
      if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
        return trimmed;
      }
      if (trimmed.length > 0 && trimmed !== 'null' && trimmed !== 'undefined') {
        return `https://myportal.srms.ac.in/HR/HR/${trimmed.replace(/^[\\\/]+/, '').replace(/\\/g, '/')}`;
      }
    }
    return `https://myportal.srms.ac.in/HR/HR/${empId}/${empId}.jpg`;
  }

  /**
   * Helper: Infer gender from coded fields or employee names
   */
  private inferGender(sexCd?: string | number, name?: string): string {
    if (sexCd === '2' || sexCd === 2 || String(sexCd).toUpperCase() === 'F' || String(sexCd).toUpperCase() === 'FEMALE') return 'Female';
    if (sexCd === '1' || sexCd === 1 || String(sexCd).toUpperCase() === 'M' || String(sexCd).toUpperCase() === 'MALE') return 'Male';
    if (name) {
      const n = name.toUpperCase();
      if (
        n.startsWith('MS.') || n.startsWith('MRS.') || n.includes('KUMARI') ||
        n.includes('DEVI') || n.includes('MEENAKSHI') || n.includes('PRIYA') ||
        n.includes('PREETI') || n.includes('POOJA') || n.includes('NEHA') ||
        n.includes('ANITA') || n.includes('SUNITA') || n.includes('SWATI') ||
        n.includes('SHWETA') || n.includes('RASHMI') || n.includes('DIVYA')
      ) {
        return 'Female';
      }
    }
    return 'Male';
  }

  /**
   * Synchronize employees from SRMS HR API into tenant PostgreSQL database
   * Sets default password '12345678' for all synced staff accounts.
   */
  async syncExternalEmployees(locidOrTenantSlug?: string, targetTenantSlug?: string): Promise<any[]> {
    this.logger.log(`Starting syncExternalEmployees for '${locidOrTenantSlug || 'all'}' (target tenant: '${targetTenantSlug || 'auto'}') with default password '12345678'...`);

    // Precompute bcrypt hash for default password '12345678'
    const defaultPasswordHash = await bcrypt.hash('12345678', 10);

    const normalizedInput = String(locidOrTenantSlug || '7').toLowerCase().trim();
    const effectiveTenantSlug = targetTenantSlug
      ? this.tenantSchemaService.resolveTenantSlug(targetTenantSlug)
      : (normalizedInput === '7' || normalizedInput.includes('cet') || normalizedInput === 'mba' || normalizedInput === 'mca' || normalizedInput === 'bba' || normalizedInput === 'pharmacy' || normalizedInput === 'bpharm' || normalizedInput === 'mpharm' ? 'srms-cet-bareilly' : null);

    // Resolve location mapping
    let targets: Array<{ locid: string; name: string; slug: string; code: string; deptFilter?: (dept: string) => boolean }> = [];

    if (normalizedInput === 'cet-all' || normalizedInput === 'srms-cet-complete') {
      // Complete campus sync for CET Bareilly:
      // Loc 7 (Engineering, MBA, MCA) + Loc 12 (B.Pharma & M.Pharma) + Loc 4 (BBA/MBA)
      targets = [
        { locid: '7', name: 'SRMS CET, BAREILLY (Engineering, MBA & MCA)', slug: effectiveTenantSlug || 'srms-cet-bareilly', code: '1' },
        { locid: '12', name: 'SRMS COLLEGE OF PHARMACY (B.Pharma & M.Pharma)', slug: effectiveTenantSlug || 'srms-cet-bareilly', code: '1' },
        { locid: '4', name: 'SRMS IBS (BBA & Management UG)', slug: effectiveTenantSlug || 'srms-cet-bareilly', code: '1', deptFilter: (d) => d.includes('MANAGEMENT') || d.includes('BBA') || d.includes('UG') },
      ];
    } else if (normalizedInput === 'mba') {
      targets = [
        { locid: '7', name: 'SRMS CET (MBA Faculty)', slug: effectiveTenantSlug || 'srms-cet-bareilly', code: '1', deptFilter: (d) => d.includes('MBA') || d.includes('BUSINESS') },
        { locid: '4', name: 'SRMS IBS (MBA Faculty)', slug: effectiveTenantSlug || 'srms-cet-bareilly', code: '1', deptFilter: (d) => d.includes('MBA') || d.includes('PG') },
      ];
    } else if (normalizedInput === 'mca') {
      targets = [
        { locid: '7', name: 'SRMS CET (MCA Faculty)', slug: effectiveTenantSlug || 'srms-cet-bareilly', code: '1', deptFilter: (d) => d.includes('MCA') },
        { locid: '8', name: 'SRMS CETR (MCA Faculty)', slug: effectiveTenantSlug || 'srms-cet-bareilly', code: '1', deptFilter: (d) => d.includes('MCA') },
      ];
    } else if (normalizedInput === 'pharmacy' || normalizedInput === 'bpharm' || normalizedInput === 'mpharm' || normalizedInput === 'bpharma' || normalizedInput === 'mpharma' || normalizedInput === '12') {
      targets = [
        { locid: '12', name: 'SRMS College of Pharmacy (B.Pharma & M.Pharma)', slug: effectiveTenantSlug || 'srms-cet-bareilly', code: '1' },
      ];
    } else if (normalizedInput === 'bba') {
      targets = [
        { locid: '4', name: 'SRMS IBS (BBA Faculty)', slug: effectiveTenantSlug || 'srms-cet-bareilly', code: '1', deptFilter: (d) => d.includes('BBA') || d.includes('UG') || d.includes('MANAGEMENT') },
        { locid: '7', name: 'SRMS CET (BBA Faculty)', slug: effectiveTenantSlug || 'srms-cet-bareilly', code: '1', deptFilter: (d) => d.includes('BBA') },
      ];
    } else if (normalizedInput && normalizedInput !== 'all') {
      const locIds = locidOrTenantSlug!.split(',').map((s) => s.trim());
      for (const singleLoc of locIds) {
        const locMatch = SRMS_FIRM_LOCATIONS.find(
          (l) => l.locid === singleLoc || l.slug === singleLoc || l.code === singleLoc,
        );
        const resolvedSlug = effectiveTenantSlug || (locMatch ? locMatch.slug : (singleLoc === '7' ? 'srms-cet-bareilly' : (singleLoc === '12' && effectiveTenantSlug ? effectiveTenantSlug : singleLoc)));
        if (locMatch) {
          targets.push({ ...locMatch, slug: resolvedSlug });
        } else if (singleLoc === '7') {
          targets.push({ locid: '7', name: 'SRMS CET, BAREILLY', slug: resolvedSlug, code: '1' });
        } else if (singleLoc === '12') {
          targets.push({ locid: '12', name: 'SRMS COLLEGE OF PHARMACY', slug: resolvedSlug, code: '1' });
        } else if (singleLoc === '8') {
          targets.push({ locid: '8', name: 'SRMS CETR, BAREILLY', slug: resolvedSlug, code: '2' });
        } else {
          targets.push({ locid: singleLoc, name: `Location ${singleLoc}`, slug: resolvedSlug, code: singleLoc });
        }
      }
    } else {
      targets = SRMS_FIRM_LOCATIONS.filter((l) => l.locid !== '9999');
    }

    const allSyncedEmployees: any[] = [];

    for (const target of targets) {
      const slug = target.slug;
      const schema = `tenant_${slug}`;

      await this.tenantSchemaService.provisionSchema(slug).catch(() => {});
      await this.ds.query(`CREATE SCHEMA IF NOT EXISTS "${schema}";`).catch(() => {});

      // Ensure faculty table and all necessary columns exist in tenant schema
      await this.ds.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".faculty (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID,
          emp_id VARCHAR(50) UNIQUE,
          name VARCHAR(200) NOT NULL,
          email VARCHAR(200),
          phone VARCHAR(50),
          department_id VARCHAR(100),
          designation VARCHAR(100),
          qualification VARCHAR(200),
          specialization VARCHAR(200),
          experience VARCHAR(50),
          gender VARCHAR(20),
          date_of_joining DATE,
          joining_date DATE,
          date_of_birth DATE,
          date_of_leaving DATE,
          employment_status VARCHAR(50) DEFAULT 'ACTIVE',
          photo_url TEXT,
          staff_type VARCHAR(50) DEFAULT 'Faculty',
          is_active BOOLEAN DEFAULT true,
          blood_group VARCHAR(20),
          caste VARCHAR(50),
          pan_no VARCHAR(50),
          aadhaar_no VARCHAR(50),
          uan VARCHAR(50),
          bank_ac_no VARCHAR(50),
          current_basic NUMERIC(14,2),
          device_cd VARCHAR(50),
          salgrade VARCHAR(50),
          father_name VARCHAR(200),
          spouse_name VARCHAR(200),
          address TEXT,
          perm_addr TEXT,
          city VARCHAR(100),
          state VARCHAR(100),
          perm_city VARCHAR(100),
          perm_state VARCHAR(100),
          homephone VARCHAR(50),
          permanent_tel_no VARCHAR(50),
          highest_education VARCHAR(200),
          category VARCHAR(100),
          payroll_category VARCHAR(100),
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
      `).catch(() => {});

      // Apply migrations for any existing columns
      const schemaAlterQueries = [
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS email VARCHAR(200);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS name VARCHAR(200);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS phone VARCHAR(50);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS designation VARCHAR(100);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS qualification VARCHAR(200);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS specialization VARCHAR(200);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS experience VARCHAR(50);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS gender VARCHAR(20);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS photo_url TEXT;`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS date_of_joining DATE;`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS joining_date DATE;`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS date_of_birth DATE;`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS date_of_leaving DATE;`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS blood_group VARCHAR(20);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS caste VARCHAR(50);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS pan_no VARCHAR(50);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS aadhaar_no VARCHAR(50);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS uan VARCHAR(50);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS bank_ac_no VARCHAR(50);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS current_basic NUMERIC(14,2);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS device_cd VARCHAR(50);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS salgrade VARCHAR(50);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS father_name VARCHAR(200);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS spouse_name VARCHAR(200);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS address TEXT;`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS perm_addr TEXT;`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS city VARCHAR(100);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS state VARCHAR(100);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS perm_city VARCHAR(100);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS perm_state VARCHAR(100);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS homephone VARCHAR(50);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS permanent_tel_no VARCHAR(50);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS highest_education VARCHAR(200);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS category VARCHAR(100);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS payroll_category VARCHAR(100);`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS employment_status VARCHAR(50) DEFAULT 'ACTIVE';`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS staff_type VARCHAR(50) DEFAULT 'Faculty';`,
        `ALTER TABLE "${schema}".faculty ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;`,
      ];
      for (const q of schemaAlterQueries) {
        await this.ds.query(q).catch(() => {});
      }

      let liveEmployees: any[] = [];
      try {
        liveEmployees = await this.fetchLiveEmployees(target.locid);
      } catch (err: any) {
        this.logger.warn(`Could not fetch live employees for locid ${target.locid} (${target.name}): ${err.message}`);
      }

      for (const emp of liveEmployees) {
        if (target.deptFilter) {
          const rawDept = String(emp.Department || '').toUpperCase();
          if (!target.deptFilter(rawDept)) continue;
        }

        const empId = String(emp.EmpID || emp.emp_id || '').trim();
        const rawEmpName = String(emp.EmpName || emp.name || '').trim();
        if (!empId || !rawEmpName) continue;

        // 1. Transform Name: Double space removal + Title Casing
        const empName = this.toTitleCase(rawEmpName);

        // 2. Email fallback
        const email = emp.email && String(emp.email).trim()
          ? String(emp.email).trim().toLowerCase()
          : `${empId.toLowerCase()}@srms.ac.in`;

        // 3. Contact & Phone
        const phone = emp.homephone || emp.PermanentTelNo || null;

        // 4. Department & Designation Normalization
        const departmentRaw = emp.Department ? String(emp.Department).trim() : 'General';
        const department = this.normalizeDepartmentName(departmentRaw);
        const designation = this.normalizeDesignation(emp.Designation);

        // 5. Qualifications & Education
        const qualification = emp.HIGHEST_EDUCATION ? String(emp.HIGHEST_EDUCATION).trim().toUpperCase() : null;

        // 6. Demographics
        const bloodGroup = emp.bloodgroup ? String(emp.bloodgroup).trim().toUpperCase() : null;
        const caste = emp.CASTE ? String(emp.CASTE).trim().toUpperCase() : null;
        const panNo = emp.PANNo ? String(emp.PANNo).trim() : null;
        const aadhaarNo = emp.aadharno ? String(emp.aadharno).trim() : null;
        const uan = emp.UAN ? String(emp.UAN).trim() : null;
        const bankAcNo = emp.BankAcNo ? String(emp.BankAcNo).trim() : null;
        const basicPay = emp.EmpCurrBasic ? String(emp.EmpCurrBasic).trim() : null;
        const deviceCd = emp.DEVICECD ? String(emp.DEVICECD).trim() : null;
        const salgrade = emp.salgrade ? String(emp.salgrade).trim() : null;
        const fatherName = emp.FatherNm ? this.toTitleCase(emp.FatherNm) : null;
        const spouseName = emp.SpouseNm ? this.toTitleCase(emp.SpouseNm) : null;
        const address = emp.Addr1 ? emp.Addr1.replace(/\s+/g, ' ').trim() : (emp.perm_addr ? emp.perm_addr.replace(/\s+/g, ' ').trim() : null);
        const permAddr = emp.perm_addr ? emp.perm_addr.replace(/\s+/g, ' ').trim() : null;
        const city = emp.city ? this.toTitleCase(emp.city) : 'Bareilly';
        const state = emp.state ? this.toTitleCase(emp.state) : 'Uttar Pradesh';
        const permCity = emp.perm_city ? this.toTitleCase(emp.perm_city) : null;
        const permState = emp.perm_state ? this.toTitleCase(emp.perm_state) : null;
        const homephone = emp.homephone || null;
        const permanentTelNo = emp.PermanentTelNo || null;
        const category = emp.category || null;
        const payrollCategory = emp.payroll_category || null;

        // 7. Staff Type & Status
        const payrollCat = String(emp.payroll_category || emp.payrollCategory || '').toUpperCase();
        const rawCategory = String(emp.category || emp.maj_cat || '').toUpperCase();
        const desigUpper = String(designation || emp.Designation || '').toUpperCase();

        const isTeaching =
          payrollCat.includes('TEACH') ||
          rawCategory.includes('TEACH') ||
          desigUpper.includes('FACULTY') ||
          desigUpper.includes('PROFESSOR') ||
          desigUpper.includes('ASST. PROF') ||
          desigUpper.includes('ASSOCIATE PROF') ||
          desigUpper.includes('LECTURER') ||
          desigUpper.includes('TEACHER') ||
          desigUpper.includes('INSTRUCTOR') ||
          desigUpper.includes('TUTOR') ||
          desigUpper.includes('DIRECTOR') ||
          desigUpper.includes('DEAN') ||
          desigUpper.includes('HOD') ||
          desigUpper.includes('HEAD OF DEPARTMENT');

        const isAdminStaff =
          payrollCat.includes('ADMIN') ||
          rawCategory.includes('ADMIN') ||
          desigUpper.includes('ADMINISTRATOR') ||
          desigUpper.includes('PRINCIPAL') ||
          desigUpper.includes('REGISTRAR') ||
          desigUpper.includes('COLLEGE ADMIN');

        let staffType = 'Faculty';
        let userRole = 'FACULTY';
        if (isTeaching) {
          staffType = 'Faculty';
          userRole = (desigUpper.includes('HOD') || desigUpper.includes('HEAD OF DEPARTMENT')) ? 'HOD' : 'FACULTY';
        } else if (isAdminStaff) {
          staffType = 'Admin';
          userRole = 'COLLEGE_ADMIN';
        } else {
          staffType = 'Staff';
          userRole = 'CLERK';
        }

        const status = (emp.EmpStsCd || 'ACTIVE').toUpperCase();
        const isActive = status === 'ACTIVE';

        // 8. Profile Photo Resolution
        const photoUrl = this.resolvePhotoUrl(empId, emp.imgpath);

        // 9. Dates & Experience
        const dob = parseDotNetDate(emp.dob);
        const doj = parseDotNetDate(emp.DOJ);
        const dol = parseDotNetDate(emp.dol);
        const isoJoiningDate = doj ? new Date(doj).toISOString() : null;
        const experience = this.calculateExperience(doj);
        const gender = this.inferGender(emp.SexCd, rawEmpName);

        // 10. Resolve / Create Department
        let deptId: string | null = null;
        const deptRows = await this.ds.query(
          `SELECT id FROM "${schema}".departments 
           WHERE name ILIKE $1 OR code ILIKE $1 OR name ILIKE $2 OR code ILIKE $2
           LIMIT 1`,
          [department, `%${departmentRaw}%`],
        ).catch(() => []);
        if (deptRows.length > 0) {
          deptId = deptRows[0].id;
        } else {
          const deptCode = department.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10).toUpperCase() || 'GEN';
          const newDept = await this.ds.query(
            `INSERT INTO "${schema}".departments (code, name, type, colg_cd, is_active)
             VALUES ($1, $2, 'Academic', $3, true)
             RETURNING id`,
            [deptCode, department, target.code],
          ).catch(() => []);
          if (newDept && newDept.length > 0) deptId = newDept[0].id;
        }

        // 11. Resolve / Create User Account in tenant schema & Set password '12345678'
        let userId: string | null = null;
        const userRows = await this.ds.query(
          `SELECT id, role, assigned_roles FROM "${schema}".users WHERE email = $1 LIMIT 1`,
          [email],
        ).catch(() => []);
        if (userRows.length > 0) {
          userId = userRows[0].id;
          const existingRole = String(userRows[0].role || "").toUpperCase();
          const existingAssignedRoles = String(userRows[0].assigned_roles || "").toUpperCase();
          const isElevated =
            existingRole === "HOD" ||
            existingRole === "FACULTY" ||
            existingRole === "ADMIN" ||
            existingRole === "COLLEGE_ADMIN" ||
            existingAssignedRoles.includes("HOD") ||
            existingAssignedRoles.includes("FACULTY") ||
            existingAssignedRoles.includes("ADMIN");
          const effectiveRole = isElevated ? userRows[0].role : userRole;
          // Update password to 12345678 and refresh active status without demoting elevated roles
          await this.ds.query(
            `UPDATE "${schema}".users 
             SET password_hash = $1, is_active = $2, role = COALESCE($3, role), updated_at = NOW() 
             WHERE id = $4`,
            [defaultPasswordHash, isActive, effectiveRole, userId],
          ).catch(() => {});
        } else {
          const newUser = await this.ds.query(
            `INSERT INTO "${schema}".users (email, password_hash, role, is_active, must_change_password)
             VALUES ($1, $2, $3, $4, false)
             RETURNING id`,
            [email, defaultPasswordHash, userRole, isActive],
          ).catch(() => []);
          if (newUser && newUser.length > 0) userId = newUser[0].id;
        }

        // 12. Upsert into faculty table
        const validDeptId = this.isUUID(deptId) ? deptId : null;
        const validUserId = this.isUUID(userId) ? userId : null;

        const existingFaculty = await this.ds.query(
          `SELECT id FROM "${schema}".faculty WHERE emp_id = $1 LIMIT 1`,
          [empId],
        ).catch(() => []);

        let facultyId: string;
        if (existingFaculty.length > 0) {
          facultyId = existingFaculty[0].id;
          await this.ds.query(
            `UPDATE "${schema}".faculty
             SET name = $1,
                 email = COALESCE($2, email),
                 phone = COALESCE($3, phone),
                 department_id = COALESCE($4, department_id),
                 designation = CASE
                   WHEN "${schema}".faculty.designation ILIKE '%Head of Department%' OR "${schema}".faculty.designation ILIKE '%HOD%' THEN "${schema}".faculty.designation
                   WHEN "${schema}".faculty.staff_type = 'HOD' THEN 'Head of Department'
                   WHEN "${schema}".faculty.designation ILIKE '%Professor%' THEN "${schema}".faculty.designation
                   WHEN $5 ILIKE '%Clerk%' AND ("${schema}".faculty.staff_type = 'HOD' OR "${schema}".faculty.staff_type = 'Faculty') THEN COALESCE(NULLIF("${schema}".faculty.designation, 'Clerk'), 'Faculty Member')
                   ELSE COALESCE($5, "${schema}".faculty.designation, 'Faculty Member')
                 END,
                 qualification = COALESCE($6, qualification),
                 blood_group = COALESCE($7, blood_group),
                 caste = COALESCE($8, caste),
                 pan_no = COALESCE($9, pan_no),
                 aadhaar_no = COALESCE($10, aadhaar_no),
                 uan = COALESCE($11, uan),
                 bank_ac_no = COALESCE($12, bank_ac_no),
                 current_basic = COALESCE($13, current_basic),
                 device_cd = COALESCE($14, device_cd),
                 salgrade = COALESCE($15, salgrade),
                 father_name = COALESCE($16, father_name),
                 spouse_name = COALESCE($17, spouse_name),
                 address = COALESCE($18, address),
                 city = COALESCE($19, city),
                 state = COALESCE($20, state),
                 perm_addr = COALESCE($21, perm_addr),
                 perm_city = COALESCE($22, perm_city),
                 perm_state = COALESCE($23, perm_state),
                 homephone = COALESCE($24, homephone),
                 permanent_tel_no = COALESCE($25, permanent_tel_no),
                 highest_education = COALESCE($26, highest_education),
                 category = COALESCE($27, category),
                 payroll_category = COALESCE($28, payroll_category),
                 date_of_birth = COALESCE($29, date_of_birth),
                 date_of_joining = COALESCE($30, date_of_joining),
                 joining_date = COALESCE($31::timestamptz, joining_date),
                 date_of_leaving = COALESCE($32, date_of_leaving),
                 photo_url = $33,
                 staff_type = CASE
                   WHEN "${schema}".faculty.staff_type = 'HOD' THEN 'HOD'
                   WHEN "${schema}".faculty.designation ILIKE '%Head of Department%' THEN 'HOD'
                   WHEN "${schema}".faculty.staff_type = 'Faculty' AND $34 = 'Staff' THEN 'Faculty'
                   ELSE $34
                 END,
                 employment_status = $35,
                 experience = $36,
                 gender = $37,
                 is_active = $38,
                 user_id = COALESCE($39, user_id),
                 updated_at = NOW()
             WHERE id = $40`,
            [
              empName, email, phone, validDeptId, designation, qualification,
              bloodGroup, caste, panNo, aadhaarNo, uan, bankAcNo, basicPay, deviceCd,
              salgrade, fatherName, spouseName, address, city, state, permAddr,
              permCity, permState, homephone, permanentTelNo, qualification, category,
              payrollCategory, dob, doj, isoJoiningDate, dol, photoUrl, staffType, status,
              experience, gender, isActive, validUserId, facultyId,
            ],
          );
        } else {
          const inserted = await this.ds.query(
            `INSERT INTO "${schema}".faculty (
               emp_id, name, email, phone, department_id, designation, qualification,
               blood_group, caste, pan_no, aadhaar_no, uan, bank_ac_no, current_basic,
               device_cd, salgrade, father_name, spouse_name, address, city, state,
               perm_addr, perm_city, perm_state, homephone, permanent_tel_no,
               highest_education, category, payroll_category, date_of_birth,
               date_of_joining, joining_date, date_of_leaving, photo_url, staff_type,
               employment_status, experience, gender, is_active, user_id
             ) VALUES (
               $1, $2, $3, $4, $5, $6, $7,
               $8, $9, $10, $11, $12, $13, $14,
               $15, $16, $17, $18, $19, $20, $21,
               $22, $23, $24, $25, $26,
               $27, $28, $29, $30,
               $31, $32::timestamptz, $33, $34, $35,
               $36, $37, $38, $39, $40
             ) RETURNING id`,
            [
              empId, empName, email, phone, validDeptId, designation, qualification,
              bloodGroup, caste, panNo, aadhaarNo, uan, bankAcNo, basicPay,
              deviceCd, salgrade, fatherName, spouseName, address, city, state,
              permAddr, permCity, permState, homephone, permanentTelNo,
              qualification, category, payrollCategory, dob,
              doj, isoJoiningDate, dol, photoUrl, staffType,
              status, experience, gender, isActive, validUserId,
            ],
          );
          facultyId = inserted[0]?.id;
        }

        allSyncedEmployees.push({
          facultyId,
          empId,
          empName,
          email,
          designation,
          department,
          staffType,
          photoUrl,
          experience,
          gender,
          isActive,
          locid: target.locid,
          collegeName: target.name,
          tenantSlug: slug,
        });
      }
    }

    this.logger.log(`syncExternalEmployees complete. Synced ${allSyncedEmployees.length} employees/faculty across targets. Password set to '12345678'.`);
    return allSyncedEmployees;
  }

  async ensureCollegesTable(schema: string): Promise<void> {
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
        id            UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id     UUID,
        code          VARCHAR(50),
        colg_cd       VARCHAR(50),
        name          VARCHAR(255) NOT NULL,
        slug          VARCHAR(100),
        domain        VARCHAR(255),
        plan          VARCHAR(50)  DEFAULT 'enterprise',
        primary_color VARCHAR(50)  DEFAULT '#5B4BFF',
        logo_url      TEXT,
        is_active     BOOLEAN      DEFAULT true,
        created_at    TIMESTAMPTZ  DEFAULT NOW(),
        updated_at    TIMESTAMPTZ  DEFAULT NOW()
      )`,
    );
  }

  async listColleges(user?: any, tenantIdentifier?: string | null, includeInactive = false): Promise<any[]> {
    await this.tenantSchemaService.ensureTableAndColumns('public', 'tenants', [
      { name: 'code', ddl: 'code VARCHAR(50)' },
      { name: 'logo_url', ddl: 'logo_url TEXT' },
    ]);
    const isSuperAdmin = user && (user.role === UserRole.SUPER_ADMIN || user.role === 'SUPER_ADMIN' || user.role === 'owner');

    const effectiveTenant = (user && !isSuperAdmin && (user.tenantId || user.tenantSlug))
      ? (user.tenantId || user.tenantSlug)
      : (tenantIdentifier || user?.tenantId || user?.tenantSlug);

    if (effectiveTenant && effectiveTenant !== 'all') {
      const ctx = await this.resolveTenantContext(user, effectiveTenant);
      if (ctx) {
        const schema = `tenant_${ctx.tenantSlug}`;
        await this.ensureCollegesTable(schema);

        // Check count without swallowing errors as count=0 (prevents duplicate inserts on transient failures)
        const countRes = await this.ds.query(`SELECT COUNT(*)::int as count FROM "${schema}".colleges`);
        const rowCount = Number(countRes[0]?.count || 0);

        if (rowCount === 0) {
          if (ctx.isSrms) {
            await this.seedSrmsCollegesForTenant(schema, ctx.tenantId);
          } else {
            await this.seedNonSrmsCollegeForTenant(schema, ctx);
          }
        }

        const activeFilter = includeInactive ? '' : 'WHERE is_active = true';
        let tenantRows = await this.ds.query(
          `SELECT id, code, colg_cd, name, slug, domain, plan, primary_color, logo_url, is_active, tenant_id, created_at
           FROM "${schema}".colleges
           ${activeFilter}
           ORDER BY (CASE WHEN code ~ '^[0-9]{1,9}$' THEN code::int ELSE NULL END) ASC NULLS LAST, name ASC`
        ).catch(() => []);

        let rows = (tenantRows || []).map((r: any) => ({
          ...r,
          code: r.code || r.colg_cd,
          colg_cd: r.colg_cd || r.code,
        }));

        if (ctx.isSrms) {
          rows = rows.filter((r: any) => {
            const nameLower = (r.name || '').toLowerCase();
            const slugLower = (r.slug || '').toLowerCase();
            const cd = String(r.code || r.colg_cd || '').trim();
            return slugLower.includes('srms') || nameLower.includes('srms') || nameLower.includes('shri ram murti') || ['1','2','3','4','5','6','7','8','9','10','11','12','13','14'].includes(cd);
          });
        } else {
          // Strictly exclude any SRMS college for non-SRMS tenants
          rows = rows.filter((r: any) => {
            const nameLower = (r.name || '').toLowerCase();
            const slugLower = (r.slug || '').toLowerCase();
            return !slugLower.includes('srms') && !nameLower.includes('srms') && !nameLower.includes('shri ram murti');
          });
        }

        return rows;
      }
    }

    if (user && (user.tenantId || user.tenantSlug) && !isSuperAdmin) {
      return this.listColleges(user, user.tenantId || user.tenantSlug, includeInactive);
    }

    // Only SUPER_ADMIN with tenant='all' or public portal queries public.tenants
    const whereClause = includeInactive ? '' : 'WHERE t.is_active = true';
    const firmWhereClause = includeInactive ? '' : "WHERE f.status IN ('ACTIVE', 'TRIAL')";
    let rows = await this.ds.query(
      `SELECT DISTINCT ON (slug) id, code, name, slug, domain, plan, primary_color, logo_url, is_active, schema_provisioned, created_at
       FROM (
         SELECT t.id, COALESCE(t.code, t.slug) AS code, t.name, t.slug, t.domain, t.plan, t.primary_color,
                COALESCE(t.logo_url, f.logo_url) AS logo_url,
                t.is_active, t.schema_provisioned, t.created_at
         FROM public.tenants t
         LEFT JOIN public.firms f ON LOWER(f.slug) = LOWER(t.slug)
         ${whereClause}

         UNION ALL

         SELECT f.id, f.slug AS code, f.title AS name, f.slug, f.domain, f.level_type::text AS plan, f.theme_color AS primary_color,
                f.logo_url, (f.status = 'ACTIVE' OR f.status = 'TRIAL') AS is_active, true AS schema_provisioned, f.created_at
         FROM public.firms f
         ${firmWhereClause}
       ) combined
       ORDER BY slug, (CASE WHEN code ~ '^[0-9]+$' THEN 0 ELSE 1 END), is_active DESC`,
    );

    const isSrmsTenantContext = (effectiveTenant && effectiveTenant.toLowerCase().includes('srms')) || (user?.tenantSlug && user.tenantSlug.toLowerCase().includes('srms'));
    if (isSrmsTenantContext) {
      rows = rows.filter((r: any) => {
        const nameLower = (r.name || '').toLowerCase();
        const slugLower = (r.slug || '').toLowerCase();
        const cd = String(r.code || '').trim();
        return slugLower.includes('srms') || nameLower.includes('srms') || nameLower.includes('shri ram murti') || ['1','2','3','4','5','6','7','8','9','10','11','12','13','14'].includes(cd);
      });
    }

    return rows.sort((a: any, b: any) => {
      const aNum = parseInt(a.code, 10);
      const bNum = parseInt(b.code, 10);
      if (!isNaN(aNum) && !isNaN(bNum)) return aNum - bNum;
      if (!isNaN(aNum)) return -1;
      if (!isNaN(bNum)) return 1;
      return (a.name || '').localeCompare(b.name || '');
    });
  }

  async createCollege(dto: CreateCollegeDto, tenantIdentifier?: string | null) {
    const ctx = await this.resolveTenantContext(undefined, tenantIdentifier);
    if (!ctx) {
      throw new BadRequestException('Invalid tenant context for creating college');
    }
    const schema = `tenant_${ctx.tenantSlug}`;
    await this.ensureCollegesTable(schema);

    const code = (dto.code || '').trim();
    const slug = (dto.slug || '').toLowerCase().trim();
    const name = dto.name.trim();

    const existing = await this.ds.query(
      `SELECT id FROM "${schema}".colleges WHERE (slug = $1 AND slug != '') OR (code IS NOT NULL AND code != '' AND code = $2)`,
      [slug, code],
    );
    if (existing.length > 0) {
      throw new BadRequestException(`College with slug '${slug}' or code '${code}' already exists under tenant '${ctx.tenantSlug}'.`);
    }

    const rows = await this.ds.query(
      `INSERT INTO "${schema}".colleges (tenant_id, code, colg_cd, name, slug, domain, plan, primary_color, is_active)
       VALUES ($1, $2, $2, $3, $4, $5, $6, $7, true)
       RETURNING *`,
      [ctx.tenantId || null, code || null, name, slug, dto.domain || null, dto.plan || 'enterprise', dto.primaryColor || '#5B4BFF'],
    );

    return rows[0];
  }

  async updateCollege(idOrSlug: string, dto: UpdateCollegeDto, tenantIdentifier?: string | null) {
    const ctx = await this.resolveTenantContext(undefined, tenantIdentifier);
    if (!ctx) {
      throw new BadRequestException('Invalid tenant context for updating college');
    }
    const schema = `tenant_${ctx.tenantSlug}`;
    await this.ensureCollegesTable(schema);

    const rows = await this.ds.query(
      `SELECT * FROM "${schema}".colleges WHERE id::text = $1 OR slug = $1 OR code = $1 OR colg_cd = $1`,
      [idOrSlug],
    );
    if (rows.length === 0) {
      throw new NotFoundException('College not found under tenant ' + ctx.tenantSlug);
    }

    const targetId = rows[0].id;
    const updated = await this.ds.query(
      `UPDATE "${schema}".colleges
       SET code = COALESCE($1, code),
           colg_cd = COALESCE($1, colg_cd),
           name = COALESCE($2, name),
           domain = COALESCE($3, domain),
           plan = COALESCE($4, plan),
           primary_color = COALESCE($5, primary_color),
           is_active = COALESCE($6, is_active),
           updated_at = NOW()
       WHERE id = $7
       RETURNING *`,
      [dto.code, dto.name, dto.domain, dto.plan, dto.primaryColor || (dto as any).primary_color, dto.isActive ?? dto.is_active, targetId],
    );

    return updated[0];
  }

  async deleteCollege(idOrSlug: string, tenantIdentifier?: string | null) {
    const ctx = await this.resolveTenantContext(undefined, tenantIdentifier);
    if (!ctx) {
      throw new BadRequestException('Invalid tenant context for deleting college');
    }
    const schema = `tenant_${ctx.tenantSlug}`;
    await this.ensureCollegesTable(schema);

    // If schema.colleges is genuinely empty, seed it first so the target row exists
    const countRes = await this.ds.query(`SELECT COUNT(*)::int as count FROM "${schema}".colleges`);
    if (Number(countRes[0]?.count || 0) === 0) {
      if (ctx.isSrms) {
        await this.seedSrmsCollegesForTenant(schema, ctx.tenantId);
      } else {
        await this.seedNonSrmsCollegeForTenant(schema, ctx);
      }
    }

    const rows = await this.ds.query(
      `SELECT id, slug, name FROM "${schema}".colleges WHERE id::text = $1 OR slug = $1 OR code = $1 OR colg_cd = $1`,
      [idOrSlug],
    );

    if (rows.length === 0) {
      throw new NotFoundException(`College ${idOrSlug} not found under tenant ${ctx.tenantSlug}`);
    }

    // STRICT PER-TENANT ISOLATION:
    // Update ONLY this tenant's colleges table.
    // NEVER update another tenant's schema or public.tenants or public.firms!
    await this.ds.query(
      `UPDATE "${schema}".colleges SET is_active = false, updated_at = NOW() WHERE id = $1`,
      [rows[0].id],
    );

    return { success: true, message: `College ${rows[0].name} deactivated for tenant ${ctx.tenantSlug} successfully.` };
  }

  async restoreCollege(idOrSlug: string, tenantIdentifier?: string | null) {
    const ctx = await this.resolveTenantContext(undefined, tenantIdentifier);
    if (!ctx) {
      throw new BadRequestException('Invalid tenant context for restoring college');
    }
    const schema = `tenant_${ctx.tenantSlug}`;
    await this.ensureCollegesTable(schema);

    const rows = await this.ds.query(
      `SELECT id, slug, name, code, colg_cd FROM "${schema}".colleges WHERE id::text = $1 OR slug = $1 OR code = $1 OR colg_cd = $1`,
      [idOrSlug],
    );

    if (rows.length === 0) {
      throw new NotFoundException(`College ${idOrSlug} not found under tenant ${ctx.tenantSlug}`);
    }

    // STRICT PER-TENANT ISOLATION:
    // Update ONLY this tenant's colleges table.
    await this.ds.query(
      `UPDATE "${schema}".colleges SET is_active = true, updated_at = NOW() WHERE id = $1`,
      [rows[0].id],
    );

    return { success: true, message: `College ${rows[0].name} reactivated for tenant ${ctx.tenantSlug} successfully.`, data: rows[0] };
  }

  // ─── 2. COURSES ────────────────────────────────────────────────────────────
  async syncExternalCourses(tenantSlug?: string): Promise<any[]> {
    this.logger.log('Syncing courses sequentially for colleges from official SRMS ERP API (https://myportal.srms.ac.in/SRMSERP/erpadmin/GetCourse)...');

    // 1. Fetch colleges list
    let collegeRows = await this.listColleges();
    if (tenantSlug && tenantSlug !== 'all') {
      const resolved = await this.resolveTenantSlug(tenantSlug);
      collegeRows = collegeRows.filter(c => c.slug === resolved || c.code === resolved || c.id === resolved);
    }

    const syncedCourses: any[] = [];

    // Helper to determine degree level, duration, and starting phase
    const inferCourseMetadata = (name: string, isIms: boolean) => {
      const upper = name.toUpperCase();
      if (isIms) {
        if (upper.includes('M.B.B.S') || upper.includes('MBBS')) {
          return { degree_level: 'UG', duration_years: 5.5, professional_phase: '1st Professional (Phase I)' };
        }
        if (upper.includes('P.G') || upper.includes('SUPER SPECIALITY') || upper.includes('DM') || upper.includes('MCH')) {
          return { degree_level: 'PG', duration_years: 3.0, professional_phase: '1st Year Resident (Junior Resident)' };
        }
        if (upper.includes('INTERNSHIP')) {
          return { degree_level: 'Internship', duration_years: 1.0, professional_phase: 'Compulsory Rotatory Medical Internship' };
        }
        if (upper.includes('ISCCM') || upper.includes('BDTC') || upper.includes('PDCC')) {
          return { degree_level: 'Fellowship', duration_years: 1.0, professional_phase: 'Post-Doctoral Phase I' };
        }
        return { degree_level: 'Medical', duration_years: 3.0, professional_phase: '1st Professional (Phase I)' };
      }

      // Non-IMS Institutions (Semester System)
      if (upper.includes('BA.LL.B') || upper.includes('B.A. LL.B') || upper.includes('BA LLB')) {
        return { degree_level: 'UG', duration_years: 5.0, professional_phase: 'Semester 1 (1st Year)' };
      }
      if (upper.includes('B.TECH') || upper.includes('BTECH') || upper.includes('B.PHARM') || upper.includes('BPHARM') || upper.includes('BHMCT') || upper.includes('B.SC NURSING') || upper.includes('B.OPTOM')) {
        return { degree_level: 'UG', duration_years: 4.0, professional_phase: 'Semester 1 (1st Year)' };
      }
      if (upper.includes('BBA') || upper.includes('B.B.A') || upper.includes('BCA') || upper.includes('B.COM') || upper.includes('LL.B') || upper.includes('LLB') || upper.includes('GNM') || upper.includes('B.SC') || upper.includes('BSC') || upper.includes('DIPLOMA (3 YEARS)') || upper.includes('ADVANCE DIPLOMA (3 YEARS)')) {
        return { degree_level: upper.includes('GNM') ? 'Diploma' : 'UG', duration_years: 3.0, professional_phase: 'Semester 1 (1st Year)' };
      }
      if (upper.includes('MBA') || upper.includes('M.B.A') || upper.includes('MCA') || upper.includes('M.TECH') || upper.includes('M. PHARM') || upper.includes('MPHARM') || upper.includes('M.SC') || upper.includes('MSC') || upper.includes('PGDM') || upper.includes('ANM') || upper.includes('DIPLOMA (2 YEARS)')) {
        return { degree_level: upper.includes('ANM') ? 'Diploma' : 'PG', duration_years: 2.0, professional_phase: 'Semester 1 (1st Year)' };
      }
      if (upper.includes('CERTIFICATE') || upper.includes('HOBBY') || upper.includes('THEATRE') || upper.includes('WORKSHOP') || upper.includes('PHOTOGRAPHY') || upper.includes('TEST') || upper.includes('ACADEMY') || upper.includes('SAMUDAYIK')) {
        return { degree_level: 'Certificate', duration_years: 1.0, professional_phase: 'Semester 1 (1st Year)' };
      }
      return { degree_level: 'UG', duration_years: 3.0, professional_phase: 'Semester 1 (1st Year)' };
    };

    // 2. Loop sequentially through each college
    for (const col of collegeRows) {
      const cd = String(col.code || '').trim();
      const slug = col.slug;
      const isIms = (cd === '11' || slug === 'srms-ims' || col.name?.includes('IMS'));
      const academicSystem = isIms ? 'professional' : 'semester';

      // Auto-provision schema for this college if needed
      await this.tenantSchemaService.provisionSchema(slug).catch(() => {});

      const schema = `tenant_${slug}`;
      await this.ensureCourseSchemaReady(schema, academicSystem);

      // 3. Sequentially query official external API: POST https://myportal.srms.ac.in/SRMSERP/erpadmin/GetCourse
      let externalCourseList: any[] = [];
      if (cd) {
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 6000);
          const res = await srmsFetch('https://myportal.srms.ac.in/SRMSERP/erpadmin/GetCourse', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ colgcd: cd }),
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          if (res.ok) {
            const items = await res.json();
            if (Array.isArray(items)) {
              // Keep all courses returned by the official SRMS GetCourse API
              externalCourseList = items;
            }
          }
        } catch (err: any) {
          this.logger.warn(`Failed to fetch GetCourse for colgcd ${cd}: ${err?.message}`);
        }
      }

      // Build target courses list to upsert for this college
      const targetCourses: Array<{
        code: string;
        name: string;
        degree_level: string;
        duration_years: number;
        academic_system: string;
        professional_phase: string;
        course_cd?: string;
        course_type?: string;
        is_active: boolean;
      }> = [];

      if (externalCourseList.length > 0) {
        for (const ext of externalCourseList) {
          const rawName = String(ext.course_name || '').trim();
          const cleanAbbr = rawName.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || `CRS${ext.course_cd}`;
          const numericCode = String(ext.course_cd || `${cleanAbbr}-${cd}`);
          const meta = inferCourseMetadata(rawName, isIms);
          const isActive = String(ext.active_flg) === '1' || ext.ACTIVESTS === 'ACTIVE';

          targetCourses.push({
            code: numericCode,
            name: rawName,
            degree_level: meta.degree_level,
            duration_years: meta.duration_years,
            academic_system: academicSystem,
            professional_phase: meta.professional_phase,
            course_cd: String(ext.course_cd || ''),
            course_type: meta.degree_level,
            is_active: isActive,
          });
        }
      }

      // If portal returned courses, clean up old stale courses not in portal
      if (targetCourses.length > 0) {
        const activeCourseCds = targetCourses.map(t => t.course_cd).filter(Boolean);
        if (activeCourseCds.length > 0) {
          await this.ds.query(
            `DELETE FROM "${schema}".courses WHERE course_cd IS NOT NULL AND course_cd NOT IN (${activeCourseCds.map((_, i) => `$${i + 1}`).join(',')})`,
            activeCourseCds,
          ).catch(() => {});
        }
      }

      // 4. Upsert courses into this college schema
      for (const item of targetCourses) {
        try {
          const existing = await this.ds.query(
            `SELECT id FROM "${schema}".courses WHERE course_cd = $1 OR code = $2 OR name = $3 LIMIT 1`,
            [item.course_cd || null, item.code, item.name],
          ).catch(() => []);

          if (existing && existing.length > 0) {
            const updated = await this.ds.query(
              `UPDATE "${schema}".courses
               SET name = $1,
                   code = $2,
                   degree_level = $3,
                   duration_years = $4,
                   professional_phase = $5,
                   academic_system = $6,
                   course_cd = COALESCE($7, course_cd),
                   course_type = COALESCE($8, course_type),
                   is_active = $9
               WHERE id = $10
               RETURNING *`,
              [item.name, item.code, item.degree_level, item.duration_years, item.professional_phase, item.academic_system, item.course_cd || null, item.course_type || null, item.is_active, existing[0].id],
            );
            const updatedRow = (updated && updated[0]) ? (updated[0]['0'] || (Array.isArray(updated[0]) ? updated[0][0] : updated[0])) : {};
            syncedCourses.push({ ...updatedRow, college_id: col.id, college_name: col.name, college_code: col.code, college_slug: slug });
          } else {
            const inserted = await this.ds.query(
              `INSERT INTO "${schema}".courses (code, name, degree_level, duration_years, professional_phase, academic_system, course_cd, course_type, is_active)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
               RETURNING *`,
              [item.code, item.name, item.degree_level, item.duration_years, item.professional_phase, item.academic_system, item.course_cd || null, item.course_type || null, item.is_active],
            );
            const insertedRow = (inserted && inserted[0]) ? (inserted[0]['0'] || (Array.isArray(inserted[0]) ? inserted[0][0] : inserted[0])) : {};
            syncedCourses.push({ ...insertedRow, college_id: col.id, college_name: col.name, college_code: col.code, college_slug: slug });
          }
        } catch (upsertErr: any) {
          this.logger.warn(`Failed to upsert course ${item.code} in ${schema}: ${upsertErr?.message}`);
        }
      }
    }

    this.logger.log(`Sequential course sync complete. Total active courses synced: ${syncedCourses.length}`);
    return syncedCourses;
  }

  private deduplicateCourseRows(rows: any[]): any[] {
    const seen = new Set<string>();
    const result: any[] = [];
    for (const r of rows) {
      const codeKey = String(r.course_cd || r.code || r.id || '').trim().toLowerCase();
      const colKey = String(r.college_slug || r.college_id || '').trim().toLowerCase();
      const key = `${colKey}::${codeKey}`;
      if (!codeKey || seen.has(key)) continue;
      seen.add(key);
      result.push(r);
    }
    return result;
  }

  async listCourses(tenantSlug?: string, user?: any, includeInactive = false): Promise<any[]> {
    if (user && user.role && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) {
      tenantSlug = user.tenantSlug;
    }
    const colleges = await this.listColleges(user);
    const activeClause = includeInactive ? '' : 'WHERE COALESCE(is_active, true) = true';
    const orderClause = `ORDER BY COALESCE(is_active, true) DESC, (CASE WHEN COALESCE(course_cd, code) ~ '^[0-9]+$' THEN COALESCE(course_cd, code)::int ELSE 9999 END) ASC, created_at ASC, code ASC`;

    if (tenantSlug && tenantSlug !== 'all') {
      const slug = await this.resolveTenantSlug(tenantSlug);
      const targetCollege = colleges.find(c => c.slug === slug || c.code === slug || c.id === slug);
      const collegeId = targetCollege?.id || await this.getCollegeIdBySlug(slug);
      const collegeName = targetCollege?.name || '';
      const collegeCode = targetCollege?.code || '';

      try {
        const rows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id, code, name, degree_level, duration_years, professional_phase,
                  COALESCE(academic_system, CASE WHEN '${slug}' = 'srms-ims' THEN 'professional' ELSE 'semester' END) AS academic_system,
                  course_cd, course_type, is_active, created_at
           FROM courses
           ${activeClause}
           ${orderClause}`,
        );

        if (rows && rows.length > 0) {
          return this.deduplicateCourseRows(
            rows.map(r => ({
              ...r,
              college_id: collegeId,
              college_name: collegeName,
              college_code: collegeCode,
              college_slug: slug,
            })),
          );
        }

        const isSrms = SRMS_FIRM_LOCATIONS.some(l => l.slug === slug || l.locid === slug || l.code === slug);
        if (isSrms) {
          await this.syncExternalCourses(slug).catch(() => []);
          const fresh = await this.tenantSchemaService.queryInTenant(
            slug,
            `SELECT id, code, name, degree_level, duration_years, professional_phase,
                    COALESCE(academic_system, CASE WHEN '${slug}' = 'srms-ims' THEN 'professional' ELSE 'semester' END) AS academic_system,
                    course_cd, course_type, is_active, created_at
             FROM courses
             ${activeClause}
             ${orderClause}`,
          ).catch(() => []);
          return this.deduplicateCourseRows(
            fresh.map(r => ({
              ...r,
              college_id: collegeId,
              college_name: collegeName,
              college_code: collegeCode,
              college_slug: slug,
            })),
          );
        }
        return [];
      } catch (err: any) {
        return [];
      }
    }

    // Return aggregated active, deduplicated courses across all active colleges
    const allCourses: any[] = [];
    for (const col of colleges) {
      const slug = col.slug;
      const schema = `tenant_${slug}`;
      try {
        const rows = await this.ds.query(
          `SELECT id, code, name, degree_level, duration_years, professional_phase,
                  COALESCE(academic_system, CASE WHEN '${slug}' = 'srms-ims' THEN 'professional' ELSE 'semester' END) AS academic_system,
                  course_cd, course_type, is_active, created_at
           FROM "${schema}".courses
           ${activeClause}
           ${orderClause}`,
        );
        for (const r of rows) {
          allCourses.push({
            ...r,
            college_id: col.id,
            college_name: col.name,
            college_code: col.code,
            college_slug: slug,
          });
        }
      } catch (err) {
        // Schema not queried yet or table does not exist
      }
    }

    if (allCourses.length === 0) {
      const synced = await this.syncExternalCourses();
      const filteredSynced = includeInactive ? synced : synced.filter(c => c.is_active !== false);
      return this.deduplicateCourseRows(filteredSynced);
    }
    return this.deduplicateCourseRows(allCourses);
  }

  async createCourse(dto: CreateCourseDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.collegeId);
    const schema = `tenant_${slug}`;
    const isIms = (slug === 'srms-ims');
    const academicSystem = dto.academicSystem || dto.academic_system || (isIms ? 'professional' : 'semester');
    const rawDuration = dto.durationYears ?? (dto as any).duration_years;
    const duration = rawDuration !== undefined && rawDuration !== null && !isNaN(Number(rawDuration))
      ? Number(rawDuration)
      : (isIms ? 5.5 : 4.0);
    const phase = dto.professionalPhase || (isIms ? '1st Professional (Phase I)' : 'Semester 1 (1st Year)');

    await this.tenantSchemaService.provisionSchema(slug).catch(() => {});
    await this.ensureCourseSchemaReady(schema, academicSystem);

    const courseCdVal = dto.courseCd || (dto as any).course_cd || dto.code || '1';
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO courses (code, name, degree_level, duration_years, professional_phase, academic_system, course_cd, course_type, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
       RETURNING *`,
      [courseCdVal, dto.name, dto.degreeLevel || 'UG', duration, phase, academicSystem, courseCdVal, dto.courseType || null],
    );
    const collegeId = await this.getCollegeIdBySlug(slug);
    return { ...rows[0], college_id: collegeId, college_slug: slug };
  }

  async updateCourse(id: string, dto: UpdateCourseDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.collegeId);
    const schema = `tenant_${slug}`;
    const isIms = (slug === 'srms-ims');
    const academicSystem = dto.academicSystem || dto.academic_system;
    const courseCdVal = dto.courseCd || (dto as any).course_cd || dto.code;
    const rawDuration = dto.durationYears ?? (dto as any).duration_years;
    const durationVal = rawDuration !== undefined && rawDuration !== null && !isNaN(Number(rawDuration))
      ? Number(rawDuration)
      : null;

    await this.ensureCourseSchemaReady(schema, academicSystem || 'semester');

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE courses
       SET name = COALESCE($1, name),
           degree_level = COALESCE($2, degree_level),
           duration_years = COALESCE($3, duration_years),
           professional_phase = COALESCE($4, professional_phase),
           academic_system = COALESCE($5, academic_system),
           course_cd = COALESCE($6, course_cd),
           course_type = COALESCE($7, course_type),
           is_active = COALESCE($8, is_active),
           code = COALESCE($9, code)
       WHERE id = $10
       RETURNING *`,
      [dto.name, dto.degreeLevel, durationVal, dto.professionalPhase, academicSystem, courseCdVal, dto.courseType, dto.isActive ?? dto.is_active, courseCdVal, id],
    );
    if (rows.length === 0) throw new NotFoundException('Course not found');
    const collegeId = await this.getCollegeIdBySlug(slug);
    return { ...rows[0], college_id: collegeId, college_slug: slug };
  }

  async deleteCourse(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM courses WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Course deleted successfully' };
  }

  // ─── 3. BATCHES ────────────────────────────────────────────────────────────
  async syncExternalBatches(tenantSlugOrCode?: string, targetCourseCd?: string): Promise<any[]> {
    this.logger.log(`Starting syncExternalBatches from SRMS GetBatch API... target: ${tenantSlugOrCode || 'all'}, course: ${targetCourseCd || 'all'}`);
    const syncedBatches: any[] = [];

    // 1. Get colleges to process
    let collegeRows: any[] = [];
    if (tenantSlugOrCode && tenantSlugOrCode !== 'all') {
      const slug = await this.resolveTenantSlug(tenantSlugOrCode);
      collegeRows = await this.ds.query(
        `SELECT id, code, name, slug FROM public.tenants WHERE slug = $1 OR code = $2 OR id::text = $3`,
        [slug, tenantSlugOrCode, tenantSlugOrCode],
      );
    } else {
      collegeRows = await this.ds.query(
        `SELECT id, code, name, slug FROM public.tenants WHERE is_active = true AND NOT (code = slug AND slug ~ '^[0-9a-f]{8}-[0-9a-f]{4}-') ORDER BY (CASE WHEN code ~ '^[0-9]{1,9}$' THEN code::int ELSE NULL END) ASC NULLS LAST, name ASC`,
      );
    }

    if (collegeRows.length === 0) {
      await this.syncExternalColleges();
      collegeRows = await this.ds.query(`SELECT id, code, name, slug FROM public.tenants WHERE is_active = true`);
    }

    for (const col of collegeRows) {
      const cd = String(col.code || '').trim();
      const slug = col.slug;
      const schema = `tenant_${slug}`;

      await this.tenantSchemaService.provisionSchema(slug).catch(() => {});
      await this.tenantSchemaService.ensureTableAndColumns(
        schema,
        'batches',
        [
          { name: 'batch_cd', ddl: 'batch_cd VARCHAR(50)' },
          { name: 'course_cd', ddl: 'course_cd VARCHAR(50)' },
          { name: 'course_name', ddl: 'course_name VARCHAR(200)' },
          { name: 'colg_cd', ddl: 'colg_cd VARCHAR(50)' },
          { name: 'curr_bat_cd', ddl: 'curr_bat_cd VARCHAR(50)' },
          { name: 'name', ddl: 'name VARCHAR(200)' },
        ],
        `CREATE TABLE IF NOT EXISTS "${schema}".batches (
          id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
          code           VARCHAR(50) NOT NULL,
          name           VARCHAR(200),
          year           INT         NOT NULL,
          batch_cd       VARCHAR(50),
          course_cd      VARCHAR(50),
          course_name    VARCHAR(200),
          colg_cd        VARCHAR(50),
          department_id  UUID,
          start_date     DATE,
          end_date       DATE,
          curr_bat_cd    VARCHAR(50),
          is_active      BOOLEAN     DEFAULT true,
          created_at     TIMESTAMPTZ DEFAULT NOW()
        )`,
      );

      // 2. Fetch courses for this college
      let courseCds: Array<{ course_cd: string; course_name: string }> = [];
      if (targetCourseCd) {
        courseCds = [{ course_cd: String(targetCourseCd).trim(), course_name: '' }];
      } else {
        const dbCourses = await this.ds.query(
          `SELECT course_cd, name FROM "${schema}".courses WHERE course_cd IS NOT NULL ORDER BY course_cd ASC`,
        ).catch(() => []);

        if (dbCourses.length > 0) {
          courseCds = dbCourses.map((c: any) => ({ course_cd: String(c.course_cd), course_name: c.name }));
        } else if (cd) {
          const apiCourses = await this.fetchLiveCourses(cd).catch(() => []);
          courseCds = apiCourses.map((c: any) => ({ course_cd: String(c.course_cd), course_name: c.course_name }));
        }
      }

      if (courseCds.length === 0 && cd) {
        courseCds = [{ course_cd: '1', course_name: 'Default Course' }];
      }

      // 3. For each course, fetch batches from GetBatch API
      for (const crs of courseCds) {
        if (!crs.course_cd) continue;
        let extBatches: any[] = [];
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 6000);
          const res = await srmsFetch('https://myportal.srms.ac.in/SRMSERP/OnlineAttend/GetBatch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ colgcd: cd, coursecd: crs.course_cd }),
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data)) {
              extBatches = data;
            }
          }
        } catch (err: any) {
          this.logger.warn(`Failed to fetch GetBatch for colg ${cd}, course ${crs.course_cd}: ${err?.message}`);
        }

        // 4. Upsert batches into batches table
        for (const ext of extBatches) {
          try {
            const rawBatchName = String(ext.batch_name || '').trim();
            const batchCd = String(ext.batch_cd || '').trim();
            const courseCd = String(ext.course_cd || crs.course_cd || '').trim();
            const courseName = String(ext.course_name || crs.course_name || '').trim();
            const yearNum = parseInt(rawBatchName, 10) || new Date().getFullYear();
            const startDate = parseDotNetDate(ext.startdt);
            const endDate = parseDotNetDate(ext.enddt);
            const currBatCd = ext.curr_bat_Cd ? String(ext.curr_bat_Cd) : null;
            const isActive = String(ext.active_flg) === '1';

            // Numeric code matching SRMS API batch_cd
            const numericCode = String(ext.batch_cd || ext.curr_bat_Cd || yearNum).trim();
            const displayName = rawBatchName ? `Batch ${rawBatchName}` : `Batch ${numericCode}`;

            const existing = await this.ds.query(
              `SELECT id FROM "${schema}".batches
               WHERE COALESCE(course_cd, '') = $2
                 AND (COALESCE(colg_cd, $4) = $4 OR colg_cd IS NULL)
                 AND (batch_cd = $1 OR code = $3)
               ORDER BY created_at ASC NULLS LAST
               LIMIT 1`,
              [batchCd, courseCd, numericCode, cd],
            ).catch(() => []);

            if (existing && existing.length > 0) {
              const updated = await this.ds.query(
                `UPDATE "${schema}".batches
                 SET code = $1,
                     name = $2,
                     year = $3,
                     batch_cd = COALESCE($4, batch_cd),
                     course_cd = COALESCE($5, course_cd),
                     course_name = COALESCE($6, course_name),
                     colg_cd = COALESCE($7, colg_cd),
                     start_date = COALESCE($8, start_date),
                     end_date = COALESCE($9, end_date),
                     curr_bat_cd = COALESCE($10, curr_bat_cd),
                     is_active = $11
                 WHERE id = $12
                 RETURNING *`,
                [numericCode, displayName, yearNum, batchCd, courseCd, courseName, cd, startDate, endDate, currBatCd, isActive, existing[0].id],
              );
              const row = (updated && updated[0]) ? (updated[0]['0'] || (Array.isArray(updated[0]) ? updated[0][0] : updated[0])) : {};
              syncedBatches.push({ ...row, college_id: col.id, college_name: col.name, college_code: col.code, college_slug: slug, course_code: courseCd });
            } else {
              const inserted = await this.ds.query(
                `INSERT INTO "${schema}".batches (code, name, year, batch_cd, course_cd, course_name, colg_cd, start_date, end_date, curr_bat_cd, is_active)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                 RETURNING *`,
                [numericCode, displayName, yearNum, batchCd, courseCd, courseName, cd, startDate, endDate, currBatCd, isActive],
              );
              const row = (inserted && inserted[0]) ? (inserted[0]['0'] || (Array.isArray(inserted[0]) ? inserted[0][0] : inserted[0])) : {};
              syncedBatches.push({ ...row, college_id: col.id, college_name: col.name, college_code: col.code, college_slug: slug, course_code: courseCd });
            }
          } catch (upsertErr: any) {
            this.logger.warn(`Failed to upsert batch for ${cd} course ${crs.course_cd}: ${upsertErr?.message}`);
          }
        }
      }
    }

    this.logger.log(`Batch sync complete. Total batches synced to PostgreSQL: ${syncedBatches.length}`);
    return syncedBatches;
  }

  private deduplicateBatchRows(rows: any[], courseScoped = false): any[] {
    const seen = new Set<string>();
    const result: any[] = [];
    for (const r of rows) {
      if (!r) continue;
      const colKey = String(r.college_slug || r.college_id || r.colg_cd || '').trim().toLowerCase();
      const crsKey = courseScoped
        ? ''
        : String(r.course_cd || r.course_code || '').trim().toLowerCase();
      const batKey = String(r.batch_cd || r.code || r.year || r.id || '').trim().toLowerCase();
      const yearKey = String(r.year || '').trim();
      const key = `${colKey}::${crsKey}::${batKey}::${yearKey}`;
      if (!batKey || seen.has(key)) continue;
      seen.add(key);
      result.push(r);
    }
    return result;
  }

  async listBatches(tenantSlug?: string, courseCd?: string, user?: any, branchCd?: string, departmentId?: string): Promise<any[]> {
    if (user && user.role && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) {
      tenantSlug = user.tenantSlug;
    }
    const colleges = await this.listColleges(user);
    const isCourseScoped = Boolean(courseCd && courseCd !== 'all');

    if (tenantSlug && tenantSlug !== 'all') {
      const slug = await this.resolveTenantSlug(tenantSlug);
      const targetCollege = colleges.find(c => c.slug === slug || c.code === slug || c.id === slug);
      const collegeId = targetCollege?.id || await this.getCollegeIdBySlug(slug);
      const collegeName = targetCollege?.name || '';
      const collegeCode = targetCollege?.code || '';
      const schema = `tenant_${slug}`;

      try {
        await this.tenantSchemaService.provisionSchema(slug).catch(() => {});
        let querySql = `
          SELECT DISTINCT ON (b.id)
                 b.*,
                 COALESCE(c.name, NULLIF(b.course_name, ''), 'Course ' || b.course_cd) AS course_name,
                 b.course_cd AS course_code
          FROM batches b
          LEFT JOIN LATERAL (
            SELECT name, code, course_cd FROM courses c
            WHERE c.course_cd::text = b.course_cd::text OR c.code::text = b.course_cd::text
            ORDER BY COALESCE(c.is_active, true) DESC, (CASE WHEN c.course_cd::text = b.course_cd::text THEN 0 ELSE 1 END) ASC
            LIMIT 1
          ) c ON true
        `;
        const queryParams: any[] = [];
        const whereClauses: string[] = [];

        if (isCourseScoped) {
          queryParams.push(courseCd);
          whereClauses.push(`(b.course_cd::text = $${queryParams.length}::text OR c.code::text = $${queryParams.length}::text OR c.course_cd::text = $${queryParams.length}::text)`);
        }

        const effectiveBranch = branchCd || departmentId;
        if (effectiveBranch && effectiveBranch !== 'all') {
          queryParams.push(effectiveBranch);
          const brIdx = queryParams.length;
          whereClauses.push(`(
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
                AND (${courseCd ? `$1::text = '' OR ` : ''}ts.course_cd::text = $1::text)
                AND (ts.branch_cd::text = $${brIdx}::text OR ts.branch_cd::text IN (
                  SELECT d2.branch_cd::text FROM "${schema}".departments d2
                  WHERE d2.id::text = $${brIdx}::text OR d2.code::text = $${brIdx}::text
                ))
            )
          )`);
        }

        if (whereClauses.length > 0) {
          querySql += ` WHERE ` + whereClauses.join(' AND ');
        }
        querySql = `SELECT * FROM (${querySql}) _dedup_batches ORDER BY year DESC, code ASC`;

        let rows = await this.tenantSchemaService.queryInTenant(
          slug,
          querySql,
          queryParams,
        ).catch(() => []);

        const isSrms = slug.toLowerCase().includes('srms');
        if (rows.length === 0 && isSrms && (!courseCd || courseCd === 'all')) {
          await this.syncExternalBatches(slug);
          rows = await this.tenantSchemaService.queryInTenant(
            slug,
            querySql,
            queryParams,
          ).catch(() => []);
        }

        return this.deduplicateBatchRows(
          rows.map((r: any) => ({
            ...r,
            college_id: collegeId,
            college_name: collegeName,
            college_code: collegeCode,
            college_slug: slug,
          })),
          isCourseScoped,
        );
      } catch (err: any) {
        this.logger.warn(`Failed to list batches for ${slug}: ${err?.message}`);
        return [];
      }
    }

    // List batches across all colleges
    const allBatches: any[] = [];
    for (const col of colleges) {
      try {
        let querySql = `
          SELECT DISTINCT ON (b.id)
                 b.*,
                 COALESCE(c.name, NULLIF(b.course_name, ''), 'Course ' || b.course_cd) AS course_name,
                 b.course_cd AS course_code
          FROM batches b
          LEFT JOIN LATERAL (
            SELECT name, code, course_cd FROM courses c
            WHERE c.course_cd::text = b.course_cd::text OR c.code::text = b.course_cd::text
            ORDER BY COALESCE(c.is_active, true) DESC, (CASE WHEN c.course_cd::text = b.course_cd::text THEN 0 ELSE 1 END) ASC
            LIMIT 1
          ) c ON true
        `;
        const queryParams: any[] = [];
        if (isCourseScoped) {
          queryParams.push(courseCd);
          querySql += ` WHERE (b.course_cd::text = $1::text OR c.code::text = $1::text OR c.course_cd::text = $1::text)`;
        }
        querySql = `SELECT * FROM (${querySql}) _dedup_batches ORDER BY year DESC, code ASC`;

        const rows = await this.tenantSchemaService.queryInTenant(
          col.slug,
          querySql,
          queryParams,
        ).catch(() => []);

        allBatches.push(
          ...rows.map((r: any) => ({
            ...r,
            college_id: col.id,
            college_name: col.name,
            college_code: col.code,
            college_slug: col.slug,
          })),
        );
      } catch (err) {}
    }
    return this.deduplicateBatchRows(allBatches, isCourseScoped);
  }

  async createBatch(dto: CreateBatchDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(dto.collegeId || dto.college_id || dto.collegeSlug || tenantSlug);
    const batchCdVal = String(dto.code || dto.year || '').trim();
    const displayName = dto.name || (dto.year ? `Batch ${dto.year}` : `Batch ${batchCdVal}`);
    const finalCourseCd = dto.courseCd || dto.course_cd || dto.courseId || '1';
    const validDeptId = this.isUUID(dto.departmentId) ? dto.departmentId : null;

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO batches (code, batch_cd, name, year, course_cd, department_id, start_date, end_date, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
       RETURNING *`,
      [batchCdVal, batchCdVal, displayName, dto.year || 2026, finalCourseCd, validDeptId, dto.startDate || null, dto.endDate || null],
    );
    return rows[0];
  }

  async updateBatch(id: string, dto: UpdateBatchDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(dto.collegeId || tenantSlug);
    const batchCdVal = dto.code ? String(dto.code).trim() : undefined;
    const displayName = dto.year ? `Batch ${dto.year}` : undefined;
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE batches
       SET code = COALESCE($1, code),
           batch_cd = COALESCE($1, batch_cd),
           name = COALESCE($2, name),
           year = COALESCE($3, year),
           course_cd = COALESCE($4, course_cd),
           department_id = COALESCE($5, department_id),
           start_date = COALESCE($6, start_date),
           end_date = COALESCE($7, end_date),
           is_active = COALESCE($8, is_active)
       WHERE id = $9
       RETURNING *`,
      [batchCdVal, displayName, dto.year, dto.courseCd, dto.departmentId, dto.startDate, dto.endDate, dto.isActive, id],
    );
    if (rows.length === 0) throw new NotFoundException('Batch not found');
    return rows[0];
  }

  async deleteBatch(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const tablesToNullify = ['students', 'groups_master', 'attendance_sessions', 'timetable_slots'];
    for (const table of tablesToNullify) {
      try {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `UPDATE "${table}" SET batch_id = NULL WHERE batch_id = $1`,
          [id],
        );
      } catch (e) {}
    }
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM batches WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Batch deleted successfully' };
  }

  // ─── 4. BRANCHES / DEPARTMENTS ─────────────────────────────────────────────
  async syncExternalBranches(tenantSlugOrCode?: string, targetCourseCd?: string): Promise<any[]> {
    this.logger.log(`Starting syncExternalBranches from SRMS GetBranch API... target: ${tenantSlugOrCode || 'all'}, course: ${targetCourseCd || 'all'}`);
    const syncedBranches: any[] = [];

    // 1. Get colleges to process
    let collegeRows: any[] = [];
    if (tenantSlugOrCode && tenantSlugOrCode !== 'all') {
      const slug = await this.resolveTenantSlug(tenantSlugOrCode);
      collegeRows = await this.ds.query(
        `SELECT id, code, name, slug FROM public.tenants WHERE slug = $1 OR code = $2 OR id::text = $3`,
        [slug, tenantSlugOrCode, tenantSlugOrCode],
      );
    } else {
      collegeRows = await this.ds.query(
        `SELECT id, code, name, slug FROM public.tenants WHERE is_active = true AND NOT (code = slug AND slug ~ '^[0-9a-f]{8}-[0-9a-f]{4}-') ORDER BY (CASE WHEN code ~ '^[0-9]{1,9}$' THEN code::int ELSE NULL END) ASC NULLS LAST, name ASC`,
      );
    }

    if (collegeRows.length === 0) {
      await this.syncExternalColleges();
      collegeRows = await this.ds.query(`SELECT id, code, name, slug FROM public.tenants WHERE is_active = true`);
    }

    for (const col of collegeRows) {
      const cd = String(col.code || '').trim();
      const slug = col.slug;
      const isIms = (cd === '11' || slug === 'srms-ims' || col.name?.includes('IMS'));
      const schema = `tenant_${slug}`;

      await this.tenantSchemaService.provisionSchema(slug).catch(() => {});
      await this.tenantSchemaService.ensureTableAndColumns(
        schema,
        'departments',
        [
          { name: 'branch_cd', ddl: 'branch_cd VARCHAR(50)' },
          { name: 'course_cd', ddl: 'course_cd VARCHAR(50)' },
          { name: 'course_name', ddl: 'course_name VARCHAR(200)' },
          { name: 'colg_cd', ddl: 'colg_cd VARCHAR(50)' },
        ],
        `CREATE TABLE IF NOT EXISTS "${schema}".departments (
          id           UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
          code         VARCHAR(50) NOT NULL,
          name         VARCHAR(200) NOT NULL,
          type         VARCHAR(50) DEFAULT 'General',
          branch_cd    VARCHAR(50),
          course_cd    VARCHAR(50),
          course_name  VARCHAR(200),
          colg_cd      VARCHAR(50),
          hod_user_id  UUID,
          is_active    BOOLEAN     DEFAULT true,
          created_at   TIMESTAMPTZ DEFAULT NOW()
        )`,
      );

      // 2. Fetch courses for this college
      let courseCds: Array<{ course_cd: string; course_name: string }> = [];
      if (targetCourseCd) {
        courseCds = [{ course_cd: String(targetCourseCd).trim(), course_name: '' }];
      } else {
        // Query from DB courses or GetCourse API
        const dbCourses = await this.ds.query(
          `SELECT course_cd, name FROM "${schema}".courses WHERE course_cd IS NOT NULL ORDER BY course_cd ASC`,
        ).catch(() => []);

        if (dbCourses.length > 0) {
          courseCds = dbCourses.map((c: any) => ({ course_cd: String(c.course_cd), course_name: c.name }));
        } else if (cd) {
          const apiCourses = await this.fetchLiveCourses(cd).catch(() => []);
          courseCds = apiCourses.map((c: any) => ({ course_cd: String(c.course_cd), course_name: c.course_name }));
        }
      }

      if (courseCds.length === 0 && cd) {
        courseCds = [{ course_cd: '1', course_name: 'Default Course' }];
      }

      // 3. For each course, fetch branches from GetBranch API
      for (const crs of courseCds) {
        if (!crs.course_cd) continue;
        let extBranches: any[] = [];
        try {
          const controller = new AbortController();
          const timeoutId = setTimeout(() => controller.abort(), 6000);
          const res = await srmsFetch('https://myportal.srms.ac.in/SRMSERP/erpadmin/GetBranch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ colgcd: cd, coursecd: crs.course_cd }),
            signal: controller.signal,
          });
          clearTimeout(timeoutId);
          if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data)) {
              extBranches = data;
            }
          }
        } catch (err: any) {
          this.logger.warn(`Failed to fetch GetBranch for colg ${cd}, course ${crs.course_cd}: ${err?.message}`);
        }

        // 4. Upsert branches into departments table
        for (const ext of extBranches) {
          try {
            const rawBranchName = String(ext.branch_name || '').trim();
            const branchCd = String(ext.branch_cd || '').trim() || '1';
            const courseCd = String(ext.course_cd || crs.course_cd || '').trim();
            const courseName = String(ext.course_name || crs.course_name || '').trim();
            const isActive = String(ext.active_flg) === '1' || ext.BRANCHSTS === 'ACTIVE';

            // Clean display name
            let displayName = rawBranchName;
            if (!displayName || displayName === '-') {
              displayName = courseName ? `${courseName} Department` : `Branch ${branchCd}`;
            }

            // Numeric branch code matching SRMS API branch_cd
            const numericCode = branchCd;

            // Infer department/branch type
            let deptType = 'General';
            if (isIms) {
              deptType = displayName.toLowerCase().includes('anat') || displayName.toLowerCase().includes('physio')
                ? 'Pre-Clinical'
                : displayName.toLowerCase().includes('path') || displayName.toLowerCase().includes('pharm')
                ? 'Para-Clinical'
                : 'Clinical';
            } else if (courseName.toUpperCase().includes('TECH') || courseName.toUpperCase().includes('ENG') || displayName.includes('CSE') || displayName.includes('IT') || displayName.includes('ME') || displayName.includes('ECE')) {
              deptType = 'Engineering';
            } else if (courseName.toUpperCase().includes('PHARM')) {
              deptType = 'Pharmacy';
            } else if (courseName.toUpperCase().includes('MBA') || courseName.toUpperCase().includes('BBA')) {
              deptType = 'Management';
            } else if (courseName.toUpperCase().includes('LAW') || courseName.toUpperCase().includes('LL')) {
              deptType = 'Law';
            }

            const existing = await this.ds.query(
              `SELECT id FROM "${schema}".departments
               WHERE (branch_cd = $1 AND course_cd = $2)
                  OR (code = $3 AND course_cd = $2)
                  OR (name = $4 AND course_cd = $2)
               LIMIT 1`,
              [branchCd, courseCd, numericCode, displayName],
            ).catch(() => []);

            if (existing && existing.length > 0) {
              const updated = await this.ds.query(
                `UPDATE "${schema}".departments
                 SET name = $1,
                     code = $2,
                     type = $3,
                     branch_cd = COALESCE($4, branch_cd),
                     course_cd = COALESCE($5, course_cd),
                     course_name = COALESCE($6, course_name),
                     colg_cd = COALESCE($7, colg_cd),
                     is_active = $8
                 WHERE id = $9
                 RETURNING *`,
                [displayName, numericCode, deptType, branchCd, courseCd, courseName, cd, isActive, existing[0].id],
              );
              const row = (updated && updated[0]) ? (updated[0]['0'] || (Array.isArray(updated[0]) ? updated[0][0] : updated[0])) : {};
              syncedBranches.push({ ...row, college_id: col.id, college_name: col.name, college_code: col.code, college_slug: slug });
            } else {
              const inserted = await this.ds.query(
                `INSERT INTO "${schema}".departments (code, name, type, branch_cd, course_cd, course_name, colg_cd, is_active)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                 RETURNING *`,
                [numericCode, displayName, deptType, branchCd, courseCd, courseName, cd, isActive],
              );
              const row = (inserted && inserted[0]) ? (inserted[0]['0'] || (Array.isArray(inserted[0]) ? inserted[0][0] : inserted[0])) : {};
              syncedBranches.push({ ...row, college_id: col.id, college_name: col.name, college_code: col.code, college_slug: slug });
            }
          } catch (upsertErr: any) {
            this.logger.warn(`Failed to upsert branch for ${cd} course ${crs.course_cd}: ${upsertErr?.message}`);
          }
        }
      }
    }

    this.logger.log(`Branch sync complete. Total branches synced to PostgreSQL: ${syncedBranches.length}`);
    return syncedBranches;
  }

  async listBranches(tenantSlug?: string, courseCd?: string, user?: any): Promise<any[]> {
    if (user && user.role && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) {
      tenantSlug = user.tenantSlug;
    }
    const colleges = await this.listColleges(user);

    if (tenantSlug && tenantSlug !== 'all') {
      const slug = await this.resolveTenantSlug(tenantSlug);
      const targetCollege = colleges.find(c => c.slug === slug || c.code === slug || c.id === slug);
      const collegeId = targetCollege?.id || await this.getCollegeIdBySlug(slug);
      const collegeName = targetCollege?.name || '';
      const collegeCode = targetCollege?.code || '';
      const schema = `tenant_${slug}`;

      try {
        await this.tenantSchemaService.provisionSchema(slug).catch(() => {});
        const branchQuery = `
          SELECT * FROM (
            SELECT DISTINCT ON (d.id)
              d.id,
              d.name,
              d.code,
              d.type,
              d.hod_user_id,
              d.is_active,
              d.created_at,
              COALESCE(d.branch_cd, d.code) AS branch_cd,
              d.course_cd,
              d.course_cd AS course_code,
              COALESCE(c.name, d.course_name, 'Course ' || d.course_cd) AS course_name,
              d.colg_cd
            FROM departments d
            LEFT JOIN courses c ON c.course_cd = d.course_cd OR c.code = d.course_cd
            ORDER BY d.id
          ) sub
          ORDER BY CAST(NULLIF(regexp_replace(COALESCE(sub.branch_cd, sub.code), '\\D', '', 'g'), '') AS INTEGER) ASC NULLS LAST, sub.name ASC
        `;
        let rows: any[] = await this.tenantSchemaService.queryInTenant(slug, branchQuery).catch(() => []);

        if (rows.length === 0) {
          await this.syncExternalBranches(slug);
          rows = await this.tenantSchemaService.queryInTenant(slug, branchQuery).catch(() => []);
        }

        if (courseCd && courseCd !== 'all' && courseCd !== 'ALL' && courseCd !== '0') {
          const target = String(courseCd).trim().toLowerCase();
          rows = rows.filter((r: any) =>
            String(r.course_cd || '').trim().toLowerCase() === target ||
            String(r.course_code || '').trim().toLowerCase() === target
          );
        }

        return rows.map((r: any) => ({
          ...r,
          college_id: collegeId,
          college_name: collegeName,
          college_code: collegeCode,
          college_slug: slug,
        }));
      } catch (err: any) {
        this.logger.warn(`Failed to list branches for ${slug}: ${err?.message}`);
        return [];
      }
    }

    // List branches across all colleges
    const allBranches: any[] = [];
    for (const col of colleges) {
      try {
        const branchQuery = `
          SELECT * FROM (
            SELECT DISTINCT ON (d.id)
              d.id,
              d.name,
              d.code,
              d.type,
              d.hod_user_id,
              d.is_active,
              d.created_at,
              COALESCE(d.branch_cd, d.code) AS branch_cd,
              d.course_cd,
              d.course_cd AS course_code,
              COALESCE(c.name, d.course_name, 'Course ' || d.course_cd) AS course_name,
              d.colg_cd
            FROM departments d
            LEFT JOIN courses c ON c.course_cd = d.course_cd OR c.code = d.course_cd
            ORDER BY d.id
          ) sub
          ORDER BY CAST(NULLIF(regexp_replace(COALESCE(sub.branch_cd, sub.code), '\\D', '', 'g'), '') AS INTEGER) ASC NULLS LAST, sub.name ASC
        `;
        const rows = await this.tenantSchemaService.queryInTenant(col.slug, branchQuery).catch(() => []);

        allBranches.push(
          ...rows.map(r => ({
            ...r,
            college_id: col.id,
            college_name: col.name,
            college_code: col.code,
            college_slug: col.slug,
          })),
        );
      } catch (err) {}
    }
    return allBranches;
  }

  async createBranch(dto: CreateBranchDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(dto.collegeId || tenantSlug);
    const branchCdVal = String(dto.branchCd || dto.code || '').trim() || '1';
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO departments (code, branch_cd, name, type, course_cd, course_name, colg_cd, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, true)
       RETURNING *`,
      [branchCdVal, branchCdVal, dto.name, dto.type || 'General', dto.courseCd || null, dto.courseName || null, dto.colgCd || null],
    );
    return rows[0];
  }

  async updateBranch(id: string, dto: UpdateBranchDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(dto.collegeId || tenantSlug);
    const branchCdVal = dto.code || dto.branchCd ? String(dto.code || dto.branchCd).trim() : undefined;
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE departments
       SET code = COALESCE($1, code),
           branch_cd = COALESCE($1, branch_cd),
           name = COALESCE($2, name),
           type = COALESCE($3, type),
           course_cd = COALESCE($4, course_cd),
           is_active = COALESCE($5, is_active)
       WHERE id = $6
       RETURNING *`,
      [branchCdVal, dto.name, dto.type, dto.courseCd, dto.isActive, id],
    );
    if (rows.length === 0) throw new NotFoundException('Branch not found');
    return rows[0];
  }

  async deleteBranch(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    // Safely clear foreign key references in child tables before deleting department/branch
    const tablesToNullify = ['students', 'faculty', 'batches', 'subjects', 'groups_master', 'timetable_slots'];
    for (const table of tablesToNullify) {
      try {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `UPDATE "${table}" SET department_id = NULL WHERE department_id = $1`,
          [id],
        );
      } catch (e) {
        // Silently skip if table or column doesn't exist
      }
    }

    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM departments WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Branch deleted successfully' };
  }

  // ─── 5. ACADEMIC SESSIONS ──────────────────────────────────────────────────
  async listSessions(tenantSlug?: string, user?: any) {
    if (user && user.role && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) {
      tenantSlug = user.tenantSlug;
    }
    const slug = await this.resolveTenantSlug(tenantSlug);
    const collegeId = await this.getCollegeIdBySlug(slug);
    const sessionQuery = `
      SELECT * FROM (
        SELECT DISTINCT ON (id) *
        FROM academic_sessions
        ORDER BY id
      ) s
      ORDER BY start_date DESC
    `;
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      sessionQuery,
    );
    if (rows.length === 0) {
      await this.syncExternalSessions(slug);
      const synced = await this.tenantSchemaService.queryInTenant(
        slug,
        sessionQuery,
      );
      return synced.map(r => ({
        ...r,
        session_cd: r.session_cd || r.code || '',
        session_name: r.name,
        code: r.session_cd || r.code || r.name,
        colg_cd: r.colg_cd || '1',
        college_id: collegeId,
      }));
    }
    return rows.map(r => ({
      ...r,
      session_cd: r.session_cd || r.code || '',
      session_name: r.name,
      code: r.session_cd || r.code || r.name,
      colg_cd: r.colg_cd || '1',
      college_id: collegeId,
    }));
  }

  async syncExternalSessions(tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const officialSessions = [
      { colg_cd: '1', session_cd: '16', session_name: '2026-2027', active_flg: '1', current_flg: '1', start_date: '2026-07-01', end_date: '2027-06-30' },
      { colg_cd: '1', session_cd: '15', session_name: '2025-2026', active_flg: '1', current_flg: '1', start_date: '2025-07-01', end_date: '2026-06-30' },
      { colg_cd: '1', session_cd: '14', session_name: '2024-2025', active_flg: '1', current_flg: '1', start_date: '2024-07-01', end_date: '2025-06-30' },
      { colg_cd: '1', session_cd: '13', session_name: '2023-2024', active_flg: '1', current_flg: '0', start_date: '2023-07-01', end_date: '2024-06-30' },
      { colg_cd: '1', session_cd: '12', session_name: '2022-2023', active_flg: '1', current_flg: '0', start_date: '2022-07-01', end_date: '2023-06-30' },
      { colg_cd: '1', session_cd: '11', session_name: '2021-2022', active_flg: '1', current_flg: '0', start_date: '2021-07-01', end_date: '2022-06-30' },
      { colg_cd: '1', session_cd: '10', session_name: '2020-2021', active_flg: '1', current_flg: '0', start_date: '2020-07-01', end_date: '2021-06-30' },
    ];

    for (const sess of officialSessions) {
      const isCurrent = sess.current_flg === '1';
      const isActive = sess.active_flg === '1';
      // Upsert by session_cd or name in tenant schema
      const existing = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM academic_sessions WHERE session_cd = $1 OR name = $2 OR name LIKE $3 LIMIT 1`,
        [sess.session_cd, sess.session_name, `%${sess.session_name}%`],
      );

      if (existing.length > 0) {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `UPDATE academic_sessions 
           SET name = $1, session_cd = $2, code = $2, colg_cd = $3, start_date = $4, end_date = $5, is_current = $6, is_active = $7
           WHERE id = $8`,
          [sess.session_name, sess.session_cd, sess.colg_cd, sess.start_date, sess.end_date, isCurrent, isActive, existing[0].id],
        );
      } else {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO academic_sessions (name, code, session_cd, colg_cd, start_date, end_date, is_current, is_active)
           VALUES ($1, $2, $2, $3, $4, $5, $6, $7)`,
          [sess.session_name, sess.session_cd, sess.colg_cd, sess.start_date, sess.end_date, isCurrent, isActive],
        );
      }
    }

    return this.listSessions(slug);
  }

  async createSession(dto: CreateSessionDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const sessionCd = dto.session_cd || dto.code || '';
    const colgCd = dto.colg_cd || '1';

    // If this session is marked as current, unset any previous current session first
    if (dto.isCurrent) {
      await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE academic_sessions SET is_current = false WHERE is_current = true`,
      );
    }

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO academic_sessions (name, code, session_cd, colg_cd, start_date, end_date, is_current, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, true)
       RETURNING *`,
      [dto.name, sessionCd, sessionCd, colgCd, dto.startDate, dto.endDate, dto.isCurrent ?? false],
    );
    return rows[0];
  }

  async updateSession(id: string, dto: UpdateSessionDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const sessionCd = dto.session_cd || dto.code;
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE academic_sessions
       SET name = COALESCE($1, name),
           start_date = COALESCE($2, start_date),
           end_date = COALESCE($3, end_date),
           is_current = COALESCE($4, is_current),
           is_active = COALESCE($5, is_active),
           session_cd = COALESCE($6, session_cd),
           code = COALESCE($6, code),
           colg_cd = COALESCE($7, colg_cd)
       WHERE id = $8
       RETURNING *`,
      [dto.name, dto.startDate, dto.endDate, dto.isCurrent, dto.isActive, sessionCd, dto.colg_cd, id],
    );
    if (rows.length === 0) throw new NotFoundException('Academic Session not found');
    return rows[0];
  }

  async deleteSession(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM academic_sessions WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Academic session deleted successfully' };
  }

  // ─── 6. PROFESSIONAL PHASES / ACADEMIC YEAR ───────────────────────────────
  private async ensureProperPhasesForSchema(schema: string, _slug: string) {
    await this.tenantSchemaService.ensureTableAndColumns(schema, 'professional_phases', [
      { name: 'branch_cd', ddl: 'branch_cd VARCHAR(50)' },
      { name: 'branch_id', ddl: 'branch_id VARCHAR(50)' },
      { name: 'branch_name', ddl: 'branch_name VARCHAR(200)' },
      { name: 'academic_year', ddl: 'academic_year INT DEFAULT 1' },
    ]);
  }

  async listProfessionals(tenantSlug?: string, user?: any) {
    if (user && user.role && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) {
      tenantSlug = user.tenantSlug;
    }
    const colleges = await this.listColleges(user);

    if (tenantSlug && tenantSlug !== 'all') {
      const slug = await this.resolveTenantSlug(tenantSlug);
      const targetCollege = colleges.find(c => c.slug === slug || c.code === slug || c.id === slug);
      const collegeId = targetCollege?.id || await this.getCollegeIdBySlug(slug);
      const collegeName = targetCollege?.name || '';
      const collegeCode = targetCollege?.code || '';
      const schema = `tenant_${slug}`;
      await this.tenantSchemaService.ensureLatestSchema(slug);
      await this.ensureProperPhasesForSchema(schema, slug);

      try {
        const rows = await this.ds.query(
          `SELECT DISTINCT ON (p.id)
                  p.id, p.name, p.phase_order, p.course_cd, p.academic_system, p.is_active, p.created_at,
                  p.branch_cd, p.branch_id, p.branch_name, p.academic_year,
                  COALESCE(c.name, 'Course ' || p.course_cd) AS course_name,
                  COALESCE(c.code, p.course_cd) AS course_code,
                  COALESCE(NULLIF(p.branch_name, ''), 'General Branch') AS branch_display_name,
                  1 AS duration_years
           FROM "${schema}".professional_phases p
           LEFT JOIN "${schema}".courses c ON c.course_cd = p.course_cd OR c.code = p.course_cd
           ORDER BY p.id, p.phase_order ASC`,
        );
        return rows
          .map((r: any) => ({
            ...r,
            phase_name: r.name,
            academic_year: r.academic_year || (r.academic_system === 'semester' ? Math.ceil((r.phase_order || 1) / 2) : (r.phase_order || 1)),
            college_id: collegeId,
            college_name: collegeName,
            college_code: collegeCode,
            college_slug: slug,
          }))
          .sort((a: any, b: any) => (a.academic_year - b.academic_year) || (a.phase_order - b.phase_order));
      } catch (err: any) {
        return [];
      }
    }

    // Return aggregated professional phases across all active colleges
    const allProfessionals: any[] = [];
    for (const col of colleges) {
      const slug = col.slug;
      const schema = `tenant_${slug}`;
      try {
        await this.ensureProperPhasesForSchema(schema, slug);
        const rows = await this.ds.query(
          `SELECT DISTINCT ON (p.id)
                  p.id, p.name, p.phase_order, p.course_cd, p.academic_system, p.is_active, p.created_at,
                  p.branch_cd, p.branch_id, p.branch_name, p.academic_year,
                  COALESCE(c.name, 'Course ' || p.course_cd) AS course_name,
                  COALESCE(c.code, p.course_cd) AS course_code,
                  COALESCE(NULLIF(p.branch_name, ''), 'General Branch') AS branch_display_name,
                  1 AS duration_years
           FROM "${schema}".professional_phases p
           LEFT JOIN "${schema}".courses c ON c.course_cd = p.course_cd OR c.code = p.course_cd
           ORDER BY p.id, p.phase_order ASC`,
        );
        for (const row of rows) {
          allProfessionals.push({
            ...row,
            phase_name: row.name,
            academic_year: row.academic_year || (row.academic_system === 'semester' ? Math.ceil((row.phase_order || 1) / 2) : (row.phase_order || 1)),
            college_id: col.id,
            college_name: col.name,
            college_code: col.code,
            college_slug: slug,
          });
        }
      } catch (err: any) {
        // Schema not provisioned yet or table empty
      }
    }
    return allProfessionals.sort((a: any, b: any) => (a.academic_year - b.academic_year) || (a.phase_order - b.phase_order));
  }

  async createProfessional(dto: CreateProfessionalDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(dto.collegeId || dto.college_id || tenantSlug);
    await this.tenantSchemaService.ensureLatestSchema(slug);
    const schema = `tenant_${slug}`;
    await this.ensureProperPhasesForSchema(schema, slug);

    const finalName = dto.name || dto.phaseName || `Semester ${dto.phaseOrder || 1}`;
    const finalCourseCd = dto.courseCd || dto.course_cd || dto.courseId || '1';
    const validBranchId = this.isUUID(dto.branchId) ? dto.branchId : null;

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO professional_phases (name, phase_order, course_cd, branch_cd, branch_id, branch_name, academic_year, academic_system, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
       RETURNING *`,
      [
        finalName,
        dto.phaseOrder || 1,
        finalCourseCd,
        dto.branchCd || null,
        validBranchId,
        dto.branchName || null,
        dto.academicYear || 1,
        dto.academicSystem || (slug === 'srms-ims' ? 'professional' : 'semester'),
      ],
    );
    return rows[0];
  }

  async updateProfessional(id: string, dto: UpdateProfessionalDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(dto.collegeId || tenantSlug);
    const schema = `tenant_${slug}`;
    await this.ensureProperPhasesForSchema(schema, slug);

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE professional_phases
       SET name = COALESCE($1, name),
           phase_order = COALESCE($2, phase_order),
           course_cd = COALESCE($3, course_cd),
           branch_cd = COALESCE($4, branch_cd),
           branch_id = COALESCE($5, branch_id),
           branch_name = COALESCE($6, branch_name),
           academic_year = COALESCE($7, academic_year),
           academic_system = COALESCE($8, academic_system),
           is_active = COALESCE($9, is_active)
       WHERE id = $10
       RETURNING *`,
      [
        dto.name,
        dto.phaseOrder,
        dto.courseCd,
        dto.branchCd,
        dto.branchId,
        dto.branchName,
        dto.academicYear,
        dto.academicSystem,
        dto.isActive,
        id,
      ],
    );
    if (rows.length === 0) throw new NotFoundException('Professional phase not found');
    return rows[0];
  }

  async deleteProfessional(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM professional_phases WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Academic Year / Professional phase deleted successfully' };
  }

  // ─── 8. GROUPS MASTER (BATCH SUB-GROUPS: A, B, C, D) ─────────────────────
  private isUUID(str?: string | null): boolean {
    if (!str) return false;
    return /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/.test(str);
  }

  private async ensureGroupTableColumns(slug: string) {
    const resolved = this.tenantSchemaService.resolveTenantSlug(slug);
    if (!resolved) return;
    await this.tenantSchemaService.ensureTableAndColumns(`tenant_${resolved}`, 'groups_master', [
      { name: 'group_type', ddl: "group_type VARCHAR(50) DEFAULT 'PRACTICAL'" },
      { name: 'subject_id', ddl: 'subject_id UUID' },
      { name: 'phase_id', ddl: 'phase_id UUID' },
      { name: 'semester', ddl: 'semester VARCHAR(50)' },
      { name: 'section_id', ddl: 'section_id UUID' },
    ]);
  }

  async listGroups(
    tenantSlug?: string,
    batchId?: string,
    departmentId?: string,
    user?: any,
    sectionId?: string,
    courseId?: string,
    semester?: string,
  ) {
    if (user && user.role && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) {
      tenantSlug = user.tenantSlug;
    }
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.ensureGroupTableColumns(slug);
    const colleges = await this.listColleges(user, slug).catch(() => []);
    const targetCollege = colleges.find(
      (c: any) =>
        c.slug === slug ||
        c.code === slug ||
        c.id === slug ||
        (slug === 'srms-cet-bareilly' && String(c.code || c.colg_cd) === '1') ||
        (slug === 'srms-ims' && String(c.code || c.colg_cd) === '11'),
    ) || colleges[0];
    const collegeId = targetCollege?.id || await this.getCollegeIdBySlug(slug);
    const collegeName = targetCollege?.name || '';
    const collegeCode = targetCollege?.code || (slug === 'srms-cet-bareilly' ? '1' : slug === 'srms-ims' ? '11' : '');

    let resolvedCourse: { id: string; code?: string; course_cd?: string } | null = null;
    if (courseId) {
      const cRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, course_cd FROM courses WHERE id::text = $1 OR code = $1 OR course_cd = $1 LIMIT 1`,
        [String(courseId).trim()],
      ).catch(() => []);
      resolvedCourse = cRows.length > 0 ? cRows[0] : null;
    }

    const resolvedBatchId = batchId
      ? (this.isUUID(batchId) ? batchId : await this.resolveBatchUuid(slug, batchId, resolvedCourse?.course_cd || resolvedCourse?.code, resolvedCourse?.id))
      : null;

    let resolvedDeptId: string | null = null;
    if (departmentId) {
      if (this.isUUID(departmentId)) {
        resolvedDeptId = departmentId;
      } else {
        const crsCd = resolvedCourse?.course_cd || resolvedCourse?.code || '';
        const dRows = crsCd
          ? await this.tenantSchemaService.queryInTenant(
              slug,
              `SELECT id FROM departments WHERE (code = $1 OR branch_cd = $1 OR name ILIKE $1) AND course_cd = $2 LIMIT 1`,
              [String(departmentId).trim(), crsCd],
            ).catch(() => [])
          : [];
        if (dRows.length > 0) {
          resolvedDeptId = dRows[0].id;
        } else {
          resolvedDeptId = await this.resolveDeptUuid(slug, departmentId);
        }
      }
    }

    const resolvedSecId = sectionId
      ? await this.resolveSectionUuid(slug, sectionId, {
          batchId: resolvedBatchId,
          courseId: resolvedCourse?.id || null,
          departmentId: resolvedDeptId,
          semester: semester || null,
        })
      : null;

    const params: any[] = [];
    let sql = `
      SELECT g.*, 
             b.code AS batch_code, b.year AS batch_year, b.course_cd AS batch_course_cd,
             c.code AS course_code, c.name AS course_name, c.course_cd AS course_cd,
             d.name AS department_name, d.code AS department_code,
             sub.name AS subject_name, sub.code AS subject_code,
             pp.name AS phase_name,
             sec.code AS section_code, sec.name AS section_name,
             COALESCE((SELECT COUNT(*) FROM student_group_members sgm WHERE sgm.group_id = g.id AND sgm.is_active = true), 0)::int AS member_count
      FROM groups_master g
      LEFT JOIN batches b ON b.id = g.batch_id
      LEFT JOIN courses c ON (c.id = g.course_id OR c.course_cd = b.course_cd OR c.code = b.course_cd)
      LEFT JOIN departments d ON d.id = g.department_id
      LEFT JOIN subjects sub ON sub.id = g.subject_id
      LEFT JOIN professional_phases pp ON pp.id = g.phase_id
      LEFT JOIN sections sec ON sec.id = g.section_id
      WHERE 1=1
    `;
    if (resolvedBatchId) {
      params.push(resolvedBatchId);
      sql += ` AND g.batch_id = $${params.length}`;
    }
    if (resolvedDeptId) {
      params.push(resolvedDeptId);
      sql += ` AND (g.department_id = $${params.length} OR g.department_id IS NULL)`;
    }
    if (sectionId) {
      if (resolvedSecId) {
        params.push(resolvedSecId);
        params.push(String(sectionId).trim());
        sql += ` AND g.is_active = true AND (g.section_id = $${params.length - 1} OR sec.id = $${params.length - 1} OR sec.code = $${params.length})`;
      } else {
        params.push(String(sectionId).trim());
        sql += ` AND g.is_active = true AND (sec.code = $${params.length} OR g.section_id::text = $${params.length})`;
      }
    }
    if (semester) {
      const semTrim = semester.trim();
      params.push(semTrim);
      const semIdx = params.length;
      const isProfSem = semTrim.toLowerCase().includes('professional') || semTrim.toLowerCase().includes('phase');
      const numMatch = !isProfSem ? semTrim.match(/(\d+)/) : null;
      if (numMatch) {
        params.push(numMatch[1]);
        sql += ` AND (LOWER(TRIM(COALESCE(g.semester, ''))) = LOWER(TRIM($${semIdx})) OR regexp_replace(COALESCE(g.semester, ''), '\\D', '', 'g') = $${semIdx + 1})`;
      } else {
        sql += ` AND LOWER(TRIM(COALESCE(g.semester, ''))) = LOWER(TRIM($${semIdx}))`;
      }
    }
    sql += ` ORDER BY g.code ASC, g.name ASC`;

    const rows = await this.tenantSchemaService.queryInTenant(slug, sql, params).catch(async () => {
      return this.tenantSchemaService.queryInTenant(slug, `
        SELECT g.*, 
               b.code AS batch_code, b.year AS batch_year, b.course_cd AS batch_course_cd,
               c.code AS course_code, c.name AS course_name, c.course_cd AS course_cd,
               d.name AS department_name, d.code AS department_code,
               sec.code AS section_code, sec.name AS section_name
        FROM groups_master g
        LEFT JOIN batches b ON b.id = g.batch_id
        LEFT JOIN courses c ON (c.id = g.course_id OR c.course_cd = b.course_cd OR c.code = b.course_cd)
        LEFT JOIN departments d ON d.id = g.department_id
        LEFT JOIN sections sec ON sec.id = g.section_id
        ORDER BY g.code ASC, g.name ASC
      `, []);
    });
    return rows.map(r => ({
      ...r,
      college_id: collegeId || r.college_id,
      college_name: collegeName || r.college_name || '',
      college_code: collegeCode || '',
      college_slug: slug,
    }));
  }

  private async resolveBatchUuid(slug: string, batchRef?: string | null, courseCd?: string | null, courseId?: string | null): Promise<string | null> {
    if (!batchRef) return null;
    if (this.isUUID(batchRef)) return batchRef;
    const refStr = String(batchRef).trim();
    if (courseCd || courseId) {
      const scoped = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM batches WHERE (code = $1 OR batch_cd = $1 OR year::text = $1) AND (course_cd = $2 OR course_id::text = $3) LIMIT 1`,
        [refStr, courseCd || '', courseId || ''],
      ).catch(async () => {
        return this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id FROM batches WHERE (code = $1 OR year::text = $1) AND course_cd = $2 LIMIT 1`,
          [refStr, courseCd || ''],
        ).catch(() => []);
      });
      if (scoped.length > 0) return scoped[0].id;
    }
    const bRows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT id FROM batches WHERE code = $1 OR batch_cd = $1 OR year::text = $1 LIMIT 1`,
      [refStr],
    ).catch(async () => {
      return this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM batches WHERE code = $1 OR year::text = $1 LIMIT 1`,
        [refStr],
      ).catch(() => []);
    });
    return bRows.length > 0 ? bRows[0].id : null;
  }

  private async resolveDeptUuid(slug: string, deptRef?: string | null): Promise<string | null> {
    if (!deptRef) return null;
    if (this.isUUID(deptRef)) return deptRef;
    const dRows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT id FROM departments WHERE code = $1 OR branch_cd = $1 OR name ILIKE $1 LIMIT 1`,
      [String(deptRef)],
    ).catch(async () => {
      return this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM departments WHERE code = $1 OR name ILIKE $1 LIMIT 1`,
        [String(deptRef)],
      ).catch(() => []);
    });
    return dRows.length > 0 ? dRows[0].id : null;
  }

  private async resolveSectionUuid(
    slug: string,
    sectionRef?: string | null,
    scope?: { batchId?: string | null; courseId?: string | null; departmentId?: string | null; semester?: string | null },
  ): Promise<string | null> {
    if (!sectionRef) return null;
    if (this.isUUID(sectionRef)) return sectionRef;
    const refStr = String(sectionRef).trim();
    const numVal = /^\d+$/.test(refStr) ? Number(refStr) : 0;
    const legacyAlpha = numVal >= 1 && numVal <= 10 ? String.fromCharCode(64 + numVal) : '';
    const params: any[] = [refStr, legacyAlpha];
    let sql = `SELECT id FROM sections WHERE (code = $1 OR ($2 <> '' AND UPPER(code) = $2) OR name ILIKE $1) AND is_active = true`;
    if (scope?.batchId) {
      params.push(scope.batchId);
      sql += ` AND batch_id = $${params.length}`;
    }
    if (scope?.courseId) {
      params.push(scope.courseId);
      sql += ` AND course_id = $${params.length}`;
    }
    if (scope?.departmentId) {
      params.push(scope.departmentId);
      sql += ` AND department_id = $${params.length}`;
    }
    if (scope?.semester) {
      params.push(scope.semester);
      sql += ` AND LOWER(TRIM(semester)) = LOWER(TRIM($${params.length}))`;
    }
    sql += ` ORDER BY (CASE WHEN code = $1 THEN 0 ELSE 1 END), created_at DESC LIMIT 1`;
    const rows = await this.tenantSchemaService.queryInTenant(slug, sql, params).catch(() => []);
    if (rows.length > 0) return rows[0].id;

    if (scope?.batchId) {
      const fb = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM sections WHERE (code = $1 OR ($3 <> '' AND UPPER(code) = $3) OR name ILIKE $1) AND batch_id = $2 AND is_active = true ORDER BY (CASE WHEN code = $1 THEN 0 ELSE 1 END), created_at DESC LIMIT 1`,
        [refStr, scope.batchId, legacyAlpha],
      ).catch(() => []);
      if (fb.length > 0) return fb[0].id;
    }
    return null;
  }

  async createGroup(dto: CreateGroupDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const validBatchId = await this.resolveBatchUuid(slug, dto.batchId);
    const validDeptId = await this.resolveDeptUuid(slug, dto.departmentId);

    let validCourseId = this.isUUID(dto.courseId) ? dto.courseId : null;
    if (!validCourseId && dto.courseId) {
      const cRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM courses WHERE code = $1 OR course_cd = $1 LIMIT 1`,
        [String(dto.courseId)],
      ).catch(() => []);
      if (cRows.length > 0) validCourseId = cRows[0].id;
    }

    let validSubjectId = this.isUUID(dto.subjectId || dto.subject_id) ? (dto.subjectId || dto.subject_id) : null;
    if (!validSubjectId && (dto.subjectId || dto.subject_id)) {
      const sRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM subjects WHERE code = $1 OR sub_cd = $1 OR name ILIKE $1 LIMIT 1`,
        [String(dto.subjectId || dto.subject_id)],
      ).catch(() => []);
      if (sRows.length > 0) validSubjectId = sRows[0].id;
    }

    const validPhaseId = this.isUUID(dto.phaseId || dto.phase_id) ? (dto.phaseId || dto.phase_id) : null;
    const semester = dto.semester || dto.sem_cd || null;
    const validSectionId = await this.resolveSectionUuid(slug, dto.sectionId || dto.section_id, {
      batchId: validBatchId,
      courseId: validCourseId,
      departmentId: validDeptId,
      semester,
    });
    if (!validSectionId) {
      throw new BadRequestException(
        'Section is required. Please select a linked Section from Section Master before saving a Student Group.',
      );
    }
    const validCollegeId = this.isUUID(dto.collegeId) ? dto.collegeId : null;
    const groupType = dto.groupType || dto.group_type || 'PRACTICAL';

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO groups_master (code, name, college_id, course_id, batch_id, department_id, subject_id, phase_id, section_id, semester, group_type, capacity, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, true)
       RETURNING *`,
      [dto.code.toUpperCase(), dto.name, validCollegeId, validCourseId, validBatchId, validDeptId, validSubjectId, validPhaseId, validSectionId, semester, groupType, dto.capacity || 50],
    ).catch(async () => {
      return this.tenantSchemaService.queryInTenant(
        slug,
        `INSERT INTO groups_master (code, name, college_id, course_id, batch_id, department_id, subject_id, group_type, capacity, is_active)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true)
         RETURNING *`,
        [dto.code.toUpperCase(), dto.name, validCollegeId, validCourseId, validBatchId, validDeptId, validSubjectId, groupType, dto.capacity || 50],
      ).catch(async () => {
        return this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO groups_master (code, name, college_id, course_id, batch_id, department_id, capacity, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, true)
           RETURNING *`,
          [dto.code.toUpperCase(), dto.name, validCollegeId, validCourseId, validBatchId, validDeptId, dto.capacity || 50],
        );
      });
    });

    const createdGroup = rows[0];
    let assignedCount = 0;
    if (createdGroup && dto.studentIds && dto.studentIds.length > 0) {
      const assignRes = await this.assignGroupMembers(
        createdGroup.id,
        { studentIds: dto.studentIds, groupType },
        slug,
      ).catch(() => ({ assignedCount: 0 }));
      assignedCount = assignRes?.assignedCount || 0;
    }

    return { ...createdGroup, assignedCount };
  }

  async updateGroup(id: string, dto: UpdateGroupDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const validBatchId = dto.batchId !== undefined ? await this.resolveBatchUuid(slug, dto.batchId) : undefined;
    const validDeptId = dto.departmentId !== undefined ? await this.resolveDeptUuid(slug, dto.departmentId) : undefined;

    let validCourseId = dto.courseId !== undefined ? (this.isUUID(dto.courseId) ? dto.courseId : null) : undefined;
    if (dto.courseId && !validCourseId) {
      const cRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM courses WHERE code = $1 OR course_cd = $1 LIMIT 1`,
        [String(dto.courseId)],
      ).catch(() => []);
      if (cRows.length > 0) validCourseId = cRows[0].id;
    }

    const hasSubjectField = dto.subjectId !== undefined || dto.subject_id !== undefined;
    const rawSubRef = dto.subjectId !== undefined ? dto.subjectId : dto.subject_id;
    let validSubjectId: string | null | undefined = hasSubjectField ? (this.isUUID(rawSubRef) ? rawSubRef : null) : undefined;
    if (rawSubRef && !validSubjectId) {
      const sRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM subjects WHERE code = $1 OR sub_cd = $1 OR name ILIKE $1 LIMIT 1`,
        [String(rawSubRef)],
      ).catch(() => []);
      if (sRows.length > 0) validSubjectId = sRows[0].id;
    }

    const validPhaseId = dto.phaseId !== undefined ? (this.isUUID(dto.phaseId) ? dto.phaseId : null) : undefined;
    const semester = dto.semester !== undefined ? dto.semester : undefined;
    const hasSectionField = dto.sectionId !== undefined || dto.section_id !== undefined;
    const rawSectionRef = dto.sectionId !== undefined ? dto.sectionId : dto.section_id;
    const validSectionId = hasSectionField
      ? await this.resolveSectionUuid(slug, rawSectionRef, {
          batchId: validBatchId ?? undefined,
          courseId: validCourseId ?? undefined,
          departmentId: validDeptId ?? undefined,
          semester: semester ?? undefined,
        })
      : undefined;
    if (hasSectionField && !validSectionId) {
      throw new BadRequestException(
        'A valid linked Section from Section Master is required for Student Group Master.',
      );
    }
    const groupType = dto.groupType || dto.group_type;

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE groups_master
       SET code = COALESCE($1, code),
           name = COALESCE($2, name),
           course_id = CASE WHEN $13::boolean THEN $3 ELSE course_id END,
           batch_id = CASE WHEN $14::boolean THEN $4 ELSE batch_id END,
           department_id = CASE WHEN $15::boolean THEN $5 ELSE department_id END,
           subject_id = CASE WHEN $16::boolean THEN $6 ELSE subject_id END,
           phase_id = CASE WHEN $17::boolean THEN $7 ELSE phase_id END,
           section_id = CASE WHEN $18::boolean THEN $19::uuid ELSE section_id END,
           semester = COALESCE($8, semester),
           group_type = COALESCE($9, group_type),
           capacity = COALESCE($10, capacity),
           is_active = COALESCE($11, is_active)
       WHERE id = $12
       RETURNING *`,
      [
        dto.code ? dto.code.toUpperCase() : undefined,
        dto.name,
        validCourseId ?? null,
        validBatchId ?? null,
        validDeptId ?? null,
        validSubjectId ?? null,
        validPhaseId ?? null,
        semester,
        groupType,
        dto.capacity,
        dto.isActive,
        id,
        dto.courseId !== undefined,
        dto.batchId !== undefined,
        dto.departmentId !== undefined,
        hasSubjectField,
        dto.phaseId !== undefined,
        hasSectionField,
        validSectionId ?? null,
      ],
    ).catch(async () => {
      return this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE groups_master
         SET code = COALESCE($1, code),
             name = COALESCE($2, name),
             course_id = COALESCE($3, course_id),
             batch_id = COALESCE($4, batch_id),
             department_id = COALESCE($5, department_id),
             capacity = COALESCE($6, capacity),
             is_active = COALESCE($7, is_active)
         WHERE id = $8
         RETURNING *`,
        [dto.code ? dto.code.toUpperCase() : undefined, dto.name, validCourseId, validBatchId, validDeptId, dto.capacity, dto.isActive, id],
      );
    });
    if (rows.length === 0) throw new NotFoundException('Group not found');

    const updatedGroup = rows[0];
    if (dto.studentIds !== undefined) {
      if (dto.replaceMembers) {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `DELETE FROM student_group_members WHERE group_id = $1`,
          [id],
        ).catch(() => {});
      }
      if (dto.studentIds.length > 0) {
        await this.assignGroupMembers(
          id,
          { studentIds: dto.studentIds, groupType: groupType || updatedGroup.group_type || 'PRACTICAL' },
          slug,
        ).catch(() => {});
      }
    }

    return updatedGroup;
  }

  async deleteGroup(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM student_group_members WHERE group_id = $1`,
      [id],
    ).catch(() => {});

    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM groups_master WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Group deleted successfully' };
  }

  // ─── 8b. STUDENT GROUP MEMBERS ALLOCATION ─────────────────────────────────
  async getGroupMembers(groupId: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT sgm.id AS membership_id,
              sgm.student_id,
              sgm.group_id,
              sgm.group_type,
              sgm.from_date,
              sgm.to_date,
              sgm.is_active,
              s.name AS student_name,
              s.rollno,
              s.registration_no,
              s.batch_cd,
              s.course_cd,
              s.photo_url
       FROM student_group_members sgm
       JOIN students s ON s.id = sgm.student_id
       WHERE sgm.group_id = $1 AND sgm.is_active = true
       ORDER BY s.rollno ASC, s.name ASC`,
      [groupId],
    ).catch(() => []);
    return rows;
  }

  async assignGroupMembers(groupId: string, dto: AssignGroupMembersDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);

    const grpRows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT * FROM groups_master WHERE id = $1 LIMIT 1`,
      [groupId],
    ).catch(() => []);
    if (!grpRows.length) throw new NotFoundException('Group not found');
    const group = grpRows[0];
    const groupType = dto.groupType || group.group_type || 'PRACTICAL';

    let studentUuids: string[] = [];

    // 1. Direct studentIds provided
    if (dto.studentIds && dto.studentIds.length > 0) {
      const validUuids = dto.studentIds.filter(id => this.isUUID(id));
      const nonUuids = dto.studentIds.filter(id => !this.isUUID(id));
      if (nonUuids.length > 0) {
        const resolved = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id FROM students WHERE rollno = ANY($1) OR registration_no = ANY($1)`,
          [nonUuids],
        ).catch(() => []);
        studentUuids = [...validUuids, ...resolved.map((r: any) => r.id)];
      } else {
        studentUuids = validUuids;
      }
    }

    // 2. Roll number range provided (e.g., startRollNo: '1', endRollNo: '35')
    if (dto.startRollNo && dto.endRollNo) {
      const batchCond = group.batch_id
        ? `AND (s.batch_id::text = $3::text OR s.batch_cd::text = ANY(ARRAY[(SELECT code FROM batches WHERE id = $3 LIMIT 1), (SELECT year::text FROM batches WHERE id = $3 LIMIT 1)]))`
        : '';
      const params: any[] = [dto.startRollNo, dto.endRollNo];
      if (group.batch_id) params.push(group.batch_id);

      const rangeStudents = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT s.id FROM students s
         WHERE (
           (s.rollno ~ '^[0-9]+$' AND $1 ~ '^[0-9]+$' AND $2 ~ '^[0-9]+$' AND s.rollno::bigint BETWEEN $1::bigint AND $2::bigint)
           OR (s.rollno >= $1 AND s.rollno <= $2)
           OR (s.registration_no >= $1 AND s.registration_no <= $2)
         )
         ${batchCond}`,
        params,
      ).catch(() => []);
      const rangeIds = rangeStudents.map((r: any) => r.id);
      studentUuids = Array.from(new Set([...studentUuids, ...rangeIds]));
    }

    if (studentUuids.length === 0) {
      return { success: false, message: 'No matching students found to assign', assignedCount: 0 };
    }

    // 2b. Enforce uniqueness for sub-groups (A–P) only: Group ALL is an umbrella batch group
    // and never conflicts with sub-groups A–P (and vice versa).
    const currentGroupCode = String(group.code || '').trim().toUpperCase();
    const isAllGroup = currentGroupCode === 'ALL';
    const conflictRows = isAllGroup
      ? []
      : await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT DISTINCT sgm.student_id
           FROM student_group_members sgm
           JOIN groups_master g ON g.id = sgm.group_id
           WHERE sgm.student_id = ANY($1::uuid[])
             AND sgm.is_active = true
             AND g.id <> $2::uuid
             AND UPPER(COALESCE(g.code, '')) <> 'ALL'
             AND UPPER(COALESCE(sgm.group_type, g.group_type, 'PRACTICAL')) = UPPER($3)
             AND (
               ($4::uuid IS NOT NULL AND g.subject_id = $4::uuid)
               OR ($4::uuid IS NULL AND g.subject_id IS NULL)
             )`,
          [studentUuids, groupId, groupType, group.subject_id || null],
        ).catch(() => []);

    const conflictedIds = new Set(conflictRows.map((r: any) => String(r.student_id)));
    const eligibleUuids = studentUuids.filter((id) => !conflictedIds.has(String(id)));

    if (eligibleUuids.length === 0) {
      return {
        success: false,
        message: 'Selected student(s) are already allocated to another group for this Subject & Purpose Type',
        assignedCount: 0,
      };
    }

    // 3. Upsert student group memberships
    let assigned = 0;
    for (const stId of eligibleUuids) {
      await this.tenantSchemaService.queryInTenant(
        slug,
        `INSERT INTO student_group_members (student_id, group_id, group_type, from_date, to_date, is_active)
         VALUES ($1, $2, $3, $4, $5, true)
         ON CONFLICT (student_id, group_id) DO UPDATE
           SET group_type = EXCLUDED.group_type,
               from_date = COALESCE(EXCLUDED.from_date, student_group_members.from_date),
               to_date = COALESCE(EXCLUDED.to_date, student_group_members.to_date),
               is_active = true,
               updated_at = NOW()`,
        [stId, groupId, groupType, dto.fromDate || null, dto.toDate || null],
      ).catch(async () => {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `DELETE FROM student_group_members WHERE student_id = $1 AND group_id = $2`,
          [stId, groupId],
        ).catch(() => {});
        return this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO student_group_members (student_id, group_id, group_type, from_date, to_date, is_active)
           VALUES ($1, $2, $3, $4, $5, true)`,
          [stId, groupId, groupType, dto.fromDate || null, dto.toDate || null],
        );
      });
      assigned++;
    }

    return {
      success: true,
      message: `Successfully assigned ${assigned} student(s) to group ${group.name}`,
      assignedCount: assigned,
    };
  }

  async removeGroupMember(groupId: string, studentId: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM student_group_members WHERE group_id = $1 AND (student_id = $2 OR student_id::text = $2)`,
      [groupId, studentId],
    );
    return { success: true, message: 'Student removed from group successfully' };
  }

  async getBatchStudentsForGroupAllocation(
    batchId: string,
    tenantSlug?: string,
    subjectId?: string,
    groupType?: string,
    currentGroupId?: string,
    courseId?: string,
    departmentId?: string,
    groupCode?: string,
    sectionId?: string,
  ) {
    const slug = await this.resolveTenantSlug(tenantSlug);

    // Resolve batch identifiers safely (id, code, batch_cd, year) across SRMS & standalone schemas
    const bMeta = batchId
      ? await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id::text, code, COALESCE(batch_cd, code) AS batch_cd, year::text AS year FROM batches WHERE id::text = $1 OR code = $1 OR batch_cd = $1 OR year::text = $1 LIMIT 1`,
          [batchId],
        ).catch(async () => {
          return this.tenantSchemaService.queryInTenant(
            slug,
            `SELECT id::text, code, code AS batch_cd, year::text AS year FROM batches WHERE id::text = $1 OR code = $1 OR year::text = $1 LIMIT 1`,
            [batchId],
          ).catch(() => []);
        })
      : [];

    const batchKeys = Array.from(
      new Set(
        [batchId, bMeta[0]?.id, bMeta[0]?.code, bMeta[0]?.batch_cd, bMeta[0]?.year]
          .filter(Boolean)
          .map((v) => String(v).trim()),
      ),
    );

    // Resolve optional course keys
    let courseKeys: string[] = [];
    if (courseId && courseId !== 'all') {
      const cMeta = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id::text, code, course_cd, name FROM courses WHERE id::text = $1 OR code = $1 OR course_cd = $1 LIMIT 1`,
        [courseId],
      ).catch(() => []);
      courseKeys = Array.from(
        new Set(
          [courseId, cMeta[0]?.id, cMeta[0]?.code, cMeta[0]?.course_cd, cMeta[0]?.name]
            .filter(Boolean)
            .map((v) => String(v).trim()),
        ),
      );
    }

    // Resolve optional department/branch keys
    let deptKeys: string[] = [];
    if (departmentId && departmentId !== 'all') {
      const dMeta = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id::text, code, COALESCE(branch_cd, code) AS branch_cd, name FROM departments WHERE id::text = $1 OR code = $1 OR branch_cd = $1 OR name ILIKE $1 LIMIT 1`,
        [departmentId],
      ).catch(async () => {
        return this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id::text, code, code AS branch_cd, name FROM departments WHERE id::text = $1 OR code = $1 OR name ILIKE $1 LIMIT 1`,
          [departmentId],
        ).catch(() => []);
      });
      deptKeys = Array.from(
        new Set(
          [departmentId, dMeta[0]?.id, dMeta[0]?.code, dMeta[0]?.branch_cd, dMeta[0]?.name]
            .filter(Boolean)
            .map((v) => String(v).trim()),
        ),
      );
    }

    const params: any[] = [batchKeys];
    let extraWhere = '';

    if (courseKeys.length > 0) {
      params.push(courseKeys);
      const cIdx = params.length;
      extraWhere += ` AND (
        s.course_cd::text = ANY($${cIdx}::text[])
        OR sa.course_id::text = ANY($${cIdx}::text[])
        OR sa.course_code::text = ANY($${cIdx}::text[])
        OR (s.course_cd IS NULL AND sa.course_code IS NULL)
      )`;
    }

    if (deptKeys.length > 0) {
      params.push(deptKeys);
      const dIdx = params.length;
      extraWhere += ` AND (
        s.department_id::text = ANY($${dIdx}::text[])
        OR s.branch_id::text = ANY($${dIdx}::text[])
        OR sa.branch_id::text = ANY($${dIdx}::text[])
        OR sa.branch_code::text = ANY($${dIdx}::text[])
        OR sa.branch_name::text = ANY($${dIdx}::text[])
        OR (s.department_id IS NULL AND (s.branch_id IS NULL OR s.branch_id = '') AND sa.branch_id IS NULL AND sa.branch_code IS NULL)
      )`;
    }

    // Filter by sectionId when provided — avoids returning all 250 students (both sections) instead of 125 for one section
    if (sectionId && sectionId !== '' && sectionId !== '0' && sectionId !== 'all') {
      const secMeta = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id::text, code, COALESCE(name, code) AS name FROM sections WHERE id::text = $1 OR code = $1 LIMIT 1`,
        [sectionId],
      ).catch(() => []);
      if (secMeta.length > 0) {
        const secKeys = Array.from(new Set([sectionId, secMeta[0]?.id, secMeta[0]?.code].filter(Boolean).map((v) => String(v).trim())));
        params.push(secKeys);
        const secIdx = params.length;
        extraWhere += ` AND (
          sa.section_id::text = ANY($${secIdx}::text[])
          OR sa.section_code = ANY($${secIdx}::text[])
          OR sa.section = ANY($${secIdx}::text[])
          OR s.section_id::text = ANY($${secIdx}::text[])
          OR s.section_code = ANY($${secIdx}::text[])
        )`;
      }
    }

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `WITH matched_students AS (
         SELECT DISTINCT ON (COALESCE(NULLIF(TRIM(s.registration_no), ''), NULLIF(TRIM(s.rollno), ''), s.id::text))
                s.id, s.name, s.rollno, s.registration_no, s.batch_cd, s.course_cd,
                COALESCE(
                  sa.branch_code,
                  (SELECT COALESCE(d.code, d.branch_cd) FROM departments d WHERE (d.id::text = s.department_id::text OR ((d.code::text = s.branch_id::text OR d.branch_cd::text = s.branch_id::text) AND (d.course_cd IS NULL OR d.course_cd::text = s.course_cd::text))) LIMIT 1),
                  s.branch_id
                ) AS branch_code,
                COALESCE(
                  sa.branch_name,
                  (SELECT d.name FROM departments d WHERE (d.id::text = s.department_id::text OR ((d.code::text = s.branch_id::text OR d.branch_cd::text = s.branch_id::text) AND (d.course_cd IS NULL OR d.course_cd::text = s.course_cd::text))) LIMIT 1)
                ) AS department_name
         FROM students s
         LEFT JOIN student_admissions sa ON sa.student_id::text = s.id::text
         WHERE (
           s.batch_id::text = ANY($1::text[])
           OR s.batch_cd::text = ANY($1::text[])
           OR sa.batch_id::text = ANY($1::text[])
           OR sa.batch_code::text = ANY($1::text[])
         )
         ${extraWhere}
         ORDER BY COALESCE(NULLIF(TRIM(s.registration_no), ''), NULLIF(TRIM(s.rollno), ''), s.id::text), s.id DESC
       )
       SELECT ms.id, ms.name, ms.rollno, ms.registration_no, ms.batch_cd, ms.course_cd,
              ms.branch_code, ms.department_name,
              COALESCE(
                json_agg(
                  json_build_object(
                    'group_id', g.id,
                    'group_code', g.code,
                    'group_name', g.name,
                    'group_type', sgm.group_type,
                    'subject_id', g.subject_id
                  )
                ) FILTER (WHERE g.id IS NOT NULL AND sgm.is_active = true),
                '[]'::json
              ) AS active_groups
       FROM matched_students ms
       LEFT JOIN student_group_members sgm ON sgm.student_id = ms.id AND sgm.is_active = true
       LEFT JOIN groups_master g ON g.id = sgm.group_id
       GROUP BY ms.id, ms.name, ms.rollno, ms.registration_no, ms.batch_cd, ms.course_cd, ms.branch_code, ms.department_name
       ORDER BY ms.rollno ASC, ms.name ASC`,
      params,
    ).catch(async () => {
      // Fallback query if student_admissions or departments.branch_cd is missing
      return this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT s.id, s.name, s.rollno, s.registration_no, s.batch_cd, s.course_cd,
                COALESCE(
                  json_agg(
                    json_build_object(
                      'group_id', g.id,
                      'group_code', g.code,
                      'group_name', g.name,
                      'group_type', sgm.group_type,
                      'subject_id', g.subject_id
                    )
                  ) FILTER (WHERE g.id IS NOT NULL AND sgm.is_active = true),
                  '[]'::json
                ) AS active_groups
         FROM students s
         LEFT JOIN student_group_members sgm ON sgm.student_id = s.id AND sgm.is_active = true
         LEFT JOIN groups_master g ON g.id = sgm.group_id
         WHERE (s.batch_id::text = ANY($1::text[]) OR s.batch_cd::text = ANY($1::text[]))
         GROUP BY s.id, s.name, s.rollno, s.registration_no, s.batch_cd, s.course_cd
         ORDER BY s.rollno ASC, s.name ASC`,
        [batchKeys],
      ).catch(() => []);
    });

    return rows.map((st: any) => {
      const activeGrps = Array.isArray(st.active_groups) ? st.active_groups : [];
      const targetSubId = subjectId ? String(subjectId).trim() : '';
      const targetGrpType = (groupType || 'PRACTICAL').toUpperCase();
      const targetIsAll = String(groupCode || '').trim().toUpperCase() === 'ALL';

      const isInCurrentGroup = currentGroupId
        ? activeGrps.some((ag: any) => String(ag.group_id) === String(currentGroupId))
        : false;

      // Group ALL never blocks creating sub-groups (A–P), and sub-groups never block Group ALL.
      const conflictingGroup = targetIsAll
        ? undefined
        : activeGrps.find((ag: any) => {
            if (currentGroupId && String(ag.group_id) === String(currentGroupId)) return false;
            if (String(ag.group_code || '').trim().toUpperCase() === 'ALL') return false;
            if (String(ag.group_type || 'PRACTICAL').toUpperCase() !== targetGrpType) return false;
            if (targetSubId) {
              return ag.subject_id && String(ag.subject_id) === targetSubId;
            }
            // When selecting All Subjects / General, exclude students already in another General sub-group of the same purpose type
            return !ag.subject_id;
          });

      return {
        ...st,
        is_in_current_group: isInCurrentGroup,
        is_assigned_to_same_subject: !!conflictingGroup,
        already_assigned_group_code: conflictingGroup ? conflictingGroup.group_code : null,
        already_assigned_group_name: conflictingGroup ? conflictingGroup.group_name : null,
      };
    });
  }


    // ─── 9. RESIDENCIES MASTER (HOSTEL / RESIDENCY CATEGORIES) ────────────────
  private async ensureResidencyTable(slug: string) {
    await this.tenantSchemaService.queryInTenant(
      slug,
      `CREATE TABLE IF NOT EXISTS residency_categories (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        college_id VARCHAR(100),
        college_code VARCHAR(50),
        college_slug VARCHAR(100),
        course_id VARCHAR(100),
        course_code VARCHAR(50),
        course_name VARCHAR(255),
        residency_type VARCHAR(100) DEFAULT 'Hosteller',
        category_name VARCHAR(255) NOT NULL,
        block_wing VARCHAR(100),
        total_capacity INT DEFAULT 100,
        allocated_count INT DEFAULT 0,
        monthly_fee NUMERIC(10, 2) DEFAULT 0,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
      );`,
    );
  }

  async listResidencies(tenantSlug?: string, user?: any) {
    if (user && user.role && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) {
      tenantSlug = user.tenantSlug;
    }
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.ensureResidencyTable(slug);
    const collegeId = await this.getCollegeIdBySlug(slug);
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT * FROM residency_categories ORDER BY category_name ASC`,
    );
    return rows.map(r => ({
      ...r,
      college_id: r.college_id || collegeId,
      college_slug: slug,
    }));
  }

  async createResidency(dto: CreateResidencyDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.ensureResidencyTable(slug);
    const collegeId = await this.getCollegeIdBySlug(slug);

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO residency_categories (college_id, college_slug, course_id, residency_type, category_name, block_wing, total_capacity, allocated_count, monthly_fee, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true)
       RETURNING *`,
      [
        dto.collegeId || collegeId,
        slug,
        dto.courseId || null,
        dto.residencyType || 'Hosteller',
        dto.categoryName,
        dto.blockWing || null,
        dto.totalCapacity || 100,
        dto.allocatedCount || 0,
        dto.monthlyFee || 0,
      ],
    );
    return rows[0];
  }

  async updateResidency(id: string, dto: UpdateResidencyDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.ensureResidencyTable(slug);

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE residency_categories
       SET residency_type = COALESCE($1, residency_type),
           category_name = COALESCE($2, category_name),
           block_wing = COALESCE($3, block_wing),
           total_capacity = COALESCE($4, total_capacity),
           allocated_count = COALESCE($5, allocated_count),
           monthly_fee = COALESCE($6, monthly_fee),
           is_active = COALESCE($7, is_active),
           updated_at = NOW()
       WHERE id = $8
       RETURNING *`,
      [
        dto.residencyType,
        dto.categoryName,
        dto.blockWing,
        dto.totalCapacity,
        dto.allocatedCount,
        dto.monthlyFee,
        dto.isActive,
        id,
      ],
    );
    if (rows.length === 0) throw new NotFoundException('Residency Category not found');
    return rows[0];
  }

  async deleteResidency(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.ensureResidencyTable(slug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM residency_categories WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Residency Category deleted successfully' };
  }

  /**
   * 10. HOD SCOPE LINKER
   * Fetches HOD users, colleges, courses, and departments for a tenant.
   */
  async getHodScopes(
    effectiveTenant?: string,
    user?: any,
    collegeId?: string,
    colgCd?: string,
    includeAllFaculty = false,
  ) {
    const ctx = await this.resolveTenantContext(user, effectiveTenant);
    if (!ctx) {
      throw new BadRequestException('Invalid tenant context for HOD scope');
    }
    const slug = ctx.tenantSlug;
    const schema = `tenant_${slug}`;

    await Promise.all([
      this.tenantSchemaService.ensureTableAndColumns(schema, 'departments', [
        { name: 'colg_cd', ddl: 'colg_cd VARCHAR(50)' },
        { name: 'course_name', ddl: 'course_name VARCHAR(200)' },
      ]),
      this.tenantSchemaService.ensureTableAndColumns(schema, 'courses', [
        { name: 'colg_cd', ddl: 'colg_cd VARCHAR(50)' },
        { name: 'course_cd', ddl: 'course_cd VARCHAR(50)' },
      ]),
      this.tenantSchemaService.ensureTableAndColumns(schema, 'faculty', [
        { name: 'colg_cd', ddl: 'colg_cd VARCHAR(50)' },
        { name: 'college_id', ddl: 'college_id VARCHAR(100)' },
        { name: 'college_code', ddl: 'college_code VARCHAR(50)' },
      ]),
    ]);

    // 0. Fetch Colleges available for this tenant / user
    const colleges = await this.listColleges(user, slug).catch(() => []);

    // 1. Fetch HOD users (or include faculty if requested)
    const roleFilter = includeAllFaculty
      ? `WHERE u.role ILIKE '%hod%'
         OR u.assigned_roles ILIKE '%hod%'
         OR u.role ILIKE '%faculty%'
         OR u.assigned_roles ILIKE '%faculty%'
         OR u.role ILIKE '%teacher%'
         OR u.role ILIKE '%professor%'
         OR f.id IS NOT NULL
         OR u.id::text IN (
           SELECT DISTINCT hod_user_id::text 
           FROM "${schema}".departments 
           WHERE hod_user_id IS NOT NULL
         )`
      : `WHERE u.role ILIKE '%hod%'
         OR u.assigned_roles ILIKE '%hod%'
         OR f.designation ILIKE '%hod%'
         OR f.designation ILIKE '%head of department%'
         OR u.id::text IN (
           SELECT DISTINCT hod_user_id::text 
           FROM "${schema}".departments 
           WHERE hod_user_id IS NOT NULL
         )`;

    const hodQuery = `
      SELECT DISTINCT ON (u.id)
        u.id,
        COALESCE(NULLIF(f.name, ''), NULLIF(u.name, ''), 'Staff Member') AS name,
        u.email,
        u.role,
        u.assigned_roles,
        f.emp_id,
        f.designation,
        COALESCE(f.colg_cd, f.college_code) AS colg_cd,
        f.college_id,
        COALESCE(f.college_code, f.colg_cd) AS college_code
      FROM "${schema}".users u
      LEFT JOIN "${schema}".faculty f ON f.user_id::text = u.id::text OR LOWER(f.email) = LOWER(u.email) OR f.id::text = u.id::text
      ${roleFilter}
      ORDER BY u.id, name ASC
    `;
    const hodRows = await this.ds.query(hodQuery).catch(() => []);

    // 2. Fetch all courses
    const coursesQuery = `
      SELECT id, name, code, course_cd, colg_cd
      FROM "${schema}".courses
      WHERE is_active = true OR is_active IS NULL
      ORDER BY CAST(NULLIF(regexp_replace(COALESCE(course_cd, code), '\\D', '', 'g'), '') AS INTEGER) ASC NULLS LAST, name ASC
    `;
    const courseRows = await this.ds.query(coursesQuery).catch(() => []);

    // 3. Fetch all departments with course names and HOD info
    const deptQuery = `
      SELECT 
        d.id,
        d.name,
        d.code,
        d.branch_cd,
        d.course_cd,
        d.colg_cd,
        COALESCE(c.name, d.course_name, 'General / Other') AS course_name,
        d.hod_user_id,
        u.name AS hod_name,
        u.email AS hod_email
      FROM "${schema}".departments d
      LEFT JOIN "${schema}".courses c ON c.course_cd = d.course_cd OR c.code = d.course_cd
      LEFT JOIN "${schema}".users u ON u.id::text = d.hod_user_id::text
      ORDER BY 
        COALESCE(c.name, 'ZZZ') ASC,
        CAST(NULLIF(regexp_replace(COALESCE(d.branch_cd, d.code), '\\D', '', 'g'), '') AS INTEGER) ASC NULLS LAST,
        d.name ASC
    `;
    const deptRows = await this.ds.query(deptQuery).catch(() => []);

    // Build HOD summary metrics
    const hods = hodRows.map((h: any) => {
      const linkedDepts = deptRows.filter((d: any) => String(d.hod_user_id) === String(h.id));
      return {
        ...h,
        linkedDepartmentCount: linkedDepts.length,
        linkedDepartments: linkedDepts.map((d: any) => ({
          id: d.id,
          name: d.name,
          code: d.code,
          branch_cd: d.branch_cd,
          course_cd: d.course_cd,
          course_name: d.course_name,
          colg_cd: d.colg_cd,
        })),
      };
    });

    return {
      success: true,
      tenant: slug,
      colleges,
      hods,
      courses: courseRows,
      departments: deptRows,
    };
  }

  /**
   * Updates HOD scope linking for a specific HOD user across departments.
   */
  async updateHodScope(dto: UpdateHodScopeDto, effectiveTenant?: string, user?: any) {
    const ctx = await this.resolveTenantContext(user, effectiveTenant);
    if (!ctx) {
      throw new BadRequestException('Invalid tenant context for updating HOD scope');
    }
    const slug = ctx.tenantSlug;
    const schema = `tenant_${slug}`;

    const { hodUserId, departmentIds } = dto;
    if (!hodUserId) {
      throw new BadRequestException('hodUserId is required');
    }

    // Verify HOD user exists in tenant schema
    const checkUser = await this.ds.query(
      `SELECT id, name, email, role, assigned_roles FROM "${schema}".users WHERE id::text = $1 LIMIT 1`,
      [hodUserId],
    ).catch(() => []);

    if (checkUser.length === 0) {
      throw new NotFoundException(`HOD user with ID ${hodUserId} not found in tenant ${slug}`);
    }

    const hod = checkUser[0];

    // Ensure user has HOD in assigned_roles or role
    const assignedRolesStr = hod.assigned_roles || '';
    const rolesList = assignedRolesStr.split(',').map((r: string) => r.trim().toUpperCase()).filter(Boolean);
    if (!rolesList.includes('HOD') && (hod.role || '').toUpperCase() !== 'HOD') {
      rolesList.push('HOD');
      await this.ds.query(
        `UPDATE "${schema}".users SET assigned_roles = $1 WHERE id::text = $2`,
        [rolesList.join(','), hodUserId],
      ).catch(() => {});
    }

    // Begin updates using transaction
    const runner = this.ds.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();

    try {
      if (!departmentIds || departmentIds.length === 0) {
        await runner.query(
          `UPDATE "${schema}".departments SET hod_user_id = NULL WHERE hod_user_id::text = $1`,
          [hodUserId],
        );
      } else {
        await runner.query(
          `UPDATE "${schema}".departments 
           SET hod_user_id = NULL 
           WHERE hod_user_id::text = $1 AND id::text != ALL($2::text[])`,
          [hodUserId, departmentIds],
        );

        await runner.query(
          `UPDATE "${schema}".departments 
           SET hod_user_id = $1 
           WHERE id::text = ANY($2::text[])`,
          [hodUserId, departmentIds],
        );
      }

      await runner.commitTransaction();
    } catch (err: any) {
      await runner.rollbackTransaction();
      this.logger.error(`Failed to update HOD scope for ${hodUserId}: ${err.message}`);
      throw new BadRequestException(`Failed to update HOD scope: ${err.message}`);
    } finally {
      await runner.release();
    }

    // Fetch updated linked departments
    const updatedLinked = await this.ds.query(
      `SELECT d.id, d.name, d.code, d.branch_cd, d.course_cd, COALESCE(c.name, d.course_name, 'General / Other') AS course_name
       FROM "${schema}".departments d
       LEFT JOIN "${schema}".courses c ON c.course_cd = d.course_cd OR c.code = d.course_cd
       WHERE d.hod_user_id::text = $1
       ORDER BY d.name ASC`,
      [hodUserId],
    ).catch(() => []);

    return {
      success: true,
      message: `HOD academic scope updated successfully. ${updatedLinked.length} department(s) linked to ${hod.name}.`,
      hodId: hodUserId,
      hodName: hod.name,
      linkedCount: updatedLinked.length,
      linkedDepartments: updatedLinked,
    };
  }

  // ─── 10. SECTIONS MASTER ──────────────────────────────────────────────────
  async listSections(
    batchId?: string,
    tenantSlug?: string,
    user?: any,
    courseId?: string,
    departmentId?: string,
    semester?: string,
    onlyLinked = false,
  ) {
    if (user && user.role && user.role !== UserRole.SUPER_ADMIN && user.tenantSlug) {
      tenantSlug = user.tenantSlug;
    }
    const slug = await this.resolveTenantSlug(tenantSlug);
    const colleges = await this.listColleges(user, slug).catch(() => []);
    const targetCollege = colleges.find(
      (c: any) =>
        c.slug === slug ||
        c.code === slug ||
        c.id === slug ||
        (slug === 'srms-cet-bareilly' && String(c.code || c.colg_cd) === '1') ||
        (slug === 'srms-ims' && String(c.code || c.colg_cd) === '11'),
    ) || colleges[0];
    const collegeId = targetCollege?.id || await this.getCollegeIdBySlug(slug);
    const collegeName = targetCollege?.name || '';
    const collegeCode = targetCollege?.code || (slug === 'srms-cet-bareilly' ? '1' : slug === 'srms-ims' ? '11' : '');

    // Ensure schema columns exist dynamically (catalog-checked, zero redundant ALTER locks)
    await this.ensureSectionColumns(slug);

    let resolvedCourse: { id: string; code?: string; course_cd?: string } | null = null;
    if (courseId) {
      const cRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, course_cd FROM courses WHERE id::text = $1 OR code = $1 OR course_cd = $1 LIMIT 1`,
        [String(courseId).trim()],
      ).catch(() => []);
      resolvedCourse = cRows.length > 0 ? cRows[0] : null;
      if (!resolvedCourse) return [];
    }

    let resolvedBatchId: string | null = null;
    if (batchId) {
      resolvedBatchId = await this.resolveBatchUuid(
        slug,
        batchId,
        resolvedCourse?.course_cd || resolvedCourse?.code,
        resolvedCourse?.id,
      );
      if (!resolvedBatchId) return [];
    }

    let resolvedDept: { id: string; code?: string; branch_cd?: string; name?: string } | null = null;
    if (departmentId) {
      const deptStr = String(departmentId).trim();
      const crsCd = resolvedCourse?.course_cd || resolvedCourse?.code || '';
      const dRows = crsCd && !this.isUUID(deptStr)
        ? await this.tenantSchemaService.queryInTenant(
            slug,
            `SELECT id, code, branch_cd, name FROM departments WHERE (id::text = $1 OR code = $1 OR branch_cd = $1 OR name ILIKE $1) ORDER BY (CASE WHEN course_cd = $2 THEN 0 ELSE 1 END) ASC LIMIT 1`,
            [deptStr, crsCd],
          ).catch(() => [])
        : await this.tenantSchemaService.queryInTenant(
            slug,
            `SELECT id, code, branch_cd, name FROM departments WHERE id::text = $1 OR code = $1 OR branch_cd = $1 OR name ILIKE $1 LIMIT 1`,
            [deptStr],
          ).catch(() => []);
      resolvedDept = dRows.length > 0 ? dRows[0] : null;
      if (!resolvedDept) return [];
    }

    const params: any[] = [];
    let sql = `
      SELECT s.*,
             b.code AS batch_code, b.year AS batch_year, b.course_cd AS batch_course_cd,
             c.code AS course_code, c.name AS course_name, c.course_cd AS course_cd,
             d.name AS department_name, d.code AS department_code,
             pp.name AS phase_name,
             COALESCE((SELECT COUNT(*) FROM groups_master gm WHERE gm.section_id = s.id AND gm.is_active = true), 0)::int AS group_count
      FROM sections s
      LEFT JOIN batches b ON b.id = s.batch_id
      LEFT JOIN courses c ON (c.id = s.course_id OR (s.course_id IS NULL AND (c.course_cd = b.course_cd OR c.code = b.course_cd)))
      LEFT JOIN departments d ON d.id = s.department_id
      LEFT JOIN professional_phases pp ON pp.id = s.phase_id
      WHERE 1=1
    `;
    if (onlyLinked) {
      sql += ` AND s.is_active = true AND s.department_id IS NOT NULL AND s.semester IS NOT NULL AND TRIM(s.semester) <> ''`;
    }
    if (resolvedBatchId) {
      params.push(resolvedBatchId);
      sql += ` AND s.batch_id = $${params.length}`;
    }
    if (resolvedCourse) {
      params.push(resolvedCourse.id);
      const idIdx = params.length;
      const crsCd = resolvedCourse.course_cd || resolvedCourse.code || '';
      if (crsCd) {
        params.push(crsCd);
        const cdIdx = params.length;
        sql += ` AND (s.course_id = $${idIdx} OR c.id = $${idIdx} OR c.course_cd = $${cdIdx} OR c.code = $${cdIdx} OR b.course_cd = $${cdIdx})`;
      } else {
        sql += ` AND (s.course_id = $${idIdx} OR c.id = $${idIdx})`;
      }
    }
    if (resolvedDept) {
      params.push(resolvedDept.id);
      const idIdx = params.length;
      const dCode = resolvedDept.branch_cd || resolvedDept.code || '';
      const dName = (resolvedDept.name || '').trim();
      if (dCode && dName) {
        params.push(dCode, dName);
        sql += ` AND (s.department_id = $${idIdx} OR (COALESCE(d.branch_cd, d.code) = $${idIdx + 1} AND LOWER(TRIM(d.name)) = LOWER($${idIdx + 2})))`;
      } else {
        sql += ` AND s.department_id = $${idIdx}`;
      }
    }
    if (semester) {
      const semTrim = semester.trim();
      params.push(semTrim);
      const semIdx = params.length;
      const isProfSem = semTrim.toLowerCase().includes('professional') || semTrim.toLowerCase().includes('phase');
      const numMatch = !isProfSem ? semTrim.match(/(\d+)/) : null;
      if (numMatch) {
        params.push(numMatch[1]);
        sql += ` AND (LOWER(TRIM(s.semester)) = LOWER(TRIM($${semIdx})) OR regexp_replace(COALESCE(s.semester, ''), '\\D', '', 'g') = $${semIdx + 1})`;
      } else {
        sql += ` AND LOWER(TRIM(s.semester)) = LOWER(TRIM($${semIdx}))`;
      }
    }
    sql += ` ORDER BY (CASE WHEN s.code ~ '^[0-9]+$' THEN s.code::int ELSE 999 END) ASC, s.code ASC, s.name ASC`;

    const rows = await this.tenantSchemaService.queryInTenant(slug, sql, params).catch(async () => {
      if (onlyLinked) return [];
      return this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT s.*, b.code AS batch_code, b.year AS batch_year FROM sections s LEFT JOIN batches b ON b.id = s.batch_id ORDER BY s.code ASC, s.name ASC`,
        [],
      ).catch(() => []);
    });

    let finalRows = rows;
    // Fallback: If no sections matched with strict filters, check for batch-level sections
    if (finalRows.length === 0 && resolvedBatchId) {
      const batchRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT s.*, b.code AS batch_code, b.year AS batch_year,
                c.code AS course_code, c.name AS course_name, c.course_cd AS course_cd,
                d.name AS department_name, d.code AS department_code
         FROM sections s
         LEFT JOIN batches b ON b.id = s.batch_id
         LEFT JOIN courses c ON (c.id = s.course_id OR (s.course_id IS NULL AND (c.course_cd = b.course_cd OR c.code = b.course_cd)))
         LEFT JOIN departments d ON d.id = s.department_id
         WHERE s.is_active = true AND s.batch_id = $1
         ORDER BY (CASE WHEN s.code ~ '^[0-9]+$' THEN s.code::int ELSE 999 END) ASC, s.code ASC, s.name ASC`,
        [resolvedBatchId],
      ).catch(() => []);

      if (batchRows.length > 0) {
        finalRows = batchRows;
      } else {
        // Auto-provision standard Section 1 for this batch/course/department/semester so timetable design is never blocked
        const crsId = resolvedCourse?.id || null;
        const deptId = resolvedDept?.id || null;
        const semVal = semester ? String(semester).trim() : '1';
        const newSec = await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO sections (id, code, name, college_id, course_id, department_id, batch_id, semester, capacity, is_default, is_active)
           VALUES (gen_random_uuid(), '1', 'Section 1', $1, $2, $3, $4, $5, 60, true, true)
           RETURNING *`,
          [collegeId, crsId, deptId, resolvedBatchId, semVal],
        ).catch(() => []);
        if (newSec.length > 0) {
          finalRows = newSec;
        }
      }
    }

    return finalRows.map((r: any) => ({
      ...r,
      college_id: r.college_id || collegeId,
      college_name: collegeName || '',
      college_code: collegeCode || '',
      college_slug: slug,
    }));
  }

  async createSection(dto: CreateSectionDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const validBatchId = await this.resolveBatchUuid(slug, dto.batchId);
    if (!validBatchId) {
      throw new NotFoundException('Valid batch is required to create a section');
    }
    const validDeptId = await this.resolveDeptUuid(slug, dto.departmentId);

    let validCourseId = this.isUUID(dto.courseId) ? dto.courseId : null;
    if (!validCourseId && dto.courseId) {
      const cRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM courses WHERE code = $1 OR course_cd = $1 LIMIT 1`,
        [String(dto.courseId)],
      ).catch(() => []);
      if (cRows.length > 0) validCourseId = cRows[0].id;
    }

    let validCollegeId = this.isUUID(dto.collegeId) ? dto.collegeId : null;
    if (!validCollegeId && dto.collegeId) {
      const colRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM colleges WHERE id::text = $1 OR code = $1 OR colg_cd = $1 OR slug = $1 LIMIT 1`,
        [String(dto.collegeId)],
      ).catch(() => []);
      if (colRows.length > 0) validCollegeId = colRows[0].id;
    }
    const validPhaseId = this.isUUID(dto.phaseId) ? dto.phaseId : null;
    const codeVal = String(dto.code || '1').trim().toUpperCase();

    // Ensure columns & flexible unique index exist (catalog-checked to avoid redundant ALTER locks)
    await this.ensureSectionColumns(slug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DROP INDEX IF EXISTS uq_batch_section_code_idx;
       CREATE UNIQUE INDEX IF NOT EXISTS uq_batch_dept_sem_section_code_idx
         ON sections (batch_id, COALESCE(department_id::text, ''), COALESCE(semester, ''), code);`,
    ).catch(() => {});

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO sections (code, name, college_id, course_id, department_id, batch_id, phase_id, semester, capacity, is_default, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, true)
       RETURNING *`,
      [
        codeVal,
        dto.name,
        validCollegeId,
        validCourseId,
        validDeptId,
        validBatchId,
        validPhaseId,
        dto.semester || null,
        dto.capacity || 60,
        dto.isDefault ?? false,
      ],
    );
    return rows[0];
  }

  async updateSection(id: string, dto: UpdateSectionDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const validBatchId = dto.batchId !== undefined ? await this.resolveBatchUuid(slug, dto.batchId) : undefined;
    const validDeptId = dto.departmentId !== undefined ? await this.resolveDeptUuid(slug, dto.departmentId) : undefined;

    let validCourseId = dto.courseId !== undefined ? (this.isUUID(dto.courseId) ? dto.courseId : null) : undefined;
    if (dto.courseId && !validCourseId) {
      const cRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM courses WHERE code = $1 OR course_cd = $1 LIMIT 1`,
        [String(dto.courseId)],
      ).catch(() => []);
      if (cRows.length > 0) validCourseId = cRows[0].id;
    }

    const validPhaseId = dto.phaseId !== undefined ? (this.isUUID(dto.phaseId) ? dto.phaseId : null) : undefined;

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE sections
       SET code = COALESCE($1, code),
           name = COALESCE($2, name),
           course_id = CASE WHEN $10::boolean THEN $3 ELSE course_id END,
           department_id = CASE WHEN $11::boolean THEN $4 ELSE department_id END,
           batch_id = CASE WHEN $12::boolean THEN $5 ELSE batch_id END,
           phase_id = CASE WHEN $13::boolean THEN $6 ELSE phase_id END,
           semester = CASE WHEN $14::boolean THEN $7 ELSE semester END,
           capacity = COALESCE($8, capacity),
           is_default = COALESCE($9, is_default),
           is_active = COALESCE($15, is_active),
           updated_at = NOW()
       WHERE id = $16
       RETURNING *`,
      [
        dto.code ? String(dto.code).trim().toUpperCase() : undefined,
        dto.name,
        validCourseId ?? null,
        validDeptId ?? null,
        validBatchId ?? null,
        validPhaseId ?? null,
        dto.semester ?? null,
        dto.capacity,
        dto.isDefault,
        dto.courseId !== undefined,
        dto.departmentId !== undefined,
        dto.batchId !== undefined,
        dto.phaseId !== undefined,
        dto.semester !== undefined,
        dto.isActive,
        id,
      ],
    );
    if (!rows.length) throw new NotFoundException('Section not found');
    return rows[0];
  }

  async deleteSection(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE groups_master SET section_id = NULL WHERE section_id = $1`,
      [id],
    ).catch(() => {});
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM sections WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Section deleted successfully' };
  }

}