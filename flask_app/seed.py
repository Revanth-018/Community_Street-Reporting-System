"""Seed sample street fault records into the SQLite database."""
import os
import sqlite3
from pathlib import Path
from werkzeug.security import generate_password_hash

BASE_DIR = Path(__file__).resolve().parent
DB_PATH = BASE_DIR / "data" / "smart_street_faults.db"
SCHEMA_PATH = BASE_DIR / "schema.sql"


def seed():
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))

    # Create optional admin only when ADMIN_DEFAULT_PASSWORD env var is set
    admin_password = os.environ.get("ADMIN_DEFAULT_PASSWORD")
    admin_username = os.environ.get("ADMIN_DEFAULT_USERNAME", "admin")
    if admin_password:
        existing_admin = conn.execute(
            "SELECT admin_id FROM Admin WHERE username = ?", (admin_username,)
        ).fetchone()
        if not existing_admin:
            conn.execute(
                "INSERT INTO Admin (username, password_hash) VALUES (?, ?)",
                (admin_username, generate_password_hash(admin_password)),
            )

    # Create non-loginable archive citizen row for sample records
    user_row = conn.execute(
        "SELECT user_id FROM Users WHERE email = ?", ("archive@smartstreet.local",)
    ).fetchone()
    if user_row:
        user_id = user_row[0]
    else:
        cur = conn.execute(
            "INSERT INTO Users (name, email, password_hash, mobile_number, role) VALUES (?, ?, ?, ?, 'citizen')",
            ("Municipal Archive", "archive@smartstreet.local", "!LOCKED!", "0000000000"),
        )
        user_id = cur.lastrowid

    samples = [
        ("CMP-2026-0001", "Rohan Sharma", "9876543210", "Potholes",
         "Deep pothole on left turning lane near Central Market gate.", "Central Market Road",
         28.6315, 77.2167, "In Progress", "High", "Road Crew A"),
        ("CMP-2026-0002", "Ananya Nair", "9820112233", "Broken Streetlights",
         "Three consecutive LED poles unlit near bus pickup point.", "Green Park Avenue",
         28.5597, 77.2069, "Resolved", "High", "Electrical Team 2"),
        ("CMP-2026-0003", "Vikram Mehta", "9911223344", "Drainage Problems",
         "Blocked stormwater grate overflowing onto walkway.", "Lakeview Colony",
         28.5355, 77.3910, "Under Review", "Critical", ""),
        ("CMP-2026-0004", "Meera Iyer", "9845098450", "Water Leakage",
         "Clean water leak from valve pit flooding service lane.", "Central Market Road",
         28.6328, 77.2194, "Assigned", "Critical", "Water Board Unit 4"),
    ]

    for row in samples:
        cid = row[0]
        if conn.execute("SELECT 1 FROM Fault_Reports WHERE complaint_id = ?", (cid,)).fetchone():
            continue
        conn.execute(
            """INSERT INTO Fault_Reports (
                complaint_id, user_id, citizen_name, mobile_number, fault_category,
                description, location, latitude, longitude, image_path, status, priority, assigned_worker
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)""",
            (cid, user_id, *row[1:]),
        )
        conn.execute(
            """INSERT INTO Status_History (complaint_id, old_status, new_status, updated_by, remarks)
               VALUES (?, 'None', ?, 'System', 'Initial sample fault record.')""",
            (cid, row[8]),
        )

    conn.commit()
    conn.close()
    print(f"Seeded SQLite database at {DB_PATH}")


if __name__ == "__main__":
    seed()
