/**
 * Shared student identifier & cohort matching utilities.
 * Ensures `registration_no` (`reg_no`) is used consistently from 1st semester through final semester
 * across Marks Excel, Attendance Excel, and Reports, while safely supporting backwards-compatible
 * uploads and cohort-scoped lookups.
 */

export function resolvePrimaryRegNo(st: {
  registration_no?: any;
  stud_reg_no?: any;
  rollno?: any;
  roll_no?: any;
}): string {
  const reg = String(st?.registration_no ?? st?.stud_reg_no ?? '').trim();
  if (reg) return reg;
  return String(st?.rollno ?? st?.roll_no ?? '').trim();
}

export function normalizeIdentifierValue(val: any): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

export function resolveStudentRollNo(st: any): string {
  return normalizeIdentifierValue(st?.rollno ?? st?.university_roll_no);
}

export interface ExcelBaseColumns {
  regCol: number;
  rollCol: number;
  nameCol: number;
  colgCol: number;
  courseCol: number;
  branchCol: number;
  batchCol: number;
  semCol: number;
  secCol: number;
  subjectStartCol: number;
}

export function detectExcelBaseColumns(row1: any[] = []): ExcelBaseColumns {
  const norm = (v: any) =>
    String(v ?? '')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, '_');

  let explicitRegCol: number | null = null;
  let explicitRollCol: number | null = null;
  let nameCol = 2;
  let colgCol = 3;
  let courseCol = 4;
  let branchCol = 5;
  let batchCol = 6;
  let semCol = 7;
  let secCol = 8;

  row1.forEach((cell, idx) => {
    const key = norm(cell);
    if (!key) return;
    if (['reg_no', 'registration_no', 'stud_reg_no', 'regno'].includes(key)) {
      explicitRegCol = idx;
    } else if (['roll_no', 'rollno', 'university_roll_no'].includes(key)) {
      explicitRollCol = idx;
    } else if (['student_name', 'stud_name', 'name'].includes(key)) {
      nameCol = idx;
    } else if (['colg_cd', 'college_cd', 'college_code'].includes(key)) {
      colgCol = idx;
    } else if (['course_cd', 'course_code'].includes(key)) {
      courseCol = idx;
    } else if (['branch_cd', 'branch_code'].includes(key)) {
      branchCol = idx;
    } else if (['batch_cd', 'batch_code'].includes(key)) {
      batchCol = idx;
    } else if (['sem_cd', 'semester', 'sem'].includes(key)) {
      semCol = idx;
    } else if (['sec_cd', 'section_cd', 'section'].includes(key)) {
      secCol = idx;
    }
  });

  // Preserve backward compatibility for legacy 9-column sheets that lack a separate roll_no column
  const regCol = explicitRegCol !== null ? explicitRegCol : explicitRollCol !== null ? explicitRollCol : 1;
  const rollCol = explicitRegCol !== null && explicitRollCol !== null ? explicitRollCol : -1;

  const maxMetaCol = Math.max(regCol, rollCol, nameCol, colgCol, courseCol, branchCol, batchCol, semCol, secCol);
  return {
    regCol,
    rollCol,
    nameCol,
    colgCol,
    courseCol,
    branchCol,
    batchCol,
    semCol,
    secCol,
    subjectStartCol: maxMetaCol + 1,
  };
}

export function createCohortStudentResolver(
  allStudents: any[],
  cohort?: {
    courseCd?: string;
    branchCd?: string;
    batchCd?: string;
    batchYear?: string;
    batchUuid?: string;
    deptId?: string;
    deptName?: string;
  },
) {
  const crsLow = String(cohort?.courseCd || '').trim().toLowerCase();
  const brLow = String(cohort?.branchCd || '').trim().toLowerCase();
  const deptIdLow = String(cohort?.deptId || '').trim().toLowerCase();
  const deptNameLow = String(cohort?.deptName || '').trim().toLowerCase();
  const batchTargets = [cohort?.batchUuid, cohort?.batchCd, cohort?.batchYear]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);

  const inCohort = (st: any) => {
    const stCrs = String(st.course_cd || st.sa_course_code || '').trim().toLowerCase();
    const stSaCrsId = String(st.sa_course_id || '').trim().toLowerCase();
    if (crsLow && crsLow !== 'all' && (stCrs || stSaCrsId)) {
      if (stCrs !== crsLow && stSaCrsId !== crsLow) return false;
    }

    if (brLow && brLow !== 'all') {
      const stDept = String(st.department_id || '').trim().toLowerCase();
      const stBr = String(st.branch_id || '').trim().toLowerCase();
      const stSaBrCode = String(st.sa_branch_code || '').trim().toLowerCase();
      const stSaBrName = String(st.sa_branch_name || '').trim().toLowerCase();
      if (stDept || stBr || stSaBrCode || stSaBrName) {
        const okBranch =
          (deptIdLow && (stDept === deptIdLow || stBr === deptIdLow)) ||
          stBr === brLow ||
          stDept === brLow ||
          stSaBrCode === brLow ||
          (deptNameLow && stSaBrName && (stSaBrName.includes(deptNameLow) || deptNameLow.includes(stSaBrName)));
        if (!okBranch) return false;
      }
    }

    if (batchTargets.length > 0 && !batchTargets.includes('all')) {
      const stBatchId = String(st.batch_id || '').trim().toLowerCase();
      const stBatchCd = String(st.batch_cd || st.sa_batch_code || '').trim().toLowerCase();
      const stAdmYear = String(st.admission_year || '').trim().toLowerCase();
      if (stBatchId || stBatchCd || stAdmYear) {
        if (!batchTargets.includes(stBatchId) && !batchTargets.includes(stBatchCd) && !batchTargets.includes(stAdmYear)) {
          return false;
        }
      }
    }

    return true;
  };

  const hasCohortFilter = Boolean(
    (crsLow && crsLow !== 'all') || (brLow && brLow !== 'all') || (batchTargets.length > 0 && !batchTargets.includes('all')),
  );
  const filteredCohort = hasCohortFilter ? allStudents.filter(inCohort) : allStudents;
  const cohortStudents = filteredCohort.length > 0 ? filteredCohort : allStudents;

  const cohortByReg = new Map<string, any>();
  const allByReg = new Map<string, any>();
  const cohortByRoll = new Map<string, any>();
  const allByRoll = new Map<string, any>();
  const nameCounts = new Map<string, number>();
  const nameStudent = new Map<string, any>();

  for (const st of allStudents) {
    const regKey = String(st.registration_no || '').trim().toUpperCase();
    const rollKey = String(st.rollno || '').trim().toUpperCase();
    if (regKey && !allByReg.has(regKey)) allByReg.set(regKey, st);
    if (rollKey && !allByRoll.has(rollKey)) allByRoll.set(rollKey, st);
  }

  for (const st of cohortStudents) {
    const regKey = String(st.registration_no || '').trim().toUpperCase();
    const rollKey = String(st.rollno || '').trim().toUpperCase();
    const nameKey = String(st.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
    if (regKey && !cohortByReg.has(regKey)) cohortByReg.set(regKey, st);
    if (rollKey && !cohortByRoll.has(rollKey)) cohortByRoll.set(rollKey, st);
    if (nameKey) {
      nameCounts.set(nameKey, (nameCounts.get(nameKey) || 0) + 1);
      nameStudent.set(nameKey, st);
    }
  }

  const cohortUniqueByName = new Map<string, any>();
  for (const [k, cnt] of nameCounts.entries()) {
    if (cnt === 1 && nameStudent.has(k)) {
      cohortUniqueByName.set(k, nameStudent.get(k));
    }
  }

  return {
    cohortSize: cohortStudents.length,
    resolve(rawIdentifier: any, rawName?: any, rawAltIdentifier?: any): any | null {
      const idKey = normalizeIdentifierValue(rawIdentifier).toUpperCase();
      if (idKey) {
        const hit =
          cohortByReg.get(idKey) ||
          allByReg.get(idKey) ||
          cohortByRoll.get(idKey) ||
          allByRoll.get(idKey);
        if (hit) return hit;
      }
      const altIdKey = normalizeIdentifierValue(rawAltIdentifier).toUpperCase();
      if (altIdKey) {
        const altHit =
          cohortByRoll.get(altIdKey) ||
          allByRoll.get(altIdKey) ||
          cohortByReg.get(altIdKey) ||
          allByReg.get(altIdKey);
        if (altHit) return altHit;
      }
      const nameKey = String(rawName || '').trim().toLowerCase().replace(/\s+/g, ' ');
      if (nameKey && !idKey && !altIdKey) {
        return cohortUniqueByName.get(nameKey) || null;
      }
      // Only allow name fallback when identifiers were missing/blank so mismatched ids cannot overwrite a different student
      return null;
    },
  };
}

/**
 * Normalizes a subject's alphanumeric code (`sub_addinfo`, e.g. `BNC501`, `BCS064`)
 * and ignores blank/placeholder values or duplicates matching the primary `code`.
 */
export function cleanSubjectAddInfo(subAddInfo: any, subCode?: any): string {
  const addInfo = String(subAddInfo ?? '').trim();
  if (!addInfo) return '';
  const low = addInfo.toLowerCase();
  if (low === 'null' || low === 'undefined' || addInfo === '-') return '';
  const code = String(subCode ?? '').trim();
  if (code && addInfo.toLowerCase() === code.toLowerCase()) return '';
  return addInfo;
}

/**
 * Formats a subject's top header label as `(${sub_addinfo}) - ${sub_name}` when a distinct
 * `sub_addinfo` is present (e.g. `(BNC501) - COI`), or `${sub_name}` otherwise.
 */
export function formatSubjectHeaderLabel(name: any, subAddInfo?: any, code?: any): string {
  const rawName = String(name ?? '').trim();
  const rawCode = String(code ?? '').trim();
  const addInfo = cleanSubjectAddInfo(subAddInfo, rawCode);

  if (addInfo) {
    const alreadyPrefixed = rawName.toUpperCase().startsWith(`(${addInfo.toUpperCase()})`);
    if (alreadyPrefixed) return rawName;
    if (
      rawName &&
      rawName.toUpperCase() !== rawCode.toUpperCase() &&
      rawName.toUpperCase() !== addInfo.toUpperCase()
    ) {
      return `(${addInfo}) - ${rawName}`;
    }
    return `(${addInfo})`;
  }

  if (rawName && rawName.toUpperCase() !== rawCode.toUpperCase()) {
    return rawName;
  }
  return '';
}

/**
 * Builds a lookup map of subjects keyed primarily by `code`/`id`, then by distinct
 * `sub_addinfo`, prioritizing subjects matching the requested course, branch, and semester
 * so shared paper codes across branches (e.g. BAS102 in CSE/IT/ME/EN) never collide.
 */
export function buildSubjectLookupMap(
  allSubjects: any[],
  scope?: { courseCd?: string; branchCd?: string; deptId?: string; semCd?: string },
): Map<string, any> {
  const subjectByCode = new Map<string, any>();
  const crsLow = String(scope?.courseCd || '').trim().toLowerCase();
  const brLow = String(scope?.branchCd || '').trim().toLowerCase();
  const deptLow = String(scope?.deptId || '').trim().toLowerCase();
  const semDigits = String(scope?.semCd || '').replace(/\D/g, '').trim();

  const scoreSubject = (s: any): number => {
    if (!scope) return 0;
    const sCrs = String(s.course_cd || '').trim().toLowerCase();
    const sBr = String(s.branch_cd || '').trim().toLowerCase();
    const sDept = String(s.department_id || '').trim().toLowerCase();
    const sSem = String(s.sem_cd || s.semester || '').replace(/\D/g, '').trim();

    let score = 0;
    if (crsLow && crsLow !== 'all') {
      if (sCrs === crsLow) score += 4;
      else if (sCrs) score -= 4;
    }
    if (brLow && brLow !== 'all') {
      const brMatched = sBr === brLow || (deptLow && sDept === deptLow);
      if (brMatched) score += 8;
      else if (sBr || sDept) score -= 8;
    }
    if (semDigits) {
      if (sSem === semDigits) score += 2;
      else if (sSem) score -= 2;
    }
    return score;
  };

  const orderedSubjects = scope
    ? [...(allSubjects || [])].sort((a, b) => scoreSubject(b) - scoreSubject(a))
    : allSubjects || [];

  for (const s of orderedSubjects) {
    if (s.code) {
      const k = String(s.code).trim().toUpperCase();
      if (!subjectByCode.has(k)) subjectByCode.set(k, s);
    }
    if (s.id) {
      const k = String(s.id).trim().toUpperCase();
      if (!subjectByCode.has(k)) subjectByCode.set(k, s);
    }
  }
  for (const s of orderedSubjects) {
    const addInfo = cleanSubjectAddInfo(s.sub_addinfo, s.code);
    if (addInfo) {
      const key = addInfo.toUpperCase();
      if (!subjectByCode.has(key)) subjectByCode.set(key, s);
    }
  }
  for (const s of orderedSubjects) {
    if (s.name) {
      const key = String(s.name).trim().toUpperCase();
      if (key && !subjectByCode.has(key)) subjectByCode.set(key, s);
    }
  }
  return subjectByCode;
}

/**
 * Resolves a subject row from multi-line Excel headers such as `(BNC501) - COI\n89279`,
 * checking the bottom `sub_cd` line first before falling back to `(sub_addinfo)`.
 */
export function resolveSubjectFromExcelHeader(
  headerText: string,
  subjectByCode: Map<string, any>,
): any | null {
  const raw = String(headerText || '').trim();
  if (!raw) return null;

  const exact = subjectByCode.get(raw.toUpperCase());
  if (exact) return exact;

  const lines = raw
    .split(/[\r\n]+/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (let i = lines.length - 1; i >= 0; i--) {
    const hit = subjectByCode.get(lines[i].toUpperCase());
    if (hit) return hit;
  }

  for (const line of lines) {
    const match = line.match(/^\(([^)]+)\)(?:\s*-\s*(.+))?$/);
    if (match) {
      const hitTag = subjectByCode.get(match[1].trim().toUpperCase());
      if (hitTag) return hitTag;
      if (match[2]) {
        const hitRest = subjectByCode.get(match[2].trim().toUpperCase());
        if (hitRest) return hitRest;
      }
    }
  }

  return null;
}

export type SubjectShortTag = 'TH' | 'PRAC' | 'VAL' | 'TUT';

/**
 * Classifies Subject Master rows into compact ERP badges:
 * TH (Theory), PRAC (Practical/Lab), VAL (Value Addition), TUT (Tutorial).
 */
export function classifySubjectShortTag(subj: {
  type?: unknown;
  name?: unknown;
  sub_addinfo?: unknown;
}): SubjectShortTag {
  const t = String(subj?.type ?? '').trim().toUpperCase();
  const nm = String(subj?.name ?? '').trim();
  const ai = String(subj?.sub_addinfo ?? '').trim();

  if (t.includes('VAL') || t === 'VA' || t.includes('VALUE')) return 'VAL';
  if (t.includes('PRAC') || t.includes('LAB') || t.includes('WORKSHOP')) return 'PRAC';
  if (t.includes('TUT')) return 'TUT';

  if (
    /\btutor(?:i?al|uial)?\b/i.test(nm) ||
    /\((?:tut|t)\)\s*$/i.test(nm) ||
    /[-_\s]+t$/i.test(ai)
  ) {
    return 'TUT';
  }

  if (t.includes('THEORY') || t === 'TH') return 'TH';
  if (/^va\b/i.test(ai) || /\bvalue\s*addition\b/i.test(nm)) return 'VAL';
  if (/\b(?:lab|practical|workshop)\b/i.test(nm)) return 'PRAC';
  return 'TH';
}

export interface CohortSubjectFilterScope {
  courseCd?: string;
  branchCd?: string;
  rawBranch?: string;
  deptId?: string;
  semCd?: string;
  batchCd?: string;
  batchUuid?: string;
  batchYear?: string;
  rawBatch?: string;
  offerings?: any[];
}

/**
 * Filters Subject Master rows strictly by course -> branch/dept -> semester -> batch,
 * ensuring batches (e.g. Batch 16 vs 17/18) never bleed into one another.
 */
export function filterMasterSubjectsByCohort(
  allSubjects: any[],
  scope: CohortSubjectFilterScope,
): any[] {
  const courseCd = String(scope.courseCd || '').trim();
  const branchCd = String(scope.branchCd || '').trim();
  const rawBranch = String(scope.rawBranch || '').trim();
  const deptId = String(scope.deptId || '').trim();
  const semCd = String(scope.semCd || '').replace(/\D/g, '').trim();
  const batchCd = String(scope.batchCd || '').trim();
  const offerings = Array.isArray(scope.offerings) ? scope.offerings : [];

  const baseMatched = (allSubjects || []).filter((s: any) => {
    const sCrs = String(s.course_cd || '').trim().toLowerCase();
    const sBr = String(s.branch_cd || '').trim().toLowerCase();
    const sDept = String(s.department_id || '').trim().toLowerCase();
    const sSem = String(s.sem_cd || s.semester || '').replace(/\D/g, '').trim();

    if (courseCd && courseCd.toUpperCase() !== 'ALL' && sCrs && sCrs !== courseCd.toLowerCase()) {
      return false;
    }
    if (branchCd && branchCd.toUpperCase() !== 'ALL') {
      const brLow = branchCd.toLowerCase();
      const rawBrLow = rawBranch.toLowerCase();
      const deptLow = deptId.toLowerCase();
      const branchMatched = Boolean(sBr && (sBr === brLow || (rawBrLow && sBr === rawBrLow)));
      const deptMatched = Boolean(deptLow && sDept && sDept === deptLow);
      if ((sBr || sDept) && !branchMatched && !deptMatched) return false;
    }
    if (semCd) {
      if (sSem && sSem !== semCd) return false;
      if (!sSem && offerings.length > 0) {
        const hasOffForSub = offerings.some(
          (o: any) => String(o.subject_id) === String(s.id) || String(o.subject_code) === String(s.code),
        );
        if (hasOffForSub) {
          const matchesOff = offerings.some(
            (o: any) =>
              (String(o.subject_id) === String(s.id) || String(o.subject_code) === String(s.code)) &&
              (!o.semester || String(o.semester).replace(/\D/g, '') === semCd) &&
              (!courseCd ||
                courseCd.toUpperCase() === 'ALL' ||
                !o.course_cd ||
                String(o.course_cd).toLowerCase() === courseCd.toLowerCase()),
          );
          if (!matchesOff) return false;
        }
      }
    }
    return true;
  });

  if (!batchCd || batchCd.toUpperCase() === 'ALL') {
    return baseMatched;
  }

  const batchTargets = new Set(
    [scope.batchUuid, batchCd, scope.batchYear, scope.rawBatch]
      .filter(Boolean)
      .map((v) => String(v).trim().toLowerCase()),
  );
  const anyHasBatchMeta = baseMatched.some((s: any) => Boolean(s.batch_cd || s.batch_id));
  if (!anyHasBatchMeta || batchTargets.size === 0) {
    return baseMatched;
  }

  const exactBatchMatched = baseMatched.filter((s: any) => {
    const sbCd = String(s.batch_cd || '').trim().toLowerCase();
    const sbId = String(s.batch_id || '').trim().toLowerCase();
    return (sbCd && batchTargets.has(sbCd)) || (sbId && batchTargets.has(sbId));
  });
  const batchless = baseMatched.filter((s: any) => !s.batch_cd && !s.batch_id);
  return [...exactBatchMatched, ...batchless];
}
