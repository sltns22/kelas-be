-- Up Migration

-- Akun buatan admin wajib ganti kata sandi pada login pertama.
ALTER TABLE users ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;

CREATE TABLE leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  date_from date NOT NULL,
  date_to date NOT NULL,
  type text NOT NULL CHECK (type IN ('izin', 'sakit')),
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_by uuid REFERENCES users (id) ON DELETE SET NULL,
  decided_by uuid REFERENCES users (id) ON DELETE SET NULL,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT leave_period CHECK (date_to >= date_from)
);
CREATE INDEX leave_requests_school_status_idx ON leave_requests (school_id, status, created_at DESC);
CREATE INDEX leave_requests_student_idx ON leave_requests (student_id);

CREATE TABLE assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES classes (id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES subjects (id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  due_date date NOT NULL,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX assignments_class_due_idx ON assignments (school_id, class_id, due_date DESC);

CREATE TABLE submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  assignment_id uuid NOT NULL REFERENCES assignments (id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  content text NOT NULL,
  submitted_by uuid REFERENCES users (id) ON DELETE SET NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  score numeric(5, 2) CHECK (score IS NULL OR score BETWEEN 0 AND 100),
  feedback text,
  graded_by uuid REFERENCES users (id) ON DELETE SET NULL,
  graded_at timestamptz,
  UNIQUE (assignment_id, student_id)
);
CREATE INDEX submissions_student_idx ON submissions (student_id);

CREATE TABLE schedule_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES classes (id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES subjects (id) ON DELETE CASCADE,
  teacher_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  day_of_week smallint NOT NULL CHECK (day_of_week BETWEEN 1 AND 6),
  start_time time NOT NULL,
  end_time time NOT NULL,
  CONSTRAINT schedule_time CHECK (end_time > start_time),
  UNIQUE (class_id, day_of_week, start_time)
);

-- Down Migration

DROP TABLE schedule_entries;
DROP TABLE submissions;
DROP TABLE assignments;
DROP TABLE leave_requests;
ALTER TABLE users DROP COLUMN must_change_password;
