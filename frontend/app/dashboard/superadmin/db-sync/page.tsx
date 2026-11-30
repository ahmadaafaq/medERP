'use client';

import React, { useState, useEffect, useCallback } from 'react';
import Sidebar from '@/components/Sidebar';
import Header from '@/components/Header';

interface SchemaStat {
  schema: string;
  slug: string;
  tables: number;
  estimatedRows: number;
}

interface BackupFile {
  fileName: string;
  sizeBytes: number;
  modifiedAt: string;
  isLatest: boolean;
}

interface BackupTenantFolder {
  schema: string;
  slug: string;
  folderPath: string;
  files: BackupFile[];
}

interface SyncReportRow {
  schema: string;
  tablesSynced: number;
  rowsSynced: number;
  preSyncBackup?: string;
  durationMs: number;
  error?: string;
}

interface SyncSchemaProgress {
  schema: string;
  slug: string;
  status: 'PENDING' | 'BACKING_UP' | 'SYNCING' | 'DONE' | 'ERROR';
  progressPct: number;
  tablesTotal: number;
  tablesSynced: number;
  rowsSynced: number;
  currentTable?: string;
  preSyncBackup?: string;
  durationMs: number;
  error?: string;
}

interface SyncJobState {
  jobId: string;
  direction: 'LOCAL_TO_LIVE' | 'LIVE_TO_LOCAL';
  status: 'RUNNING' | 'COMPLETED' | 'FAILED';
  startedAt: string;
  finishedAt?: string;
  totalSchemas: number;
  completedSchemas: number;
  overallPct: number;
  totalRowsSynced: number;
  error?: string;
  schemas: SyncSchemaProgress[];
}

async function safeReadJson(res: Response): Promise<any> {
  const raw = await res.text();
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(
      raw && raw.trim()
        ? `Server returned non-JSON (${res.status}): ${raw.trim().slice(0, 140)}`
        : `Server returned empty/invalid response (${res.status}).`,
    );
  }
}

export default function SuperAdminDbSyncPage() {
  const [liveHost, setLiveHost] = useState('');
  const [livePort, setLivePort] = useState('5432');
  const [liveDb, setLiveDb] = useState('unicampus_erp');
  const [liveUser, setLiveUser] = useState('unicampus');
  const [livePassword, setLivePassword] = useState('');
  const [liveSsl, setLiveSsl] = useState(false);

  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [backingUp, setBackingUp] = useState(false);
  const [restoringKey, setRestoringKey] = useState<string | null>(null);

  const [localInfo, setLocalInfo] = useState<{
    connected: boolean;
    host?: string;
    port?: string;
    database?: string;
    version?: string;
    schemas: SchemaStat[];
  } | null>(null);

  const [liveInfo, setLiveInfo] = useState<{
    connected: boolean;
    version?: string;
    message?: string;
    schemas?: SchemaStat[];
  } | null>(null);

  const [backupRoot, setBackupRoot] = useState('/var/backups/mederp');
  const [backupTenants, setBackupTenants] = useState<BackupTenantFolder[]>([]);
  const [selectedTenant, setSelectedTenant] = useState('ALL');
  const [includePublic, setIncludePublic] = useState(true);
  const [syncReport, setSyncReport] = useState<SyncReportRow[]>([]);
  const [activeJob, setActiveJob] = useState<SyncJobState | null>(null);
  const pollTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    };
  }, []);

  const getHeaders = () => {
    const token = typeof window !== 'undefined' ? localStorage.getItem('token') || '' : '';
    return {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    };
  };

  const sanitizeHostInput = (raw: string) => {
    let h = raw.trim();
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(h)) {
      try {
        const u = new URL(h);
        if (u.hostname) return u.hostname;
      } catch {}
    }
    h = h.replace(/^[a-zA-Z]+:\/\//, '').split('/')[0];
    if (h.includes('@')) h = h.split('@').pop() || h;
    if (h.includes(':') && !h.startsWith('[')) h = h.split(':')[0];
    return h.trim();
  };

  const getLiveConfig = () => ({
    host: sanitizeHostInput(liveHost),
    port: parseInt(livePort || '5432', 10) || 5432,
    user: liveUser.trim(),
    password: livePassword,
    database: liveDb.trim(),
    ssl: liveSsl,
  });

  const loadBackups = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/db-sync/backups', { headers: getHeaders(), cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        const data = json?.data ?? json;
        if (data?.backupRoot) setBackupRoot(data.backupRoot);
        setBackupTenants(Array.isArray(data?.tenants) ? data.tenants : []);
      }
    } catch {}
  }, []);

  const handleTestConnections = useCallback(async (withLive = true) => {
    setTesting(true);
    try {
      const res = await fetch('/api/v1/db-sync/test-connection', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          liveConfig: withLive && liveHost.trim() ? getLiveConfig() : undefined,
        }),
      });
      const json = await safeReadJson(res);
      const data = json?.data ?? json;
      if (!res.ok) throw new Error(data?.message || 'Connection test failed');
      if (data?.backupRoot) setBackupRoot(data.backupRoot);
      setLocalInfo(data?.local || null);
      setLiveInfo(data?.live || null);
      if (withLive && liveHost.trim()) {
        setFeedback({
          type: data?.live?.connected ? 'success' : 'error',
          text: data?.live?.connected
            ? `Connected to Local (${data.local?.schemas?.length || 0} tenant schemas) and Live (${data.live?.schemas?.length || 0} tenant schemas).`
            : `Local connected, but Live failed: ${data?.live?.message || 'Check IP/port/credentials.'}`,
        });
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Failed to test database connections.' });
    } finally {
      setTesting(false);
    }
  }, [liveHost, livePort, liveDb, liveUser, livePassword, liveSsl]);

  useEffect(() => {
    handleTestConnections(false);
    loadBackups();
  }, []);

  const handleSync = async (direction: 'LOCAL_TO_LIVE' | 'LIVE_TO_LOCAL') => {
    if (!liveHost.trim() || !liveUser.trim() || !liveDb.trim()) {
      setFeedback({ type: 'error', text: 'Please enter Live PostgreSQL Host/IP, Username, and Database Name first.' });
      return;
    }
    const label =
      direction === 'LOCAL_TO_LIVE'
        ? 'Push LOCAL database -> LIVE server'
        : 'Pull LIVE server -> LOCAL database';
    if (!window.confirm(`${label} for "${selectedTenant}"?\n\nAn automatic pre-sync backup will be saved in ${backupRoot} before syncing.`)) {
      return;
    }

    if (pollTimerRef.current) clearTimeout(pollTimerRef.current);
    setSyncing(true);
    setFeedback(null);
    setSyncReport([]);
    setActiveJob(null);

    try {
      const startRes = await fetch('/api/v1/db-sync/start-job', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          direction,
          tenantSlug: selectedTenant,
          includePublic,
          liveConfig: getLiveConfig(),
        }),
      });
      const startJson = await safeReadJson(startRes);
      const startData = startJson?.data ?? startJson;
      if (!startRes.ok || startData?.success === false || !startData?.jobId) {
        throw new Error(startData?.message || startJson?.message || 'Failed to start database sync job.');
      }

      if (startData.job) setActiveJob(startData.job);
      const jobId: string = startData.jobId;

      const pollOnce = async () => {
        try {
          const pollRes = await fetch(`/api/v1/db-sync/job/${encodeURIComponent(jobId)}`, {
            headers: getHeaders(),
            cache: 'no-store',
          });
          const pollJson = await safeReadJson(pollRes);
          const pollData = pollJson?.data ?? pollJson;
          if (!pollRes.ok || !pollData?.job) {
            throw new Error(pollData?.message || pollJson?.message || 'Failed to read sync job progress.');
          }
          const job: SyncJobState = pollData.job;
          setActiveJob(job);

          if (job.status === 'RUNNING') {
            pollTimerRef.current = setTimeout(pollOnce, 600);
            return;
          }

          const finalRows: SyncReportRow[] = (job.schemas || []).map((s) => ({
            schema: s.schema,
            tablesSynced: s.tablesSynced,
            rowsSynced: s.rowsSynced,
            preSyncBackup: s.preSyncBackup,
            durationMs: s.durationMs,
            error: s.error,
          }));
          setSyncReport(finalRows);

          const failedCount = finalRows.filter((r) => r.error).length;
          if (job.status === 'FAILED') {
            setFeedback({ type: 'error', text: job.error || 'Sync job failed.' });
          } else {
            setFeedback({
              type: failedCount > 0 ? 'info' : 'success',
              text: `${label} completed! ${job.completedSchemas}/${job.totalSchemas} schema(s) processed, ${job.totalRowsSynced.toLocaleString()} row(s) synced${failedCount ? ` (${failedCount} schema warning)` : ''}.`,
            });
          }
          setSyncing(false);
          await Promise.all([handleTestConnections(true), loadBackups()]);
        } catch (pollErr: any) {
          setSyncing(false);
          setFeedback({ type: 'error', text: pollErr?.message || 'Lost sync progress connection.' });
        }
      };

      pollTimerRef.current = setTimeout(pollOnce, 500);
    } catch (err: any) {
      setSyncing(false);
      setFeedback({ type: 'error', text: err?.message || 'Database synchronization failed.' });
    }
  };

  const handleBackupNow = async (source: 'LOCAL' | 'LIVE') => {
    if (source === 'LIVE' && (!liveHost.trim() || !liveUser.trim() || !liveDb.trim())) {
      setFeedback({ type: 'error', text: 'Enter Live PostgreSQL credentials first to back up from Live.' });
      return;
    }
    setBackingUp(true);
    setFeedback(null);
    try {
      const schemaArg = selectedTenant === 'ALL' ? 'ALL' : `tenant_${selectedTenant}`;
      const res = await fetch('/api/v1/db-sync/backup', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          schema: schemaArg,
          source,
          includePublic,
          liveConfig: source === 'LIVE' ? getLiveConfig() : undefined,
        }),
      });
      const json = await safeReadJson(res);
      const data = json?.data ?? json;
      if (!res.ok) throw new Error(data?.message || json?.message || 'Backup failed.');
      setFeedback({
        type: 'success',
        text: `${source} tenant-wise backup saved to ${backupRoot} (LATEST_BACKUP.json updated).`,
      });
      await loadBackups();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Backup creation failed.' });
    } finally {
      setBackingUp(false);
    }
  };

  const handleRestore = async (schema: string, fileName: string, targetEnv: 'LOCAL' | 'LIVE') => {
    if (targetEnv === 'LIVE' && (!liveHost.trim() || !liveUser.trim() || !liveDb.trim())) {
      setFeedback({ type: 'error', text: 'Enter Live PostgreSQL credentials first to restore to Live.' });
      return;
    }
    if (!window.confirm(`Restore "${schema}/${fileName}" into ${targetEnv} PostgreSQL?`)) return;

    const key = `${schema}::${fileName}::${targetEnv}`;
    setRestoringKey(key);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/db-sync/restore', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          schema,
          fileName,
          targetEnv,
          liveConfig: targetEnv === 'LIVE' ? getLiveConfig() : undefined,
        }),
      });
      const json = await safeReadJson(res);
      const data = json?.data ?? json;
      if (!res.ok || data?.success === false) {
        throw new Error(data?.message || json?.message || 'Restore failed.');
      }
      setFeedback({
        type: 'success',
        text: `Restored ${data.rowsRestored || 0} row(s) into ${targetEnv} (${schema}) from ${fileName}.`,
      });
      await handleTestConnections(Boolean(liveHost.trim()));
    } catch (err: any) {
      setFeedback({ type: 'error', text: err?.message || 'Restore failed.' });
    } finally {
      setRestoringKey(null);
    }
  };

  const allSchemaSlugs = Array.from(
    new Set([
      ...(localInfo?.schemas?.map((s) => s.slug) || []),
      ...(liveInfo?.schemas?.map((s) => s.slug) || []),
    ]),
  ).sort();

  const fmtSize = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  return (
    <div className="flex min-h-screen bg-[#F6F8FC] dark:bg-[#0F172A] text-[#1B1E28] dark:text-slate-100 font-sans overflow-x-clip">
      <Sidebar role="owner" />
      <div className="flex-1 flex flex-col min-w-0">
        <Header title="SuperAdmin — Local ↔ Live DB Sync & Tenant Backups" />

        <main className="p-4 sm:p-6 space-y-5 flex-1 w-full">
          {/* Top Hero Card */}
          <div className="bg-gradient-to-r from-[#191544] via-[#2D2575] to-[#1E1B4B] rounded-[22px] p-6 text-white shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1.5">
                <span className="px-2.5 py-0.5 rounded-full bg-[#F36C21] text-[10px] font-black uppercase tracking-wider">
                  SuperAdmin Disaster Recovery &amp; Sync
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-[11px] font-mono">
                  {backupRoot}
                </span>
              </div>
              <h1 className="text-xl sm:text-2xl font-black tracking-tight">
                Local ↔ Live PostgreSQL Sync &amp; Tenant-Wise Backup Vault
              </h1>
              <p className="text-xs text-white/75 mt-1">
                Seed &amp; push tested Local data to Live PostgreSQL, pull Live production data to Local as a hot standby, and keep automatic tenant-wise latest backups.
              </p>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => handleBackupNow('LOCAL')}
                disabled={backingUp}
                className="px-4 py-2.5 rounded-xl bg-[#00C48C] hover:bg-[#00b07d] text-[#0F172A] text-xs font-black shadow-md cursor-pointer disabled:opacity-50"
              >
                {backingUp ? 'Backing up...' : '💾 Backup Local Tenants'}
              </button>
              <button
                type="button"
                onClick={() => handleBackupNow('LIVE')}
                disabled={backingUp || !liveHost.trim()}
                className="px-4 py-2.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold border border-white/20 cursor-pointer disabled:opacity-50"
              >
                ☁️ Backup Live Tenants
              </button>
            </div>
          </div>

          {feedback && (
            <div
              className={`p-3.5 rounded-2xl border text-xs font-bold flex items-center justify-between ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-200'
                  : feedback.type === 'error'
                  ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-200'
                  : 'bg-indigo-50 border-indigo-200 text-indigo-800'
              }`}
            >
              <span>{feedback.text}</span>
              <button onClick={() => setFeedback(null)} className="ml-3 opacity-60 hover:opacity-100">✕</button>
            </div>
          )}

          {/* Connection Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Local PostgreSQL Status */}
            <div className="bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 rounded-[22px] p-5 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-black text-[#1B1E28] dark:text-white">
                    🖥️ Local PostgreSQL (Active Instance)
                  </h2>
                  <p className="text-xs text-[#4E5969] dark:text-slate-400">
                    {localInfo?.host || 'localhost'}:{localInfo?.port || '5432'} / {localInfo?.database || 'unicampus_erp'}
                  </p>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-50 text-[#00C48C] border border-emerald-200">
                  ● CONNECTED
                </span>
              </div>
              <div className="max-h-48 overflow-y-auto rounded-xl border border-slate-100 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="py-2 px-3">Tenant Schema</th>
                      <th className="py-2 px-3 text-right">Tables</th>
                      <th className="py-2 px-3 text-right">Est. Rows</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(localInfo?.schemas || []).map((s) => (
                      <tr key={s.schema}>
                        <td className="py-2 px-3 font-mono font-bold">{s.schema}</td>
                        <td className="py-2 px-3 text-right">{s.tables}</td>
                        <td className="py-2 px-3 text-right font-bold text-[#5B4BFF]">{s.estimatedRows.toLocaleString()}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Live Server PostgreSQL Credentials */}
            <div className="bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 rounded-[22px] p-5 shadow-sm space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-black text-[#1B1E28] dark:text-white">
                    🌐 Live Server PostgreSQL Target
                  </h2>
                  <p className="text-xs text-[#4E5969] dark:text-slate-400">
                    Enter your AWS / Live Server IP, Port, and PostgreSQL credentials
                  </p>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[10px] font-black border ${
                    liveInfo?.connected
                      ? 'bg-emerald-50 text-[#00C48C] border-emerald-200'
                      : 'bg-slate-100 text-slate-500 border-slate-200'
                  }`}
                >
                  {liveInfo?.connected ? '● CONNECTED' : '○ NOT CONNECTED'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">
                    Live Server Host / IP <span className="text-[10px] font-normal text-slate-400">(no http://)</span>
                  </label>
                  <input
                    type="text"
                    value={liveHost}
                    onChange={(e) => setLiveHost(e.target.value)}
                    onBlur={(e) => setLiveHost(sanitizeHostInput(e.target.value))}
                    placeholder="e.g. 34.236.xxx.xxx (IP or domain only, no http://)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Port</label>
                  <input
                    type="text"
                    value={livePort}
                    onChange={(e) => setLivePort(e.target.value)}
                    placeholder="5432"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Database</label>
                  <input
                    type="text"
                    value={liveDb}
                    onChange={(e) => setLiveDb(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Username</label>
                  <input
                    type="text"
                    value={liveUser}
                    onChange={(e) => setLiveUser(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Password</label>
                  <input
                    type="password"
                    value={livePassword}
                    onChange={(e) => setLivePassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between pt-1">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={liveSsl}
                    onChange={(e) => setLiveSsl(e.target.checked)}
                    className="rounded"
                  />
                  Use SSL (RDS / Cloud PostgreSQL)
                </label>
                <button
                  type="button"
                  onClick={() => handleTestConnections(true)}
                  disabled={testing}
                  className="px-4 py-2 rounded-xl bg-[#5B4BFF] hover:bg-[#4a3be6] text-white text-xs font-black cursor-pointer disabled:opacity-50"
                >
                  {testing ? 'Testing...' : '🔌 Test Live Connection'}
                </button>
              </div>
            </div>
          </div>

          {/* Bidirectional Sync Action Bar */}
          <div className="bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 rounded-[22px] p-5 shadow-sm space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 flex-1">
                <div>
                  <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500 mb-1">
                    Tenant Scope
                  </label>
                  <select
                    value={selectedTenant}
                    onChange={(e) => setSelectedTenant(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold"
                  >
                    <option value="ALL">All Tenants (All Schemas)</option>
                    {allSchemaSlugs.map((slug) => (
                      <option key={slug} value={slug}>
                        tenant_{slug}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-center pb-2">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includePublic}
                      onChange={(e) => setIncludePublic(e.target.checked)}
                      className="rounded"
                    />
                    Include `public` registry (Firms, Tenants, Licenses, Menu Rights)
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => handleSync('LOCAL_TO_LIVE')}
                  disabled={syncing || !liveHost.trim()}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#5B4BFF] to-[#7867FF] hover:opacity-95 text-white text-xs font-black shadow-md shadow-[#5B4BFF]/25 cursor-pointer disabled:opacity-50"
                >
                  {syncing ? 'Syncing...' : '⬆️ Push Local → Live (Seed / Update Live)'}
                </button>
                <button
                  type="button"
                  onClick={() => handleSync('LIVE_TO_LOCAL')}
                  disabled={syncing || !liveHost.trim()}
                  className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#F36C21] to-[#F59E0B] hover:opacity-95 text-white text-xs font-black shadow-md shadow-orange-500/25 cursor-pointer disabled:opacity-50"
                >
                  {syncing ? 'Syncing...' : '⬇️ Pull Live → Local (Hot Standby Sync)'}
                </button>
              </div>
            </div>

            {activeJob && (
              <div className="rounded-2xl border border-[#E7EAF3] dark:border-slate-800 bg-[#F6F8FC] dark:bg-slate-950/60 p-4 space-y-4">
                {/* Overall Progress Header + Bar */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 font-black text-[#1B1E28] dark:text-white">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-[#5B4BFF] text-white">
                        {activeJob.direction === 'LOCAL_TO_LIVE' ? 'Local → Live' : 'Live → Local'}
                      </span>
                      <span>
                        Overall Sync Progress ({activeJob.completedSchemas} / {activeJob.totalSchemas} schemas)
                      </span>
                    </div>
                    <div className="flex items-center gap-3 font-bold">
                      <span className="text-[#00C48C]">{activeJob.totalRowsSynced.toLocaleString()} rows</span>
                      <span className="text-sm font-black text-[#5B4BFF]">
                        {activeJob.overallPct}% {activeJob.status === 'COMPLETED' ? '✅' : ''}
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-3 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        activeJob.status === 'COMPLETED'
                          ? 'bg-gradient-to-r from-[#00C48C] to-emerald-500'
                          : activeJob.status === 'FAILED'
                          ? 'bg-rose-500'
                          : 'bg-gradient-to-r from-[#5B4BFF] via-[#7867FF] to-[#00C48C]'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(2, activeJob.overallPct))}%` }}
                    />
                  </div>
                </div>

                {/* Per-Tenant Progress List */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-96 overflow-y-auto pr-1">
                  {activeJob.schemas.map((s) => {
                    const isDone = s.status === 'DONE';
                    const isErr = s.status === 'ERROR';
                    const isActive = s.status === 'SYNCING' || s.status === 'BACKING_UP';
                    return (
                      <div
                        key={s.schema}
                        className={`p-3 rounded-xl border transition-all bg-white dark:bg-slate-900 ${
                          isDone
                            ? 'border-emerald-300 dark:border-emerald-700/60'
                            : isActive
                            ? 'border-[#5B4BFF] ring-1 ring-[#5B4BFF]/30'
                            : isErr
                            ? 'border-rose-300 dark:border-rose-700/60'
                            : 'border-[#E7EAF3] dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2 min-w-0">
                            {isDone ? (
                              <span
                                title="100% Synced"
                                className="w-5 h-5 rounded-full bg-[#00C48C] text-white text-[11px] font-black flex items-center justify-center shrink-0"
                              >
                                ✓
                              </span>
                            ) : isErr ? (
                              <span className="w-5 h-5 rounded-full bg-rose-500 text-white text-[11px] font-black flex items-center justify-center shrink-0">
                                !
                              </span>
                            ) : isActive ? (
                              <span className="w-4 h-4 rounded-full border-2 border-[#5B4BFF] border-t-transparent animate-spin shrink-0" />
                            ) : (
                              <span className="w-4 h-4 rounded-full bg-slate-200 dark:bg-slate-700 shrink-0" />
                            )}
                            <span className="font-mono font-black text-[#1B1E28] dark:text-white truncate">
                              {s.schema}
                            </span>
                          </div>

                          <span
                            className={`text-[11px] font-black shrink-0 ${
                              isDone
                                ? 'text-[#00C48C]'
                                : isErr
                                ? 'text-rose-500'
                                : isActive
                                ? 'text-[#5B4BFF]'
                                : 'text-slate-400'
                            }`}
                          >
                            {isDone
                              ? '100% ✅'
                              : isErr
                              ? 'Error'
                              : isActive
                              ? `${s.progressPct}%`
                              : 'Queued'}
                          </span>
                        </div>

                        {/* Individual Tenant Bar */}
                        <div className="mt-2 w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              isDone
                                ? 'bg-[#00C48C]'
                                : isErr
                                ? 'bg-rose-500'
                                : 'bg-gradient-to-r from-[#5B4BFF] to-[#7867FF]'
                            }`}
                            style={{ width: `${isDone ? 100 : Math.min(100, s.progressPct)}%` }}
                          />
                        </div>

                        <div className="mt-1.5 flex items-center justify-between text-[10px] text-[#4E5969] dark:text-slate-400">
                          <span className="truncate">
                            {isErr
                              ? s.error
                              : isActive && s.currentTable
                              ? `${s.status === 'BACKING_UP' ? 'Backup' : `Table ${s.tablesSynced}/${s.tablesTotal}`}: ${s.currentTable}`
                              : isDone
                              ? `${s.tablesSynced} tables • ${s.rowsSynced.toLocaleString()} rows`
                              : 'Waiting...'}
                          </span>
                          {(isDone || isActive) && (
                            <span className="font-mono shrink-0 ml-2">{s.durationMs} ms</span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {syncReport.length > 0 && (
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#2D2575] text-white text-[10px] uppercase">
                    <tr>
                      <th className="py-2.5 px-3">Schema</th>
                      <th className="py-2.5 px-3 text-right">Tables</th>
                      <th className="py-2.5 px-3 text-right">Rows Synced</th>
                      <th className="py-2.5 px-3 text-right">Time</th>
                      <th className="py-2.5 px-3">Status / Pre-Sync Backup</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {syncReport.map((r) => (
                      <tr key={r.schema}>
                        <td className="py-2.5 px-3 font-mono font-bold">{r.schema}</td>
                        <td className="py-2.5 px-3 text-right">{r.tablesSynced}</td>
                        <td className="py-2.5 px-3 text-right font-black text-[#00C48C]">{r.rowsSynced.toLocaleString()}</td>
                        <td className="py-2.5 px-3 text-right font-mono">{r.durationMs} ms</td>
                        <td className="py-2.5 px-3 text-[11px]">
                          {r.error ? (
                            <span className="text-rose-600 font-bold">⚠️ {r.error}</span>
                          ) : (
                            <span className="text-emerald-700 dark:text-emerald-300 font-semibold">
                              ✅ Synced {r.preSyncBackup ? `• Backup: ${r.preSyncBackup}` : ''}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Tenant-Wise Backup Folders Explorer */}
          <div className="bg-white dark:bg-slate-900 border border-[#E7EAF3] dark:border-slate-800 rounded-[22px] p-5 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-black text-[#1B1E28] dark:text-white">
                  🗂️ Tenant-Wise Backup Vault ({backupRoot})
                </h2>
                <p className="text-xs text-[#4E5969] dark:text-slate-400">
                  Each tenant maintains its own folder with `LATEST_BACKUP.json` + last 5 timestamped snapshots.
                </p>
              </div>
              <button
                type="button"
                onClick={loadBackups}
                className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-bold cursor-pointer"
              >
                🔄 Refresh Vault
              </button>
            </div>

            {backupTenants.length === 0 ? (
              <div className="py-10 text-center text-xs font-bold text-slate-400 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl">
                No tenant backup folders found yet. Click &ldquo;Backup Local Tenants&rdquo; above to create automatic tenant folders.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {backupTenants.map((t) => (
                  <div
                    key={t.schema}
                    className="border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5 bg-slate-50/50 dark:bg-slate-950/40"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-black text-xs text-[#2D2575] dark:text-indigo-300">
                        📁 {t.schema}
                      </span>
                      <span className="text-[10px] font-bold text-slate-400">
                        {t.files.length} file(s)
                      </span>
                    </div>
                    <div className="space-y-1.5 max-h-44 overflow-y-auto">
                      {t.files.map((f) => (
                        <div
                          key={f.fileName}
                          className="flex items-center justify-between gap-2 bg-white dark:bg-slate-900 px-3 py-2 rounded-xl border border-slate-100 dark:border-slate-800 text-[11px]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {f.isLatest && (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-black">
                                  LATEST
                                </span>
                              )}
                              <span className="font-mono font-bold truncate">{f.fileName}</span>
                            </div>
                            <div className="text-[10px] text-slate-400">
                              {fmtSize(f.sizeBytes)} • {new Date(f.modifiedAt).toLocaleString()}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleRestore(t.schema, f.fileName, 'LOCAL')}
                              disabled={restoringKey !== null}
                              className="px-2.5 py-1 rounded-lg bg-[#5B4BFF]/10 hover:bg-[#5B4BFF] text-[#5B4BFF] hover:text-white font-bold text-[10px] transition cursor-pointer"
                            >
                              Restore Local
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRestore(t.schema, f.fileName, 'LIVE')}
                              disabled={restoringKey !== null || !liveHost.trim()}
                              className="px-2.5 py-1 rounded-lg bg-[#F36C21]/10 hover:bg-[#F36C21] text-[#F36C21] hover:text-white font-bold text-[10px] transition cursor-pointer disabled:opacity-40"
                            >
                              Restore Live
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
