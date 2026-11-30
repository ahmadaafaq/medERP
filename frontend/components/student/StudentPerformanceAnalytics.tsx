'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Award,
  TrendingUp,
  CalendarCheck2,
  Target,
  BarChart3,
  ArrowUpRight,
  Crown,
} from 'lucide-react';

interface StudentAnalyticsResponse {
  success: boolean;
  warning?: string;
  student: {
    id: string;
    name: string;
    roll_no: string;
    course_cd: string;
    course_name: string;
    branch_name: string;
    batch_name: string;
  } | null;
  kpis: {
    myOverallPct: number | null;
    myTotalObt: number;
    myTotalMax: number;
    myRank: number | null;
    cohortSize: number;
    percentile: number | null;
    topperPct: number | null;
    topperName: string | null;
    classAvgPct: number | null;
    attendancePct: number | null;
    classesAttended: number;
    classesConducted: number;
    subjectsEvaluated: number;
  };
  toppers: Array<{
    rank: number;
    student_name: string;
    course_cd: string;
    branch_cd: string;
    overall_pct: number;
    subjectsCount: number;
    isMe: boolean;
  }>;
  examComparison: Array<{
    examType: string;
    myObt: number | null;
    myMax: number | null;
    myPct: number | null;
    classAvgPct: number;
    topperPct: number;
  }>;
  subjectComparison: Array<{
    subject_id: string;
    subject_code: string;
    subject_name: string;
    sem_cd: string;
    myMarksObt: number;
    myMarksMax: number;
    myMarksPct: number | null;
    classAvgPct: number | null;
    subjectTopperPct: number | null;
    grade: string;
    status: string;
    exams: Record<string, { obt: number; total: number; pct: number | null }>;
    classesAttended: number;
    classesConducted: number;
    attendancePct: number | null;
  }>;
  attendanceMonthlyTrend: Array<{
    month: string;
    label: string;
    attendancePct: number;
  }>;
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

function buildStudentHeaders(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  const token = localStorage.getItem('token') || '';
  let slug =
    localStorage.getItem('tenantSlug') ||
    localStorage.getItem('selectedTenant') ||
    localStorage.getItem('institutionSlug') ||
    '';
  try {
    const raw = localStorage.getItem('user');
    if (raw) {
      const u = JSON.parse(raw);
      slug = slug || u.tenantSlug || u.firm_slug || '';
    }
  } catch {}
  slug = slug.replace(/^tenant_/, '').replace(/^tenant-/, '').trim();
  const h: Record<string, string> = {};
  if (token) h.Authorization = `Bearer ${token}`;
  if (slug) {
    h['x-tenant-slug'] = slug;
    h['x-tenant'] = slug;
  }
  return h;
}

function RadialScoreGauge({
  value,
  label,
  color,
  subText,
}: {
  value: number | null | undefined;
  label: string;
  color: string;
  subText: string;
}) {
  const pct = value !== null && value !== undefined ? Math.min(100, Math.max(0, value)) : 0;
  const radius = 28;
  const circ = 2 * Math.PI * radius;
  const dashOffset = circ - (pct / 100) * circ;

  return (
    <div className="flex items-center gap-3.5">
      <div className="relative w-16 h-16 shrink-0">
        <svg viewBox="0 0 68 68" className="w-16 h-16 -rotate-90">
          <circle cx="34" cy="34" r={radius} stroke="#E2E8F0" strokeWidth="6" fill="none" className="dark:stroke-slate-700" />
          <circle
            cx="34"
            cy="34"
            r={radius}
            stroke={value !== null && value !== undefined ? color : '#CBD5E1'}
            strokeWidth="6"
            strokeLinecap="round"
            fill="none"
            strokeDasharray={circ}
            strokeDashoffset={dashOffset}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center text-xs font-black text-[#1B1E28] dark:text-white">
          {value !== null && value !== undefined ? `${Math.round(value)}%` : '--'}
        </div>
      </div>
      <div className="min-w-0">
        <p className="text-xs font-black text-[#1B1E28] dark:text-white truncate">{label}</p>
        <p className="text-[11px] text-[#4E5969] dark:text-slate-400 mt-0.5 leading-snug">{subText}</p>
      </div>
    </div>
  );
}

export default function StudentPerformanceAnalytics({
  liveAttendancePct,
}: {
  liveAttendancePct?: number | null;
}) {
  const [data, setData] = useState<StudentAnalyticsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string>('');
  const [chartMode, setChartMode] = useState<'SUBJECTS' | 'EXAMS'>('SUBJECTS');
  const [semester, setSemester] = useState<string>('ALL');

  const fetchAnalytics = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const headers = buildStudentHeaders();
      const params = new URLSearchParams();
      if (semester !== 'ALL') params.set('semester', semester);
      if (headers['x-tenant-slug']) params.set('tenant', headers['x-tenant-slug']);

      const res = await fetch(`${API_BASE}/exams/student-analytics?${params.toString()}`, {
        headers,
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.message || 'Unable to fetch student analytics');
      setData(json);
    } catch (e: any) {
      setError(e?.message || 'Failed to load student analytics');
    } finally {
      setLoading(false);
    }
  }, [semester]);

  useEffect(() => {
    fetchAnalytics();
  }, [fetchAnalytics]);

  const effectiveAttendancePct =
    data?.kpis?.attendancePct !== null && data?.kpis?.attendancePct !== undefined
      ? data.kpis.attendancePct
      : liveAttendancePct !== null && liveAttendancePct !== undefined && Number(liveAttendancePct) > 0
      ? Number(Number(liveAttendancePct).toFixed(1))
      : null;

  const deltaFromAvg =
    data?.kpis?.myOverallPct !== null &&
    data?.kpis?.myOverallPct !== undefined &&
    data?.kpis?.classAvgPct !== null &&
    data?.kpis?.classAvgPct !== undefined
      ? Number((data.kpis.myOverallPct - data.kpis.classAvgPct).toFixed(1))
      : null;

  const gapToTopper =
    data?.kpis?.myOverallPct !== null &&
    data?.kpis?.myOverallPct !== undefined &&
    data?.kpis?.topperPct !== null &&
    data?.kpis?.topperPct !== undefined
      ? Number((data.kpis.topperPct - data.kpis.myOverallPct).toFixed(1))
      : null;

  return (
    <section className="rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-soft overflow-hidden">
      {/* Banner Header */}
      <div className="p-5 sm:p-6 bg-gradient-to-r from-[#2D2575] via-[#3A2F96] to-[#5B4BFF] text-white flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/15 border border-white/20 text-[11px] font-black uppercase tracking-wider">
              <TrendingUp className="w-3.5 h-3.5 text-[#00C48C]" />
              Personal Academic &amp; Topper Analytics
            </span>
            {data?.student?.course_name && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#F36C21]/90 text-white text-[11px] font-bold">
                {data.student.course_name}
              </span>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight">
            Marks, Attendance &amp; Course Topper Benchmark
          </h2>
          <p className="text-xs sm:text-sm text-white/80">
            Compare your subject scores and attendance side-by-side with your class average and top-ranking peers.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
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
            href="/dashboard/student/marks"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-[#2D2575] hover:bg-slate-100 text-xs font-black transition-all"
          >
            <span>Detailed Marks Card</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {error && (
        <div className="m-5 p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
          {error}
        </div>
      )}

      {loading && !data ? (
        <div className="p-6 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-24 rounded-2xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
            ))}
          </div>
          <div className="h-60 rounded-2xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        </div>
      ) : (
        <div className="p-5 sm:p-6 space-y-6">
          {/* 4-Card KPI Gauges */}
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/60 border border-[#E7EAF3] dark:border-slate-800">
              <RadialScoreGauge
                value={data?.kpis?.myOverallPct}
                label="My Overall Marks"
                color="#5B4BFF"
                subText={
                  deltaFromAvg !== null
                    ? `${deltaFromAvg >= 0 ? `+${deltaFromAvg}%` : `${deltaFromAvg}%`} vs Class Avg (${data?.kpis?.classAvgPct}%)`
                    : data?.kpis?.myTotalMax
                    ? `${data.kpis.myTotalObt} / ${data.kpis.myTotalMax} marks`
                    : 'Awaiting evaluation marks'
                }
              />
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/60 border border-[#E7EAF3] dark:border-slate-800 flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-2xl bg-[#F36C21]/15 border border-[#F36C21]/30 text-[#F36C21] flex flex-col items-center justify-center shrink-0">
                <Award className="w-5 h-5" />
                <span className="text-[11px] font-black">
                  {data?.kpis?.myRank ? `#${data.kpis.myRank}` : '--'}
                </span>
              </div>
              <div className="min-w-0">
                <p className="text-xs font-black text-[#1B1E28] dark:text-white">Course Rank</p>
                <p className="text-[11px] text-[#4E5969] dark:text-slate-400 mt-0.5">
                  {data?.kpis?.myRank
                    ? `Rank ${data.kpis.myRank} of ${data.kpis.cohortSize}${data.kpis.percentile !== null ? ` (${data.kpis.percentile}%ile)` : ''}`
                    : 'Rank updates once marks publish'}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/60 border border-[#E7EAF3] dark:border-slate-800 flex items-center gap-3.5">
              <div className="w-14 h-14 rounded-2xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 flex flex-col items-center justify-center shrink-0">
                <Crown className="w-5 h-5" />
                <span className="text-[11px] font-black">
                  {data?.kpis?.topperPct !== null && data?.kpis?.topperPct !== undefined ? `${data.kpis.topperPct}%` : '--'}
                </span>
              </div>
              <div className="min-w-0">
                <p className="text-xs font-black text-[#1B1E28] dark:text-white truncate">
                  {data?.kpis?.topperName ? `Topper: ${data.kpis.topperName}` : 'Course Topper Benchmark'}
                </p>
                <p className="text-[11px] text-[#4E5969] dark:text-slate-400 mt-0.5">
                  {gapToTopper !== null
                    ? gapToTopper <= 0
                      ? 'You hold the top score!'
                      : `${gapToTopper}% behind #1 topper`
                    : 'Course highest score'}
                </p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/60 border border-[#E7EAF3] dark:border-slate-800">
              <RadialScoreGauge
                value={effectiveAttendancePct}
                label="My Attendance Score"
                color={effectiveAttendancePct !== null && effectiveAttendancePct < 75 ? '#F36C21' : '#00C48C'}
                subText={
                  effectiveAttendancePct !== null
                    ? data?.kpis?.classesConducted
                      ? `${data.kpis.classesAttended}/${data.kpis.classesConducted} classes (${effectiveAttendancePct >= 75 ? 'Safe >=75%' : 'Below 75% target'})`
                      : effectiveAttendancePct >= 75
                      ? 'Meets 75% eligibility criteria'
                      : 'Below 75% minimum threshold'
                    : 'No attendance synced yet'
                }
              />
            </div>
          </div>

          {/* Visual Benchmark Chart + Toppers Podium */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left (7 Cols): Graphical Benchmark SVG (My Score vs Class Avg vs Course Topper) */}
            <div className="lg:col-span-7 p-5 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/50 border border-[#E7EAF3] dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div>
                  <h3 className="text-sm font-black text-[#1B1E28] dark:text-white flex items-center gap-1.5">
                    <BarChart3 className="w-4 h-4 text-[#5B4BFF]" />
                    <span>My Score vs Class Avg vs Topper Peak</span>
                  </h3>
                  <p className="text-[11px] text-[#4E5969] dark:text-slate-400">
                    Side-by-side comparison across subjects or exam cycles.
                  </p>
                </div>

                <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-1 rounded-xl border border-[#E7EAF3] dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setChartMode('SUBJECTS')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer ${
                      chartMode === 'SUBJECTS' ? 'bg-[#5B4BFF] text-white' : 'text-[#4E5969] dark:text-slate-300'
                    }`}
                  >
                    By Subject
                  </button>
                  <button
                    type="button"
                    onClick={() => setChartMode('EXAMS')}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-black cursor-pointer ${
                      chartMode === 'EXAMS' ? 'bg-[#5B4BFF] text-white' : 'text-[#4E5969] dark:text-slate-300'
                    }`}
                  >
                    By Exam (UT/MID/PREU/EXTU)
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-4 text-[11px] font-bold flex-wrap">
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#5B4BFF]" /> My Score %</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#94A3B8]" /> Class Avg %</span>
                <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#00C48C]" /> Topper Peak %</span>
                {chartMode === 'SUBJECTS' && (
                  <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-[#F36C21]" /> My Attendance %</span>
                )}
              </div>

              {(() => {
                const items =
                  chartMode === 'EXAMS'
                    ? (data?.examComparison || []).map((e) => ({
                        key: e.examType,
                        label: e.examType,
                        myPct: e.myPct,
                        avgPct: e.classAvgPct,
                        topPct: e.topperPct,
                        attPct: null as number | null,
                      }))
                    : (data?.subjectComparison || []).map((s) => ({
                        key: s.subject_id,
                        label: s.subject_code,
                        myPct: s.myMarksPct,
                        avgPct: s.classAvgPct,
                        topPct: s.subjectTopperPct,
                        attPct: s.attendancePct,
                      }));

                if (items.length === 0) {
                  return (
                    <div className="py-12 text-center text-xs text-slate-400">
                      No evaluated exam scores available yet to chart comparisons.
                    </div>
                  );
                }

                const step = chartMode === 'SUBJECTS' ? 120 : 110;
                const width = Math.max(460, items.length * step + 40);

                return (
                  <div className="overflow-x-auto">
                    <svg viewBox={`0 0 ${width} 215`} className="w-full min-w-[420px] h-52">
                      {[0, 25, 50, 75, 100].map((tick) => {
                        const y = 175 - (tick / 100) * 145;
                        return (
                          <g key={tick}>
                            <line
                              x1={38}
                              y1={y}
                              x2={width - 10}
                              y2={y}
                              stroke={tick === 75 ? '#F36C21' : '#CBD5E1'}
                              strokeDasharray={tick === 75 ? '4 4' : '2 3'}
                              strokeOpacity={tick === 75 ? 0.7 : 0.45}
                              strokeWidth={1}
                            />
                            <text x={4} y={y + 4} fontSize={10} fill="#64748B" fontWeight={700}>{tick}%</text>
                          </g>
                        );
                      })}

                      {items.map((item, idx) => {
                        const cx = 54 + idx * step;
                        const myH = ((item.myPct ?? 0) / 100) * 145;
                        const avgH = ((item.avgPct ?? 0) / 100) * 145;
                        const topH = ((item.topPct ?? 0) / 100) * 145;
                        const attH = ((item.attPct ?? 0) / 100) * 145;

                        return (
                          <g key={item.key}>
                            <rect x={cx} y={175 - myH} width={18} height={Math.max(myH, 2)} rx={4} fill="#5B4BFF" />
                            <text x={cx + 9} y={170 - myH} textAnchor="middle" fontSize={9} fontWeight={800} fill="#5B4BFF">
                              {item.myPct !== null ? `${Math.round(item.myPct)}` : '-'}
                            </text>

                            <rect x={cx + 21} y={175 - avgH} width={18} height={Math.max(avgH, 2)} rx={4} fill="#94A3B8" />
                            <text x={cx + 30} y={170 - avgH} textAnchor="middle" fontSize={9} fontWeight={800} fill="#64748B">
                              {item.avgPct !== null ? `${Math.round(item.avgPct)}` : '-'}
                            </text>

                            <rect x={cx + 42} y={175 - topH} width={18} height={Math.max(topH, 2)} rx={4} fill="#00C48C" />
                            <text x={cx + 51} y={170 - topH} textAnchor="middle" fontSize={9} fontWeight={800} fill="#00C48C">
                              {item.topPct !== null ? `${Math.round(item.topPct)}` : '-'}
                            </text>

                            {chartMode === 'SUBJECTS' && (
                              <>
                                <rect x={cx + 63} y={175 - attH} width={18} height={Math.max(attH, 2)} rx={4} fill="#F36C21" />
                                <text x={cx + 72} y={170 - attH} textAnchor="middle" fontSize={9} fontWeight={800} fill="#F36C21">
                                  {item.attPct !== null ? `${Math.round(item.attPct)}` : '-'}
                                </text>
                              </>
                            )}

                            <text
                              x={cx + (chartMode === 'SUBJECTS' ? 40 : 30)}
                              y={196}
                              textAnchor="middle"
                              fontSize={10}
                              fontWeight={800}
                              fill="#334155"
                            >
                              {item.label.slice(0, 12)}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  </div>
                );
              })()}
            </div>

            {/* Right (5 Cols): Course Toppers Leaderboard */}
            <div className="lg:col-span-5 p-5 rounded-2xl bg-[#F6F8FC] dark:bg-slate-800/50 border border-[#E7EAF3] dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black text-[#1B1E28] dark:text-white flex items-center gap-1.5">
                  <Target className="w-4 h-4 text-[#F36C21]" />
                  <span>Course Toppers Leaderboard</span>
                </h3>
                <span className="text-[11px] font-bold text-[#4E5969] dark:text-slate-400">
                  Top {data?.toppers?.length || 0}
                </span>
              </div>

              {(data?.toppers || []).length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  Toppers leaderboard will appear once course assessment scores are evaluated.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {data!.toppers.map((t) => {
                    const medal = t.rank === 1 ? '🥇' : t.rank === 2 ? '🥈' : t.rank === 3 ? '🥉' : `#${t.rank}`;
                    return (
                      <div
                        key={`${t.rank}-${t.student_name}`}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 ${
                          t.isMe
                            ? 'bg-[#5B4BFF]/10 border-[#5B4BFF] ring-1 ring-[#5B4BFF]/30'
                            : 'bg-white dark:bg-slate-900 border-[#E7EAF3] dark:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="w-8 h-8 rounded-xl bg-white dark:bg-slate-800 border border-[#E7EAF3] dark:border-slate-700 flex items-center justify-center text-xs font-black shrink-0">
                            {medal}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-black text-[#1B1E28] dark:text-white truncate">
                              {t.student_name}
                            </p>
                            <p className="text-[10px] text-[#4E5969] dark:text-slate-400">
                              {t.course_cd} &middot; {t.subjectsCount} subjects
                            </p>
                          </div>
                        </div>
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 shrink-0">
                          {t.overall_pct}%
                        </span>
                      </div>
                    );
                  })}

                  {data?.kpis?.myRank && data.kpis.myRank > 5 && (
                    <div className="p-3 rounded-xl bg-[#5B4BFF]/10 border border-[#5B4BFF] flex items-center justify-between text-xs font-black text-[#5B4BFF]">
                      <span>Your Standing: Rank #{data.kpis.myRank}</span>
                      <span>{data.kpis.myOverallPct}%</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Subject-Wise Marks + Attendance Combined Matrix */}
          <div className="rounded-2xl border border-[#E7EAF3] dark:border-slate-800 overflow-hidden">
            <div className="px-4 py-3 bg-[#F6F8FC] dark:bg-slate-800/80 border-b border-[#E7EAF3] dark:border-slate-700 flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-xs font-black uppercase tracking-wider text-[#1B1E28] dark:text-white flex items-center gap-1.5">
                <CalendarCheck2 className="w-4 h-4 text-[#00C48C]" />
                <span>Subject-Wise Marks &amp; Attendance Scorecard</span>
              </h3>
              <span className="text-[11px] font-bold text-[#4E5969] dark:text-slate-400">
                {data?.subjectComparison?.length || 0} subjects tracked
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-white dark:bg-slate-900 border-b border-[#E7EAF3] dark:border-slate-800 text-[11px] font-black uppercase text-[#4E5969] dark:text-slate-400">
                    <th className="py-2.5 px-4">Subject</th>
                    <th className="py-2.5 px-3 text-center">UT / MID / PREU / EXTU</th>
                    <th className="py-2.5 px-3 text-center">My Marks</th>
                    <th className="py-2.5 px-3 text-center">Class Avg</th>
                    <th className="py-2.5 px-3 text-center">Subject Topper</th>
                    <th className="py-2.5 px-3 text-center">Classes</th>
                    <th className="py-2.5 px-4 text-center">Attendance %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E7EAF3] dark:divide-slate-800 text-xs">
                  {(data?.subjectComparison || []).length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-8 text-center text-slate-400">
                        No subject marks or attendance records found yet.
                      </td>
                    </tr>
                  ) : (
                    data!.subjectComparison.map((s) => (
                      <tr key={s.subject_id} className="hover:bg-[#F6F8FC] dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <div className="font-black text-[#1B1E28] dark:text-white">{s.subject_name}</div>
                          <div className="text-[10px] font-mono text-[#5B4BFF] font-bold">
                            {s.subject_code} &middot; Sem {s.sem_cd}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center">
                          <div className="flex items-center justify-center gap-1 flex-wrap">
                            {(['UT', 'MID', 'PREU', 'EXTU'] as const).map((ex) =>
                              s.exams?.[ex] ? (
                                <span
                                  key={ex}
                                  className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-[#1B1E28] dark:text-slate-200"
                                >
                                  {ex}:{s.exams[ex].obt}/{s.exams[ex].total}
                                </span>
                              ) : null,
                            )}
                            {Object.keys(s.exams || {}).length === 0 && <span className="text-slate-400">-</span>}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-center">
                          {s.myMarksPct !== null ? (
                            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black bg-[#5B4BFF]/10 text-[#5B4BFF]">
                              {s.myMarksPct}% ({s.grade})
                            </span>
                          ) : (
                            <span className="text-slate-400">--</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-center font-bold text-[#4E5969] dark:text-slate-300">
                          {s.classAvgPct !== null ? `${s.classAvgPct}%` : '--'}
                        </td>
                        <td className="py-3 px-3 text-center font-black text-[#00C48C]">
                          {s.subjectTopperPct !== null ? `${s.subjectTopperPct}%` : '--'}
                        </td>
                        <td className="py-3 px-3 text-center font-bold">
                          {s.classesConducted > 0 ? `${s.classesAttended}/${s.classesConducted}` : '-'}
                        </td>
                        <td className="py-3 px-4 text-center">
                          {s.attendancePct !== null ? (
                            <span
                              className={`px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
                                s.attendancePct >= 75
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300'
                                  : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300'
                              }`}
                            >
                              {s.attendancePct}%
                            </span>
                          ) : (
                            <span className="text-slate-400">--</span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
