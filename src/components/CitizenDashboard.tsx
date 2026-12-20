import { AlertCircle, CheckCircle2, Crosshair, Upload } from 'lucide-react';
import { type ChangeEvent, type FormEvent, useCallback, useEffect, useState } from 'react';
import {
  fetchMyComplaints,
  submitFaultReport,
  updateCitizenProfile,
} from '../lib/api.ts';
import {
  type AuthUser,
  FAULT_CATEGORIES,
  type FaultCategory,
  type FaultReport,
  formatSqlDate,
  getPriorityColorClass,
  getStatusColorClass,
  PRIORITY_LEVELS,
  type PriorityLevel,
} from '../types.ts';

type CitizenTab = 'report' | 'my_reports' | 'resolved' | 'profile';

const CITIZEN_DRAFT_KEY = 'ss_citizen_draft';
const VALID_CITIZEN_TABS: CitizenTab[] = ['report', 'my_reports', 'resolved', 'profile'];

interface CitizenDraftState {
  subTab: CitizenTab;
  category: FaultCategory;
  priority: PriorityLevel;
  location: string;
  description: string;
  latitude: string;
  longitude: string;
}

function readCitizenDraft(): CitizenDraftState {
  try {
    const raw = sessionStorage.getItem(CITIZEN_DRAFT_KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<CitizenDraftState>;
      return {
        subTab: p.subTab && VALID_CITIZEN_TABS.includes(p.subTab) ? p.subTab : 'report',
        category: p.category && (FAULT_CATEGORIES as readonly string[]).includes(p.category)
          ? p.category
          : 'Potholes',
        priority: p.priority && (PRIORITY_LEVELS as readonly string[]).includes(p.priority)
          ? p.priority
          : 'Medium',
        location: typeof p.location === 'string' ? p.location : '',
        description: typeof p.description === 'string' ? p.description : '',
        latitude: typeof p.latitude === 'string' ? p.latitude : '',
        longitude: typeof p.longitude === 'string' ? p.longitude : '',
      };
    }
  } catch {
    // ignore storage errors
  }
  return {
    subTab: 'report',
    category: 'Potholes',
    priority: 'Medium',
    location: '',
    description: '',
    latitude: '',
    longitude: '',
  };
}

interface CitizenDashboardProps {
  token: string | null;
  user: AuthUser;
  onUserUpdated: (user: AuthUser) => void;
  onTrackId: (id: string) => void;
  onDataChanged: () => void;
}

export function CitizenDashboard({
  token,
  user,
  onUserUpdated,
  onTrackId,
  onDataChanged,
}: CitizenDashboardProps) {
  const initialDraft = readCitizenDraft();
  const [subTab, setSubTab] = useState<CitizenTab>(initialDraft.subTab);
  const [reports, setReports] = useState<FaultReport[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Report form (draft restored across reloads)
  const [citizenName, setCitizenName] = useState(user.name);
  const [mobileNumber, setMobileNumber] = useState(user.mobile_number || '');
  const [category, setCategory] = useState<FaultCategory>(initialDraft.category);
  const [priority, setPriority] = useState<PriorityLevel>(initialDraft.priority);
  const [location, setLocation] = useState(initialDraft.location);
  const [description, setDescription] = useState(initialDraft.description);
  const [latitude, setLatitude] = useState(initialDraft.latitude);
  const [longitude, setLongitude] = useState(initialDraft.longitude);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [geoBusy, setGeoBusy] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Profile form
  const [profileName, setProfileName] = useState(user.name);
  const [profileMobile, setProfileMobile] = useState(user.mobile_number || '');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    try {
      const payload: CitizenDraftState = {
        subTab,
        category,
        priority,
        location,
        description,
        latitude,
        longitude,
      };
      sessionStorage.setItem(CITIZEN_DRAFT_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, [subTab, category, priority, location, description, latitude, longitude]);

  const loadReports = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchMyComplaints(token);
      setReports(res.complaints);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load complaints.');
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    void loadReports();
  }, [loadReports]);

  useEffect(() => {
    setProfileName(user.name);
    setProfileMobile(user.mobile_number || '');
    setCitizenName(user.name);
    setMobileNumber(user.mobile_number || '');
  }, [user]);

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null;
    setImageFile(file);
    if (file) {
      const url = URL.createObjectURL(file);
      setImagePreview(url);
    } else {
      setImagePreview(null);
    }
  };

  const handleCaptureGps = () => {
    if (!navigator.geolocation) {
      setError('Geolocation is not available in this browser.');
      return;
    }
    setGeoBusy(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatitude(pos.coords.latitude.toFixed(6));
        setLongitude(pos.coords.longitude.toFixed(6));
        setGeoBusy(false);
      },
      () => {
        setError('Could not retrieve GPS coordinates. You can enter them manually.');
        setGeoBusy(false);
      },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  };

  const handleReportSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);
    try {
      const fd = new FormData();
      fd.append('citizen_name', citizenName);
      fd.append('mobile_number', mobileNumber);
      fd.append('fault_category', category);
      fd.append('priority', priority);
      fd.append('location', location);
      fd.append('description', description);
      if (latitude.trim()) fd.append('latitude', latitude.trim());
      if (longitude.trim()) fd.append('longitude', longitude.trim());
      if (imageFile) fd.append('image', imageFile);

      const res = await submitFaultReport(token, fd);
      setSuccess(`Complaint ${res.complaint.complaint_id} saved permanently to SQLite.`);
      setLocation('');
      setDescription('');
      setLatitude('');
      setLongitude('');
      setImageFile(null);
      setImagePreview(null);
      try {
        sessionStorage.setItem(
          CITIZEN_DRAFT_KEY,
          JSON.stringify({
            subTab,
            category,
            priority,
            location: '',
            description: '',
            latitude: '',
            longitude: '',
          })
        );
      } catch {
        // ignore storage errors
      }
      await loadReports();
      onDataChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit fault report.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleProfileSave = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSavingProfile(true);
    try {
      const res = await updateCitizenProfile(token, {
        name: profileName,
        mobile_number: profileMobile,
      });
      onUserUpdated(res.user);
      setSuccess('Profile updated in Users table.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const resolvedReports = reports.filter((r) => r.status === 'Resolved');
  const displayedReports = subTab === 'resolved' ? resolvedReports : reports;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Citizen dashboard</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Signed in as {user.name} · {reports.length} submitted reports · {resolvedReports.length} resolved
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          {[
            { id: 'report' as CitizenTab, label: 'Report a fault' },
            { id: 'my_reports' as CitizenTab, label: 'My reports' },
            { id: 'resolved' as CitizenTab, label: 'Resolved' },
            { id: 'profile' as CitizenTab, label: 'Profile' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSubTab(item.id);
                setError(null);
                setSuccess(null);
              }}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === item.id
                  ? 'bg-white text-blue-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {item.label}
            </button>
          ))}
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

      {subTab === 'report' && (
        <form
          onSubmit={handleReportSubmit}
          className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8 space-y-6 max-w-3xl"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">Report a new street fault</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Complaint ID and timestamp are generated automatically and saved with your photo path and GPS coordinates.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="f-name" className="block text-xs font-medium text-slate-700 mb-1">
                Citizen name
              </label>
              <input
                id="f-name"
                type="text"
                required
                value={citizenName}
                onChange={(e) => setCitizenName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div>
              <label htmlFor="f-mobile" className="block text-xs font-medium text-slate-700 mb-1">
                Mobile number
              </label>
              <input
                id="f-mobile"
                type="tel"
                required
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value)}
                className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="f-cat" className="block text-xs font-medium text-slate-700 mb-1">
                Fault category
              </label>
              <select
                id="f-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as FaultCategory)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              >
                {FAULT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="f-prio" className="block text-xs font-medium text-slate-700 mb-1">
                Estimated priority
              </label>
              <select
                id="f-prio"
                value={priority}
                onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                className="w-full px-3.5 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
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
            <label htmlFor="f-loc" className="block text-xs font-medium text-slate-700 mb-1">
              Street / area location
            </label>
            <input
              id="f-loc"
              type="text"
              required
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="e.g., Central Market Road, near Gate 2"
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium text-slate-700">GPS location (optional)</span>
              <button
                type="button"
                onClick={handleCaptureGps}
                disabled={geoBusy}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 hover:text-blue-800 cursor-pointer disabled:opacity-60"
              >
                <Crosshair className="w-3.5 h-3.5" />
                {geoBusy ? 'Locating…' : 'Use device GPS'}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-4">
              <input
                type="number"
                step="any"
                value={latitude}
                onChange={(e) => setLatitude(e.target.value)}
                placeholder="Latitude"
                aria-label="Latitude"
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
              <input
                type="number"
                step="any"
                value={longitude}
                onChange={(e) => setLongitude(e.target.value)}
                placeholder="Longitude"
                aria-label="Longitude"
                className="w-full px-3.5 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="f-desc" className="block text-xs font-medium text-slate-700 mb-1">
              Detailed fault description
            </label>
            <textarea
              id="f-desc"
              required
              minLength={10}
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the size, exact landmark, and any safety hazard for pedestrians or traffic…"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600 resize-y"
            />
          </div>

          <div>
            <label htmlFor="f-img" className="block text-xs font-medium text-slate-700 mb-1.5">
              Upload fault image (JPEG, PNG, WebP — max 15 MB)
            </label>
            <label
              htmlFor="f-img"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <Upload className="w-4 h-4 text-slate-500" />
              <span>{imageFile ? imageFile.name : 'Choose image file'}</span>
              <input
                id="f-img"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={handleFileChange}
                className="sr-only"
              />
            </label>
            {imagePreview && (
              <div className="mt-3">
                <img
                  src={imagePreview}
                  alt="Selected fault preview"
                  className="max-h-48 rounded-lg border border-slate-200 object-cover"
                />
              </div>
            )}
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {submitting ? 'Submitting complaint…' : 'Submit fault report'}
            </button>
          </div>
        </form>
      )}

      {(subTab === 'my_reports' || subTab === 'resolved') && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                <th className="py-3 px-5">Complaint ID</th>
                <th className="py-3 px-4">Category</th>
                <th className="py-3 px-4">Location</th>
                <th className="py-3 px-4">Priority</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Assigned crew</th>
                <th className="py-3 px-5 text-right">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-8 px-5 text-center text-slate-500">
                    Loading complaints…
                  </td>
                </tr>
              ) : displayedReports.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-5 text-center text-slate-500">
                    {subTab === 'resolved'
                      ? 'None of your complaints have been resolved yet.'
                      : 'You have not submitted any street fault reports yet.'}
                  </td>
                </tr>
              ) : (
                displayedReports.map((r) => (
                  <tr
                    key={r.complaint_id}
                    onClick={() => onTrackId(r.complaint_id)}
                    className="hover:bg-blue-50/50 cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-5 font-mono text-xs font-medium text-blue-700 whitespace-nowrap">
                      {r.complaint_id}
                    </td>
                    <td className="py-3 px-4 text-slate-900 whitespace-nowrap">
                      {r.fault_category}
                    </td>
                    <td className="py-3 px-4 text-slate-600 max-w-xs truncate">{r.location}</td>
                    <td className={`py-3 px-4 text-xs font-medium whitespace-nowrap ${getPriorityColorClass(r.priority)}`}>
                      {r.priority}
                    </td>
                    <td className="py-3 px-4 whitespace-nowrap">
                      <span className={`block text-xs font-medium ${getStatusColorClass(r.status)}`}>
                        {r.status}
                      </span>
                      {r.status === 'Resolved' && r.resolution_image_path && (
                        <span className="block text-[11px] text-emerald-700">Proof photo available</span>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {r.assigned_worker || 'Unassigned'}
                    </td>
                    <td className="py-3 px-5 text-right font-mono text-xs tabular-nums text-slate-500 whitespace-nowrap">
                      {formatSqlDate(r.reported_date)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === 'profile' && (
        <form
          onSubmit={handleProfileSave}
          className="bg-white border border-slate-200 rounded-xl p-6 lg:p-8 space-y-5 max-w-xl"
        >
          <div>
            <h2 className="text-base font-semibold text-slate-900">Citizen profile</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Update your contact details stored in the SQLite Users table.
            </p>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-500 mb-1">Email address</label>
            <p className="text-sm font-mono text-slate-800 px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-lg">
              {user.email}
            </p>
          </div>
          <div>
            <label htmlFor="p-name" className="block text-xs font-medium text-slate-700 mb-1">
              Full name
            </label>
            <input
              id="p-name"
              type="text"
              required
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label htmlFor="p-mobile" className="block text-xs font-medium text-slate-700 mb-1">
              Mobile number
            </label>
            <input
              id="p-mobile"
              type="tel"
              required
              value={profileMobile}
              onChange={(e) => setProfileMobile(e.target.value)}
              className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="px-5 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {savingProfile ? 'Saving…' : 'Save profile'}
          </button>
        </form>
      )}
    </div>
  );
}
