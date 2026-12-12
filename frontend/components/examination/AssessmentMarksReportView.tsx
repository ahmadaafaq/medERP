'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import Sidebar from '../Sidebar';
import Header from '../Header';
import { formatSubjectHeaderLabel } from '@/lib/subject-label';
import { formatCourseName, formatSemesterOnly } from '@/lib/exam-formatters';
import {
  FileSpreadsheet,
  Printer,
  RefreshCw,
  Search,
  Award,
  Users,
  BookOpen,
  TrendingUp,
  CheckCircle2,
  ShieldCheck,
  X,
  Upload,
  Filter,
} from 'lucide-react';

export type MarksReportRole = 'admin' | 'clerk' | 'hod' | 'faculty' | 'student';

interface AssessmentMarksReportViewProps {
  role: MarksReportRole;
  embedded?: boolean;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

const ALL_EXAM_KEYS = [
  { key: 'UT', label: 'UT', title: 'Unit Test', pillBg: 'bg-indigo-600' },
  { key: 'MID', label: 'MID', title: 'Mid Term', pillBg: 'bg-teal-600' },
  { key: '1ST SESSIONAL', label: '1st Sess', title: '1st Sessional', pillBg: 'bg-cyan-600' },
  { key: '2ND SESSIONAL', label: '2nd Sess', title: '2nd Sessional', pillBg: 'bg-sky-600' },
  { key: 'PREU', label: 'PREU', title: 'Pre-University', pillBg: 'bg-amber-600' },
  { key: 'EXTU', label: 'EXTU', title: 'External Univ.', pillBg: 'bg-rose-600' },
  { key: 'INT', label: 'INT Marks', title: 'Practical Internal', pillBg: 'bg-cyan-700' },
  { key: 'EXT', label: 'EXT Marks', title: 'Practical External', pillBg: 'bg-emerald-700' },
];

const getExamPillBg = (ex: string): string => {
  const hit = ALL_EXAM_KEYS.find((k) => k.key === ex);
  return hit?.pillBg || 'bg-violet-600';
};

const getExamDisplayLabel = (ex: string): string => {
  const hit = ALL_EXAM_KEYS.find((k) => k.key === ex);
  return hit?.label || ex;
};

const SUBJECT_HEADER_COLORS = [
  'bg-[#F36C21]',
  'bg-[#5B4BFF]',
  'bg-teal-600',
  'bg-sky-600',
  'bg-violet-600',
  'bg-pink-600',
];

const getTenantSlug = (): string => {
  if (typeof window === 'undefined') return '';
  return (
    localStorage.getItem('tenantSlug') ||
    localStorage.getItem('selectedTenant') ||
    localStorage.getItem('institutionSlug') ||
    ''
  )
    .replace(/^tenant_/, '')
    .replace(/^tenant-/, '')
    .trim();
};

const computeClientGradeAndStatus = (pct: number | null): { grade: string; status: 'PASS' | 'NEEDS_IMPROVEMENT' | 'PENDING' } => {
  if (pct === null || isNaN(pct)) return { grade: '-', status: 'PENDING' };
  const grade =
    pct >= 90 ? 'O' :
      pct >= 80 ? 'A+' :
        pct >= 70 ? 'A' :
          pct >= 60 ? 'B+' :
            pct >= 50 ? 'B' :
              pct >= 40 ? 'P' : 'F';
  return { grade, status: pct >= 40 ? 'PASS' : 'NEEDS_IMPROVEMENT' };
};

interface CollegeOption {
  id: string;
  code: string;
  colg_cd: string;
  slug: string;
  name: string;
  key: string;
}

export default function AssessmentMarksReportView({
  role,
  embedded = false,
}: AssessmentMarksReportViewProps) {
  const [rawReport, setRawReport] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [exporting, setExporting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Cascading Filter States: College -> Course -> Branch -> Batch -> Semesters -> Subjects
  const [collegesList, setCollegesList] = useState<CollegeOption[]>([]);
  const [selectedCollege, setSelectedCollege] = useState<string>('');
  const [courseCd, setCourseCd] = useState<string>('ALL');
  const [branchCd, setBranchCd] = useState<string>('ALL');
  const [batchId, setBatchId] = useState<string>('ALL');
  const [semester, setSemester] = useState<string>('ALL');
  const [section, setSection] = useState<string>('ALL');
  const [subjectId, setSubjectId] = useState<string>('ALL');
  const [selectedExams, setSelectedExams] = useState<string[]>(['UT', 'MID', 'PREU', 'EXTU']);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');

  // Tabs & Pagination
  const [activeTab, setActiveTab] = useState<'matrix' | 'subjects'>('matrix');
  const [page, setPage] = useState<number>(1);
  const pageSize = 25;
  const [printedAt, setPrintedAt] = useState<string>('');

  // Student Detail Modal
  const [selectedStudent, setSelectedStudent] = useState<any>(null);

  // Per-college client cache & abort controller for fast load without redundant reloads
  const collegeCacheRef = useRef<Map<string, any>>(new Map());
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 150);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const activeCollegeObj = useMemo(
    () => collegesList.find((c) => c.key === selectedCollege || c.code === selectedCollege || c.slug === selectedCollege) || null,
    [collegesList, selectedCollege],
  );

  const buildQueryParams = useCallback((includeActiveFilters = false) => {
    const baseSlug = getTenantSlug();
    const targetSlug = activeCollegeObj?.slug || baseSlug;
    const qp = new URLSearchParams();
    if (targetSlug) qp.set('tenant', targetSlug);
    if (activeCollegeObj?.code) qp.set('collegeCode', activeCollegeObj.code);
    if (includeActiveFilters) {
      if (courseCd !== 'ALL') qp.set('courseCd', courseCd);
      if (branchCd !== 'ALL') qp.set('branchCd', branchCd);
      if (batchId !== 'ALL') qp.set('batchId', batchId);
      if (semester !== 'ALL') qp.set('semester', semester);
      if (section !== 'ALL') qp.set('section', section);
      if (subjectId !== 'ALL') qp.set('subjectId', subjectId);
      if (selectedExams.length > 0 && selectedExams.length < ALL_EXAM_KEYS.length) {
        qp.set('exams', selectedExams.join(','));
      }
      if (debouncedSearch) qp.set('search', debouncedSearch);
    }
    return { slug: targetSlug, qp };
  }, [activeCollegeObj, courseCd, branchCd, batchId, semester, section, subjectId, selectedExams, debouncedSearch]);

  const getHeaders = (slug: string): Record<string, string> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
    const headers: Record<string, string> = {};
    if (slug) headers['x-tenant-slug'] = slug;
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
  };

  const fetchReport = useCallback(async (forceRefresh = false) => {
    const { slug, qp } = buildQueryParams(rawReport?.clientFilterReady === false);
    const cacheKey = `${slug}::${activeCollegeObj?.code || ''}`;

    if (!forceRefresh && rawReport?.clientFilterReady !== false && collegeCacheRef.current.has(cacheKey)) {
      setRawReport(collegeCacheRef.current.get(cacheKey));
      setPage(1);
      setLoading(false);
      return;
    }

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`${API_BASE}/exams/excel-marks-report?${qp.toString()}`, {
        headers: getHeaders(slug),
        credentials: 'include',
        cache: 'no-store',
        signal: controller.signal,
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(text || `Failed to load marks report (HTTP ${res.status})`);
      }
      const json = await res.json();
      const payload = json?.data !== undefined ? json.data : json;

      if (payload?.clientFilterReady !== false) {
        collegeCacheRef.current.set(cacheKey, payload);
      }
      setRawReport(payload);
      if (Array.isArray(payload?.examTypes) && payload.examTypes.length > 0) {
        setSelectedExams((prev) => Array.from(new Set([...prev, ...payload.examTypes])));
      }

      // Initialize colleges list once from primary tenant response so switching colleges never drops sibling options
      const rawCols: any[] = payload?.filterOptions?.colleges || [];
      if (rawCols.length > 0) {
        const mappedCols: CollegeOption[] = rawCols.map((c: any) => {
          const code = String(c.colg_cd || c.code || c.slug || c.id).trim();
          const cSlug = String(c.slug || slug).trim();
          return {
            id: String(c.id || code),
            code,
            colg_cd: code,
            slug: cSlug,
            name: String(c.name || cSlug.toUpperCase()),
            key: `${cSlug}::${code}`,
          };
        });
        setCollegesList((prev) => (prev.length > mappedCols.length && selectedCollege ? prev : mappedCols));
        if (!selectedCollege && mappedCols.length > 0) {
          const savedColgCd = typeof window !== 'undefined' ? (localStorage.getItem('colg_cd') || localStorage.getItem('colgCd') || '').trim() : '';
          const preferred =
            (savedColgCd ? mappedCols.find((c) => c.code === savedColgCd) : null) ||
            mappedCols.find((c) => c.slug.toLowerCase() === (slug || '').toLowerCase()) ||
            mappedCols[0];
          const preferredCacheKey = `${preferred.slug}::${preferred.code}`;
          if (payload?.clientFilterReady !== false) {
            collegeCacheRef.current.set(preferredCacheKey, payload);
          }
          setSelectedCollege(preferred.key);
        }
      } else if (collegesList.length === 0 && payload?.college) {
        const c = payload.college;
        const code = String(c.colg_cd || c.code || slug || '1');
        const cSlug = String(c.slug || slug || '');
        const singleOpt: CollegeOption = {
          id: String(c.id || code),
          code,
          colg_cd: code,
          slug: cSlug,
          name: String(c.name || 'College'),
          key: `${cSlug}::${code}`,
        };
        setCollegesList([singleOpt]);
        if (!selectedCollege) setSelectedCollege(singleOpt.key);
      }

      setPage(1);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setErrorMsg(err?.message || 'Unable to load assessment marks report.');
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [activeCollegeObj?.code, buildQueryParams, collegesList.length, rawReport?.clientFilterReady, selectedCollege]);

  useEffect(() => {
    fetchReport(false);
  }, [selectedCollege]);

  useEffect(() => {
    if (rawReport?.clientFilterReady === false) {
      fetchReport(true);
    }
  }, [courseCd, branchCd, batchId, semester, section, subjectId, selectedExams, debouncedSearch]);

  useEffect(() => {
    setPage(1);
  }, [courseCd, branchCd, batchId, semester, section, subjectId, selectedExams, debouncedSearch]);

  const handleExportExcel = async () => {
    setExporting(true);
    const { slug, qp } = buildQueryParams(true);
    try {
      const res = await fetch(`${API_BASE}/exams/excel-marks-report/export?${qp.toString()}`, {
        headers: getHeaders(slug),
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Export failed');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `MARKS_REPORT_${(rawReport?.college?.code || slug || 'COLLEGE').toUpperCase()}_${role.toUpperCase()}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Excel export failed.');
    } finally {
      setExporting(false);
    }
  };

  const dynamicExamOptions = useMemo(() => {
    const known = new Map(ALL_EXAM_KEYS.map((e) => [e.key, e]));
    const extraKeys: string[] = Array.isArray(rawReport?.examTypes) ? rawReport.examTypes : [];
    const merged = [...ALL_EXAM_KEYS];
    for (const k of extraKeys) {
      if (!known.has(k)) {
        const entry = { key: k, label: k, title: k, pillBg: 'bg-violet-600' };
        known.set(k, entry);
        merged.push(entry);
      }
    }
    return merged;
  }, [rawReport?.examTypes]);

  const toggleExam = (key: string) => {
    setSelectedExams((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev;
        return prev.filter((x) => x !== key);
      }
      const next = [...prev, key];
      return dynamicExamOptions.map((e) => e.key).filter((k) => next.includes(k));
    });
  };

  // Cascading filter change handlers: College -> Course -> Branch -> Batch -> Semester -> Section -> Subject
  const handleCollegeChange = (nextCollege: string) => {
    setSelectedCollege(nextCollege);
    setCourseCd('ALL');
    setBranchCd('ALL');
    setBatchId('ALL');
    setSemester('ALL');
    setSection('ALL');
    setSubjectId('ALL');
    setPage(1);
  };

  const handleCourseChange = (nextCourse: string) => {
    setCourseCd(nextCourse);
    setBranchCd('ALL');
    setBatchId('ALL');
    setSemester('ALL');
    setSection('ALL');
    setSubjectId('ALL');
    setPage(1);
  };

  const handleBranchChange = (nextBranch: string) => {
    setBranchCd(nextBranch);
    setBatchId('ALL');
    setSemester('ALL');
    setSection('ALL');
    setSubjectId('ALL');
    setPage(1);
  };

  const handleBatchChange = (nextBatch: string) => {
    setBatchId(nextBatch);
    setSemester('ALL');
    setSection('ALL');
    setSubjectId('ALL');
    setPage(1);
  };

  const handleSemesterChange = (nextSem: string) => {
    setSemester(nextSem);
    setSection('ALL');
    setSubjectId('ALL');
    setPage(1);
  };

  const handleSectionChange = (nextSec: string) => {
    setSection(nextSec);
    setSubjectId('ALL');
    setPage(1);
  };

  const handleSubjectChange = (nextSubj: string) => {
    setSubjectId(nextSubj);
    setPage(1);
  };

  const resetFilters = () => {
    setCourseCd('ALL');
    setBranchCd('ALL');
    setBatchId('ALL');
    setSemester('ALL');
    setSection('ALL');
    setSubjectId('ALL');
    const resetList = Array.isArray(rawReport?.examTypes) && rawReport.examTypes.length > 0
      ? Array.from(new Set(['UT', 'MID', 'PREU', 'EXTU', ...rawReport.examTypes]))
      : ['UT', 'MID', 'PREU', 'EXTU'];
    setSelectedExams(resetList);
    setSearchQuery('');
    setPage(1);
  };

  const filterOpts = rawReport?.filterOptions || {
    colleges: [],
    courses: [],
    branches: [],
    batches: [],
    batchOptions: [],
    semesters: [],
    semesterOptions: [],
    sections: [],
    sectionOptions: [],
    subjects: [],
    filterCombos: [],
  };
  const isStudentView = Boolean(rawReport?.studentView || role === 'student');

  // Master-driven cascading dropdowns in 0ms: College -> Course -> Branch -> Batch -> Semester -> Section -> Subject
  const filteredCourses = useMemo(() => filterOpts.courses || [], [filterOpts.courses]);

  const selectedCourseObj = useMemo(
    () => filteredCourses.find((c: any) => String(c.code || '').toLowerCase() === courseCd.toLowerCase()) || null,
    [filteredCourses, courseCd],
  );

  const filteredBranches = useMemo(() => {
    const list = filterOpts.branches || [];
    if (courseCd === 'ALL') return list;
    const cLow = courseCd.toLowerCase();
    const matched = list.filter((b: any) => String(b.course_cd || '').toLowerCase() === cLow);
    return matched.length > 0 ? matched : list.filter((b: any) => !b.course_cd);
  }, [filterOpts.branches, courseCd]);

  const selectedBranchObj = useMemo(
    () =>
      filteredBranches.find(
        (b: any) =>
          String(b.code || '').toLowerCase() === branchCd.toLowerCase() ||
          String(b.id || '').toLowerCase() === branchCd.toLowerCase(),
      ) || null,
    [filteredBranches, branchCd],
  );

  const filteredBatches = useMemo(() => {
    const structured: any[] = filterOpts.batchOptions && filterOpts.batchOptions.length > 0
      ? filterOpts.batchOptions
      : (filterOpts.batches || []).map((b: any) =>
        typeof b === 'string'
          ? { id: b, code: b, name: `Batch ${b}`, year: '', course_cd: '', branch_cd: '', department_id: '', aliases: [b] }
          : b,
      );

    const cLow = courseCd.toLowerCase();
    const bLow = branchCd.toLowerCase();
    const selBrDeptId = String(selectedBranchObj?.department_id || selectedBranchObj?.id || '').toLowerCase();

    const dedup = new Map<string, any>();
    for (const bt of structured) {
      const btCode = String(bt.code || '').trim();
      if (!btCode) continue;
      if (courseCd !== 'ALL' && bt.course_cd && String(bt.course_cd).toLowerCase() !== cLow) continue;
      if (branchCd !== 'ALL') {
        const btBr = String(bt.branch_cd || '').toLowerCase();
        const btDeptId = String(bt.department_id || '').toLowerCase();
        if (btBr && btBr !== bLow) continue;
        if (btDeptId && selBrDeptId && btDeptId !== selBrDeptId && btBr !== bLow) continue;
      }
      if (!dedup.has(btCode.toLowerCase())) {
        dedup.set(btCode.toLowerCase(), bt);
      }
    }
    return Array.from(dedup.values()).sort((a, b) => {
      const yDiff = (Number(b.year) || 0) - (Number(a.year) || 0);
      if (yDiff !== 0) return yDiff;
      return String(a.code).localeCompare(String(b.code), undefined, { numeric: true });
    });
  }, [filterOpts.batchOptions, filterOpts.batches, courseCd, branchCd, selectedBranchObj]);

  const filteredSemesters = useMemo(() => {
    const cLow = courseCd.toLowerCase();
    const bLow = branchCd.toLowerCase();
    const selBrId = String(selectedBranchObj?.department_id || selectedBranchObj?.id || '').toLowerCase();
    const phaseOpts: any[] = filterOpts.semesterOptions || [];

    const dedup = new Map<string, { code: string; name: string }>();
    const addSem = (codeRaw: any, nameRaw?: string) => {
      const code = String(codeRaw || '').replace(/\D/g, '').trim();
      if (!code) return;
      if (!dedup.has(code)) {
        dedup.set(code, { code, name: nameRaw || `Semester ${code}` });
      }
    };

    if (phaseOpts.length > 0) {
      const matchingPhases = phaseOpts.filter((p: any) => {
        if (courseCd !== 'ALL' && p.course_cd && String(p.course_cd).toLowerCase() !== cLow) return false;
        if (branchCd !== 'ALL') {
          const pBr = String(p.branch_cd || '').toLowerCase();
          const pBrId = String(p.branch_id || '').toLowerCase();
          if (pBr && pBr !== bLow && (!selBrId || pBrId !== selBrId)) return false;
          if (!pBr && pBrId && selBrId && pBrId !== selBrId) return false;
        }
        return true;
      });
      matchingPhases.forEach((p: any) => addSem(p.code, p.name));
    }

    if (dedup.size === 0) {
      if (selectedCourseObj?.duration_years && Number(selectedCourseObj.duration_years) > 0) {
        const isProf = String(selectedCourseObj.academic_system || '').toLowerCase() === 'professional';
        const count = isProf
          ? Math.max(1, Math.round(Number(selectedCourseObj.duration_years)))
          : Math.min(12, Math.max(2, Math.round(Number(selectedCourseObj.duration_years) * 2)));
        for (let n = 1; n <= count; n++) addSem(n, isProf ? `Phase ${n}` : `Semester ${n}`);
      } else {
        (filterOpts.semesters || []).forEach((s: any) => addSem(s.code, s.name));
      }
    }

    if (dedup.size === 0) {
      for (let n = 1; n <= 8; n++) addSem(n, `Semester ${n}`);
    }

    return Array.from(dedup.values()).sort((a, b) => Number(a.code) - Number(b.code));
  }, [filterOpts.semesterOptions, filterOpts.semesters, courseCd, branchCd, selectedBranchObj, selectedCourseObj]);

  const filteredSections = useMemo(() => {
    const rawSecOpts: any[] =
      filterOpts.sectionOptions && filterOpts.sectionOptions.length > 0
        ? filterOpts.sectionOptions
        : (filterOpts.sections || []).map((s: any) =>
          typeof s === 'string'
            ? { id: s, code: s, name: s.length <= 2 ? `Section ${s}` : s, course_id: '', course_cd: '', department_id: '', branch_cd: '', batch_id: '', batch_cd: '', semester: '' }
            : s,
        );

    const cLow = courseCd.toLowerCase();
    const selCourseId = String(selectedCourseObj?.id || '').toLowerCase();
    const bLow = branchCd.toLowerCase();
    const selDeptId = String(selectedBranchObj?.department_id || selectedBranchObj?.id || '').toLowerCase();
    const selBatchObj = filteredBatches.find((bt: any) => String(bt.code).toLowerCase() === batchId.toLowerCase());
    const batchTargets = new Set<string>(
      [batchId, selBatchObj?.id, ...(selBatchObj?.aliases || [])].filter(Boolean).map((x) => String(x).toLowerCase()),
    );
    const targetSem = semester.replace(/\D/g, '') || semester;

    const dedup = new Map<string, any>();
    for (const sec of rawSecOpts) {
      const sCode = String(sec.code || sec.name || '').trim();
      if (!sCode) continue;
      if (courseCd !== 'ALL') {
        const sCrs = String(sec.course_cd || '').toLowerCase();
        const sCrsId = String(sec.course_id || '').toLowerCase();
        if (sCrs && sCrs !== cLow && (!selCourseId || sCrsId !== selCourseId)) continue;
        if (!sCrs && sCrsId && selCourseId && sCrsId !== selCourseId) continue;
      }
      if (branchCd !== 'ALL') {
        const sBr = String(sec.branch_cd || '').toLowerCase();
        const sDeptId = String(sec.department_id || '').toLowerCase();
        if (sBr && sBr !== bLow && (!selDeptId || sDeptId !== selDeptId)) continue;
        if (!sBr && sDeptId && selDeptId && sDeptId !== selDeptId) continue;
      }
      if (batchId !== 'ALL') {
        const sBat = String(sec.batch_cd || '').toLowerCase();
        const sBatId = String(sec.batch_id || '').toLowerCase();
        if ((sBat || sBatId) && !batchTargets.has(sBat) && !batchTargets.has(sBatId)) continue;
      }
      if (semester !== 'ALL' && sec.semester) {
        const sSem = String(sec.semester).replace(/\D/g, '') || String(sec.semester);
        if (sSem && sSem !== targetSem) continue;
      }
      const key = sCode.toLowerCase();
      if (!dedup.has(key)) {
        dedup.set(key, sec);
      }
    }
    return Array.from(dedup.values()).sort((a, b) =>
      String(a.code).localeCompare(String(b.code), undefined, { numeric: true }),
    );
  }, [filterOpts.sectionOptions, filterOpts.sections, courseCd, branchCd, batchId, semester, selectedCourseObj, selectedBranchObj, filteredBatches]);

  const filteredSubjectOpts = useMemo(() => {
    const list = filterOpts.subjects || [];
    const cLow = courseCd.toLowerCase();
    const bLow = branchCd.toLowerCase();
    const selDeptId = String(selectedBranchObj?.department_id || selectedBranchObj?.id || '').toLowerCase();
    const targetSem = semester.replace(/\D/g, '') || semester;
    const selBatchObj = filteredBatches.find((bt: any) => String(bt.code).toLowerCase() === batchId.toLowerCase());
    const batchTargets = new Set<string>(
      [batchId, selBatchObj?.id, ...(selBatchObj?.aliases || [])].filter(Boolean).map((x) => String(x).toLowerCase()),
    );

    return list.filter((s: any) => {
      if (courseCd !== 'ALL' && s.course_cd && String(s.course_cd).toLowerCase() !== cLow) return false;
      if (branchCd !== 'ALL') {
        const sBr = String(s.branch_cd || '').toLowerCase();
        const sDeptId = String(s.department_id || '').toLowerCase();
        if (sBr || sDeptId) {
          const matchesBr = (sBr && sBr === bLow) || (selDeptId && sDeptId === selDeptId);
          if (!matchesBr) return false;
        }
      }
      if (batchId !== 'ALL') {
        const sBat = String(s.batch_cd || '').toLowerCase();
        const sBatId = String(s.batch_id || '').toLowerCase();
        if ((sBat || sBatId) && !batchTargets.has(sBat) && !batchTargets.has(sBatId)) return false;
      }
      if (semester !== 'ALL' && s.sem_cd) {
        const sSem = String(s.sem_cd).replace(/\D/g, '') || String(s.sem_cd);
        if (sSem && sSem !== targetSem) return false;
      }
      return true;
    });
  }, [filterOpts.subjects, courseCd, branchCd, batchId, semester, selectedBranchObj, filteredBatches]);

  // Client-side 0ms data retrieval & aggregation once report is fetched for the selected College
  const report = useMemo(() => {
    if (!rawReport) return null;
    if (rawReport.clientFilterReady === false) return rawReport;

    // Student View instant filtering
    if (rawReport.studentView) {
      const targetSem = semester.replace(/\D/g, '') || semester;
      const searchLow = debouncedSearch.toLowerCase();
      const filteredStudentSubjects = (rawReport.studentSubjects || [])
        .map((subj: any) => {
          const sNum = String(subj.sem_cd || '1').replace(/\D/g, '') || '1';
          if (semester !== 'ALL' && sNum !== targetSem) return null;
          if (searchLow) {
            const hay = `${subj.subject_code || ''} ${subj.sub_addinfo || ''} ${subj.subject_name || ''}`.toLowerCase();
            if (!hay.includes(searchLow)) return null;
          }
          const nextExams: Record<string, any> = {};
          let totObt = 0;
          let totMax = 0;
          for (const ex of selectedExams) {
            if (subj.exams?.[ex]) {
              nextExams[ex] = subj.exams[ex];
              totObt += Number(subj.exams[ex].obt || 0);
              totMax += Number(subj.exams[ex].total || 0);
            }
          }
          if (Object.keys(nextExams).length === 0) return null;
          const pct = totMax > 0 ? Number(((totObt / totMax) * 100).toFixed(1)) : null;
          const { grade, status } = computeClientGradeAndStatus(pct);
          return { ...subj, exams: nextExams, total_obt: totObt, total_max: totMax, percentage: pct, grade, status };
        })
        .filter(Boolean);

      const grandObt = filteredStudentSubjects.reduce((acc: number, s: any) => acc + s.total_obt, 0);
      const grandMax = filteredStudentSubjects.reduce((acc: number, s: any) => acc + s.total_max, 0);
      const overallPct = grandMax > 0 ? Number(((grandObt / grandMax) * 100).toFixed(1)) : null;
      const passedSubj = filteredStudentSubjects.filter((s: any) => s.status === 'PASS').length;
      const totalEntries = filteredStudentSubjects.reduce((acc: number, s: any) => acc + Object.keys(s.exams || {}).length, 0);

      return {
        ...rawReport,
        examTypes: (rawReport.examTypes || ['UT', 'MID', 'PREU', 'EXTU']).filter((ex: string) => selectedExams.includes(ex)),
        studentSubjects: filteredStudentSubjects,
        kpis: {
          ...rawReport.kpis,
          totalEntries,
          subjectsEvaluated: filteredStudentSubjects.length,
          avgPct: overallPct,
          totalObt: grandObt,
          totalMax: grandMax,
          passRate: filteredStudentSubjects.length > 0 ? `${Math.round((passedSubj / filteredStudentSubjects.length) * 100)}%` : '0%',
        },
      };
    }

    const allSubjectsMap = new Map<string, any>();
    for (const s of rawReport.subjects || []) {
      allSubjectsMap.set(String(s.id), s);
    }

    const cLow = courseCd.toLowerCase();
    const bLow = branchCd.toLowerCase();
    const targetSem = semester.replace(/\D/g, '') || semester;
    const searchLow = debouncedSearch.toLowerCase();
    const selBatchObj = filteredBatches.find((bt: any) => String(bt.code).toLowerCase() === batchId.toLowerCase());
    const batchTargets = new Set<string>(
      [batchId, selBatchObj?.id, ...(selBatchObj?.aliases || [])].filter(Boolean).map((x) => String(x).toLowerCase()),
    );
    const selSecObj = filteredSections.find(
      (sc: any) =>
        String(sc.code || '').toLowerCase() === section.toLowerCase() ||
        String(sc.id || '').toLowerCase() === section.toLowerCase(),
    );
    const secTargets = new Set<string>(
      [section, selSecObj?.id, selSecObj?.code, selSecObj?.name].filter(Boolean).map((x) => String(x).toLowerCase()),
    );
    const selDeptId = String(selectedBranchObj?.department_id || selectedBranchObj?.id || '').toLowerCase();
    const activeExamCols = (rawReport.examTypes || ['UT', 'MID', 'PREU', 'EXTU']).filter((ex: string) =>
      selectedExams.includes(ex),
    );
    const displayExamTypes = activeExamCols.length > 0 ? activeExamCols : selectedExams;

    const subjectUsedMap = new Map<string, any>();
    const nextStudents: any[] = [];
    let totalEntries = 0;

    for (const st of rawReport.students || []) {
      if (courseCd !== 'ALL' && String(st.course_cd || '').toLowerCase() !== cLow) continue;
      if (branchCd !== 'ALL') {
        const stBr = String(st.branch_cd || '').toLowerCase();
        const stDept = String(st.department_id || '').toLowerCase();
        if (stBr !== bLow && (!selDeptId || stDept !== selDeptId)) continue;
      }
      if (batchId !== 'ALL' && !batchTargets.has(String(st.batch_cd || '').toLowerCase())) continue;

      const studentSearchHay = `${st.student_name || ''} ${st.roll_no || ''} ${st.university_roll_no || ''} ${st.reg_no || ''} ${st.registration_no || ''}`.toLowerCase();
      const studentHit = !searchLow || studentSearchHay.includes(searchLow);

      const nextMarks: Record<string, Record<string, any>> = {};
      let stObt = 0;
      let stMax = 0;

      for (const [sid, examMap] of Object.entries<any>(st.marks || {})) {
        const subjMeta = allSubjectsMap.get(String(sid));
        if (subjectId !== 'ALL' && String(sid) !== subjectId && String(subjMeta?.code || '').toLowerCase() !== subjectId.toLowerCase()) {
          continue;
        }
        if (searchLow && !studentHit) {
          const subjHay = `${subjMeta?.code || ''} ${subjMeta?.sub_addinfo || ''} ${subjMeta?.name || ''}`.toLowerCase();
          if (!subjHay.includes(searchLow)) continue;
        }

        const filteredExamMap: Record<string, any> = {};
        for (const [exKey, rec] of Object.entries<any>(examMap || {})) {
          if (!selectedExams.includes(exKey)) continue;
          const recSem = String(rec?.sem_cd || subjMeta?.sem_cd || st.sem_cd || '1').replace(/\D/g, '') || '1';
          if (semester !== 'ALL' && recSem !== targetSem) continue;
          const recCourse = String(rec?.course_cd || st.course_cd || '').toLowerCase();
          if (courseCd !== 'ALL' && recCourse && recCourse !== cLow) continue;
          const recBranch = String(rec?.branch_cd || st.branch_cd || '').toLowerCase();
          if (branchCd !== 'ALL' && recBranch && recBranch !== bLow && (!selDeptId || String(st.department_id || '').toLowerCase() !== selDeptId)) continue;
          const recBatch = String(rec?.batch_cd || st.batch_cd || '').toLowerCase();
          if (batchId !== 'ALL' && recBatch && !batchTargets.has(recBatch)) continue;
          if (section !== 'ALL') {
            const recSec = String(rec?.sec_cd || st.sec_cd || '').toLowerCase();
            const stSecId = String(st.sec_id || '').toLowerCase();
            const stSecCd = String(st.sec_cd || '').toLowerCase();
            if (recSec && recSec !== 'all' && !secTargets.has(recSec) && !secTargets.has(stSecId) && !secTargets.has(stSecCd)) continue;
            if ((!recSec || recSec === 'all') && (stSecId || stSecCd) && !secTargets.has(stSecId) && !secTargets.has(stSecCd)) continue;
          }

          filteredExamMap[exKey] = rec;
          stObt += Number(rec.obt || 0);
          stMax += Number(rec.total || 0);
          totalEntries++;
        }

        if (Object.keys(filteredExamMap).length > 0) {
          nextMarks[sid] = filteredExamMap;
          if (subjMeta && !subjectUsedMap.has(String(sid))) {
            subjectUsedMap.set(String(sid), subjMeta);
          }
        }
      }

      if (Object.keys(nextMarks).length === 0) continue;

      const pct = stMax > 0 ? Number(((stObt / stMax) * 100).toFixed(1)) : null;
      const { grade, status } = computeClientGradeAndStatus(pct);
      nextStudents.push({
        ...st,
        sl_no: nextStudents.length + 1,
        marks: nextMarks,
        total_obt: stObt,
        total_max: stMax,
        overall_pct: pct,
        grade,
        status,
      });
    }

    const nextSubjects = Array.from(subjectUsedMap.values()).sort((a: any, b: any) =>
      String(a.code || '').localeCompare(String(b.code || ''), undefined, { numeric: true, sensitivity: 'base' }),
    );

    const nextSubjectAnalytics = nextSubjects.map((subj: any) => {
      const subStudents = nextStudents.filter((st) => st.marks[subj.id] && Object.keys(st.marks[subj.id]).length > 0);
      const examBreakdown: Record<string, { count: number; avgObt: number; avgTotal: number; avgPct: number }> = {};
      for (const ex of displayExamTypes) {
        const entries = subStudents.map((st) => st.marks[subj.id]?.[ex]).filter(Boolean);
        if (entries.length > 0) {
          const sumObt = entries.reduce((acc, e) => acc + e.obt, 0);
          const sumTot = entries.reduce((acc, e) => acc + e.total, 0);
          examBreakdown[ex] = {
            count: entries.length,
            avgObt: Number((sumObt / entries.length).toFixed(1)),
            avgTotal: Number((sumTot / entries.length).toFixed(1)),
            avgPct: sumTot > 0 ? Number(((sumObt / sumTot) * 100).toFixed(1)) : 0,
          };
        }
      }
      const subPcts = subStudents
        .map((st) => {
          const vals = Object.values(st.marks[subj.id] || {}) as Array<{ obt: number; total: number }>;
          const o = vals.reduce((acc, v) => acc + v.obt, 0);
          const t = vals.reduce((acc, v) => acc + v.total, 0);
          return t > 0 ? (o / t) * 100 : null;
        })
        .filter((p): p is number => p !== null);

      const passCount = subPcts.filter((p) => p >= 40).length;
      return {
        subject_id: subj.id,
        subject_code: subj.code,
        sub_addinfo: subj.sub_addinfo,
        subject_name: subj.name,
        course_cd: subj.course_cd,
        branch_cd: subj.branch_cd,
        sem_cd: subj.sem_cd,
        studentsCount: subStudents.length,
        examBreakdown,
        overallAvgPct: subPcts.length > 0 ? Number((subPcts.reduce((a, b) => a + b, 0) / subPcts.length).toFixed(1)) : null,
        highestPct: subPcts.length > 0 ? Number(Math.max(...subPcts).toFixed(1)) : null,
        passCount,
        passRate: subPcts.length > 0 ? `${Math.round((passCount / subPcts.length) * 100)}%` : '0%',
      };
    });

    const pctList = nextStudents.map((s) => s.overall_pct).filter((p): p is number => p !== null);
    const passedStudents = pctList.filter((p) => p >= 40).length;

    return {
      ...rawReport,
      examTypes: displayExamTypes,
      subjects: nextSubjects,
      students: nextStudents,
      subjectAnalytics: nextSubjectAnalytics,
      kpis: {
        totalStudents: nextStudents.length,
        totalEntries,
        subjectsEvaluated: nextSubjects.length,
        avgPct: pctList.length > 0 ? Number((pctList.reduce((a, b) => a + b, 0) / pctList.length).toFixed(1)) : null,
        passRate: pctList.length > 0 ? `${Math.round((passedStudents / pctList.length) * 100)}%` : '0%',
        highestPct: pctList.length > 0 ? Number(Math.max(...pctList).toFixed(1)) : null,
      },
    };
  }, [rawReport, courseCd, branchCd, batchId, semester, section, subjectId, selectedExams, debouncedSearch, selectedBranchObj, filteredBatches, filteredSections]);

  const examTypes: string[] = report?.examTypes || ['UT', 'MID'];
  const subjects: any[] = report?.subjects || [];
  const students: any[] = report?.students || [];
  const studentSubjects: any[] = report?.studentSubjects || [];
  const subjectAnalytics: any[] = report?.subjectAnalytics || [];
  const kpis = report?.kpis || {};

  const totalPages = Math.max(1, Math.ceil(students.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedStudents = students.slice((safePage - 1) * pageSize, safePage * pageSize);

  const resolveCourseDisplay = useCallback(
    (courseCode?: string, fallbackName?: string) => {
      const code = String(courseCode || '').trim();
      const hit = (filterOpts.courses || []).find(
        (c: any) => String(c.code || '').trim().toLowerCase() === code.toLowerCase(),
      );
      const rawName = String(fallbackName || hit?.name || '').trim();
      if (rawName) return formatCourseName(code, rawName);
      return code ? formatCourseName(code, null) : '-';
    },
    [filterOpts.courses],
  );

  const resolveBranchDisplay = useCallback(
    (courseCode?: string, branchCode?: string, deptId?: string, fallbackName?: string) => {
      const cLow = String(courseCode || '').trim().toLowerCase();
      const bStr = String(branchCode || '').trim();
      const bLow = bStr.toLowerCase();
      const dLow = String(deptId || '').trim().toLowerCase();
      const branches: any[] = filterOpts.branches || [];
      const exactHit =
        (cLow && bLow
          ? branches.find(
              (b: any) =>
                String(b.course_cd || '').trim().toLowerCase() === cLow &&
                String(b.code || '').trim().toLowerCase() === bLow,
            )
          : null) ||
        (dLow
          ? branches.find(
              (b: any) =>
                String(b.department_id || '').trim().toLowerCase() === dLow ||
                String(b.id || '').trim().toLowerCase() === dLow,
            )
          : null) ||
        (bLow ? branches.find((b: any) => String(b.code || '').trim().toLowerCase() === bLow) : null);
      const rawName = String(exactHit?.name || fallbackName || '').trim();
      return rawName || bStr || '-';
    },
    [filterOpts.branches],
  );

  const resolveBatchDisplay = useCallback(
    (courseCode?: string, batchCode?: string, fallbackName?: string) => {
      const cLow = String(courseCode || '').trim().toLowerCase();
      const btStr = String(batchCode || '').trim();
      const btLow = btStr.toLowerCase();
      const opts: any[] = filterOpts.batchOptions || [];
      const matchFn = (b: any) =>
        String(b.code || '').trim().toLowerCase() === btLow ||
        (Array.isArray(b.aliases) && b.aliases.some((a: any) => String(a || '').trim().toLowerCase() === btLow));
      const hit =
        (cLow && btLow
          ? opts.find((b: any) => String(b.course_cd || '').trim().toLowerCase() === cLow && matchFn(b))
          : null) ||
        (btLow ? opts.find(matchFn) : null);
      if (hit?.year) return `Batch ${hit.year}`;
      const cleaned = String(fallbackName || hit?.name || '').replace(/\s*\([^)]*\)\s*$/, '').trim();
      if (cleaned) return cleaned;
      return btStr ? (/^\d{4}$/.test(btStr) ? `Batch ${btStr}` : `Batch ${btStr}`) : '-';
    },
    [filterOpts.batchOptions],
  );

  const resolveSemesterDisplay = useCallback(
    (courseCode?: string, branchCode?: string, semCode?: string, fallbackName?: string) => {
      const cLow = String(courseCode || '').trim().toLowerCase();
      const bLow = String(branchCode || '').trim().toLowerCase();
      const smDigits = String(semCode || '').replace(/\D/g, '').trim() || String(semCode || '').trim();
      if (!smDigits) return fallbackName || '-';
      const semOpts: any[] = filterOpts.semesterOptions || [];
      const hit =
        (cLow && bLow
          ? semOpts.find(
              (s: any) =>
                String(s.course_cd || '').trim().toLowerCase() === cLow &&
                String(s.branch_cd || '').trim().toLowerCase() === bLow &&
                String(s.code || '').trim() === smDigits,
            )
          : null) ||
        (cLow
          ? semOpts.find(
              (s: any) =>
                String(s.course_cd || '').trim().toLowerCase() === cLow &&
                String(s.code || '').trim() === smDigits,
            )
          : null) ||
        (filterOpts.semesters || []).find((s: any) => String(s.code || '').trim() === smDigits);
      const rawName = String(fallbackName || hit?.name || '').trim();
      return rawName || formatSemesterOnly(smDigits) || '-';
    },
    [filterOpts.semesterOptions, filterOpts.semesters],
  );

  const scopeBadgeStyle =
    role === 'admin'
      ? 'bg-indigo-500/20 text-indigo-100 border-indigo-400/30'
      : role === 'hod'
        ? 'bg-amber-500/20 text-amber-100 border-amber-400/30'
        : role === 'faculty'
          ? 'bg-teal-500/20 text-teal-100 border-teal-400/30'
          : role === 'clerk'
            ? 'bg-rose-500/20 text-rose-100 border-rose-400/30'
            : 'bg-emerald-500/20 text-emerald-100 border-emerald-400/30';

  const collegeLabel = report?.college?.name || 'Academic Assessment Report';

  useEffect(() => {
    setPrintedAt(
      new Date().toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }),
    );
  }, [report]);

  const printableFilterSummary = useMemo(() => {
    const items: Array<{ label: string; value: string }> = [];
    if (courseCd !== 'ALL') items.push({ label: 'Course', value: resolveCourseDisplay(courseCd) });
    if (branchCd !== 'ALL') items.push({ label: 'Branch', value: resolveBranchDisplay(courseCd === 'ALL' ? '' : courseCd, branchCd) });
    if (batchId !== 'ALL') items.push({ label: 'Batch', value: resolveBatchDisplay(courseCd === 'ALL' ? '' : courseCd, batchId) });
    if (semester !== 'ALL') {
      items.push({
        label: 'Semester',
        value: resolveSemesterDisplay(courseCd === 'ALL' ? '' : courseCd, branchCd === 'ALL' ? '' : branchCd, semester),
      });
    }
    if (section !== 'ALL') items.push({ label: 'Section', value: `Sec ${section}` });
    if (subjectId !== 'ALL') {
      const hitSubj =
        subjects.find((s: any) => String(s.id) === String(subjectId)) ||
        (filterOpts.subjects || []).find((s: any) => String(s.id) === String(subjectId));
      const subjLbl = hitSubj
        ? `${hitSubj.code ? `[${hitSubj.code}] ` : ''}${formatSubjectHeaderLabel(hitSubj.name, hitSubj.sub_addinfo, hitSubj.code) || hitSubj.name}`
        : subjectId;
      items.push({ label: 'Subject', value: subjLbl });
    }
    if (debouncedSearch) items.push({ label: 'Search', value: debouncedSearch });
    items.push({
      label: 'Exam Modes',
      value: examTypes.map((ex) => getExamDisplayLabel(ex)).join(', ') || '-',
    });
    return items;
  }, [
    courseCd,
    branchCd,
    batchId,
    semester,
    section,
    subjectId,
    debouncedSearch,
    examTypes,
    subjects,
    filterOpts.subjects,
    resolveCourseDisplay,
    resolveBranchDisplay,
    resolveBatchDisplay,
    resolveSemesterDisplay,
  ]);

  const printableStudentGroups = useMemo(() => {
    const round2 = (v: number) => Math.round(v * 100) / 100;
    return students
      .map((st: any) => {
        const rows: Array<{
          key: string;
          subjectCode: string;
          subjectTitle: string;
          modes: Record<string, { obt: number; total: number } | null>;
          rowObt: number;
          rowMax: number;
          rowPct: number | null;
        }> = [];

        subjects.forEach((subj: any) => {
          const subjMarks = st.marks?.[subj.id];
          if (!subjMarks) return;
          const hasAnyMode = examTypes.some((ex) => Boolean(subjMarks[ex]));
          if (!hasAnyMode) return;

          const modes: Record<string, { obt: number; total: number } | null> = {};
          let rowObt = 0;
          let rowMax = 0;
          examTypes.forEach((ex) => {
            const rec = subjMarks[ex];
            if (rec) {
              const obt = Number(rec.obt);
              const total = Number(rec.total);
              const safeObt = Number.isFinite(obt) ? round2(obt) : 0;
              const safeTotal = Number.isFinite(total) ? round2(total) : 0;
              modes[ex] = { obt: safeObt, total: safeTotal };
              rowObt += safeObt;
              rowMax += safeTotal;
            } else {
              modes[ex] = null;
            }
          });

          rowObt = round2(rowObt);
          rowMax = round2(rowMax);
          const rowPct = rowMax > 0 ? Math.round((rowObt / rowMax) * 1000) / 10 : null;
          const formattedTitle = formatSubjectHeaderLabel(subj.name, subj.sub_addinfo, subj.code) || subj.name || '-';
          rows.push({
            key: `${st.id}-${subj.id}`,
            subjectCode: String(subj.code || '').trim(),
            subjectTitle: formattedTitle,
            modes,
            rowObt,
            rowMax,
            rowPct,
          });
        });

        const totalObt = round2(Number(st.total_obt) || rows.reduce((acc, r) => acc + r.rowObt, 0));
        const totalMax = round2(Number(st.total_max) || rows.reduce((acc, r) => acc + r.rowMax, 0));
        const overallPct =
          st.overall_pct !== null && st.overall_pct !== undefined
            ? Number(st.overall_pct)
            : totalMax > 0
              ? Math.round((totalObt / totalMax) * 1000) / 10
              : null;
        const { grade, status } = computeClientGradeAndStatus(overallPct);

        return {
          student: st,
          rows,
          totalObt,
          totalMax,
          overallPct,
          grade: st.grade || grade,
          status: st.status || status,
        };
      })
      .filter((g) => g.rows.length > 0);
  }, [students, subjects, examTypes]);

  const hasMultiSubjectStudents = useMemo(
    () => printableStudentGroups.some((g) => g.rows.length > 1),
    [printableStudentGroups],
  );

  const printableGrandSummary = useMemo(() => {
    const round2 = (v: number) => Math.round(v * 100) / 100;
    const modeTotals: Record<string, { obt: number; total: number; count: number }> = {};
    examTypes.forEach((ex) => {
      modeTotals[ex] = { obt: 0, total: 0, count: 0 };
    });

    let grandObt = 0;
    let grandMax = 0;
    let passCount = 0;

    printableStudentGroups.forEach((g) => {
      grandObt += g.totalObt;
      grandMax += g.totalMax;
      if (g.status === 'PASS') passCount += 1;
      g.rows.forEach((r) => {
        examTypes.forEach((ex) => {
          const rec = r.modes[ex];
          if (rec) {
            modeTotals[ex].obt += rec.obt;
            modeTotals[ex].total += rec.total;
            modeTotals[ex].count += 1;
          }
        });
      });
    });

    examTypes.forEach((ex) => {
      modeTotals[ex].obt = round2(modeTotals[ex].obt);
      modeTotals[ex].total = round2(modeTotals[ex].total);
    });

    grandObt = round2(grandObt);
    grandMax = round2(grandMax);
    const overallPct = grandMax > 0 ? Math.round((grandObt / grandMax) * 1000) / 10 : null;
    const totalStudentsPrinted = printableStudentGroups.length;
    const passRatePct = totalStudentsPrinted > 0 ? Math.round((passCount / totalStudentsPrinted) * 100) : 0;

    return {
      modeTotals,
      grandObt,
      grandMax,
      overallPct,
      passCount,
      totalStudentsPrinted,
      passRatePct,
    };
  }, [printableStudentGroups, examTypes]);

  const reportNavItems =
    (role === 'admin' || role === 'faculty') && !embedded
      ? [
          {
            id: 'attendance',
            href: `/dashboard/${role}/reports/attendance`,
            label: '📊 MIS Attendance Ledger',
            badge: 'Attendance',
            active: false,
          },
          {
            id: 'theory',
            href: `/dashboard/${role}/reports/theory-result`,
            label: '📝 Theory & Assessment',
            badge: `${kpis.totalEntries ?? 0} Evaluated`,
            active: false,
          },
          {
            id: 'marks',
            href: `/dashboard/${role}/reports/marks-report`,
            label: '🏆 Exam Marks Report (UT/MID)',
            badge: 'UT / MID / EXTU',
            active: true,
          },
        ]
      : [];

  const content = (
    <div className="w-full max-w-none space-y-3.5">
      {/* Unified Header, Report Switcher & KPI Summary Card */}
      <div className="w-full rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft overflow-hidden">
        {/* Top Purple Executive Header Bar */}
        <div className="bg-gradient-to-r from-[#2D2575] via-[#3A3096] to-[#231C5C] text-white px-4 py-3.5 sm:px-5 sm:py-4 space-y-3">
          {reportNavItems.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pb-2.5 border-b border-white/15">
              {reportNavItems.map((item) => (
                <Link
                  key={item.id}
                  href={item.href}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-black transition inline-flex items-center gap-2 border ${
                    item.active
                      ? 'bg-[#F36C21] text-white border-[#F36C21] shadow-sm'
                      : 'bg-white/10 hover:bg-white/20 text-white/85 border-white/15'
                  }`}
                >
                  <span>{item.label}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-md text-[9px] font-mono font-bold ${
                      item.active ? 'bg-white/20 text-white' : 'bg-black/20 text-white/80'
                    }`}
                  >
                    {item.badge}
                  </span>
                </Link>
              ))}
            </div>
          )}

          <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3">
            <div className="space-y-1 min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border inline-flex items-center gap-1 ${scopeBadgeStyle}`}>
                  <ShieldCheck className="w-3 h-3 shrink-0" />
                  <span className="truncate">{report?.scope?.label || `${role.toUpperCase()} Marks Scope`}</span>
                </span>
                <span className="text-[11px] font-mono text-white/75 truncate">{collegeLabel}</span>
              </div>
              <h1 className="text-base sm:text-lg lg:text-xl font-black tracking-tight leading-snug">
                {isStudentView
                  ? 'My Internal & University Marks Report (UT / MID / PREU / EXTU)'
                  : 'Exam Marks Evaluation Report (UT / MID / PREU / EXTU)'}
              </h1>
              <p className="text-[11px] sm:text-xs text-white/80">
                {role === 'admin' && 'Institution-wide marks ledger across all courses, departments, batches, semesters, and fed exam columns.'}
                {role === 'clerk' && 'Verify fed UT / MID / PREU / EXTU marks across the college and export formatted Excel sheets.'}
                {role === 'hod' && 'Consolidated subject-wise and student-wise report scoped to all courses and branches in your department.'}
                {role === 'faculty' && 'Department and assigned-subject marks overview with exam averages and student performance scorecards.'}
                {role === 'student' && 'Your official subject-wise UT, Mid-Term, Pre-University, and External examination marks.'}
              </p>
            </div>

            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full xl:w-auto shrink-0">
              {(role === 'admin' || role === 'clerk') && (
                <Link
                  href={role === 'clerk' ? '/dashboard/clerk/assessment' : '/dashboard/admin/assessment-marks'}
                  className="justify-center px-3 py-2 rounded-xl bg-[#F36C21] hover:bg-[#dc5b14] text-white text-xs font-black transition shadow-md inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  Feed / Upload Marks
                </Link>
              )}
              <button
                type="button"
                onClick={handleExportExcel}
                disabled={exporting || loading}
                className="justify-center px-3 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black transition shadow-md inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                {exporting ? 'Exporting...' : 'Download Excel'}
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="justify-center px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold border border-white/20 transition inline-flex items-center gap-1.5 cursor-pointer print:hidden whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                Print
              </button>
              <button
                type="button"
                onClick={() => fetchReport(true)}
                className="justify-center px-3 py-2 rounded-xl bg-[#5B4BFF] hover:bg-[#4938f0] text-white text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer print:hidden whitespace-nowrap"
              >
                <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          </div>
        </div>

        {/* Student Identity Strip (compact inside same card when student view) */}
        {isStudentView && report?.studentInfo && (
          <div className="px-4 py-2.5 sm:px-5 bg-[#F8FAFC] dark:bg-slate-800/50 border-b border-[#E7EAF3] dark:border-slate-800 flex flex-wrap items-center gap-5 text-xs">
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Student Name</span>
              <span className="font-black text-[#1B1E28] dark:text-white text-sm">{report.studentInfo.name}</span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Reg No</span>
              <span className="font-mono font-bold text-[#5B4BFF]">{report.studentInfo.reg_no || report.studentInfo.registration_no || '-'}</span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Roll No</span>
              <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                {(report.studentInfo.university_roll_no !== undefined ? report.studentInfo.university_roll_no : report.studentInfo.roll_no) || '-'}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Course & Branch</span>
              <span className="font-bold text-[#4E5969] dark:text-slate-300">
                {report.studentInfo.course_name} {report.studentInfo.branch_name ? `• ${report.studentInfo.branch_name}` : ''}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase text-slate-400 block">Batch</span>
              <span className="font-bold text-[#4E5969] dark:text-slate-300">{report.studentInfo.batch_name || '-'}</span>
            </div>
          </div>
        )}

        {/* Integrated Compact KPI Strip inside the same card */}
        <div className={`w-full grid divide-y sm:divide-y-0 sm:divide-x divide-[#E7EAF3] dark:divide-slate-800 ${isStudentView ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5'}`}>
          {!isStudentView && (
            <div className="px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">Students Fed</span>
                <p className="text-lg sm:text-xl font-black text-[#1B1E28] dark:text-white leading-tight">{kpis.totalStudents ?? 0}</p>
              </div>
              <div className="w-8 h-8 rounded-xl bg-[#5B4BFF]/10 text-[#5B4BFF] flex items-center justify-center shrink-0">
                <Users className="w-4 h-4" />
              </div>
            </div>
          )}

          <div className="px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">Subjects Covered</span>
              <p className="text-lg sm:text-xl font-black text-[#1B1E28] dark:text-white leading-tight">{kpis.subjectsEvaluated ?? 0}</p>
            </div>
            <div className="w-8 h-8 rounded-xl bg-[#F36C21]/10 text-[#F36C21] flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4" />
            </div>
          </div>

          <div className="px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">Exam Mark Entries</span>
              <p className="text-lg sm:text-xl font-black text-[#1B1E28] dark:text-white leading-tight">{kpis.totalEntries ?? 0}</p>
            </div>
            <div className="w-8 h-8 rounded-xl bg-teal-500/10 text-teal-600 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>

          <div className="px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">
                {isStudentView ? 'My Overall %' : 'Average Score'}
              </span>
              <p className="text-lg sm:text-xl font-black text-[#5B4BFF] dark:text-indigo-400 leading-tight">
                {kpis.avgPct !== null && kpis.avgPct !== undefined ? `${kpis.avgPct}%` : '-'}
              </p>
            </div>
            <div className="w-8 h-8 rounded-xl bg-[#5B4BFF]/10 text-[#5B4BFF] flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>

          <div className="px-4 py-2.5 sm:py-3 flex items-center justify-between gap-2 col-span-2 sm:col-span-1">
            <div className="min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block truncate">Pass Rate (≥40%)</span>
              <p className="text-lg sm:text-xl font-black text-[#00C48C] leading-tight">{kpis.passRate || '0%'}</p>
            </div>
            <div className="w-8 h-8 rounded-xl bg-[#00C48C]/10 text-[#00C48C] flex items-center justify-center shrink-0">
              <Award className="w-4 h-4" />
            </div>
          </div>
        </div>
      </div>

      {/* Warning Banner (e.g. unlinked HOD or faculty profile) */}
      {report?.scope?.warning && (
        <div className="p-3.5 rounded-[18px] bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-bold">
          {report.scope.warning}
        </div>
      )}

      {errorMsg && (
        <div className="p-3.5 rounded-[18px] bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs font-bold">
          {errorMsg}
        </div>
      )}

      {/* Filters Card */}
      <div className="w-full p-4 sm:p-5 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft space-y-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-black uppercase tracking-wider text-[#1B1E28] dark:text-white inline-flex items-center gap-1.5">
            <Filter className="w-3.5 h-3.5 text-[#5B4BFF]" />
            Filter Fed Marks
          </span>
          <button
            type="button"
            onClick={resetFilters}
            className="text-xs font-bold text-[#5B4BFF] hover:underline cursor-pointer"
          >
            Reset All Filters
          </button>
        </div>

        {!isStudentView ? (
          <div className="space-y-3">
            {/* Cascading Filters: College -> Course -> Branch -> Batch -> Semester -> Section -> Subject */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-2.5 sm:gap-3">
              <div className="min-w-0">
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">1. College</label>
                <select
                  value={activeCollegeObj?.key || selectedCollege}
                  onChange={(e) => handleCollegeChange(e.target.value)}
                  disabled={collegesList.length <= 1}
                  className="w-full px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white disabled:opacity-75 disabled:cursor-default"
                >
                  {collegesList.length === 0 ? (
                    <option value="">{collegeLabel}</option>
                  ) : (
                    collegesList.map((col) => (
                      <option key={col.key} value={col.key}>
                        {col.code && col.code !== col.slug && !isNaN(Number(col.code)) ? `[#${col.code}] ` : ''}{col.name}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="min-w-0">
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">2. Course</label>
                <select
                  value={courseCd}
                  onChange={(e) => handleCourseChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
                >
                  <option value="ALL">All Courses ({filteredCourses.length})</option>
                  {filteredCourses.map((c: any) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-0">
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">3. Branch / Dept</label>
                <select
                  value={branchCd}
                  onChange={(e) => handleBranchChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
                >
                  <option value="ALL">All Branches ({filteredBranches.length})</option>
                  {filteredBranches.map((b: any, idx: number) => (
                    <option key={`${b.course_cd}-${b.code}-${b.id || idx}`} value={b.code}>
                      {courseCd === 'ALL' && b.course_cd ? `[C${b.course_cd}] ` : ''}{b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-0">
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">4. Batch</label>
                <select
                  value={batchId}
                  onChange={(e) => handleBatchChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
                >
                  <option value="ALL">All Batches ({filteredBatches.length})</option>
                  {filteredBatches.map((b: any) => (
                    <option key={b.code} value={b.code}>
                      {b.name || `Batch ${b.code}`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-0">
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">5. Semester</label>
                <select
                  value={semester}
                  onChange={(e) => handleSemesterChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
                >
                  <option value="ALL">All Semesters ({filteredSemesters.length})</option>
                  {filteredSemesters.map((s: any) => (
                    <option key={s.code} value={s.code}>{s.name}</option>
                  ))}
                </select>
              </div>

              <div className="min-w-0">
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">6. Section</label>
                <select
                  value={section}
                  onChange={(e) => handleSectionChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
                >
                  <option value="ALL">All Sections ({filteredSections.length})</option>
                  {filteredSections.map((sec: any) => (
                    <option key={sec.id || sec.code} value={sec.code}>
                      {sec.name || `Section ${sec.code}`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-0">
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">7. Subject</label>
                <select
                  value={subjectId}
                  onChange={(e) => handleSubjectChange(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
                >
                  <option value="ALL">All Subjects ({filteredSubjectOpts.length})</option>
                  {filteredSubjectOpts.map((s: any) => {
                    const lbl = formatSubjectHeaderLabel(s.name, s.sub_addinfo, s.code) || s.name;
                    return (
                      <option key={s.id} value={s.id}>
                        {lbl} [{s.code}]
                      </option>
                    );
                  })}
                </select>
              </div>
            </div>

            {/* Search Student / Roll alongside Exam Types row */}
            <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pt-2 border-t border-[#E7EAF3] dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider mr-1">Exam Types:</span>
                {dynamicExamOptions
                  .filter((ex) => ['UT', 'MID', 'PREU', 'EXTU'].includes(ex.key) || (rawReport?.examTypes || []).includes(ex.key))
                  .map((ex) => {
                  const active = selectedExams.includes(ex.key);
                  return (
                    <button
                      key={ex.key}
                      type="button"
                      onClick={() => toggleExam(ex.key)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-black transition border cursor-pointer ${active
                        ? `${ex.pillBg} text-white border-transparent shadow-xs`
                        : 'bg-[#F6F8FC] dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-[#E7EAF3] dark:border-slate-700'
                        }`}
                    >
                      {ex.label} ({ex.title})
                    </button>
                  );
                })}
              </div>

              <div className="relative w-full lg:w-80 xl:w-96 shrink-0">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search student, reg no, roll no, code..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
                />
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Semester</label>
                <select
                  value={semester}
                  onChange={(e) => setSemester(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
                >
                  <option value="ALL">All Semesters</option>
                  {(filterOpts.semesters || []).map((s: any) => (
                    <option key={s.code} value={s.code}>{s.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Search Subject</label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search subject name or code..."
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
                  />
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E7EAF3] dark:border-slate-800">
              <span className="text-[11px] font-extrabold text-slate-500 uppercase tracking-wider mr-1">Exam Types:</span>
              {ALL_EXAM_KEYS.map((ex) => {
                const active = selectedExams.includes(ex.key);
                return (
                  <button
                    key={ex.key}
                    type="button"
                    onClick={() => toggleExam(ex.key)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-black transition border cursor-pointer ${active
                      ? `${ex.pillBg} text-white border-transparent shadow-xs`
                      : 'bg-[#F6F8FC] dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-[#E7EAF3] dark:border-slate-700'
                      }`}
                  >
                    {ex.label} ({ex.title})
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* DATA SECTION */}
      {loading ? (
        <div className="p-14 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 text-center space-y-2 shadow-soft">
          <div className="w-8 h-8 border-2 border-[#5B4BFF] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-bold text-slate-500">Loading role-scoped examination marks report...</p>
        </div>
      ) : isStudentView ? (
        /* ─── STUDENT OWN MARKS LEDGER ─── */
        <div className="w-full p-4 sm:p-5 lg:p-6 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7EAF3] dark:border-slate-800 pb-3">
            <div>
              <h2 className="text-base font-black text-[#1B1E28] dark:text-white">
                Subject-Wise Fed Assessment Marks ({studentSubjects.length})
              </h2>
              <p className="text-xs text-[#4E5969] dark:text-slate-400">
                Showing UT, Mid-Term, Pre-University, and External exam marks recorded under your enrollment.
              </p>
            </div>
            {kpis.totalMax > 0 && (
              <span className="px-3 py-1.5 rounded-xl bg-[#5B4BFF]/10 text-[#5B4BFF] dark:text-indigo-300 font-mono font-black text-xs">
                Total: {kpis.totalObt} / {kpis.totalMax} ({kpis.avgPct}%)
              </span>
            )}
          </div>

          {studentSubjects.length === 0 ? (
            <div className="py-12 text-center text-xs font-bold text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
              No UT / MID / PREU / EXTU marks have been uploaded for your profile yet.
            </div>
          ) : (
            <div className="w-full overflow-x-auto rounded-2xl border border-[#E7EAF3] dark:border-slate-800">
              <table className="w-full min-w-max text-left border-collapse text-xs">
                <thead className="bg-[#2D2575] text-white">
                  <tr>
                    <th className="py-3 px-4 font-bold uppercase text-[10px]">Subject Code</th>
                    <th className="py-3 px-4 font-bold uppercase text-[10px]">Subject Name</th>
                    <th className="py-3 px-4 text-center font-bold uppercase text-[10px]">Sem</th>
                    {examTypes.map((ex) => (
                      <th key={ex} className="py-3 px-4 text-center font-black uppercase text-[10px] border-l border-white/15">
                        {getExamDisplayLabel(ex)} (Obt / Max)
                      </th>
                    ))}
                    <th className="py-3 px-4 text-center font-bold uppercase text-[10px] border-l border-white/15">Total</th>
                    <th className="py-3 px-4 text-center font-bold uppercase text-[10px]">%</th>
                    <th className="py-3 px-4 text-center font-bold uppercase text-[10px]">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7EAF3] dark:divide-slate-800">
                  {studentSubjects.map((subj: any) => {
                    const pct = subj.percentage;
                    const pass = subj.status === 'PASS';
                    const formattedTitle = formatSubjectHeaderLabel(subj.subject_name, subj.sub_addinfo, subj.subject_code) || subj.subject_name;
                    return (
                      <tr key={`${subj.subject_id}-${subj.sem_cd}`} className="hover:bg-[#F6F8FC] dark:hover:bg-slate-800/50 transition">
                        <td className="py-3 px-4 font-mono font-black text-[#5B4BFF]">{subj.subject_code}</td>
                        <td className="py-3 px-4 font-bold text-[#1B1E28] dark:text-white">{formattedTitle}</td>
                        <td className="py-3 px-4 text-center font-mono">Sem {subj.sem_cd}</td>
                        {examTypes.map((ex) => {
                          const rec = subj.exams?.[ex];
                          return (
                            <td key={ex} className="py-3 px-4 text-center border-l border-[#E7EAF3] dark:border-slate-800 font-mono">
                              {rec ? (
                                <span className="font-bold text-[#1B1E28] dark:text-white">
                                  <span className="text-[#5B4BFF] dark:text-indigo-300">{rec.obt}</span>
                                  <span className="text-slate-400"> / {rec.total}</span>
                                </span>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="py-3 px-4 text-center border-l border-[#E7EAF3] dark:border-slate-800 font-mono font-black text-[#1B1E28] dark:text-white">
                          {subj.total_obt} / {subj.total_max}
                        </td>
                        <td className="py-3 px-4 text-center font-mono font-black text-[#5B4BFF]">
                          {pct !== null ? `${pct}%` : '-'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase ${pass
                              ? 'bg-[#00C48C]/15 text-[#00C48C]'
                              : 'bg-rose-500/15 text-rose-500'
                              }`}
                          >
                            {pass ? `PASS (${subj.grade})` : `LOW (${subj.grade})`}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : (
        /* ─── STAFF / HOD / CLERK / ADMIN VIEW ─── */
        <div className="w-full p-4 sm:p-5 lg:p-6 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7EAF3] dark:border-slate-800 pb-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('matrix')}
                className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${activeTab === 'matrix'
                  ? 'bg-[#5B4BFF] text-white shadow-sm'
                  : 'bg-[#F6F8FC] dark:bg-slate-800 text-[#4E5969] dark:text-slate-300 hover:text-[#1B1E28]'
                  }`}
              >
                Student-Wise Marks Matrix ({students.length})
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('subjects')}
                className={`px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${activeTab === 'subjects'
                  ? 'bg-[#F36C21] text-white shadow-sm'
                  : 'bg-[#F6F8FC] dark:bg-slate-800 text-[#4E5969] dark:text-slate-300 hover:text-[#1B1E28]'
                  }`}
              >
                Subject-Wise Analytics ({subjectAnalytics.length})
              </button>
            </div>
            <span className="text-[11px] text-slate-400 font-semibold">
              Click any student row to inspect individual scorecard
            </span>
          </div>

          {students.length === 0 ? (
            <div className="py-12 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-2xl">
              <p className="text-sm font-black text-[#1B1E28] dark:text-white">No Fed Assessment Marks Found</p>
              <p className="text-xs text-slate-400 max-w-md mx-auto">
                No UT / MID / PREU / EXTU marks match your current scope and filters yet.
              </p>
            </div>
          ) : activeTab === 'matrix' ? (
            <>
              <div className="w-full overflow-x-auto max-h-[72vh] overflow-y-auto rounded-2xl border border-[#E7EAF3] dark:border-slate-800">
                <table className="w-full min-w-max text-left border-collapse text-[11px]">
                  <thead className="sticky top-0 z-10 bg-[#2D2575] text-white">
                    <tr>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15 whitespace-nowrap">Sl No</th>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15 whitespace-nowrap">Reg No</th>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15 whitespace-nowrap">Roll No</th>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15 min-w-[160px] whitespace-nowrap">Student Name</th>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15 whitespace-nowrap">Course</th>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15 whitespace-nowrap">Branch</th>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15 whitespace-nowrap">Batch</th>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15 whitespace-nowrap">Semester</th>
                      {subjects.map((subj: any, idx: number) => {
                        const bgCls = SUBJECT_HEADER_COLORS[idx % SUBJECT_HEADER_COLORS.length];
                        const topLabel = formatSubjectHeaderLabel(subj.name, subj.sub_addinfo, subj.code);
                        return (
                          <th
                            key={subj.id}
                            colSpan={examTypes.length * 2}
                            className={`py-1.5 px-2.5 border border-white/15 text-center align-middle ${bgCls}`}
                            title={topLabel ? `${topLabel} (${subj.code})` : String(subj.code || '')}
                          >
                            {topLabel && (
                              <div className="text-[9px] font-medium text-white/95 leading-tight max-w-[185px] mx-auto truncate">
                                {topLabel}
                              </div>
                            )}
                            <div className="text-[11px] font-black tracking-wide leading-tight">{subj.code}</div>
                          </th>
                        );
                      })}
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15 text-center bg-emerald-700 whitespace-nowrap">
                        Overall (%)
                      </th>
                    </tr>
                    <tr>
                      {subjects.map((subj: any) =>
                        examTypes.map((ex) => (
                          <th key={`${subj.id}-${ex}`} colSpan={2} className={`py-1 px-2 border border-white/15 text-center font-black ${getExamPillBg(ex)}`}>
                            {getExamDisplayLabel(ex)}
                          </th>
                        )),
                      )}
                    </tr>
                    <tr className="bg-[#231c5c]">
                      {subjects.map((subj: any) =>
                        examTypes.map((ex) => (
                          <React.Fragment key={`${subj.id}-${ex}-hdr`}>
                            <th className="py-1 px-2 border border-white/15 text-center whitespace-nowrap text-[10px]">OBT M</th>
                            <th className="py-1 px-2 border border-white/15 text-center whitespace-nowrap text-[10px]">Total M</th>
                          </React.Fragment>
                        )),
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7EAF3] dark:divide-slate-800">
                    {paginatedStudents.map((st: any) => {
                      const pct = st.overall_pct;
                      const pctClass =
                        pct === null || pct === undefined
                          ? 'text-slate-400'
                          : pct >= 60
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                            : pct >= 40
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300';
                      return (
                        <tr
                          key={st.id}
                          onClick={() => setSelectedStudent(st)}
                          className="hover:bg-[#F6F8FC] dark:hover:bg-slate-800/60 transition cursor-pointer"
                        >
                          <td className="py-2 px-2.5 font-mono text-slate-400">{st.sl_no}</td>
                          <td className="py-2 px-2.5 font-mono font-bold text-[#5B4BFF]">{st.reg_no || st.registration_no || '-'}</td>
                          <td className="py-2 px-2.5 font-mono font-semibold text-slate-700 dark:text-slate-300">
                            {(st.university_roll_no !== undefined ? st.university_roll_no : st.roll_no) || '-'}
                          </td>
                          <td className="py-2 px-2.5 font-bold text-[#1B1E28] dark:text-white whitespace-nowrap">{st.student_name}</td>
                          <td className="py-2 px-2.5 font-semibold text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {resolveCourseDisplay(st.course_cd, st.course_name)}
                          </td>
                          <td className="py-2 px-2.5 font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {resolveBranchDisplay(st.course_cd, st.branch_cd, st.department_id, st.branch_name)}
                          </td>
                          <td className="py-2 px-2.5 font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {resolveBatchDisplay(st.course_cd, st.batch_cd, st.batch_name)}
                          </td>
                          <td className="py-2 px-2.5 font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {resolveSemesterDisplay(st.course_cd, st.branch_cd, st.sem_cd, st.sem_name)}
                          </td>
                          {subjects.map((subj: any) =>
                            examTypes.map((ex) => {
                              const rec = st.marks?.[subj.id]?.[ex];
                              return (
                                <React.Fragment key={`${st.id}-${subj.id}-${ex}`}>
                                  <td className={`py-2 px-2 text-center border-l border-[#E7EAF3] dark:border-slate-800 font-mono ${rec ? 'font-bold text-[#5B4BFF] dark:text-indigo-300' : 'text-slate-400'}`}>
                                    {rec ? rec.obt : '-'}
                                  </td>
                                  <td className={`py-2 px-2 text-center font-mono ${rec ? 'font-semibold text-slate-700 dark:text-slate-200' : 'text-slate-400'}`}>
                                    {rec ? rec.total : '-'}
                                  </td>
                                </React.Fragment>
                              );
                            }),
                          )}
                          <td className="py-2 px-2.5 text-center border-l border-[#E7EAF3] dark:border-slate-800">
                            {pct !== null && pct !== undefined ? (
                              <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-black font-mono ${pctClass}`}>
                                {pct.toFixed(1)}%
                              </span>
                            ) : (
                              <span className="text-slate-400 font-mono">-</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {totalPages > 1 && (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-2 text-xs font-bold text-slate-500">
                  <span>
                    Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, students.length)} of {students.length} students
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setPage((p) => Math.max(1, p - 1))}
                      className="px-3 py-1.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-800 border border-[#E7EAF3] dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                    >
                      Previous
                    </button>
                    <span className="font-mono">Page {safePage} / {totalPages}</span>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                      className="px-3 py-1.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-800 border border-[#E7EAF3] dark:border-slate-700 disabled:opacity-40 cursor-pointer"
                    >
                      Next
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            /* ─── SUBJECT-WISE SUMMARY ANALYTICS ─── */
            <div className="w-full overflow-x-auto rounded-2xl border border-[#E7EAF3] dark:border-slate-800">
              <table className="w-full min-w-max text-left border-collapse text-xs">
                <thead className="bg-[#2D2575] text-white">
                  <tr>
                    <th className="py-3 px-4 uppercase text-[10px] font-bold">Subject Code</th>
                    <th className="py-3 px-4 uppercase text-[10px] font-bold">Subject Name</th>
                    <th className="py-3 px-4 text-center uppercase text-[10px] font-bold">Course / Branch / Sem</th>
                    <th className="py-3 px-4 text-center uppercase text-[10px] font-bold">Students</th>
                    {examTypes.map((ex) => (
                      <th key={ex} className="py-3 px-3 text-center uppercase text-[10px] font-bold border-l border-white/15">
                        {getExamDisplayLabel(ex)} Avg
                      </th>
                    ))}
                    <th className="py-3 px-4 text-center uppercase text-[10px] font-bold border-l border-white/15">Overall Avg</th>
                    <th className="py-3 px-4 text-center uppercase text-[10px] font-bold">Highest</th>
                    <th className="py-3 px-4 text-center uppercase text-[10px] font-bold">Pass Rate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7EAF3] dark:divide-slate-800">
                  {subjectAnalytics.map((sa: any) => {
                    const formattedTitle = formatSubjectHeaderLabel(sa.subject_name, sa.sub_addinfo, sa.subject_code) || sa.subject_name;
                    return (
                      <tr key={sa.subject_id} className="hover:bg-[#F6F8FC] dark:hover:bg-slate-800/50 transition">
                        <td className="py-3 px-4 font-mono font-black text-[#5B4BFF]">{sa.subject_code}</td>
                        <td className="py-3 px-4 font-bold text-[#1B1E28] dark:text-white">{formattedTitle}</td>
                        <td className="py-3 px-4 text-center text-[11px] font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {resolveCourseDisplay(sa.course_cd, sa.course_name)} / {resolveBranchDisplay(sa.course_cd, sa.branch_cd, undefined, sa.branch_name)} / {resolveSemesterDisplay(sa.course_cd, sa.branch_cd, sa.sem_cd, sa.sem_name)}
                        </td>
                        <td className="py-3 px-4 text-center font-mono font-bold">{sa.studentsCount}</td>
                        {examTypes.map((ex) => {
                          const b = sa.examBreakdown?.[ex];
                          return (
                            <td key={ex} className="py-3 px-3 text-center border-l border-[#E7EAF3] dark:border-slate-800 font-mono text-[11px]">
                              {b ? (
                                <span>
                                  <strong>{b.avgObt}</strong>/{b.avgTotal}{' '}
                                  <span className="text-slate-400">({b.avgPct}%)</span>
                                </span>
                              ) : (
                                <span className="text-slate-400">-</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="py-3 px-4 text-center border-l border-[#E7EAF3] dark:border-slate-800 font-mono font-black text-[#5B4BFF]">
                          {sa.overallAvgPct !== null ? `${sa.overallAvgPct}%` : '-'}
                        </td>
                        <td className="py-3 px-4 text-center font-mono font-bold text-[#00C48C]">
                          {sa.highestPct !== null ? `${sa.highestPct}%` : '-'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className="px-2.5 py-1 rounded-full bg-[#00C48C]/15 text-[#00C48C] font-black text-[10px]">
                            {sa.passRate} ({sa.passCount}/{sa.studentsCount})
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Student Scorecard Detail Modal */}
      {selectedStudent && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/70 backdrop-blur-xs"
          onClick={() => setSelectedStudent(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 rounded-[24px] shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-[#2D2575] text-white flex items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-widest text-white/75">
                  Reg No: {selectedStudent.reg_no || selectedStudent.registration_no || '-'} • Roll No:{' '}
                  {(selectedStudent.university_roll_no !== undefined ? selectedStudent.university_roll_no : selectedStudent.roll_no) || '-'} •{' '}
                  {resolveCourseDisplay(selectedStudent.course_cd, selectedStudent.course_name)} •{' '}
                  {resolveBranchDisplay(selectedStudent.course_cd, selectedStudent.branch_cd, selectedStudent.department_id, selectedStudent.branch_name)} •{' '}
                  {resolveBatchDisplay(selectedStudent.course_cd, selectedStudent.batch_cd, selectedStudent.batch_name)} •{' '}
                  {resolveSemesterDisplay(selectedStudent.course_cd, selectedStudent.branch_cd, selectedStudent.sem_cd, selectedStudent.sem_name)}
                </span>
                <h3 className="text-lg font-black">{selectedStudent.student_name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStudent(null)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <div className="p-3 rounded-xl bg-[#F6F8FC] dark:bg-slate-800 text-center">
                  <span className="text-[10px] font-bold uppercase text-slate-400 block">Total Obtained</span>
                  <span className="text-base font-black text-[#1B1E28] dark:text-white">{selectedStudent.total_obt} / {selectedStudent.total_max}</span>
                </div>
                <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-center">
                  <span className="text-[10px] font-bold uppercase text-indigo-600 dark:text-indigo-400 block">Overall %</span>
                  <span className="text-base font-black text-[#5B4BFF]">{selectedStudent.overall_pct ?? 0}%</span>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-center">
                  <span className="text-[10px] font-bold uppercase text-emerald-600 dark:text-emerald-400 block">Grade / Status</span>
                  <span className="text-base font-black text-[#00C48C]">{selectedStudent.grade} ({selectedStudent.status})</span>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl border border-[#E7EAF3] dark:border-slate-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="bg-[#F6F8FC] dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="py-2.5 px-3">Subject</th>
                      {examTypes.map((ex) => (
                        <th key={ex} className="py-2.5 px-3 text-center">{getExamDisplayLabel(ex)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E7EAF3] dark:divide-slate-800">
                    {subjects.map((subj: any) => {
                      const subjMarks = selectedStudent.marks?.[subj.id];
                      if (!subjMarks || Object.keys(subjMarks).length === 0) return null;
                      const formattedTitle = formatSubjectHeaderLabel(subj.name, subj.sub_addinfo, subj.code) || subj.name;
                      return (
                        <tr key={subj.id}>
                          <td className="py-2.5 px-3">
                            <span className="font-mono font-bold text-[#5B4BFF] mr-1.5">{subj.code}</span>
                            <span className="font-bold text-[#1B1E28] dark:text-white">{formattedTitle}</span>
                          </td>
                          {examTypes.map((ex) => {
                            const rec = subjMarks[ex];
                            return (
                              <td key={ex} className="py-2.5 px-3 text-center font-mono">
                                {rec ? `${rec.obt} / ${rec.total}` : '-'}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const splitExamCols = examTypes.length <= 4;
  const formatPrintNum = (v: number) => String(Math.round(v * 100) / 100);

  const printSheet = (
    <div className="marks-print-only hidden print:block w-full bg-white text-black font-sans text-[10px] leading-tight">
      {/* Compact Institutional Print Banner (only table report header, no dashboard chrome) */}
      <div className="border-b-2 border-slate-800 pb-2 mb-2.5 flex items-start justify-between gap-4">
        <div className="space-y-0.5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-slate-600">{collegeLabel}</div>
          <h2 className="text-[15px] font-black tracking-tight text-slate-950 uppercase">
            {isStudentView
              ? 'Official Student Examination Marks Statement'
              : activeTab === 'subjects'
                ? 'Subject-Wise Examination Analytics Ledger'
                : 'Examination Marks Evaluation Ledger'}
          </h2>
          {isStudentView && report?.studentInfo ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 text-[10px] text-slate-800 pt-0.5">
              <span>
                <strong>Student:</strong> {report.studentInfo.name}
              </span>
              <span>
                <strong>Reg No:</strong> {report.studentInfo.reg_no || report.studentInfo.registration_no || '-'}
              </span>
              <span>
                <strong>Roll No:</strong>{' '}
                {(report.studentInfo.university_roll_no !== undefined
                  ? report.studentInfo.university_roll_no
                  : report.studentInfo.roll_no) || '-'}
              </span>
              <span>
                <strong>Course / Branch:</strong> {report.studentInfo.course_name || '-'}
                {report.studentInfo.branch_name ? ` (${report.studentInfo.branch_name})` : ''}
              </span>
              <span>
                <strong>Batch:</strong> {report.studentInfo.batch_name || '-'}
              </span>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[9.5px] text-slate-700 pt-0.5">
              {printableFilterSummary.map((item) => (
                <span key={item.label}>
                  <strong className="text-slate-900">{item.label}:</strong> {item.value}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="text-right shrink-0 space-y-0.5 text-[9.5px] text-slate-700">
          {printedAt && (
            <div>
              <strong className="text-slate-900">Printed:</strong> {printedAt}
            </div>
          )}
          <div>
            <strong className="text-slate-900">Scope:</strong> {report?.scope?.label || role.toUpperCase()}
          </div>
          {!isStudentView && activeTab === 'matrix' && (
            <div className="font-semibold text-slate-900">
              Students: {printableGrandSummary.totalStudentsPrinted} | Subjects: {kpis.subjectsEvaluated ?? subjects.length} | Avg:{' '}
              {printableGrandSummary.overallPct !== null ? `${printableGrandSummary.overallPct}%` : '-'} | Pass:{' '}
              {printableGrandSummary.passRatePct}%
            </div>
          )}
          {isStudentView && kpis.totalMax > 0 && (
            <div className="font-semibold text-slate-900">
              Total: {kpis.totalObt} / {kpis.totalMax} ({kpis.avgPct}%)
            </div>
          )}
        </div>
      </div>

      {/* PRINTABLE TABLE BODY BY ACTIVE MODE */}
      {isStudentView ? (
        studentSubjects.length === 0 ? (
          <div className="py-8 text-center border border-slate-300 text-slate-600 font-semibold">
            No examination marks recorded under your enrollment.
          </div>
        ) : (
          <table className="marks-print-table w-full border-collapse border border-slate-500 text-[9.5px]">
            <thead>
              <tr className="bg-slate-100 text-slate-950 font-extrabold uppercase">
                <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-center w-8">
                  Sl
                </th>
                <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-2 py-1.5 text-left">
                  Subject Code
                </th>
                <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-2 py-1.5 text-left">
                  Subject Name
                </th>
                <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-center">
                  Semester
                </th>
                {examTypes.map((ex) => (
                  <th
                    key={`stu-hdr-${ex}`}
                    colSpan={splitExamCols ? 2 : 1}
                    className="border border-slate-400 px-1.5 py-1 text-center font-black"
                  >
                    {getExamDisplayLabel(ex)}
                    {!splitExamCols ? ' (OBT / Max)' : ''}
                  </th>
                ))}
                <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-2 py-1.5 text-center">
                  Total (OBT / Max)
                </th>
                <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-center">
                  Total %
                </th>
                <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-center">
                  Grade / Status
                </th>
              </tr>
              {splitExamCols && (
                <tr className="bg-slate-50 text-slate-800 text-[8.5px] font-bold uppercase">
                  {examTypes.map((ex) => (
                    <React.Fragment key={`stu-sub-${ex}`}>
                      <th className="border border-slate-400 px-1 py-1 text-center">OBT M</th>
                      <th className="border border-slate-400 px-1 py-1 text-center">Total M</th>
                    </React.Fragment>
                  ))}
                </tr>
              )}
            </thead>
            <tbody>
              {studentSubjects.map((subj: any, idx: number) => {
                const formattedTitle =
                  formatSubjectHeaderLabel(subj.subject_name, subj.sub_addinfo, subj.subject_code) || subj.subject_name;
                return (
                  <tr key={`print-stu-${subj.subject_id}-${subj.sem_cd}`} className={idx % 2 === 1 ? 'bg-slate-50/60' : ''}>
                    <td className="border border-slate-300 px-1.5 py-1 text-center font-mono">{idx + 1}</td>
                    <td className="border border-slate-300 px-2 py-1 font-mono font-bold">{subj.subject_code}</td>
                    <td className="border border-slate-300 px-2 py-1 font-semibold">{formattedTitle}</td>
                    <td className="border border-slate-300 px-1.5 py-1 text-center whitespace-nowrap">
                      {formatSemesterOnly(String(subj.sem_cd || '')) || `Sem ${subj.sem_cd}`}
                    </td>
                    {examTypes.map((ex) => {
                      const rec = subj.exams?.[ex];
                      if (splitExamCols) {
                        return (
                          <React.Fragment key={`stu-cell-${subj.subject_id}-${ex}`}>
                            <td className="border border-slate-300 px-1.5 py-1 text-center font-mono font-bold">
                              {rec ? formatPrintNum(Number(rec.obt)) : '-'}
                            </td>
                            <td className="border border-slate-300 px-1.5 py-1 text-center font-mono text-slate-600">
                              {rec ? formatPrintNum(Number(rec.total)) : '-'}
                            </td>
                          </React.Fragment>
                        );
                      }
                      return (
                        <td key={`stu-cell-${subj.subject_id}-${ex}`} className="border border-slate-300 px-1.5 py-1 text-center font-mono">
                          {rec ? (
                            <>
                              <strong>{formatPrintNum(Number(rec.obt))}</strong> / {formatPrintNum(Number(rec.total))}
                            </>
                          ) : (
                            '-'
                          )}
                        </td>
                      );
                    })}
                    <td className="border border-slate-300 px-2 py-1 text-center font-mono font-bold whitespace-nowrap">
                      {subj.total_obt} / {subj.total_max}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 text-center font-mono font-black">
                      {subj.percentage !== null && subj.percentage !== undefined ? `${subj.percentage}%` : '-'}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 text-center font-bold whitespace-nowrap">
                      {subj.grade} ({subj.status === 'PASS' ? 'PASS' : 'LOW'})
                    </td>
                  </tr>
                );
              })}
              {kpis.totalMax > 0 && (
                <tr className="bg-slate-100 font-black">
                  <td colSpan={4 + examTypes.length * (splitExamCols ? 2 : 1)} className="border border-slate-500 px-2 py-1.5 text-right uppercase">
                    Overall Aggregate Total
                  </td>
                  <td className="border border-slate-500 px-2 py-1.5 text-center font-mono whitespace-nowrap">
                    {kpis.totalObt} / {kpis.totalMax}
                  </td>
                  <td className="border border-slate-500 px-1.5 py-1.5 text-center font-mono">{kpis.avgPct}%</td>
                  <td className="border border-slate-500 px-1.5 py-1.5 text-center">
                    {computeClientGradeAndStatus(kpis.avgPct ?? null).grade}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )
      ) : activeTab === 'subjects' ? (
        subjectAnalytics.length === 0 ? (
          <div className="py-8 text-center border border-slate-300 text-slate-600 font-semibold">
            No subject analytics match the selected filters.
          </div>
        ) : (
          <table className="marks-print-table w-full border-collapse border border-slate-500 text-[9.5px]">
            <thead>
              <tr className="bg-slate-100 text-slate-950 font-extrabold uppercase">
                <th className="border border-slate-400 px-1.5 py-1.5 text-center w-8">Sl</th>
                <th className="border border-slate-400 px-2 py-1.5 text-left">Subject Code</th>
                <th className="border border-slate-400 px-2 py-1.5 text-left">Subject Name</th>
                <th className="border border-slate-400 px-2 py-1.5 text-left">Course / Branch / Sem</th>
                <th className="border border-slate-400 px-1.5 py-1.5 text-center">Students</th>
                {examTypes.map((ex) => (
                  <th key={`sa-hdr-${ex}`} className="border border-slate-400 px-1.5 py-1.5 text-center">
                    {getExamDisplayLabel(ex)} Avg
                  </th>
                ))}
                <th className="border border-slate-400 px-1.5 py-1.5 text-center">Total Avg %</th>
                <th className="border border-slate-400 px-1.5 py-1.5 text-center">Highest %</th>
                <th className="border border-slate-400 px-1.5 py-1.5 text-center">Pass Rate</th>
              </tr>
            </thead>
            <tbody>
              {subjectAnalytics.map((sa: any, idx: number) => {
                const formattedTitle =
                  formatSubjectHeaderLabel(sa.subject_name, sa.sub_addinfo, sa.subject_code) || sa.subject_name;
                return (
                  <tr key={`print-sa-${sa.subject_id}`} className={idx % 2 === 1 ? 'bg-slate-50/60' : ''}>
                    <td className="border border-slate-300 px-1.5 py-1 text-center font-mono">{idx + 1}</td>
                    <td className="border border-slate-300 px-2 py-1 font-mono font-bold">{sa.subject_code}</td>
                    <td className="border border-slate-300 px-2 py-1 font-semibold">{formattedTitle}</td>
                    <td className="border border-slate-300 px-2 py-1">
                      {resolveCourseDisplay(sa.course_cd, sa.course_name)} /{' '}
                      {resolveBranchDisplay(sa.course_cd, sa.branch_cd, undefined, sa.branch_name)} /{' '}
                      {resolveSemesterDisplay(sa.course_cd, sa.branch_cd, sa.sem_cd, sa.sem_name)}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 text-center font-mono font-bold">{sa.studentsCount}</td>
                    {examTypes.map((ex) => {
                      const b = sa.examBreakdown?.[ex];
                      return (
                        <td key={`sa-cell-${sa.subject_id}-${ex}`} className="border border-slate-300 px-1.5 py-1 text-center font-mono">
                          {b ? `${b.avgObt}/${b.avgTotal} (${b.avgPct}%)` : '-'}
                        </td>
                      );
                    })}
                    <td className="border border-slate-300 px-1.5 py-1 text-center font-mono font-black">
                      {sa.overallAvgPct !== null ? `${sa.overallAvgPct}%` : '-'}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 text-center font-mono font-bold">
                      {sa.highestPct !== null ? `${sa.highestPct}%` : '-'}
                    </td>
                    <td className="border border-slate-300 px-1.5 py-1 text-center font-semibold">
                      {sa.passRate} ({sa.passCount}/{sa.studentsCount})
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )
      ) : printableStudentGroups.length === 0 ? (
        <div className="py-8 text-center border border-slate-300 text-slate-600 font-semibold">
          No assessment marks match the selected filters.
        </div>
      ) : (
        <table className="marks-print-table w-full border-collapse border border-slate-500 text-[9px]">
          <thead>
            <tr className="bg-slate-100 text-slate-950 font-extrabold uppercase">
              <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1 py-1.5 text-center w-7">
                Sl
              </th>
              <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-left whitespace-nowrap">
                Reg No
              </th>
              <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-left whitespace-nowrap">
                Roll No
              </th>
              <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-left">
                Student Name
              </th>
              <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-left">
                Course / Branch / Batch / Sem
              </th>
              <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-left">
                Subject
              </th>
              {examTypes.map((ex) => (
                <th
                  key={`pr-hdr-${ex}`}
                  colSpan={splitExamCols ? 2 : 1}
                  className="border border-slate-400 px-1 py-1 text-center font-black whitespace-nowrap"
                >
                  {getExamDisplayLabel(ex)}
                  {!splitExamCols ? ' (OBT/Max)' : ''}
                </th>
              ))}
              {hasMultiSubjectStudents && (
                <>
                  <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-center whitespace-nowrap">
                    Subj Total
                  </th>
                  <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-center whitespace-nowrap">
                    Subj %
                  </th>
                </>
              )}
              <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-center whitespace-nowrap">
                {hasMultiSubjectStudents ? 'Grand Total' : 'Total (OBT/Max)'}
              </th>
              <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-center whitespace-nowrap">
                Total %
              </th>
              <th rowSpan={splitExamCols ? 2 : 1} className="border border-slate-400 px-1.5 py-1.5 text-center whitespace-nowrap">
                Grade
              </th>
            </tr>
            {splitExamCols && (
              <tr className="bg-slate-50 text-slate-800 text-[8px] font-bold uppercase">
                {examTypes.map((ex) => (
                  <React.Fragment key={`pr-subhdr-${ex}`}>
                    <th className="border border-slate-400 px-1 py-0.5 text-center whitespace-nowrap">OBT M</th>
                    <th className="border border-slate-400 px-1 py-0.5 text-center whitespace-nowrap">Total M</th>
                  </React.Fragment>
                ))}
              </tr>
            )}
          </thead>
          {printableStudentGroups.map((group, gIdx) => {
            const st = group.student;
            const span = group.rows.length;
            const stripeCls = gIdx % 2 === 1 ? 'bg-slate-50/70' : 'bg-white';
            const courseName = resolveCourseDisplay(st.course_cd, st.course_name);
            const branchName = resolveBranchDisplay(st.course_cd, st.branch_cd, st.department_id, st.branch_name);
            const batchName = resolveBatchDisplay(st.course_cd, st.batch_cd, st.batch_name);
            const semName = resolveSemesterDisplay(st.course_cd, st.branch_cd, st.sem_cd, st.sem_name);
            const rollDisplay = (st.university_roll_no !== undefined ? st.university_roll_no : st.roll_no) || '-';

            return (
              <tbody key={`print-grp-${st.id}`} className="marks-student-group">
                {group.rows.map((row, rIdx) => {
                  const isFirst = rIdx === 0;
                  const rowBorderTop = isFirst && gIdx > 0 ? 'border-t border-t-slate-500' : '';
                  return (
                    <tr key={row.key} className={`${stripeCls} ${rowBorderTop}`}>
                      {isFirst && (
                        <>
                          <td rowSpan={span} className="border border-slate-300 px-1 py-1 text-center font-mono align-top">
                            {gIdx + 1}
                          </td>
                          <td rowSpan={span} className="border border-slate-300 px-1.5 py-1 font-mono font-bold align-top whitespace-nowrap">
                            {st.reg_no || st.registration_no || '-'}
                          </td>
                          <td rowSpan={span} className="border border-slate-300 px-1.5 py-1 font-mono align-top whitespace-nowrap">
                            {rollDisplay}
                          </td>
                          <td rowSpan={span} className="border border-slate-300 px-1.5 py-1 font-bold text-slate-950 align-top">
                            {st.student_name}
                          </td>
                          <td rowSpan={span} className="border border-slate-300 px-1.5 py-1 align-top text-[8.5px]">
                            <div className="font-semibold text-slate-900">
                              {courseName} • {branchName}
                            </div>
                            <div className="text-slate-600">
                              {batchName} • {semName}
                              {st.sec_cd && st.sec_cd !== 'ALL' ? ` • Sec ${st.sec_cd}` : ''}
                            </div>
                          </td>
                        </>
                      )}

                      <td className="border border-slate-300 px-1.5 py-1">
                        {row.subjectCode && <span className="font-mono font-bold mr-1">[{row.subjectCode}]</span>}
                        <span className="font-semibold text-slate-900">{row.subjectTitle}</span>
                      </td>

                      {examTypes.map((ex) => {
                        const rec = row.modes[ex];
                        if (splitExamCols) {
                          return (
                            <React.Fragment key={`${row.key}-${ex}`}>
                              <td className="border border-slate-300 px-1 py-1 text-center font-mono font-bold">
                                {rec ? formatPrintNum(rec.obt) : '-'}
                              </td>
                              <td className="border border-slate-300 px-1 py-1 text-center font-mono text-slate-600">
                                {rec ? formatPrintNum(rec.total) : '-'}
                              </td>
                            </React.Fragment>
                          );
                        }
                        return (
                          <td key={`${row.key}-${ex}`} className="border border-slate-300 px-1 py-1 text-center font-mono whitespace-nowrap">
                            {rec ? (
                              <>
                                <strong>{formatPrintNum(rec.obt)}</strong>/{formatPrintNum(rec.total)}
                              </>
                            ) : (
                              '-'
                            )}
                          </td>
                        );
                      })}

                      {hasMultiSubjectStudents && (
                        <>
                          <td className="border border-slate-300 px-1.5 py-1 text-center font-mono font-semibold whitespace-nowrap">
                            {row.rowMax > 0 ? `${formatPrintNum(row.rowObt)} / ${formatPrintNum(row.rowMax)}` : '-'}
                          </td>
                          <td className="border border-slate-300 px-1.5 py-1 text-center font-mono font-bold whitespace-nowrap">
                            {row.rowPct !== null ? `${row.rowPct}%` : '-'}
                          </td>
                        </>
                      )}

                      {isFirst && (
                        <>
                          <td rowSpan={span} className="border border-slate-300 px-1.5 py-1 text-center font-mono font-bold align-middle whitespace-nowrap">
                            {group.totalMax > 0 ? `${formatPrintNum(group.totalObt)} / ${formatPrintNum(group.totalMax)}` : '-'}
                          </td>
                          <td rowSpan={span} className="border border-slate-300 px-1.5 py-1 text-center font-mono font-black align-middle whitespace-nowrap">
                            {group.overallPct !== null ? `${group.overallPct}%` : '-'}
                          </td>
                          <td rowSpan={span} className="border border-slate-300 px-1.5 py-1 text-center font-bold align-middle whitespace-nowrap">
                            {group.grade}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            );
          })}
          <tbody>
            {/* Closing Summary Aggregate Row */}
            <tr className="bg-slate-100 font-black text-slate-950">
              <td colSpan={6} className="border border-slate-500 px-2 py-1.5 text-right uppercase">
                Aggregate Summary ({printableGrandSummary.totalStudentsPrinted} Students)
              </td>
              {examTypes.map((ex) => {
                const mt = printableGrandSummary.modeTotals[ex];
                if (splitExamCols) {
                  return (
                    <React.Fragment key={`sum-${ex}`}>
                      <td className="border border-slate-500 px-1 py-1.5 text-center font-mono">
                        {mt && mt.count > 0 ? formatPrintNum(mt.obt) : '-'}
                      </td>
                      <td className="border border-slate-500 px-1 py-1.5 text-center font-mono">
                        {mt && mt.count > 0 ? formatPrintNum(mt.total) : '-'}
                      </td>
                    </React.Fragment>
                  );
                }
                return (
                  <td key={`sum-${ex}`} className="border border-slate-500 px-1 py-1.5 text-center font-mono whitespace-nowrap">
                    {mt && mt.count > 0 ? `${formatPrintNum(mt.obt)}/${formatPrintNum(mt.total)}` : '-'}
                  </td>
                );
              })}
              {hasMultiSubjectStudents && (
                <>
                  <td className="border border-slate-500 px-1.5 py-1.5 text-center font-mono">-</td>
                  <td className="border border-slate-500 px-1.5 py-1.5 text-center font-mono">-</td>
                </>
              )}
              <td className="border border-slate-500 px-1.5 py-1.5 text-center font-mono whitespace-nowrap">
                {printableGrandSummary.grandMax > 0
                  ? `${formatPrintNum(printableGrandSummary.grandObt)} / ${formatPrintNum(printableGrandSummary.grandMax)}`
                  : '-'}
              </td>
              <td className="border border-slate-500 px-1.5 py-1.5 text-center font-mono whitespace-nowrap">
                {printableGrandSummary.overallPct !== null ? `${printableGrandSummary.overallPct}%` : '-'}
              </td>
              <td className="border border-slate-500 px-1.5 py-1.5 text-center whitespace-nowrap">
                {printableGrandSummary.passRatePct}% Pass
              </td>
            </tr>
          </tbody>
        </table>
      )}

      {/* Official Examination Cell Signature Footer */}
      <div className="mt-6 pt-3 flex items-end justify-between text-[9px] text-slate-700 break-inside-avoid">
        <div className="text-center w-44">
          <div className="border-t border-slate-500 pt-1 font-bold uppercase">Prepared By / Exam Cell</div>
        </div>
        <div className="text-center w-44">
          <div className="border-t border-slate-500 pt-1 font-bold uppercase">HOD / Head of Department</div>
        </div>
        <div className="text-center w-44">
          <div className="border-t border-slate-500 pt-1 font-bold uppercase">Controller of Examinations / Principal</div>
        </div>
      </div>
    </div>
  );

  const printStyles = (
    <style jsx global>{`
      @media print {
        @page {
          size: landscape;
          margin: 8mm;
        }
        html,
        body {
          background: #ffffff !important;
          color: #000000 !important;
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
        }
        .marks-no-print {
          display: none !important;
        }
        .marks-print-only {
          display: block !important;
        }
        .marks-print-table thead {
          display: table-header-group;
        }
        .marks-print-table tfoot {
          display: table-row-group;
        }
        .marks-print-table tbody.marks-student-group {
          break-inside: avoid;
          page-break-inside: avoid;
        }
        .marks-print-table tr {
          break-inside: avoid;
          page-break-inside: avoid;
        }
      }
    `}</style>
  );

  if (embedded) {
    return (
      <>
        <div className="marks-no-print print:hidden">{content}</div>
        {printSheet}
        {printStyles}
      </>
    );
  }

  const sidebarRole = role as 'admin' | 'clerk' | 'hod' | 'faculty' | 'student';
  return (
    <>
      <div className="marks-no-print print:hidden flex min-h-screen w-full bg-[#F6F8FC] dark:bg-slate-950 text-[#1B1E28] dark:text-slate-100 font-sans overflow-x-clip">
        <Sidebar role={sidebarRole} />
        <div className="flex-1 flex flex-col min-w-0 w-full">
          <Header title="Exam Marks Evaluation Report" />
          <main className="p-3 sm:p-4 lg:p-6 flex-1 w-full max-w-none overflow-x-clip">
            {content}
          </main>
        </div>
      </div>
      {printSheet}
      {printStyles}
    </>
  );
}
