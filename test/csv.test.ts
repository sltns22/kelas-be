import { describe, expect, it } from 'vitest';
import { parseCsv } from '../src/shared/csv.js';

describe('parseCsv', () => {
  it('membaca koma, kutip, dan baris baru di dalam kolom', () => {
    const rows = parseCsv('nis,nama,kelas\n1,"Adi, Nugroho",Kelas 4A\n2,"Bunga ""Cantik""",Kelas 4A\n');
    expect(rows).toEqual([
      ['nis', 'nama', 'kelas'],
      ['1', 'Adi, Nugroho', 'Kelas 4A'],
      ['2', 'Bunga "Cantik"', 'Kelas 4A'],
    ]);
  });

  it('mengenali titik koma (Excel Indonesia), BOM, dan CRLF', () => {
    const rows = parseCsv('\uFEFFnis;nama;kelas\r\n1;Adi;Kelas 4A\r\n');
    expect(rows).toEqual([
      ['nis', 'nama', 'kelas'],
      ['1', 'Adi', 'Kelas 4A'],
    ]);
  });

  it('melewati baris kosong', () => {
    expect(parseCsv('a,b\n\n,\n1,2\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});
