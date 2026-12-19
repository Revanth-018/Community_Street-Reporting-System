import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  formatSqlDate,
  getPriorityColorClass,
  getStatusColorClass,
  type SummaryResponse,
} from '../types.ts';

interface AnalyticsViewProps {
  summary: SummaryResponse | null;
  loading: boolean;
  onTrackId: (id: string) => void;
  onReportClick: () => void;
}

const CATEGORY_COLORS = [
  '#1d4ed8',
  '#059669',
  '#0284c7',
  '#0d9488',
  '#2563eb',
  '#10b981',
  '#475569',
];

export function AnalyticsView({
  summary,
  loading,
  onTrackId,
  onReportClick,
}: AnalyticsViewProps) {
  const totals = summary?.totals ?? {
    total: 0,
    pending: 0,
    in_progress: 0,
    resolved: 0,
    rejected: 0,
  };

  return (
    <div className="space-y-8">
      {/* Hero strip */}
      <section className="grid lg:grid-cols-12 gap-6 items-stretch bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="lg:col-span-7 p-6 lg:p-8 flex flex-col justify-between gap-6">
          <div>
            <p className="text-xs font-medium text-emerald-700 mb-2">
              Municipal street maintenance portal
            </p>
            <h1
              className="text-2xl lg:text-3xl font-semibold tracking-tight text-slate-900 leading-tight mb-3"
              style={{ textWrap: 'balance' }}
            >
              Report street faults and track every repair to completion.
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed max-w-xl">
              Submit potholes, damaged roads, broken streetlights, drainage blocks, garbage overflow, and water leaks with photo evidence and GPS coordinates stored permanently in SQLite.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onReportClick}
              className="px-5 py-2.5 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 transition-colors cursor-pointer"
            >
              Report a new fault
            </button>
            <button
              type="button"
              onClick={() => onTrackId('CMP-2026-0001')}
              className="px-5 py-2.5 text-sm font-medium text-blue-800 bg-blue-50 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors cursor-pointer"
            >
              Track sample ID
            </button>
          </div>
        </div>
        <div className="lg:col-span-5 min-h-[220px] relative overflow-hidden bg-slate-900">
          <img
            src="/src/assets/images/hero_smart_street_grid_1797672766594.jpg"
            alt="City street corridor with smart LED streetlights"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-slate-950/60 via-transparent to-transparent"
          />
        </div>
      </section>

      {/* Summary KPI strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
        <div className="p-5 sm:p-6">
          <p className="text-xs font-medium text-slate-500">Total complaints</p>
          <p className="text-3xl font-semibold font-mono tabular-nums text-slate-900 mt-2">
            {loading ? '—' : totals.total}
          </p>
          <p className="text-xs text-slate-500 mt-1">Stored in Fault_Reports</p>
        </div>
        <div className="p-5 sm:p-6">
          <p className="text-xs font-medium text-slate-500">Pending review</p>
          <p className="text-3xl font-semibold font-mono tabular-nums text-amber-700 mt-2">
            {loading ? '—' : totals.pending}
          </p>
          <p className="text-xs text-slate-500 mt-1">Awaiting triage</p>
        </div>
        <div className="p-5 sm:p-6">
          <p className="text-xs font-medium text-slate-500">Under progress</p>
          <p className="text-3xl font-semibold font-mono tabular-nums text-blue-700 mt-2">
            {loading ? '—' : totals.in_progress}
          </p>
          <p className="text-xs text-slate-500 mt-1">Review, assigned, or active</p>
        </div>
        <div className="p-5 sm:p-6">
          <p className="text-xs font-medium text-slate-500">Resolved</p>
          <p className="text-3xl font-semibold font-mono tabular-nums text-emerald-700 mt-2">
            {loading ? '—' : totals.resolved}
          </p>
          <p className="text-xs text-slate-500 mt-1">Completed repairs</p>
        </div>
      </section>

      {/* Analytics Charts */}
      <section className="grid lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="mb-5">
            <h2 className="text-base font-semibold text-slate-900">
              Category-wise fault reports
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Distribution across municipal maintenance categories.
            </p>
          </div>
          <div className="h-72 w-full">
            {summary && summary.byCategory.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={summary.byCategory}
                  layout="vertical"
                  margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" horizontal={false} />
                  <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                  <YAxis
                    type="category"
                    dataKey="name"
                    width={136}
                    tick={{ fontSize: 12, fill: '#334155' }}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#cbd5e1',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" radius={[0, 6, 6, 0]} maxBarSize={24}>
                    {summary.byCategory.map((entry, idx) => (
                      <Cell key={entry.name} fill={CATEGORY_COLORS[idx % CATEGORY_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                No category data recorded yet.
              </div>
            )}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <div className="mb-5">
            <h2 className="text-base font-semibold text-slate-900">
              Area-wise fault reports
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Locations with the highest volume of submitted complaints.
            </p>
          </div>
          <div className="h-72 w-full">
            {summary && summary.byArea.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={summary.byArea}
                  margin={{ top: 8, right: 16, left: 0, bottom: 24 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#334155' }}
                    interval={0}
                    angle={-15}
                    textAnchor="end"
                    height={54}
                  />
                  <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#ffffff',
                      borderColor: '#cbd5e1',
                      borderRadius: '8px',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="count" fill="#059669" radius={[6, 6, 0, 0]} maxBarSize={38} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                No area data recorded yet.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Recent public complaints table */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Recent street reports</h2>
            <p className="text-xs text-slate-500">
              Select any complaint ID to inspect its live status timeline.
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-3 px-6">Complaint ID</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Street / area</th>
                <th className="py-3 px-4">Priority</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-6 text-right">Reported</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={6} className="py-3 px-6">
                      <div className="h-5 bg-slate-100 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : !summary || summary.recentPublic.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 px-6 text-center text-slate-500">
                    No complaints recorded yet.
                  </td>
                </tr>
              ) : (
                summary.recentPublic.map((row) => (
                  <tr
                    key={row.complaint_id}
                    onClick={() => onTrackId(row.complaint_id)}
                    className="hover:bg-blue-50/50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-6 font-mono text-xs tabular-nums font-medium text-blue-700 whitespace-nowrap">
                      {row.complaint_id}
                    </td>
                    <td className="py-3 px-4 text-slate-900 whitespace-nowrap">
                      {row.fault_category}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{row.location}</td>
                    <td className={`py-3 px-4 text-xs font-medium whitespace-nowrap ${getPriorityColorClass(row.priority)}`}>
                      {row.priority}
                    </td>
                    <td className={`py-3 px-4 text-xs font-medium whitespace-nowrap ${getStatusColorClass(row.status)}`}>
                      {row.status}
                    </td>
                    <td className="py-3 px-6 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                      {formatSqlDate(row.reported_date)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
