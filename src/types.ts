export const FAULT_CATEGORIES = [
  'Damaged Roads',
  'Potholes',
  'Broken Streetlights',
  'Drainage Problems',
  'Garbage Overflow',
  'Water Leakage',
  'Other Street Problems',
] as const;

export const COMPLAINT_STATUSES = [
  'Pending',
  'Under Review',
  'Assigned',
  'In Progress',
  'Resolved',
  'Rejected',
] as const;

export const PRIORITY_LEVELS = ['Low', 'Medium', 'High', 'Critical'] as const;

export type FaultCategory = (typeof FAULT_CATEGORIES)[number];
export type ComplaintStatus = (typeof COMPLAINT_STATUSES)[number];
export type PriorityLevel = (typeof PRIORITY_LEVELS)[number];

export interface AuthUser {
  role: 'citizen' | 'admin';
  user_id?: number;
  admin_id?: number;
  name: string;
  username?: string;
  email?: string;
  mobile_number?: string;
  created_at?: string;
}

export interface FaultReport {
  complaint_id: string;
  user_id?: number;
  citizen_name?: string;
  citizen_email?: string;
  mobile_number?: string;
  fault_category: FaultCategory;
  description: string;
  location: string;
  latitude: number | null;
  longitude: number | null;
  image_path: string | null;
  resolution_image_path: string | null;
  reported_date: string;
  status: ComplaintStatus;
  priority: PriorityLevel;
  assigned_worker: string;
}

export interface StatusHistoryEntry {
  history_id: number;
  complaint_id: string;
  old_status: string;
  new_status: string;
  updated_by: string;
  remarks: string;
  updated_at: string;
}

export interface CitizenSummary {
  user_id: number;
  name: string;
  email: string;
  mobile_number: string;
  created_at: string;
  report_count: number;
}

export interface SummaryResponse {
  totals: {
    total: number;
    pending: number;
    in_progress: number;
    resolved: number;
    rejected: number;
  };
  byCategory: { name: string; count: number }[];
  byArea: { name: string; count: number }[];
  recentPublic: {
    complaint_id: string;
    fault_category: FaultCategory;
    location: string;
    reported_date: string;
    status: ComplaintStatus;
    priority: PriorityLevel;
  }[];
}

export interface StorageStats {
  dbBytes: number;
  maxUploadMb: number;
  maxJsonMb: number;
  counts: {
    users: number;
    admins: number;
    complaints: number;
    history: number;
    files: number;
  };
  filesBytes: number;
  journalMode: string;
}

export interface SyncPayload {
  exportedAt: string;
  citizens: {
    user_id?: number;
    name: string;
    email: string;
    mobile_number: string;
    created_at: string;
  }[];
  complaints: {
    complaint_id: string;
    user_id?: number;
    citizen_name: string;
    citizen_email: string;
    mobile_number: string;
    fault_category: FaultCategory;
    description: string;
    location: string;
    latitude: number | null;
    longitude: number | null;
    image_path: string | null;
    resolution_image_path: string | null;
    reported_date: string;
    status: ComplaintStatus;
    priority: PriorityLevel;
    assigned_worker: string;
  }[];
  history: {
    history_id?: number;
    complaint_id: string;
    old_status: string;
    new_status: string;
    updated_by: string;
    remarks: string;
    updated_at: string;
  }[];
}

export function getStatusColorClass(status: string): string {
  switch (status) {
    case 'Pending':
      return 'text-amber-700';
    case 'Under Review':
      return 'text-blue-700';
    case 'Assigned':
      return 'text-indigo-700';
    case 'In Progress':
      return 'text-sky-700';
    case 'Resolved':
      return 'text-emerald-700';
    case 'Rejected':
      return 'text-red-700';
    default:
      return 'text-slate-600';
  }
}

export function getPriorityColorClass(priority: string): string {
  switch (priority) {
    case 'Critical':
      return 'text-red-700';
    case 'High':
      return 'text-orange-700';
    case 'Medium':
      return 'text-amber-700';
    default:
      return 'text-slate-600';
  }
}

export function formatSqlDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const normalized = dateStr.includes('T') ? dateStr : `${dateStr.replace(' ', 'T')}Z`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatSqlDateTime(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const normalized = dateStr.includes('T') ? dateStr : `${dateStr.replace(' ', 'T')}Z`;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
