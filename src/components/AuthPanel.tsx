import { AlertCircle, ShieldCheck, UserCheck } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import {
  fetchAdminStatus,
  loginAdmin,
  loginCitizen,
  registerCitizen,
  setupInitialAdmin,
} from '../lib/api.ts';
import type { AuthUser } from '../types.ts';

export type AuthMode = 'citizen_login' | 'citizen_register' | 'admin_login';

interface AuthPanelProps {
  initialMode?: AuthMode;
  onAuthenticated: (token: string, user: AuthUser) => void;
}

export function AuthPanel({ initialMode = 'citizen_login', onAuthenticated }: AuthPanelProps) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [needsAdminSetup, setNeedsAdminSetup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Citizen fields
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mobileNumber, setMobileNumber] = useState('');

  // Admin fields
  const [adminUsername, setAdminUsername] = useState('');
  const [adminPassword, setAdminPassword] = useState('');

  useEffect(() => {
    setMode(initialMode);
    setError(null);
  }, [initialMode]);

  useEffect(() => {
    fetchAdminStatus()
      .then((res) => setNeedsAdminSetup(res.needsSetup))
      .catch(() => setNeedsAdminSetup(false));
  }, []);

  const handleCitizenLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await loginCitizen({ email, password });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCitizenRegister = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await registerCitizen({
        name,
        email,
        password,
        mobile_number: mobileNumber,
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdminSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (needsAdminSetup) {
        const res = await setupInitialAdmin({
          username: adminUsername,
          password: adminPassword,
        });
        setNeedsAdminSetup(false);
        onAuthenticated(res.token, res.user);
      } else {
        const res = await loginAdmin({
          username: adminUsername,
          password: adminPassword,
        });
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Administrator authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto grid lg:grid-cols-12 bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="lg:col-span-5 relative bg-slate-900 min-h-[260px] flex flex-col justify-between p-7">
        <img
          src="/src/assets/images/street_cabinet_inspection_1797672768202.jpg"
          alt="Municipal street lighting control cabinet"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/55 to-slate-950/40"
        />
        <div className="relative z-10 text-white">
          <h2 className="text-xl font-semibold leading-snug mb-2">
            Separate citizen and administrator portals
          </h2>
          <p className="text-sm text-slate-200 leading-relaxed">
            Passwords are salted and hashed server-side using scrypt before saving to the SQLite Users and Admin tables.
          </p>
        </div>
        <div className="relative z-10 text-xs text-slate-300 space-y-1.5">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Citizens submit, track, and manage personal complaints</span>
          </div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-blue-400 shrink-0" />
            <span>Admins assign crews, update statuses, and export SQL backups</span>
          </div>
        </div>
      </div>

      <div className="lg:col-span-7 p-7 lg:p-9">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg mb-6 w-fit">
          <button
            type="button"
            onClick={() => {
              setMode('citizen_login');
              setError(null);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'citizen_login'
                ? 'bg-white text-blue-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Citizen login
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('citizen_register');
              setError(null);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'citizen_register'
                ? 'bg-white text-emerald-800 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Register
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('admin_login');
              setError(null);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              mode === 'admin_login'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Admin login
          </button>
        </div>

        {error && (
          <div className="mb-5 flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {mode === 'citizen_login' && (
          <form onSubmit={handleCitizenLogin} className="space-y-4">
            <div>
              <h3 className="text-lg font-semibold text-slate-900">Citizen sign in</h3>
              <p className="text-xs text-slate-500 mt-0.5">Access your dashboard and submitted street fault complaints.</p>
            </div>
            <div>
              <label htmlFor="cl-email" className="block text-xs font-medium text-slate-700 mb-1">
                Email address
              </label>
              <input
                id="cl-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label htmlFor="cl-password" className="block text-xs font-medium text-slate-700 mb-1">
                Password
              </label>
              <input
                id="cl-password"
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 text-sm font-medium text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {busy ? 'Signing in…' : 'Sign in as citizen'}
            </button>
          </form>
        )}

        {mode === 'citizen_register' && (
          <form onSubmit={handleCitizenRegister} className="space-y-4">
            <div>
              <h3 className="text-lg font-semibold text-slate-900">Create citizen account</h3>
              <p className="text-xs text-slate-500 mt-0.5">Your account is stored permanently in the SQLite Users table.</p>
            </div>
            <div>
              <label htmlFor="cr-name" className="block text-xs font-medium text-slate-700 mb-1">
                Full name
              </label>
              <input
                id="cr-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full name"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="cr-email" className="block text-xs font-medium text-slate-700 mb-1">
                  Email address
                </label>
                <input
                  id="cr-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label htmlFor="cr-mobile" className="block text-xs font-medium text-slate-700 mb-1">
                  Mobile number
                </label>
                <input
                  id="cr-mobile"
                  type="tel"
                  required
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  placeholder="e.g., 9876543210"
                  className="w-full px-3.5 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>
            <div>
              <label htmlFor="cr-password" className="block text-xs font-medium text-slate-700 mb-1">
                Password (min 6 characters)
              </label>
              <input
                id="cr-password"
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Choose a strong password"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {busy ? 'Creating account…' : 'Register account'}
            </button>
          </form>
        )}

        {mode === 'admin_login' && (
          <form onSubmit={handleAdminSubmit} className="space-y-4">
            <div>
              <h3 className="text-lg font-semibold text-slate-900">
                {needsAdminSetup ? 'First-run administrator setup' : 'Administrator sign in'}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                {needsAdminSetup
                  ? 'No administrator account exists yet. Create the initial admin username and password (min 8 characters) to lock and secure the Admin table.'
                  : 'Sign in with your administrator username and password to manage complaints and backups.'}
              </p>
            </div>
            <div>
              <label htmlFor="ad-user" className="block text-xs font-medium text-slate-700 mb-1">
                Admin username
              </label>
              <input
                id="ad-user"
                type="text"
                required
                value={adminUsername}
                onChange={(e) => setAdminUsername(e.target.value)}
                placeholder={needsAdminSetup ? 'e.g., admin' : 'Administrator username'}
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <div>
              <label htmlFor="ad-pass" className="block text-xs font-medium text-slate-700 mb-1">
                {needsAdminSetup ? 'New admin password (min 8 characters)' : 'Admin password'}
              </label>
              <input
                id="ad-pass"
                type="password"
                required
                minLength={needsAdminSetup ? 8 : 1}
                value={adminPassword}
                onChange={(e) => setAdminPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full px-3.5 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer"
            >
              {busy
                ? 'Processing…'
                : needsAdminSetup
                  ? 'Create administrator account'
                  : 'Sign in as administrator'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
