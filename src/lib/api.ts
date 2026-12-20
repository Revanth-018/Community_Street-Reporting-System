import type {
  AuthUser,
  CitizenSummary,
  FaultReport,
  StatusHistoryEntry,
  StorageStats,
  SummaryResponse,
  SyncPayload,
} from '../types.ts';

async function apiFetch<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(url, { ...options, headers, credentials: 'same-origin' });
  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    try {
      const data = (await response.json()) as { error?: string };
      if (data.error) message = data.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }
  return (await response.json()) as T;
}

export function fetchAdminStatus(): Promise<{ needsSetup: boolean; envConfigured: boolean }> {
  return apiFetch('/api/auth/admin-status');
}

export function registerCitizen(payload: {
  name: string;
  email: string;
  password: string;
  mobile_number: string;
}): Promise<{ token: string; user: AuthUser }> {
  return apiFetch('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginCitizen(payload: {
  email: string;
  password: string;
}): Promise<{ token: string; user: AuthUser }> {
  return apiFetch('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function setupInitialAdmin(payload: {
  username: string;
  password: string;
}): Promise<{ token: string; user: AuthUser }> {
  return apiFetch('/api/auth/admin/setup', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginAdmin(payload: {
  username: string;
  password: string;
}): Promise<{ token: string; user: AuthUser }> {
  return apiFetch('/api/auth/admin/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchCurrentUser(): Promise<{ user: AuthUser }> {
  return apiFetch('/api/auth/me');
}

export function logoutSession(token?: string | null): Promise<{ ok: boolean }> {
  return apiFetch('/api/auth/logout', { method: 'POST' }, token);
}

export function updateCitizenProfile(
  token: string | null | undefined,
  payload: { name: string; mobile_number: string }
): Promise<{ user: AuthUser }> {
  return apiFetch('/api/profile', { method: 'PUT', body: JSON.stringify(payload) }, token);
}

export function fetchSummary(): Promise<SummaryResponse> {
  return apiFetch('/api/complaints/summary');
}

export function trackComplaintById(
  complaintId: string
): Promise<{ complaint: FaultReport; history: StatusHistoryEntry[] }> {
  return apiFetch(`/api/complaints/track/${encodeURIComponent(complaintId.trim().toUpperCase())}`);
}

export function fetchMyComplaints(
  token: string | null | undefined,
  status?: string
): Promise<{ complaints: FaultReport[] }> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return apiFetch(`/api/complaints/my${qs}`, {}, token);
}

export function submitFaultReport(
  token: string | null | undefined,
  formData: FormData
): Promise<{ complaint: FaultReport }> {
  return apiFetch('/api/complaints', { method: 'POST', body: formData }, token);
}

export function fetchAdminComplaints(
  token: string | null | undefined,
  filters: {
    search?: string;
    category?: string;
    location?: string;
    status?: string;
    dateFrom?: string;
    dateTo?: string;
  }
): Promise<{ complaints: FaultReport[] }> {
  const params = new URLSearchParams();
  if (filters.search) params.set('search', filters.search);
  if (filters.category && filters.category !== 'all') params.set('category', filters.category);
  if (filters.location) params.set('location', filters.location);
  if (filters.status && filters.status !== 'all') params.set('status', filters.status);
  if (filters.dateFrom) params.set('date_from', filters.dateFrom);
  if (filters.dateTo) params.set('date_to', filters.dateTo);
  const qs = params.toString() ? `?${params.toString()}` : '';
  return apiFetch(`/api/admin/complaints${qs}`, {}, token);
}

export function updateAdminComplaint(
  token: string | null | undefined,
  complaintId: string,
  payload: FormData
): Promise<{ complaint: FaultReport; history: StatusHistoryEntry[] }> {
  return apiFetch(
    `/api/admin/complaints/${encodeURIComponent(complaintId)}`,
    { method: 'PATCH', body: payload },
    token
  );
}

export function deleteAdminComplaint(
  token: string | null | undefined,
  complaintId: string
): Promise<{ ok: boolean; deletedId: string }> {
  return apiFetch(
    `/api/admin/complaints/${encodeURIComponent(complaintId)}`,
    { method: 'DELETE' },
    token
  );
}

export function fetchAdminCitizens(token: string | null | undefined): Promise<{ citizens: CitizenSummary[] }> {
  return apiFetch('/api/admin/citizens', {}, token);
}

export async function downloadAdminBackup(
  token: string | null | undefined,
  kind: 'sql' | 'db'
): Promise<void> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  const response = await fetch(`/api/admin/backup/${kind}`, {
    headers,
    credentials: 'same-origin',
  });
  if (!response.ok) {
    throw new Error('Failed to generate database backup.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = kind === 'sql' ? 'smart_street_faults_backup.sql' : 'smart_street_faults.db';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function fetchFlaskFiles(): Promise<{ files: { path: string; size: number }[] }> {
  return apiFetch('/api/flask-project/files');
}

export function fetchFlaskFileContent(filePath: string): Promise<{ path: string; content: string }> {
  return apiFetch(`/api/flask-project/file?path=${encodeURIComponent(filePath)}`);
}

export function fetchAdminStorageStats(token?: string | null): Promise<StorageStats> {
  return apiFetch('/api/admin/storage-stats', {}, token);
}

export function exportAdminSyncPayload(token?: string | null): Promise<SyncPayload> {
  return apiFetch('/api/admin/sync/export', {}, token);
}

export function importAdminSyncPayload(
  token: string | null | undefined,
  payload: SyncPayload
): Promise<{
  ok: boolean;
  importedComplaints: number;
  importedHistory: number;
  importedCitizens: number;
}> {
  return apiFetch(
    '/api/admin/sync/import',
    { method: 'POST', body: JSON.stringify(payload) },
    token
  );
}
