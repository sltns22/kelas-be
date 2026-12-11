# Panduan Demo KELAS

Demo memakai data tiruan. Jangan memasukkan data siswa asli.

## 1. Menyalakan (di laptop pengembang)

Butuh: Node 22 atau lebih baru, Docker.

```
# Terminal 1: database dan API
cd kelas-backend
docker compose -f deploy/compose.dev.yml up -d
npm ci
npm run migrate
npm run seed        # mengisi data demo (menghapus data lama di database dev)
npm run dev         # API di http://127.0.0.1:3000

# Terminal 2: tampilan
cd kelas-frontend
npm ci
npm run dev         # buka http://localhost:5173
```

## 2. Menyalakan seperti di server sekolah (satu alamat lewat Caddy)

```
cd kelas-frontend && npm ci && npm run build
cd ../kelas-backend
docker build -t kelas-api:demo .
```

Buat `kelas-backend/.env.staging` (tidak ikut git):

```
APP_ENV=staging
DB_NAME=kelas_staging
POSTGRES_PASSWORD=<acak, panjang>
SESSION_SECRET=<acak, minimal 32 karakter>
KELAS_IMAGE=kelas-api:demo
SITE_ADDRESS=:80
COOKIE_SECURE=false
```

Lalu:

```
docker compose -p kelas-staging --env-file .env.staging -f deploy/compose.server.yml up -d
docker compose -p kelas-staging --env-file .env.staging -f deploy/compose.server.yml run --rm migrate
docker compose -p kelas-staging --env-file .env.staging -f deploy/compose.server.yml run --rm seed
```

Buka `http://<alamat-komputer>/`. `COOKIE_SECURE=false` hanya untuk HTTP di jaringan sekolah. Dengan HTTPS dan domain, hapus baris itu.

## 3. Akun demo

Kata sandi semua akun: `demo12345`

| ID | Peran | Dipakai untuk |
|---|---|---|
| `admin` | Admin sekolah | Kelola akun, kelas, siswa, wali, guru mengajar, jadwal, impor |
| `kepsek` | Kepala sekolah | Rekap kehadiran, pengumuman, terbitkan rapor, lihat izin |
| `guru1` | Wali kelas 4A | Absensi, nilai, tugas, putuskan izin, catatan dan terbit rapor |
| `guru2` | Wali kelas 5A | Nilai IPAS dan PPKn (4A); tidak bisa mengubah kelas 4A di luar itu |
| `ortu1` | Orang tua | 2 anak di kelas 4A (Adi, Bunga) |
| `ortu2` | Orang tua | 1 anak di 4A (Cahyo), punya satu pengajuan izin menunggu |
| `ortu3` | Orang tua | 1 anak di 5A (tidak melihat data 4A) |
| `siswa1` | Siswa | Dewi Lestari, kelas 4A |
| `guru-b` | Guru sekolah lain | Bukti data antar sekolah terpisah |

## 4. Alur demo yang disarankan (sekitar 15 menit)

1. **Guru** (`guru1`): Beranda menampilkan kehadiran hari ini dan pengajuan izin yang menunggu. Buka Absensi, ubah dua siswa jadi Sakit dan Alpa, Simpan.
2. **Guru**: buka Izin, setujui pengajuan Cahyo. Absensi Cahyo terisi otomatis untuk tanggal izinnya.
3. **Guru**: buka Nilai, pilih Bahasa Indonesia, isi Harian, UTS, UAS satu siswa. Nilai akhir terhitung. Kosongkan satu kolom: "belum lengkap" (kosong bukan nol).
4. **Guru**: buka Tugas, buat PR baru. Buka PR Pecahan, beri nilai dan umpan balik.
5. **Wali kelas**: buka Rapor, kelas 4A, buka rapor satu siswa, tulis catatan. Terbitkan rapor kelas.
6. **Orang tua** (`ortu1`, di HP): Beranda menunjukkan tugas yang belum dikumpulkan per anak. Buka anak, kumpulkan tugas, lihat kehadiran. Ajukan sakit di menu Izin. Lihat Jadwal dan Rapor, lalu cetak.
7. **Orang tua lain** (`ortu3`): tidak bisa melihat anak kelas 4A.
8. **Kepala sekolah** (`kepsek`): buat pengumuman, bagikan lewat WhatsApp.
9. **Admin** (`admin`): Kelola, tab Pengguna: buat akun guru baru (kata sandi sementara ditampilkan sekali). Masuk dengan akun itu: ia wajib mengganti kata sandi. Tab Impor siswa: unggah CSV, periksa, impor. Tab Siswa dan wali: hubungkan akun orang tua ke siswa. Tab Guru mengajar: tugaskan guru. Menu Jadwal: tambah jam pelajaran.
10. (Opsional) `guru-b`: hanya melihat kelas sekolahnya sendiri.

Template rapor: sekolah demo memakai template A (Kurikulum Merdeka). Untuk template B (angka dan predikat):

```
UPDATE schools SET report_template = 'B' WHERE name = 'SD Negeri Demo';
```

## 5. Pasang di HP (PWA)

Buka alamat server di Chrome Android lalu pilih "Pasang aplikasi" atau "Tambahkan ke layar utama". Di iPhone: Safari, tombol Bagikan, "Tambah ke Layar Utama". Pemasangan butuh HTTPS atau `localhost`. Saat tidak ada koneksi, tampil halaman offline. Data nilai dan rapor tidak disimpan di perangkat.

## 6. Backup dan pulihkan (server Linux)

```
deploy/backup.sh kelas-staging .env.staging /srv/kelas-backups
deploy/restore.sh kelas-staging .env.staging /srv/kelas-backups/kelas-AAAAMMDD-JJMMDD.dump
```

Salin folder backup ke flashdisk atau cloud. Uji pemulihan di staging tiap bulan.

## 7. Pengujian

```
cd kelas-backend && npm test       # 58 tes, memakai PostgreSQL asli (database kelas_test)
cd kelas-frontend && npm run e2e   # 25 langkah di browser Edge; API dan Vite harus jalan
```

Setelah `npm run e2e`, jalankan `npm run seed` di `kelas-backend` untuk memulihkan data demo.

## 8. Yang belum ada

- Modul ujian, keuangan, BK/UKS, perpustakaan, inventaris, surat dan administrasi, pesan antar pengguna
- Login dua langkah (MFA) untuk admin
- Notifikasi WhatsApp otomatis (sekarang tombol bagikan manual)
- Unggah berkas pada tugas (sekarang teks)
- Absensi lewat kartu (IoT)
- Pengujian di HP Android murah dan jaringan lambat, serta tinjauan keamanan oleh pihak independen
- Dasbor orang tua belum menampilkan notifikasi dorong (push)

## 9. Website sekolah

Tiga bagian, satu data:

| Bagian | Alamat uji | Fungsi |
|---|---|---|
| Website publik (`kelas-web`) | http://localhost:4321 | Dibaca siapa saja. Berita, kegiatan, guru, prestasi, pendaftaran, kontak. |
| Aplikasi KELAS | http://localhost:5173 | Perlu login. Menu "Situs web" untuk admin dan kepala sekolah. |
| API | http://127.0.0.1:3000 | Dipakai keduanya. |

Menyalakan website (setelah API dan database jalan, dan `npm run seed` sudah dijalankan):

```
cd kelas-web
npm ci
npm run dev        # http://localhost:4321
```

Alur demo website (5 menit):

1. Buka website di HP. Lihat beranda, berita, kegiatan, dan buka satu foto.
2. Masuk ke aplikasi sebagai `admin`. Buka Situs web, lalu Berita, dan tulis berita baru.
3. Pasang foto sampul (foto diperkecil otomatis), lalu tekan Terbitkan.
4. Muat ulang website. Berita baru tampil di beranda dalam sekitar satu menit.
5. Ubah berita jadi draf. Berita hilang dari website.
6. Buka Kegiatan, buat album, unggah beberapa foto, atur urutannya, terbitkan.

Aturan penting untuk isi nyata:
- Pastikan orang tua mengizinkan foto anak tampil di internet.
- Jangan menulis nama lengkap anak tanpa izin.
- Foto contoh di demo hanya gradasi warna.

### Dua alamat di server sekolah

```
sdnegeri1desa.sch.id         -> website publik
kelas.sdnegeri1desa.sch.id   -> aplikasi KELAS
```

Di berkas `.env.production` (tidak ikut git), selain isi lama, tambahkan:

```
KELAS_WEB_IMAGE=kelas-web:1
SCHOOL_SLUG=<slug sekolah di basis data>
WEB_ADDRESS=sdnegeri1desa.sch.id
APP_ADDRESS=kelas.sdnegeri1desa.sch.id
SITE_URL=https://sdnegeri1desa.sch.id
APP_URL=https://kelas.sdnegeri1desa.sch.id
INTERNAL_API_KEY=<acak, minimal 32 karakter>
```

- Awali alamat dengan `http://` bila TLS diurus di luar (misalnya Cloudflare Tunnel).
- Alamat `/api/*` tidak dibuka di website publik. Hanya aplikasi yang memakainya.
- Backup (`deploy/backup.sh`) kini menyimpan dua berkas: basis data (`.dump`) dan gambar (`.media.tar`). Pulihkan dengan `deploy/restore.sh`.
