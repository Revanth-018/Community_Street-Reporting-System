# Smart Street Fault Reporting System (Python Flask + SQLite)

A complete standalone Flask web application backed by permanent SQLite storage (`data/smart_street_faults.db`) and permanent image storage (`uploads/`).

## Folder Structure

```
flask_app/
├── app.py                 # Python Flask backend & SQLite CRUD routes
├── schema.sql             # SQL tables: Users, Admin, Fault_Reports, Status_History
├── seed.py                # Sample street fault records initializer
├── requirements.txt       # Python dependencies
├── static/styles.css      # Green, blue, and white municipal theme
├── templates/             # Bootstrap 5 Jinja2 HTML views
│   ├── base.html
│   ├── index.html
│   ├── auth.html
│   ├── citizen_dashboard.html
│   ├── admin_dashboard.html
│   └── track.html
├── data/                  # Created automatically for smart_street_faults.db
└── uploads/               # Created automatically for uploaded fault photos
```

## Installation & Run Instructions

1. Navigate to the Flask project folder:
   ```bash
   cd flask_app
   ```

2. Create and activate a virtual environment:
   ```bash
   python3 -m venv venv
   source venv/bin/activate   # On Windows: venv\Scripts\activate
   ```

3. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```

4. Initialize the SQLite database and sample records:
   ```bash
   python seed.py
   ```
   *(Optional: set `ADMIN_DEFAULT_PASSWORD` and `ADMIN_DEFAULT_USERNAME` environment variables before running `seed.py` or `app.py`, or claim the first admin account on the `/auth?mode=admin` screen.)*

5. Start the Flask server:
   ```bash
   python app.py
   ```

6. Open `http://127.0.0.1:5000` in your browser.

## Database Tables

- **Users** (`user_id` PK, `name`, `email`, `password_hash`, `mobile_number`, `role`)
- **Admin** (`admin_id` PK, `username`, `password_hash`)
- **Fault_Reports** (`complaint_id` PK, `user_id` FK, `citizen_name`, `mobile_number`, `fault_category`, `description`, `location`, `latitude`, `longitude`, `image_path`, `reported_date`, `status`, `priority`, `assigned_worker`)
- **Status_History** (`history_id` PK, `complaint_id` FK, `old_status`, `new_status`, `updated_by`, `remarks`, `updated_at`)
