import type { Db } from '../../shared/db.js';
import type {
  AchievementInput,
  AlbumInput,
  MediaRef,
  PostInput,
  SettingsInput,
  StaffInput,
} from './site.schemas.js';
import { PAGE_TITLES, SITE_PAGE_SLUGS } from './site.schemas.js';

/** Bentuk gambar yang dikirim ke klien: hanya id, teks alternatif, dan ukuran. */
const refJson = (alias: string) =>
  `CASE WHEN ${alias}.id IS NULL THEN NULL
        ELSE jsonb_build_object('id', ${alias}.id, 'alt', ${alias}.alt, 'width', ${alias}.width, 'height', ${alias}.height)
   END`;

/** Gambar boleh dilihat umum bila dipakai oleh konten yang sudah terbit atau tampil. */
const PUBLIC_MEDIA_SQL = `
  SELECT 1 WHERE
    EXISTS (SELECT 1 FROM site_settings s WHERE s.hero_media_id = $1)
    OR EXISTS (SELECT 1 FROM posts p WHERE p.cover_media_id = $1 AND p.status = 'published' AND p.published_at <= now())
    OR EXISTS (SELECT 1 FROM albums a WHERE a.cover_media_id = $1 AND a.status = 'published')
    OR EXISTS (SELECT 1 FROM album_photos ap JOIN albums a ON a.id = ap.album_id
                WHERE ap.media_id = $1 AND a.status = 'published')
    OR EXISTS (SELECT 1 FROM staff_profiles sp WHERE sp.photo_media_id = $1 AND sp.is_visible)
    OR EXISTS (SELECT 1 FROM achievements ac WHERE ac.media_id = $1 AND ac.is_visible)`;

export interface MediaRow {
  id: string;
  schoolId: string;
  mime: 'image/webp' | 'image/jpeg' | 'image/png';
  sizeBytes: number;
  width: number;
  height: number;
  alt: string;
  createdAt: Date;
}

export interface SettingsRow extends SettingsInput {
  heroMedia: MediaRef | null;
}

const SETTINGS_DEFAULTS: SettingsInput = {
  tagline: '',
  heroTitle: '',
  heroSubtitle: '',
  heroMediaId: null,
  address: '',
  phone: '',
  whatsapp: '',
  email: '',
  mapsUrl: '',
  facebookUrl: '',
  instagramUrl: '',
  youtubeUrl: '',
  ppdbOpen: false,
  foundedYear: null,
};

/** Angka agregat untuk website. Hanya jumlah, tanpa nama atau data pribadi. */
export interface PublicStats {
  students: number;
  staff: number;
  achievements: number;
  albums: number;
  posts: number;
}

export interface PostSummary {
  id: string;
  slug: string;
  kind: 'berita' | 'pengumuman';
  title: string;
  excerpt: string;
  status: 'draft' | 'published';
  publishedAt: Date | null;
  updatedAt: Date;
  cover: MediaRef | null;
}
export interface PostDetail extends PostSummary {
  body: string;
  coverMediaId: string | null;
}

export interface AlbumSummary {
  id: string;
  slug: string;
  title: string;
  description: string;
  eventDate: string;
  status: 'draft' | 'published';
  photoCount: number;
  cover: MediaRef | null;
}
export interface AlbumPhoto {
  media: MediaRef;
  caption: string;
}

export interface StaffRow {
  id: string;
  name: string;
  position: string;
  bio: string;
  sortOrder: number;
  isVisible: boolean;
  photo: MediaRef | null;
}
export interface AchievementRow {
  id: string;
  title: string;
  description: string;
  year: number;
  level: string;
  isVisible: boolean;
  media: MediaRef | null;
}

const POST_COLUMNS = `p.id, p.slug, p.kind, p.title, p.excerpt, p.status, p.published_at AS "publishedAt",
  p.updated_at AS "updatedAt", ${refJson('m')} AS cover`;
const POST_JOIN = 'FROM posts p LEFT JOIN media m ON m.id = p.cover_media_id';
const PUBLIC_POST = "p.status = 'published' AND p.published_at <= now()";

const ALBUM_COLUMNS = `a.id, a.slug, a.title, a.description, a.event_date AS "eventDate", a.status,
  (SELECT count(*)::int FROM album_photos ap WHERE ap.album_id = a.id) AS "photoCount", ${refJson('m')} AS cover`;
const ALBUM_JOIN = 'FROM albums a LEFT JOIN media m ON m.id = a.cover_media_id';

export const siteRepository = {
  // --- Sekolah ---------------------------------------------------------------

  async findSchoolBySlug(db: Db, slug: string): Promise<{ id: string; name: string; level: string; slug: string } | undefined> {
    const { rows } = await db.query<{ id: string; name: string; level: string; slug: string }>(
      'SELECT id, name, level, slug FROM schools WHERE slug = $1',
      [slug],
    );
    return rows[0];
  },

  // --- Media -----------------------------------------------------------------

  async insertMedia(
    db: Db,
    schoolId: string,
    input: { mime: MediaRow['mime']; sizeBytes: number; width: number; height: number; alt: string; createdBy: string },
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO media (school_id, mime, size_bytes, width, height, alt, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [schoolId, input.mime, input.sizeBytes, input.width, input.height, input.alt, input.createdBy],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error('INSERT media tidak mengembalikan baris');
    return id;
  },

  async deleteMediaRow(db: Db, schoolId: string, id: string): Promise<MediaRow | undefined> {
    const { rows } = await db.query<MediaRow>(
      `DELETE FROM media WHERE id = $1 AND school_id = $2
       RETURNING id, school_id AS "schoolId", mime, size_bytes AS "sizeBytes", width, height, alt, created_at AS "createdAt"`,
      [id, schoolId],
    );
    return rows[0];
  },

  async findMedia(db: Db, schoolId: string, id: string): Promise<MediaRow | undefined> {
    const { rows } = await db.query<MediaRow>(
      `SELECT id, school_id AS "schoolId", mime, size_bytes AS "sizeBytes", width, height, alt, created_at AS "createdAt"
         FROM media WHERE id = $1 AND school_id = $2`,
      [id, schoolId],
    );
    return rows[0];
  },

  async findMediaAnySchool(db: Db, id: string): Promise<MediaRow | undefined> {
    const { rows } = await db.query<MediaRow>(
      `SELECT id, school_id AS "schoolId", mime, size_bytes AS "sizeBytes", width, height, alt, created_at AS "createdAt"
         FROM media WHERE id = $1`,
      [id],
    );
    return rows[0];
  },

  async isMediaPublic(db: Db, id: string): Promise<boolean> {
    const { rows } = await db.query(PUBLIC_MEDIA_SQL, [id]);
    return rows.length > 0;
  },

  async listMedia(db: Db, schoolId: string): Promise<MediaRow[]> {
    const { rows } = await db.query<MediaRow>(
      `SELECT id, school_id AS "schoolId", mime, size_bytes AS "sizeBytes", width, height, alt, created_at AS "createdAt"
         FROM media WHERE school_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [schoolId],
    );
    return rows;
  },

  /** Jumlah id yang benar-benar milik sekolah ini. Dipakai agar konten tidak menunjuk gambar sekolah lain. */
  async countOwnedMedia(db: Db, schoolId: string, ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const { rows } = await db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM media WHERE school_id = $1 AND id = ANY($2::uuid[])',
      [schoolId, ids],
    );
    return rows[0]?.n ?? 0;
  },

  // --- Pengaturan dan halaman -----------------------------------------------

  async getSettings(db: Db, schoolId: string): Promise<SettingsRow> {
    const { rows } = await db.query<SettingsInput & { heroMedia: MediaRef | null }>(
      `SELECT s.tagline, s.hero_title AS "heroTitle", s.hero_subtitle AS "heroSubtitle",
              s.hero_media_id AS "heroMediaId", s.address, s.phone, s.whatsapp, s.email,
              s.maps_url AS "mapsUrl", s.facebook_url AS "facebookUrl", s.instagram_url AS "instagramUrl",
              s.youtube_url AS "youtubeUrl", s.ppdb_open AS "ppdbOpen", s.founded_year AS "foundedYear",
              ${refJson('m')} AS "heroMedia"
         FROM site_settings s LEFT JOIN media m ON m.id = s.hero_media_id
        WHERE s.school_id = $1`,
      [schoolId],
    );
    return rows[0] ?? { ...SETTINGS_DEFAULTS, heroMedia: null };
  },

  async saveSettings(db: Db, schoolId: string, v: SettingsInput): Promise<void> {
    await db.query(
      `INSERT INTO site_settings (school_id, tagline, hero_title, hero_subtitle, hero_media_id, address, phone,
                                  whatsapp, email, maps_url, facebook_url, instagram_url, youtube_url, ppdb_open,
                                  founded_year)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
       ON CONFLICT (school_id) DO UPDATE SET
         tagline = EXCLUDED.tagline, hero_title = EXCLUDED.hero_title, hero_subtitle = EXCLUDED.hero_subtitle,
         hero_media_id = EXCLUDED.hero_media_id, address = EXCLUDED.address, phone = EXCLUDED.phone,
         whatsapp = EXCLUDED.whatsapp, email = EXCLUDED.email, maps_url = EXCLUDED.maps_url,
         facebook_url = EXCLUDED.facebook_url, instagram_url = EXCLUDED.instagram_url,
         youtube_url = EXCLUDED.youtube_url, ppdb_open = EXCLUDED.ppdb_open,
         founded_year = EXCLUDED.founded_year, updated_at = now()`,
      [schoolId, v.tagline, v.heroTitle, v.heroSubtitle, v.heroMediaId, v.address, v.phone, v.whatsapp, v.email,
        v.mapsUrl, v.facebookUrl, v.instagramUrl, v.youtubeUrl, v.ppdbOpen, v.foundedYear],
    );
  },

  /** Jumlah murid aktif, guru dan prestasi yang tampil, album dan berita yang terbit. Tanpa nama. */
  async publicStats(db: Db, schoolId: string): Promise<PublicStats> {
    const { rows } = await db.query<PublicStats>(
      `SELECT
         (SELECT count(*)::int FROM students WHERE school_id = $1 AND is_active) AS students,
         (SELECT count(*)::int FROM staff_profiles WHERE school_id = $1 AND is_visible) AS staff,
         (SELECT count(*)::int FROM achievements WHERE school_id = $1 AND is_visible) AS achievements,
         (SELECT count(*)::int FROM albums WHERE school_id = $1 AND status = 'published') AS albums,
         (SELECT count(*)::int FROM posts p WHERE p.school_id = $1 AND ${PUBLIC_POST}) AS posts`,
      [schoolId],
    );
    return rows[0] ?? { students: 0, staff: 0, achievements: 0, albums: 0, posts: 0 };
  },

  async getPage(db: Db, schoolId: string, slug: string): Promise<{ slug: string; title: string; body: string; updatedAt: Date | null }> {
    const { rows } = await db.query<{ slug: string; title: string; body: string; updatedAt: Date }>(
      'SELECT slug, title, body, updated_at AS "updatedAt" FROM site_pages WHERE school_id = $1 AND slug = $2',
      [schoolId, slug],
    );
    const known = SITE_PAGE_SLUGS.find((s) => s === slug);
    return rows[0] ?? { slug, title: known ? PAGE_TITLES[known] : slug, body: '', updatedAt: null };
  },

  async savePage(db: Db, schoolId: string, slug: string, title: string, body: string): Promise<void> {
    await db.query(
      `INSERT INTO site_pages (school_id, slug, title, body) VALUES ($1, $2, $3, $4)
       ON CONFLICT (school_id, slug) DO UPDATE SET title = EXCLUDED.title, body = EXCLUDED.body, updated_at = now()`,
      [schoolId, slug, title, body],
    );
  },

  // --- Berita ----------------------------------------------------------------

  async listPostsAdmin(db: Db, schoolId: string): Promise<PostSummary[]> {
    const { rows } = await db.query<PostSummary>(
      `SELECT ${POST_COLUMNS} ${POST_JOIN} WHERE p.school_id = $1
        ORDER BY (p.status = 'draft') DESC, p.published_at DESC NULLS FIRST, p.updated_at DESC LIMIT 200`,
      [schoolId],
    );
    return rows;
  },

  async getPostAdmin(db: Db, schoolId: string, id: string): Promise<PostDetail | undefined> {
    const { rows } = await db.query<PostDetail>(
      `SELECT ${POST_COLUMNS}, p.body, p.cover_media_id AS "coverMediaId" ${POST_JOIN}
        WHERE p.school_id = $1 AND p.id = $2`,
      [schoolId, id],
    );
    return rows[0];
  },

  async insertPost(db: Db, schoolId: string, slug: string, v: PostInput, userId: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO posts (school_id, slug, kind, title, excerpt, body, cover_media_id, status, published_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
               CASE WHEN $8 = 'published' THEN COALESCE($9::timestamptz, now()) ELSE NULL END, $10)
       RETURNING id`,
      [schoolId, slug, v.kind, v.title, v.excerpt, v.body, v.coverMediaId, v.status, v.publishedAt, userId],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error('INSERT posts tidak mengembalikan baris');
    return id;
  },

  /** Tanggal terbit lama dipertahankan bila tidak diubah. Menjadi draf menghapus tanggal terbit. */
  async updatePost(db: Db, schoolId: string, id: string, slug: string, v: PostInput): Promise<boolean> {
    const { rows } = await db.query(
      `UPDATE posts SET slug = $3, kind = $4, title = $5, excerpt = $6, body = $7, cover_media_id = $8,
              status = $9,
              published_at = CASE WHEN $9 = 'published' THEN COALESCE($10::timestamptz, published_at, now()) ELSE NULL END,
              updated_at = now()
        WHERE id = $1 AND school_id = $2 RETURNING id`,
      [id, schoolId, slug, v.kind, v.title, v.excerpt, v.body, v.coverMediaId, v.status, v.publishedAt],
    );
    return rows.length > 0;
  },

  async deletePost(db: Db, schoolId: string, id: string): Promise<boolean> {
    const { rows } = await db.query('DELETE FROM posts WHERE id = $1 AND school_id = $2 RETURNING id', [id, schoolId]);
    return rows.length > 0;
  },

  async listPostsPublic(
    db: Db,
    schoolId: string,
    kind: string | undefined,
    limit: number,
    offset: number,
  ): Promise<{ items: PostSummary[]; total: number }> {
    const { rows } = await db.query<PostSummary>(
      `SELECT ${POST_COLUMNS} ${POST_JOIN}
        WHERE p.school_id = $1 AND ${PUBLIC_POST} AND ($2::text IS NULL OR p.kind = $2)
        ORDER BY p.published_at DESC LIMIT $3 OFFSET $4`,
      [schoolId, kind ?? null, limit, offset],
    );
    const count = await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM posts p WHERE p.school_id = $1 AND ${PUBLIC_POST} AND ($2::text IS NULL OR p.kind = $2)`,
      [schoolId, kind ?? null],
    );
    return { items: rows, total: count.rows[0]?.n ?? 0 };
  },

  async getPostPublic(db: Db, schoolId: string, slug: string): Promise<(PostSummary & { body: string }) | undefined> {
    const { rows } = await db.query<PostSummary & { body: string }>(
      `SELECT ${POST_COLUMNS}, p.body ${POST_JOIN} WHERE p.school_id = $1 AND p.slug = $2 AND ${PUBLIC_POST}`,
      [schoolId, slug],
    );
    return rows[0];
  },

  // --- Kegiatan dan galeri ---------------------------------------------------

  async listAlbumsAdmin(db: Db, schoolId: string): Promise<AlbumSummary[]> {
    const { rows } = await db.query<AlbumSummary>(
      `SELECT ${ALBUM_COLUMNS} ${ALBUM_JOIN} WHERE a.school_id = $1 ORDER BY a.event_date DESC, a.created_at DESC LIMIT 200`,
      [schoolId],
    );
    return rows;
  },

  async getAlbumAdmin(db: Db, schoolId: string, id: string): Promise<(AlbumSummary & { coverMediaId: string | null }) | undefined> {
    const { rows } = await db.query<AlbumSummary & { coverMediaId: string | null }>(
      `SELECT ${ALBUM_COLUMNS}, a.cover_media_id AS "coverMediaId" ${ALBUM_JOIN} WHERE a.school_id = $1 AND a.id = $2`,
      [schoolId, id],
    );
    return rows[0];
  },

  async insertAlbum(db: Db, schoolId: string, slug: string, v: AlbumInput, userId: string): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO albums (school_id, slug, title, description, event_date, cover_media_id, status, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
      [schoolId, slug, v.title, v.description, v.eventDate, v.coverMediaId, v.status, userId],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error('INSERT albums tidak mengembalikan baris');
    return id;
  },

  async updateAlbum(db: Db, schoolId: string, id: string, slug: string, v: AlbumInput): Promise<boolean> {
    const { rows } = await db.query(
      `UPDATE albums SET slug = $3, title = $4, description = $5, event_date = $6, cover_media_id = $7,
              status = $8, updated_at = now()
        WHERE id = $1 AND school_id = $2 RETURNING id`,
      [id, schoolId, slug, v.title, v.description, v.eventDate, v.coverMediaId, v.status],
    );
    return rows.length > 0;
  },

  async deleteAlbum(db: Db, schoolId: string, id: string): Promise<boolean> {
    const { rows } = await db.query('DELETE FROM albums WHERE id = $1 AND school_id = $2 RETURNING id', [id, schoolId]);
    return rows.length > 0;
  },

  async getAlbumPhotos(db: Db, albumId: string): Promise<AlbumPhoto[]> {
    const { rows } = await db.query<AlbumPhoto>(
      `SELECT ${refJson('m')} AS media, ap.caption
         FROM album_photos ap JOIN media m ON m.id = ap.media_id
        WHERE ap.album_id = $1 ORDER BY ap.sort_order, m.created_at`,
      [albumId],
    );
    return rows;
  },

  /** Mengganti seluruh foto album sesuai urutan yang dikirim. */
  async setAlbumPhotos(db: Db, albumId: string, photos: { mediaId: string; caption: string }[]): Promise<void> {
    await db.tx(async (tx) => {
      await tx.query('DELETE FROM album_photos WHERE album_id = $1', [albumId]);
      if (photos.length === 0) return;
      await tx.query(
        `INSERT INTO album_photos (album_id, media_id, caption, sort_order)
         SELECT $1, u.media_id, u.caption, u.ord
           FROM unnest($2::uuid[], $3::text[], $4::int[]) AS u(media_id, caption, ord)`,
        [albumId, photos.map((p) => p.mediaId), photos.map((p) => p.caption), photos.map((_, i) => i)],
      );
    });
  },

  async listAlbumsPublic(db: Db, schoolId: string, limit: number, offset: number): Promise<{ items: AlbumSummary[]; total: number }> {
    const { rows } = await db.query<AlbumSummary>(
      `SELECT ${ALBUM_COLUMNS} ${ALBUM_JOIN}
        WHERE a.school_id = $1 AND a.status = 'published'
        ORDER BY a.event_date DESC, a.created_at DESC LIMIT $2 OFFSET $3`,
      [schoolId, limit, offset],
    );
    const count = await db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM albums WHERE school_id = $1 AND status = 'published'",
      [schoolId],
    );
    return { items: rows, total: count.rows[0]?.n ?? 0 };
  },

  async getAlbumPublic(db: Db, schoolId: string, slug: string): Promise<AlbumSummary | undefined> {
    const { rows } = await db.query<AlbumSummary>(
      `SELECT ${ALBUM_COLUMNS} ${ALBUM_JOIN} WHERE a.school_id = $1 AND a.slug = $2 AND a.status = 'published'`,
      [schoolId, slug],
    );
    return rows[0];
  },

  // --- Guru dan prestasi -----------------------------------------------------

  async listStaff(db: Db, schoolId: string, onlyVisible: boolean): Promise<StaffRow[]> {
    const { rows } = await db.query<StaffRow>(
      `SELECT sp.id, sp.name, sp.position, sp.bio, sp.sort_order AS "sortOrder", sp.is_visible AS "isVisible",
              ${refJson('m')} AS photo
         FROM staff_profiles sp LEFT JOIN media m ON m.id = sp.photo_media_id
        WHERE sp.school_id = $1 AND ($2::boolean = false OR sp.is_visible)
        ORDER BY sp.sort_order, sp.name`,
      [schoolId, onlyVisible],
    );
    return rows;
  },

  async insertStaff(db: Db, schoolId: string, v: StaffInput): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO staff_profiles (school_id, name, position, bio, photo_media_id, sort_order, is_visible)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [schoolId, v.name, v.position, v.bio, v.photoMediaId, v.sortOrder, v.isVisible],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error('INSERT staff_profiles tidak mengembalikan baris');
    return id;
  },

  async updateStaff(db: Db, schoolId: string, id: string, v: StaffInput): Promise<boolean> {
    const { rows } = await db.query(
      `UPDATE staff_profiles SET name = $3, position = $4, bio = $5, photo_media_id = $6, sort_order = $7, is_visible = $8
        WHERE id = $1 AND school_id = $2 RETURNING id`,
      [id, schoolId, v.name, v.position, v.bio, v.photoMediaId, v.sortOrder, v.isVisible],
    );
    return rows.length > 0;
  },

  async deleteStaff(db: Db, schoolId: string, id: string): Promise<boolean> {
    const { rows } = await db.query('DELETE FROM staff_profiles WHERE id = $1 AND school_id = $2 RETURNING id', [id, schoolId]);
    return rows.length > 0;
  },

  async listAchievements(db: Db, schoolId: string, onlyVisible: boolean): Promise<AchievementRow[]> {
    const { rows } = await db.query<AchievementRow>(
      `SELECT ac.id, ac.title, ac.description, ac.year, ac.level, ac.is_visible AS "isVisible", ${refJson('m')} AS media
         FROM achievements ac LEFT JOIN media m ON m.id = ac.media_id
        WHERE ac.school_id = $1 AND ($2::boolean = false OR ac.is_visible)
        ORDER BY ac.year DESC, ac.title`,
      [schoolId, onlyVisible],
    );
    return rows;
  },

  async insertAchievement(db: Db, schoolId: string, v: AchievementInput): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO achievements (school_id, title, description, year, level, media_id, is_visible)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [schoolId, v.title, v.description, v.year, v.level, v.mediaId, v.isVisible],
    );
    const id = rows[0]?.id;
    if (!id) throw new Error('INSERT achievements tidak mengembalikan baris');
    return id;
  },

  async updateAchievement(db: Db, schoolId: string, id: string, v: AchievementInput): Promise<boolean> {
    const { rows } = await db.query(
      `UPDATE achievements SET title = $3, description = $4, year = $5, level = $6, media_id = $7, is_visible = $8
        WHERE id = $1 AND school_id = $2 RETURNING id`,
      [id, schoolId, v.title, v.description, v.year, v.level, v.mediaId, v.isVisible],
    );
    return rows.length > 0;
  },

  async deleteAchievement(db: Db, schoolId: string, id: string): Promise<boolean> {
    const { rows } = await db.query('DELETE FROM achievements WHERE id = $1 AND school_id = $2 RETURNING id', [id, schoolId]);
    return rows.length > 0;
  },
};
