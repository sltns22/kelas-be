import { z } from 'zod';

const httpUrl = z
  .string()
  .trim()
  .max(300)
  .refine((v) => {
    if (v === '') return true;
    try {
      const u = new URL(v);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Alamat harus diawali http:// atau https://');

const optionalEmail = z
  .string()
  .trim()
  .max(120)
  .refine((v) => v === '' || z.email().safeParse(v).success, 'Alamat email tidak valid');

export const mediaRefSchema = z.object({
  id: z.uuid(),
  alt: z.string(),
  width: z.number().int(),
  height: z.number().int(),
});
export type MediaRef = z.infer<typeof mediaRefSchema>;

export const SITE_PAGE_SLUGS = ['profil', 'visi-misi', 'ppdb'] as const;
export const pageSlugSchema = z.enum(SITE_PAGE_SLUGS);

export const PAGE_TITLES: Record<(typeof SITE_PAGE_SLUGS)[number], string> = {
  profil: 'Profil sekolah',
  'visi-misi': 'Visi dan misi',
  ppdb: 'Penerimaan murid baru',
};

export const settingsInputSchema = z.object({
  tagline: z.string().trim().max(160),
  heroTitle: z.string().trim().max(120),
  heroSubtitle: z.string().trim().max(300),
  heroMediaId: z.uuid().nullable(),
  address: z.string().trim().max(300),
  phone: z.string().trim().max(30),
  whatsapp: z.string().trim().max(30),
  email: optionalEmail,
  mapsUrl: httpUrl,
  facebookUrl: httpUrl,
  instagramUrl: httpUrl,
  youtubeUrl: httpUrl,
  ppdbOpen: z.boolean(),
  /** Tahun berdiri sekolah, opsional. Kosong berarti tidak ditampilkan. */
  foundedYear: z.number().int().min(1800).max(2100).nullable().default(null),
});
export type SettingsInput = z.infer<typeof settingsInputSchema>;

export const pageInputSchema = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().max(20_000),
});

export const postKindSchema = z.enum(['berita', 'pengumuman']);
export const publishStatusSchema = z.enum(['draft', 'published']);

export const postInputSchema = z.object({
  kind: postKindSchema,
  title: z.string().trim().min(1).max(150),
  excerpt: z.string().trim().max(300),
  body: z.string().max(20_000),
  coverMediaId: z.uuid().nullable(),
  status: publishStatusSchema,
  /** Kosong berarti sekarang. Tanggal masa depan menjadwalkan penayangan. */
  publishedAt: z.iso.datetime().nullable().default(null),
});
export type PostInput = z.infer<typeof postInputSchema>;

export const albumInputSchema = z.object({
  title: z.string().trim().min(1).max(150),
  description: z.string().trim().max(1000),
  eventDate: z.iso.date(),
  coverMediaId: z.uuid().nullable(),
  status: publishStatusSchema,
});
export type AlbumInput = z.infer<typeof albumInputSchema>;

export const MAX_ALBUM_PHOTOS = 60;
export const albumPhotosInputSchema = z.object({
  photos: z
    .array(z.object({ mediaId: z.uuid(), caption: z.string().trim().max(200) }))
    .max(MAX_ALBUM_PHOTOS),
});

export const staffInputSchema = z.object({
  name: z.string().trim().min(1).max(100),
  position: z.string().trim().min(1).max(100),
  bio: z.string().trim().max(600),
  photoMediaId: z.uuid().nullable(),
  sortOrder: z.number().int().min(0).max(999),
  isVisible: z.boolean(),
});
export type StaffInput = z.infer<typeof staffInputSchema>;

export const achievementInputSchema = z.object({
  title: z.string().trim().min(1).max(150),
  description: z.string().trim().max(600),
  year: z.number().int().min(1990).max(2100),
  level: z.string().trim().max(60),
  mediaId: z.uuid().nullable(),
  isVisible: z.boolean(),
});
export type AchievementInput = z.infer<typeof achievementInputSchema>;
