'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';

interface MasterOption {
  id: string;
  code: string;
  name: string;
  raw?: any;
}

interface RemovePreviewData {
  college: { slug: string; code: string; name: string };
  scope: {
    courseCd: string;
    courseName: string;
    branchCd: string;
    branchName: string;
    batchCd: string;
    batchName: string;
    semester: string;
    section: string;
    sectionLabel: string;
    subjectId: string;
    fromDate: string;
    toDate: string;
    sourceFilter: 'EXCEL_IMPORT' | 'MANUAL_ONLY' | 'ALL';
  };
  summary: {
    sessionsCount: number;
    excelSessionsCount: number;
    manualSessionsCount: number;
    recordsCount: number;
    presentCount: number;
    absentCount: number;
    lateCount: number;
    distinctStudentsCount: number;
    subjectsCount: number;
  };
  subjectBreakdown: Array<{
    subject_id: string;
    subject_code: string;
    subject_name: string;
    session_type: string;
    section_label: string;
    sessions_count: number;
    records_count: number;
    present_count: number;
    absent_count: number;
    min_date: string;
    max_date: string;
  }>;
  sampleSessions: Array<{
    session_id: string;
    session_date: string;
    session_time: string;
    session_type: string;
    subject_code: string;
    subject_name: string;
    section_label: string;
    topic_covered: string;
    records_count: number;
  }>;
  availablePeriods: Array<{
    session_type: string;
    from_date: string;
    to_date: string;
    sessions_count: number;
    records_count: number;
  }>;
}

interface AttendanceRemoveModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCourse?: string;
  initialBranch?: string;
  initialBatch?: string;
  initialSemester?: string;
  initialSection?: string;
  initialFromDate?: string;
  initialToDate?: string;
  onRemoveSuccess?: (summary: {
    deletedSessions: number;
    deletedRecords: number;
    affectedStudents: number;
    message?: string;
  }) => void;
}

const extractArr = (json: any): any[] => {
  if (Array.isArray(json)) return json;
  if (Array.isArray(json?.data)) return json.data;
  if (Array.isArray(json?.data?.data)) return json.data.data;
  return [];
};

const getSemCountForCourse = (courseCd: string): number => {
  const c = String(courseCd).trim();
  if (['3', '4', '9', '10'].includes(c)) return 4;
  if (c === '13') return 6;
  return 8;
};

export default function AttendanceRemoveModal({
  isOpen,
  onClose,
  initialCourse,
  initialBranch,
  initialBatch,
  initialSemester,
  initialSection,
  initialFromDate,
  initialToDate,
  onRemoveSuccess,
}: AttendanceRemoveModalProps) {
  const [collegesList, setCollegesList] = useState<MasterOption[]>([]);
  const [coursesList, setCoursesList] = useState<MasterOption[]>([]);
  const [branchesList, setBranchesList] = useState<MasterOption[]>([]);
  const [batchesList, setBatchesList] = useState<MasterOption[]>([]);
  const [semestersList, setSemestersList] = useState<MasterOption[]>([]);
  const [sectionsList, setSectionsList] = useState<MasterOption[]>([]);
  const [subjectsList, setSubjectsList] = useState<MasterOption[]>([]);

  const [selectedCollege, setSelectedCollege] = useState('');
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [selectedCourse, setSelectedCourse] = useState('');
  const [selectedBranch, setSelectedBranch] = useState('');
  const [selectedBatch, setSelectedBatch] = useState('');
  const [selectedSemester, setSelectedSemester] = useState('1');
  const [selectedSection, setSelectedSection] = useState('ALL');
  const [selectedSubject, setSelectedSubject] = useState('ALL');
  const [sourceFilter, setSourceFilter] = useState<'EXCEL_IMPORT' | 'MANUAL_ONLY' | 'ALL'>('EXCEL_IMPORT');

  const [fromDate, setFromDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [toDate, setToDate] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });

  const [preview, setPreview] = useState<RemovePreviewData | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [showSessionsDetail, setShowSessionsDetail] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const previewAbortRef = useRef<AbortController | null>(null);

  const getAuth = useCallback(
    (overrideSlug?: string) => {
      let storedSlug = '';
      let storedName = '';
      let storedColgCd = '';
      let token = '';
      let roleUpper = '';

      if (typeof window !== 'undefined') {
        storedSlug =
          localStorage.getItem('tenantSlug') ||
          localStorage.getItem('selectedTenant') ||
          '';
        storedName =
          localStorage.getItem('collegeName') ||
          localStorage.getItem('tenantName') ||
          localStorage.getItem('college_name') ||
          '';
        storedColgCd = localStorage.getItem('colg_cd') || localStorage.getItem('colgCd') || '';
        token = localStorage.getItem('token') || '';
        roleUpper = String(localStorage.getItem('role') || '').toUpperCase().trim();
        try {
          const u = JSON.parse(localStorage.getItem('user') || '{}');
          if (!storedSlug && u.tenantSlug) storedSlug = u.tenantSlug;
          if (!storedName && (u.collegeName || u.tenantName)) storedName = u.collegeName || u.tenantName;
          if (!storedColgCd && u.colgCd) storedColgCd = String(u.colgCd);
          if (!roleUpper && u.role) roleUpper = String(u.role).toUpperCase().trim();
        } catch {}
      }

      const activeTenantSlug = storedSlug.replace(/^tenant_/, '').replace(/^tenant-/, '').trim();
      const targetSlug = (overrideSlug || selectedCollege || activeTenantSlug)
        .replace(/^tenant_/, '')
        .replace(/^tenant-/, '')
        .trim();

      const headers: Record<string, string> = {
        'x-tenant-slug': targetSlug,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      };

      return { activeTenantSlug, storedName, storedColgCd, targetSlug, roleUpper, headers };
    },
    [selectedCollege],
  );

  // Sync initial dates / section / semester when modal opens
  useEffect(() => {
    if (!isOpen) return;
    setConfirmChecked(false);
    setFeedback(null);
    if (initialFromDate && /^\d{4}-\d{2}-\d{2}$/.test(initialFromDate)) setFromDate(initialFromDate);
    if (initialToDate && /^\d{4}-\d{2}-\d{2}$/.test(initialToDate)) setToDate(initialToDate);
    if (initialSemester) {
      const cleanSem = initialSemester.replace(/\D/g, '').trim();
      if (cleanSem) setSelectedSemester(cleanSem);
    }
    if (initialSection) {
      setSelectedSection(initialSection.toLowerCase() === 'all' ? 'ALL' : initialSection);
    }
  }, [isOpen, initialFromDate, initialToDate, initialSemester, initialSection]);

  // 1. Load Particular College Only (locked to active college for College Admin)
  useEffect(() => {
    if (!isOpen) return;
    const init = async () => {
      const { activeTenantSlug, storedName, storedColgCd, roleUpper, headers } = getAuth();
      const superMode = roleUpper === 'SUPER_ADMIN';
      setIsSuperAdmin(superMode);

      const fallbackOption: MasterOption = {
        id: activeTenantSlug,
        code: storedColgCd || activeTenantSlug,
        name: storedName || activeTenantSlug.toUpperCase(),
      };

      try {
        const res = await fetch(
          `/api/v1/college-master/colleges?tenant=${encodeURIComponent(activeTenantSlug)}`,
          { headers, cache: 'no-store' },
        ).catch(() => null);

        if (res && res.ok) {
          const rows = extractArr(await res.json());
          if (rows.length > 0) {
            const mapped: MasterOption[] = rows
              .map((c: any) => ({
                id: String(c.slug || c.code || c.id),
                code: String(c.code || c.colg_cd || c.slug || c.id),
                name: String(c.name || c.college_name || c.slug || c.code),
                raw: c,
              }))
              .filter((c) => c.id.toLowerCase() !== 'all');

            if (superMode) {
              setCollegesList(mapped);
              const match =
                mapped.find((c) => c.id.toLowerCase() === activeTenantSlug.toLowerCase()) || mapped[0];
              setSelectedCollege(match.id);
              return;
            }

            // College Admin: strictly keep only their authenticated particular college
            const ownCollege =
              mapped.find(
                (c) =>
                  c.id.toLowerCase() === activeTenantSlug.toLowerCase() ||
                  (storedColgCd && c.code.toLowerCase() === storedColgCd.toLowerCase()),
              ) || fallbackOption;
            setCollegesList([ownCollege]);
            setSelectedCollege(ownCollege.id);
            return;
          }
        }
      } catch {}

      setCollegesList([fallbackOption]);
      setSelectedCollege(fallbackOption.id);
    };
    init();
  }, [isOpen]);

  // 2. Load Courses for Particular College
  useEffect(() => {
    if (!isOpen || !selectedCollege) return;
    const load = async () => {
      const { targetSlug, headers } = getAuth(selectedCollege);
      let rows: any[] = [];
      const res = await fetch(`/api/v1/college-master/courses?tenant=${encodeURIComponent(targetSlug)}`, {
        headers,
        cache: 'no-store',
      }).catch(() => null);
      if (res && res.ok) rows = extractArr(await res.json());

      if (rows.length === 0 && targetSlug.toLowerCase().includes('srms')) {
        const sRes = await fetch(`/api/srms/courses?tenant=${encodeURIComponent(targetSlug)}`, {
          headers,
          cache: 'no-store',
        }).catch(() => null);
        if (sRes && sRes.ok) rows = extractArr(await sRes.json());
      }

      const mapped: MasterOption[] = rows.map((c: any) => ({
        id: String(c.course_cd || c.code || c.id),
        code: String(c.course_cd || c.code || c.id),
        name: String(c.name || c.course_name || c.code),
        raw: c,
      }));
      setCoursesList(mapped);
      if (mapped.length > 0) {
        const preferred =
          (initialCourse && mapped.find((m) => m.code === initialCourse || m.id === initialCourse)) ||
          mapped.find((m) => m.code === selectedCourse) ||
          mapped[0];
        setSelectedCourse(preferred.code);
      } else {
        setSelectedCourse('');
      }
    };
    load();
  }, [isOpen, selectedCollege]);

  // 3. Load Branches for Selected Course
  useEffect(() => {
    if (!isOpen || !selectedCollege || !selectedCourse) {
      setBranchesList([]);
      setSelectedBranch('');
      return;
    }
    const load = async () => {
      const { targetSlug, headers } = getAuth(selectedCollege);
      let rawRows: any[] = [];
      const qp = new URLSearchParams({ tenant: targetSlug, course_cd: selectedCourse });
      const res = await fetch(`/api/v1/college-master/branches?${qp.toString()}`, {
        headers,
        cache: 'no-store',
      }).catch(() => null);
      if (res && res.ok) rawRows = extractArr(await res.json());

      if (rawRows.length === 0) {
        const resAll = await fetch(
          `/api/v1/college-master/branches?tenant=${encodeURIComponent(targetSlug)}`,
          { headers, cache: 'no-store' },
        ).catch(() => null);
        if (resAll && resAll.ok) rawRows = extractArr(await resAll.json());
      }

      const target = selectedCourse.toLowerCase();
      const byCourse = rawRows.filter(
        (b: any) => String(b.course_cd || b.course_code || '').toLowerCase() === target,
      );
      const rows = byCourse.length > 0 ? byCourse : rawRows;

      const mapped: MasterOption[] = rows.map((b: any) => ({
        id: String(b.id || b.branch_cd || b.code),
        code: String(b.branch_cd || b.code || b.id),
        name: String(b.name || b.department_name || b.branch_name || b.code),
        raw: b,
      }));
      setBranchesList(mapped);
      if (mapped.length > 0) {
        const preferred =
          (initialBranch && mapped.find((m) => m.code === initialBranch || m.id === initialBranch)) ||
          mapped[0];
        setSelectedBranch(preferred.id);
      } else {
        setSelectedBranch('');
      }
    };
    load();
  }, [isOpen, selectedCollege, selectedCourse]);

  // 4. Load Batches for Selected Course
  useEffect(() => {
    if (!isOpen || !selectedCollege || !selectedCourse) {
      setBatchesList([]);
      setSelectedBatch('');
      return;
    }
    const load = async () => {
      const { targetSlug, headers } = getAuth(selectedCollege);
      let rows: any[] = [];
      const qpCourse = new URLSearchParams({ tenant: targetSlug, course_cd: selectedCourse });
      const resCourse = await fetch(`/api/v1/college-master/batches?${qpCourse.toString()}`, {
        headers,
        cache: 'no-store',
      }).catch(() => null);
      if (resCourse && resCourse.ok) rows = extractArr(await resCourse.json());

      if (rows.length === 0) {
        const resAll = await fetch(
          `/api/v1/college-master/batches?tenant=${encodeURIComponent(targetSlug)}`,
          { headers, cache: 'no-store' },
        ).catch(() => null);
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
      if (mapped.length > 0) {
        const preferred =
          (initialBatch && mapped.find((m) => m.code === initialBatch || m.id === initialBatch)) ||
          mapped.find((m) => m.code === selectedBatch) ||
          mapped[0];
        setSelectedBatch(preferred.code);
      } else {
        setSelectedBatch('');
      }
    };
    load();
  }, [isOpen, selectedCollege, selectedCourse]);

  // 5. Load Semesters (strictly individual semesters, never ALL)
  useEffect(() => {
    if (!isOpen || !selectedCollege) return;
    const load = async () => {
      const { targetSlug, headers } = getAuth(selectedCollege);
      const res = await fetch(
        `/api/v1/college-master/professionals?tenant=${encodeURIComponent(targetSlug)}`,
        { headers, cache: 'no-store' },
      ).catch(() => null);

      if (res && res.ok) {
        let rows = extractArr(await res.json());
        if (selectedCourse) {
          const byC = rows.filter(
            (p: any) =>
              !p.course_cd || String(p.course_cd).toLowerCase() === selectedCourse.toLowerCase(),
          );
          if (byC.length > 0) rows = byC;
        }
        if (rows.length > 0) {
          const seen = new Set<string>();
          const mapped: MasterOption[] = [];
          for (const p of rows) {
            const code =
              String(p.phase_order || p.code || p.id).replace(/\D/g, '') ||
              String(p.phase_order || p.code);
            if (code && !seen.has(code)) {
              seen.add(code);
              mapped.push({ id: code, code, name: String(p.name || `Semester ${code}`) });
            }
          }
          if (mapped.length > 0) {
            setSemestersList(mapped);
            if (!mapped.some((m) => m.code === selectedSemester)) {
              setSelectedSemester(mapped[0].code);
            }
            return;
          }
        }
      }

      const semCount = getSemCountForCourse(selectedCourse);
      const fallbackSems = Array.from({ length: semCount }, (_, idx) => ({
        id: String(idx + 1),
        code: String(idx + 1),
        name: `Semester ${idx + 1}`,
      }));
      setSemestersList(fallbackSems);
      if (!fallbackSems.some((m) => m.code === selectedSemester)) {
        setSelectedSemester('1');
      }
    };
    load();
  }, [isOpen, selectedCollege, selectedCourse]);

  // 6. Load Sections
  useEffect(() => {
    if (!isOpen || !selectedCollege) return;
    const load = async () => {
      const { targetSlug, headers } = getAuth(selectedCollege);
      const qp = new URLSearchParams({ tenant: targetSlug });
      if (selectedCourse) qp.set('courseId', selectedCourse);
      if (selectedBranch) qp.set('departmentId', selectedBranch);
      if (selectedBatch) qp.set('batchId', selectedBatch);
      if (selectedSemester) qp.set('semester', selectedSemester);

      const res = await fetch(`/api/v1/college-master/sections?${qp.toString()}`, {
        headers,
        cache: 'no-store',
      }).catch(() => null);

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
          if (!mapped.some((m) => m.code === selectedSection)) {
            setSelectedSection('ALL');
          }
          return;
        }
      }

      setSectionsList([
        { id: 'ALL', code: 'ALL', name: 'All Sections' },
        { id: '1', code: '1', name: 'Section 1' },
        { id: 'A', code: 'A', name: 'Section A' },
      ]);
    };
    load();
  }, [isOpen, selectedCollege, selectedCourse, selectedBranch, selectedBatch, selectedSemester]);

  // Reset subject filter & confirmation whenever hierarchy changes
  useEffect(() => {
    setSelectedSubject('ALL');
    setConfirmChecked(false);
  }, [selectedCollege, selectedCourse, selectedBranch, selectedBatch, selectedSemester, selectedSection]);

  // 7. Fetch Live Impact Preview
  const fetchPreview = useCallback(async () => {
    if (
      !isOpen ||
      !selectedCollege ||
      !selectedCourse ||
      !selectedBranch ||
      !selectedBatch ||
      !selectedSemester ||
      !fromDate ||
      !toDate
    ) {
      setPreview(null);
      return;
    }
    if (fromDate > toDate) {
      setFeedback({ type: 'error', text: 'From Date cannot be later than To Date.' });
      setPreview(null);
      return;
    }

    previewAbortRef.current?.abort();
    const controller = new AbortController();
    previewAbortRef.current = controller;

    setLoadingPreview(true);
    setConfirmChecked(false);
    try {
      const { targetSlug, headers } = getAuth(selectedCollege);
      const colObj = collegesList.find((c) => c.id === selectedCollege);
      const qp = new URLSearchParams({
        tenant: targetSlug,
        collegeSlug: targetSlug,
        collegeCode: colObj?.code || targetSlug,
        courseCd: selectedCourse,
        branchCd: selectedBranch,
        batchId: selectedBatch,
        semester: selectedSemester,
        section: selectedSection || 'ALL',
        subjectId: selectedSubject || 'ALL',
        fromDate,
        toDate,
        sourceFilter,
      });

      const res = await fetch(`/api/v1/attendance/bulk-remove-preview?${qp.toString()}`, {
        headers,
        cache: 'no-store',
        signal: controller.signal,
      });
      const json = await res.json();
      const data: RemovePreviewData = json?.data ?? json;

      if (!res.ok) {
        throw new Error(json?.message || (data as any)?.message || 'Failed to inspect attendance records.');
      }

      setPreview(data);

      // Populate Subject selector from breakdown while keeping All Subjects option
      if (selectedSubject === 'ALL') {
        const subMap = new Map<string, MasterOption>();
        for (const r of data.subjectBreakdown || []) {
          if (r.subject_id && !subMap.has(r.subject_id)) {
            subMap.set(r.subject_id, {
              id: r.subject_id,
              code: r.subject_code,
              name: `${r.subject_code} — ${r.subject_name}`,
            });
          }
        }
        setSubjectsList([
          { id: 'ALL', code: 'ALL', name: 'All Subjects in Selection' },
          ...Array.from(subMap.values()),
        ]);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setPreview(null);
        setFeedback({ type: 'error', text: err?.message || 'Unable to load removal preview.' });
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoadingPreview(false);
      }
    }
  }, [
    isOpen,
    selectedCollege,
    selectedCourse,
    selectedBranch,
    selectedBatch,
    selectedSemester,
    selectedSection,
    selectedSubject,
    fromDate,
    toDate,
    sourceFilter,
    collegesList,
    getAuth,
  ]);

  useEffect(() => {
    fetchPreview();
    return () => {
      previewAbortRef.current?.abort();
    };
  }, [fetchPreview]);

  // 8. Execute Atomic Removal (ADMIN ONLY)
  const handleConfirmRemove = async () => {
    if (!preview || preview.summary.sessionsCount === 0 || !confirmChecked) return;
    setRemoving(true);
    setFeedback(null);
    try {
      const { targetSlug, headers } = getAuth(selectedCollege);
      const colObj = collegesList.find((c) => c.id === selectedCollege);

      const res = await fetch('/api/v1/attendance/bulk-remove', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenant: targetSlug,
          collegeSlug: targetSlug,
          collegeCode: colObj?.code || targetSlug,
          courseCd: selectedCourse,
          branchCd: selectedBranch,
          batchId: selectedBatch,
          semester: selectedSemester,
          section: selectedSection || 'ALL',
          subjectId: selectedSubject || 'ALL',
          fromDate,
          toDate,
          sourceFilter,
          confirm: true,
        }),
      });

      const json = await res.json();
      const payload = json?.data ?? json;
      if (!res.ok || payload?.success === false) {
        throw new Error(payload?.message || json?.message || 'Failed to remove attendance.');
      }

      setConfirmChecked(false);
      setSelectedSubject('ALL');
      setFeedback({
        type: 'success',
        text: `${payload.message} You can now re-upload the corrected Excel attendance.`,
      });
      await fetchPreview();
      if (onRemoveSuccess) {
        onRemoveSuccess({
          deletedSessions: Number(payload.deletedSessions || 0),
          deletedRecords: Number(payload.deletedRecords || 0),
          affectedStudents: Number(payload.affectedStudents || 0),
          message: payload.message,
        });
      }
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to remove attendance records.',
      });
    } finally {
      setRemoving(false);
    }
  };

  if (!isOpen) return null;

  const activeColName =
    collegesList.find((c) => c.id === selectedCollege)?.name || selectedCollege || 'Active College';
  const sessionsCount = preview?.summary?.sessionsCount || 0;
  const recordsCount = preview?.summary?.recordsCount || 0;

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 rounded-[22px] shadow-2xl w-full max-w-[97vw] xl:max-w-[96vw] max-h-[94vh] flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="p-5 sm:p-6 bg-gradient-to-r from-[#2D2575] via-[#3A2F8F] to-[#B42318] text-white flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-2xl p-2 rounded-xl bg-white/15 shrink-0">🗑️</span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base sm:text-lg font-black tracking-tight">
                  Remove Uploaded / Marked Attendance
                </h3>
                <span className="text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-rose-500/30 border border-white/25">
                  Admin Only · Particular College
                </span>
              </div>
              <p className="text-xs text-white/85 mt-0.5">
                Clear mistakenly uploaded Excel or lecture attendance by College → Course → Branch → Batch → Semester → Section &amp; Date Duration so corrected Excel data can be re-uploaded cleanly.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 text-white font-black flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Close Remove Attendance Modal"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1 bg-[#F6F8FC] dark:bg-slate-950/60">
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
              <button type="button" onClick={() => setFeedback(null)} className="opacity-60 hover:opacity-100">
                ✕
              </button>
            </div>
          )}

          {/* Step 1: Scoped Academic Hierarchy & Duration */}
          <div className="bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-black uppercase tracking-wider text-[#F36C21]">
                1. Target Scope (Particular College · Hierarchy · Semester · Section · Duration)
              </p>
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-[#2D2575]/10 text-[#2D2575] dark:bg-indigo-500/20 dark:text-indigo-200">
                {isSuperAdmin ? 'Single College Selection' : `🔒 College Scoped: ${activeColName}`}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-[#4E5969] dark:text-slate-400 mb-1">
                  College (Only)
                </label>
                <select
                  value={selectedCollege}
                  disabled={!isSuperAdmin && collegesList.length <= 1}
                  onChange={(e) => setSelectedCollege(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-[#F6F8FC] dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1B1E28] dark:text-white disabled:opacity-80"
                >
                  {collegesList.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#4E5969] dark:text-slate-400 mb-1">
                  Course *
                </label>
                <select
                  value={selectedCourse}
                  onChange={(e) => setSelectedCourse(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1B1E28] dark:text-white"
                >
                  {coursesList.length === 0 && <option value="">No Courses</option>}
                  {coursesList.map((c) => (
                    <option key={c.id} value={c.code}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#4E5969] dark:text-slate-400 mb-1">
                  Branch *
                </label>
                <select
                  value={selectedBranch}
                  onChange={(e) => setSelectedBranch(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1B1E28] dark:text-white"
                >
                  {branchesList.length === 0 && <option value="">No Branches</option>}
                  {branchesList.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#4E5969] dark:text-slate-400 mb-1">
                  Batch *
                </label>
                <select
                  value={selectedBatch}
                  onChange={(e) => setSelectedBatch(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1B1E28] dark:text-white"
                >
                  {batchesList.length === 0 && <option value="">No Batches</option>}
                  {batchesList.map((b) => (
                    <option key={b.id} value={b.code}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#4E5969] dark:text-slate-400 mb-1">
                  Semester *
                </label>
                <select
                  value={selectedSemester}
                  onChange={(e) => setSelectedSemester(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1B1E28] dark:text-white"
                >
                  {semestersList.map((s) => (
                    <option key={s.id} value={s.code}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-[#4E5969] dark:text-slate-400 mb-1">
                  Section
                </label>
                <select
                  value={selectedSection}
                  onChange={(e) => setSelectedSection(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1B1E28] dark:text-white"
                >
                  {sectionsList.map((sec) => (
                    <option key={sec.id} value={sec.code}>
                      {sec.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Duration + Subject + Source Mode */}
            <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
              <div className="lg:col-span-2">
                <label className="block text-[10px] font-bold text-[#4E5969] dark:text-slate-400 mb-1">
                  From Date *
                </label>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1B1E28] dark:text-white"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-[10px] font-bold text-[#4E5969] dark:text-slate-400 mb-1">
                  To Date *
                </label>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1B1E28] dark:text-white"
                />
              </div>

              <div className="lg:col-span-3">
                <label className="block text-[10px] font-bold text-[#4E5969] dark:text-slate-400 mb-1">
                  Subject Filter (Optional)
                </label>
                <select
                  value={selectedSubject}
                  onChange={(e) => setSelectedSubject(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-bold text-[#1B1E28] dark:text-white"
                >
                  {subjectsList.length === 0 && <option value="ALL">All Subjects in Selection</option>}
                  {subjectsList.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="lg:col-span-5">
                <label className="block text-[10px] font-bold text-[#4E5969] dark:text-slate-400 mb-1">
                  Attendance Source Mode
                </label>
                <div className="grid grid-cols-3 gap-1 bg-[#F6F8FC] dark:bg-slate-800 p-1 rounded-xl border border-slate-200 dark:border-slate-700">
                  {[
                    { key: 'EXCEL_IMPORT', label: '📊 Excel Bulk Only' },
                    { key: 'ALL', label: '🗂️ All Sessions' },
                    { key: 'MANUAL_ONLY', label: '✍️ Manual Only' },
                  ].map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setSourceFilter(opt.key as any)}
                      className={`px-2 py-1.5 rounded-lg text-[11px] font-extrabold transition-all cursor-pointer truncate ${
                        sourceFilter === opt.key
                          ? 'bg-[#5B4BFF] text-white shadow-xs'
                          : 'text-[#4E5969] dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Detected Existing Periods in DB (one-click date range fill) */}
            {preview?.availablePeriods && preview.availablePeriods.length > 0 && (
              <div className="pt-2 flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wider text-[#4E5969] dark:text-slate-400">
                  Detected Ranges for Sem {selectedSemester}:
                </span>
                {preview.availablePeriods.map((p, idx) => {
                  const isActive = p.from_date === fromDate && p.to_date === toDate;
                  return (
                    <button
                      key={`${p.session_type}-${p.from_date}-${p.to_date}-${idx}`}
                      type="button"
                      onClick={() => {
                        setFromDate(p.from_date);
                        setToDate(p.to_date);
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all cursor-pointer ${
                        isActive
                          ? 'bg-[#F36C21]/15 border-[#F36C21] text-[#F36C21]'
                          : 'bg-[#F6F8FC] dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-[#4E5969] dark:text-slate-300 hover:border-[#5B4BFF]'
                      }`}
                      title="Click to apply this date duration"
                    >
                      {p.session_type}: {p.from_date} → {p.to_date} ({p.sessions_count} sessions · {p.records_count} recs)
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Step 2: Live Impact Summary & Breakdown */}
          <div className="bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] font-black uppercase tracking-wider text-[#2D2575] dark:text-indigo-300">
                2. Live Deletion Impact Preview
              </p>
              <button
                type="button"
                onClick={fetchPreview}
                disabled={loadingPreview}
                className="px-3 py-1.5 rounded-lg bg-[#F6F8FC] dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-bold text-[#1B1E28] dark:text-slate-200 border border-slate-200 dark:border-slate-700 cursor-pointer"
              >
                {loadingPreview ? 'Scanning...' : '🔄 Refresh Count'}
              </button>
            </div>

            {loadingPreview ? (
              <div className="py-8 text-center text-xs font-bold text-slate-400">
                Scanning matching sessions and student attendance records...
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-xl bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/60">
                    <p className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300">Sessions Matched</p>
                    <p className="text-2xl font-black text-[#F04438] mt-0.5">{sessionsCount}</p>
                    <p className="text-[10px] text-rose-700/80 dark:text-rose-300/80 mt-0.5">
                      Excel: {preview?.summary?.excelSessionsCount || 0} · Manual: {preview?.summary?.manualSessionsCount || 0}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/60">
                    <p className="text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">Student Records</p>
                    <p className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-0.5">{recordsCount}</p>
                    <p className="text-[10px] text-amber-800/80 dark:text-amber-300/80 mt-0.5">
                      P: {preview?.summary?.presentCount || 0} · A: {preview?.summary?.absentCount || 0} · L: {preview?.summary?.lateCount || 0}
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                    <p className="text-[10px] font-bold uppercase text-[#4E5969] dark:text-slate-400">Students Impacted</p>
                    <p className="text-2xl font-black text-[#1B1E28] dark:text-white mt-0.5">
                      {preview?.summary?.distinctStudentsCount || 0}
                    </p>
                    <p className="text-[10px] text-[#4E5969] dark:text-slate-400 mt-0.5">
                      Unique student records
                    </p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#F6F8FC] dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                    <p className="text-[10px] font-bold uppercase text-[#4E5969] dark:text-slate-400">Subjects Matched</p>
                    <p className="text-2xl font-black text-[#5B4BFF] dark:text-indigo-400 mt-0.5">
                      {preview?.summary?.subjectsCount || 0}
                    </p>
                    <p className="text-[10px] text-[#4E5969] dark:text-slate-400 mt-0.5">
                      {fromDate} → {toDate}
                    </p>
                  </div>
                </div>

                {sessionsCount === 0 ? (
                  <div className="py-6 px-4 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs font-bold text-[#4E5969] dark:text-slate-400">
                    No matching attendance sessions found for this exact College, Course, Branch, Batch, Semester, Section, and Date Range.
                    {preview?.availablePeriods && preview.availablePeriods.length > 0 && (
                      <span className="block text-[11px] text-[#5B4BFF] mt-1">
                        Tip: Click one of the Detected Ranges above to match uploaded dates automatically.
                      </span>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {preview?.subjectBreakdown && preview.subjectBreakdown.length > 0 && (
                      <div className="overflow-x-auto rounded-xl border border-[#E7EAF3] dark:border-slate-800 max-h-52">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="sticky top-0 bg-[#2D2575] text-white text-[10px] uppercase tracking-wider">
                            <tr>
                              <th className="py-2 px-3">Subject</th>
                              <th className="py-2 px-3">Source</th>
                              <th className="py-2 px-3">Section</th>
                              <th className="py-2 px-3 text-right">Sessions</th>
                              <th className="py-2 px-3 text-right">Records</th>
                              <th className="py-2 px-3 text-right">P / A</th>
                              <th className="py-2 px-3">Dates</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {preview.subjectBreakdown.map((row, idx) => (
                              <tr key={`${row.subject_id}-${row.session_type}-${idx}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                                <td className="py-2 px-3 font-bold text-[#1B1E28] dark:text-white">
                                  <span className="font-mono text-[#5B4BFF] mr-1.5">{row.subject_code}</span>
                                  {row.subject_name}
                                </td>
                                <td className="py-2 px-3">
                                  <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                                      row.session_type === 'EXCEL_IMPORT'
                                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                        : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                                    }`}
                                  >
                                    {row.session_type}
                                  </span>
                                </td>
                                <td className="py-2 px-3 font-mono">{row.section_label}</td>
                                <td className="py-2 px-3 text-right font-mono font-bold text-[#F04438]">{row.sessions_count}</td>
                                <td className="py-2 px-3 text-right font-mono font-bold">{row.records_count}</td>
                                <td className="py-2 px-3 text-right font-mono text-[11px] text-[#4E5969] dark:text-slate-400">
                                  {row.present_count} / {row.absent_count}
                                </td>
                                <td className="py-2 px-3 font-mono text-[11px] text-[#4E5969] dark:text-slate-400">
                                  {row.min_date === row.max_date ? row.min_date : `${row.min_date} → ${row.max_date}`}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {preview?.sampleSessions && preview.sampleSessions.length > 0 && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setShowSessionsDetail((p) => !p)}
                          className="text-[11px] font-bold text-[#5B4BFF] hover:underline cursor-pointer"
                        >
                          {showSessionsDetail
                            ? '▼ Hide Session Details'
                            : `▶ Inspect Latest Matched Sessions (${preview.sampleSessions.length} shown)`}
                        </button>
                        {showSessionsDetail && (
                          <div className="mt-2 overflow-x-auto rounded-xl border border-[#E7EAF3] dark:border-slate-800 max-h-44">
                            <table className="w-full text-left border-collapse text-[11px]">
                              <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-[#1B1E28] dark:text-slate-200 font-bold">
                                <tr>
                                  <th className="py-1.5 px-2.5">Date</th>
                                  <th className="py-1.5 px-2.5">Type</th>
                                  <th className="py-1.5 px-2.5">Subject</th>
                                  <th className="py-1.5 px-2.5">Sec</th>
                                  <th className="py-1.5 px-2.5">Topic / Batch Note</th>
                                  <th className="py-1.5 px-2.5 text-right">Records</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {preview.sampleSessions.map((sess) => (
                                  <tr key={sess.session_id}>
                                    <td className="py-1.5 px-2.5 font-mono whitespace-nowrap">{sess.session_date}</td>
                                    <td className="py-1.5 px-2.5 font-mono">{sess.session_type}</td>
                                    <td className="py-1.5 px-2.5 font-semibold">
                                      {sess.subject_code ? `${sess.subject_code} · ` : ''}
                                      {sess.subject_name}
                                    </td>
                                    <td className="py-1.5 px-2.5 font-mono">{sess.section_label}</td>
                                    <td className="py-1.5 px-2.5 text-[#4E5969] dark:text-slate-400 truncate max-w-[260px]">
                                      {sess.topic_covered || '—'}
                                    </td>
                                    <td className="py-1.5 px-2.5 text-right font-mono font-bold">{sess.records_count}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* Footer Safety Confirmation */}
        <div className="p-4 sm:p-5 bg-white dark:bg-slate-900 border-t border-[#E7EAF3] dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <label className="flex items-start sm:items-center gap-2.5 text-xs font-bold text-[#1B1E28] dark:text-slate-200 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={confirmChecked}
              disabled={sessionsCount === 0 || removing}
              onChange={(e) => setConfirmChecked(e.target.checked)}
              className="mt-0.5 sm:mt-0 w-4 h-4 rounded border-slate-300 text-[#F04438] focus:ring-[#F04438]"
            />
            <span>
              I confirm permanent removal of{' '}
              <span className="text-[#F04438] font-black">{sessionsCount} session(s)</span> and{' '}
              <span className="text-[#F04438] font-black">{recordsCount} record(s)</span> for{' '}
              <span className="font-black">{activeColName}</span> (Sem {selectedSemester}, {fromDate} → {toDate}).
            </span>
          </label>

          <div className="flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              disabled={removing}
              className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold text-[#4E5969] dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleConfirmRemove}
              disabled={!confirmChecked || sessionsCount === 0 || removing || loadingPreview}
              className="px-5 py-2 rounded-xl bg-[#F04438] hover:bg-[#d92d20] text-white text-xs font-black shadow-md shadow-rose-500/25 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-1.5 transition-all cursor-pointer"
            >
              <span>🗑️</span>
              <span>{removing ? 'Removing...' : 'Confirm & Remove Attendance'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
