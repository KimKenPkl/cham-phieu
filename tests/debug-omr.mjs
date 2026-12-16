import { buildSheet } from '../js/layout.js';
import { renderSheetImage } from '../js/raster.js';
import {
  downscale,
  toGray,
  otsu,
  components,
  pickMarkers,
  solveHomography,
  mapPoint,
  bubbleScore,
} from '../js/omr.js';

const sheet = buildSheet('3part');
const image = renderSheetImage(
  '3part',
  { sbd: '00123456', code: '101', part1: ['A', 'C', 'B', 'D'] },
  { pxPerMm: 4 }
);

console.log('image', image.width, image.height);

const img = downscale(image, 1600);
const { width: w, height: h, data } = img;
const gray = toGray(data, w, h);
const th = otsu(gray);
console.log('otsu', th);

const bin = new Uint8Array(w * h);
for (let i = 0; i < gray.length; i += 1) bin[i] = gray[i] < th ? 1 : 0;

const blobs = components(bin, w, h);
console.log('blobs', blobs.length);
const big = blobs
  .filter((b) => b.area > 200)
  .sort((a, b) => b.area - a.area)
  .slice(0, 10)
  .map((b) => ({ area: b.area, cx: +b.cx.toFixed(1), cy: +b.cy.toFixed(1), w: b.w, h: b.h, fill: +(b.area / (b.w * b.h)).toFixed(2) }));
console.log('big blobs', big);

const found = pickMarkers(blobs, w, h, sheet.markers);
console.log('markers found', found && found.map((b) => [Math.round(b.cx), Math.round(b.cy)]));

if (!found) process.exit(1);

const H = solveHomography(
  sheet.markers.map((m) => [m.x, m.y]),
  found.map((b) => [b.cx, b.cy])
);
console.log('H', H.map((v) => +v.toFixed(4)));

console.log('map mm(16,16) ->', mapPoint(H, 16, 16));
console.log('map mm(105,148) ->', mapPoint(H, 105, 148));

// part1 q0 bubbles at x = 16 + 10 + k*6.2, y = 88
for (let k = 0; k < 4; k += 1) {
  const b = sheet.bubbles.find(
    (x) => x.section === 'part1' && x.q === 0 && x.char === ['A', 'B', 'C', 'D'][k]
  );
  const sc = bubbleScore(gray, w, h, H, b);
  console.log(
    'p1 q0',
    b.char,
    'mm', b.x, b.y,
    'px', mapPoint(H, b.x, b.y).x.toFixed(1), mapPoint(H, b.x, b.y).y.toFixed(1),
    'score', sc.score.toFixed(1),
    'inner', sc.inner.toFixed(1),
    'bg', sc.bg.toFixed(1)
  );
}

// sbd col0 digit 0
const s0 = sheet.bubbles.find((x) => x.section === 'sbd' && x.slot === 0 && x.char === '0');
const ss = bubbleScore(gray, w, h, H, s0);
console.log('sbd c0 0', s0.x, s0.y, 'score', ss.score.toFixed(1), 'inner', ss.inner.toFixed(1), 'bg', ss.bg.toFixed(1));
