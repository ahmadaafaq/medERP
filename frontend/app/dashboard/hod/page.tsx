'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import Sidebar from '../../../components/Sidebar';
import Header from '../../../components/Header';
import RecentLessonsWidget from '../../../components/RecentLessonsWidget';
import NoticeDashboardWidget from '../../../components/notices/NoticeDashboardWidget';
import ChatDashboardWidget from '../../../components/chat/ChatDashboardWidget';
import LibraryDashboardCard from '../../../components/library/LibraryDashboardCard';
import FacultyBatchAttendanceAnalytics from '../../../components/faculty/FacultyBatchAttendanceAnalytics';
import FacultyTopperHustleBoard from '../../../components/faculty/FacultyTopperHustleBoard';
import StudentAssessmentMarksCard from '../../../components/dashboard/StudentAssessmentMarksCard';
import DepartmentTimetableCard from '../../../components/dashboard/DepartmentTimetableCard';
import AcademicComplianceWidget from '../../../components/compliance/AcademicComplianceWidget';
import HodCoursePerformanceAnalytics from '../../../components/hod/HodCoursePerformanceAnalytics';

const API_BASE = process.env.NEXT_PUBLIC_API_URL || '/api/v1';

function getTenantHeaders() {
  if (typeof window === 'undefined') return { slug: '', deptId: '', empId: '', userId: '', courseCd: '', headers: {} as Record<string, string> };
  const slug = (localStorage.getItem('tenantSlug') || localStorage.getItem('selectedTenant') || '').replace(/^tenant_/, '').replace(/^tenant-/, '') || 'default';
  const token = localStorage.getItem('token') || '';
  let u: any = {};
  try { u = JSON.parse(localStorage.getItem('user') || '{}'); } catch {}
  const deptId = (localStorage.getItem('department_id') || localStorage.getItem('departmentId') || u?.departmentId || u?.department_id || '').trim();
  const empId = (localStorage.getItem('emp_id') || u?.empId || u?.emp_id || localStorage.getItem('username') || '').trim();
  const userId = (localStorage.getItem('userId') || u?.id || u?.sub || '').trim();
  const courseCd = (localStorage.getItem('course_cd') || u?.courseCd || u?.course_cd || '').trim();
  const headers: Record<string, string> = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    'x-tenant-slug': slug,
    'x-tenant': slug,
  };
  if (userId) headers['x-user-id'] = userId;
  if (empId) headers['x-emp-id'] = empId;
  if (deptId) headers['x-department-id'] = deptId;
  return {
    slug,
    deptId,
    empId,
    userId,
    courseCd,
    headers,
  };
}

function HodQPApprovalCard() {
  const [papers, setPapers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [actioning, setActioning] = useState<string | null>(null);
  const [cardFilter, setCardFilter] = useState<'ALL' | 'PENDING_DQAC' | 'READY_HOD' | 'CHANGES' | 'DRAFT' | 'POSTPONED'>('ALL');

  const load = async () => {
    setLoading(true);
    try {
      const { slug, empId, userId, headers } = getTenantHeaders();
      const u = typeof window !== 'undefined' ? JSON.parse(localStorage.getItem('user') || '{}') : {};
      const deptId = u.department_id || u.departmentId || localStorage.getItem('department_id') || '';

      const qp = new URLSearchParams({ tenant: slug, role: 'HOD' });
      if (userId) qp.set('userId', userId);
      if (empId) qp.set('empId', empId);

      let list: any[] = [];
      try {
        const r = await fetch(`${API_BASE}/exams/papers?${qp.toString()}`, {
          headers: { ...headers, 'x-user-role': 'HOD' },
          cache: 'no-store',
        });
        if (r.ok) {
          const d = await r.json();
          list = Array.isArray(d) ? d : (d.data || []);
        }
      } catch {}

      if (list.length === 0) {
        try {
          const r2 = await fetch(`/api/v1/exams/papers?${qp.toString()}`, {
            headers: { ...headers, 'x-user-role': 'HOD' },
            cache: 'no-store',
          });
          if (r2.ok) {
            const d2 = await r2.json();
            list = Array.isArray(d2) ? d2 : (d2.data || []);
          }
        } catch {}
      }

      setPapers(list);
    } catch {
      setPapers([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const act = async (paperId: string, action: 'approve' | 'reject') => {
    setActioning(paperId);
    const remarks = action === 'reject' ? (window.prompt('Rejection reason (optional):') ?? '') : '';
    try {
      const { slug, headers } = getTenantHeaders();
      await fetch(`${API_BASE}/exams/papers/hod-action?tenant=${slug}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ paperId, action, remarks }),
      });
      await load();
    } catch {} finally {
      setActioning(null);
    }
  };

  const pendingDqacCount = papers.filter(p => p.status === 'PENDING_DQAC_APPROVAL' || p.status === 'RESUBMITTED').length;
  const readyHodCount = papers.filter(p => p.status === 'DQAC_APPROVED' || p.status === 'PENDING_HOD_APPROVAL').length;
  const changesCount = papers.filter(p => p.status === 'CHANGES_REQUESTED').length;
  const draftCount = papers.filter(p => p.status === 'DRAFT').length;
  const postponedCount = papers.filter(p => p.status === 'POSTPONED').length;

  const filteredPapers = papers.filter((p) => {
    if (cardFilter === 'DRAFT') return p.status === 'DRAFT';
    if (cardFilter === 'POSTPONED') return p.status === 'POSTPONED';
    if (cardFilter === 'PENDING_DQAC') return p.status === 'PENDING_DQAC_APPROVAL' || p.status === 'RESUBMITTED';
    if (cardFilter === 'READY_HOD') return p.status === 'DQAC_APPROVED' || p.status === 'PENDING_HOD_APPROVAL';
    if (cardFilter === 'CHANGES') return p.status === 'CHANGES_REQUESTED';
    return true;
  });

  return (
    <div className="p-6 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-sm space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-500/10 flex items-center justify-center text-xl">📋</div>
          <div>
            <h3 className="font-extrabold text-sm text-[#1B1E28] dark:text-white">Department Question Papers &amp; DQAC Audit</h3>
            <p className="text-[11px] text-slate-500">Track faculty paper submissions, DQAC quality checks &amp; HOD sign-off</p>
          </div>
        </div>
        <Link href="/dashboard/hod/qp-approvals" className="text-xs font-bold text-[#5B4BFF] hover:underline">
          View All ({papers.length}) →
        </Link>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1.5 flex-wrap pt-1">
        <button
          type="button"
          onClick={() => setCardFilter('ALL')}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
            cardFilter === 'ALL'
              ? 'bg-[#5B4BFF] text-white shadow-xs'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
          }`}
        >
          All ({papers.length})
        </button>
        <button
          type="button"
          onClick={() => setCardFilter('READY_HOD')}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
            cardFilter === 'READY_HOD'
              ? 'bg-indigo-600 text-white shadow-xs'
              : 'bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100'
          }`}
        >
          ⭐ Ready for Sign-off ({readyHodCount})
        </button>
        <button
          type="button"
          onClick={() => setCardFilter('PENDING_DQAC')}
          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
            cardFilter === 'PENDING_DQAC'
              ? 'bg-purple-600 text-white shadow-xs'
              : 'bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 hover:bg-purple-100'
          }`}
        >
          🔍 In DQAC Audit ({pendingDqacCount})
        </button>
        {draftCount > 0 && (
          <button
            type="button"
            onClick={() => setCardFilter('DRAFT')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              cardFilter === 'DRAFT'
                ? 'bg-slate-700 text-white shadow-xs'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200'
            }`}
          >
            📝 Faculty Drafts ({draftCount})
          </button>
        )}
        {postponedCount > 0 && (
          <button
            type="button"
            onClick={() => setCardFilter('POSTPONED')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              cardFilter === 'POSTPONED'
                ? 'bg-orange-600 text-white shadow-xs'
                : 'bg-orange-50 dark:bg-orange-950/40 text-orange-700 dark:text-orange-300 hover:bg-orange-100'
            }`}
          >
            ⏸️ Postponed ({postponedCount})
          </button>
        )}
        {changesCount > 0 && (
          <button
            type="button"
            onClick={() => setCardFilter('CHANGES')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
              cardFilter === 'CHANGES'
                ? 'bg-rose-600 text-white shadow-xs'
                : 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100'
            }`}
          >
            ⚠️ Changes ({changesCount})
          </button>
        )}
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-6">
          <div className="w-4 h-4 border-2 border-[#5B4BFF] border-t-transparent rounded-full animate-spin" />
          <span className="text-xs text-slate-400">Loading department papers...</span>
        </div>
      ) : filteredPapers.length === 0 ? (
        <div className="py-8 text-center space-y-2">
          <span className="text-3xl">📋</span>
          <p className="text-sm font-bold text-slate-500">No question papers matching this status</p>
        </div>
      ) : (
        <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
          {filteredPapers.map((p) => {
            const isReadyForHod = p.status === 'DQAC_APPROVED' || p.status === 'PENDING_HOD_APPROVAL';
            const isPendingDqac = p.status === 'PENDING_DQAC_APPROVAL' || p.status === 'RESUBMITTED';
            const isChangesReq = p.status === 'CHANGES_REQUESTED';
            const isApproved = p.status === 'HOD_APPROVED';

            return (
              <div
                key={p.id}
                className={`p-3.5 rounded-xl border flex flex-col gap-2 transition-all ${
                  isReadyForHod
                    ? 'bg-indigo-50/60 dark:bg-indigo-950/20 border-indigo-200 dark:border-indigo-800/40'
                    : isPendingDqac
                    ? 'bg-purple-50/50 dark:bg-purple-950/20 border-purple-200 dark:border-purple-800/40'
                    : isChangesReq
                    ? 'bg-rose-50/50 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/40'
                    : 'bg-slate-50 dark:bg-slate-800/30 border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-extrabold text-[#1B1E28] dark:text-white truncate">{p.name}</p>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{p.subject_name || p.code}</span>
                      <span> · </span>
                      <span>Faculty: <b className="text-indigo-600 dark:text-indigo-400">{p.creator_name || 'Department Faculty'}</b></span>
                      <span> · </span>
                      <span>{p.max_marks || 20}M</span>
                    </p>
                    <div className="flex items-center gap-1.5 flex-wrap mt-1">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                        isReadyForHod
                          ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-900/50 dark:text-indigo-200'
                          : isPendingDqac
                          ? 'bg-purple-100 text-purple-800 dark:bg-purple-900/50 dark:text-purple-200'
                          : isChangesReq
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-200'
                          : isApproved
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-200'
                          : 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300'
                      }`}>
                        {isReadyForHod ? '⭐ DQAC Approved (Ready for HOD Sign-off)' :
                         isPendingDqac ? '🔍 In DQAC Quality Audit' :
                         isChangesReq ? '⚠️ DQAC Changes Requested' :
                         isApproved ? '✅ HOD Approved' :
                         p.status}
                      </span>
                      {p.paper_set && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                          {p.paper_set}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex gap-1.5 flex-shrink-0 items-center">
                    {isReadyForHod ? (
                      <>
                        <button
                          onClick={() => act(p.id, 'approve')}
                          disabled={actioning === p.id}
                          className="px-2.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-extrabold disabled:opacity-50 cursor-pointer shadow-xs"
                          title="Authorize and certify paper"
                        >
                          ✓ Authorize
                        </button>
                        <Link
                          href={`/dashboard/hod/qp-approvals?paperId=${p.id}&action=review`}
                          className="px-2.5 py-1.5 rounded-lg bg-[#5B4BFF] hover:bg-[#4A3AFF] text-white text-xs font-bold transition-all shadow-xs"
                        >
                          Review
                        </Link>
                      </>
                    ) : isPendingDqac ? (
                      <Link
                        href={`/dashboard/hod/qp-approvals?paperId=${p.id}&action=preview`}
                        className="px-2.5 py-1.5 rounded-lg bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 hover:bg-purple-100 text-xs font-bold border border-purple-200 dark:border-purple-800"
                      >
                        Track Audit →
                      </Link>
                    ) : isChangesReq ? (
                      <Link
                        href={`/dashboard/hod/qp-approvals?paperId=${p.id}&action=preview`}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 hover:bg-rose-100 text-xs font-bold border border-rose-200 dark:border-rose-800"
                      >
                        View Remarks →
                      </Link>
                    ) : (
                      <Link
                        href={`/dashboard/hod/qp-approvals?paperId=${p.id}&action=print`}
                        className="px-2.5 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-300 text-xs font-bold"
                      >
                        View Paper
                      </Link>
                    )}
                  </div>
                </div>

                {/* DQAC Remarks Callout */}
                {p.dqac_remarks && (
                  <div className="text-[11px] p-2 rounded-lg bg-white/80 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <span className="font-bold text-indigo-600 dark:text-indigo-400">DQAC Directive / Remarks: </span>
                    <span className="italic">"{p.dqac_remarks}"</span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {papers.length > 0 && (
        <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1 border-t border-slate-100 dark:border-slate-800">
          <span>{papers.length} total department examination papers</span>
          <span className="font-semibold text-indigo-600 dark:text-indigo-400">{readyHodCount} awaiting HOD final sign-off</span>
        </div>
      )}
    </div>
  );
}

function HodTimetableApprovalCard() {
  const [drafts, setDrafts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [actioning, setActioning] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const { slug, empId, userId, headers } = getTenantHeaders();
      const qp = new URLSearchParams({ tenant: slug });
      // NOTE: Do NOT send departmentId for HOD requests — backend resolves HOD scope
      // from userId/empId directly (via faculty.department_id + hod_user_id).
      if (userId) qp.set('userId', userId);
      if (empId) qp.set('empId', empId);
      const r = await fetch(`${API_BASE}/exams/timetable-drafts/pending-hod-approval?${qp.toString()}`, { headers });
      const d = await r.json();
      setDrafts(Array.isArray(d) ? d : (d.data || []));
    } catch { setDrafts([]); } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const act = async (draftId: string, action: 'approve' | 'reject') => {
    setActioning(draftId);
    const remarks = action === 'reject' ? (window.prompt('Rejection reason:') ?? '') : '';
    try {
      const { slug, headers } = getTenantHeaders();
      await fetch(`${API_BASE}/exams/timetable-drafts/hod-action?tenant=${slug}`, {
        method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ draftId, action, remarks }),
      });
      await load();
    } catch { } finally { setActioning(null); }
  };

  return (
    <div className="p-6 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-sm space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-violet-500/10 flex items-center justify-center text-xl">📅</div>
          <div>
            <h3 className="font-extrabold text-sm text-[#1B1E28] dark:text-white">Timetable Approvals</h3>
            <p className="text-[11px] text-slate-500">Clerk timetable drafts awaiting HOD review</p>
          </div>
        </div>
        <Link href="/dashboard/hod/timetable-approvals" className="text-xs font-bold text-[#5B4BFF] hover:underline">Full Review &amp; Matrix →</Link>
      </div>
      {loading ? (
        <div className="flex items-center gap-2 py-4"><div className="w-4 h-4 border-2 border-[#5B4BFF] border-t-transparent rounded-full animate-spin" /><span className="text-xs text-slate-400">Loading...</span></div>
      ) : drafts.length === 0 ? (
        <div className="py-8 text-center space-y-2"><span className="text-3xl">📅</span><p className="text-sm font-bold text-slate-500">No pending timetables</p></div>
      ) : (
        <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
          {drafts.map((d) => {
            const rawSlots = typeof d.slots === 'string' ? JSON.parse(d.slots || '[]') : (d.slots || []);
            const pendingCnt = rawSlots.filter((s: any) => !s.mappingStatus || s.mappingStatus === 'PENDING').length;
            const linkedCnt = rawSlots.filter((s: any) => s.mappingStatus === 'LINKED').length;
            const totalCnt = rawSlots.length;
            const allLinked = pendingCnt === 0 && totalCnt > 0;

            return (
              <div key={d.id} className="p-3.5 rounded-xl bg-violet-50/70 dark:bg-violet-950/20 border border-violet-200 dark:border-violet-800/40 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-extrabold text-[#1B1E28] dark:text-white truncate">{d.title}</p>
                    <p className="text-[11px] text-slate-500">{d.semester ? `Sem ${d.semester}` : ''} {d.section ? `· Sec ${d.section}` : ''} {d.academic_year || ''}</p>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-black shrink-0 ${
                    allLinked ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                  }`}>
                    {allLinked ? '✓ Ready to Approve' : `🔒 ${pendingCnt} Pending`}
                  </span>
                </div>

                {/* Mapping Progress Indicator */}
                <div className="flex items-center justify-between text-[10px] font-bold text-slate-600 dark:text-slate-400">
                  <span>Planning Progress:</span>
                  <span className={allLinked ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}>
                    {linkedCnt} / {totalCnt} Lectures Linked ({totalCnt > 0 ? Math.round((linkedCnt / totalCnt) * 100) : 0}%)
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all rounded-full ${allLinked ? 'bg-emerald-500' : 'bg-amber-500'}`}
                    style={{ width: `${totalCnt > 0 ? Math.round((linkedCnt / totalCnt) * 100) : 0}%` }}
                  />
                </div>

                <div className="flex items-center justify-between pt-1">
                  <span className="text-[10px] text-slate-400">
                    {allLinked ? 'All faculties completed planning' : `Waiting for faculties to link syllabus`}
                  </span>
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      onClick={() => allLinked ? act(d.id, 'approve') : undefined}
                      disabled={actioning === d.id || !allLinked}
                      title={!allLinked ? `Approval blocked: ${pendingCnt} slot(s) still require faculty curriculum linking` : 'Approve & Go Live'}
                      className={`px-3 py-1.5 rounded-lg text-xs font-extrabold flex items-center gap-1 transition-all ${
                        allLinked
                          ? 'bg-emerald-500 hover:bg-emerald-600 text-white cursor-pointer shadow-sm'
                          : 'bg-slate-300 dark:bg-slate-700 text-slate-500 dark:text-slate-400 cursor-not-allowed opacity-75'
                      }`}
                    >
                      <span>{allLinked ? '✓' : '🔒'}</span>
                      <span>{allLinked ? 'Approve' : 'Blocked'}</span>
                    </button>
                    <button
                      onClick={() => act(d.id, 'reject')}
                      disabled={actioning === d.id}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-100 dark:bg-rose-900/30 hover:bg-rose-500 hover:text-white text-rose-600 text-xs font-extrabold disabled:opacity-50"
                    >
                      ✕ Reject
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function HodFacultyComplianceTrackerCard() {
  const [data, setData] = useState<any>({ facultyCompliance: [], totalPendingFaculties: 0 });
  const [loading, setLoading] = useState(true);
  const [reminding, setReminding] = useState<string | null>(null);
  const [remindedMap, setRemindedMap] = useState<Record<string, boolean>>({});

  const load = async () => {
    setLoading(true);
    try {
      const { slug, headers } = getTenantHeaders();
      const r = await fetch(`${API_BASE}/exams/timetable-drafts/faculty-compliance?tenant=${slug}`, { headers });
      const d = await r.json();
      setData(d || { facultyCompliance: [], totalPendingFaculties: 0 });
    } catch {
      setData({ facultyCompliance: [], totalPendingFaculties: 0 });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const sendReminder = async (fac: any) => {
    const key = fac.facultyEmpId || fac.facultyId || fac.facultyName;
    setReminding(key);
    try {
      const { slug, headers } = getTenantHeaders();
      const draftId = fac.drafts?.[0]?.id || '';
      await fetch(`${API_BASE}/exams/timetable-drafts/remind-faculty?tenant=${slug}`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draftId,
          facultyId: fac.facultyId,
          facultyEmpId: fac.facultyEmpId,
          facultyName: fac.facultyName,
        }),
      });
      setRemindedMap((prev) => ({ ...prev, [key]: true }));
      setTimeout(() => {
        setRemindedMap((prev) => ({ ...prev, [key]: false }));
      }, 5000);
    } catch (e: any) {
      alert('Failed to send reminder alert: ' + (e?.message || 'Error'));
    } finally {
      setReminding(null);
    }
  };

  const list: any[] = data?.facultyCompliance || [];

  return (
    <div className="p-6 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 shadow-sm space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-orange-500/10 flex items-center justify-center text-xl">👥</div>
          <div>
            <h3 className="font-extrabold text-sm text-[#1B1E28] dark:text-white">Faculty Schedule Planning Tracker</h3>
            <p className="text-[11px] text-slate-500">Track faculties scheduled by Clerk who haven't linked syllabus</p>
          </div>
        </div>
        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black ${
          data.totalPendingFaculties > 0 ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300' : 'bg-emerald-100 text-emerald-800'
        }`}>
          {data.totalPendingFaculties > 0 ? `${data.totalPendingFaculties} Pending Action` : 'All Faculties Ready'}
        </span>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-4"><div className="w-4 h-4 border-2 border-[#5B4BFF] border-t-transparent rounded-full animate-spin" /><span className="text-xs text-slate-400">Loading tracker...</span></div>
      ) : list.length === 0 ? (
        <div className="py-8 text-center space-y-2"><span className="text-3xl">✅</span><p className="text-sm font-bold text-slate-500">No scheduled faculty slots in draft queues</p></div>
      ) : (
        <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
          {list.map((f: any, idx: number) => {
            const key = f.facultyEmpId || f.facultyId || f.facultyName || String(idx);
            const isCompleted = f.pendingSlots === 0;
            const wasReminded = Boolean(remindedMap[key]);

            return (
              <div key={key} className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-all ${
                isCompleted
                  ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-800/40'
                  : 'bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/40'
              }`}>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-xs font-extrabold text-[#1B1E28] dark:text-white truncate">
                      {f.facultyName}
                    </p>
                    {f.facultyEmpId && (
                      <span className="text-[9.5px] font-mono px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        ID: {f.facultyEmpId}
                      </span>
                    )}
                    <span className={`text-[9.5px] font-black px-2 py-0.5 rounded-full ${
                      isCompleted ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-200' : 'bg-[#F36C21] text-white'
                    }`}>
                      {isCompleted ? '✓ Completed' : `${f.pendingSlots} Unlinked`}
                    </span>
                  </div>

                  <p className="text-[10.5px] text-slate-500 truncate">
                    Subjects: <span className="font-semibold text-slate-700 dark:text-slate-300">{f.subjects?.join(', ') || 'General'}</span>
                  </p>

                  {/* Micro Progress Bar */}
                  <div className="flex items-center gap-2 pt-0.5">
                    <div className="w-24 h-1.5 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div className={`h-full transition-all ${isCompleted ? 'bg-emerald-500' : 'bg-amber-500'}`} style={{ width: `${f.compliancePct}%` }} />
                    </div>
                    <span className="text-[10px] font-bold text-slate-500">{f.linkedSlots}/{f.totalSlots} slots ({f.compliancePct}%)</span>
                  </div>
                </div>

                <div className="shrink-0 flex items-center gap-2 self-end sm:self-center">
                  {!isCompleted ? (
                    <button
                      onClick={() => sendReminder(f)}
                      disabled={reminding === key || wasReminded}
                      className={`px-3 py-1.5 rounded-lg text-xs font-black shadow-sm flex items-center gap-1 transition-all ${
                        wasReminded
                          ? 'bg-emerald-600 text-white'
                          : 'bg-gradient-to-r from-amber-500 to-[#F36C21] hover:from-amber-600 hover:to-orange-600 text-white cursor-pointer'
                      } disabled:opacity-60`}
                    >
                      <span>{wasReminded ? '✓' : '🔔'}</span>
                      <span>{reminding === key ? 'Alerting...' : wasReminded ? 'Alert Sent!' : 'Remind'}</span>
                    </button>
                  ) : (
                    <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      <span>✓</span>
                      <span>Ready</span>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function HODDashboard() {
  const [userName, setUserName] = useState('HOD');
  const [deptName, setDeptName] = useState('');

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const storedName = localStorage.getItem('name') || localStorage.getItem('username') || 'HOD';
      setUserName(storedName);
      const storedDept = localStorage.getItem('department_name') || localStorage.getItem('departmentName') || '';
      setDeptName(storedDept);

      const token = localStorage.getItem('token') || '';
      if (token) {
        // Build tenant slug from localStorage
        const slug = (localStorage.getItem('tenantSlug') || localStorage.getItem('selectedTenant') || '')
          .replace(/^tenant_/, '').replace(/^tenant-/, '') || 'default';
        fetch(`${API_BASE}/auth/me`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'x-tenant-slug': slug,
            'x-tenant': slug,
          },
        })
          .then((r) => r.json())
          .then((data) => {
            // getMe returns a flat object; profile is nested under data.profile
            // Department name and ID come from faculty record (via profile)
            const p = data?.profile || {};
            // data itself also has departmentName/departmentId as top-level (from getMe return)
            const realName = p.name || data?.name || data?.faculty_name || storedName;
            // Use profile.department_name as the AUTHORITATIVE source (from faculty → departments join)
            // This overrides any stale localStorage value
            const realDept = p.department_name || data?.departmentName || data?.department || storedDept;
            const realDeptId = p.department_id || data?.departmentId || '';
            const realCourseCd = p.course_cd || data?.courseCd || '';
            const realEmpId = p.emp_id || data?.empId || '';
            const realUserId = data?.id || data?.sub || '';

            if (realName) {
              setUserName(realName);
              localStorage.setItem('name', realName);
            }
            // Always overwrite department info with fresh API data to clear stale localStorage
            if (realDept) {
              setDeptName(realDept);
              localStorage.setItem('department_name', realDept);
              localStorage.setItem('departmentName', realDept);
            }
            if (realDeptId) {
              localStorage.setItem('department_id', realDeptId);
              localStorage.setItem('departmentId', realDeptId);
            }
            if (realCourseCd) {
              localStorage.setItem('course_cd', realCourseCd);
              localStorage.setItem('courseCd', realCourseCd);
            }
            if (realEmpId) {
              localStorage.setItem('emp_id', realEmpId);
            }
            if (realUserId) {
              localStorage.setItem('userId', realUserId);
            }
          })
          .catch(() => {});
      }
    }
  }, []);

  const quickActions = [
    { href: '/dashboard/hod/marks-report', icon: '🏆', label: 'Dept Marks Report', desc: 'UT/MID/PREU/EXTU across courses', color: 'indigo' },
    { href: '/dashboard/hod/compliance-report', icon: '📊', label: 'Compliance Report', desc: 'Department audits', color: 'indigo' },
    { href: '/dashboard/hod/qp-approvals', icon: '📋', label: 'QP Approvals', desc: 'Review question papers', color: 'orange' },
    { href: '/dashboard/hod/timetable-approvals', icon: '📅', label: 'Timetable Review', desc: 'Approve schedules', color: 'violet' },
    { href: '/dashboard/hod/question-bank', icon: '🗂️', label: 'Question Bank', desc: 'Department questions', color: 'indigo' },
    { href: '/dashboard/faculty/schedule', icon: '🗓️', label: 'My Schedule', desc: 'Teaching timetable', color: 'emerald' },
    { href: '/dashboard/faculty/students', icon: '👥', label: 'Dept. Students', desc: 'Student roster', color: 'blue' },
  ];

  return (
    <div className="flex min-h-screen bg-[#F6F8FC] dark:bg-slate-950 text-[#1B1E28] dark:text-slate-100 font-sans">
      <Sidebar role="hod" />
      <div className="flex-1 flex flex-col min-w-0">
        <Header title={`HOD Portal${deptName ? ` — ${deptName}` : ''}`} />
        <main className="p-4 sm:p-6 md:p-8 space-y-6 max-w-7xl mx-auto w-full flex-1 overflow-x-hidden">

          {/* Banner */}
          <div className="p-6 rounded-[22px] bg-gradient-to-r from-[#2D2575] via-[#5B4BFF]/80 to-[#7867FF] shadow-xl flex items-center justify-between">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="text-[10px] px-2.5 py-0.5 rounded-md bg-white/20 text-white font-mono font-bold uppercase tracking-wider">HOD PORTAL</span>
                <span className="text-xs text-white/70">Head of Department</span>
              </div>
              <h1 className="text-2xl font-black text-white">Welcome, {userName} 👨‍🏫</h1>
              <p className="text-xs text-white/80">Approve question papers, verify timetables, oversee department academics.</p>
            </div>
            <div className="hidden sm:flex gap-3">
              <div className="p-3 rounded-xl bg-white/10 border border-white/20 text-center">
                <p className="text-[10px] text-white/70 font-bold">QP Queue</p>
                <p className="text-lg font-black text-orange-300">Approvals</p>
              </div>
              <div className="p-3 rounded-xl bg-white/10 border border-white/20 text-center">
                <p className="text-[10px] text-white/70 font-bold">Schedule</p>
                <p className="text-lg font-black text-violet-300">Review</p>
              </div>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
            {quickActions.map((a) => (
              <Link key={a.href} href={a.href} className="p-4 rounded-[22px] bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 hover:border-[#5B4BFF]/50 hover:shadow-lg transition-all group space-y-2 block">
                <div className="text-2xl">{a.icon}</div>
                <div>
                  <h3 className="font-extrabold text-sm text-[#1B1E28] dark:text-white group-hover:text-[#5B4BFF] transition-colors">{a.label}</h3>
                  <p className="text-[10px] text-slate-500">{a.desc}</p>
                </div>
              </Link>
            ))}
          </div>

          {/* HOD Linked Course-Branch Performance & Attendance Analytics (Overall Comparison + Separate Course View) */}
          <HodCoursePerformanceAnalytics />

          {/* Academic & Operational Compliance Monitoring Widget */}
          <AcademicComplianceWidget role="hod" />

          {/* HOD Approval Panels */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <HodQPApprovalCard />
            <HodTimetableApprovalCard />
          </div>

          {/* Dedicated Faculty Schedule Planning Compliance Tracker */}
          <HodFacultyComplianceTrackerCard />

          {/* Chat + Notices + Lessons */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            <ChatDashboardWidget role="HOD" chatUrl="/dashboard/hod/chat" />
            <NoticeDashboardWidget role="faculty" />
            <RecentLessonsWidget role="HOD" />
          </div>

          {/* Analytics */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <FacultyBatchAttendanceAnalytics />
            <FacultyTopperHustleBoard />
          </div>

          {/* Marks + Timetable */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5"><StudentAssessmentMarksCard role="hod" /></div>
            <div className="lg:col-span-7"><DepartmentTimetableCard role="hod" /></div>
          </div>

          <LibraryDashboardCard role="faculty" />
        </main>
      </div>
    </div>
  );
}
