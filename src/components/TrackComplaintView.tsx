import { AlertCircle, MapPin, Search } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { trackComplaintById } from '../lib/api.ts';
import {
  formatSqlDateTime,
  getPriorityColorClass,
  getStatusColorClass,
  type FaultReport,
  type StatusHistoryEntry,
} from '../types.ts';

interface TrackComplaintViewProps {
  initialComplaintId?: string;
}

export function TrackComplaintView({ initialComplaintId = '' }: TrackComplaintViewProps) {
  const [queryId, setQueryId] = useState(initialComplaintId);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [complaint, setComplaint] = useState<FaultReport | null>(null);
  const [history, setHistory] = useState<StatusHistoryEntry[]>([]);

  const performLookup = async (id: string) => {
    const trimmed = id.trim().toUpperCase();
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    try {
      const res = await trackComplaintById(trimmed);
      setComplaint(res.complaint);
      setHistory(res.history);
    } catch (err) {
      setComplaint(null);
      setHistory([]);
      setError(err instanceof Error ? err.message : 'Unable to locate complaint.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialComplaintId) {
      setQueryId(initialComplaintId);
      void performLookup(initialComplaintId);
    }
  }, [initialComplaintId]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void performLookup(queryId);
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <section className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8">
        <h1 className="text-xl font-semibold text-slate-900 mb-1.5">
          Track complaint status
        </h1>
        <p className="text-sm text-slate-600 mb-6">
          Enter your automatically generated complaint ID (for example, <span className="font-mono text-slate-800">CMP-2026-0001</span>) to view the latest status and full update history.
        </p>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={queryId}
              onChange={(e) => setQueryId(e.target.value)}
              placeholder="Enter Complaint ID (e.g., CMP-2026-0001)"
              className="w-full pl-10 pr-4 py-2.5 text-sm font-mono uppercase bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:border-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !queryId.trim()}
            className="px-6 py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors shrink-0 cursor-pointer"
          >
            {loading ? 'Searching…' : 'Track complaint'}
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span>Try sample IDs:</span>
          {['CMP-2026-0001', 'CMP-2026-0002', 'CMP-2026-0003'].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => {
                setQueryId(sample);
                void performLookup(sample);
              }}
              className="font-mono text-blue-700 hover:underline cursor-pointer"
            >
              {sample}
            </button>
          ))}
        </div>
      </section>

      {error && (
        <div className="flex items-start gap-2.5 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {complaint && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-6 border-b border-slate-200 flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 mb-1.5">
                <span className="font-mono tabular-nums font-medium text-slate-800">
                  {complaint.complaint_id}
                </span>
                <span aria-hidden="true">·</span>
                <span className={`font-medium ${getStatusColorClass(complaint.status)}`}>
                  {complaint.status}
                </span>
                <span aria-hidden="true">·</span>
                <span className={`font-medium ${getPriorityColorClass(complaint.priority)}`}>
                  {complaint.priority} priority
                </span>
              </div>
              <h2 className="text-lg font-semibold text-slate-900">
                {complaint.fault_category} — {complaint.location}
              </h2>
            </div>
            <div className="text-right text-xs text-slate-500">
              <p>Reported on</p>
              <p className="font-mono tabular-nums text-slate-800 mt-0.5">
                {formatSqlDateTime(complaint.reported_date)}
              </p>
            </div>
          </div>

          <div className="p-6 space-y-6">
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {complaint.description}
            </p>

            <dl className="grid sm:grid-cols-3 gap-4 pt-4 border-t border-slate-200 text-sm">
              <div>
                <dt className="text-xs text-slate-500 mb-0.5">Location</dt>
                <dd className="text-slate-900 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                  <span>{complaint.location}</span>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 mb-0.5">GPS coordinates</dt>
                <dd className="font-mono tabular-nums text-xs text-slate-800">
                  {complaint.latitude !== null && complaint.longitude !== null
                    ? `${complaint.latitude.toFixed(5)}, ${complaint.longitude.toFixed(5)}`
                    : 'Not captured'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500 mb-0.5">Assigned crew</dt>
                <dd className="text-slate-900">
                  {complaint.assigned_worker || 'Pending assignment'}
                </dd>
              </div>
            </dl>

            {(complaint.image_path || complaint.resolution_image_path) && (
              <div className="pt-4 border-t border-slate-200 grid sm:grid-cols-2 gap-4">
                {complaint.image_path && (
                  <div>
                    <p className="text-xs font-medium text-slate-500 mb-2">Reported photo (before)</p>
                    <img
                      src={complaint.image_path}
                      alt={`Reported fault at ${complaint.location}`}
                      className="max-h-72 w-full rounded-lg border border-slate-200 object-cover"
                    />
                  </div>
                )}
                {complaint.resolution_image_path && (
                  <div>
                    <p className="text-xs font-medium text-emerald-700 mb-2">Resolution proof (after)</p>
                    <img
                      src={complaint.resolution_image_path}
                      alt={`Resolved proof for ${complaint.complaint_id}`}
                      className="max-h-72 w-full rounded-lg border border-emerald-200 object-cover"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="pt-6 border-t border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900 mb-4">
                Status update history
              </h3>
              {history.length === 0 ? (
                <p className="text-sm text-slate-500">No status history entries found.</p>
              ) : (
                <ol className="divide-y divide-slate-200 border-t border-b border-slate-200">
                  {history.map((h) => (
                    <li key={h.history_id} className="py-3.5 text-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 mb-1">
                        <span className="font-medium text-slate-900">
                          {h.old_status === 'None'
                            ? h.new_status
                            : `${h.old_status} → ${h.new_status}`}
                        </span>
                        <span className="font-mono tabular-nums">
                          {formatSqlDateTime(h.updated_at)}
                        </span>
                      </div>
                      <p className="text-slate-700 leading-relaxed">{h.remarks}</p>
                      <p className="text-xs text-slate-500 mt-1">Updated by {h.updated_by}</p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
