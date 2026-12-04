'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Trophy,
  Crown,
  Medal,
  BarChart3,
  TrendingUp,
  Award,
  Users,
  BookOpen,
  RefreshCw,
  ArrowRight,
  Sparkles,
  X,
  Upload,
} from 'lucide-react';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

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

function RadialScoreRing({
  pct,
  size = 56,
  stroke = 5.5,
  color = '#5B4BFF',
  textClass = 'text-xs',
}: {
  pct: number;
  size?: number;
  stroke?: number;
  color?: string;
  textClass?: string;
}) {
  const clamped = Math.max(0, Math.min(100, Number(pct || 0)));
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (clamped / 100) * circ;
  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" className="text-slate-200 dark:text-slate-700" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={circ}
          strokeDashoffset={offset}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.7s ease' }}
        />
      </svg>
      <span className={`absolute font-black font-mono text-[#1B1E28] dark:text-white ${textClass}`}>
        {clamped.toFixed(0)}%
      </span>
    </div>
  );
}

interface AdminExamToppersAnalyticsProps {
  collegeName?: string;
}

export default function AdminExamToppersAnalytics({ collegeName }: AdminExamToppersAnalyticsProps) {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [selectedCourse, setSelectedCourse] = useState<string>('ALL');
  const [selectedExam, setSelectedExam] = useState<string>('ALL');
  const [selectedSemester, setSelectedSemester] = useState<string>('ALL');
  const [chartTab, setChartTab] = useState<'distribution' | 'courses' | 'exams' | 'subjects'>('distribution');
  const [activeStudentModal, setActiveStudentModal] = useState<any>(null);

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    const slug = getTenantSlug();
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
    const qp = new URLSearchParams();
    if (slug) qp.set('tenant', slug);
    if (selectedCourse !== 'ALL') qp.set('courseCd', selectedCourse);
    if (selectedExam !== 'ALL') qp.set('examType', selectedExam);
    if (selectedSemester !== 'ALL') qp.set('semester', selectedSemester);
    qp.set('limit', '15');

    try {
      const res = await fetch(`${API_BASE}/exams/toppers-analytics?${qp.toString()}`, {
        headers: {
          ...(slug ? { 'x-tenant-slug': slug } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      setData(json?.data !== undefined ? json.data : json);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Unable to load exam toppers & analytics.');
    } finally {
      setLoading(false);
    }
  }, [selectedCourse, selectedExam, selectedSemester]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const kpis = data?.kpis || {};
  const podium: any[] = data?.podium || [];
  const leaderboard: any[] = data?.leaderboard || [];
  const courseAnalytics: any[] = data?.courseAnalytics || [];
  const scoreDistribution: any[] = data?.scoreDistribution || [];
  const examBenchmarks: any[] = data?.examBenchmarks || [];
  const subjectBenchmarks: any[] = data?.subjectBenchmarks || [];
  const filterOpts = data?.filterOptions || { courses: [], semesters: [] };

  const displayCollege = data?.college?.name || collegeName || 'Institution';
  const hasData = (kpis.studentsEvaluated || 0) > 0;

  // Arrange podium cleanly: [#2 Silver Left, #1 Gold Center Elevated, #3 Bronze Right]
  const podiumSlots = [
    podium[1] ? { student: podium[1], rank: 2, label: '2nd Rank', accent: '#64748B', bg: 'from-slate-100 to-white dark:from-slate-800 dark:to-slate-900', border: 'border-slate-300 dark:border-slate-700', height: 'lg:mt-4' } : null,
    podium[0] ? { student: podium[0], rank: 1, label: '1st Topper', accent: '#F36C21', bg: 'from-amber-50 via-white to-orange-50/70 dark:from-amber-950/40 dark:via-slate-900 dark:to-orange-950/30', border: 'border-amber-300 dark:border-amber-700', height: 'ring-2 ring-[#F36C21]/30' } : null,
    podium[2] ? { student: podium[2], rank: 3, label: '3rd Rank', accent: '#D97706', bg: 'from-orange-50/70 to-white dark:from-orange-950/25 dark:to-slate-900', border: 'border-orange-200 dark:border-orange-800/70', height: 'lg:mt-6' } : null,
  ].filter(Boolean) as Array<{ student: any; rank: number; label: string; accent: string; bg: string; border: string; height: string }>;

  const maxDistCount = Math.max(...scoreDistribution.map((b) => Number(b.count || 0)), 1);

  return (
    <section className="bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 rounded-[22px] p-5 sm:p-6 shadow-soft space-y-6">
      {/* Header & Interactive Filters */}
      <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4 border-b border-[#E7EAF3] dark:border-slate-800 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full bg-[#2D2575] text-white text-[10px] font-black uppercase tracking-wider inline-flex items-center gap-1">
              <Trophy className="w-3 h-3 text-[#F36C21]" />
              College &amp; Course Exam Analytics
            </span>
            <span className="text-[11px] font-bold text-[#4E5969] dark:text-slate-400">
              {displayCollege}
            </span>
            {data?.source === 'EXCEL_BULK' && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-[#00875A] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-extrabold">
                Live UT / MID / PREU / EXTU Data
              </span>
            )}
          </div>
          <h2 className="text-lg sm:text-xl font-black text-[#1B1E28] dark:text-white tracking-tight">
            Overall Toppers &amp; Examination Performance Intelligence
          </h2>
          <p className="text-xs text-[#4E5969] dark:text-slate-400">
            College-level &amp; course-wise topper rankings with score distribution, exam progression, and subject pass benchmarks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedExam}
            onChange={(e) => setSelectedExam(e.target.value)}
            aria-label="Filter by exam type"
            className="px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
          >
            <option value="ALL">All Exam Types</option>
            <option value="UT">UT (Unit Test)</option>
            <option value="MID">MID (Mid Term)</option>
            <option value="PREU">PREU (Pre-Univ.)</option>
            <option value="EXTU">EXTU (External)</option>
          </select>

          <select
            value={selectedSemester}
            onChange={(e) => setSelectedSemester(e.target.value)}
            aria-label="Filter by semester"
            className="px-3 py-2 rounded-xl border border-[#E7EAF3] dark:border-slate-700 bg-[#F6F8FC] dark:bg-slate-800 text-xs font-bold text-[#1B1E28] dark:text-white"
          >
            <option value="ALL">All Semesters</option>
            {(filterOpts.semesters || []).map((s: any) => (
              <option key={s.code} value={s.code}>
                {s.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={fetchAnalytics}
            className="px-3 py-2 rounded-xl bg-[#F6F8FC] hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-[#E7EAF3] dark:border-slate-700 text-xs font-bold text-[#1B1E28] dark:text-white inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>

          <Link
            href="/dashboard/admin/reports/marks-report"
            className="px-3.5 py-2 rounded-xl bg-[#5B4BFF] hover:bg-[#4938f0] text-white text-xs font-black shadow-sm inline-flex items-center gap-1.5 transition"
          >
            Full Marks Matrix
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* Course Filter Pills Bar */}
      {courseAnalytics.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 mr-1">
            Scope View:
          </span>
          <button
            type="button"
            onClick={() => setSelectedCourse('ALL')}
            className={`px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer border ${
              selectedCourse === 'ALL'
                ? 'bg-[#2D2575] text-white border-[#2D2575] shadow-xs'
                : 'bg-[#F6F8FC] dark:bg-slate-800 text-[#4E5969] dark:text-slate-300 border-[#E7EAF3] dark:border-slate-700 hover:border-[#5B4BFF]/40'
            }`}
          >
            College Level ({data?.collegeToppers?.length ? kpis.coursesCovered : courseAnalytics.length} Course{courseAnalytics.length === 1 ? '' : 's'})
          </button>
          {courseAnalytics.map((c: any) => {
            const active = selectedCourse.toLowerCase() === String(c.course_cd).toLowerCase();
            return (
              <button
                key={c.course_cd}
                type="button"
                onClick={() => setSelectedCourse(c.course_cd)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#F36C21] text-white border-[#F36C21] shadow-xs font-black'
                    : 'bg-[#F6F8FC] dark:bg-slate-800 text-[#4E5969] dark:text-slate-300 border-[#E7EAF3] dark:border-slate-700 hover:border-[#F36C21]/50'
                }`}
              >
                <span>{c.course_name}</span>
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${active ? 'bg-white/20 text-white' : 'bg-white dark:bg-slate-700 text-[#5B4BFF] dark:text-indigo-300'}`}>
                  Top {c.highestPct}%
                </span>
              </button>
            );
          })}
        </div>
      )}

      {loading ? (
        <div className="space-y-4 animate-pulse py-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-2xl bg-slate-100 dark:bg-slate-800" />
            ))}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 h-72 rounded-2xl bg-slate-100 dark:bg-slate-800" />
            <div className="lg:col-span-7 h-72 rounded-2xl bg-slate-100 dark:bg-slate-800" />
          </div>
        </div>
      ) : errorMsg ? (
        <div className="p-6 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-200">
          {errorMsg}
        </div>
      ) : !hasData ? (
        <div className="p-10 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/50 border border-dashed border-[#E7EAF3] dark:border-slate-700 text-center space-y-3">
          <Trophy className="w-10 h-10 text-slate-300 mx-auto" />
          <h3 className="text-sm font-black text-[#1B1E28] dark:text-white">
            No Evaluated Exam Marks Recorded Yet
          </h3>
          <p className="text-xs text-[#4E5969] dark:text-slate-400 max-w-md mx-auto">
            Feed UT, Mid-Term, Pre-University, or External marks via Excel Bulk Mark Evaluation to populate college and course toppers and graphical analytics.
          </p>
          <Link
            href="/dashboard/admin/assessment-marks"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B4BFF] text-white text-xs font-black"
          >
            <Upload className="w-3.5 h-3.5" />
            Upload Marks via Excel
          </Link>
        </div>
      ) : (
        <>
          {/* 1. Executive KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-gradient-to-br from-[#2D2575] to-[#5B4BFF] text-white shadow-sm flex items-center justify-between gap-3">
              <div className="min-w-0">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-white/75 flex items-center gap-1">
                  <Crown className="w-3 h-3 text-amber-300" />
                  {selectedCourse === 'ALL' ? 'College #1 Topper' : 'Course #1 Topper'}
                </span>
                <p className="text-sm font-black truncate mt-1">
                  {kpis.activeChampion?.student_name || '-'}
                </p>
                <p className="text-[11px] font-mono text-white/80 truncate">
                  {kpis.activeChampion?.roll_no} • {kpis.activeChampion?.course_name}
                </p>
              </div>
              <div className="px-2.5 py-1.5 rounded-xl bg-white/15 border border-white/20 text-center shrink-0">
                <span className="text-lg font-black font-mono block leading-none">
                  {kpis.activeChampion?.overall_pct ?? 0}%
                </span>
                <span className="text-[9px] uppercase font-bold text-amber-200">
                  {kpis.activeChampion?.grade || '-'}
                </span>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/70 border border-[#E7EAF3] dark:border-slate-700/70">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Mean vs Median Score
                </span>
                <TrendingUp className="w-4 h-4 text-[#5B4BFF]" />
              </div>
              <div className="flex items-baseline gap-2.5 mt-1.5">
                <span className="text-2xl font-black text-[#1B1E28] dark:text-white font-mono">
                  {kpis.meanPct ?? 0}%
                </span>
                <span className="text-xs font-bold text-[#5B4BFF] dark:text-indigo-300 font-mono">
                  Median: {kpis.medianPct ?? 0}%
                </span>
              </div>
              <p className="text-[10px] text-slate-400 mt-1">
                Peak Score: <strong className="text-[#F36C21]">{kpis.highestPct ?? 0}%</strong>
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/70 border border-[#E7EAF3] dark:border-slate-700/70">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Cohort Pass Rate (≥40%)
                </span>
                <Users className="w-4 h-4 text-[#00C48C]" />
              </div>
              <div className="flex items-baseline gap-2.5 mt-1.5">
                <span className="text-2xl font-black text-[#00C48C] font-mono">
                  {kpis.passRate ?? 0}%
                </span>
                <span className="text-xs font-bold text-[#4E5969] dark:text-slate-300">
                  ({kpis.studentsEvaluated} students)
                </span>
              </div>
              <p className="text-[10px] text-slate-400 mt-1">
                Across <strong>{kpis.subjectsEvaluated}</strong> subject(s) &amp; <strong>{kpis.coursesCovered}</strong> course(s)
              </p>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/70 border border-[#E7EAF3] dark:border-slate-700/70">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Distinction Scholars (≥75%)
                </span>
                <Award className="w-4 h-4 text-[#F36C21]" />
              </div>
              <div className="flex items-baseline gap-2.5 mt-1.5">
                <span className="text-2xl font-black text-[#F36C21] font-mono">
                  {kpis.distinctionCount ?? 0}
                </span>
                <span className="text-xs font-bold text-[#4E5969] dark:text-slate-300">
                  ({kpis.distinctionPct ?? 0}% of cohort)
                </span>
              </div>
              <p className="text-[10px] text-slate-400 mt-1">
                High-merit bracket performance
              </p>
            </div>
          </div>

          {/* 2. Podium + Leaderboard (5 Cols) & Graphical Analytics Suite (7 Cols) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            {/* LEFT: Visual Podium + Ranks */}
            <div className="lg:col-span-5 bg-[#F6F8FC] dark:bg-slate-800/40 border border-[#E7EAF3] dark:border-slate-800 rounded-[20px] p-4 space-y-4 flex flex-col">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-[#1B1E28] dark:text-white flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#F36C21]" />
                  {selectedCourse === 'ALL' ? 'College Overall Toppers Podium' : 'Course Toppers Podium'}
                </h3>
                <span className="text-[10px] font-bold text-slate-400">
                  Click row for scorecard
                </span>
              </div>

              {/* Olympic Podium Top 3 */}
              <div className={`grid gap-2.5 items-end ${podiumSlots.length === 1 ? 'grid-cols-1' : podiumSlots.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
                {podiumSlots.map((slot) => (
                  <button
                    key={slot.student.id}
                    type="button"
                    onClick={() => setActiveStudentModal(slot.student)}
                    className={`p-3 rounded-2xl bg-gradient-to-b ${slot.bg} border ${slot.border} text-center space-y-1.5 shadow-xs hover:shadow-md transition cursor-pointer ${slot.height}`}
                  >
                    <div className="flex items-center justify-center gap-1">
                      {slot.rank === 1 ? (
                        <Crown className="w-4 h-4 text-[#F36C21]" />
                      ) : (
                        <Medal className="w-3.5 h-3.5 text-slate-500" />
                      )}
                      <span className="text-[10px] font-black uppercase" style={{ color: slot.accent }}>
                        #{slot.rank}
                      </span>
                    </div>
                    <RadialScoreRing
                      pct={slot.student.overall_pct}
                      size={slot.rank === 1 ? 58 : 48}
                      stroke={5}
                      color={slot.accent}
                      textClass={slot.rank === 1 ? 'text-xs' : 'text-[10px]'}
                    />
                    <p className="text-xs font-black text-[#1B1E28] dark:text-white truncate" title={slot.student.student_name}>
                      {slot.student.student_name}
                    </p>
                    <p className="text-[10px] font-mono font-bold text-[#5B4BFF] truncate">
                      {slot.student.roll_no}
                    </p>
                    <p className="text-[9px] font-semibold text-slate-500 dark:text-slate-400 truncate">
                      {slot.student.total_obt}/{slot.student.total_max} • {slot.student.course_name}
                    </p>
                  </button>
                ))}
              </div>

              {/* Full Ranked List */}
              <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E7EAF3] dark:border-slate-800 divide-y divide-[#E7EAF3] dark:divide-slate-800 overflow-hidden flex-1">
                {leaderboard.slice(0, 8).map((st: any) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => setActiveStudentModal(st)}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2.5 hover:bg-[#F6F8FC] dark:hover:bg-slate-800/60 transition text-left cursor-pointer"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-lg font-mono font-black text-[11px] flex items-center justify-center shrink-0 ${
                          st.rank === 1
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-200'
                            : st.rank <= 3
                            ? 'bg-indigo-50 text-[#5B4BFF] dark:bg-indigo-950/60 dark:text-indigo-300'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-500'
                        }`}
                      >
                        {st.rank}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-extrabold text-[#1B1E28] dark:text-white truncate">
                          {st.student_name}
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-400 font-mono">
                          <span>{st.roll_no}</span>
                          <span>•</span>
                          <span className="text-[#5B4BFF] dark:text-indigo-400 font-sans font-bold">{st.course_name}</span>
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <span className="font-mono font-black text-xs text-[#1B1E28] dark:text-white block">
                        {st.overall_pct}%
                      </span>
                      <span className="text-[9.5px] font-mono text-slate-400">
                        {st.total_obt}/{st.total_max} ({st.grade})
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* RIGHT: Graphical Representation Suite */}
            <div className="lg:col-span-7 bg-[#F6F8FC] dark:bg-slate-800/40 border border-[#E7EAF3] dark:border-slate-800 rounded-[20px] p-4 sm:p-5 flex flex-col justify-between space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wider text-[#1B1E28] dark:text-white flex items-center gap-1.5">
                  <BarChart3 className="w-4 h-4 text-[#5B4BFF]" />
                  Graphical Performance Analytics
                </h3>
                <div className="flex flex-wrap items-center gap-1 bg-white dark:bg-slate-900 p-1 rounded-xl border border-[#E7EAF3] dark:border-slate-700 text-[11px] font-bold">
                  {[
                    { id: 'distribution', label: 'Score Distribution' },
                    { id: 'courses', label: 'Course Topper vs Avg' },
                    { id: 'exams', label: 'Exam Trend (UT/MID)' },
                    { id: 'subjects', label: 'Subject Benchmarks' },
                  ].map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setChartTab(t.id as any)}
                      className={`px-2.5 py-1 rounded-lg transition cursor-pointer ${
                        chartTab === t.id
                          ? 'bg-[#5B4BFF] text-white shadow-xs font-black'
                          : 'text-slate-500 dark:text-slate-400 hover:text-[#1B1E28] dark:hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* CHART 1: Grade Band Distribution Bar Chart */}
              {chartTab === 'distribution' && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E7EAF3] dark:border-slate-800 p-4 space-y-4 flex-1 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <div>
                      <h4 className="text-xs font-black text-[#1B1E28] dark:text-white">
                        Student Score Distribution Across Performance Bands
                      </h4>
                      <p className="text-[11px] text-slate-400">
                        Breakdown of {kpis.studentsEvaluated} evaluated students from At-Risk (&lt;40%) to Distinction (85%+)
                      </p>
                    </div>
                  </div>

                  <div className="w-full overflow-x-auto">
                    <svg viewBox="0 0 560 220" className="w-full h-56 select-none" role="img" aria-label="Score distribution bar chart">
                      {/* Horizontal gridlines */}
                      {[0, 0.25, 0.5, 0.75, 1].map((f, i) => {
                        const gy = 175 - f * 135;
                        return (
                          <g key={i}>
                            <line x1={38} y1={gy} x2={542} y2={gy} stroke="#E2E8F0" strokeDasharray="3 3" strokeWidth={1} />
                            <text x={32} y={gy + 3} textAnchor="end" fontSize="9" fill="#94A3B8" fontFamily="monospace">
                              {Math.round(maxDistCount * f)}
                            </text>
                          </g>
                        );
                      })}
                      {scoreDistribution.map((b, idx) => {
                        const colW = 72;
                        const gap = 24;
                        const x = 58 + idx * (colW + gap);
                        const barH = maxDistCount > 0 ? Math.max((b.count / maxDistCount) * 135, b.count > 0 ? 10 : 2) : 2;
                        const barY = 175 - barH;
                        return (
                          <g key={b.key}>
                            <rect
                              x={x}
                              y={barY}
                              width={colW}
                              height={barH}
                              rx={8}
                              fill={b.color}
                              opacity={0.92}
                            />
                            <text x={x + colW / 2} y={barY - 6} textAnchor="middle" fontSize="11" fontWeight="bold" fill="#1E293B">
                              {b.count} ({b.sharePct}%)
                            </text>
                            <text x={x + colW / 2} y={193} textAnchor="middle" fontSize="10" fontWeight="bold" fill="#334155">
                              {b.label}
                            </text>
                            <text x={x + colW / 2} y={207} textAnchor="middle" fontSize="8.5" fill="#64748B">
                              {b.subLabel}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>

                  {/* Mini visual legend strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#E7EAF3] dark:border-slate-800 text-[10.5px] font-bold">
                    {scoreDistribution.map((b) => (
                      <span key={b.key} className="inline-flex items-center gap-1.5 text-[#4E5969] dark:text-slate-300">
                        <span className="w-2.5 h-2.5 rounded-full inline-block" style={{ backgroundColor: b.color }} />
                        <span>{b.subLabel}: {b.count}</span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* CHART 2: Course-Wise Topper Peak vs Course Average Comparison */}
              {chartTab === 'courses' && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E7EAF3] dark:border-slate-800 p-4 space-y-4 flex-1 flex flex-col justify-between">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-black text-[#1B1E28] dark:text-white">
                        Course-Level Comparison: Topper Score % vs Cohort Average %
                      </h4>
                      <p className="text-[11px] text-slate-400">
                        Dashed marker indicates 40% pass line; click any course bar to filter dashboard
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-[10px] font-bold">
                      <span className="inline-flex items-center gap-1 text-[#F36C21]">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#F36C21] inline-block" /> Topper %
                      </span>
                      <span className="inline-flex items-center gap-1 text-[#5B4BFF]">
                        <span className="w-2.5 h-2.5 rounded-sm bg-[#5B4BFF] inline-block" /> Course Avg %
                      </span>
                    </div>
                  </div>

                  <div className="space-y-3 max-h-60 overflow-y-auto pr-1">
                    {courseAnalytics.map((c: any) => (
                      <button
                        key={c.course_cd}
                        type="button"
                        onClick={() => setSelectedCourse(c.course_cd)}
                        className="w-full text-left p-3 rounded-xl bg-[#F6F8FC] dark:bg-slate-800/60 hover:border-[#5B4BFF]/50 border border-[#E7EAF3] dark:border-slate-700/70 transition space-y-2 cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-xs">
                          <div className="min-w-0">
                            <span className="font-black text-[#1B1E28] dark:text-white">{c.course_name}</span>
                            <span className="text-[10px] text-slate-400 ml-2 font-mono">
                              ({c.studentsEvaluated} students • Pass: {c.passRate}%)
                            </span>
                          </div>
                          <span className="text-[11px] font-bold text-[#F36C21] shrink-0">
                            🏆 {c.champion?.student_name} ({c.highestPct}%)
                          </span>
                        </div>
                        <div className="relative space-y-1.5">
                          <div className="h-2.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden relative">
                            <div className="h-full bg-[#F36C21] rounded-full transition-all duration-500" style={{ width: `${Math.min(100, c.highestPct)}%` }} />
                            <div className="absolute top-0 bottom-0 w-px bg-rose-500/70" style={{ left: '40%' }} />
                          </div>
                          <div className="h-2.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden relative">
                            <div className="h-full bg-[#5B4BFF] rounded-full transition-all duration-500" style={{ width: `${Math.min(100, c.avgPct)}%` }} />
                            <div className="absolute top-0 bottom-0 w-px bg-rose-500/70" style={{ left: '40%' }} />
                          </div>
                        </div>
                        <div className="flex justify-between text-[10px] font-mono text-slate-500">
                          <span>Course Average: <strong className="text-[#5B4BFF]">{c.avgPct}%</strong></span>
                          <span>Lowest: {c.lowestPct}% • Distinctions: {c.distinctionCount}</span>
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* CHART 3: Exam-Type Progression SVG Chart */}
              {chartTab === 'exams' && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E7EAF3] dark:border-slate-800 p-4 space-y-4 flex-1 flex flex-col justify-between">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h4 className="text-xs font-black text-[#1B1E28] dark:text-white">
                        Exam-Tier Progression: Average % vs Topper Peak %
                      </h4>
                      <p className="text-[11px] text-slate-400">
                        Compares class averages &amp; topper ceilings across UT, Mid-Term, Pre-University &amp; External exams
                      </p>
                    </div>
                  </div>

                  {examBenchmarks.length === 0 ? (
                    <div className="py-10 text-center text-xs font-bold text-slate-400">
                      Exam progression appears for UT / MID / PREU / EXTU fed evaluations.
                    </div>
                  ) : (
                    <div className="w-full overflow-x-auto">
                      <svg viewBox="0 0 540 215" className="w-full h-56 select-none" role="img" aria-label="Exam progression chart">
                        {[0, 25, 40, 50, 75, 100].map((v) => {
                          const gy = 175 - (v / 100) * 145;
                          const isPass = v === 40;
                          return (
                            <g key={v}>
                              <line
                                x1={38}
                                y1={gy}
                                x2={520}
                                y2={gy}
                                stroke={isPass ? '#F59E0B' : '#E2E8F0'}
                                strokeDasharray={isPass ? '4 2' : '3 3'}
                                strokeWidth={isPass ? 1.4 : 1}
                              />
                              <text x={32} y={gy + 3} textAnchor="end" fontSize="8.5" fill={isPass ? '#D97706' : '#94A3B8'} fontFamily="monospace">
                                {v}%
                              </text>
                            </g>
                          );
                        })}
                        {examBenchmarks.map((eb: any, idx: number) => {
                          const slotW = 110;
                          const cx = 95 + idx * slotW;
                          const avgH = (eb.avgPct / 100) * 145;
                          const peakH = (eb.highestPct / 100) * 145;
                          return (
                            <g key={eb.examType}>
                              <rect x={cx - 26} y={175 - avgH} width={22} height={avgH} rx={5} fill="#5B4BFF" />
                              <rect x={cx + 4} y={175 - peakH} width={22} height={peakH} rx={5} fill="#00C48C" />
                              <text x={cx - 15} y={175 - avgH - 5} textAnchor="middle" fontSize="9" fontWeight="bold" fill="#5B4BFF">
                                {eb.avgPct}%
                              </text>
                              <text x={cx + 15} y={175 - peakH - 5} textAnchor="middle" fontSize="9" fontWeight="bold" fill="#059669">
                                {eb.highestPct}%
                              </text>
                              <text x={cx} y={192} textAnchor="middle" fontSize="10.5" fontWeight="bold" fill="#1E293B">
                                {eb.examType}
                              </text>
                              <text x={cx} y={206} textAnchor="middle" fontSize="8.5" fill="#64748B">
                                Pass {eb.passRate}% ({eb.studentsCount})
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    </div>
                  )}
                </div>
              )}

              {/* CHART 4: Subject-Wise Performance Benchmarks */}
              {chartTab === 'subjects' && (
                <div className="bg-white dark:bg-slate-900 rounded-2xl border border-[#E7EAF3] dark:border-slate-800 p-4 space-y-3 flex-1">
                  <div>
                    <h4 className="text-xs font-black text-[#1B1E28] dark:text-white">
                      Subject-Wise Average &amp; Pass Rate Benchmarks
                    </h4>
                    <p className="text-[11px] text-slate-400">
                      Identifies high-scoring subjects and subjects requiring academic support
                    </p>
                  </div>
                  {subjectBenchmarks.length === 0 ? (
                    <div className="py-10 text-center text-xs font-bold text-slate-400">
                      Subject breakdown unavailable for this view.
                    </div>
                  ) : (
                    <div className="space-y-2.5 max-h-56 overflow-y-auto pr-1">
                      {subjectBenchmarks.map((sb: any) => (
                        <div key={sb.subject_id} className="space-y-1">
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-bold text-[#1B1E28] dark:text-white truncate max-w-[65%]">
                              <span className="font-mono text-[#5B4BFF] mr-1.5">{sb.subject_code}</span>
                              {sb.subject_name}
                            </span>
                            <span className="font-mono text-[11px] font-bold text-slate-500">
                              Avg: <strong className="text-[#5B4BFF]">{sb.overallAvgPct ?? 0}%</strong> • Peak: <strong className="text-[#00C48C]">{sb.highestPct ?? 0}%</strong> • Pass: {sb.passRate}
                            </span>
                          </div>
                          <div className="h-2.5 w-full bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                            <div
                              className="h-full rounded-full transition-all duration-500"
                              style={{
                                width: `${Math.min(100, sb.overallAvgPct || 0)}%`,
                                backgroundColor: (sb.overallAvgPct || 0) >= 70 ? '#00C48C' : (sb.overallAvgPct || 0) >= 40 ? '#5B4BFF' : '#F04438',
                              }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Bottom Analytics Quick Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-[#4E5969] dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <BookOpen className="w-3.5 h-3.5 text-[#5B4BFF]" />
                  Subjects Evaluated: <strong className="text-[#1B1E28] dark:text-white">{kpis.subjectsEvaluated}</strong>
                </span>
                <span>
                  Click any course pill above to drill down from College Level to Course Level
                </span>
              </div>
            </div>
          </div>

          {/* 3. Course-Wise Toppers Spotlight Strip */}
          {courseAnalytics.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-[#1B1E28] dark:text-white flex items-center gap-1.5">
                  <Trophy className="w-3.5 h-3.5 text-[#F36C21]" />
                  Course-Wise Overall Toppers ({courseAnalytics.length} Course{courseAnalytics.length === 1 ? '' : 's'})
                </h3>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {courseAnalytics.map((c: any) => (
                  <div
                    key={c.course_cd}
                    className={`p-4 rounded-2xl border transition flex items-center justify-between gap-3 ${
                      selectedCourse.toLowerCase() === String(c.course_cd).toLowerCase()
                        ? 'bg-orange-50/70 dark:bg-orange-950/20 border-[#F36C21] shadow-sm'
                        : 'bg-[#F6F8FC] dark:bg-slate-800/60 border-[#E7EAF3] dark:border-slate-700/70'
                    }`}
                  >
                    <div className="min-w-0 space-y-1">
                      <span className="px-2 py-0.5 rounded-md bg-[#2D2575] text-white text-[9.5px] font-black uppercase tracking-wider inline-block">
                        {c.course_name}
                      </span>
                      <p className="text-sm font-black text-[#1B1E28] dark:text-white truncate">
                        🥇 {c.champion?.student_name || '-'}
                      </p>
                      <p className="text-[11px] font-mono text-[#5B4BFF] truncate">
                        Reg No: {c.champion?.roll_no} • {c.champion?.total_obt}/{c.champion?.total_max}
                      </p>
                      <p className="text-[10px] text-slate-500">
                        Course Avg: <strong>{c.avgPct}%</strong> • Pass Rate: <strong>{c.passRate}%</strong>
                      </p>
                    </div>

                    <div className="flex flex-col items-end gap-2 shrink-0">
                      <RadialScoreRing pct={c.highestPct} size={50} stroke={5} color="#F36C21" textClass="text-[10px]" />
                      <button
                        type="button"
                        onClick={() => setSelectedCourse(c.course_cd)}
                        className="text-[10.5px] font-black text-[#5B4BFF] hover:underline cursor-pointer"
                      >
                        {selectedCourse.toLowerCase() === String(c.course_cd).toLowerCase() ? 'Active Filter' : 'Drill Down ➔'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Individual Topper Scorecard Modal */}
      {activeStudentModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs"
          onClick={() => setActiveStudentModal(null)}
        >
          <div
            className="bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 rounded-[24px] shadow-2xl max-w-xl w-full overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 bg-gradient-to-r from-[#2D2575] to-[#5B4BFF] text-white flex items-center justify-between gap-3">
              <div>
                <span className="text-[10px] font-mono uppercase text-amber-200 font-bold">
                  Rank #{activeStudentModal.rank} • {activeStudentModal.course_name} • Reg No: {activeStudentModal.roll_no}
                </span>
                <h3 className="text-lg font-black">{activeStudentModal.student_name}</h3>
              </div>
              <button
                type="button"
                onClick={() => setActiveStudentModal(null)}
                className="w-8 h-8 rounded-xl bg-white/15 hover:bg-white/25 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="p-3 rounded-xl bg-[#F6F8FC] dark:bg-slate-800">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Total Score</span>
                  <span className="text-sm font-black text-[#1B1E28] dark:text-white font-mono">
                    {activeStudentModal.total_obt} / {activeStudentModal.total_max}
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-indigo-50 dark:bg-indigo-950/40">
                  <span className="text-[10px] uppercase font-bold text-indigo-500 block">Overall %</span>
                  <span className="text-sm font-black text-[#5B4BFF] font-mono">
                    {activeStudentModal.overall_pct}%
                  </span>
                </div>
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40">
                  <span className="text-[10px] uppercase font-bold text-emerald-600 block">Grade</span>
                  <span className="text-sm font-black text-[#00C48C]">
                    {activeStudentModal.grade} ({activeStudentModal.status})
                  </span>
                </div>
              </div>

              {Object.keys(activeStudentModal.perExam || {}).length > 0 && (
                <div className="space-y-2">
                  <h4 className="text-xs font-black uppercase text-slate-500">Exam Tier Breakdown</h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {Object.entries<any>(activeStudentModal.perExam).map(([ex, val]) => (
                      <div key={ex} className="p-2.5 rounded-xl border border-[#E7EAF3] dark:border-slate-800 bg-[#F6F8FC] dark:bg-slate-800/60 text-center">
                        <span className="text-[10px] font-black text-[#5B4BFF] block">{ex}</span>
                        <span className="text-xs font-mono font-bold text-[#1B1E28] dark:text-white">
                          {val.obt}/{val.total}
                        </span>
                        <span className="text-[10px] font-mono text-[#00C48C] block">{val.pct ?? 0}%</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex justify-end pt-2">
                <Link
                  href="/dashboard/admin/reports/marks-report"
                  className="px-4 py-2 rounded-xl bg-[#5B4BFF] text-white text-xs font-black inline-flex items-center gap-1.5"
                >
                  Open Complete Exam Matrix Report
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
