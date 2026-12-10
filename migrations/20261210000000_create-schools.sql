-- Up Migration
CREATE TABLE schools (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  level text NOT NULL CHECK (level IN ('SD', 'SMP', 'SMA')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Down Migration
DROP TABLE schools;
