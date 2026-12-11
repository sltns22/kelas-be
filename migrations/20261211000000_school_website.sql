-- Up Migration

-- Alamat singkat sekolah untuk website publik, contoh: sd-negeri-1-sukamaju.
ALTER TABLE schools ADD COLUMN slug text;
UPDATE schools SET slug = lower(regexp_replace(name, '[^a-zA-Z0-9]+', '-', 'g')) || '-' || substr(id::text, 1, 6);
ALTER TABLE schools ALTER COLUMN slug SET NOT NULL;
CREATE UNIQUE INDEX schools_slug_key ON schools (slug);

-- Berkas gambar. Isi berkas ada di folder media; baris ini hanya mencatatnya.
CREATE TABLE media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  mime text NOT NULL CHECK (mime IN ('image/webp', 'image/jpeg', 'image/png')),
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  width integer NOT NULL CHECK (width BETWEEN 1 AND 8000),
  height integer NOT NULL CHECK (height BETWEEN 1 AND 8000),
  alt text NOT NULL DEFAULT '',
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX media_school_idx ON media (school_id, created_at DESC);

CREATE TABLE site_settings (
  school_id uuid PRIMARY KEY REFERENCES schools (id) ON DELETE CASCADE,
  tagline text NOT NULL DEFAULT '',
  hero_title text NOT NULL DEFAULT '',
  hero_subtitle text NOT NULL DEFAULT '',
  hero_media_id uuid REFERENCES media (id) ON DELETE SET NULL,
  address text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  whatsapp text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  maps_url text NOT NULL DEFAULT '',
  facebook_url text NOT NULL DEFAULT '',
  instagram_url text NOT NULL DEFAULT '',
  youtube_url text NOT NULL DEFAULT '',
  ppdb_open boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Halaman tetap: profil, visi dan misi, PPDB.
CREATE TABLE site_pages (
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  slug text NOT NULL CHECK (slug IN ('profil', 'visi-misi', 'ppdb')),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, slug)
);

CREATE TABLE posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  slug text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('berita', 'pengumuman')),
  title text NOT NULL,
  excerpt text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  cover_media_id uuid REFERENCES media (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at timestamptz,
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, slug),
  CONSTRAINT posts_published_has_date CHECK (status = 'draft' OR published_at IS NOT NULL)
);
CREATE INDEX posts_public_idx ON posts (school_id, status, published_at DESC);

CREATE TABLE albums (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  slug text NOT NULL,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  event_date date NOT NULL,
  cover_media_id uuid REFERENCES media (id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  created_by uuid REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, slug)
);
CREATE INDEX albums_public_idx ON albums (school_id, status, event_date DESC);

CREATE TABLE album_photos (
  album_id uuid NOT NULL REFERENCES albums (id) ON DELETE CASCADE,
  media_id uuid NOT NULL REFERENCES media (id) ON DELETE CASCADE,
  caption text NOT NULL DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  PRIMARY KEY (album_id, media_id)
);
CREATE INDEX album_photos_order_idx ON album_photos (album_id, sort_order);

CREATE TABLE staff_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  name text NOT NULL,
  position text NOT NULL,
  bio text NOT NULL DEFAULT '',
  photo_media_id uuid REFERENCES media (id) ON DELETE SET NULL,
  sort_order integer NOT NULL DEFAULT 0,
  is_visible boolean NOT NULL DEFAULT true
);
CREATE INDEX staff_profiles_order_idx ON staff_profiles (school_id, sort_order);

CREATE TABLE achievements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES schools (id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL DEFAULT '',
  year integer NOT NULL CHECK (year BETWEEN 1990 AND 2100),
  level text NOT NULL DEFAULT '',
  media_id uuid REFERENCES media (id) ON DELETE SET NULL,
  is_visible boolean NOT NULL DEFAULT true
);
CREATE INDEX achievements_year_idx ON achievements (school_id, year DESC);

-- Down Migration

DROP TABLE achievements;
DROP TABLE staff_profiles;
DROP TABLE album_photos;
DROP TABLE albums;
DROP TABLE posts;
DROP TABLE site_pages;
DROP TABLE site_settings;
DROP TABLE media;
DROP INDEX schools_slug_key;
ALTER TABLE schools DROP COLUMN slug;
