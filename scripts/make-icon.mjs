// build/icon.png（256×256）を依存なしで生成する: 黒い正方形に白い 3×3 の点（画面の上の帯のブランドと同じ）
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const SIZE = 256;
const out = path.resolve(import.meta.dirname, '..', 'build', 'icon.png');

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function insideRounded(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x >= x1 || y < y0 || y >= y1) return false;
  const cx = x < x0 + r ? x0 + r : x >= x1 - r ? x1 - r - 1 : x;
  const cy = y < y0 + r ? y0 + r : y >= y1 - r ? y1 - r - 1 : y;
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}

const black = [0, 0, 0, 255];
const white = [255, 255, 255, 255];
// 3×3 の点: 直径 36px、中心は 80 / 128 / 176
const dots = [];
for (const cy of [80, 128, 176]) for (const cx of [80, 128, 176]) dots.push([cx, cy]);
const R = 18;

const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);
for (let y = 0; y < SIZE; y++) {
  const row = y * (SIZE * 4 + 1);
  raw[row] = 0;
  for (let x = 0; x < SIZE; x++) {
    let px = [0, 0, 0, 0];
    if (insideRounded(x, y, 16, 16, 240, 240, 4)) px = black;
    // 点の縁は 1px だけなめらかにする
    for (const [cx, cy] of dots) {
      const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
      if (d <= R + 0.5) {
        const a = Math.min(1, R + 0.5 - d);
        px = px === black || px[0] === 0 ? px.map((v, i) => (i === 3 ? 255 : Math.round(v * (1 - a) + white[i] * a))) : px;
      }
    }
    raw.set(px, row + 1 + x * 4);
  }
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
]);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log(`icon: ${path.relative(process.cwd(), out)}`);
