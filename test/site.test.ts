import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { addDays, todayInSchool } from '../src/config/academic.js';
import { demoImage } from '../src/dev/demo-images.js';
import { resetData, seedDemo, type DemoIds } from '../src/dev/seed-demo.js';
import type { Db } from '../src/shared/db.js';
import { loginAs, realDb, testEnv } from './helpers.js';

let db: Db;
let app: FastifyInstance;
let ids: DemoIds;
const sessions = new Map<string, { cookie: string }>();
const SCHOOL = 'sd-negeri-demo';

async function cookieFor(loginId: string): Promise<string> {
  let session = sessions.get(loginId);
  if (!session) {
    session = await loginAs(app, loginId);
    sessions.set(loginId, session);
  }
  return session.cookie;
}

async function call(loginId: string | null, method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: object) {
  const headers = loginId ? { cookie: await cookieFor(loginId) } : {};
  return app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
}

async function upload(loginId: string, data: Buffer, contentType = 'image/png', alt = 'contoh') {
  return app.inject({
    method: 'POST',
    url: `/api/admin/site/media?alt=${encodeURIComponent(alt)}`,
    headers: { cookie: await cookieFor(loginId), 'content-type': contentType },
    payload: data,
  });
}

const post = (over: Record<string, unknown> = {}) => ({
  kind: 'berita', title: 'Berita Uji', excerpt: 'Ringkas', body: 'Isi berita.', coverMediaId: null, status: 'draft', publishedAt: null, ...over,
});

beforeAll(async () => {
  db = realDb();
  await resetData(db);
  ids = await seedDemo(db);
  app = await buildApp(testEnv, { db });
});

afterAll(async () => {
  await app.close();
  await db.end();
});

describe('website publik: hanya yang terbit', () => {
  it('beranda memuat identitas sekolah, berita, kegiatan, dan prestasi', async () => {
    const res = await call(null, 'GET', `/api/public/schools/${SCHOOL}/home`);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.school.name).toBe('SD Negeri Demo');
    expect(body.settings.ppdbOpen).toBe(true);
    expect(body.posts.length).toBeGreaterThan(0);
    expect(body.albums.length).toBeGreaterThan(0);
    expect(res.headers['cache-control']).toContain('public');
  });

  it('beranda memuat angka agregat yang sesuai data, tanpa nama, dan tidak tercampur sekolah lain', async () => {
    const res = await call(null, 'GET', `/api/public/schools/${SCHOOL}/home`);
    const body = res.json();
    // Seed: 14 murid aktif (4A dan 5A), 5 guru tampil, 3 prestasi, 3 album terbit (1 draf), 4 berita terbit (1 draf).
    expect(body.stats).toEqual({ students: 14, staff: 5, achievements: 3, albums: 3, posts: 4 });
    expect(body.settings.foundedYear).toBe(1982);
    for (const name of ['Adi Nugroho', 'Dewi Lestari', 'Siswa Sekolah Lain']) expect(res.body).not.toContain(name);
    expect(res.body).not.toMatch(/"nis"|full_name|fullName/);

    const other = (await call(null, 'GET', '/api/public/schools/sd-lain/home')).json();
    // Sekolah lain punya 1 murid aktif dan belum punya konten website.
    expect(other.stats).toEqual({ students: 1, staff: 0, achievements: 0, albums: 0, posts: 0 });
    expect(other.settings.foundedYear).toBeNull();
  });

  it('murid nonaktif tidak ikut dihitung', async () => {
    const before = (await call(null, 'GET', `/api/public/schools/${SCHOOL}/home`)).json().stats.students;
    const [first] = ids.students5A;
    await db.query('UPDATE students SET is_active = false WHERE id = $1', [first]);
    try {
      const after = (await call(null, 'GET', `/api/public/schools/${SCHOOL}/home`)).json().stats.students;
      expect(after).toBe(before - 1);
    } finally {
      await db.query('UPDATE students SET is_active = true WHERE id = $1', [first]);
    }
  });

  it('draf tidak muncul di daftar maupun lewat alamatnya', async () => {
    const list = (await call(null, 'GET', `/api/public/schools/${SCHOOL}/posts?pageSize=30`)).json() as { items: { title: string; slug: string }[]; total: number };
    expect(list.items.map((p) => p.title)).not.toContain('Rencana Kegiatan Pentas Seni Akhir Semester');
    expect(list.total).toBe(4);
    const draftSlug = 'rencana-kegiatan-pentas-seni-akhir-semester';
    expect((await call(null, 'GET', `/api/public/schools/${SCHOOL}/posts/${draftSlug}`)).statusCode).toBe(404);
    const albums = (await call(null, 'GET', `/api/public/schools/${SCHOOL}/albums`)).json() as { items: { title: string }[] };
    expect(albums.items.map((a) => a.title)).not.toContain('Latihan Pentas Seni');
    expect((await call(null, 'GET', `/api/public/schools/${SCHOOL}/albums/latihan-pentas-seni`)).statusCode).toBe(404);
  });

  it('berita diurutkan terbaru dulu, bisa disaring jenisnya, dan berhalaman', async () => {
    const all = (await call(null, 'GET', `/api/public/schools/${SCHOOL}/posts?pageSize=30`)).json() as { items: { publishedAt: string }[] };
    const dates = all.items.map((p) => p.publishedAt);
    expect([...dates].sort().reverse()).toEqual(dates);
    const ann = (await call(null, 'GET', `/api/public/schools/${SCHOOL}/posts?kind=pengumuman`)).json() as { items: { kind: string }[] };
    expect(ann.items.every((p) => p.kind === 'pengumuman')).toBe(true);
    const page2 = (await call(null, 'GET', `/api/public/schools/${SCHOOL}/posts?pageSize=2&page=2`)).json() as { items: unknown[]; total: number };
    expect(page2.items).toHaveLength(2);
    expect(page2.total).toBe(4);
  });

  it('sekolah tidak dikenal dan parameter aneh ditolak dengan rapi', async () => {
    expect((await call(null, 'GET', '/api/public/schools/tidak-ada/home')).statusCode).toBe(404);
    expect((await call(null, 'GET', `/api/public/schools/${SCHOOL}/posts?pageSize=9999`)).statusCode).toBe(400);
    expect((await call(null, 'GET', `/api/public/schools/${SCHOOL}/pages/rahasia`)).statusCode).toBe(400);
  });

  it('halaman tetap tersedia, dan data pribadi tidak ikut keluar', async () => {
    const page = await call(null, 'GET', `/api/public/schools/${SCHOOL}/pages/profil`);
    expect(page.statusCode).toBe(200);
    expect(page.json().body).toContain('SD Negeri Demo');
    const staff = await call(null, 'GET', `/api/public/schools/${SCHOOL}/staff`);
    expect(staff.body).not.toMatch(/login|password|created_by|school_id|user/i);
    const home = await call(null, 'GET', `/api/public/schools/${SCHOOL}/home`);
    expect(home.body).not.toMatch(/schoolId|createdBy|passwordHash/);
  });

  it('sekolah lain tidak melihat konten sekolah ini', async () => {
    const res = await call(null, 'GET', '/api/public/schools/sd-lain/posts');
    expect(res.statusCode).toBe(200);
    expect(res.json().total).toBe(0);
  });
});

describe('izin mengelola website', () => {
  it('hanya admin dan kepala sekolah', async () => {
    expect((await call('admin', 'GET', '/api/admin/site/posts')).statusCode).toBe(200);
    expect((await call('kepsek', 'GET', '/api/admin/site/posts')).statusCode).toBe(200);
    for (const who of ['guru1', 'ortu1', 'siswa1', 'guru-b']) {
      expect((await call(who, 'GET', '/api/admin/site/posts')).statusCode).toBe(403);
    }
    expect((await call(null, 'GET', '/api/admin/site/posts')).statusCode).toBe(401);
    expect((await call('guru1', 'POST', '/api/admin/site/posts', post())).statusCode).toBe(403);
  });
});

describe('berita: draf, terbit, dan jadwal', () => {
  let postId = '';

  it('draf yang baru dibuat belum terlihat umum', async () => {
    const created = await call('admin', 'POST', '/api/admin/site/posts', post({ title: 'Kunjungan ke Perpustakaan Desa' }));
    expect(created.statusCode).toBe(201);
    postId = created.json().id;
    expect(created.json().slug).toBe('kunjungan-ke-perpustakaan-desa');
    expect((await call(null, 'GET', `/api/public/schools/${SCHOOL}/posts/kunjungan-ke-perpustakaan-desa`)).statusCode).toBe(404);
  });

  it('setelah diterbitkan terlihat, setelah dijadikan draf hilang lagi', async () => {
    const publish = await call('admin', 'PUT', `/api/admin/site/posts/${postId}`, post({ title: 'Kunjungan ke Perpustakaan Desa', status: 'published' }));
    expect(publish.statusCode).toBe(200);
    const seen = await call(null, 'GET', `/api/public/schools/${SCHOOL}/posts/kunjungan-ke-perpustakaan-desa`);
    expect(seen.statusCode).toBe(200);
    expect(seen.json().publishedAt).not.toBeNull();

    await call('admin', 'PUT', `/api/admin/site/posts/${postId}`, post({ title: 'Kunjungan ke Perpustakaan Desa', status: 'draft' }));
    expect((await call(null, 'GET', `/api/public/schools/${SCHOOL}/posts/kunjungan-ke-perpustakaan-desa`)).statusCode).toBe(404);
  });

  it('alamat tidak berubah bila judul sama, dan judul kembar diberi nomor', async () => {
    const twin = await call('admin', 'POST', '/api/admin/site/posts', post({ title: 'Kunjungan ke Perpustakaan Desa' }));
    expect(twin.json().slug).toBe('kunjungan-ke-perpustakaan-desa-2');
    const again = (await call('admin', 'GET', `/api/admin/site/posts/${postId}`)).json();
    expect(again.slug).toBe('kunjungan-ke-perpustakaan-desa');
  });

  it('tanggal terbit di masa depan menjadwalkan: belum tampil sekarang', async () => {
    const future = `${addDays(todayInSchool(), 30)}T01:00:00.000Z`;
    const created = await call('admin', 'POST', '/api/admin/site/posts', post({ title: 'Acara Bulan Depan', status: 'published', publishedAt: future }));
    expect(created.statusCode).toBe(201);
    expect((await call(null, 'GET', `/api/public/schools/${SCHOOL}/posts/acara-bulan-depan`)).statusCode).toBe(404);
    const list = (await call(null, 'GET', `/api/public/schools/${SCHOOL}/posts?pageSize=30`)).json() as { items: { slug: string }[] };
    expect(list.items.map((p) => p.slug)).not.toContain('acara-bulan-depan');
  });

  it('input yang tidak valid ditolak', async () => {
    expect((await call('admin', 'POST', '/api/admin/site/posts', post({ title: '' }))).statusCode).toBe(400);
    expect((await call('admin', 'POST', '/api/admin/site/posts', post({ kind: 'iklan' }))).statusCode).toBe(400);
    expect((await call('admin', 'POST', '/api/admin/site/posts', post({ body: 'x'.repeat(20_001) }))).statusCode).toBe(400);
  });

  it('judul berisi HTML disimpan apa adanya sebagai teks, tidak dijalankan di API', async () => {
    const created = await call('admin', 'POST', '/api/admin/site/posts', post({ title: '<script>alert(1)</script> Judul', status: 'published' }));
    expect(created.statusCode).toBe(201);
    expect(created.json().slug).toBe('script-alert-1-script-judul');
    const res = await call(null, 'GET', `/api/public/schools/${SCHOOL}/posts/${created.json().slug}`);
    expect(res.headers['content-type']).toContain('application/json');
  });
});

describe('sekolah lain tidak bisa disentuh', () => {
  it('konten dan gambar sekolah lain tidak terbaca, diubah, atau dipakai admin sekolah ini', async () => {
    const other = await db.query<{ id: string }>(
      `INSERT INTO posts (school_id, slug, kind, title, status, published_at) VALUES ($1, 'milik-b', 'berita', 'Milik B', 'published', now()) RETURNING id`,
      [ids.schoolB],
    );
    const otherPost = other.rows[0]?.id ?? '';
    const media = await db.query<{ id: string }>(
      `INSERT INTO media (school_id, mime, size_bytes, width, height) VALUES ($1, 'image/png', 10, 10, 10) RETURNING id`,
      [ids.schoolB],
    );
    const otherMedia = media.rows[0]?.id ?? '';

    expect((await call('admin', 'GET', `/api/admin/site/posts/${otherPost}`)).statusCode).toBe(404);
    expect((await call('admin', 'PUT', `/api/admin/site/posts/${otherPost}`, post())).statusCode).toBe(404);
    expect((await call('admin', 'DELETE', `/api/admin/site/posts/${otherPost}`)).statusCode).toBe(404);
    expect((await call('admin', 'DELETE', `/api/admin/site/media/${otherMedia}`)).statusCode).toBe(404);
    expect((await call('admin', 'GET', `/api/admin/site/media/${otherMedia}/file`)).statusCode).toBe(404);

    const cover = await call('admin', 'POST', '/api/admin/site/posts', post({ coverMediaId: otherMedia }));
    expect(cover.statusCode).toBe(400);
    expect(cover.json().error.code).toBe('INVALID_MEDIA');
    const hero = await call('admin', 'GET', '/api/admin/site/settings');
    const saved = await call('admin', 'PUT', '/api/admin/site/settings', { ...hero.json(), heroMediaId: otherMedia });
    expect(saved.statusCode).toBe(400);
  });
});

describe('unggah gambar', () => {
  const png = demoImage(64, 48, 200);

  it('gambar valid diterima dan ukurannya dibaca dari isinya', async () => {
    const res = await upload('admin', png, 'image/png', 'Anak-anak menanam');
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ width: 64, height: 48, alt: 'Anak-anak menanam' });
  });

  it('berkas yang bukan gambar ditolak walau mengaku PNG', async () => {
    const res = await upload('admin', Buffer.from('<html><script>alert(1)</script></html>'), 'image/png');
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('INVALID_IMAGE');
  });

  it('jenis isi yang tidak diizinkan dan berkas terlalu besar ditolak', async () => {
    const svg = await upload('admin', Buffer.from('<svg></svg>'), 'image/svg+xml');
    expect([400, 415]).toContain(svg.statusCode);
    const huge = await upload('admin', Buffer.concat([png, Buffer.alloc(4 * 1024 * 1024)]), 'image/png');
    expect(huge.statusCode).toBe(413);
  });

  it('hanya yang berizin boleh mengunggah', async () => {
    expect((await upload('guru1', png)).statusCode).toBe(403);
    expect((await upload('ortu1', png)).statusCode).toBe(403);
  });

  it('gambar yang belum dipakai konten terbit tidak bisa dilihat umum, admin tetap bisa', async () => {
    const id = (await upload('admin', png)).json().id as string;
    expect((await call(null, 'GET', `/api/public/media/${id}`)).statusCode).toBe(404);
    expect((await call('guru1', 'GET', `/api/admin/site/media/${id}/file`)).statusCode).toBe(403);
    const preview = await call('admin', 'GET', `/api/admin/site/media/${id}/file`);
    expect(preview.statusCode).toBe(200);
    expect(preview.headers['content-type']).toBe('image/png');
    expect(preview.headers['cache-control']).toContain('private');
  });

  it('gambar sampul berita terbit menjadi umum, dan tertutup lagi saat berita jadi draf', async () => {
    const id = (await upload('admin', png)).json().id as string;
    const created = await call('admin', 'POST', '/api/admin/site/posts', post({ title: 'Berita Bergambar', status: 'published', coverMediaId: id }));
    const postId = created.json().id as string;

    const open = await call(null, 'GET', `/api/public/media/${id}`);
    expect(open.statusCode).toBe(200);
    expect(open.headers['content-type']).toBe('image/png');
    expect(open.headers['cache-control']).toContain('public');
    expect(open.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(open.headers['x-content-type-options']).toBe('nosniff');
    expect(Buffer.compare(open.rawPayload, png)).toBe(0);

    await call('admin', 'PUT', `/api/admin/site/posts/${postId}`, post({ title: 'Berita Bergambar', status: 'draft', coverMediaId: id }));
    expect((await call(null, 'GET', `/api/public/media/${id}`)).statusCode).toBe(404);
  });

  it('foto album: terlihat hanya bila album terbit; urutan terjaga; foto ganda ditolak', async () => {
    const a = (await upload('admin', demoImage(30, 20, 10))).json().id as string;
    const b = (await upload('admin', demoImage(30, 20, 80))).json().id as string;
    const album = await call('admin', 'POST', '/api/admin/site/albums', {
      title: 'Album Uji', description: 'Uji', eventDate: addDays(todayInSchool(), -3), coverMediaId: a, status: 'draft',
    });
    const albumId = album.json().id as string;
    const slug = album.json().slug as string;

    const dup = await call('admin', 'PUT', `/api/admin/site/albums/${albumId}/photos`, { photos: [{ mediaId: a, caption: '' }, { mediaId: a, caption: '' }] });
    expect(dup.statusCode).toBe(400);

    const set = await call('admin', 'PUT', `/api/admin/site/albums/${albumId}/photos`, { photos: [{ mediaId: b, caption: 'Kedua' }, { mediaId: a, caption: 'Pertama' }] });
    expect(set.statusCode).toBe(200);
    const detail = (await call('admin', 'GET', `/api/admin/site/albums/${albumId}`)).json();
    expect(detail.photos.map((p: { caption: string }) => p.caption)).toEqual(['Kedua', 'Pertama']);
    expect(detail.photoCount).toBe(2);

    expect((await call(null, 'GET', `/api/public/media/${a}`)).statusCode).toBe(404);
    expect((await call(null, 'GET', `/api/public/schools/${SCHOOL}/albums/${slug}`)).statusCode).toBe(404);

    await call('admin', 'PUT', `/api/admin/site/albums/${albumId}`, {
      title: 'Album Uji', description: 'Uji', eventDate: addDays(todayInSchool(), -3), coverMediaId: a, status: 'published',
    });
    expect((await call(null, 'GET', `/api/public/media/${a}`)).statusCode).toBe(200);
    expect((await call(null, 'GET', `/api/public/media/${b}`)).statusCode).toBe(200);
    const pub = (await call(null, 'GET', `/api/public/schools/${SCHOOL}/albums/${slug}`)).json();
    expect(pub.photos.map((p: { caption: string }) => p.caption)).toEqual(['Kedua', 'Pertama']);
  });

  it('menghapus gambar melepasnya dari konten tanpa merusak konten', async () => {
    const id = (await upload('admin', png)).json().id as string;
    const created = await call('admin', 'POST', '/api/admin/site/posts', post({ title: 'Akan Kehilangan Gambar', status: 'published', coverMediaId: id }));
    expect((await call('admin', 'DELETE', `/api/admin/site/media/${id}`)).statusCode).toBe(200);
    const res = await call(null, 'GET', `/api/public/schools/${SCHOOL}/posts/${created.json().slug}`);
    expect(res.statusCode).toBe(200);
    expect(res.json().cover).toBeNull();
    expect((await call(null, 'GET', `/api/public/media/${id}`)).statusCode).toBe(404);
  });

  it('alamat gambar yang bukan UUID ditolak', async () => {
    expect((await call(null, 'GET', '/api/public/media/..%2F..%2Fetc%2Fpasswd')).statusCode).toBe(400);
  });
});

describe('pengaturan dan halaman', () => {
  it('alamat tautan berbahaya ditolak', async () => {
    const current = (await call('admin', 'GET', '/api/admin/site/settings')).json();
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'ftp://x.test', 'bukan url']) {
      const res = await call('admin', 'PUT', '/api/admin/site/settings', { ...current, instagramUrl: bad });
      expect(res.statusCode).toBe(400);
    }
    const bad = await call('admin', 'PUT', '/api/admin/site/settings', { ...current, email: 'bukan-email' });
    expect(bad.statusCode).toBe(400);
  });

  it('pengaturan dan halaman tersimpan, lalu tampil di website', async () => {
    const current = (await call('admin', 'GET', '/api/admin/site/settings')).json();
    const saved = await call('admin', 'PUT', '/api/admin/site/settings', { ...current, tagline: 'Tagline Baru', ppdbOpen: false });
    expect(saved.statusCode).toBe(200);
    const home = (await call(null, 'GET', `/api/public/schools/${SCHOOL}`)).json();
    expect(home.settings.tagline).toBe('Tagline Baru');
    expect(home.settings.ppdbOpen).toBe(false);

    const page = await call('admin', 'PUT', '/api/admin/site/pages/profil', { title: 'Profil Baru', body: 'Isi baru.' });
    expect(page.statusCode).toBe(200);
    expect((await call(null, 'GET', `/api/public/schools/${SCHOOL}/pages/profil`)).json()).toMatchObject({ title: 'Profil Baru', body: 'Isi baru.' });
    expect((await call('admin', 'PUT', '/api/admin/site/pages/rahasia', { title: 'x', body: 'y' })).statusCode).toBe(400);
  });

  it('tahun berdiri opsional, dibatasi 1800 sampai 2100, dan tampil di website', async () => {
    const current = (await call('admin', 'GET', '/api/admin/site/settings')).json();
    expect(current.foundedYear).toBe(1982);
    for (const bad of [1799, 2101, 1990.5, '1982']) {
      expect((await call('admin', 'PUT', '/api/admin/site/settings', { ...current, foundedYear: bad })).statusCode).toBe(400);
    }
    const cleared = await call('admin', 'PUT', '/api/admin/site/settings', { ...current, foundedYear: null });
    expect(cleared.statusCode).toBe(200);
    expect(cleared.json().foundedYear).toBeNull();
    expect((await call(null, 'GET', `/api/public/schools/${SCHOOL}`)).json().settings.foundedYear).toBeNull();

    // Klien lama yang belum mengirim kolom ini: dianggap kosong, bukan galat.
    const withoutYear = { ...current };
    delete withoutYear.foundedYear;
    expect((await call('admin', 'PUT', '/api/admin/site/settings', withoutYear)).json().foundedYear).toBeNull();

    const saved = await call('admin', 'PUT', '/api/admin/site/settings', { ...current, foundedYear: 1975 });
    expect(saved.json().foundedYear).toBe(1975);
    expect((await call(null, 'GET', `/api/public/schools/${SCHOOL}`)).json().settings.foundedYear).toBe(1975);
    await call('admin', 'PUT', '/api/admin/site/settings', current);
  });

  it('guru dan prestasi yang disembunyikan tidak tampil umum', async () => {
    const created = await call('admin', 'POST', '/api/admin/site/staff', { name: 'Guru Tersembunyi', position: 'Guru', bio: '', photoMediaId: null, sortOrder: 99, isVisible: false });
    expect(created.statusCode).toBe(201);
    const pub = (await call(null, 'GET', `/api/public/schools/${SCHOOL}/staff`)).json() as { name: string }[];
    expect(pub.map((s) => s.name)).not.toContain('Guru Tersembunyi');
    const admin = (await call('admin', 'GET', '/api/admin/site/staff')).json() as { name: string }[];
    expect(admin.map((s) => s.name)).toContain('Guru Tersembunyi');

    const ach = await call('admin', 'POST', '/api/admin/site/achievements', { title: 'Prestasi Rahasia', description: '', year: 2026, level: '', mediaId: null, isVisible: false });
    expect(ach.statusCode).toBe(201);
    const pubAch = (await call(null, 'GET', `/api/public/schools/${SCHOOL}/achievements`)).json() as { title: string }[];
    expect(pubAch.map((a) => a.title)).not.toContain('Prestasi Rahasia');
    expect((await call('admin', 'POST', '/api/admin/site/achievements', { title: 'X', description: '', year: 1800, level: '', mediaId: null, isVisible: true })).statusCode).toBe(400);
  });
});

describe('batas laju dan server website', () => {
  const KEY = 'k'.repeat(40);
  const url = `/api/public/schools/${SCHOOL}/staff`;

  async function burst(headers: Record<string, string>, count: number): Promise<number[]> {
    const withKey = await buildApp({ ...testEnv, INTERNAL_API_KEY: KEY }, { db });
    const codes: number[] = [];
    for (let i = 0; i < count; i++) codes.push((await withKey.inject({ method: 'GET', url, headers })).statusCode);
    await withKey.close();
    return codes;
  }

  it('tanpa kunci internal, pengunjung dibatasi', async () => {
    const codes = await burst({}, 650);
    expect(codes.slice(0, 600).every((c) => c === 200)).toBe(true);
    expect(codes.slice(600).some((c) => c === 429)).toBe(true);
  });

  it('dengan kunci internal yang benar, tidak dibatasi', async () => {
    const codes = await burst({ 'x-internal-key': KEY }, 650);
    expect(codes.every((c) => c === 200)).toBe(true);
  });

  it('kunci yang salah tidak memberi pengecualian', async () => {
    const codes = await burst({ 'x-internal-key': 'x'.repeat(40) }, 650);
    expect(codes.some((c) => c === 429)).toBe(true);
  });
});

describe('jejak audit', () => {
  it('perubahan website tercatat', async () => {
    const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM audit_logs WHERE action LIKE 'site.%'");
    expect(rows[0]?.n).toBeGreaterThan(5);
  });
});
