-- Up Migration

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  login_id text NOT NULL,
  password_hash text NOT NULL,
  full_name text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_login_id_lower CHECK (login_id = lower(login_id))
);
CREATE UNIQUE INDEX users_login_id_key ON users (login_id);

CREATE TABLE school_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, school_id)
);
CREATE INDEX school_memberships_school_idx ON school_memberships (school_id);

CREATE TABLE roles (
  code text PRIMARY KEY
);
INSERT INTO roles (code) VALUES
  ('school_admin'), ('principal'), ('teacher'), ('homeroom_teacher'), ('student'), ('guardian');

CREATE TABLE role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  membership_id uuid NOT NULL REFERENCES school_memberships (id) ON DELETE CASCADE,
  role_code text NOT NULL REFERENCES roles (code),
  valid_from date NOT NULL DEFAULT current_date,
  valid_until date,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT role_assignments_period CHECK (valid_until IS NULL OR valid_until >= valid_from),
  UNIQUE (membership_id, role_code, valid_from)
);
CREATE INDEX role_assignments_membership_idx ON role_assignments (membership_id);

-- Token sesi tidak disimpan. Yang disimpan hanya hash SHA-256 dari token.
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  school_id uuid REFERENCES schools (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  ip inet,
  user_agent text
);
CREATE INDEX sessions_user_idx ON sessions (user_id);
CREATE INDEX sessions_expires_idx ON sessions (expires_at);

CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  school_id uuid REFERENCES schools (id) ON DELETE SET NULL,
  actor_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_logs_school_time_idx ON audit_logs (school_id, created_at DESC);

-- Down Migration

DROP TABLE audit_logs;
DROP TABLE sessions;
DROP TABLE role_assignments;
DROP TABLE roles;
DROP TABLE school_memberships;
DROP TABLE users;
