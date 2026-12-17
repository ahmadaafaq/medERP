'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Link from 'next/link';
import { formatSubjectHeaderLabel } from '@/lib/subject-label';

interface MasterOption {
  id: string;
  code: string;
  name: string;
  raw?: any;
}

interface SubjectExamSpec {
  key: string;
  label: string;
  total: number;
}

interface SubjectOption {
  id: string;
  code: string;
  sub_addinfo?: string;
  name: string;
  type: string;
  batch_cd?: string;
  category: 'THEORY' | 'PRACTICAL';
  exams?: SubjectExamSpec[];
}

interface MarksPreviewData {
  codes: {
    colg_cd: string;
    course_cd: string;
    branch_cd: string;
    batch_cd: string;
    sem_cd: string;
    sec_cd: string;
  };
  examTypes: string[];
  theoryExams?: SubjectExamSpec[];
  practicalExams?: SubjectExamSpec[];
  availableSubjects?: SubjectOption[];
  subjects: SubjectOption[];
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
    marks?: Record<string, Record<string, { obt: number; total: number }>>;
    total_obt?: number;
    total_max?: number;
    overall_pct?: number | null;
  }>;
}

interface MarksExcelInitialFilters {
  collegeSlug?: string;
  courseCd?: string;
  branchCd?: string;
  batchCd?: string;
  semester?: string;
}

interface MarksExcelModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploadSuccess?: (summary: any) => void;
  initialFilters?: MarksExcelInitialFilters;
}

interface TheoryExamConfig {
  id: string;
  numLabel: string;
  desc: string;
  enabled: boolean;
  label: string;
  total: number;
  badge: string;
  presets?: string[];
}

interface PracticalExamConfig {
  id: 'INT' | 'EXT';
  enabled: boolean;
  label: string;
  desc: string;
  total: number;
  badge: string;
}

const DEFAULT_THEORY_EXAMS: TheoryExamConfig[] = [
  { id: 'UT', numLabel: '1. UT (Rename)', desc: 'Unit Test', enabled: true, label: 'UT', total: 30, badge: 'bg-indigo-600' },
  {
    id: 'MID',
    numLabel: '2. Mid (Rename)',
    desc: 'Mid / Sessional',
    enabled: true,
    label: 'MID',
    total: 50,
    badge: 'bg-teal-600',
    presets: ['MID', '1st Sessional', '2nd Sessional'],
  },
  { id: '1ST SESSIONAL', numLabel: '2a. 1st Sessional', desc: 'First Sessional', enabled: false, label: '1st Sessional', total: 50, badge: 'bg-cyan-600' },
  { id: '2ND SESSIONAL', numLabel: '2b. 2nd Sessional', desc: 'Second Sessional', enabled: false, label: '2nd Sessional', total: 50, badge: 'bg-sky-600' },
  { id: 'PREU', numLabel: '3. PREU', desc: 'Pre-University', enabled: false, label: 'PREU', total: 100, badge: 'bg-amber-600' },
  { id: 'EXTU', numLabel: '4. EXTU', desc: 'External Univ.', enabled: false, label: 'EXTU', total: 100, badge: 'bg-rose-600' },
];

const DEFAULT_PRACTICAL_EXAMS: PracticalExamConfig[] = [
  { id: 'INT', enabled: true, label: 'INT Marks', desc: 'Internal Practical', total: 50, badge: 'bg-cyan-700' },
  { id: 'EXT', enabled: true, label: 'EXT Marks', desc: 'External Practical', total: 50, badge: 'bg-emerald-700' },
];

const normalizeExamKeyClient = (label: string, fallbackKey: string): string => {
  const clean = String(label || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
  if (!clean) return fallbackKey;
  if (clean === 'UNIT TEST' || clean === '1. UT') return 'UT';
  if (clean === 'MID TERM' || clean === 'MID-TERM' || clean === '2. MID') return 'MID';
  if (clean === '1ST SESSIONAL' || clean === 'FIRST SESSIONAL' || clean === 'SESSIONAL 1') return '1ST SESSIONAL';
  if (clean === '2ND SESSIONAL' || clean === 'SECOND SESSIONAL' || clean === 'SESSIONAL 2') return '2ND SESSIONAL';
  if (clean === 'PRE-UNIVERSITY' || clean === 'PRE UNIVERSITY') return 'PREU';
  if (clean === 'EXTERNAL UNIV' || clean === 'EXTERNAL UNIV.' || clean === 'EXTERNAL UNIVERSITY') return 'EXTU';
  if (clean === 'INT' || clean === 'INT MARKS' || clean === 'INTERNAL' || clean === 'INTERNAL MARKS') return 'INT';
  if (clean === 'EXT' || clean === 'EXT MARKS' || clean === 'EXTERNAL' || clean === 'EXTERNAL MARKS') return 'EXT';
  return clean.slice(0, 20);
};

const extractArr = (json: any): any[] => {
  if (Array.isArray(json)) return json;
  if (Array.isArray(json?.data)) return json.data;
  if (Array.isArray(json?.data?.data)) return json.data.data;
  return [];
};

export default function MarksExcelModal({
  isOpen,
  onClose,
  onUploadSuccess,
  initialFilters,
}: MarksExcelModalProps) {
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

  const [theoryExamConfigs, setTheoryExamConfigs] = useState<TheoryExamConfig[]>(DEFAULT_THEORY_EXAMS);
  const [practicalExamConfigs, setPracticalExamConfigs] = useState<PracticalExamConfig[]>(DEFAULT_PRACTICAL_EXAMS);

  const [selectedTheoryIds, setSelectedTheoryIds] = useState<string[]>([]);
  const [selectedPracticalIds, setSelectedPracticalIds] = useState<string[]>([]);
  const [theoryDropdownOpen, setTheoryDropdownOpen] = useState(false);
  const [practicalDropdownOpen, setPracticalDropdownOpen] = useState(false);
  const [theorySearch, setTheorySearch] = useState('');
  const [practicalSearch, setPracticalSearch] = useState('');
  const theoryDropdownRef = useRef<HTMLDivElement | null>(null);
  const practicalDropdownRef = useRef<HTMLDivElement | null>(null);
  const [coursesReadyFor, setCoursesReadyFor] = useState('');
  const appliedInitialRef = useRef({
    college: false,
    course: false,
    branch: false,
    batch: false,
    semester: false,
  });
  const previewAbortRef = useRef<AbortController | null>(null);
  const previewReqIdRef = useRef(0);

  useEffect(() => {
    if (!isOpen) {
      setCoursesReadyFor('');
      appliedInitialRef.current = {
        college: false,
        course: false,
        branch: false,
        batch: false,
        semester: false,
      };
    }
  }, [isOpen]);

  const [preview, setPreview] = useState<MarksPreviewData | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (theoryDropdownRef.current && !theoryDropdownRef.current.contains(e.target as Node)) {
        setTheoryDropdownOpen(false);
      }
      if (practicalDropdownRef.current && !practicalDropdownRef.current.contains(e.target as Node)) {
        setPracticalDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  // Reset selected subjects when the academic hierarchy changes so stale subject IDs never linger
  useEffect(() => {
    setSelectedTheoryIds([]);
    setSelectedPracticalIds([]);
    setTheorySearch('');
    setPracticalSearch('');
  }, [selectedCollege, selectedCourse, selectedBranch, selectedBatch, selectedSemester]);

  const activeTheorySpecs: SubjectExamSpec[] = useMemo(() => {
    const seen = new Set<string>();
    const out: SubjectExamSpec[] = [];
    for (const cfg of theoryExamConfigs) {
      if (!cfg.enabled) continue;
      const label = String(cfg.label || cfg.id).trim().slice(0, 20) || cfg.id;
      const key = normalizeExamKeyClient(label, cfg.id);
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ key, label, total: cfg.total || 100 });
      }
    }
    return out;
  }, [theoryExamConfigs]);

  const activePracticalSpecs: SubjectExamSpec[] = useMemo(
    () =>
      practicalExamConfigs
        .filter((cfg) => cfg.enabled)
        .map((cfg) => ({
          key: cfg.id,
          label: String(cfg.label || `${cfg.id} Marks`).trim().slice(0, 20),
          total: cfg.total || 50,
        })),
    [practicalExamConfigs],
  );

  const combinedExamTotals = useMemo(() => {
    const totals: Record<string, number> = {};
    for (const spec of [...activeTheorySpecs, ...activePracticalSpecs]) {
      totals[spec.key] = spec.total;
      totals[spec.label.toUpperCase()] = spec.total;
    }
    return totals;
  }, [activeTheorySpecs, activePracticalSpecs]);

  const toggleTheoryExam = (id: string) => {
    setTheoryExamConfigs((prev) => {
      const target = prev.find((c) => c.id === id);
      const enabledCount = prev.filter((c) => c.enabled).length;
      if (target?.enabled && enabledCount <= 1) return prev;
      return prev.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c));
    });
  };

  const updateTheoryExam = (id: string, patch: Partial<TheoryExamConfig>) => {
    setTheoryExamConfigs((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const togglePracticalExam = (id: 'INT' | 'EXT') => {
    setPracticalExamConfigs((prev) => {
      const target = prev.find((c) => c.id === id);
      const enabledCount = prev.filter((c) => c.enabled).length;
      if (target?.enabled && enabledCount <= 1) return prev;
      return prev.map((c) => (c.id === id ? { ...c, enabled: !c.enabled } : c));
    });
  };

  const updatePracticalExam = (id: 'INT' | 'EXT', patch: Partial<PracticalExamConfig>) => {
    setPracticalExamConfigs((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const getAuth = useCallback(
    (overrideSlug?: string) => {
      const defSlug = (
        (typeof window !== 'undefined'
          ? localStorage.getItem('tenantSlug') || localStorage.getItem('selectedTenant') || ''
          : '') || 'mdis'
      )
        .replace(/^tenant_/, '')
        .replace(/^tenant-/, '');
      const slug = (overrideSlug || selectedCollege || defSlug).replace(/^tenant_/, '').replace(/^tenant-/, '');
      const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
      const headers: Record<string, string> = {
        'x-tenant-slug': slug,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };
      return { slug, headers };
    },
    [selectedCollege],
  );

  // 1. Load Colleges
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
            const match = mapped.find((c) => c.id.toLowerCase() === preferKey || c.code.toLowerCase() === preferKey) || mapped[0];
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
        ? mapped.find((m) => m.code.toLowerCase() === initCourse || m.id.toLowerCase() === initCourse)
        : undefined;
      if (initMatch) {
        setSelectedCourse(initMatch.code);
      } else if (mapped.length > 0 && !mapped.some((m) => m.code === selectedCourse)) {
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
            (m) =>
              m.id.toLowerCase() === initBranch ||
              m.code.toLowerCase() === initBranch ||
              normName(m.name) === normName(initBranch),
          )
        : undefined;
      if (initMatch) {
        setSelectedBranch(initMatch.id);
      } else if (mapped.length > 0) {
        if (!mapped.some((m) => m.id === selectedBranch)) setSelectedBranch(mapped[0].id);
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
      const qpCourse = new URLSearchParams({ tenant: slug, course_cd: selectedCourse });
      const resCourse = await fetch(`/api/v1/college-master/batches?${qpCourse.toString()}`, { headers, cache: 'no-store' }).catch(() => null);
      if (resCourse && resCourse.ok) rows = extractArr(await resCourse.json());

      if (rows.length === 0) {
        const qpAll = new URLSearchParams({ tenant: slug });
        const resAll = await fetch(`/api/v1/college-master/batches?${qpAll.toString()}`, { headers, cache: 'no-store' }).catch(() => null);
        if (resAll && resAll.ok) rows = extractArr(await resAll.json());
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
        ? mapped.find((m) => m.code.toLowerCase() === initBatch || m.id.toLowerCase() === initBatch)
        : undefined;
      if (initMatch) {
        setSelectedBatch(initMatch.code);
      } else if (mapped.length > 0) {
        if (!mapped.some((m) => m.code === selectedBatch)) setSelectedBatch(mapped[0].code);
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
          const mapped: MasterOption[] = [];
          const seen = new Set<string>();
          for (const p of rows) {
            const num = String(p.semester || p.code || p.name || '').replace(/\D/g, '');
            if (num && !seen.has(num)) {
              seen.add(num);
              mapped.push({ id: num, code: num, name: p.name || `Semester ${num}` });
            }
          }
          if (mapped.length > 0) {
            setSemestersList(mapped);
            const initMatch = initSem ? mapped.find((m) => m.code === initSem) : undefined;
            if (initMatch) setSelectedSemester(initMatch.code);
            else if (!mapped.some((m) => m.code === selectedSemester)) setSelectedSemester(mapped[0].code);
            return;
          }
        }
      }
      const fallbackSems = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: String(n), code: String(n), name: `Semester ${n}` }));
      setSemestersList(fallbackSems);
      if (initSem && fallbackSems.some((m) => m.code === initSem)) {
        setSelectedSemester(initSem);
      }
    };
    load();
  }, [isOpen, selectedCollege, selectedCourse, coursesReadyFor]);

  // 6. Load Sections
  useEffect(() => {
    if (!isOpen || !selectedCollege) return;
    const load = async () => {
      const { slug, headers } = getAuth(selectedCollege);
      const qp = new URLSearchParams({ tenant: slug });
      if (selectedCourse) qp.set('courseId', selectedCourse);
      if (selectedBranch) qp.set('departmentId', selectedBranch);
      if (selectedBatch) qp.set('batchId', selectedBatch);
      if (selectedSemester) qp.set('semester', selectedSemester);
      const res = await fetch(`/api/v1/college-master/sections?${qp.toString()}`, { headers, cache: 'no-store' }).catch(() => null);
      if (res && res.ok) {
        const rows = extractArr(await res.json());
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
        if (!mapped.some((m) => m.code === selectedSection)) setSelectedSection('ALL');
        return;
      }
      setSectionsList([{ id: 'ALL', code: 'ALL', name: 'All Sections' }]);
      setSelectedSection('ALL');
    };
    load();
  }, [isOpen, selectedCollege, selectedCourse, selectedBranch, selectedBatch, selectedSemester]);

  // 7. Build Query Params & Fetch Live Preview
  const buildMarksQueryParams = useCallback(
    (slug: string) => {
      const colObj = collegesList.find((c) => c.id === selectedCollege);
      const subjectIds = [
        ...selectedTheoryIds,
        ...selectedPracticalIds.filter((id) => !selectedTheoryIds.includes(id)),
      ];
      return new URLSearchParams({
        tenant: slug,
        collegeCode: colObj?.code || slug,
        courseCd: selectedCourse,
        branchCd: selectedBranch,
        batchId: selectedBatch,
        semester: selectedSemester,
        section: selectedSection,
        hasSubjectSelection: 'true',
        theorySubjectIds: selectedTheoryIds.join(','),
        practicalSubjectIds: selectedPracticalIds.join(','),
        subjectIds: subjectIds.join(','),
        exams: [...activeTheorySpecs.map((e) => e.key), ...activePracticalSpecs.map((e) => e.key)].join(','),
        theoryExams: JSON.stringify(activeTheorySpecs),
        practicalExams: JSON.stringify(activePracticalSpecs),
        examTotals: JSON.stringify(combinedExamTotals),
      });
    },
    [
      collegesList,
      selectedCollege,
      selectedCourse,
      selectedBranch,
      selectedBatch,
      selectedSemester,
      selectedSection,
      selectedTheoryIds,
      selectedPracticalIds,
      activeTheorySpecs,
      activePracticalSpecs,
      combinedExamTotals,
    ],
  );

  const fetchPreview = useCallback(async () => {
    if (!isOpen || !selectedCollege || !selectedCourse) return;
    if (previewAbortRef.current) previewAbortRef.current.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;
    const reqId = ++previewReqIdRef.current;
    setLoadingPreview(true);
    try {
      const { slug, headers } = getAuth(selectedCollege);
      const qp = buildMarksQueryParams(slug);
      const res = await fetch(`/api/v1/exams/excel-marks-preview?${qp.toString()}`, {
        headers,
        cache: 'no-store',
        signal: controller.signal,
      });
      if (res.ok && reqId === previewReqIdRef.current) {
        const json = await res.json();
        setPreview(json?.data ?? json);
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
  }, [isOpen, selectedCollege, selectedCourse, buildMarksQueryParams, getAuth]);

  useEffect(() => {
    fetchPreview();
  }, [fetchPreview]);

  // Available Theory (type === THEORY) vs Practical (LAB, PRACTICAL, VALUE ADDITION & others) options
  const availableSubjects = useMemo(() => preview?.availableSubjects || [], [preview?.availableSubjects]);
  const theoryOptions = useMemo(
    () =>
      availableSubjects.filter(
        (s) => String(s.type || '').toUpperCase() === 'THEORY' && s.category === 'THEORY',
      ),
    [availableSubjects],
  );
  const practicalOptions = useMemo(
    () =>
      availableSubjects.filter(
        (s) => String(s.type || '').toUpperCase() !== 'THEORY' || s.category === 'PRACTICAL',
      ),
    [availableSubjects],
  );

  const filteredTheoryOptions = useMemo(() => {
    const q = theorySearch.trim().toLowerCase();
    if (!q) return theoryOptions;
    return theoryOptions.filter((s) =>
      `${s.name} ${s.code} ${s.sub_addinfo || ''} ${s.batch_cd || ''}`.toLowerCase().includes(q),
    );
  }, [theoryOptions, theorySearch]);

  const filteredPracticalOptions = useMemo(() => {
    const q = practicalSearch.trim().toLowerCase();
    if (!q) return practicalOptions;
    return practicalOptions.filter((s) =>
      `${s.name} ${s.code} ${s.sub_addinfo || ''} ${s.type || ''} ${s.batch_cd || ''}`.toLowerCase().includes(q),
    );
  }, [practicalOptions, practicalSearch]);

  const toggleTheorySubject = (id: string) => {
    setSelectedTheoryIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const togglePracticalSubject = (id: string) => {
    setSelectedPracticalIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  // Download Excel Template
  const handleDownloadTemplate = async () => {
    setDownloading(true);
    setFeedback(null);
    try {
      const { slug, headers } = getAuth(selectedCollege);
      const qp = buildMarksQueryParams(slug);
      const res = await fetch(`/api/v1/exams/excel-marks-template?${qp.toString()}`, { headers });
      if (!res.ok) throw new Error('Failed to generate Excel mark evaluation format.');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const thTag = selectedTheoryIds.length > 0 ? activeTheorySpecs.map((e) => e.label).join('_') : '';
      const prTag = selectedPracticalIds.length > 0 ? 'INT_EXT' : '';
      const tag = [thTag, prTag].filter(Boolean).join('_').replace(/[^a-zA-Z0-9_-]/g, '_') || 'MARKS';
      a.download = `FORMAT_MARKS_${selectedCourse || 'COURSE'}_SEM${selectedSemester}_${tag}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setFeedback({
        type: 'info',
        text: `Excel downloaded with ${selectedTheoryIds.length} Theory & ${selectedPracticalIds.length} Practical subject(s)! Fill OBT / Obt Marks and upload below.`,
      });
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
      const res = await fetch('/api/v1/exams/excel-marks-upload', {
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
          examTotals: combinedExamTotals,
        }),
      });
      const json = await res.json();
      const payload = json?.data ?? json;
      if (!res.ok || payload?.success === false) {
        throw new Error(payload?.message || json?.message || 'Upload failed.');
      }
      const sum = payload?.summary || {};
      await fetchPreview();
      setFeedback({
        type: sum.recordsSaved === 0 && sum.recordsUnchanged > 0 ? 'info' : 'success',
        text:
          payload?.message ||
          `Marks uploaded! ${sum.recordsSaved || 0} record(s) saved across ${sum.studentsMatched || 0} student(s).`,
      });
      setSelectedFile(null);
      if (onUploadSuccess) onUploadSuccess(sum);
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to upload Excel marks.' });
    } finally {
      setUploading(false);
    }
  };

  if (!isOpen) return null;

  const getSubjectExams = (subj: SubjectOption): SubjectExamSpec[] => {
    if (Array.isArray(subj.exams) && subj.exams.length > 0) return subj.exams;
    return subj.category === 'PRACTICAL' ? activePracticalSpecs : activeTheorySpecs;
  };
  const currentPath = typeof window !== 'undefined' ? window.location.pathname : '';
  const reportHref = currentPath.includes('/dashboard/clerk')
    ? '/dashboard/clerk/marks-report'
    : currentPath.includes('/dashboard/hod')
    ? '/dashboard/hod/marks-report'
    : currentPath.includes('/dashboard/faculty')
    ? '/dashboard/faculty/reports/marks-report'
    : '/dashboard/admin/reports/marks-report';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[24px] shadow-2xl max-w-6xl w-full max-h-[92vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="p-5 sm:p-6 bg-gradient-to-r from-[#2D2575] to-[#5B4BFF] text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="text-2xl p-2 rounded-xl bg-white/15">📝</span>
            <div>
              <h3 className="text-base sm:text-lg font-black tracking-tight">
                Excel Bulk Mark Evaluation — Dynamic Exam Columns
              </h3>
              <p className="text-xs text-white/80">
                Select hierarchy, pick Theory &amp; Practical subjects, customize Theory columns (UT / MID / 1st &amp; 2nd Sessional / PREU / EXTU) &amp; Practical (INT / EXT), export &amp; upload.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href={reportHref}
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl bg-white/20 hover:bg-white/30 text-white text-xs font-black transition whitespace-nowrap"
            >
              View Marks Report ➔
            </Link>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white font-black flex items-center justify-center cursor-pointer"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-4 flex-1">
          {feedback && (
            <div
              className={`p-3.5 rounded-xl text-xs font-bold border flex items-center justify-between gap-3 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
                  : feedback.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-200'
                  : 'bg-indigo-50 border-indigo-200 text-indigo-800 dark:bg-indigo-950/40 dark:border-indigo-800 dark:text-indigo-200'
              }`}
            >
              <span>{feedback.text}</span>
              <div className="flex items-center gap-2 shrink-0">
                {feedback.type === 'success' && (
                  <Link
                    href={reportHref}
                    onClick={onClose}
                    className="px-2.5 py-1 rounded-lg bg-[#5B4BFF] text-white text-[11px] font-black hover:bg-[#4938f0]"
                  >
                    Open Full Report ➔
                  </Link>
                )}
                <button onClick={() => setFeedback(null)} className="opacity-60 hover:opacity-100 ml-1">
                  ✕
                </button>
              </div>
            </div>
          )}

          {/* Step 1: Cascading Hierarchy + Exam Type Checkboxes */}
          <div className="bg-slate-50 dark:bg-slate-800/40 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3.5">
            <p className="text-[11px] font-black uppercase tracking-wider text-[#F36C21]">
              1. Select Academic Hierarchy (College → Course → Branch → Batch → Semester → Section)
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">College</label>
                <select
                  value={selectedCollege}
                  onChange={(e) => setSelectedCollege(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  {collegesList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">Course</label>
                <select
                  value={selectedCourse}
                  onChange={(e) => setSelectedCourse(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  {coursesList.map((c) => (
                    <option key={c.id} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">Branch</label>
                <select
                  value={selectedBranch}
                  onChange={(e) => setSelectedBranch(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  {branchesList.length === 0 && <option value="">Default Branch</option>}
                  {branchesList.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">Batch</label>
                <select
                  value={selectedBatch}
                  onChange={(e) => setSelectedBatch(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  <option value="ALL">All Batches</option>
                  {batchesList.map((b) => (
                    <option key={b.id} value={b.code}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">Semester</label>
                <select
                  value={selectedSemester}
                  onChange={(e) => setSelectedSemester(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  {semestersList.map((s) => (
                    <option key={s.id} value={s.code}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">Section</label>
                <select
                  value={selectedSection}
                  onChange={(e) => setSelectedSection(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-bold"
                >
                  {sectionsList.map((sec) => (
                    <option key={sec.id} value={sec.code}>
                      {sec.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 2. Theory Subjects (Autocomplete Checkbox + Dynamic Columns) & Practical Subjects (Dropdown + INT/EXT) */}
            <div className="pt-3 border-t border-slate-200/80 dark:border-slate-700/60 grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* CARD A: THEORY SUBJECTS & CONFIGURABLE THEORY COLUMNS */}
              <div className="bg-white dark:bg-slate-900 border border-indigo-200/80 dark:border-indigo-900/50 rounded-2xl p-3.5 space-y-3 shadow-2xs">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div>
                    <span className="text-[11px] font-black uppercase tracking-wider text-[#2D2575] dark:text-indigo-300">
                      📚 Add Theory Subjects (THEORY)
                    </span>
                    <p className="text-[10px] text-slate-500">
                      Search &amp; check multiple Theory papers, then pick/rename Theory columns below.
                    </p>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-[#5B4BFF] dark:text-indigo-300 text-[10px] font-black border border-indigo-200 dark:border-indigo-800">
                    {selectedTheoryIds.length} / {theoryOptions.length} Selected
                  </span>
                </div>

                {/* Theory Autocomplete Multi-Checkbox Dropdown */}
                <div ref={theoryDropdownRef} className="relative">
                  <div
                    onClick={() => {
                      setTheoryDropdownOpen(true);
                      setPracticalDropdownOpen(false);
                    }}
                    className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 cursor-text"
                  >
                    <span className="text-xs text-slate-400">🔍</span>
                    <input
                      type="text"
                      value={theorySearch}
                      onFocus={() => {
                        setTheoryDropdownOpen(true);
                        setPracticalDropdownOpen(false);
                      }}
                      onChange={(e) => {
                        setTheorySearch(e.target.value);
                        setTheoryDropdownOpen(true);
                      }}
                      placeholder={
                        theoryOptions.length > 0
                          ? `Search ${theoryOptions.length} Theory subject(s) by name or code...`
                          : 'No THEORY subjects found for this cohort'
                      }
                      className="w-full bg-transparent text-xs font-bold text-slate-800 dark:text-white outline-none"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setTheoryDropdownOpen((o) => !o);
                        setPracticalDropdownOpen(false);
                      }}
                      className="text-[10px] font-black text-[#5B4BFF] shrink-0 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950 cursor-pointer"
                    >
                      {theoryDropdownOpen ? '▲' : '▼'}
                    </button>
                  </div>

                  {theoryDropdownOpen && (
                    <div className="absolute z-30 mt-1.5 w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
                      <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-[10px] font-black">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedTheoryIds(theoryOptions.map((s) => s.id))}
                            disabled={theoryOptions.length === 0}
                            className="px-2 py-1 rounded-lg bg-[#5B4BFF] text-white hover:bg-[#4938f0] disabled:opacity-40 cursor-pointer"
                          >
                            Select All ({theoryOptions.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setSelectedTheoryIds([])}
                            className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                          >
                            Clear
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTheoryDropdownOpen(false)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white cursor-pointer"
                        >
                          Done ✓
                        </button>
                      </div>

                      <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredTheoryOptions.length === 0 ? (
                          <div className="p-3 text-center text-[11px] text-slate-400 font-semibold">
                            No matching THEORY subjects.
                          </div>
                        ) : (
                          filteredTheoryOptions.map((subj) => {
                            const checked = selectedTheoryIds.includes(subj.id);
                            const lbl = formatSubjectHeaderLabel(subj.name, subj.sub_addinfo, subj.code) || subj.name;
                            return (
                              <label
                                key={subj.id}
                                className={`flex items-center justify-between gap-2 px-3 py-2 cursor-pointer text-xs transition ${
                                  checked
                                    ? 'bg-indigo-50/70 dark:bg-indigo-950/40'
                                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                                }`}
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleTheorySubject(subj.id)}
                                    className="w-4 h-4 accent-[#5B4BFF] cursor-pointer shrink-0"
                                  />
                                  <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                    {lbl}
                                  </span>
                                </span>
                                <span className="flex items-center gap-1 shrink-0">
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

                      {/* Quick ask-while-adding footer inside Theory dropdown */}
                      <div className="px-3 py-2 bg-indigo-50/90 dark:bg-indigo-950/60 border-t border-indigo-200 dark:border-indigo-800 flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-black text-[#2D2575] dark:text-indigo-200 mr-1">
                          Add under Theory:
                        </span>
                        {theoryExamConfigs.map((cfg) => (
                          <button
                            key={cfg.id}
                            type="button"
                            onClick={() => toggleTheoryExam(cfg.id)}
                            className={`px-2 py-0.5 rounded-md text-[10px] font-black border cursor-pointer transition ${
                              cfg.enabled
                                ? `${cfg.badge} text-white border-transparent`
                                : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-300 dark:border-slate-700'
                            }`}
                          >
                            {cfg.enabled ? '✓ ' : '+ '}
                            {cfg.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Selected Theory Chips */}
                {selectedTheoryIds.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                    {selectedTheoryIds.map((id) => {
                      const subj = theoryOptions.find((s) => s.id === id) || availableSubjects.find((s) => s.id === id);
                      if (!subj) return null;
                      return (
                        <span
                          key={id}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-[#2D2575] dark:text-indigo-200 border border-indigo-200 dark:border-indigo-800 text-[10px] font-bold"
                        >
                          <span className="truncate max-w-[170px]">
                            {subj.sub_addinfo ? `${subj.sub_addinfo} • ` : ''}
                            {subj.name} (#{subj.code})
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleTheorySubject(id)}
                            className="text-rose-500 hover:text-rose-700 font-black cursor-pointer"
                            title="Remove subject"
                          >
                            ×
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                {/* Theory Exam Columns Prompt (1. UT Rename, 2. Mid Rename / 1st Sessional / 2nd Sessional, 3. PREU, 4. EXTU) */}
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#2D2575] dark:text-indigo-300">
                      What do you want to add under Theory? (Check, Rename &amp; Set Total M)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {theoryExamConfigs.map((cfg) => (
                      <div
                        key={cfg.id}
                        className={`rounded-xl border p-2 transition-all space-y-1.5 ${
                          cfg.enabled
                            ? `${cfg.badge} text-white border-transparent shadow-xs`
                            : 'bg-[#F6F8FC] dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <label className="inline-flex items-center gap-1.5 cursor-pointer select-none min-w-0">
                            <input
                              type="checkbox"
                              checked={cfg.enabled}
                              onChange={() => toggleTheoryExam(cfg.id)}
                              className="w-3.5 h-3.5 accent-white cursor-pointer shrink-0"
                            />
                            <span className="text-[11px] font-black truncate">{cfg.numLabel}</span>
                          </label>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className={`text-[9px] font-bold ${cfg.enabled ? 'text-white/80' : 'text-slate-400'}`}>
                              Total:
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={1000}
                              value={cfg.total}
                              onChange={(e) =>
                                updateTheoryExam(cfg.id, {
                                  total: Math.max(1, parseInt(e.target.value || '0', 10) || 1),
                                })
                              }
                              className={`w-14 px-1.5 py-0.5 rounded-md text-[11px] font-black text-center outline-none ${
                                cfg.enabled
                                  ? 'bg-white/20 text-white border border-white/30'
                                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600'
                              }`}
                            />
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            maxLength={20}
                            value={cfg.label}
                            onChange={(e) => updateTheoryExam(cfg.id, { label: e.target.value })}
                            placeholder={`Rename ${cfg.id}...`}
                            className={`flex-1 min-w-0 px-2 py-0.5 rounded-md text-[10.5px] font-bold outline-none ${
                              cfg.enabled
                                ? 'bg-white/20 text-white placeholder:text-white/60 border border-white/30'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600'
                            }`}
                          />
                          {cfg.presets && (
                            <div className="flex items-center gap-1 shrink-0">
                              {cfg.presets.map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() => updateTheoryExam(cfg.id, { label: preset, enabled: true })}
                                  title={`Rename to ${preset}`}
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-black cursor-pointer ${
                                    cfg.label === preset
                                      ? 'bg-white text-teal-800'
                                      : 'bg-black/15 text-white/90 hover:bg-black/25'
                                  }`}
                                >
                                  {preset === 'MID' ? 'MID' : preset.replace(' Sessional', ' Sess')}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* CARD B: PRACTICAL / LAB & OTHER SUBJECTS + INT/EXT MARKS */}
              <div className="bg-white dark:bg-slate-900 border border-teal-200/80 dark:border-teal-900/50 rounded-2xl p-3.5 space-y-3 shadow-2xs flex flex-col justify-between">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <span className="text-[11px] font-black uppercase tracking-wider text-teal-800 dark:text-teal-300">
                        🧪 Add Practical / LAB &amp; Other Subjects
                      </span>
                      <p className="text-[10px] text-slate-500">
                        Pick LAB, Practical, Value Addition &amp; non-theory subjects (uses INT &amp; EXT columns).
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 text-[10px] font-black border border-teal-200 dark:border-teal-800">
                      {selectedPracticalIds.length} / {practicalOptions.length} Selected
                    </span>
                  </div>

                  {/* Practical Dropdown Picker */}
                  <div ref={practicalDropdownRef} className="relative">
                    <div
                      onClick={() => {
                        setPracticalDropdownOpen(true);
                        setTheoryDropdownOpen(false);
                      }}
                      className="flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 cursor-text"
                    >
                      <span className="text-xs text-slate-400">🧪</span>
                      <input
                        type="text"
                        value={practicalSearch}
                        onFocus={() => {
                          setPracticalDropdownOpen(true);
                          setTheoryDropdownOpen(false);
                        }}
                        onChange={(e) => {
                          setPracticalSearch(e.target.value);
                          setPracticalDropdownOpen(true);
                        }}
                        placeholder={
                          practicalOptions.length > 0
                            ? `Pick from ${practicalOptions.length} Practical / LAB / Other subject(s)...`
                            : 'No LAB / Practical / Other subjects found for this cohort'
                        }
                        className="w-full bg-transparent text-xs font-bold text-slate-800 dark:text-white outline-none"
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPracticalDropdownOpen((o) => !o);
                          setTheoryDropdownOpen(false);
                        }}
                        className="text-[10px] font-black text-teal-700 dark:text-teal-300 shrink-0 px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950 cursor-pointer"
                      >
                        {practicalDropdownOpen ? '▲' : '▼'}
                      </button>
                    </div>

                    {practicalDropdownOpen && (
                      <div className="absolute z-30 mt-1.5 w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
                        <div className="px-3 py-2 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2 text-[10px] font-black">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedPracticalIds(practicalOptions.map((s) => s.id))}
                              disabled={practicalOptions.length === 0}
                              className="px-2 py-1 rounded-lg bg-teal-600 text-white hover:bg-teal-700 disabled:opacity-40 cursor-pointer"
                            >
                              Select All ({practicalOptions.length})
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedPracticalIds([])}
                              className="px-2 py-1 rounded-lg bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                            >
                              Clear
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => setPracticalDropdownOpen(false)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white cursor-pointer"
                          >
                            Done ✓
                          </button>
                        </div>

                        <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                          {filteredPracticalOptions.length === 0 ? (
                            <div className="p-3 text-center text-[11px] text-slate-400 font-semibold">
                              No matching Practical / LAB / Other subjects.
                            </div>
                          ) : (
                            filteredPracticalOptions.map((subj) => {
                              const checked = selectedPracticalIds.includes(subj.id);
                              const lbl = formatSubjectHeaderLabel(subj.name, subj.sub_addinfo, subj.code) || subj.name;
                              return (
                                <label
                                  key={subj.id}
                                  className={`flex items-center justify-between gap-2 px-3 py-2 cursor-pointer text-xs transition ${
                                    checked
                                      ? 'bg-teal-50/70 dark:bg-teal-950/40'
                                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                                  }`}
                                >
                                  <span className="flex items-center gap-2 min-w-0">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={() => togglePracticalSubject(subj.id)}
                                      className="w-4 h-4 accent-teal-600 cursor-pointer shrink-0"
                                    />
                                    <span className="font-bold text-slate-800 dark:text-slate-100 truncate">
                                      {lbl}
                                    </span>
                                  </span>
                                  <span className="flex items-center gap-1 shrink-0">
                                    <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300 font-bold text-[9px] uppercase">
                                      {subj.type || 'LAB'}
                                    </span>
                                    {subj.batch_cd && (
                                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-mono text-[9px]">
                                        B{subj.batch_cd}
                                      </span>
                                    )}
                                    <span className="px-1.5 py-0.5 rounded bg-teal-100 dark:bg-teal-900/50 text-teal-700 dark:text-teal-300 font-mono text-[10px] font-bold">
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

                  {/* Selected Practical Chips */}
                  {selectedPracticalIds.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 max-h-20 overflow-y-auto">
                      {selectedPracticalIds.map((id) => {
                        const subj = practicalOptions.find((s) => s.id === id) || availableSubjects.find((s) => s.id === id);
                        if (!subj) return null;
                        return (
                          <span
                            key={id}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-200 border border-teal-200 dark:border-teal-800 text-[10px] font-bold"
                          >
                            <span className="truncate max-w-[170px]">
                              {subj.sub_addinfo ? `${subj.sub_addinfo} • ` : ''}
                              {subj.name} (#{subj.code})
                            </span>
                            <button
                              type="button"
                              onClick={() => togglePracticalSubject(id)}
                              className="text-rose-500 hover:text-rose-700 font-black cursor-pointer"
                              title="Remove practical subject"
                            >
                              ×
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Practical Exam Columns: INT Marks & EXT Marks (Obt Marks | Total Marks) */}
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-[10px] font-black uppercase tracking-wider text-teal-800 dark:text-teal-300">
                      Under Practical Columns (Obt Marks | Total Marks)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {practicalExamConfigs.map((cfg) => (
                      <div
                        key={cfg.id}
                        className={`rounded-xl border p-2.5 transition-all space-y-1.5 ${
                          cfg.enabled
                            ? `${cfg.badge} text-white border-transparent shadow-xs`
                            : 'bg-[#F6F8FC] dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <label className="inline-flex items-center gap-2 cursor-pointer select-none min-w-0">
                            <input
                              type="checkbox"
                              checked={cfg.enabled}
                              onChange={() => togglePracticalExam(cfg.id)}
                              className="w-4 h-4 accent-white cursor-pointer shrink-0"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-black leading-tight">{cfg.label}</div>
                              <div className={`text-[9.5px] font-semibold ${cfg.enabled ? 'text-white/80' : 'text-slate-400'}`}>
                                {cfg.desc}
                              </div>
                            </div>
                          </label>
                          <div className="flex flex-col items-end shrink-0">
                            <span className={`text-[9px] font-bold uppercase ${cfg.enabled ? 'text-white/85' : 'text-slate-400'}`}>
                              Total Marks
                            </span>
                            <input
                              type="number"
                              min={1}
                              max={1000}
                              value={cfg.total}
                              onChange={(e) =>
                                updatePracticalExam(cfg.id, {
                                  total: Math.max(1, parseInt(e.target.value || '0', 10) || 1),
                                })
                              }
                              className={`w-16 px-2 py-0.5 rounded-lg text-xs font-black text-center outline-none ${
                                cfg.enabled
                                  ? 'bg-white/20 text-white border border-white/30'
                                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-300 dark:border-slate-600'
                              }`}
                            />
                          </div>
                        </div>
                        <div className={`text-[9.5px] font-mono pt-1 border-t ${cfg.enabled ? 'border-white/20 text-white/90' : 'border-slate-200 dark:border-slate-700 text-slate-500'}`}>
                          Columns: Obt Marks | Total Marks
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Step 2: Action Bar */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs font-black text-emerald-800 dark:text-emerald-300">
                  2. Download Dynamic Marks Excel
                </p>
                <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400">
                  {preview?.students?.length || 0} students • {selectedTheoryIds.length} Theory [{activeTheorySpecs.map((e) => e.label).join(', ')}] • {selectedPracticalIds.length} Practical [{activePracticalSpecs.map((e) => e.label).join(', ')}]
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                disabled={downloading || !preview || preview.students.length === 0 || (preview.subjects?.length || 0) === 0}
                title={(preview?.subjects?.length || 0) === 0 ? 'Select at least 1 Theory or Practical subject above first' : 'Download formatted Excel template'}
                className="px-4 py-2.5 rounded-xl bg-[#00C48C] hover:bg-[#00b07d] text-white text-xs font-black shadow-md shadow-emerald-500/20 disabled:opacity-50 cursor-pointer shrink-0"
              >
                {downloading ? 'Generating...' : '⬇ Download Excel'}
              </button>
            </div>

            <div className="p-4 rounded-2xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-black text-[#5B4BFF]">
                  3. Upload Filled Marks Excel
                </p>
                <input
                  type="file"
                  accept=".xlsx,.xls"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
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

          {/* Step 3: Live 3-Row Header Marks Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black text-slate-700 dark:text-slate-300 uppercase tracking-wider">
                Live Excel Mark Evaluation Preview ({preview?.students?.length || 0} Students • {preview?.subjects?.length || 0} Subject(s) Selected)
              </h4>
              {preview?.codes && (
                <span className="text-[11px] font-mono text-slate-500">
                  colg: {preview.codes.colg_cd} | course: {preview.codes.course_cd} | branch: {preview.codes.branch_cd} | batch: {preview.codes.batch_cd} | sem: {preview.codes.sem_cd} | sec: {preview.codes.sec_cd}
                </span>
              )}
            </div>

            {preview && preview.students.length > 0 && (preview.subjects?.length || 0) === 0 && (
              <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-bold flex items-center justify-between gap-2 flex-wrap">
                <span>
                  Select Theory subjects (from THEORY) and/or Practical / LAB subjects above to build dynamic mark columns and enable Excel Download.
                </span>
                <div className="flex items-center gap-2">
                  {theoryOptions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedTheoryIds(theoryOptions.map((s) => s.id))}
                      className="px-2.5 py-1 rounded-lg bg-[#5B4BFF] text-white text-[10px] font-black cursor-pointer"
                    >
                      + Add All Theory ({theoryOptions.length})
                    </button>
                  )}
                  {practicalOptions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedPracticalIds(practicalOptions.map((s) => s.id))}
                      className="px-2.5 py-1 rounded-lg bg-teal-600 text-white text-[10px] font-black cursor-pointer"
                    >
                      + Add All Practical ({practicalOptions.length})
                    </button>
                  )}
                </div>
              </div>
            )}

            {loadingPreview ? (
              <div className="py-10 text-center text-xs font-bold text-slate-400">
                Loading students, subjects &amp; saved marks...
              </div>
            ) : !preview || preview.students.length === 0 ? (
              <div className="py-10 text-center text-xs font-bold text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl">
                No active students found for this selection.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 max-h-80">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="sticky top-0 z-10 bg-[#2D2575] text-white">
                    {/* Row 1: Base cols + Subjects */}
                    <tr>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15">sl_no</th>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15">reg_no</th>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15">roll_no</th>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15 min-w-[160px]">student_name</th>
                      <th rowSpan={3} className="py-2 px-2 border border-white/15">colg_cd</th>
                      <th rowSpan={3} className="py-2 px-2 border border-white/15">course_cd</th>
                      <th rowSpan={3} className="py-2 px-2 border border-white/15">branch_cd</th>
                      <th rowSpan={3} className="py-2 px-2 border border-white/15">batch_cd</th>
                      <th rowSpan={3} className="py-2 px-2 border border-white/15">sem_cd</th>
                      <th rowSpan={3} className="py-2 px-2 border border-white/15">sec_cd</th>
                      {preview.subjects.map((subj, idx) => {
                        const subjExams = getSubjectExams(subj);
                        const headerColors = ['bg-[#F36C21]', 'bg-[#5B4BFF]', 'bg-teal-600', 'bg-sky-600', 'bg-violet-600', 'bg-pink-600'];
                        const bgCls = subj.category === 'PRACTICAL' ? 'bg-teal-700' : headerColors[idx % headerColors.length];
                        const topLabel = formatSubjectHeaderLabel(subj.name, subj.sub_addinfo, subj.code);
                        return (
                          <th
                            key={subj.id}
                            colSpan={Math.max(2, subjExams.length * 2)}
                            className={`py-1.5 px-2.5 border border-white/15 text-center align-middle ${bgCls}`}
                            title={topLabel ? `${topLabel} (${subj.code})` : String(subj.code || '')}
                          >
                            {topLabel && (
                              <div className="text-[9px] font-medium text-white/95 leading-tight max-w-[185px] mx-auto truncate">
                                {topLabel}
                              </div>
                            )}
                            <div className="text-[11px] font-black tracking-wide leading-tight flex items-center justify-center gap-1">
                              <span>{subj.code}</span>
                              <span className="px-1 py-0.2 rounded bg-black/20 text-[8px] font-bold uppercase">
                                {subj.category === 'PRACTICAL' ? 'PRAC' : 'TH'}
                              </span>
                            </div>
                          </th>
                        );
                      })}
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15 text-center bg-emerald-700 whitespace-nowrap">
                        Overall (%)
                      </th>
                    </tr>
                    {/* Row 2: Dynamic Theory Exam Labels OR Practical INT Marks / EXT Marks */}
                    <tr>
                      {preview.subjects.map((subj) => {
                        const subjExams = getSubjectExams(subj);
                        const isPrac = subj.category === 'PRACTICAL';
                        return subjExams.map((ex) => {
                          const exBg = isPrac
                            ? ex.key === 'INT'
                              ? 'bg-cyan-700'
                              : 'bg-emerald-700'
                            : ex.key === 'UT'
                            ? 'bg-indigo-600'
                            : ex.key === 'MID' || ex.key === '1ST SESSIONAL'
                            ? 'bg-teal-600'
                            : ex.key === '2ND SESSIONAL'
                            ? 'bg-sky-600'
                            : ex.key === 'PREU'
                            ? 'bg-amber-600'
                            : ex.key === 'EXTU'
                            ? 'bg-rose-600'
                            : 'bg-violet-600';
                          return (
                            <th key={`${subj.id}-${ex.key}`} colSpan={2} className={`py-1 px-2 border border-white/15 text-center font-black whitespace-nowrap ${exBg}`}>
                              {ex.label}
                            </th>
                          );
                        });
                      })}
                    </tr>
                    {/* Row 3: OBT M | Total M (Theory) vs Obt Marks | Total Marks (Practical) */}
                    <tr className="bg-[#231c5c]">
                      {preview.subjects.map((subj) => {
                        const subjExams = getSubjectExams(subj);
                        const isPrac = subj.category === 'PRACTICAL';
                        return subjExams.map((ex) => (
                          <React.Fragment key={`${subj.id}-${ex.key}-sub`}>
                            <th className={`py-1 px-2 border border-white/15 text-center whitespace-nowrap text-[10px] ${isPrac ? 'bg-teal-950' : ''}`}>
                              {isPrac ? 'Obt Marks' : 'OBT M'}
                            </th>
                            <th className={`py-1 px-2 border border-white/15 text-center whitespace-nowrap text-[10px] ${isPrac ? 'bg-teal-950' : ''}`}>
                              {isPrac ? 'Total Marks' : 'Total M'}
                            </th>
                          </React.Fragment>
                        ));
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {preview.students.map((st) => {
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
                          {preview.subjects.map((subj) =>
                            getSubjectExams(subj).map((ex) => {
                              const rec = st.marks?.[subj.id]?.[ex.key];
                              const hasData = rec && rec.total > 0;
                              return (
                                <React.Fragment key={`${st.id}-${subj.id}-${ex.key}`}>
                                  <td className={`py-1.5 px-2 text-center border-l border-slate-100 dark:border-slate-800 font-mono ${hasData ? 'font-bold text-[#5B4BFF] dark:text-indigo-300' : 'text-slate-400'}`}>
                                    {hasData ? rec.obt : '-'}
                                  </td>
                                  <td className={`py-1.5 px-2 text-center font-mono ${hasData ? 'font-bold text-slate-700 dark:text-slate-200' : 'text-slate-500/80 dark:text-slate-400 font-semibold'}`}>
                                    {hasData ? rec.total : ex.total}
                                  </td>
                                </React.Fragment>
                              );
                            }),
                          )}
                          <td className="py-1.5 px-2.5 text-center border-l border-slate-100 dark:border-slate-800" title={st.total_max ? `${st.total_obt || 0} / ${st.total_max}` : 'No marks recorded'}>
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
