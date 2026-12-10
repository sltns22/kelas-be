import type { Db } from '../../shared/db.js';
import { AppError } from '../../shared/errors.js';
import { parseCsv } from '../../shared/csv.js';
import { adminRepository } from './admin.repository.js';

export const MAX_IMPORT_ROWS = 500;

export interface ImportLine {
  line: number;
  nis: string;
  fullName: string;
  className: string;
  error: string | null;
}

export interface ImportReport {
  total: number;
  valid: number;
  invalid: number;
  imported: number;
  lines: ImportLine[];
}

const HEADER_ALIASES: Record<'nis' | 'nama' | 'kelas', string[]> = {
  nis: ['nis', 'nisn'],
  nama: ['nama', 'nama lengkap', 'nama siswa'],
  kelas: ['kelas'],
};

function columnIndex(header: string[], key: keyof typeof HEADER_ALIASES): number {
  return header.findIndex((h) => HEADER_ALIASES[key].includes(h.trim().toLowerCase()));
}

/**
 * Memeriksa CSV (kolom: nis, nama, kelas). Bila `apply` benar, baris yang valid dimasukkan
 * dalam satu transaksi dan baris bermasalah dilaporkan. Bila salah, hanya pratinjau.
 */
export async function importStudents(db: Db, schoolId: string, csv: string, apply: boolean): Promise<ImportReport> {
  const table = parseCsv(csv);
  const header = table[0];
  if (!header) throw new AppError(400, 'EMPTY_FILE', 'Berkas kosong');

  const nisCol = columnIndex(header, 'nis');
  const namaCol = columnIndex(header, 'nama');
  const kelasCol = columnIndex(header, 'kelas');
  if (nisCol < 0 || namaCol < 0 || kelasCol < 0) {
    throw new AppError(400, 'BAD_HEADER', 'Baris pertama harus berisi kolom: nis, nama, kelas');
  }

  const body = table.slice(1);
  if (body.length === 0) throw new AppError(400, 'EMPTY_FILE', 'Tidak ada baris data');
  if (body.length > MAX_IMPORT_ROWS) {
    throw new AppError(400, 'TOO_MANY_ROWS', `Paling banyak ${MAX_IMPORT_ROWS} baris sekali impor`);
  }

  const classes = await adminRepository.classIdsByName(db, schoolId);
  const existing = await adminRepository.existingNis(db, schoolId, body.map((r) => r[nisCol] ?? ''));
  const seen = new Set<string>();

  const lines: ImportLine[] = [];
  const toInsert: { nis: string; fullName: string; classId: string }[] = [];

  body.forEach((cells, index) => {
    const nis = cells[nisCol] ?? '';
    const fullName = cells[namaCol] ?? '';
    const className = cells[kelasCol] ?? '';
    const classId = classes.get(className.toLowerCase());

    let error: string | null = null;
    if (!nis || nis.length > 30) error = 'NIS kosong atau lebih dari 30 karakter';
    else if (!fullName || fullName.length > 100) error = 'Nama kosong atau lebih dari 100 karakter';
    else if (!classId) error = `Kelas "${className}" belum ada`;
    else if (existing.has(nis)) error = 'NIS sudah terdaftar';
    else if (seen.has(nis)) error = 'NIS dobel di dalam berkas';

    if (!error && classId) {
      seen.add(nis);
      toInsert.push({ nis, fullName, classId });
    }
    lines.push({ line: index + 2, nis, fullName, className, error });
  });

  let imported = 0;
  if (apply && toInsert.length > 0) {
    await db.tx((tx) => adminRepository.insertStudents(tx, schoolId, toInsert));
    imported = toInsert.length;
  }

  return { total: lines.length, valid: toInsert.length, invalid: lines.length - toInsert.length, imported, lines };
}
