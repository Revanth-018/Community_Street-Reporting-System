import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import multer from 'multer';
import os from 'os';
import path from 'path';
import {
  buildDatabaseSqlDump,
  COMPLAINT_STATUSES,
  createSession,
  db,
  deleteSession,
  deleteUploadedFile,
  FAULT_CATEGORIES,
  generateComplaintId,
  getSession,
  getStorageStats,
  getUploadedFile,
  hashPassword,
  initDatabase,
  MAX_IMAGE_UPLOAD_BYTES,
  PRIORITY_LEVELS,
  storeUploadedFile,
  UPLOADS_DIR,
  verifyPassword,
} from './src/server/db.ts';

initDatabase();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const FLASK_DIR = path.resolve(process.cwd(), 'flask_app');

app.use(express.json({ limit: '10mb' }));

// Allowed image upload types & safe randomized filename confinement
const ALLOWED_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext = ALLOWED_MIME_TO_EXT[file.mimetype] || '.jpg';
    cb(null, `${crypto.randomUUID()}${ext}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_IMAGE_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED_MIME_TO_EXT[file.mimetype]) {
      cb(new Error('Only JPEG, PNG, and WebP images are permitted.'));
      return;
    }
    cb(null, true);
  },
});

// Safe static image serving strictly confined to uploads directory, with SQLite fallback
app.get('/uploads/:filename', (req: Request, res: Response) => {
  const safeName = path.basename(String(req.params.filename || ''));
  if (!/^[a-f0-9-]+\.(jpg|png|webp)$/.test(safeName)) {
    res.status(400).json({ error: 'Invalid file name.' });
    return;
  }
  const resolved = path.resolve(UPLOADS_DIR, safeName);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    res.status(400).json({ error: 'Invalid file path.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (fs.existsSync(resolved)) {
    res.sendFile(resolved);
    return;
  }
  const stored = getUploadedFile(safeName);
  if (!stored) {
    res.status(404).json({ error: 'Image not found.' });
    return;
  }
  try {
    fs.writeFileSync(resolved, stored.data);
  } catch {
    // Still serve from SQLite even if disk restore fails
  }
  const allowedContentType = Object.prototype.hasOwnProperty.call(ALLOWED_MIME_TO_EXT, stored.mime_type)
    ? stored.mime_type
    : 'application/octet-stream';
  res.setHeader('Content-Type', allowedContentType);
  res.send(stored.data);
});

interface AuthRequest extends Request {
  auth?: {
    subjectId: number;
    role: 'citizen' | 'admin';
    rawToken: string;
  };
}

const SESSION_COOKIE_NAME = 'ss_session';
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  return req.secure || proto === 'https' || (Array.isArray(proto) && proto[0] === 'https');
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const securePart = isHttpsRequest(req) ? '; Secure; SameSite=None' : '; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; Max-Age=${SESSION_MAX_AGE_SECONDS}${securePart}`
  );
}

function clearSessionCookie(req: Request, res: Response): void {
  const securePart = isHttpsRequest(req) ? '; Secure; SameSite=None' : '; SameSite=Lax';
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; HttpOnly; Path=/; Max-Age=0${securePart}`
  );
}

function parseSessionCookie(req: Request): string | null {
  const raw = req.headers.cookie;
  if (!raw) return null;
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === SESSION_COOKIE_NAME) {
      const value = part.slice(idx + 1).trim();
      try {
        const decoded = decodeURIComponent(value);
        return decoded.length > 0 ? decoded : null;
      } catch {
        return null;
      }
    }
  }
  return null;
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (token.length > 0) return token;
  }
  return parseSessionCookie(req);
}

function requireAuth(req: AuthRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const sess = getSession(token);
  if (!sess) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.auth = { subjectId: sess.subject_id, role: sess.role, rawToken: token };
  next();
}

function requireCitizen(req: AuthRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.auth?.role !== 'citizen') {
      res.status(403).json({ error: 'Citizen access required.' });
      return;
    }
    next();
  });
}

function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.auth?.role !== 'admin') {
      res.status(403).json({ error: 'Administrator access required.' });
      return;
    }
    next();
  });
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 160;
}

function safeStr(val: unknown, maxLen: number): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function adminEnvConfigured(): boolean {
  return Boolean(process.env.ADMIN_DEFAULT_PASSWORD && process.env.ADMIN_DEFAULT_PASSWORD.trim().length > 0);
}

// -----------------------------------------------------------------------------
// Health & Auth Status
// -----------------------------------------------------------------------------
app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ status: 'ok', database: 'sqlite' });
});

app.get('/api/auth/admin-status', (_req: Request, res: Response) => {
  const count = db.prepare('SELECT COUNT(*) as cnt FROM Admin').get() as { cnt: number };
  const envSet = adminEnvConfigured();
  res.json({
    needsSetup: count.cnt === 0 && !envSet,
    envConfigured: envSet,
  });
});

// -----------------------------------------------------------------------------
// Citizen Registration & Login
// -----------------------------------------------------------------------------
app.post('/api/auth/register', (req: Request, res: Response) => {
  const name = safeStr(req.body?.name, 80);
  const email = safeStr(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const mobileNumber = safeStr(req.body?.mobile_number, 20);

  if (name.length < 2) {
    res.status(400).json({ error: 'Please enter your full name (at least 2 characters).' });
    return;
  }
  if (!isValidEmail(email)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (password.length < 6 || password.length > 128) {
    res.status(400).json({ error: 'Password must be between 6 and 128 characters.' });
    return;
  }
  if (mobileNumber.replace(/\D/g, '').length < 7) {
    res.status(400).json({ error: 'Please enter a valid mobile number.' });
    return;
  }

  try {
    const existing = db.prepare('SELECT user_id FROM Users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const result = db
      .prepare(
        'INSERT INTO Users (name, email, password_hash, mobile_number, role) VALUES (?, ?, ?, ?, ?)'
      )
      .run(name, email, passwordHash, mobileNumber, 'citizen');

    const userId = Number(result.lastInsertRowid);
    const token = createSession(userId, 'citizen');
    setSessionCookie(req, res, token);

    res.status(201).json({
      token,
      user: {
        user_id: userId,
        name,
        email,
        mobile_number: mobileNumber,
        role: 'citizen',
      },
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Unable to complete registration.' });
  }
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const email = safeStr(req.body?.email, 160).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const user = db
    .prepare(
      'SELECT user_id, name, email, password_hash, mobile_number, role FROM Users WHERE email = ?'
    )
    .get(email) as
    | {
        user_id: number;
        name: string;
        email: string;
        password_hash: string;
        mobile_number: string;
        role: 'citizen';
      }
    | undefined;

  if (!user || !verifyPassword(password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const token = createSession(user.user_id, 'citizen');
  setSessionCookie(req, res, token);
  res.json({
    token,
    user: {
      user_id: user.user_id,
      name: user.name,
      email: user.email,
      mobile_number: user.mobile_number,
      role: user.role,
    },
  });
});

// -----------------------------------------------------------------------------
// First-Run Admin Setup & Admin Login
// -----------------------------------------------------------------------------
app.post('/api/auth/admin/setup', (req: Request, res: Response) => {
  if (adminEnvConfigured()) {
    res.status(403).json({ error: 'Administrator credentials are configured by environment policy.' });
    return;
  }
  const existingCount = db.prepare('SELECT COUNT(*) as cnt FROM Admin').get() as { cnt: number };
  if (existingCount.cnt > 0) {
    res.status(409).json({ error: 'Administrator account has already been initialized.' });
    return;
  }

  const username = safeStr(req.body?.username, 60);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!/^[a-zA-Z0-9._-]{3,60}$/.test(username)) {
    res.status(400).json({ error: 'Username must be 3–60 letters, numbers, dots, dashes, or underscores.' });
    return;
  }
  if (password.length < 8 || password.length > 128) {
    res.status(400).json({ error: 'Admin password must be at least 8 characters long.' });
    return;
  }

  try {
    const setupTx = db.transaction(() => {
      const check = db.prepare('SELECT COUNT(*) as cnt FROM Admin').get() as { cnt: number };
      if (check.cnt > 0) {
        throw new Error('ALREADY_INITIALIZED');
      }
      const passwordHash = hashPassword(password);
      const inserted = db
        .prepare('INSERT INTO Admin (username, password_hash) VALUES (?, ?)')
        .run(username, passwordHash);
      return Number(inserted.lastInsertRowid);
    });

    const adminId = setupTx();
    const token = createSession(adminId, 'admin');
    setSessionCookie(req, res, token);
    res.status(201).json({
      token,
      user: {
        admin_id: adminId,
        username,
        name: username,
        role: 'admin',
      },
    });
  } catch (err) {
    if (err instanceof Error && err.message === 'ALREADY_INITIALIZED') {
      res.status(409).json({ error: 'Administrator account has already been initialized.' });
      return;
    }
    console.error('Admin setup error:', err);
    res.status(500).json({ error: 'Unable to initialize administrator account.' });
  }
});

app.post('/api/auth/admin/login', (req: Request, res: Response) => {
  const username = safeStr(req.body?.username, 60);
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password) {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }

  // Env-configured admin password always takes precedence if set
  const envPass = process.env.ADMIN_DEFAULT_PASSWORD?.trim();
  const envUser = process.env.ADMIN_DEFAULT_USERNAME?.trim() || 'admin';
  if (envPass && username === envUser) {
    const passBuf = Buffer.from(password);
    const envBuf = Buffer.from(envPass);
    if (passBuf.length === envBuf.length && crypto.timingSafeEqual(passBuf, envBuf)) {
      let row = db.prepare('SELECT admin_id FROM Admin WHERE username = ?').get(envUser) as
        | { admin_id: number }
        | undefined;
      if (!row) {
        const resInsert = db
          .prepare('INSERT INTO Admin (username, password_hash) VALUES (?, ?)')
          .run(envUser, hashPassword(envPass));
        row = { admin_id: Number(resInsert.lastInsertRowid) };
      }
      const token = createSession(row.admin_id, 'admin');
      setSessionCookie(req, res, token);
      res.json({
        token,
        user: {
          admin_id: row.admin_id,
          username: envUser,
          name: envUser,
          role: 'admin',
        },
      });
      return;
    }
    res.status(401).json({ error: 'Invalid administrator credentials.' });
    return;
  }

  const admin = db
    .prepare('SELECT admin_id, username, password_hash FROM Admin WHERE username = ?')
    .get(username) as
    | { admin_id: number; username: string; password_hash: string }
    | undefined;

  if (!admin || !verifyPassword(password, admin.password_hash)) {
    res.status(401).json({ error: 'Invalid administrator credentials.' });
    return;
  }

  const token = createSession(admin.admin_id, 'admin');
  setSessionCookie(req, res, token);
  res.json({
    token,
    user: {
      admin_id: admin.admin_id,
      username: admin.username,
      name: admin.username,
      role: 'admin',
    },
  });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (token) deleteSession(token);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthRequest, res: Response) => {
  if (!req.auth) {
    res.status(401).json({ error: 'Not authenticated.' });
    return;
  }
  if (req.auth.role === 'admin') {
    const admin = db
      .prepare('SELECT admin_id, username FROM Admin WHERE admin_id = ?')
      .get(req.auth.subjectId) as { admin_id: number; username: string } | undefined;
    if (!admin) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    res.json({ user: { admin_id: admin.admin_id, username: admin.username, name: admin.username, role: 'admin' } });
    return;
  }

  const user = db
    .prepare('SELECT user_id, name, email, mobile_number, role, created_at FROM Users WHERE user_id = ?')
    .get(req.auth.subjectId) as Record<string, unknown> | undefined;
  if (!user) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  res.json({ user });
});

app.put('/api/profile', requireCitizen, (req: AuthRequest, res: Response) => {
  const name = safeStr(req.body?.name, 80);
  const mobileNumber = safeStr(req.body?.mobile_number, 20);
  if (name.length < 2) {
    res.status(400).json({ error: 'Name must be at least 2 characters.' });
    return;
  }
  if (mobileNumber.replace(/\D/g, '').length < 7) {
    res.status(400).json({ error: 'Enter a valid mobile number.' });
    return;
  }
  db.prepare('UPDATE Users SET name = ?, mobile_number = ? WHERE user_id = ?').run(
    name,
    mobileNumber,
    req.auth!.subjectId
  );
  const updated = db
    .prepare('SELECT user_id, name, email, mobile_number, role, created_at FROM Users WHERE user_id = ?')
    .get(req.auth!.subjectId);
  res.json({ user: updated });
});

// -----------------------------------------------------------------------------
// Public Analytics Summary & Complaint Tracking (No PII exposed)
// -----------------------------------------------------------------------------
app.get('/api/complaints/summary', (_req: Request, res: Response) => {
  const totals = db
    .prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) as pending,
        SUM(CASE WHEN status IN ('Under Review', 'Assigned', 'In Progress') THEN 1 ELSE 0 END) as in_progress,
        SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) as resolved,
        SUM(CASE WHEN status = 'Rejected' THEN 1 ELSE 0 END) as rejected
      FROM Fault_Reports
    `)
    .get() as Record<string, number | null>;

  const byCategory = db
    .prepare(`
      SELECT fault_category as name, COUNT(*) as count
      FROM Fault_Reports
      GROUP BY fault_category
      ORDER BY count DESC
    `)
    .all();

  const byArea = db
    .prepare(`
      SELECT location as name, COUNT(*) as count
      FROM Fault_Reports
      GROUP BY location
      ORDER BY count DESC
      LIMIT 8
    `)
    .all();

  const recentPublic = db
    .prepare(`
      SELECT complaint_id, fault_category, location, reported_date, status, priority
      FROM Fault_Reports
      ORDER BY reported_date DESC
      LIMIT 6
    `)
    .all();

  res.json({
    totals: {
      total: totals.total ?? 0,
      pending: totals.pending ?? 0,
      in_progress: totals.in_progress ?? 0,
      resolved: totals.resolved ?? 0,
      rejected: totals.rejected ?? 0,
    },
    byCategory,
    byArea,
    recentPublic,
  });
});

app.get('/api/complaints/track/:complaintId', (req: Request, res: Response) => {
  const id = safeStr(req.params.complaintId, 32).toUpperCase();
  if (!/^CMP-\d{4}-\d{4,}$/.test(id)) {
    res.status(400).json({ error: 'Complaint ID must follow format CMP-YYYY-NNNN.' });
    return;
  }

  const report = db
    .prepare(`
      SELECT complaint_id, fault_category, description, location, latitude, longitude,
             image_path, resolution_image_path, reported_date, status, priority, assigned_worker
      FROM Fault_Reports
      WHERE complaint_id = ?
    `)
    .get(id) as Record<string, unknown> | undefined;

  if (!report) {
    res.status(404).json({ error: `No complaint found for ID ${id}.` });
    return;
  }

  const history = db
    .prepare(`
      SELECT history_id, complaint_id, old_status, new_status, updated_by, remarks, updated_at
      FROM Status_History
      WHERE complaint_id = ?
      ORDER BY updated_at DESC, history_id DESC
    `)
    .all(id);

  res.json({ complaint: report, history });
});

// -----------------------------------------------------------------------------
// Citizen Fault Reporting Routes
// -----------------------------------------------------------------------------
app.get('/api/complaints/my', requireCitizen, (req: AuthRequest, res: Response) => {
  const status = safeStr(req.query.status, 30);
  let rows: unknown[];
  if (status && (COMPLAINT_STATUSES as readonly string[]).includes(status)) {
    rows = db
      .prepare(`
        SELECT * FROM Fault_Reports
        WHERE user_id = ? AND status = ?
        ORDER BY reported_date DESC
      `)
      .all(req.auth!.subjectId, status);
  } else {
    rows = db
      .prepare('SELECT * FROM Fault_Reports WHERE user_id = ? ORDER BY reported_date DESC')
      .all(req.auth!.subjectId);
  }
  res.json({ complaints: rows });
});

app.post(
  '/api/complaints',
  requireCitizen,
  (req: AuthRequest, res: Response, next: NextFunction) => {
    upload.single('image')(req, res, (err: unknown) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid file upload.' });
        return;
      }
      next();
    });
  },
  (req: AuthRequest, res: Response) => {
    const citizen = db
      .prepare('SELECT user_id, name, mobile_number FROM Users WHERE user_id = ?')
      .get(req.auth!.subjectId) as { user_id: number; name: string; mobile_number: string } | undefined;

    if (!citizen) {
      res.status(401).json({ error: 'Citizen account not found.' });
      return;
    }

    const citizenName = safeStr(req.body?.citizen_name, 80) || citizen.name;
    const mobileNumber = safeStr(req.body?.mobile_number, 20) || citizen.mobile_number;
    const faultCategory = safeStr(req.body?.fault_category, 40);
    const description = safeStr(req.body?.description, 1500);
    const location = safeStr(req.body?.location, 180);
    const priorityInput = safeStr(req.body?.priority, 20);
    const priority = (PRIORITY_LEVELS as readonly string[]).includes(priorityInput)
      ? priorityInput
      : 'Medium';

    const latRaw = req.body?.latitude;
    const lngRaw = req.body?.longitude;
    const latitude = latRaw !== undefined && latRaw !== '' && Number.isFinite(Number(latRaw))
      ? Math.max(-90, Math.min(90, Number(latRaw)))
      : null;
    const longitude = lngRaw !== undefined && lngRaw !== '' && Number.isFinite(Number(lngRaw))
      ? Math.max(-180, Math.min(180, Number(lngRaw)))
      : null;

    if (!(FAULT_CATEGORIES as readonly string[]).includes(faultCategory)) {
      res.status(400).json({ error: 'Select a valid fault category.' });
      return;
    }
    if (description.length < 10) {
      res.status(400).json({ error: 'Description must be at least 10 characters.' });
      return;
    }
    if (location.length < 3) {
      res.status(400).json({ error: 'Please specify the street or area location.' });
      return;
    }

    const imagePath = req.file ? `/uploads/${req.file.filename}` : null;
    const complaintId = generateComplaintId();

    try {
      const insertTx = db.transaction(() => {
        if (req.file) {
          const uploadedBytes = fs.readFileSync(req.file.path);
          storeUploadedFile(req.file.filename, req.file.mimetype, uploadedBytes);
        }

        db.prepare(`
          INSERT INTO Fault_Reports (
            complaint_id, user_id, citizen_name, mobile_number, fault_category,
            description, location, latitude, longitude, image_path, status, priority, assigned_worker
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, '')
        `).run(
          complaintId,
          citizen.user_id,
          citizenName,
          mobileNumber,
          faultCategory,
          description,
          location,
          latitude,
          longitude,
          imagePath,
          priority
        );

        db.prepare(`
          INSERT INTO Status_History (complaint_id, old_status, new_status, updated_by, remarks)
          VALUES (?, 'None', 'Pending', ?, 'Fault complaint submitted with permanent record.')
        `).run(complaintId, citizenName);
      });

      insertTx();

      const created = db
        .prepare('SELECT * FROM Fault_Reports WHERE complaint_id = ?')
        .get(complaintId);
      res.status(201).json({ complaint: created });
    } catch (err) {
      if (req.file) {
        deleteUploadedFile(req.file.filename);
        const cleanPath = path.resolve(UPLOADS_DIR, req.file.filename);
        if (cleanPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(cleanPath)) {
          fs.unlinkSync(cleanPath);
        }
      }
      console.error('Create complaint error:', err);
      res.status(500).json({ error: 'Unable to store complaint in database.' });
    }
  }
);

// -----------------------------------------------------------------------------
// Admin Management Routes
// -----------------------------------------------------------------------------
function parseIsoDateParam(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return '__INVALID__';
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    return '__INVALID__';
  }
  return trimmed;
}

app.get('/api/admin/complaints', requireAdmin, (req: AuthRequest, res: Response) => {
  const search = safeStr(req.query.search, 80);
  const category = safeStr(req.query.category, 40);
  const location = safeStr(req.query.location, 80);
  const status = safeStr(req.query.status, 30);
  const dateFrom = parseIsoDateParam(req.query.date_from);
  const dateTo = parseIsoDateParam(req.query.date_to);

  if (dateFrom === '__INVALID__' || dateTo === '__INVALID__') {
    res.status(400).json({ error: 'Enter valid calendar dates in YYYY-MM-DD format.' });
    return;
  }
  if (dateFrom && dateTo && dateFrom > dateTo) {
    res.status(400).json({ error: 'Start date ("From") cannot be later than end date ("To").' });
    return;
  }

  const clauses: string[] = [];
  const params: unknown[] = [];

  if (search) {
    clauses.push('(f.complaint_id LIKE ? OR f.citizen_name LIKE ? OR f.description LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like);
  }
  if (category && (FAULT_CATEGORIES as readonly string[]).includes(category)) {
    clauses.push('f.fault_category = ?');
    params.push(category);
  }
  if (location) {
    clauses.push('f.location LIKE ?');
    params.push(`%${location}%`);
  }
  if (status && (COMPLAINT_STATUSES as readonly string[]).includes(status)) {
    clauses.push('f.status = ?');
    params.push(status);
  }
  if (dateFrom) {
    clauses.push('f.reported_date >= ?');
    params.push(`${dateFrom} 00:00:00`);
  }
  if (dateTo) {
    clauses.push('f.reported_date <= ?');
    params.push(`${dateTo} 23:59:59`);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`
      SELECT f.*, u.email as citizen_email
      FROM Fault_Reports f
      JOIN Users u ON u.user_id = f.user_id
      ${whereSql}
      ORDER BY f.reported_date DESC
    `)
    .all(...params);

  res.json({ complaints: rows });
});

app.patch(
  '/api/admin/complaints/:complaintId',
  requireAdmin,
  (req: AuthRequest, res: Response, next: NextFunction) => {
    upload.single('resolution_image')(req, res, (err: unknown) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid file upload.' });
        return;
      }
      next();
    });
  },
  (req: AuthRequest, res: Response) => {
    const id = safeStr(req.params.complaintId, 32).toUpperCase();
    const existing = db
      .prepare('SELECT * FROM Fault_Reports WHERE complaint_id = ?')
      .get(id) as
      | {
          complaint_id: string;
          status: string;
          priority: string;
          assigned_worker: string;
          resolution_image_path: string | null;
        }
      | undefined;

    const cleanupUploaded = () => {
      if (req.file) {
        const uploadedPath = path.resolve(UPLOADS_DIR, req.file.filename);
        if (uploadedPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(uploadedPath)) {
          fs.unlinkSync(uploadedPath);
        }
      }
    };

    if (!existing) {
      cleanupUploaded();
      res.status(404).json({ error: 'Complaint not found.' });
      return;
    }

    const newStatus = safeStr(req.body?.status, 30) || existing.status;
    const newPriority = safeStr(req.body?.priority, 20) || existing.priority;
    const assignedWorker = typeof req.body?.assigned_worker === 'string'
      ? req.body.assigned_worker.trim().slice(0, 80)
      : existing.assigned_worker;
    const remarks = safeStr(req.body?.remarks, 500) || `Updated status to ${newStatus}.`;

    if (!(COMPLAINT_STATUSES as readonly string[]).includes(newStatus)) {
      cleanupUploaded();
      res.status(400).json({ error: 'Invalid complaint status.' });
      return;
    }
    if (!(PRIORITY_LEVELS as readonly string[]).includes(newPriority)) {
      cleanupUploaded();
      res.status(400).json({ error: 'Invalid priority level.' });
      return;
    }

    const nextResolutionPath = req.file
      ? `/uploads/${req.file.filename}`
      : existing.resolution_image_path;

    // Require photo proof whenever marking an issue as Resolved
    if (newStatus === 'Resolved' && !nextResolutionPath) {
      cleanupUploaded();
      res.status(400).json({
        error: 'Please upload photo proof showing the resolved issue before marking it as Resolved.',
      });
      return;
    }

    const adminRow = db
      .prepare('SELECT username FROM Admin WHERE admin_id = ?')
      .get(req.auth!.subjectId) as { username: string } | undefined;
    const actorName = adminRow?.username || 'Administrator';

    const finalRemarks = req.file
      ? `${remarks} (Resolution proof photo attached.)`
      : remarks;

    const updateTx = db.transaction(() => {
      if (req.file) {
        const proofBytes = fs.readFileSync(req.file.path);
        storeUploadedFile(req.file.filename, req.file.mimetype, proofBytes);
      }

      db.prepare(`
        UPDATE Fault_Reports
        SET status = ?, priority = ?, assigned_worker = ?, resolution_image_path = ?
        WHERE complaint_id = ?
      `).run(newStatus, newPriority, assignedWorker, nextResolutionPath, id);

      db.prepare(`
        INSERT INTO Status_History (complaint_id, old_status, new_status, updated_by, remarks)
        VALUES (?, ?, ?, ?, ?)
      `).run(id, existing.status, newStatus, actorName, finalRemarks);
    });

    updateTx();

    // Remove previous resolution photo if replaced
    if (req.file && existing.resolution_image_path && existing.resolution_image_path.startsWith('/uploads/')) {
      const oldName = path.basename(existing.resolution_image_path);
      deleteUploadedFile(oldName);
      const oldResolved = path.resolve(UPLOADS_DIR, oldName);
      if (oldResolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(oldResolved)) {
        fs.unlinkSync(oldResolved);
      }
    }

    const updated = db.prepare('SELECT * FROM Fault_Reports WHERE complaint_id = ?').get(id);
    const history = db
      .prepare('SELECT * FROM Status_History WHERE complaint_id = ? ORDER BY updated_at DESC, history_id DESC')
      .all(id);

    res.json({ complaint: updated, history });
  }
);

app.delete('/api/admin/complaints/:complaintId', requireAdmin, (req: AuthRequest, res: Response) => {
  const id = safeStr(req.params.complaintId, 32).toUpperCase();
  const existing = db
    .prepare('SELECT image_path, resolution_image_path FROM Fault_Reports WHERE complaint_id = ?')
    .get(id) as { image_path: string | null; resolution_image_path: string | null } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Complaint not found.' });
    return;
  }

  db.prepare('DELETE FROM Fault_Reports WHERE complaint_id = ?').run(id);

  for (const imgPath of [existing.image_path, existing.resolution_image_path]) {
    if (imgPath && imgPath.startsWith('/uploads/')) {
      const fileName = path.basename(imgPath);
      deleteUploadedFile(fileName);
      const resolved = path.resolve(UPLOADS_DIR, fileName);
      if (resolved.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
        fs.unlinkSync(resolved);
      }
    }
  }

  res.json({ ok: true, deletedId: id });
});

app.get('/api/admin/citizens', requireAdmin, (_req: AuthRequest, res: Response) => {
  const citizens = db
    .prepare(`
      SELECT u.user_id, u.name, u.email, u.mobile_number, u.created_at,
             COUNT(f.complaint_id) as report_count
      FROM Users u
      LEFT JOIN Fault_Reports f ON f.user_id = u.user_id
      WHERE u.password_hash != '!LOCKED!'
      GROUP BY u.user_id
      ORDER BY u.created_at DESC
    `)
    .all();
  res.json({ citizens });
});

app.get('/api/admin/backup/sql', requireAdmin, (_req: AuthRequest, res: Response) => {
  const sql = buildDatabaseSqlDump();
  res.setHeader('Content-Type', 'application/sql; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="smart_street_faults_backup.sql"');
  res.send(sql);
});

app.get('/api/admin/backup/db', requireAdmin, async (_req: AuthRequest, res: Response) => {
  const tmpFile = path.resolve(os.tmpdir(), `street_backup_${crypto.randomUUID()}.db`);
  try {
    await db.backup(tmpFile);
    res.download(tmpFile, 'smart_street_faults.db', () => {
      if (fs.existsSync(tmpFile)) {
        fs.unlinkSync(tmpFile);
      }
    });
  } catch (err) {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    console.error('Backup error:', err);
    res.status(500).json({ error: 'Unable to create SQLite database backup.' });
  }
});

app.get('/api/admin/storage-stats', requireAdmin, (_req: AuthRequest, res: Response) => {
  res.json(getStorageStats());
});

app.get('/api/admin/sync/export', requireAdmin, (_req: AuthRequest, res: Response) => {
  const citizens = db
    .prepare(`
      SELECT user_id, name, email, mobile_number, created_at
      FROM Users
      WHERE password_hash != '!LOCKED!'
      ORDER BY user_id ASC
    `)
    .all() as { user_id: number; name: string; email: string; mobile_number: string; created_at: string }[];

  const complaints = db
    .prepare(`
      SELECT f.complaint_id, f.user_id, f.citizen_name, f.mobile_number, u.email as citizen_email,
             f.fault_category, f.description, f.location, f.latitude, f.longitude,
             f.image_path, f.resolution_image_path, f.reported_date, f.status, f.priority, f.assigned_worker
      FROM Fault_Reports f
      JOIN Users u ON u.user_id = f.user_id
      ORDER BY f.reported_date DESC
    `)
    .all();

  const history = db
    .prepare(`
      SELECT history_id, complaint_id, old_status, new_status, updated_by, remarks, updated_at
      FROM Status_History
      ORDER BY complaint_id ASC, history_id ASC
    `)
    .all();

  res.json({
    exportedAt: new Date().toISOString(),
    citizens,
    complaints,
    history,
  });
});

app.post('/api/admin/sync/import', requireAdmin, (req: AuthRequest, res: Response) => {
  const body = req.body as {
    complaints?: Record<string, unknown>[];
    history?: Record<string, unknown>[];
    citizens?: Record<string, unknown>[];
  };
  const complaintsIn = Array.isArray(body?.complaints) ? body.complaints : [];
  const historyIn = Array.isArray(body?.history) ? body.history : [];
  const citizensIn = Array.isArray(body?.citizens) ? body.citizens : [];

  let importedComplaints = 0;
  let importedHistory = 0;
  let importedCitizens = 0;

  try {
    const tx = db.transaction(() => {
      // Ensure archive owner exists for restored records whose original local user may not exist
      let archiveUser = db
        .prepare('SELECT user_id FROM Users WHERE email = ?')
        .get('public-records@smartstreet.local') as { user_id: number } | undefined;
      if (!archiveUser) {
        const resUser = db
          .prepare('INSERT INTO Users (name, email, password_hash, mobile_number, role) VALUES (?, ?, ?, ?, ?)')
          .run('Municipal Archive', 'public-records@smartstreet.local', '!LOCKED!', '0000000000', 'citizen');
        archiveUser = { user_id: Number(resUser.lastInsertRowid) };
      }

      const emailToUserId = new Map<string, number>();
      const existingUsers = db
        .prepare('SELECT user_id, email FROM Users')
        .all() as { user_id: number; email: string }[];
      for (const u of existingUsers) {
        emailToUserId.set(u.email.toLowerCase(), u.user_id);
      }

      for (const c of citizensIn.slice(0, 5000)) {
        const email = safeStr(c.email, 160).toLowerCase();
        const name = safeStr(c.name, 80);
        const mobile = safeStr(c.mobile_number, 24);
        const createdAt = safeStr(c.created_at, 40) || new Date().toISOString().replace('T', ' ').slice(0, 19);
        if (!email || !name || email === 'public-records@smartstreet.local') continue;
        if (!emailToUserId.has(email)) {
          const inserted = db
            .prepare('INSERT INTO Users (name, email, password_hash, mobile_number, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
            .run(name, email, '!LOCKED!', mobile || '0000000000', 'citizen', createdAt);
          emailToUserId.set(email, Number(inserted.lastInsertRowid));
          importedCitizens += 1;
        }
      }

      const upsertReport = db.prepare(`
        INSERT INTO Fault_Reports (
          complaint_id, user_id, citizen_name, mobile_number, fault_category,
          description, location, latitude, longitude, image_path, resolution_image_path,
          reported_date, status, priority, assigned_worker
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(complaint_id) DO UPDATE SET
          citizen_name = excluded.citizen_name,
          mobile_number = excluded.mobile_number,
          fault_category = excluded.fault_category,
          description = excluded.description,
          location = excluded.location,
          latitude = excluded.latitude,
          longitude = excluded.longitude,
          image_path = COALESCE(Fault_Reports.image_path, excluded.image_path),
          resolution_image_path = COALESCE(Fault_Reports.resolution_image_path, excluded.resolution_image_path),
          status = excluded.status,
          priority = excluded.priority,
          assigned_worker = excluded.assigned_worker
      `);

      for (const r of complaintsIn.slice(0, 5000)) {
        const complaintId = safeStr(r.complaint_id, 32).toUpperCase();
        if (!/^CMP-\d{4}-\d{1,8}$/.test(complaintId)) continue;
        const category = safeStr(r.fault_category, 40);
        const status = safeStr(r.status, 30);
        const priority = safeStr(r.priority, 20);
        if (!(FAULT_CATEGORIES as readonly string[]).includes(category)) continue;
        if (!(COMPLAINT_STATUSES as readonly string[]).includes(status)) continue;
        if (!(PRIORITY_LEVELS as readonly string[]).includes(priority)) continue;

        const citizenEmail = safeStr(r.citizen_email, 160).toLowerCase();
        const userId = emailToUserId.get(citizenEmail) ?? archiveUser.user_id;
        const citizenName = safeStr(r.citizen_name, 80) || 'Citizen';
        const mobileNumber = safeStr(r.mobile_number, 24) || 'Not shared';
        const description = safeStr(r.description, 2000);
        const location = safeStr(r.location, 200);
        if (!description || !location) continue;

        const lat = typeof r.latitude === 'number' && Number.isFinite(r.latitude)
          ? Math.max(-90, Math.min(90, r.latitude))
          : null;
        const lng = typeof r.longitude === 'number' && Number.isFinite(r.longitude)
          ? Math.max(-180, Math.min(180, r.longitude))
          : null;
        const imagePath = typeof r.image_path === 'string' && r.image_path.startsWith('/uploads/')
          ? r.image_path.slice(0, 160)
          : null;
        const resolutionPath = typeof r.resolution_image_path === 'string' && r.resolution_image_path.startsWith('/uploads/')
          ? r.resolution_image_path.slice(0, 160)
          : null;
        const reportedDate = safeStr(r.reported_date, 40) || new Date().toISOString().replace('T', ' ').slice(0, 19);
        const worker = safeStr(r.assigned_worker, 80);

        upsertReport.run(
          complaintId,
          userId,
          citizenName,
          mobileNumber,
          category,
          description,
          location,
          lat,
          lng,
          imagePath,
          resolutionPath,
          reportedDate,
          status,
          priority,
          worker
        );
        importedComplaints += 1;
      }

      const checkHistory = db.prepare(`
        SELECT 1 FROM Status_History
        WHERE complaint_id = ? AND old_status = ? AND new_status = ? AND updated_at = ?
        LIMIT 1
      `);
      const insertHistory = db.prepare(`
        INSERT INTO Status_History (complaint_id, old_status, new_status, updated_by, remarks, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `);
      const hasComplaint = db.prepare('SELECT 1 FROM Fault_Reports WHERE complaint_id = ?');

      for (const h of historyIn.slice(0, 20000)) {
        const complaintId = safeStr(h.complaint_id, 32).toUpperCase();
        if (!hasComplaint.get(complaintId)) continue;
        const oldStatus = safeStr(h.old_status, 30) || 'None';
        const newStatus = safeStr(h.new_status, 30);
        const updatedBy = safeStr(h.updated_by, 80) || 'System';
        const remarks = safeStr(h.remarks, 500) || 'Synced from cloud backup.';
        const updatedAt = safeStr(h.updated_at, 40) || new Date().toISOString().replace('T', ' ').slice(0, 19);
        if (!(COMPLAINT_STATUSES as readonly string[]).includes(newStatus)) continue;
        if (!checkHistory.get(complaintId, oldStatus, newStatus, updatedAt)) {
          insertHistory.run(complaintId, oldStatus, newStatus, updatedBy, remarks, updatedAt);
          importedHistory += 1;
        }
      }
    });

    tx();
    res.json({
      ok: true,
      importedComplaints,
      importedHistory,
      importedCitizens,
    });
  } catch (err) {
    console.error('Sync import error:', err);
    res.status(500).json({ error: 'Unable to restore cloud records into SQLite.' });
  }
});

// -----------------------------------------------------------------------------
// Python Flask Project Source Code Explorer Endpoint
// -----------------------------------------------------------------------------
function listFlaskFiles(dir: string, base: string): { path: string; size: number }[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const results: { path: string; size: number }[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFlaskFiles(full, base));
    } else {
      const stat = fs.statSync(full);
      results.push({ path: path.relative(base, full).replace(/\\/g, '/'), size: stat.size });
    }
  }
  return results.sort((a, b) => a.path.localeCompare(b.path));
}

app.get('/api/flask-project/files', (_req: Request, res: Response) => {
  res.json({ files: listFlaskFiles(FLASK_DIR, FLASK_DIR) });
});

app.get('/api/flask-project/file', (req: Request, res: Response) => {
  const rel = safeStr(req.query.path, 200);
  if (!rel || rel.includes('..') || path.isAbsolute(rel)) {
    res.status(400).json({ error: 'Invalid file path.' });
    return;
  }
  const resolved = path.resolve(FLASK_DIR, rel);
  if (!resolved.startsWith(FLASK_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Source file not found.' });
    return;
  }
  res.json({ path: rel, content: fs.readFileSync(resolved, 'utf8') });
});

// -----------------------------------------------------------------------------
// Vite Dev Middleware / Production Static Assets
// -----------------------------------------------------------------------------
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Smart Street Fault Reporting System running on http://localhost:${PORT}`);
  });

  const shutdown = () => {
    server.close(() => {
      try {
        db.close();
      } catch {
        // ignore if already closed
      }
      process.exit(0);
    });
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

void startServer();
