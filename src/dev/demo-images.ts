import { deflateSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = (crcTable[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** HSL (0-360, 0-1, 0-1) ke RGB 0-255. */
function hsl(h: number, s: number, l: number): [number, number, number] {
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))));
  };
  return [f(0), f(8), f(4)];
}

/**
 * Gambar contoh tanpa pustaka: latar landai dua warna dengan lingkaran lembut.
 * Hanya untuk data demo. Admin mengganti dengan foto asli sekolah.
 */
export function demoImage(width: number, height: number, hue: number): Buffer {
  const top = hsl(hue, 0.55, 0.78);
  const bottom = hsl((hue + 40) % 360, 0.6, 0.55);
  const circles = [
    { x: width * 0.2, y: height * 0.3, r: height * 0.28, light: 0.9 },
    { x: width * 0.75, y: height * 0.65, r: height * 0.38, light: 0.35 },
    { x: width * 0.55, y: height * 0.2, r: height * 0.16, light: 0.95 },
  ];
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    const t = y / (height - 1);
    for (let x = 0; x < width; x++) {
      let r = top[0] + (bottom[0] - top[0]) * t;
      let g = top[1] + (bottom[1] - top[1]) * t;
      let b = top[2] + (bottom[2] - top[2]) * t;
      for (const c of circles) {
        const d = Math.hypot(x - c.x, y - c.y);
        const k = Math.max(0, Math.min(1, (c.r - d) / 6)) * 0.35;
        if (k > 0) {
          r += (255 * c.light - r) * k;
          g += (255 * c.light - g) * k;
          b += (255 * c.light - b) * k;
        }
      }
      const i = y * stride + 1 + x * 3;
      raw[i] = Math.round(r);
      raw[i + 1] = Math.round(g);
      raw[i + 2] = Math.round(b);
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
