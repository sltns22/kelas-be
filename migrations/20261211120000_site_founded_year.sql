-- Up Migration

-- Tahun berdiri sekolah (opsional). Website menampilkannya sebagai "N tahun melayani".
ALTER TABLE site_settings
  ADD COLUMN founded_year integer NULL CHECK (founded_year BETWEEN 1800 AND 2100);

-- Down Migration

ALTER TABLE site_settings DROP COLUMN founded_year;
