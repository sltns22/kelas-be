import { z } from 'zod';
import type { AchievementRow, AlbumSummary, PostSummary, StaffRow } from './site.repository.js';
import { mediaRefSchema, postKindSchema, publishStatusSchema } from './site.schemas.js';

export const postSummarySchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  kind: postKindSchema,
  title: z.string(),
  excerpt: z.string(),
  status: publishStatusSchema,
  publishedAt: z.string().nullable(),
  updatedAt: z.string(),
  cover: mediaRefSchema.nullable(),
});

export const postDetailSchema = postSummarySchema.extend({
  body: z.string(),
  coverMediaId: z.uuid().nullable(),
});

export const albumSummarySchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  eventDate: z.string(),
  status: publishStatusSchema,
  photoCount: z.number().int(),
  cover: mediaRefSchema.nullable(),
});

export const albumPhotoSchema = z.object({ media: mediaRefSchema, caption: z.string() });

export const staffSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  position: z.string(),
  bio: z.string(),
  sortOrder: z.number().int(),
  isVisible: z.boolean(),
  photo: mediaRefSchema.nullable(),
});

export const achievementSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  description: z.string(),
  year: z.number().int(),
  level: z.string(),
  isVisible: z.boolean(),
  media: mediaRefSchema.nullable(),
});

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

export function postDto(p: PostSummary) {
  return { ...p, publishedAt: iso(p.publishedAt), updatedAt: p.updatedAt.toISOString() };
}

export function albumDto(a: AlbumSummary) {
  return a;
}

export function staffDto(s: StaffRow) {
  return s;
}

export function achievementDto(a: AchievementRow) {
  return a;
}
