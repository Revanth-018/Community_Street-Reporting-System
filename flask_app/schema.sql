PRAGMA foreign_keys = ON;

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

CREATE INDEX IF NOT EXISTS idx_fault_user ON Fault_Reports(user_id);
CREATE INDEX IF NOT EXISTS idx_fault_status ON Fault_Reports(status);
CREATE INDEX IF NOT EXISTS idx_fault_category ON Fault_Reports(fault_category);
CREATE INDEX IF NOT EXISTS idx_history_complaint ON Status_History(complaint_id);
