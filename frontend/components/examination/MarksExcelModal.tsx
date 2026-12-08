'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { formatSubjectHeaderLabel } from '@/lib/subject-label';

interface MasterOption {
  id: string;
  code: string;
  name: string;
  raw?: any;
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
  subjects: Array<{ id: string; code: string; sub_addinfo?: string; name: string }>;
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

interface MarksExcelModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUploadSuccess?: (summary: any) => void;
}

const ALL_EXAMS = [
  { key: 'UT', label: '1. UT', desc: 'Unit Test', badge: 'bg-indigo-600' },
  { key: 'MID', label: '2. MID', desc: 'Mid Term', badge: 'bg-teal-600' },
  { key: 'PREU', label: '3. PREU', desc: 'Pre-University', badge: 'bg-amber-600' },
  { key: 'EXTU', label: '4. EXTU', desc: 'External Univ.', badge: 'bg-rose-600' },
];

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
  const [selectedExams, setSelectedExams] = useState<string[]>(['UT', 'MID']);
  const [examTotals, setExamTotals] = useState<Record<string, number>>({
    UT: 30,
    MID: 50,
    PREU: 100,
    EXTU: 100,
  });

  const [preview, setPreview] = useState<MarksPreviewData | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const toggleExam = (examKey: string) => {
    setSelectedExams((prev) => {
      if (prev.includes(examKey)) {
        if (prev.length === 1) return prev; // Keep at least 1 exam selected
        return prev.filter((k) => k !== examKey);
      }
      const next = [...prev, examKey];
      // Preserve canonical order UT, MID, PREU, EXTU
      return ALL_EXAMS.map((e) => e.key).filter((k) => next.includes(k));
    });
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
      const { slug, headers } = getAuth();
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
            const match = mapped.find((c) => c.id.toLowerCase() === slug.toLowerCase() || c.code.toLowerCase() === slug.toLowerCase()) || mapped[0];
            setSelectedCollege(match.id);
            return;
          }
        }
      } catch {}
      setCollegesList([{ id: slug, code: slug, name: slug.toUpperCase() }]);
      setSelectedCollege(slug);
    };
    init();
  }, [isOpen]);

  // 2. Load Courses
  useEffect(() => {
    if (!isOpen || !selectedCollege) return;
    const load = async () => {
      const { slug, headers } = getAuth(selectedCollege);
      let rows: any[] = [];
      const res = await fetch(`/api/v1/college-master/courses?tenant=${encodeURIComponent(slug)}`, { headers, cache: 'no-store' }).catch(() => null);
      if (res && res.ok) rows = extractArr(await res.json());
      if (rows.length === 0 && slug.toLowerCase().includes('srms')) {
        const sRes = await fetch(`/api/srms/courses?tenant=${encodeURIComponent(slug)}`, { headers, cache: 'no-store' }).catch(() => null);
        if (sRes && sRes.ok) rows = extractArr(await sRes.json());
      }
      const mapped = rows.map((c: any) => ({
        id: String(c.course_cd || c.code || c.id),
        code: String(c.course_cd || c.code || c.id),
        name: String(c.name || c.course_name || c.code),
        raw: c,
      }));
      setCoursesList(mapped);
      if (mapped.length > 0 && !mapped.some((m) => m.code === selectedCourse)) {
        setSelectedCourse(mapped[0].code);
      } else if (mapped.length === 0) {
        setSelectedCourse('');
      }
    };
    load();
  }, [isOpen, selectedCollege]);

  // 3. Load Branches
  useEffect(() => {
    if (!isOpen || !selectedCollege) return;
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
      if (mapped.length > 0) setSelectedBranch(mapped[0].id);
      else setSelectedBranch('');
    };
    load();
  }, [isOpen, selectedCollege, selectedCourse]);

  // 4. Load Batches (College -> Course -> Batches)
  useEffect(() => {
    if (!isOpen || !selectedCollege || !selectedCourse) return;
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
      if (mapped.length > 0) {
        if (!mapped.some((m) => m.code === selectedBatch)) setSelectedBatch(mapped[0].code);
      } else {
        setSelectedBatch('ALL');
      }
    };
    load();
  }, [isOpen, selectedCollege, selectedCourse]);

  // 5. Load Semesters
  useEffect(() => {
    if (!isOpen || !selectedCollege) return;
    const load = async () => {
      const { slug, headers } = getAuth(selectedCollege);
      const res = await fetch(`/api/v1/college-master/professionals?tenant=${encodeURIComponent(slug)}`, { headers, cache: 'no-store' }).catch(() => null);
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
            if (!mapped.some((m) => m.code === selectedSemester)) setSelectedSemester(mapped[0].code);
            return;
          }
        }
      }
      setSemestersList([1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({ id: String(n), code: String(n), name: `Semester ${n}` })));
    };
    load();
  }, [isOpen, selectedCollege, selectedCourse]);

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

  // 7. Fetch Live Preview
  const fetchPreview = useCallback(async () => {
    if (!isOpen || !selectedCollege || !selectedCourse) return;
    setLoadingPreview(true);
    try {
      const { slug, headers } = getAuth(selectedCollege);
      const colObj = collegesList.find((c) => c.id === selectedCollege);
      const qp = new URLSearchParams({
        tenant: slug,
        collegeCode: colObj?.code || slug,
        courseCd: selectedCourse,
        branchCd: selectedBranch,
        batchId: selectedBatch,
        semester: selectedSemester,
        section: selectedSection,
        exams: selectedExams.join(','),
        examTotals: JSON.stringify(examTotals),
      });
      const res = await fetch(`/api/v1/exams/excel-marks-preview?${qp.toString()}`, { headers, cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        setPreview(json?.data ?? json);
      }
    } catch {
      setPreview(null);
    } finally {
      setLoadingPreview(false);
    }
  }, [isOpen, selectedCollege, selectedCourse, selectedBranch, selectedBatch, selectedSemester, selectedSection, selectedExams, collegesList, getAuth]);

  useEffect(() => {
    fetchPreview();
  }, [fetchPreview]);

  // Download Excel Template
  const handleDownloadTemplate = async () => {
    setDownloading(true);
    setFeedback(null);
    try {
      const { slug, headers } = getAuth(selectedCollege);
      const colObj = collegesList.find((c) => c.id === selectedCollege);
      const qp = new URLSearchParams({
        tenant: slug,
        collegeCode: colObj?.code || slug,
        courseCd: selectedCourse,
        branchCd: selectedBranch,
        batchId: selectedBatch,
        semester: selectedSemester,
        section: selectedSection,
        exams: selectedExams.join(','),
        examTotals: JSON.stringify(examTotals),
      });
      const res = await fetch(`/api/v1/exams/excel-marks-template?${qp.toString()}`, { headers });
      if (!res.ok) throw new Error('Failed to generate Excel mark evaluation format.');
      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `FORMAT_MARKS_${selectedCourse || 'COURSE'}_SEM${selectedSemester}_${selectedExams.join('_')}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
      setFeedback({
        type: 'info',
        text: `Excel downloaded with [${selectedExams.join(', ')}] columns! Fill OBT M and Total M for each subject, then upload below.`,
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
          examTotals,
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

  const activeExams = preview?.examTypes || selectedExams;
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
                Select hierarchy &amp; exam types (UT, MID, PREU, EXTU), download template, fill OBT M &amp; Total M, and upload.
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

            {/* Dynamic Exam Type Checkboxes + Default Total Marks */}
            <div className="pt-3 border-t border-slate-200/80 dark:border-slate-700/60 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-[11px] font-black uppercase tracking-wider text-[#2D2575] dark:text-indigo-300">
                  Select Exam Columns &amp; Set Default Total Marks
                </span>
                <span className="text-[10px] font-semibold text-slate-500">
                  Total M is pre-filled automatically — you only need to enter OBT M in Excel!
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {ALL_EXAMS.map((ex) => {
                  const checked = selectedExams.includes(ex.key);
                  return (
                    <div
                      key={ex.key}
                      className={`rounded-xl border p-2.5 transition-all flex items-center justify-between gap-2 ${
                        checked
                          ? `${ex.badge} text-white border-transparent shadow-sm`
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <label className="inline-flex items-center gap-2 cursor-pointer select-none min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleExam(ex.key)}
                          className="accent-white w-4 h-4 cursor-pointer shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-black leading-tight">{ex.label}</div>
                          <div className={`text-[10px] font-semibold truncate ${checked ? 'text-white/80' : 'text-slate-400'}`}>
                            {ex.desc}
                          </div>
                        </div>
                      </label>
                      <div className="flex flex-col items-end shrink-0">
                        <span className={`text-[9px] font-bold uppercase ${checked ? 'text-white/85' : 'text-slate-400'}`}>
                          Total M
                        </span>
                        <input
                          type="number"
                          min={1}
                          max={1000}
                          value={examTotals[ex.key] ?? 100}
                          onChange={(e) => {
                            const val = Math.max(1, parseInt(e.target.value || '0', 10) || 1);
                            setExamTotals((prev) => ({ ...prev, [ex.key]: val }));
                          }}
                          className={`w-16 px-2 py-1 rounded-lg text-xs font-black text-center outline-none ${
                            checked
                              ? 'bg-white/20 text-white border border-white/30 focus:bg-white/30'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
                          }`}
                        />
                      </div>
                    </div>
                  );
                })}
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
                  {preview?.students?.length || 0} students • {preview?.subjects?.length || 0} subject(s) • [{selectedExams.join(', ')}] (OBT M | Total M)
                </p>
              </div>
              <button
                type="button"
                onClick={handleDownloadTemplate}
                disabled={downloading || !preview || preview.students.length === 0}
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
                Live Excel Mark Evaluation Preview ({preview?.students?.length || 0} Students • {preview?.subjects?.length || 0} Subjects • {activeExams.join(' / ')})
              </h4>
              {preview?.codes && (
                <span className="text-[11px] font-mono text-slate-500">
                  colg: {preview.codes.colg_cd} | course: {preview.codes.course_cd} | branch: {preview.codes.branch_cd} | batch: {preview.codes.batch_cd} | sem: {preview.codes.sem_cd} | sec: {preview.codes.sec_cd}
                </span>
              )}
            </div>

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
                        const headerColors = ['bg-[#F36C21]', 'bg-[#5B4BFF]', 'bg-teal-600', 'bg-sky-600', 'bg-violet-600', 'bg-pink-600'];
                        const bgCls = headerColors[idx % headerColors.length];
                        const topLabel = formatSubjectHeaderLabel(subj.name, subj.sub_addinfo, subj.code);
                        return (
                          <th
                            key={subj.id}
                            colSpan={activeExams.length * 2}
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
                    {/* Row 2: Exam Types (UT / MID / PREU / EXTU) */}
                    <tr>
                      {preview.subjects.map((subj) =>
                        activeExams.map((ex) => {
                          const exBg =
                            ex === 'UT'
                              ? 'bg-indigo-600'
                              : ex === 'MID'
                              ? 'bg-teal-600'
                              : ex === 'PREU'
                              ? 'bg-amber-600'
                              : 'bg-rose-600';
                          return (
                            <th key={`${subj.id}-${ex}`} colSpan={2} className={`py-1 px-2 border border-white/15 text-center font-black ${exBg}`}>
                              {ex}
                            </th>
                          );
                        }),
                      )}
                    </tr>
                    {/* Row 3: OBT M | Total M */}
                    <tr className="bg-[#231c5c]">
                      {preview.subjects.map((subj) =>
                        activeExams.map((ex) => (
                          <React.Fragment key={`${subj.id}-${ex}-sub`}>
                            <th className="py-1 px-2 border border-white/15 text-center whitespace-nowrap text-[10px]">OBT M</th>
                            <th className="py-1 px-2 border border-white/15 text-center whitespace-nowrap text-[10px]">Total M</th>
                          </React.Fragment>
                        )),
                      )}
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
                            activeExams.map((ex) => {
                              const rec = st.marks?.[subj.id]?.[ex];
                              const hasData = rec && rec.total > 0;
                              return (
                                <React.Fragment key={`${st.id}-${subj.id}-${ex}`}>
                                  <td className={`py-1.5 px-2 text-center border-l border-slate-100 dark:border-slate-800 font-mono ${hasData ? 'font-bold text-[#5B4BFF] dark:text-indigo-300' : 'text-slate-400'}`}>
                                    {hasData ? rec.obt : '-'}
                                  </td>
                                  <td className={`py-1.5 px-2 text-center font-mono ${hasData ? 'font-bold text-slate-700 dark:text-slate-200' : 'text-slate-500/80 dark:text-slate-400 font-semibold'}`}>
                                    {hasData ? rec.total : (examTotals[ex] ?? 100)}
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
