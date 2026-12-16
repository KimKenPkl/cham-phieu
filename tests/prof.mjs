import { buildSheet } from '../js/layout.js';
import { renderSheetImage } from '../js/raster.js';
import { decodeSheet, downscaleGray, otsu, components, pickMarkers, bubbleScore } from '../js/omr.js';

const part1 = Array.from({ length: 18 }, (_, i) => 'ABCD'[i % 4]);
const img = renderSheetImage('3part', {
  sbd: '00123456', code: '101', part1,
  part2: ['ĐSĐS', 'SĐSĐ', 'ĐĐSS', 'SSĐĐ'],
  part3: ['1,5', '12', '0,25', '7', '100', '3,14'],
}, { pxPerMm: 6 });

const t = (label, fn, n = 5) => {
  fn();
  let best = Infinity;
  for (let i = 0; i < n; i += 1) { const s = performance.now(); fn(); best = Math.min(best, performance.now() - s); }
  console.log(label.padEnd(34), best.toFixed(1), 'ms');
  return best;
};

t('decodeSheet toàn bộ', () => decodeSheet(img, buildSheet('3part'), { maxWidth: 1200 }));
const d = downscaleGray(img, 1200);
t('downscaleGray', () => downscaleGray(img, 1200));
t('otsu', () => otsu(d.gray));
const bin = new Uint8Array(d.width * d.height);
for (let i = 0; i < d.gray.length; i += 1) bin[i] = d.gray[i] < 128 ? 1 : 0;
t('components', () => components(bin, d.width, d.height));
const blobs = components(bin, d.width, d.height);
t('pickMarkers', () => pickMarkers(blobs, d.width, d.height));
const sheet = buildSheet('3part');
const H = [1, 0, 0, 0, 1, 0, 0, 0];
t('bubbleScore ×488', () => { for (const b of sheet.bubbles) bubbleScore(d.gray, d.width, d.height, H, b); });
console.log('bong bóng:', sheet.bubbles.length, '· kích thước xám:', d.width + '×' + d.height);
