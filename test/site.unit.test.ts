import { describe, expect, it } from 'vitest';
import { demoImage } from '../src/dev/demo-images.js';
import { detectMime, inspectImage } from '../src/modules/site/site.media.js';
import { slugify } from '../src/modules/site/site.util.js';

function webpLossless(width: number, height: number): Buffer {
  const buf = Buffer.alloc(32);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(24, 4);
  buf.write('WEBP', 8, 'ascii');
  buf.write('VP8L', 12, 'ascii');
  buf.writeUInt32LE(10, 16);
  buf[20] = 0x2f;
  const w = width - 1;
  const h = height - 1;
  buf[21] = w & 0xff;
  buf[22] = ((w >> 8) & 0x3f) | ((h & 0x03) << 6);
  buf[23] = (h >> 2) & 0xff;
  buf[24] = (h >> 10) & 0x0f;
  return buf;
}

function jpeg(width: number, height: number): Buffer {
  const buf = Buffer.alloc(32);
  buf.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08]);
  buf.writeUInt16BE(height, 7);
  buf.writeUInt16BE(width, 9);
  return buf;
}

describe('inspectImage', () => {
  it('membaca ukuran PNG', () => {
    expect(inspectImage(demoImage(40, 30, 100))).toEqual({ mime: 'image/png', width: 40, height: 30 });
  });

  it('membaca ukuran WebP lossless', () => {
    expect(inspectImage(webpLossless(300, 200))).toEqual({ mime: 'image/webp', width: 300, height: 200 });
  });

  it('membaca ukuran JPEG', () => {
    expect(inspectImage(jpeg(300, 200))).toEqual({ mime: 'image/jpeg', width: 300, height: 200 });
  });

  it('menolak teks, HTML, SVG, dan berkas terpotong walau diberi nama gambar', () => {
    expect(inspectImage(Buffer.from('<html><script>alert(1)</script></html>'))).toBeNull();
    expect(inspectImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBeNull();
    expect(inspectImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]))).toBeNull();
    expect(detectMime(Buffer.alloc(0))).toBeNull();
  });

  it('menolak gambar yang ukurannya tidak masuk akal', () => {
    expect(inspectImage(webpLossless(9000, 100))).toBeNull();
    expect(inspectImage(jpeg(0, 10))).toBeNull();
  });
});

describe('slugify', () => {
  it('membuat alamat yang rapi', () => {
    expect(slugify('Lomba Mewarnai Tingkat Kecamatan!')).toBe('lomba-mewarnai-tingkat-kecamatan');
    expect(slugify('  Éxpo   Sekolah — 2026  ')).toBe('expo-sekolah-2026');
  });

  it('memberi nilai bawaan untuk judul tanpa huruf atau angka', () => {
    expect(slugify('!!!')).toBe('tanpa-judul');
  });

  it('memotong judul yang sangat panjang tanpa strip di ujung', () => {
    const slug = slugify('a '.repeat(100));
    expect(slug.length).toBeLessThanOrEqual(60);
    expect(slug.endsWith('-')).toBe(false);
  });
});
