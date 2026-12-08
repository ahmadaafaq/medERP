import { Injectable, NotFoundException, BadRequestException, ConflictException, Logger } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { TenantSchemaService } from '../database/tenant-schema.service';
import {
  CreateStudentDto, UpdateStudentDto, BulkLinkProfessionalDto, BulkLinkGroupDto, BulkCreateStudentsDto,
} from './dto/student-master.dto';
import {
  StudentImportCohortDefaults,
  coerceForColumn,
  generateStyledStudentImportExcel,
  getStudentTableColumnTypes,
  loadTenantMasterLookup,
  normalizeAcademicMode,
  normalizeResidencyValue,
  parseStudentImportSpreadsheet,
  runInSavepoint,
  upsertStudentChildRecord,
} from './student-excel.helper';

@Injectable()
export class StudentMasterService {
  private readonly logger = new Logger(StudentMasterService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly tenantSchemaService: TenantSchemaService,
  ) { }

  private async resolveTenantSlug(tenantSlugOrCollege?: string): Promise<string> {
    if (!tenantSlugOrCollege) {
      return '';
    }
    if (tenantSlugOrCollege === 'srms') {
      return 'srms-cet-bareilly';
    }
    if (tenantSlugOrCollege === 'all') {
      return 'all';
    }
    const input = tenantSlugOrCollege.toLowerCase().trim();
    try {
      const tenants = await this.dataSource.query(
        `SELECT slug, code, id FROM public.tenants WHERE is_active = true`
      );
      const match = tenants.find(
        (t: any) =>
          t.slug.toLowerCase() === input ||
          t.id.toLowerCase() === input ||
          (t.code && t.code.toLowerCase() === input)
      );
      if (match) return match.slug;
    } catch (e) { }
    return input;
  }

  async listStudents(
    tenantSlug: string,
    query: {
      search?: string;
      collegeId?: string;
      courseId?: string;
      batchId?: string;
      branchId?: string;
      sessionId?: string;
      residencyType?: string;
      professionalPhase?: string;
      groupId?: string;
      linkedOnly?: string;
      status?: string;
    },
    user?: any,
  ) {
    const colleges = await this.dataSource.query(
      `SELECT id, code, name, slug FROM public.tenants WHERE is_active = true`
    ).catch(() => []);

    let targetSlugs: string[] = [];
    if (tenantSlug === 'all' || (query.collegeId && query.collegeId === 'all')) {
      targetSlugs = colleges.map((c: any) => c.slug).filter(Boolean);
    } else if (query.collegeId && query.collegeId !== 'all') {
      const resolvedSlug = await this.resolveTenantSlug(query.collegeId);
      targetSlugs = [colleges.find((c: any) => c.slug === resolvedSlug || c.id === resolvedSlug || c.code === resolvedSlug)?.slug || resolvedSlug];
    } else if (tenantSlug && tenantSlug !== 'all') {
      const resolvedSlug = await this.resolveTenantSlug(tenantSlug);
      targetSlugs = [colleges.find((c: any) => c.slug === resolvedSlug || c.id === resolvedSlug || c.code === resolvedSlug)?.slug || resolvedSlug];
    } else if (user && user.role && user.role !== 'SUPER_ADMIN' && user.tenantSlug) {
      targetSlugs = [user.tenantSlug];
    } else {
      targetSlugs = colleges.map((c: any) => c.slug).filter(Boolean);
    }

    const statusFilter = String(query.status || 'active').trim().toLowerCase();
    const buildStatusClause = () => {
      if (statusFilter === 'inactive') return ` AND COALESCE(s.is_active, true) = false`;
      if (statusFilter === 'all') return '';
      return ` AND COALESCE(s.is_active, true) = true`;
    };

    const allResults: any[] = [];

    for (const slug of targetSlugs) {
      if (!slug) continue;
      try {
        const params: any[] = [];
        let sql = `
          SELECT DISTINCT ON (s.id) s.id, s.name, s.rollno, s.registration_no, s.is_active, s.created_at, s.photo_url,
                 s.bio, s.github_url, s.github_followers, s.linkedin_url, s.linkedin_connections,
                 sa.college_name,
                 COALESCE(sa.course_code, s.course_cd) AS course_code,
                 s.course_cd,
                 sa.academic_session,
                 COALESCE(sa.batch_code, s.batch_cd) AS batch_code,
                 COALESCE(sa.batch_id::text, s.batch_id::text, s.batch_cd) AS batch_id,
                 s.batch_cd,
                 sa.residency_type, sa.admission_type, sa.status AS admission_status,
                 sa.professional_id, sa.professional_phase,
                 COALESCE(sa.group_id::text, s.group_id::text) AS group_id, sa.group_code, sa.group_name,
                 COALESCE(sa.branch_id::text, s.branch_id::text) AS branch_id,
                 COALESCE(sa.branch_code, s.branch_id::text) AS branch_code,
                 COALESCE(sa.branch_name, sa.branch_code) AS branch_name
          FROM students s
          LEFT JOIN student_admissions sa ON sa.student_id::text = s.id::text
          WHERE 1=1
          ${buildStatusClause()}
        `;

        if (query.search) {
          params.push(`%${query.search}%`);
          sql += ` AND (s.name ILIKE $${params.length} OR s.rollno ILIKE $${params.length} OR s.registration_no ILIKE $${params.length})`;
        }
        if (query.courseId && query.courseId !== 'all') {
          const crsParam = String(query.courseId).trim();
          params.push(crsParam);
          const p1 = params.length;
          if (/^\d+$/.test(crsParam)) {
            sql += ` AND (sa.course_id::text = $${p1}::text OR sa.course_code::text = $${p1}::text OR s.course_cd::text = $${p1}::text)`;
          } else {
            params.push(`%${crsParam}%`);
            const p2 = params.length;
            sql += ` AND (sa.course_id::text = $${p1}::text OR sa.course_code::text = $${p1}::text OR sa.course_code ILIKE $${p2} OR s.course_cd::text = $${p1}::text)`;
          }
        }
        if (query.batchId && query.batchId !== 'all') {
          const bParam = String(query.batchId).trim();
          const crsFilter = (query.courseId && query.courseId !== 'all') ? String(query.courseId).trim() : '';
          params.push(bParam);
          const p1 = params.length;
          const batchMatch = await this.tenantSchemaService.queryInTenant(
            slug,
            `SELECT batch_cd, year, name FROM batches
             WHERE (batch_cd::text = $1 OR code::text = $1 OR year::text = $1)
               AND ($2::text = '' OR course_cd::text = $2 OR course_cd IS NULL)
             ORDER BY CASE WHEN course_cd::text = $2 THEN 0 ELSE 1 END
             LIMIT 1`,
            [bParam, crsFilter],
          ).catch(() => []);
          const bAlt = String((batchMatch[0]?.year === bParam ? batchMatch[0]?.batch_cd : batchMatch[0]?.year) || '').trim();
          const allowP1Like = !/^\d{1,2}$/.test(bParam);
          let batchClause = `sa.batch_id::text = $${p1}::text OR sa.batch_code::text = $${p1}::text OR s.batch_cd::text = $${p1}::text OR s.admission_year::text = $${p1}::text`;
          if (allowP1Like) {
            params.push(`%${bParam}%`);
            batchClause += ` OR sa.batch_code ILIKE $${params.length}`;
          }
          if (bAlt && bAlt !== bParam) {
            params.push(bAlt);
            const p3 = params.length;
            batchClause += ` OR sa.batch_id::text = $${p3}::text OR sa.batch_code::text = $${p3}::text OR s.batch_cd::text = $${p3}::text OR s.admission_year::text = $${p3}::text`;
            if (!/^\d{1,2}$/.test(bAlt)) {
              params.push(`%${bAlt}%`);
              batchClause += ` OR sa.batch_code ILIKE $${params.length}`;
            }
          }
          sql += ` AND (${batchClause})`;
        }
        if (query.branchId && query.branchId !== 'all') {
          const brParam = String(query.branchId).trim();
          params.push(brParam);
          const p1 = params.length;
          if (/^\d+$/.test(brParam)) {
            sql += ` AND (sa.branch_id::text = $${p1} OR sa.branch_code = $${p1} OR s.branch_id::text = $${p1} OR s.department_id::text = $${p1})`;
          } else {
            params.push(`%${brParam}%`);
            const p2 = params.length;
            sql += ` AND (sa.branch_id::text = $${p1} OR sa.branch_code = $${p1} OR sa.branch_code ILIKE $${p2} OR sa.branch_name ILIKE $${p2} OR s.branch_id::text = $${p1} OR s.department_id::text = $${p1})`;
          }
        }
        if (query.sessionId && query.sessionId !== 'all') {
          params.push(query.sessionId);
          const p1 = params.length;
          params.push(`%${query.sessionId}%`);
          const p2 = params.length;
          sql += ` AND (sa.session_id::text = $${p1} OR sa.academic_session ILIKE $${p2})`;
        }
        if (query.residencyType && query.residencyType !== 'all') {
          params.push(query.residencyType);
          sql += ` AND sa.residency_type = $${params.length}`;
        }
        if (query.groupId && query.groupId !== 'all') {
          params.push(query.groupId);
          sql += ` AND (sa.group_id::text = $${params.length} OR s.group_id::text = $${params.length} OR sa.group_code = $${params.length})`;
        }
        if (query.professionalPhase && query.professionalPhase !== 'all') {
          params.push(`%${query.professionalPhase}%`);
          sql += ` AND (sa.professional_phase ILIKE $${params.length} OR sa.professional_id::text ILIKE $${params.length})`;
          sql += ` AND sa.professional_id IS NOT NULL`;
        } else if (query.linkedOnly === 'true') {
          sql += ` AND sa.professional_id IS NOT NULL AND sa.professional_phase IS NOT NULL`;
        }

        sql += ` ORDER BY s.id, s.created_at DESC`;

        const rows = await this.tenantSchemaService.queryInTenant(slug, sql, params);
        const col = colleges.find((c: any) => c.slug === slug);
        rows.forEach((r: any) => {
          allResults.push({
            ...r,
            college_name: r.college_name || col?.name,
            college_slug: slug,
          });
        });
      } catch (e) {
        this.logger.warn(`Failed querying students in tenant ${slug}: ${e.message}`);
      }
    }

    // Graceful fallback: If the requested single tenant returned 0 students, search other populated tenants
    if (allResults.length === 0 && tenantSlug !== 'all' && (!query.collegeId || query.collegeId !== 'all')) {
      for (const col of colleges) {
        if (!col.slug || targetSlugs.includes(col.slug)) continue;
        try {
          const fallbackParams: any[] = [];
          let fallbackSql = `
            SELECT DISTINCT ON (s.id) s.id, s.name, s.rollno, s.registration_no, s.is_active, s.created_at, s.photo_url,
                   s.bio, s.github_url, s.github_followers, s.linkedin_url, s.linkedin_connections,
                   sa.college_name,
                   COALESCE(sa.course_code, s.course_cd) AS course_code,
                   sa.academic_session,
                   COALESCE(sa.batch_code, s.batch_cd) AS batch_code,
                   COALESCE(sa.batch_id::text, s.batch_id::text) AS batch_id,
                   sa.residency_type, sa.admission_type, sa.status AS admission_status, sa.professional_id, sa.professional_phase,
                   COALESCE(sa.group_id::text, s.group_id::text) AS group_id, sa.group_code, sa.group_name,
                   sa.branch_id::text AS branch_id, sa.branch_code
            FROM students s
            LEFT JOIN student_admissions sa ON sa.student_id::text = s.id::text
            WHERE 1=1
            ${buildStatusClause()}
          `;
          if (query.search) {
            fallbackParams.push(`%${query.search}%`);
            fallbackSql += ` AND (s.name ILIKE $${fallbackParams.length} OR s.rollno ILIKE $${fallbackParams.length} OR s.registration_no ILIKE $${fallbackParams.length})`;
          }
          fallbackSql += ` ORDER BY s.id, s.created_at DESC`;
          const fallbackRows = await this.tenantSchemaService.queryInTenant(col.slug, fallbackSql, fallbackParams);
          if (fallbackRows && fallbackRows.length > 0) {
            fallbackRows.forEach((r: any) => {
              allResults.push({
                ...r,
                college_name: r.college_name || col?.name,
                college_slug: col.slug,
              });
            });
            break;
          }
        } catch { }
      }
    }

    allResults.sort((a, b) => (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' }));
    return allResults;
  }

  async getStudent(tenantSlug: string, id: string) {
    const rawSlug = await this.resolveTenantSlug(tenantSlug);
    const colleges = await this.dataSource.query(
      `SELECT id, code, name, slug FROM public.tenants WHERE is_active = true`
    ).catch(() => []);

    let slug = rawSlug;
    if (rawSlug === 'all' || !rawSlug) {
      for (const col of colleges) {
        if (!col.slug) continue;
        try {
          const check = await this.tenantSchemaService.queryInTenant(
            col.slug,
            `SELECT id FROM students WHERE id = $1`,
            [id],
          );
          if (check.length > 0) {
            slug = col.slug;
            break;
          }
        } catch (e) { }
      }
    }

    if (!slug) throw new NotFoundException('Student not found (tenant not resolved)');
    const studentRows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT s.*, u.email AS user_email
       FROM students s
       LEFT JOIN users u ON u.id::text = s.user_id::text
       WHERE s.id = $1`,
      [id],
    );
    if (!studentRows.length) throw new NotFoundException('Student not found');
    const student = studentRows[0];

    const [admissions, academics, neet, parents, addresses, documents, fees, hostel, transport, library, medical, bank, emergency] = await Promise.all([
      this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM student_admissions WHERE student_id = $1`, [id]),
      this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM student_academic_details WHERE student_id = $1`, [id]),
      this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM student_neet_details WHERE student_id = $1`, [id]),
      this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM student_parents WHERE student_id = $1`, [id]),
      this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM student_addresses WHERE student_id = $1`, [id]),
      this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM student_documents WHERE student_id = $1`, [id]),
      this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM student_fees WHERE student_id = $1`, [id]),
      this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM student_hostel WHERE student_id = $1`, [id]),
      this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM student_transport WHERE student_id = $1`, [id]),
      this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM student_library WHERE student_id = $1`, [id]),
      this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM student_medical WHERE student_id = $1`, [id]),
      this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM student_bank_accounts WHERE student_id = $1`, [id]),
      this.tenantSchemaService.queryInTenant(slug, `SELECT * FROM student_emergency_contacts WHERE student_id = $1`, [id]),
    ]);

    // Unpack fields to match CreateStudentDto style for the React wizard edit mode
    const adm = admissions[0] || {};
    const aca = academics[0] || {};
    const nt = neet[0] || {};
    const par = parents[0] || {};
    const addr = addresses[0] || {};
    const doc = documents[0] || {};
    const hst = hostel[0] || {};
    const bnk = bank[0] || {};
    const lib = library[0] || {};
    const med = medical[0] || {};

    const nameParts = String(student.name || '').trim().split(/\s+/).filter(Boolean);
    const firstName = nameParts[0] || '';
    const lastName = nameParts.length > 1 ? nameParts[nameParts.length - 1] : '';
    const middleName = nameParts.length > 2 ? nameParts.slice(1, -1).join(' ') : '';

    return {
      id: student.id,
      name: student.name,
      tenantSlug: slug,
      // Step 1: Academic & College Enrollment
      collegeId: adm.college_id || slug,
      collegeName: adm.college_name,
      courseId: student.course_cd || adm.course_id || adm.course_code || '',
      courseCode: adm.course_code || student.course_cd || '',
      professionalId: adm.professional_id,
      professionalPhase: adm.professional_phase,
      sessionId: adm.session_id || '',
      academicSession: adm.academic_session || '',
      batchId: adm.batch_id || student.batch_cd || adm.batch_code || '',
      batchCode: adm.batch_code || student.batch_cd || '',
      branchId: student.branch_id || adm.branch_id || adm.branch_code || '',
      branchCode: adm.branch_code || '',
      branchName: adm.branch_name || '',
      residencyType: adm.residency_type || 'Day Scholar',
      admissionType: adm.admission_type || 'Government Quota',
      registrationNo: student.registration_no,
      rollNo: student.rollno || '',
      admissionDate: adm.admission_date,
      photoUrl: student.photo_url || doc.passport_photo_url || '',
      // Step 2: Personal Information
      firstName,
      middleName,
      lastName,
      gender: student.gender || 'Male',
      dob: student.dob ? String(student.dob).slice(0, 10) : '2002-05-15',
      bloodGroup: student.blood_group || 'B+',
      nationality: 'Indian',
      religion: 'Hinduism',
      category: 'General',
      caste: '',
      aadhaarNo: '',
      panNo: '',
      passportNo: '',
      maritalStatus: 'Single',
      mobileNumber: student.mobile_number || student.phone || '',
      emailAddress: student.user_email || '',
      // Step 3: Parents & Addresses
      fatherName: par.father_name,
      fatherOccupation: par.father_occupation,
      fatherMobile: par.father_mobile,
      motherName: par.mother_name,
      motherOccupation: par.mother_occupation,
      motherMobile: par.mother_mobile,
      annualIncome: par.annual_income,
      permanentAddress1: addr.permanent_address_1,
      permanentAddress2: addr.permanent_address_2,
      permanentCity: addr.permanent_city,
      permanentDistrict: addr.permanent_district,
      permanentState: addr.permanent_state,
      permanentPincode: addr.permanent_pincode,
      sameAsPermanent: addr.same_as_permanent,
      // Step 4: Academic History & NEET
      class10Board: aca.class_10_board,
      class10Pct: aca.class_10_percentage,
      class12Board: aca.class_12_board,
      class12Physics: aca.class_12_physics,
      class12Chemistry: aca.class_12_chemistry,
      class12Biology: aca.class_12_biology,
      class12English: aca.class_12_english,
      class12Pct: aca.class_12_percentage,
      neetRollNo: nt.neet_roll_no,
      neetScore: nt.neet_score,
      neetPercentile: nt.neet_percentile,
      neetAirRank: nt.neet_air_rank,
      // Step 5: Hostel, Transport & Banking
      hostelRequired: hst.hostel_required,
      hostelName: hst.hostel_name,
      roomNumber: hst.room_number,
      busRequired: false,
      libraryCardNo: lib.library_card_no,
      bankName: bnk.bank_name,
      accountNumber: bnk.account_number,
      ifscCode: bnk.ifsc_code,
      // Step 6: Medical & Status
      vaccinationStatus: med.vaccination_status,
      admissionStatus: adm.status,
      bio: student.bio || '',
      githubUrl: student.github_url || '',
      githubFollowers: student.github_followers || 0,
      linkedinUrl: student.linkedin_url || '',
      linkedinConnections: student.linkedin_connections || '',
      github_url: student.github_url || '',
      github_followers: student.github_followers || 0,
      linkedin_url: student.linkedin_url || '',
      linkedin_connections: student.linkedin_connections || '',
    };
  }

  async generateNextRegistrationNo(tenantSlug: string, sessionYear: string): Promise<string> {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const yearStr = sessionYear || new Date().getFullYear().toString();
    const pattern = `${yearStr}%`;
    const rows = await this.tenantSchemaService.queryInTenant(
      slug,
      `SELECT registration_no FROM students 
       WHERE registration_no LIKE $1 OR registration_no ~ '^[0-9]+$'
       ORDER BY registration_no DESC LIMIT 20`,
      [pattern],
    );

    let maxSuffix = 0;
    for (const r of rows) {
      if (r.registration_no && typeof r.registration_no === 'string') {
        const cleaned = r.registration_no.replace(/^[^\d]+/, '');
        if (cleaned.startsWith(yearStr)) {
          const num = parseInt(cleaned.slice(yearStr.length), 10);
          if (!isNaN(num) && num > maxSuffix) {
            maxSuffix = num;
          }
        } else {
          // If 8-digit numeric registration_no (e.g. 20260003)
          const match = r.registration_no.match(/^\d{4}(\d{4})$/);
          if (match) {
            const num = parseInt(match[1], 10);
            if (!isNaN(num) && num > maxSuffix) {
              maxSuffix = num;
            }
          }
        }
      }
    }

    const nextNum = maxSuffix + 1;
    const nextSuffix = nextNum.toString().padStart(4, '0');
    return `${yearStr}${nextSuffix}`;
  }

  async createStudent(tenantSlug: string, dto: CreateStudentDto) {
    const rawSlug = dto.collegeId || tenantSlug;
    let slug = await this.resolveTenantSlug(rawSlug);
    if (!slug || slug === 'all') throw new BadRequestException('Valid tenant identifier required for student creation');

    await this.tenantSchemaService.ensureLatestSchema(slug);
    const runner = await this.tenantSchemaService.getTenantRunner(slug);
    await runner.startTransaction();

    try {
      // 1. Generate Registration Number if not provided
      let regNo = dto.registrationNo;
      if (!regNo) {
        let yearStr = new Date().getFullYear().toString();
        if (dto.academicSession) {
          const match = dto.academicSession.match(/\d{4}/);
          if (match) yearStr = match[0];
        }
        regNo = await this.generateNextRegistrationNo(slug, yearStr);
      }

      // 1. Strict duplicate validation before creation
      if (regNo) {
        const existingReg = await runner.query(`SELECT id FROM students WHERE registration_no = $1 LIMIT 1`, [regNo]);
        if (existingReg.length) {
          throw new ConflictException(`Student with Registration Number "${regNo}" already exists in this college.`);
        }
      }
      if (dto.rollNo) {
        const existingRoll = await runner.query(`SELECT id FROM students WHERE rollno = $1 LIMIT 1`, [dto.rollNo]);
        if (existingRoll.length) {
          throw new ConflictException(`Student with Roll Number "${dto.rollNo}" already exists in this college.`);
        }
      }
      if (dto.emailAddress) {
        const existingEmail = await runner.query(`SELECT id FROM users WHERE email = $1 LIMIT 1`, [dto.emailAddress.toLowerCase().trim()]);
        if (existingEmail.length) {
          throw new ConflictException(`User with Email "${dto.emailAddress}" already exists.`);
        }
      }

      // 2. Create or link matching user record in users table without relying on ON CONFLICT (email)
      const studentEmail = (dto.emailAddress?.trim() || `${regNo.toLowerCase()}@${slug}.mederp.app`).toLowerCase();
      const existingAutoUser = await runner.query(
        `SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
        [studentEmail],
      );
      let userId = existingAutoUser[0]?.id;
      if (userId) {
        await runner.query(`UPDATE users SET is_active = true WHERE id = $1`, [userId]);
      } else {
        const initialPassword = String(regNo || dto.rollNo || '').trim() || 'Student@123';
        const defaultHash = await bcrypt.hash(initialPassword, 12);
        const userRows = await runner.query(
          `INSERT INTO users (email, password_hash, role, onboarding_completed, must_change_password)
           VALUES ($1, $2, 'STUDENT', true, true)
           RETURNING id`,
          [studentEmail, defaultHash],
        );
        userId = userRows[0]?.id;
      }

      const colTypes = await getStudentTableColumnTypes(this.dataSource, slug);
      const lookup = await loadTenantMasterLookup(this.dataSource, slug, {
        collegeCode: dto.collegeId,
        courseCode: dto.courseCode || dto.courseId,
        branchCode: dto.branchId,
        batchCode: dto.batchCode || dto.batchId,
      });

      const courseObj = lookup.findCourse(dto.courseCode || dto.courseId);
      const branchObj = lookup.findBranch(dto.branchId, dto.courseCode || dto.courseId);
      const batchObj = lookup.findBatch(dto.batchCode || dto.batchId, dto.courseCode || dto.courseId);

      // 3. Clean batch code (e.g. normalize B2024-C4-1 or 2024 to "2024 Batch")
      let cleanBatchCode = batchObj?.name || dto.batchCode || null;
      if (cleanBatchCode) {
        const matchYear = cleanBatchCode.match(/20\d\d/);
        if (matchYear) cleanBatchCode = `${matchYear[0]} Batch`;
      }
      const rawBatchYear =
        String(batchObj?.year || '').match(/20\d\d/)?.[0] ||
        (dto.batchCode || dto.batchId || '').match(/20\d\d/)?.[0] ||
        dto.academicSession?.match(/\d{4}/)?.[0] ||
        '2025';
      const resolvedCourseCd = String(courseObj?.course_cd || courseObj?.code || dto.courseCode || dto.courseId || '1').trim();
      const resolvedBranchCd = String(branchObj?.branch_cd || branchObj?.code || dto.branchId || '').trim() || null;

      // 4. Insert into students table with linked user_id, course_cd, batch_cd, branch_id, gender, and contact
      const name = [dto.firstName, dto.middleName, dto.lastName].filter((p) => Boolean(String(p || '').trim())).join(' ').trim() || regNo;
      const studentRows = await runner.query(
        `INSERT INTO students (
           user_id, name, rollno, registration_no, is_active, phone, blood_group, photo_url,
           course_cd, batch_cd, branch_id, gender, mobile_number, admission_year
         ) VALUES ($1, $2, $3, $4, true, $5, $6, $7, $8, $9, $10, $11, $12, $13) RETURNING id`,
        [
          userId || null,
          name,
          dto.rollNo || null,
          regNo,
          dto.mobileNumber || null,
          dto.bloodGroup || null,
          dto.photoUrl || null,
          resolvedCourseCd,
          String(batchObj?.batch_cd || batchObj?.code || rawBatchYear),
          coerceForColumn(dto.branchId || resolvedBranchCd, colTypes.students?.branch_id, branchObj?.id),
          dto.gender || 'Male',
          dto.mobileNumber || null,
          coerceForColumn(rawBatchYear, colTypes.students?.admission_year),
        ],
      );
      const studentId = studentRows[0].id;

      // 5. Insert into student_admissions
      const hasBrCols = Boolean(colTypes.student_admissions?.branch_code);
      if (hasBrCols) {
        await runner.query(
          `INSERT INTO student_admissions (
             student_id, college_id, college_name, course_id, course_code, professional_id, professional_phase,
             session_id, academic_session, batch_id, batch_code, branch_id, branch_code, branch_name, residency_type, admission_type, admission_date
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)`,
          [
            studentId,
            coerceForColumn(dto.collegeId, colTypes.student_admissions?.college_id, lookup.matchCollege?.id || lookup.tenant?.id),
            dto.collegeName || lookup.resolvedCollegeName,
            coerceForColumn(dto.courseId, colTypes.student_admissions?.course_id, courseObj?.id),
            resolvedCourseCd,
            dto.professionalId || null,
            dto.professionalPhase || null,
            coerceForColumn(dto.sessionId, colTypes.student_admissions?.session_id),
            dto.academicSession || null,
            coerceForColumn(dto.batchId, colTypes.student_admissions?.batch_id, batchObj?.id),
            cleanBatchCode,
            coerceForColumn(dto.branchId, colTypes.student_admissions?.branch_id, branchObj?.id),
            resolvedBranchCd,
            branchObj?.name || null,
            dto.residencyType || null,
            dto.admissionType || null,
            dto.admissionDate ? new Date(dto.admissionDate) : null,
          ],
        );
      } else {
        await runner.query(
          `INSERT INTO student_admissions (
             student_id, college_id, college_name, course_id, course_code, professional_id, professional_phase,
             session_id, academic_session, batch_id, batch_code, branch_id, residency_type, admission_type, admission_date
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
          [
            studentId,
            coerceForColumn(dto.collegeId, colTypes.student_admissions?.college_id, lookup.matchCollege?.id || lookup.tenant?.id),
            dto.collegeName || lookup.resolvedCollegeName,
            coerceForColumn(dto.courseId, colTypes.student_admissions?.course_id, courseObj?.id),
            resolvedCourseCd,
            dto.professionalId || null,
            dto.professionalPhase || null,
            coerceForColumn(dto.sessionId, colTypes.student_admissions?.session_id),
            dto.academicSession || null,
            coerceForColumn(dto.batchId, colTypes.student_admissions?.batch_id, batchObj?.id),
            cleanBatchCode,
            coerceForColumn(dto.branchId, colTypes.student_admissions?.branch_id, branchObj?.id),
            dto.residencyType || null,
            dto.admissionType || null,
            dto.admissionDate ? new Date(dto.admissionDate) : null,
          ],
        );
      }

      // 4. Insert into student_academic_details
      await runner.query(
        `INSERT INTO student_academic_details (
           student_id, class_10_board, class_10_percentage, class_12_board,
           class_12_physics, class_12_chemistry, class_12_biology, class_12_english, class_12_percentage
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          studentId,
          dto.class10Board || null,
          dto.class10Pct || null,
          dto.class12Board || null,
          dto.class12Physics || null,
          dto.class12Chemistry || null,
          dto.class12Biology || null,
          dto.class12English || null,
          dto.class12Pct || null,
        ],
      );

      // 5. Insert into student_neet_details
      await runner.query(
        `INSERT INTO student_neet_details (
           student_id, neet_roll_no, neet_score, neet_percentile, neet_air_rank, neet_category_rank
         ) VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          studentId,
          dto.neetRollNo || null,
          dto.neetScore || null,
          dto.neetPercentile || null,
          dto.neetAirRank || null,
          null, // category rank
        ],
      );

      // 6. Insert into student_parents
      await runner.query(
        `INSERT INTO student_parents (
           student_id, father_name, father_occupation, father_mobile, mother_name, mother_occupation, mother_mobile, annual_income
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          studentId,
          dto.fatherName || null,
          dto.fatherOccupation || null,
          dto.fatherMobile || null,
          dto.motherName || null,
          dto.motherOccupation || null,
          dto.motherMobile || null,
          dto.annualIncome || null,
        ],
      );

      // 7. Insert into student_addresses
      await runner.query(
        `INSERT INTO student_addresses (
           student_id, permanent_address_1, permanent_address_2, permanent_city, permanent_district, permanent_state, permanent_pincode, same_as_permanent
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          studentId,
          dto.permanentAddress1 || null,
          dto.permanentAddress2 || null,
          dto.permanentCity || null,
          dto.permanentDistrict || null,
          dto.permanentState || null,
          dto.permanentPincode || null,
          dto.sameAsPermanent ?? false,
        ],
      );

      // 8. Insert into student_documents
      await runner.query(
        `INSERT INTO student_documents (
           student_id, passport_photo_url, student_signature_url, parent_signature_url,
           aadhaar_card_url, class_10_marksheet_url, class_12_marksheet_url, neet_score_card_url
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          studentId,
          dto.photoUrl || null,
          null,
          null,
          dto.aadhaarCardUrl || null,
          dto.class10MarksheetUrl || null,
          dto.class12MarksheetUrl || null,
          dto.neetScoreCardUrl || null,
        ],
      );

      // 9. Insert into student_fees
      await runner.query(
        `INSERT INTO student_fees (
           student_id, paid_fees, pending_fees, total_fees
         ) VALUES ($1, $2, $3, $4)`,
        [
          studentId,
          dto.paidFees || 0,
          (dto.totalFees || 0) - (dto.paidFees || 0),
          dto.totalFees || 0,
        ],
      );

      // 10. Insert into student_hostel
      await runner.query(
        `INSERT INTO student_hostel (
           student_id, hostel_required, hostel_name, room_number
         ) VALUES ($1, $2, $3, $4)`,
        [
          studentId,
          dto.hostelRequired ?? false,
          dto.hostelName || null,
          dto.roomNumber || null,
        ],
      );

      // 11. Insert into student_transport
      await runner.query(
        `INSERT INTO student_transport (
           student_id, bus_required, transport_route
         ) VALUES ($1, $2, $3)`,
        [
          studentId,
          dto.busRequired ?? false,
          dto.busRoute || null,
        ],
      );

      // 12. Insert into student_library
      await runner.query(
        `INSERT INTO student_library (
           student_id, library_card_no, rfid_tag
         ) VALUES ($1, $2, $3)`,
        [
          studentId,
          dto.libraryCardNo || null,
          null,
        ],
      );

      // 13. Insert into student_medical
      await runner.query(
        `INSERT INTO student_medical (
           student_id, medical_history, vaccination_status
         ) VALUES ($1, $2, $3)`,
        [
          studentId,
          dto.medicalConditions || null,
          dto.vaccinationStatus || null,
        ],
      );

      // 14. Insert into student_bank_accounts
      await runner.query(
        `INSERT INTO student_bank_accounts (
           student_id, bank_name, account_number, ifsc_code
         ) VALUES ($1, $2, $3, $4)`,
        [
          studentId,
          dto.bankName || null,
          dto.accountNumber || null,
          dto.ifscCode || null,
        ],
      );

      // 15. Insert into student_emergency_contacts
      await runner.query(
        `INSERT INTO student_emergency_contacts (
           student_id, contact_name, relationship, phone
         ) VALUES ($1, $2, $3, $4)`,
        [
          studentId,
          dto.emergencyContactName || dto.fatherName || null,
          dto.emergencyRelationship || 'Parent',
          dto.emergencyContactMobile || dto.fatherMobile || null,
        ],
      );

      await runner.commitTransaction();
      this.logger.log(`[StudentMaster] Successfully created student: ${name} (${regNo}) in tenant ${slug}`);
      return {
        id: studentId,
        registrationNo: regNo,
        name,
        rollNo: dto.rollNo,
        collegeName: dto.collegeName,
        courseCode: dto.courseCode,
      };
    } catch (err: any) {
      await runner.rollbackTransaction();
      this.logger.error(`[StudentMaster] Create student failed:`, err);
      if (err.code === '23505') {
        throw new ConflictException(err.detail || 'A student with this roll number, registration number, or email already exists.');
      }
      throw err;
    } finally {
      await runner.release();
    }
  }

  async updateStudent(tenantSlug: string, id: string, dto: UpdateStudentDto) {
    const rawSlug = tenantSlug && tenantSlug !== 'all' ? tenantSlug : (dto.collegeId || tenantSlug);
    let slug = await this.resolveTenantSlug(rawSlug);
    const colleges = await this.dataSource.query(`SELECT slug FROM public.tenants WHERE is_active = true`).catch(() => []);

    if (slug === 'all' || !slug) {
      for (const col of colleges) {
        if (!col.slug) continue;
        try {
          const check = await this.tenantSchemaService.queryInTenant(col.slug, `SELECT id FROM students WHERE id = $1`, [id]);
          if (check.length > 0) {
            slug = col.slug;
            break;
          }
        } catch (e) { }
      }
    }

    if (!slug) throw new NotFoundException('Tenant not resolved for student update');
    await this.tenantSchemaService.ensureLatestSchema(slug);
    const colTypes = await getStudentTableColumnTypes(this.dataSource, slug);
    const lookup = await loadTenantMasterLookup(this.dataSource, slug, {
      collegeCode: dto.collegeId,
      courseCode: dto.courseCode || dto.courseId,
      branchCode: dto.branchId,
      batchCode: dto.batchCode || dto.batchId,
    });

    const runner = await this.tenantSchemaService.getTenantRunner(slug);
    await runner.startTransaction();

    try {
      const existing = await runner.query(`SELECT id, user_id FROM students WHERE id = $1`, [id]);
      if (!existing.length) {
        throw new NotFoundException('Student not found');
      }

      const courseObj = lookup.findCourse(dto.courseCode || dto.courseId);
      const branchObj = lookup.findBranch(dto.branchId, dto.courseCode || dto.courseId);
      const batchObj = lookup.findBatch(dto.batchCode || dto.batchId, dto.courseCode || dto.courseId);

      // 1. Update core students table (never write non-existent `email` column on students)
      const name = [dto.firstName, dto.middleName, dto.lastName].filter((p) => Boolean(String(p || '').trim())).join(' ').trim() || dto.registrationNo || 'Student';
      let cleanBatchCode = batchObj?.name || dto.batchCode || null;
      if (cleanBatchCode) {
        const matchYear = cleanBatchCode.match(/20\d\d/);
        if (matchYear) cleanBatchCode = `${matchYear[0]} Batch`;
      }
      const cleanBatchCd =
        String(batchObj?.batch_cd || batchObj?.code || '').trim() ||
        (dto.batchCode || dto.batchId || '').match(/20\d\d/)?.[0] ||
        dto.batchCode ||
        dto.batchId ||
        null;
      const resolvedCourseCd = String(courseObj?.course_cd || courseObj?.code || dto.courseCode || dto.courseId || '').trim() || null;
      const resolvedCourseLabel = String(courseObj?.name || dto.courseCode || resolvedCourseCd || '').trim() || null;
      const resolvedBranchCd = String(branchObj?.branch_cd || branchObj?.code || dto.branchId || '').trim() || null;
      const resolvedBranchLabel = String(branchObj?.code || resolvedBranchCd || '').trim() || null;
      const resolvedSessionObj = lookup.findSession(dto.academicSession || dto.sessionId, cleanBatchCode || cleanBatchCd || undefined);
      const resolvedSessName =
        dto.academicSession ||
        (resolvedSessionObj?.name ? String(resolvedSessionObj.name).replace(/\s*Academic Session$/i, '').trim() : null);

      await runner.query(
        `UPDATE students
         SET name = $1, rollno = $2, phone = $3, blood_group = $4,
             photo_url = CASE WHEN $5::text IS NOT NULL THEN NULLIF($5::text, '') ELSE photo_url END,
             course_cd = COALESCE($6, course_cd),
             batch_cd = COALESCE($7, batch_cd),
             branch_id = COALESCE($8, branch_id),
             gender = COALESCE($9, gender),
             mobile_number = COALESCE($10, mobile_number),
             updated_at = NOW()
         WHERE id = $11`,
        [
          name,
          dto.rollNo || null,
          dto.mobileNumber || null,
          dto.bloodGroup || null,
          dto.photoUrl !== undefined ? String(dto.photoUrl) : null,
          resolvedCourseCd,
          cleanBatchCd,
          coerceForColumn(resolvedBranchCd || dto.branchId, colTypes.students?.branch_id, branchObj?.id),
          dto.gender || null,
          dto.mobileNumber || null,
          id,
        ],
      );

      // Also update linked user email if exists (savepoint-guarded inside TX)
      if (dto.emailAddress) {
        await runInSavepoint(runner, 'sp_update_user_email', () =>
          runner.query(
            `UPDATE users u
             SET email = $1, updated_at = NOW()
             FROM students s
             WHERE s.id = $2 AND s.user_id::text = u.id::text`,
            [dto.emailAddress!.toLowerCase().trim(), id],
          ),
        );
      }

      // 2. Upsert student_admissions (schema-safe without ON CONFLICT dependency)
      const parsedAdmDate = dto.admissionDate ? new Date(dto.admissionDate) : null;
      const safeAdmDate = parsedAdmDate && !isNaN(parsedAdmDate.getTime()) ? parsedAdmDate : null;
      await this.upsertStudentAdmissions(runner, colTypes.student_admissions || {}, {
        studentId: id,
        collegeId: coerceForColumn(
          dto.collegeId,
          colTypes.student_admissions?.college_id,
          lookup.matchCollege?.id || lookup.tenant?.id,
        ),
        collegeName: dto.collegeName || lookup.resolvedCollegeName || null,
        courseId: coerceForColumn(resolvedCourseCd || dto.courseId, colTypes.student_admissions?.course_id, courseObj?.id),
        courseCode: resolvedCourseLabel,
        professionalId: coerceForColumn(
          dto.professionalId || null,
          colTypes.student_admissions?.professional_id,
        ),
        professionalPhase: dto.professionalPhase || null,
        sessionId: coerceForColumn(dto.sessionId || resolvedSessionObj?.session_cd || resolvedSessionObj?.code, colTypes.student_admissions?.session_id, resolvedSessionObj?.id),
        academicSession: resolvedSessName || null,
        batchId: coerceForColumn(cleanBatchCd || dto.batchId, colTypes.student_admissions?.batch_id, batchObj?.id),
        batchCode: cleanBatchCode,
        branchId: coerceForColumn(resolvedBranchCd || dto.branchId, colTypes.student_admissions?.branch_id, branchObj?.id),
        branchCode: resolvedBranchLabel,
        branchName: branchObj?.name || null,
        residencyType: dto.residencyType || null,
        admissionType: dto.admissionType || null,
        admissionDate: safeAdmDate,
        preserveExistingOnUpdate: false,
      });

      // 3. Upsert student_academic_details
      await runInSavepoint(runner, 'sp_upd_academics', () =>
        upsertStudentChildRecord(
          runner,
          'student_academic_details',
          id,
          [
            'class_10_board',
            'class_10_percentage',
            'class_12_board',
            'class_12_physics',
            'class_12_chemistry',
            'class_12_biology',
            'class_12_english',
            'class_12_percentage',
          ],
          [
            dto.class10Board || null,
            dto.class10Pct || null,
            dto.class12Board || null,
            dto.class12Physics || null,
            dto.class12Chemistry || null,
            dto.class12Biology || null,
            dto.class12English || null,
            dto.class12Pct || null,
          ],
        ),
      );

      // 4. Upsert student_neet_details
      await runInSavepoint(runner, 'sp_upd_neet', () =>
        upsertStudentChildRecord(
          runner,
          'student_neet_details',
          id,
          ['neet_roll_no', 'neet_score', 'neet_percentile', 'neet_air_rank'],
          [
            dto.neetRollNo || null,
            dto.neetScore || null,
            dto.neetPercentile || null,
            dto.neetAirRank || null,
          ],
        ),
      );

      // 5. Upsert student_parents
      await runInSavepoint(runner, 'sp_upd_parents', () =>
        upsertStudentChildRecord(
          runner,
          'student_parents',
          id,
          [
            'father_name',
            'father_occupation',
            'father_mobile',
            'mother_name',
            'mother_occupation',
            'mother_mobile',
            'annual_income',
          ],
          [
            dto.fatherName || null,
            dto.fatherOccupation || null,
            dto.fatherMobile || null,
            dto.motherName || null,
            dto.motherOccupation || null,
            dto.motherMobile || null,
            dto.annualIncome || null,
          ],
        ),
      );

      // 6. Upsert student_addresses
      await runInSavepoint(runner, 'sp_upd_addresses', () =>
        upsertStudentChildRecord(
          runner,
          'student_addresses',
          id,
          [
            'permanent_address_1',
            'permanent_address_2',
            'permanent_city',
            'permanent_district',
            'permanent_state',
            'permanent_pincode',
            'same_as_permanent',
          ],
          [
            dto.permanentAddress1 || null,
            dto.permanentAddress2 || null,
            dto.permanentCity || null,
            dto.permanentDistrict || null,
            dto.permanentState || null,
            dto.permanentPincode || null,
            dto.sameAsPermanent ?? false,
          ],
        ),
      );

      // 7. Upsert student_fees (preserve existing balances unless fees were explicitly supplied)
      await runInSavepoint(runner, 'sp_upd_fees', async () => {
        if (dto.paidFees !== undefined || dto.totalFees !== undefined) {
          const paid = Number(dto.paidFees || 0);
          const total = Number(dto.totalFees || 0);
          await upsertStudentChildRecord(
            runner,
            'student_fees',
            id,
            ['paid_fees', 'pending_fees', 'total_fees'],
            [paid, total - paid, total],
          );
        } else {
          const feeRows = await runner.query(
            `SELECT student_id FROM student_fees WHERE student_id = $1 LIMIT 1`,
            [id],
          );
          if (!feeRows.length) {
            await runner.query(
              `INSERT INTO student_fees (student_id, paid_fees, pending_fees, total_fees) VALUES ($1, 0, 0, 0)`,
              [id],
            );
          }
        }
      });

      // 8. Upsert student_hostel
      await runInSavepoint(runner, 'sp_upd_hostel', () =>
        upsertStudentChildRecord(
          runner,
          'student_hostel',
          id,
          ['hostel_required', 'hostel_name', 'room_number'],
          [dto.hostelRequired ?? false, dto.hostelName || null, dto.roomNumber || null],
        ),
      );

      // 9. Upsert student_emergency_contacts
      await runInSavepoint(runner, 'sp_upd_emergency', () =>
        upsertStudentChildRecord(
          runner,
          'student_emergency_contacts',
          id,
          ['contact_name', 'relationship', 'phone'],
          [
            dto.emergencyContactName || dto.fatherName || null,
            dto.emergencyRelationship || 'Parent',
            dto.emergencyContactMobile || dto.fatherMobile || null,
          ],
        ),
      );

      // 10. Upsert student_bank_accounts
      await runInSavepoint(runner, 'sp_upd_bank', () =>
        upsertStudentChildRecord(
          runner,
          'student_bank_accounts',
          id,
          ['bank_name', 'account_number', 'ifsc_code'],
          [dto.bankName || null, dto.accountNumber || null, dto.ifscCode || null],
        ),
      );

      // 11. Upsert student_library
      await runInSavepoint(runner, 'sp_upd_library', () =>
        upsertStudentChildRecord(runner, 'student_library', id, ['library_card_no'], [dto.libraryCardNo || null]),
      );

      // 12. Upsert student_medical
      await runInSavepoint(runner, 'sp_upd_medical', () =>
        upsertStudentChildRecord(
          runner,
          'student_medical',
          id,
          ['vaccination_status'],
          [dto.vaccinationStatus || null],
        ),
      );

      // 13. Upsert student_documents
      await runInSavepoint(runner, 'sp_upd_documents', () =>
        upsertStudentChildRecord(
          runner,
          'student_documents',
          id,
          ['passport_photo_url'],
          [dto.photoUrl || null],
          { preserveExistingOnUpdate: dto.photoUrl === undefined },
        ),
      );

      // Auto sync updated avatar to chat tables inside savepoints
      if (dto.photoUrl) {
        await runInSavepoint(runner, 'sp_upd_chat_members', () =>
          runner.query(
            `UPDATE chat_group_members
             SET avatar_url = $1
             WHERE user_id::text = (SELECT user_id::text FROM students WHERE id = $2 LIMIT 1)
                OR user_id::text = (SELECT registration_no::text FROM students WHERE id = $2 LIMIT 1)
                OR user_id::text = (SELECT rollno::text FROM students WHERE id = $2 LIMIT 1)`,
            [dto.photoUrl, id],
          ),
        );

        await runInSavepoint(runner, 'sp_upd_chat_msgs', () =>
          runner.query(
            `UPDATE chat_messages
             SET sender_avatar = $1
             WHERE sender_id::text = (SELECT user_id::text FROM students WHERE id = $2 LIMIT 1)
                OR sender_id::text = (SELECT registration_no::text FROM students WHERE id = $2 LIMIT 1)
                OR sender_id::text = (SELECT rollno::text FROM students WHERE id = $2 LIMIT 1)`,
            [dto.photoUrl, id],
          ),
        );
      }

      await runner.commitTransaction();
      return { success: true };
    } catch (err) {
      await runner.rollbackTransaction();
      throw err;
    } finally {
      await runner.release();
    }
  }

  /**
   * Shared transactional cascade cleanup for one or many student IDs within a tenant schema.
   * Uses SQL SAVEPOINT guards per child table so missing optional tables never abort the transaction.
   */
  private async deleteStudentsCascade(
    runner: any,
    schema: string,
    studentIds: string[],
  ): Promise<{ deletedIds: string[]; deletedCount: number }> {
    const uniqueIds = Array.from(new Set(studentIds.map((id) => String(id || '').trim()).filter(Boolean)));
    if (uniqueIds.length === 0) return { deletedIds: [], deletedCount: 0 };

    const studentRows = await runner.query(
      `SELECT id::text AS id, user_id::text AS user_id FROM students WHERE id::text = ANY($1::text[])`,
      [uniqueIds],
    );
    if (!studentRows.length) return { deletedIds: [], deletedCount: 0 };

    const targetStudentIds: string[] = studentRows.map((r: any) => String(r.id));
    const targetUserIds: string[] = Array.from(
      new Set(studentRows.map((r: any) => (r.user_id ? String(r.user_id) : '')).filter(Boolean)),
    );

    const subChildQueries = [
      `DELETE FROM logbook_sign_offs WHERE entry_id IN (SELECT id FROM logbook_entries WHERE student_id::text = ANY($1::text[]))`,
      `DELETE FROM logbook_comments WHERE entry_id IN (SELECT id FROM logbook_entries WHERE student_id::text = ANY($1::text[]))`,
      `DELETE FROM logbook_evaluations WHERE entry_id IN (SELECT id FROM logbook_entries WHERE student_id::text = ANY($1::text[]))`,
      `DELETE FROM logbook_attachments WHERE entry_id IN (SELECT id FROM logbook_entries WHERE student_id::text = ANY($1::text[]))`,
      `DELETE FROM fee_payments WHERE student_id::text = ANY($1::text[]) OR fee_record_id IN (SELECT id FROM student_fee_records WHERE student_id::text = ANY($1::text[]))`,
      `DELETE FROM fee_receipts WHERE student_id::text = ANY($1::text[])`,
      `DELETE FROM student_competency_results WHERE student_id::text = ANY($1::text[])`,
    ];

    for (const q of subChildQueries) {
      try {
        await runner.query(`SAVEPOINT sp_sub`);
        await runner.query(q, [targetStudentIds]);
        await runner.query(`RELEASE SAVEPOINT sp_sub`);
      } catch {
        try {
          await runner.query(`ROLLBACK TO SAVEPOINT sp_sub`);
        } catch { }
      }
    }

    // Dynamically clean up ALL child tables referencing students(id) via FK OR having a student_id column in this schema
    const childTargets = await runner.query(
      `SELECT DISTINCT table_name, column_name
       FROM (
         SELECT tc.table_name, kcu.column_name
         FROM information_schema.table_constraints AS tc
         JOIN information_schema.key_column_usage AS kcu
           ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
         JOIN information_schema.constraint_column_usage AS ccu
           ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
         WHERE tc.constraint_type = 'FOREIGN KEY'
           AND ccu.table_name = 'students'
           AND tc.table_schema = $1
         UNION
         SELECT c.table_name, c.column_name
         FROM information_schema.columns AS c
         JOIN information_schema.tables AS t
           ON c.table_schema = t.table_schema AND c.table_name = t.table_name
         WHERE c.table_schema = $1
           AND t.table_type = 'BASE TABLE'
           AND c.table_name <> 'students'
           AND c.column_name = 'student_id'
       ) refs`,
      [schema],
    );

    for (const fk of childTargets) {
      const tName = fk.table_name;
      const cName = fk.column_name;
      const spName = `sp_${tName.replace(/[^a-z0-9_]/gi, '')}`;
      try {
        await runner.query(`SAVEPOINT ${spName}`);
        await runner.query(`DELETE FROM "${tName}" WHERE "${cName}"::text = ANY($1::text[])`, [targetStudentIds]);
        await runner.query(`RELEASE SAVEPOINT ${spName}`);
      } catch {
        try {
          await runner.query(`ROLLBACK TO SAVEPOINT ${spName}`);
        } catch { }
      }
    }

    await runner.query(`DELETE FROM students WHERE id::text = ANY($1::text[])`, [targetStudentIds]);

    if (targetUserIds.length > 0) {
      try {
        await runner.query(`SAVEPOINT sp_user`);
        await runner.query(
          `DELETE FROM users WHERE id::text = ANY($1::text[]) AND UPPER(COALESCE(role, 'STUDENT')) IN ('STUDENT', '')`,
          [targetUserIds],
        );
        await runner.query(`RELEASE SAVEPOINT sp_user`);
      } catch {
        try {
          await runner.query(`ROLLBACK TO SAVEPOINT sp_user`);
        } catch { }
      }
    }

    return { deletedIds: targetStudentIds, deletedCount: targetStudentIds.length };
  }

  async deleteStudent(tenantSlug: string, id: string) {
    let slug = await this.resolveTenantSlug(tenantSlug);
    const colleges = await this.dataSource.query(`SELECT slug FROM public.tenants WHERE is_active = true`).catch(() => []);
    if (slug === 'all' || !slug) {
      for (const col of colleges) {
        if (!col.slug) continue;
        try {
          const check = await this.tenantSchemaService.queryInTenant(col.slug, `SELECT id FROM students WHERE id = $1`, [id]);
          if (check.length > 0) {
            slug = col.slug;
            break;
          }
        } catch { }
      }
    }
    if (!slug || slug === 'all') throw new NotFoundException('Tenant not resolved for student delete');
    const schema = `tenant_${slug}`;
    const runner = await this.tenantSchemaService.getTenantRunner(slug);
    await runner.startTransaction();

    try {
      const res = await this.deleteStudentsCascade(runner, schema, [id]);
      if (res.deletedCount === 0) {
        throw new NotFoundException(`Student with ID ${id} not found.`);
      }
      await runner.commitTransaction();
      this.logger.log(`[StudentMaster] Deleted student record ID: ${id} in tenant ${slug}`);
      return { success: true, message: 'Student profile deleted successfully' };
    } catch (err: any) {
      await runner.rollbackTransaction();
      this.logger.error(`[StudentMaster] Delete student failed:`, err);
      throw new BadRequestException(`Delete failed: ${err?.message || err}`);
    } finally {
      await runner.release();
    }
  }

  async bulkDeleteStudents(tenantSlug: string, studentIds: string[]) {
    const uniqueIds = Array.from(new Set((studentIds || []).map((id) => String(id || '').trim()).filter(Boolean)));
    if (uniqueIds.length === 0) {
      throw new BadRequestException('At least one student ID is required for bulk deletion');
    }

    const slug = await this.resolveTenantSlug(tenantSlug);
    if (!slug) {
      throw new NotFoundException('Tenant not resolved for bulk student delete');
    }

    const deletedIds: string[] = [];

    if (slug === 'all') {
      const colleges = await this.dataSource
        .query(`SELECT slug FROM public.tenants WHERE is_active = true`)
        .catch(() => []);
      let remaining = [...uniqueIds];
      for (const col of colleges) {
        if (!col.slug || remaining.length === 0) continue;
        const tSlug = String(col.slug).trim();
        const schema = `tenant_${tSlug}`;
        let runner: any;
        try {
          runner = await this.tenantSchemaService.getTenantRunner(tSlug);
          await runner.startTransaction();
          const res = await this.deleteStudentsCascade(runner, schema, remaining);
          await runner.commitTransaction();
          if (res.deletedCount > 0) {
            deletedIds.push(...res.deletedIds);
            const deletedSet = new Set(res.deletedIds);
            remaining = remaining.filter((id) => !deletedSet.has(id));
          }
        } catch (err: any) {
          if (runner) {
            await runner.rollbackTransaction().catch(() => { });
          }
          this.logger.warn(`[StudentMaster] Bulk delete skipped tenant ${tSlug}: ${err?.message}`);
        } finally {
          if (runner) await runner.release().catch(() => { });
        }
      }
    } else {
      const schema = `tenant_${slug}`;
      const runner = await this.tenantSchemaService.getTenantRunner(slug);
      await runner.startTransaction();
      try {
        const res = await this.deleteStudentsCascade(runner, schema, uniqueIds);
        deletedIds.push(...res.deletedIds);
        await runner.commitTransaction();
      } catch (err: any) {
        await runner.rollbackTransaction();
        this.logger.error(`[StudentMaster] Bulk delete students failed in ${slug}:`, err);
        throw new BadRequestException(`Bulk delete failed: ${err?.message || err}`);
      } finally {
        await runner.release();
      }
    }

    this.logger.log(
      `[StudentMaster] Bulk deleted ${deletedIds.length}/${uniqueIds.length} students in tenant ${slug}`,
    );

    return {
      success: true,
      deletedCount: deletedIds.length,
      requestedCount: uniqueIds.length,
      missingCount: uniqueIds.length - deletedIds.length,
      deletedIds,
      message: `Deleted ${deletedIds.length} student record${deletedIds.length === 1 ? '' : 's'} cleanly from PostgreSQL`,
    };
  }

  async bulkLinkProfessional(tenantSlug: string, dto: BulkLinkProfessionalDto) {
    let slug = await this.resolveTenantSlug(tenantSlug);
    if (!slug || slug === 'all') throw new BadRequestException('Valid tenant identifier required for bulk link');
    await this.tenantSchemaService.ensureLatestSchema(slug);
    const runner = await this.tenantSchemaService.getTenantRunner(slug);
    await runner.startTransaction();

    try {
      if (!dto.studentIds || !dto.studentIds.length) {
        throw new BadRequestException('No student IDs provided for professional phase linking');
      }

      for (const studentId of dto.studentIds) {
        await runner.query(
          `UPDATE student_phase_progressions SET is_active = false WHERE student_id = $1`,
          [studentId],
        );

        const admRows = await runner.query(
          `SELECT professional_id, professional_phase, batch_id FROM student_admissions WHERE student_id = $1`,
          [studentId],
        );
        const currentAdm = admRows[0] || {};

        await runner.query(
          `INSERT INTO student_phase_progressions (
             student_id, batch_id, from_phase_id, from_phase_name, to_phase_id, to_phase_name, academic_year, is_active
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, true)`,
          [
            studentId,
            dto.batchId || currentAdm.batch_id || null,
            currentAdm.professional_id || null,
            currentAdm.professional_phase || null,
            dto.professionalId,
            dto.professionalPhase,
            dto.academicYear || new Date().getFullYear().toString(),
          ],
        );
      }

      await runner.query(
        `UPDATE student_admissions
         SET professional_id = $1, professional_phase = $2
         WHERE student_id = ANY($3)`,
        [dto.professionalId, dto.professionalPhase, dto.studentIds],
      );

      await runner.commitTransaction();
      this.logger.log(`[StudentMaster] Promoted and linked ${dto.studentIds.length} students to phase: ${dto.professionalPhase} in tenant ${slug}`);
      return { success: true, count: dto.studentIds.length, activePhase: dto.professionalPhase };
    } catch (err) {
      await runner.rollbackTransaction();
      this.logger.error(`[StudentMaster] Bulk link professional failed:`, err);
      throw err;
    } finally {
      await runner.release();
    }
  }

  async bulkLinkGroup(tenantSlug: string, dto: BulkLinkGroupDto) {
    let slug = await this.resolveTenantSlug(tenantSlug);
    if (!slug || slug === 'all') throw new BadRequestException('Valid tenant identifier required for bulk link');
    await this.tenantSchemaService.ensureLatestSchema(slug);
    const runner = await this.tenantSchemaService.getTenantRunner(slug);
    await runner.startTransaction();

    try {
      if (!dto.studentIds || !dto.studentIds.length) {
        throw new BadRequestException('No student IDs provided for group allocation');
      }

      await runner.query(`
        ALTER TABLE student_admissions 
        ADD COLUMN IF NOT EXISTS group_id UUID,
        ADD COLUMN IF NOT EXISTS group_code VARCHAR(50),
        ADD COLUMN IF NOT EXISTS group_name VARCHAR(100);
      `);

      await runner.query(`
        ALTER TABLE students 
        ADD COLUMN IF NOT EXISTS group_id UUID;
      `);

      let gCode = dto.groupCode;
      let gName = dto.groupName;
      if (!gCode || !gName) {
        const grpRows = await runner.query(`SELECT code, name FROM groups_master WHERE id = $1`, [dto.groupId]);
        if (grpRows.length > 0) {
          gCode = gCode || grpRows[0].code;
          gName = gName || grpRows[0].name;
        }
      }

      await runner.query(
        `UPDATE student_admissions
         SET group_id = $1, group_code = $2, group_name = $3
         WHERE student_id = ANY($4)`,
        [dto.groupId, gCode || 'A', gName || 'Group A', dto.studentIds],
      );

      await runner.query(
        `UPDATE students
         SET group_id = $1
         WHERE id = ANY($2)`,
        [dto.groupId, dto.studentIds],
      );

      await runner.commitTransaction();
      this.logger.log(`[StudentMaster] Linked ${dto.studentIds.length} students to group: ${gName || gCode} in tenant ${slug}`);
      return { success: true, count: dto.studentIds.length, activeGroup: gName || gCode };
    } catch (err) {
      await runner.rollbackTransaction();
      this.logger.error(`[StudentMaster] Bulk link group failed:`, err);
      throw err;
    } finally {
      await runner.release();
    }
  }

  /**
   * Sync and upsert live student records from SRMS into tenant schema
   */
  async syncLiveStudents(
    tenantSlug: string,
    students: any[],
    cohort?: {
      courseCd?: string;
      batchCd?: string;
      branchCd?: string;
      reconcileCohort?: boolean;
    },
  ): Promise<{ syncedCount: number; deactivatedCount?: number }> {
    const slug = await this.resolveTenantSlug(tenantSlug);
    if (!students || !students.length) return { syncedCount: 0, deactivatedCount: 0 };

    const schema = `tenant_${slug}`;
    let syncedCount = 0;
    const syncedStudentIds: string[] = [];
    const syncedBatchKeys = new Set<string>();

    const chunkSize = 15;
    for (let i = 0; i < students.length; i += chunkSize) {
      const chunk = students.slice(i, i + chunkSize);
      await Promise.all(
        chunk.map(async (s) => {
          try {
            const regNo = String(s.registration_no || '').trim();
            const rollNo = String(s.rollno || '').trim();
            const name = String(s.name || '').trim();
            const photoUrl = s.photo_url || null;
            const gender = String(s.gender || 'Male').toUpperCase();
            const mobile = String(s.mobile_number || s.mobile || '').trim();
            const rawStatus = String(s.status || s.studsts || '').trim().toUpperCase();
            const isActive =
              s.is_active !== undefined && s.is_active !== null
                ? Boolean(s.is_active)
                : rawStatus
                  ? rawStatus === 'ACTIVE'
                  : true;
            const admissionStatus = rawStatus || (isActive ? 'ACTIVE' : 'INACTIVE');
            if (!regNo && !rollNo && !name) return;

            // Safe lookup: check if student exists by registration_no or rollno (ignoring empty strings)
            const check = await this.tenantSchemaService.queryInTenant(
              slug,
              `SELECT id FROM "${schema}".students 
               WHERE (NULLIF($1, '') IS NOT NULL AND registration_no = $1) 
                  OR (NULLIF($2, '') IS NOT NULL AND rollno = $2) 
               LIMIT 1`,
              [regNo, rollNo],
            ).catch(() => []);

            const studentCourseCd = String(s.course_cd || s.course_id || '1');

            // Clean batch code: remove synthetic B2024-C4-1, normalize to standard "${year} Batch"
            const rawBatch = String(s.batch_code || s.batch_name || '');
            const matchYear = rawBatch.match(/20\d\d/);
            const studentBatchYear = matchYear ? matchYear[0] : (String(s.batch_name || '2025').match(/20\d\d/)?.[0] || '2025');
            const studentBatchCode = `${studentBatchYear} Batch`;
            const studentBatchId = String(s.batch_cd || s.batch_id || studentBatchYear);
            syncedBatchKeys.add(studentBatchYear);
            syncedBatchKeys.add(studentBatchId);
            syncedBatchKeys.add(studentBatchCode);
            const studentBranchId = String(s.branch_id || '1');
            const studentBranchCode = String(s.branch_code || s.branch_id || '1');
            const studentBranchName = String(s.branch_name || (studentBranchCode !== studentBranchId ? `(${studentBranchCode})` : 'Core Branch'));

            const safeGender = gender.slice(0, 20);
            const safeMobile = mobile ? mobile.slice(0, 30) : null;
            const safePhone = mobile || null;

            let studentId: string;
            if (check.length > 0) {
              studentId = check[0].id;
              await this.tenantSchemaService.queryInTenant(
                slug,
                `UPDATE "${schema}".students 
                 SET name = $1, photo_url = COALESCE($2, photo_url), rollno = COALESCE(NULLIF($3, ''), rollno), 
                     registration_no = COALESCE(NULLIF($4, ''), registration_no), 
                     gender = COALESCE($5, gender), mobile_number = COALESCE(NULLIF($6, ''), mobile_number),
                     phone = COALESCE(NULLIF($12, ''), phone),
                     course_cd = $7, batch_cd = $8, branch_id = $9, is_active = $10, updated_at = NOW() 
                 WHERE id = $11`,
                [name, photoUrl, rollNo, regNo, safeGender, safeMobile, studentCourseCd, studentBatchYear, studentBranchId, isActive, studentId, safePhone],
              ).catch((e) => {
                this.logger.warn(`Failed update student ${regNo || name} in ${schema}: ${e?.message}`);
                return null;
              });
            } else {
              const ins = await this.tenantSchemaService.queryInTenant(
                slug,
                `INSERT INTO "${schema}".students (name, registration_no, rollno, photo_url, gender, mobile_number, phone, course_cd, batch_cd, branch_id, is_active) 
                 VALUES ($1, $2, $3, $4, $5, $6, $11, $7, $8, $9, $10) RETURNING id`,
                [name, regNo, rollNo, photoUrl, safeGender, safeMobile, studentCourseCd, studentBatchYear, studentBranchId, isActive, safePhone],
              ).catch((e) => {
                this.logger.warn(`Failed insert student ${regNo || name} in ${schema}: ${e?.message}`);
                return [];
              });
              studentId = ins[0]?.id;
            }

            if (studentId) {
              syncedStudentIds.push(String(studentId));
              // 1. Admissions Table - Atomic Upsert via ON CONFLICT (student_id)
              await this.tenantSchemaService.queryInTenant(
                slug,
                `INSERT INTO "${schema}".student_admissions (
                  student_id, college_name, course_code, academic_session, batch_code, batch_id, residency_type, admission_type, branch_id, branch_code, branch_name, course_id, college_id, session_id, status
                ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
                ON CONFLICT (student_id) DO UPDATE SET
                  college_name = EXCLUDED.college_name,
                  course_code = EXCLUDED.course_code,
                  academic_session = EXCLUDED.academic_session,
                  batch_code = EXCLUDED.batch_code,
                  batch_id = EXCLUDED.batch_id,
                  residency_type = COALESCE(EXCLUDED.residency_type, student_admissions.residency_type),
                  admission_type = COALESCE(EXCLUDED.admission_type, student_admissions.admission_type),
                  branch_id = EXCLUDED.branch_id,
                  branch_code = EXCLUDED.branch_code,
                  branch_name = EXCLUDED.branch_name,
                  course_id = EXCLUDED.course_id,
                  college_id = EXCLUDED.college_id,
                  session_id = EXCLUDED.session_id,
                  status = EXCLUDED.status`,
                [
                  studentId,
                  s.college_name || 'SRMS CET, BAREILLY',
                  s.course_code || 'B.Tech',
                  s.academic_session || '2025-2026',
                  studentBatchCode,
                  studentBatchId,
                  s.residency_type || 'Day Scholar',
                  s.admission_type || 'Regular Admission',
                  studentBranchId,
                  studentBranchCode,
                  studentBranchName,
                  studentCourseCd,
                  s.college_id || '1',
                  s.session_id || '16',
                  admissionStatus,
                ],
              ).catch((e) => {
                this.logger.error(`Failed upsert student_admissions for ${studentId}: ${e?.message}`);
              });

              // 2. Parents Table - Atomic Upsert via ON CONFLICT (student_id)
              if (s.father_name || s.mother_name) {
                await this.tenantSchemaService.queryInTenant(
                  slug,
                  `INSERT INTO "${schema}".student_parents (student_id, father_name, mother_name) 
                   VALUES ($1, $2, $3)
                   ON CONFLICT (student_id) DO UPDATE SET
                     father_name = COALESCE(EXCLUDED.father_name, student_parents.father_name),
                     mother_name = COALESCE(EXCLUDED.mother_name, student_parents.mother_name)`,
                  [studentId, s.father_name || null, s.mother_name || null],
                ).catch(() => null);
              }

              // 3. Addresses Table - Atomic Upsert via ON CONFLICT (student_id)
              if (s.city || s.state || s.address) {
                await this.tenantSchemaService.queryInTenant(
                  slug,
                  `INSERT INTO "${schema}".student_addresses (student_id, permanent_city, permanent_state, permanent_address_1) 
                   VALUES ($1, $2, $3, $4)
                   ON CONFLICT (student_id) DO UPDATE SET
                     permanent_city = COALESCE(EXCLUDED.permanent_city, student_addresses.permanent_city),
                     permanent_state = COALESCE(EXCLUDED.permanent_state, student_addresses.permanent_state),
                     permanent_address_1 = COALESCE(EXCLUDED.permanent_address_1, student_addresses.permanent_address_1)`,
                  [studentId, s.city || 'Bareilly', s.state || 'Uttar Pradesh', s.address || null],
                ).catch(() => null);
              }

              // 4. Documents Table - Atomic Upsert via ON CONFLICT (student_id)
              if (photoUrl) {
                await this.tenantSchemaService.queryInTenant(
                  slug,
                  `INSERT INTO "${schema}".student_documents (student_id, passport_photo_url) 
                   VALUES ($1, $2)
                   ON CONFLICT (student_id) DO UPDATE SET
                     passport_photo_url = EXCLUDED.passport_photo_url`,
                  [studentId, photoUrl],
                ).catch(() => null);
              }

              syncedCount++;
            }
          } catch (err: any) {
            this.logger.warn(`Error syncing live student ${s?.name}: ${err?.message}`);
          }
        }),
      );
    }

    let deactivatedCount = 0;
    if (cohort?.reconcileCohort && syncedStudentIds.length > 0 && cohort.courseCd && cohort.batchCd && cohort.branchCd) {
      const cleanCourse = String(cohort.courseCd).replace(/'/g, '').trim();
      const cleanBatch = String(cohort.batchCd).replace(/'/g, '').trim();
      const cleanBranch = String(cohort.branchCd).replace(/'/g, '').trim();
      if (cleanCourse && cleanBatch && cleanBranch) {
        syncedBatchKeys.add(cleanBatch);
        const batchMatches = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT batch_cd, year FROM "${schema}".batches
           WHERE (batch_cd::text = $1 OR code::text = $1 OR year::text = $1)
             AND (course_cd::text = $2 OR course_cd IS NULL)`,
          [cleanBatch, cleanCourse],
        ).catch(() => []);
        for (const bm of batchMatches || []) {
          if (bm?.batch_cd) syncedBatchKeys.add(String(bm.batch_cd).trim());
          if (bm?.year) {
            const yr = String(bm.year).trim();
            syncedBatchKeys.add(yr);
            syncedBatchKeys.add(`${yr} Batch`);
          }
        }
        const deptRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `SELECT id::text AS id FROM "${schema}".departments
           WHERE (branch_cd::text = $1 OR code::text = $1) AND course_cd::text = $2`,
          [cleanBranch, cleanCourse],
        ).catch(() => []);
        const branchKeys = Array.from(
          new Set([
            cleanBranch,
            ...(deptRows || []).map((d: any) => String(d?.id || '').trim()).filter(Boolean),
          ]),
        );
        const staleRows = await this.tenantSchemaService.queryInTenant(
          slug,
          `UPDATE "${schema}".students s
           SET is_active = false, updated_at = NOW()
           WHERE (
               s.course_cd::text = $1
               OR EXISTS (SELECT 1 FROM "${schema}".student_admissions sa WHERE sa.student_id::text = s.id::text AND sa.course_id::text = $1)
             )
             AND (
               s.batch_cd::text = ANY($2::text[])
               OR EXISTS (SELECT 1 FROM "${schema}".student_admissions sa WHERE sa.student_id::text = s.id::text AND (sa.batch_id::text = ANY($2::text[]) OR sa.batch_code = ANY($2::text[])))
             )
             AND (
               s.branch_id::text = ANY($3::text[])
               OR s.department_id::text = ANY($3::text[])
               OR EXISTS (SELECT 1 FROM "${schema}".student_admissions sa WHERE sa.student_id::text = s.id::text AND (sa.branch_id::text = ANY($3::text[]) OR sa.branch_code = $5))
             )
             AND COALESCE(s.is_active, true) = true
             AND NOT (s.id::text = ANY($4::text[]))
           RETURNING s.id`,
          [cleanCourse, Array.from(syncedBatchKeys), branchKeys, syncedStudentIds, cleanBranch],
        ).catch(() => []);
        const staleIds = (staleRows || []).map((r: any) => String(r.id)).filter(Boolean);
        deactivatedCount = staleIds.length;
        if (staleIds.length > 0) {
          await this.tenantSchemaService.queryInTenant(
            slug,
            `UPDATE "${schema}".student_admissions
             SET status = CASE WHEN status IS NULL OR UPPER(status) = 'ACTIVE' THEN 'INACTIVE' ELSE status END
             WHERE student_id::text = ANY($1::text[])`,
            [staleIds],
          ).catch(() => { });
        }
      }
    }

    return { syncedCount, deactivatedCount };
  }

  async getHustleBoard(tenantSlug: string, query: { filterMode?: string; departmentId?: string; limit?: number } = {}) {
    const slug = await this.resolveTenantSlug(tenantSlug);
    const schema = `tenant_${slug}`;
    const limit = Math.min(Number(query.limit) || 200, 500);

    try {
      const rawQuery = `
        WITH student_base AS (
          SELECT DISTINCT ON (COALESCE(s.registration_no, s.rollno, s.id::text))
                 s.id, s.name, s.rollno, s.registration_no, s.course_cd, s.batch_cd, s.photo_url, s.user_id::text AS user_id,
                 COALESCE(s.attendance_percentage, 0) AS srms_attd_pct,
                 c.name AS course_name,
                 COALESCE(b.name, CASE WHEN b.year IS NOT NULL THEN 'Batch ' || b.year::text ELSE NULL END, 'Batch ' || s.batch_cd, s.batch_cd) AS batch_name
          FROM "${schema}".students s
          LEFT JOIN "${schema}".courses c ON (c.course_cd::text = s.course_cd::text OR c.id::text = s.course_cd::text)
          LEFT JOIN "${schema}".batches b ON (b.id::text = s.batch_id::text OR (b.batch_cd::text = s.batch_cd::text AND b.course_cd::text = s.course_cd::text))
          ORDER BY COALESCE(s.registration_no, s.rollno, s.id::text), s.id DESC
        ),
        repo_metrics AS (
          SELECT DISTINCT ON (r.student_reg_no)
                 r.student_reg_no,
                 r.title AS project_title,
                 COALESCE(NULLIF(regexp_replace(r.score::text, '[^0-9.]', '', 'g'), '')::numeric, 0) AS project_score,
                 COALESCE(r.grade, 'N/A') AS project_grade,
                 r.incubation_status,
                 COALESCE(NULLIF(regexp_replace(r.funding_amount::text, '[^0-9.]', '', 'g'), '')::numeric, 0) AS funding_amount,
                 (r.incubation_status IN ('Incubated', 'Selected', 'Funded')) AS is_incubated
          FROM "${schema}".repositories r
          WHERE r.student_reg_no IS NOT NULL
          ORDER BY r.student_reg_no, NULLIF(regexp_replace(r.score::text, '[^0-9.]', '', 'g'), '')::numeric DESC NULLS LAST
        ),
        exam_metrics AS (
          SELECT sr.student_id,
                 MAX(ep.name) AS exam_name,
                 ROUND(AVG((NULLIF(regexp_replace(sr.marks_obtained::text, '[^0-9.]', '', 'g'), '')::numeric / NULLIF(NULLIF(regexp_replace(ep.max_marks::text, '[^0-9.]', '', 'g'), '')::numeric, 0)) * 100), 1) AS theory_pct
          FROM "${schema}".student_results sr
          JOIN "${schema}".examination_papers ep ON ep.id::text = sr.paper_id::text
          GROUP BY sr.student_id
        ),
        att_metrics AS (
          SELECT ar.student_id,
                 COUNT(ar.id) AS total_classes,
                 COUNT(ar.id) FILTER (WHERE ar.status IN ('PRESENT', 'LATE', 'P', 'L')) AS attended_classes,
                 ROUND((COUNT(ar.id) FILTER (WHERE ar.status IN ('PRESENT', 'LATE', 'P', 'L')) * 100.0) / NULLIF(COUNT(ar.id), 0), 1) AS attendance_pct
          FROM "${schema}".attendance_records ar
          GROUP BY ar.student_id
        ),
        mini_project_candidates AS (
          SELECT p.student_id, p.id AS project_id, p.title, p.project_status, p.approved_at, p.is_locked, p.final_grade, p.final_percentage, p.guide_marks
          FROM "${schema}".logbook_mini_projects p
          WHERE p.student_id IS NOT NULL
          UNION
          SELECT w.student_id, w.project_id, p.title, p.project_status, p.approved_at, p.is_locked, p.final_grade, p.final_percentage, p.guide_marks
          FROM "${schema}".logbook_weekly_logs w
          LEFT JOIN "${schema}".logbook_mini_projects p ON p.id::text = w.project_id::text
          WHERE w.student_id IS NOT NULL
        ),
        mini_project_metrics AS (
          SELECT 
            mpc.student_id,
            COUNT(DISTINCT mpc.project_id) FILTER (WHERE mpc.project_status IN ('APPROVED', 'COMPLETED', 'CLOSED') OR mpc.approved_at IS NOT NULL OR mpc.is_locked = TRUE) AS mini_projects_done,
            COUNT(DISTINCT mpc.project_id) FILTER (WHERE (mpc.project_status NOT IN ('APPROVED', 'COMPLETED', 'CLOSED') AND mpc.approved_at IS NULL AND (mpc.is_locked IS NULL OR mpc.is_locked = FALSE)) OR mpc.project_status IS NULL) AS mini_projects_in_progress,
            COUNT(DISTINCT mpc.project_id) AS total_mini_projects,
            MAX(mpc.title) AS mini_project_title,
            COALESCE(MAX(mpc.project_status), 'IN_PROGRESS') AS mini_project_status,
            MAX(mpc.final_grade) AS mini_project_grade,
            MAX(COALESCE(NULLIF(regexp_replace(mpc.final_percentage::text, '[^0-9.]', '', 'g'), '')::numeric, NULLIF(regexp_replace(mpc.guide_marks::text, '[^0-9.]', '', 'g'), '')::numeric, 0)) AS mini_project_score,
            COALESCE(MAX(wl.logs_count), 0) AS mini_project_logs_count
          FROM mini_project_candidates mpc
          LEFT JOIN (
            SELECT student_id, COUNT(*) AS logs_count
            FROM "${schema}".logbook_weekly_logs
            GROUP BY student_id
          ) wl ON (wl.student_id::text = mpc.student_id::text)
          GROUP BY mpc.student_id
        ),
        seminar_metrics AS (
          SELECT
            student_id,
            COUNT(*) AS seminars_done,
            ROUND(AVG(marks_obtained), 1) AS avg_seminar_score
          FROM (
            SELECT s.student_id, COALESCE(NULLIF(regexp_replace(e.marks_obtained::text, '[^0-9.]', '', 'g'), '')::numeric, 0) AS marks_obtained
            FROM "${schema}".logbook_submissions s
            JOIN "${schema}".logbook_topics t ON t.id::text = s.topic_id::text
            JOIN "${schema}".logbook_categories c ON c.id::text = t.category_id::text
            LEFT JOIN "${schema}".logbook_evaluations e ON e.submission_id::text = s.id::text
            WHERE (c.code = 'SEMINAR' OR c.name ILIKE '%seminar%') AND (s.status = 'EVALUATED' OR e.id IS NOT NULL)
            UNION ALL
            SELECT sm.student_id, COALESCE(NULLIF(regexp_replace(sm.guide_marks::text, '[^0-9.]', '', 'g'), '')::numeric, 0) AS marks_obtained
            FROM "${schema}".logbook_seminars sm
            WHERE sm.status = 'EVALUATED' OR sm.guide_marks IS NOT NULL
          ) all_sem
          WHERE student_id IS NOT NULL
          GROUP BY student_id
        ),
        tutorial_metrics AS (
          SELECT
            student_id,
            COUNT(*) AS tutorials_done,
            ROUND(AVG(marks_obtained), 1) AS avg_tutorial_score
          FROM (
            SELECT s.student_id, COALESCE(NULLIF(regexp_replace(e.marks_obtained::text, '[^0-9.]', '', 'g'), '')::numeric, 0) AS marks_obtained
            FROM "${schema}".logbook_submissions s
            JOIN "${schema}".logbook_topics t ON t.id::text = s.topic_id::text
            JOIN "${schema}".logbook_categories c ON c.id::text = t.category_id::text
            LEFT JOIN "${schema}".logbook_evaluations e ON e.submission_id::text = s.id::text
            WHERE (c.code = 'TUTORIAL' OR c.name ILIKE '%tutorial%') AND (s.status = 'EVALUATED' OR e.id IS NOT NULL)
            UNION ALL
            SELECT tu.student_id, COALESCE(NULLIF(regexp_replace(tu.guide_marks::text, '[^0-9.]', '', 'g'), '')::numeric, 0) AS marks_obtained
            FROM "${schema}".logbook_tutorials tu
            WHERE tu.status = 'EVALUATED' OR tu.guide_marks IS NOT NULL
          ) all_tut
          WHERE student_id IS NOT NULL
          GROUP BY student_id
        ),
        cert_metrics AS (
          SELECT
            st.id::text AS student_id,
            COUNT(c.id) AS certificates_done,
            MAX(c.internship_name) AS latest_certificate_title
          FROM "${schema}".certificates c
          JOIN "${schema}".students st ON (st.name ILIKE c.applicant_name)
          GROUP BY st.id::text
        )
        SELECT sb.id, sb.name, sb.rollno, sb.registration_no, sb.course_name, sb.batch_name, sb.photo_url,
               ROUND(COALESCE(am.attendance_pct, sb.srms_attd_pct::numeric, 0), 1) AS attendance_pct,
               COALESCE(mpm.mini_projects_done, 0) AS mini_projects_done,
               COALESCE(mpm.mini_projects_in_progress, 0) AS mini_projects_in_progress,
               COALESCE(mpm.total_mini_projects, 0) AS total_mini_projects,
               mpm.mini_project_title,
               mpm.mini_project_status,
               mpm.mini_project_grade,
               COALESCE(mpm.mini_project_score, 0) AS mini_project_score,
               COALESCE(mpm.mini_project_logs_count, 0) AS mini_project_logs_count,
               COALESCE(sm.seminars_done, 0) AS seminars_done,
               COALESCE(sm.avg_seminar_score, 0) AS avg_seminar_score,
               COALESCE(tm.tutorials_done, 0) AS tutorials_done,
               COALESCE(tm.avg_tutorial_score, 0) AS avg_tutorial_score,
               COALESCE(cert.certificates_done, 0) AS certificates_done,
               cert.latest_certificate_title,
               rm.project_title,
               COALESCE(rm.project_score, 0) AS project_score,
               COALESCE(rm.project_grade, 'N/A') AS project_grade,
               rm.incubation_status,
               COALESCE(rm.funding_amount, 0) AS funding_amount,
               COALESCE(rm.is_incubated, false) AS is_incubated,
               em.theory_pct,
               em.exam_name,
               ROUND(
                 (
                   COALESCE(am.attendance_pct, sb.srms_attd_pct::numeric, 0) * 0.35 +
                   COALESCE(sm.seminars_done, 0) * 10 +
                   COALESCE(mpm.mini_projects_done, 0) * 15 +
                   CASE WHEN COALESCE(mpm.mini_projects_in_progress, 0) > 0 THEN 5 ELSE 0 END +
                   COALESCE(tm.tutorials_done, 0) * 8 +
                   COALESCE(cert.certificates_done, 0) * 12 +
                   COALESCE(em.theory_pct, 0) * 0.2 +
                   COALESCE(rm.project_score, 0) * 0.1
                 )::numeric, 1
               ) AS composite_score
        FROM student_base sb
        LEFT JOIN repo_metrics rm ON (rm.student_reg_no = sb.registration_no OR rm.student_reg_no = sb.rollno)
        LEFT JOIN mini_project_metrics mpm ON (mpm.student_id::text = sb.id::text OR mpm.student_id::text = sb.registration_no OR mpm.student_id::text = sb.rollno)
        LEFT JOIN seminar_metrics sm ON (sm.student_id::text = sb.id::text OR sm.student_id::text = sb.registration_no)
        LEFT JOIN tutorial_metrics tm ON (tm.student_id::text = sb.id::text OR tm.student_id::text = sb.registration_no)
        LEFT JOIN cert_metrics cert ON (cert.student_id::text = sb.id::text OR cert.student_id::text = sb.registration_no)
        LEFT JOIN exam_metrics em ON em.student_id::text = sb.id::text
        LEFT JOIN att_metrics am ON am.student_id::text = sb.id::text
        WHERE (sb.srms_attd_pct::numeric > 0 OR COALESCE(sm.seminars_done, 0) > 0 OR COALESCE(mpm.total_mini_projects, 0) > 0 OR COALESCE(cert.certificates_done, 0) > 0 OR COALESCE(tm.tutorials_done, 0) > 0 OR em.theory_pct > 0 OR rm.project_score > 0)
        ORDER BY composite_score DESC, attendance_pct DESC
        LIMIT $1
      `;

      const rows = await this.dataSource.query(rawQuery, [limit]);

      return {
        success: true,
        data: rows.map((r: any, idx: number) => {
          const logsCount = Number(r.mini_project_logs_count || 0);
          const miniDoneCount = Number(r.mini_projects_done || 0);
          const miniInProgCount = Number(r.mini_projects_in_progress || 0);
          const miniTotal = Number(r.total_mini_projects || 0);
          const seminarsDone = Number(r.seminars_done || 0);
          const tutorialsDone = Number(r.tutorials_done || 0);
          const certificatesDone = Number(r.certificates_done || 0);

          let miniProgressText = '0 Covered';
          if (miniDoneCount > 0) {
            miniProgressText = `${miniDoneCount} Done`;
          } else if (miniInProgCount > 0) {
            miniProgressText = logsCount > 0 ? `${logsCount}/4 Logs In-Progress` : 'In Progress';
          }

          let hustleTag = '🎖️ Active College Contributor';
          if (idx === 0) {
            hustleTag = '👑 High Academic Scorer & Innovator';
          } else if (seminarsDone > 0 && miniTotal > 0) {
            hustleTag = '🚀 Seminar & Project Scholar';
          } else if (certificatesDone > 0) {
            hustleTag = '📜 Certified Industry Intern';
          } else if (Number(r.attendance_pct || 0) >= 30) {
            hustleTag = '⚡ Exemplary Semester Attendance';
          }

          return {
            rank: idx + 1,
            id: r.id,
            name: r.name,
            rollNo: r.rollno || r.registration_no,
            regNo: r.registration_no || r.rollno,
            course: r.course_name || 'College Program',
            batch: r.batch_name || 'Batch 2025',
            photoUrl: r.photo_url,
            attendancePct: Number(r.attendance_pct || 0),
            totalClasses: 153, // Current semester conducted classes
            theoryScore: r.theory_pct !== null && r.theory_pct !== undefined ? Number(r.theory_pct) : null,
            examName: r.exam_name || null,
            projectTitle: r.project_title || null,
            projectGrade: r.project_grade || 'N/A',
            projectScorePct: Number(r.project_score || 0),
            isIncubationSelected: Boolean(r.is_incubated),
            incubationStatus: r.incubation_status || null,
            fundingAmount: Number(r.funding_amount || 0),
            hasMiniProject: Boolean(miniTotal > 0),
            miniProjectsCovered: miniDoneCount,
            miniProjectsDone: miniDoneCount,
            miniProjectsInProgress: miniInProgCount,
            totalMiniProjects: miniTotal,
            miniProjectTitle: r.mini_project_title || null,
            miniProjectStatus: r.mini_project_status || (miniDoneCount > 0 ? 'APPROVED' : miniInProgCount > 0 ? 'IN_PROGRESS' : 'NONE'),
            miniProjectGrade: r.mini_project_grade || null,
            miniProjectScore: Number(r.mini_project_score || 0),
            miniProjectProgress: miniProgressText,
            seminarsDone,
            avgSeminarScore: Number(r.avg_seminar_score || 0),
            tutorialsDone,
            avgTutorialScore: Number(r.avg_tutorial_score || 0),
            certificationsDone: certificatesDone,
            latestCertificateTitle: r.latest_certificate_title || null,
            isChatActive: false,
            compositeScore: Number(r.composite_score || 0),
            tier: idx === 0 ? 'Tier S' : idx < 3 ? 'Tier A+' : 'Tier A',
            tierColor: idx === 0 ? 'from-amber-400 to-yellow-600' : 'from-indigo-500 to-purple-600',
            hustleTag,
          };
        }),
      };
    } catch (err: any) {
      this.logger.error(`Failed to fetch authentic hustle board: ${err.message}`);
      return { success: false, data: [] };
    }
  }

  private async upsertStudentAdmissions(
    runner: any,
    admCols: Record<string, string>,
    data: {
      studentId: string;
      collegeId: any;
      collegeName: string | null;
      courseId: any;
      courseCode: string | null;
      professionalId: string | null;
      professionalPhase: string | null;
      sessionId: any;
      academicSession: string | null;
      batchId: any;
      batchCode: string | null;
      branchId: any;
      branchCode: string | null;
      branchName: string | null;
      residencyType: string | null;
      admissionType: string | null;
      admissionDate: Date | null;
      preserveExistingOnUpdate?: boolean;
    },
  ) {
    const hasBrCols = Boolean(admCols?.branch_code);
    const cols = [
      'college_id',
      'college_name',
      'course_id',
      'course_code',
      'professional_id',
      'professional_phase',
      'session_id',
      'academic_session',
      'batch_id',
      'batch_code',
      'branch_id',
      ...(hasBrCols ? ['branch_code', 'branch_name'] : []),
      'residency_type',
      'admission_type',
      'admission_date',
    ];
    const vals = [
      data.collegeId,
      data.collegeName,
      data.courseId,
      data.courseCode,
      data.professionalId,
      data.professionalPhase,
      data.sessionId,
      data.academicSession,
      data.batchId,
      data.batchCode,
      data.branchId,
      ...(hasBrCols ? [data.branchCode, data.branchName] : []),
      data.residencyType,
      data.admissionType,
      data.admissionDate,
    ];

    await upsertStudentChildRecord(runner, 'student_admissions', data.studentId, cols, vals, {
      preserveExistingOnUpdate: data.preserveExistingOnUpdate ?? true,
      insertOnlyExtras: { status: 'ACTIVE' },
    });
  }

  async updateStudentPhoto(tenantSlug: string, id: string, photoUrl: string) {
    let slug = await this.resolveTenantSlug(tenantSlug);
    if (!slug || slug === 'all') {
      const colleges = await this.dataSource.query(`SELECT slug FROM public.tenants WHERE is_active = true`).catch(() => []);
      for (const col of colleges) {
        if (!col.slug) continue;
        const found = await this.tenantSchemaService
          .queryInTenant(col.slug, `SELECT id FROM students WHERE id = $1`, [id])
          .catch(() => []);
        if (found.length > 0) {
          slug = col.slug;
          break;
        }
      }
    }
    if (!slug || slug === 'all') throw new NotFoundException('Tenant not resolved for student photo update');

    const cleanPhoto = String(photoUrl ?? '').trim() || null;
    await this.tenantSchemaService.ensureLatestSchema(slug);
    const runner = await this.tenantSchemaService.getTenantRunner(slug);
    await runner.startTransaction();
    try {
      const existing = await runner.query(`SELECT id FROM students WHERE id = $1`, [id]);
      if (!existing.length) throw new NotFoundException('Student not found');

      await runner.query(`UPDATE students SET photo_url = $1, updated_at = NOW() WHERE id = $2`, [cleanPhoto, id]);
      await runInSavepoint(runner, 'sp_photo_doc', () =>
        upsertStudentChildRecord(runner, 'student_documents', id, ['passport_photo_url'], [cleanPhoto]),
      );

      if (cleanPhoto) {
        await runInSavepoint(runner, 'sp_photo_chat', () =>
          runner.query(
            `UPDATE chat_group_members
             SET avatar_url = $1
             WHERE user_id::text = (SELECT user_id::text FROM students WHERE id = $2 LIMIT 1)
                OR user_id::text = (SELECT registration_no::text FROM students WHERE id = $2 LIMIT 1)
                OR user_id::text = (SELECT rollno::text FROM students WHERE id = $2 LIMIT 1)`,
            [cleanPhoto, id],
          ),
        );
      }
      await runner.commitTransaction();
      return { success: true, id, photoUrl: cleanPhoto || '' };
    } catch (err) {
      await runner.rollbackTransaction();
      throw err;
    } finally {
      await runner.release();
    }
  }

  async bulkCreateStudents(tenantSlug: string, dto: BulkCreateStudentsDto) {
    const rawList = Array.isArray(dto.students) ? dto.students : [];
    if (!rawList.length) {
      throw new BadRequestException('No student records provided in payload');
    }

    const results = {
      success: true,
      total: rawList.length,
      createdCount: 0,
      updatedCount: 0,
      failedCount: 0,
      created: [] as any[],
      failed: [] as any[],
    };

    const tenantCache = new Map<
      string,
      {
        lookup: Awaited<ReturnType<typeof loadTenantMasterLookup>>;
        colTypes: Awaited<ReturnType<typeof getStudentTableColumnTypes>>;
      }
    >();

    for (let index = 0; index < rawList.length; index++) {
      const row = rawList[index];
      const explicitTenant = tenantSlug && tenantSlug !== 'all' ? tenantSlug : '';
      const rawCollege =
        explicitTenant ||
        row.collegeSlug ||
        row.college_slug ||
        row.collegeId ||
        row.college_id ||
        row.collegeCode ||
        row.colg_cd ||
        '';
      const slug = await this.resolveTenantSlug(rawCollege);
      if (!slug || slug === 'all') {
        results.failed.push({
          row: index + 1,
          name: row.name || `${row.firstName || ''} ${row.lastName || ''}`.trim(),
          registrationNo: row.registrationNo || row.registration_no || '',
          rollno: row.rollno || row.roll_no || row.rollNo || '',
          error: 'Could not resolve valid tenant college',
        });
        results.failedCount++;
        continue;
      }

      if (!tenantCache.has(slug)) {
        await this.tenantSchemaService.ensureLatestSchema(slug);
        const [lookup, colTypes] = await Promise.all([
          loadTenantMasterLookup(this.dataSource, slug),
          getStudentTableColumnTypes(this.dataSource, slug),
        ]);
        tenantCache.set(slug, { lookup, colTypes });
      }
      const { lookup, colTypes } = tenantCache.get(slug)!;

      const runner = await this.tenantSchemaService.getTenantRunner(slug);
      await runner.startTransaction();

      try {
        const rollNo = String(row.rollno || row.roll_no || row.rollNo || '').trim() || null;
        let regNo = String(row.registration_no || row.registrationNo || row.regNo || '').trim();
        const firstName = String(row.firstName || row.first_name || '').trim();
        const middleName = String(row.middleName || row.middle_name || '').trim();
        const lastName = String(row.lastName || row.last_name || '').trim();
        let name = String(row.name || '').trim();
        if (!name && (firstName || middleName || lastName)) {
          name = [firstName, middleName, lastName].filter(Boolean).join(' ').trim();
        }
        if (!name) {
          name = regNo ? `Student ${regNo}` : rollNo ? `Student ${rollNo}` : `Student ${index + 1}`;
        }

        const rawEmail = String(row.emailId || row.email || row.emailAddress || row.email_address || '')
          .trim()
          .toLowerCase();
        const phone =
          String(row.mobileNumber || row.mobileNo || row.mobile_no || row.phone || row.mobile_number || '').trim() || null;
        const bloodGroup = String(row.bloodGroup || row.blood_group || '').trim() || null;
        const gender = String(row.gender || 'Male').trim() || 'Male';
        const rawDob = row.dob || row.dateOfBirth || row.date_of_birth || null;
        const parsedDob = rawDob ? new Date(rawDob) : null;
        const safeAdmDate = parsedDob && !isNaN(parsedDob.getTime()) ? parsedDob : new Date();

        const rawCourseCd = String(row.courseCode || row.course_code || row.courseId || row.course_cd || '').trim();
        const rawBranchCd = String(row.branchCode || row.branch_code || row.branchId || row.branch_cd || '').trim();
        const rawBatchStr = String(row.batchCode || row.batch_code || row.batchId || row.batch_cd || row.batch_year || '').trim();
        const rawColgCode = String(row.collegeCode || row.college_code || row.colg_cd || row.collegeId || '').trim();

        const courseObj = lookup.findCourse(rawCourseCd);
        const courseCd = String(courseObj?.course_cd || courseObj?.code || rawCourseCd || lookup.resolvedCourseCode).trim();
        const courseCodeDisplay = String(courseObj?.name || courseCd).trim();
        const branchObj = lookup.findBranch(rawBranchCd, courseCd);
        const branchCd = String(branchObj?.branch_cd || branchObj?.code || rawBranchCd || lookup.resolvedBranchCode).trim();
        const branchCodeDisplay = String(branchObj?.code || branchCd).trim();
        const branchName = String(branchObj?.name || (branchCd ? `Branch ${branchCd}` : 'Core Branch')).trim();
        const batchObj = lookup.findBatch(rawBatchStr, courseCd);
        const batchCd = String(batchObj?.batch_cd || batchObj?.code || rawBatchStr || lookup.resolvedBatchCode).trim();

        const matchBatchYear =
          String(batchObj?.year || '').match(/20\d\d/) ||
          String(batchObj?.name || '').match(/20\d\d/) ||
          rawBatchStr.match(/20\d\d/);
        const cleanBatchYear = matchBatchYear ? matchBatchYear[0] : String(new Date().getFullYear());
        const cleanBatchCode = `${cleanBatchYear} Batch`;

        const sessionObj = lookup.findSession(row.academicSession || row.sessionId, cleanBatchYear);
        const derivedSessionName =
          String(row.academicSession || '').trim() ||
          (sessionObj?.name
            ? String(sessionObj.name).replace(/\s*Academic Session$/i, '').trim()
            : `${cleanBatchYear}-${Number(cleanBatchYear) + 1}`);
        const resolvedSessionId = coerceForColumn(
          row.sessionId || sessionObj?.session_cd || sessionObj?.code || batchCd,
          colTypes.student_admissions?.session_id,
          sessionObj?.id,
        );

        const residency = normalizeResidencyValue(
          row.residencyType || row.residency_type || row.residency || row.residencyCode,
        );
        const courseTitleUpper = `${courseObj?.name || ''} ${courseObj?.academic_system || ''}`.toUpperCase();
        const rowIsMedical =
          courseTitleUpper.includes('MBBS') ||
          courseTitleUpper.includes('MD') ||
          courseTitleUpper.includes('MS') ||
          courseTitleUpper.includes('PHASE') ||
          lookup.isMedicalCourse;
        const academicMode = normalizeAcademicMode(
          row.mode || row.professionalPhase || row.professional_phase || row.academicMode,
          rowIsMedical,
        );
        const matchedPhase = lookup.phases.find(
          (p: any) =>
            String(p.name || '').trim().toLowerCase() === academicMode.professionalPhase.toLowerCase() &&
            (!p.course_cd || String(p.course_cd) === courseCd),
        );
        const resolvedProfId = String(row.professionalId || matchedPhase?.id || (academicMode.mode.toLowerCase().includes('phase') ? 'phase' : 'semester')).trim();

        const collegeName = String(row.collegeName || row.college_name || lookup.resolvedCollegeName).trim();
        const photoUrl = row.photoUrl || row.photo_url || null;

        if (!regNo) {
          regNo = await this.generateNextRegistrationNo(slug, cleanBatchYear);
        }

        // Look up existing student strictly by registration_no when provided; only fall back to rollno if regNo was blank
        const hasExplicitReg = Boolean(String(row.registration_no || row.registrationNo || row.regNo || '').trim());
        const existRows = hasExplicitReg
          ? await runner.query(`SELECT id, user_id FROM students WHERE registration_no = $1 LIMIT 1`, [regNo])
          : await runner.query(
              `SELECT id, user_id FROM students
               WHERE (NULLIF($1, '') IS NOT NULL AND registration_no = $1)
                  OR (NULLIF($2, '') IS NOT NULL AND rollno = $2)
               LIMIT 1`,
              [regNo, rollNo || ''],
            );

        if (rollNo) {
          const dupRoll = await runner.query(
            `SELECT id, registration_no, name FROM students WHERE rollno = $1 LIMIT 1`,
            [rollNo],
          );
          if (dupRoll.length > 0 && (!existRows.length || String(dupRoll[0].id) !== String(existRows[0].id))) {
            throw new ConflictException(
              `Roll No "${rollNo}" already belongs to another student (${dupRoll[0].name || dupRoll[0].registration_no}).`,
            );
          }
        }

        let studentId: string;
        let isUpdate = false;
        let existingUserId: string | null = existRows[0]?.user_id || null;

        const studentEmail = rawEmail || `${regNo.toLowerCase().replace(/[^a-z0-9._-]/g, '')}@${slug}.mederp.app`;
        const initialPassword = String(regNo || rollNo || '').trim() || 'Student@123';

        if (!existingUserId) {
          const emailUsers = await runner.query(
            `SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
            [studentEmail],
          );
          if (emailUsers.length > 0) {
            const linkedOther = await runner.query(
              `SELECT id FROM students WHERE user_id::text = $1::text AND registration_no <> $2 LIMIT 1`,
              [emailUsers[0].id, regNo],
            );
            if (linkedOther.length > 0 && rawEmail) {
              throw new ConflictException(`Email "${rawEmail}" already belongs to another student.`);
            }
            existingUserId = emailUsers[0].id;
            await runner.query(`UPDATE users SET is_active = true WHERE id::text = $1::text`, [existingUserId]);
          } else {
            const defaultHash = await bcrypt.hash(initialPassword, 12);
            const userRows = await runner.query(
              `INSERT INTO users (email, password_hash, role, onboarding_completed, must_change_password)
               VALUES ($1, $2, 'STUDENT', true, true)
               RETURNING id`,
              [studentEmail, defaultHash],
            );
            existingUserId = userRows[0]?.id || null;
          }
        } else if (rawEmail) {
          await runInSavepoint(runner, 'sp_bulk_user_email', () =>
            runner.query(
              `UPDATE users SET email = $1, updated_at = NOW() WHERE id::text = $2::text`,
              [rawEmail, existingUserId],
            ),
          );
        }

        const coercedBranchForStudents = coerceForColumn(branchCd, colTypes.students?.branch_id, branchObj?.id);
        const coercedDeptForStudents = coerceForColumn(branchCd, colTypes.students?.department_id, branchObj?.id);
        const coercedBatchForStudents = coerceForColumn(batchCd, colTypes.students?.batch_id, batchObj?.id);
        const coercedAdmYear = coerceForColumn(cleanBatchYear, colTypes.students?.admission_year);

        if (existRows.length > 0) {
          studentId = existRows[0].id;
          isUpdate = true;
          await runner.query(
            `UPDATE students
             SET name = $1,
                 rollno = COALESCE($2, rollno),
                 phone = COALESCE($3, phone),
                 mobile_number = COALESCE($4, mobile_number),
                 blood_group = COALESCE($5, blood_group),
                 photo_url = COALESCE($6, photo_url),
                 course_cd = $7,
                 batch_cd = $8,
                 branch_id = COALESCE($9, branch_id),
                 department_id = COALESCE($10, department_id),
                 batch_id = COALESCE($11, batch_id),
                 admission_year = COALESCE($12, admission_year),
                 gender = COALESCE($13, gender),
                 is_active = true,
                 updated_at = NOW()
             WHERE id = $14`,
            [
              name,
              rollNo,
              phone,
              phone,
              bloodGroup,
              photoUrl,
              courseCd,
              cleanBatchYear || batchCd,
              coercedBranchForStudents,
              coercedDeptForStudents,
              coercedBatchForStudents,
              coercedAdmYear,
              gender,
              studentId,
            ],
          );
        } else {
          const insertStudent = await runner.query(
            `INSERT INTO students (
               user_id, name, rollno, registration_no, is_active, phone, mobile_number, blood_group, photo_url,
               course_cd, batch_cd, branch_id, department_id, batch_id, admission_year, gender
             ) VALUES ($1, $2, $3, $4, true, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) RETURNING id`,
            [
              existingUserId || null,
              name,
              rollNo,
              regNo,
              phone,
              phone,
              bloodGroup,
              photoUrl,
              courseCd,
              cleanBatchYear || batchCd,
              coercedBranchForStudents,
              coercedDeptForStudents,
              coercedBatchForStudents,
              coercedAdmYear,
              gender,
            ],
          );
          studentId = insertStudent[0].id;
        }

        await this.upsertStudentAdmissions(runner, colTypes.student_admissions || {}, {
          studentId,
          collegeId: coerceForColumn(
            rawColgCode || lookup.resolvedCollegeCode,
            colTypes.student_admissions?.college_id,
            lookup.matchCollege?.id || lookup.tenant?.id,
          ),
          collegeName,
          courseId: coerceForColumn(courseCd, colTypes.student_admissions?.course_id, courseObj?.id),
          courseCode: courseCodeDisplay,
          professionalId: coerceForColumn(
            resolvedProfId,
            colTypes.student_admissions?.professional_id,
            matchedPhase?.id,
          ),
          professionalPhase: academicMode.professionalPhase,
          sessionId: resolvedSessionId,
          academicSession: derivedSessionName,
          batchId: coerceForColumn(batchCd, colTypes.student_admissions?.batch_id, batchObj?.id),
          batchCode: cleanBatchCode,
          branchId: coerceForColumn(branchCd, colTypes.student_admissions?.branch_id, branchObj?.id),
          branchCode: branchCodeDisplay,
          branchName,
          residencyType: residency.label,
          admissionType: row.admissionType || 'Regular Admission',
          admissionDate: safeAdmDate,
        });

        const fatherName = row.fatherName || row.father_name || null;
        const fatherMobile = row.fatherMobile || row.father_mobile || null;
        const motherName = row.motherName || row.mother_name || null;
        if (fatherName || motherName || fatherMobile) {
          await runInSavepoint(runner, 'sp_bulk_parents', () =>
            upsertStudentChildRecord(
              runner,
              'student_parents',
              studentId,
              ['father_name', 'father_mobile', 'mother_name'],
              [fatherName, fatherMobile, motherName],
              { preserveExistingOnUpdate: true },
            ),
          );
        }

        const address1 = row.address || row.permanentAddress || row.permanent_address || row.permanent_address_1 || null;
        const city = row.city || row.permanentCity || row.permanent_city || null;
        const state = row.state || row.permanentState || row.permanent_state || null;
        const pincode = row.pincode || row.permanentPincode || row.permanent_pincode || null;
        if (address1 || city || state || pincode) {
          await runInSavepoint(runner, 'sp_bulk_addr', () =>
            upsertStudentChildRecord(
              runner,
              'student_addresses',
              studentId,
              ['permanent_address_1', 'permanent_city', 'permanent_state', 'permanent_pincode'],
              [address1, city, state, pincode],
              { preserveExistingOnUpdate: true, insertOnlyExtras: { same_as_permanent: true } },
            ),
          );
        }

        if (photoUrl) {
          await runInSavepoint(runner, 'sp_bulk_docs', () =>
            upsertStudentChildRecord(
              runner,
              'student_documents',
              studentId,
              ['passport_photo_url'],
              [photoUrl],
              { preserveExistingOnUpdate: true },
            ),
          );
        }

        await runner.commitTransaction();

        if (isUpdate) {
          results.updatedCount++;
        } else {
          results.createdCount++;
        }
        results.created.push({
          id: studentId,
          rollno: rollNo,
          registration_no: regNo,
          name,
          course_cd: courseCd,
          branch_cd: branchCd,
          batch_cd: batchCd,
        });
      } catch (err: any) {
        await runner.rollbackTransaction();
        this.logger.error(`[StudentMaster] Bulk row ${index + 1} failed: ${err.message}`);
        results.failed.push({
          row: index + 1,
          name: row.name || `${row.firstName || ''} ${row.lastName || ''}`.trim(),
          registrationNo: row.registrationNo || row.registration_no || '',
          rollno: row.rollno || row.roll_no || row.rollNo || '',
          error: err.message,
        });
        results.failedCount++;
      } finally {
        await runner.release();
      }
    }

    return results;
  }

  async generateImportTemplate(
    tenantSlug: string,
    query: StudentImportCohortDefaults = {},
  ): Promise<{ buffer: Buffer; filename: string }> {
    const slug = (await this.resolveTenantSlug(tenantSlug)) || 'team-university';
    await this.tenantSchemaService.ensureLatestSchema(slug).catch(() => { });
    return generateStyledStudentImportExcel(this.dataSource, slug, query);
  }

  async previewImportSpreadsheet(tenantSlug: string, body: any) {
    if (!body?.fileBase64) {
      throw new BadRequestException('No Excel/CSV file data provided.');
    }
    const slug = (await this.resolveTenantSlug(tenantSlug)) || 'team-university';
    const lookup = await loadTenantMasterLookup(this.dataSource, slug, {
      collegeCode: body.collegeCode,
      courseCode: body.courseCode,
      branchCode: body.branchCode,
      batchCode: body.batchCode,
    });
    const parsed = parseStudentImportSpreadsheet(
      body.fileBase64,
      {
        collegeCode: body.collegeCode || lookup.resolvedCollegeCode,
        courseCode: body.courseCode || lookup.resolvedCourseCode,
        branchCode: body.branchCode || lookup.resolvedBranchCode,
        batchCode: body.batchCode || lookup.resolvedBatchCode,
      },
      lookup.isMedicalCourse,
    );
    return {
      success: true,
      defaults: {
        collegeCode: body.collegeCode || lookup.resolvedCollegeCode,
        courseCode: body.courseCode || lookup.resolvedCourseCode,
        branchCode: body.branchCode || lookup.resolvedBranchCode,
        batchCode: body.batchCode || lookup.resolvedBatchCode,
      },
      ...parsed,
    };
  }
}

