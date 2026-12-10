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
| `admin` | Admin sekolah | Kelola kelas dan siswa |
| `kepsek` | Kepala sekolah | Buat pengumuman, terbitkan rapor |
| `guru1` | Wali kelas 4A | Absensi, nilai Matematika dan B. Indonesia, catatan rapor |
| `guru2` | Wali kelas 5A | Nilai IPAS dan PPKn (4A) |
| `ortu1` | Orang tua | 2 anak di kelas 4A |
| `ortu2` | Orang tua | 1 anak di kelas 4A |
| `ortu3` | Orang tua | 1 anak di kelas 5A (tidak melihat pengumuman kelas 4A) |
| `siswa1` | Siswa | Dewi Lestari, kelas 4A |
| `guru-b` | Guru sekolah lain | Bukti data antar sekolah terpisah |

## 4. Alur demo yang disarankan (sekitar 10 menit)

1. **Guru** (`guru1`): buka Absensi, kelas 4A. Semua siswa terisi Hadir. Ubah dua siswa jadi Sakit dan Alpa, lalu Simpan. Tunjukkan bahwa ini jalan di HP.
2. **Guru**: buka Nilai, pilih Bahasa Indonesia. Isi Harian, UTS, UAS satu siswa. Tunjukkan nilai akhir terhitung otomatis. Kosongkan satu kolom dan tunjukkan "belum lengkap" (kosong bukan nol).
3. **Wali kelas**: buka Rapor, kelas 4A, buka rapor satu siswa. Tulis catatan wali kelas. Lalu Terbitkan rapor kelas ini.
4. **Orang tua** (`ortu1`): masuk dari HP lain. Lihat anak, riwayat kehadiran, lalu rapor. Cetak rapor.
5. **Orang tua lain** (`ortu3`): tunjukkan tidak bisa melihat anak kelas 4A.
6. **Kepala sekolah** (`kepsek`): buat pengumuman, tekan Bagikan lewat WhatsApp.
7. **Admin** (`admin`): tambah kelas dan siswa.
8. (Opsional) `guru-b`: masuk, hanya melihat kelas sekolahnya sendiri.

Template rapor: sekolah demo memakai template A (Kurikulum Merdeka). Untuk melihat template B (angka dan predikat), jalankan di database:

```
UPDATE schools SET report_template = 'B' WHERE name = 'SD Negeri Demo';
```

## 5. Backup dan pulihkan (server Linux)

```
deploy/backup.sh kelas-staging .env.staging /srv/kelas-backups
deploy/restore.sh kelas-staging .env.staging /srv/kelas-backups/kelas-AAAAMMDD-JJMMDD.dump
```

Salin folder backup ke flashdisk atau cloud. Uji pemulihan di staging tiap bulan.

## 6. Yang belum ada di demo ini

- Impor siswa dari Excel
- Pengajuan izin oleh orang tua (izin dicatat guru lewat absensi)
- Pemasangan sebagai aplikasi (PWA) dan halaman offline
- Notifikasi WhatsApp otomatis (sekarang tombol bagikan manual)
- Login dua langkah (MFA) untuk admin
- Pengujian tampilan di HP Android murah dan jaringan lambat
