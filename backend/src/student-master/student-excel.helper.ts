import * as XLSX from 'xlsx';
import * as ExcelJS from 'exceljs';
import { DataSource } from 'typeorm';

export interface StudentImportCohortDefaults {
  collegeCode?: string;
  collegeName?: string;
  courseCode?: string;
  courseName?: string;
  branchCode?: string;
  branchName?: string;
  batchCode?: string;
  batchName?: string;
}

export interface ParsedStudentImportRow {
  rowNum: number;
  sNo: number;
  collegeCode: string;
  courseCode: string;
  branchCode: string;
  batchCode: string;
  hasExplicitCollege: boolean;
  hasExplicitCourse: boolean;
  hasExplicitBranch: boolean;
  hasExplicitBatch: boolean;
  registrationNo: string;
  rollNo: string;
  firstName: string;
  middleName: string;
  lastName: string;
  name: string;
  mobileNumber: string;
  emailAddress: string;
  residencyCode: 'H' | 'D' | 'R';
  residencyType: 'Hosteller' | 'Day Scholar' | 'Resident';
  mode: string;
  professionalPhase: string;
  isValid: boolean;
  validationError?: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidUuid(value: any): boolean {
  return UUID_REGEX.test(String(value || '').trim());
}

/**
 * Normalizes Residency input (`H`, `D`, `Hosteller`, `Day Scholar`, `Resident`)
 * into canonical label + compact `(H/D)` code.
 */
export function normalizeResidencyValue(raw: any): {
  code: 'H' | 'D' | 'R';
  label: 'Hosteller' | 'Day Scholar' | 'Resident';
} {
  const clean = String(raw ?? '').trim().toLowerCase();
  if (!clean || clean === 'd' || clean === 'ds' || clean.includes('day') || clean.includes('non')) {
    return { code: 'D', label: 'Day Scholar' };
  }
  if (clean === 'h' || clean.includes('hostel')) {
    return { code: 'H', label: 'Hosteller' };
  }
  if (clean === 'r' || clean.includes('resid')) {
    return { code: 'R', label: 'Resident' };
  }
  return { code: 'D', label: 'Day Scholar' };
}

/**
 * Normalizes Mode input (`Semester`, `Phase`, or explicit phase/semester name).
 */
export function normalizeAcademicMode(raw: any, isMedicalCourse = false): {
  mode: string;
  professionalPhase: string;
} {
  const clean = String(raw ?? '').trim();
  const low = clean.toLowerCase();
  if (!clean) {
    return isMedicalCourse
      ? { mode: 'Phase', professionalPhase: '1st Professional MBBS (Phase I)' }
      : { mode: 'Semester', professionalPhase: 'Semester 1 (1st Year)' };
  }
  if (low === 'p' || low === 'phase') {
    return { mode: 'Phase', professionalPhase: '1st Professional MBBS (Phase I)' };
  }
  if (low === 's' || low === 'sem' || low === 'semester') {
    return { mode: 'Semester', professionalPhase: 'Semester 1 (1st Year)' };
  }
  return {
    mode: clean,
    professionalPhase: clean,
  };
}

/**
 * Queries real column data types for `students` and `student_admissions` in a tenant schema
 * so UUID-typed schemas (e.g. `rmribar`) never receive plain code strings like `'1'` in UUID columns.
 */
export async function getStudentTableColumnTypes(
  ds: DataSource,
  schemaOrSlug: string,
): Promise<Record<string, Record<string, string>>> {
  const clean = String(schemaOrSlug || '').trim();
  const schema = clean.startsWith('tenant_') ? clean : `tenant_${clean}`;
  const rows: Array<{ table_name: string; column_name: string; data_type: string }> = await ds
    .query(
      `SELECT table_name, column_name, data_type
       FROM information_schema.columns
       WHERE table_schema = $1 AND table_name IN ('students', 'student_admissions', 'users')`,
      [schema],
    )
    .catch(() => []);

  const result: Record<string, Record<string, string>> = {
    students: {},
    student_admissions: {},
    users: {},
  };
  for (const r of rows) {
    if (!result[r.table_name]) result[r.table_name] = {};
    result[r.table_name][r.column_name] = String(r.data_type || '').toLowerCase();
  }
  return result;
}

/**
 * Ensures a value satisfies PostgreSQL column type (`uuid`, `integer`, or string).
 */
export function coerceForColumn(value: any, dataType?: string, uuidFallback?: string | null): any {
  const raw = value === undefined || value === null ? '' : String(value).trim();
  if (!dataType) return raw || null;

  if (dataType === 'uuid') {
    if (isValidUuid(raw)) return raw;
    if (uuidFallback && isValidUuid(uuidFallback)) return uuidFallback;
    return null;
  }

  if (dataType === 'integer' || dataType === 'bigint' || dataType === 'smallint') {
    const match = raw.match(/\d+/);
    return match ? parseInt(match[0], 10) : null;
  }

  return raw || null;
}

/**
 * Resolves tenant-scoped master metadata safely across any tenant schema (SRMS or non-SRMS SaaS).
 */
export async function loadTenantMasterLookup(
  ds: DataSource,
  slug: string,
  defaults: StudentImportCohortDefaults = {},
) {
  const schema = `tenant_${slug}`;

  const [tenantRows, schemaColleges, courses, branches, rawBatches, phases, sessions] = await Promise.all([
    ds
      .query(`SELECT id, code, name, slug FROM public.tenants WHERE LOWER(slug) = LOWER($1) LIMIT 1`, [slug])
      .catch(() => []),
    ds
      .query(`SELECT id, code, colg_cd, name, slug FROM "${schema}".colleges WHERE COALESCE(is_active, true) = true ORDER BY name ASC`)
      .catch(() => []),
    ds
      .query(`SELECT id, code, course_cd, name, academic_system, course_type FROM "${schema}".courses WHERE COALESCE(is_active, true) = true ORDER BY name ASC`)
      .catch(() => []),
    ds
      .query(`SELECT id, code, branch_cd, name, course_cd FROM "${schema}".departments WHERE COALESCE(is_active, true) = true ORDER BY name ASC`)
      .catch(() => []),
    ds
      .query(`SELECT id, code, batch_cd, name, year, course_cd, department_id FROM "${schema}".batches WHERE COALESCE(is_active, true) = true ORDER BY year DESC, code ASC`)
      .catch(() =>
        ds
          .query(`SELECT id, code, year, course_cd, department_id FROM "${schema}".batches WHERE COALESCE(is_active, true) = true ORDER BY year DESC, code ASC`)
          .catch(() => []),
      ),
    ds
      .query(`SELECT id, name, course_cd, phase_order, academic_system FROM "${schema}".professional_phases WHERE COALESCE(is_active, true) = true ORDER BY phase_order ASC`)
      .catch(() => []),
    ds
      .query(`SELECT id, code, session_cd, name, is_current, start_date FROM "${schema}".academic_sessions WHERE COALESCE(is_active, true) = true ORDER BY start_date DESC, name DESC`)
      .catch(() => []),
  ]);

  const tenant = tenantRows[0] || { id: null, code: slug, name: slug.toUpperCase(), slug };

  const matchCollege = (() => {
    const target = String(defaults.collegeCode || '').trim().toLowerCase();
    if (target) {
      const hit = schemaColleges.find(
        (c: any) =>
          String(c.colg_cd || '').trim().toLowerCase() === target ||
          String(c.code || '').trim().toLowerCase() === target ||
          String(c.slug || '').trim().toLowerCase() === target ||
          String(c.id || '').trim().toLowerCase() === target,
      );
      if (hit) return hit;
    }
    return schemaColleges[0] || null;
  })();

  const resolvedCollegeCode = String(
    defaults.collegeCode || matchCollege?.colg_cd || matchCollege?.code || tenant.code || slug,
  ).trim();
  const resolvedCollegeName = String(
    defaults.collegeName || matchCollege?.name || tenant.name || slug.toUpperCase(),
  ).trim();

  const findCourse = (rawCourse?: string) => {
    const q = String(rawCourse || '').trim().toLowerCase();
    if (!q) return courses[0] || null;
    return (
      courses.find(
        (c: any) =>
          String(c.course_cd || '').trim().toLowerCase() === q ||
          String(c.code || '').trim().toLowerCase() === q ||
          String(c.id || '').trim().toLowerCase() === q ||
          String(c.name || '').trim().toLowerCase() === q,
      ) || null
    );
  };

  const findBranch = (rawBranch?: string, rawCourse?: string) => {
    const q = String(rawBranch || '').trim().toLowerCase();
    const crsQ = String(rawCourse || '').trim().toLowerCase();
    const pool = crsQ
      ? branches.filter((b: any) => !b.course_cd || String(b.course_cd).trim().toLowerCase() === crsQ)
      : branches;
    const searchPool = pool.length > 0 ? pool : branches;
    if (!q) return searchPool[0] || null;
    return (
      searchPool.find(
        (b: any) =>
          String(b.branch_cd || '').trim().toLowerCase() === q ||
          String(b.code || '').trim().toLowerCase() === q ||
          String(b.id || '').trim().toLowerCase() === q ||
          String(b.name || '').trim().toLowerCase() === q,
      ) ||
      branches.find(
        (b: any) =>
          String(b.branch_cd || '').trim().toLowerCase() === q ||
          String(b.code || '').trim().toLowerCase() === q ||
          String(b.id || '').trim().toLowerCase() === q,
      ) ||
      null
    );
  };

  const findBatch = (rawBatch?: string, rawCourse?: string) => {
    const q = String(rawBatch || '').trim().toLowerCase();
    const yMatch = q.match(/20\d\d/)?.[0] || '';
    const crsQ = String(rawCourse || '').trim().toLowerCase();
    const pool = crsQ
      ? rawBatches.filter((b: any) => !b.course_cd || String(b.course_cd).trim().toLowerCase() === crsQ)
      : rawBatches;
    const searchPool = pool.length > 0 ? pool : rawBatches;
    if (!q) return searchPool[0] || null;
    return (
      searchPool.find(
        (b: any) =>
          String(b.batch_cd || '').trim().toLowerCase() === q ||
          String(b.code || '').trim().toLowerCase() === q ||
          String(b.id || '').trim().toLowerCase() === q ||
          String(b.year || '').trim().toLowerCase() === q ||
          String(b.name || '').trim().toLowerCase() === q ||
          (yMatch && String(b.year || '').trim() === yMatch),
      ) ||
      rawBatches.find(
        (b: any) =>
          String(b.batch_cd || '').trim().toLowerCase() === q ||
          String(b.code || '').trim().toLowerCase() === q ||
          String(b.id || '').trim().toLowerCase() === q ||
          String(b.year || '').trim().toLowerCase() === q ||
          (yMatch && String(b.year || '').trim() === yMatch),
      ) ||
      null
    );
  };

  const findSession = (rawSession?: string, batchYear?: string) => {
    const q = String(rawSession || '').trim().toLowerCase();
    if (q) {
      const exact = sessions.find(
        (s: any) =>
          String(s.session_cd || '').trim().toLowerCase() === q ||
          String(s.code || '').trim().toLowerCase() === q ||
          String(s.id || '').trim().toLowerCase() === q ||
          String(s.name || '').trim().toLowerCase() === q ||
          String(s.name || '').trim().toLowerCase().startsWith(q),
      );
      if (exact) return exact;
    }
    const cleanYear = String(batchYear || '').match(/20\d\d/)?.[0] || '';
    if (cleanYear) {
      const pair = `${cleanYear}-${Number(cleanYear) + 1}`;
      const byYear = sessions.find(
        (s: any) =>
          String(s.name || '').includes(pair) ||
          String(s.name || '').startsWith(cleanYear),
      );
      if (byYear) return byYear;
    }
    return sessions.find((s: any) => s.is_current) || sessions[0] || null;
  };

  const activeCourse = findCourse(defaults.courseCode);
  const resolvedCourseCode = String(
    defaults.courseCode || activeCourse?.course_cd || activeCourse?.code || '1',
  ).trim();
  const resolvedCourseName = String(
    defaults.courseName || activeCourse?.name || `Course ${resolvedCourseCode}`,
  ).trim();

  const activeBranch = findBranch(defaults.branchCode, resolvedCourseCode);
  const resolvedBranchCode = String(
    defaults.branchCode || activeBranch?.branch_cd || activeBranch?.code || '1',
  ).trim();
  const resolvedBranchName = String(
    defaults.branchName || activeBranch?.name || 'Core Branch',
  ).trim();

  const activeBatch = findBatch(defaults.batchCode, resolvedCourseCode);
  const resolvedBatchCode = String(
    defaults.batchCode || activeBatch?.batch_cd || activeBatch?.code || activeBatch?.year || String(new Date().getFullYear()),
  ).trim();
  const resolvedBatchName = String(
    defaults.batchName || activeBatch?.name || (activeBatch?.year ? `Batch ${activeBatch.year}` : resolvedBatchCode),
  ).trim();

  const courseNameUpper = `${resolvedCourseName} ${activeCourse?.academic_system || ''}`.toUpperCase();
  const isMedicalCourse =
    courseNameUpper.includes('MBBS') ||
    courseNameUpper.includes('MD') ||
    courseNameUpper.includes('MS') ||
    courseNameUpper.includes('PHASE') ||
    phases.some((p: any) => String(p.academic_system || '').toUpperCase() === 'PHASE');

  return {
    tenant,
    matchCollege,
    courses,
    branches,
    batches: rawBatches,
    phases,
    sessions,
    resolvedCollegeCode,
    resolvedCollegeName,
    resolvedCourseCode,
    resolvedCourseName,
    resolvedBranchCode,
    resolvedBranchName,
    resolvedBatchCode,
    resolvedBatchName,
    isMedicalCourse,
    findCourse,
    findBranch,
    findBatch,
    findSession,
  };
}

/**
 * Generates a styled Excel (.xlsx) workbook for Student Bulk Import with cascading cohort columns
 * (`S.No`, `CollegeCode`, `CourseCode`, `BranchCode`, `BatchCode`, `Registration No`, ...).
 */
export async function generateStyledStudentImportExcel(
  ds: DataSource,
  slug: string,
  defaults: StudentImportCohortDefaults = {},
): Promise<{ buffer: Buffer; filename: string }> {
  const ctx = await loadTenantMasterLookup(ds, slug, defaults);

  const wb = new ExcelJS.Workbook();
  wb.creator = 'UniCampus ERP';
  wb.created = new Date();

  const ws = wb.addWorksheet('Students_Import', {
    views: [{ state: 'frozen', ySplit: 3 }],
  });

  const whiteBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFFFFFFF' } },
    left: { style: 'thin', color: { argb: 'FFFFFFFF' } },
    bottom: { style: 'thin', color: { argb: 'FFFFFFFF' } },
    right: { style: 'thin', color: { argb: 'FFFFFFFF' } },
  };
  const gridBorder: Partial<ExcelJS.Borders> = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
  };

  const columns: Array<{ key: string; header: string; width: number; groupFill: string; colFill: string; isText?: boolean }> = [
    { key: 'sno', header: 'S.No', width: 8, groupFill: 'FF231C5C', colFill: 'FF2D2575' },
    { key: 'collegeCode', header: 'CollegeCode', width: 15, groupFill: 'FFF36C21', colFill: 'FFEA580C', isText: true },
    { key: 'courseCode', header: 'CourseCode', width: 15, groupFill: 'FFF36C21', colFill: 'FFEA580C', isText: true },
    { key: 'branchCode', header: 'BranchCode', width: 15, groupFill: 'FFF36C21', colFill: 'FFEA580C', isText: true },
    { key: 'batchCode', header: 'BatchCode', width: 14, groupFill: 'FFF36C21', colFill: 'FFEA580C', isText: true },
    { key: 'registrationNo', header: 'Registration No', width: 20, groupFill: 'FF5B4BFF', colFill: 'FF4F46E5', isText: true },
    { key: 'rollNo', header: 'Roll No (Optional)', width: 22, groupFill: 'FF5B4BFF', colFill: 'FF4F46E5', isText: true },
    { key: 'firstName', header: 'First Name', width: 18, groupFill: 'FF0D9488', colFill: 'FF0F766E' },
    { key: 'middleName', header: 'Middle Name', width: 16, groupFill: 'FF0D9488', colFill: 'FF0F766E' },
    { key: 'lastName', header: 'Last Name', width: 18, groupFill: 'FF0D9488', colFill: 'FF0F766E' },
    { key: 'mobileNo', header: 'Mobile No', width: 17, groupFill: 'FF0284C7', colFill: 'FF0369A1', isText: true },
    { key: 'emailId', header: 'Email Id', width: 38, groupFill: 'FF0284C7', colFill: 'FF0369A1' },
    { key: 'residency', header: 'Residency (H/D)', width: 18, groupFill: 'FF7C3AED', colFill: 'FF6D28D9' },
    { key: 'mode', header: 'Mode (Semester/Phase)', width: 24, groupFill: 'FF7C3AED', colFill: 'FF6D28D9' },
  ];

  // Row 1: Main Course Banner
  const r1 = ws.getRow(1);
  r1.height = 34;
  const bannerCell = r1.getCell(1);
  bannerCell.value = `UNICAMPUS STUDENT IMPORT — ${ctx.resolvedCourseName} (${ctx.resolvedCourseCode})  •  College: ${ctx.resolvedCollegeName} (${ctx.resolvedCollegeCode})  |  Branch: ${ctx.resolvedBranchName} (${ctx.resolvedBranchCode})  |  Batch: ${ctx.resolvedBatchName} (${ctx.resolvedBatchCode})`;
  ws.mergeCells(1, 1, 1, columns.length);
  bannerCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D2575' } };
  bannerCell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
  bannerCell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  for (let c = 1; c <= columns.length; c++) {
    r1.getCell(c).border = whiteBorder;
  }

  // Row 2: Color-coded Section Sub-Headers
  const r2 = ws.getRow(2);
  r2.height = 20;
  const groups: Array<{ start: number; end: number; title: string; fill: string }> = [
    { start: 1, end: 1, title: '#', fill: 'FF231C5C' },
    { start: 2, end: 5, title: 'CASCADING COHORT CODES', fill: 'FFF36C21' },
    { start: 6, end: 7, title: 'IDENTIFIERS', fill: 'FF5B4BFF' },
    { start: 8, end: 10, title: 'STUDENT NAME', fill: 'FF0D9488' },
    { start: 11, end: 12, title: 'CONTACT DETAILS', fill: 'FF0284C7' },
    { start: 13, end: 14, title: 'RESIDENCY & ACADEMIC MODE', fill: 'FF7C3AED' },
  ];
  for (const g of groups) {
    const cell = r2.getCell(g.start);
    cell.value = g.title;
    if (g.end > g.start) ws.mergeCells(2, g.start, 2, g.end);
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: g.fill } };
    cell.font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    for (let c = g.start; c <= g.end; c++) {
      r2.getCell(c).border = whiteBorder;
    }
  }

  // Row 3: Exact Requested Column Headers
  const r3 = ws.getRow(3);
  r3.height = 26;
  columns.forEach((col, idx) => {
    const colNum = idx + 1;
    const cell = r3.getCell(colNum);
    cell.value = col.header;
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: col.colFill } };
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = whiteBorder;
    ws.getColumn(colNum).width = col.width;
    if (col.isText) {
      ws.getColumn(colNum).numFmt = '@';
    }
  });

  // Sample rows (Row 4 & 5) using active cascading codes + "@" text format on identifiers
  const defaultMode = ctx.isMedicalCourse ? 'Phase' : 'Semester';
  const yearTag = (ctx.resolvedBatchName.match(/20\d\d/)?.[0] || String(new Date().getFullYear()));
  const sampleRows = [
    [
      1,
      ctx.resolvedCollegeCode,
      ctx.resolvedCourseCode,
      ctx.resolvedBranchCode,
      ctx.resolvedBatchCode,
      `${yearTag}100001`,
      '',
      'Aarav',
      'Kumar',
      'Sharma',
      '9876543210',
      `aarav.sharma@${slug}.mederp.app`,
      'D',
      defaultMode,
    ],
    [
      2,
      ctx.resolvedCollegeCode,
      ctx.resolvedCourseCode,
      ctx.resolvedBranchCode,
      ctx.resolvedBatchCode,
      `${yearTag}100002`,
      '',
      'Ananya',
      '',
      'Verma',
      '9876543211',
      `ananya.verma@${slug}.mederp.app`,
      'H',
      defaultMode,
    ],
  ];

  sampleRows.forEach((vals, rIdx) => {
    const row = ws.getRow(4 + rIdx);
    row.height = 20;
    const rowBg = rIdx % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
    vals.forEach((v, cIdx) => {
      const cell = row.getCell(cIdx + 1);
      const colCfg = columns[cIdx];
      cell.value = colCfg.isText ? String(v ?? '') : v;
      if (colCfg.isText) cell.numFmt = '@';
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBg } };
      cell.font = { name: 'Calibri', size: 10, bold: cIdx <= 5, color: { argb: cIdx >= 1 && cIdx <= 4 ? 'FFEA580C' : 'FF1E293B' } };
      cell.alignment = {
        horizontal: cIdx >= 7 && cIdx <= 9 || cIdx === 11 ? 'left' : 'center',
        vertical: 'middle',
      };
      cell.border = gridBorder;
    });
  });

  // Pre-format blank entry rows 6..103 with consistent typography, alignment, @ text format & dropdown validations
  for (let r = 4; r <= 103; r++) {
    if (r >= 6) {
      const row = ws.getRow(r);
      row.height = 20;
      const rowBg = r % 2 === 1 ? 'FFF8FAFC' : 'FFFFFFFF';
      columns.forEach((colCfg, cIdx) => {
        const cell = row.getCell(cIdx + 1);
        if (colCfg.isText) cell.numFmt = '@';
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowBg } };
        cell.font = { name: 'Calibri', size: 10, bold: cIdx <= 5, color: { argb: cIdx >= 1 && cIdx <= 4 ? 'FFEA580C' : 'FF1E293B' } };
        cell.alignment = {
          horizontal: cIdx >= 7 && cIdx <= 9 || cIdx === 11 ? 'left' : 'center',
          vertical: 'middle',
        };
        cell.border = gridBorder;
      });
    }
    ws.getCell(r, 13).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"H,D,Hosteller,Day Scholar"'],
    };
    ws.getCell(r, 14).dataValidation = {
      type: 'list',
      allowBlank: true,
      formulae: ['"Semester,Phase"'],
    };
  }

  // Reference Sheets for Tenant Master Codes
  const addRefSheet = (title: string, headers: string[], dataRows: any[][]) => {
    const refWs = wb.addWorksheet(title);
    const hdr = refWs.getRow(1);
    hdr.height = 24;
    headers.forEach((h, i) => {
      const c = hdr.getCell(i + 1);
      c.value = h;
      c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2D2575' } };
      c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      c.alignment = { horizontal: 'center', vertical: 'middle' };
      refWs.getColumn(i + 1).width = i === 0 ? 18 : 34;
    });
    const finalRows = dataRows.length > 0 ? dataRows : [['1', 'Default']];
    finalRows.forEach((vals, rIdx) => {
      const r = refWs.getRow(2 + rIdx);
      vals.forEach((v, cIdx) => {
        const c = r.getCell(cIdx + 1);
        c.value = String(v ?? '');
        c.numFmt = '@';
        c.border = gridBorder;
      });
    });
  };

  addRefSheet(
    'Allowed_Courses',
    ['CourseCode', 'Course Name', 'Mode'],
    ctx.courses.map((c: any) => [c.course_cd || c.code || '', c.name || '', c.academic_system || (ctx.isMedicalCourse ? 'Phase' : 'Semester')]),
  );
  addRefSheet(
    'Allowed_Branches',
    ['BranchCode', 'Branch Name', 'CourseCode'],
    ctx.branches.map((b: any) => [b.branch_cd || b.code || b.id, b.name || '', b.course_cd || '']),
  );
  addRefSheet(
    'Allowed_Batches',
    ['BatchCode', 'Batch Name', 'Year', 'CourseCode'],
    ctx.batches.map((b: any) => [b.batch_cd || b.code || b.year || '', b.name || `Batch ${b.year || b.code}`, b.year || '', b.course_cd || '']),
  );
  addRefSheet(
    'Residency_And_Mode_Guide',
    ['Field', 'Allowed Values', 'Notes'],
    [
      ['Residency (H/D)', 'H / D / Hosteller / Day Scholar', 'H = Hosteller, D = Day Scholar'],
      ['Mode (Semester/Phase)', 'Semester / Phase', 'Use Semester for Engg/Mgmt/UG, Phase for Medical (MBBS)'],
    ],
  );

  const outBuf = await wb.xlsx.writeBuffer();
  const safeSlug = `${ctx.resolvedCourseCode || 'COURSE'}_${ctx.resolvedBranchCode || 'ALL'}_${ctx.resolvedBatchCode || 'BATCH'}`
    .replace(/[^a-zA-Z0-9_-]/g, '_');

  return {
    buffer: Buffer.from(outBuf as ArrayBuffer),
    filename: `STUDENT_IMPORT_${safeSlug}.xlsx`,
  };
}

/**
 * Parses uploaded Excel (.xlsx / .xls) or CSV spreadsheets into normalized student rows,
 * auto-detecting styled multi-row banners vs flat single-row headers.
 */
export function parseStudentImportSpreadsheet(
  fileBase64: string,
  defaults: StudentImportCohortDefaults = {},
  isMedicalCourse = false,
): { rows: ParsedStudentImportRow[]; validCount: number; invalidCount: number } {
  const cleanB64 = String(fileBase64 || '').replace(/^data:[^;]+;base64,/, '');
  const buf = Buffer.from(cleanB64, 'base64');
  const wb = XLSX.read(buf, { type: 'buffer' });
  const preferredSheet =
    wb.SheetNames.find((n) => n.toLowerCase() === 'students_import' || n.toLowerCase() === 'students_template') ||
    wb.SheetNames[0];
  if (!preferredSheet) {
    return { rows: [], validCount: 0, invalidCount: 0 };
  }

  const matrix = XLSX.utils.sheet_to_json<any[]>(wb.Sheets[preferredSheet], {
    header: 1,
    defval: '',
    raw: false,
  });

  const normKey = (v: any) => String(v ?? '').toLowerCase().trim().replace(/[^a-z0-9]/g, '');

  // Auto-detect header row among top 10 rows
  let headerRowIdx = -1;
  for (let i = 0; i < Math.min(10, matrix.length); i++) {
    const normCells = (matrix[i] || []).map(normKey).filter(Boolean);
    const hasNameOrReg =
      normCells.some((h) => h.includes('firstname') || h.includes('registrationno') || h === 'regno' || h === 'studentname');
    const hasContactOrCohort =
      normCells.some((h) => h.includes('mobileno') || h.includes('emailid') || h === 'phone' || h === 'email' || h.includes('collegecode') || h === 'coursecode');
    if (hasNameOrReg && hasContactOrCohort) {
      headerRowIdx = i;
      break;
    }
  }

  if (headerRowIdx === -1) {
    headerRowIdx = matrix.findIndex((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== ''));
  }
  if (headerRowIdx === -1 || headerRowIdx >= matrix.length - 1) {
    return { rows: [], validCount: 0, invalidCount: 0 };
  }

  const headers = (matrix[headerRowIdx] || []).map(normKey);
  const findCol = (...aliases: string[]) => {
    for (const a of aliases) {
      const idx = headers.findIndex((h) => h === a);
      if (idx !== -1) return idx;
    }
    for (const a of aliases) {
      const idx = headers.findIndex((h) => h.includes(a));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const sNoCol = findCol('sno', 'slno', 'serialno');
  const collegeCol = findCol('collegecode', 'colgcd', 'collegeid', 'colg');
  const courseCol = findCol('coursecode', 'coursecd', 'courseid');
  const branchCol = findCol('branchcode', 'branchcd', 'branchid');
  const batchCol = findCol('batchcode', 'batchcd', 'batchyear', 'batchid');
  const regCol = findCol('registrationno', 'regno', 'enrollmentno');
  const rollCol = findCol('rollnooptional', 'rollno', 'rollnumber', 'roll');
  const firstCol = findCol('firstname', 'fname');
  const midCol = findCol('middlename', 'mname');
  const lastCol = findCol('lastname', 'lname', 'surname');
  const fullNameCol = findCol('studentname', 'fullname', 'name');
  const mobileCol = findCol('mobileno', 'mobilenumber', 'phone', 'contact');
  const emailCol = findCol('emailid', 'emailaddress', 'email', 'mail');
  const residencyCol = findCol('residencyhd', 'residencytype', 'residency');
  const modeCol = findCol('modesemesterphase', 'mode', 'academicmode', 'semesterphase', 'professionalphase', 'semester');

  const dataSlice = matrix.slice(headerRowIdx + 1);
  const rows: ParsedStudentImportRow[] = [];
  const seenRegNos = new Set<string>();

  for (let idx = 0; idx < dataSlice.length; idx++) {
    const raw = dataSlice[idx] || [];
    const cell = (c: number) => (c >= 0 && c < raw.length ? String(raw[c] ?? '').trim() : '');

    const rawReg = cell(regCol);
    const rawRoll = cell(rollCol);
    const rawFirst = cell(firstCol);
    const rawMid = cell(midCol);
    const rawLast = cell(lastCol);
    const rawFull = cell(fullNameCol);
    const rawMobile = cell(mobileCol);
    const rawEmail = cell(emailCol);

    // Skip completely empty padding rows (rows 6..100)
    if (!rawReg && !rawRoll && !rawFirst && !rawLast && !rawFull && !rawMobile && !rawEmail) {
      continue;
    }

    const explicitColg = cell(collegeCol);
    const explicitCrs = cell(courseCol);
    const explicitBr = cell(branchCol);
    const explicitBat = cell(batchCol);

    let firstName = rawFirst;
    let middleName = rawMid;
    let lastName = rawLast;
    if (!firstName && rawFull) {
      const parts = rawFull.split(/\s+/).filter(Boolean);
      firstName = parts[0] || '';
      if (parts.length === 2) {
        lastName = parts[1];
      } else if (parts.length > 2) {
        middleName = parts.slice(1, -1).join(' ');
        lastName = parts[parts.length - 1];
      }
    }

    const fullName = [firstName, middleName, lastName].filter(Boolean).join(' ').trim();
    const residency = normalizeResidencyValue(cell(residencyCol));
    const academicMode = normalizeAcademicMode(cell(modeCol), isMedicalCourse);

    const errs: string[] = [];
    if (!firstName && !fullName) errs.push('First Name required');
    if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) errs.push('Invalid Email');
    if (rawReg) {
      const regUpper = rawReg.toUpperCase();
      if (seenRegNos.has(regUpper)) errs.push('Duplicate Reg No in sheet');
      seenRegNos.add(regUpper);
    }

    const parsedSNo = Number(cell(sNoCol));
    rows.push({
      rowNum: rows.length + 1,
      sNo: !Number.isNaN(parsedSNo) && parsedSNo > 0 ? parsedSNo : rows.length + 1,
      collegeCode: explicitColg || String(defaults.collegeCode || '').trim(),
      courseCode: explicitCrs || String(defaults.courseCode || '').trim(),
      branchCode: explicitBr || String(defaults.branchCode || '').trim(),
      batchCode: explicitBat || String(defaults.batchCode || '').trim(),
      hasExplicitCollege: Boolean(explicitColg),
      hasExplicitCourse: Boolean(explicitCrs),
      hasExplicitBranch: Boolean(explicitBr),
      hasExplicitBatch: Boolean(explicitBat),
      registrationNo: rawReg,
      rollNo: rawRoll,
      firstName,
      middleName,
      lastName,
      name: fullName || (rawReg ? `Student ${rawReg}` : `Student ${rows.length + 1}`),
      mobileNumber: rawMobile,
      emailAddress: rawEmail,
      residencyCode: residency.code,
      residencyType: residency.label,
      mode: academicMode.mode,
      professionalPhase: academicMode.professionalPhase,
      isValid: errs.length === 0,
      ...(errs.length > 0 ? { validationError: errs.join('; ') } : {}),
    });
  }

  const validCount = rows.filter((r) => r.isValid).length;
  return {
    rows,
    validCount,
    invalidCount: rows.length - validCount,
  };
}

/**
 * Schema-safe UPDATE-then-INSERT helper keyed by `student_id`.
 * Avoids requiring a UNIQUE/EXCLUSION constraint on `student_id` (PostgreSQL 42P10)
 * across heterogeneous/migrated tenant schemas.
 */
export async function upsertStudentChildRecord(
  runner: { query: (sql: string, params?: any[]) => Promise<any[]> },
  tableName: string,
  studentId: string,
  columns: string[],
  values: any[],
  options: {
    preserveExistingOnUpdate?: boolean;
    insertOnlyExtras?: Record<string, any>;
  } = {},
): Promise<void> {
  if (!columns.length) return;
  const preserve = Boolean(options.preserveExistingOnUpdate);
  const setClauses = columns.map((col, idx) =>
    preserve
      ? `"${col}" = COALESCE($${idx + 2}, "${tableName}"."${col}")`
      : `"${col}" = $${idx + 2}`,
  );

  const updated = await runner.query(
    `UPDATE "${tableName}" SET ${setClauses.join(', ')} WHERE student_id = $1 RETURNING student_id`,
    [studentId, ...values],
  );

  // TypeORM PostgresQueryRunner returns [rows, rowCount] for UPDATE commands
  const affectedCount =
    Array.isArray(updated) &&
    updated.length === 2 &&
    Array.isArray(updated[0]) &&
    typeof updated[1] === 'number'
      ? updated[1]
      : Array.isArray(updated)
        ? updated.length
        : 0;

  if (affectedCount === 0) {
    const extraCols = Object.keys(options.insertOnlyExtras || {});
    const extraVals = Object.values(options.insertOnlyExtras || {});
    const allCols = ['student_id', ...columns, ...extraCols];
    const allVals = [studentId, ...values, ...extraVals];
    const placeholders = allVals.map((_, idx) => `$${idx + 1}`).join(', ');
    await runner.query(
      `INSERT INTO "${tableName}" (${allCols.map((c) => `"${c}"`).join(', ')}) VALUES (${placeholders})`,
      allVals,
    );
  }
}

/**
 * Runs an optional non-critical query inside a PostgreSQL SAVEPOINT so a missing table
 * or constraint error never aborts the active transaction.
 */
export async function runInSavepoint(
  runner: { query: (sql: string, params?: any[]) => Promise<any[]> },
  spName: string,
  fn: () => Promise<any>,
): Promise<void> {
  try {
    await runner.query(`SAVEPOINT ${spName}`);
    await fn();
    await runner.query(`RELEASE SAVEPOINT ${spName}`);
  } catch {
    await runner.query(`ROLLBACK TO SAVEPOINT ${spName}`).catch(() => {});
  }
}
