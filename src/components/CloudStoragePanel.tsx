import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudDownload,
  CloudUpload,
  Database,
  HardDrive,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { auth } from '../firebase.ts';
import { fetchAdminStorageStats } from '../lib/api.ts';
import {
  connectCloudSync,
  disconnectCloudSync,
  getCloudCounts,
  pullCloudToSqlite,
  pushSqliteToCloud,
} from '../lib/cloudSync.ts';
import type { StorageStats } from '../types.ts';

interface CloudStoragePanelProps {
  token: string | null;
  onRestored: () => void;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function CloudStoragePanel({ token, onRestored }: CloudStoragePanelProps) {
  const [stats, setStats] = useState<StorageStats | null>(null);
  const [cloudUser, setCloudUser] = useState<User | null>(auth.currentUser);
  const [cloudCounts, setCloudCounts] = useState<{ complaints: number; citizens: number } | null>(null);
  const [busy, setBusy] = useState<'connect' | 'push' | 'pull' | 'refresh' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    try {
      const data = await fetchAdminStorageStats(token);
      setStats(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load storage stats.');
    }
  }, [token]);

  const loadCloudCounts = useCallback(async () => {
    if (!auth.currentUser) {
      setCloudCounts(null);
      return;
    }
    try {
      const counts = await getCloudCounts();
      setCloudCounts(counts);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message.startsWith('{')
            ? 'Unable to read cloud backup counts. Verify this Google account has admin access.'
            : err.message
          : 'Unable to check cloud backup.'
      );
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setCloudUser(u);
      if (u) {
        void loadCloudCounts();
      } else {
        setCloudCounts(null);
      }
    });
    return unsub;
  }, [loadCloudCounts]);

  const handleConnect = async () => {
    setBusy('connect');
    setError(null);
    setMessage(null);
    try {
      const u = await connectCloudSync();
      setCloudUser(u);
      setMessage(`Connected to permanent cloud storage as ${u.email}.`);
      await loadCloudCounts();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      setBusy(null);
    }
  };

  const handleDisconnect = async () => {
    setError(null);
    setMessage(null);
    await disconnectCloudSync();
    setCloudCounts(null);
    setMessage('Disconnected from Google Cloud Sync.');
  };

  const handlePush = async () => {
    setBusy('push');
    setError(null);
    setMessage(null);
    try {
      const res = await pushSqliteToCloud(token);
      setMessage(
        `Backed up ${res.complaints} complaints, ${res.citizens} citizen profiles, and ${res.history} new status entries permanently to Firestore.`
      );
      await loadCloudCounts();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message.startsWith('{')
            ? 'Cloud backup denied. Sign in with the authorized admin Google account.'
            : err.message
          : 'Cloud backup failed.'
      );
    } finally {
      setBusy(null);
    }
  };

  const handlePull = async () => {
    setBusy('pull');
    setError(null);
    setMessage(null);
    try {
      const res = await pullCloudToSqlite(token);
      setMessage(
        `Restored ${res.importedComplaints} complaints, ${res.importedCitizens} citizen profiles, and ${res.importedHistory} status entries from Firestore into SQLite.`
      );
      await loadStats();
      onRestored();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message.startsWith('{')
            ? 'Cloud restore denied. Sign in with the authorized admin Google account.'
            : err.message
          : 'Cloud restore failed.'
      );
    } finally {
      setBusy(null);
    }
  };

  const handleRefresh = async () => {
    setBusy('refresh');
    setError(null);
    await Promise.all([loadStats(), loadCloudCounts()]);
    setBusy(null);
  };

  return (
    <div className="space-y-5">
      {error && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {message && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{message}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Database className="w-5 h-5 text-blue-700" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Local SQLite Storage</h2>
                <p className="text-xs text-slate-500">
                  Expanded capacity · direct flush ({stats?.journalMode || 'delete'} mode)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={busy !== null}
              className="p-2 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
              aria-label="Refresh storage stats"
            >
              <RefreshCw className={`w-4 h-4 ${busy === 'refresh' ? 'animate-spin' : ''}`} />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <p className="text-xs text-slate-500">Database size</p>
              <p className="font-semibold text-slate-900 font-mono mt-0.5">
                {stats ? formatBytes(stats.dbBytes) : '—'}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <p className="text-xs text-slate-500">Max photo upload</p>
              <p className="font-semibold text-emerald-700 font-mono mt-0.5">
                {stats ? `${stats.maxUploadMb} MB / photo` : '15 MB / photo'}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <p className="text-xs text-slate-500">Stored complaints</p>
              <p className="font-semibold text-slate-900 font-mono mt-0.5">
                {stats ? stats.counts.complaints : '—'}
              </p>
            </div>
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
              <p className="text-xs text-slate-500">Archived photos in SQL</p>
              <p className="font-semibold text-slate-900 font-mono mt-0.5">
                {stats ? `${stats.counts.files} (${formatBytes(stats.filesBytes)})` : '—'}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2 text-xs text-slate-600 pt-1">
            <HardDrive className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
            <span>
              All new fault and resolution proof photos are saved to both <code className="font-mono">uploads/</code> and inside SQLite so they automatically restore if disk files clear. JSON sync payloads support up to {stats?.maxJsonMb ?? 10} MB.
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Cloud className="w-5 h-5 text-emerald-700" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Permanent Cloud Backup (Firestore)</h2>
                <p className="text-xs text-slate-500">Survives restarts and syncs across Dev & Shared URLs</p>
              </div>
            </div>
          </div>

          {!cloudUser ? (
            <div className="space-y-3 pt-1">
              <p className="text-sm text-slate-600">
                Connect your admin Google account to save all complaints, status histories, and citizen metadata permanently to Firestore. Password hashes are never uploaded.
              </p>
              <button
                type="button"
                onClick={() => void handleConnect()}
                disabled={busy !== null}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
              >
                <Cloud className="w-4 h-4" />
                {busy === 'connect' ? 'Connecting…' : 'Connect Google Cloud Sync'}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-emerald-50/70 border border-emerald-200">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-emerald-800">Connected account</p>
                  <p className="text-sm text-slate-900 truncate">{cloudUser.email}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDisconnect()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                  <p className="text-xs text-slate-500">Cloud complaints</p>
                  <p className="font-semibold text-emerald-700 font-mono mt-0.5">
                    {cloudCounts ? cloudCounts.complaints : '—'}
                  </p>
                </div>
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80">
                  <p className="text-xs text-slate-500">Cloud citizen profiles</p>
                  <p className="font-semibold text-emerald-700 font-mono mt-0.5">
                    {cloudCounts ? cloudCounts.citizens : '—'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void handlePush()}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <CloudUpload className="w-4 h-4" />
                  {busy === 'push' ? 'Backing up…' : 'Save SQLite → Cloud'}
                </button>
                <button
                  type="button"
                  onClick={() => void handlePull()}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
                >
                  <CloudDownload className="w-4 h-4" />
                  {busy === 'pull' ? 'Restoring…' : 'Restore Cloud → SQLite'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
