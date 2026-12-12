/**
 * Shared Exam Formatting Utilities
 * Standardizes Course Names and Semester Display across MedERP Examination Suite
 */

const COURSE_MAP: Record<string, string> = {
  '1': 'B.Tech',
  'BTECH': 'B.Tech',
  'B.TECH': 'B.Tech',
  'B.TECH.': 'B.Tech',
  '2': 'B.Pharm',
  'BPHARM': 'B.Pharm',
  'B.PHARM': 'B.Pharm',
  'B.PHARM.': 'B.Pharm',
  '3': 'MCA',
  'MCA': 'MCA',
  '4': 'MBA',
  'MBA': 'MBA',
  '5': 'M.Tech',
  'MTECH': 'M.Tech',
  'M.TECH': 'M.Tech',
  'M.TECH.': 'M.Tech',
  '6': 'M.Pharm',
  'MPHARM': 'M.Pharm',
  'M.PHARM': 'M.Pharm',
  'M. PHARM.': 'M.Pharm',
  '7': 'B.Tech (Lateral Entry)',
  '8': 'B.Pharma (Lateral Entry)',
  '9': 'MCA (Lateral Entry)',
  '11': 'BA.LL.B',
  '12': 'BBA',
  'BBA': 'BBA',
  '13': 'BCA',
  'BCA': 'BCA',
};

/**
 * Formats numeric or raw course code into proper academic title (e.g. 13 -> BCA, 4 -> MBA, 3 -> MCA, 1 -> B.Tech)
 */
export function formatCourseName(courseCd?: string | number | null, courseName?: string | null, tenantSlug?: string | null): string {
  if (courseName && courseName.trim()) {
    const rawName = courseName.trim();
    const upperName = rawName.toUpperCase();
    if (upperName === 'B.TECH.' || upperName === 'B.TECH') return 'B.Tech';
    if (upperName === 'B.PHARM.' || upperName === 'B.PHARM') return 'B.Pharm';
    if (upperName === 'M.TECH.' || upperName === 'M.TECH') return 'M.Tech';
    if (upperName === 'M. PHARM.' || upperName === 'M.PHARM') return 'M.Pharm';
    return rawName;
  }

  const rawCd = String(courseCd || '').trim().toUpperCase();
  if (!rawCd) return '';

  // Determine if active tenant is SRMS
  let slug = (tenantSlug || '').toLowerCase();
  if (!slug && typeof window !== 'undefined') {
    slug = (
      localStorage.getItem('tenantSlug') ||
      localStorage.getItem('selectedTenant') ||
      localStorage.getItem('tenant') ||
      ''
    ).toLowerCase();
  }
  const isSrms = slug.includes('srms');

  // Only map numeric codes to B.Tech, MCA etc. if tenant is SRMS
  if (isSrms && COURSE_MAP[rawCd]) {
    return COURSE_MAP[rawCd];
  }

  // Non-numeric standard names (e.g. BBA, BCA, MBA) can still be returned
  if (!/^\d+$/.test(rawCd) && COURSE_MAP[rawCd]) {
    return COURSE_MAP[rawCd];
  }

  return rawCd ? `Course ${rawCd}` : '';
}

/**
 * Formats semester so numeric code value is never displayed alone (e.g. 3 -> Semester 3, 1 -> Semester 1)
 */
export function formatSemesterOnly(semester?: string | number | null): string {
  if (!semester) return '';
  const str = String(semester).trim();
  if (str.toLowerCase().startsWith('semester')) return str;
  const digits = str.replace(/[^0-9]/g, '');
  if (digits) return `Semester ${digits}`;
  return str.replace(/^Sem\b/i, 'Semester');
}

/**
 * Formats section label cleanly (e.g. 'A' -> 'Section A', 'Section A' -> 'Section A')
 */
const NUM_TO_LETTER: Record<string, string> = {
  '1': 'A', '2': 'B', '3': 'C', '4': 'D', '5': 'E',
  '6': 'F', '7': 'G', '8': 'H', '9': 'I', '10': 'J',
};

export function formatSectionOnly(section?: string | null): string {
  if (!section) return '';
  const str = String(section).trim();
  const lower = str.toLowerCase();
  if (lower === 'all' || lower === 'all sections' || lower.includes('common')) {
    return 'Common (All Sections)';
  }

  // If already matches Section A(1) or Section A
  const letterMatch = str.match(/\b([a-jA-J])\b/);
  if (letterMatch) {
    return `Section ${letterMatch[1].toUpperCase()}`;
  }

  // If numeric code 1 to 10
  const numMatch = str.match(/\b(10|[1-9])\b/);
  if (numMatch && NUM_TO_LETTER[numMatch[1]]) {
    return `Section ${NUM_TO_LETTER[numMatch[1]]}`;
  }

  const clean = str.replace(/^sec(tion)?\s*/i, '').replace(/\s*\(\d+\)\s*/g, '').trim();
  return clean ? `Section ${clean}` : 'Section A';
}

/**
 * Combined Semester & Section display (e.g. 'Semester 3 (Section A)')
 */
export function formatSemester(semester?: string | number | null, section?: string | null): string {
  const semStr = formatSemesterOnly(semester);
  const secStr = formatSectionOnly(section);

  if (semStr && secStr) return `${semStr} (${secStr})`;
  if (semStr) return semStr;
  if (secStr) return secStr;
  return '';
}

export interface ExamPaperModeOption {
  value: string;
  label: string;
  shortLabel: string;
  description: string;
}

export const EXAM_PAPER_MODE_OPTIONS: ExamPaperModeOption[] = [
  { value: 'UT', label: '1. UT', shortLabel: 'UT', description: 'Unit Test' },
  { value: 'MID', label: '2. MID', shortLabel: 'MID', description: 'Mid Term' },
  { value: '1ST SESSIONAL', label: '3. 1st Sess', shortLabel: '1st Sess', description: '1st Sessional' },
  { value: '2ND SESSIONAL', label: '4. 2nd Sess', shortLabel: '2nd Sess', description: '2nd Sessional' },
  { value: 'PREU', label: '5. PREU', shortLabel: 'PREU', description: 'Pre-University' },
  { value: 'EXTU', label: '6. EXTU', shortLabel: 'EXTU', description: 'External Univ.' },
];

export function normalizeExamPaperMode(rawMode?: string | null): string {
  const clean = String(rawMode || '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (!clean) return '';
  const aliases: Record<string, string> = {
    '1. UT': 'UT',
    'UNIT TEST': 'UT',
    '2. MID': 'MID',
    'MID TERM': 'MID',
    'MID-TERM': 'MID',
    '3. 1ST SESS': '1ST SESSIONAL',
    '1ST SESS': '1ST SESSIONAL',
    '1ST SESS.': '1ST SESSIONAL',
    '1 SESS': '1ST SESSIONAL',
    '1ST SESSIONAL': '1ST SESSIONAL',
    'FIRST SESSIONAL': '1ST SESSIONAL',
    '4. 2ND SESS': '2ND SESSIONAL',
    '2ND SESS': '2ND SESSIONAL',
    '2ND SESS.': '2ND SESSIONAL',
    '2 SESS': '2ND SESSIONAL',
    '2ND SESSIONAL': '2ND SESSIONAL',
    'SECOND SESSIONAL': '2ND SESSIONAL',
    '5. PREU': 'PREU',
    'PRE-UNIVERSITY': 'PREU',
    'PRE UNIVERSITY': 'PREU',
    '6. EXTU': 'EXTU',
    'EXTERNAL UNIV': 'EXTU',
    'EXTERNAL UNIV.': 'EXTU',
    'EXTERNAL UNIVERSITY': 'EXTU',
  };
  return aliases[clean] || clean;
}

export function inferExamModeFromPaper(name?: string | null, code?: string | null, paperType?: string | null): string {
  const hay = `${name || ''} ${code || ''}`.trim();
  if (hay) {
    if (/\b(2nd|second|ii)\s*(sess|sessional)\b|\bsess(?:ional)?[\s\-_]*(?:2|ii)\b/i.test(hay)) return '2ND SESSIONAL';
    if (/\b(1st|first|i)\s*(sess|sessional)\b|\bsess(?:ional)?[\s\-_]*(?:1|i)\b|\bsessional\b/i.test(hay)) return '1ST SESSIONAL';
    if (/\bpre[\s\-_]*u(?:niv(?:ersity)?)?\b/i.test(hay)) return 'PREU';
    if (/\bext[\s\-_]*u(?:niv(?:ersity)?)?\b|\bexternal\s*univ/i.test(hay)) return 'EXTU';
    if (/\bmid[\s\-_]*(?:term|sem)?\b/i.test(hay)) return 'MID';
    if (/\bunit\s*test\b|\bunit\s*exam\b|\but[\s\-_]*[123]?\b|-t\d+\b/i.test(hay)) return 'UT';
  }
  if ((paperType || '').toUpperCase() === 'PRACTICAL') return 'INT';
  return 'UT';
}

export function formatExamPaperModeLabel(rawMode?: string | null): string {
  const norm = normalizeExamPaperMode(rawMode);
  if (!norm) return 'UT';
  const hit = EXAM_PAPER_MODE_OPTIONS.find((o) => o.value === norm);
  if (hit) return hit.shortLabel;
  if (norm === 'INT') return 'INT Marks';
  if (norm === 'EXT') return 'EXT Marks';
  return norm;
}
