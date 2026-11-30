'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  BarChart3,
  Award,
  Users,
  CalendarCheck2,
  AlertTriangle,
  Layers,
  Filter,
  ArrowUpRight,
  CheckCircle2,
  BookOpen,
} from 'lucide-react';

interface HodAnalyticsResponse {
  success: boolean;
  mode: 'OVERALL' | 'SEPARATE';
  selectedCourseKey: string;
  hasMultipleCourses: boolean;
  warning?: string;
  linkedCourses: Array<{
    key: string;
    label: string;
    course_cd: string;
    course_name: string;
    branch_cd: string;
    branch_name: string;
    isPrimaryHodLink: boolean;
    marks: {
      studentsEvaluated: number;
      avgPct: number | null;
      highestPct: number | null;
      lowestPct: number | null;
      passRate: number;
      distinctionCount: number;
      examAvg: Record<string, number>;
      champion: { student_name: string; roll_no: string; overall_pct: number } | null;
      toppers: Array<{ rank: number; student_name: string; roll_no: string; overall_pct: number }>;
    };
    attendance: {
      sessionsConducted: number;
      totalRecords: number;
      avgPct: number | null;
      studentsTracked: number;
      below75Count: number;
      above75Count: number;
    };
  }>;
  kpis: {
    linkedCourseCount: number;
    totalStudentsEvaluated: number;
    marksAvgPct: number | null;
    marksHighestPct: number | null;
    marksPassRate: number;
    sessionsConducted: number;
    attendanceAvgPct: number | null;
    below75Count: number;
  };
  examBenchmarks: Array<{
    examType: string;
    studentsCount: number;
    avgPct: number;
    highestPct: number;
    passRate: number;
  }>;
  toppers: Array<{
    rank: number;
    id: string;
    roll_no: string;
    student_name: string;
    course_cd: string;
    branch_cd: string;
    overall_pct: number;
    grade?: string;
  }>;
  subjectBreakdown: Array<{
    subject_id: string;
    subject_code: string;
    subject_name: string;
    course_branch: string;
    sem_cd: string;
    studentsEvaluated: number;
    marksAvgPct: number | null;
    marksHighestPct: number | null;
    marksPassRate: number | null;
    sessionsConducted: number;
    attendanceAvgPct: number | null;
  }>;
  attendanceTrend: Array<{
    month: string;
    label: string;
    sessions: number;
    attendancePct: number;
  }>;
  lowAttendanceAlerts: Array<{
    id: string;
    roll_no: string;
    name: string;
    course_branch: string;
    present: number;
    total: number;
    attendancePct: number;
  }>;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

function buildAuthHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const token = localStorage.getItem('token') || '';
  let slug =
    localStorage.getItem('tenantSlug') ||
    localStorage.getItem('selectedTenant') ||
    localStorage.getItem('institutionSlug') ||
    '';
  let userId = localStorage.getItem('userId') || '';
  let empId = localStorage.getItem('emp_id') || '';
  try {
    const raw = localStorage.getItem('user');
    if (raw) {
      const u = JSON.parse(raw);
      slug = slug || u.tenantSlug || u.firm_slug || '';
      userId = userId || u.id || u.sub || '';
      empId = empId || u.emp_id || u.empId || '';
    }
  } catch {}
  slug = slug.replace(/^tenant_/, '').replace(/^tenant-/, '').trim();
  const h: Record<string, string> = {};
  if (token) h.Authorization = `Bearer ${token}`;
  if (slug) {
    h['x-tenant-slug'] = slug;
    h['x-tenant'] = slug;
  }
  if (userId) h['x-user-id'] = userId;
  if (empId) h['x-emp-id'] = empId;
  return h;
}

function PctBadge({ value, threshold = 75 }: { value: number | null | undefined; threshold?: number }) {
  if (value === null || value === undefined) {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-400">
        N/A
      </span>
    );
  }
  const color =
    value >= threshold
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
      : value >= 60
      ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
      : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-black border ${color}`}>
      {value.toFixed(1)}%
    </span>
  );
}

export default function HodCoursePerformanceAnalytics() {
  const [data, setData] = useState<HodAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [selectedCourseBranch, setSelectedCourseBranch] = useState<string>('ALL');
  const [examType, setExamType] = useState<string>('ALL');
  const [semester, setSemester] = useState<string>('ALL');
  const [activeTab, setActiveTab] = useState<'CHARTS' | 'SUBJECTS' | 'SHORTAGE'>('CHARTS');

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const headers = buildAuthHeaders();
      const params = new URLSearchParams();
      if (selectedCourseBranch && selectedCourseBranch !== 'ALL') params.set('courseBranch', selectedCourseBranch);
      if (examType && examType !== 'ALL') params.set('examType', examType);
      if (semester && semester !== 'ALL') params.set('semester', semester);
      if (headers['x-tenant-slug']) params.set('tenant', headers['x-tenant-slug']);

      const res = await fetch(`${API_BASE}/exams/hod-analytics?${params.toString()}`, {
        headers,
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.message || 'Unable to load HOD analytics');
      }
      setData(json);
    } catch (e: any) {
      setError(e?.message || 'Failed to load HOD analytics');
    } finally {
      setLoading(false);
    }
  }, [selectedCourseBranch, examType, semester]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const linkedCourses = data?.linkedCourses || [];
  const hasMultiple = Boolean(data?.hasMultipleCourses && linkedCourses.length > 1);
  const isOverall = selectedCourseBranch === 'ALL';
  const activeCourseObj = !isOverall
    ? linkedCourses.find((c) => c.key === selectedCourseBranch) || null
    : null;

  return (
    <section className="rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft overflow-hidden">
      {/* Header Strip */}
      <div className="p-5 sm:p-6 bg-gradient-to-r from-[#2D2575] via-[#3A2F96] to-[#5B4BFF] text-white flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 border border-white/20 text-[11px] font-black uppercase tracking-wider">
              <BarChart3 className="w-3.5 h-3.5 text-[#00C48C]" />
              HOD Course &amp; Branch Analytics
            </span>
            {data?.kpis && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F36C21]/90 text-white text-[11px] font-bold">
                <Layers className="w-3 h-3" />
                {data.kpis.linkedCourseCount} Linked Course{data.kpis.linkedCourseCount === 1 ? '' : 's'}
              </span>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight">
            {activeCourseObj ? activeCourseObj.label : 'Departmental Marks & Attendance Intelligence'}
          </h2>
          <p className="text-xs sm:text-sm text-white/80">
            {hasMultiple
              ? isOverall
                ? 'Comparing overall exam marks and student attendance side-by-side across all linked courses & branches.'
                : `Focused course performance & attendance view for ${activeCourseObj?.label || selectedCourseBranch}.`
              : 'Live exam scores (UT / MID / PREU / EXTU), attendance health, toppers, and subject-wise insights.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dashboard/hod/marks-report"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-[#2D2575] hover:bg-slate-100 text-xs font-black shadow-sm transition-all"
          >
            <span>Detailed Marks Report</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Mode Switcher (Overall Comparison vs Separate Course-Branch) & Exam/Sem Filters */}
      <div className="p-4 sm:px-6 bg-[#F6F8FC] dark:bg-slate-950/60 border-b border-[#E7EAF3] dark:border-slate-800 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        {/* Course / Branch Selector */}
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[11px] font-extrabold uppercase tracking-wider text-[#4E5969] dark:text-slate-400 mr-1 flex items-center gap-1">
            <Layers className="w-3.5 h-3.5 text-[#5B4BFF]" />
            Scope:
          </span>
          {hasMultiple && (
            <button
              type="button"
              onClick={() => setSelectedCourseBranch('ALL')}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer ${
                selectedCourseBranch === 'ALL'
                  ? 'bg-[#5B4BFF] text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-[#4E5969] dark:text-slate-300 border border-[#E7EAF3] dark:border-slate-700 hover:border-[#5B4BFF]'
              }`}
            >
              Overall Comparison ({linkedCourses.length})
            </button>
          )}
          {linkedCourses.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setSelectedCourseBranch(c.key)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                selectedCourseBranch === c.key
                  ? 'bg-[#2D2575] text-white shadow-sm ring-2 ring-[#5B4BFF]/30'
                  : 'bg-white dark:bg-slate-900 text-[#4E5969] dark:text-slate-300 border border-[#E7EAF3] dark:border-slate-700 hover:border-[#5B4BFF]'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        {/* Exam & Semester Filters */}
        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-1 rounded-xl border border-[#E7EAF3] dark:border-slate-700">
            <Filter className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-0.5" />
            {['ALL', 'UT', 'MID', 'PREU', 'EXTU'].map((ex) => (
              <button
                key={ex}
                type="button"
                onClick={() => setExamType(ex)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-black transition-all cursor-pointer ${
                  examType === ex
                    ? 'bg-[#F36C21] text-white'
                    : 'text-[#4E5969] dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {ex === 'ALL' ? 'All Exams' : ex}
              </button>
            ))}
          </div>

          <select
            value={semester}
            onChange={(e) => setSemester(e.target.value)}
            aria-label="Filter by semester"
            className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white dark:bg-slate-900 text-[#1B1E28] dark:text-white border border-[#E7EAF3] dark:border-slate-700 focus:outline-none focus:ring-2 focus:ring-[#5B4BFF]"
          >
            <option value="ALL">All Semesters</option>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
              <option key={s} value={String(s)}>
                Semester {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Warning banner if unlinked */}
      {data?.warning && (
        <div className="m-5 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 flex items-center gap-3 text-amber-800 dark:text-amber-200 text-xs font-semibold">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{data.warning}</span>
        </div>
      )}

      {error && (
        <div className="m-5 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="p-6 space-y-4">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-2xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
          <div className="h-64 rounded-2xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        </div>
      ) : (
        <div className="p-5 sm:p-6 space-y-6">
          {/* 4-Card KPI Strip (Marks + Attendance Combined) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/60 border border-[#E7EAF3] dark:border-slate-800">
              <div className="flex items-center justify-between text-xs font-bold text-[#4E5969] dark:text-slate-400">
                <span>Marks Average</span>
                <BarChart3 className="w-4 h-4 text-[#5B4BFF]" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black text-[#1B1E28] dark:text-white">
                  {data?.kpis?.marksAvgPct !== null && data?.kpis?.marksAvgPct !== undefined
                    ? `${data.kpis.marksAvgPct}%`
                    : '--'}
                </span>
                <span className="text-[11px] font-bold text-[#5B4BFF]">
                  Peak: {data?.kpis?.marksHighestPct !== null && data?.kpis?.marksHighestPct !== undefined ? `${data.kpis.marksHighestPct}%` : '--'}
                </span>
              </div>
              <p className="text-[11px] text-[#4E5969] dark:text-slate-400 mt-1">
                {data?.kpis?.totalStudentsEvaluated || 0} evaluated students
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/60 border border-[#E7EAF3] dark:border-slate-800">
              <div className="flex items-center justify-between text-xs font-bold text-[#4E5969] dark:text-slate-400">
                <span>Exam Pass Rate</span>
                <CheckCircle2 className="w-4 h-4 text-[#00C48C]" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black text-[#1B1E28] dark:text-white">
                  {data?.kpis?.totalStudentsEvaluated ? `${data.kpis.marksPassRate}%` : '--'}
                </span>
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                  (&ge;40% score)
                </span>
              </div>
              <p className="text-[11px] text-[#4E5969] dark:text-slate-400 mt-1">
                {data?.toppers?.[0] ? `Topper: ${data.toppers[0].student_name} (${data.toppers[0].overall_pct}%)` : 'No evaluated marks yet'}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/60 border border-[#E7EAF3] dark:border-slate-800">
              <div className="flex items-center justify-between text-xs font-bold text-[#4E5969] dark:text-slate-400">
                <span>Attendance Standing</span>
                <CalendarCheck2 className="w-4 h-4 text-[#00C48C]" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black text-[#1B1E28] dark:text-white">
                  {data?.kpis?.attendanceAvgPct !== null && data?.kpis?.attendanceAvgPct !== undefined
                    ? `${data.kpis.attendanceAvgPct}%`
                    : '--'}
                </span>
                <span className="text-[11px] font-bold text-[#00C48C]">
                  {data?.kpis?.sessionsConducted || 0} Classes
                </span>
              </div>
              <p className="text-[11px] text-[#4E5969] dark:text-slate-400 mt-1">
                Live class attendance across active subjects
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/60 border border-[#E7EAF3] dark:border-slate-800">
              <div className="flex items-center justify-between text-xs font-bold text-[#4E5969] dark:text-slate-400">
                <span>Attendance Shortage (&lt;75%)</span>
                <AlertTriangle className="w-4 h-4 text-[#F36C21]" />
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black text-[#1B1E28] dark:text-white">
                  {data?.kpis?.below75Count ?? 0}
                </span>
                <span className="text-[11px] font-bold text-[#F36C21]">
                  Students Flagged
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('SHORTAGE')}
                className="text-[11px] font-bold text-[#5B4BFF] hover:underline mt-1 cursor-pointer"
              >
                Inspect shortage roster &rarr;
              </button>
            </div>
          </div>

          {/* Sub-Tabs for Clean Analytical Exploration */}
          <div className="flex items-center gap-2 border-b border-[#E7EAF3] dark:border-slate-800 pb-3 flex-wrap">
            <button
              type="button"
              onClick={() => setActiveTab('CHARTS')}
              className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
                activeTab === 'CHARTS'
                  ? 'bg-[#2D2575] text-white'
                  : 'bg-[#F6F8FC] dark:bg-slate-800 text-[#4E5969] dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {hasMultiple && isOverall ? 'Course Comparison & Toppers' : 'Graphical Performance & Toppers'}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('SUBJECTS')}
              className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'SUBJECTS'
                  ? 'bg-[#2D2575] text-white'
                  : 'bg-[#F6F8FC] dark:bg-slate-800 text-[#4E5969] dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Subject Marks + Attendance ({data?.subjectBreakdown?.length || 0})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('SHORTAGE')}
              className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'SHORTAGE'
                  ? 'bg-[#F36C21] text-white'
                  : 'bg-[#F6F8FC] dark:bg-slate-800 text-[#4E5969] dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              <span>Attendance Shortage &lt;75% ({data?.lowAttendanceAlerts?.length || 0})</span>
            </button>
          </div>

          {/* TAB 1: CHARTS & LEADERBOARD */}
          {activeTab === 'CHARTS' && (
            <div className="space-y-6">
              {/* Multi-Course Comparison Graph + Table when multiple courses linked in Overall mode */}
              {hasMultiple && isOverall && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-7 p-5 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/50 border border-[#E7EAF3] dark:border-slate-800 space-y-4">
                    <div className="flex items-center justify-between flex-wrap gap-2">
                      <div>
                        <h3 className="text-sm font-black text-[#1B1E28] dark:text-white">
                          Overall Course-Branch Comparison: Marks vs Attendance
                        </h3>
                        <p className="text-[11px] text-[#4E5969] dark:text-slate-400">
                          Click any course bar/row below to drill into its separate performance report.
                        </p>
                      </div>
                      <div className="flex items-center gap-3 text-[11px] font-bold">
                        <span className="flex items-center gap-1.5 text-[#1B1E28] dark:text-slate-200">
                          <span className="w-2.5 h-2.5 rounded-sm bg-[#5B4BFF]" /> Marks Avg %
                        </span>
                        <span className="flex items-center gap-1.5 text-[#1B1E28] dark:text-slate-200">
                          <span className="w-2.5 h-2.5 rounded-sm bg-[#00C48C]" /> Attendance %
                        </span>
                      </div>
                    </div>

                    {/* SVG Grouped Vertical Bar Chart */}
                    <div className="overflow-x-auto">
                      <svg
                        viewBox={`0 0 ${Math.max(460, linkedCourses.length * 115)} 225`}
                        className="w-full min-w-[420px] h-56"
                      >
                        {[0, 25, 50, 75, 100].map((tick) => {
                          const y = 180 - (tick / 100) * 145;
                          return (
                            <g key={tick}>
                              <line
                                x1={38}
                                y1={y}
                                x2={Math.max(440, linkedCourses.length * 115 - 12)}
                                y2={y}
                                stroke={tick === 75 ? '#F36C21' : '#CBD5E1'}
                                strokeDasharray={tick === 75 ? '4 4' : '2 3'}
                                strokeOpacity={tick === 75 ? 0.75 : 0.45}
                                strokeWidth={1}
                              />
                              <text x={4} y={y + 4} fontSize={10} fill="#64748B" fontWeight={700}>
                                {tick}%
                              </text>
                            </g>
                          );
                        })}

                        {linkedCourses.map((c, idx) => {
                          const cx = 56 + idx * 110;
                          const mPct = c.marks.avgPct ?? 0;
                          const aPct = c.attendance.avgPct ?? 0;
                          const mH = (mPct / 100) * 145;
                          const aH = (aPct / 100) * 145;
                          const shortLabel =
                            c.branch_cd && c.branch_cd !== c.course_cd
                              ? `${c.course_cd}/${c.branch_cd}`.slice(0, 14)
                              : c.course_cd.slice(0, 14);
                          return (
                            <g
                              key={c.key}
                              className="cursor-pointer group"
                              onClick={() => setSelectedCourseBranch(c.key)}
                            >
                              {/* Marks Bar */}
                              <rect
                                x={cx}
                                y={180 - mH}
                                width={26}
                                height={Math.max(mH, 2)}
                                rx={5}
                                fill="#5B4BFF"
                                className="opacity-90 group-hover:opacity-100 transition-opacity"
                              />
                              <text
                                x={cx + 13}
                                y={175 - mH}
                                textAnchor="middle"
                                fontSize={10}
                                fontWeight={800}
                                fill="#5B4BFF"
                              >
                                {c.marks.avgPct !== null ? `${mPct}%` : '--'}
                              </text>

                              {/* Attendance Bar */}
                              <rect
                                x={cx + 30}
                                y={180 - aH}
                                width={26}
                                height={Math.max(aH, 2)}
                                rx={5}
                                fill="#00C48C"
                                className="opacity-90 group-hover:opacity-100 transition-opacity"
                              />
                              <text
                                x={cx + 43}
                                y={175 - aH}
                                textAnchor="middle"
                                fontSize={10}
                                fontWeight={800}
                                fill="#00C48C"
                              >
                                {c.attendance.avgPct !== null ? `${aPct}%` : '--'}
                              </text>

                              <text
                                x={cx + 28}
                                y={200}
                                textAnchor="middle"
                                fontSize={10}
                                fontWeight={800}
                                fill="#475569"
                              >
                                {shortLabel}
                              </text>
                              <text
                                x={cx + 28}
                                y={214}
                                textAnchor="middle"
                                fontSize={9}
                                fontWeight={600}
                                fill="#94A3B8"
                              >
                                {c.marks.studentsEvaluated} Eval · {c.attendance.sessionsConducted} Cls
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  </div>

                  {/* Course-by-Course Summary Matrix */}
                  <div className="lg:col-span-5 p-5 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/50 border border-[#E7EAF3] dark:border-slate-800 space-y-3">
                    <h3 className="text-sm font-black text-[#1B1E28] dark:text-white">
                      Linked Course Scorecard
                    </h3>
                    <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
                      {linkedCourses.map((c) => (
                        <button
                          key={c.key}
                          type="button"
                          onClick={() => setSelectedCourseBranch(c.key)}
                          className="w-full text-left p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-700 hover:border-[#5B4BFF] transition-all cursor-pointer"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-black text-[#1B1E28] dark:text-white truncate">
                              {c.label}
                            </span>
                            <span className="text-[10px] font-bold text-[#5B4BFF] shrink-0">
                              View Separate &rarr;
                            </span>
                          </div>
                          <div className="mt-2 grid grid-cols-3 gap-2 text-[11px]">
                            <div>
                              <span className="text-[#4E5969] dark:text-slate-400 block text-[10px]">Marks Avg</span>
                              <PctBadge value={c.marks.avgPct} threshold={60} />
                            </div>
                            <div>
                              <span className="text-[#4E5969] dark:text-slate-400 block text-[10px]">Attendance</span>
                              <PctBadge value={c.attendance.avgPct} threshold={75} />
                            </div>
                            <div>
                              <span className="text-[#4E5969] dark:text-slate-400 block text-[10px]">Shortage</span>
                              <span className="font-black text-[#F36C21]">
                                {c.attendance.below75Count} (&lt;75%)
                              </span>
                            </div>
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Exam Progression + Attendance Trend + Course Toppers */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left: Exam Progression (UT/MID/PREU/EXTU) & Monthly Attendance Trend */}
                <div className="lg:col-span-6 p-5 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/50 border border-[#E7EAF3] dark:border-slate-800 space-y-5">
                  <div>
                    <h3 className="text-sm font-black text-[#1B1E28] dark:text-white">
                      Exam Cycle Benchmarks (UT &rarr; MID &rarr; PREU &rarr; EXTU)
                    </h3>
                    {data?.examBenchmarks && data.examBenchmarks.length > 0 ? (
                      <div className="mt-3 space-y-3">
                        {data.examBenchmarks.map((ex) => (
                          <div key={ex.examType} className="space-y-1">
                            <div className="flex items-center justify-between text-xs font-bold">
                              <span className="text-[#1B1E28] dark:text-white">
                                {ex.examType} <span className="text-[10px] text-slate-400">({ex.studentsCount} students)</span>
                              </span>
                              <span className="text-[#5B4BFF]">
                                Avg {ex.avgPct}% &middot; Peak {ex.highestPct}% &middot; Pass {ex.passRate}%
                              </span>
                            </div>
                            <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden relative">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-[#5B4BFF] to-[#7867FF]"
                                style={{ width: `${Math.min(100, Math.max(2, ex.avgPct))}%` }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-slate-400 italic">
                        No UT/MID/PREU/EXTU marks fed for the selected scope yet.
                      </p>
                    )}
                  </div>

                  {/* Monthly Attendance Trend SVG */}
                  <div className="pt-3 border-t border-[#E7EAF3] dark:border-slate-700">
                    <h3 className="text-sm font-black text-[#1B1E28] dark:text-white">
                      Monthly Attendance Trend
                    </h3>
                    {data?.attendanceTrend && data.attendanceTrend.length > 0 ? (
                      <div className="mt-3 space-y-2">
                        {data.attendanceTrend.map((m) => (
                          <div key={m.month} className="flex items-center gap-3 text-xs">
                            <span className="w-16 font-bold text-[#4E5969] dark:text-slate-300 shrink-0">{m.label}</span>
                            <div className="flex-1 h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                              <div
                                className="h-full rounded-full transition-all"
                                style={{
                                  width: `${Math.min(100, Math.max(2, m.attendancePct))}%`,
                                  backgroundColor: m.attendancePct >= 75 ? '#00C48C' : '#F36C21',
                                }}
                              />
                            </div>
                            <span className="w-14 text-right font-black text-[#1B1E28] dark:text-white">{m.attendancePct}%</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-slate-400 italic">
                        No attendance sessions recorded for this course-branch yet.
                      </p>
                    )}
                  </div>
                </div>

                {/* Right: Course Toppers Leaderboard */}
                <div className="lg:col-span-6 p-5 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/50 border border-[#E7EAF3] dark:border-slate-800 space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-black text-[#1B1E28] dark:text-white flex items-center gap-1.5">
                      <Award className="w-4 h-4 text-[#F36C21]" />
                      <span>{activeCourseObj ? `${activeCourseObj.course_cd} Toppers` : 'Top Performers (Linked Courses)'}</span>
                    </h3>
                    <span className="text-[11px] font-bold text-[#4E5969] dark:text-slate-400">
                      Top {data?.toppers?.length || 0}
                    </span>
                  </div>

                  {data?.toppers && data.toppers.length > 0 ? (
                    <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                      {data.toppers.map((t) => {
                        const medal =
                          t.rank === 1 ? '🥇' : t.rank === 2 ? '🥈' : t.rank === 3 ? '🥉' : `#${t.rank}`;
                        return (
                          <div
                            key={`${t.id}-${t.rank}`}
                            className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-700 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="w-8 h-8 rounded-xl bg-[#5B4BFF]/10 text-[#5B4BFF] font-black text-xs flex items-center justify-center shrink-0">
                                {medal}
                              </span>
                              <div className="min-w-0">
                                <p className="text-xs font-black text-[#1B1E28] dark:text-white truncate">
                                  {t.student_name}
                                </p>
                                <p className="text-[10px] text-[#4E5969] dark:text-slate-400 font-mono truncate">
                                  {t.roll_no} &middot; {t.course_cd}
                                  {t.branch_cd ? ` / ${t.branch_cd}` : ''}
                                </p>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <PctBadge value={t.overall_pct} threshold={75} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="py-10 text-center text-xs text-slate-400">
                      No evaluated assessment marks found for this scope yet.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: SUBJECT-WISE MARKS + ATTENDANCE MATRIX */}
          {activeTab === 'SUBJECTS' && (
            <div className="overflow-x-auto rounded-2xl border border-[#E7EAF3] dark:border-slate-800">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F6F8FC] dark:bg-slate-800/80 text-[11px] font-black uppercase tracking-wider text-[#4E5969] dark:text-slate-300 border-b border-[#E7EAF3] dark:border-slate-700">
                    <th className="py-3 px-4">Subject</th>
                    <th className="py-3 px-3">Course / Branch</th>
                    <th className="py-3 px-3 text-center">Sem</th>
                    <th className="py-3 px-3 text-center">Evaluated</th>
                    <th className="py-3 px-3 text-center">Marks Avg</th>
                    <th className="py-3 px-3 text-center">Peak</th>
                    <th className="py-3 px-3 text-center">Pass Rate</th>
                    <th className="py-3 px-3 text-center">Classes</th>
                    <th className="py-3 px-4 text-center">Attendance %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7EAF3] dark:divide-slate-800 text-xs">
                  {(data?.subjectBreakdown || []).length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-10 text-center text-slate-400">
                        No subjects with marks or attendance data found for this filter.
                      </td>
                    </tr>
                  ) : (
                    data!.subjectBreakdown.map((sub) => (
                      <tr key={`${sub.subject_id}-${sub.course_branch}`} className="hover:bg-[#F6F8FC] dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="font-black text-[#1B1E28] dark:text-white">{sub.subject_name}</div>
                          <div className="text-[10px] font-mono text-[#5B4BFF] font-bold">{sub.subject_code}</div>
                        </td>
                        <td className="py-3 px-3 text-[#4E5969] dark:text-slate-300 font-semibold">{sub.course_branch}</td>
                        <td className="py-3 px-3 text-center font-bold">{sub.sem_cd}</td>
                        <td className="py-3 px-3 text-center font-bold">{sub.studentsEvaluated}</td>
                        <td className="py-3 px-3 text-center">
                          <PctBadge value={sub.marksAvgPct} threshold={60} />
                        </td>
                        <td className="py-3 px-3 text-center font-bold text-[#1B1E28] dark:text-white">
                          {sub.marksHighestPct !== null ? `${sub.marksHighestPct}%` : '--'}
                        </td>
                        <td className="py-3 px-3 text-center font-bold text-[#4E5969] dark:text-slate-300">
                          {sub.marksPassRate !== null ? `${sub.marksPassRate}%` : '--'}
                        </td>
                        <td className="py-3 px-3 text-center font-bold">{sub.sessionsConducted}</td>
                        <td className="py-3 px-4 text-center">
                          <PctBadge value={sub.attendanceAvgPct} threshold={75} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 3: LOW ATTENDANCE (<75%) ROSTER */}
          {activeTab === 'SHORTAGE' && (
            <div className="overflow-x-auto rounded-2xl border border-[#E7EAF3] dark:border-slate-800">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F6F8FC] dark:bg-slate-800/80 text-[11px] font-black uppercase tracking-wider text-[#4E5969] dark:text-slate-300 border-b border-[#E7EAF3] dark:border-slate-700">
                    <th className="py-3 px-4">Student</th>
                    <th className="py-3 px-3">Roll No</th>
                    <th className="py-3 px-3">Course / Branch</th>
                    <th className="py-3 px-3 text-center">Attended / Conducted</th>
                    <th className="py-3 px-4 text-center">Attendance %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7EAF3] dark:divide-slate-800 text-xs">
                  {(data?.lowAttendanceAlerts || []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-10 text-center text-emerald-600 dark:text-emerald-400 font-bold">
                        All tracked students meet the 75% attendance requirement (or no sessions recorded yet).
                      </td>
                    </tr>
                  ) : (
                    data!.lowAttendanceAlerts.map((st) => (
                      <tr key={st.id} className="hover:bg-[#F6F8FC] dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4 font-black text-[#1B1E28] dark:text-white">{st.name}</td>
                        <td className="py-3 px-3 font-mono text-xs">{st.roll_no}</td>
                        <td className="py-3 px-3 text-[#4E5969] dark:text-slate-300">{st.course_branch}</td>
                        <td className="py-3 px-3 text-center font-bold">
                          {st.present} / {st.total}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <PctBadge value={st.attendancePct} threshold={75} />
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
