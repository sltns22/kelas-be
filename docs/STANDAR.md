# Standar Kode KELAS

Berlaku untuk backend dan frontend. Setiap perubahan harus lolos `typecheck`, `lint`, dan `test`.

## 1. Arsitektur backend: modular monolith berlapis

Satu modul punya folder sendiri di `src/modules/<nama>/`:

```
<nama>.routes.ts      # HTTP saja: skema Zod, panggil service, kembalikan hasil
<nama>.service.ts     # aturan bisnis dan izin. Tanpa Fastify, tanpa SQL
<nama>.repository.ts  # satu-satunya tempat SQL
<nama>.schema.ts      # skema Zod (input, output) = sumber kontrak OpenAPI
<nama>.test.ts
```

Aturan:

1. Arah panggilan: routes → service → repository. Tidak boleh terbalik atau melompat.
2. Modul tidak membaca tabel modul lain. Panggil service modul itu.
3. Kode bersama hanya di `src/shared/` (galat, util, tipe). Jangan isi dengan logika bisnis.
4. Logika bisnis berupa fungsi murni sebisa mungkin, supaya mudah diuji.
5. Dependensi dikirim lewat parameter (injeksi). Tidak ada singleton global tersembunyi.
6. Tidak ada angka atau teks ajaib. Beri nama konstanta.

## 2. Bersih dan mudah dirawat

- Satu fungsi, satu tugas, pendek. Nama menjelaskan maksud.
- Hindari duplikasi, tetapi jangan membuat abstraksi sebelum ada pemakaian ketiga.
- Komentar menjelaskan alasan, bukan apa yang sudah jelas dari kode.
- Tanpa `any`. Gunakan `unknown` lalu persempit dengan Zod.
- Galat memakai kelas di `src/shared/errors.ts`. Bentuk respons galat selalu sama.
- Satu perubahan, satu commit (Conventional Commits).

## 3. Skala

- Semua tabel milik sekolah memuat `school_id`. Setiap kueri menyaring dengan `school_id`.
- Daftar selalu berhalaman. Tidak ada kueri tanpa batas.
- Indeks dibuat untuk kolom yang disaring dan diurutkan.
- Pekerjaan lambat (PDF, impor, WhatsApp) masuk antrean di PostgreSQL, bukan di permintaan HTTP.
- Server tidak menyimpan keadaan di memori. Sesi di PostgreSQL, sehingga bisa dijalankan lebih dari satu salinan.
- Modul bisa dipisah menjadi layanan sendiri nanti karena batas antar modul sudah jelas.

## 4. Keamanan (target OWASP ASVS Level 2)

**Akses**

- Periksa pengguna, sekolah, peran, izin, dan penugasan di server pada setiap permintaan.
- Tolak secara bawaan. Izin harus diberikan dengan jelas.
- Cegah IDOR: ambil data dengan `id` dan `school_id` sekaligus.

**Sesi dan kata sandi**

- Cookie `HttpOnly`, `Secure`, `SameSite=Lax`. Sesi di PostgreSQL, bisa dicabut.
- Kata sandi memakai Argon2id. Ada batas percobaan masuk dan penundaan.
- MFA untuk admin.

**Input dan keluaran**

- Semua input divalidasi Zod di batas sistem. Skema menolak kolom tak dikenal.
- SQL hanya berparameter. Tidak ada penggabungan string.
- Unggahan dibatasi jenis dan ukuran, disimpan privat, dan diberi nama acak.
- Respons tidak membocorkan galat internal, jejak tumpukan, atau versi.

**Server dan rahasia**

- Header keamanan lewat `@fastify/helmet`. Tambahkan batas laju (rate limit) pada login dan endpoint berat.
- Rahasia hanya di `.env.*` atau secret store. Tidak di git, tidak di log.
- Log tidak memuat kata sandi, token, cookie, nilai, atau catatan BK.
- Database dan dasbor admin tidak terbuka ke internet.
- Audit untuk perubahan nilai, rapor, peran, dan konfigurasi.

**Rantai pasok**

- `package-lock.json` selalu dikomit. Pasang dengan `npm ci` di CI dan Docker.
- Jalankan `npm audit` dan pindai rahasia sebelum rilis.
- Image Docker dikunci ke versi, dijalankan sebagai pengguna non-root.

## 5. Pengujian

- Logika bisnis: uji unit.
- Route: uji `app.inject` tanpa jaringan.
- Repository: uji dengan database uji PostgreSQL.
- Wajib di setiap modul: uji izin per peran dan uji akses silang antar sekolah.
- Perbaikan bug dimulai dari satu uji yang gagal.

## 6. Frontend

- Struktur per fitur: `src/features/<nama>/` berisi halaman, komponen, dan hook-nya.
- Komponen kecil dan reusable di `src/components/`. Hanya class daisyUI dan warna semantik.
- Data server lewat satu lapisan klien API bertipe (dari OpenAPI). Tidak ada `fetch` tersebar.
- Form: skema Zod yang sama dengan kontrak sebisa mungkin.
- Tanpa `dangerouslySetInnerHTML`. Token tidak disimpan di `localStorage`.
- Aksesibilitas: label pada input, kontras cukup, target sentuh besar, bisa dipakai dengan keyboard.
- Performa: pemuatan per halaman (lazy), gambar dikompresi, anggaran ukuran diukur di perangkat murah.

## 7. Proses

- Cabang kecil, tinjau diri sendiri sebelum gabung. Commit hanya bila hijau.
- Migrasi database maju-saja (forward-only) dan diuji di staging dulu.
- Setiap rilis ke production: backup terverifikasi, lalu migrasi, lalu rilis, lalu cek kesehatan.
- Catat keputusan penting di `docs/` agar bisa dilacak.
