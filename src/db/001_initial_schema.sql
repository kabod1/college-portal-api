-- ============================================================
-- College Portal — Initial Schema
-- Covers: Ledra College, School of Culinary Arts, SAE
-- ============================================================

-- Extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================
-- 1. COLLEGES
-- ============================================================
CREATE TABLE IF NOT EXISTS colleges (
  id               SERIAL PRIMARY KEY,
  slug             VARCHAR(50)  UNIQUE NOT NULL,
  name             VARCHAR(150) NOT NULL,
  short_name       VARCHAR(50),
  contact_email    VARCHAR(150),
  contact_phone    VARCHAR(50),
  address          TEXT,
  city             VARCHAR(100),
  logo_url         TEXT,
  website_url      TEXT,
  accreditations   TEXT[],
  is_active        BOOLEAN DEFAULT TRUE,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 2. ACADEMIC YEARS
-- ============================================================
CREATE TABLE IF NOT EXISTS academic_years (
  id          SERIAL PRIMARY KEY,
  label       VARCHAR(20) NOT NULL,  -- e.g. "2025-2026"
  start_date  DATE NOT NULL,
  end_date    DATE NOT NULL,
  is_current  BOOLEAN DEFAULT FALSE
);

-- ============================================================
-- 3. SEMESTERS
-- ============================================================
CREATE TABLE IF NOT EXISTS semesters (
  id               SERIAL PRIMARY KEY,
  academic_year_id INTEGER REFERENCES academic_years(id) ON DELETE CASCADE,
  college_id       INTEGER REFERENCES colleges(id) ON DELETE CASCADE,
  name             VARCHAR(50) NOT NULL,  -- e.g. "Semester 1"
  start_date       DATE NOT NULL,
  end_date         DATE NOT NULL,
  is_current       BOOLEAN DEFAULT FALSE
);

-- ============================================================
-- 4. USERS  (students, staff, admin all here)
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         VARCHAR(200) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role          VARCHAR(20)  NOT NULL CHECK (role IN ('student','staff','admin')),
  college_id    INTEGER REFERENCES colleges(id) ON DELETE SET NULL,
  first_name    VARCHAR(100) NOT NULL,
  last_name     VARCHAR(100) NOT NULL,
  phone         VARCHAR(30),
  avatar_url    TEXT,
  is_active     BOOLEAN DEFAULT TRUE,
  last_login    TIMESTAMPTZ,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email    ON users(email);
CREATE INDEX IF NOT EXISTS idx_users_role     ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_college  ON users(college_id);

-- ============================================================
-- 5. REFRESH TOKENS
-- ============================================================
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  VARCHAR(255) NOT NULL UNIQUE,
  is_revoked  BOOLEAN DEFAULT FALSE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_rt_user ON refresh_tokens(user_id);

-- ============================================================
-- 6. PASSWORD RESETS
-- ============================================================
CREATE TABLE IF NOT EXISTS password_resets (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token       VARCHAR(255) UNIQUE NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  used        BOOLEAN DEFAULT FALSE,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 7. STUDENT PROFILES
-- ============================================================
CREATE TABLE IF NOT EXISTS student_profiles (
  id               SERIAL PRIMARY KEY,
  user_id          INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  student_number   VARCHAR(30) UNIQUE NOT NULL,
  date_of_birth    DATE,
  gender           VARCHAR(20),
  nationality      VARCHAR(80),
  id_number        VARCHAR(50),
  address          TEXT,
  city             VARCHAR(100),
  program          VARCHAR(150),
  year_of_study    INTEGER DEFAULT 1,
  academic_year_id INTEGER REFERENCES academic_years(id),
  enrollment_date  DATE DEFAULT CURRENT_DATE,
  graduation_date  DATE,
  status           VARCHAR(30) DEFAULT 'active'
                     CHECK (status IN ('active','graduated','suspended','withdrawn','deferred')),
  guardian_name    VARCHAR(150),
  guardian_phone   VARCHAR(30),
  emergency_contact TEXT,
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 8. STAFF PROFILES
-- ============================================================
CREATE TABLE IF NOT EXISTS staff_profiles (
  id               SERIAL PRIMARY KEY,
  user_id          INTEGER UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  staff_number     VARCHAR(30) UNIQUE NOT NULL,
  department       VARCHAR(150),
  position         VARCHAR(150),
  specialization   VARCHAR(150),
  employment_type  VARCHAR(30) DEFAULT 'full-time'
                     CHECK (employment_type IN ('full-time','part-time','contract','visiting')),
  hire_date        DATE,
  contract_end     DATE,
  salary           NUMERIC(12,2),
  iban             VARCHAR(40),
  bank_name        VARCHAR(100),
  created_at       TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 9. PROGRAMS
-- ============================================================
CREATE TABLE IF NOT EXISTS programs (
  id               SERIAL PRIMARY KEY,
  college_id       INTEGER NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  code             VARCHAR(20) UNIQUE NOT NULL,
  title            VARCHAR(200) NOT NULL,
  level            VARCHAR(50),  -- e.g. "Diploma", "Bachelor", "Master"
  duration_years   NUMERIC(3,1),
  credits          INTEGER,
  description      TEXT,
  accreditation    VARCHAR(200),
  is_active        BOOLEAN DEFAULT TRUE
);

-- ============================================================
-- 10. COURSES
-- ============================================================
CREATE TABLE IF NOT EXISTS courses (
  id            SERIAL PRIMARY KEY,
  college_id    INTEGER NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  semester_id   INTEGER REFERENCES semesters(id) ON DELETE SET NULL,
  program_id    INTEGER REFERENCES programs(id) ON DELETE SET NULL,
  lecturer_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
  code          VARCHAR(20) UNIQUE NOT NULL,
  title         VARCHAR(200) NOT NULL,
  description   TEXT,
  credits       INTEGER DEFAULT 3,
  max_capacity  INTEGER DEFAULT 30,
  is_active     BOOLEAN DEFAULT TRUE,
  created_at    TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_courses_college   ON courses(college_id);
CREATE INDEX IF NOT EXISTS idx_courses_semester  ON courses(semester_id);
CREATE INDEX IF NOT EXISTS idx_courses_lecturer  ON courses(lecturer_id);

-- ============================================================
-- 11. ENROLLMENTS
-- ============================================================
CREATE TABLE IF NOT EXISTS enrollments (
  id           SERIAL PRIMARY KEY,
  student_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id    INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  semester_id  INTEGER REFERENCES semesters(id) ON DELETE SET NULL,
  status       VARCHAR(30) DEFAULT 'enrolled'
                 CHECK (status IN ('enrolled','completed','dropped','failed','withdrawn')),
  enrolled_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (student_id, course_id, semester_id)
);

CREATE INDEX IF NOT EXISTS idx_enrollments_student ON enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_course  ON enrollments(course_id);

-- ============================================================
-- 12. GRADES (component grades — midterm, assignment, etc.)
-- ============================================================
CREATE TABLE IF NOT EXISTS grades (
  id             SERIAL PRIMARY KEY,
  enrollment_id  INTEGER NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  component      VARCHAR(50) NOT NULL,  -- 'midterm','final','assignment','practical'
  score          NUMERIC(6,2) NOT NULL CHECK (score >= 0),
  max_score      NUMERIC(6,2) NOT NULL DEFAULT 100,
  weight         NUMERIC(5,2) DEFAULT 1.0,
  notes          TEXT,
  graded_by      INTEGER REFERENCES users(id),
  graded_at      TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (enrollment_id, component)
);

-- ============================================================
-- 13. FINAL GRADES
-- ============================================================
CREATE TABLE IF NOT EXISTS final_grades (
  id             SERIAL PRIMARY KEY,
  enrollment_id  INTEGER UNIQUE NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  total_score    NUMERIC(6,2),
  letter_grade   VARCHAR(5),
  grade_points   NUMERIC(4,2),
  published      BOOLEAN DEFAULT FALSE,
  published_at   TIMESTAMPTZ,
  remarks        TEXT,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 14. TIMETABLE SLOTS
-- ============================================================
CREATE TABLE IF NOT EXISTS timetable_slots (
  id           SERIAL PRIMARY KEY,
  course_id    INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  day_of_week  INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6), -- 0=Mon
  start_time   TIME NOT NULL,
  end_time     TIME NOT NULL,
  room         VARCHAR(50),
  slot_type    VARCHAR(30) DEFAULT 'lecture'
                 CHECK (slot_type IN ('lecture','lab','tutorial','seminar','exam'))
);

-- ============================================================
-- 15. ATTENDANCE SESSIONS
-- ============================================================
CREATE TABLE IF NOT EXISTS attendance_sessions (
  id          SERIAL PRIMARY KEY,
  course_id   INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  slot_id     INTEGER REFERENCES timetable_slots(id) ON DELETE SET NULL,
  date        DATE NOT NULL,
  topic       VARCHAR(255),
  opened_by   INTEGER REFERENCES users(id),
  created_at  TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (course_id, date)
);

-- ============================================================
-- 16. ATTENDANCE RECORDS
-- ============================================================
CREATE TABLE IF NOT EXISTS attendance_records (
  id          SERIAL PRIMARY KEY,
  session_id  INTEGER NOT NULL REFERENCES attendance_sessions(id) ON DELETE CASCADE,
  student_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status      VARCHAR(20) DEFAULT 'present'
                CHECK (status IN ('present','absent','late','excused')),
  note        TEXT,
  marked_at   TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE (session_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_ar_session  ON attendance_records(session_id);
CREATE INDEX IF NOT EXISTS idx_ar_student  ON attendance_records(student_id);

-- ============================================================
-- 17. FEE STRUCTURES
-- ============================================================
CREATE TABLE IF NOT EXISTS fee_structures (
  id               SERIAL PRIMARY KEY,
  college_id       INTEGER NOT NULL REFERENCES colleges(id) ON DELETE CASCADE,
  academic_year_id INTEGER REFERENCES academic_years(id),
  program_id       INTEGER REFERENCES programs(id),
  fee_type         VARCHAR(80) NOT NULL,  -- 'tuition','registration','lab','accommodation'
  amount           NUMERIC(12,2) NOT NULL,
  currency         VARCHAR(5) DEFAULT 'EUR',
  description      TEXT,
  due_date         DATE,
  is_active        BOOLEAN DEFAULT TRUE
);

-- ============================================================
-- 18. STUDENT INVOICES
-- ============================================================
CREATE TABLE IF NOT EXISTS student_invoices (
  id               SERIAL PRIMARY KEY,
  student_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  fee_structure_id INTEGER REFERENCES fee_structures(id),
  academic_year_id INTEGER REFERENCES academic_years(id),
  invoice_number   VARCHAR(30) UNIQUE NOT NULL,
  description      TEXT,
  amount_due       NUMERIC(12,2) NOT NULL,
  amount_paid      NUMERIC(12,2) DEFAULT 0,
  currency         VARCHAR(5) DEFAULT 'EUR',
  due_date         DATE,
  status           VARCHAR(20) DEFAULT 'pending'
                     CHECK (status IN ('pending','partial','paid','overdue','cancelled','waived')),
  issued_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at       TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoices_student ON student_invoices(student_id);

-- ============================================================
-- 19. PAYMENTS
-- ============================================================
CREATE TABLE IF NOT EXISTS payments (
  id           SERIAL PRIMARY KEY,
  student_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invoice_id   INTEGER NOT NULL REFERENCES student_invoices(id) ON DELETE CASCADE,
  amount       NUMERIC(12,2) NOT NULL,
  method       VARCHAR(30) DEFAULT 'bank_transfer'
                 CHECK (method IN ('cash','card','bank_transfer','online','scholarship','waiver')),
  reference    VARCHAR(80) UNIQUE,
  receipt_url  TEXT,
  status       VARCHAR(20) DEFAULT 'pending'
                 CHECK (status IN ('pending','verified','rejected')),
  notes        TEXT,
  paid_at      TIMESTAMPTZ DEFAULT NOW(),
  verified_by  INTEGER REFERENCES users(id),
  verified_at  TIMESTAMPTZ
);

-- ============================================================
-- 20. ASSIGNMENTS
-- ============================================================
CREATE TABLE IF NOT EXISTS assignments (
  id            SERIAL PRIMARY KEY,
  course_id     INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  created_by    INTEGER NOT NULL REFERENCES users(id),
  title         VARCHAR(255) NOT NULL,
  description   TEXT,
  instructions  TEXT,
  due_date      TIMESTAMPTZ,
  max_marks     NUMERIC(6,2) DEFAULT 100,
  is_published  BOOLEAN DEFAULT TRUE,
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 21. ASSIGNMENT SUBMISSIONS
-- ============================================================
CREATE TABLE IF NOT EXISTS assignment_submissions (
  id             SERIAL PRIMARY KEY,
  assignment_id  INTEGER NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  student_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  file_url       TEXT,
  note           TEXT,
  status         VARCHAR(20) DEFAULT 'submitted'
                   CHECK (status IN ('submitted','late','graded','resubmit')),
  marks_awarded  NUMERIC(6,2),
  feedback       TEXT,
  submitted_at   TIMESTAMPTZ DEFAULT NOW(),
  graded_at      TIMESTAMPTZ,
  UNIQUE (assignment_id, student_id)
);

-- ============================================================
-- 22. ANNOUNCEMENTS
-- ============================================================
CREATE TABLE IF NOT EXISTS announcements (
  id           SERIAL PRIMARY KEY,
  college_id   INTEGER REFERENCES colleges(id) ON DELETE CASCADE,
  course_id    INTEGER REFERENCES courses(id) ON DELETE CASCADE,
  created_by   INTEGER NOT NULL REFERENCES users(id),
  title        VARCHAR(255) NOT NULL,
  body         TEXT NOT NULL,
  target_role  VARCHAR(20) CHECK (target_role IN ('student','staff','admin','all')),
  is_pinned    BOOLEAN DEFAULT FALSE,
  published_at TIMESTAMPTZ DEFAULT NOW(),
  expires_at   TIMESTAMPTZ,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 23. LEAVE REQUESTS
-- ============================================================
CREATE TABLE IF NOT EXISTS leave_requests (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  college_id   INTEGER REFERENCES colleges(id),
  leave_type   VARCHAR(50) NOT NULL
                 CHECK (leave_type IN ('annual','sick','maternity','paternity','study','emergency','unpaid')),
  start_date   DATE NOT NULL,
  end_date     DATE NOT NULL,
  reason       TEXT,
  status       VARCHAR(20) DEFAULT 'pending'
                 CHECK (status IN ('pending','approved','rejected','cancelled')),
  reviewed_by  INTEGER REFERENCES users(id),
  reviewed_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 24. DOCUMENTS
-- ============================================================
CREATE TABLE IF NOT EXISTS documents (
  id             SERIAL PRIMARY KEY,
  user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  document_type  VARCHAR(80) NOT NULL,
  -- e.g. 'transcript','id_card','certificate','cv','contract','medical','other'
  title          VARCHAR(255) NOT NULL,
  file_url       TEXT,
  description    TEXT,
  status         VARCHAR(20) DEFAULT 'pending'
                   CHECK (status IN ('pending','verified','rejected','expired')),
  verified_by    INTEGER REFERENCES users(id),
  verified_at    TIMESTAMPTZ,
  expires_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ DEFAULT NOW(),
  updated_at     TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 25. NOTIFICATIONS
-- ============================================================
CREATE TABLE IF NOT EXISTS notifications (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title        VARCHAR(255) NOT NULL,
  body         TEXT,
  type         VARCHAR(50) DEFAULT 'info',
  -- 'info','success','warning','error','grade','payment','announcement','leave'
  reference_id INTEGER,   -- optional FK to related record
  ref_type     VARCHAR(50),
  is_read      BOOLEAN DEFAULT FALSE,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notif_read ON notifications(user_id, is_read);

-- ============================================================
-- 26. LIBRARY RESOURCES
-- ============================================================
CREATE TABLE IF NOT EXISTS library_resources (
  id           SERIAL PRIMARY KEY,
  college_id   INTEGER REFERENCES colleges(id),
  title        VARCHAR(255) NOT NULL,
  author       VARCHAR(255),
  isbn         VARCHAR(30),
  category     VARCHAR(100),
  resource_type VARCHAR(30) DEFAULT 'book'
                  CHECK (resource_type IN ('book','journal','ebook','dvd','thesis','other')),
  copies_total INTEGER DEFAULT 1,
  copies_available INTEGER DEFAULT 1,
  location     VARCHAR(100),
  cover_url    TEXT,
  added_at     TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 27. LIBRARY LOANS
-- ============================================================
CREATE TABLE IF NOT EXISTS library_loans (
  id           SERIAL PRIMARY KEY,
  resource_id  INTEGER NOT NULL REFERENCES library_resources(id),
  user_id      INTEGER NOT NULL REFERENCES users(id),
  borrowed_at  TIMESTAMPTZ DEFAULT NOW(),
  due_date     DATE NOT NULL,
  returned_at  TIMESTAMPTZ,
  status       VARCHAR(20) DEFAULT 'borrowed'
                 CHECK (status IN ('borrowed','returned','overdue','lost'))
);

-- ============================================================
-- 28. SUPPORT TICKETS
-- ============================================================
CREATE TABLE IF NOT EXISTS support_tickets (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  college_id   INTEGER REFERENCES colleges(id),
  subject      VARCHAR(255) NOT NULL,
  description  TEXT,
  category     VARCHAR(80),
  priority     VARCHAR(20) DEFAULT 'normal'
                 CHECK (priority IN ('low','normal','high','urgent')),
  status       VARCHAR(30) DEFAULT 'open'
                 CHECK (status IN ('open','in_progress','resolved','closed')),
  assigned_to  INTEGER REFERENCES users(id),
  resolved_at  TIMESTAMPTZ,
  created_at   TIMESTAMPTZ DEFAULT NOW(),
  updated_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS support_ticket_replies (
  id         SERIAL PRIMARY KEY,
  ticket_id  INTEGER NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  body       TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 29. EVENTS / CALENDAR
-- ============================================================
CREATE TABLE IF NOT EXISTS events (
  id           SERIAL PRIMARY KEY,
  college_id   INTEGER REFERENCES colleges(id),
  created_by   INTEGER NOT NULL REFERENCES users(id),
  title        VARCHAR(255) NOT NULL,
  description  TEXT,
  location     VARCHAR(255),
  event_type   VARCHAR(50) DEFAULT 'general',
  start_at     TIMESTAMPTZ NOT NULL,
  end_at       TIMESTAMPTZ,
  is_public    BOOLEAN DEFAULT TRUE,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- 30. AUDIT LOG
-- ============================================================
CREATE TABLE IF NOT EXISTS audit_logs (
  id           SERIAL PRIMARY KEY,
  user_id      INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action       VARCHAR(100) NOT NULL,
  entity_type  VARCHAR(80),
  entity_id    INTEGER,
  payload      JSONB,
  ip_address   INET,
  user_agent   TEXT,
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_user   ON audit_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_logs(entity_type, entity_id);
