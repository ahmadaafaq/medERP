'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import Sidebar from '../Sidebar';
import Header from '../Header';
import FacultyReportsNav from '../FacultyReportsNav';
import { formatSubjectHeaderLabel } from '@/lib/subject-label';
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
  { key: 'PREU', label: 'PREU', title: 'Pre-University', pillBg: 'bg-amber-600' },
  { key: 'EXTU', label: 'EXTU', title: 'External Univ.', pillBg: 'bg-rose-600' },
];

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

export default function AssessmentMarksReportView({
  role,
  embedded = false,
}: AssessmentMarksReportViewProps) {
  const [report, setReport] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [exporting, setExporting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Filters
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

  // Student Detail Modal
  const [selectedStudent, setSelectedStudent] = useState<any>(null);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 250);
    return () => clearTimeout(t);
  }, [searchQuery]);

  const buildQueryParams = useCallback(() => {
    const slug = getTenantSlug();
    const qp = new URLSearchParams();
    if (slug) qp.set('tenant', slug);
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
    return { slug, qp };
  }, [courseCd, branchCd, batchId, semester, section, subjectId, selectedExams, debouncedSearch]);

  const getHeaders = (slug: string): Record<string, string> => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
    const headers: Record<string, string> = {};
    if (slug) headers['x-tenant-slug'] = slug;
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
  };

  const fetchReport = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const { slug, qp } = buildQueryParams();
    try {
      const res = await fetch(`${API_BASE}/exams/excel-marks-report?${qp.toString()}`, {
        headers: getHeaders(slug),
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(text || `Failed to load marks report (HTTP ${res.status})`);
      }
      const json = await res.json();
      const payload = json?.data !== undefined ? json.data : json;
      setReport(payload);
      setPage(1);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load assessment marks report.');
    } finally {
      setLoading(false);
    }
  }, [buildQueryParams]);

  useEffect(() => {
    fetchReport();
  }, [fetchReport]);

  const handleExportExcel = async () => {
    setExporting(true);
    const { slug, qp } = buildQueryParams();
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
      a.download = `MARKS_REPORT_${(report?.college?.code || slug || 'COLLEGE').toUpperCase()}_${role.toUpperCase()}.xlsx`;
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

  const toggleExam = (key: string) => {
    setSelectedExams((prev) => {
      if (prev.includes(key)) {
        if (prev.length === 1) return prev;
        return prev.filter((x) => x !== key);
      }
      const next = [...prev, key];
      return ALL_EXAM_KEYS.map((e) => e.key).filter((k) => next.includes(k));
    });
  };

  const resetFilters = () => {
    setCourseCd('ALL');
    setBranchCd('ALL');
    setBatchId('ALL');
    setSemester('ALL');
    setSection('ALL');
    setSubjectId('ALL');
    setSelectedExams(['UT', 'MID', 'PREU', 'EXTU']);
    setSearchQuery('');
  };

  const examTypes: string[] = report?.examTypes || ['UT', 'MID'];
  const subjects: any[] = report?.subjects || [];
  const students: any[] = report?.students || [];
  const studentSubjects: any[] = report?.studentSubjects || [];
  const subjectAnalytics: any[] = report?.subjectAnalytics || [];
  const filterOpts = report?.filterOptions || { courses: [], branches: [], batches: [], semesters: [], sections: [], subjects: [] };
  const kpis = report?.kpis || {};
  const isStudentView = Boolean(report?.studentView || role === 'student');

  const filteredBranches = useMemo(() => {
    const list = filterOpts.branches || [];
    if (courseCd === 'ALL') return list;
    return list.filter((b: any) => !b.course_cd || String(b.course_cd).toLowerCase() === courseCd.toLowerCase());
  }, [filterOpts.branches, courseCd]);

  const filteredSubjectOpts = useMemo(() => {
    const list = filterOpts.subjects || [];
    return list.filter((s: any) => {
      if (courseCd !== 'ALL' && s.course_cd && String(s.course_cd).toLowerCase() !== courseCd.toLowerCase()) return false;
      if (branchCd !== 'ALL' && s.branch_cd && String(s.branch_cd).toLowerCase() !== branchCd.toLowerCase()) return false;
      if (semester !== 'ALL' && s.sem_cd && String(s.sem_cd) !== semester) return false;
      return true;
    });
  }, [filterOpts.subjects, courseCd, branchCd, semester]);

  const totalPages = Math.max(1, Math.ceil(students.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedStudents = students.slice((safePage - 1) * pageSize, safePage * pageSize);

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

  const content = (
    <div className="space-y-5">
      {(role === 'admin' || role === 'faculty') && !embedded && (
        <FacultyReportsNav activeReport="marks" role={role} stats={{ theoryCount: kpis.totalEntries || 0 }} />
      )}

      {/* Hero Banner */}
      <div className="rounded-[22px] bg-gradient-to-r from-[#2D2575] via-[#3A3096] to-[#231C5C] text-white p-6 shadow-soft flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border inline-flex items-center gap-1 ${scopeBadgeStyle}`}>
              <ShieldCheck className="w-3 h-3" />
              {report?.scope?.label || `${role.toUpperCase()} Marks Scope`}
            </span>
            <span className="text-[11px] font-mono text-white/75 truncate">{collegeLabel}</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight">
            {isStudentView
              ? 'My Internal & University Marks Report (UT / MID / PREU / EXTU)'
              : 'Exam Marks Evaluation Report (UT / MID / PREU / EXTU)'}
          </h1>
          <p className="text-xs text-white/80 max-w-2xl">
            {role === 'admin' && 'Institution-wide marks ledger across all courses, departments, batches, semesters, and fed exam columns.'}
            {role === 'clerk' && 'Verify fed UT / MID / PREU / EXTU marks across the college and export formatted Excel sheets.'}
            {role === 'hod' && 'Consolidated subject-wise and student-wise report scoped to all courses and branches in your department.'}
            {role === 'faculty' && 'Department and assigned-subject marks overview with exam averages and student performance scorecards.'}
            {role === 'student' && 'Your official subject-wise UT, Mid-Term, Pre-University, and External examination marks.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {(role === 'admin' || role === 'clerk') && (
            <Link
              href={role === 'clerk' ? '/dashboard/clerk/assessment' : '/dashboard/admin/assessment-marks'}
              className="px-3.5 py-2.5 rounded-xl bg-[#F36C21] hover:bg-[#dc5b14] text-white text-xs font-black transition shadow-md inline-flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              Feed / Upload Marks
            </Link>
          )}
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exporting || loading}
            className="px-3.5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-black transition shadow-md inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {exporting ? 'Exporting...' : 'Download Excel'}
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-3.5 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold border border-white/20 transition inline-flex items-center gap-1.5 cursor-pointer print:hidden"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
          <button
            type="button"
            onClick={fetchReport}
            className="px-3 py-2.5 rounded-xl bg-[#5B4BFF] hover:bg-[#4938f0] text-white text-xs font-bold transition inline-flex items-center gap-1.5 cursor-pointer print:hidden"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Warning Banner (e.g. unlinked HOD or faculty profile) */}
      {report?.scope?.warning && (
        <div className="p-4 rounded-[18px] bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200 text-xs font-bold">
          {report.scope.warning}
        </div>
      )}

      {errorMsg && (
        <div className="p-4 rounded-[18px] bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200 text-xs font-bold">
          {errorMsg}
        </div>
      )}

      {/* Student Identity Strip */}
      {isStudentView && report?.studentInfo && (
        <div className="p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6 text-xs">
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
        </div>
      )}

      {/* KPI Cards */}
      <div className={`grid gap-4 ${isStudentView ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-2 lg:grid-cols-5'}`}>
        {!isStudentView && (
          <div className="p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Students Fed</span>
              <Users className="w-4 h-4 text-[#5B4BFF]" />
            </div>
            <p className="text-2xl font-black text-[#1B1E28] dark:text-white mt-1.5">{kpis.totalStudents ?? 0}</p>
          </div>
        )}

        <div className="p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Subjects Covered</span>
            <BookOpen className="w-4 h-4 text-[#F36C21]" />
          </div>
          <p className="text-2xl font-black text-[#1B1E28] dark:text-white mt-1.5">{kpis.subjectsEvaluated ?? 0}</p>
        </div>

        <div className="p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Exam Mark Entries</span>
            <CheckCircle2 className="w-4 h-4 text-teal-600" />
          </div>
          <p className="text-2xl font-black text-[#1B1E28] dark:text-white mt-1.5">{kpis.totalEntries ?? 0}</p>
        </div>

        <div className="p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              {isStudentView ? 'My Overall %' : 'Average Score'}
            </span>
            <TrendingUp className="w-4 h-4 text-[#5B4BFF]" />
          </div>
          <p className="text-2xl font-black text-[#5B4BFF] dark:text-indigo-400 mt-1.5">
            {kpis.avgPct !== null && kpis.avgPct !== undefined ? `${kpis.avgPct}%` : '-'}
          </p>
        </div>

        <div className="p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Pass Rate (≥40%)</span>
            <Award className="w-4 h-4 text-[#00C48C]" />
          </div>
          <p className="text-2xl font-black text-[#00C48C] mt-1.5">{kpis.passRate || '0%'}</p>
        </div>
      </div>

      {/* Filters Card */}
      <div className="p-5 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft space-y-4 print:hidden">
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
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Course</label>
              <select
                value={courseCd}
                onChange={(e) => {
                  setCourseCd(e.target.value);
                  setBranchCd('ALL');
                  setSubjectId('ALL');
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
              >
                <option value="ALL">All Allowed Courses</option>
                {(filterOpts.courses || []).map((c: any) => (
                  <option key={c.code} value={c.code}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Branch / Dept</label>
              <select
                value={branchCd}
                onChange={(e) => {
                  setBranchCd(e.target.value);
                  setSubjectId('ALL');
                }}
                className="w-full px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
              >
                <option value="ALL">All Allowed Branches</option>
                {filteredBranches.map((b: any) => (
                  <option key={`${b.course_cd}-${b.code}`} value={b.code}>
                    {b.name} ({b.code})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Batch</label>
              <select
                value={batchId}
                onChange={(e) => setBatchId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
              >
                <option value="ALL">All Batches</option>
                {(filterOpts.batches || []).map((b: string) => (
                  <option key={b} value={b}>Batch {b}</option>
                ))}
              </select>
            </div>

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
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Subject</label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
              >
                <option value="ALL">All Subjects</option>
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

            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-400 mb-1">Search Student / Roll</label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Name, roll no, code..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
                />
              </div>
            </div>
          </div>
        ) : (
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
        )}

        {/* Exam Filter Pills */}
        <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-[#E7EAF3] dark:border-slate-800">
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

      {/* DATA SECTION */}
      {loading ? (
        <div className="p-14 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 text-center space-y-2 shadow-soft">
          <div className="w-8 h-8 border-2 border-[#5B4BFF] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-bold text-slate-500">Loading role-scoped examination marks report...</p>
        </div>
      ) : isStudentView ? (
        /* ─── STUDENT OWN MARKS LEDGER ─── */
        <div className="p-6 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft space-y-4">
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
            <div className="overflow-x-auto rounded-2xl border border-[#E7EAF3] dark:border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[#2D2575] text-white">
                  <tr>
                    <th className="py-3 px-4 font-bold uppercase text-[10px]">Subject Code</th>
                    <th className="py-3 px-4 font-bold uppercase text-[10px]">Subject Name</th>
                    <th className="py-3 px-4 text-center font-bold uppercase text-[10px]">Sem</th>
                    {examTypes.map((ex) => (
                      <th key={ex} className="py-3 px-4 text-center font-black uppercase text-[10px] border-l border-white/15">
                        {ex} (Obt / Max)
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
        <div className="p-6 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E7EAF3] dark:border-slate-800 pb-3">
            <div className="flex items-center gap-2">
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
              <div className="overflow-x-auto rounded-2xl border border-[#E7EAF3] dark:border-slate-800">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="sticky top-0 z-10 bg-[#2D2575] text-white">
                    <tr>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15">sl_no</th>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15">reg_no</th>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15">roll_no</th>
                      <th rowSpan={3} className="py-2 px-2.5 border border-white/15 min-w-[160px]">student_name</th>
                      <th rowSpan={3} className="py-2 px-2 border border-white/15">course_cd</th>
                      <th rowSpan={3} className="py-2 px-2 border border-white/15">branch_cd</th>
                      <th rowSpan={3} className="py-2 px-2 border border-white/15">batch_cd</th>
                      <th rowSpan={3} className="py-2 px-2 border border-white/15">sem_cd</th>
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
                        examTypes.map((ex) => {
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
                          <td className="py-2 px-2.5 font-bold text-[#1B1E28] dark:text-white">{st.student_name}</td>
                          <td className="py-2 px-2 font-mono text-slate-500">{st.course_cd}</td>
                          <td className="py-2 px-2 font-mono text-slate-500">{st.branch_cd}</td>
                          <td className="py-2 px-2 font-mono text-slate-500">{st.batch_cd}</td>
                          <td className="py-2 px-2 font-mono text-slate-500">{st.sem_cd}</td>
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
                <div className="flex items-center justify-between pt-2 text-xs font-bold text-slate-500">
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
            <div className="overflow-x-auto rounded-2xl border border-[#E7EAF3] dark:border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[#2D2575] text-white">
                  <tr>
                    <th className="py-3 px-4 uppercase text-[10px] font-bold">Subject Code</th>
                    <th className="py-3 px-4 uppercase text-[10px] font-bold">Subject Name</th>
                    <th className="py-3 px-4 text-center uppercase text-[10px] font-bold">Course / Branch / Sem</th>
                    <th className="py-3 px-4 text-center uppercase text-[10px] font-bold">Students</th>
                    {examTypes.map((ex) => (
                      <th key={ex} className="py-3 px-3 text-center uppercase text-[10px] font-bold border-l border-white/15">
                        {ex} Avg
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
                        <td className="py-3 px-4 text-center font-mono text-[11px] text-slate-500">
                          {sa.course_cd || '-'} / {sa.branch_cd || '-'} / Sem {sa.sem_cd || '-'}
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
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
          onClick={() => setSelectedStudent(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 rounded-[24px] shadow-2xl w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-[#2D2575] text-white flex items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-mono uppercase tracking-widest text-white/75">
                  Reg No: {selectedStudent.reg_no || selectedStudent.registration_no || '-'} • Roll No:{' '}
                  {(selectedStudent.university_roll_no !== undefined ? selectedStudent.university_roll_no : selectedStudent.roll_no) || '-'} • Course{' '}
                  {selectedStudent.course_cd} • Sem {selectedStudent.sem_cd}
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
                        <th key={ex} className="py-2.5 px-3 text-center">{ex}</th>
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

  if (embedded) return content;

  const sidebarRole = role as 'admin' | 'clerk' | 'hod' | 'faculty' | 'student';
  return (
    <div className="flex min-h-screen bg-[#F6F8FC] dark:bg-slate-950 text-[#1B1E28] dark:text-slate-100 font-sans">
      <Sidebar role={sidebarRole} />
      <div className="flex-1 flex flex-col min-w-0">
        <Header title="Exam Marks Evaluation Report" />
        <main className="p-4 sm:p-6 md:p-8 flex-1 max-w-7xl mx-auto w-full overflow-x-hidden">
          {content}
        </main>
      </div>
    </div>
  );
}
