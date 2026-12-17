import { Injectable, Logger } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { TenantSchemaService } from '../database/tenant-schema.service';
import { LibraryService } from '../library/library.service';
import { StudentMasterService } from '../student-master/student-master.service';
import { SrmsMasterService } from './srms-master.service';
import { isSrmsTenant, srmsPost } from './srms-http.client';
import { JwtPayload } from '../auth/strategies/jwt.strategy';
import { cleanSubjectAddInfo } from '../common/utils/student-identifier.util';

const BTECH_CSE_FACULTY_MAP: Record<
  string,
  {
    faculty_name: string;
    emp_id: string;
    designation: string;
    paper_code: string;
    sub_full_name: string;
    sub_type: string;
  }
> = {
  '88621': { faculty_name: 'ASHOK KUMAR', emp_id: '202011033', designation: 'Assistant Professor', paper_code: 'BNC501', sub_full_name: 'CONSTITUTION OF INDIA, LAW AND ENGINEERING', sub_type: 'Theory' },
  '88622': { faculty_name: 'SHOBHA BHARTI', emp_id: '202516124', designation: 'Assistant Professor', paper_code: 'BCS052', sub_full_name: 'DATA ANALYTICS', sub_type: 'Theory' },
  '88623': { faculty_name: 'ANU SAXENA', emp_id: '202213072', designation: 'Assistant Professor', paper_code: 'BCS055', sub_full_name: 'MACHINE LEARNING TECHNIQUES', sub_type: 'Theory' },
  '88624': { faculty_name: 'MEENAKSHI PATHAK', emp_id: '201910016', designation: 'Assistant Professor', paper_code: 'BCS053', sub_full_name: 'DATABASE MANAGEMENT SYSTEMS', sub_type: 'Theory' },
  '88625': { faculty_name: 'SHAHJAHAN ALI', emp_id: 'T/11/0102', designation: 'Professor', paper_code: 'BCS051', sub_full_name: 'DESIGN AND ANALYSIS OF ALGORITHMS', sub_type: 'Theory' },
  '88626': { faculty_name: 'MONA', emp_id: '202515898', designation: 'Assistant Professor', paper_code: 'BCS054', sub_full_name: 'WEB TECHNOLOGY', sub_type: 'Theory' },
  '88627': { faculty_name: 'SHAHJAHAN ALI', emp_id: 'T/11/0102', designation: 'Professor', paper_code: 'BEE051', sub_full_name: 'DIGITAL ELECTRONICS', sub_type: 'Theory' },
  '88628': { faculty_name: 'MONA', emp_id: '202515898', designation: 'Assistant Professor', paper_code: 'BCS552', sub_full_name: 'WEB TECHNOLOGY LAB', sub_type: 'Lab' },
  '88629': { faculty_name: 'MEENAKSHI PATHAK', emp_id: '201910016', designation: 'Assistant Professor', paper_code: 'BCS551', sub_full_name: 'DATABASE MANAGEMENT SYSTEMS LAB', sub_type: 'Lab' },
  '88630': { faculty_name: 'SHAHJAHAN ALI', emp_id: 'T/11/0102', designation: 'Professor', paper_code: 'BCS553', sub_full_name: 'DESIGN AND ANALYSIS OF ALGORITHMS LAB', sub_type: 'Lab' },
  '88631': { faculty_name: 'SHOBHA BHARTI', emp_id: '202516124', designation: 'Assistant Professor', paper_code: 'BCS554', sub_full_name: 'MINI PROJECT OR INTERNSHIP ASSESSMENT', sub_type: 'Lab' },
};

const BTECH_CSE_SUBJECT_LIST = [
  { sub_cd: '88621', sub_name: 'COI', paper_code: 'BNC501', faculty: 'ASHOK KUMAR', faculty_name: 'ASHOK KUMAR', faculty_emp_id: '202011033', faculty_designation: 'Assistant Professor' },
  { sub_cd: '88622', sub_name: 'DA', paper_code: 'BCS052', faculty: 'SHOBHA BHARTI', faculty_name: 'SHOBHA BHARTI', faculty_emp_id: '202516124', faculty_designation: 'Assistant Professor' },
  { sub_cd: '88623', sub_name: 'MLT', paper_code: 'BCS055', faculty: 'ANU SAXENA', faculty_name: 'ANU SAXENA', faculty_emp_id: '202213072', faculty_designation: 'Assistant Professor' },
  { sub_cd: '88624', sub_name: 'DBMS', paper_code: 'BCS053', faculty: 'MEENAKSHI PATHAK', faculty_name: 'MEENAKSHI PATHAK', faculty_emp_id: '201910016', faculty_designation: 'Assistant Professor' },
  { sub_cd: '88625', sub_name: 'DAA', paper_code: 'BCS051', faculty: 'SHAHJAHAN ALI', faculty_name: 'SHAHJAHAN ALI', faculty_emp_id: 'T/11/0102', faculty_designation: 'Professor' },
  { sub_cd: '88626', sub_name: 'WT', paper_code: 'BCS054', faculty: 'MONA', faculty_name: 'MONA', faculty_emp_id: '202515898', faculty_designation: 'Assistant Professor' },
  { sub_cd: '88627', sub_name: 'DEC', paper_code: 'BEE051', faculty: 'SHAHJAHAN ALI', faculty_name: 'SHAHJAHAN ALI', faculty_emp_id: 'T/11/0102', faculty_designation: 'Professor' },
  { sub_cd: '88628', sub_name: 'WT LAB', paper_code: 'BCS552', faculty: 'MONA', faculty_name: 'MONA', faculty_emp_id: '202515898', faculty_designation: 'Assistant Professor' },
  { sub_cd: '88629', sub_name: 'DBMS LAB', paper_code: 'BCS551', faculty: 'MEENAKSHI PATHAK', faculty_name: 'MEENAKSHI PATHAK', faculty_emp_id: '201910016', faculty_designation: 'Assistant Professor' },
  { sub_cd: '88630', sub_name: 'DAA LAB', paper_code: 'BCS553', faculty: 'SHAHJAHAN ALI', faculty_name: 'SHAHJAHAN ALI', faculty_emp_id: 'T/11/0102', faculty_designation: 'Professor' },
  { sub_cd: '88631', sub_name: 'MINI PROJECT LAB', paper_code: 'BCS554', faculty: 'SHOBHA BHARTI', faculty_name: 'SHOBHA BHARTI', faculty_emp_id: '202516124', faculty_designation: 'Assistant Professor' },
];

@Injectable()
export class SrmsOperationsService {
  private readonly logger = new Logger(SrmsOperationsService.name);
  private cachedBTechCseJson: any = null;
  private readonly syncPersistCooldown = new Map<string, number>();

  private async queryInTenantWithRetry<T = any>(
    slug: string,
    sql: string,
    params: any[] = [],
    label = 'query',
  ): Promise<T[]> {
    try {
      return await this.tenantSchemaService.queryInTenant<T>(slug, sql, params);
    } catch (err: any) {
      const msg = String(err?.message || err);
      this.logger.warn(`[Attendance:${label}] transient query error (${msg}); retrying once...`);
      await new Promise((r) => setTimeout(r, 150));
      try {
        return await this.tenantSchemaService.queryInTenant<T>(slug, sql, params);
      } catch (retryErr: any) {
        this.logger.error(`[Attendance:${label}] failed after retry: ${retryErr?.message || retryErr}`);
        throw retryErr;
      }
    }
  }

  constructor(
    private readonly tenantSchemaService: TenantSchemaService,
    private readonly srmsMasterService: SrmsMasterService,
    private readonly libraryService: LibraryService,
    private readonly studentMasterService: StudentMasterService,
  ) { }

  private normalizeDateToIso(d: any): string | null {
    if (!d) return null;
    const s = String(d).trim();
    const dmy = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
    if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    const ymd = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/);
    if (ymd) return `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
    return s;
  }

  private normalizeCohortParam(value: any): string | null {
    if (value === null || value === undefined) return null;
    const str = String(value).trim();
    if (!str || ['all', 'null', 'undefined'].includes(str.toLowerCase())) {
      return null;
    }
    return str;
  }

  private normalizeSectionFilter(rawSection: any): { normalizedCode: string | null; tokens: string[] } {
    const clean = this.normalizeCohortParam(rawSection);
    if (!clean || clean === '0') {
      return { normalizedCode: null, tokens: [] };
    }
    const upper = clean.toUpperCase();
    const sectionAliases: Record<string, { code: string; tokens: string[] }> = {
      '1': { code: '1', tokens: ['1', 'A', 'SECTION A', 'SECTION 1', 'SEC A'] },
      A: { code: '1', tokens: ['1', 'A', 'SECTION A', 'SECTION 1', 'SEC A'] },
      'SECTION A': { code: '1', tokens: ['1', 'A', 'SECTION A', 'SECTION 1', 'SEC A'] },
      'SECTION 1': { code: '1', tokens: ['1', 'A', 'SECTION A', 'SECTION 1', 'SEC A'] },
      'SEC A': { code: '1', tokens: ['1', 'A', 'SECTION A', 'SECTION 1', 'SEC A'] },
      '2': { code: '2', tokens: ['2', 'B', 'SECTION B', 'SECTION 2', 'SEC B'] },
      B: { code: '2', tokens: ['2', 'B', 'SECTION B', 'SECTION 2', 'SEC B'] },
      'SECTION B': { code: '2', tokens: ['2', 'B', 'SECTION B', 'SECTION 2', 'SEC B'] },
      'SECTION 2': { code: '2', tokens: ['2', 'B', 'SECTION B', 'SECTION 2', 'SEC B'] },
      'SEC B': { code: '2', tokens: ['2', 'B', 'SECTION B', 'SECTION 2', 'SEC B'] },
      '3': { code: '3', tokens: ['3', 'C', 'SECTION C', 'SECTION 3', 'SEC C'] },
      C: { code: '3', tokens: ['3', 'C', 'SECTION C', 'SECTION 3', 'SEC C'] },
      'SECTION C': { code: '3', tokens: ['3', 'C', 'SECTION C', 'SECTION 3', 'SEC C'] },
      'SECTION 3': { code: '3', tokens: ['3', 'C', 'SECTION C', 'SECTION 3', 'SEC C'] },
      'SEC C': { code: '3', tokens: ['3', 'C', 'SECTION C', 'SECTION 3', 'SEC C'] },
      '4': { code: '4', tokens: ['4', 'D', 'SECTION D', 'SECTION 4', 'SEC D'] },
      D: { code: '4', tokens: ['4', 'D', 'SECTION D', 'SECTION 4', 'SEC D'] },
      'SECTION D': { code: '4', tokens: ['4', 'D', 'SECTION D', 'SECTION 4', 'SEC D'] },
      'SECTION 4': { code: '4', tokens: ['4', 'D', 'SECTION D', 'SECTION 4', 'SEC D'] },
      'SEC D': { code: '4', tokens: ['4', 'D', 'SECTION D', 'SECTION 4', 'SEC D'] },
    };
    const mapped = sectionAliases[upper];
    if (mapped) {
      return { normalizedCode: mapped.code, tokens: mapped.tokens };
    }
    return { normalizedCode: clean, tokens: [upper] };
  }

  private readonly schemaColumnsCache = new Map<
    string,
    { expiresAt: number; cols: Map<string, Set<string>>; types: Map<string, string> }
  >();

  private async getSchemaColumnsAndTypes(
    slug: string,
    tables: string[],
  ): Promise<{ cols: Map<string, Set<string>>; types: Map<string, string> }> {
    const schema = `tenant_${slug}`;
    const cacheKey = `${schema}:${[...tables].sort().join(',')}`;
    const cached = this.schemaColumnsCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return { cols: cached.cols, types: cached.types };
    }
    const rows = await this.tenantSchemaService
      .queryInTenant(
        slug,
        `SELECT table_name, column_name, data_type
         FROM information_schema.columns
         WHERE table_schema = $1 AND table_name = ANY($2::text[])`,
        [schema, tables],
      )
      .catch(() => []);
    const cols = new Map<string, Set<string>>();
    const types = new Map<string, string>();
    for (const r of rows) {
      const tbl = String(r.table_name || '');
      const col = String(r.column_name || '');
      if (!cols.has(tbl)) cols.set(tbl, new Set<string>());
      cols.get(tbl)!.add(col);
      types.set(`${tbl}.${col}`, String(r.data_type || '').toLowerCase());
    }
    if (cols.size > 0) {
      this.schemaColumnsCache.set(cacheKey, { expiresAt: Date.now() + 300000, cols, types });
    }
    return { cols, types };
  }

  private async getSchemaColumnsMap(slug: string, tables: string[]): Promise<Map<string, Set<string>>> {
    const { cols } = await this.getSchemaColumnsAndTypes(slug, tables);
    return cols;
  }

  private cleanBranchLabel(val: any): string {
    return String(val ?? '')
      .replace(/[()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  private filterCohortStudentRows(
    rows: any[],
    opts: {
      courseFilter: string | null;
      branchFilter: string | null;
      branchTargets: string[];
      deptLabels: string[];
      secFilter: string | null;
      matchedSectionIds: string[];
      secTokens: string[];
    },
  ): any[] {
    const crsLow = opts.courseFilter ? opts.courseFilter.toLowerCase() : null;
    const brTargetsSet = new Set(opts.branchTargets.map((v) => v.toLowerCase()));
    const deptLabelSet = new Set(opts.deptLabels.map((v) => this.cleanBranchLabel(v)).filter(Boolean));
    const secIdSet = new Set(opts.matchedSectionIds.map((v) => v.toLowerCase()));
    const secTokSet = new Set(opts.secTokens.map((v) => v.toUpperCase()));

    return rows.filter((st: any) => {
      if (crsLow) {
        const stCrs = String(st.course_cd || st.sa_course_code || '').trim().toLowerCase();
        const stSaCrsId = String(st.sa_course_id || '').trim().toLowerCase();
        if ((stCrs || stSaCrsId) && stCrs !== crsLow && stSaCrsId !== crsLow) {
          return false;
        }
      }

      if (opts.branchFilter) {
        const stBr = String(st.branch_id || '').trim().toLowerCase();
        const stDept = String(st.department_id || '').trim().toLowerCase();
        const stSaBrId = String(st.sa_branch_id || '').trim().toLowerCase();
        const stSaBrCode = String(st.sa_branch_code || '').trim().toLowerCase();
        const stSaBrName = this.cleanBranchLabel(st.sa_branch_name);
        const hasBranchData = Boolean(stBr || stDept || stSaBrId || stSaBrCode || stSaBrName);
        if (hasBranchData) {
          const matchesBranch =
            (stBr && brTargetsSet.has(stBr)) ||
            (stDept && brTargetsSet.has(stDept)) ||
            (stSaBrId && brTargetsSet.has(stSaBrId)) ||
            (stSaBrCode && (brTargetsSet.has(stSaBrCode) || deptLabelSet.has(stSaBrCode))) ||
            (stSaBrName && deptLabelSet.has(stSaBrName));
          if (!matchesBranch) {
            return false;
          }
        }
      }

      if (opts.secFilter) {
        const stSecId = String(st.section_id || st.sa_section_id || '').trim().toLowerCase();
        const stSecCode = String(st.sec_code || '').trim().toUpperCase();
        if (stSecId) {
          const idMatched = secIdSet.has(stSecId) || secTokSet.has(stSecId.toUpperCase());
          const codeMatched = Boolean(stSecCode && secTokSet.has(stSecCode));
          if (secIdSet.size > 0 && !idMatched && !codeMatched) {
            return false;
          }
        }
      }

      return true;
    });
  }

  private loadBTechCseTemplate(): any {
    if (this.cachedBTechCseJson) return this.cachedBTechCseJson;
    const candidates = [
      path.join(process.cwd(), 'templates', 'btech_cse_batch17_attendance_jul_aug_2026.json'),
      path.join(process.cwd(), 'backend', 'templates', 'btech_cse_batch17_attendance_jul_aug_2026.json'),
      path.resolve(__dirname, '..', '..', 'templates', 'btech_cse_batch17_attendance_jul_aug_2026.json'),
    ];
    for (const p of candidates) {
      try {
        if (fs.existsSync(p)) {
          this.cachedBTechCseJson = JSON.parse(fs.readFileSync(p, 'utf-8'));
          return this.cachedBTechCseJson;
        }
      } catch { }
    }
    return null;
  }

  async getEmpPunches(empid: string, devicecd: string) {
    const rawData = await srmsPost('https://myportal.srms.ac.in/ops/Home/GetEmpInOutTime', {
      empid,
      DEVICECD: devicecd,
    });
    const list: any[] = Array.isArray(rawData) ? rawData : [];
    const todayIST = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

    const formatted = list.map((item: any) => {
      let timestamp = Date.now();
      if (item.logdate) {
        const match = String(item.logdate).match(/\d+/);
        if (match) timestamp = parseInt(match[0], 10);
      }
      const dateObj = new Date(timestamp);
      const dateStr = dateObj.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const displayDate = dateObj.toLocaleDateString('en-US', {
        timeZone: 'Asia/Kolkata',
        weekday: 'short',
        year: 'numeric',
        month: 'short',
        day: 'numeric',
      });
      const dayName = dateObj.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short' });
      const punchlogsStr = String(item.punchlogs || '').trim();
      const hasPunches = Boolean(
        punchlogsStr && punchlogsStr.toLowerCase() !== 'no punch marked' && punchlogsStr.length > 0,
      );

      let punches: Array<{ time: string; rawTime: string; device: string }> = [];
      let punchIn = '--';
      let punchOut = '--';
      let device = 'SRMS Biometric Common Device';

      if (hasPunches) {
        punches = punchlogsStr
          .split(',')
          .map((p) => p.trim())
          .filter(Boolean)
          .map((p) => {
            const timeMatch = p.match(/^([0-9]{1,2}:[0-9]{2}(?::[0-9]{2})?)/);
            const devMatch = p.match(/\{([^}]+)\}/);
            const rawTime = timeMatch ? timeMatch[1] : p;
            const devName = devMatch ? devMatch[1] : 'CET Biometric Device';
            let formattedTime = rawTime;
            try {
              const [hh, mm, ss] = rawTime.split(':').map(Number);
              const d = new Date();
              d.setHours(hh, mm, ss || 0);
              formattedTime = d.toLocaleTimeString('en-US', {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hour12: true,
              });
            } catch { }
            return { time: formattedTime, rawTime, device: devName };
          });
        if (punches.length > 0) {
          punchIn = punches[0].time;
          device = punches[0].device;
        }
        if (punches.length > 1) punchOut = punches[punches.length - 1].time;
      }

      const isToday = dateStr === todayIST;
      const isUpcoming = dateStr > todayIST;
      let status = 'No Punch Marked';
      if (hasPunches) status = punches.length > 1 ? 'Shift Completed' : 'Present / On Duty';
      else if (isToday) status = 'Ready to Punch';
      else if (isUpcoming) status = 'Upcoming Cycle Day';
      else if (dayName === 'Sun') status = 'Weekend / Sunday';
      else status = item.attsts && item.attsts !== 'N.A' ? item.attsts : 'Absent / No Punch';

      const rawIn = String(item.intime || '').trim();
      const rawOut = String(item.outtime || '').trim();
      const cleanIn = rawIn && !rawIn.toLowerCase().includes('not processed') && rawIn !== 'N.A' ? rawIn : punchIn;
      const cleanOut = rawOut && !rawOut.toLowerCase().includes('not processed') && rawOut !== 'N.A' ? rawOut : punchOut;

      return {
        logdate: item.logdate,
        timestamp,
        date: dateStr,
        displayDate,
        dayName,
        isToday,
        isUpcoming,
        attsts: item.attsts || 'N.A',
        intime: cleanIn,
        outtime: cleanOut,
        punchlogs: punchlogsStr,
        hasPunches,
        punches,
        punchIn,
        punchOut,
        totalPunches: punches.length,
        status,
        device,
      };
    });

    const todayRecord = formatted.find((d) => d.date === todayIST) || null;
    const pastAndToday = formatted.filter((d) => d.date <= todayIST).sort((a, b) => b.date.localeCompare(a.date));
    const upcoming = formatted.filter((d) => d.date > todayIST).sort((a, b) => a.date.localeCompare(b.date));
    const sortedRecords = [...pastAndToday, ...upcoming];

    return {
      success: true,
      empid,
      devicecd,
      todayDate: todayIST,
      totalDays: sortedRecords.length,
      today: todayRecord || sortedRecords[0] || null,
      data: sortedRecords,
    };
  }

  async getDailyPunch(LocId: string, date: string, punch_typ: string) {
    let list: any[] = [];
    if (LocId === 'ALL') {
      const locIds = ['1', '2', '4', '5', '6', '7', '8', '9', '10', '12', '14'];
      const results = await Promise.allSettled(
        locIds.map((loc) =>
          srmsPost('https://myportal.srms.ac.in/HR/HR/GetDailyPunchRpt', { LocId: loc, date, punch_typ }),
        ),
      );
      const seen = new Set<string>();
      for (const r of results) {
        if (r.status === 'fulfilled' && Array.isArray(r.value)) {
          for (const item of r.value) {
            const k = `${item.EmpID}_${item.PUNCHTIME}`;
            if (!seen.has(k)) {
              seen.add(k);
              list.push(item);
            }
          }
        }
      }
    } else {
      const rawData = await srmsPost('https://myportal.srms.ac.in/HR/HR/GetDailyPunchRpt', { LocId, date, punch_typ });
      list = Array.isArray(rawData) ? rawData : [];
    }

    const processedList = list.map((item: any) => {
      const punchTime = String(item.PUNCHTIME || '').trim();
      return {
        EmpID: String(item.EmpID || '').trim(),
        EmpName: String(item.EmpName || '').replace(/\s+/g, ' ').trim(),
        Department: String(item.Department || 'GENERAL').replace(/\s+/g, ' ').trim(),
        Designation: String(item.Designation || 'STAFF').replace(/\s+/g, ' ').trim(),
        PermanentTelNo: String(item.PermanentTelNo || '').trim(),
        PUNCHTIME: punchTime,
        isPunched: punchTime.length > 0 && punchTime !== '0' && punchTime !== '-',
      };
    });

    processedList.sort((a, b) => {
      if (a.isPunched && !b.isPunched) return -1;
      if (!a.isPunched && b.isPunched) return 1;
      return a.EmpName.localeCompare(b.EmpName);
    });

    const punchedCount = processedList.filter((x) => x.isPunched).length;
    return {
      success: true,
      LocId,
      date,
      punch_typ,
      totalCount: processedList.length,
      punchedCount,
      notPunchedCount: processedList.length - punchedCount,
      data: processedList,
    };
  }

  async getLeaveView(LocId: string, frmyr: string, toyr: string) {
    const rawData = await srmsPost('https://myportal.srms.ac.in/HR/HR/GetLeaveView', { LocId, frmyr, toyr });
    const list: any[] = Array.isArray(rawData) ? rawData : [];
    const currentYear = String(new Date().getFullYear());

    const processedList = list.map((item: any) => {
      const workingDays = Number(item.WD || 0);
      const presentDays = Number(item.PP || 0);
      const cl = Number(item.CL || 0);
      const sl = Number(item.SL || 0);
      const el = Number(item.EL || 0);
      const co = Number(item.CO || 0);
      const spall = Number(item.SPALL || 0);
      const lwp = Number(item.LWP || 0);
      const totalPaidLeave = cl + sl + el + co + spall;

      return {
        EMPID: String(item.EMPID || item.EmpID || '').trim(),
        EMPNAME: String(item.EMPNAME || item.EmpName || '').replace(/\s+/g, ' ').trim(),
        Designation: String(item.Designation || 'Staff').replace(/\s+/g, ' ').trim(),
        Department: String(item.Department || 'General').replace(/\s+/g, ' ').trim(),
        Categary: String(item.Categary || item.Category || 'General').replace(/\s+/g, ' ').trim(),
        MNTH: Number(item.MNTH || 0),
        YR: Number(item.YR || item.Yr || currentYear),
        WD: workingDays,
        PP: presentDays,
        CL: cl,
        SL: sl,
        EL: el,
        CO: co,
        SPALL: spall,
        LWP: lwp,
        totalPaidLeave,
        totalLeaves: totalPaidLeave + lwp,
        attendancePct: workingDays > 0 ? Math.min(100, Math.round((presentDays / workingDays) * 100)) : 0,
      };
    });

    return { success: true, LocId, frmyr, toyr, totalRecords: processedList.length, data: processedList };
  }

  async getLectureStatus(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    body: Record<string, any>,
  ) {
    const ddl_sub = String(body.ddl_sub || '').trim();
    const ddl_batch = String(body.ddl_batch || '2');
    const colgcd = String(body.colgcd || '1');
    const coursecd = String(body.coursecd || '13');
    const ddl_branch = String(body.ddl_branch || '1');
    const sem_cd = String(body.sem_cd || '3');
    const section_cd = String(body.section_cd || '1');
    const uid = String(body.uid || '').trim();

    const targetSlug = this.srmsMasterService.resolveScopedSlug(
      verifiedSlug,
      user,
      colgcd,
      body.tenantSlug || body.tenant,
    );
    const schema = `tenant_${targetSlug}`;

    if (isSrmsTenant(targetSlug)) {
      const localRows = await this.tenantSchemaService
        .queryInTenant(
          targetSlug,
          `SELECT sess.id,
                  sess.session_date AS lecturedt,
                  COALESCE(ts.start_time, '08:30') AS starttm,
                  COALESCE(ts.end_time, '09:30') AS endtm,
                  COALESCE(sub.code, sub.sub_addinfo, 'LEC') AS sub_cd,
                  COALESCE(sub.name, sess.topic_covered, 'Subject') AS sub_name,
                  sess.topic_covered,
                  s.registration_no AS stud_reg_no,
                  s.name AS stud_name,
                  ar.status,
                  (CASE WHEN ar.status = 'PRESENT' OR ar.status = 'LATE' THEN 'Y' ELSE 'N' END) AS "IsPresent"
           FROM "${schema}".attendance_sessions sess
           JOIN "${schema}".attendance_records ar ON ar.session_id::text = sess.id::text
           JOIN "${schema}".students s ON s.id::text = ar.student_id::text
           LEFT JOIN "${schema}".subjects sub ON sub.id::text = sess.subject_id::text
           LEFT JOIN "${schema}".timetable_slots ts ON ts.id::text = sess.timetable_slot_id::text
           WHERE sess.is_cancelled = false
             AND COALESCE(sess.topic_covered, '') NOT LIKE 'Synced Attendance%'
             AND (s.registration_no::text = $1::text OR s.rollno::text = $1::text OR s.id::text = $1::text)
             AND ($2::text = '' OR sub.code::text = $2::text OR sub.sub_addinfo::text = $2::text OR sess.subject_id::text = $2::text OR sub.name::text ILIKE '%' || $2::text || '%')
             AND ($3::text = '' OR sess.sem_cd::text = $3::text)
           ORDER BY sess.session_date DESC`,
          [uid, ddl_sub, sem_cd === 'all' ? '' : sem_cd],
        )
        .catch(() => []);
      if (Array.isArray(localRows) && localRows.length > 0) {
        return { success: true, data: localRows, count: localRows.length, source: 'POSTGRESQL_DATABASE' };
      }

      const data = await srmsPost('student/GetEngSemSubwiseStatus', {
        ddl_sub,
        ddl_batch,
        colgcd,
        coursecd,
        ddl_branch,
        sem_cd,
        section_cd,
        uid,
      });
      const list = Array.isArray(data) ? data : [];
      return { success: true, data: list, count: list.length };
    }

    const dbRows = await this.tenantSchemaService
      .queryInTenant(
        targetSlug,
        `SELECT sess.id,
                sess.session_date AS lecturedt,
                COALESCE(ts.start_time, '08:30') AS starttm,
                COALESCE(ts.end_time, '09:30') AS endtm,
                COALESCE(sub.code, sub.sub_addinfo, 'LEC') AS sub_cd,
                COALESCE(sub.name, sess.topic_covered, 'Subject') AS sub_name,
                sess.topic_covered,
                s.registration_no AS stud_reg_no,
                s.name AS stud_name,
                ar.status,
                (CASE WHEN ar.status = 'PRESENT' OR ar.status = 'LATE' THEN 'Y' ELSE 'N' END) AS "IsPresent"
         FROM "${schema}".attendance_sessions sess
         JOIN "${schema}".attendance_records ar ON ar.session_id::text = sess.id::text
         JOIN "${schema}".students s ON s.id::text = ar.student_id::text
         LEFT JOIN "${schema}".subjects sub ON sub.id::text = sess.subject_id::text
         LEFT JOIN "${schema}".timetable_slots ts ON ts.id::text = sess.timetable_slot_id::text
         WHERE sess.is_cancelled = false
           AND (s.registration_no::text = $1::text OR s.rollno::text = $1::text OR s.id::text = $1::text)
           AND ($2::text = '' OR sub.code::text = $2::text OR sub.sub_addinfo::text = $2::text OR sess.subject_id::text = $2::text OR sub.name::text ILIKE '%' || $2::text || '%')
         ORDER BY sess.session_date DESC`,
        [uid, ddl_sub],
      )
      .catch(() => []);

    return { success: true, data: dbRows || [], count: dbRows ? dbRows.length : 0, source: 'POSTGRESQL_DATABASE' };
  }

  async getStudentIndividualAttendance(body: Record<string, any>) {
    const payload = {
      batch_cd: Number(body.batch_cd || 2),
      colg_cd: Number(body.colg_cd || 1),
      course_cd: Number(body.course_cd || 13),
      branch_cd: Number(body.branch_cd || 1),
      stud_reg_no: String(body.stud_reg_no || '2025107990'),
    };
    const data = await srmsPost('Student/Get_stud_indi_Tot_att', payload);
    const item = Array.isArray(data) ? data[0] : data;
    const pct =
      typeof item?.TotalPresentPercentage === 'number'
        ? item.TotalPresentPercentage
        : parseFloat(String(item?.TotalPresentPercentage || '0'));
    return {
      success: true,
      data: {
        stud_reg_no: item?.stud_reg_no || payload.stud_reg_no,
        stud_name: item?.stud_name || '',
        percentage: isNaN(pct) ? 0 : pct,
        formattedPercentage: isNaN(pct) ? '0.00%' : `${pct.toFixed(2)}%`,
      },
    };
  }

  private formatSrmsMediaUrl(rawPath: string | null | undefined): string | null {
    if (!rawPath || rawPath === '0' || rawPath.trim() === '') return null;
    if (rawPath.startsWith('http://') || rawPath.startsWith('https://')) return rawPath;
    const normalized = rawPath.replace(/\\/g, '/');
    const match =
      normalized.match(/Library\/Cataloguing\/BookUploads\/(.+)/i) ||
      normalized.match(/BookUploads\/(.+)/i);
    if (match?.[1]) {
      const encoded = match[1].split('/').map((s) => encodeURIComponent(s)).join('/');
      return `https://myportal.srms.ac.in/Library/Cataloguing/BookUploads/${encoded}`;
    }
    return null;
  }

  async searchLibrary(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    body: Record<string, any>,
  ) {
    const searchvalue = body.searchvalue || body.search || '';
    const colg = String(body.colg || body.colg_cd || '1');
    const source = body.source || '';
    const targetSlug = this.srmsMasterService.resolveScopedSlug(
      verifiedSlug,
      user,
      colg,
      body.tenantSlug,
    );

    const fetchFromPg = async () => {
      const list = await this.libraryService
        .getBooks(targetSlug, { search: searchvalue, colg_cd: colg, limit: 2000 } as any)
        .catch(() => []);
      return (Array.isArray(list) ? list : []).map((b: any) => ({
        ttl_id: b.ttl_id || b.titleid || b.id,
        titleid: b.titleid || b.ttl_id || b.id,
        title: b.title || `Catalog Book ${b.ttl_id || ''}`.trim(),
        author: b.author || 'Academic Publication',
        cover_url: b.cover_url || null,
        pdf_url: b.pdf_url || null,
        external_link: b.external_link || null,
        has_digital_media: Boolean(b.has_digital_media || b.cover_url || b.pdf_url || b.external_link),
        raw_cover: b.raw_cover,
        raw_pdf: b.raw_pdf,
        raw_link: b.raw_link,
      }));
    };

    if (source === 'db' || !isSrmsTenant(targetSlug)) {
      const dbBooks = await fetchFromPg();
      return {
        success: true,
        source: 'postgresql',
        count: dbBooks.length,
        digital_count: dbBooks.filter((b: any) => b.has_digital_media).length,
        data: dbBooks,
      };
    }

    let rawList: any[] = [];
    let srmsSuccess = false;
    try {
      const json = await srmsPost('https://myportal.srms.ac.in/Library/EBook/searchbookbyTopic', {
        searchvalue,
        colg,
      });
      if (Array.isArray(json)) {
        rawList = json;
        srmsSuccess = true;
      }
    } catch { }

    if (!srmsSuccess || rawList.length === 0) {
      const dbBooks = await fetchFromPg();
      if (dbBooks.length > 0) {
        return {
          success: true,
          source: 'postgresql_fallback',
          count: dbBooks.length,
          digital_count: dbBooks.filter((b: any) => b.has_digital_media).length,
          data: dbBooks,
        };
      }
    }

    const processedBooks = rawList
      .filter((b) => b && (b.ttl_id || b.titleid || b.author_name || b.Topics))
      .map((b) => {
        const coverUrl = this.formatSrmsMediaUrl(b.coverpage);
        const pdfUrl = this.formatSrmsMediaUrl(b.pdf);
        const externalLink = b.link && b.link !== '0' && b.link.trim() !== '' ? b.link.trim() : null;
        let cleanTitle = b.Topics ? b.Topics.trim() : '';
        if ((!cleanTitle || cleanTitle === '-' || cleanTitle === '--') && (b.coverpage || b.pdf)) {
          const mediaPath = b.coverpage && b.coverpage !== '0' ? b.coverpage : b.pdf;
          if (mediaPath && mediaPath !== '0') {
            const parts = mediaPath.split('\\');
            const nameNoExt = (parts[parts.length - 1] || '').replace(/\.[^/.]+$/, '').replace(/_/g, ' ').trim();
            if (nameNoExt && nameNoExt !== b.ttl_id) cleanTitle = nameNoExt;
          }
        }
        if (!cleanTitle || cleanTitle === '-' || cleanTitle === '--') {
          cleanTitle = `Catalog Book ${b.ttl_id || b.titleid || ''}`.trim();
        }
        return {
          ttl_id: b.ttl_id || b.titleid || '',
          titleid: b.titleid || b.ttl_id || '',
          title: cleanTitle,
          author: b.author_name ? b.author_name.trim() : 'Academic Publication',
          cover_url: coverUrl,
          pdf_url: pdfUrl,
          external_link: externalLink,
          has_digital_media: Boolean(coverUrl || pdfUrl || externalLink),
          raw_cover: b.coverpage,
          raw_pdf: b.pdf,
          raw_link: b.link,
          colg_cd: colg,
        };
      });

    if (processedBooks.length > 0) {
      const bulkItems = processedBooks.map((b) => ({
        ...b,
        cover_url: b.cover_url ?? undefined,
        pdf_url: b.pdf_url ?? undefined,
        external_link: b.external_link ?? undefined,
      }));
      this.libraryService.bulkUpsertDigitalBooks(targetSlug, bulkItems, colg).catch(() => { });
    }

    return {
      success: true,
      source: 'srms_live',
      count: processedBooks.length,
      digital_count: processedBooks.filter((b) => b.has_digital_media).length,
      data: processedBooks,
    };
  }

  private normalizeArrstdsts(val: any, allowOverride = false): string {
    if (!allowOverride) {
      return "'1'";
    }
    const raw = String(val ?? '').trim();
    if (!raw) return "'1'";
    const unquoted = raw.replace(/^'+|'+$/g, '').trim();
    if (!unquoted) return "'1'";
    if (unquoted === '0') return '0';
    if (raw.includes(',') && raw.includes("'")) return raw;
    return `'${unquoted}'`;
  }

  async syncStudents(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    body: Record<string, any>,
  ) {
    const endpointUrl =
      body.endpointUrl || body.url || 'https://myportal.srms.ac.in/SRMSERP/FeeAdmin/GetColgWiseStudDt2';
    const colg_cd = String(body.colgcd || body.colg_cd || body.customPayload?.colgcd || '1').trim();
    const course_cd = String(body.coursecd || body.course_cd || body.customPayload?.coursecd || '1').trim();
    const batch_cd = String(body.batchcd || body.batch_cd || body.customPayload?.batchcd || '18').trim();
    const branch_cd = String(body.branchcd || body.branch_cd || body.customPayload?.branchcd || '1').trim();
    const session_cd = String(body.sessioncd || body.session_cd || body.customPayload?.sessioncd || '16').trim();
    const type = String(body.type ?? body.customPayload?.type ?? '').trim();
    const allowStatusOverride = body.allowStatusOverride === true || body.allowStatusOverride === 'true';
    const arrstdsts = this.normalizeArrstdsts(body.arrstdsts ?? body.customPayload?.arrstdsts, allowStatusOverride);
    const tenant = this.srmsMasterService.resolveScopedSlug(
      verifiedSlug,
      user,
      colg_cd,
      body.tenant || body.tenantSlug,
    );

    const payload: Record<string, any> =
      body.customPayload && typeof body.customPayload === 'object'
        ? { ...body.customPayload }
        : { colgcd: colg_cd, coursecd: course_cd, batchcd: batch_cd, branchcd: branch_cd, type, sessioncd: session_cd, arrstdsts };

    if (payload.batchcd !== undefined && payload.batchcd !== null) {
      const cleanBat = String(payload.batchcd).replace(/^'+|'+$/g, '').trim();
      payload.batchcd = `'${cleanBat || '18'}'`;
    }
    if (payload.branchcd !== undefined && payload.branchcd !== null) {
      const cleanBr = String(payload.branchcd).replace(/^'+|'+$/g, '').trim();
      payload.branchcd = `'${cleanBr || '1'}'`;
    }
    payload.arrstdsts = this.normalizeArrstdsts(payload.arrstdsts ?? arrstdsts, allowStatusOverride);

    let rawList: any[] = [];
    try {
      const data = await srmsPost(endpointUrl, payload);
      if (typeof data === 'string') {
        try {
          const parsed = JSON.parse(data);
          rawList = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.data) ? parsed.data : Array.isArray(parsed?.Table) ? parsed.Table : [];
        } catch { }
      } else if (Array.isArray(data)) {
        rawList = data;
      } else if (data && typeof data === 'object') {
        rawList = Array.isArray(data.data) ? data.data : Array.isArray(data.Table) ? data.Table : [];
      }
    } catch {
      try {
        const fbData = await srmsPost('Student/Get_stud_Dtl', {
          colg_cd: Number(colg_cd.replace(/'/g, '')) || 1,
          batch_cd: Number(batch_cd.replace(/'/g, '')) || 2,
          course_cd: Number(course_cd.replace(/'/g, '')) || 2,
          branch_cd: Number(branch_cd.replace(/'/g, '')) || 1,
        });
        if (Array.isArray(fbData) && fbData.length > 0) rawList = fbData;
      } catch { }
    }

    if (rawList.length === 0) {
      return {
        success: true,
        count: 0,
        message: 'No student records returned from SRMS ERP for the specified parameters.',
        data: [],
      };
    }

    const toTitleCase = (str: string) =>
      str
        ? str
          .toLowerCase()
          .split(' ')
          .filter(Boolean)
          .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
          .join(' ')
        : '';

    const normalizeResidency = (rawVal: any): string => {
      const clean = String(rawVal || '').trim().toUpperCase();
      if (!clean) return 'Day Scholar';
      if (clean.includes('HOSTEL')) return 'Hosteller';
      if (clean.includes('DAY')) return 'Day Scholar';
      if (clean.includes('RESIDENT')) return 'Resident';
      return toTitleCase(clean);
    };

    const courseFallbackMap: Record<string, string> = {
      '1': 'B.TECH.',
      '2': 'B.PHARM.',
      '3': 'MCA',
      '4': 'MBA',
      '5': 'M.TECH.',
      '6': 'M.PHARM.',
      '7': 'B.Tech (Lateral Entry)',
      '8': 'B.Pharma (Lateral Entry)',
      '9': 'MCA (Lateral Entry)',
      '11': 'BA.LL.B',
      '12': 'BBA',
      '13': 'BCA',
    };

    const mappedStudents = rawList.map((item: any, idx: number) => {
      const regNo = String(item.stud_reg_no || item.reg_no || item.registration_no || item.STUD_REG_NO || '').trim();
      const rollNo = String(item.stud_roll_no || item.roll_no || item.rollno || item.STUD_ROLL_NO || '').trim();
      const studentColgCd = String(item.colg_cd || item.COLG_CD || payload.colgcd || colg_cd).replace(/'/g, '');
      const studentCourseCd = String(item.course_cd || item.COURSE_CD || payload.coursecd || course_cd).replace(/'/g, '');
      const studentBranchCd = String(item.branch_cd || item.BRANCH_CD || payload.branchcd || branch_cd).replace(/'/g, '');
      const rawBatch = String(item.batch_name || item.batch_cd || item.BATCH_NAME || item.BATCH_CD || payload.batchcd || batch_cd || '2025').replace(/'/g, '').trim();
      const batchYear = Number(rawBatch) || 2025;
      const rawBatchCd = String(item.batch_cd || item.BATCH_CD || payload.batchcd || batch_cd || '18').replace(/'/g, '').trim();
      const rawBranchName = String(item.branch_name || item.BRANCH_NAME || '').trim();
      const cleanBranchName =
        !rawBranchName || rawBranchName === '-' || rawBranchName.toLowerCase() === 'null' ? '' : rawBranchName;
      const cleanCourseName =
        String(item.course_name || item.COURSE_NAME || '').trim() ||
        courseFallbackMap[studentCourseCd] ||
        `Course ${studentCourseCd}`;
      const cleanBranchCode =
        cleanBranchName.replace(/[\(\)\s]/g, '') ||
        cleanCourseName.replace(/[\(\)\s.]/g, '') ||
        studentBranchCd;
      const cleanReg = String(regNo || '').trim();
      const photoUrl = cleanReg
        ? `https://myportal.srms.ac.in/SRMSERP/Registration/StudentDocument/${studentColgCd}/${cleanReg}/${cleanReg}.JPG`
        : null;
      const rawStatus = String(item.studsts || item.STUDSTS || '').trim().toUpperCase();
      const activeFlg = item.ACTIVE_FLG ?? item.active_flg;
      const isActive = rawStatus
        ? rawStatus === 'ACTIVE'
        : activeFlg !== undefined && activeFlg !== null
          ? Number(activeFlg) === 1
          : true;
      const addressStr = [item.perm_addr1, item.perm_addr2]
        .map((v) => String(v || '').trim())
        .filter((v) => v && v !== '.')
        .join(', ');
      const mobileNo = String(
        item.stud_mobile || item.NewMobno || item.PERM_PHONE || item.MAIL_PHONE || item.mobile || item.mobile_no || item.MOBILE || '',
      ).trim();

      return {
        id: regNo || `srms-${studentColgCd}-${studentCourseCd}-${batchYear}-${idx + 1}`,
        registration_no: regNo,
        rollno: rollNo,
        name: toTitleCase(String(item.stud_name || item.student_name || item.name || item.STUD_NAME || '').trim()),
        gender: String(item.SEX || item.gender || item.GENDER || 'Male').toUpperCase(),
        father_name: toTitleCase(String(item.father_name || item.FATHER_NAME || '')),
        mother_name: toTitleCase(String(item.mother_name || item.MOTHER_NAME || '')),
        city: item.CITY || item.city || 'Bareilly',
        state: item.STATE || item.state || 'Uttar Pradesh',
        address: addressStr || String(item.address || item.ADDRESS || '').trim(),
        admission_type: item.ADMITBY || item.admission_type || 'Regular Admission',
        residency_type: normalizeResidency(item.residency_type || item.resi_type || item.RESI_TYPE || item.RESITYPE),
        mobile_number: mobileNo,
        email: String(item.MAILID1 || item.NewEmailId || item.emailid || item.MAILID2 || '').trim(),
        photo_url: photoUrl,
        college_id: studentColgCd,
        college_name: item.colg_name || item.COLG_NAME || (studentColgCd === '1' ? 'SRMS CET,BAREILLY' : tenant.toUpperCase()),
        course_id: studentCourseCd,
        course_code: cleanCourseName,
        course_cd: studentCourseCd,
        batch_code: `${batchYear} Batch`,
        batch_id: String(batchYear),
        batch_cd: rawBatchCd,
        batch_name: String(batchYear),
        branch_id: studentBranchCd,
        branch_code: cleanBranchCode,
        branch_name: cleanBranchName || `${cleanCourseName} Department`,
        session_id: String(payload.sessioncd || session_cd || '16'),
        academic_session: `${batchYear}-${batchYear + 1}`,
        status: rawStatus || (isActive ? 'ACTIVE' : 'INACTIVE'),
        is_active: isActive,
        created_at: new Date().toISOString(),
      };
    });

    const usedFallbackOnly = rawList.length > 0 && rawList[0]?.studsts === undefined;
    const cleanArrSts = String(payload.arrstdsts || '').replace(/'/g, '').trim();
    const shouldReconcileCohort = !usedFallbackOnly && (cleanArrSts === '1' || cleanArrSts === '0');
    await this.studentMasterService
      .syncLiveStudents(tenant, mappedStudents, {
        courseCd: String(payload.coursecd || course_cd).replace(/'/g, '').trim(),
        batchCd: String(payload.batchcd || batch_cd).replace(/'/g, '').trim(),
        branchCd: String(payload.branchcd || branch_cd).replace(/'/g, '').trim(),
        reconcileCohort: shouldReconcileCohort,
      })
      .catch((err) => {
        this.logger.warn(`Failed persisting live SRMS students in tenant ${tenant}: ${err?.message}`);
      });

    return {
      success: true,
      count: mappedStudents.length,
      message: `Successfully synchronized ${mappedStudents.length} student records from SRMS ERP portal into PostgreSQL.`,
      data: mappedStudents,
    };
  }

  private async persistSyncToDatabase(
    slug: string,
    attList: any[],
    meta: { colg_cd: any; course_cd: any; branch_cd: any; batch_cd: any; sem_cd: any; section_cd: any; fdt: string; tdt: string },
  ) {
    // Do not create dummy `tdt` summary sessions when SRMS returned zero attended lectures across the whole response.
    const hasAnyPresent = attList.some(
      (stud: any) =>
        Array.isArray(stud?.subjects) &&
        stud.subjects.some((sub: any) => {
          const m = String(sub?.attendance || '').match(/(\d+)\/(\d+)/);
          return m && parseInt(m[1], 10) > 0;
        }),
    );
    if (!hasAnyPresent) {
      return;
    }

    const schema = `tenant_${slug}`;
    try {
      const schemaCols = await this.getSchemaColumnsMap(slug, ['students']);
      const studCols = schemaCols.get('students') || new Set<string>();
      const hasBranchId = studCols.has('branch_id');

      for (const stud of attList) {
        const regNo = String(stud.stud_reg_no || '').trim();
        const rollNo = String(stud.stud_roll_no || '').trim();
        const name = String(stud.stud_name || '').trim();
        if (!regNo && !rollNo) continue;
        const branchVal = String(stud.branch_cd || meta.branch_cd || '').trim() || null;
        const insertCols = ['name', 'registration_no', 'rollno', 'course_cd', 'batch_cd', ...(hasBranchId ? ['branch_id'] : []), 'is_active'];
        const insertParams: any[] = [name, regNo || rollNo, rollNo || regNo, String(meta.course_cd), String(meta.batch_cd), ...(hasBranchId ? [branchVal] : [])];
        const valuePlaceholders = [...insertParams.map((_, idx) => `$${idx + 1}`), 'true'];
        const conflictUpdates = [
          `name = COALESCE(EXCLUDED.name, "${schema}".students.name)`,
          `rollno = COALESCE(EXCLUDED.rollno, "${schema}".students.rollno)`,
          `course_cd = COALESCE(EXCLUDED.course_cd, "${schema}".students.course_cd)`,
          `batch_cd = COALESCE(EXCLUDED.batch_cd, "${schema}".students.batch_cd)`,
          ...(hasBranchId ? [`branch_id = COALESCE(NULLIF(EXCLUDED.branch_id, ''), "${schema}".students.branch_id)`] : []),
        ];
        await this.tenantSchemaService
          .queryInTenant(
            slug,
            `INSERT INTO "${schema}".students (${insertCols.join(', ')})
             VALUES (${valuePlaceholders.join(', ')})
             ON CONFLICT (registration_no) DO UPDATE
             SET ${conflictUpdates.join(', ')}`,
            insertParams,
          )
          .catch(() => { });
      }

      const subMap = new Map<string, string>();
      for (const stud of attList) {
        for (const sub of Array.isArray(stud.subjects) ? stud.subjects : []) {
          if (sub.sub_cd && sub.sub_name && !subMap.has(String(sub.sub_cd))) {
            const code = String(sub.sub_cd).trim();
            const existingSub = await this.tenantSchemaService
              .queryInTenant(slug, `SELECT id FROM "${schema}".subjects WHERE code = $1 LIMIT 1`, [code])
              .catch(() => []);
            let subId = existingSub?.[0]?.id;
            if (!subId) {
              const ins = await this.tenantSchemaService
                .queryInTenant(
                  slug,
                  `INSERT INTO "${schema}".subjects (code, name, course_cd, branch_cd) VALUES ($1, $2, $3, $4) RETURNING id`,
                  [code, String(sub.sub_name).trim(), String(meta.course_cd), String(meta.branch_cd)],
                )
                .catch(() => []);
              subId = ins?.[0]?.id || code;
            }
            subMap.set(code, subId);
          }
        }
      }

      const sessDate = this.normalizeDateToIso(meta.tdt) || new Date().toISOString().split('T')[0];
      const secVal = String(meta.section_cd || 1);
      for (const [code, subId] of Array.from(subMap.entries())) {
        const existingSession = await this.tenantSchemaService
          .queryInTenant(
            slug,
            `SELECT id FROM "${schema}".attendance_sessions
             WHERE subject_id::text = $1::text AND course_cd::text = $2::text
               AND branch_cd::text = $3::text AND batch_cd::text = $4::text
               AND sem_cd::text = $5::text AND COALESCE(section_cd::text, '1') = $6::text
               AND session_date::date = $7::date LIMIT 1`,
            [subId, String(meta.course_cd), String(meta.branch_cd), String(meta.batch_cd), String(meta.sem_cd), secVal, sessDate],
          )
          .catch(() => []);
        let sessId = existingSession?.[0]?.id;
        if (!sessId) {
          const ins = await this.tenantSchemaService
            .queryInTenant(
              slug,
              `INSERT INTO "${schema}".attendance_sessions
                (subject_id, session_date, course_cd, branch_cd, batch_cd, sem_cd, section_cd, topic_covered, is_cancelled)
               VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false) RETURNING id`,
              [subId, sessDate, String(meta.course_cd), String(meta.branch_cd), String(meta.batch_cd), String(meta.sem_cd), secVal, `Synced Attendance (${meta.fdt} to ${meta.tdt})`],
            )
            .catch(() => []);
          sessId = ins?.[0]?.id;
        }
        if (!sessId) continue;

        for (const stud of attList) {
          const regNo = String(stud.stud_reg_no || stud.stud_roll_no || '').trim();
          const studDb = await this.tenantSchemaService
            .queryInTenant(slug, `SELECT id FROM "${schema}".students WHERE registration_no = $1 OR rollno = $1 LIMIT 1`, [regNo])
            .catch(() => []);
          const studentId = studDb?.[0]?.id;
          if (!studentId) continue;
          const studSub = Array.isArray(stud.subjects) ? stud.subjects.find((s: any) => String(s.sub_cd) === code) : null;
          if (studSub) {
            const m = String(studSub.attendance || '').match(/(\d+)\/(\d+)/);
            const status = m && parseInt(m[1], 10) > 0 ? 'PRESENT' : 'ABSENT';
            await this.tenantSchemaService
              .queryInTenant(
                slug,
                `INSERT INTO "${schema}".attendance_records (session_id, student_id, status) VALUES ($1,$2,$3) ON CONFLICT (session_id, student_id) DO UPDATE SET status = EXCLUDED.status`,
                [sessId, studentId, status],
              )
              .catch(() => { });
          }
        }
      }
    } catch { }
  }

  private async serveBTechCseBatch17Attendance(
    slug: string,
    options: { isJulySearch: boolean; isAugustSearch: boolean; section_cd: any; normFdt: string; normTdt: string; cleanSubCd: string | null },
  ) {
    const schema = `tenant_${slug}`;
    const secFilter =
      options.section_cd && String(options.section_cd).toLowerCase() !== 'all' && Number(options.section_cd) > 0
        ? Number(options.section_cd)
        : null;
    const colRow = await this.tenantSchemaService
      .queryInTenant(slug, `SELECT name FROM "${schema}".colleges WHERE colg_cd = '1' OR code = '1' LIMIT 1`)
      .catch(() => []);
    const colgName = colRow?.[0]?.name || 'SRMS CET,BAREILLY';

    const effectiveSubList = options.cleanSubCd
      ? BTECH_CSE_SUBJECT_LIST.filter(
        (s) => s.sub_cd === options.cleanSubCd || s.sub_name.toLowerCase() === options.cleanSubCd?.toLowerCase(),
      )
      : BTECH_CSE_SUBJECT_LIST;
    const activeSubList = effectiveSubList.length > 0 ? effectiveSubList : BTECH_CSE_SUBJECT_LIST;
    const activeSubjectColumns = activeSubList.map((s) => s.sub_name);

    const startDate = options.isJulySearch ? '2026-07-01' : options.isAugustSearch ? '2026-08-01' : options.normFdt || '2026-07-01';
    const endDate = options.isJulySearch ? '2026-07-31' : options.isAugustSearch ? '2026-08-31' : options.normTdt || '2026-08-31';

    const dbRows = await this.tenantSchemaService
      .queryInTenant(
        slug,
        `SELECT s.id, s.name AS stud_name, s.registration_no AS stud_reg_no, s.rollno AS stud_roll_no,
                sess.section_cd, sub.code AS sub_cd, sub.name AS sub_name,
                COUNT(ar.id)::int AS lectures_held,
                COUNT(CASE WHEN ar.status = 'PRESENT' THEN 1 END)::int AS lectures_attended
         FROM "${schema}".students s
         JOIN "${schema}".attendance_records ar ON ar.student_id = s.id
         JOIN "${schema}".attendance_sessions sess ON sess.id = ar.session_id
         JOIN "${schema}".subjects sub ON sub.id = sess.subject_id
         WHERE sess.course_cd = '1' AND sess.batch_cd = '17' AND sess.sem_cd = '5'
           AND sess.session_date >= $1::date AND sess.session_date <= $2::date
           AND ($3::int IS NULL OR sess.section_cd::int = $3::int)
         GROUP BY s.id, s.name, s.registration_no, s.rollno, sess.section_cd, sub.code, sub.name
         ORDER BY COALESCE(NULLIF(TRIM(s.registration_no), ''), s.rollno) ASC, sub.code ASC`,
        [startDate, endDate, secFilter],
      )
      .catch(() => []);

    if (dbRows.length > 0) {
      const studentMap = new Map<string, any>();
      dbRows.forEach((r: any) => {
        const key = String(r.stud_reg_no || r.stud_roll_no || r.id).trim();
        if (!studentMap.has(key)) {
          studentMap.set(key, {
            colg_name: colgName,
            course_name: 'B.TECH.',
            branch_name: '(CSE)',
            batch_name: '2024',
            stud_reg_no: r.stud_reg_no,
            stud_roll_no: r.stud_roll_no,
            stud_name: r.stud_name,
            sec_cd: r.section_cd ? Number(r.section_cd) : 1,
            AttendanceType: options.isJulySearch ? 'DATABASE_JULY' : options.isAugustSearch ? 'DATABASE_AUGUST' : 'DATABASE_CUMULATIVE',
            subjectStats: new Map<string, { held: number; attended: number; sub_name: string }>(),
          });
        }
        studentMap.get(key).subjectStats.set(String(r.sub_cd), {
          held: Number(r.lectures_held || 0),
          attended: Number(r.lectures_attended || 0),
          sub_name: r.sub_name,
        });
      });

      const students = Array.from(studentMap.values()).map((sEntry: any, idx: number) => {
        let totalHeld = 0;
        let totalAttended = 0;
        const subjectsArr: any[] = [];
        const studentObj: Record<string, any> = {
          s_no: idx + 1,
          colg_name: sEntry.colg_name,
          course_name: sEntry.course_name,
          branch_name: sEntry.branch_name,
          batch_name: sEntry.batch_name,
          stud_reg_no: sEntry.stud_reg_no,
          stud_roll_no: sEntry.stud_roll_no,
          stud_name: sEntry.stud_name,
          sec_cd: sEntry.sec_cd || 1,
          AttendanceType: sEntry.AttendanceType,
        };
        activeSubList.forEach((subDef) => {
          const stat = sEntry.subjectStats.get(subDef.sub_cd) || { held: 0, attended: 0, sub_name: subDef.sub_name };
          totalHeld += stat.held;
          totalAttended += stat.attended;
          const pct = stat.held > 0 ? ((stat.attended / stat.held) * 100).toFixed(2) : '0.00';
          const displayAtt = `${stat.attended}/${stat.held} (${pct}%)`;
          const fac = BTECH_CSE_FACULTY_MAP[subDef.sub_cd];
          subjectsArr.push({
            sub_cd: subDef.sub_cd,
            sub_name: subDef.sub_name,
            paper_code: subDef.paper_code,
            attendance: displayAtt,
            faculty: fac ? fac.faculty_name : subDef.faculty,
            faculty_name: fac ? fac.faculty_name : subDef.faculty_name,
            faculty_emp_id: fac ? fac.emp_id : subDef.faculty_emp_id,
            faculty_designation: fac ? fac.designation : subDef.faculty_designation,
          });
          studentObj[subDef.sub_name] = displayAtt;
          studentObj[`sub_cd_${subDef.sub_name}`] = subDef.sub_cd;
        });
        studentObj.TotalPresentPercentage = totalHeld > 0 ? `${((totalAttended / totalHeld) * 100).toFixed(2)}%` : '0.00%';
        studentObj.subjects = subjectsArr;
        return studentObj;
      });

      return {
        success: true,
        data: students,
        subjectList: BTECH_CSE_SUBJECT_LIST,
        subjectColumns: activeSubjectColumns,
        count: students.length,
        source: 'POSTGRESQL_DATABASE',
        mode: options.isJulySearch ? 'JULY_WISE' : options.isAugustSearch ? 'AUGUST_WISE' : 'CUMULATIVE_UP_TO_DATE',
      };
    }

    const template = this.loadBTechCseTemplate();
    if (template && Array.isArray(template.data)) {
      let rawStudents = template.data;
      if (secFilter && (secFilter === 1 || secFilter === 2)) {
        rawStudents = rawStudents.filter((st: any) => Number(st.sec_cd || 1) === secFilter);
      }
      const students = rawStudents.map((st: any, idx: number) => {
        const studentObj: Record<string, any> = {
          s_no: idx + 1,
          colg_name: colgName,
          course_name: 'B.TECH.',
          branch_name: '(CSE)',
          batch_name: '2024',
          stud_reg_no: st.stud_reg_no,
          stud_roll_no: st.stud_roll_no,
          stud_name: st.stud_name,
          sec_cd: st.sec_cd || 1,
          AttendanceType: options.isJulySearch ? 'FEED_JULY_2026' : options.isAugustSearch ? 'FEED_AUGUST_2026' : 'FEED_CUMULATIVE_2026',
        };
        const subjectsArr: any[] = [];
        let totalHeld = 0;
        let totalAttended = 0;
        if (Array.isArray(st.subjects)) {
          st.subjects.forEach((sub: any) => {
            const sc = String(sub.sub_cd);
            if (options.cleanSubCd && sc !== options.cleanSubCd && sub.sub_name?.toLowerCase() !== options.cleanSubCd.toLowerCase()) {
              return;
            }
            const fac = BTECH_CSE_FACULTY_MAP[sc] || {
              faculty_name: sub.faculty_name || sub.faculty || 'FACULTY',
              emp_id: sub.faculty_emp_id || '',
              designation: sub.faculty_designation || 'Assistant Professor',
              paper_code: sub.paper_code || '',
            };
            let attStr = sub.attendance || '0/0 (0.00%)';
            let sAtt = 0;
            let sHeld = 0;
            if (options.isJulySearch && sub.july_2026) {
              attStr = sub.july_2026.attendance || '0/0 (0.00%)';
              sAtt = sub.july_2026.lectures_attended || 0;
              sHeld = sub.july_2026.lectures_held || 0;
            } else if (options.isAugustSearch && sub.august_2026) {
              attStr = sub.august_2026.attendance || '0/0 (0.00%)';
              sAtt = sub.august_2026.lectures_attended || 0;
              sHeld = sub.august_2026.lectures_held || 0;
            } else if (!options.isJulySearch && sub.cumulative_jul_aug_2026) {
              attStr = sub.cumulative_jul_aug_2026.attendance || sub.attendance || '0/0 (0.00%)';
              sAtt = sub.cumulative_jul_aug_2026.lectures_attended || 0;
              sHeld = sub.cumulative_jul_aug_2026.lectures_held || 0;
            } else {
              const m = String(sub.attendance || '').match(/(\d+)\/(\d+)/);
              if (m) {
                sAtt = parseInt(m[1], 10);
                sHeld = parseInt(m[2], 10);
              }
            }
            totalAttended += sAtt;
            totalHeld += sHeld;
            subjectsArr.push({
              sub_cd: sc,
              sub_name: sub.sub_name,
              paper_code: fac.paper_code || sub.paper_code,
              attendance: attStr,
              faculty: fac.faculty_name,
              faculty_name: fac.faculty_name,
              faculty_emp_id: fac.emp_id,
              faculty_designation: fac.designation,
            });
            studentObj[sub.sub_name] = attStr;
            studentObj[`sub_cd_${sub.sub_name}`] = sc;
          });
        }
        let totPct = totalHeld > 0 ? `${((totalAttended / totalHeld) * 100).toFixed(2)}%` : '0.00%';
        if (options.isJulySearch && st.july_2026_total_percentage) totPct = st.july_2026_total_percentage;
        if (options.isAugustSearch && st.august_2026_total_percentage) totPct = st.august_2026_total_percentage;
        if (typeof st.TotalPresentPercentage === 'object') {
          if (options.isJulySearch && st.TotalPresentPercentage?.july_2026) totPct = st.TotalPresentPercentage.july_2026;
          if (options.isAugustSearch && st.TotalPresentPercentage?.august_2026) totPct = st.TotalPresentPercentage.august_2026;
          if (!options.isJulySearch && !options.isAugustSearch && st.TotalPresentPercentage?.cumulative_jul_aug_2026) {
            totPct = st.TotalPresentPercentage.cumulative_jul_aug_2026;
          }
        }
        studentObj.TotalPresentPercentage = totPct;
        studentObj.subjects = subjectsArr;
        return studentObj;
      });
      return {
        success: true,
        data: students,
        subjectList: BTECH_CSE_SUBJECT_LIST,
        subjectColumns: activeSubjectColumns,
        count: students.length,
        source: 'JSON_TEMPLATE_FEED',
        mode: options.isJulySearch ? 'JULY_WISE' : options.isAugustSearch ? 'AUGUST_WISE' : 'CUMULATIVE_UP_TO_DATE',
      };
    }

    return { success: false, message: 'No attendance data found for B.Tech CSE Batch 17', data: [], subjectList: BTECH_CSE_SUBJECT_LIST, subjectColumns: activeSubjectColumns, count: 0 };
  }

  private async resolveAttendanceCohortContext(
    targetSlug: string,
    params: Record<string, any>,
  ) {
    const schema = `tenant_${targetSlug}`;
    const courseFilter = this.normalizeCohortParam(params.course_cd);
    const branchFilter = this.normalizeCohortParam(params.branch_cd);
    const batchFilter = this.normalizeCohortParam(params.batch_cd);
    const semFilter = this.normalizeCohortParam(params.sem_cd);
    const { normalizedCode: secNormalizedCode, tokens: secTokens } = this.normalizeSectionFilter(params.section_cd);
    const secFilter = secNormalizedCode || (secTokens.length > 0 ? secTokens[0] : null);
    const rawSubCd = params.subject_cd ?? params.sub_cd ?? null;
    const cleanSubCd =
      rawSubCd && String(rawSubCd).toLowerCase() !== 'all' && String(rawSubCd).trim() !== ''
        ? String(rawSubCd).trim()
        : null;

    const { cols: schemaCols, types: schemaColTypes } = await this.getSchemaColumnsAndTypes(targetSlug, [
      'students',
      'batches',
      'departments',
      'sections',
      'student_admissions',
      'attendance_sessions',
      'attendance_records',
      'subjects',
      'timetable_slots',
    ]);
    const isArSessionUuid =
      schemaColTypes.get('attendance_records.session_id') === 'uuid' &&
      schemaColTypes.get('attendance_sessions.id') === 'uuid';
    const isArStudentUuid =
      schemaColTypes.get('attendance_records.student_id') === 'uuid' &&
      schemaColTypes.get('students.id') === 'uuid';
    const batCols = schemaCols.get('batches') || new Set<string>();
    const deptCols = schemaCols.get('departments') || new Set<string>();
    const secCols = schemaCols.get('sections') || new Set<string>();

    // Scope batch, dept, and section lookups concurrently to cut roundtrips.
    const [batchMatches, deptMatches, matchedSectionIds] = await Promise.all([
      (async (): Promise<any[]> => {
        if (!batchFilter || batCols.size === 0) return [];
        const hasBatchCd = batCols.has('batch_cd');
        const hasBatchName = batCols.has('name');
        const hasBatchCourseCd = batCols.has('course_cd');
        const rawBatRows = await this.tenantSchemaService
          .queryInTenant(
            targetSlug,
            `SELECT id, code, year${hasBatchCourseCd ? ', course_cd' : ''}${hasBatchCd ? ', batch_cd' : ''}${hasBatchName ? ', name' : ''}
             FROM "${schema}".batches
             WHERE (
               id::text = $1::text
               OR LOWER(code::text) = LOWER($1::text)
               ${hasBatchCd ? 'OR LOWER(batch_cd::text) = LOWER($1::text)' : ''}
               OR year::text = $1::text
             )
             ${hasBatchCourseCd ? 'AND ($2::text IS NULL OR course_cd::text = $2::text OR course_cd IS NULL)' : ''}`,
            hasBatchCourseCd ? [batchFilter, courseFilter] : [batchFilter],
          )
          .catch(() => []);
        const exactCourseBatches = courseFilter
          ? rawBatRows.filter((b: any) => String(b.course_cd || '').trim() === courseFilter)
          : [];
        return exactCourseBatches.length > 0 ? exactCourseBatches : rawBatRows;
      })(),
      (async (): Promise<any[]> => {
        if (!branchFilter || deptCols.size === 0) return [];
        const hasDeptBranchCd = deptCols.has('branch_cd');
        const hasDeptCourseCd = deptCols.has('course_cd');
        const rawDeptRows = await this.tenantSchemaService
          .queryInTenant(
            targetSlug,
            `SELECT id, code, name${hasDeptBranchCd ? ', branch_cd' : ''}${hasDeptCourseCd ? ', course_cd' : ''}
             FROM "${schema}".departments
             WHERE (
               id::text = $1::text
               OR LOWER(code::text) = LOWER($1::text)
               ${hasDeptBranchCd ? 'OR LOWER(branch_cd::text) = LOWER($1::text)' : ''}
             )
             ${hasDeptCourseCd ? 'AND ($2::text IS NULL OR course_cd::text = $2::text OR course_cd IS NULL)' : ''}`,
            hasDeptCourseCd ? [branchFilter, courseFilter] : [branchFilter],
          )
          .catch(() => []);
        const exactCourseDepts = courseFilter
          ? rawDeptRows.filter((d: any) => String(d.course_cd || '').trim() === courseFilter)
          : [];
        return exactCourseDepts.length > 0 ? exactCourseDepts : rawDeptRows;
      })(),
      (async (): Promise<string[]> => {
        if (!secFilter || secCols.size === 0) return [];
        const secRows = await this.tenantSchemaService
          .queryInTenant(
            targetSlug,
            `SELECT id, code, name
             FROM "${schema}".sections
             WHERE id::text = $1::text
                OR UPPER(TRIM(COALESCE(code::text, ''))) = ANY($2::text[])
                OR UPPER(TRIM(COALESCE(name::text, ''))) = ANY($2::text[])`,
            [secFilter, secTokens],
          )
          .catch(() => []);
        return secRows.map((r: any) => String(r.id));
      })(),
    ]);
    const matchedBatchIds = Array.from(new Set(batchMatches.map((b: any) => String(b.id))));
    const matchedBatchCodes = Array.from(
      new Set(
        batchMatches
          .flatMap((b: any) => [b.code, b.batch_cd, b.year])
          .filter(Boolean)
          .map((v: any) => String(v).trim()),
      ),
    );
    const preferredDept = deptMatches[0] || null;
    const branchTargets = Array.from(
      new Set(
        [branchFilter, ...deptMatches.flatMap((d: any) => [d.id, d.code, d.branch_cd])]
          .filter(Boolean)
          .map((v: any) => String(v).trim()),
      ),
    );
    const deptLabels = deptMatches.map((d: any) => String(d.name || '').trim()).filter(Boolean);

    return {
      schema,
      courseFilter,
      branchFilter,
      batchFilter,
      semFilter,
      secNormalizedCode,
      secTokens,
      secFilter,
      cleanSubCd,
      schemaCols,
      isArSessionUuid,
      isArStudentUuid,
      batchMatches,
      matchedBatchIds,
      matchedBatchCodes,
      preferredDept,
      branchTargets,
      deptLabels,
      matchedSectionIds,
    };
  }

  private buildAttendanceSessionFilterSql(
    ctx: Awaited<ReturnType<SrmsOperationsService['resolveAttendanceCohortContext']>>,
    options: { fdt?: string; tdt?: string; includeSubFilter?: boolean } = {},
  ) {
    const sessCols = ctx.schemaCols.get('attendance_sessions') || new Set<string>();
    const subCols = ctx.schemaCols.get('subjects') || new Set<string>();
    const tsCols = ctx.schemaCols.get('timetable_slots') || new Set<string>();
    const batCols = ctx.schemaCols.get('batches') || new Set<string>();

    const hasSessCancelled = sessCols.has('is_cancelled');
    const hasSessCourseCd = sessCols.has('course_cd');
    const hasSessBranchCd = sessCols.has('branch_cd');
    const hasSessBatchCd = sessCols.has('batch_cd');
    const hasSessBatchId = sessCols.has('batch_id');
    const hasSessSemCd = sessCols.has('sem_cd');
    const hasSessSecCd = sessCols.has('section_cd');
    const hasSessSlotId = sessCols.has('timetable_slot_id');
    const hasSessTopic = sessCols.has('topic_covered');
    const hasSubCourseCd = subCols.has('course_cd');
    const hasSubBranchCd = subCols.has('branch_cd');
    const hasSubDeptId = subCols.has('department_id');
    const hasSubAddInfo = subCols.has('sub_addinfo');
    const hasTs = tsCols.size > 0;
    const hasTsCourseCd = tsCols.has('course_cd');
    const hasTsBranchCd = tsCols.has('branch_cd');
    const hasTsBatchCd = tsCols.has('batch_cd');
    const hasTsSem = tsCols.has('semester');
    const hasTsSec = tsCols.has('section');
    const hasSessTsJoin = hasTs && hasSessSlotId;
    const hasSessBatJoin = batCols.size > 0 && hasSessBatchId;

    const params: any[] = [];
    const pushParam = (val: any) => {
      params.push(val);
      return `$${params.length}`;
    };

    const where: string[] = [...(hasSessCancelled ? ['sess.is_cancelled = false'] : [])];

    if (options.fdt && options.tdt) {
      const pFdt = pushParam(options.fdt);
      const pTdt = pushParam(options.tdt);
      where.push(`sess.session_date::date >= ${pFdt}::date`, `sess.session_date::date <= ${pTdt}::date`);
    }

    if (ctx.courseFilter) {
      const pCourse = pushParam(ctx.courseFilter);
      const conds: string[] = [];
      if (hasSessCourseCd) conds.push(`sess.course_cd::text = ${pCourse}::text`);
      if (hasSubCourseCd) conds.push(`sub.course_cd::text = ${pCourse}::text`);
      if (hasSessTsJoin && hasTsCourseCd) conds.push(`ts.course_cd::text = ${pCourse}::text`);
      if (hasSessBatJoin && batCols.has('course_cd')) conds.push(`b.course_cd::text = ${pCourse}::text`);
      if (conds.length > 0) where.push(`(${conds.join(' OR ')})`);
    }

    if (ctx.branchFilter && ctx.branchTargets.length > 0) {
      const pBranchArr = pushParam(ctx.branchTargets);
      const conds: string[] = [];
      if (hasSessBranchCd) conds.push(`sess.branch_cd::text = ANY(${pBranchArr}::text[])`);
      if (hasSubBranchCd) conds.push(`sub.branch_cd::text = ANY(${pBranchArr}::text[])`);
      if (hasSubDeptId) conds.push(`sub.department_id::text = ANY(${pBranchArr}::text[])`);
      if (hasSessTsJoin && hasTsBranchCd) conds.push(`ts.branch_cd::text = ANY(${pBranchArr}::text[])`);
      if (conds.length > 0) where.push(`(${conds.join(' OR ')})`);
    }

    if (ctx.batchFilter) {
      const pBatch = pushParam(ctx.batchFilter);
      const batchTargets = Array.from(new Set([ctx.batchFilter, ...ctx.matchedBatchCodes]));
      const conds: string[] = [];
      if (hasSessBatchCd) {
        if (batchTargets.length > 1) {
          conds.push(`sess.batch_cd::text = ANY(${pushParam(batchTargets)}::text[])`);
        } else {
          conds.push(`sess.batch_cd::text = ${pBatch}::text`);
        }
      }
      if (hasSessBatchId) {
        conds.push(`sess.batch_id::text = ${pBatch}::text`);
        if (ctx.matchedBatchIds.length > 0) {
          conds.push(`sess.batch_id::text = ANY(${pushParam(ctx.matchedBatchIds)}::text[])`);
        }
      }
      if (hasSessBatJoin) {
        if (ctx.matchedBatchCodes.length > 0) {
          conds.push(`b.code::text = ANY(${pushParam(ctx.matchedBatchCodes)}::text[])`);
        }
        if (batCols.has('batch_cd')) conds.push(`b.batch_cd::text = ${pBatch}::text`);
        conds.push(`b.code::text = ${pBatch}::text`);
      }
      if (hasSessTsJoin && hasTsBatchCd) conds.push(`ts.batch_cd::text = ${pBatch}::text`);
      if (conds.length > 0) where.push(`(${conds.join(' OR ')})`);
    }

    if (ctx.semFilter) {
      const pSem = pushParam(ctx.semFilter);
      const conds: string[] = [];
      if (hasSessSemCd) conds.push(`sess.sem_cd::text = ${pSem}::text`);
      if (hasSessTsJoin && hasTsSem) conds.push(`ts.semester::text = ${pSem}::text`);
      if (conds.length > 0) where.push(`(${conds.join(' OR ')})`);
    }

    if (ctx.secTokens.length > 0) {
      const pSec = pushParam(ctx.secTokens);
      const conds: string[] = [];
      if (hasSessSecCd) conds.push(`UPPER(TRIM(COALESCE(sess.section_cd::text, ''))) = ANY(${pSec}::text[])`);
      if (hasSessTsJoin && hasTsSec) conds.push(`UPPER(TRIM(COALESCE(ts.section::text, ''))) = ANY(${pSec}::text[])`);
      if (conds.length > 0) where.push(`(${conds.join(' OR ')})`);
    }

    if (options.includeSubFilter && ctx.cleanSubCd) {
      const pSub = pushParam(ctx.cleanSubCd);
      const conds = [
        `sub.code::text = ${pSub}::text`,
        ...(hasSubAddInfo ? [`sub.sub_addinfo::text = ${pSub}::text`] : []),
        `sess.subject_id::text = ${pSub}::text`,
        `sub.name::text ILIKE '%' || ${pSub}::text || '%'`,
        ...(hasSessTsJoin ? [`ts.topic::text ILIKE '%' || ${pSub}::text || '%'`] : []),
        ...(hasSessTopic ? [`sess.topic_covered::text ILIKE '%' || ${pSub}::text || '%'`] : []),
      ];
      where.push(`(${conds.join(' OR ')})`);
    }

    return {
      whereSql: where.length > 0 ? where.join(' AND ') : '1=1',
      params,
      hasSessTsJoin,
      hasSessBatJoin,
      hasSessSlotId,
      hasSessTopic,
      hasSessCourseCd,
      hasSessBranchCd,
      hasSessBatchCd,
      hasSessSemCd,
      hasSessSecCd,
      hasSubAddInfo,
      hasTsSec,
    };
  }

  private async fetchPgCohortStudents(
    targetSlug: string,
    ctx: Awaited<ReturnType<SrmsOperationsService['resolveAttendanceCohortContext']>>,
  ): Promise<any[]> {
    const studCols = ctx.schemaCols.get('students') || new Set<string>();
    if (studCols.size === 0) return [];
    const saCols = ctx.schemaCols.get('student_admissions') || new Set<string>();
    const secCols = ctx.schemaCols.get('sections') || new Set<string>();

    const hasStudBranchId = studCols.has('branch_id');
    const hasStudDeptId = studCols.has('department_id');
    const hasStudSectionId = studCols.has('section_id');
    const hasStudIsActive = studCols.has('is_active');
    const hasSa = saCols.size > 0;
    const hasSaCourseCode = saCols.has('course_code');
    const hasSaCourseId = saCols.has('course_id');
    const hasSaBranchId = saCols.has('branch_id');
    const hasSaBranchCode = saCols.has('branch_code');
    const hasSaBranchName = saCols.has('branch_name');
    const hasSaBatchId = saCols.has('batch_id');
    const hasSaBatchCode = saCols.has('batch_code');
    const hasSaSectionId = saCols.has('section_id');

    const batchConds = [
      's.batch_id::text = $2::text',
      's.batch_cd::text = $2::text',
      '(array_length($3::text[], 1) > 0 AND (s.batch_id::text = ANY($3::text[]) OR s.batch_cd::text = ANY($4::text[])))',
    ];
    if (hasSaBatchId) {
      batchConds.push('sa.batch_id::text = $2::text', '(array_length($3::text[], 1) > 0 AND sa.batch_id::text = ANY($3::text[]))');
    }
    if (hasSaBatchCode) {
      batchConds.push('sa.batch_code::text = $2::text', '(array_length($4::text[], 1) > 0 AND sa.batch_code::text = ANY($4::text[]))');
    }

    const courseConds = ['s.course_cd::text = $1::text'];
    if (hasSaCourseCode) courseConds.push('sa.course_code::text = $1::text');
    if (hasSaCourseId) courseConds.push('sa.course_id::text = $1::text');

    const joinSecTable = hasStudSectionId && secCols.size > 0;
    const studentQuery = `
      SELECT * FROM (
        SELECT DISTINCT ON (s.id)
               s.id,
               s.name AS stud_name,
               s.registration_no AS stud_reg_no,
               s.rollno AS stud_roll_no,
               s.course_cd,
               s.batch_cd,
               s.batch_id,
               s.photo_url,
               ${hasStudBranchId ? 's.branch_id::text' : 'NULL::text'} AS branch_id,
               ${hasStudDeptId ? 's.department_id::text' : 'NULL::text'} AS department_id,
               ${hasStudSectionId ? 's.section_id::text' : 'NULL::text'} AS section_id,
               ${hasSaCourseId ? 'sa.course_id::text' : 'NULL::text'} AS sa_course_id,
               ${hasSaCourseCode ? 'sa.course_code::text' : 'NULL::text'} AS sa_course_code,
               ${hasSaBranchId ? 'sa.branch_id::text' : 'NULL::text'} AS sa_branch_id,
               ${hasSaBranchCode ? 'sa.branch_code::text' : 'NULL::text'} AS sa_branch_code,
               ${hasSaBranchName ? 'sa.branch_name::text' : 'NULL::text'} AS sa_branch_name,
               ${hasSaSectionId ? 'sa.section_id::text' : 'NULL::text'} AS sa_section_id,
               ${joinSecTable ? 'sec.code::text' : 'NULL::text'} AS sec_code
        FROM "${ctx.schema}".students s
        ${hasSa ? `LEFT JOIN "${ctx.schema}".student_admissions sa ON sa.student_id::text = s.id::text` : ''}
        ${joinSecTable ? `LEFT JOIN "${ctx.schema}".sections sec ON sec.id::text = ${hasSaSectionId ? 'COALESCE(s.section_id, sa.section_id)' : 's.section_id'}::text` : ''}
        WHERE ($1::text IS NULL OR ${courseConds.join(' OR ')})
          AND ($2::text IS NULL OR ${batchConds.join(' OR ')})
          ${hasStudIsActive ? 'AND COALESCE(s.is_active, true) = true' : ''}
        ORDER BY s.id
      ) st
      ORDER BY COALESCE(NULLIF(TRIM(st.stud_reg_no), ''), st.stud_roll_no) ASC, st.stud_name ASC
    `;

    const rawStudentRows = await this.queryInTenantWithRetry(
      targetSlug,
      studentQuery,
      [ctx.courseFilter, ctx.batchFilter, ctx.matchedBatchIds, ctx.matchedBatchCodes],
      'studentRows',
    );

    return this.filterCohortStudentRows(rawStudentRows, {
      courseFilter: ctx.courseFilter,
      branchFilter: ctx.branchFilter,
      branchTargets: ctx.branchTargets,
      deptLabels: ctx.deptLabels,
      secFilter: ctx.secFilter,
      matchedSectionIds: ctx.matchedSectionIds,
      secTokens: ctx.secTokens,
    });
  }

  private reconcileAttListWithPgRoster(attList: any[], studentRows: any[]): any[] {
    if (!Array.isArray(attList) || attList.length === 0 || !Array.isArray(studentRows) || studentRows.length === 0) {
      return attList;
    }
    const allowedKeys = new Set<string>();
    for (const st of studentRows) {
      const reg = String(st.stud_reg_no || '').trim().toLowerCase();
      const roll = String(st.stud_roll_no || '').trim().toLowerCase();
      if (reg) allowedKeys.add(reg);
      if (roll) allowedKeys.add(roll);
    }
    if (allowedKeys.size === 0) return attList;

    // Intersect remote SRMS rows against active ERP cohort roster so legacy dropouts / transferred students never inflate 127 -> 187.
    const matched = attList.filter((stud: any) => {
      const reg = String(stud.stud_reg_no || '').trim().toLowerCase();
      const roll = String(stud.stud_roll_no || '').trim().toLowerCase();
      return (reg && allowedKeys.has(reg)) || (roll && allowedKeys.has(roll));
    });
    return matched.length > 0 ? matched : attList;
  }

  async getAttendanceDateRange(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    params: Record<string, any>,
  ) {
    const colg_cd = params.colg_cd ?? 1;
    const targetSlug = this.srmsMasterService.resolveScopedSlug(
      verifiedSlug,
      user,
      String(colg_cd),
      params.tenantSlug || params.tenant,
    );
    const ctx = await this.resolveAttendanceCohortContext(targetSlug, params);
    const sessCols = ctx.schemaCols.get('attendance_sessions') || new Set<string>();

    if (sessCols.size > 0) {
      const filter = this.buildAttendanceSessionFilterSql(ctx, { includeSubFilter: true });
      const hasTopic = filter.hasSessTopic;
      const isSyncedExpr = hasTopic ? `COALESCE(sess.topic_covered, '') LIKE 'Synced Attendance%'` : 'false';
      const isExcelExpr = hasTopic ? `COALESCE(sess.topic_covered, '') LIKE 'Excel Attendance Import%'` : 'false';
      // Native UUID join prevents 160s+ sequential scans caused by casting uuid `session_id::text`.
      const arSessionJoin = ctx.isArSessionUuid ? 'ar.session_id = f.id' : 'ar.session_id::text = f.id::text';

      const rows = await this.tenantSchemaService
        .queryInTenant(
          targetSlug,
          `WITH filtered AS (
             SELECT sess.id,
                    sess.session_date,
                    ${hasTopic ? 'sess.topic_covered' : 'NULL::text AS topic_covered'},
                    (${isSyncedExpr}) AS is_synced,
                    (${isExcelExpr}) AS is_excel
             FROM "${ctx.schema}".attendance_sessions sess
             LEFT JOIN "${ctx.schema}".subjects sub ON sub.id::text = sess.subject_id::text
             ${filter.hasSessTsJoin ? `LEFT JOIN "${ctx.schema}".timetable_slots ts ON ts.id::text = sess.timetable_slot_id::text` : ''}
             ${filter.hasSessBatJoin ? `LEFT JOIN "${ctx.schema}".batches b ON b.id::text = sess.batch_id::text` : ''}
             WHERE ${filter.whereSql}
           ),
           enriched AS (
             SELECT f.*,
                    EXISTS (SELECT 1 FROM "${ctx.schema}".attendance_records ar WHERE ${arSessionJoin}) AS has_rec,
                    EXISTS (SELECT 1 FROM "${ctx.schema}".attendance_records ar WHERE ${arSessionJoin} AND ar.status IN ('PRESENT','LATE')) AS has_pres
             FROM filtered f
           )
           SELECT
             COUNT(*) FILTER (WHERE NOT is_synced AND has_rec)::int AS real_rec_cnt,
             MIN(session_date::date) FILTER (WHERE NOT is_synced AND has_rec)::text AS min_real_rec_dt,
             MAX(session_date::date) FILTER (WHERE NOT is_synced AND has_rec)::text AS max_real_rec_dt,
             BOOL_OR(is_excel) FILTER (WHERE NOT is_synced AND has_rec) AS has_excel_rec,
             COUNT(*) FILTER (WHERE NOT is_synced)::int AS real_any_cnt,
             MIN(session_date::date) FILTER (WHERE NOT is_synced)::text AS min_real_any_dt,
             MAX(session_date::date) FILTER (WHERE NOT is_synced)::text AS max_real_any_dt,
             COUNT(*) FILTER (WHERE is_synced AND has_pres)::int AS synced_pres_cnt,
             MIN(session_date::date) FILTER (WHERE is_synced AND has_pres)::text AS min_synced_dt,
             MAX(session_date::date) FILTER (WHERE is_synced AND has_pres)::text AS max_synced_dt,
             MIN(topic_covered) FILTER (WHERE is_synced AND has_pres) AS sample_synced_topic
           FROM enriched`,
          filter.params,
        )
        .catch(() => []);

      const row = rows?.[0];
      if (row) {
        if (Number(row.real_rec_cnt || 0) > 0 && row.min_real_rec_dt && row.max_real_rec_dt) {
          return {
            success: true,
            hasData: true,
            minDate: row.min_real_rec_dt,
            maxDate: row.max_real_rec_dt,
            source: row.has_excel_rec ? 'EXCEL' : 'MANUAL',
            sessionCount: Number(row.real_rec_cnt),
          };
        }
        if (Number(row.real_any_cnt || 0) > 0 && row.min_real_any_dt && row.max_real_any_dt) {
          return {
            success: true,
            hasData: true,
            minDate: row.min_real_any_dt,
            maxDate: row.max_real_any_dt,
            source: 'MANUAL',
            sessionCount: Number(row.real_any_cnt),
          };
        }
        if (Number(row.synced_pres_cnt || 0) > 0) {
          const topicMatch = String(row.sample_synced_topic || '').match(/(\d{4}-\d{2}-\d{2})\s+to\s+(\d{4}-\d{2}-\d{2})/);
          const minDate = topicMatch?.[1] || row.min_synced_dt;
          const maxDate = topicMatch?.[2] || row.max_synced_dt;
          if (minDate && maxDate) {
            return {
              success: true,
              hasData: true,
              minDate,
              maxDate,
              source: 'SYNCED',
              sessionCount: Number(row.synced_pres_cnt),
            };
          }
        }
      }
    }

    const tsCols = ctx.schemaCols.get('timetable_slots') || new Set<string>();
    if (tsCols.size > 0 && tsCols.has('effective_from') && tsCols.has('effective_until')) {
      const tsParams: any[] = [];
      const pushTs = (val: any) => {
        tsParams.push(val);
        return `$${tsParams.length}`;
      };
      const tsWhere = ['ts.effective_from IS NOT NULL', 'ts.effective_until IS NOT NULL'];
      if (ctx.courseFilter && tsCols.has('course_cd')) {
        tsWhere.push(`ts.course_cd::text = ${pushTs(ctx.courseFilter)}::text`);
      }
      if (ctx.branchFilter && ctx.branchTargets.length > 0 && tsCols.has('branch_cd')) {
        tsWhere.push(`ts.branch_cd::text = ANY(${pushTs(ctx.branchTargets)}::text[])`);
      }
      if (ctx.batchFilter) {
        const bTargets = Array.from(new Set([ctx.batchFilter, ...ctx.matchedBatchCodes, ...ctx.matchedBatchIds]));
        if (tsCols.has('batch_cd')) {
          tsWhere.push(`ts.batch_cd::text = ANY(${pushTs(bTargets)}::text[])`);
        }
      }
      if (ctx.semFilter && tsCols.has('semester')) {
        tsWhere.push(`ts.semester::text = ${pushTs(ctx.semFilter)}::text`);
      }
      if (ctx.secTokens.length > 0 && tsCols.has('section')) {
        tsWhere.push(`UPPER(TRIM(COALESCE(ts.section::text, ''))) = ANY(${pushTs(ctx.secTokens)}::text[])`);
      }
      const tsRows = await this.tenantSchemaService
        .queryInTenant(
          targetSlug,
          `SELECT MIN(ts.effective_from::date)::text AS min_dt, MAX(ts.effective_until::date)::text AS max_dt, COUNT(*)::int AS cnt
           FROM "${ctx.schema}".timetable_slots ts
           WHERE ${tsWhere.join(' AND ')}`,
          tsParams,
        )
        .catch(() => []);
      if (Number(tsRows?.[0]?.cnt || 0) > 0 && tsRows[0].min_dt && tsRows[0].max_dt) {
        return {
          success: true,
          hasData: true,
          minDate: tsRows[0].min_dt,
          maxDate: tsRows[0].max_dt,
          source: 'SCHEDULE',
          sessionCount: Number(tsRows[0].cnt),
        };
      }
    }

    return { success: true, hasData: false, minDate: null, maxDate: null, source: null, sessionCount: 0 };
  }

  async getStudentAttendance(
    verifiedSlug: string,
    user: JwtPayload | undefined,
    params: Record<string, any>,
  ) {
    const colg_cd = params.colg_cd ?? 1;
    const course_cd = params.course_cd ?? 1;
    const branch_cd = params.branch_cd ?? 1;
    const batch_cd = params.batch_cd ?? 17;
    const sem_cd = params.sem_cd ?? 5;
    const section_cd = params.section_cd ?? null;
    const fdtRaw = params.fdt ?? '2026-07-01';
    const tdtRaw = params.tdt ?? '2026-07-31';

    const normFdt = this.normalizeDateToIso(fdtRaw) || '2026-07-01';
    const normTdt = this.normalizeDateToIso(tdtRaw) || '2026-07-31';
    const targetSlug = this.srmsMasterService.resolveScopedSlug(
      verifiedSlug,
      user,
      String(colg_cd),
      params.tenantSlug || params.tenant,
    );
    const schema = `tenant_${targetSlug}`;
    const isSrms = isSrmsTenant(targetSlug);

    const ctx = await this.resolveAttendanceCohortContext(targetSlug, params);
    const {
      courseFilter,
      branchFilter,
      batchFilter,
      semFilter,
      secNormalizedCode,
      secTokens,
      secFilter,
      cleanSubCd,
      schemaCols,
      batchMatches,
      matchedBatchIds,
      matchedBatchCodes,
      preferredDept,
      branchTargets,
    } = ctx;

    const batCols = schemaCols.get('batches') || new Set<string>();
    const sessCols = schemaCols.get('attendance_sessions') || new Set<string>();
    const subCols = schemaCols.get('subjects') || new Set<string>();
    const tsCols = schemaCols.get('timetable_slots') || new Set<string>();

    const studentRows = await this.fetchPgCohortStudents(targetSlug, ctx);

    // Check quickly via index-backed EXISTS if PostgreSQL already has uploaded/manual records for this cohort & window.
    let pgHasRealAttendance = false;
    if (sessCols.size > 0) {
      const checkFilter = this.buildAttendanceSessionFilterSql(ctx, { fdt: normFdt, tdt: normTdt, includeSubFilter: true });
      const checkTopic = checkFilter.hasSessTopic ? `AND COALESCE(sess.topic_covered, '') NOT LIKE 'Synced Attendance%'` : '';
      const arSessJoin = ctx.isArSessionUuid ? 'ar.session_id = sess.id' : 'ar.session_id::text = sess.id::text';
      const checkRows = await this.tenantSchemaService
        .queryInTenant(
          targetSlug,
          `SELECT EXISTS (
             SELECT 1
             FROM "${schema}".attendance_sessions sess
             LEFT JOIN "${schema}".subjects sub ON sub.id::text = sess.subject_id::text
             ${checkFilter.hasSessTsJoin ? `LEFT JOIN "${schema}".timetable_slots ts ON ts.id::text = sess.timetable_slot_id::text` : ''}
             ${checkFilter.hasSessBatJoin ? `LEFT JOIN "${schema}".batches b ON b.id::text = sess.batch_id::text` : ''}
             WHERE ${checkFilter.whereSql} ${checkTopic}
               AND EXISTS (SELECT 1 FROM "${schema}".attendance_records ar WHERE ${arSessJoin})
           ) AS has_real`,
          checkFilter.params,
        )
        .catch(() => []);
      pgHasRealAttendance = Boolean(checkRows?.[0]?.has_real);
    }

    let attList: any[] = [];
    let totList: any[] = [];

    if (isSrms && (params.forceSync === true || !pgHasRealAttendance)) {
      const [attRaw, totRaw] = await Promise.all([
        srmsPost('Student/Get_stud_att_with_subCd', {
          batch_cd: Number(batch_cd),
          colg_cd: Number(colg_cd || 1),
          course_cd: Number(course_cd),
          branch_cd: Number(branch_cd),
          sem_cd: Number(sem_cd),
          section_cd: Number(section_cd || 1),
          fdt: normFdt,
          tdt: normTdt,
        }).catch(() => []),
        srmsPost('Student/Get_stud_Tot_att', {
          batch_cd: Number(batch_cd),
          colg_cd: Number(colg_cd || 1),
          course_cd: Number(course_cd),
          branch_cd: Number(branch_cd),
        }).catch(() => []),
      ]);
      attList = this.reconcileAttListWithPgRoster(Array.isArray(attRaw) ? attRaw : [], studentRows);
      totList = Array.isArray(totRaw) ? totRaw : [];

      const srmsHasAnyPresent = attList.some(
        (stud: any) =>
          Array.isArray(stud?.subjects) &&
          stud.subjects.some((sub: any) => {
            const m = String(sub?.attendance || '').match(/(\d+)\/(\d+)/);
            return m && parseInt(m[1], 10) > 0;
          }),
      );

      // Never overwrite real PostgreSQL uploaded/manual records with stale 0/X zero summaries from legacy SRMS.
      if (!srmsHasAnyPresent && pgHasRealAttendance) {
        attList = [];
      }

      const syncKey = `${targetSlug}:${course_cd}:${branch_cd}:${batch_cd}:${sem_cd}:${section_cd ?? 'all'}:${normFdt}:${normTdt}`;
      const lastSyncedAt = this.syncPersistCooldown.get(syncKey) || 0;
      const shouldPersistSync = Boolean(params.forceSync) || Date.now() - lastSyncedAt > 120000;

      if (attList.length > 0 && srmsHasAnyPresent && !pgHasRealAttendance && shouldPersistSync) {
        this.syncPersistCooldown.set(syncKey, Date.now());
        this.persistSyncToDatabase(targetSlug, attList, {
          colg_cd,
          course_cd,
          branch_cd,
          batch_cd,
          sem_cd,
          section_cd,
          fdt: normFdt,
          tdt: normTdt,
        }).catch((e) => this.logger.warn(`persistSyncToDatabase skipped: ${e?.message || e}`));
      }
    }

    if (attList.length > 0) {
      const totMap = new Map<string, string>();
      totList.forEach((item: any) => {
        if (item.stud_reg_no) totMap.set(String(item.stud_reg_no).trim(), item.TotalPresentPercentage || '0.00%');
      });

      const subjectMap = new Map<string, { sub_cd: string; sub_name: string; sub_addinfo?: string }>();
      attList.forEach((stud: any) => {
        for (const sub of Array.isArray(stud.subjects) ? stud.subjects : []) {
          if (sub.sub_cd && sub.sub_name && !subjectMap.has(String(sub.sub_cd))) {
            const rawAddInfo = String(sub.sub_addinfo ?? '').trim();
            const distinctAddInfo = rawAddInfo && rawAddInfo.toLowerCase() !== String(sub.sub_cd).toLowerCase() ? rawAddInfo : undefined;
            subjectMap.set(String(sub.sub_cd), {
              sub_cd: String(sub.sub_cd),
              sub_name: String(sub.sub_name),
              ...(distinctAddInfo ? { sub_addinfo: distinctAddInfo } : {}),
            });
          }
        }
      });

      const manualCourse = this.normalizeCohortParam(course_cd);
      const manualSem = this.normalizeCohortParam(sem_cd);
      const { tokens: manualSecTokens } = this.normalizeSectionFilter(section_cd);
      const manualCols = await this.getSchemaColumnsMap(targetSlug, ['attendance_sessions', 'timetable_slots']);
      const mSessCols = manualCols.get('attendance_sessions') || new Set<string>();
      const mTsCols = manualCols.get('timetable_slots') || new Set<string>();
      const courseCondParts = ['ts.course_cd::text = $3::text', 'sub.course_cd::text = $3::text'];
      if (mSessCols.has('course_cd')) courseCondParts.push('sess.course_cd::text = $3::text');
      const semCondParts: string[] = [];
      if (mSessCols.has('sem_cd')) semCondParts.push('sess.sem_cd::text = $4::text');
      if (mTsCols.has('semester')) semCondParts.push('ts.semester::text = $4::text');
      const secExprParts: string[] = [];
      if (mSessCols.has('section_cd')) secExprParts.push('sess.section_cd::text');
      if (mTsCols.has('section')) secExprParts.push('ts.section::text');
      const secExpr = secExprParts.length > 0 ? `COALESCE(${secExprParts.join(', ')}, '')` : `''`;

      const manualRows = await this.tenantSchemaService
        .queryInTenant(
          targetSlug,
          `SELECT sess.id AS session_id, sess.subject_id, sess.session_date,
                  COALESCE(sub.code, sub.sub_addinfo, sess.topic_covered, sess.subject_id::text, 'LEC') AS sub_cd,
                  COALESCE(sess.topic_covered, sub.name, 'Lecture') AS sub_name,
                  sub.sub_addinfo AS sub_addinfo,
                  ar.student_id, ar.status, s.registration_no, s.rollno
           FROM "${schema}".attendance_sessions sess
           JOIN "${schema}".attendance_records ar ON ar.session_id::text = sess.id::text
           JOIN "${schema}".students s ON s.id::text = ar.student_id::text
           LEFT JOIN "${schema}".subjects sub ON sub.id::text = sess.subject_id::text
           LEFT JOIN "${schema}".timetable_slots ts ON ts.id::text = sess.timetable_slot_id::text
           WHERE sess.is_cancelled = false
             AND COALESCE(sess.topic_covered, '') NOT LIKE 'Synced Attendance%'
             AND COALESCE(sess.topic_covered, '') NOT LIKE 'Excel Attendance Import%'
             AND sess.session_date::date >= $1::date AND sess.session_date::date <= $2::date
             AND ($3::text IS NULL OR s.course_cd::text = $3::text OR s.course_cd IS NULL)
             AND ($3::text IS NULL OR ${courseCondParts.join(' OR ')})
             ${semCondParts.length > 0 ? `AND ($4::text IS NULL OR ${semCondParts.join(' OR ')})` : ''}
             ${secExprParts.length > 0 ? `AND (array_length($5::text[], 1) IS NULL OR UPPER(TRIM(${secExpr})) = ANY($5::text[]))` : ''}`,
          [
            normFdt,
            normTdt,
            manualCourse,
            ...(semCondParts.length > 0 || secExprParts.length > 0 ? [manualSem] : []),
            ...(secExprParts.length > 0 ? [manualSecTokens.length > 0 ? manualSecTokens : null] : []),
          ],
        )
        .catch((e) => {
          this.logger.warn(`manualRows query warning: ${e?.message || e}`);
          return [];
        });

      if (manualRows.length > 0) {
        const manualByStudent = new Map<string, Map<string, { present: number; total: number; sub_name: string }>>();
        manualRows.forEach((r: any) => {
          const keys = [r.registration_no, r.rollno].filter(Boolean).map((k) => String(k).trim());
          const subCd = String(r.sub_cd);
          const isPres = r.status === 'PRESENT' || r.status === 'LATE';
          const existsByName = Array.from(subjectMap.values()).some(
            (s) => s.sub_name.toLowerCase().trim() === r.sub_name.toLowerCase().trim(),
          );
          const rawAddInfo = String(r.sub_addinfo ?? '').trim();
          const distinctAddInfo = rawAddInfo && rawAddInfo.toLowerCase() !== subCd.toLowerCase() ? rawAddInfo : undefined;
          if (!subjectMap.has(subCd) && !existsByName) {
            subjectMap.set(subCd, {
              sub_cd: subCd,
              sub_name: r.sub_name,
              ...(distinctAddInfo ? { sub_addinfo: distinctAddInfo } : {}),
            });
          } else if (distinctAddInfo) {
            const matchedSub = subjectMap.get(subCd) || Array.from(subjectMap.values()).find((s) => s.sub_name.toLowerCase().trim() === r.sub_name.toLowerCase().trim());
            if (matchedSub && !matchedSub.sub_addinfo) matchedSub.sub_addinfo = distinctAddInfo;
          }
          keys.forEach((k) => {
            if (!manualByStudent.has(k)) manualByStudent.set(k, new Map());
            const m = manualByStudent.get(k)!;
            if (!m.has(subCd)) m.set(subCd, { present: 0, total: 0, sub_name: r.sub_name });
            const stat = m.get(subCd)!;
            stat.total += 1;
            if (isPres) stat.present += 1;
          });
        });

        attList = attList.map((stud: any) => {
          const mData =
            manualByStudent.get(String(stud.stud_reg_no || '').trim()) ||
            manualByStudent.get(String(stud.stud_roll_no || '').trim());
          if (!mData || mData.size === 0) return stud;
          const updatedSubs: any[] = [];
          const handled = new Set<string>();
          for (const sub of Array.isArray(stud.subjects) ? stud.subjects : []) {
            const sc = String(sub.sub_cd || '');
            const sn = String(sub.sub_name || '').trim().toLowerCase();
            let matchedKey: string | null = mData.has(sc) ? sc : null;
            if (!matchedKey) {
              for (const [mCode, mStat] of Array.from(mData.entries())) {
                const mName = String(mStat.sub_name || '').trim().toLowerCase();
                if (mName === sn || (sn.length >= 2 && (mName.includes(sn) || sn.includes(mName)))) {
                  matchedKey = mCode;
                  break;
                }
              }
            }
            if (matchedKey) {
              handled.add(matchedKey);
              const mStat = mData.get(matchedKey)!;
              const match = String(sub.attendance || '').match(/(\d+)\/(\d+)/);
              const np = (match ? parseInt(match[1], 10) : 0) + mStat.present;
              const nt = (match ? parseInt(match[2], 10) : 0) + mStat.total;
              updatedSubs.push({ ...sub, attendance: `${np}/${nt} (${nt > 0 ? ((np / nt) * 100).toFixed(2) : '0.00'}%)` });
            } else {
              updatedSubs.push(sub);
            }
          }
          mData.forEach((mStat, sc) => {
            if (!handled.has(sc)) {
              const pct = mStat.total > 0 ? ((mStat.present / mStat.total) * 100).toFixed(2) : '0.00';
              updatedSubs.push({ sub_cd: sc, sub_name: mStat.sub_name, attendance: `${mStat.present}/${mStat.total} (${pct}%)` });
            }
          });
          return { ...stud, AttendanceType: 'CCTV + MANUAL', subjects: updatedSubs };
        });
      }

      const subjectList = Array.from(subjectMap.values());
      const subjectColumns = subjectList.map((s) => s.sub_name);
      const students = attList.map((stud: any, idx: number) => {
        const regNo = String(stud.stud_reg_no || '').trim();
        let totalConducted = 0;
        let totalAttended = 0;
        for (const sub of Array.isArray(stud.subjects) ? stud.subjects : []) {
          const match = String(sub.attendance || '').match(/(\d+)\/(\d+)/);
          if (match) {
            totalAttended += parseInt(match[1], 10);
            totalConducted += parseInt(match[2], 10);
          }
        }
        const totPct =
          totalConducted > 0
            ? `${((totalAttended / totalConducted) * 100).toFixed(2)}%`
            : totMap.get(regNo) || stud.TotalPresentPercentage || '0.00%';
        const studentObj: Record<string, any> = {
          ...stud,
          s_no: idx + 1,
          TotalPresentPercentage: totPct,
          subjects: stud.subjects || [],
        };
        for (const sub of Array.isArray(stud.subjects) ? stud.subjects : []) {
          studentObj[sub.sub_name] = sub.attendance;
          studentObj[`sub_cd_${sub.sub_name}`] = sub.sub_cd;
        }
        return studentObj;
      });
      return { success: true, data: students, subjectList, subjectColumns, count: students.length };
    }

    if (
      isSrms &&
      String(course_cd) === '1' &&
      (String(branch_cd) === '1' || !branch_cd) &&
      (String(batch_cd) === '17' || String(batch_cd) === '2024') &&
      (String(sem_cd) === '5' || !sem_cd)
    ) {
      const btechResult = await this.serveBTechCseBatch17Attendance(targetSlug, {
        isJulySearch: normFdt >= '2026-07-01' && normTdt <= '2026-07-31',
        isAugustSearch: normFdt >= '2026-08-01' && normTdt <= '2026-08-31',
        section_cd,
        normFdt,
        normTdt,
        cleanSubCd,
      });
      if (btechResult?.success && Array.isArray(btechResult.data) && btechResult.data.length > 0) {
        return btechResult;
      }
    }

    const hasSubCourseCd = subCols.has('course_cd');
    const hasSubBranchCd = subCols.has('branch_cd');
    const hasSubDeptId = subCols.has('department_id');
    const hasTs = tsCols.size > 0;
    const hasTsCourseCd = tsCols.has('course_cd');
    const hasTsBranchCd = tsCols.has('branch_cd');
    const hasTsBatchCd = tsCols.has('batch_cd');
    const hasTsBatchId = tsCols.has('batch_id');
    const hasTsSem = tsCols.has('semester');
    const hasTsSec = tsCols.has('section');
    const hasTsBatJoin = batCols.size > 0 && hasTsBatchId;
    const hasSubAddInfo = subCols.has('sub_addinfo');

    let sessionRows: any[] = [];
    if (sessCols.size > 0) {
      const sessFilter = this.buildAttendanceSessionFilterSql(ctx, { fdt: normFdt, tdt: normTdt, includeSubFilter: true });
      sessionRows = await this.queryInTenantWithRetry(
        targetSlug,
        `SELECT sess.id AS session_id, sess.subject_id, sess.session_date,
                  ${sessFilter.hasSessSlotId ? 'sess.timetable_slot_id' : 'NULL AS timetable_slot_id'},
                  ${sessFilter.hasSessTopic ? 'sess.topic_covered' : 'NULL AS topic_covered'},
                  ${sessFilter.hasSessCourseCd ? 'sess.course_cd' : 'NULL AS course_cd'},
                  ${sessFilter.hasSessBranchCd ? 'sess.branch_cd' : 'NULL AS branch_cd'},
                  ${sessFilter.hasSessBatchCd ? 'sess.batch_cd' : 'NULL AS batch_cd'},
                  ${sessFilter.hasSessSemCd ? 'sess.sem_cd' : 'NULL AS sem_cd'},
                  ${sessFilter.hasSessSecCd ? 'sess.section_cd' : 'NULL AS section_cd'},
                  ${sessFilter.hasSessTopic ? `COALESCE(sess.topic_covered, '') LIKE 'Synced Attendance%'` : 'false'} AS is_synced,
                  COALESCE(sub.code${sessFilter.hasSubAddInfo ? ', sub.sub_addinfo' : ''}${sessFilter.hasSessTsJoin ? ', ts.topic, ts.competency_codes' : ''}${sessFilter.hasSessTopic ? ', sess.topic_covered' : ''}, 'LEC') AS sub_cd,
                  COALESCE(sub.name${sessFilter.hasSessTsJoin ? ', ts.topic, ts.description' : ''}${sessFilter.hasSessTopic ? ', sess.topic_covered' : ''}, 'Subject') AS sub_name,
                  ${sessFilter.hasSubAddInfo ? 'sub.sub_addinfo' : 'NULL'} AS sub_addinfo,
                  COALESCE(${sessFilter.hasSessSecCd ? 'sess.section_cd::text' : 'NULL'}${sessFilter.hasSessTsJoin && sessFilter.hasTsSec ? ', ts.section' : ''}, '1') AS resolved_section
           FROM "${schema}".attendance_sessions sess
           LEFT JOIN "${schema}".subjects sub ON sub.id::text = sess.subject_id::text
           ${sessFilter.hasSessTsJoin ? `LEFT JOIN "${schema}".timetable_slots ts ON ts.id::text = sess.timetable_slot_id::text` : ''}
           ${sessFilter.hasSessBatJoin ? `LEFT JOIN "${schema}".batches b ON b.id::text = sess.batch_id::text` : ''}
           WHERE ${sessFilter.whereSql}`,
        sessFilter.params,
        'sessionRows',
      );
    }

    let scheduledSlots: any[] = [];
    if (hasTs) {
      const tsParams: any[] = [normFdt, normTdt];
      const pushTsParam = (val: any) => {
        tsParams.push(val);
        return `$${tsParams.length}`;
      };
      const tsWhere: string[] = [
        'ts.effective_from IS NOT NULL',
        'ts.effective_until IS NOT NULL',
        'ts.effective_from::date <= $2::date',
        'ts.effective_until::date >= $1::date',
      ];

      if (courseFilter) {
        const pCourse = pushTsParam(courseFilter);
        const conds: string[] = [];
        if (hasTsCourseCd) conds.push(`ts.course_cd::text = ${pCourse}::text`);
        if (hasSubCourseCd) conds.push(`sub.course_cd::text = ${pCourse}::text`);
        if (hasTsBatJoin && batCols.has('course_cd')) conds.push(`b.course_cd::text = ${pCourse}::text`);
        if (conds.length > 0) tsWhere.push(`(${conds.join(' OR ')})`);
      }

      if (branchFilter && branchTargets.length > 0) {
        const pBranchArr = pushTsParam(branchTargets);
        const conds: string[] = [];
        if (hasTsBranchCd) conds.push(`ts.branch_cd::text = ANY(${pBranchArr}::text[])`);
        if (hasSubBranchCd) conds.push(`sub.branch_cd::text = ANY(${pBranchArr}::text[])`);
        if (hasSubDeptId) conds.push(`sub.department_id::text = ANY(${pBranchArr}::text[])`);
        if (conds.length > 0) tsWhere.push(`(${conds.join(' OR ')})`);
      }

      if (batchFilter) {
        const pBatch = pushTsParam(batchFilter);
        const conds: string[] = [];
        if (hasTsBatchCd) conds.push(`ts.batch_cd::text = ${pBatch}::text`);
        if (hasTsBatchId) {
          conds.push(`ts.batch_id::text = ${pBatch}::text`);
          if (matchedBatchIds.length > 0) {
            conds.push(`ts.batch_id::text = ANY(${pushTsParam(matchedBatchIds)}::text[])`);
          }
        }
        if (hasTsBatJoin) {
          if (matchedBatchCodes.length > 0) {
            conds.push(`b.code::text = ANY(${pushTsParam(matchedBatchCodes)}::text[])`);
          }
          if (batCols.has('batch_cd')) conds.push(`b.batch_cd::text = ${pBatch}::text`);
          conds.push(`b.code::text = ${pBatch}::text`);
        }
        if (conds.length > 0) tsWhere.push(`(${conds.join(' OR ')})`);
      }

      if (semFilter && hasTsSem) {
        tsWhere.push(`ts.semester::text = ${pushTsParam(semFilter)}::text`);
      }

      if (secTokens.length > 0 && hasTsSec) {
        tsWhere.push(`UPPER(TRIM(COALESCE(ts.section::text, ''))) = ANY(${pushTsParam(secTokens)}::text[])`);
      }

      if (cleanSubCd) {
        const pSub = pushTsParam(cleanSubCd);
        const conds = [
          `sub.code::text = ${pSub}::text`,
          ...(hasSubAddInfo ? [`sub.sub_addinfo::text = ${pSub}::text`] : []),
          `ts.subject_id::text = ${pSub}::text`,
          `sub.name::text ILIKE '%' || ${pSub}::text || '%'`,
          `ts.topic::text ILIKE '%' || ${pSub}::text || '%'`,
        ];
        tsWhere.push(`(${conds.join(' OR ')})`);
      }

      scheduledSlots = await this.tenantSchemaService
        .queryInTenant(
          targetSlug,
          `SELECT ts.id, ts.subject_id,
                  COALESCE(sub.code${hasSubAddInfo ? ', sub.sub_addinfo' : ''}, ts.topic, ts.competency_codes, 'LEC') AS sub_cd,
                  COALESCE(sub.name, ts.topic, ts.description, 'Subject') AS sub_name,
                  ${hasSubAddInfo ? 'sub.sub_addinfo' : 'NULL'} AS sub_addinfo,
                  ts.section, ts.effective_from, ts.effective_until
           FROM "${schema}".timetable_slots ts
           LEFT JOIN "${schema}".subjects sub ON sub.id::text = ts.subject_id::text
           ${hasTsBatJoin ? `LEFT JOIN "${schema}".batches b ON b.id::text = ts.batch_id::text` : ''}
           WHERE ${tsWhere.join(' AND ')}`,
          tsParams,
        )
        .catch(() => []);
    }

    const studentIds = studentRows.map((s: any) => String(s.id));
    const hasRealNonSyncedSessions = sessionRows.some((s: any) => !s.is_synced);
    const presentSyncedSessIds = new Set<string>();
    if (!hasRealNonSyncedSessions && sessionRows.some((s: any) => s.is_synced) && studentIds.length > 0) {
      const syncedIds = sessionRows.filter((s: any) => s.is_synced).map((s: any) => String(s.session_id));
      const arSessFilter = ctx.isArSessionUuid ? 'ar.session_id = ANY($1::uuid[])' : 'ar.session_id::text = ANY($1::text[])';
      const arStudFilter = ctx.isArStudentUuid ? 'ar.student_id = ANY($2::uuid[])' : 'ar.student_id::text = ANY($2::text[])';
      const presRows = await this.queryInTenantWithRetry(
        targetSlug,
        `SELECT DISTINCT ar.session_id::text AS session_id FROM "${schema}".attendance_records ar WHERE ${arSessFilter} AND ${arStudFilter} AND ar.status IN ('PRESENT','LATE')`,
        [syncedIds, studentIds],
        'presentSyncedSessIds',
      );
      presRows.forEach((r: any) => presentSyncedSessIds.add(String(r.session_id)));
    }
    // Drop stale `Synced Attendance` summary shells whenever real lecture data exists or synced sessions have 0 present records.
    const activeSessionRows = sessionRows.filter((s: any) =>
      hasRealNonSyncedSessions ? !s.is_synced : !s.is_synced || presentSyncedSessIds.has(String(s.session_id)),
    );

    const subjectMap = new Map<string, { sub_cd: string; sub_name: string; sub_addinfo?: string }>();
    for (const entry of [...activeSessionRows, ...scheduledSlots]) {
      const k = String(entry.sub_cd || entry.subject_id || entry.sub_name).trim();
      const distinctAddInfo = cleanSubjectAddInfo(entry.sub_addinfo, entry.sub_cd) || undefined;
      if (!subjectMap.has(k)) {
        subjectMap.set(k, {
          sub_cd: String(entry.sub_cd || 'LEC').trim(),
          sub_name: String(entry.sub_name).trim(),
          ...(distinctAddInfo ? { sub_addinfo: distinctAddInfo } : {}),
        });
      } else if (distinctAddInfo && !subjectMap.get(k)!.sub_addinfo) {
        subjectMap.get(k)!.sub_addinfo = distinctAddInfo;
      }
    }
    const subjectList = Array.from(subjectMap.values());
    const subjectColumns = subjectList.map((s) => s.sub_name);

    const activeSessIds = activeSessionRows.map((s: any) => String(s.session_id));
    const activeSubKeys = activeSessionRows.map((s: any) => String(s.sub_cd || s.subject_id || s.sub_name).trim());
    const sessTypeCast = ctx.isArSessionUuid ? 'uuid' : 'text';
    const arSessJoin = ctx.isArSessionUuid ? 'ar.session_id = m.sess_id' : 'ar.session_id::text = m.sess_id';
    const arStudWhere = ctx.isArStudentUuid ? 'ar.student_id = ANY($3::uuid[])' : 'ar.student_id::text = ANY($3::text[])';
    const hasBatName = batCols.has('name');

    // Aggregate present/total counts inside PostgreSQL over native indexes instead of streaming 50k+ rows over the network.
    const [aggRows, instRow, courseRow, batchRow] = await Promise.all([
      studentIds.length > 0 && activeSessIds.length > 0
        ? this.queryInTenantWithRetry(
          targetSlug,
          `SELECT ar.student_id::text AS student_id,
                    m.sub_key,
                    COUNT(*)::int AS total_cnt,
                    COUNT(*) FILTER (WHERE ar.status IN ('PRESENT', 'LATE'))::int AS present_cnt
             FROM "${schema}".attendance_records ar
             JOIN unnest($1::${sessTypeCast}[], $2::text[]) AS m(sess_id, sub_key) ON ${arSessJoin}
             WHERE ${arStudWhere}
             GROUP BY ar.student_id, m.sub_key`,
          [activeSessIds, activeSubKeys, studentIds],
          'aggAttendanceRows',
        )
        : Promise.resolve([]),
      this.tenantSchemaService
        .queryInTenant(targetSlug, `SELECT name FROM "${schema}".colleges WHERE colg_cd::text = $1::text OR code::text = $1::text OR id::text = $1::text LIMIT 1`, [String(colg_cd || '1')])
        .catch(() => []),
      courseFilter
        ? this.tenantSchemaService.queryInTenant(targetSlug, `SELECT name FROM "${schema}".courses WHERE code::text = $1::text OR id::text = $1::text LIMIT 1`, [courseFilter]).catch(() => [])
        : Promise.resolve([]),
      batchMatches.length > 0
        ? Promise.resolve(batchMatches)
        : batchFilter && batCols.size > 0
          ? this.tenantSchemaService
            .queryInTenant(
              targetSlug,
              `SELECT ${hasBatName ? 'name' : 'code AS name'}, year FROM "${schema}".batches WHERE id::text = $1::text OR code::text = $1::text LIMIT 1`,
              [batchFilter],
            )
            .catch(() => [])
          : Promise.resolve([]),
    ]);

    const dynamicColgName =
      instRow?.[0]?.name ||
      targetSlug
        .split('-')
        .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    const dynamicCourseName = courseRow?.[0]?.name || (courseFilter ? `Course ${courseFilter}` : 'Course');
    const dynamicBranchName = preferredDept?.name || (branchFilter ? `Branch ${branchFilter}` : 'Department');
    const dynamicBatchName = batchRow?.[0]?.name || (batchRow?.[0]?.year ? `Batch ${batchRow[0].year}` : (batchFilter ? `Batch ${batchFilter}` : 'Batch'));

    const studentRecordMap = new Map<string, Map<string, { present: number; total: number }>>();
    aggRows.forEach((r: any) => {
      const sId = String(r.student_id);
      const subKey = String(r.sub_key || '').trim();
      if (!subKey) return;
      if (!studentRecordMap.has(sId)) studentRecordMap.set(sId, new Map());
      studentRecordMap.get(sId)!.set(subKey, {
        present: Number(r.present_cnt || 0),
        total: Number(r.total_cnt || 0),
      });
    });

    const students = studentRows.map((stud: any, idx: number) => {
      let totalConducted = 0;
      let totalAttended = 0;
      const subjectsArr: any[] = [];
      const studSecNorm = this.normalizeSectionFilter(stud.sec_code);
      const resolvedSecCd = studSecNorm.normalizedCode || secNormalizedCode || secFilter || null;
      const studentObj: Record<string, any> = {
        s_no: idx + 1,
        colg_name: dynamicColgName,
        course_name: dynamicCourseName,
        branch_name: dynamicBranchName,
        batch_name: dynamicBatchName,
        sec_cd: resolvedSecCd,
        stud_reg_no: stud.stud_reg_no || stud.id,
        stud_roll_no: stud.stud_roll_no || stud.stud_reg_no || stud.id,
        stud_name: stud.stud_name || 'Student',
        photo_url: stud.photo_url || null,
        AttendanceType: 'FACULTY_MANUAL',
      };
      const studSubMap = studentRecordMap.get(String(stud.id));
      subjectMap.forEach((sub, key) => {
        const stat = studSubMap?.get(key) || { present: 0, total: 0 };
        totalConducted += stat.total;
        totalAttended += stat.present;
        const pct = stat.total > 0 ? ((stat.present / stat.total) * 100).toFixed(2) : '0.00';
        const displayVal = `${stat.present}/${stat.total} (${pct}%)`;
        studentObj[sub.sub_name] = displayVal;
        studentObj[`sub_cd_${sub.sub_name}`] = sub.sub_cd;
        subjectsArr.push({ sub_cd: sub.sub_cd, sub_name: sub.sub_name, attendance: displayVal });
      });
      studentObj.TotalPresentPercentage =
        totalConducted > 0
          ? `${((totalAttended / totalConducted) * 100).toFixed(2)}%`
          : subjectList.length === 0
            ? '—'
            : '0.00%';
      studentObj.subjects = subjectsArr;
      return studentObj;
    });

    return { success: true, data: students, subjectList, subjectColumns, count: students.length };
  }
}
