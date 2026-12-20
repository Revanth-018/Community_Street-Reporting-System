import { LogOut, Menu, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard.tsx';
import { AnalyticsView } from './components/AnalyticsView.tsx';
import { type AuthMode, AuthPanel } from './components/AuthPanel.tsx';
import { CitizenDashboard } from './components/CitizenDashboard.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { FlaskSourceView } from './components/FlaskSourceView.tsx';
import { TrackComplaintView } from './components/TrackComplaintView.tsx';
import { fetchCurrentUser, fetchSummary, logoutSession } from './lib/api.ts';
import type { AuthUser, SummaryResponse } from './types.ts';

type ActivePage = 'analytics' | 'track' | 'dashboard' | 'auth' | 'flask';

const UI_STATE_KEY = 'ss_ui_state';
const CITIZEN_DRAFT_KEY = 'ss_citizen_draft';
const ADMIN_FILTERS_KEY = 'ss_admin_filters';
const VALID_PAGES: ActivePage[] = ['analytics', 'track', 'dashboard', 'auth', 'flask'];
const VALID_AUTH_MODES: AuthMode[] = ['citizen_login', 'citizen_register', 'admin_login'];

function readSavedUiState(): { page: ActivePage; authMode: AuthMode; trackId: string } {
  try {
    const raw = sessionStorage.getItem(UI_STATE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<{
        page: ActivePage;
        authMode: AuthMode;
        trackId: string;
      }>;
      const page = parsed.page && VALID_PAGES.includes(parsed.page) ? parsed.page : 'analytics';
      const authMode = parsed.authMode && VALID_AUTH_MODES.includes(parsed.authMode)
        ? parsed.authMode
        : 'citizen_login';
      const trackId = typeof parsed.trackId === 'string' ? parsed.trackId : '';
      return { page, authMode, trackId };
    }
  } catch {
    // ignore storage errors
  }
  return { page: 'analytics', authMode: 'citizen_login', trackId: '' };
}

function SmartStreetApp() {
  const initialUi = readSavedUiState();
  const [page, setPage] = useState<ActivePage>(initialUi.page);
  const [authMode, setAuthMode] = useState<AuthMode>(initialUi.authMode);
  const [mobileMenu, setMobileMenu] = useState(false);

  // Session persisted securely via server-side HttpOnly cookie (never stored in JS storage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [restoringAuth, setRestoringAuth] = useState(true);

  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [trackId, setTrackId] = useState(initialUi.trackId);

  const loadSummary = useCallback(async () => {
    setLoadingSummary(true);
    try {
      const data = await fetchSummary();
      setSummary(data);
    } catch {
      // ignore transient error
    } finally {
      setLoadingSummary(false);
    }
  }, []);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  useEffect(() => {
    let active = true;
    fetchCurrentUser()
      .then((res) => {
        if (!active) return;
        setUser(res.user);
        setPage((prev) => (prev === 'auth' ? 'dashboard' : prev));
      })
      .catch(() => {
        if (!active) return;
        setUser(null);
        setToken(null);
        setPage((prev) => (prev === 'dashboard' ? 'analytics' : prev));
      })
      .finally(() => {
        if (active) setRestoringAuth(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(UI_STATE_KEY, JSON.stringify({ page, authMode, trackId }));
    } catch {
      // ignore storage errors
    }
  }, [page, authMode, trackId]);

  const handleAuthenticated = (nextToken: string, nextUser: AuthUser) => {
    setToken(nextToken);
    setUser(nextUser);
    setPage('dashboard');
    setMobileMenu(false);
  };

  const handleLogout = async () => {
    try {
      await logoutSession(token);
    } catch {
      // clear local session regardless
    }
    try {
      sessionStorage.removeItem(UI_STATE_KEY);
      sessionStorage.removeItem(CITIZEN_DRAFT_KEY);
      sessionStorage.removeItem(ADMIN_FILTERS_KEY);
    } catch {
      // ignore storage errors
    }
    setToken(null);
    setUser(null);
    setTrackId('');
    setPage('analytics');
    setMobileMenu(false);
  };

  const handleTrackId = (id: string) => {
    setTrackId(id);
    setPage('track');
    setMobileMenu(false);
  };

  const handleReportClick = () => {
    if (user && user.role === 'citizen') {
      setPage('dashboard');
    } else {
      setAuthMode('citizen_login');
      setPage('auth');
    }
    setMobileMenu(false);
  };

  const goNav = (target: ActivePage) => {
    setPage(target);
    setMobileMenu(false);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F7FA]">
      {/* Top Bar Contract: Brand | 4 single-line links | 1 primary action */}
      <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => goNav('analytics')}
          className="text-base sm:text-lg font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
        >
          Smart Street <span className="text-emerald-700">System</span>
        </button>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => goNav('analytics')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 ${
              page === 'analytics'
                ? 'text-blue-800 border-b-2 border-blue-700'
                : 'hover:text-slate-900'
            }`}
          >
            Analytics
          </button>
          <button
            type="button"
            onClick={() => goNav('track')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 ${
              page === 'track'
                ? 'text-blue-800 border-b-2 border-blue-700'
                : 'hover:text-slate-900'
            }`}
          >
            Track status
          </button>
          {user && (
            <button
              type="button"
              onClick={() => goNav('dashboard')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 ${
                page === 'dashboard'
                  ? 'text-blue-800 border-b-2 border-blue-700'
                  : 'hover:text-slate-900'
              }`}
            >
              {user.role === 'admin' ? 'Admin panel' : 'Dashboard'}
            </button>
          )}
          <button
            type="button"
            onClick={() => goNav('flask')}
            className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 ${
              page === 'flask'
                ? 'text-blue-800 border-b-2 border-blue-700'
                : 'hover:text-slate-900'
            }`}
          >
            Flask source
          </button>
        </nav>

        <div className="flex items-center gap-3 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="hidden md:inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAuthMode('citizen_login');
                goNav('auth');
              }}
              className="hidden md:inline-flex items-center px-4 py-2 text-xs font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sign in
            </button>
          )}
          <button
            type="button"
            onClick={() => setMobileMenu((v) => !v)}
            aria-label="Toggle menu"
            className="md:hidden p-2 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
          >
            {mobileMenu ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </header>

      {mobileMenu && (
        <div className="md:hidden bg-white border-b border-slate-200 px-4 py-3 space-y-1">
          <button
            type="button"
            onClick={() => goNav('analytics')}
            className="w-full text-left px-3 py-2 text-sm font-medium text-slate-700 rounded-lg hover:bg-slate-100"
          >
            Analytics
          </button>
          <button
            type="button"
            onClick={() => goNav('track')}
            className="w-full text-left px-3 py-2 text-sm font-medium text-slate-700 rounded-lg hover:bg-slate-100"
          >
            Track status
          </button>
          {user && (
            <button
              type="button"
              onClick={() => goNav('dashboard')}
              className="w-full text-left px-3 py-2 text-sm font-medium text-slate-700 rounded-lg hover:bg-slate-100"
            >
              {user.role === 'admin' ? 'Admin panel' : 'Dashboard'}
            </button>
          )}
          <button
            type="button"
            onClick={() => goNav('flask')}
            className="w-full text-left px-3 py-2 text-sm font-medium text-slate-700 rounded-lg hover:bg-slate-100"
          >
            Flask source
          </button>
          <div className="pt-2 border-t border-slate-100">
            {user ? (
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="w-full text-left px-3 py-2 text-sm font-medium text-red-700 rounded-lg hover:bg-red-50"
              >
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthMode('citizen_login');
                  goNav('auth');
                }}
                className="w-full text-center px-3 py-2 text-sm font-medium text-white bg-blue-700 rounded-lg"
              >
                Sign in / Register
              </button>
            )}
          </div>
        </div>
      )}

      <main className="flex-1 w-full max-w-[1320px] mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {page === 'analytics' && (
          <AnalyticsView
            summary={summary}
            loading={loadingSummary}
            onTrackId={handleTrackId}
            onReportClick={handleReportClick}
          />
        )}

        {page === 'track' && <TrackComplaintView initialComplaintId={trackId} />}

        {page === 'auth' && (
          <AuthPanel initialMode={authMode} onAuthenticated={handleAuthenticated} />
        )}

        {page === 'dashboard' && restoringAuth && (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
            Restoring your session…
          </div>
        )}

        {page === 'dashboard' && !restoringAuth && user && user.role === 'citizen' && (
          <CitizenDashboard
            token={token}
            user={user}
            onUserUpdated={setUser}
            onTrackId={handleTrackId}
            onDataChanged={() => void loadSummary()}
          />
        )}

        {page === 'dashboard' && !restoringAuth && user && user.role === 'admin' && (
          <AdminDashboard token={token} onDataChanged={() => void loadSummary()} />
        )}

        {page === 'flask' && <FlaskSourceView />}
      </main>

      <footer className="bg-white border-t border-slate-200 px-4 sm:px-6 lg:px-8 py-5">
        <div className="max-w-[1320px] mx-auto flex flex-wrap items-center justify-between gap-4 text-xs text-slate-500">
          <span>Smart Street System</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => goNav('track')}
              className="hover:text-slate-900 cursor-pointer"
            >
              Track complaint
            </button>
            <button
              type="button"
              onClick={() => goNav('flask')}
              className="hover:text-slate-900 cursor-pointer"
            >
              Python Flask source
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SmartStreetApp />
    </ErrorBoundary>
  );
}
