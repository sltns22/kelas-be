import { addDays, todayInSchool } from '../config/academic.js';
import { inspectImage, writeMedia } from '../modules/site/site.media.js';
import { siteRepository } from '../modules/site/site.repository.js';
import { slugify } from '../modules/site/site.util.js';
import type { Db } from '../shared/db.js';
import { demoImage } from './demo-images.js';

export interface SiteSeedOptions {
  /** Bila diisi, gambar contoh dibuat dan disimpan di sini. Bila kosong, konten tanpa gambar. */
  mediaDir?: string | undefined;
}

const PROFIL = `SD Negeri Demo berdiri sejak 1982 di tengah desa, dikelilingi sawah dan kebun. Kami menerima anak-anak dari tiga dusun di sekitar sekolah.

## Yang kami jaga
- Anak-anak datang dengan senang dan pulang dengan bangga.
- Guru mengenal setiap murid dan keluarganya.
- Sekolah terbuka untuk orang tua dan warga desa.

Kami belajar dari alam sekitar: berkebun, mengamati sawah, dan membuat karya dari bahan yang ada di desa.`;

const VISI_MISI = `## Visi
Mewujudkan murid yang beriman, berakhlak baik, cerdas, dan mencintai desanya.

## Misi
- Menyelenggarakan pembelajaran yang menyenangkan dan bermakna.
- Menumbuhkan kebiasaan membaca, berhitung, dan berkarya.
- Menanamkan sopan santun, kejujuran, dan gotong royong.
- Bekerja sama dengan orang tua dan masyarakat.`;

const PPDB = `Pendaftaran murid baru kelas 1 dibuka setiap awal tahun ajaran.

## Syarat
- Usia 7 tahun pada 1 Juli, atau paling rendah 6 tahun.
- Fotokopi akta kelahiran dan kartu keluarga.
- Pas foto 3x4 sebanyak 2 lembar.

## Cara mendaftar
- Datang ke sekolah pada jam kerja, Senin sampai Sabtu pukul 08.00 sampai 12.00.
- Bawa orang tua atau wali dan berkas di atas.
- Petugas akan membantu mengisi formulir.

Pendaftaran tidak dipungut biaya.`;

interface PostSeed {
  kind: 'berita' | 'pengumuman';
  title: string;
  excerpt: string;
  body: string;
  daysAgo: number | null;
  image: number | null;
}

const POSTS: PostSeed[] = [
  {
    kind: 'pengumuman', title: 'Pendaftaran Murid Baru Tahun Ajaran 2027/2028 Dibuka', daysAgo: 2, image: 3,
    excerpt: 'Sekolah menerima murid baru kelas 1. Pendaftaran gratis dan dibantu petugas.',
    body: 'Pendaftaran murid baru kelas 1 sudah dibuka. Orang tua dapat datang langsung ke sekolah pada jam kerja.\n\n## Yang perlu dibawa\n- Akta kelahiran\n- Kartu keluarga\n- Pas foto 3x4\n\nInformasi lengkap ada di halaman Pendaftaran.',
  },
  {
    kind: 'berita', title: 'Murid Kelas 4 Panen Sayur dari Kebun Sekolah', daysAgo: 6, image: 1,
    excerpt: 'Hasil menanam sejak awal semester dipanen bersama. Sebagian dibagikan ke warga sekitar.',
    body: 'Murid kelas 4 memanen sawi dan bayam dari kebun sekolah. Kegiatan ini bagian dari pelajaran IPAS tentang tumbuhan.\n\nSebagian hasil panen dibagikan kepada warga di sekitar sekolah. Anak-anak belajar menimbang, mencatat, dan berbagi.',
  },
  {
    kind: 'berita', title: 'Lomba Mewarnai Tingkat Gugus, Dua Murid Kami Juara', daysAgo: 12, image: 5,
    excerpt: 'Dua murid kelas 2 membawa pulang piala juara 2 dan harapan 1.',
    body: 'Dalam lomba mewarnai tingkat gugus, dua murid kelas 2 meraih juara 2 dan harapan 1.\n\nTerima kasih kepada guru pendamping dan orang tua yang menemani latihan.',
  },
  {
    kind: 'berita', title: 'Kerja Bakti Bersama Orang Tua Membersihkan Halaman', daysAgo: 20, image: 7,
    excerpt: 'Orang tua, guru, dan murid membersihkan halaman dan menanam pohon peneduh.',
    body: 'Hari Sabtu pagi, orang tua, guru, dan murid kelas atas bergotong royong membersihkan halaman sekolah dan menanam lima pohon peneduh.',
  },
  {
    kind: 'berita', title: 'Rencana Kegiatan Pentas Seni Akhir Semester', daysAgo: null, image: null,
    excerpt: 'Draf: belum diterbitkan.',
    body: 'Draf rencana pentas seni. Belum final.',
  },
];

interface AlbumSeed {
  title: string;
  description: string;
  daysAgo: number;
  hue: number;
  photos: number;
  status: 'draft' | 'published';
}

const ALBUMS: AlbumSeed[] = [
  { title: 'Upacara Hari Kemerdekaan', description: 'Upacara bendera dan lomba tujuh belasan bersama warga desa.', daysAgo: 118, hue: 0, photos: 6, status: 'published' },
  { title: 'Lomba Mewarnai Tingkat Gugus', description: 'Persiapan dan hari perlombaan murid kelas 2.', daysAgo: 12, hue: 35, photos: 5, status: 'published' },
  { title: 'Belajar di Kebun Sekolah', description: 'Menanam, merawat, dan memanen sayur bersama.', daysAgo: 6, hue: 130, photos: 6, status: 'published' },
  { title: 'Latihan Pentas Seni', description: 'Foto latihan. Belum untuk umum.', daysAgo: 1, hue: 270, photos: 3, status: 'draft' },
];

const STAFF = [
  { name: 'Ratna Wulandari, S.Pd.', position: 'Kepala Sekolah', bio: 'Memimpin sekolah sejak 2019. Gemar membaca dan berkebun.' },
  { name: 'Sari Handayani, S.Pd.', position: 'Guru Kelas 4', bio: 'Wali kelas 4A. Mengajar Matematika dan Bahasa Indonesia.' },
  { name: 'Budi Santoso, S.Pd.', position: 'Guru Kelas 5', bio: 'Wali kelas 5A. Mengajar IPAS dan PPKn.' },
  { name: 'Wahyu Pratama, S.Pd.', position: 'Guru Olahraga', bio: 'Melatih senam pagi dan lomba antar kelas.' },
  { name: 'Dewi Anggraini', position: 'Tenaga Administrasi', bio: 'Melayani surat dan berkas sekolah.' },
];

const ACHIEVEMENTS = [
  { title: 'Juara 2 Lomba Mewarnai Tingkat Gugus', description: 'Murid kelas 2.', year: 2026, level: 'Gugus' },
  { title: 'Juara 1 Lomba Cerdas Cermat Tingkat Kecamatan', description: 'Tim kelas 5.', year: 2025, level: 'Kecamatan' },
  { title: 'Sekolah Adiwiyata Tingkat Kabupaten', description: 'Penghargaan kebersihan dan lingkungan.', year: 2025, level: 'Kabupaten' },
];

/** Isi website contoh untuk satu sekolah. Dipakai demo dan pengujian. */
export async function seedSite(db: Db, schoolId: string, adminUserId: string, options: SiteSeedOptions = {}): Promise<void> {
  const today = todayInSchool();
  let imageCount = 0;

  async function addImage(hue: number, alt: string, width = 960, height = 600): Promise<string | null> {
    if (!options.mediaDir) return null;
    const data = demoImage(width, height, hue);
    const info = inspectImage(data);
    if (!info) throw new Error('Gambar contoh tidak valid');
    const id = await siteRepository.insertMedia(db, schoolId, {
      mime: info.mime, sizeBytes: data.length, width: info.width, height: info.height, alt, createdBy: adminUserId,
    });
    await writeMedia(options.mediaDir, schoolId, id, info.mime, data);
    imageCount++;
    return id;
  }

  const hero = await addImage(215, 'Gambar contoh: halaman sekolah. Ganti dengan foto asli sekolah.');
  await siteRepository.saveSettings(db, schoolId, {
    tagline: 'Sekolah ramah anak di tengah desa',
    heroTitle: 'Belajar dengan gembira, tumbuh dengan akhlak baik',
    heroSubtitle: 'SD Negeri Demo mendampingi anak-anak desa belajar, bermain, dan berkarya.',
    heroMediaId: hero,
    address: 'Jl. Desa Sukamaju No. 1, Kecamatan Sukamaju, Kabupaten Contoh',
    phone: '0812-0000-0000',
    whatsapp: '6281200000000',
    email: 'sdn.demo@example.sch.id',
    mapsUrl: 'https://maps.google.com/?q=SD+Negeri+Demo',
    facebookUrl: '',
    instagramUrl: 'https://instagram.com/sdnegeridemo',
    youtubeUrl: '',
    ppdbOpen: true,
    foundedYear: 1982,
  });

  await siteRepository.savePage(db, schoolId, 'profil', 'Profil sekolah', PROFIL);
  await siteRepository.savePage(db, schoolId, 'visi-misi', 'Visi dan misi', VISI_MISI);
  await siteRepository.savePage(db, schoolId, 'ppdb', 'Penerimaan murid baru', PPDB);

  for (const [i, p] of POSTS.entries()) {
    const cover = p.image === null ? null : await addImage(p.image * 45, `Gambar contoh untuk berita: ${p.title}`);
    await siteRepository.insertPost(db, schoolId, slugify(p.title), {
      kind: p.kind, title: p.title, excerpt: p.excerpt, body: p.body, coverMediaId: cover,
      status: p.daysAgo === null ? 'draft' : 'published',
      publishedAt: p.daysAgo === null ? null : `${addDays(today, -p.daysAgo)}T0${i + 1}:00:00.000Z`,
    }, adminUserId);
  }

  for (const a of ALBUMS) {
    const photos: { mediaId: string; caption: string }[] = [];
    for (let n = 0; n < a.photos; n++) {
      const id = await addImage((a.hue + n * 18) % 360, `Gambar contoh: ${a.title}, foto ${n + 1}`);
      if (id) photos.push({ mediaId: id, caption: n === 0 ? a.description : '' });
    }
    const albumId = await siteRepository.insertAlbum(db, schoolId, slugify(a.title), {
      title: a.title, description: a.description, eventDate: addDays(today, -a.daysAgo),
      coverMediaId: photos[0]?.mediaId ?? null, status: a.status,
    }, adminUserId);
    await siteRepository.setAlbumPhotos(db, albumId, photos);
  }

  for (const [i, s] of STAFF.entries()) {
    const photo = await addImage((i * 55 + 20) % 360, `Gambar contoh untuk ${s.name}`, 480, 480);
    await siteRepository.insertStaff(db, schoolId, { name: s.name, position: s.position, bio: s.bio, photoMediaId: photo, sortOrder: i, isVisible: true });
  }

  for (const a of ACHIEVEMENTS) {
    await siteRepository.insertAchievement(db, schoolId, { ...a, mediaId: null, isVisible: true });
  }

  if (options.mediaDir) console.log(`Website contoh siap: ${imageCount} gambar contoh dibuat.`);
}
