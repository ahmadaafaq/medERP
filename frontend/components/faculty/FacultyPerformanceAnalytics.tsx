'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  BookOpen,
  Building2,
  Award,
  CalendarCheck2,
  BarChart3,
  ArrowUpRight,
  Search,
  AlertTriangle,
} from 'lucide-react';

interface FacultySubjectItem {
  subject_id: string;
  subject_code: string;
  subject_name: string;
  course_cd: string;
  branch_cd: string;
  sem_cd: string;
  marks: {
    studentsEvaluated: number;
    avgPct: number | null;
    highestPct: number | null;
    lowestPct: number | null;
    passRate: number;
    distinctionCount: number;
    examBenchmarks: Record<string, { avgPct: number; highestPct: number; count: number }>;
    toppers: Array<{ id: string; roll_no: string; name: string; pct: number; obt: number; max: number }>;
  };
  attendance: {
    sessionsConducted: number;
    avgAttendancePct: number | null;
    studentsTracked: number;
    below75Count: number;
    above75Count: number;
    lastSessionDate: string | null;
    lowAttendanceStudents: Array<{ id: string; roll_no: string; name: string; present: number; total: number; attendancePct: number }>;
  };
  studentRoster: Array<{
    id: string;
    roll_no: string;
    name: string;
    marksObt: number;
    marksMax: number;
    marksPct: number | null;
    exams: Record<string, { obt: number; total: number; pct: number | null }>;
    attPresent: number;
    attTotal: number;
    attendancePct: number | null;
  }>;
}

interface FacultyAnalyticsResponse {
  success: boolean;
  faculty: {
    id: string;
    name: string;
    emp_id: string;
    designation: string;
    department_id: string | null;
    department_name: string;
    department_code: string;
  };
  departmentSummary: {
    department_id: string | null;
    department_name: string;
    course_cd: string;
    branch_cd: string;
    totalSubjectsInDept: number;
    studentsEvaluated: number;
    marksAvgPct: number | null;
    marksHighestPct: number | null;
    marksPassRate: number;
    sessionsConducted: number;
    attendanceAvgPct: number | null;
    studentsTrackedAttendance: number;
    below75Count: number;
    toppers: Array<{ rank: number; id: string; roll_no: string; name: string; overall_pct: number; attendancePct: number | null }>;
  };
  mySubjectsCount: number;
  mySubjects: FacultySubjectItem[];
  selectedSubjectDetail: FacultySubjectItem | null;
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

function MetricPill({ value, threshold = 75 }: { value: number | null | undefined; threshold?: number }) {
  if (value === null || value === undefined) {
    return (
      <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-400">
        N/A
      </span>
    );
  }
  const cls =
    value >= threshold
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
      : value >= 60
      ? 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
      : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30';
  return (
    <span className={`inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-black border ${cls}`}>
      {value.toFixed(1)}%
    </span>
  );
}

export default function FacultyPerformanceAnalytics() {
  const [data, setData] = useState<FacultyAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>('');
  const [semester, setSemester] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'SUBJECTS' | 'DEPARTMENT'>('SUBJECTS');
  const [rosterSearch, setRosterSearch] = useState<string>('');

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const headers = buildAuthHeaders();
      const params = new URLSearchParams();
      if (semester !== 'ALL') params.set('semester', semester);
      if (selectedSubjectId) params.set('subjectId', selectedSubjectId);
      if (headers['x-tenant-slug']) params.set('tenant', headers['x-tenant-slug']);

      const res = await fetch(`${API_BASE}/exams/faculty-analytics?${params.toString()}`, {
        headers,
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Unable to fetch faculty analytics');
      setData(json);
      if (!selectedSubjectId && json?.mySubjects?.length > 0) {
        setSelectedSubjectId(json.mySubjects[0].subject_id);
      }
    } catch (e: any) {
      setError(e?.message || 'Failed to load analytics');
    } finally {
      setLoading(false);
    }
  }, [semester, selectedSubjectId]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const activeSubject =
    data?.mySubjects?.find((s) => s.subject_id === selectedSubjectId) ||
    data?.selectedSubjectDetail ||
    data?.mySubjects?.[0] ||
    null;

  const filteredRoster = (activeSubject?.studentRoster || []).filter((r) => {
    if (!rosterSearch.trim()) return true;
    const q = rosterSearch.trim().toLowerCase();
    return `${r.roll_no} ${r.name}`.toLowerCase().includes(q);
  });

  return (
    <section className="rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft overflow-hidden">
      {/* Header Banner */}
      <div className="p-5 sm:p-6 bg-gradient-to-r from-[#2D2575] via-[#3A2F96] to-[#5B4BFF] text-white flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 border border-white/20 text-[11px] font-black uppercase tracking-wider">
              <BarChart3 className="w-3.5 h-3.5 text-[#00C48C]" />
              Department &amp; Subject Analytics
            </span>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F36C21]/90 text-white text-[11px] font-bold">
              <Building2 className="w-3 h-3" />
              {data?.departmentSummary?.department_name || 'Department'}
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight">
            Individual Subjects &amp; Departmental Performance
          </h2>
          <p className="text-xs sm:text-sm text-white/80">
            Track exam marks (UT / MID / PREU / EXTU) and student attendance for each of your assigned subjects alongside overall department benchmarks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={semester}
            onChange={(e) => setSemester(e.target.value)}
            aria-label="Filter semester"
            className="px-3 py-2 rounded-xl text-xs font-bold bg-white/15 text-white border border-white/25 focus:outline-none [&>option]:text-[#1B1E28]"
          >
            <option value="ALL">All Semesters</option>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
              <option key={s} value={String(s)}>
                Semester {s}
              </option>
            ))}
          </select>
          <Link
            href="/dashboard/faculty/reports/marks-report"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-[#2D2575] hover:bg-slate-100 text-xs font-black transition-all"
          >
            <span>Marks Report</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Mode Switcher */}
      <div className="px-5 sm:px-6 py-3 bg-[#F6F8FC] dark:bg-slate-950/60 border-b border-[#E7EAF3] dark:border-slate-800 flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setViewMode('SUBJECTS')}
            className={`px-4 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
              viewMode === 'SUBJECTS'
                ? 'bg-[#5B4BFF] text-white shadow-sm'
                : 'bg-white dark:bg-slate-900 text-[#4E5969] dark:text-slate-300 border border-[#E7EAF3] dark:border-slate-700'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span>My Subjects ({data?.mySubjectsCount || 0})</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('DEPARTMENT')}
            className={`px-4 py-1.5 rounded-xl text-xs font-black transition-all cursor-pointer flex items-center gap-1.5 ${
              viewMode === 'DEPARTMENT'
                ? 'bg-[#2D2575] text-white shadow-sm'
                : 'bg-white dark:bg-slate-900 text-[#4E5969] dark:text-slate-300 border border-[#E7EAF3] dark:border-slate-700'
            }`}
          >
            <Building2 className="w-3.5 h-3.5" />
            <span>Department Overview ({data?.departmentSummary?.department_name || 'Dept'})</span>
          </button>
        </div>

        {/* Always-visible Quick Department Snapshot */}
        {data?.departmentSummary && (
          <div className="flex items-center gap-4 text-xs flex-wrap">
            <span className="text-[#4E5969] dark:text-slate-400 font-semibold">
              Dept Marks Avg:{' '}
              <strong className="text-[#5B4BFF] font-black">
                {data.departmentSummary.marksAvgPct !== null ? `${data.departmentSummary.marksAvgPct}%` : '--'}
              </strong>
            </span>
            <span className="text-[#4E5969] dark:text-slate-400 font-semibold">
              Dept Attendance:{' '}
              <strong className="text-[#00C48C] font-black">
                {data.departmentSummary.attendanceAvgPct !== null ? `${data.departmentSummary.attendanceAvgPct}%` : '--'}
              </strong>
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="m-5 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-28 rounded-2xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
          <div className="h-56 rounded-2xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        </div>
      ) : viewMode === 'DEPARTMENT' && data ? (
        /* DEPARTMENT OVERVIEW */
        <div className="p-5 sm:p-6 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/60 border border-[#E7EAF3] dark:border-slate-800">
              <span className="text-xs font-bold text-[#4E5969] dark:text-slate-400">Department Marks Avg</span>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black text-[#1B1E28] dark:text-white">
                  {data.departmentSummary.marksAvgPct !== null ? `${data.departmentSummary.marksAvgPct}%` : '--'}
                </span>
                <span className="text-[11px] font-bold text-[#5B4BFF]">
                  Peak: {data.departmentSummary.marksHighestPct !== null ? `${data.departmentSummary.marksHighestPct}%` : '--'}
                </span>
              </div>
              <p className="text-[11px] text-[#4E5969] dark:text-slate-400 mt-1">
                {data.departmentSummary.studentsEvaluated} students evaluated across {data.departmentSummary.totalSubjectsInDept} dept subjects
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/60 border border-[#E7EAF3] dark:border-slate-800">
              <span className="text-xs font-bold text-[#4E5969] dark:text-slate-400">Dept Pass Rate</span>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black text-[#1B1E28] dark:text-white">
                  {data.departmentSummary.studentsEvaluated ? `${data.departmentSummary.marksPassRate}%` : '--'}
                </span>
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">&ge;40% marks</span>
              </div>
              <p className="text-[11px] text-[#4E5969] dark:text-slate-400 mt-1">
                {data.departmentSummary.department_name}
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/60 border border-[#E7EAF3] dark:border-slate-800">
              <span className="text-xs font-bold text-[#4E5969] dark:text-slate-400">Dept Attendance Avg</span>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black text-[#1B1E28] dark:text-white">
                  {data.departmentSummary.attendanceAvgPct !== null ? `${data.departmentSummary.attendanceAvgPct}%` : '--'}
                </span>
                <span className="text-[11px] font-bold text-[#00C48C]">
                  {data.departmentSummary.sessionsConducted} sessions
                </span>
              </div>
              <p className="text-[11px] text-[#4E5969] dark:text-slate-400 mt-1">
                {data.departmentSummary.studentsTrackedAttendance} students tracked
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/60 border border-[#E7EAF3] dark:border-slate-800">
              <span className="text-xs font-bold text-[#4E5969] dark:text-slate-400">Dept Shortage (&lt;75%)</span>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-black text-[#F36C21]">{data.departmentSummary.below75Count}</span>
                <span className="text-[11px] font-bold text-[#4E5969] dark:text-slate-400">students</span>
              </div>
              <p className="text-[11px] text-[#4E5969] dark:text-slate-400 mt-1">
                Below minimum 75% criteria
              </p>
            </div>
          </div>

          {/* Department Toppers */}
          <div className="p-5 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/50 border border-[#E7EAF3] dark:border-slate-800 space-y-3">
            <h3 className="text-sm font-black text-[#1B1E28] dark:text-white flex items-center gap-2">
              <Award className="w-4 h-4 text-[#F36C21]" />
              <span>Department Top Performers ({data.departmentSummary.department_name})</span>
            </h3>
            {data.departmentSummary.toppers.length === 0 ? (
              <p className="text-xs text-slate-400 py-6 text-center">No evaluated department marks available yet.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {data.departmentSummary.toppers.map((t) => (
                  <div
                    key={t.id}
                    className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-700 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-black text-[#5B4BFF]">
                          {t.rank === 1 ? '🥇' : t.rank === 2 ? '🥈' : t.rank === 3 ? '🥉' : `#${t.rank}`}
                        </span>
                        <span className="text-xs font-black text-[#1B1E28] dark:text-white truncate">{t.name}</span>
                      </div>
                      <p className="text-[10px] font-mono text-[#4E5969] dark:text-slate-400">{t.roll_no}</p>
                    </div>
                    <div className="text-right space-y-1 shrink-0">
                      <MetricPill value={t.overall_pct} threshold={75} />
                      {t.attendancePct !== null && (
                        <div className="text-[10px] font-bold text-[#00C48C]">Att: {t.attendancePct}%</div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      ) : (
        /* INDIVIDUAL SUBJECTS VIEW */
        <div className="p-5 sm:p-6 space-y-6">
          {(data?.mySubjects || []).length === 0 ? (
            <div className="p-8 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/50 border border-[#E7EAF3] dark:border-slate-800 text-center space-y-2">
              <AlertTriangle className="w-7 h-7 text-[#F36C21] mx-auto" />
              <h3 className="text-sm font-black text-[#1B1E28] dark:text-white">No Subjects Assigned Yet</h3>
              <p className="text-xs text-[#4E5969] dark:text-slate-400 max-w-md mx-auto">
                No teaching subjects are linked to your faculty profile yet. Switch to{' '}
                <button
                  type="button"
                  onClick={() => setViewMode('DEPARTMENT')}
                  className="text-[#5B4BFF] font-bold underline cursor-pointer"
                >
                  Department Overview
                </button>{' '}
                to inspect overall departmental metrics.
              </p>
            </div>
          ) : (
            <>
              {/* SVG Subject Comparison Chart: Marks Avg vs Attendance % */}
              <div className="p-5 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/50 border border-[#E7EAF3] dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div>
                    <h3 className="text-sm font-black text-[#1B1E28] dark:text-white">
                      My Subjects Comparison — Marks Avg % vs Attendance %
                    </h3>
                    <p className="text-[11px] text-[#4E5969] dark:text-slate-400">
                      Click any subject below to view student-by-student marks &amp; attendance drill-down.
                    </p>
                  </div>
                  <div className="flex items-center gap-3 text-[11px] font-bold">
                    <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#5B4BFF]" /> Marks Avg %</span>
                    <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#F36C21]" /> Peak %</span>
                    <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#00C48C]" /> Attendance %</span>
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <svg
                    viewBox={`0 0 ${Math.max(460, data!.mySubjects.length * 125)} 210`}
                    className="w-full min-w-[420px] h-52"
                  >
                    {[0, 25, 50, 75, 100].map((tick) => {
                      const y = 170 - (tick / 100) * 140;
                      return (
                        <g key={tick}>
                          <line
                            x1={38}
                            y1={y}
                            x2={Math.max(445, data!.mySubjects.length * 125 - 10)}
                            y2={y}
                            stroke={tick === 75 ? '#F36C21' : '#CBD5E1'}
                            strokeDasharray={tick === 75 ? '4 4' : '2 3'}
                            strokeOpacity={tick === 75 ? 0.75 : 0.45}
                            strokeWidth={1}
                          />
                          <text x={4} y={y + 4} fontSize={10} fill="#64748B" fontWeight={700}>{tick}%</text>
                        </g>
                      );
                    })}

                    {data!.mySubjects.map((sub, idx) => {
                      const cx = 54 + idx * 120;
                      const mAvg = sub.marks.avgPct ?? 0;
                      const mPeak = sub.marks.highestPct ?? 0;
                      const aAvg = sub.attendance.avgAttendancePct ?? 0;
                      const h1 = (mAvg / 100) * 140;
                      const h2 = (mPeak / 100) * 140;
                      const h3 = (aAvg / 100) * 140;
                      const isActive = activeSubject?.subject_id === sub.subject_id;
                      return (
                        <g
                          key={sub.subject_id}
                          className="cursor-pointer"
                          onClick={() => setSelectedSubjectId(sub.subject_id)}
                        >
                          {isActive && (
                            <rect
                              x={cx - 6}
                              y={14}
                              width={86}
                              height={186}
                              rx={10}
                              fill="#5B4BFF"
                              fillOpacity={0.07}
                            />
                          )}
                          <rect x={cx} y={170 - h1} width={22} height={Math.max(h1, 2)} rx={4} fill="#5B4BFF" />
                          <text x={cx + 11} y={165 - h1} textAnchor="middle" fontSize={9} fontWeight={800} fill="#5B4BFF">
                            {sub.marks.avgPct !== null ? `${mAvg}%` : '-'}
                          </text>

                          <rect x={cx + 25} y={170 - h2} width={22} height={Math.max(h2, 2)} rx={4} fill="#F36C21" />
                          <text x={cx + 36} y={165 - h2} textAnchor="middle" fontSize={9} fontWeight={800} fill="#F36C21">
                            {sub.marks.highestPct !== null ? `${mPeak}%` : '-'}
                          </text>

                          <rect x={cx + 50} y={170 - h3} width={22} height={Math.max(h3, 2)} rx={4} fill="#00C48C" />
                          <text x={cx + 61} y={165 - h3} textAnchor="middle" fontSize={9} fontWeight={800} fill="#00C48C">
                            {sub.attendance.avgAttendancePct !== null ? `${aAvg}%` : '-'}
                          </text>

                          <text x={cx + 36} y={189} textAnchor="middle" fontSize={10} fontWeight={800} fill="#334155">
                            {sub.subject_code.slice(0, 12)}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>
              </div>

              {/* Individual Subject Cards */}
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {data!.mySubjects.map((sub) => {
                  const selected = activeSubject?.subject_id === sub.subject_id;
                  return (
                    <button
                      key={sub.subject_id}
                      type="button"
                      onClick={() => setSelectedSubjectId(sub.subject_id)}
                      className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
                        selected
                          ? 'bg-[#5B4BFF]/5 dark:bg-[#5B4BFF]/15 border-[#5B4BFF] ring-2 ring-[#5B4BFF]/20 shadow-md'
                          : 'bg-[#F6F8FC] dark:bg-slate-800/60 border-[#E7EAF3] dark:border-slate-700 hover:border-[#5B4BFF]/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="text-[10px] font-mono font-black uppercase text-[#5B4BFF] bg-[#5B4BFF]/10 px-2 py-0.5 rounded-md">
                            {sub.subject_code}
                          </span>
                          <h4 className="mt-1.5 text-sm font-black text-[#1B1E28] dark:text-white truncate">
                            {sub.subject_name}
                          </h4>
                          <p className="text-[10px] text-[#4E5969] dark:text-slate-400">
                            {sub.course_cd || 'Course'} {sub.branch_cd ? `/ ${sub.branch_cd}` : ''} &middot; Sem {sub.sem_cd}
                          </p>
                        </div>
                        {selected && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-[#5B4BFF] text-white shrink-0">
                            Active
                          </span>
                        )}
                      </div>

                      <div className="mt-3 pt-3 border-t border-[#E7EAF3] dark:border-slate-700 grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <span className="text-[10px] text-[#4E5969] dark:text-slate-400 block">Marks Avg / Pass</span>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <MetricPill value={sub.marks.avgPct} threshold={60} />
                            <span className="text-[10px] font-bold text-slate-500">
                              {sub.marks.studentsEvaluated > 0 ? `${sub.marks.passRate}% pass` : ''}
                            </span>
                          </div>
                        </div>
                        <div>
                          <span className="text-[10px] text-[#4E5969] dark:text-slate-400 block">
                            Attendance ({sub.attendance.sessionsConducted} cls)
                          </span>
                          <div className="mt-0.5 flex items-center gap-1.5">
                            <MetricPill value={sub.attendance.avgAttendancePct} threshold={75} />
                            {sub.attendance.below75Count > 0 && (
                              <span className="text-[10px] font-black text-[#F36C21]">
                                {sub.attendance.below75Count} low
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Active Subject Detailed Marks + Attendance Student Roster */}
              {activeSubject && (
                <div className="rounded-2xl border border-[#E7EAF3] dark:border-slate-800 overflow-hidden">
                  <div className="p-4 bg-[#F6F8FC] dark:bg-slate-800/80 border-b border-[#E7EAF3] dark:border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-black text-[#1B1E28] dark:text-white flex items-center gap-2">
                        <CalendarCheck2 className="w-4 h-4 text-[#00C48C]" />
                        <span>
                          {activeSubject.subject_name} ({activeSubject.subject_code}) — Student Performance &amp; Attendance
                        </span>
                      </h4>
                      <p className="text-[11px] text-[#4E5969] dark:text-slate-400">
                        Peak Marks: <strong>{activeSubject.marks.highestPct ?? '--'}%</strong> &middot; Distinctions (&ge;75%):{' '}
                        <strong>{activeSubject.marks.distinctionCount}</strong> &middot; Below 75% Attendance:{' '}
                        <strong className="text-[#F36C21]">{activeSubject.attendance.below75Count}</strong>
                      </p>
                    </div>
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={rosterSearch}
                        onChange={(e) => setRosterSearch(e.target.value)}
                        placeholder="Search roll no or name..."
                        className="pl-8 pr-3 py-1.5 rounded-xl text-xs bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-700 text-[#1B1E28] dark:text-white focus:outline-none focus:ring-2 focus:ring-[#5B4BFF]"
                      />
                    </div>
                  </div>

                  <div className="overflow-x-auto max-h-80 overflow-y-auto">
                    <table className="w-full text-left border-collapse">
                      <thead className="sticky top-0 bg-white dark:bg-slate-900 border-b border-[#E7EAF3] dark:border-slate-800 text-[11px] font-black uppercase text-[#4E5969] dark:text-slate-400">
                        <tr>
                          <th className="py-2.5 px-4">Roll No</th>
                          <th className="py-2.5 px-3">Student</th>
                          <th className="py-2.5 px-3 text-center">UT</th>
                          <th className="py-2.5 px-3 text-center">MID</th>
                          <th className="py-2.5 px-3 text-center">PREU</th>
                          <th className="py-2.5 px-3 text-center">EXTU</th>
                          <th className="py-2.5 px-3 text-center">Overall Marks</th>
                          <th className="py-2.5 px-3 text-center">Classes</th>
                          <th className="py-2.5 px-4 text-center">Attendance %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E7EAF3] dark:divide-slate-800 text-xs">
                        {filteredRoster.length === 0 ? (
                          <tr>
                            <td colSpan={9} className="py-8 text-center text-slate-400">
                              No student marks or attendance entries recorded for this subject yet.
                            </td>
                          </tr>
                        ) : (
                          filteredRoster.map((st) => (
                            <tr key={st.id} className="hover:bg-[#F6F8FC] dark:hover:bg-slate-800/40">
                              <td className="py-2.5 px-4 font-mono font-bold text-[#4E5969] dark:text-slate-300">{st.roll_no}</td>
                              <td className="py-2.5 px-3 font-black text-[#1B1E28] dark:text-white">{st.name}</td>
                              {(['UT', 'MID', 'PREU', 'EXTU'] as const).map((ex) => {
                                const rec = st.exams?.[ex];
                                return (
                                  <td key={ex} className="py-2.5 px-3 text-center font-semibold text-[#4E5969] dark:text-slate-300">
                                    {rec ? `${rec.obt}/${rec.total}` : '-'}
                                  </td>
                                );
                              })}
                              <td className="py-2.5 px-3 text-center">
                                <MetricPill value={st.marksPct} threshold={60} />
                              </td>
                              <td className="py-2.5 px-3 text-center font-bold">
                                {st.attTotal > 0 ? `${st.attPresent}/${st.attTotal}` : '-'}
                              </td>
                              <td className="py-2.5 px-4 text-center">
                                <MetricPill value={st.attendancePct} threshold={75} />
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
