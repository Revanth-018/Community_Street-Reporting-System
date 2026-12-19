"""Smart Street Fault Reporting System — Python Flask + SQLite Backend."""
import datetime
import os
import secrets
import shutil
import sqlite3
import tempfile
import uuid
from functools import wraps
from pathlib import Path

from flask import (
    Flask,
    flash,
    g,
    redirect,
    render_template,
    request,
    send_file,
    send_from_directory,
    session,
    url_for,
)
from werkzeug.security import check_password_hash, generate_password_hash
from werkzeug.utils import secure_filename

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
UPLOAD_DIR = BASE_DIR / "uploads"
DB_PATH = DATA_DIR / "smart_street_faults.db"
SCHEMA_PATH = BASE_DIR / "schema.sql"

DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_EXTENSIONS = {"jpg", "jpeg", "png", "webp"}
FAULT_CATEGORIES = [
    "Damaged Roads",
    "Potholes",
    "Broken Streetlights",
    "Drainage Problems",
    "Garbage Overflow",
    "Water Leakage",
    "Other Street Problems",
]
COMPLAINT_STATUSES = [
    "Pending",
    "Under Review",
    "Assigned",
    "In Progress",
    "Resolved",
    "Rejected",
]
PRIORITY_LEVELS = ["Low", "Medium", "High", "Critical"]

app = Flask(__name__)
app.config["SECRET_KEY"] = os.environ.get("FLASK_SECRET_KEY") or secrets.token_hex(32)
app.config["MAX_CONTENT_LENGTH"] = 5 * 1024 * 1024
app.config["UPLOAD_FOLDER"] = str(UPLOAD_DIR)


def get_db() -> sqlite3.Connection:
    if "db" not in g:
        conn = sqlite3.connect(DB_PATH)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys = ON;")
        g.db = conn
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    conn = g.pop("db", None)
    if conn is not None:
        conn.close()


def init_db():
    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON;")
    conn.executescript(SCHEMA_PATH.read_text(encoding="utf-8"))
    cols = [r[1] for r in conn.execute("PRAGMA table_info(Fault_Reports)").fetchall()]
    if "resolution_image_path" not in cols:
        conn.execute("ALTER TABLE Fault_Reports ADD COLUMN resolution_image_path TEXT;")
    conn.commit()
    conn.close()


def allowed_file(filename: str) -> bool:
    return "." in filename and filename.rsplit(".", 1)[1].lower() in ALLOWED_EXTENSIONS


def generate_complaint_id(conn: sqlite3.Connection) -> str:
    year = datetime.datetime.now().year
    count = conn.execute(
        "SELECT COUNT(*) FROM Fault_Reports WHERE complaint_id LIKE ?",
        (f"CMP-{year}-%",),
    ).fetchone()[0]
    seq = count + 1
    while True:
        candidate = f"CMP-{year}-{seq:04d}"
        if not conn.execute(
            "SELECT 1 FROM Fault_Reports WHERE complaint_id = ?", (candidate,)
        ).fetchone():
            return candidate
        seq += 1


def citizen_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if session.get("role") != "citizen" or not session.get("user_id"):
            flash("Please sign in as a citizen.", "warning")
            return redirect(url_for("auth_page", mode="citizen"))
        return fn(*args, **kwargs)
    return wrapper


def admin_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        if session.get("role") != "admin" or not session.get("admin_id"):
            flash("Administrator login required.", "warning")
            return redirect(url_for("auth_page", mode="admin"))
        return fn(*args, **kwargs)
    return wrapper


@app.route("/uploads/<path:filename>")
def uploaded_file(filename: str):
    safe = secure_filename(filename)
    return send_from_directory(app.config["UPLOAD_FOLDER"], safe)


@app.route("/")
def index():
    db = get_db()
    totals = db.execute(
        """SELECT
             COUNT(*) AS total,
             SUM(CASE WHEN status = 'Pending' THEN 1 ELSE 0 END) AS pending,
             SUM(CASE WHEN status IN ('Under Review', 'Assigned', 'In Progress') THEN 1 ELSE 0 END) AS in_progress,
             SUM(CASE WHEN status = 'Resolved' THEN 1 ELSE 0 END) AS resolved
           FROM Fault_Reports"""
    ).fetchone()
    by_category = db.execute(
        "SELECT fault_category AS name, COUNT(*) AS count FROM Fault_Reports GROUP BY fault_category ORDER BY count DESC"
    ).fetchall()
    by_area = db.execute(
        "SELECT location AS name, COUNT(*) AS count FROM Fault_Reports GROUP BY location ORDER BY count DESC LIMIT 8"
    ).fetchall()
    recent = db.execute(
        "SELECT complaint_id, fault_category, location, status, priority, reported_date FROM Fault_Reports ORDER BY reported_date DESC LIMIT 6"
    ).fetchall()
    return render_template(
        "index.html",
        totals=totals,
        by_category=[dict(r) for r in by_category],
        by_area=[dict(r) for r in by_area],
        recent=recent,
    )


@app.route("/auth")
def auth_page():
    mode = request.args.get("mode", "citizen")
    admin_count = get_db().execute("SELECT COUNT(*) FROM Admin").fetchone()[0]
    needs_admin_setup = admin_count == 0 and not os.environ.get("ADMIN_DEFAULT_PASSWORD")
    return render_template("auth.html", mode=mode, needs_admin_setup=needs_admin_setup)


@app.route("/register", methods=["POST"])
def register():
    name = request.form.get("name", "").strip()
    email = request.form.get("email", "").strip().lower()
    mobile = request.form.get("mobile_number", "").strip()
    password = request.form.get("password", "")
    if len(name) < 2 or "@" not in email or len(password) < 6 or len(mobile) < 7:
        flash("Please complete all registration fields accurately.", "danger")
        return redirect(url_for("auth_page", mode="register"))

    db = get_db()
    if db.execute("SELECT 1 FROM Users WHERE email = ?", (email,)).fetchone():
        flash("Email is already registered.", "danger")
        return redirect(url_for("auth_page", mode="register"))

    cur = db.execute(
        "INSERT INTO Users (name, email, password_hash, mobile_number, role) VALUES (?, ?, ?, ?, 'citizen')",
        (name, email, generate_password_hash(password), mobile),
    )
    db.commit()
    session.clear()
    session["role"] = "citizen"
    session["user_id"] = cur.lastrowid
    session["name"] = name
    return redirect(url_for("citizen_dashboard"))


@app.route("/login", methods=["POST"])
def login():
    email = request.form.get("email", "").strip().lower()
    password = request.form.get("password", "")
    user = get_db().execute(
        "SELECT user_id, name, password_hash FROM Users WHERE email = ?", (email,)
    ).fetchone()
    if not user or user["password_hash"] == "!LOCKED!" or not check_password_hash(user["password_hash"], password):
        flash("Invalid email or password.", "danger")
        return redirect(url_for("auth_page", mode="citizen"))
    session.clear()
    session["role"] = "citizen"
    session["user_id"] = user["user_id"]
    session["name"] = user["name"]
    return redirect(url_for("citizen_dashboard"))


@app.route("/admin/setup", methods=["POST"])
def admin_setup():
    db = get_db()
    if os.environ.get("ADMIN_DEFAULT_PASSWORD") or db.execute("SELECT COUNT(*) FROM Admin").fetchone()[0] > 0:
        flash("Administrator account is already initialized.", "warning")
        return redirect(url_for("auth_page", mode="admin"))
    username = request.form.get("username", "").strip()
    password = request.form.get("password", "")
    if len(username) < 3 or len(password) < 8:
        flash("Username min 3 chars and password min 8 chars required.", "danger")
        return redirect(url_for("auth_page", mode="admin"))
    cur = db.execute(
        "INSERT INTO Admin (username, password_hash) VALUES (?, ?)",
        (username, generate_password_hash(password)),
    )
    db.commit()
    session.clear()
    session["role"] = "admin"
    session["admin_id"] = cur.lastrowid
    session["name"] = username
    return redirect(url_for("admin_dashboard"))


@app.route("/admin/login", methods=["POST"])
def admin_login():
    username = request.form.get("username", "").strip()
    password = request.form.get("password", "")
    env_pass = os.environ.get("ADMIN_DEFAULT_PASSWORD")
    env_user = os.environ.get("ADMIN_DEFAULT_USERNAME", "admin")
    db = get_db()

    if env_pass and username == env_user and secrets.compare_digest(password, env_pass):
        row = db.execute("SELECT admin_id FROM Admin WHERE username = ?", (env_user,)).fetchone()
        if not row:
            cur = db.execute(
                "INSERT INTO Admin (username, password_hash) VALUES (?, ?)",
                (env_user, generate_password_hash(env_pass)),
            )
            db.commit()
            admin_id = cur.lastrowid
        else:
            admin_id = row["admin_id"]
        session.clear()
        session["role"] = "admin"
        session["admin_id"] = admin_id
        session["name"] = env_user
        return redirect(url_for("admin_dashboard"))

    admin = db.execute(
        "SELECT admin_id, username, password_hash FROM Admin WHERE username = ?", (username,)
    ).fetchone()
    if not admin or not check_password_hash(admin["password_hash"], password):
        flash("Invalid administrator credentials.", "danger")
        return redirect(url_for("auth_page", mode="admin"))
    session.clear()
    session["role"] = "admin"
    session["admin_id"] = admin["admin_id"]
    session["name"] = admin["username"]
    return redirect(url_for("admin_dashboard"))


@app.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("index"))


@app.route("/citizen")
@citizen_required
def citizen_dashboard():
    db = get_db()
    user = db.execute(
        "SELECT user_id, name, email, mobile_number FROM Users WHERE user_id = ?",
        (session["user_id"],),
    ).fetchone()
    reports = db.execute(
        "SELECT * FROM Fault_Reports WHERE user_id = ? ORDER BY reported_date DESC",
        (session["user_id"],),
    ).fetchall()
    return render_template(
        "citizen_dashboard.html",
        user=user,
        reports=reports,
        categories=FAULT_CATEGORIES,
        priorities=PRIORITY_LEVELS,
    )


@app.route("/citizen/report", methods=["POST"])
@citizen_required
def submit_report():
    db = get_db()
    category = request.form.get("fault_category", "")
    description = request.form.get("description", "").strip()
    location = request.form.get("location", "").strip()
    citizen_name = request.form.get("citizen_name", "").strip()
    mobile = request.form.get("mobile_number", "").strip()
    priority = request.form.get("priority", "Medium")
    lat = request.form.get("latitude", "").strip()
    lng = request.form.get("longitude", "").strip()

    if category not in FAULT_CATEGORIES or len(description) < 10 or len(location) < 3:
        flash("Please fill in a valid category, location, and detailed description.", "danger")
        return redirect(url_for("citizen_dashboard"))

    image_path = None
    file = request.files.get("image")
    if file and file.filename:
        if not allowed_file(file.filename):
            flash("Only JPG, PNG, and WebP images are permitted.", "danger")
            return redirect(url_for("citizen_dashboard"))
        ext = file.filename.rsplit(".", 1)[1].lower()
        filename = f"{uuid.uuid4().hex}.{ext}"
        file.save(UPLOAD_DIR / filename)
        image_path = f"/uploads/{filename}"

    complaint_id = generate_complaint_id(db)
    lat_val = float(lat) if lat else None
    lng_val = float(lng) if lng else None

    db.execute(
        """INSERT INTO Fault_Reports (
            complaint_id, user_id, citizen_name, mobile_number, fault_category,
            description, location, latitude, longitude, image_path, status, priority, assigned_worker
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Pending', ?, '')""",
        (complaint_id, session["user_id"], citizen_name, mobile, category,
         description, location, lat_val, lng_val, image_path,
         priority if priority in PRIORITY_LEVELS else "Medium"),
    )
    db.execute(
        """INSERT INTO Status_History (complaint_id, old_status, new_status, updated_by, remarks)
           VALUES (?, 'None', 'Pending', ?, 'Complaint submitted via citizen portal.')""",
        (complaint_id, citizen_name),
    )
    db.commit()
    flash(f"Complaint {complaint_id} submitted successfully.", "success")
    return redirect(url_for("citizen_dashboard"))


@app.route("/track")
def track():
    complaint_id = request.args.get("complaint_id", "").strip().upper()
    complaint = None
    history = []
    if complaint_id:
        db = get_db()
        complaint = db.execute(
            """SELECT complaint_id, fault_category, description, location, latitude, longitude,
                      image_path, resolution_image_path, reported_date, status, priority, assigned_worker
               FROM Fault_Reports WHERE complaint_id = ?""",
            (complaint_id,),
        ).fetchone()
        if complaint:
            history = db.execute(
                "SELECT * FROM Status_History WHERE complaint_id = ? ORDER BY updated_at DESC, history_id DESC",
                (complaint_id,),
            ).fetchall()
        else:
            flash(f"No complaint found for ID {complaint_id}.", "warning")
    return render_template("track.html", complaint_id=complaint_id, complaint=complaint, history=history)


@app.route("/admin")
@admin_required
def admin_dashboard():
    db = get_db()
    search = request.args.get("search", "").strip()
    category = request.args.get("category", "")
    location = request.args.get("location", "").strip()

    clauses, params = [], []
    if search:
        clauses.append("(f.complaint_id LIKE ? OR f.citizen_name LIKE ?)")
        params.extend([f"%{search}%", f"%{search}%"])
    if category in FAULT_CATEGORIES:
        clauses.append("f.fault_category = ?")
        params.append(category)
    if location:
        clauses.append("f.location LIKE ?")
        params.append(f"%{location}%")

    where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
    complaints = db.execute(
        f"""SELECT f.*, u.email AS citizen_email
            FROM Fault_Reports f JOIN Users u ON u.user_id = f.user_id
            {where_sql} ORDER BY f.reported_date DESC""",
        params,
    ).fetchall()
    return render_template(
        "admin_dashboard.html",
        complaints=complaints,
        categories=FAULT_CATEGORIES,
        statuses=COMPLAINT_STATUSES,
        priorities=PRIORITY_LEVELS,
        search=search,
        selected_category=category,
        selected_location=location,
    )


@app.route("/admin/complaints/<complaint_id>/update", methods=["POST"])
@admin_required
def admin_update(complaint_id: str):
    db = get_db()
    row = db.execute(
        "SELECT status, resolution_image_path FROM Fault_Reports WHERE complaint_id = ?", (complaint_id,)
    ).fetchone()
    if not row:
        flash("Complaint not found.", "danger")
        return redirect(url_for("admin_dashboard"))

    new_status = request.form.get("status", row["status"])
    new_priority = request.form.get("priority", "Medium")
    worker = request.form.get("assigned_worker", "").strip()
    remarks = request.form.get("remarks", "").strip() or f"Status updated to {new_status}."

    if new_status not in COMPLAINT_STATUSES or new_priority not in PRIORITY_LEVELS:
        flash("Invalid status or priority.", "danger")
        return redirect(url_for("admin_dashboard"))

    resolution_path = row["resolution_image_path"]
    proof_file = request.files.get("resolution_image")
    if proof_file and proof_file.filename:
        if not allowed_file(proof_file.filename):
            flash("Only JPG, PNG, and WebP proof images are allowed.", "danger")
            return redirect(url_for("admin_dashboard"))
        ext = proof_file.filename.rsplit(".", 1)[1].lower()
        filename = f"{uuid.uuid4().hex}.{ext}"
        proof_file.save(UPLOAD_DIR / filename)
        resolution_path = f"/uploads/{filename}"
        remarks = f"{remarks} (Resolution proof photo attached.)"

    if new_status == "Resolved" and not resolution_path:
        flash("Please upload photo proof of the resolved issue before marking it Resolved.", "danger")
        return redirect(url_for("admin_dashboard"))

    db.execute(
        "UPDATE Fault_Reports SET status = ?, priority = ?, assigned_worker = ?, resolution_image_path = ? WHERE complaint_id = ?",
        (new_status, new_priority, worker, resolution_path, complaint_id),
    )
    db.execute(
        """INSERT INTO Status_History (complaint_id, old_status, new_status, updated_by, remarks)
           VALUES (?, ?, ?, ?, ?)""",
        (complaint_id, row["status"], new_status, session.get("name", "Admin"), remarks),
    )
    db.commit()
    flash(f"Updated {complaint_id} successfully.", "success")
    return redirect(url_for("admin_dashboard"))


@app.route("/admin/complaints/<complaint_id>/delete", methods=["POST"])
@admin_required
def admin_delete(complaint_id: str):
    db = get_db()
    row = db.execute(
        "SELECT image_path, resolution_image_path FROM Fault_Reports WHERE complaint_id = ?", (complaint_id,)
    ).fetchone()
    db.execute("DELETE FROM Fault_Reports WHERE complaint_id = ?", (complaint_id,))
    db.commit()
    if row:
        for img_path in (row["image_path"], row["resolution_image_path"]):
            if img_path:
                safe = secure_filename(Path(img_path).name)
                target = UPLOAD_DIR / safe
                if target.exists():
                    target.unlink()
    flash(f"Deleted {complaint_id}.", "success")
    return redirect(url_for("admin_dashboard"))


@app.route("/admin/backup")
@admin_required
def admin_backup():
    tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    tmp.close()
    shutil.copy2(DB_PATH, tmp.name)
    return send_file(tmp.name, as_attachment=True, download_name="smart_street_faults.db")


if __name__ == "__main__":
    init_db()
    app.run(debug=False, port=5000)
