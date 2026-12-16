/**
 * Đo tốc độ đọc phiếu. Chạy: node tests/bench.mjs
 * Không phải test đúng/sai — chỉ in thời gian để so trước/sau khi tối ưu.
 */
import { buildSheet } from '../js/layout.js';
import { renderSheetImage } from '../js/raster.js';
import { decodeSheet } from '../js/omr.js';

const part1 = Array.from({ length: 18 }, (_, i) => 'ABCD'[i % 4]);
const part2 = ['ĐSĐS', 'SĐSĐ', 'ĐĐSS', 'SSĐĐ'];
const part3 = ['1,5', '12', '0,25', '7', '100', '3,14'];

function timeIt(label, image, sheet, opts, runs = 3) {
  decodeSheet(image, sheet, opts); // làm nóng
  const times = [];
  for (let i = 0; i < runs; i += 1) {
    const t = performance.now();
    decodeSheet(image, sheet, opts);
    times.push(performance.now() - t);
  }
  const best = Math.min(...times);
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  console.log(
    `${label.padEnd(42)} min ${best.toFixed(1).padStart(7)} ms · tb ${avg.toFixed(1).padStart(7)} ms · ${image.width}×${image.height}`
  );
  return best;
}

const sheet3 = buildSheet('3part');
const sheet120 = buildSheet('120q');

const marks = { sbd: '00123456', code: '101', part1, part2, part3 };
const p1 = Array.from({ length: 120 }, (_, i) => 'ABCD'[i % 4]);

const small = renderSheetImage('3part', marks, { pxPerMm: 4 }); // ~840 px
const normal = renderSheetImage('3part', marks, { pxPerMm: 6 }); // ~1260 px
const photo = renderSheetImage('3part', marks, { pxPerMm: 11 }); // ~2310 px, giống ảnh điện thoại
const big = renderSheetImage('3part', marks, { pxPerMm: 16 }); // ~3360 px, ảnh 12MP
const sheet120img = renderSheetImage('120q', { sbd: '12345678', code: '202', part1: p1 }, { pxPerMm: 8 });

console.log('--- trước/sau tối ưu ---');
timeIt('3 phần · 840 px', small, sheet3, { maxWidth: 1200 });
timeIt('3 phần · 1260 px', normal, sheet3, { maxWidth: 1200 });
timeIt('3 phần · 2310 px (ảnh điện thoại)', photo, sheet3, { maxWidth: 1200 });
timeIt('3 phần · 3360 px (ảnh 12MP)', big, sheet3, { maxWidth: 1200 });
timeIt('120 câu · 1680 px', sheet120img, sheet120, { maxWidth: 1200 });
