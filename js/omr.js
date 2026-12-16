/**
 * Đọc phiếu trả lời bằng JavaScript thuần (không OpenCV, không CDN).
 *
 * Quy trình:
 *  1. Thu nhỏ ảnh về chiều rộng tối đa ~1100 px (đủ chính xác cho bong bóng 4 mm).
 *  2. Nhị phân hoá Otsu, tìm thành phần liên thông, lọc 4 ô đen định vị ở 4 góc.
 *  3. Tính phép biến đổi phối cảnh (homography) từ toạ độ mm của phiếu sang toạ độ ảnh.
 *  4. Với mỗi bong bóng: so độ đậm tâm với nền quanh nó → tô hay chưa tô.
 *  5. Gom theo nhóm (câu/ý/cột) và đánh dấu ô mờ, tô hai ô.
 */

import { BUBBLE, PAGE } from './layout.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** Chuyển RGBA → mảng xám Float32. */
export function toGray(data, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i += 1, j += 4) {
    g[i] = 0.299 * data[j] + 0.587 * data[j + 1] + 0.114 * data[j + 2];
  }
  return g;
}

/** Thu nhỏ bằng trung bình vùng (giảm nhiễu, giữ cạnh mềm). */
export function downscale(imageData, maxWidth) {
  const { width: w, height: h, data } = imageData;
  if (w <= maxWidth) return imageData;
  const scale = maxWidth / w;
  const nw = Math.max(1, Math.round(w * scale));
  const nh = Math.max(1, Math.round(h * scale));
  const out = new Uint8ClampedArray(nw * nh * 4);
  const xr = w / nw;
  const yr = h / nh;

  for (let y = 0; y < nh; y += 1) {
    const y0 = Math.floor(y * yr);
    const y1 = Math.min(h, Math.ceil((y + 1) * yr));
    for (let x = 0; x < nw; x += 1) {
      const x0 = Math.floor(x * xr);
      const x1 = Math.min(w, Math.ceil((x + 1) * xr));
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let yy = y0; yy < y1; yy += 1) {
        for (let xx = x0; xx < x1; xx += 1) {
          const i = (yy * w + xx) * 4;
          r += data[i];
          g += data[i + 1];
          b += data[i + 2];
          n += 1;
        }
      }
      const o = (y * nw + x) * 4;
      out[o] = r / n;
      out[o + 1] = g / n;
      out[o + 2] = b / n;
      out[o + 3] = 255;
    }
  }
  return { width: nw, height: nh, data: out };
}

/** Ngưỡng Otsu trên ảnh xám. */
export function otsu(gray) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i += 1) hist[clamp(gray[i] | 0, 0, 255)] += 1;
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i += 1) sum += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let best = 0;
  let threshold = 127;
  for (let t = 0; t < 256; t += 1) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      threshold = t;
    }
  }
  return threshold;
}

/** Thành phần liên thông 4 hướng trên ảnh nhị phân (1 = mực). */
export function components(binary, w, h) {
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const out = [];

  for (let start = 0; start < binary.length; start += 1) {
    if (!binary[start] || seen[start]) continue;
    let sp = 0;
    stack[sp] = start;
    sp += 1;
    seen[start] = 1;

    let area = 0;
    let sumX = 0;
    let sumY = 0;
    let minX = w;
    let minY = h;
    let maxX = 0;
    let maxY = 0;

    while (sp > 0) {
      sp -= 1;
      const p = stack[sp];
      const x = p % w;
      const y = (p - x) / w;

      area += 1;
      sumX += x;
      sumY += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;

      if (x > 0 && binary[p - 1] && !seen[p - 1]) {
        seen[p - 1] = 1;
        stack[sp] = p - 1;
        sp += 1;
      }
      if (x < w - 1 && binary[p + 1] && !seen[p + 1]) {
        seen[p + 1] = 1;
        stack[sp] = p + 1;
        sp += 1;
      }
      if (y > 0 && binary[p - w] && !seen[p - w]) {
        seen[p - w] = 1;
        stack[sp] = p - w;
        sp += 1;
      }
      if (y < h - 1 && binary[p + w] && !seen[p + w]) {
        seen[p + w] = 1;
        stack[sp] = p + w;
        sp += 1;
      }
    }

    out.push({
      area,
      cx: sumX / area,
      cy: sumY / area,
      x0: minX,
      y0: minY,
      w: maxX - minX + 1,
      h: maxY - minY + 1,
    });
  }
  return out;
}

/** Chọn 4 ô đen định vị gần 4 góc nhất. */
export function pickMarkers(blobs, w, h, markers = null) {
  const marks = markers || [
    { x: 16, y: 16 },
    { x: PAGE.w - 16, y: 16 },
    { x: PAGE.w - 16, y: PAGE.h - 16 },
    { x: 16, y: PAGE.h - 16 },
  ];
  const total = w * h;
  const candidates = blobs.filter((b) => {
    if (b.area < total * 0.00012 || b.area > total * 0.03) return false;
    if (b.w < 8 || b.h < 8) return false;
    const ratio = b.w / b.h;
    if (ratio < 0.55 || ratio > 1.8) return false;
    return b.area / (b.w * b.h) > 0.5;
  });
  if (candidates.length < 4) return null;

  const used = new Set();
  const out = [];
  const limit = 0.3 * Math.min(w, h);

  for (const m of marks) {
    const ex = (m.x / PAGE.w) * w;
    const ey = (m.y / PAGE.h) * h;
    let best = null;
    let bestD = Infinity;
    for (const b of candidates) {
      if (used.has(b)) continue;
      const d = Math.hypot(b.cx - ex, b.cy - ey);
      if (d < bestD) {
        bestD = d;
        best = b;
      }
    }
    if (!best || bestD > limit) return null;
    used.add(best);
    out.push(best);
  }
  return out;
}

/** Giải hệ 8×8 cho homography từ 4 cặp điểm (mm → px). */
export function solveHomography(src, dst) {
  const A = [];
  for (let i = 0; i < 4; i += 1) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
  }

  for (let c = 0; c < 8; c += 1) {
    let pivot = c;
    for (let r = c + 1; r < 8; r += 1) {
      if (Math.abs(A[r][c]) > Math.abs(A[pivot][c])) pivot = r;
    }
    if (Math.abs(A[pivot][c]) < 1e-12) {
      throw new Error('Bốn điểm định vị không tạo được phép biến đổi hợp lệ');
    }
    [A[c], A[pivot]] = [A[pivot], A[c]];
    const d = A[c][c];
    for (let k = c; k <= 8; k += 1) A[c][k] /= d;
    for (let r = 0; r < 8; r += 1) {
      if (r === c) continue;
      const f = A[r][c];
      if (!f) continue;
      for (let k = c; k <= 8; k += 1) A[r][k] -= f * A[c][k];
    }
  }
  return A.map((row) => row[8]);
}

export function mapPoint(H, x, y) {
  const den = H[6] * x + H[7] * y + 1;
  return {
    x: (H[0] * x + H[1] * y + H[2]) / den,
    y: (H[3] * x + H[4] * y + H[5]) / den,
  };
}

function bilinear(gray, w, h, x, y) {
  if (!(x >= 0 && y >= 0 && x <= w - 1 && y <= h - 1)) return 255;
  const x0 = x | 0;
  const y0 = y | 0;
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const a = gray[y0 * w + x0];
  const b = gray[y0 * w + x1];
  const c = gray[y1 * w + x0];
  const d = gray[y1 * w + x1];
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
}

/** Điểm đậm của một bong bóng: nền quanh ô trừ tâm ô. */
export function bubbleScore(gray, w, h, H, bubble) {
  let innerSum = 0;
  let innerN = 0;
  let bgSum = 0;
  let bgN = 0;
  const step = 0.34;
  const innerR2 = BUBBLE.inner * BUBBLE.inner;
  const bgMin2 = BUBBLE.bgMin * BUBBLE.bgMin;
  const bgMax2 = BUBBLE.bgMax * BUBBLE.bgMax;

  for (let dy = -BUBBLE.bgMax; dy <= BUBBLE.bgMax; dy += step) {
    for (let dx = -BUBBLE.bgMax; dx <= BUBBLE.bgMax; dx += step) {
      const d2 = dx * dx + dy * dy;
      if (d2 > bgMax2) continue;
      const p = mapPoint(H, bubble.x + dx, bubble.y + dy);
      const v = bilinear(gray, w, h, p.x, p.y);
      if (d2 <= innerR2) {
        innerSum += v;
        innerN += 1;
      } else if (d2 >= bgMin2) {
        bgSum += v;
        bgN += 1;
      }
    }
  }

  const inner = innerN ? innerSum / innerN : 255;
  const bg = bgN ? bgSum / bgN : 255;
  return { score: bg - inner, inner, bg };
}

/**
 * Đọc toàn bộ phiếu.
 * @param {{data:Uint8ClampedArray|Uint8Array,width:number,height:number}} imageData
 * @param {ReturnType<import('./layout.js').buildSheet>} sheet
 * @param {{maxWidth?:number, fillThreshold?:number, faintThreshold?:number}} opts
 */
export function decodeSheet(imageData, sheet, opts = {}) {
  const maxWidth = opts.maxWidth ?? 1100;
  const img = downscale(imageData, maxWidth);
  const { width: w, height: h, data } = img;
  const gray = toGray(data, w, h);
  const threshold = otsu(gray);

  const bin = new Uint8Array(w * h);
  for (let i = 0; i < gray.length; i += 1) bin[i] = gray[i] < threshold ? 1 : 0;

  const blobs = components(bin, w, h);
  let found = pickMarkers(blobs, w, h, sheet.markers);

  // Nếu ảnh hơi sáng/tối, thử lại với ngưỡng dịch nhẹ trước khi bỏ cuộc.
  if (!found) {
    for (const delta of [12, -12, 24, -24]) {
      const t2 = clamp(threshold + delta, 5, 250);
      for (let i = 0; i < gray.length; i += 1) bin[i] = gray[i] < t2 ? 1 : 0;
      found = pickMarkers(components(bin, w, h), w, h, sheet.markers);
      if (found) break;
    }
  }

  if (!found) {
    const err = new Error(
      'Không tìm thấy đủ 4 ô đen định vị. Chụp lại đủ 4 góc phiếu, nền sáng, không nghiêng quá mức.'
    );
    err.code = 'MARKERS_NOT_FOUND';
    throw err;
  }

  const H = solveHomography(
    sheet.markers.map((m) => [m.x, m.y]),
    found.map((b) => [b.cx, b.cy])
  );

  const fillThreshold = opts.fillThreshold ?? 42;
  const faintThreshold = opts.faintThreshold ?? 24;

  const groups = new Map();
  for (const b of sheet.bubbles) {
    const key = `${b.section}|${b.q ?? ''}|${b.slot ?? ''}`;
    const sc = bubbleScore(gray, w, h, H, b);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ char: b.char, bubble: b, ...sc });
  }

  const decided = new Map();
  const flags = [];

  for (const [key, list] of groups) {
    list.sort((a, b) => b.score - a.score);
    const top = list[0];
    const second = list[1];
    let char = '';
    let state = 'blank';

    if (top.score >= fillThreshold) {
      char = top.char;
      state = 'marked';
      if (second && second.score >= fillThreshold * 0.9 && second.score >= top.score * 0.75) {
        state = 'ambiguous';
        flags.push({ key, type: 'double', chosen: top.char, other: second.char });
      }
    } else if (top.score >= faintThreshold) {
      char = top.char;
      state = 'faint';
      flags.push({ key, type: 'faint', chosen: top.char, score: Math.round(top.score) });
    }

    decided.set(key, { char, state, score: top.score });
  }

  const out = {
    sbd: '',
    code: '',
    answers: { part1: [], part2: [], part3: [] },
    flags,
    confidence: 0,
    markers: found.map((b) => ({ x: b.cx, y: b.cy })),
  };

  // SBD: các cột 0..7 (đọc theo đúng thứ tự cột)
  const sbdSlots = 8;
  let sbd = '';
  for (let c = 0; c < sbdSlots; c += 1) {
    const d = decided.get(`sbd||${c}`);
    sbd += d?.char ?? '';
  }
  out.sbd = sbd.replace(/\s+/g, '');

  // Mã đề: 4 cột
  let code = '';
  for (let c = 0; c < 4; c += 1) {
    const d = decided.get(`code||${c}`);
    code += d?.char ?? '';
  }
  out.code = code.replace(/\s+/g, '');

  // Phần I
  const p1Count = Math.max(0, ...sheet.bubbles.filter((b) => b.section === 'part1').map((b) => b.q + 1));
  for (let q = 0; q < p1Count; q += 1) {
    const d = decided.get(`part1|${q}|0`);
    out.answers.part1.push(d?.char ?? '');
  }

  // Phần II
  const p2 = sheet.bubbles.filter((b) => b.section === 'part2');
  if (p2.length) {
    const p2Count = Math.max(...p2.map((b) => b.q)) + 1;
    const ideas = Math.max(...p2.map((b) => b.slot)) + 1;
    for (let q = 0; q < p2Count; q += 1) {
      const row = [];
      for (let i = 0; i < ideas; i += 1) {
        row.push(decided.get(`part2|${q}|${i}`)?.char ?? '');
      }
      out.answers.part2.push(row);
    }
  }

  // Phần III
  const p3 = sheet.bubbles.filter((b) => b.section === 'part3');
  if (p3.length) {
    const p3Count = Math.max(...p3.map((b) => b.q)) + 1;
    const digits = Math.max(...p3.map((b) => b.slot)) + 1;
    for (let q = 0; q < p3Count; q += 1) {
      let s = '';
      for (let d = 0; d < digits; d += 1) s += decided.get(`part3|${q}|${d}`)?.char ?? ' ';
      out.answers.part3.push(s.replace(/^\s+/, '').replace(/\s+$/, '').replace(/,+$/, ''));
    }
  }

  const total = groups.size || 1;
  out.confidence = Math.max(0, 1 - flags.length / total);
  return out;
}
