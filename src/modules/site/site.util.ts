import type { Db } from '../../shared/db.js';

const MAX_SLUG_LENGTH = 60;

/** "Lomba Mewarnai Tingkat Kecamatan!" -> "lomba-mewarnai-tingkat-kecamatan". */
export function slugify(text: string): string {
  const slug = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, '');
  return slug || 'tanpa-judul';
}

type SlugTable = 'posts' | 'albums';

/** Slug yang belum dipakai di sekolah ini. Bentrok diberi akhiran -2, -3, dan seterusnya. */
export async function uniqueSlug(
  db: Db,
  table: SlugTable,
  schoolId: string,
  title: string,
  excludeId?: string,
): Promise<string> {
  const base = slugify(title);
  // Nama tabel berasal dari tipe SlugTable (bukan input pengguna), jadi aman disisipkan.
  const { rows } = await db.query<{ slug: string }>(
    `SELECT slug FROM ${table}
      WHERE school_id = $1 AND (slug = $2 OR slug LIKE $3) AND ($4::uuid IS NULL OR id <> $4::uuid)`,
    [schoolId, base, `${base}-%`, excludeId ?? null],
  );
  const taken = new Set(rows.map((r) => r.slug));
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n++) {
    const candidate = `${base}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base}-${Date.now()}`;
}
