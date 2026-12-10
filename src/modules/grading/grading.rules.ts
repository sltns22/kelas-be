export const GRADE_COMPONENTS = ['harian', 'uts', 'uas'] as const;
export type GradeComponent = (typeof GRADE_COMPONENTS)[number];

/** Bobot komponen (persen). Total harus 100. Nanti dipindah ke profil nilai per sekolah. */
export const COMPONENT_WEIGHTS: Record<GradeComponent, number> = { harian: 40, uts: 30, uas: 30 };

export type ComponentScores = Partial<Record<GradeComponent, number>>;

/** Nilai akhir bila semua komponen terisi. Nilai kosong bukan nol, jadi hasilnya null. */
export function finalScore(scores: ComponentScores): number | null {
  let total = 0;
  for (const component of GRADE_COMPONENTS) {
    const score = scores[component];
    if (score === undefined) return null;
    total += score * COMPONENT_WEIGHTS[component];
  }
  return Math.round(total) / 100;
}

export type ReportTemplateId = 'A' | 'B';

interface Band {
  min: number;
  label: string;
  text: string;
}

export interface ReportTemplate {
  id: ReportTemplateId;
  name: string;
  /** 'deskriptif' menampilkan kalimat capaian; 'angka' menampilkan nilai dan predikat. */
  style: 'deskriptif' | 'angka';
  bands: readonly Band[];
}

/** Template rapor sebagai data. Menambah template baru tidak mengubah logika. */
export const REPORT_TEMPLATES: Record<ReportTemplateId, ReportTemplate> = {
  A: {
    id: 'A',
    name: 'Kurikulum Merdeka',
    style: 'deskriptif',
    bands: [
      { min: 90, label: 'Sangat baik', text: 'Menunjukkan penguasaan yang sangat baik pada seluruh capaian' },
      { min: 80, label: 'Baik', text: 'Menunjukkan penguasaan yang baik pada sebagian besar capaian' },
      { min: 70, label: 'Cukup', text: 'Menunjukkan penguasaan yang cukup dan perlu penguatan pada beberapa capaian' },
      { min: 0, label: 'Perlu bimbingan', text: 'Perlu bimbingan lebih lanjut untuk mencapai capaian pembelajaran' },
    ],
  },
  B: {
    id: 'B',
    name: 'K13',
    style: 'angka',
    bands: [
      { min: 90, label: 'A', text: 'Sangat baik' },
      { min: 80, label: 'B', text: 'Baik' },
      { min: 70, label: 'C', text: 'Cukup' },
      { min: 0, label: 'D', text: 'Kurang' },
    ],
  },
};

export function bandFor(template: ReportTemplate, score: number): Band {
  const band = template.bands.find((b) => score >= b.min);
  if (!band) throw new Error('Template rapor tidak punya batas terendah 0');
  return band;
}

export function describe(template: ReportTemplate, subjectName: string, score: number): string {
  const band = bandFor(template, score);
  return template.style === 'deskriptif' ? `${band.text} pada mata pelajaran ${subjectName}.` : band.text;
}
