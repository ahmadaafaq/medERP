'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { formatSubjectHeaderLabel } from '@/lib/subject-label';

type SubjectShortTag = 'TH' | 'PRAC' | 'VAL' | 'TUT';

interface MasterOption {
  id: string;
  code: string;
  name: string;
  raw?: any;
}

interface SubjectItem {
  id: string;
  code: string;
  sub_addinfo?: string;
  name: string;
  type?: string;
  batch_cd?: string;
  subCategory?: SubjectShortTag;
}

interface ExcelPreviewData {
  codes: {
    colg_cd: string;
    course_cd: string;
    branch_cd: string;
    batch_cd: string;
    sem_cd: string;
    sec_cd: string;
  };
  subjectTypeCounts?: {
    ALL: number;
    TH: number;
    PRAC: number;
    VAL: number;
    TUT: number;
  };
  availableSubjects?: SubjectItem[];
  subjects: SubjectItem[];
  students: Array<{
    sl_no: number;
    id: string;
    reg_no?: string;
    roll_no: string;
    registration_no: string;
    university_roll_no?: string;
    student_name: string;
    colg_cd: string;
    course_cd: string;
    branch_cd: string;
    batch_cd: string;
    sem_cd: string;
    sec_cd: string;
    attendance?: Record<string, { lh: number; la: number }>;
    total_lh?: number;
    total_la?: number;
    total_att?: number | null;
  }>;
}

interface AttendanceExcelInitialFilters {
  collegeSlug?: string;
  courseCd?: string;
  branchCd?: string;
  batchCd?: string;
  semester?: string;
  section?: string;
}

interface AttendanceExcelModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploadSuccess?: (summary: any) => void;
  initialFilters?: AttendanceExcelInitialFilters;
}

const SUBJECT_TAG_META: Record<
  SubjectShortTag,
  { label: string; short: SubjectShortTag; pillCls: string; chipCls: string; activeTabCls: string }
> = {
  TH: {
    label: 'Theory',
    short: 'TH',
    pillCls: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/60 dark:text-indigo-200 border-indigo-200 dark:border-indigo-700',
    chipCls: 'bg-indigo-50 text-[#2D2575] dark:bg-indigo-950/60 dark:text-indigo-200 border-indigo-200 dark:border-indigo-800',
    activeTabCls: 'bg-[#5B4BFF] text-white border-transparent shadow-xs',
  },
  PRAC: {
    label: 'Practical',
    short: 'PRAC',
    pillCls: 'bg-teal-100 text-teal-800 dark:bg-teal-900/60 dark:text-teal-200 border-teal-200 dark:border-teal-700',
    chipCls: 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-200 border-teal-200 dark:border-teal-800',
    activeTabCls: 'bg-teal-600 text-white border-transparent shadow-xs',
  },
  VAL: {
    label: 'Value Addition',
    short: 'VAL',
    pillCls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200 border-amber-200 dark:border-amber-700',
    chipCls: 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-200 border-amber-200 dark:border-amber-800',
    activeTabCls: 'bg-[#F36C21] text-white border-transparent shadow-xs',
  },
  TUT: {
    label: 'Tutorial',
    short: 'TUT',
    pillCls: 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200 border-sky-200 dark:border-sky-700',
    chipCls: 'bg-sky-50 text-sky-800 dark:bg-sky-950/60 dark:text-sky-200 border-sky-200 dark:border-sky-800',
    activeTabCls: 'bg-sky-600 text-white border-transparent shadow-xs',
  },
};

const extractArr = (json: any): any[] => {
  if (Array.isArray(json)) return json;
  if (Array.isArray(json?.data)) return json.data;
  if (Array.isArray(json?.data?.data)) return json.data.data;
  return [];
};

export default function AttendanceExcelModal({
  isOpen,
  onClose,
  onUploadSuccess,
  initialFilters,
}: AttendanceExcelModalProps) {
  const [collegesList, setCollegesList] = useState<MasterOption[]>([]);
  const [coursesList, setCoursesList] = useState<MasterOption[]>([]);
  const [branchesList, setBranchesList] = useState<MasterOption[]>([]);
  const [batchesList, setBatchesList] = useState<MasterOption[]>([]);
  const [semestersList, setSemestersList] = useState<MasterOption[]>([]);
  const [sectionsList, setSectionsList] = useState<MasterOption[]>([]);

  const [selectedCollege, setSelectedCollege] = useState('');
  const [selectedCourse, setSelectedCourse] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('');
  const [selectedBatch, setSelectedBatch] = useState('');
  const [selectedSemester, setSelectedSemester] = useState('1');
  const [selectedSection, setSelectedSection] = useState('ALL');
  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [toDate, setToDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

  // Subject Master picker & filter state (TH, PRAC, VAL, TUT)
  const [activeTypeFilter, setActiveTypeFilter] = useState<'ALL' | SubjectShortTag>('ALL');
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [selectionModified, setSelectionModified] = useState(false);
  const [subjectSearch, setSubjectSearch] = useState('');
  const [subjectDropdownOpen, setSubjectDropdownOpen] = useState(false);
  const subjectDropdownRef = useRef<HTMLDivElement | null>(null);

  const [coursesReadyFor, setCoursesReadyFor] = useState('');
  const appliedInitialRef = useRef({
    college: false,
    course: false,
    branch: false,
    batch: false,
    semester: false,
    section: false,
  });
  const previewAbortRef = useRef<AbortController | null>(null);
  const previewReqIdRef = useRef(0);
  const cohortKey = `${selectedCollege}|${selectedCourse}|${selectedBranch}|${selectedBatch}|${selectedSemester}`;
  const lastCohortInitRef = useRef('');

  const [preview, setPreview] = useState<ExcelPreviewData | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (subjectDropdownRef.current && !subjectDropdownRef.current.contains(e.target as Node)) {
        setSubjectDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  useEffect(() => {
    if (!isOpen) {
      setCoursesReadyFor('');
      appliedInitialRef.current = {
        college: false,
        course: false,
        branch: false,
        batch: false,
        semester: false,
        section: false,
      };
      lastCohortInitRef.current = '';
    }
  }, [isOpen]);

  // Reset subject selection cleanly whenever academic hierarchy changes
  useEffect(() => {
    setSelectedSubjectIds([]);
    setSelectionModified(false);
    setActiveTypeFilter('ALL');
    setSubjectSearch('');
    lastCohortInitRef.current = '';
  }, [selectedCollege, selectedCourse, selectedBranch, selectedBatch, selectedSemester]);

  const getAuth = useCallback((overrideSlug?: string) => {
    const defSlug = (
      (typeof window !== 'undefined'
        ? localStorage.getItem('tenantSlug') || localStorage.getItem('selectedTenant') || ''
        : '') || 'mdis'
    ).replace(/^tenant_/, '').replace(/^tenant-/, '');
    const slug = (overrideSlug || selectedCollege || defSlug).replace(/^tenant_/, '').replace(/^tenant-/, '');
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
    const headers: Record<string, string> = {
      'x-tenant-slug': slug,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
    return { slug, headers };
  }, [selectedCollege]);

  // 1. Load Colleges on open
  useEffect(() => {
    if (!isOpen) return;
    const init = async () => {
      const targetCollege = String(initialFilters?.collegeSlug || '').trim().toLowerCase();
      const { slug, headers } = getAuth(targetCollege || undefined);
      try {
        const res = await fetch(`/api/v1/college-master/colleges?tenant=${encodeURIComponent(slug)}`, { headers, cache: 'no-store' }).catch(() => null);
        if (res && res.ok) {
          const rows = extractArr(await res.json());
          if (rows.length > 0) {
            const mapped: MasterOption[] = rows.map((c: any) => ({
              id: String(c.slug || c.code || c.id),
              code: String(c.code || c.slug || c.id),
              name: String(c.name || c.college_name || c.slug),
              raw: c,
            }));
            setCollegesList(mapped);
            const preferKey = !appliedInitialRef.current.college && targetCollege ? targetCollege : slug.toLowerCase();
            appliedInitialRef.current.college = true;
            const match = mapped.find(c => c.id.toLowerCase() === preferKey || c.code.toLowerCase() === preferKey) || mapped[0];
            setSelectedCollege(match.id);
            return;
          }
        }
      } catch {}
      appliedInitialRef.current.college = true;
      setCollegesList([{ id: slug, code: slug, name: slug.toUpperCase() }]);
      setSelectedCollege(slug);
    };
    init();
  }, [isOpen]);

  // 2. Load Courses
  useEffect(() => {
    if (!isOpen || !selectedCollege) return;
    setCoursesReadyFor('');
    let cancelled = false;
    const load = async () => {
      const { slug, headers } = getAuth(selectedCollege);
      let rows: any[] = [];
      const res = await fetch(`/api/v1/college-master/courses?tenant=${encodeURIComponent(slug)}`, { headers, cache: 'no-store' }).catch(() => null);
      if (res && res.ok) rows = extractArr(await res.json());
      if (rows.length === 0 && slug.toLowerCase().includes('srms')) {
        const sRes = await fetch(`/api/srms/courses?tenant=${encodeURIComponent(slug)}`, { headers, cache: 'no-store' }).catch(() => null);
        if (sRes && sRes.ok) rows = extractArr(await sRes.json());
      }
      if (cancelled) return;
      const mapped = rows.map((c: any) => ({
        id: String(c.course_cd || c.code || c.id),
        code: String(c.course_cd || c.code || c.id),
        name: String(c.name || c.course_name || c.code),
        raw: c,
      }));
      setCoursesList(mapped);
      const initCourse = !appliedInitialRef.current.course ? String(initialFilters?.courseCd || '').trim().toLowerCase() : '';
      appliedInitialRef.current.course = true;
      const initMatch = initCourse
        ? mapped.find(m => m.code.toLowerCase() === initCourse || m.id.toLowerCase() === initCourse)
        : undefined;
      if (initMatch) {
        setSelectedCourse(initMatch.code);
      } else if (mapped.length > 0 && !mapped.some(m => m.code === selectedCourse)) {
        setSelectedCourse(mapped[0].code);
      } else if (mapped.length === 0) {
        setSelectedCourse('');
      }
      setCoursesReadyFor(selectedCollege);
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [isOpen, selectedCollege]);

  // 3. Load Branches
  useEffect(() => {
    if (!isOpen || !selectedCollege || coursesReadyFor !== selectedCollege) return;
    const load = async () => {
      const { slug, headers } = getAuth(selectedCollege);
      let rawRows: any[] = [];
      const qp = new URLSearchParams({ tenant: slug });
      if (selectedCourse) qp.set('course_cd', selectedCourse);
      const res = await fetch(`/api/v1/college-master/branches?${qp.toString()}`, { headers, cache: 'no-store' }).catch(() => null);
      if (res && res.ok) rawRows = extractArr(await res.json());

      if (rawRows.length === 0) {
        const resAll = await fetch(`/api/v1/college-master/branches?tenant=${encodeURIComponent(slug)}`, { headers, cache: 'no-store' }).catch(() => null);
        if (resAll && resAll.ok) rawRows = extractArr(await resAll.json());
      }
      if (rawRows.length === 0) {
        const resDept = await fetch(`/api/v1/admin-master/departments?tenant=${encodeURIComponent(slug)}`, { headers, cache: 'no-store' }).catch(() => null);
        if (resDept && resDept.ok) rawRows = extractArr(await resDept.json());
      }

      const target = (selectedCourse || '').toLowerCase();
      const byCourse = target
        ? rawRows.filter((b: any) => String(b.course_cd || b.course_code || '').toLowerCase() === target)
        : [];
      const rows = byCourse.length > 0 ? byCourse : rawRows;

      const mapped = rows.map((b: any) => ({
        id: String(b.id || b.branch_cd || b.code),
        code: String(b.branch_cd || b.code || b.id),
        name: String(b.name || b.department_name || b.branch_name || b.code),
        raw: b,
      }));
      setBranchesList(mapped);
      const initBranch = !appliedInitialRef.current.branch ? String(initialFilters?.branchCd || '').trim().toLowerCase() : '';
      appliedInitialRef.current.branch = true;
      const normName = (v: string) => v.trim().replace(/^\((.+)\)$/, '$1').toLowerCase();
      const initMatch = initBranch
        ? mapped.find(
            m =>
              m.id.toLowerCase() === initBranch ||
              m.code.toLowerCase() === initBranch ||
              normName(m.name) === normName(initBranch),
          )
        : undefined;
      if (initMatch) {
        setSelectedBranch(initMatch.id);
      } else if (mapped.length > 0) {
        if (!mapped.some(m => m.id === selectedBranch)) setSelectedBranch(mapped[0].id);
      } else {
        setSelectedBranch('');
      }
    };
    load();
  }, [isOpen, selectedCollege, selectedCourse, coursesReadyFor]);

  // 4. Load Batches (College -> Course -> Batches)
  useEffect(() => {
    if (!isOpen || !selectedCollege || !selectedCourse || coursesReadyFor !== selectedCollege) return;
    const load = async () => {
      const { slug, headers } = getAuth(selectedCollege);
      let rows: any[] = [];

      // First try course-scoped batches
      const qpCourse = new URLSearchParams({ tenant: slug, course_cd: selectedCourse });
      const resCourse = await fetch(`/api/v1/college-master/batches?${qpCourse.toString()}`, { headers, cache: 'no-store' }).catch(() => null);
      if (resCourse && resCourse.ok) {
        rows = extractArr(await resCourse.json());
      }

      // Fallback to all tenant batches if course-scoped returned empty
      if (rows.length === 0) {
        const qpAll = new URLSearchParams({ tenant: slug });
        const resAll = await fetch(`/api/v1/college-master/batches?${qpAll.toString()}`, { headers, cache: 'no-store' }).catch(() => null);
        if (resAll && resAll.ok) {
          rows = extractArr(await resAll.json());
        }
      }

      const seen = new Set<string>();
      const mapped: MasterOption[] = [];
      for (const b of rows) {
        const code = String(b.batch_cd || b.code || b.year || b.id);
        if (!seen.has(code)) {
          seen.add(code);
          const yrLabel = b.name || (b.year ? `Batch ${b.year}` : `Batch ${code}`);
          mapped.push({
            id: String(b.id || code),
            code,
            name: yrLabel.includes(`(${code})`) ? yrLabel : `${yrLabel} (${code})`,
            raw: b,
          });
        }
      }
      setBatchesList(mapped);
      const initBatch = !appliedInitialRef.current.batch ? String(initialFilters?.batchCd || '').trim().toLowerCase() : '';
      appliedInitialRef.current.batch = true;
      const initMatch = initBatch
        ? mapped.find(m => m.code.toLowerCase() === initBatch || m.id.toLowerCase() === initBatch)
        : undefined;
      if (initMatch) {
        setSelectedBatch(initMatch.code);
      } else if (mapped.length > 0) {
        if (!mapped.some(m => m.code === selectedBatch)) {
          setSelectedBatch(mapped[0].code);
        }
      } else {
        setSelectedBatch('ALL');
      }
    };
    load();
  }, [isOpen, selectedCollege, selectedCourse, coursesReadyFor]);

  // 5. Load Semesters
  useEffect(() => {
    if (!isOpen || !selectedCollege || coursesReadyFor !== selectedCollege) return;
    const load = async () => {
      const { slug, headers } = getAuth(selectedCollege);
      const res = await fetch(`/api/v1/college-master/professionals?tenant=${encodeURIComponent(slug)}`, { headers, cache: 'no-store' }).catch(() => null);
      const initSem = !appliedInitialRef.current.semester ? String(initialFilters?.semester || '').replace(/\D/g, '').trim() : '';
      appliedInitialRef.current.semester = true;
      if (res && res.ok) {
        let rows = extractArr(await res.json());
        if (selectedCourse) {
          const byC = rows.filter((p: any) => !p.course_cd || String(p.course_cd).toLowerCase() === selectedCourse.toLowerCase());
          if (byC.length > 0) rows = byC;
        }
        if (rows.length > 0) {
          const seen = new Set<string>();
          const mapped: MasterOption[] = [];
          for (const p of rows) {
            const code = String(p.phase_order || p.code || p.id).replace(/\D/g, '') || String(p.phase_order || p.code);
            if (!seen.has(code)) {
              seen.add(code);
              mapped.push({ id: code, code, name: String(p.name || `Semester ${code}`) });
            }
          }
          setSemestersList(mapped);
          const initMatch = initSem ? mapped.find(m => m.code === initSem) : undefined;
          if (initMatch) {
            setSelectedSemester(initMatch.code);
          } else if (mapped.length > 0 && !mapped.some(m => m.code === selectedSemester)) {
            setSelectedSemester(mapped[0].code);
          }
          return;
        }
      }
      const fallbackSems = [1, 2, 3, 4, 5, 6, 7, 8].map(n => ({ id: String(n), code: String(n), name: `Semester ${n}` }));
      setSemestersList(fallbackSems);
      if (initSem && fallbackSems.some(m => m.code === initSem)) {
        setSelectedSemester(initSem);
      }
    };
    load();
  }, [isOpen, selectedCollege, selectedCourse, coursesReadyFor]);

  // 6. Load Sections
  useEffect(() => {
    if (!isOpen || !selectedCollege || coursesReadyFor !== selectedCollege) return;
    const load = async () => {
      const { slug, headers } = getAuth(selectedCollege);
      const qp = new URLSearchParams({ tenant: slug });
      if (selectedCourse) qp.set('courseId', selectedCourse);
      if (selectedBranch) qp.set('departmentId', selectedBranch);
      if (selectedBatch) qp.set('batchId', selectedBatch);
      if (selectedSemester) qp.set('semester', selectedSemester);
      const res = await fetch(`/api/v1/college-master/sections?${qp.toString()}`, { headers, cache: 'no-store' }).catch(() => null);
      const initSec = !appliedInitialRef.current.section ? String(initialFilters?.section || '').trim().toLowerCase() : '';
      appliedInitialRef.current.section = true;
      if (res && res.ok) {
        const rows = extractArr(await res.json());
        if (rows.length > 0) {
          const seen = new Set<string>(['ALL']);
          const mapped: MasterOption[] = [{ id: 'ALL', code: 'ALL', name: 'All Sections' }];
          for (const s of rows) {
            const code = String(s.code || s.name || s.id);
            if (!seen.has(code)) {
              seen.add(code);
              mapped.push({ id: code, code, name: String(s.name || `Section ${code}`) });
            }
          }
          setSectionsList(mapped);
          const initMatch = initSec
            ? mapped.find(m => m.code.toLowerCase() === initSec || m.id.toLowerCase() === initSec)
            : undefined;
          if (initMatch) {
            setSelectedSection(initMatch.code);
          } else if (!mapped.some(m => m.code === selectedSection)) {
            setSelectedSection('ALL');
          }
          return;
        }
      }
      setSectionsList([
        { id: 'ALL', code: 'ALL', name: 'All Sections' },
        { id: '1', code: '1', name: 'Section 1' },
      ]);
      setSelectedSection(initSec === '1' ? '1' : 'ALL');
    };
    load();
  }, [isOpen, selectedCollege, selectedCourse, selectedBranch, selectedBatch, selectedSemester, coursesReadyFor]);

  // 7. Build Query Params & Fetch Live Excel Format Preview
  const buildAttendanceQueryParams = useCallback(
    (slug: string, includeDates = true) => {
      const colObj = collegesList.find(c => c.id === selectedCollege);
      const qp = new URLSearchParams({
        tenant: slug,
        collegeCode: colObj?.code || slug,
        courseCd: selectedCourse,
        branchCd: selectedBranch,
        batchId: selectedBatch,
        semester: selectedSemester,
        section: selectedSection,
      });
      if (selectionModified) {
        qp.set('hasSubjectSelection', 'true');
        qp.set('subjectIds', selectedSubjectIds.join(','));
      }
      if (includeDates) {
        qp.set('fromDate', fromDate);
        qp.set('toDate', toDate);
      }
      return qp;
    },
    [
      collegesList,
      selectedCollege,
      selectedCourse,
      selectedBranch,
      selectedBatch,
      selectedSemester,
      selectedSection,
      selectionModified,
      selectedSubjectIds,
      fromDate,
      toDate,
    ],
  );

  const fetchPreview = useCallback(async () => {
    if (!isOpen || !selectedCollege || !selectedCourse) return;
    if (previewAbortRef.current) previewAbortRef.current.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;
    const reqId = ++previewReqIdRef.current;
    setLoadingPreview(true);
    setFeedback(null);
    try {
      const { slug, headers } = getAuth(selectedCollege);
      const qp = buildAttendanceQueryParams(slug, true);
      const res = await fetch(`/api/v1/attendance/excel-preview?${qp.toString()}`, {
        headers,
        cache: 'no-store',
        signal: controller.signal,
      });
      if (res.ok && reqId === previewReqIdRef.current) {
        const json = await res.json();
        const data: ExcelPreviewData = json?.data ?? json;
        setPreview(data);
        if (lastCohortInitRef.current !== cohortKey) {
          lastCohortInitRef.current = cohortKey;
          const avail = Array.isArray(data?.availableSubjects) ? data.availableSubjects : data?.subjects || [];
          setSelectedSubjectIds(avail.map(s => String(s.id)));
        }
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError' && reqId === previewReqIdRef.current) {
        setPreview(null);
      }
    } finally {
      if (reqId === previewReqIdRef.current) {
        setLoadingPreview(false);
      }
    }
  }, [isOpen, selectedCollege, selectedCourse, buildAttendanceQueryParams, cohortKey, getAuth]);

  useEffect(() => {
    fetchPreview();
  }, [fetchPreview]);

  const availableSubjects = useMemo<SubjectItem[]>(
    () => preview?.availableSubjects || preview?.subjects || [],
    [preview?.availableSubjects, preview?.subjects],
  );

  const typeCounts = useMemo(() => {
    if (preview?.subjectTypeCounts) return preview.subjectTypeCounts;
    return {
      ALL: availableSubjects.length,
      TH: availableSubjects.filter(s => (s.subCategory || 'TH') === 'TH').length,
      PRAC: availableSubjects.filter(s => s.subCategory === 'PRAC').length,
      VAL: availableSubjects.filter(s => s.subCategory === 'VAL').length,
      TUT: availableSubjects.filter(s => s.subCategory === 'TUT').length,
    };
  }, [preview?.subjectTypeCounts, availableSubjects]);

  const filteredDropdownSubjects = useMemo(() => {
    const q = subjectSearch.trim().toLowerCase();
    return availableSubjects.filter(s => {
      const tag = s.subCategory || 'TH';
      if (activeTypeFilter !== 'ALL' && tag !== activeTypeFilter) return false;
      if (!q) return true;
      return `${s.name} ${s.code} ${s.sub_addinfo || ''} ${tag} ${s.type || ''} ${s.batch_cd || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [availableSubjects, activeTypeFilter, subjectSearch]);

  const applyTypeFilterSelection = (tag: 'ALL' | SubjectShortTag) => {
    setActiveTypeFilter(tag);
    setSelectionModified(true);
    if (tag === 'ALL') {
      setSelectedSubjectIds(availableSubjects.map(s => String(s.id)));
    } else {
      setSelectedSubjectIds(
        availableSubjects.filter(s => (s.subCategory || 'TH') === tag).map(s => String(s.id)),
      );
    }
  };

  const toggleSubjectId = (id: string) => {
    setSelectionModified(true);
    setSelectedSubjectIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  // Download .xlsx Template
  const handleDownloadTemplate = async () => {
    setDownloading(true);
    setFeedback(null);
    try {
      const { slug, headers } = getAuth(selectedCollege);
      const qp = buildAttendanceQueryParams(slug, false);
      const res = await fetch(`/api/v1/attendance/excel-template?${qp.toString()}`, { headers });
      if (!res.ok) throw new Error('Failed to generate Excel format.');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `FORMAT_ATTENDANCE_${selectedCourse || 'COURSE'}_SEM${selectedSemester}_SEC${selectedSection}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setFeedback({ type: 'info', text: 'Excel format downloaded! Fill only LH (Lecture Held) and LA (Lecture Attended) columns, then upload below.' });
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to download Excel format.' });
    } finally {
      setDownloading(false);
    }
  };

  // Upload Filled Excel
  const handleUploadExcel = async () => {
    if (!selectedFile) {
      setFeedback({ type: 'error', text: 'Please select a filled .xlsx file to upload.' });
      return;
    }
    if (!fromDate || !toDate) {
      setFeedback({ type: 'error', text: 'Please select both From Date and To Date for the attendance period.' });
      return;
    }
    if (fromDate > toDate) {
      setFeedback({ type: 'error', text: 'From Date cannot be later than To Date.' });
      return;
    }
    setUploading(true);
    setFeedback(null);
    try {
      const base64: string = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read selected file.'));
        reader.readAsDataURL(selectedFile);
      });

      const { slug, headers } = getAuth(selectedCollege);
      const res = await fetch('/api/v1/attendance/excel-upload', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenant: slug,
          fileName: selectedFile.name,
          fileBase64: base64,
          courseCd: selectedCourse,
          branchCd: selectedBranch,
          batchId: selectedBatch,
          semester: selectedSemester,
          section: selectedSection,
          fromDate,
          toDate,
        }),
      });
      const json = await res.json();
      const payload = json?.data ?? json;
      if (!res.ok || payload?.success === false) {
        throw new Error(payload?.message || json?.message || 'Upload failed.');
      }
      const sum = payload?.summary || {};
      await fetchPreview();
      const unchangedNote = sum.subjectsUnchanged ? ` (${sum.subjectsUnchanged} subject(s) unchanged & kept as-is)` : '';
      setFeedback({
        type: sum.subjectsProcessed === 0 && sum.subjectsUnchanged > 0 ? 'info' : 'success',
        text:
          sum.subjectsProcessed === 0 && sum.subjectsUnchanged > 0
            ? payload?.message || `No changes detected (${sum.fromDate || fromDate} to ${sum.toDate || toDate}) — existing attendance kept as-is.`
            : `Attendance updated (${sum.fromDate || fromDate} to ${sum.toDate || toDate})! ${sum.subjectsProcessed || 0} subject(s) updated${unchangedNote}, ${sum.recordsSaved || 0} record(s) saved.`,
      });
      setSelectedFile(null);
      if (onUploadSuccess) onUploadSuccess(sum);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to upload Excel attendance.' });
    } finally {
      setUploading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[22px] shadow-2xl w-full max-w-[97vw] xl:max-w-[96vw] max-h-[94vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="p-5 sm:p-6 bg-gradient-to-r from-[#2D2575] to-[#5B4BFF] text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="text-2xl p-2 rounded-xl bg-white/15">📊</span>
            <div>
              <h3 className="text-base sm:text-lg font-black tracking-tight">
                Excel Bulk Attendance — Download Format &amp; Upload
              </h3>
              <p className="text-xs text-white/80">
                Select College → Course → Branch → Batch → Semester → Section, download template, fill only LH &amp; LA, and upload.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white font-black flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {/* Feedback */}
          {feedback && (
            <div className={`p-3.5 rounded-xl text-xs font-bold border flex items-center justify-between ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
                : feedback.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-200'
                : 'bg-indigo-50 border-indigo-200 text-indigo-800 dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-200'
            }`}>
              <span>{feedback.text}</span>
              <button onClick={() => setFeedback(null)} className="opacity-60 hover:opacity-100 ml-3">✕</button>
            </div>
          )}

          {/* Step 1: Cascading Selectors */}
          <div className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <p className="text-[11px] font-black uppercase tracking-wider text-[#F36C21]">
              1. Select Academic Hierarchy (College → Course → Branch → Batch → Semester → Section)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">College</label>
                <select
                  value={selectedCollege}
                  onChange={e => setSelectedCollege(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  {collegesList.map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">Course</label>
                <select
                  value={selectedCourse}
                  onChange={e => setSelectedCourse(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  {coursesList.map(c => (
                    <option key={c.id} value={c.code}>{c.name} ({c.code})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">Branch</label>
                <select
                  value={selectedBranch}
                  onChange={e => setSelectedBranch(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  {branchesList.length === 0 && <option value="">Default Branch</option>}
                  {branchesList.map(b => (
                    <option key={b.id} value={b.id}>{b.name} ({b.code})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">Batch</label>
                <select
                  value={selectedBatch}
                  onChange={e => setSelectedBatch(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  <option value="ALL">All Batches</option>
                  {batchesList.map(b => (
                    <option key={b.id} value={b.code}>{b.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">Semester</label>
                <select
                  value={selectedSemester}
                  onChange={e => setSelectedSemester(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  {semestersList.map(s => (
                    <option key={s.id} value={s.code}>{s.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">Section</label>
                <select
                  value={selectedSection}
                  onChange={e => setSelectedSection(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  {sectionsList.map(sec => (
                    <option key={sec.id} value={sec.code}>{sec.name}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Date Range for Excel Attendance Upload */}
            <div className="pt-2 border-t border-slate-200/80 dark:border-slate-700/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 items-end">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">From Date (Attendance Period)</label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={e => setFromDate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">To Date (Attendance Period)</label>
                <input
                  type="date"
                  value={toDate}
                  onChange={e => setToDate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                />
              </div>
              <div className="sm:col-span-2 text-[11px] text-slate-500 dark:text-slate-400 pb-1">
                Uploaded LH / LA lectures will be distributed across <span className="font-bold text-slate-700 dark:text-slate-200">{fromDate || '—'}</span> to <span className="font-bold text-slate-700 dark:text-slate-200">{toDate || '—'}</span>.
              </div>
            </div>

            {/* Subject Master Filter & Selection (TH / PRAC / VAL / TUT) */}
            <div className="pt-3 border-t border-slate-200/80 dark:border-slate-700/60 bg-white dark:bg-slate-900 rounded-2xl border p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] font-black uppercase tracking-wider text-[#2D2575] dark:text-indigo-300">
                    📚 Subject Master Filter &amp; Columns ({selectedSubjectIds.length} / {availableSubjects.length} Selected)
                  </span>
                  <p className="text-[10px] text-slate-500">
                    Strictly fetched from Subject Master for this Course → Branch → Batch → Semester. Filter by TH, PRAC, VAL, TUT or pick individual subjects.
                  </p>
                </div>

                {/* Type Filter Quick-Select Pills */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyTypeFilterSelection('ALL')}
                    className={`px-2.5 py-1 rounded-lg text-[10px] font-black border cursor-pointer transition ${
                      activeTypeFilter === 'ALL'
                        ? 'bg-[#2D2575] text-white border-transparent shadow-xs'
                        : 'bg-[#F6F8FC] dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    ALL ({typeCounts.ALL})
                  </button>
                  {(['TH', 'PRAC', 'VAL', 'TUT'] as SubjectShortTag[]).map(tag => {
                    const meta = SUBJECT_TAG_META[tag];
                    const count = typeCounts[tag];
                    return (
                      <button
                        key={tag}
                        type="button"
                        disabled={count === 0}
                        onClick={() => applyTypeFilterSelection(tag)}
                        className={`px-2.5 py-1 rounded-lg text-[10px] font-black border cursor-pointer transition disabled:opacity-40 disabled:cursor-not-allowed ${
                          activeTypeFilter === tag
                            ? meta.activeTabCls
                            : 'bg-[#F6F8FC] dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                        title={`Show only ${meta.label} (${tag}) subjects`}
                      >
                        {tag} · {meta.label} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Searchable Multi-Checkbox Dropdown */}
              <div ref={subjectDropdownRef} className="relative">
                <div
                  onClick={() => setSubjectDropdownOpen(true)}
                  className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 cursor-text"
                >
                  <span className="text-xs text-slate-400">🔍</span>
                  <input
                    type="text"
                    value={subjectSearch}
                    onFocus={() => setSubjectDropdownOpen(true)}
                    onChange={e => {
                      setSubjectSearch(e.target.value);
                      setSubjectDropdownOpen(true);
                    }}
                    placeholder={
                      availableSubjects.length > 0
                        ? `Search ${availableSubjects.length} listed Subject Master subject(s) or filter TH / PRAC / VAL / TUT...`
                        : 'No active Subject Master subjects found for this Cohort'
                    }
                    className="w-full bg-transparent text-xs font-bold text-slate-800 dark:text-white outline-none"
                  />
                  <button
                    type="button"
                    onClick={e => {
                      e.stopPropagation();
                      setSubjectDropdownOpen(o => !o);
                    }}
                    className="text-[10px] font-black text-[#5B4BFF] shrink-0 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 cursor-pointer"
                  >
                    {subjectDropdownOpen ? '▲' : '▼'}
                  </button>
                </div>

                {subjectDropdownOpen && (
                  <div className="absolute z-30 mt-1.5 w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
                    <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-[10px] font-black">
                      <div className="flex items-center gap-2 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectionModified(true);
                            setSelectedSubjectIds(filteredDropdownSubjects.map(s => String(s.id)));
                          }}
                          disabled={filteredDropdownSubjects.length === 0}
                          className="px-2 py-1 rounded-lg bg-[#5B4BFF] text-white hover:bg-[#4938f0] disabled:opacity-40 cursor-pointer"
                        >
                          Select Visible ({filteredDropdownSubjects.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectionModified(true);
                            setActiveTypeFilter('ALL');
                            setSelectedSubjectIds(availableSubjects.map(s => String(s.id)));
                          }}
                          disabled={availableSubjects.length === 0}
                          className="px-2 py-1 rounded-lg bg-slate-700 text-white disabled:opacity-40 cursor-pointer"
                        >
                          All Cohort ({availableSubjects.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectionModified(true);
                            setSelectedSubjectIds([]);
                          }}
                          className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                        >
                          Clear
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => setSubjectDropdownOpen(false)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white cursor-pointer"
                      >
                        Done ✓
                      </button>
                    </div>

                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                      {filteredDropdownSubjects.length === 0 ? (
                        <div className="p-3 text-center text-[11px] text-slate-400 font-semibold">
                          No matching subjects in Subject Master for this cohort.
                        </div>
                      ) : (
                        filteredDropdownSubjects.map(subj => {
                          const sid = String(subj.id);
                          const checked = selectedSubjectIds.includes(sid);
                          const tag = subj.subCategory || 'TH';
                          const meta = SUBJECT_TAG_META[tag];
                          const lbl = formatSubjectHeaderLabel(subj.name, subj.sub_addinfo, subj.code) || subj.name;
                          return (
                            <label
                              key={sid}
                              className={`flex items-center justify-between gap-2 px-3 py-2 cursor-pointer text-xs transition ${
                                checked ? 'bg-indigo-50/70 dark:bg-indigo-950/40' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                              }`}
                            >
                              <span className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSubjectId(sid)}
                                  className="w-4 h-4 accent-[#5B4BFF] cursor-pointer shrink-0"
                                />
                                <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                  {lbl}
                                </span>
                              </span>
                              <span className="flex items-center gap-1 shrink-0">
                                <span className={`px-1.5 py-0.5 rounded border font-black text-[9px] ${meta.pillCls}`}>
                                  {tag}
                                </span>
                                {subj.batch_cd && (
                                  <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-mono text-[9px]">
                                    B{subj.batch_cd}
                                  </span>
                                )}
                                <span className="px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-900/50 text-[#5B4BFF] dark:text-indigo-300 font-mono text-[10px] font-bold">
                                  #{subj.code}
                                </span>
                              </span>
                            </label>
                          );
                        })
                      )}
                    </div>
                  </div>
                )}
              </div>

              {selectedSubjectIds.length > 0 && selectedSubjectIds.length < availableSubjects.length && (
                <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto pt-0.5">
                  {selectedSubjectIds.map(id => {
                    const subj = availableSubjects.find(s => String(s.id) === id);
                    if (!subj) return null;
                    const tag = subj.subCategory || 'TH';
                    const meta = SUBJECT_TAG_META[tag];
                    return (
                      <span
                        key={id}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-[10px] font-bold ${meta.chipCls}`}
                      >
                        <span className="font-black">[{tag}]</span>
                        <span className="truncate max-w-[160px]">
                          {subj.sub_addinfo ? `${subj.sub_addinfo} · ` : ''}
                          {subj.name} (#{subj.code})
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleSubjectId(id)}
                          className="text-rose-500 hover:text-rose-700 font-black cursor-pointer"
                          title="Exclude subject"
                        >
                          ×
                        </button>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Step 2: Action Bar (Download Format + Upload Filled Excel) */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-black text-emerald-800 dark:text-emerald-300">
                  2. Download Pre-Filled Excel Format
                </p>
                <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400">
                  Includes {preview?.students?.length || 0} students &amp; {preview?.subjects?.length || 0} subject(s) with LH / LA columns.
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                disabled={downloading || !preview || preview.students.length === 0 || (preview.subjects?.length || 0) === 0}
                className="px-4 py-2.5 rounded-xl bg-[#00C48C] hover:bg-[#00b07d] text-white text-xs font-black shadow-md shadow-emerald-500/20 disabled:opacity-50 cursor-pointer shrink-0"
              >
                {downloading ? 'Generating...' : '⬇ Download Excel'}
              </button>
            </div>

            <div className="p-4 rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-black text-[#5B4BFF]">
                  3. Upload Filled Excel (LH &amp; LA)
                </p>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={e => setSelectedFile(e.target.files?.[0] || null)}
                  className="mt-1.5 block w-full text-[11px] text-slate-600 dark:text-slate-300 file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-[11px] file:font-bold file:bg-[#5B4BFF]/10 file:text-[#5B4BFF] hover:file:bg-[#5B4BFF]/20"
                />
              </div>
              <button
                type="button"
                onClick={handleUploadExcel}
                disabled={uploading || !selectedFile}
                className="px-4 py-2.5 rounded-xl bg-[#5B4BFF] hover:bg-[#4a3be6] text-white text-xs font-black shadow-md shadow-indigo-500/20 disabled:opacity-50 cursor-pointer shrink-0"
              >
                {uploading ? 'Uploading...' : '⬆ Upload & Save'}
              </button>
            </div>
          </div>

          {/* Step 3: Visible Excel Format Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                Live Excel Format Preview ({preview?.students?.length || 0} Students • {preview?.subjects?.length || 0} Subjects)
              </h4>
              {preview?.codes && (
                <span className="text-[11px] font-mono text-slate-500">
                  colg: {preview.codes.colg_cd} | course: {preview.codes.course_cd} | branch: {preview.codes.branch_cd} | batch: {preview.codes.batch_cd} | sem: {preview.codes.sem_cd} | sec: {preview.codes.sec_cd}
                </span>
              )}
            </div>

            {loadingPreview ? (
              <div className="py-10 text-center text-xs font-bold text-slate-400">
                Loading students and subjects from Master...
              </div>
            ) : !preview || preview.students.length === 0 ? (
              <div className="py-10 text-center text-xs font-bold text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl">
                No active students found for this selection. Try selecting a different Course / Branch / Batch / Section.
              </div>
            ) : (
              <div className="overflow-x-auto overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800 max-h-[45vh]">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="sticky top-0 z-10 bg-[#2D2575] text-white">
                    <tr>
                      <th rowSpan={2} className="py-2 px-2.5 border border-white/15">sl_no</th>
                      <th rowSpan={2} className="py-2 px-2.5 border border-white/15">reg_no</th>
                      <th rowSpan={2} className="py-2 px-2.5 border border-white/15">roll_no</th>
                      <th rowSpan={2} className="py-2 px-2.5 border border-white/15 min-w-[160px]">student_name</th>
                      <th rowSpan={2} className="py-2 px-2 border border-white/15">colg_cd</th>
                      <th rowSpan={2} className="py-2 px-2 border border-white/15">course_cd</th>
                      <th rowSpan={2} className="py-2 px-2 border border-white/15">branch_cd</th>
                      <th rowSpan={2} className="py-2 px-2 border border-white/15">batch_cd</th>
                      <th rowSpan={2} className="py-2 px-2 border border-white/15">sem_cd</th>
                      <th rowSpan={2} className="py-2 px-2 border border-white/15">sec_cd</th>
                      {preview.subjects.map((subj, idx) => {
                        const headerColors = ['bg-[#F36C21]', 'bg-[#5B4BFF]', 'bg-teal-600', 'bg-sky-600', 'bg-violet-600', 'bg-pink-600'];
                        const bgCls = headerColors[idx % headerColors.length];
                        const topLabel = formatSubjectHeaderLabel(subj.name, subj.sub_addinfo, subj.code);
                        const tag = subj.subCategory || 'TH';
                        return (
                          <th
                            key={subj.id}
                            colSpan={2}
                            className={`py-1.5 px-2.5 border border-white/15 text-center align-middle ${bgCls}`}
                            title={topLabel ? `[${tag}] ${topLabel} (${subj.code})` : `[${tag}] ${String(subj.code || '')}`}
                          >
                            {topLabel && (
                              <div className="text-[9px] font-medium text-white/95 leading-tight max-w-[175px] mx-auto truncate">
                                {topLabel}
                              </div>
                            )}
                            <div className="inline-flex items-center justify-center gap-1 text-[11px] font-black tracking-wide leading-tight">
                              <span>{subj.code}</span>
                              <span className="px-1 py-0.2 rounded bg-black/25 text-white text-[8.5px] font-black">
                                {tag}
                              </span>
                            </div>
                          </th>
                        );
                      })}
                      <th rowSpan={2} className="py-2 px-2.5 border border-white/15 text-center bg-emerald-700 whitespace-nowrap">
                        Total_ATT (%)
                      </th>
                    </tr>
                    <tr className="bg-[#231c5c]">
                      {preview.subjects.map(subj => (
                        <React.Fragment key={subj.id}>
                          <th className="py-1 px-2 border border-white/15 text-center">LH</th>
                          <th className="py-1 px-2 border border-white/15 text-center">LA</th>
                        </React.Fragment>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {preview.students.map(st => {
                      const pct = st.total_att;
                      const pctClass =
                        pct === null || pct === undefined
                          ? 'text-slate-400'
                          : pct >= 75
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                          : pct >= 60
                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300';
                      return (
                        <tr key={st.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                          <td className="py-1.5 px-2.5 font-mono text-slate-400">{st.sl_no}</td>
                          <td className="py-1.5 px-2.5 font-mono font-bold text-slate-800 dark:text-slate-200">{st.reg_no || st.registration_no || '-'}</td>
                          <td className="py-1.5 px-2.5 font-mono font-semibold text-slate-700 dark:text-slate-300">
                            {(st.university_roll_no !== undefined ? st.university_roll_no : st.roll_no) || '-'}
                          </td>
                          <td className="py-1.5 px-2.5 font-bold text-slate-900 dark:text-white">{st.student_name}</td>
                          <td className="py-1.5 px-2 font-mono text-slate-500">{st.colg_cd}</td>
                          <td className="py-1.5 px-2 font-mono text-slate-500">{st.course_cd}</td>
                          <td className="py-1.5 px-2 font-mono text-slate-500">{st.branch_cd}</td>
                          <td className="py-1.5 px-2 font-mono text-slate-500">{st.batch_cd}</td>
                          <td className="py-1.5 px-2 font-mono text-slate-500">{st.sem_cd}</td>
                          <td className="py-1.5 px-2 font-mono text-slate-500">{st.sec_cd}</td>
                          {preview.subjects.map(subj => {
                            const att = st.attendance?.[subj.id];
                            const hasData = att && att.lh > 0;
                            return (
                              <React.Fragment key={subj.id}>
                                <td className={`py-1.5 px-2 text-center border-l border-slate-100 dark:border-slate-800 font-mono ${hasData ? 'font-bold text-slate-800 dark:text-slate-100' : 'text-slate-400'}`}>
                                  {hasData ? att.lh : '-'}
                                </td>
                                <td className={`py-1.5 px-2 text-center font-mono ${hasData ? 'font-bold text-[#5B4BFF] dark:text-indigo-300' : 'text-slate-400'}`}>
                                  {hasData ? att.la : '-'}
                                </td>
                              </React.Fragment>
                            );
                          })}
                          <td className="py-1.5 px-2.5 text-center border-l border-slate-100 dark:border-slate-800" title={st.total_lh ? `${st.total_la || 0} / ${st.total_lh}` : 'No lectures recorded'}>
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
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
