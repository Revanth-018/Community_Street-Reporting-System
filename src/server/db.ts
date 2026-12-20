import Database from 'better-sqlite3';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
export const DB_PATH = path.resolve(DATA_DIR, 'smart_street_faults.db');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const MAX_IMAGE_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB per photo

export const db = new Database(DB_PATH);
db.pragma('wal_checkpoint(TRUNCATE)');
db.pragma('journal_mode = DELETE');
db.pragma('synchronous = FULL');
db.pragma('cache_size = -32000'); // 32 MB page cache
db.pragma('temp_store = MEMORY');
db.pragma('foreign_keys = ON');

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

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS Users (
      user_id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      mobile_number TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'citizen' CHECK (role IN ('citizen')),
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS Admin (
      admin_id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS Fault_Reports (
      complaint_id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      citizen_name TEXT NOT NULL,
      mobile_number TEXT NOT NULL,
      fault_category TEXT NOT NULL CHECK (fault_category IN (
        'Damaged Roads',
        'Potholes',
        'Broken Streetlights',
        'Drainage Problems',
        'Garbage Overflow',
        'Water Leakage',
        'Other Street Problems'
      )),
      description TEXT NOT NULL,
      location TEXT NOT NULL,
      latitude REAL,
      longitude REAL,
      image_path TEXT,
      resolution_image_path TEXT,
      reported_date TEXT NOT NULL DEFAULT (datetime('now')),
      status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN (
        'Pending',
        'Under Review',
        'Assigned',
        'In Progress',
        'Resolved',
        'Rejected'
      )),
      priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN (
        'Low',
        'Medium',
        'High',
        'Critical'
      )),
      assigned_worker TEXT NOT NULL DEFAULT '',
      FOREIGN KEY (user_id) REFERENCES Users(user_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS Status_History (
      history_id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_id TEXT NOT NULL,
      old_status TEXT NOT NULL,
      new_status TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      remarks TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (complaint_id) REFERENCES Fault_Reports(complaint_id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS Sessions (
      token_hash TEXT PRIMARY KEY,
      subject_id INTEGER NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('citizen', 'admin')),
      expires_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS Uploaded_Files (
      filename TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      data BLOB NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_faults_user_id ON Fault_Reports(user_id);
    CREATE INDEX IF NOT EXISTS idx_faults_status ON Fault_Reports(status);
    CREATE INDEX IF NOT EXISTS idx_faults_category ON Fault_Reports(fault_category);
    CREATE INDEX IF NOT EXISTS idx_faults_reported_date ON Fault_Reports(reported_date DESC);
    CREATE INDEX IF NOT EXISTS idx_history_complaint_id ON Status_History(complaint_id);
  `);

  // Safe idempotent migration for existing databases
  const cols = db.prepare('PRAGMA table_info(Fault_Reports)').all() as { name: string }[];
  if (!cols.some((c) => c.name === 'resolution_image_path')) {
    db.exec('ALTER TABLE Fault_Reports ADD COLUMN resolution_image_path TEXT;');
  }
}

export function getStorageStats(): {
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
} {
  let dbBytes = 0;
  try {
    dbBytes = fs.statSync(DB_PATH).size;
  } catch {
    dbBytes = 0;
  }
  const users = (db.prepare("SELECT COUNT(*) as c FROM Users WHERE password_hash != '!LOCKED!'").get() as { c: number }).c;
  const admins = (db.prepare('SELECT COUNT(*) as c FROM Admin').get() as { c: number }).c;
  const complaints = (db.prepare('SELECT COUNT(*) as c FROM Fault_Reports').get() as { c: number }).c;
  const history = (db.prepare('SELECT COUNT(*) as c FROM Status_History').get() as { c: number }).c;
  const fileStats = db
    .prepare('SELECT COUNT(*) as c, COALESCE(SUM(length(data)), 0) as total FROM Uploaded_Files')
    .get() as { c: number; total: number };
  const jm = db.pragma('journal_mode', { simple: true });
  return {
    dbBytes,
    maxUploadMb: Math.round(MAX_IMAGE_UPLOAD_BYTES / (1024 * 1024)),
    maxJsonMb: 10,
    counts: {
      users,
      admins,
      complaints,
      history,
      files: fileStats.c,
    },
    filesBytes: fileStats.total,
    journalMode: String(jm),
  };
}

export function storeUploadedFile(filename: string, mimeType: string, data: Buffer): void {
  db.prepare(`
    INSERT INTO Uploaded_Files (filename, mime_type, data)
    VALUES (?, ?, ?)
    ON CONFLICT(filename) DO UPDATE SET mime_type = excluded.mime_type, data = excluded.data
  `).run(filename, mimeType, data);
}

export function getUploadedFile(filename: string): { mime_type: string; data: Buffer } | undefined {
  return db
    .prepare('SELECT mime_type, data FROM Uploaded_Files WHERE filename = ?')
    .get(filename) as { mime_type: string; data: Buffer } | undefined;
}

export function deleteUploadedFile(filename: string): void {
  db.prepare('DELETE FROM Uploaded_Files WHERE filename = ?').run(filename);
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function createSession(subjectId: number, role: 'citizen' | 'admin'): string {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashSessionToken(rawToken);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  db.prepare(
    'INSERT INTO Sessions (token_hash, subject_id, role, expires_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, subjectId, role, expiresAt);
  return rawToken;
}

export function getSession(
  rawToken: string
): { subject_id: number; role: 'citizen' | 'admin' } | null {
  const tokenHash = hashSessionToken(rawToken);
  const row = db
    .prepare('SELECT subject_id, role, expires_at FROM Sessions WHERE token_hash = ?')
    .get(tokenHash) as { subject_id: number; role: 'citizen' | 'admin'; expires_at: string } | undefined;
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare('DELETE FROM Sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return { subject_id: row.subject_id, role: row.role };
}

export function deleteSession(rawToken: string): void {
  const tokenHash = hashSessionToken(rawToken);
  db.prepare('DELETE FROM Sessions WHERE token_hash = ?').run(tokenHash);
}

export function generateComplaintId(): string {
  const year = new Date().getFullYear();
  const row = db
    .prepare("SELECT COUNT(*) as cnt FROM Fault_Reports WHERE complaint_id LIKE ?")
    .get(`CMP-${year}-%`) as { cnt: number };
  let seq = (row?.cnt ?? 0) + 1;
  while (true) {
    const candidate = `CMP-${year}-${String(seq).padStart(4, '0')}`;
    const exists = db
      .prepare('SELECT 1 FROM Fault_Reports WHERE complaint_id = ?')
      .get(candidate);
    if (!exists) return candidate;
    seq += 1;
  }
}

function seedSampleDataIfEmpty(): void {
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM Fault_Reports').get() as { cnt: number };
  if (countRow.cnt > 0) return;

  const insertSeed = db.transaction(() => {
    let sampleUser = db
      .prepare('SELECT user_id FROM Users WHERE email = ?')
      .get('public-records@smartstreet.local') as { user_id: number } | undefined;

    if (!sampleUser) {
      // Non-loginable display placeholder for public sample records (no password login allowed)
      const res = db
        .prepare(
          'INSERT INTO Users (name, email, password_hash, mobile_number, role) VALUES (?, ?, ?, ?, ?)'
        )
        .run('Municipal Archive', 'public-records@smartstreet.local', '!LOCKED!', '0000000000', 'citizen');
      sampleUser = { user_id: Number(res.lastInsertRowid) };
    }

    const sampleReports: {
      complaint_id: string;
      citizen_name: string;
      mobile_number: string;
      fault_category: FaultCategory;
      description: string;
      location: string;
      latitude: number;
      longitude: number;
      reported_date: string;
      status: ComplaintStatus;
      priority: PriorityLevel;
      assigned_worker: string;
      history: { old_status: string; new_status: string; updated_by: string; remarks: string; updated_at: string }[];
    }[] = [
      {
        complaint_id: 'CMP-2026-0001',
        citizen_name: 'Rohan Sharma',
        mobile_number: '9876543210',
        fault_category: 'Potholes',
        description: 'Deep pothole roughly 40 cm wide across the left turning lane near Central Market gate causing sudden braking.',
        location: 'Central Market Road',
        latitude: 28.6315,
        longitude: 77.2167,
        reported_date: '2026-12-10 09:15:00',
        status: 'In Progress',
        priority: 'High',
        assigned_worker: 'Road Crew A - Patel',
        history: [
          {
            old_status: 'None',
            new_status: 'Pending',
            updated_by: 'System',
            remarks: 'Complaint registered by citizen.',
            updated_at: '2026-12-10 09:15:00',
          },
          {
            old_status: 'Pending',
            new_status: 'Assigned',
            updated_by: 'Admin Desk',
            remarks: 'Assigned to Road Crew A for hot-mix asphalt patching.',
            updated_at: '2026-12-11 11:30:00',
          },
          {
            old_status: 'Assigned',
            new_status: 'In Progress',
            updated_by: 'Road Crew A',
            remarks: 'Site barricaded and sub-base clearing underway.',
            updated_at: '2026-12-12 08:40:00',
          },
        ],
      },
      {
        complaint_id: 'CMP-2026-0002',
        citizen_name: 'Ananya Nair',
        mobile_number: '9820112233',
        fault_category: 'Broken Streetlights',
        description: 'Three consecutive LED poles along the school bus pickup stretch are completely dark after 6:30 PM.',
        location: 'Green Park Avenue',
        latitude: 28.5597,
        longitude: 77.2069,
        reported_date: '2026-12-11 19:20:00',
        status: 'Resolved',
        priority: 'High',
        assigned_worker: 'Electrical Team 2',
        history: [
          {
            old_status: 'None',
            new_status: 'Pending',
            updated_by: 'System',
            remarks: 'Complaint registered by citizen.',
            updated_at: '2026-12-11 19:20:00',
          },
          {
            old_status: 'Pending',
            new_status: 'Resolved',
            updated_by: 'Admin Desk',
            remarks: 'Tripped feeder breaker replaced; all three lamps verified operational.',
            updated_at: '2026-12-13 17:05:00',
          },
        ],
      },
      {
        complaint_id: 'CMP-2026-0003',
        citizen_name: 'Vikram Mehta',
        mobile_number: '9911223344',
        fault_category: 'Drainage Problems',
        description: 'Stormwater drain grate near the corner bakery is choked and overflowing onto the pedestrian walkway.',
        location: 'Lakeview Colony',
        latitude: 28.5355,
        longitude: 77.3910,
        reported_date: '2026-12-12 07:50:00',
        status: 'Under Review',
        priority: 'Critical',
        assigned_worker: '',
        history: [
          {
            old_status: 'None',
            new_status: 'Pending',
            updated_by: 'System',
            remarks: 'Complaint registered by citizen.',
            updated_at: '2026-12-12 07:50:00',
          },
          {
            old_status: 'Pending',
            new_status: 'Under Review',
            updated_by: 'Admin Desk',
            remarks: 'Forwarded to stormwater engineering inspector.',
            updated_at: '2026-12-12 14:10:00',
          },
        ],
      },
      {
        complaint_id: 'CMP-2026-0004',
        citizen_name: 'Meera Iyer',
        mobile_number: '9845098450',
        fault_category: 'Water Leakage',
        description: 'Continuous clean water leak from an underground valve pit pooling across half of the service lane.',
        location: 'Central Market Road',
        latitude: 28.6328,
        longitude: 77.2194,
        reported_date: '2026-12-14 06:40:00',
        status: 'Assigned',
        priority: 'Critical',
        assigned_worker: 'Water Board Unit 4',
        history: [
          {
            old_status: 'None',
            new_status: 'Pending',
            updated_by: 'System',
            remarks: 'Complaint registered by citizen.',
            updated_at: '2026-12-14 06:40:00',
          },
          {
            old_status: 'Pending',
            new_status: 'Assigned',
            updated_by: 'Admin Desk',
            remarks: 'Valve replacement team scheduled for morning shutoff.',
            updated_at: '2026-12-14 09:05:00',
          },
        ],
      },
      {
        complaint_id: 'CMP-2026-0005',
        citizen_name: 'Karthik Reddy',
        mobile_number: '9700112299',
        fault_category: 'Garbage Overflow',
        description: 'Community collection bin beside Block C park has not been cleared for two days and waste is spilling onto the road.',
        location: 'Riverfront Sector 4',
        latitude: 28.5902,
        longitude: 77.2412,
        reported_date: '2026-12-15 10:12:00',
        status: 'Pending',
        priority: 'Medium',
        assigned_worker: '',
        history: [
          {
            old_status: 'None',
            new_status: 'Pending',
            updated_by: 'System',
            remarks: 'Complaint registered by citizen.',
            updated_at: '2026-12-15 10:12:00',
          },
        ],
      },
      {
        complaint_id: 'CMP-2026-0006',
        citizen_name: 'Priya Verma',
        mobile_number: '9898765432',
        fault_category: 'Damaged Roads',
        description: 'Cracked concrete shoulder near the bus bay creating an uneven 10 cm drop for cyclists and scooters.',
        location: 'Green Park Avenue',
        latitude: 28.5612,
        longitude: 77.2091,
        reported_date: '2026-12-08 15:45:00',
        status: 'Resolved',
        priority: 'Medium',
        assigned_worker: 'Road Crew B',
        history: [
          {
            old_status: 'None',
            new_status: 'Pending',
            updated_by: 'System',
            remarks: 'Complaint registered by citizen.',
            updated_at: '2026-12-08 15:45:00',
          },
          {
            old_status: 'Pending',
            new_status: 'Resolved',
            updated_by: 'Admin Desk',
            remarks: 'Resurfaced concrete ramp edge and inspected clearance.',
            updated_at: '2026-12-11 16:30:00',
          },
        ],
      },
    ];

    const insertReport = db.prepare(`
      INSERT INTO Fault_Reports (
        complaint_id, user_id, citizen_name, mobile_number, fault_category,
        description, location, latitude, longitude, image_path,
        reported_date, status, priority, assigned_worker
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?)
    `);

    const insertHistory = db.prepare(`
      INSERT INTO Status_History (
        complaint_id, old_status, new_status, updated_by, remarks, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const r of sampleReports) {
      insertReport.run(
        r.complaint_id,
        sampleUser.user_id,
        r.citizen_name,
        r.mobile_number,
        r.fault_category,
        r.description,
        r.location,
        r.latitude,
        r.longitude,
        r.reported_date,
        r.status,
        r.priority,
        r.assigned_worker
      );
      for (const h of r.history) {
        insertHistory.run(r.complaint_id, h.old_status, h.new_status, h.updated_by, h.remarks, h.updated_at);
      }
    }
  });

  insertSeed();
}

function sqlVal(v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '0';
  return `'${String(v).replace(/'/g, "''")}'`;
}

export function buildDatabaseSqlDump(): string {
  const lines: string[] = [
    '-- Smart Street Fault Reporting System — SQLite Backup Dump',
    `-- Exported at: ${new Date().toISOString()}`,
    'PRAGMA foreign_keys = ON;',
    '',
    `CREATE TABLE IF NOT EXISTS Users (
  user_id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'citizen',
  created_at TEXT NOT NULL
);`,
    '',
    `CREATE TABLE IF NOT EXISTS Admin (
  admin_id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);`,
    '',
    `CREATE TABLE IF NOT EXISTS Fault_Reports (
  complaint_id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  citizen_name TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  fault_category TEXT NOT NULL,
  description TEXT NOT NULL,
  location TEXT NOT NULL,
  latitude REAL,
  longitude REAL,
  image_path TEXT,
  resolution_image_path TEXT,
  reported_date TEXT NOT NULL,
  status TEXT NOT NULL,
  priority TEXT NOT NULL,
  assigned_worker TEXT NOT NULL DEFAULT '',
  FOREIGN KEY (user_id) REFERENCES Users(user_id) ON DELETE CASCADE
);`,
    '',
    `CREATE TABLE IF NOT EXISTS Status_History (
  history_id INTEGER PRIMARY KEY AUTOINCREMENT,
  complaint_id TEXT NOT NULL,
  old_status TEXT NOT NULL,
  new_status TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  remarks TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (complaint_id) REFERENCES Fault_Reports(complaint_id) ON DELETE CASCADE
);`,
    '',
  ];

  // Never export raw password hashes in plain SQL backup download; redact hashes
  const users = db.prepare('SELECT user_id, name, email, mobile_number, role, created_at FROM Users').all() as Record<string, unknown>[];
  for (const u of users) {
    lines.push(
      `INSERT INTO Users (user_id, name, email, password_hash, mobile_number, role, created_at) VALUES (${sqlVal(u.user_id)}, ${sqlVal(u.name)}, ${sqlVal(u.email)}, '[REDACTED]', ${sqlVal(u.mobile_number)}, ${sqlVal(u.role)}, ${sqlVal(u.created_at)});`
    );
  }
  lines.push('');

  const reports = db.prepare('SELECT * FROM Fault_Reports').all() as Record<string, unknown>[];
  for (const r of reports) {
    lines.push(
      `INSERT INTO Fault_Reports (complaint_id, user_id, citizen_name, mobile_number, fault_category, description, location, latitude, longitude, image_path, resolution_image_path, reported_date, status, priority, assigned_worker) VALUES (${sqlVal(r.complaint_id)}, ${sqlVal(r.user_id)}, ${sqlVal(r.citizen_name)}, ${sqlVal(r.mobile_number)}, ${sqlVal(r.fault_category)}, ${sqlVal(r.description)}, ${sqlVal(r.location)}, ${sqlVal(r.latitude)}, ${sqlVal(r.longitude)}, ${sqlVal(r.image_path)}, ${sqlVal(r.resolution_image_path)}, ${sqlVal(r.reported_date)}, ${sqlVal(r.status)}, ${sqlVal(r.priority)}, ${sqlVal(r.assigned_worker)});`
    );
  }
  lines.push('');

  const histories = db.prepare('SELECT * FROM Status_History').all() as Record<string, unknown>[];
  for (const h of histories) {
    lines.push(
      `INSERT INTO Status_History (history_id, complaint_id, old_status, new_status, updated_by, remarks, updated_at) VALUES (${sqlVal(h.history_id)}, ${sqlVal(h.complaint_id)}, ${sqlVal(h.old_status)}, ${sqlVal(h.new_status)}, ${sqlVal(h.updated_by)}, ${sqlVal(h.remarks)}, ${sqlVal(h.updated_at)});`
    );
  }

  return lines.join('\n');
}
