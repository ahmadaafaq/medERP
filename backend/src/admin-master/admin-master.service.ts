import {
  Injectable, NotFoundException, BadRequestException, BadGatewayException, Logger,
} from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as https from 'https';
import { getPortalTlsAgent } from '../srms/srms-http.client';
import { TenantSchemaService } from '../database/tenant-schema.service';
import {
  CreateProfessionalLinkerDto, UpdateProfessionalLinkerDto,
  CreateDepartmentMasterDto, UpdateDepartmentMasterDto,
  CreateSubjectMasterDto, UpdateSubjectMasterDto,
  CreateTopicMasterDto, UpdateTopicMasterDto,
  CreateCompetencyMasterDto, UpdateCompetencyMasterDto,
  CreateDeliveryTypeDto, UpdateDeliveryTypeDto,
  CreateSubjectOfferingDto, UpdateSubjectOfferingDto,
  LinkFacultySubjectDto,
  CreateUnitMasterDto, UpdateUnitMasterDto,
  CreateProgramOutcomeDto, UpdateProgramOutcomeDto,
  CreateProgramEducationalObjectiveDto, UpdateProgramEducationalObjectiveDto,
  SaveCoPoMatrixDto, SavePoPeoMatrixDto,
} from './dto/admin-master.dto';

async function srmsFetch(url: string, init: RequestInit = {}): Promise<Response> {
  return new Promise<Response>((resolve, reject) => {
    const urlObj = new URL(url);
    const postData = (init.body as string) || '';
    const options: https.RequestOptions = {
      hostname: urlObj.hostname,
      port: 443,
      path: urlObj.pathname + urlObj.search,
      method: (init.method || 'POST').toUpperCase(),
      agent: getPortalTlsAgent(),
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData),
        ...((init.headers as Record<string, string>) || {}),
      },
      timeout: 20000,
    };
    const req = https.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => (data += chunk));
      res.on('end', () => {
        resolve(new Response(data, {
          status: res.statusCode || 200,
          headers: res.headers as any,
        }));
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('SRMS request timed out'));
    });
    if (postData) req.write(postData);
    req.end();
  });
}

@Injectable()
export class AdminMasterService {
  private readonly logger = new Logger(AdminMasterService.name);
  private ensuredSchemas = new Set<string>();

  constructor(
    @InjectDataSource() private readonly ds: DataSource,
    private readonly tenantSchemaService: TenantSchemaService,
  ) { }

  private isUUID(str: string): boolean {
    if (!str || typeof str !== 'string') return false;
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(str);
  }

  private async resolveTenantSlug(tenantSlugOrId?: string): Promise<string> {
    if (!tenantSlugOrId) return 'srms-ims';
    if (tenantSlugOrId === 'all') return 'all';
    const clean = String(tenantSlugOrId).trim().toLowerCase();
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
    } catch (e) { }
    return this.tenantSchemaService.resolveTenantSlug(clean);
  }

  private async ensureAdminMasterTables(slug: string): Promise<void> {
    if (!slug || slug === 'all') return;
    if (this.ensuredSchemas.has(slug)) return;
    this.ensuredSchemas.add(slug);

    const schema = `tenant_${slug}`;
    try {
      await this.ds.query(`CREATE SCHEMA IF NOT EXISTS "${schema}";`).catch(() => { });

      // 0. departments schema cleanup
      await this.ds.query(`DROP INDEX IF EXISTS "${schema}".departments_code_idx;`).catch(() => { });
      await this.ds.query(`ALTER TABLE "${schema}".departments DROP CONSTRAINT IF EXISTS departments_code_key;`).catch(() => { });
      await this.ds.query(`ALTER TABLE "${schema}".departments DROP CONSTRAINT IF EXISTS departments_code_idx;`).catch(() => { });
      await this.ds.query(`ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);`).catch(() => { });
      await this.ds.query(`ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);`).catch(() => { });
      await this.ds.query(`ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS course_name VARCHAR(200);`).catch(() => { });
      await this.ds.query(`ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);`).catch(() => { });

      // 1. professional_linkers
      await this.ds.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".professional_linkers (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          code VARCHAR(50) NOT NULL,
          name VARCHAR(200) NOT NULL,
          course_cd VARCHAR(50),
          professional_phase VARCHAR(100),
          academic_session VARCHAR(100),
          description TEXT,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
      `);

      // 2. delivery_types
      await this.ds.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".delivery_types (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          code VARCHAR(50) NOT NULL,
          name VARCHAR(100) NOT NULL,
          description TEXT,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        ALTER TABLE "${schema}".delivery_types ADD COLUMN IF NOT EXISTS description TEXT;
        ALTER TABLE "${schema}".delivery_types ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
      `);

      // 3. units
      await this.ds.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".units (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          code VARCHAR(50) NOT NULL,
          name VARCHAR(200),
          description TEXT NOT NULL,
          subject_id UUID,
          subject_code VARCHAR(50),
          course_cd VARCHAR(50),
          course_name VARCHAR(200),
          branch_cd VARCHAR(50),
          batch_id UUID,
          batch_year INT,
          bloom_level VARCHAR(50) DEFAULT 'KL-2 (Understand)',
          unit_order INT DEFAULT 1,
          hours INT DEFAULT 10,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS name VARCHAR(200);
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS subject_code VARCHAR(50);
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS course_name VARCHAR(200);
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS batch_id UUID;
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS batch_year INT;
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS bloom_level VARCHAR(50) DEFAULT 'KL-2 (Understand)';
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS unit_order INT DEFAULT 1;
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS hours INT DEFAULT 10;
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS semester VARCHAR(50);
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS sem_cd VARCHAR(50);
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS section VARCHAR(50);
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS sec_cd VARCHAR(50);
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
        ALTER TABLE "${schema}".units ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
        DROP INDEX IF EXISTS "${schema}".units_code_uq_idx;
        DROP INDEX IF EXISTS "${schema}".units_code_idx;
        DROP INDEX IF EXISTS "${schema}".units_code_idx1;
        DROP INDEX IF EXISTS "${schema}".uq_${slug.replace(/-/g, '_')}_unt_code;
        ALTER TABLE "${schema}".units DROP CONSTRAINT IF EXISTS units_code_key;
        ALTER TABLE "${schema}".units DROP CONSTRAINT IF EXISTS units_code_idx;
        CREATE INDEX IF NOT EXISTS idx_units_code ON "${schema}".units (code);
        CREATE INDEX IF NOT EXISTS idx_units_subject_code ON "${schema}".units (subject_code, code);
      `);

      // 4. topics
      await this.ds.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".topics (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          subject_id UUID,
          subject_code VARCHAR(50),
          unit_id UUID,
          unit_code VARCHAR(50),
          course_cd VARCHAR(50),
          branch_cd VARCHAR(50),
          batch_year INT,
          bloom_level VARCHAR(50) DEFAULT 'KL-2 (Understand)',
          linker_id UUID,
          code VARCHAR(100) NOT NULL,
          name VARCHAR(255) NOT NULL,
          description TEXT,
          hours INT DEFAULT 1,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ
        );
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS subject_code VARCHAR(50);
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS unit_id UUID;
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS unit_code VARCHAR(50);
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS batch_id UUID;
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS batch_year INT;
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS sem_cd VARCHAR(20);
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS semester VARCHAR(50);
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS sec_cd VARCHAR(20);
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS section VARCHAR(50);
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS bloom_level VARCHAR(50) DEFAULT 'KL-2 (Understand)';
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS linker_id UUID;
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS hours INT DEFAULT 1;
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS learning_method VARCHAR(100);
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS assessment_method VARCHAR(100);
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
        ALTER TABLE "${schema}".topics ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
      `);

      // 5. competencies
      await this.ds.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".competencies (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          subject_id UUID,
          subject_code VARCHAR(50),
          unit_id UUID,
          unit_code VARCHAR(50),
          topic_id UUID,
          topic_code VARCHAR(50),
          linker_id UUID,
          course_cd VARCHAR(50),
          branch_cd VARCHAR(50),
          code VARCHAR(100),
          name VARCHAR(255),
          description TEXT,
          domain VARCHAR(100) DEFAULT 'Knowledge',
          level VARCHAR(100) DEFAULT 'Knows How',
          bloom_level VARCHAR(100) DEFAULT 'KL-2 (Understand)',
          is_core BOOLEAN DEFAULT true,
          batch_year INT,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ
        );
        ALTER TABLE "${schema}".competencies ADD COLUMN IF NOT EXISTS subject_code VARCHAR(50);
        ALTER TABLE "${schema}".competencies ADD COLUMN IF NOT EXISTS unit_id UUID;
        ALTER TABLE "${schema}".competencies ADD COLUMN IF NOT EXISTS unit_code VARCHAR(50);
        ALTER TABLE "${schema}".competencies ADD COLUMN IF NOT EXISTS topic_code VARCHAR(50);
        ALTER TABLE "${schema}".competencies ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
        ALTER TABLE "${schema}".competencies ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
        ALTER TABLE "${schema}".competencies ADD COLUMN IF NOT EXISTS name VARCHAR(255);
        ALTER TABLE "${schema}".competencies ADD COLUMN IF NOT EXISTS bloom_level VARCHAR(100) DEFAULT 'KL-2 (Understand)';
        ALTER TABLE "${schema}".competencies ADD COLUMN IF NOT EXISTS is_core BOOLEAN DEFAULT true;
        ALTER TABLE "${schema}".competencies ADD COLUMN IF NOT EXISTS batch_year INT;
        ALTER TABLE "${schema}".competencies ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
        ALTER TABLE "${schema}".competencies ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
      `);

      // 6. subject_offerings
      await this.ds.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".subject_offerings (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          subject_id UUID,
          subject_code VARCHAR(50),
          prof_id UUID,
          phase_order INT,
          dtype_id UUID,
          dtype_code VARCHAR(50),
          batch_year INT,
          academic_year VARCHAR(50),
          semester INT,
          batch_id UUID,
          course_cd VARCHAR(50),
          branch_cd VARCHAR(50),
          hours_allotted INT,
          is_elective BOOLEAN DEFAULT false,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ DEFAULT NOW()
        );
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS subject_code VARCHAR(50);
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS prof_id UUID;
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS phase_order INT;
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS dtype_id UUID;
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS dtype_code VARCHAR(50);
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS batch_year INT;
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS academic_year VARCHAR(50);
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS semester INT;
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS batch_id UUID;
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS hours_allotted INT;
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS is_elective BOOLEAN DEFAULT false;
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS section_id UUID;
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS section_code VARCHAR(50);
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS sec_cd VARCHAR(50);
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS section VARCHAR(100);
        ALTER TABLE "${schema}".subject_offerings ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
      `);

      // 7. program_outcomes (POs / PSOs)
      await this.ds.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".program_outcomes (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          code VARCHAR(50) NOT NULL,
          title VARCHAR(255) NOT NULL,
          description TEXT,
          type VARCHAR(20) DEFAULT 'PO',
          course_cd VARCHAR(50),
          course_name VARCHAR(200),
          branch_cd VARCHAR(50),
          batch_year INT,
          po_order INT DEFAULT 1,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ
        );
        ALTER TABLE "${schema}".program_outcomes ADD COLUMN IF NOT EXISTS type VARCHAR(20) DEFAULT 'PO';
        ALTER TABLE "${schema}".program_outcomes ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
        ALTER TABLE "${schema}".program_outcomes ADD COLUMN IF NOT EXISTS course_name VARCHAR(200);
        ALTER TABLE "${schema}".program_outcomes ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
        ALTER TABLE "${schema}".program_outcomes ADD COLUMN IF NOT EXISTS batch_year INT;
        ALTER TABLE "${schema}".program_outcomes ADD COLUMN IF NOT EXISTS po_order INT DEFAULT 1;
        ALTER TABLE "${schema}".program_outcomes ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
        ALTER TABLE "${schema}".program_outcomes ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
        CREATE INDEX IF NOT EXISTS idx_po_code ON "${schema}".program_outcomes (code);
      `);

      // 8. program_educational_objectives (PEOs)
      await this.ds.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".program_educational_objectives (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          code VARCHAR(50) NOT NULL,
          title VARCHAR(255) NOT NULL,
          description TEXT,
          course_cd VARCHAR(50),
          course_name VARCHAR(200),
          branch_cd VARCHAR(50),
          batch_year INT,
          peo_order INT DEFAULT 1,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ
        );
        ALTER TABLE "${schema}".program_educational_objectives ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
        ALTER TABLE "${schema}".program_educational_objectives ADD COLUMN IF NOT EXISTS course_name VARCHAR(200);
        ALTER TABLE "${schema}".program_educational_objectives ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
        ALTER TABLE "${schema}".program_educational_objectives ADD COLUMN IF NOT EXISTS batch_year INT;
        ALTER TABLE "${schema}".program_educational_objectives ADD COLUMN IF NOT EXISTS peo_order INT DEFAULT 1;
        ALTER TABLE "${schema}".program_educational_objectives ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
        ALTER TABLE "${schema}".program_educational_objectives ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
        CREATE INDEX IF NOT EXISTS idx_peo_code ON "${schema}".program_educational_objectives (code);
      `);

      // 9. co_po_matrices
      await this.ds.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".co_po_matrices (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          college_id VARCHAR(50),
          course_cd VARCHAR(50),
          branch_cd VARCHAR(50),
          batch_year INT,
          sem_cd VARCHAR(50),
          section VARCHAR(50),
          subject_id VARCHAR(100) NOT NULL,
          subject_code VARCHAR(100),
          subject_name VARCHAR(255),
          matrix_data JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ
        );
        CREATE INDEX IF NOT EXISTS idx_co_po_subj ON "${schema}".co_po_matrices (subject_id);
        ALTER TABLE "${schema}".co_po_matrices ADD COLUMN IF NOT EXISTS section VARCHAR(50);
        ALTER TABLE "${schema}".co_po_matrices ADD COLUMN IF NOT EXISTS sem_cd VARCHAR(50);
      `);

      // 10. po_peo_matrices
      await this.ds.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".po_peo_matrices (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          college_id VARCHAR(50),
          course_cd VARCHAR(50),
          branch_cd VARCHAR(50),
          batch_year INT,
          sem_cd VARCHAR(50),
          section VARCHAR(50),
          matrix_data JSONB NOT NULL DEFAULT '{}'::jsonb,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ
        );
        ALTER TABLE "${schema}".po_peo_matrices ADD COLUMN IF NOT EXISTS section VARCHAR(50);
        ALTER TABLE "${schema}".po_peo_matrices ADD COLUMN IF NOT EXISTS sem_cd VARCHAR(50);
      `);
    } catch (e: any) {
      this.logger.error(`Failed to ensure admin master tables for schema ${schema}: ${e.message}`);
    }
  }

  private async listColleges(): Promise<any[]> {
    try {
      const rows = await this.ds.query(`
        SELECT DISTINCT ON (slug) id, code, name, slug, domain, plan, primary_color, is_active
        FROM (
          SELECT t.id, t.code AS code, t.name, t.slug, t.domain, t.plan, t.primary_color, t.is_active, 1 AS prio
          FROM public.tenants t
          WHERE t.is_active = true
          UNION ALL
          SELECT f.id, NULL::text AS code, f.title AS name, f.slug, f.domain, 'enterprise' AS plan, f.theme_color AS primary_color, true AS is_active, 2 AS prio
          FROM public.firms f
          WHERE f.status IN ('ACTIVE', 'TRIAL')
        ) combined
        ORDER BY slug, (CASE WHEN code ~ '^[0-9]+$' THEN 0 WHEN code IS NOT NULL AND code != '' AND code != slug THEN 1 ELSE 2 END) ASC, prio ASC
      `);
      return (rows || []).sort((a: any, b: any) => {
        const aNum = parseInt(a.code, 10);
        const bNum = parseInt(b.code, 10);
        if (!isNaN(aNum) && !isNaN(bNum)) return aNum - bNum;
        if (!isNaN(aNum)) return -1;
        if (!isNaN(bNum)) return 1;
        return (a.name || '').localeCompare(b.name || '');
      });
    } catch (err: any) {
      this.logger.warn(`Failed to list colleges from public.tenants: ${err.message}`);
      return [{ id: 'srms-ims', code: '11', name: 'SRMS Institute of Medical Sciences', slug: 'srms-ims', is_active: true }];
    }
  }

  // ─── 1. PROFESSIONAL LINKER ───────────────────────────────────────────────
  async listProfessionalLinkers(tenantSlug?: string) {
    const colleges = await this.listColleges();

    if (tenantSlug && tenantSlug !== 'all') {
      const slug = await this.resolveTenantSlug(tenantSlug);
      const targetCollege = colleges.find(c => c.slug === slug || c.code === slug || c.id === slug);
      const collegeId = targetCollege?.id || slug;
      const collegeName = targetCollege?.name || (slug.toLowerCase().includes('srms') ? 'SRMS Institution' : slug.toUpperCase());
      const collegeCode = targetCollege?.code || '';

      const linkersQuery = `
        SELECT * FROM (
          SELECT DISTINCT ON (id) *
          FROM professional_linkers
          ORDER BY id
        ) l
        ORDER BY created_at DESC, code ASC
      `;
      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        linkersQuery,
      ).catch(() => []);

      return rows.map(r => ({
        ...r,
        college_id: collegeId,
        college_name: collegeName,
        college_code: collegeCode,
        college_slug: slug,
      }));
    }

    // List linkers across all colleges
    const allLinkers: any[] = [];
    for (const col of colleges) {
      try {
        const linkersQuery = `
          SELECT * FROM (
            SELECT DISTINCT ON (id) *
            FROM professional_linkers
            ORDER BY id
          ) l
          ORDER BY created_at DESC, code ASC
        `;
        const rows = await this.tenantSchemaService.queryInTenant(
          col.slug,
          linkersQuery,
        ).catch(() => []);

        allLinkers.push(
          ...rows.map(r => ({
            ...r,
            college_id: col.id,
            college_name: col.name,
            college_code: col.code,
            college_slug: col.slug,
          })),
        );
      } catch (err) { }
    }
    return allLinkers;
  }

  async createProfessionalLinker(dto: CreateProfessionalLinkerDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const schema = `tenant_${slug}`;

    await this.tenantSchemaService.provisionSchema(slug).catch(() => { });
    await this.ds.query(`
      CREATE TABLE IF NOT EXISTS "${schema}".professional_linkers (
        id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        code VARCHAR(50) NOT NULL,
        name VARCHAR(200) NOT NULL,
        course_cd VARCHAR(50),
        professional_phase VARCHAR(100),
        academic_session VARCHAR(100),
        description TEXT,
        is_active BOOLEAN DEFAULT true,
        created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE "${schema}".professional_linkers ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
      ALTER TABLE "${schema}".professional_linkers ADD COLUMN IF NOT EXISTS professional_phase VARCHAR(100);
      ALTER TABLE "${schema}".professional_linkers ADD COLUMN IF NOT EXISTS academic_session VARCHAR(100);
      ALTER TABLE "${schema}".professional_linkers ADD COLUMN IF NOT EXISTS description TEXT;
      ALTER TABLE "${schema}".professional_linkers ADD COLUMN IF NOT EXISTS is_active BOOLEAN DEFAULT true;
    `).catch(() => { });

    const existing = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT id FROM professional_linkers WHERE code = $1`,
      [dto.code.toUpperCase()],
    );

    if (existing.length > 0) {
      const updated = await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE professional_linkers
         SET name = $1,
             course_cd = COALESCE($2, course_cd),
             professional_phase = COALESCE($3, professional_phase),
             academic_session = COALESCE($4, academic_session),
             description = COALESCE($5, description),
             is_active = true,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = $6
         RETURNING *`,
        [dto.name, dto.course_cd || null, dto.professional_phase || null, dto.academic_session || null, dto.description || null, existing[0].id],
      );
      return updated[0];
    }

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO professional_linkers (code, name, course_cd, professional_phase, academic_session, description, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, true)
       RETURNING *`,
      [dto.code.toUpperCase(), dto.name, dto.course_cd || null, dto.professional_phase || null, dto.academic_session || null, dto.description || null],
    );
    return rows[0];
  }

  async updateProfessionalLinker(id: string, dto: UpdateProfessionalLinkerDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE professional_linkers
       SET code = COALESCE($1, code),
           name = COALESCE($2, name),
           course_cd = COALESCE($3, course_cd),
           professional_phase = COALESCE($4, professional_phase),
           academic_session = COALESCE($5, academic_session),
           description = COALESCE($6, description),
           is_active = COALESCE($7, is_active)
       WHERE id = $8
       RETURNING *`,
      [dto.code?.toUpperCase(), dto.name, dto.course_cd, dto.professional_phase, dto.academic_session, dto.description, dto.is_active, id],
    );
    if (rows.length === 0) throw new NotFoundException('Professional Linker not found');
    return rows[0];
  }

  async deleteProfessionalLinker(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM professional_linkers WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Professional Linker deleted successfully' };
  }

  // ─── 2. DEPARTMENT MASTER (COLLEGE-WISE & CROSS-COLLEGE) ────────────────────
  async listDepartments(tenantSlug?: string) {
    const colleges = await this.listColleges();

    if (tenantSlug && tenantSlug !== 'all') {
      const slug = await this.resolveTenantSlug(tenantSlug);
      const targetCollege = colleges.find(c => c.slug === slug || c.code === slug || c.id === slug);
      const collegeId = targetCollege?.id || slug;
      const collegeName = targetCollege?.name || (slug.toLowerCase().includes('srms') ? 'SRMS Institution' : slug.toUpperCase());
      const collegeCode = targetCollege?.code || '';
      const schema = `tenant_${slug}`;

      try {
        await this.tenantSchemaService.provisionSchema(slug).catch(() => { });
        await this.ds.query(`
          ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
          ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
          ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS course_name VARCHAR(200);
          ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);
        `).catch(() => { });

        const deptQuery = `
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
              d.colg_cd,
              u.email AS hod_email
            FROM departments d
            LEFT JOIN courses c ON c.course_cd::text = d.course_cd::text OR c.code::text = d.course_cd::text
            LEFT JOIN users u ON u.id::text = d.hod_user_id::text
            ORDER BY d.id
          ) sub
          ORDER BY CAST(NULLIF(regexp_replace(COALESCE(sub.branch_cd, sub.code), '\\D', '', 'g'), '') AS INTEGER) ASC NULLS LAST, sub.name ASC
        `;
        const rows = await this.tenantSchemaService.queryInTenant(
          slug,
          deptQuery,
        ).catch(() => []);

        return rows.map(r => ({
          ...r,
          college_id: collegeId,
          college_name: collegeName,
          college_code: collegeCode,
          college_slug: slug,
        }));
      } catch (err: any) {
        this.logger.warn(`Failed to list departments for ${slug}: ${err.message}`);
        return [];
      }
    }

    // List departments across all colleges
    const allDepartments: any[] = [];
    for (const col of colleges) {
      try {
        const schema = `tenant_${col.slug}`;
        await this.ds.query(`
          ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
          ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
          ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS course_name VARCHAR(200);
          ALTER TABLE "${schema}".departments ADD COLUMN IF NOT EXISTS colg_cd VARCHAR(50);
        `).catch(() => { });

        const deptQuery = `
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
              d.colg_cd,
              u.email AS hod_email
            FROM departments d
            LEFT JOIN courses c ON c.course_cd::text = d.course_cd::text OR c.code::text = d.course_cd::text
            LEFT JOIN users u ON u.id::text = d.hod_user_id::text
            ORDER BY d.id
          ) sub
          ORDER BY CAST(NULLIF(regexp_replace(COALESCE(sub.branch_cd, sub.code), '\\D', '', 'g'), '') AS INTEGER) ASC NULLS LAST, sub.name ASC
        `;
        const rows = await this.tenantSchemaService.queryInTenant(
          col.slug,
          deptQuery,
        ).catch(() => []);

        allDepartments.push(
          ...rows.map(r => ({
            ...r,
            college_id: col.id,
            college_name: col.name,
            college_code: col.code,
            college_slug: col.slug,
          })),
        );
      } catch (err) { }
    }
    return allDepartments;
  }

  async syncDepartmentsFromBranches(tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const colleges = await this.listColleges();
    const targetSlugs = (slug === 'all' || !slug) ? colleges.map(c => c.slug).filter(Boolean) : [slug];

    let totalSynced = 0;
    const syncedDepartments: any[] = [];

    for (const s of targetSlugs) {
      const schema = `tenant_${s}`;
      await this.ensureAdminMasterTables(s);

      const targetCol = colleges.find(c => c.slug === s || c.code === s || c.id === s);
      const colId = targetCol?.id || s;
      const colName = targetCol?.name || '';
      const colCode = targetCol?.code || s;
      const isIms = (s === 'srms-ims' || s === 'rmribar' || colCode === '11' || colName.toLowerCase().includes('medical') || colName.toLowerCase().includes('hospital'));

      // 1. Fetch courses in this tenant to know which course branches belong to
      const courses = await this.tenantSchemaService.queryInTenant(
        s,
        `SELECT code, name, course_cd, degree_level, academic_system FROM courses ORDER BY code ASC`,
      ).catch(() => []);

      const branchItemsToSync: Array<{
        code: string;
        name: string;
        type: string;
        course_cd: string;
        course_name: string;
      }> = [];

      // 2. If SRMS tenant, query live SRMS GetBranch API
      if (s.startsWith('srms')) {
        for (const crs of courses) {
          const cd = String(colCode || '1');
          const courseCd = String(crs.course_cd || crs.code || '');
          try {
            const res = await srmsFetch('https://myportal.srms.ac.in/SRMSERP/erpadmin/GetBranch', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ colgcd: cd, coursecd: courseCd }),
            });
            if (res.ok) {
              const data = await res.json();
              const list = (data && data.data && Array.isArray(data.data)) ? data.data : (Array.isArray(data) ? data : []);
              for (const ext of list) {
                const rawName = String(ext.branch_name || ext.name || '').trim();
                const bCd = String(ext.branch_cd || ext.code || '1').trim();
                let deptType = 'General';
                if (isIms) {
                  deptType = rawName.toLowerCase().includes('anat') || rawName.toLowerCase().includes('physio') ? 'Pre-Clinical'
                    : rawName.toLowerCase().includes('path') || rawName.toLowerCase().includes('pharm') || rawName.toLowerCase().includes('micro') ? 'Para-Clinical'
                      : 'Clinical';
                } else {
                  deptType = 'Engineering';
                }
                branchItemsToSync.push({
                  code: bCd,
                  name: rawName || `${crs.name} Branch ${bCd}`,
                  type: deptType,
                  course_cd: courseCd,
                  course_name: crs.name,
                });
              }
            }
          } catch (err) { }
        }
      }

      // 3. If medical college tenant (e.g. rmribar or srms-ims) and standard departments needed for MBBS/BAMS:
      if (isIms || courses.some((c: any) => c.name?.toUpperCase().includes('MBBS') || c.code === '100')) {
        const mbbsCourse = courses.find((c: any) => c.name?.toUpperCase().includes('MBBS') || c.code === '100') || courses[0];
        const cCd = String(mbbsCourse?.course_cd || mbbsCourse?.code || '100');
        const cName = mbbsCourse?.name || 'MBBS';

        const standardMedicalDepts = [
          { code: '50', name: 'ANATOMY', type: 'Pre-Clinical' },
          { code: '60', name: 'PHYSIOLOGY', type: 'Pre-Clinical' },
          { code: '70', name: 'BIOCHEMISTRY', type: 'Pre-Clinical' },
          { code: '80', name: 'PATHOLOGY', type: 'Para-Clinical' },
          { code: '90', name: 'MICROBIOLOGY', type: 'Para-Clinical' },
          { code: '100', name: 'PHARMACOLOGY', type: 'Para-Clinical' },
          { code: '110', name: 'FORENSIC MEDICINE & TOXICOLOGY', type: 'Para-Clinical' },
          { code: '120', name: 'COMMUNITY MEDICINE', type: 'Para-Clinical' },
          { code: '130', name: 'GENERAL MEDICINE', type: 'Clinical' },
          { code: '140', name: 'PEDIATRICS', type: 'Clinical' },
          { code: '150', name: 'DERMATOLOGY, VENEREOLOGY & LEPROSY', type: 'Clinical' },
          { code: '160', name: 'PSYCHIATRY', type: 'Clinical' },
          { code: '170', name: 'RESPIRATORY MEDICINE', type: 'Clinical' },
          { code: '180', name: 'GENERAL SURGERY', type: 'Clinical' },
          { code: '190', name: 'ORTHOPEDICS', type: 'Clinical' },
          { code: '200', name: 'OPHTHALMOLOGY', type: 'Clinical' },
          { code: '210', name: 'OTO-RHINO-LARYNGOLOGY (ENT)', type: 'Clinical' },
          { code: '220', name: 'OBSTETRICS & GYNAECOLOGY', type: 'Clinical' },
          { code: '230', name: 'ANESTHESIOLOGY', type: 'Clinical' },
          { code: '240', name: 'RADIO-DIAGNOSIS', type: 'Clinical' },
          { code: '250', name: 'DENTISTRY', type: 'Clinical' },
          { code: '260', name: 'EMERGENCY MEDICINE', type: 'Clinical' },
        ];

        for (const md of standardMedicalDepts) {
          if (!branchItemsToSync.some(b => b.code === md.code && b.course_cd === cCd)) {
            branchItemsToSync.push({
              code: md.code,
              name: md.name,
              type: md.type,
              course_cd: cCd,
              course_name: cName,
            });
          }
        }
      }

      // 4. Upsert all branch items into tenant departments table
      for (const item of branchItemsToSync) {
        const branchCode = item.code;
        const branchName = item.name;
        const courseCd = item.course_cd;
        const courseName = item.course_name;
        const deptType = item.type || 'General';

        const existing = await this.tenantSchemaService.queryInTenant(
          s,
          `SELECT id FROM departments WHERE (branch_cd = $1 OR code = $1) AND (course_cd = $2 OR $2 IS NULL) LIMIT 1`,
          [branchCode, courseCd],
        ).catch(() => []);

        if (existing && existing.length > 0) {
          const updated = await this.tenantSchemaService.queryInTenant(
            s,
            `UPDATE departments
             SET name = $1,
                 branch_cd = $2,
                 code = $2,
                 type = $3,
                 course_cd = COALESCE($4, course_cd),
                 course_name = COALESCE($5, course_name),
                 colg_cd = COALESCE($6, colg_cd),
                 is_active = true
             WHERE id = $7
             RETURNING *`,
            [branchName, branchCode, deptType, courseCd, courseName, colCode, existing[0].id],
          );
          if (updated && updated[0]) {
            syncedDepartments.push({ ...updated[0], college_id: colId, college_name: colName, college_code: colCode, college_slug: s });
            totalSynced++;
          }
        } else {
          const inserted = await this.tenantSchemaService.queryInTenant(
            s,
            `INSERT INTO departments (code, branch_cd, name, type, course_cd, course_name, colg_cd, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7, true)
             RETURNING *`,
            [branchCode, branchCode, branchName, deptType, courseCd, courseName, colCode],
          );
          if (inserted && inserted[0]) {
            syncedDepartments.push({ ...inserted[0], college_id: colId, college_name: colName, college_code: colCode, college_slug: s });
            totalSynced++;
          }
        }
      }
    }

    return {
      success: true,
      message: `Successfully synced ${totalSynced} departments from Branch data into PostgreSQL`,
      count: totalSynced,
      data: syncedDepartments,
    };
  }

  async createDepartment(dto: CreateDepartmentMasterDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(dto.college_id || tenantSlug);
    const branchCdVal = String(dto.branch_cd || dto.code || '').trim() || '1';

    await this.ensureAdminMasterTables(slug);

    // If department with same branch_cd and course_cd exists in this tenant, update it
    const existing = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT id FROM departments WHERE (branch_cd = $1 OR code = $1) AND (course_cd = $2 OR $2 IS NULL) LIMIT 1`,
      [branchCdVal, dto.course_cd || null],
    ).catch(() => []);

    if (existing && existing.length > 0) {
      const updated = await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE departments
         SET name = $1,
             type = $2,
             course_cd = COALESCE($3, course_cd),
             course_name = COALESCE($4, course_name),
             colg_cd = COALESCE($5, colg_cd),
             hod_user_id = COALESCE($6, hod_user_id),
             is_active = true
         WHERE id = $7
         RETURNING *`,
        [dto.name, dto.type || 'General', dto.course_cd || null, dto.course_name || null, dto.colg_cd || null, dto.hod_user_id || null, existing[0].id],
      );
      return updated[0];
    }

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO departments (code, branch_cd, name, type, course_cd, course_name, colg_cd, hod_user_id, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, true)
       RETURNING *`,
      [branchCdVal, branchCdVal, dto.name, dto.type || 'General', dto.course_cd || null, dto.course_name || null, dto.colg_cd || null, dto.hod_user_id || null],
    );
    return rows[0];
  }

  async updateDepartment(id: string, dto: UpdateDepartmentMasterDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(dto.college_id || tenantSlug);
    const branchCdVal = dto.code || dto.branch_cd ? String(dto.code || dto.branch_cd).trim() : undefined;
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE departments
       SET code = COALESCE($1, code),
           branch_cd = COALESCE($1, branch_cd),
           name = COALESCE($2, name),
           type = COALESCE($3, type),
           course_cd = COALESCE($4, course_cd),
           hod_user_id = COALESCE($5, hod_user_id),
           is_active = COALESCE($6, is_active)
       WHERE id = $7
       RETURNING *`,
      [branchCdVal, dto.name, dto.type, dto.course_cd, dto.hod_user_id, dto.is_active, id],
    );
    if (rows.length === 0) throw new NotFoundException('Department not found');
    return rows[0];
  }

  async deleteDepartment(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    // Safely clear foreign key references in child tables before deleting department
    const tablesToNullify = ['batches', 'faculty', 'groups_master', 'students', 'subjects', 'question_bank', 'timetable_slots', 'chat_groups'];
    for (const table of tablesToNullify) {
      try {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `UPDATE "${table}" SET department_id = NULL WHERE department_id = $1`,
          [id],
        );
      } catch (e) { }
    }

    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM departments WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Department deleted successfully' };
  }

  // ─── 3. SUBJECT MASTER (COLLEGE-WISE & CROSS-COLLEGE) ───────────────────────
  async listSubjects(tenantSlug?: string, facultyId?: string, departmentId?: string) {
    const colleges = await this.listColleges();

    if (tenantSlug && tenantSlug !== 'all') {
      const slug = await this.resolveTenantSlug(tenantSlug);
      const targetCollege = colleges.find(c => c.slug === slug || c.code === slug || c.id === slug);
      let collegeCode = targetCollege?.code || '';
      if (!collegeCode || !/^\d+$/.test(collegeCode)) {
        if (slug.toLowerCase().includes('srms-cet-bareilly') || slug === 'srms-cet') collegeCode = '1';
        else if (slug.toLowerCase().includes('srms-cetr')) collegeCode = '2';
        else if (slug.toLowerCase().includes('srms-ims')) collegeCode = '11';
        else collegeCode = '1';
      }
      const collegeId = collegeCode;
      const collegeName = targetCollege?.name || (slug.toLowerCase().includes('srms') ? 'SRMS CET,BAREILLY' : slug.toUpperCase());
      const schema = `tenant_${slug}`;

      try {
        await this.tenantSchemaService.provisionSchema(slug).catch(() => { });
        await this.ensureFacultySubjectsTable(schema).catch(() => { });
        await this.ds.query(`
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS course_name VARCHAR(200);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS sem_cd VARCHAR(50);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS semester VARCHAR(50);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS sub_addinfo VARCHAR(100);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS mst_sub_name VARCHAR(200);
      ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS attendance_status VARCHAR(30) DEFAULT 'NO_LONGITUDINAL';
        `).catch(() => { });

        const queryParams: any[] = [];
        const whereClauses: string[] = [];

        if (facultyId && facultyId.trim() !== '') {
          queryParams.push(facultyId.trim());
          const pIdx = queryParams.length;
          whereClauses.push(`(
            sub.id::text IN (
              SELECT fs.subject_id::text FROM "${schema}".faculty_subjects fs
              LEFT JOIN "${schema}".faculty f ON (f.id::text = fs.faculty_id::text OR f.emp_id::text = fs.faculty_id::text)
              LEFT JOIN "${schema}".users u ON (u.emp_id::text = f.emp_id::text OR u.id::text = fs.faculty_id::text OR u.emp_id::text = fs.faculty_id::text)
              WHERE fs.is_active = true AND (
                fs.faculty_id::text = $${pIdx}::text OR 
                f.emp_id::text = $${pIdx}::text OR 
                f.id::text = $${pIdx}::text OR
                u.id::text = $${pIdx}::text OR
                u.emp_id::text = $${pIdx}::text
              )
            )
            OR sub.code::text IN (
              SELECT fs.subject_id::text FROM "${schema}".faculty_subjects fs
              LEFT JOIN "${schema}".faculty f ON (f.id::text = fs.faculty_id::text OR f.emp_id::text = fs.faculty_id::text)
              LEFT JOIN "${schema}".users u ON (u.emp_id::text = f.emp_id::text OR u.id::text = fs.faculty_id::text OR u.emp_id::text = fs.faculty_id::text)
              WHERE fs.is_active = true AND (
                fs.faculty_id::text = $${pIdx}::text OR 
                f.emp_id::text = $${pIdx}::text OR 
                f.id::text = $${pIdx}::text OR
                u.id::text = $${pIdx}::text OR
                u.emp_id::text = $${pIdx}::text
              )
            )
            OR sub.id::text IN (
              SELECT f.subject_id::text FROM "${schema}".faculty f
              WHERE f.subject_id IS NOT NULL AND (f.id::text = $${pIdx}::text OR f.emp_id::text = $${pIdx}::text)
            )
          )`);
        }

        if (departmentId && departmentId.trim() !== '' && departmentId !== 'all') {
          queryParams.push(departmentId.trim());
          const pIdx = queryParams.length;
          whereClauses.push(`(sub.department_id::text = $${pIdx}::text OR sub.department_code::text = $${pIdx}::text)`);
        }

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

        const subjQuery = `
          SELECT * FROM (
            SELECT DISTINCT ON (s.id)
              s.*, 
              COALESCE(s.course_cd, d.course_cd) as course_cd,
              COALESCE(s.course_name, d.course_name) as course_name,
              COALESCE(s.branch_cd, d.branch_cd, d.code) as branch_cd,
              COALESCE(s.batch_cd, b.code, b.year::text) as batch_code,
              COALESCE(s.batch_cd, b.code, b.year::text) as batch_cd,
              s.sem_cd,
              s.semester,
              s.sub_addinfo,
              s.mst_sub_name,
              d.name as department_name, 
              d.code as department_code
            FROM "${schema}".subjects s
            LEFT JOIN "${schema}".departments d ON d.id::text = s.department_id::text
            LEFT JOIN "${schema}".batches b ON b.id::text = s.batch_id::text
            ORDER BY s.id
          ) sub
          ${whereSql}
          ORDER BY sub.code ASC, sub.name ASC
        `;
        const rows = await this.ds.query(
          subjQuery,
          queryParams,
        ).catch(() => []);

        return rows.map((r: any) => ({
          ...r,
          college_id: collegeCode || collegeId,
          college_name: collegeName,
          college_code: collegeCode,
          college_slug: slug,
        }));
      } catch (err: any) {
        this.logger.warn(`Failed to list subjects for ${slug}: ${err.message}`);
        return [];
      }
    }

    // List subjects across all colleges
    const allSubjects: any[] = [];
    for (const col of colleges) {
      try {
        const schema = `tenant_${col.slug}`;
        await this.ensureFacultySubjectsTable(schema).catch(() => { });
        await this.ds.query(`
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS course_name VARCHAR(200);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS sem_cd VARCHAR(50);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS semester VARCHAR(50);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS sub_addinfo VARCHAR(100);
          ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS mst_sub_name VARCHAR(200);
        `).catch(() => { });

        const queryParams: any[] = [];
        const whereClauses: string[] = [];

        if (facultyId && facultyId.trim() !== '') {
          queryParams.push(facultyId.trim());
          const pIdx = queryParams.length;
          whereClauses.push(`(
            sub.id::text IN (
              SELECT fs.subject_id::text FROM "${schema}".faculty_subjects fs
              LEFT JOIN "${schema}".faculty f ON (f.id::text = fs.faculty_id::text OR f.emp_id::text = fs.faculty_id::text)
              LEFT JOIN "${schema}".users u ON (u.emp_id::text = f.emp_id::text OR u.id::text = fs.faculty_id::text OR u.emp_id::text = fs.faculty_id::text)
              WHERE fs.is_active = true AND (
                fs.faculty_id::text = $${pIdx}::text OR 
                f.emp_id::text = $${pIdx}::text OR 
                f.id::text = $${pIdx}::text OR
                u.id::text = $${pIdx}::text OR
                u.emp_id::text = $${pIdx}::text
              )
            )
            OR sub.code::text IN (
              SELECT fs.subject_id::text FROM "${schema}".faculty_subjects fs
              LEFT JOIN "${schema}".faculty f ON (f.id::text = fs.faculty_id::text OR f.emp_id::text = fs.faculty_id::text)
              LEFT JOIN "${schema}".users u ON (u.emp_id::text = f.emp_id::text OR u.id::text = fs.faculty_id::text OR u.emp_id::text = fs.faculty_id::text)
              WHERE fs.is_active = true AND (
                fs.faculty_id::text = $${pIdx}::text OR 
                f.emp_id::text = $${pIdx}::text OR 
                f.id::text = $${pIdx}::text OR
                u.id::text = $${pIdx}::text OR
                u.emp_id::text = $${pIdx}::text
              )
            )
            OR sub.id::text IN (
              SELECT f.subject_id::text FROM "${schema}".faculty f
              WHERE f.subject_id IS NOT NULL AND (f.id::text = $${pIdx}::text OR f.emp_id::text = $${pIdx}::text)
            )
          )`);
        }

        if (departmentId && departmentId.trim() !== '' && departmentId !== 'all') {
          queryParams.push(departmentId.trim());
          const pIdx = queryParams.length;
          whereClauses.push(`(sub.department_id::text = $${pIdx}::text OR sub.department_code::text = $${pIdx}::text)`);
        }

        const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

        const subjQuery = `
          SELECT * FROM (
            SELECT DISTINCT ON (s.id)
              s.*, 
              COALESCE(s.course_cd, d.course_cd) as course_cd,
              COALESCE(s.course_name, d.course_name) as course_name,
              COALESCE(s.branch_cd, d.branch_cd, d.code) as branch_cd,
              COALESCE(s.batch_cd, b.code, b.year::text) as batch_code,
              COALESCE(s.batch_cd, b.code, b.year::text) as batch_cd,
              s.sem_cd,
              s.semester,
              s.sub_addinfo,
              s.mst_sub_name,
              d.name as department_name, 
              d.code as department_code
            FROM "${schema}".subjects s
            LEFT JOIN "${schema}".departments d ON d.id::text = s.department_id::text
            LEFT JOIN "${schema}".batches b ON b.id::text = s.batch_id::text
            ORDER BY s.id
          ) sub
          ${whereSql}
          ORDER BY sub.code ASC, sub.name ASC
        `;
        const rows = await this.ds.query(
          subjQuery,
          queryParams,
        ).catch(() => []);

        allSubjects.push(
          ...rows.map((r: any) => ({
            ...r,
            college_id: col.id,
            college_name: col.name,
            college_code: col.code,
            college_slug: col.slug,
          })),
        );
      } catch (err) { }
    }
    return allSubjects;
  }

  async createSubject(dto: CreateSubjectMasterDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const schema = `tenant_${slug}`;

    await this.tenantSchemaService.provisionSchema(slug).catch(() => { });
    await this.ds.query(`
      ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
      ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS course_name VARCHAR(200);
      ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
      ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);
      ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS sem_cd VARCHAR(50);
      ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS semester VARCHAR(50);
      ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS sub_addinfo VARCHAR(100);
      ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS mst_sub_name VARCHAR(200);
    `).catch(() => { });

    const existing = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT id FROM subjects WHERE code = $1`,
      [dto.code.toUpperCase()],
    );

    let deptId = dto.department_id || null;
    let courseCd = dto.course_cd || null;
    let courseName = dto.course_name || null;
    let branchCd = dto.branch_cd || null;

    if (deptId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(deptId)) {
      const deptRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, course_cd, course_name, branch_cd FROM departments 
         WHERE (branch_cd = $1 OR code = $1) ${dto.course_cd ? 'AND (course_cd = $2 OR $2 IS NULL)' : ''} 
         LIMIT 1`,
        dto.course_cd ? [deptId, dto.course_cd] : [deptId],
      );
      if (deptRows.length > 0) {
        deptId = deptRows[0].id;
        courseCd = courseCd || deptRows[0].course_cd;
        courseName = courseName || deptRows[0].course_name;
        branchCd = branchCd || deptRows[0].branch_cd;
      }
    }

    const attendanceStatus = dto.attendance_status || dto.attendanceStatus || (dto.is_longitudinal ? 'IS_LONGITUDINAL' : 'NO_LONGITUDINAL');

    if (existing.length > 0) {
      const updated = await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE subjects 
         SET name = $1, 
             department_id = COALESCE($2, department_id), 
             batch_id = COALESCE($3, batch_id), 
             credits = $4, 
             type = $5, 
             is_longitudinal = $6, 
             course_cd = COALESCE($7, course_cd), 
             course_name = COALESCE($8, course_name), 
             branch_cd = COALESCE($9, branch_cd),
             batch_cd = COALESCE($10, batch_cd),
             sem_cd = COALESCE($11, sem_cd),
             semester = COALESCE($12, semester),
             sub_addinfo = COALESCE($13, sub_addinfo),
             mst_sub_name = COALESCE($14, mst_sub_name),
             attendance_status = COALESCE($15, attendance_status),
             is_active = true
         WHERE id = $16
         RETURNING *`,
        [
          dto.name,
          deptId,
          dto.batch_id || null,
          dto.credits || 4,
          dto.type || 'THEORY',
          dto.is_longitudinal || false,
          courseCd,
          courseName,
          branchCd,
          dto.batch_cd || null,
          dto.sem_cd || null,
          dto.semester || null,
          dto.sub_addinfo || null,
          dto.mst_sub_name || null,
          attendanceStatus,
          existing[0].id,
        ],
      );
      return updated[0];
    }

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO subjects (code, name, department_id, batch_id, credits, type, is_longitudinal, is_active, course_cd, course_name, branch_cd, batch_cd, sem_cd, semester, sub_addinfo, mst_sub_name, attendance_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, true, $8, $9, $10, $11, $12, $13, $14, $15, $16)
       RETURNING *`,
      [
        dto.code.toUpperCase(),
        dto.name,
        deptId,
        dto.batch_id || null,
        dto.credits || 4,
        dto.type || 'THEORY',
        dto.is_longitudinal || false,
        courseCd,
        courseName,
        branchCd,
        dto.batch_cd || null,
        dto.sem_cd || null,
        dto.semester || null,
        dto.sub_addinfo || null,
        dto.mst_sub_name || null,
        attendanceStatus,
      ],
    );
    return rows[0];
  }

  async updateSubject(id: string, dto: UpdateSubjectMasterDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);

    let deptId = dto.department_id;
    let courseCd = dto.course_cd;
    let courseName = dto.course_name;
    let branchCd = dto.branch_cd;

    if (deptId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(deptId)) {
      const deptRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, course_cd, course_name, branch_cd FROM departments 
         WHERE (branch_cd = $1 OR code = $1) ${dto.course_cd ? 'AND (course_cd = $2 OR $2 IS NULL)' : ''} 
         LIMIT 1`,
        dto.course_cd ? [deptId, dto.course_cd] : [deptId],
      );
      if (deptRows.length > 0) {
        deptId = deptRows[0].id;
        courseCd = courseCd || deptRows[0].course_cd;
        courseName = courseName || deptRows[0].course_name;
        branchCd = branchCd || deptRows[0].branch_cd;
      }
    }

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE subjects
       SET code = COALESCE($1, code),
           name = COALESCE($2, name),
           department_id = COALESCE($3, department_id),
           batch_id = COALESCE($4, batch_id),
           credits = COALESCE($5, credits),
           type = COALESCE($6, type),
           is_longitudinal = COALESCE($7, is_longitudinal),
           is_active = COALESCE($8, is_active),
           course_cd = COALESCE($9, course_cd),
           course_name = COALESCE($10, course_name),
           branch_cd = COALESCE($11, branch_cd),
           attendance_status = COALESCE($12, attendance_status)
       WHERE id = $13
       RETURNING *`,
      [
        dto.code?.toUpperCase(),
        dto.name,
        deptId,
        dto.batch_id,
        dto.credits,
        dto.type,
        dto.is_longitudinal,
        dto.is_active,
        courseCd,
        courseName,
        branchCd,
        dto.attendance_status || dto.attendanceStatus,
        id,
      ],
    );
    if (rows.length === 0) throw new NotFoundException('Subject not found');
    return rows[0];
  }

  async deleteSubject(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);

    // Safely clear/delete foreign key references in child tables before deleting subject
    const nullifyTables = ['attendance_sessions', 'logbook_activity_types', 'logbook_entries', 'timetable_slots', 'competencies', 'faculty', 'question_bank', 'examination_papers'];
    for (const table of nullifyTables) {
      try {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `UPDATE "${table}" SET subject_id = NULL WHERE subject_id = $1`,
          [id],
        );
      } catch (e) { }
    }

    const deleteTables = ['topics', 'subject_offerings', 'faculty_subjects'];
    for (const table of deleteTables) {
      try {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `DELETE FROM "${table}" WHERE subject_id = $1`,
          [id],
        );
      } catch (e) { }
    }

    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM subjects WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Subject deleted successfully' };
  }

  // ─── 4. TOPIC MASTER ───────────────────────────────────────────────────────
  async listTopics(tenantSlug?: string, subjectId?: string, subjectCode?: string, unitId?: string, unitCode?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const colleges = await this.listColleges();

    const targetSub = subjectId || subjectCode;
    const targetUnit = unitId || unitCode;

    if (slug === 'all') {
      const activeTenants = colleges.filter((c: any) => c.slug);
      const allTopics: any[] = [];
      for (const col of activeTenants) {
        try {
          const topicsQuery = `
            SELECT * FROM (
              SELECT DISTINCT ON (t.id)
                t.*, 
                s.name as subject_name,
                COALESCE(t.subject_code::text, s.code::text) as subject_code,
                COALESCE(t.subject_id::text, s.id::text) as subject_id,
                u.name as unit_name,
                COALESCE(t.unit_code::text, u.code::text) as unit_code,
                COALESCE(t.unit_id::text, u.id::text) as unit_id,
                u.bloom_level as unit_bloom_level,
                l.code as cbme_code, l.name as cbme_name,
                COALESCE(t.course_cd::text, u.course_cd::text, s.course_cd::text) as course_cd,
                COALESCE(t.branch_cd::text, u.branch_cd::text, s.branch_cd::text) as branch_cd
              FROM topics t
              LEFT JOIN subjects s ON (s.id::text = t.subject_id::text OR s.code::text = t.subject_code::text)
              LEFT JOIN units u ON (u.id::text = t.unit_id::text OR u.code::text = t.unit_code::text)
              LEFT JOIN professional_linkers l ON l.id::text = t.linker_id::text
              ORDER BY t.id
            ) sub
            ORDER BY sub.created_at DESC, sub.code ASC
          `;
          const rows = await this.tenantSchemaService.queryInTenant(
            col.slug,
            topicsQuery,
          );
          rows.forEach((r: any) => {
            allTopics.push({
              ...r,
              college_id: col.id,
              college_name: col.name,
              college_code: col.code,
              college_slug: col.slug,
            });
          });
        } catch (err) {
          // Schema might not exist yet
        }
      }
      return allTopics;
    }

    const currentCollege = colleges.find((c: any) => c.slug === slug);
    await this.ensureAdminMasterTables(slug);

    const whereConditions: string[] = [];
    const params: any[] = [];
    let pIdx = 1;

    if (subjectId && subjectCode && subjectId !== subjectCode) {
      whereConditions.push(`(t.subject_id::text = $${pIdx} OR t.subject_code = $${pIdx} OR t.subject_code = $${pIdx + 1} OR s.code = $${pIdx + 1} OR s.code = $${pIdx} OR s.id::text = $${pIdx})`);
      params.push(subjectId, subjectCode);
      pIdx += 2;
    } else {
      const targetSub = subjectId || subjectCode;
      if (targetSub) {
        whereConditions.push(`(t.subject_id::text = $${pIdx} OR t.subject_code = $${pIdx} OR s.code = $${pIdx} OR s.id::text = $${pIdx})`);
        params.push(targetSub);
        pIdx++;
      }
    }

    if (unitId && unitCode && unitId !== unitCode) {
      whereConditions.push(`(t.unit_id::text = $${pIdx} OR t.unit_code = $${pIdx} OR t.unit_code = $${pIdx + 1} OR u.code = $${pIdx + 1} OR u.code = $${pIdx} OR u.id::text = $${pIdx})`);
      params.push(unitId, unitCode);
      pIdx += 2;
    } else {
      const targetUnit = unitId || unitCode;
      if (targetUnit) {
        whereConditions.push(`(t.unit_id::text = $${pIdx} OR t.unit_code = $${pIdx} OR u.code = $${pIdx} OR u.id::text = $${pIdx})`);
        params.push(targetUnit);
        pIdx++;
      }
    }

    const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';

    const topicsQuery = `
      SELECT * FROM (
        SELECT DISTINCT ON (t.id)
          t.*, 
          s.name as subject_name,
          COALESCE(t.subject_code::text, s.code::text) as subject_code,
          COALESCE(t.subject_id::text, s.id::text) as subject_id,
          u.name as unit_name,
          COALESCE(t.unit_code::text, u.code::text) as unit_code,
          COALESCE(t.unit_id::text, u.id::text) as unit_id,
          u.bloom_level as unit_bloom_level,
          l.code as cbme_code, l.name as cbme_name,
          COALESCE(t.course_cd::text, u.course_cd::text, s.course_cd::text) as course_cd,
          COALESCE(t.branch_cd::text, u.branch_cd::text, s.branch_cd::text) as branch_cd
        FROM topics t
        LEFT JOIN subjects s ON (s.id::text = t.subject_id::text OR s.code::text = t.subject_code::text)
        LEFT JOIN units u ON (u.id::text = t.unit_id::text OR u.code::text = t.unit_code::text)
        LEFT JOIN professional_linkers l ON l.id::text = t.linker_id::text
        ${whereClause}
        ORDER BY t.id
      ) sub
      ORDER BY sub.created_at DESC, sub.code ASC
    `;
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      topicsQuery,
      params,
    );

    return rows.map((r: any) => ({
      ...r,
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    }));
  }

  async createTopic(dto: CreateTopicMasterDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.collegeSlug || dto.college_id || dto.collegeId);
    await this.ensureAdminMasterTables(slug);

    // Resolve subject if string code or UUID
    let subjectId = dto.subject_id || dto.subjectId;
    let subjectCode = dto.subject_code || dto.subjectCode;
    let courseCd = dto.course_cd || dto.courseCd;
    let branchCd = dto.branch_cd || dto.branchCd;
    const subSearch = dto.subject_code || dto.subjectCode || dto.subject_id || dto.subjectId;
    if (subSearch) {
      const subRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, course_cd, branch_cd FROM subjects WHERE id::text = $1 OR code = $1 LIMIT 1`,
        [subSearch],
      ).catch(() => []);
      if (subRows.length > 0) {
        subjectId = subRows[0].id;
        subjectCode = subRows[0].code;
        courseCd = courseCd || subRows[0].course_cd;
        branchCd = branchCd || subRows[0].branch_cd;
      }
    }

    // Resolve unit if string code or UUID
    let unitId = dto.unit_id || dto.unitId;
    let unitCode = dto.unit_code || dto.unitCode;
    let bloomLevel = dto.bloom_level || dto.bloomLevel;
    const unitSearch = dto.unit_code || dto.unitCode || dto.unit_id || dto.unitId;
    if (unitSearch) {
      const unitRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, bloom_level, course_cd, branch_cd FROM units WHERE id::text = $1 OR code = $1 LIMIT 1`,
        [unitSearch],
      ).catch(() => []);
      if (unitRows.length > 0) {
        unitId = unitRows[0].id;
        unitCode = unitRows[0].code;
        bloomLevel = bloomLevel || unitRows[0].bloom_level;
        courseCd = courseCd || unitRows[0].course_cd;
        branchCd = branchCd || unitRows[0].branch_cd;
      }
    }

    // Resolve batch if string code or UUID
    let batchId: string | undefined | null = dto.batch_id || dto.batchId;
    let batchCd = dto.batch_cd;
    let batchYear = dto.batch_year || dto.batchYear;
    if (batchId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(batchId))) {
      const bRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, year, batch_cd FROM batches WHERE id::text = $1 OR batch_cd = $1 OR code = $1 OR year::text = $1 LIMIT 1`,
        [batchId],
      ).catch(() => []);
      if (bRows.length > 0) {
        batchId = bRows[0].id;
        batchYear = batchYear || bRows[0].year;
        batchCd = batchCd || bRows[0].batch_cd;
      } else {
        batchId = null;
      }
    }
    const isBatchUuid = batchId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(batchId));
    const validBatchId = isBatchUuid ? batchId : null;

    const isSubjectUuid = subjectId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(subjectId));
    const validSubjectId = isSubjectUuid ? subjectId : null;

    const isUnitUuid = unitId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(unitId));
    const validUnitId = isUnitUuid ? unitId : null;

    const isLinkerUuid = (dto.linker_id || dto.linkerId) && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(dto.linker_id || dto.linkerId));
    const validLinkerId = isLinkerUuid ? (dto.linker_id || dto.linkerId) : null;

    const learningMethod = dto.learning_method || dto.learningMethod || null;
    const assessmentMethod = dto.assessment_method || dto.assessmentMethod || null;

    // Ensure all required columns exist — runs ADD COLUMN IF NOT EXISTS before every insert
    // so this is safe & idempotent even when ensureLatestSchema cache is warm.
    await this.tenantSchemaService.ensureLatestSchema(slug).catch(() => { });
    await this.tenantSchemaService.queryInTenant(
      slug,
      `ALTER TABLE topics
         ADD COLUMN IF NOT EXISTS subject_code      VARCHAR(50),
         ADD COLUMN IF NOT EXISTS unit_id           UUID,
         ADD COLUMN IF NOT EXISTS unit_code         VARCHAR(50),
         ADD COLUMN IF NOT EXISTS course_cd         VARCHAR(50),
         ADD COLUMN IF NOT EXISTS branch_cd         VARCHAR(50),
         ADD COLUMN IF NOT EXISTS batch_id          UUID,
         ADD COLUMN IF NOT EXISTS batch_cd          VARCHAR(50),
         ADD COLUMN IF NOT EXISTS batch_year        VARCHAR(20),
         ADD COLUMN IF NOT EXISTS sem_cd            VARCHAR(20),
         ADD COLUMN IF NOT EXISTS semester          VARCHAR(50),
         ADD COLUMN IF NOT EXISTS sec_cd            VARCHAR(20),
         ADD COLUMN IF NOT EXISTS section           VARCHAR(50),
         ADD COLUMN IF NOT EXISTS bloom_level       VARCHAR(50) DEFAULT 'KL-2 (Understand)',
         ADD COLUMN IF NOT EXISTS learning_method   VARCHAR(100),
         ADD COLUMN IF NOT EXISTS assessment_method VARCHAR(100),
         ADD COLUMN IF NOT EXISTS updated_at        TIMESTAMPTZ DEFAULT NOW()`,
    ).catch(() => { });

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO topics (
         subject_id, subject_code, unit_id, unit_code, course_cd, branch_cd,
         batch_id, batch_cd, batch_year, sem_cd, semester, sec_cd, section,
         bloom_level, code, name, description, hours, is_active, linker_id,
         learning_method, assessment_method
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, true, $19, $20, $21)
       RETURNING *`,
      [
        validSubjectId,
        subjectCode || null,
        validUnitId,
        unitCode || null,
        courseCd || null,
        branchCd || null,
        validBatchId,
        batchCd || dto.batch_cd || null,
        batchYear || null,
        dto.sem_cd || null,
        dto.semester || null,
        dto.sec_cd || null,
        dto.section || null,
        bloomLevel || 'KL-2 (Understand)',
        dto.code.trim().toUpperCase(),
        dto.name.trim(),
        dto.description?.trim() || null,
        dto.hours || 1,
        validLinkerId,
        learningMethod,
        assessmentMethod,
      ],
    );

    const resultRows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT t.*, 
              s.name as subject_name, s.code as subject_code,
              u.name as unit_name, u.code as unit_code, u.bloom_level as unit_bloom_level,
              l.code as cbme_code, l.name as cbme_name
       FROM topics t
       LEFT JOIN subjects s ON (s.id::text = t.subject_id::text OR s.code::text = t.subject_code::text)
       LEFT JOIN units u ON (u.id::text = t.unit_id::text OR u.code::text = t.unit_code::text)
       LEFT JOIN professional_linkers l ON l.id::text = t.linker_id::text
       WHERE t.id = $1`,
      [rows[0].id],
    ).catch(() => []);

    const colleges = await this.listColleges();
    const currentCollege = colleges.find((c: any) => c.slug === slug || c.id === dto.college_id || c.code === dto.college_id);

    return {
      ...(resultRows[0] || rows[0]),
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    };
  }

  async updateTopic(id: string, dto: UpdateTopicMasterDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.collegeSlug || dto.college_id || dto.collegeId);
    await this.ensureAdminMasterTables(slug);

    // Resolve subject if string code or UUID
    let subjectId = dto.subject_id;
    let subjectCode = dto.subject_code;
    let courseCd = dto.course_cd;
    let branchCd = dto.branch_cd;
    const subSearch = dto.subject_code || dto.subject_id;
    if (subSearch) {
      const subRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, course_cd, branch_cd FROM subjects WHERE id::text = $1 OR code = $1 OR sub_addinfo = $1 LIMIT 1`,
        [subSearch],
      ).catch(() => []);
      if (subRows.length > 0) {
        subjectId = subRows[0].id;
        subjectCode = subRows[0].code;
        courseCd = courseCd || subRows[0].course_cd;
        branchCd = branchCd || subRows[0].branch_cd;
      }
    }

    // Resolve unit if string code or UUID (scoped by subject to prevent mixing)
    let unitId = dto.unit_id;
    let unitCode = dto.unit_code;
    let bloomLevel = dto.bloom_level;
    const unitSearch = dto.unit_code || dto.unit_id;
    if (unitSearch) {
      const unitRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, bloom_level, course_cd, branch_cd FROM units 
         WHERE (id::text = $1 OR code = $1)
           AND ($2::text IS NULL OR subject_id::text = $2 OR subject_code = $3)
         LIMIT 1`,
        [unitSearch, subjectId || null, subjectCode || null],
      ).catch(() => []);
      if (unitRows.length > 0) {
        unitId = unitRows[0].id;
        unitCode = unitRows[0].code;
        bloomLevel = bloomLevel || unitRows[0].bloom_level;
        courseCd = courseCd || unitRows[0].course_cd;
        branchCd = branchCd || unitRows[0].branch_cd;
      }
    }

    // Resolve batch if string code or UUID
    let batchId: string | undefined | null = dto.batch_id || (dto as any).batchId;
    let batchCd = dto.batch_cd;
    let batchYear = dto.batch_year || (dto as any).batchYear;
    if (batchId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(batchId))) {
      const bRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, year, batch_cd FROM batches WHERE id::text = $1 OR batch_cd = $1 OR code = $1 OR year::text = $1 LIMIT 1`,
        [batchId],
      ).catch(() => []);
      if (bRows.length > 0) {
        batchId = bRows[0].id;
        batchYear = batchYear || bRows[0].year;
        batchCd = batchCd || bRows[0].batch_cd;
      } else {
        batchId = null;
      }
    }
    const isBatchUuid = batchId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(batchId));
    const validBatchId = isBatchUuid ? batchId : null;

    const isSubjectUuid = subjectId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(subjectId));
    const validSubjectId = isSubjectUuid ? subjectId : null;

    const isUnitUuid = unitId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(unitId));
    const validUnitId = isUnitUuid ? unitId : null;

    const isLinkerUuid = dto.linker_id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(dto.linker_id));
    const validLinkerId = isLinkerUuid ? dto.linker_id : null;

    const learningMethod = dto.learning_method !== undefined ? dto.learning_method : (dto as any).learningMethod;
    const assessmentMethod = dto.assessment_method !== undefined ? dto.assessment_method : (dto as any).assessmentMethod;

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE topics
       SET subject_id = COALESCE($1, subject_id),
           subject_code = COALESCE($2, subject_code),
           unit_id = COALESCE($3, unit_id),
           unit_code = COALESCE($4, unit_code),
           course_cd = COALESCE($5, course_cd),
           branch_cd = COALESCE($6, branch_cd),
           batch_id = COALESCE($7, batch_id),
           batch_cd = COALESCE($8, batch_cd),
           batch_year = COALESCE($9, batch_year),
           sem_cd = COALESCE($10, sem_cd),
           semester = COALESCE($11, semester),
           sec_cd = COALESCE($12, sec_cd),
           section = COALESCE($13, section),
           bloom_level = COALESCE($14, bloom_level),
           code = COALESCE($15, code),
           name = COALESCE($16, name),
           description = COALESCE($17, description),
           hours = COALESCE($18, hours),
           is_active = COALESCE($19, is_active),
           linker_id = COALESCE($20, linker_id),
           learning_method = COALESCE($21, learning_method),
           assessment_method = COALESCE($22, assessment_method),
           updated_at = NOW()
       WHERE id = $23
       RETURNING *`,
      [
        validSubjectId,
        subjectCode || null,
        validUnitId,
        unitCode || null,
        courseCd || null,
        branchCd || null,
        validBatchId,
        batchCd || dto.batch_cd || null,
        batchYear || null,
        dto.sem_cd || null,
        dto.semester || null,
        dto.sec_cd || null,
        dto.section || null,
        bloomLevel || null,
        dto.code ? dto.code.trim().toUpperCase() : null,
        dto.name ? dto.name.trim() : null,
        dto.description !== undefined ? dto.description : null,
        dto.hours || null,
        dto.is_active,
        validLinkerId,
        learningMethod !== undefined ? learningMethod : null,
        assessmentMethod !== undefined ? assessmentMethod : null,
        id,
      ],
    );
    if (rows.length === 0) throw new NotFoundException('Topic not found');

    const resultRows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT t.*, 
              s.name as subject_name, s.code as subject_code,
              u.name as unit_name, u.code as unit_code, u.bloom_level as unit_bloom_level,
              l.code as cbme_code, l.name as cbme_name
       FROM topics t
       LEFT JOIN subjects s ON (s.id::text = t.subject_id::text OR s.code::text = t.subject_code::text)
       LEFT JOIN units u ON (u.id::text = t.unit_id::text OR u.code::text = t.unit_code::text)
       LEFT JOIN professional_linkers l ON l.id::text = t.linker_id::text
       WHERE t.id = $1`,
      [id],
    ).catch(() => []);

    const colleges = await this.listColleges();
    const currentCollege = colleges.find((c: any) => c.slug === slug || c.id === dto.college_id || c.code === dto.college_id);

    return {
      ...(resultRows[0] || rows[0]),
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    };
  }

  async deleteTopic(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    try {
      await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE competencies SET topic_id = NULL WHERE topic_id = $1`,
        [id],
      );
    } catch (e) { }
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM topics WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Topic deleted successfully' };
  }

  // ─── 5. COMPETENCY / SUB-TOPIC MASTER ──────────────────────────────────────────
  async listCompetencies(
    tenantSlug?: string,
    topicId?: string,
    topicCode?: string,
    unitId?: string,
    unitCode?: string,
    subjectId?: string,
    subjectCode?: string,
  ) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const colleges = await this.listColleges();

    const targetTopic = (topicId || topicCode || '').trim();
    const targetUnit = (unitId || unitCode || '').trim();
    const targetSub = (subjectId || subjectCode || '').trim();

    const whereConditions: string[] = [];
    const params: any[] = [];
    let pIdx = 1;

    if (topicId && topicCode && topicId !== topicCode) {
      whereConditions.push(`(c.topic_id::text = $${pIdx} OR c.topic_code = $${pIdx} OR c.topic_code = $${pIdx + 1} OR t.code = $${pIdx + 1} OR t.code = $${pIdx} OR t.id::text = $${pIdx})`);
      params.push(topicId, topicCode);
      pIdx += 2;
    } else {
      const targetTopic = (topicId || topicCode || '').trim();
      if (targetTopic) {
        whereConditions.push(`(c.topic_id::text = $${pIdx} OR c.topic_code = $${pIdx} OR t.code = $${pIdx} OR t.id::text = $${pIdx})`);
        params.push(targetTopic);
        pIdx++;
      }
    }
    if (targetUnit) {
      whereConditions.push(`(c.unit_id::text = $${pIdx} OR c.unit_code = $${pIdx} OR u.code = $${pIdx} OR u.id::text = $${pIdx})`);
      params.push(targetUnit);
      pIdx++;
    }
    if (subjectId && subjectCode && subjectId.trim() !== subjectCode.trim()) {
      whereConditions.push(`(
        c.subject_id::text = $${pIdx} OR c.subject_id::text = $${pIdx + 1} OR 
        c.subject_code = $${pIdx} OR c.subject_code = $${pIdx + 1} OR 
        s.code = $${pIdx} OR s.code = $${pIdx + 1} OR 
        s.id::text = $${pIdx} OR s.id::text = $${pIdx + 1} OR
        s.sub_addinfo = $${pIdx} OR s.sub_addinfo = $${pIdx + 1}
      )`);
      params.push(subjectId.trim(), subjectCode.trim());
      pIdx += 2;
    } else {
      const targetSub = (subjectId || subjectCode || '').trim();
      if (targetSub) {
        whereConditions.push(`(
          c.subject_id::text = $${pIdx} OR 
          c.subject_code = $${pIdx} OR 
          s.code = $${pIdx} OR 
          s.id::text = $${pIdx} OR
          s.sub_addinfo = $${pIdx}
        )`);
        params.push(targetSub);
        pIdx++;
      }
    }

    const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';

    if (slug === 'all') {
      const activeTenants = colleges.filter((c: any) => c.slug);
      const allCompetencies: any[] = [];
      for (const col of activeTenants) {
        try {
          const compQuery = `
            SELECT * FROM (
              SELECT DISTINCT ON (c.id)
                c.*, 
                s.name as subject_name,
                COALESCE(c.subject_code::text, s.code::text, t.subject_code::text, u.subject_code::text) as subject_code,
                COALESCE(c.subject_id::text, s.id::text, t.subject_id::text, u.subject_id::text) as subject_id,
                u.name as unit_name,
                COALESCE(c.unit_code::text, u.code::text, t.unit_code::text) as unit_code,
                COALESCE(c.unit_id::text, u.id::text, t.unit_id::text) as unit_id,
                u.description as unit_description,
                t.name as topic_name,
                COALESCE(c.topic_code::text, t.code::text) as topic_code,
                COALESCE(c.topic_id::text, t.id::text) as topic_id,
                t.description as topic_description,
                l.code as cbme_code, l.name as cbme_name,
                COALESCE(c.course_cd::text, t.course_cd::text, u.course_cd::text, s.course_cd::text) as course_cd,
                COALESCE(c.branch_cd::text, t.branch_cd::text, u.branch_cd::text, s.branch_cd::text) as branch_cd
              FROM competencies c
              LEFT JOIN subjects s ON (s.id::text = c.subject_id::text OR s.code::text = c.subject_id::text OR s.code::text = c.subject_code::text OR s.sub_addinfo = c.subject_code::text)
              LEFT JOIN units u ON (u.id::text = c.unit_id::text OR (u.code::text = c.unit_code::text AND (u.subject_id::text = c.subject_id::text OR u.subject_code = c.subject_code)))
              LEFT JOIN topics t ON (t.id::text = c.topic_id::text OR (t.code::text = c.topic_code::text AND (t.subject_id::text = c.subject_id::text OR t.subject_code = c.subject_code)))
              LEFT JOIN professional_linkers l ON l.id::text = c.linker_id::text
              ${whereClause}
              ORDER BY c.id
            ) sub
            ORDER BY sub.created_at DESC, sub.code ASC
          `;
          const rows = await this.tenantSchemaService.queryInTenant(
            col.slug,
            compQuery,
            params,
          );
          rows.forEach((r: any) => {
            allCompetencies.push({
              ...r,
              college_id: col.id,
              college_name: col.name,
              college_code: col.code,
              college_slug: col.slug,
            });
          });
        } catch (err) {
          // Schema might not exist yet
        }
      }
      return allCompetencies;
    }

    const currentCollege = colleges.find((c: any) => c.slug === slug);
    await this.ensureAdminMasterTables(slug);
    const compQuery = `
      SELECT * FROM (
        SELECT DISTINCT ON (c.id)
          c.*, 
          s.name as subject_name,
          COALESCE(c.subject_code::text, s.code::text, t.subject_code::text, u.subject_code::text) as subject_code,
          COALESCE(c.subject_id::text, s.id::text, t.subject_id::text, u.subject_id::text) as subject_id,
          u.name as unit_name,
          COALESCE(c.unit_code::text, u.code::text, t.unit_code::text) as unit_code,
          COALESCE(c.unit_id::text, u.id::text, t.unit_id::text) as unit_id,
          u.description as unit_description,
          t.name as topic_name,
          COALESCE(c.topic_code::text, t.code::text) as topic_code,
          COALESCE(c.topic_id::text, t.id::text) as topic_id,
          t.description as topic_description,
          l.code as cbme_code, l.name as cbme_name,
          COALESCE(c.course_cd::text, t.course_cd::text, u.course_cd::text, s.course_cd::text) as course_cd,
          COALESCE(c.branch_cd::text, t.branch_cd::text, u.branch_cd::text, s.branch_cd::text) as branch_cd
        FROM competencies c
        LEFT JOIN subjects s ON (s.id::text = c.subject_id::text OR s.code::text = c.subject_id::text OR s.code::text = c.subject_code::text OR s.sub_addinfo = c.subject_code::text)
        LEFT JOIN units u ON (u.id::text = c.unit_id::text OR (u.code::text = c.unit_code::text AND (u.subject_id::text = c.subject_id::text OR u.subject_code = c.subject_code)))
        LEFT JOIN topics t ON (t.id::text = c.topic_id::text OR (t.code::text = c.topic_code::text AND (t.subject_id::text = c.subject_id::text OR t.subject_code = c.subject_code)))
        LEFT JOIN professional_linkers l ON l.id::text = c.linker_id::text
        ${whereClause}
        ORDER BY c.id
      ) sub
      ORDER BY sub.created_at DESC, sub.code ASC
    `;
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      compQuery,
      params,
    );

    return rows.map((r: any) => ({
      ...r,
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    }));
  }

  async createCompetency(dto: CreateCompetencyMasterDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.collegeSlug || dto.college_id || dto.collegeId);
    await this.ensureAdminMasterTables(slug);

    // Resolve subject if string code or UUID
    let subjectId = dto.subject_id || dto.subjectId;
    let subjectCode = dto.subject_code || dto.subjectCode;
    let courseCd = dto.course_cd || dto.courseCd;
    let branchCd = dto.branch_cd || dto.branchCd;
    const subSearch = dto.subject_code || dto.subjectCode || dto.subject_id || dto.subjectId;
    if (subSearch) {
      const subRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, course_cd, branch_cd FROM subjects WHERE id::text = $1 OR code = $1 OR sub_addinfo = $1 LIMIT 1`,
        [subSearch],
      ).catch(() => []);
      if (subRows.length > 0) {
        subjectId = subRows[0].id;
        subjectCode = subRows[0].code;
        courseCd = courseCd || subRows[0].course_cd;
        branchCd = branchCd || subRows[0].branch_cd;
      }
    }

    // Resolve unit if string code or UUID (scoped by subject)
    let unitId = dto.unit_id || dto.unitId;
    let unitCode = dto.unit_code || dto.unitCode;
    const unitSearch = dto.unit_code || dto.unitCode || dto.unit_id || dto.unitId;
    if (unitSearch) {
      const unitRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, course_cd, branch_cd FROM units 
         WHERE (id::text = $1 OR code = $1)
           AND ($2::text IS NULL OR subject_id::text = $2 OR subject_code = $3)
         LIMIT 1`,
        [unitSearch, subjectId || null, subjectCode || null],
      ).catch(() => []);
      if (unitRows.length > 0) {
        unitId = unitRows[0].id;
        unitCode = unitRows[0].code;
        courseCd = courseCd || unitRows[0].course_cd;
        branchCd = branchCd || unitRows[0].branch_cd;
      }
    }

    // Resolve topic if string code or UUID (scoped by subject)
    let topicId = dto.topic_id || dto.topicId;
    let topicCode = dto.topic_code || dto.topicCode;
    let bloomLevel = dto.bloom_level || dto.bloomLevel;
    const topicSearch = dto.topic_code || dto.topicCode || dto.topic_id || dto.topicId;
    if (topicSearch) {
      const topicRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, bloom_level, unit_id, unit_code, subject_id, subject_code, course_cd, branch_cd FROM topics 
         WHERE (id::text = $1 OR code = $1)
           AND ($2::text IS NULL OR subject_id::text = $2 OR subject_code = $3)
         LIMIT 1`,
        [topicSearch, subjectId || null, subjectCode || null],
      ).catch(() => []);
      if (topicRows.length > 0) {
        topicId = topicRows[0].id;
        topicCode = topicRows[0].code;
        bloomLevel = bloomLevel || topicRows[0].bloom_level;
        unitId = unitId || topicRows[0].unit_id;
        unitCode = unitCode || topicRows[0].unit_code;
        subjectId = subjectId || topicRows[0].subject_id;
        subjectCode = subjectCode || topicRows[0].subject_code;
        courseCd = courseCd || topicRows[0].course_cd;
        branchCd = branchCd || topicRows[0].branch_cd;
      }
    }

    const colleges = await this.listColleges();
    const currentCollege = colleges.find((c: any) => c.slug === slug || c.id === dto.college_id || c.code === dto.college_id);

    // Ensure all required columns exist — pre-flight migration for competencies table
    await this.tenantSchemaService.queryInTenant(
      slug,
      `ALTER TABLE competencies
         ADD COLUMN IF NOT EXISTS subject_code      VARCHAR(50),
         ADD COLUMN IF NOT EXISTS unit_code         VARCHAR(50),
         ADD COLUMN IF NOT EXISTS topic_id          UUID,
         ADD COLUMN IF NOT EXISTS topic_code        VARCHAR(50),
         ADD COLUMN IF NOT EXISTS course_cd         VARCHAR(50),
         ADD COLUMN IF NOT EXISTS branch_cd         VARCHAR(50),
         ADD COLUMN IF NOT EXISTS batch_year        VARCHAR(20),
         ADD COLUMN IF NOT EXISTS name              VARCHAR(200),
         ADD COLUMN IF NOT EXISTS bloom_level       VARCHAR(50) DEFAULT 'KL-2 (Understand)',
         ADD COLUMN IF NOT EXISTS learning_method   VARCHAR(100),
         ADD COLUMN IF NOT EXISTS assessment_method VARCHAR(100),
         ADD COLUMN IF NOT EXISTS updated_at        TIMESTAMPTZ DEFAULT NOW()`,
    ).catch(() => { });

    // If batch items provided
    if (dto.items && Array.isArray(dto.items) && dto.items.length > 0) {
      const insertedList: any[] = [];
      for (const item of dto.items) {
        const rows = await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO competencies (subject_id, subject_code, unit_id, unit_code, topic_id, topic_code, course_cd, branch_cd, batch_year, code, name, description, domain, level, bloom_level, is_core, is_active, linker_id)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, true, $17)
           RETURNING *`,
          [
            subjectId || null,
            subjectCode || null,
            unitId || null,
            unitCode || null,
            topicId || null,
            topicCode || null,
            courseCd || null,
            branchCd || null,
            dto.batch_year || dto.batchYear || null,
            item.code.trim().toUpperCase(),
            item.name?.trim() || null,
            item.description.trim(),
            item.domain || dto.domain || 'Knowledge',
            item.level || dto.level || 'Knows How',
            item.bloom_level || bloomLevel || 'KL-2 (Understand)',
            item.is_core ?? true,
            dto.linker_id || dto.linkerId || null,
          ],
        );
        insertedList.push({
          ...rows[0],
          college_id: currentCollege?.id,
          college_name: currentCollege?.name,
          college_code: currentCollege?.code,
          college_slug: slug,
        });
      }
      return insertedList[0] || { success: true };
    }

    const learningMethod = dto.learning_method || dto.learningMethod || null;
    const assessmentMethod = dto.assessment_method || dto.assessmentMethod || null;

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO competencies (subject_id, subject_code, unit_id, unit_code, topic_id, topic_code, course_cd, branch_cd, batch_year, code, name, description, domain, level, bloom_level, is_core, is_active, linker_id, learning_method, assessment_method)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, true, $17, $18, $19)
       RETURNING *`,
      [
        subjectId || null,
        subjectCode || null,
        unitId || null,
        unitCode || null,
        topicId || null,
        topicCode || null,
        courseCd || null,
        branchCd || null,
        dto.batch_year || dto.batchYear || null,
        (dto.code || '').trim().toUpperCase(),
        dto.name?.trim() || null,
        (dto.description || '').trim(),
        dto.domain || 'Knowledge',
        dto.level || 'Knows How',
        bloomLevel || 'KL-2 (Understand)',
        dto.is_core ?? dto.isCore ?? true,
        dto.linker_id || dto.linkerId || null,
        learningMethod,
        assessmentMethod,
      ],
    );

    return {
      ...rows[0],
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    };
  }

  async updateCompetency(id: string, dto: UpdateCompetencyMasterDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.collegeSlug || dto.college_id || dto.collegeId);
    await this.ensureAdminMasterTables(slug);

    // Resolve subject if string code or UUID
    let subjectId = dto.subject_id;
    let subjectCode = dto.subject_code;
    let courseCd = dto.course_cd;
    let branchCd = dto.branch_cd;
    const subSearch = dto.subject_code || dto.subject_id;
    if (subSearch) {
      const subRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, course_cd, branch_cd FROM subjects WHERE id::text = $1 OR code = $1 OR sub_addinfo = $1 LIMIT 1`,
        [subSearch],
      ).catch(() => []);
      if (subRows.length > 0) {
        subjectId = subRows[0].id;
        subjectCode = subRows[0].code;
        courseCd = courseCd || subRows[0].course_cd;
        branchCd = branchCd || subRows[0].branch_cd;
      }
    }

    // Resolve unit if string code or UUID (scoped by subject)
    let unitId = dto.unit_id;
    let unitCode = dto.unit_code;
    const unitSearch = dto.unit_code || dto.unit_id;
    if (unitSearch) {
      const unitRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, course_cd, branch_cd FROM units 
         WHERE (id::text = $1 OR code = $1)
           AND ($2::text IS NULL OR subject_id::text = $2 OR subject_code = $3)
         LIMIT 1`,
        [unitSearch, subjectId || null, subjectCode || null],
      ).catch(() => []);
      if (unitRows.length > 0) {
        unitId = unitRows[0].id;
        unitCode = unitRows[0].code;
        courseCd = courseCd || unitRows[0].course_cd;
        branchCd = branchCd || unitRows[0].branch_cd;
      }
    }

    // Resolve topic if string code or UUID (scoped by subject)
    let topicId = dto.topic_id;
    let topicCode = dto.topic_code;
    let bloomLevel = dto.bloom_level;
    const topicSearch = dto.topic_code || dto.topic_id;
    if (topicSearch) {
      const topicRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, bloom_level, unit_id, unit_code, subject_id, subject_code, course_cd, branch_cd FROM topics 
         WHERE (id::text = $1 OR code = $1)
           AND ($2::text IS NULL OR subject_id::text = $2 OR subject_code = $3)
         LIMIT 1`,
        [topicSearch, subjectId || null, subjectCode || null],
      ).catch(() => []);
      if (topicRows.length > 0) {
        topicId = topicRows[0].id;
        topicCode = topicRows[0].code;
        bloomLevel = bloomLevel || topicRows[0].bloom_level;
        unitId = unitId || topicRows[0].unit_id;
        unitCode = unitCode || topicRows[0].unit_code;
        subjectId = subjectId || topicRows[0].subject_id;
        subjectCode = subjectCode || topicRows[0].subject_code;
        courseCd = courseCd || topicRows[0].course_cd;
        branchCd = branchCd || topicRows[0].branch_cd;
      }
    }

    const learningMethod = dto.learning_method !== undefined ? dto.learning_method : dto.learningMethod;
    const assessmentMethod = dto.assessment_method !== undefined ? dto.assessment_method : dto.assessmentMethod;

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE competencies
       SET subject_id = COALESCE($1, subject_id),
           subject_code = COALESCE($2, subject_code),
           unit_id = COALESCE($3, unit_id),
           unit_code = COALESCE($4, unit_code),
           topic_id = COALESCE($5, topic_id),
           topic_code = COALESCE($6, topic_code),
           course_cd = COALESCE($7, course_cd),
           branch_cd = COALESCE($8, branch_cd),
           batch_year = COALESCE($9, batch_year),
           code = COALESCE($10, code),
           name = COALESCE($11, name),
           description = COALESCE($12, description),
           domain = COALESCE($13, domain),
           level = COALESCE($14, level),
           bloom_level = COALESCE($15, bloom_level),
           is_core = COALESCE($16, is_core),
           is_active = COALESCE($17, is_active),
           linker_id = COALESCE($18, linker_id),
           learning_method = COALESCE($19, learning_method),
           assessment_method = COALESCE($20, assessment_method),
           updated_at = NOW()
       WHERE id = $21
       RETURNING *`,
      [
        subjectId || null,
        subjectCode || null,
        unitId || null,
        unitCode || null,
        topicId || null,
        topicCode || null,
        courseCd || null,
        branchCd || null,
        dto.batch_year || null,
        dto.code ? dto.code.trim().toUpperCase() : null,
        dto.name ? dto.name.trim() : null,
        dto.description !== undefined ? dto.description : null,
        dto.domain || null,
        dto.level || null,
        bloomLevel || null,
        dto.is_core,
        dto.is_active,
        dto.linker_id || null,
        id,
      ],
    );
    if (rows.length === 0) throw new NotFoundException('Competency not found');

    const colleges = await this.listColleges();
    const currentCollege = colleges.find((c: any) => c.slug === slug || c.id === dto.college_id || c.code === dto.college_id);

    return {
      ...rows[0],
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    };
  }

  async deleteCompetency(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM competencies WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Competency deleted successfully' };
  }

  // ─── 6. DELIVERY TYPES ─────────────────────────────────────────────────────
  async listDeliveryTypes(tenantSlug?: string) {
    const colleges = await this.listColleges();

    if (tenantSlug && tenantSlug !== 'all') {
      const slug = await this.resolveTenantSlug(tenantSlug);
      const targetCollege = colleges.find(c => c.slug === slug || c.code === slug || c.id === slug);
      const collegeId = targetCollege?.id || slug;
      const collegeName = targetCollege?.name || (slug.toLowerCase().includes('srms') ? 'SRMS Institution' : slug.toUpperCase());
      const collegeCode = targetCollege?.code || '';

      let rows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT DISTINCT ON (code) * FROM delivery_types ORDER BY code ASC`,
      ).catch(() => []);

      // If empty, auto-seed standard delivery types
      if (!rows || rows.length === 0) {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO delivery_types (code, name, is_active)
           VALUES 
             ('TH', 'Theory', true),
             ('PR', 'Practical / Lab', true),
             ('TUT', 'Tutorial', true),
             ('SDL', 'Self Directed Learning', true),
             ('SGT', 'Small Group Teaching', true),
             ('DOAP', 'Demonstration / DOAP Session', true)
           ON CONFLICT (code) DO NOTHING`,
        ).catch(() => { });

        rows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT DISTINCT ON (code) * FROM delivery_types ORDER BY code ASC`,
        ).catch(() => []);
      }

      if (!rows || rows.length === 0) {
        rows = [
          { id: '1', code: 'TH', name: 'Theory', is_active: true },
          { id: '2', code: 'PR', name: 'Practical / Lab', is_active: true },
          { id: '3', code: 'TUT', name: 'Tutorial', is_active: true },
          { id: '4', code: 'SDL', name: 'Self Directed Learning', is_active: true },
          { id: '5', code: 'SGT', name: 'Small Group Teaching', is_active: true },
          { id: '6', code: 'DOAP', name: 'Demonstration / DOAP Session', is_active: true },
        ];
      }

      return rows.map(r => ({
        ...r,
        college_id: collegeId,
        college_name: collegeName,
        college_code: collegeCode,
        college_slug: slug,
      }));
    }

    // tenant === 'all' or default
    const allItems: any[] = [];
    const seen = new Set<string>();
    for (const col of colleges) {
      if (!col.slug) continue;
      let rows = await this.tenantSchemaService.queryInTenant(
        col.slug,
        `SELECT DISTINCT ON (code) * FROM delivery_types ORDER BY code ASC`,
      ).catch(() => []);

      if (!rows || rows.length === 0) {
        await this.tenantSchemaService.queryInTenant(
          col.slug,
          `INSERT INTO delivery_types (code, name, is_active)
           VALUES 
             ('TH', 'Theory', true),
             ('PR', 'Practical / Lab', true),
             ('TUT', 'Tutorial', true),
             ('SDL', 'Self Directed Learning', true),
             ('SGT', 'Small Group Teaching', true),
             ('DOAP', 'Demonstration / DOAP Session', true)
           ON CONFLICT (code) DO NOTHING`,
        ).catch(() => { });

        rows = await this.tenantSchemaService.queryInTenant(
          col.slug,
          `SELECT DISTINCT ON (code) * FROM delivery_types ORDER BY code ASC`,
        ).catch(() => []);
      }

      for (const r of rows) {
        if (!seen.has(r.code)) {
          seen.add(r.code);
          allItems.push({
            ...r,
            college_id: col.id,
            college_name: col.name,
            college_code: col.code,
            college_slug: col.slug,
          });
        }
      }
    }

    if (allItems.length === 0) {
      return [
        { id: '1', code: 'TH', name: 'Theory', is_active: true, college_id: '1', college_name: 'SRMS CET,BAREILLY', college_code: '1', college_slug: 'srms-cet-bareilly' },
        { id: '2', code: 'PR', name: 'Practical / Lab', is_active: true, college_id: '1', college_name: 'SRMS CET,BAREILLY', college_code: '1', college_slug: 'srms-cet-bareilly' },
        { id: '3', code: 'TUT', name: 'Tutorial', is_active: true, college_id: '1', college_name: 'SRMS CET,BAREILLY', college_code: '1', college_slug: 'srms-cet-bareilly' },
        { id: '4', code: 'SDL', name: 'Self Directed Learning', is_active: true, college_id: '1', college_name: 'SRMS CET,BAREILLY', college_code: '1', college_slug: 'srms-cet-bareilly' },
        { id: '5', code: 'SGT', name: 'Small Group Teaching', is_active: true, college_id: '1', college_name: 'SRMS CET,BAREILLY', college_code: '1', college_slug: 'srms-cet-bareilly' },
        { id: '6', code: 'DOAP', name: 'Demonstration / DOAP Session', is_active: true, college_id: '1', college_name: 'SRMS CET,BAREILLY', college_code: '1', college_slug: 'srms-cet-bareilly' },
      ];
    }

    return allItems;
  }

  async createDeliveryType(dto: CreateDeliveryTypeDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.collegeSlug || dto.college_id || dto.collegeId);
    await this.ensureAdminMasterTables(slug);
    const existing = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT id FROM delivery_types WHERE code = $1`,
      [dto.code.toUpperCase()],
    );
    if (existing.length > 0) {
      throw new BadRequestException(`Delivery type with code '${dto.code}' already exists.`);
    }
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO delivery_types (code, name, description, is_active)
       VALUES ($1, $2, $3, true)
       RETURNING *`,
      [dto.code.toUpperCase(), dto.name, dto.description || null],
    );
    return rows[0];
  }

  async updateDeliveryType(id: string, dto: UpdateDeliveryTypeDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.collegeSlug || dto.college_id || dto.collegeId);
    await this.ensureAdminMasterTables(slug);
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE delivery_types
       SET code = COALESCE($1, code),
           name = COALESCE($2, name),
           description = COALESCE($3, description),
           is_active = COALESCE($4, is_active)
       WHERE id = $5
       RETURNING *`,
      [dto.code?.toUpperCase(), dto.name, dto.description !== undefined ? dto.description : null, dto.is_active ?? dto.isActive, id],
    );
    if (rows.length === 0) throw new NotFoundException('Delivery type not found');
    return rows[0];
  }

  async deleteDeliveryType(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM delivery_types WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Delivery type deleted successfully' };
  }

  // ─── 7. SUBJECT OFFERINGS ──────────────────────────────────────────────────
  async listSubjectOfferings(tenantSlug?: string) {
    const colleges = await this.listColleges();

    if (tenantSlug && tenantSlug !== 'all') {
      const slug = await this.resolveTenantSlug(tenantSlug);
      await this.ensureAdminMasterTables(slug);
      const targetCollege = colleges.find(c => c.slug === slug || c.code === slug || c.id === slug);
      const collegeId = targetCollege?.id || slug;
      const collegeName = targetCollege?.name || (slug.toLowerCase().includes('srms') ? 'SRMS Institution' : slug.toUpperCase());
      const collegeCode = targetCollege?.code || '';

      const offeringQuery = `
        SELECT * FROM (
          SELECT DISTINCT ON (so.id)
            so.*, 
            s.name AS subject_name, s.code AS subject_code,
            COALESCE(c.name, s.course_name, so.course_cd) AS course_name,
            COALESCE(so.course_cd, s.course_cd, c.course_cd, c.code) AS course_cd,
            COALESCE(d.name, so.branch_cd, s.branch_cd) AS branch_name,
            COALESCE(so.branch_cd, s.branch_cd, d.branch_cd, d.code) AS branch_cd,
            COALESCE(so.section, sec.name, so.section_code) AS section_name,
            CASE
              WHEN so.semester IS NOT NULL AND p.name IS NOT NULL AND p.name ILIKE '%Semester%' AND p.phase_order IS NOT NULL AND p.phase_order::text != so.semester::text THEN 'Semester ' || so.semester
              ELSE COALESCE(p.name, CASE WHEN so.semester IS NOT NULL THEN 'Semester ' || so.semester ELSE NULL END, 'Academic Phase')
            END AS prof_name,
            COALESCE(dt.name, CASE WHEN so.dtype_code = 'PR' THEN 'Practical' WHEN so.dtype_code = 'VA' THEN 'Value Addition' WHEN so.dtype_code IN ('TU', 'TUT') THEN 'Tutorial' ELSE 'Theory' END) AS dtype_name,
            COALESCE(so.dtype_code, dt.code, CASE WHEN dt.name ILIKE '%Practical%' THEN 'PR' WHEN dt.name ILIKE '%Value%' THEN 'VA' WHEN dt.name ILIKE '%Tutorial%' THEN 'TUT' ELSE 'TH' END) AS dtype_code,
            (SELECT COUNT(*) FROM attendance_sessions ass WHERE ass.offering_id::text = so.id::text OR (ass.subject_id::text = so.subject_id::text AND ass.offering_id IS NULL)) AS attendance_sessions_count
          FROM subject_offerings so
          LEFT JOIN subjects s ON s.id::text = so.subject_id::text
          LEFT JOIN courses c ON (c.course_cd::text = COALESCE(so.course_cd, s.course_cd)::text OR c.code::text = COALESCE(so.course_cd, s.course_cd)::text)
          LEFT JOIN departments d ON (d.branch_cd::text = COALESCE(so.branch_cd, s.branch_cd)::text OR d.code::text = COALESCE(so.branch_cd, s.branch_cd)::text)
            AND (d.course_cd::text = COALESCE(so.course_cd, s.course_cd)::text OR COALESCE(so.course_cd, s.course_cd) IS NULL)
          LEFT JOIN sections sec ON sec.id::text = so.section_id::text
          LEFT JOIN professional_phases p ON p.id::text = so.prof_id::text
          LEFT JOIN delivery_types dt ON dt.id::text = so.dtype_id::text
          ORDER BY so.id
        ) sub
        ORDER BY sub.subject_name ASC NULLS LAST, sub.phase_order ASC NULLS LAST, sub.id ASC
      `;
      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        offeringQuery,
      ).catch(() => []);

      return rows.map(r => ({
        ...r,
        college_id: collegeId,
        college_name: collegeName,
        college_code: collegeCode,
        college_slug: slug,
      }));
    }

    // List subject offerings across all colleges
    const allOfferings: any[] = [];
    for (const col of colleges) {
      try {
        await this.ensureAdminMasterTables(col.slug);
        const offeringQuery = `
          SELECT * FROM (
            SELECT DISTINCT ON (so.id)
              so.*, 
              s.name AS subject_name, s.code AS subject_code,
              COALESCE(c.name, s.course_name, so.course_cd) AS course_name,
              COALESCE(so.course_cd, s.course_cd, c.course_cd, c.code) AS course_cd,
              COALESCE(d.name, so.branch_cd, s.branch_cd) AS branch_name,
              COALESCE(so.branch_cd, s.branch_cd, d.branch_cd, d.code) AS branch_cd,
              COALESCE(so.section, sec.name, so.section_code) AS section_name,
              CASE
                WHEN so.semester IS NOT NULL AND p.name IS NOT NULL AND p.name ILIKE '%Semester%' AND p.phase_order IS NOT NULL AND p.phase_order::text != so.semester::text THEN 'Semester ' || so.semester
                ELSE COALESCE(p.name, CASE WHEN so.semester IS NOT NULL THEN 'Semester ' || so.semester ELSE NULL END, 'Academic Phase')
              END AS prof_name,
              COALESCE(dt.name, CASE WHEN so.dtype_code = 'PR' THEN 'Practical' WHEN so.dtype_code = 'VA' THEN 'Value Addition' WHEN so.dtype_code IN ('TU', 'TUT') THEN 'Tutorial' ELSE 'Theory' END) AS dtype_name,
              COALESCE(so.dtype_code, dt.code, CASE WHEN dt.name ILIKE '%Practical%' THEN 'PR' WHEN dt.name ILIKE '%Value%' THEN 'VA' WHEN dt.name ILIKE '%Tutorial%' THEN 'TUT' ELSE 'TH' END) AS dtype_code,
              (SELECT COUNT(*) FROM attendance_sessions ass WHERE ass.offering_id::text = so.id::text OR (ass.subject_id::text = so.subject_id::text AND ass.offering_id IS NULL)) AS attendance_sessions_count
            FROM subject_offerings so
            LEFT JOIN subjects s ON s.id::text = so.subject_id::text
            LEFT JOIN courses c ON (c.course_cd::text = COALESCE(so.course_cd, s.course_cd)::text OR c.code::text = COALESCE(so.course_cd, s.course_cd)::text)
            LEFT JOIN departments d ON (d.branch_cd::text = COALESCE(so.branch_cd, s.branch_cd)::text OR d.code::text = COALESCE(so.branch_cd, s.branch_cd)::text)
              AND (d.course_cd::text = COALESCE(so.course_cd, s.course_cd)::text OR COALESCE(so.course_cd, s.course_cd) IS NULL)
            LEFT JOIN sections sec ON sec.id::text = so.section_id::text
            LEFT JOIN professional_phases p ON p.id::text = so.prof_id::text
            LEFT JOIN delivery_types dt ON dt.id::text = so.dtype_id::text
            ORDER BY so.id
          ) sub
          ORDER BY sub.subject_name ASC NULLS LAST, sub.phase_order ASC NULLS LAST, sub.id ASC
        `;
        const rows = await this.tenantSchemaService.queryInTenant(
          col.slug,
          offeringQuery,
        ).catch(() => []);

        allOfferings.push(
          ...rows.map(r => ({
            ...r,
            college_id: col.id,
            college_name: col.name,
            college_code: col.code,
            college_slug: col.slug,
          })),
        );
      } catch (err) { }
    }
    return allOfferings;
  }

  async createSubjectOffering(dto: CreateSubjectOfferingDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.collegeSlug || dto.college_id || dto.collegeId);
    await this.ensureAdminMasterTables(slug);

    // 1. Resolve Subject
    let subjectId = dto.subject_id || dto.subjectId;
    let subCode = dto.subject_code || dto.subjectCode;
    let subCourseCd = dto.course_cd || dto.courseCd;
    let subBranchCd = dto.branch_cd || dto.branchCd;

    const subjectSearch = subCode || subjectId;
    if (subjectSearch) {
      const subRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, course_cd, branch_cd FROM subjects WHERE id::text = $1 OR code = $1 LIMIT 1`,
        [subjectSearch],
      ).catch(() => []);
      if (subRows.length > 0) {
        subjectId = subRows[0].id;
        subCode = subRows[0].code;
        if (!subCourseCd && subRows[0].course_cd) subCourseCd = subRows[0].course_cd;
        if (!subBranchCd && subRows[0].branch_cd) subBranchCd = subRows[0].branch_cd;
      }
    }
    if (!subjectId) {
      const subFallback = await this.tenantSchemaService.queryInTenant(slug, `SELECT id, code, course_cd, branch_cd FROM subjects LIMIT 1`).catch(() => []);
      if (subFallback.length > 0) {
        subjectId = subFallback[0].id;
        subCode = subFallback[0].code;
        if (!subCourseCd && subFallback[0].course_cd) subCourseCd = subFallback[0].course_cd;
        if (!subBranchCd && subFallback[0].branch_cd) subBranchCd = subFallback[0].branch_cd;
      }
    }

    // 2. Resolve Professional Phase scoped by course
    const courseCdVal = subCourseCd || dto.course_cd || dto.courseCd || null;
    const branchCdVal = subBranchCd || dto.branch_cd || dto.branchCd || null;
    const semVal = Number(dto.semester) || (dto.phase_order ? Number(dto.phase_order) : 5);
    const phaseOrderVal = dto.phase_order !== undefined ? Number(dto.phase_order) : semVal;

    let profId = dto.prof_id || dto.profId;
    // If profId was provided, verify it actually matches this course
    if (profId && courseCdVal) {
      const checkRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM professional_phases WHERE id::text = $1 AND (course_cd = $2 OR course_cd IS NULL) LIMIT 1`,
        [profId, String(courseCdVal)],
      ).catch(() => []);
      if (checkRows.length === 0) {
        profId = undefined; // Belonged to another course, reset to resolve correctly below
      }
    }

    if (!profId && phaseOrderVal) {
      const profRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM professional_phases 
         WHERE phase_order = $1 AND (course_cd = $2 OR course_cd IS NULL) 
         ORDER BY (CASE WHEN course_cd = $2 THEN 0 ELSE 1 END) ASC LIMIT 1`,
        [phaseOrderVal, String(courseCdVal || '')],
      ).catch(() => []);
      if (profRows.length > 0) profId = profRows[0].id;
    }

    if (!profId && phaseOrderVal) {
      const profRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM professional_phases WHERE phase_order = $1 LIMIT 1`,
        [phaseOrderVal],
      ).catch(() => []);
      if (profRows.length > 0) profId = profRows[0].id;
    }

    if (!profId) {
      const profFallback = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM professional_phases WHERE (course_cd = $1 OR course_cd IS NULL) ORDER BY (CASE WHEN course_cd = $1 THEN 0 ELSE 1 END) ASC LIMIT 1`,
        [String(courseCdVal || '')],
      ).catch(() => []);
      if (profFallback.length > 0) {
        profId = profFallback[0].id;
      } else {
        const newProf = await this.tenantSchemaService.queryInTenant(slug, `INSERT INTO professional_phases (name, phase_order, is_active) VALUES ('Semester 1', 1, true) RETURNING id`).catch(() => []);
        if (newProf.length > 0) profId = newProf[0].id;
      }
    }

    // 3. Resolve (or auto-create) Delivery Type
    let dtypeId = dto.dtype_id || dto.dtypeId;
    let dtypeCodeVal = dto.dtype_code || dto.dtypeCode || 'TH';
    const dtypeSearch = dtypeCodeVal || dtypeId;
    if (dtypeSearch) {
      let dtRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code FROM delivery_types WHERE id::text = $1 OR code ILIKE $1 LIMIT 1`,
        [dtypeSearch],
      ).catch(() => []);
      if (dtRows.length === 0) {
        const inserted = await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO delivery_types (code, name, is_active)
           VALUES ($1, $2, true)
           RETURNING id, code`,
          [dtypeSearch.toUpperCase(), dtypeSearch.toUpperCase() === 'TH' ? 'Theory' : (dtypeSearch.toUpperCase() === 'PR' ? 'Practical' : dtypeSearch)],
        ).catch(() => []);
        if (inserted.length > 0) {
          dtypeId = inserted[0].id;
          dtypeCodeVal = inserted[0].code;
        }
      } else {
        dtypeId = dtRows[0].id;
        dtypeCodeVal = dtRows[0].code;
      }
    }

    const batchYearVal = dto.batch_year || dto.batchYear || 2024;
    const hoursVal = dto.hours_allotted ?? dto.hoursAllotted ?? 0;
    const academicYearVal = dto.academic_year || dto.academicYear || '2024-2025';
    const isElectiveVal = dto.is_elective ?? dto.isElective ?? false;
    const batchIdVal = dto.batch_id || dto.batchId || null;
    const sectionIdVal = dto.section_id || dto.sectionId || null;
    const sectionCodeVal = dto.section_code || dto.sectionCode || dto.sec_cd || null;
    const secCdVal = dto.sec_cd || dto.secCd || (sectionCodeVal ? String(sectionCodeVal) : null);
    const sectionVal = dto.section || (secCdVal ? `Section ${secCdVal}` : null);

    // Support multiple delivery types under the same subject in one batch
    if (dto.items && Array.isArray(dto.items) && dto.items.length > 0) {
      let lastOfferingId: string = '';
      for (const it of dto.items) {
        let itDtypeId: string | null = null;
        let itDtypeCode: string = it.dtype_code || it.dtypeCode || it.dtype_id || it.dtypeId || 'TH';
        let dtRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id, code FROM delivery_types WHERE id::text = $1 OR code ILIKE $1 LIMIT 1`,
          [itDtypeCode],
        ).catch(() => []);
        if (dtRows.length === 0) {
          const inserted = await this.tenantSchemaService.queryInTenant(
            slug,
            `INSERT INTO delivery_types (code, name, is_active)
             VALUES ($1, $2, true)
             RETURNING id, code`,
            [itDtypeCode.toUpperCase(), itDtypeCode.toUpperCase() === 'TH' ? 'Theory' : (itDtypeCode.toUpperCase() === 'PR' ? 'Practical' : itDtypeCode)],
          ).catch(() => []);
          if (inserted.length > 0) {
            itDtypeId = inserted[0].id;
            itDtypeCode = inserted[0].code;
          }
        } else {
          itDtypeId = dtRows[0].id;
          itDtypeCode = dtRows[0].code;
        }
        if (!itDtypeId) continue;

        const itHours = it.hours_allotted ?? it.hoursAllotted ?? hoursVal;
        const existingIt = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id FROM subject_offerings 
           WHERE subject_id = $1 AND dtype_id = $2 AND batch_year = $3 
             AND (prof_id = $4 OR semester = $5)
             AND (section_code = $6 OR sec_cd = $6 OR $6 IS NULL)`,
          [subjectId, itDtypeId, batchYearVal, profId, semVal, secCdVal],
        ).catch(() => []);

        let itOfferingId: string;
        if (existingIt && existingIt.length > 0) {
          itOfferingId = existingIt[0].id;
          await this.tenantSchemaService.queryInTenant(
            slug,
            `UPDATE subject_offerings 
             SET hours_allotted = $1, academic_year = $2, semester = $3, is_elective = $4,
                 prof_id = COALESCE($5, prof_id),
                 phase_order = COALESCE($6, phase_order),
                 course_cd = COALESCE($7, course_cd),
                 branch_cd = COALESCE($8, branch_cd),
                 batch_id = COALESCE($9, batch_id),
                 section_id = COALESCE($10, section_id),
                 section_code = COALESCE($11, section_code),
                 sec_cd = COALESCE($12, sec_cd),
                 section = COALESCE($13, section),
                 dtype_code = COALESCE($14, dtype_code),
                 subject_code = COALESCE($15, subject_code),
                 is_active = true
             WHERE id = $16`,
            [itHours, academicYearVal, semVal, isElectiveVal, profId, phaseOrderVal, courseCdVal, branchCdVal, batchIdVal, sectionIdVal, sectionCodeVal, secCdVal, sectionVal, itDtypeCode, subCode, itOfferingId],
          );
        } else {
          const rows = await this.tenantSchemaService.queryInTenant(
            slug,
            `INSERT INTO subject_offerings (
              subject_id, subject_code, prof_id, phase_order, dtype_id, dtype_code,
              batch_year, academic_year, semester, batch_id, course_cd, branch_cd,
              section_id, section_code, sec_cd, section, hours_allotted, is_elective, is_active
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, true)
            RETURNING *`,
            [subjectId, subCode, profId, phaseOrderVal, itDtypeId, itDtypeCode, batchYearVal, academicYearVal, semVal, batchIdVal, courseCdVal, branchCdVal, sectionIdVal, sectionCodeVal, secCdVal, sectionVal, itHours, isElectiveVal],
          );
          itOfferingId = rows[0]?.id;
        }

        if (subjectId && itOfferingId) {
          await this.tenantSchemaService.queryInTenant(
            slug,
            `UPDATE attendance_sessions 
             SET offering_id = $1 
             WHERE subject_id = $2 AND (offering_id IS NULL OR offering_id != $1)`,
            [itOfferingId, subjectId],
          ).catch(() => { });
        }
        lastOfferingId = itOfferingId;
      }

      if (lastOfferingId) {
        const resultRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT so.*, 
                  s.name AS subject_name, s.code AS subject_code,
                  COALESCE(c.name, s.course_name, so.course_cd) AS course_name,
                  COALESCE(so.course_cd, s.course_cd, c.course_cd, c.code) AS course_cd,
                  COALESCE(d.name, so.branch_cd, s.branch_cd) AS branch_name,
                  COALESCE(so.branch_cd, s.branch_cd, d.branch_cd, d.code) AS branch_cd,
                  COALESCE(so.section, sec.name, so.section_code) AS section_name,
                  CASE
                    WHEN so.semester IS NOT NULL AND p.name IS NOT NULL AND p.name ILIKE '%Semester%' AND p.phase_order IS NOT NULL AND p.phase_order::text != so.semester::text THEN 'Semester ' || so.semester
                    ELSE COALESCE(p.name, CASE WHEN so.semester IS NOT NULL THEN 'Semester ' || so.semester ELSE NULL END, 'Academic Phase')
                  END AS prof_name,
                  dt.name AS dtype_name, dt.code AS dtype_code,
                  (SELECT COUNT(*) FROM attendance_sessions ass WHERE ass.offering_id::text = so.id::text OR (ass.subject_id::text = so.subject_id::text AND ass.offering_id IS NULL)) AS attendance_sessions_count
           FROM subject_offerings so
           LEFT JOIN subjects s ON s.id::text = so.subject_id::text
           LEFT JOIN courses c ON (c.course_cd::text = COALESCE(so.course_cd, s.course_cd)::text OR c.code::text = COALESCE(so.course_cd, s.course_cd)::text)
           LEFT JOIN departments d ON (d.branch_cd::text = COALESCE(so.branch_cd, s.branch_cd)::text OR d.code::text = COALESCE(so.branch_cd, s.branch_cd)::text)
             AND (d.course_cd::text = COALESCE(so.course_cd, s.course_cd)::text OR COALESCE(so.course_cd, s.course_cd) IS NULL)
           LEFT JOIN sections sec ON sec.id::text = so.section_id::text
           LEFT JOIN professional_phases p ON p.id::text = so.prof_id::text
           LEFT JOIN delivery_types dt ON dt.id::text = so.dtype_id::text
           WHERE so.id::text = $1::text`,
          [lastOfferingId],
        ).catch(() => []);

        const colleges = await this.listColleges();
        const currentCollege = colleges.find((c: any) => c.slug === slug || c.id === dto.college_id || c.code === dto.college_id);

        return {
          ...resultRows[0],
          college_id: currentCollege?.id,
          college_name: currentCollege?.name,
          college_code: currentCollege?.code,
          college_slug: slug,
        };
      }
    }

    // Single item branch
    const existing = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT id FROM subject_offerings 
       WHERE subject_id = $1 AND dtype_id = $2 AND batch_year = $3
         AND (prof_id = $4 OR semester = $5)
         AND (section_code = $6 OR sec_cd = $6 OR $6 IS NULL)`,
      [subjectId, dtypeId, batchYearVal, profId, semVal, secCdVal],
    ).catch(() => []);

    let offeringId: string;
    if (existing && existing.length > 0) {
      offeringId = existing[0].id;
      await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE subject_offerings 
         SET hours_allotted = $1, academic_year = $2, semester = $3, is_elective = $4,
             prof_id = COALESCE($5, prof_id),
             phase_order = COALESCE($6, phase_order),
             course_cd = COALESCE($7, course_cd),
             branch_cd = COALESCE($8, branch_cd),
             batch_id = COALESCE($9, batch_id),
             section_id = COALESCE($10, section_id),
             section_code = COALESCE($11, section_code),
             sec_cd = COALESCE($12, sec_cd),
             section = COALESCE($13, section),
             dtype_code = COALESCE($14, dtype_code),
             subject_code = COALESCE($15, subject_code),
             is_active = true
         WHERE id = $16`,
        [hoursVal, academicYearVal, semVal, isElectiveVal, profId, phaseOrderVal, courseCdVal, branchCdVal, batchIdVal, sectionIdVal, sectionCodeVal, secCdVal, sectionVal, dtypeCodeVal, subCode, offeringId],
      );
    } else {
      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        `INSERT INTO subject_offerings (
          subject_id, subject_code, prof_id, phase_order, dtype_id, dtype_code,
          batch_year, academic_year, semester, batch_id, course_cd, branch_cd,
          section_id, section_code, sec_cd, section, hours_allotted, is_elective, is_active
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, true)
        RETURNING *`,
        [subjectId, subCode, profId, phaseOrderVal, dtypeId, dtypeCodeVal, batchYearVal, academicYearVal, semVal, batchIdVal, courseCdVal, branchCdVal, sectionIdVal, sectionCodeVal, secCdVal, sectionVal, hoursVal, isElectiveVal],
      );
      offeringId = rows[0]?.id;
    }

    // Auto-link any existing unlinked attendance sessions for this subject without modifying marks/dates
    if (subjectId && offeringId) {
      await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE attendance_sessions 
         SET offering_id = $1 
         WHERE subject_id = $2 AND (offering_id IS NULL OR offering_id != $1)`,
        [offeringId, subjectId],
      ).catch(() => { });
    }

    const resultRows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT so.*, 
              s.name AS subject_name, s.code AS subject_code,
              COALESCE(c.name, s.course_name, so.course_cd) AS course_name,
              COALESCE(so.course_cd, s.course_cd, c.course_cd, c.code) AS course_cd,
              COALESCE(d.name, so.branch_cd, s.branch_cd) AS branch_name,
              COALESCE(so.branch_cd, s.branch_cd, d.branch_cd, d.code) AS branch_cd,
              COALESCE(so.section, sec.name, so.section_code) AS section_name,
              CASE
                WHEN so.semester IS NOT NULL AND p.name IS NOT NULL AND p.name ILIKE '%Semester%' AND p.phase_order IS NOT NULL AND p.phase_order::text != so.semester::text THEN 'Semester ' || so.semester
                ELSE COALESCE(p.name, CASE WHEN so.semester IS NOT NULL THEN 'Semester ' || so.semester ELSE NULL END, 'Academic Phase')
              END AS prof_name,
              dt.name AS dtype_name, dt.code AS dtype_code,
              (SELECT COUNT(*) FROM attendance_sessions ass WHERE ass.offering_id::text = so.id::text OR (ass.subject_id::text = so.subject_id::text AND ass.offering_id IS NULL)) AS attendance_sessions_count
       FROM subject_offerings so
       LEFT JOIN subjects s ON s.id::text = so.subject_id::text
       LEFT JOIN courses c ON (c.course_cd::text = COALESCE(so.course_cd, s.course_cd)::text OR c.code::text = COALESCE(so.course_cd, s.course_cd)::text)
       LEFT JOIN departments d ON (d.branch_cd::text = COALESCE(so.branch_cd, s.branch_cd)::text OR d.code::text = COALESCE(so.branch_cd, s.branch_cd)::text)
         AND (d.course_cd::text = COALESCE(so.course_cd, s.course_cd)::text OR COALESCE(so.course_cd, s.course_cd) IS NULL)
       LEFT JOIN sections sec ON sec.id::text = so.section_id::text
       LEFT JOIN professional_phases p ON p.id::text = so.prof_id::text
       LEFT JOIN delivery_types dt ON dt.id::text = so.dtype_id::text
       WHERE so.id::text = $1::text`,
      [offeringId],
    ).catch(() => []);

    const colleges = await this.listColleges();
    const currentCollege = colleges.find((c: any) => c.slug === slug || c.id === dto.college_id || c.code === dto.college_id);

    return {
      ...resultRows[0],
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    };
  }

  async updateSubjectOffering(id: string, dto: UpdateSubjectOfferingDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.college_id);

    // 1. Resolve Subject if provided
    let subjectId = dto.subject_id;
    let subCode = dto.subject_code;
    let subCourseCd = dto.course_cd || dto.courseCd;
    let subBranchCd = dto.branch_cd || dto.branchCd;

    const subjectSearch = dto.subject_code || dto.subject_id;
    if (subjectSearch) {
      const subRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, course_cd, branch_cd FROM subjects WHERE id::text = $1 OR code = $1 LIMIT 1`,
        [subjectSearch],
      ).catch(() => []);
      if (subRows.length > 0) {
        subjectId = subRows[0].id;
        subCode = subRows[0].code;
        if (!subCourseCd && subRows[0].course_cd) subCourseCd = subRows[0].course_cd;
        if (!subBranchCd && subRows[0].branch_cd) subBranchCd = subRows[0].branch_cd;
      }
    }

    // 2. Resolve Professional Phase if provided
    const courseCdVal = subCourseCd || dto.course_cd || dto.courseCd || null;
    const branchCdVal = subBranchCd || dto.branch_cd || dto.branchCd || null;
    const semVal = dto.semester !== undefined ? Number(dto.semester) : undefined;
    const phaseOrderVal = dto.phase_order !== undefined ? Number(dto.phase_order) : semVal;

    let profId = dto.prof_id;
    if (profId && courseCdVal) {
      const checkRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM professional_phases WHERE id::text = $1 AND (course_cd = $2 OR course_cd IS NULL) LIMIT 1`,
        [profId, String(courseCdVal)],
      ).catch(() => []);
      if (checkRows.length === 0) profId = undefined;
    }

    if (!profId && phaseOrderVal) {
      const profRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM professional_phases 
         WHERE phase_order = $1 AND (course_cd = $2 OR course_cd IS NULL) 
         ORDER BY (CASE WHEN course_cd = $2 THEN 0 ELSE 1 END) ASC LIMIT 1`,
        [phaseOrderVal, String(courseCdVal || '')],
      ).catch(() => []);
      if (profRows.length > 0) profId = profRows[0].id;
    }

    // 3. Resolve Delivery Type if provided
    let dtypeId = dto.dtype_id;
    let dtypeCodeVal = dto.dtype_code;
    const dtypeSearch = dto.dtype_code || dto.dtype_id;
    if (dtypeSearch) {
      const dtRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code FROM delivery_types WHERE id::text = $1 OR code ILIKE $1 LIMIT 1`,
        [dtypeSearch],
      ).catch(() => []);
      if (dtRows.length > 0) {
        dtypeId = dtRows[0].id;
        dtypeCodeVal = dtRows[0].code;
      }
    }

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE subject_offerings
       SET subject_id = COALESCE($1, subject_id),
           prof_id = COALESCE($2, prof_id),
           dtype_id = COALESCE($3, dtype_id),
           batch_year = COALESCE($4, batch_year),
           hours_allotted = COALESCE($5, hours_allotted),
           is_active = COALESCE($6, is_active),
           semester = COALESCE($7, semester),
           academic_year = COALESCE($8, academic_year),
           course_cd = COALESCE($9, course_cd),
           branch_cd = COALESCE($10, branch_cd),
           batch_id = COALESCE($11, batch_id),
           section_id = COALESCE($12, section_id),
           section_code = COALESCE($13, section_code),
           sec_cd = COALESCE($14, sec_cd),
           section = COALESCE($15, section),
           phase_order = COALESCE($16, phase_order),
           dtype_code = COALESCE($17, dtype_code),
           subject_code = COALESCE($18, subject_code)
       WHERE id = $19
       RETURNING *`,
      [
        subjectId || null,
        profId || null,
        dtypeId || null,
        dto.batch_year || null,
        dto.hours_allotted !== undefined ? dto.hours_allotted : null,
        dto.is_active !== undefined ? dto.is_active : null,
        semVal || null,
        dto.academic_year || null,
        courseCdVal || null,
        branchCdVal || null,
        dto.batch_id || null,
        dto.section_id || null,
        dto.section_code || null,
        dto.sec_cd || null,
        dto.section || null,
        phaseOrderVal || null,
        dtypeCodeVal || null,
        subCode || null,
        id,
      ],
    );
    if (rows.length === 0) throw new NotFoundException('Subject offering not found');

    const resultRows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT so.*, 
              s.name AS subject_name, s.code AS subject_code,
              COALESCE(c.name, s.course_name, so.course_cd) AS course_name,
              COALESCE(so.course_cd, s.course_cd, c.course_cd, c.code) AS course_cd,
              COALESCE(d.name, so.branch_cd, s.branch_cd) AS branch_name,
              COALESCE(so.branch_cd, s.branch_cd, d.branch_cd, d.code) AS branch_cd,
              COALESCE(so.section, sec.name, so.section_code) AS section_name,
              CASE
                WHEN so.semester IS NOT NULL AND p.name IS NOT NULL AND p.name ILIKE '%Semester%' AND p.phase_order IS NOT NULL AND p.phase_order::text != so.semester::text THEN 'Semester ' || so.semester
                ELSE COALESCE(p.name, CASE WHEN so.semester IS NOT NULL THEN 'Semester ' || so.semester ELSE NULL END, 'Academic Phase')
              END AS prof_name,
              dt.name AS dtype_name, dt.code AS dtype_code,
              (SELECT COUNT(*) FROM attendance_sessions ass WHERE ass.offering_id::text = so.id::text OR (ass.subject_id::text = so.subject_id::text AND ass.offering_id IS NULL)) AS attendance_sessions_count
       FROM subject_offerings so
       LEFT JOIN subjects s ON s.id::text = so.subject_id::text
       LEFT JOIN courses c ON (c.course_cd::text = COALESCE(so.course_cd, s.course_cd)::text OR c.code::text = COALESCE(so.course_cd, s.course_cd)::text)
       LEFT JOIN departments d ON (d.branch_cd::text = COALESCE(so.branch_cd, s.branch_cd)::text OR d.code::text = COALESCE(so.branch_cd, s.branch_cd)::text)
         AND (d.course_cd::text = COALESCE(so.course_cd, s.course_cd)::text OR COALESCE(so.course_cd, s.course_cd) IS NULL)
       LEFT JOIN sections sec ON sec.id::text = so.section_id::text
       LEFT JOIN professional_phases p ON p.id::text = so.prof_id::text
       LEFT JOIN delivery_types dt ON dt.id::text = so.dtype_id::text
       WHERE so.id::text = $1::text`,
      [id],
    ).catch(() => []);

    const colleges = await this.listColleges();
    const currentCollege = colleges.find((c: any) => c.slug === slug || c.id === dto.college_id || c.code === dto.college_id);

    return {
      ...(resultRows[0] || rows[0]),
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    };
  }

  async deleteSubjectOffering(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    // Explicitly nullify offering_id in attendance_sessions so all attendance marks and history remain intact
    await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE attendance_sessions SET offering_id = NULL WHERE offering_id = $1`,
      [id],
    ).catch(() => { });

    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM subject_offerings WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Subject offering deleted successfully (Attendance preserved)' };
  }

  private async ensureExternalSubjectColumns(schema: string): Promise<void> {
    const ddlStatements = [
      `ALTER TABLE "${schema}".subjects ALTER COLUMN code TYPE VARCHAR(100);`,
      `ALTER TABLE "${schema}".subjects ALTER COLUMN type TYPE VARCHAR(50);`,
      `ALTER TABLE "${schema}".delivery_types ALTER COLUMN code TYPE VARCHAR(50);`,
      `ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);`,
      `ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS course_name VARCHAR(200);`,
      `ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);`,
      `ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);`,
      `ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS sem_cd VARCHAR(50);`,
      `ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS semester VARCHAR(50);`,
      `ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS sub_addinfo VARCHAR(100);`,
      `ALTER TABLE "${schema}".subjects ADD COLUMN IF NOT EXISTS mst_sub_name VARCHAR(200);`,
      `ALTER TABLE "${schema}".attendance_sessions ADD COLUMN IF NOT EXISTS offering_id UUID REFERENCES "${schema}".subject_offerings(id) ON DELETE SET NULL;`,
    ];
    for (const ddl of ddlStatements) {
      await this.ds.query(ddl).catch(() => { });
    }
  }

  private resolveSyncSubjectType(sub: any): string {
    const rawTyp = String(sub?.SubTyp || sub?.type || '').trim().toUpperCase();
    if (rawTyp) return rawTyp;
    const flg = Number(sub?.Sub_flg);
    if (flg === 2) return 'PRACTICAL';
    if (flg === 4) return 'VALUE ADDITION';
    if (flg === 3) return 'TUTORIAL';
    return 'THEORY';
  }

  private resolveSyncDeliveryType(subType: string): { dtCode: string; dtName: string } {
    if (subType.includes('PRAC') || subType.includes('LAB')) {
      return { dtCode: 'PR', dtName: 'Practical' };
    }
    if (subType.includes('VALUE')) {
      return { dtCode: 'VA', dtName: 'Value Addition' };
    }
    if (subType.includes('TUT')) {
      return { dtCode: 'TUT', dtName: 'Tutorial' };
    }
    return { dtCode: 'TH', dtName: 'Theory' };
  }

  private async upsertSyncedExternalSubject(
    schema: string,
    cd: string,
    slug: string,
    sub: any,
    context: {
      courseCd: string;
      courseName: string;
      branchCd: string;
      deptName: string;
      batchCd: string;
      batchYear: number;
      semCd: string;
    },
  ): Promise<any | null> {
    const subCd = String(sub?.sub_cd || sub?.code || '').trim();
    const subName = String(sub?.sub_name || sub?.name || '').trim();
    if (!subCd && !subName) return null;

    const finalCode = (subCd || subName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12).toUpperCase()).slice(0, 100);
    const subType = this.resolveSyncSubjectType(sub);
    const { dtCode, dtName } = this.resolveSyncDeliveryType(subType);
    const subAddInfo = String(sub?.sub_addinfo || finalCode).trim();
    const mstSubName = String(sub?.mst_sub_name || '').trim() || null;
    const { courseCd, courseName, branchCd, deptName, batchCd, batchYear, semCd } = context;

    // 1. Resolve / Create Department
    let deptId: string | null = null;
    const deptRows = await this.ds.query(
      `SELECT id FROM "${schema}".departments
       WHERE (branch_cd = $1 OR code = $1) AND (course_cd = $2 OR course_cd IS NULL)
       LIMIT 1`,
      [branchCd, courseCd],
    ).catch(() => []);
    if (deptRows.length > 0) {
      deptId = deptRows[0].id;
    } else {
      const newDept = await this.ds.query(
        `INSERT INTO "${schema}".departments (code, branch_cd, name, type, course_cd, course_name, colg_cd, is_active)
         VALUES ($1, $1, $2, 'Academic', $3, $4, $5, true)
         RETURNING id`,
        [branchCd, deptName, courseCd, courseName, cd],
      ).catch(() => []);
      if (newDept && newDept.length > 0) deptId = newDept[0].id;
    }

    // 2. Resolve Batch
    let batchId: string | null = null;
    const batchRows = await this.ds.query(
      `SELECT id FROM "${schema}".batches WHERE batch_cd = $1 OR code = $1 OR year = $2 LIMIT 1`,
      [batchCd, batchYear],
    ).catch(() => []);
    if (batchRows.length > 0) {
      batchId = batchRows[0].id;
    }

    // 3. Upsert Subject in subjects table (prefer exact SRMS sub_cd; only upgrade matching legacy non-numeric placeholders in same scope)
    let subjectId = '';
    const existingByCode = await this.ds.query(
      `SELECT id FROM "${schema}".subjects WHERE LOWER(TRIM(code)) = LOWER(TRIM($1)) LIMIT 1`,
      [finalCode],
    ).catch(() => []);

    const existingLegacy =
      existingByCode.length > 0
        ? []
        : await this.ds.query(
          `SELECT id FROM "${schema}".subjects
             WHERE LOWER(TRIM(name)) = LOWER(TRIM($1))
               AND course_cd = $2
               AND (branch_cd = $3 OR branch_cd IS NULL)
               AND (batch_cd = $4 OR batch_cd IS NULL)
               AND (sem_cd = $5 OR sem_cd IS NULL)
               AND TRIM(code) !~ '^\\d+$'
             ORDER BY (CASE WHEN batch_cd = $4 AND sem_cd = $5 THEN 0 ELSE 1 END) ASC
             LIMIT 1`,
          [subName, courseCd, branchCd, batchCd, semCd],
        ).catch(() => []);

    const existingSub = existingByCode.length > 0 ? existingByCode : existingLegacy;

    if (existingSub && existingSub.length > 0) {
      subjectId = existingSub[0].id;
      await this.ds.query(
        `UPDATE "${schema}".subjects
         SET code = $1,
             name = $2,
             department_id = COALESCE($3, department_id),
             batch_id = COALESCE($4, batch_id),
             course_cd = COALESCE($5, course_cd),
             course_name = COALESCE($6, course_name),
             branch_cd = COALESCE($7, branch_cd),
             batch_cd = COALESCE($8, batch_cd),
             sem_cd = COALESCE($9, sem_cd),
             semester = COALESCE($10, semester),
             sub_addinfo = COALESCE($11, sub_addinfo),
             mst_sub_name = $12,
             type = $13,
             is_active = true
         WHERE id = $14`,
        [
          finalCode, subName, deptId, batchId, courseCd, courseName,
          branchCd, batchCd, semCd, `Semester ${semCd}`,
          subAddInfo, mstSubName, subType, subjectId,
        ],
      );
    } else {
      let insertedSub: any[] = [];
      try {
        insertedSub = await this.ds.query(
          `INSERT INTO "${schema}".subjects (
             code, name, department_id, batch_id, credits, type, is_longitudinal, is_active,
             course_cd, course_name, branch_cd, batch_cd, sem_cd, semester, sub_addinfo, mst_sub_name
           ) VALUES ($1, $2, $3, $4, 4, $5, false, true, $6, $7, $8, $9, $10, $11, $12, $13)
           RETURNING id`,
          [
            finalCode, subName, deptId, batchId, subType,
            courseCd, courseName, branchCd, batchCd, semCd,
            `Semester ${semCd}`, subAddInfo, mstSubName,
          ],
        );
      } catch (insertErr: any) {
        if (insertErr?.code === '23505') {
          const fallbackRows = await this.ds.query(
            `SELECT id FROM "${schema}".subjects WHERE LOWER(TRIM(code)) = LOWER(TRIM($1)) LIMIT 1`,
            [finalCode],
          ).catch(() => []);
          if (fallbackRows.length > 0) {
            subjectId = fallbackRows[0].id;
            await this.ds.query(
              `UPDATE "${schema}".subjects
               SET code = $1,
                   name = $2,
                   department_id = COALESCE($3, department_id),
                   batch_id = COALESCE($4, batch_id),
                   course_cd = COALESCE($5, course_cd),
                   course_name = COALESCE($6, course_name),
                   branch_cd = COALESCE($7, branch_cd),
                   batch_cd = COALESCE($8, batch_cd),
                   sem_cd = COALESCE($9, sem_cd),
                   semester = COALESCE($10, semester),
                   sub_addinfo = COALESCE($11, sub_addinfo),
                   mst_sub_name = $12,
                   type = $13,
                   is_active = true
               WHERE id = $14`,
              [
                finalCode, subName, deptId, batchId, courseCd, courseName,
                branchCd, batchCd, semCd, `Semester ${semCd}`,
                subAddInfo, mstSubName, subType, subjectId,
              ],
            );
          } else {
            throw insertErr;
          }
        } else {
          throw insertErr;
        }
      }
      if (!subjectId && insertedSub.length > 0) {
        subjectId = insertedSub[0].id;
      }
    }

    // 4. Resolve / Create Delivery Type directly mapped from SRMS SubTyp
    let dtypeId: string;
    const dtRows = await this.ds.query(
      `SELECT id FROM "${schema}".delivery_types WHERE code = $1 LIMIT 1`,
      [dtCode],
    ).catch(() => []);
    if (dtRows && dtRows.length > 0) {
      dtypeId = dtRows[0].id;
    } else {
      const insertedDt = await this.ds.query(
        `INSERT INTO "${schema}".delivery_types (code, name, is_active) VALUES ($1, $2, true) RETURNING id`,
        [dtCode, dtName],
      );
      dtypeId = insertedDt[0].id;
    }

    // 5. Resolve / Create Professional Phase / Semester (using valid schema columns)
    const phaseOrder = parseInt(semCd, 10) || 1;
    const phaseName = `Semester ${phaseOrder}`;
    let profId: string;
    const profRows = await this.ds.query(
      `SELECT id FROM "${schema}".professional_phases
       WHERE (course_cd = $1 OR course_cd IS NULL) AND (phase_order = $2 OR name = $3)
       ORDER BY (CASE WHEN course_cd = $1 THEN 0 ELSE 1 END) ASC
       LIMIT 1`,
      [courseCd, phaseOrder, phaseName],
    ).catch(() => []);
    if (profRows && profRows.length > 0) {
      profId = profRows[0].id;
    } else {
      const insertedProf = await this.ds.query(
        `INSERT INTO "${schema}".professional_phases (name, phase_order, course_cd, academic_system, is_active)
         VALUES ($1, $2, $3, 'semester', true)
         RETURNING id`,
        [phaseName, phaseOrder, courseCd],
      );
      profId = insertedProf[0].id;
    }

    // 6. Create / Upsert Subject Offering aligned with exact SRMS SubTyp delivery type
    let offeringId: string;
    const existingOfferings = await this.ds.query(
      `SELECT id, dtype_id FROM "${schema}".subject_offerings
       WHERE subject_id = $1 AND prof_id = $2 AND batch_year = $3
       ORDER BY (CASE WHEN dtype_id = $4 THEN 0 ELSE 1 END) ASC
       LIMIT 1`,
      [subjectId, profId, batchYear, dtypeId],
    ).catch(() => []);

    if (existingOfferings && existingOfferings.length > 0) {
      offeringId = existingOfferings[0].id;
      await this.ds.query(
        `UPDATE "${schema}".subject_offerings
         SET subject_code = COALESCE($1, subject_code),
             phase_order = COALESCE($2, phase_order),
             dtype_id = $3,
             dtype_code = $4,
             semester = COALESCE($5, semester),
             batch_id = COALESCE($6, batch_id),
             course_cd = COALESCE($7, course_cd),
             branch_cd = COALESCE($8, branch_cd),
             is_active = true
         WHERE id = $9`,
        [finalCode, phaseOrder, dtypeId, dtCode, phaseOrder, batchId, courseCd, branchCd, offeringId],
      );
    } else {
      const insertedOff = await this.ds.query(
        `INSERT INTO "${schema}".subject_offerings (
           subject_id, subject_code, prof_id, phase_order, dtype_id, dtype_code,
           batch_year, semester, batch_id, course_cd, branch_cd, hours_allotted, is_active
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 120, true)
         RETURNING id`,
        [subjectId, finalCode, profId, phaseOrder, dtypeId, dtCode, batchYear, phaseOrder, batchId, courseCd, branchCd],
      );
      offeringId = insertedOff[0].id;
    }

    // 7. Link any unlinked attendance sessions safely without overwriting marks
    await this.ds.query(
      `UPDATE "${schema}".attendance_sessions
       SET offering_id = $1
       WHERE subject_id = $2
         AND (offering_id IS NULL OR offering_id != $1)`,
      [offeringId, subjectId],
    ).catch(() => { });

    return {
      subjectId,
      subjectCode: finalCode,
      subjectName: subName,
      offeringId,
      dtypeCode: dtCode,
      courseCd,
      branchCd,
      batchYear,
      semester: semCd,
      tenantSlug: slug,
    };
  }

  /**
   * Intelligently sync subjects and subject offerings from SRMS portal API,
   * keeping all existing attendance sessions/records intact.
   */
  async syncExternalSubjects(
    tenantSlugOrCode?: string,
    targetCourseCd?: string,
    targetBranchCd?: string,
    targetBatchCd?: string,
    targetSemCd?: string,
    targetColgCd?: string,
  ): Promise<{ offerings: any[]; syncedCount: number }> {
    this.logger.log(
      `Starting syncExternalSubjects... target: ${tenantSlugOrCode || 'all'}, colgcd: ${targetColgCd || 'auto'}, course: ${targetCourseCd || 'all'}, branch: ${targetBranchCd || 'all'}, batch: ${targetBatchCd || 'all'}, sem: ${targetSemCd || 'all'}`,
    );

    let collegeRows: any[] = [];
    if (tenantSlugOrCode && tenantSlugOrCode !== 'all') {
      const slug = await this.resolveTenantSlug(tenantSlugOrCode);
      collegeRows = await this.ds.query(
        `SELECT id, code, name, slug FROM public.tenants WHERE slug = $1 OR code = $2 OR id::text = $3`,
        [slug, tenantSlugOrCode, tenantSlugOrCode],
      );
    } else {
      collegeRows = await this.ds.query(
        `SELECT id, code, name, slug FROM public.tenants WHERE is_active = true ORDER BY CAST(NULLIF(regexp_replace(code, '\\D', '', 'g'), '') AS INTEGER) ASC NULLS LAST, name ASC`,
      );
    }

    if (collegeRows.length === 0) {
      const resolvedFallbackSlug = tenantSlugOrCode && tenantSlugOrCode !== 'all'
        ? await this.resolveTenantSlug(tenantSlugOrCode)
        : 'srms-cet-bareilly';
      collegeRows = [{ id: resolvedFallbackSlug, code: '1', name: resolvedFallbackSlug.toUpperCase(), slug: resolvedFallbackSlug }];
    }

    const syncedResults: any[] = [];
    let apiSuccessCount = 0;
    let apiFailCount = 0;
    let lastSrmsError = '';

    for (const col of collegeRows) {
      const slug = String(col.slug || '').toLowerCase().trim();
      if (!slug.includes('srms')) {
        continue;
      }

      const cleanTargetColg = targetColgCd && /^\d+$/.test(targetColgCd.trim()) ? targetColgCd.trim() : '';
      const cd = cleanTargetColg || String(col.code || '1').trim();
      const schema = `tenant_${slug}`;

      await this.tenantSchemaService.provisionSchema(slug).catch(() => { });
      await this.ensureAdminMasterTables(slug);
      await this.ensureExternalSubjectColumns(schema);

      // Query active courses for this tenant
      let courseList: any[] = [];
      if (targetCourseCd) {
        const crsRows = await this.ds.query(
          `SELECT course_cd, name FROM "${schema}".courses WHERE course_cd::text = $1 OR code::text = $1 LIMIT 1`,
          [String(targetCourseCd).trim()],
        ).catch(() => []);
        courseList = crsRows.length > 0 ? crsRows : [{ course_cd: String(targetCourseCd).trim(), name: '' }];
      } else {
        const dbCourses = await this.ds.query(
          `SELECT course_cd, name FROM "${schema}".courses WHERE course_cd IS NOT NULL ORDER BY course_cd ASC`,
        ).catch(() => []);
        courseList = dbCourses.length > 0 ? dbCourses : [{ course_cd: '13', name: 'BCA' }, { course_cd: '1', name: 'B.Tech (CS)' }];
      }

      // Query active branches/departments
      let branchList: any[] = [];
      if (targetBranchCd) {
        const brRows = await this.ds.query(
          `SELECT COALESCE(branch_cd, code) as branch_cd, name FROM "${schema}".departments WHERE branch_cd::text = $1 OR code::text = $1 LIMIT 1`,
          [String(targetBranchCd).trim()],
        ).catch(() => []);
        branchList = brRows.length > 0 ? brRows : [{ branch_cd: String(targetBranchCd).trim(), name: '' }];
      } else {
        const dbDepts = await this.ds.query(
          `SELECT COALESCE(branch_cd, code) as branch_cd, name FROM "${schema}".departments ORDER BY branch_cd ASC`,
        ).catch(() => []);
        branchList = dbDepts.length > 0 ? dbDepts : [{ branch_cd: '1', name: 'Computer Science' }];
      }

      // Query active batches with real year resolution
      let batchList: any[] = [];
      if (targetBatchCd) {
        const batRows = await this.ds.query(
          `SELECT COALESCE(batch_cd, code) as batch_cd, year FROM "${schema}".batches WHERE batch_cd::text = $1 OR code::text = $1 OR year::text = $1 LIMIT 1`,
          [String(targetBatchCd).trim()],
        ).catch(() => []);
        batchList = batRows.length > 0 ? batRows : [{ batch_cd: String(targetBatchCd).trim(), year: new Date().getFullYear() }];
      } else {
        const dbBatches = await this.ds.query(
          `SELECT COALESCE(batch_cd, code) as batch_cd, year FROM "${schema}".batches ORDER BY year DESC`,
        ).catch(() => []);
        batchList = dbBatches.length > 0 ? dbBatches : [{ batch_cd: '2', year: new Date().getFullYear() }];
      }

      const semestersToQuery = targetSemCd ? [targetSemCd] : ['1', '2', '3', '4', '5', '6', '7', '8'];

      for (const crs of courseList.slice(0, 10)) {
        const courseCd = String(crs.course_cd).trim();
        const courseName = crs.name || `Course ${courseCd}`;

        for (const br of branchList.slice(0, 5)) {
          const branchCd = String(br.branch_cd).trim();
          const deptName = br.name || `Department ${branchCd}`;

          for (const bat of batchList.slice(0, 3)) {
            const batchCd = String(bat.batch_cd).trim();
            const batchYear = parseInt(bat.year, 10) || new Date().getFullYear();

            for (const sem of semestersToQuery) {
              const semCd = String(sem).trim();
              let externalSubjects: any[] = [];

              try {
                const payload = {
                  colgcd: cd,
                  coursecd: courseCd,
                  branchcd: branchCd,
                  batchcd: batchCd,
                  semcd: semCd,
                };
                const res = await srmsFetch('https://myportal.srms.ac.in/SRMSERP/AdminAttendance/GetAllSubjectDetail', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify(payload),
                });
                if (res.ok) {
                  apiSuccessCount++;
                  const parsed = await res.json();
                  const list = Array.isArray(parsed)
                    ? parsed
                    : Array.isArray(parsed?.d)
                      ? parsed.d
                      : [];
                  if (list.length > 0) {
                    externalSubjects = list;
                  }
                } else {
                  apiFailCount++;
                  lastSrmsError = `HTTP ${res.status}`;
                  this.logger.warn(
                    `SRMS GetAllSubjectDetail returned HTTP ${res.status} for colgcd=${cd}, coursecd=${courseCd}, branchcd=${branchCd}, batchcd=${batchCd}, semcd=${semCd}`,
                  );
                }
              } catch (e: any) {
                apiFailCount++;
                lastSrmsError = e?.message || 'Connection failed';
                this.logger.warn(
                  `SRMS GetAllSubjectDetail request failed for colgcd=${cd}, coursecd=${courseCd}, branchcd=${branchCd}, batchcd=${batchCd}, semcd=${semCd}: ${lastSrmsError}`,
                );
              }

              for (const sub of externalSubjects) {
                const synced = await this.upsertSyncedExternalSubject(schema, cd, slug, sub, {
                  courseCd,
                  courseName,
                  branchCd,
                  deptName,
                  batchCd,
                  batchYear,
                  semCd,
                });
                if (synced) syncedResults.push(synced);
              }
            }
          }
        }
      }
    }

    if (apiSuccessCount === 0 && apiFailCount > 0 && syncedResults.length === 0) {
      throw new BadGatewayException(
        `Could not connect to external SRMS portal API (${lastSrmsError || 'network error'}).`,
      );
    }

    this.logger.log(`syncExternalSubjects completed. Synced ${syncedResults.length} subjects/offerings with attendance linked.`);
    const offerings = await this.listSubjectOfferings(tenantSlugOrCode);
    return { offerings, syncedCount: syncedResults.length };
  }

  // ─── 8. FACULTY SUBJECT LINKER ─────────────────────────────────────────────
  private static readonly ensuredFacultySubjectSchemas = new Set<string>();

  private async ensureFacultySubjectsTable(schema: string) {
    if (AdminMasterService.ensuredFacultySubjectSchemas.has(schema)) return;
    try {
      await this.ds.query(`
        CREATE TABLE IF NOT EXISTS "${schema}".faculty_subjects (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          faculty_id TEXT NOT NULL,
          subject_id TEXT NOT NULL,
          is_active BOOLEAN DEFAULT true,
          created_at TIMESTAMPTZ DEFAULT NOW(),
          updated_at TIMESTAMPTZ DEFAULT NOW()
        );
      `).catch(() => { });
      await this.ds.query(`
        ALTER TABLE "${schema}".faculty_subjects ALTER COLUMN faculty_id TYPE TEXT;
        ALTER TABLE "${schema}".faculty_subjects ALTER COLUMN subject_id TYPE TEXT;
        ALTER TABLE "${schema}".faculty_subjects ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
        ALTER TABLE "${schema}".faculty_subjects ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
        ALTER TABLE "${schema}".faculty_subjects ADD COLUMN IF NOT EXISTS course_cd VARCHAR(50);
        ALTER TABLE "${schema}".faculty_subjects ADD COLUMN IF NOT EXISTS course_name VARCHAR(200);
        ALTER TABLE "${schema}".faculty_subjects ADD COLUMN IF NOT EXISTS branch_cd VARCHAR(50);
        ALTER TABLE "${schema}".faculty_subjects ADD COLUMN IF NOT EXISTS branch_name VARCHAR(200);
        ALTER TABLE "${schema}".faculty_subjects ADD COLUMN IF NOT EXISTS batch_cd VARCHAR(50);
        ALTER TABLE "${schema}".faculty_subjects ADD COLUMN IF NOT EXISTS sem_cd VARCHAR(50);
        ALTER TABLE "${schema}".faculty_subjects ADD COLUMN IF NOT EXISTS section VARCHAR(50);
      `).catch(() => { });
      // Drop legacy single-column unique constraint if present to allow multiple scope linkages per faculty
      await this.ds.query(`
        ALTER TABLE "${schema}".faculty_subjects DROP CONSTRAINT IF EXISTS uq_${schema.replace(/[^a-zA-Z0-9_]/g, '_')}_fac_sub;
        DROP INDEX IF EXISTS "${schema}".uq_${schema.replace(/[^a-zA-Z0-9_]/g, '_')}_fac_sub;
        CREATE UNIQUE INDEX IF NOT EXISTS uq_${schema.replace(/[^a-zA-Z0-9_]/g, '_')}_fac_sub_scope 
        ON "${schema}".faculty_subjects (faculty_id, subject_id, COALESCE(course_cd, ''), COALESCE(branch_cd, ''), COALESCE(batch_cd, ''), COALESCE(sem_cd, ''), COALESCE(section, ''));
      `).catch(() => { });
      // Auto-backfill course_cd, course_name, branch_cd, branch_name, batch_cd, sem_cd, section from subjects, courses, and departments
      await this.ds.query(`
        UPDATE "${schema}".faculty_subjects fs
        SET 
          course_cd = COALESCE(fs.course_cd, s.course_cd, '1'),
          course_name = COALESCE(c.name, fs.course_name, s.course_name, 'B.TECH.'),
          branch_cd = COALESCE(fs.branch_cd, s.branch_cd, '1'),
          branch_name = COALESCE(d.name, fs.branch_name, 'Computer Science and Engineering'),
          batch_cd = COALESCE(fs.batch_cd, s.batch_cd, '17'),
          sem_cd = COALESCE(fs.sem_cd, s.sem_cd, s.semester, '5'),
          section = COALESCE(fs.section, '1')
        FROM "${schema}".subjects s
        LEFT JOIN "${schema}".courses c ON (c.course_cd::text = s.course_cd::text OR c.code::text = s.course_cd::text)
        LEFT JOIN "${schema}".departments d ON (d.id::text = s.department_id::text OR d.code::text = s.department_id::text OR d.branch_cd::text = s.branch_cd::text)
        WHERE (s.id::text = fs.subject_id::text OR s.code::text = fs.subject_id::text OR s.sub_addinfo::text = fs.subject_id::text)
          AND (fs.course_cd IS NULL OR fs.course_name IS NULL OR fs.course_name ILIKE 'Course %' OR fs.course_name = 'GENERAL COURSE' OR fs.sem_cd IS NULL);
      `).catch(() => { });
      AdminMasterService.ensuredFacultySubjectSchemas.add(schema);
    } catch (e) { }
  }

  async listFacultySubjects(query: { facultyId?: string; subjectId?: string; departmentId?: string; courseCd?: string; branchCd?: string }, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const colleges = await this.ds.query(`SELECT id, code, name, slug FROM public.tenants WHERE is_active = true`).catch(() => []);

    if (slug === 'all') {
      const allLinks: any[] = [];
      for (const col of colleges) {
        if (!col.slug) continue;
        const s = `tenant_${col.slug}`;
        try {
          await this.ensureFacultySubjectsTable(s);
          const rows = await this.ds.query(
            `SELECT DISTINCT ON (fs.id) fs.id, fs.faculty_id, fs.subject_id, fs.is_active, fs.created_at,
                    COALESCE(fs.course_cd, s.course_cd, c.course_cd, c.code) AS course_cd,
                    COALESCE(c.name, fs.course_name, s.course_name) AS course_name,
                    COALESCE(fs.branch_cd, s.branch_cd, d.branch_cd, d.code) AS branch_cd,
                    COALESCE(sd.name, fs.branch_name, fd.name, d.name) AS branch_name,
                    COALESCE(fs.batch_cd, s.batch_cd) AS batch_cd,
                    COALESCE(b.name, b.year, fs.batch_cd) AS batch_name,
                    COALESCE(b.year, fs.batch_cd) AS batch_year,
                    COALESCE(fs.sem_cd, s.sem_cd, s.semester) AS sem_cd,
                    COALESCE(fs.section, '1') AS section,
                    COALESCE(fs.course_cd, s.course_cd, c.course_cd, c.code) AS resolved_course_cd,
                    COALESCE(c.name, fs.course_name, s.course_name) AS resolved_course_name,
                    COALESCE(fs.branch_cd, s.branch_cd, d.branch_cd, d.code) AS resolved_branch_cd,
                    COALESCE(sd.name, fs.branch_name, fd.name, d.name) AS resolved_branch_name,
                    COALESCE(b.name, b.year, fs.batch_cd) AS resolved_batch_name,
                    COALESCE(b.year, fs.batch_cd) AS resolved_batch_year,
                    COALESCE(fs.sem_cd, s.sem_cd, s.semester) AS resolved_sem_cd,
                    COALESCE(f.name, u.name, 'Faculty') AS faculty_name,
                    COALESCE(NULLIF(f.photo_url, ''), CASE WHEN f.emp_id IS NOT NULL THEN CONCAT('https://myportal.srms.ac.in/HR/HR/', f.emp_id, '/', f.emp_id, '.jpg') ELSE NULL END) AS faculty_photo_url,
                    COALESCE(f.emp_id, u.emp_id, fs.faculty_id) AS faculty_code,
                    f.designation AS faculty_designation,
                    fd.name AS faculty_department_name, fd.code AS faculty_department_code,
                    COALESCE(s.name, fs.subject_id) AS subject_name,
                    COALESCE(s.code, fs.subject_id) AS subject_code,
                    sd.name AS subject_department_name, sd.code AS subject_department_code
             FROM "${s}".faculty_subjects fs
             LEFT JOIN "${s}".faculty f ON (f.id::text = fs.faculty_id::text OR f.emp_id::text = fs.faculty_id::text)
             LEFT JOIN "${s}".users u ON (u.emp_id::text = f.emp_id::text OR u.id::text = fs.faculty_id::text OR u.emp_id::text = fs.faculty_id::text)
             LEFT JOIN "${s}".departments fd ON (fd.id::text = f.department_id::text OR fd.code::text = f.department_id::text)
             LEFT JOIN "${s}".subjects s ON (s.id::text = fs.subject_id::text OR s.code::text = fs.subject_id::text OR s.sub_addinfo::text = fs.subject_id::text)
             LEFT JOIN "${s}".courses c ON (c.course_cd::text = COALESCE(fs.course_cd, s.course_cd)::text OR c.code::text = COALESCE(fs.course_cd, s.course_cd)::text)
             LEFT JOIN "${s}".departments d ON (d.id::text = s.department_id::text OR d.code::text = s.department_id::text OR (d.branch_cd::text = COALESCE(fs.branch_cd, s.branch_cd)::text AND (d.course_cd::text = COALESCE(fs.course_cd, s.course_cd)::text OR d.course_cd IS NULL)))
             LEFT JOIN "${s}".departments sd ON (sd.id::text = s.department_id::text OR sd.code::text = s.department_id::text)
             LEFT JOIN "${s}".batches b ON (b.batch_cd::text = fs.batch_cd::text AND (b.course_cd::text = COALESCE(fs.course_cd, s.course_cd)::text OR b.course_cd IS NULL))
             WHERE fs.is_active = true
             ORDER BY fs.id, fs.created_at DESC`
          );
          rows.forEach((r: any) => {
            allLinks.push({
              ...r,
              college_id: col.id,
              college_name: col.name,
              college_code: col.code,
              college_slug: col.slug,
            });
          });
        } catch (e) { }
      }
      return allLinks;
    }

    const currentCollege = colleges.find((c: any) => c.slug === slug || c.id === slug || c.code === slug);
    const targetSlug = currentCollege?.slug || slug;
    const s = `tenant_${targetSlug}`;
    await this.ensureFacultySubjectsTable(s);

    const params: any[] = [];
    let sql = `
      SELECT DISTINCT ON (fs.id) fs.id, fs.faculty_id, fs.subject_id, fs.is_active, fs.created_at,
             COALESCE(fs.course_cd, s.course_cd, c.course_cd, c.code) AS course_cd,
             COALESCE(c.name, fs.course_name, s.course_name) AS course_name,
             COALESCE(fs.branch_cd, s.branch_cd, d.branch_cd, d.code) AS branch_cd,
             COALESCE(sd.name, fs.branch_name, fd.name, d.name) AS branch_name,
             COALESCE(fs.batch_cd, s.batch_cd) AS batch_cd,
             COALESCE(b.name, b.year, fs.batch_cd) AS batch_name,
             COALESCE(b.year, fs.batch_cd) AS batch_year,
             COALESCE(fs.sem_cd, s.sem_cd, s.semester) AS sem_cd,
             COALESCE(fs.section, '1') AS section,
             COALESCE(fs.course_cd, s.course_cd, c.course_cd, c.code) AS resolved_course_cd,
             COALESCE(c.name, fs.course_name, s.course_name) AS resolved_course_name,
             COALESCE(fs.branch_cd, s.branch_cd, d.branch_cd, d.code) AS resolved_branch_cd,
             COALESCE(sd.name, fs.branch_name, fd.name, d.name) AS resolved_branch_name,
             COALESCE(b.name, b.year, fs.batch_cd) AS resolved_batch_name,
             COALESCE(b.year, fs.batch_cd) AS resolved_batch_year,
             COALESCE(fs.sem_cd, s.sem_cd, s.semester) AS resolved_sem_cd,
             COALESCE(f.name, u.name, 'Faculty') AS faculty_name,
             COALESCE(NULLIF(f.photo_url, ''), CASE WHEN f.emp_id IS NOT NULL THEN CONCAT('https://myportal.srms.ac.in/HR/HR/', f.emp_id, '/', f.emp_id, '.jpg') ELSE NULL END) AS faculty_photo_url,
             COALESCE(f.emp_id, u.emp_id, fs.faculty_id) AS faculty_code,
             f.designation AS faculty_designation,
             fd.name AS faculty_department_name, fd.code AS faculty_department_code,
             COALESCE(s.name, fs.subject_id) AS subject_name,
             COALESCE(s.code, fs.subject_id) AS subject_code,
             sd.name AS subject_department_name, sd.code AS subject_department_code
      FROM "${s}".faculty_subjects fs
      LEFT JOIN "${s}".faculty f ON (f.id::text = fs.faculty_id::text OR f.emp_id::text = fs.faculty_id::text)
      LEFT JOIN "${s}".users u ON (u.emp_id::text = f.emp_id::text OR u.id::text = fs.faculty_id::text OR u.emp_id::text = fs.faculty_id::text)
      LEFT JOIN "${s}".departments fd ON (fd.id::text = f.department_id::text OR fd.code::text = f.department_id::text)
      LEFT JOIN "${s}".subjects s ON (s.id::text = fs.subject_id::text OR s.code::text = fs.subject_id::text OR s.sub_addinfo::text = fs.subject_id::text)
      LEFT JOIN "${s}".courses c ON (c.course_cd::text = COALESCE(fs.course_cd, s.course_cd)::text OR c.code::text = COALESCE(fs.course_cd, s.course_cd)::text)
      LEFT JOIN "${s}".departments d ON (d.id::text = s.department_id::text OR d.code::text = s.department_id::text OR (d.branch_cd::text = COALESCE(fs.branch_cd, s.branch_cd)::text AND (d.course_cd::text = COALESCE(fs.course_cd, s.course_cd)::text OR d.course_cd IS NULL)))
      LEFT JOIN "${s}".departments sd ON (sd.id::text = s.department_id::text OR sd.code::text = s.department_id::text)
      LEFT JOIN "${s}".batches b ON (b.batch_cd::text = fs.batch_cd::text AND (b.course_cd::text = COALESCE(fs.course_cd, s.course_cd)::text OR b.course_cd IS NULL))
      WHERE fs.is_active = true
    `;
    if (query?.facultyId) {
      params.push(query.facultyId);
      sql += ` AND (fs.faculty_id::text = $${params.length}::text OR f.emp_id::text = $${params.length}::text OR f.id::text = $${params.length}::text OR u.id::text = $${params.length}::text OR u.emp_id::text = $${params.length}::text)`;
    }
    if (query?.subjectId) {
      params.push(query.subjectId);
      sql += ` AND (fs.subject_id::text = $${params.length}::text OR s.code::text = $${params.length}::text OR s.id::text = $${params.length}::text OR s.sub_addinfo::text = $${params.length}::text)`;
    }
    if (query?.departmentId) {
      params.push(query.departmentId);
      sql += ` AND (f.department_id::text = $${params.length}::text OR s.department_id::text = $${params.length}::text OR fd.code::text = $${params.length}::text OR sd.code::text = $${params.length}::text)`;
    }
    if (query?.courseCd) {
      params.push(query.courseCd);
      sql += ` AND (fs.course_cd::text = $${params.length}::text OR s.course_cd::text = $${params.length}::text OR c.code::text = $${params.length}::text OR c.course_cd::text = $${params.length}::text)`;
    }
    if (query?.branchCd) {
      params.push(query.branchCd);
      sql += ` AND (fs.branch_cd::text = $${params.length}::text OR s.branch_cd::text = $${params.length}::text OR s.department_id::text = $${params.length}::text OR sd.code::text = $${params.length}::text OR d.code::text = $${params.length}::text OR d.branch_cd::text = $${params.length}::text)`;
    }
    sql += ` ORDER BY fs.id, fs.created_at DESC`;
    const rows = await this.ds.query(sql, params).catch(() => []);
    return rows.map((r: any) => ({
      ...r,
      section: this.normalizeSectionCode(r.section),
      college_id: (/^\d+$/.test(String(currentCollege?.code || '')) ? String(currentCollege?.code) : (targetSlug.includes('srms-cet') ? '1' : String(currentCollege?.code || '1'))),
      college_name: currentCollege?.name || 'SRMS CET,BAREILLY',
      college_code: (/^\d+$/.test(String(currentCollege?.code || '')) ? String(currentCollege?.code) : (targetSlug.includes('srms-cet') ? '1' : String(currentCollege?.code || '1'))),
      college_slug: currentCollege?.slug || targetSlug,
    }));
  }

  async linkFacultySubject(dto: LinkFacultySubjectDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const colleges = await this.ds.query(`SELECT id, code, name, slug FROM public.tenants WHERE is_active = true`).catch(() => []);
    const currentCollege = colleges.find((c: any) => c.slug === slug || c.id === slug || c.code === slug);
    const targetSlug = currentCollege?.slug || (slug === 'all' ? 'srms-cet-bareilly' : slug);
    const schema = `tenant_${targetSlug}`;
    await this.ensureFacultySubjectsTable(schema);

    // Resolve Faculty UUID or emp_id
    let facId = dto.facultyId || dto.faculty_id || dto.empId || dto.emp_id || dto.facultyCode || dto.faculty_code;
    if (facId) {
      const fRows = await this.ds.query(
        `SELECT id FROM "${schema}".faculty WHERE emp_id = $1 OR id::text = $1 LIMIT 1`,
        [facId],
      ).catch(() => []);
      if (fRows.length) {
        facId = fRows[0].id;
      } else {
        const uRows = await this.ds.query(
          `SELECT id FROM "${schema}".users WHERE emp_id = $1 OR id::text = $1 LIMIT 1`,
          [facId],
        ).catch(() => []);
        if (uRows.length) facId = uRows[0].id;
      }
    }

    // Resolve Subject UUID and Subject details (fallback for course, branch, batch, sem)
    let subId = dto.subjectId || dto.subject_id || dto.subjectCode || dto.subject_code || dto.subCode || dto.sub_code;
    const sRows = await this.ds.query(
      `SELECT * FROM "${schema}".subjects WHERE code = $1 OR id::text = $1 OR sub_addinfo = $1 LIMIT 1`,
      [subId],
    ).catch(() => []);
    if (sRows.length) {
      subId = sRows[0].id;
    }
    const sub = sRows[0] || {};

    let courseCd = dto.courseCd || dto.course_cd || sub.course_cd || null;
    let courseName = dto.courseName || dto.course_name || sub.course_name || null;
    if (courseCd && (!courseName || courseName.startsWith('Course '))) {
      const cRows = await this.ds.query(
        `SELECT name FROM "${schema}".courses WHERE course_cd = $1 OR code = $1 OR id::text = $1 LIMIT 1`,
        [courseCd],
      ).catch(() => []);
      if (cRows.length) courseName = cRows[0].name;
    }

    let branchCd = dto.branchCd || dto.branch_cd || sub.branch_cd || dto.departmentId || dto.department_id || null;
    let branchName = dto.branchName || dto.branch_name || null;
    if (branchCd && !branchName) {
      const dRows = await this.ds.query(
        `SELECT name FROM "${schema}".departments WHERE branch_cd = $1 OR code = $1 OR id::text = $1 LIMIT 1`,
        [branchCd],
      ).catch(() => []);
      if (dRows.length) branchName = dRows[0].name;
    }

    const batchCd = dto.batchCd || dto.batch_cd || sub.batch_cd || null;
    const semCd = dto.semCd || dto.sem_cd || sub.sem_cd || sub.semester || null;
    const section = this.normalizeSectionCode(dto.section || '1');

    // Check if an existing link exists for this exact faculty, subject, and academic scope
    const existingRows = await this.ds.query(
      `SELECT id FROM "${schema}".faculty_subjects
       WHERE faculty_id = $1 AND subject_id = $2
         AND COALESCE(course_cd, '') = COALESCE($3, '')
         AND COALESCE(branch_cd, '') = COALESCE($4, '')
         AND COALESCE(batch_cd, '') = COALESCE($5, '')
         AND COALESCE(sem_cd, '') = COALESCE($6, '')
         AND COALESCE(section, '1') = COALESCE($7, '1')
       LIMIT 1`,
      [facId, subId, courseCd, branchCd, batchCd, semCd, section]
    ).catch(() => []);

    let rows: any[] = [];
    if (existingRows.length > 0) {
      rows = await this.ds.query(
        `UPDATE "${schema}".faculty_subjects
         SET course_name = COALESCE($1, course_name),
             branch_name = COALESCE($2, branch_name),
             is_active = true,
             updated_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [courseName, branchName, existingRows[0].id]
      );
    } else {
      rows = await this.ds.query(
        `INSERT INTO "${schema}".faculty_subjects (
           faculty_id, subject_id, course_cd, course_name, branch_cd, branch_name, batch_cd, sem_cd, section, is_active
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, true)
         RETURNING *`,
        [facId, subId, courseCd, courseName, branchCd, branchName, batchCd, semCd, section]
      );
    }
    return rows[0];
  }

  async updateFacultySubject(id: string, dto: LinkFacultySubjectDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const colleges = await this.ds.query(`SELECT id, code, name, slug FROM public.tenants WHERE is_active = true`).catch(() => []);
    const currentCollege = colleges.find((c: any) => c.slug === slug || c.id === slug || c.code === slug);
    const targetSlug = currentCollege?.slug || (slug === 'all' ? 'srms-cet-bareilly' : slug);
    const schema = `tenant_${targetSlug}`;
    await this.ensureFacultySubjectsTable(schema);

    // Resolve Faculty UUID or emp_id
    let facId = dto.facultyId || dto.faculty_id || dto.empId || dto.emp_id || dto.facultyCode || dto.faculty_code;
    if (facId) {
      const fRows = await this.ds.query(
        `SELECT id FROM "${schema}".faculty WHERE emp_id = $1 OR id::text = $1 LIMIT 1`,
        [facId],
      ).catch(() => []);
      if (fRows.length) {
        facId = fRows[0].id;
      } else {
        const uRows = await this.ds.query(
          `SELECT id FROM "${schema}".users WHERE emp_id = $1 OR id::text = $1 LIMIT 1`,
          [facId],
        ).catch(() => []);
        if (uRows.length) facId = uRows[0].id;
      }
    }

    // Resolve Subject UUID or Code
    let subId = dto.subjectId || dto.subject_id || dto.subjectCode || dto.subject_code || dto.subCode || dto.sub_code;
    const sRows = await this.ds.query(
      `SELECT * FROM "${schema}".subjects WHERE code = $1 OR id::text = $1 OR sub_addinfo = $1 LIMIT 1`,
      [subId],
    ).catch(() => []);
    if (sRows.length) {
      subId = sRows[0].id;
    }
    const sub = sRows[0] || {};

    const courseCd = dto.courseCd || dto.course_cd || sub.course_cd || null;
    const courseName = dto.courseName || dto.course_name || sub.course_name || null;
    const branchCd = dto.branchCd || dto.branch_cd || sub.branch_cd || dto.departmentId || dto.department_id || null;
    const branchName = dto.branchName || dto.branch_name || null;
    const batchCd = dto.batchCd || dto.batch_cd || sub.batch_cd || null;
    const semCd = dto.semCd || dto.sem_cd || sub.sem_cd || sub.semester || null;
    const section = dto.section || null;

    const rows = await this.ds.query(
      `UPDATE "${schema}".faculty_subjects
       SET faculty_id = $1, subject_id = $2,
           course_cd = COALESCE($3, course_cd),
           course_name = COALESCE($4, course_name),
           branch_cd = COALESCE($5, branch_cd),
           branch_name = COALESCE($6, branch_name),
           batch_cd = COALESCE($7, batch_cd),
           sem_cd = COALESCE($8, sem_cd),
           section = COALESCE($9, section),
           is_active = true,
           updated_at = NOW()
       WHERE id = $10
       RETURNING *`,
      [facId, subId, courseCd, courseName, branchCd, branchName, batchCd, semCd, section, id]
    );
    return rows[0];
  }

  async unlinkFacultySubject(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const colleges = await this.ds.query(`SELECT id, code, name, slug FROM public.tenants WHERE is_active = true`).catch(() => []);

    if (slug === 'all' || !slug) {
      for (const col of colleges) {
        if (!col.slug) continue;
        const s = `tenant_${col.slug}`;
        try {
          const res = await this.ds.query(`DELETE FROM "${s}".faculty_subjects WHERE id = $1 RETURNING id`, [id]);
          if (res.length > 0) {
            return { success: true, message: 'Faculty subject link removed successfully' };
          }
        } catch (e) { }
      }
      return { success: true, message: 'Faculty subject link removed successfully' };
    }

    const currentCollege = colleges.find((c: any) => c.slug === slug || c.id === slug || c.code === slug);
    const targetSlug = currentCollege?.slug || slug;
    const schema = `tenant_${targetSlug}`;

    await this.ds.query(
      `DELETE FROM "${schema}".faculty_subjects WHERE id = $1`,
      [id],
    ).catch(() => { });
    return { success: true, message: 'Faculty subject link removed successfully' };
  }

  // ─── 9. UNIT MASTER ─────────────────────────────────────────────────────────
  async listUnits(tenantSlug?: string, subjectId?: string, subjectCode?: string, courseCd?: string) {
    const colleges = await this.listColleges();

    if (tenantSlug && tenantSlug !== 'all') {
      const slug = await this.resolveTenantSlug(tenantSlug);
      await this.ensureAdminMasterTables(slug);
      const targetCollege = colleges.find((c: any) => c.slug === slug || c.code === slug || c.id === slug);
      const collegeId = targetCollege?.id || slug;
      const collegeName = targetCollege?.name || (slug.toLowerCase().includes('srms') ? 'SRMS Institution' : slug.toUpperCase());
      const collegeCode = targetCollege?.code || '';

      const whereConditions: string[] = [];
      const params: any[] = [];
      let pIdx = 1;

      if (subjectId && subjectCode && subjectId !== subjectCode) {
        whereConditions.push(`(u.subject_id::text = $${pIdx} OR u.subject_code = $${pIdx} OR u.subject_code = $${pIdx + 1} OR s.code = $${pIdx + 1} OR s.code = $${pIdx} OR s.id::text = $${pIdx})`);
        params.push(subjectId, subjectCode);
        pIdx += 2;
      } else {
        const subTarget = subjectId || subjectCode;
        if (subTarget) {
          whereConditions.push(`(u.subject_id::text = $${pIdx} OR u.subject_code = $${pIdx} OR s.code = $${pIdx} OR s.id::text = $${pIdx})`);
          params.push(subTarget);
          pIdx++;
        }
      }
      if (courseCd) {
        whereConditions.push(`(COALESCE(u.course_cd, s.course_cd) = $${pIdx})`);
        params.push(courseCd);
        pIdx++;
      }

      const whereClause = whereConditions.length > 0 ? `WHERE ${whereConditions.join(' AND ')}` : '';

      const unitsQuery = `
        SELECT * FROM (
          SELECT DISTINCT ON (u.id)
            u.*, 
            s.name AS subject_name, s.code AS subject_code,
            COALESCE(u.course_cd, s.course_cd) AS course_cd,
            COALESCE(u.course_name, s.course_name) AS course_name,
            COALESCE(u.branch_cd, s.branch_cd) AS branch_cd
          FROM units u
          LEFT JOIN subjects s ON s.id::text = u.subject_id::text
          ${whereClause}
          ORDER BY u.id
        ) sub
        ORDER BY sub.unit_order ASC, sub.code ASC
      `;
      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        unitsQuery,
        params,
      ).catch(() => []);

      return rows.map((r: any) => ({
        ...r,
        college_id: collegeId,
        college_name: collegeName,
        college_code: collegeCode,
        college_slug: slug,
      }));
    }

    const allUnits: any[] = [];
    for (const col of colleges) {
      try {
        await this.ensureAdminMasterTables(col.slug);
        const unitsQuery = `
          SELECT * FROM (
            SELECT DISTINCT ON (u.id)
              u.*, 
              s.name AS subject_name, s.code AS subject_code,
              COALESCE(u.course_cd, s.course_cd) AS course_cd,
              COALESCE(u.course_name, s.course_name) AS course_name,
              COALESCE(u.branch_cd, s.branch_cd) AS branch_cd
            FROM units u
            LEFT JOIN subjects s ON s.id::text = u.subject_id::text
            ORDER BY u.id
          ) sub
          ORDER BY sub.unit_order ASC, sub.code ASC
        `;
        const rows = await this.tenantSchemaService.queryInTenant(
          col.slug,
          unitsQuery,
        ).catch(() => []);

        allUnits.push(
          ...rows.map((r: any) => ({
            ...r,
            college_id: col.id,
            college_name: col.name,
            college_code: col.code,
            college_slug: col.slug,
          })),
        );
      } catch (err) { }
    }
    return allUnits;
  }

  async createUnit(dto: CreateUnitMasterDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.collegeSlug || dto.college_id || dto.collegeId);
    await this.ensureAdminMasterTables(slug);

    // 1. Resolve Subject
    let subjectId = dto.subject_id || dto.subjectId;
    let courseCd = dto.course_cd || dto.courseCd;
    let courseName = dto.course_name || dto.courseName;
    let branchCd = dto.branch_cd || dto.branchCd;
    const subjectSearch = dto.subject_code || dto.subjectCode || dto.subject_id || dto.subjectId;
    if (subjectSearch) {
      const subRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, course_cd, course_name, branch_cd FROM subjects WHERE id::text = $1 OR code = $1 LIMIT 1`,
        [subjectSearch],
      ).catch(() => []);
      if (subRows.length > 0) {
        subjectId = subRows[0].id;
        courseCd = courseCd || subRows[0].course_cd;
        courseName = courseName || subRows[0].course_name;
        branchCd = branchCd || subRows[0].branch_cd;
      }
    }

    // 2. Resolve Batch
    let batchId: string | undefined | null = dto.batch_id || dto.batchId;
    let batchYear = dto.batch_year || dto.batchYear;
    if (batchId && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(batchId))) {
      const bRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, year, batch_cd FROM batches WHERE id::text = $1 OR batch_cd = $1 OR code = $1 OR year::text = $1 LIMIT 1`,
        [batchId],
      ).catch(() => []);
      if (bRows.length > 0) {
        batchId = bRows[0].id;
        batchYear = batchYear || bRows[0].year;
      } else {
        batchId = null;
      }
    }

    const isSubjectUuid = subjectId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(subjectId));
    const validSubjectId = isSubjectUuid ? subjectId : null;
    const isBatchUuid = batchId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(batchId));
    const validBatchId = isBatchUuid ? batchId : null;
    const finalSubjectCode = dto.subject_code || (subjectSearch ? String(subjectSearch) : null);

    const bloomLevel = dto.bloom_level || dto.bloomLevel || 'KL-2 (Understand)';
    const unitOrder = dto.unit_order || dto.unitOrder || 1;

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO units (code, name, description, subject_id, subject_code, course_cd, course_name, branch_cd, batch_id, batch_year, semester, sem_cd, section, sec_cd, bloom_level, unit_order, hours, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, true)
       RETURNING *`,
      [
        dto.code.trim().toUpperCase(),
        dto.name?.trim() || dto.code.trim(),
        dto.description?.trim() || dto.name?.trim() || '',
        validSubjectId,
        finalSubjectCode,
        courseCd || null,
        courseName || null,
        branchCd || null,
        validBatchId,
        batchYear || null,
        dto.semester || null,
        dto.sem_cd || null,
        dto.section || null,
        dto.sec_cd || null,
        dto.bloom_level || 'KL-2 (Understand)',
        dto.unit_order || 1,
        dto.hours || 0,
      ],
    );

    const resultRows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT u.*, 
              s.name AS subject_name, COALESCE(s.code, u.subject_code) AS subject_code,
              COALESCE(u.course_cd, s.course_cd) AS course_cd,
              COALESCE(u.course_name, s.course_name) AS course_name,
              COALESCE(u.branch_cd, s.branch_cd) AS branch_cd
       FROM units u
       LEFT JOIN subjects s ON (u.subject_id IS NOT NULL AND u.subject_id = s.id) OR (u.subject_code IS NOT NULL AND s.code = u.subject_code)
       WHERE u.id = $1`,
      [rows[0].id],
    ).catch(() => []);

    const colleges = await this.listColleges();
    const currentCollege = colleges.find((c: any) => c.slug === slug || c.id === dto.college_id || c.code === dto.college_id);

    return {
      ...(resultRows[0] || rows[0]),
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    };
  }

  async updateUnit(id: string, dto: UpdateUnitMasterDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.college_id);

    let subjectId = dto.subject_id;
    let courseCd = dto.course_cd;
    let courseName = dto.course_name;
    let branchCd = dto.branch_cd;
    const subjectSearch = dto.subject_code || dto.subject_id;
    if (subjectSearch) {
      const subRows = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id, code, name, course_cd, course_name, branch_cd FROM subjects WHERE id::text = $1 OR code = $1 LIMIT 1`,
        [subjectSearch],
      ).catch(() => []);
      if (subRows.length > 0) {
        subjectId = subRows[0].id;
        courseCd = courseCd || subRows[0].course_cd;
        courseName = courseName || subRows[0].course_name;
        branchCd = branchCd || subRows[0].branch_cd;
      }
    }

    const isSubjectUuid = subjectId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(subjectId));
    const validSubjectId = isSubjectUuid ? subjectId : null;
    const finalSubjectCode = dto.subject_code || (subjectSearch ? String(subjectSearch) : null);

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE units
       SET code = COALESCE($1, code),
           name = COALESCE($2, name),
           description = COALESCE($3, description),
           subject_id = COALESCE($4, subject_id),
           subject_code = COALESCE($5, subject_code),
           course_cd = COALESCE($6, course_cd),
           course_name = COALESCE($7, course_name),
           branch_cd = COALESCE($8, branch_cd),
           batch_year = COALESCE($9, batch_year),
           semester = COALESCE($10, semester),
           sem_cd = COALESCE($11, sem_cd),
           section = COALESCE($12, section),
           sec_cd = COALESCE($13, sec_cd),
           bloom_level = COALESCE($14, bloom_level),
           unit_order = COALESCE($15, unit_order),
           hours = COALESCE($16, hours),
           is_active = COALESCE($17, is_active),
           updated_at = NOW()
       WHERE id = $18
       RETURNING *`,
      [
        dto.code ? dto.code.trim().toUpperCase() : null,
        dto.name ? dto.name.trim() : null,
        dto.description ? dto.description.trim() : null,
        validSubjectId,
        finalSubjectCode,
        courseCd || null,
        courseName || null,
        branchCd || null,
        dto.batch_year || null,
        dto.semester || null,
        dto.sem_cd || null,
        dto.section || null,
        dto.sec_cd || null,
        dto.bloom_level || null,
        dto.unit_order || null,
        dto.hours || null,
        dto.is_active,
        id,
      ],
    );
    if (rows.length === 0) throw new NotFoundException('Unit not found');

    const resultRows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT u.*, 
              s.name AS subject_name, COALESCE(s.code, u.subject_code) AS subject_code,
              COALESCE(u.course_cd, s.course_cd) AS course_cd,
              COALESCE(u.course_name, s.course_name) AS course_name,
              COALESCE(u.branch_cd, s.branch_cd) AS branch_cd
       FROM units u
       LEFT JOIN subjects s ON (u.subject_id IS NOT NULL AND u.subject_id = s.id) OR (u.subject_code IS NOT NULL AND s.code = u.subject_code)
       WHERE u.id = $1`,
      [id],
    ).catch(() => []);

    const colleges = await this.listColleges();
    const currentCollege = colleges.find((c: any) => c.slug === slug || c.id === dto.college_id || c.code === dto.college_id);

    return {
      ...(resultRows[0] || rows[0]),
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    };
  }

  async deleteUnit(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM units WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Unit deleted successfully' };
  }

  // ─── 10. PROGRAM OUTCOMES (POs / PSOs) ───────────────────────────────────────
  async listProgramOutcomes(tenantSlug?: string, courseCd?: string, branchCd?: string) {
    let slug = await this.resolveTenantSlug(tenantSlug);
    const colleges = await this.listColleges();
    if (!slug || slug === 'all') {
      slug = colleges[0]?.slug || 'srms-cet-bareilly';
    }
    await this.ensureAdminMasterTables(slug);

    let query = `
      SELECT po.*, 
             COALESCE(c.name, po.course_name) AS course_name,
             COALESCE(d.name, po.branch_cd) AS branch_name
      FROM program_outcomes po
      LEFT JOIN courses c ON c.code = po.course_cd OR c.course_cd = po.course_cd
      LEFT JOIN departments d ON d.code = po.branch_cd OR d.branch_cd = po.branch_cd
      WHERE 1=1
    `;
    const params: any[] = [];
    if (courseCd && courseCd !== 'all') {
      params.push(courseCd);
      query += ` AND (po.course_cd = $${params.length} OR po.course_cd IS NULL)`;
    }
    if (branchCd && branchCd !== 'all') {
      params.push(branchCd);
      query += ` AND (po.branch_cd = $${params.length} OR po.branch_cd IS NULL)`;
    }
    query += ` ORDER BY po.po_order ASC, po.code ASC`;

    const rows = await this.tenantSchemaService.queryInTenant(slug, query, params).catch(() => []);
    const currentCollege = colleges.find((c: any) => c.slug === slug) || colleges[0];

    return rows.map((r: any) => ({
      ...r,
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    }));
  }

  async createProgramOutcome(dto: CreateProgramOutcomeDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.college_id);
    await this.ensureAdminMasterTables(slug);

    const cleanCode = dto.code.trim().toUpperCase();
    const cleanType = (dto.type || (cleanCode.startsWith('PSO') ? 'PSO' : 'PO')).toUpperCase();
    const cleanTitle = dto.title.trim();
    const cleanDesc = dto.description ? dto.description.trim() : null;

    // Determine order: auto-increment PO sequence number
    let poOrder = dto.po_order || dto.poOrder;
    if (!poOrder) {
      const match = cleanCode.match(/\d+/);
      if (match) {
        poOrder = parseInt(match[0], 10);
      } else {
        const maxOrderRow = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT COALESCE(MAX(po_order), 0) + 1 AS next_order FROM program_outcomes`,
        ).catch(() => [{ next_order: 1 }]);
        poOrder = parseInt(maxOrderRow[0]?.next_order || '1', 10);
      }
    }

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO program_outcomes (
         code, title, description, type, course_cd, course_name, branch_cd, batch_year, po_order, is_active
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [
        cleanCode,
        cleanTitle,
        cleanDesc,
        cleanType,
        dto.course_cd || dto.courseCd || null,
        dto.course_name || dto.courseName || null,
        dto.branch_cd || dto.branchCd || null,
        dto.batch_year || dto.batchYear || null,
        poOrder,
        dto.is_active !== undefined ? dto.is_active : true,
      ],
    );

    const colleges = await this.listColleges();
    const currentCollege = colleges.find((c: any) => c.slug === slug);
    return {
      ...(rows[0] || {}),
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    };
  }

  async updateProgramOutcome(id: string, dto: UpdateProgramOutcomeDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.college_id);
    await this.ensureAdminMasterTables(slug);

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE program_outcomes
       SET code = COALESCE($1, code),
           title = COALESCE($2, title),
           description = COALESCE($3, description),
           type = COALESCE($4, type),
           course_cd = COALESCE($5, course_cd),
           course_name = COALESCE($6, course_name),
           branch_cd = COALESCE($7, branch_cd),
           batch_year = COALESCE($8, batch_year),
           po_order = COALESCE($9, po_order),
           is_active = COALESCE($10, is_active),
           updated_at = NOW()
       WHERE id = $11
       RETURNING *`,
      [
        dto.code ? dto.code.trim().toUpperCase() : null,
        dto.title ? dto.title.trim() : null,
        dto.description !== undefined ? dto.description : null,
        dto.type ? dto.type.trim().toUpperCase() : null,
        dto.course_cd || dto.courseCd || null,
        dto.course_name || dto.courseName || null,
        dto.branch_cd || dto.branchCd || null,
        dto.batch_year || dto.batchYear || null,
        dto.po_order || dto.poOrder || null,
        dto.is_active,
        id,
      ],
    );
    if (rows.length === 0) throw new NotFoundException('Program Outcome not found');

    const colleges = await this.listColleges();
    const currentCollege = colleges.find((c: any) => c.slug === slug);
    return {
      ...(rows[0] || {}),
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    };
  }

  async deleteProgramOutcome(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM program_outcomes WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Program Outcome deleted successfully' };
  }

  async seedProgramOutcomes(tenantSlug?: string, courseCd?: string, branchCd?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.ensureAdminMasterTables(slug);

    const standardNBAOutcomes = [
      {
        code: 'PO1',
        title: 'Engineering Knowledge',
        description: 'Apply mathematics, natural sciences, computing fundamentals, and engineering knowledge to solve complex engineering problems.',
        type: 'PO',
        order: 1,
      },
      {
        code: 'PO2',
        title: 'Problem Analysis',
        description: 'Identify, formulate, review research literature, and analyze complex engineering problems using first principles of mathematics and engineering sciences.',
        type: 'PO',
        order: 2,
      },
      {
        code: 'PO3',
        title: 'Design/Development of Solutions',
        description: 'Design solutions for complex engineering problems and develop systems, components, or processes that meet specified needs.',
        type: 'PO',
        order: 3,
      },
      {
        code: 'PO4',
        title: 'Conduct Investigations of Complex Problems',
        description: 'Use research-based knowledge and methods, including design of experiments, data analysis, and interpretation of results.',
        type: 'PO',
        order: 4,
      },
      {
        code: 'PO5',
        title: 'Modern Tool Usage',
        description: 'Create, select, and apply appropriate techniques, resources, and modern engineering and IT tools, including prediction and modelling.',
        type: 'PO',
        order: 5,
      },
      {
        code: 'PO6',
        title: 'The Engineer and Society',
        description: 'Apply reasoning informed by contextual knowledge to assess societal, health, safety, legal, and cultural issues.',
        type: 'PO',
        order: 6,
      },
      {
        code: 'PO7',
        title: 'Environment and Sustainability',
        description: 'Understand the impact of engineering solutions in societal and environmental contexts and demonstrate knowledge of sustainable development.',
        type: 'PO',
        order: 7,
      },
      {
        code: 'PO8',
        title: 'Ethics',
        description: 'Apply ethical principles and commit to professional ethics, responsibilities, and norms of engineering practice.',
        type: 'PO',
        order: 8,
      },
      {
        code: 'PO9',
        title: 'Individual and Team Work',
        description: 'Function effectively as an individual and as a member or leader in diverse teams and multidisciplinary settings.',
        type: 'PO',
        order: 9,
      },
      {
        code: 'PO10',
        title: 'Communication',
        description: 'Communicate effectively on complex engineering activities with the engineering community and society.',
        type: 'PO',
        order: 10,
      },
      {
        code: 'PO11',
        title: 'Project Management and Finance',
        description: 'Demonstrate knowledge and understanding of engineering and management principles and apply these to manage projects and multidisciplinary environments.',
        type: 'PO',
        order: 11,
      },
      {
        code: 'PO12',
        title: 'Life-long Learning',
        description: 'Recognize the need for independent and lifelong learning and demonstrate the capacity to engage in it in the broadest context of technological change.',
        type: 'PO',
        order: 12,
      },
      {
        code: 'PSO1',
        title: 'Domain Specific Professional Expertise',
        description: 'Apply domain-specific engineering principles, modern technologies, and architectural paradigms to specify, design, and validate robust systems.',
        type: 'PSO',
        order: 13,
      },
      {
        code: 'PSO2',
        title: 'Problem Solving & Innovation',
        description: 'Exhibit competence in solving real-world challenges through research, contemporary software/hardware tools, and sustainable innovations.',
        type: 'PSO',
        order: 14,
      },
    ];

    let seededCount = 0;
    for (const item of standardNBAOutcomes) {
      const existing = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM program_outcomes WHERE code = $1 ${courseCd ? 'AND (course_cd = $2 OR course_cd IS NULL)' : ''} LIMIT 1`,
        courseCd ? [item.code, courseCd] : [item.code],
      ).catch(() => []);

      if (existing.length === 0) {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO program_outcomes (code, title, description, type, course_cd, branch_cd, po_order, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, true)`,
          [item.code, item.title, item.description, item.type, courseCd || null, branchCd || null, item.order],
        );
        seededCount++;
      } else {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `UPDATE program_outcomes
           SET title = $1, description = $2, type = $3, po_order = $4, is_active = true, updated_at = NOW()
           WHERE id = $5`,
          [item.title, item.description, item.type, item.order, existing[0].id],
        );
        seededCount++;
      }
    }

    return {
      success: true,
      message: `Successfully seeded/updated ${seededCount} BTech CSE NBA Program Outcomes (PO1-PO12, PSO1-PSO2)`,
      seededCount,
    };
  }

  // ─── 11. PROGRAM EDUCATIONAL OBJECTIVES (PEOs) ──────────────────────────────
  async listProgramEducationalObjectives(tenantSlug?: string, courseCd?: string, branchCd?: string) {
    let slug = await this.resolveTenantSlug(tenantSlug);
    const colleges = await this.listColleges();
    if (!slug || slug === 'all') {
      slug = colleges[0]?.slug || 'srms-cet-bareilly';
    }
    await this.ensureAdminMasterTables(slug);

    let query = `
      SELECT peo.*, 
             COALESCE(c.name, peo.course_name) AS course_name,
             COALESCE(d.name, peo.branch_cd) AS branch_name
      FROM program_educational_objectives peo
      LEFT JOIN courses c ON c.code = peo.course_cd OR c.course_cd = peo.course_cd
      LEFT JOIN departments d ON d.code = peo.branch_cd OR d.branch_cd = peo.branch_cd
      WHERE 1=1
    `;
    const params: any[] = [];
    if (courseCd && courseCd !== 'all') {
      params.push(courseCd);
      query += ` AND (peo.course_cd = $${params.length} OR peo.course_cd IS NULL)`;
    }
    if (branchCd && branchCd !== 'all') {
      params.push(branchCd);
      query += ` AND (peo.branch_cd = $${params.length} OR peo.branch_cd IS NULL)`;
    }
    query += ` ORDER BY peo.peo_order ASC, peo.code ASC`;

    const rows = await this.tenantSchemaService.queryInTenant(slug, query, params).catch(() => []);
    const currentCollege = colleges.find((c: any) => c.slug === slug) || colleges[0];

    return rows.map((r: any) => ({
      ...r,
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    }));
  }

  async createProgramEducationalObjective(dto: CreateProgramEducationalObjectiveDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.college_id);
    await this.ensureAdminMasterTables(slug);

    const cleanCode = dto.code.trim().toUpperCase();
    const cleanTitle = dto.title.trim();
    const cleanDesc = dto.description ? dto.description.trim() : null;

    let peoOrder = dto.peo_order || dto.peoOrder;
    if (!peoOrder) {
      const match = cleanCode.match(/\d+/);
      peoOrder = match ? parseInt(match[0], 10) : 1;
    }

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO program_educational_objectives (
         code, title, description, course_cd, course_name, branch_cd, batch_year, peo_order, is_active
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        cleanCode,
        cleanTitle,
        cleanDesc,
        dto.course_cd || dto.courseCd || null,
        dto.course_name || dto.courseName || null,
        dto.branch_cd || dto.branchCd || null,
        dto.batch_year || dto.batchYear || null,
        peoOrder,
        dto.is_active !== undefined ? dto.is_active : true,
      ],
    );

    const colleges = await this.listColleges();
    const currentCollege = colleges.find((c: any) => c.slug === slug);
    return {
      ...(rows[0] || {}),
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    };
  }

  async updateProgramEducationalObjective(id: string, dto: UpdateProgramEducationalObjectiveDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.college_id);
    await this.ensureAdminMasterTables(slug);

    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE program_educational_objectives
       SET code = COALESCE($1, code),
           title = COALESCE($2, title),
           description = COALESCE($3, description),
           course_cd = COALESCE($4, course_cd),
           course_name = COALESCE($5, course_name),
           branch_cd = COALESCE($6, branch_cd),
           batch_year = COALESCE($7, batch_year),
           peo_order = COALESCE($8, peo_order),
           is_active = COALESCE($9, is_active),
           updated_at = NOW()
       WHERE id = $10
       RETURNING *`,
      [
        dto.code ? dto.code.trim().toUpperCase() : null,
        dto.title ? dto.title.trim() : null,
        dto.description !== undefined ? dto.description : null,
        dto.course_cd || dto.courseCd || null,
        dto.course_name || dto.courseName || null,
        dto.branch_cd || dto.branchCd || null,
        dto.batch_year || dto.batchYear || null,
        dto.peo_order || dto.peoOrder || null,
        dto.is_active,
        id,
      ],
    );
    if (rows.length === 0) throw new NotFoundException('Program Educational Objective not found');

    const colleges = await this.listColleges();
    const currentCollege = colleges.find((c: any) => c.slug === slug);
    return {
      ...(rows[0] || {}),
      college_id: currentCollege?.id,
      college_name: currentCollege?.name,
      college_code: currentCollege?.code,
      college_slug: slug,
    };
  }

  async deleteProgramEducationalObjective(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM program_educational_objectives WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Program Educational Objective deleted successfully' };
  }

  async seedProgramEducationalObjectives(tenantSlug?: string, courseCd?: string, branchCd?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.ensureAdminMasterTables(slug);

    const standardPEOs = [
      { code: 'PEO1', title: 'Core Competence & Professional Career', description: 'Graduates will establish successful professional careers in computing and allied sectors, demonstrating core problem-solving competence and technical acumen.', order: 1 },
      { code: 'PEO2', title: 'Higher Studies & Research', description: 'Graduates will pursue higher education, research, and professional certifications to contribute to technological breakthroughs and advanced scientific paradigms.', order: 2 },
      { code: 'PEO3', title: 'Social & Ethical Responsibility', description: 'Graduates will practice engineering with ethical integrity, professional responsibility, environmental stewardship, and social commitment.', order: 3 },
      { code: 'PEO4', title: 'Leadership & Teamwork', description: 'Graduates will exhibit leadership skills, multidisciplinary teamwork, clear communication, and entrepreneurial mindset in diverse cultural and global settings.', order: 4 },
      { code: 'PEO5', title: 'Lifelong Learning & Adaptability', description: 'Graduates will demonstrate self-learning, adaptability to rapid technological advancements, and commitment to lifelong intellectual enrichment.', order: 5 },
    ];

    let seededCount = 0;
    for (const item of standardPEOs) {
      const existing = await this.tenantSchemaService.queryInTenant(
        slug,
        `SELECT id FROM program_educational_objectives WHERE code = $1 ${courseCd ? 'AND (course_cd = $2 OR course_cd IS NULL)' : ''} LIMIT 1`,
        courseCd ? [item.code, courseCd] : [item.code],
      ).catch(() => []);

      if (existing.length === 0) {
        await this.tenantSchemaService.queryInTenant(
          slug,
          `INSERT INTO program_educational_objectives (code, title, description, course_cd, branch_cd, peo_order, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, true)`,
          [item.code, item.title, item.description, courseCd || null, branchCd || null, item.order],
        );
        seededCount++;
      }
    }

    return {
      success: true,
      message: `Successfully seeded ${seededCount} standard Program Educational Objectives (PEO1–PEO5)`,
      seededCount,
    };
  }

  normalizeSectionCode(val: any): string {
    const v = String(val || '').trim().toLowerCase();
    if (!v || v === 'all' || v === 'all sections') return 'all';
    if (v === '1' || v === 'section a' || v === 'sec a' || v === 'a' || v === 'sec 1' || v === 'section 1') return '1';
    if (v === '2' || v === 'section b' || v === 'sec b' || v === 'b' || v === 'sec 2' || v === 'section 2') return '2';
    if (v === '3' || v === 'section c' || v === 'sec c' || v === 'c' || v === 'sec 3' || v === 'section 3') return '3';
    if (v === '4' || v === 'section d' || v === 'sec d' || v === 'd' || v === 'sec 4' || v === 'section 4') return '4';
    if (v === '5' || v === 'section e' || v === 'sec e' || v === 'e' || v === 'sec 5' || v === 'section 5') return '5';
    const digitMatch = v.match(/\d+/);
    if (digitMatch) return digitMatch[0];
    return '1';
  }

  getSectionLegacyLabel(norm: string): string {
    if (norm === '1') return 'Section A';
    if (norm === '2') return 'Section B';
    if (norm === '3') return 'Section C';
    if (norm === '4') return 'Section D';
    if (norm === '5') return 'Section E';
    return `Section ${norm}`;
  }

  // ─── 12. CO - PO MATRIX ─────────────────────────────────────────────────────
  async getCoPoMatrix(
    tenantSlug?: string,
    params?: {
      subjectId?: string;
      subjectCode?: string;
      courseCd?: string;
      branchCd?: string;
      batchYear?: number;
      semCd?: string;
      section?: string;
    },
  ) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.ensureAdminMasterTables(slug);

    if (!params?.subjectId && !params?.subjectCode) {
      return { success: true, data: null };
    }

    let query = `
      SELECT * FROM co_po_matrices
      WHERE (subject_id = $1 OR subject_code = $1 OR subject_id = $2 OR subject_code = $2)
    `;
    const qParams: any[] = [params.subjectId || '', params.subjectCode || ''];

    if (params.courseCd && params.courseCd !== 'all') {
      qParams.push(params.courseCd);
      query += ` AND (course_cd = $${qParams.length} OR course_cd IS NULL)`;
    }
    if (params.branchCd && params.branchCd !== 'all') {
      qParams.push(params.branchCd);
      query += ` AND (branch_cd = $${qParams.length} OR branch_cd IS NULL)`;
    }
    if (params.semCd && params.semCd !== 'all') {
      qParams.push(params.semCd);
      query += ` AND (sem_cd = $${qParams.length} OR sem_cd IS NULL)`;
    }
    if (params.batchYear) {
      qParams.push(params.batchYear);
      query += ` AND (batch_year = $${qParams.length} OR batch_year IS NULL)`;
    }
    if (params.section && params.section !== 'all') {
      const normSec = this.normalizeSectionCode(params.section);
      const legacySec = this.getSectionLegacyLabel(normSec);
      qParams.push(normSec);
      qParams.push(legacySec);
      query += ` AND (section = $${qParams.length - 1} OR section = $${qParams.length} OR section IS NULL)`;
    }

    query += ` ORDER BY 
      CASE WHEN matrix_data IS NOT NULL AND matrix_data::text != '{}' AND matrix_data::text != 'null' THEN 0 ELSE 1 END ASC,
      updated_at DESC NULLS LAST,
      created_at DESC
      LIMIT 1`;

    const rows = await this.tenantSchemaService.queryInTenant(slug, query, qParams).catch(() => []);
    if (rows && rows.length > 0) {
      return {
        success: true,
        data: {
          ...rows[0],
          section: this.normalizeSectionCode(rows[0].section),
        },
      };
    }
    return { success: true, data: null };
  }

  async saveCoPoMatrix(dto: SaveCoPoMatrixDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.college_id);
    await this.ensureAdminMasterTables(slug);

    const normSec = this.normalizeSectionCode(dto.section || '1');
    const legacySec = this.getSectionLegacyLabel(normSec);

    const existing = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT id FROM co_po_matrices 
       WHERE (subject_id = $1 OR subject_code = $2) 
         AND (course_cd = $3 OR ($3 IS NULL AND course_cd IS NULL) OR course_cd IS NULL)
         AND (sem_cd = $4 OR ($4 IS NULL AND sem_cd IS NULL) OR sem_cd IS NULL)
         AND (section = $5 OR section = $6 OR ($5 IS NULL AND section IS NULL) OR section IS NULL)
       ORDER BY updated_at DESC NULLS LAST LIMIT 1`,
      [dto.subject_id, dto.subject_code || dto.subject_id, dto.course_cd || null, dto.sem_cd || null, normSec, legacySec],
    ).catch(() => []);

    let savedRow: any;
    if (existing && existing.length > 0) {
      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE co_po_matrices
         SET matrix_data = $1,
             subject_name = COALESCE($2, subject_name),
             subject_code = COALESCE($3, subject_code),
             course_cd = COALESCE($4, course_cd),
             branch_cd = COALESCE($5, branch_cd),
             batch_year = COALESCE($6, batch_year),
             sem_cd = COALESCE($7, sem_cd),
             section = $8,
             updated_at = NOW()
         WHERE id = $9
         RETURNING *`,
        [
          dto.matrix_data || {},
          dto.subject_name || null,
          dto.subject_code || null,
          dto.course_cd || null,
          dto.branch_cd || null,
          dto.batch_year || null,
          dto.sem_cd || null,
          normSec,
          existing[0].id,
        ],
      );
      savedRow = rows[0];
    } else {
      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        `INSERT INTO co_po_matrices (
           college_id, course_cd, branch_cd, batch_year, sem_cd, section, subject_id, subject_code, subject_name, matrix_data
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         RETURNING *`,
        [
          dto.college_id || null,
          dto.course_cd || null,
          dto.branch_cd || null,
          dto.batch_year || null,
          dto.sem_cd || null,
          normSec,
          dto.subject_id,
          dto.subject_code || null,
          dto.subject_name || null,
          dto.matrix_data || {},
        ],
      );
      savedRow = rows[0];
    }

    return {
      success: true,
      message: 'CO - PO Matrix saved successfully',
      data: {
        ...savedRow,
        section: this.normalizeSectionCode(savedRow.section),
      },
    };
  }

  // ─── 13. PO - PEO MATRIX ────────────────────────────────────────────────────
  async getPoPeoMatrix(
    tenantSlug?: string,
    params?: {
      courseCd?: string;
      branchCd?: string;
      batchYear?: number;
      semCd?: string;
      section?: string;
    },
  ) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.ensureAdminMasterTables(slug);

    let query = `SELECT * FROM po_peo_matrices WHERE 1=1`;
    const qParams: any[] = [];

    if (params?.courseCd && params.courseCd !== 'all') {
      qParams.push(params.courseCd);
      query += ` AND (course_cd = $${qParams.length} OR course_cd IS NULL)`;
    }
    if (params?.branchCd && params.branchCd !== 'all') {
      qParams.push(params.branchCd);
      query += ` AND (branch_cd = $${qParams.length} OR branch_cd IS NULL)`;
    }
    if (params?.semCd && params.semCd !== 'all') {
      qParams.push(params.semCd);
      query += ` AND (sem_cd = $${qParams.length} OR sem_cd IS NULL)`;
    }
    if (params?.batchYear) {
      qParams.push(params.batchYear);
      query += ` AND (batch_year = $${qParams.length} OR batch_year IS NULL)`;
    }
    if (params?.section && params.section !== 'all') {
      const normSec = this.normalizeSectionCode(params.section);
      const legacySec = this.getSectionLegacyLabel(normSec);
      qParams.push(normSec);
      qParams.push(legacySec);
      query += ` AND (section = $${qParams.length - 1} OR section = $${qParams.length} OR section IS NULL)`;
    }

    query += ` ORDER BY 
      CASE WHEN matrix_data IS NOT NULL AND matrix_data::text != '{}' AND matrix_data::text != 'null' THEN 0 ELSE 1 END ASC,
      updated_at DESC NULLS LAST,
      created_at DESC
      LIMIT 1`;

    const rows = await this.tenantSchemaService.queryInTenant(slug, query, qParams).catch(() => []);
    if (rows && rows.length > 0) {
      let finalRow = { ...rows[0] };
      if (!finalRow.matrix_data || Object.keys(finalRow.matrix_data).length === 0) {
        const allQuery = query.replace(/LIMIT\s+\d+/i, '');
        const allRows = await this.tenantSchemaService.queryInTenant(slug, allQuery, qParams).catch(() => []);
        const aggregated: Record<string, Record<string, number>> = {};
        allRows.forEach((r: any) => {
          if (r.po_code && r.peo_code && r.po_code !== 'ALL') {
            if (!aggregated[r.po_code]) aggregated[r.po_code] = {};
            aggregated[r.po_code][r.peo_code] = Number(r.correlation_level) || 0;
          }
        });
        if (Object.keys(aggregated).length > 0) {
          finalRow.matrix_data = aggregated;
        }
      }

      return {
        success: true,
        data: {
          ...finalRow,
          section: this.normalizeSectionCode(finalRow.section),
        },
      };
    }
    return { success: true, data: null };
  }

  async savePoPeoMatrix(dto: SavePoPeoMatrixDto, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug || dto.college_slug || dto.college_id);
    await this.ensureAdminMasterTables(slug);

    const normSec = this.normalizeSectionCode(dto.section || '1');
    const legacySec = this.getSectionLegacyLabel(normSec);

    const existing = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT id FROM po_peo_matrices 
       WHERE (course_cd = $1 OR ($1 IS NULL AND course_cd IS NULL))
         AND (branch_cd = $2 OR ($2 IS NULL AND branch_cd IS NULL))
         AND (sem_cd = $3 OR ($3 IS NULL AND sem_cd IS NULL) OR sem_cd IS NULL)
         AND (section = $4 OR section = $5 OR ($4 IS NULL AND section IS NULL) OR section IS NULL)
       ORDER BY 
         CASE WHEN matrix_data IS NOT NULL AND matrix_data::text != '{}' AND matrix_data::text != 'null' THEN 0 ELSE 1 END ASC,
         updated_at DESC NULLS LAST
       LIMIT 1`,
      [dto.course_cd || null, dto.branch_cd || null, (dto as any).sem_cd || null, normSec, legacySec],
    ).catch(() => []);

    let savedRow: any;
    if (existing && existing.length > 0) {
      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        `UPDATE po_peo_matrices
         SET matrix_data = $1,
             batch_year = COALESCE($2, batch_year),
             sem_cd = COALESCE($3, sem_cd),
             section = $4,
             updated_at = NOW()
         WHERE id = $5
         RETURNING *`,
        [dto.matrix_data || {}, dto.batch_year || null, (dto as any).sem_cd || null, normSec, existing[0].id],
      );
      savedRow = rows[0];
    } else {
      const rows = await this.tenantSchemaService.queryInTenant(
        slug,
        `INSERT INTO po_peo_matrices (
           college_id, course_cd, branch_cd, batch_year, sem_cd, section, matrix_data
         ) VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING *`,
        [
          dto.college_id || null,
          dto.course_cd || null,
          dto.branch_cd || null,
          dto.batch_year || null,
          (dto as any).sem_cd || null,
          normSec,
          dto.matrix_data || {},
        ],
      );
      savedRow = rows[0];
    }

    return {
      success: true,
      message: 'PO - PEO Matrix saved successfully',
      data: {
        ...savedRow,
        section: this.normalizeSectionCode(savedRow.section),
      },
    };
  }

  // ─── ATTENDANCE POLICY SERVICE ─────────────────────────────────────────────
  async getAttendancePolicy(courseCd: string, academicSystem: string = 'semester', tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT * FROM attendance_policies 
       WHERE (LOWER(course_cd) = LOWER($1) OR course_cd = 'DEFAULT')
         AND (academic_system = $2 OR $2 IS NULL)
       ORDER BY CASE WHEN LOWER(course_cd) = LOWER($1) THEN 0 ELSE 1 END ASC
       LIMIT 1`,
      [courseCd, academicSystem],
    ).catch(() => []);

    if (rows.length > 0) return rows[0];

    // Fallback default policy if none found in DB
    return {
      course_cd: courseCd,
      academic_system: academicSystem,
      regulator: 'AICTE',
      min_theory_pct: 75.00,
      min_practical_pct: 80.00,
      min_clinical_pct: 80.00,
      min_aggregate_pct: 75.00,
      eval_mode: 'SEPARATE',
      condonation_floor_pct: 65.00,
      condonation_max_pct: 75.00,
      excuse_leaves_mode: 'EXCLUDE_DENOMINATOR',
      is_active: true,
    };
  }

  async upsertAttendancePolicy(dto: any, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const academicSystem = dto.academicSystem || 'semester';
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO attendance_policies 
         (course_cd, academic_system, regulator, min_theory_pct, min_practical_pct, min_clinical_pct, min_aggregate_pct, eval_mode, condonation_floor_pct, condonation_max_pct, excuse_leaves_mode, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, true)
       ON CONFLICT (course_cd, academic_system) DO UPDATE
       SET regulator = EXCLUDED.regulator,
           min_theory_pct = EXCLUDED.min_theory_pct,
           min_practical_pct = EXCLUDED.min_practical_pct,
           min_clinical_pct = EXCLUDED.min_clinical_pct,
           min_aggregate_pct = EXCLUDED.min_aggregate_pct,
           eval_mode = EXCLUDED.eval_mode,
           condonation_floor_pct = EXCLUDED.condonation_floor_pct,
           condonation_max_pct = EXCLUDED.condonation_max_pct,
           excuse_leaves_mode = EXCLUDED.excuse_leaves_mode,
           updated_at = NOW()
       RETURNING *`,
      [
        dto.courseCd,
        academicSystem,
        dto.regulator || 'AICTE',
        dto.minTheoryPct || 75.00,
        dto.minPracticalPct || 80.00,
        dto.minClinicalPct || 80.00,
        dto.minAggregatePct || 75.00,
        dto.evalMode || 'SEPARATE',
        dto.condonationFloorPct || 65.00,
        dto.condonationMaxPct || 75.00,
        dto.excuseLeavesMode || 'EXCLUDE_DENOMINATOR',
      ],
    );
    return rows[0];
  }

  // ─── SUBJECT MERGE MAPPINGS (MBBS & INTERDISCIPLINARY) ─────────────────────
  async listSubjectMergeMappings(filter?: any, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    let phaseId: string | undefined;
    let colgCd: string | undefined;
    let courseCd: string | undefined;
    let branchCd: string | undefined;
    let batchCd: string | undefined;
    let semesterCd: string | undefined;
    let phaseCd: string | undefined;

    if (typeof filter === 'string') {
      phaseId = filter;
    } else if (filter && typeof filter === 'object') {
      phaseId = filter.phaseId;
      colgCd = filter.colgCd;
      courseCd = filter.courseCd;
      branchCd = filter.branchCd;
      batchCd = filter.batchCd;
      semesterCd = filter.semesterCd;
      phaseCd = filter.phaseCd;
    }

    let sql = `
      SELECT sm.*,
             COALESCE(p.name, sm.phase_cd) AS phase_name, p.phase_order,
             COALESCE(m.code, sm.major_subject_id) AS major_subject_code,
             COALESCE(m.name, sm.major_subject_id) AS major_subject_name,
             COALESCE(c.code, sm.child_subject_id) AS child_subject_code,
             COALESCE(c.name, sm.child_subject_id) AS child_subject_name
      FROM subject_merge_mappings sm
      LEFT JOIN professional_phases p ON p.id::text = sm.phase_id OR p.name = sm.phase_cd
      LEFT JOIN subjects m ON m.id::text = sm.major_subject_id OR m.code = sm.major_subject_id
      LEFT JOIN subjects c ON c.id::text = sm.child_subject_id OR c.code = sm.child_subject_id
      WHERE sm.is_active = true
    `;
    const params: any[] = [];
    if (phaseId) {
      params.push(String(phaseId));
      sql += ` AND (sm.phase_id::text = $${params.length} OR sm.phase_cd = $${params.length})`;
    }
    if (colgCd) {
      params.push(String(colgCd));
      sql += ` AND sm.colg_cd = $${params.length}`;
    }
    if (courseCd) {
      params.push(String(courseCd));
      sql += ` AND sm.course_cd = $${params.length}`;
    }
    if (branchCd) {
      params.push(String(branchCd));
      sql += ` AND sm.branch_cd = $${params.length}`;
    }
    if (batchCd) {
      params.push(String(batchCd));
      sql += ` AND sm.batch_cd = $${params.length}`;
    }
    if (semesterCd) {
      params.push(String(semesterCd));
      sql += ` AND sm.semester_cd = $${params.length}`;
    }
    if (phaseCd) {
      params.push(String(phaseCd));
      sql += ` AND sm.phase_cd = $${params.length}`;
    }
    sql += ` ORDER BY p.phase_order ASC NULLS LAST, sm.semester_cd ASC NULLS LAST, m.name ASC, c.name ASC`;
    return await this.tenantSchemaService.queryInTenant(slug, sql, params);
  }

  async createSubjectMergeMapping(dto: any, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `INSERT INTO subject_merge_mappings (
        phase_id, major_subject_id, child_subject_id, merge_mode,
        colg_cd, course_cd, branch_cd, batch_cd, semester_cd, phase_cd, is_active,
        sec_cd, child_batch_cd, child_semester_cd, child_sec_cd
      )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, COALESCE($11, true), $12, $13, $14, $15)
       RETURNING *`,
      [
        dto.phaseId || null,
        dto.majorSubjectId,
        dto.childSubjectId,
        dto.mergeMode || 'COMBINE',
        dto.colg_cd || null,
        dto.course_cd || null,
        dto.branch_cd || null,
        dto.batch_cd || null,
        dto.semester_cd || null,
        dto.phase_cd || null,
        dto.isActive !== undefined ? dto.isActive : true,
        dto.sec_cd || null,
        dto.child_batch_cd || null,
        dto.child_semester_cd || null,
        dto.child_sec_cd || null,
      ],
    );
    return rows[0];
  }

  async updateSubjectMergeMapping(id: string, dto: any, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `UPDATE subject_merge_mappings
       SET major_subject_id = COALESCE($1, major_subject_id),
           child_subject_id = COALESCE($2, child_subject_id),
           merge_mode = COALESCE($3, merge_mode),
           is_active = COALESCE($4, is_active),
           colg_cd = COALESCE($5, colg_cd),
           course_cd = COALESCE($6, course_cd),
           branch_cd = COALESCE($7, branch_cd),
           batch_cd = COALESCE($8, batch_cd),
           semester_cd = COALESCE($9, semester_cd),
           sec_cd = COALESCE($10, sec_cd),
           child_batch_cd = COALESCE($11, child_batch_cd),
           child_semester_cd = COALESCE($12, child_semester_cd),
           child_sec_cd = COALESCE($13, child_sec_cd),
           updated_at = NOW()
       WHERE id = $14
       RETURNING *`,
      [
        dto.majorSubjectId,
        dto.childSubjectId,
        dto.mergeMode,
        dto.isActive,
        dto.colg_cd,
        dto.course_cd,
        dto.branch_cd,
        dto.batch_cd,
        dto.semester_cd,
        dto.sec_cd,
        dto.child_batch_cd,
        dto.child_semester_cd,
        dto.child_sec_cd,
        id,
      ],
    );
    if (rows.length === 0) throw new NotFoundException('Merge mapping not found');
    return rows[0];
  }

  async deleteSubjectMergeMapping(id: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    await this.tenantSchemaService.queryInTenant(
      slug,
      `DELETE FROM subject_merge_mappings WHERE id = $1`,
      [id],
    );
    return { success: true, message: 'Subject merge mapping removed successfully' };
  }

  // ─── MERGE PROMPT CHECK (Audit Unmapped Subjects in Phase) ─────────────────
  async checkUnresolvedPhaseSubjects(phaseId: string, tenantSlug?: string) {
    const slug = await this.resolveTenantSlug(tenantSlug);

    // Find all subjects that have recorded attendance sessions in this phase
    // but are NOT a major subject in mappings, NOT a child in mappings, and NOT marked 'SEPARATE'
    const unresolved = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT DISTINCT sub.id AS subject_id, sub.code AS subject_code, sub.name AS subject_name,
              COUNT(DISTINCT s.id) AS session_count
       FROM attendance_sessions s
       JOIN subjects sub ON sub.id = s.subject_id
       WHERE s.phase_id = $1
         AND sub.attendance_status != 'SEPARATE'
         AND sub.id NOT IN (
           SELECT major_subject_id FROM subject_merge_mappings WHERE phase_id = $1 AND is_active = true
           UNION
           SELECT child_subject_id FROM subject_merge_mappings WHERE phase_id = $1 AND is_active = true
         )
       GROUP BY sub.id, sub.code, sub.name`,
      [phaseId],
    ).catch(() => []);

    return {
      phaseId,
      hasUnresolved: unresolved.length > 0,
      unresolvedCount: unresolved.length,
      unresolvedSubjects: unresolved,
      message: unresolved.length > 0
        ? `There are ${unresolved.length} unmapped subjects with attendance sessions in this phase. Admin must configure them as Combined or Separate before final eligibility can be calculated.`
        : 'All phase subjects are properly mapped.',
    };
  }
}
