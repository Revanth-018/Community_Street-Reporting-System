import { AlertCircle, Calendar, CheckCircle2, Download, Search, Trash2, Upload, X } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  deleteAdminComplaint,
  downloadAdminBackup,
  fetchAdminCitizens,
  fetchAdminComplaints,
  updateAdminComplaint,
} from '../lib/api.ts';
import { CloudStoragePanel } from './CloudStoragePanel.tsx';
import {
  type CitizenSummary,
  COMPLAINT_STATUSES,
  type ComplaintStatus,
  FAULT_CATEGORIES,
  type FaultReport,
  formatSqlDate,
  formatSqlDateTime,
  getPriorityColorClass,
  getStatusColorClass,
  PRIORITY_LEVELS,
  type PriorityLevel,
} from '../types.ts';

interface AdminDashboardProps {
  token: string | null;
  onDataChanged: () => void;
}

type DatePreset = 'all' | 'today' | '7d' | '30d' | 'month' | 'custom';
type AdminSubView = 'complaints' | 'citizens' | 'storage';

const ADMIN_FILTERS_KEY = 'ss_admin_filters';
const VALID_SUB_VIEWS: AdminSubView[] = ['complaints', 'citizens', 'storage'];
const VALID_PRESETS: DatePreset[] = ['all', 'today', '7d', '30d', 'month', 'custom'];

interface SavedAdminFilters {
  subView: AdminSubView;
  search: string;
  categoryFilter: string;
  locationFilter: string;
  statusFilter: string;
  datePreset: DatePreset;
  dateFrom: string;
  dateTo: string;
}

function readSavedAdminFilters(): SavedAdminFilters {
  try {
    const raw = sessionStorage.getItem(ADMIN_FILTERS_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<SavedAdminFilters>;
      return {
        subView: p.subView && VALID_SUB_VIEWS.includes(p.subView) ? p.subView : 'complaints',
        search: typeof p.search === 'string' ? p.search : '',
        categoryFilter:
          p.categoryFilter === 'all' ||
          (p.categoryFilter && (FAULT_CATEGORIES as readonly string[]).includes(p.categoryFilter))
            ? p.categoryFilter
            : 'all',
        locationFilter: typeof p.locationFilter === 'string' ? p.locationFilter : '',
        statusFilter:
          p.statusFilter === 'all' ||
          (p.statusFilter && (COMPLAINT_STATUSES as readonly string[]).includes(p.statusFilter))
            ? p.statusFilter
            : 'all',
        datePreset: p.datePreset && VALID_PRESETS.includes(p.datePreset) ? p.datePreset : 'all',
        dateFrom: typeof p.dateFrom === 'string' ? p.dateFrom : '',
        dateTo: typeof p.dateTo === 'string' ? p.dateTo : '',
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    subView: 'complaints',
    search: '',
    categoryFilter: 'all',
    locationFilter: '',
    statusFilter: 'all',
    datePreset: 'all',
    dateFrom: '',
    dateTo: '',
  };
}

function toLocalDateStr(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getPresetBounds(preset: Exclude<DatePreset, 'custom'>): { from: string; to: string } {
  if (preset === 'all') return { from: '', to: '' };
  const now = new Date();
  const today = toLocalDateStr(now);
  if (preset === 'today') return { from: today, to: today };
  if (preset === '7d') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    return { from: toLocalDateStr(start), to: today };
  }
  if (preset === '30d') {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29);
    return { from: toLocalDateStr(start), to: today };
  }
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  return { from: toLocalDateStr(monthStart), to: today };
}

export function AdminDashboard({ token, onDataChanged }: AdminDashboardProps) {
  const initialFilters = readSavedAdminFilters();
  const [subView, setSubView] = useState<AdminSubView>(initialFilters.subView);
  const [complaints, setComplaints] = useState<FaultReport[]>([]);
  const [citizens, setCitizens] = useState<CitizenSummary[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [search, setSearch] = useState(initialFilters.search);
  const [categoryFilter, setCategoryFilter] = useState(initialFilters.categoryFilter);
  const [locationFilter, setLocationFilter] = useState(initialFilters.locationFilter);
  const [statusFilter, setStatusFilter] = useState(initialFilters.statusFilter);
  const [datePreset, setDatePreset] = useState<DatePreset>(initialFilters.datePreset);
  const [dateFrom, setDateFrom] = useState(initialFilters.dateFrom);
  const [dateTo, setDateTo] = useState(initialFilters.dateTo);

  const [editing, setEditing] = useState<FaultReport | null>(null);
  const [nextStatus, setNextStatus] = useState<ComplaintStatus>('Pending');
  const [nextPriority, setNextPriority] = useState<PriorityLevel>('Medium');
  const [worker, setWorker] = useState('');
  const [remarks, setRemarks] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    try {
      const payload: SavedAdminFilters = {
        subView,
        search,
        categoryFilter,
        locationFilter,
        statusFilter,
        datePreset,
        dateFrom,
        dateTo,
      };
      sessionStorage.setItem(ADMIN_FILTERS_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, [subView, search, categoryFilter, locationFilter, statusFilter, datePreset, dateFrom, dateTo]);

  const isDateRangeInvalid = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  const applyDatePreset = (preset: Exclude<DatePreset, 'custom'>) => {
    const bounds = getPresetBounds(preset);
    setDatePreset(preset);
    setDateFrom(bounds.from);
    setDateTo(bounds.to);
    setError(null);
  };

  const loadComplaints = useCallback(async () => {
    if (dateFrom && dateTo && dateFrom > dateTo) {
      setError('Start date ("From") cannot be later than end date ("To").');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetchAdminComplaints(token, {
        search,
        category: categoryFilter,
        location: locationFilter,
        status: statusFilter,
        dateFrom,
        dateTo,
      });
      setComplaints(res.complaints);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load complaints.');
    } finally {
      setLoading(false);
    }
  }, [token, search, categoryFilter, locationFilter, statusFilter, dateFrom, dateTo]);

  const loadCitizens = useCallback(async () => {
    try {
      const res = await fetchAdminCitizens(token);
      setCitizens(res.citizens);
    } catch {
      // handled silently if tab switched
    }
  }, [token]);

  useEffect(() => {
    void loadComplaints();
  }, [loadComplaints]);

  useEffect(() => {
    if (subView === 'citizens') {
      void loadCitizens();
    }
  }, [subView, loadCitizens]);

  const openEditor = (row: FaultReport) => {
    setEditing(row);
    setNextStatus(row.status);
    setNextPriority(row.priority);
    setWorker(row.assigned_worker || '');
    setRemarks('');
    setProofFile(null);
    setProofPreview(null);
    setError(null);
    setSuccess(null);
  };

  const handleProofChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setProofFile(file);
    if (file) {
      setProofPreview(URL.createObjectURL(file));
    } else {
      setProofPreview(null);
    }
  };

  const handleSaveUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (nextStatus === 'Resolved' && !proofFile && !editing.resolution_image_path) {
      setError('Upload photo proof showing the resolved issue before marking this complaint as Resolved.');
      return;
    }
    setSaving(true);
    setError(null);
    setSuccess(null);
    try {
      const fd = new FormData();
      fd.append('status', nextStatus);
      fd.append('priority', nextPriority);
      fd.append('assigned_worker', worker);
      fd.append('remarks', remarks);
      if (proofFile) {
        fd.append('resolution_image', proofFile);
      }
      await updateAdminComplaint(token, editing.complaint_id, fd);
      setSuccess(`Updated ${editing.complaint_id} and recorded status history.`);
      setEditing(null);
      setProofFile(null);
      setProofPreview(null);
      await loadComplaints();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    setError(null);
    setSuccess(null);
    try {
      await deleteAdminComplaint(token, id);
      setSuccess(`Deleted complaint ${id} from SQLite.`);
      if (editing?.complaint_id === id) setEditing(null);
      await loadComplaints();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleBackup = async (kind: 'sql' | 'db') => {
    setError(null);
    try {
      await downloadAdminBackup(token, kind);
      setSuccess(
        kind === 'sql'
          ? 'Downloaded SQL backup script (password hashes redacted).'
          : 'Downloaded SQLite .db snapshot.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Backup failed.');
    }
  };

  const pendingCount = complaints.filter((c) => c.status === 'Pending').length;
  const resolvedCount = complaints.filter((c) => c.status === 'Resolved').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Administrator dashboard</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {complaints.length} matching records · {pendingCount} pending · {resolvedCount} resolved
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleBackup('sql')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Backup .sql
          </button>
          <button
            type="button"
            onClick={() => void handleBackup('db')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Backup .db
          </button>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-800">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{success}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex items-center p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setSubView('complaints')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subView === 'complaints'
                ? 'bg-white text-blue-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All complaints
          </button>
          <button
            type="button"
            onClick={() => setSubView('citizens')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subView === 'citizens'
                ? 'bg-white text-blue-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Registered citizens
          </button>
          <button
            type="button"
            onClick={() => setSubView('storage')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              subView === 'storage'
                ? 'bg-white text-emerald-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Storage &amp; Cloud Sync
          </button>
        </div>

        {subView === 'complaints' && (
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ID or citizen…"
                className="pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 w-48"
              />
            </div>
            <input
              type="text"
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              placeholder="Filter location…"
              className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 w-40"
            />
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">All categories</option>
              {FAULT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-3 py-1.5 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            >
              <option value="all">All statuses</option>
              {COMPLAINT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {subView === 'complaints' && (
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
            <div className="inline-flex flex-wrap items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200/80">
              {(
                [
                  { id: 'all', label: 'All time' },
                  { id: 'today', label: 'Today' },
                  { id: '7d', label: 'Last 7 days' },
                  { id: '30d', label: 'Last 30 days' },
                  { id: 'month', label: 'This month' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => applyDatePreset(preset.id)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    datePreset === preset.id
                      ? 'bg-white text-blue-800 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <span>From</span>
              <input
                type="date"
                aria-label="Filter from date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(e) => {
                  setDatePreset('custom');
                  setDateFrom(e.target.value);
                }}
                className={`px-2.5 py-1.5 text-xs font-mono bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                  isDateRangeInvalid ? 'border-red-400 text-red-700' : 'border-slate-300 text-slate-800'
                }`}
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600">
              <span>To</span>
              <input
                type="date"
                aria-label="Filter to date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(e) => {
                  setDatePreset('custom');
                  setDateTo(e.target.value);
                }}
                className={`px-2.5 py-1.5 text-xs font-mono bg-white border rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 ${
                  isDateRangeInvalid ? 'border-red-400 text-red-700' : 'border-slate-300 text-slate-800'
                }`}
              />
            </label>
            {(dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => applyDatePreset('all')}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
              >
                Clear dates
              </button>
            )}
          </div>
        </div>
      )}

      {subView === 'complaints' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-3 px-4">ID</th>
                <th className="py-3 px-4">Citizen</th>
                <th className="py-3 px-4">Category &amp; location</th>
                <th className="py-3 px-4">Priority</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Assigned worker</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 px-4 text-center text-slate-500">
                    Loading complaints…
                  </td>
                </tr>
              ) : complaints.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-slate-500">
                    {dateFrom || dateTo || search || locationFilter || categoryFilter !== 'all' || statusFilter !== 'all'
                      ? 'No complaints match your active filters or selected date range.'
                      : 'No complaints have been submitted yet.'}
                  </td>
                </tr>
              ) : (
                complaints.map((c) => (
                  <tr key={c.complaint_id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3 px-4 font-mono text-xs font-medium text-blue-700 whitespace-nowrap">
                      {c.complaint_id}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className="block text-slate-900 font-medium">{c.citizen_name}</span>
                      <span className="block text-xs font-mono text-slate-500">{c.mobile_number}</span>
                    </td>
                    <td className="py-3 px-4 max-w-xs">
                      <span className="block text-slate-900">{c.fault_category}</span>
                      <span className="block text-xs text-slate-500 truncate">{c.location}</span>
                    </td>
                    <td className={`py-3 px-4 text-xs font-medium whitespace-nowrap ${getPriorityColorClass(c.priority)}`}>
                      {c.priority}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`block text-xs font-medium ${getStatusColorClass(c.status)}`}>
                        {c.status}
                      </span>
                      {c.status === 'Resolved' && (
                        <span className="block text-[11px] text-slate-500">
                          {c.resolution_image_path ? 'Proof attached' : 'No proof'}
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {c.assigned_worker || 'Unassigned'}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditor(c)}
                          className="px-2.5 py-1 text-xs font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 cursor-pointer"
                        >
                          Manage
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete ${c.complaint_id}`}
                          onClick={() => void handleDelete(c.complaint_id)}
                          className="p-1.5 text-red-700 hover:bg-red-50 rounded-md cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-3 px-5">User ID</th>
                <th className="py-3 px-4">Name</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Mobile</th>
                <th className="py-3 px-4 text-right">Reports</th>
                <th className="py-3 px-5 text-right">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {citizens.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 px-5 text-center text-slate-500">
                    No registered citizens yet.
                  </td>
                </tr>
              ) : (
                citizens.map((u) => (
                  <tr key={u.user_id}>
                    <td className="py-3 px-5 font-mono text-xs tabular-nums text-slate-500">
                      #{u.user_id}
                    </td>
                    <td className="py-3 px-4 font-medium text-slate-900">{u.name}</td>
                    <td className="py-3 px-4 text-slate-600">{u.email}</td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-700">{u.mobile_number}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800">
                      {u.report_count}
                    </td>
                    <td className="py-3 px-5 text-right font-mono text-xs tabular-nums text-slate-500">
                      {formatSqlDate(u.created_at)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {subView === 'storage' && (
        <CloudStoragePanel
          token={token}
          onRestored={() => {
            void loadComplaints();
            void loadCitizens();
            onDataChanged();
          }}
        />
      )}

      {editing && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/35"
          role="dialog"
          aria-modal="true"
          aria-label={`Manage ${editing.complaint_id}`}
        >
          <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div>
                <p className="font-mono text-xs text-blue-700">{editing.complaint_id}</p>
                <h2 className="text-lg font-semibold text-slate-900">Manage complaint</h2>
              </div>
              <button
                type="button"
                onClick={() => setEditing(null)}
                aria-label="Close panel"
                className="p-2 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveUpdate} className="flex-1 overflow-y-auto p-6 space-y-5">
              <div className="space-y-1 text-sm">
                <p className="font-medium text-slate-900">
                  {editing.fault_category} — {editing.location}
                </p>
                <p className="text-slate-600 leading-relaxed">{editing.description}</p>
                <p className="text-xs text-slate-500 pt-1">
                  Citizen: {editing.citizen_name} · {editing.mobile_number}
                  {editing.citizen_email ? ` · ${editing.citizen_email}` : ''}
                </p>
                <p className="text-xs font-mono text-slate-500">
                  Filed: {formatSqlDateTime(editing.reported_date)}
                </p>
              </div>

              {(editing.image_path || editing.resolution_image_path) && (
                <div className="grid grid-cols-2 gap-3">
                  {editing.image_path && (
                    <div>
                      <p className="text-[11px] font-medium text-slate-500 mb-1">Reported photo (before)</p>
                      <img
                        src={editing.image_path}
                        alt={`Reported photo for ${editing.complaint_id}`}
                        className="h-36 w-full object-cover rounded-lg border border-slate-200"
                      />
                    </div>
                  )}
                  {editing.resolution_image_path && (
                    <div>
                      <p className="text-[11px] font-medium text-emerald-700 mb-1">Saved proof (after)</p>
                      <img
                        src={editing.resolution_image_path}
                        alt={`Resolution proof for ${editing.complaint_id}`}
                        className="h-36 w-full object-cover rounded-lg border border-emerald-200"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="grid grid-cols-2 gap-4 pt-4 border-t border-slate-200">
                <div>
                  <label htmlFor="adm-status" className="block text-xs font-medium text-slate-700 mb-1">
                    Status
                  </label>
                  <select
                    id="adm-status"
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value as ComplaintStatus)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {COMPLAINT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="adm-prio" className="block text-xs font-medium text-slate-700 mb-1">
                    Priority
                  </label>
                  <select
                    id="adm-prio"
                    value={nextPriority}
                    onChange={(e) => setNextPriority(e.target.value as PriorityLevel)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    {PRIORITY_LEVELS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="adm-proof" className="block text-xs font-medium text-slate-700 mb-1.5">
                  Resolution photo proof{' '}
                  {nextStatus === 'Resolved' && !editing.resolution_image_path && (
                    <span className="text-red-700">(required to mark Resolved)</span>
                  )}
                </label>
                <label
                  htmlFor="adm-proof"
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-emerald-700" />
                  <span>{proofFile ? proofFile.name : editing.resolution_image_path ? 'Replace proof photo' : 'Upload after-repair photo'}</span>
                  <input
                    id="adm-proof"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handleProofChange}
                    className="sr-only"
                  />
                </label>
                {proofPreview && (
                  <div className="mt-2.5">
                    <p className="text-[11px] font-medium text-emerald-700 mb-1">New proof preview</p>
                    <img
                      src={proofPreview}
                      alt="Resolution proof preview"
                      className="h-36 w-full max-w-xs object-cover rounded-lg border border-emerald-200"
                    />
                  </div>
                )}
              </div>

              <div>
                <label htmlFor="adm-worker" className="block text-xs font-medium text-slate-700 mb-1">
                  Assign maintenance worker / crew
                </label>
                <input
                  id="adm-worker"
                  type="text"
                  value={worker}
                  onChange={(e) => setWorker(e.target.value)}
                  placeholder="e.g., Road Crew A - Patel"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div>
                <label htmlFor="adm-remarks" className="block text-xs font-medium text-slate-700 mb-1">
                  Status remarks (saved to Status_History)
                </label>
                <textarea
                  id="adm-remarks"
                  rows={3}
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  placeholder="Add inspection findings, dispatch notes, or resolution confirmation…"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 resize-y"
                />
              </div>

              <div className="flex items-center justify-between pt-4 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => void handleDelete(editing.complaint_id)}
                  className="px-3.5 py-2 text-xs font-medium text-red-700 border border-red-200 rounded-lg hover:bg-red-50 cursor-pointer"
                >
                  Delete report
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving…' : 'Save update'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
