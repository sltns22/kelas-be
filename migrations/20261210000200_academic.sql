-- Up Migration

ALTER TABLE schools
  ADD COLUMN report_template text NOT NULL DEFAULT 'A' CHECK (report_template IN ('A', 'B'));

CREATE TABLE classes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  name text NOT NULL,
  grade_level int NOT NULL CHECK (grade_level BETWEEN 1 AND 12),
  academic_year text NOT NULL,
  homeroom_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, name, academic_year)
);

CREATE TABLE subjects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  name text NOT NULL,
  UNIQUE (school_id, name)
);

CREATE TABLE students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  class_id uuid REFERENCES classes (id) ON DELETE SET NULL,
  user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  nis text NOT NULL,
  full_name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, nis)
);
CREATE INDEX students_class_idx ON students (school_id, class_id);

CREATE TABLE student_guardians (
  student_id uuid NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  guardian_user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  relation text NOT NULL DEFAULT 'wali',
  PRIMARY KEY (student_id, guardian_user_id)
);
CREATE INDEX student_guardians_user_idx ON student_guardians (guardian_user_id);

CREATE TABLE teaching_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES classes (id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES subjects (id) ON DELETE CASCADE,
  teacher_user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  UNIQUE (class_id, subject_id)
);
CREATE INDEX teaching_assignments_teacher_idx ON teaching_assignments (teacher_user_id);

CREATE TABLE attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  class_id uuid NOT NULL REFERENCES classes (id) ON DELETE CASCADE,
  date date NOT NULL,
  status text NOT NULL CHECK (status IN ('hadir', 'izin', 'sakit', 'alpa')),
  note text,
  recorded_by uuid REFERENCES users (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, date)
);
CREATE INDEX attendance_class_date_idx ON attendance_records (school_id, class_id, date);

-- Nilai kosong bukan nol: nilai yang belum diisi tidak punya baris.
CREATE TABLE grade_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  subject_id uuid NOT NULL REFERENCES subjects (id) ON DELETE CASCADE,
  term text NOT NULL,
  component text NOT NULL CHECK (component IN ('harian', 'uts', 'uas')),
  score numeric(5, 2) NOT NULL CHECK (score BETWEEN 0 AND 100),
  updated_by uuid REFERENCES users (id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, subject_id, term, component)
);
CREATE INDEX grade_records_student_idx ON grade_records (school_id, student_id, term);

CREATE TABLE report_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES students (id) ON DELETE CASCADE,
  term text NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  homeroom_note text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, term)
);

CREATE TABLE announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  class_id uuid REFERENCES classes (id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX announcements_school_time_idx ON announcements (school_id, created_at DESC);

-- Down Migration

DROP TABLE announcements;
DROP TABLE report_cards;
DROP TABLE grade_records;
DROP TABLE attendance_records;
DROP TABLE teaching_assignments;
DROP TABLE student_guardians;
DROP TABLE students;
DROP TABLE subjects;
DROP TABLE classes;
ALTER TABLE schools DROP COLUMN report_template;
