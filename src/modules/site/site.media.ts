import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const ALLOWED_MIME = ['image/webp', 'image/jpeg', 'image/png'] as const;
export type ImageMime = (typeof ALLOWED_MIME)[number];

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
export const MAX_DIMENSION = 8000;

const EXTENSION: Record<ImageMime, string> = { 'image/webp': 'webp', 'image/jpeg': 'jpg', 'image/png': 'png' };

export interface ImageInfo {
  mime: ImageMime;
  width: number;
  height: number;
}

/** Jenis berkas ditentukan dari isinya, bukan dari nama atau header yang dikirim klien. */
export function detectMime(buf: Buffer): ImageMime | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return 'image/png';
  }
  if (buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

function pngSize(buf: Buffer): [number, number] | null {
  if (buf.length < 24) return null;
  return [buf.readUInt32BE(16), buf.readUInt32BE(20)];
}

function jpegSize(buf: Buffer): [number, number] | null {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1] ?? 0;
    if (marker === 0xff) {
      i += 1;
      continue;
    }
    const isFrame = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isFrame) return [buf.readUInt16BE(i + 7), buf.readUInt16BE(i + 5)];
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) {
      i += 2;
      continue;
    }
    i += 2 + buf.readUInt16BE(i + 2);
  }
  return null;
}

function webpSize(buf: Buffer): [number, number] | null {
  if (buf.length < 30) return null;
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  if (chunk === 'VP8L') {
    const b = (n: number) => buf[n] ?? 0;
    return [1 + (((b(22) & 0x3f) << 8) | b(21)), 1 + (((b(24) & 0x0f) << 10) | (b(23) << 2) | ((b(22) & 0xc0) >> 6))];
  }
  if (chunk === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)];
  return null;
}

/** Mengembalikan jenis dan ukuran bila berkas benar-benar gambar yang diizinkan, selain itu null. */
export function inspectImage(buf: Buffer): ImageInfo | null {
  const mime = detectMime(buf);
  if (!mime) return null;
  const size = mime === 'image/png' ? pngSize(buf) : mime === 'image/jpeg' ? jpegSize(buf) : webpSize(buf);
  if (!size) return null;
  const [width, height] = size;
  if (width < 1 || height < 1 || width > MAX_DIMENSION || height > MAX_DIMENSION) return null;
  return { mime, width, height };
}

/** Lokasi berkas: <MEDIA_DIR>/<school_id>/<media_id>.<ext>. Semua bagian berasal dari basis data. */
export function mediaPath(dir: string, schoolId: string, id: string, mime: ImageMime): string {
  return join(dir, schoolId, `${id}.${EXTENSION[mime]}`);
}

export async function writeMedia(dir: string, schoolId: string, id: string, mime: ImageMime, data: Buffer): Promise<void> {
  const path = mediaPath(dir, schoolId, id, mime);
  await mkdir(join(dir, schoolId), { recursive: true });
  await writeFile(path, data, { flag: 'wx' });
}

export function readMedia(dir: string, schoolId: string, id: string, mime: ImageMime): Promise<Buffer> {
  return readFile(mediaPath(dir, schoolId, id, mime));
}

export async function removeMedia(dir: string, schoolId: string, id: string, mime: ImageMime): Promise<void> {
  await rm(mediaPath(dir, schoolId, id, mime), { force: true });
}
