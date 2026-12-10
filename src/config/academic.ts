/** Periode aktif. Untuk demo satu nilai tetap; nanti dipindah ke tabel tahun ajaran. */
export const CURRENT_TERM = '2026/2027-1';
export const CURRENT_ACADEMIC_YEAR = '2026/2027';
export const SCHOOL_TIMEZONE = 'Asia/Jakarta';

/** Tanggal hari ini menurut zona waktu sekolah, format YYYY-MM-DD. */
export function todayInSchool(now: Date = new Date()): string {
  return now.toLocaleDateString('sv-SE', { timeZone: SCHOOL_TIMEZONE });
}

/** Menambah hari pada tanggal YYYY-MM-DD tanpa terpengaruh zona waktu. */
export function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
