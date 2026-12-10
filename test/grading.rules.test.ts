import { describe, expect, it } from 'vitest';
import { bandFor, describe as describeScore, finalScore, REPORT_TEMPLATES } from '../src/modules/grading/grading.rules.js';

describe('finalScore', () => {
  it('menghitung nilai akhir berbobot 40/30/30', () => {
    expect(finalScore({ harian: 80, uts: 70, uas: 90 })).toBe(80);
    expect(finalScore({ harian: 85.5, uts: 70, uas: 90 })).toBe(82.2);
  });

  it('nilai kosong bukan nol: komponen hilang membuat hasil null', () => {
    expect(finalScore({ harian: 90, uts: 90 })).toBeNull();
    expect(finalScore({})).toBeNull();
  });

  it('nol yang diisi tetap dihitung sebagai nol', () => {
    expect(finalScore({ harian: 0, uts: 0, uas: 0 })).toBe(0);
  });
});

describe('template rapor', () => {
  it('template A menghasilkan kalimat capaian', () => {
    expect(describeScore(REPORT_TEMPLATES.A, 'Matematika', 92)).toContain('Matematika');
    expect(bandFor(REPORT_TEMPLATES.A, 92).label).toBe('Sangat baik');
  });

  it('template B menghasilkan predikat angka huruf', () => {
    expect(bandFor(REPORT_TEMPLATES.B, 92).label).toBe('A');
    expect(bandFor(REPORT_TEMPLATES.B, 79.99).label).toBe('C');
    expect(bandFor(REPORT_TEMPLATES.B, 0).label).toBe('D');
  });
});
