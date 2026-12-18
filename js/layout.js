/**
 * Bố cục phiếu trả lời, đơn vị milimét (A4 210 × 297).
 * Cùng một layout được dùng cho: in phiếu, đọc OMR, và test tổng hợp.
 */

export const PAGE = Object.freeze({ w: 210, h: 297 });

/** Bán kính bong bóng và các vòng lấy mẫu khi đọc OMR. */
export const BUBBLE = Object.freeze({
  r: 2.0,
  inner: 1.15,
  bgMin: 2.45,
  bgMax: 3.0,
});

const INSET = 12;
const MSIZE = 8;

function marker(id, x0, y0) {
  return Object.freeze({
    id,
    x0,
    y0,
    size: MSIZE,
    // tâm ô đen, dùng làm điểm khớp phối cảnh
    x: x0 + MSIZE / 2,
    y: y0 + MSIZE / 2,
  });
}

export const MARKERS = Object.freeze([
  marker('tl', INSET, INSET),
  marker('tr', PAGE.w - INSET - MSIZE, INSET),
  marker('br', PAGE.w - INSET - MSIZE, PAGE.h - INSET - MSIZE),
  marker('bl', INSET, PAGE.h - INSET - MSIZE),
]);

export const LETTERS = Object.freeze(['A', 'B', 'C', 'D']);
const DIGITS = Object.freeze(['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
const PART3_CHARS = Object.freeze([...DIGITS, ',']);
const TF = Object.freeze(['Đ', 'S']);

export const SHEET_KINDS = Object.freeze({
  'bgd-2025': {
    label: 'Phiếu gốc Bộ GDĐT 2025 (mã đề 4 số)',
    short: 'BGD 2025 · 4 số',
    hint: 'CV 1239 · SBD 8 chữ số · mã đề 4 chữ số · tối đa 40 / 8 / 6 câu',
  },
  '3part': {
    label: 'Phiếu 3 phần — 18/4/6',
    short: '3 phần',
    hint: '18 trắc nghiệm · 4 đúng/sai · 6 trả lời ngắn',
  },
  '3part-3code': {
    label: 'Phiếu 3 phần — mã đề 3 số (18/4/6)',
    short: '3 phần · mã 3 số',
    hint: '18 trắc nghiệm · 4 đúng/sai · 6 trả lời ngắn · mã đề 3 chữ số',
  },
  '12-4-6': {
    label: 'Phiếu 3 phần — 12/4/6',
    short: '12/4/6',
    hint: '12 trắc nghiệm · 4 đúng/sai · 6 trả lời ngắn',
  },
  '120q': {
    label: 'Phiếu 120 câu',
    short: '120 câu',
    hint: '120 câu, 4 lựa chọn A B C D',
  },
});

/** Nhãn ngắn để gắn chip/pill trong danh sách. */
export function sheetBadge(kind) {
  return SHEET_KINDS[kind]?.short ?? String(kind ?? '');
}

/**
 * @param {'3part'|'12-4-6'|'120q'} kind
 * @returns {{kind:string,label:string,hint:string,markers:readonly,bubbles:Array,labels:Array}}
 */
export function buildSheet(kind = '3part') {
  if (!Object.hasOwn(SHEET_KINDS, kind)) throw new Error('Loại phiếu không hợp lệ: ' + kind);
  if (kind === 'bgd-2025') return buildBgd2025();

  const bubbles = [];
  const labels = [];

  const add = (section, q, slot, char, x, y) =>
    bubbles.push({ section, q, slot, char, x, y, r: BUBBLE.r });

  const label = (x, y, text, o = {}) =>
    labels.push({
      x,
      y,
      text,
      size: o.size ?? 3,
      bold: !!o.bold,
      align: o.align ?? 'left',
      alpha: o.alpha ?? 1,
    });

  const is120 = kind === '120q';
  const choiceCount = kind === '12-4-6' ? 12 : 18;

  // ---------- Đầu phiếu ----------
  label(105, 20, 'PHIẾU TRẢ LỜI TRẮC NGHIỆM', { size: 4.2, bold: true, align: 'center' });
  label(
    105,
    25.4,
    is120
      ? '120 câu · 4 lựa chọn · dữ liệu lưu trên thiết bị, không cần đăng nhập'
      : `${choiceCount} trắc nghiệm · 4 đúng/sai · 6 trả lời ngắn`,
    { size: 2.5, align: 'center', alpha: 0.72 }
  );
  label(14, 33, 'Họ và tên: ................................................................', {
    size: 3.4,
  });
  label(14, 39.5, 'Lớp: .......................................', { size: 3.4 });

  // Số báo danh: 8 cột × 10 chữ số
  label(168, 30, 'SỐ BÁO DANH', { size: 2.3, align: 'center', alpha: 0.8 });
  for (let c = 0; c < 8; c += 1) {
    for (let r = 0; r < DIGITS.length; r += 1) {
      add('sbd', null, c, DIGITS[r], 148 + c * 6, 33 + r * 4.35);
    }
  }

  const codeColumns = kind === '3part-3code' ? 3 : 4;
  label(80, 30, codeColumns === 3 ? 'MÃ ĐỀ (3 SỐ)' : 'MÃ ĐỀ', { size: 2.3, align: 'center', alpha: 0.8 });
  if (codeColumns === 3) {
    DIGITS.forEach((digit, row) => {
      const y = 33.8 + row * 4.35;
      for (const x of [60, 142]) label(x, y, digit, { size: 2.1, align: 'right' });
    });
  }
  for (let c = 0; c < codeColumns; c += 1) {
    for (let r = 0; r < DIGITS.length; r += 1) {
      add('code', null, c, DIGITS[r], 66 + c * 7, 33 + r * 4.35);
    }
  }

  if (is120) {
    // ---------- 120 câu: 4 cột × 30 dòng ----------
    label(14, 79, 'PHẦN I. TRẮC NGHIỆM — 120 câu', { size: 3.1, bold: true });
    label(14, 83.6, 'Mỗi câu 4 lựa chọn. Tô kín một ô mỗi dòng.', { size: 2.4, alpha: 0.7 });

    const cols = 4;
    const rows = 30;
    const y0 = 89;
    const dy = 5.0;
    for (let c = 0; c < cols; c += 1) {
      const x = 14 + c * 47;
      for (let r = 0; r < rows; r += 1) {
        const q = c * rows + r;
        const y = y0 + r * dy;
        label(x + 5.6, y + 1, String(q + 1), { size: 2.3, align: 'right', alpha: 0.85 });
        for (let k = 0; k < 4; k += 1) {
          add('part1', q, 0, LETTERS[k], x + 8 + k * 5.6, y);
        }
      }
    }
    label(14, 240, 'Hướng dẫn: tô kín một ô mỗi câu, tẩy sạch nếu đổi đáp án. Không gấp phiếu.', {
      size: 2.5,
      alpha: 0.7,
    });
  } else {
    // ---------- Phần I: 18 câu, 2 cột × 9 dòng ----------
    label(14, 79, `PHẦN I. TRẮC NGHIỆM — ${choiceCount} câu (0,25 điểm/câu)`, { size: 3.1, bold: true });

    const rows = choiceCount / 2;
    const y0 = 88;
    const dy = 7.2;
    for (let c = 0; c < 2; c += 1) {
      const x = 16 + c * 94;
      for (let k = 0; k < 4; k += 1) {
        label(x + 10 + k * 6.2, y0 - 3.2, LETTERS[k], {
          size: 2.2,
          align: 'center',
          alpha: 0.6,
        });
      }
      for (let r = 0; r < rows; r += 1) {
        const q = c * rows + r;
        const y = y0 + r * dy;
        label(x + 4.6, y + 1, String(q + 1), { size: 2.5, align: 'right' });
        for (let k = 0; k < 4; k += 1) {
          add('part1', q, 0, LETTERS[k], x + 10 + k * 6.2, y);
        }
      }
    }

    // ---------- Phần II: 4 câu × 4 ý ----------
    label(14, 151.5, 'PHẦN II. ĐÚNG / SAI — 4 câu', { size: 3.1, bold: true });
    label(
      14,
      155.9,
      'Mỗi câu 4 ý a, b, c, d. Thang điểm: 1 ý 0,1 · 2 ý 0,25 · 3 ý 0,5 · 4 ý 1,0',
      { size: 2.4, alpha: 0.7 }
    );

    const py0 = 162.2;
    const pdy = 9.0;
    for (let q = 0; q < 4; q += 1) {
      const y = py0 + q * pdy;
      label(16, y + 1, `Câu ${choiceCount + 1 + q}`, { size: 2.5 });
      for (let i = 0; i < 4; i += 1) {
        const x = 42 + i * 38;
        if (q === 0) {
          label(x + 4.5, 159.4, `${String.fromCharCode(97 + i)})`, {
            size: 2.3,
            align: 'center',
            alpha: 0.7,
          });
        }
        add('part2', q, i, TF[0], x + 4.5, y);
        add('part2', q, i, TF[1], x + 10.5, y);
      }
    }
    label(16, 194, 'Đ = Đúng · S = Sai', { size: 2.2, alpha: 0.6 });

    // ---------- Phần III: 6 câu × 4 cột chữ số ----------
    label(14, 199, `PHẦN III. TRẢ LỜI NGẮN — 6 câu (${choiceCount === 12 ? '0,5' : '0,25'} điểm/câu)`, {
      size: 3.1,
      bold: true,
    });
    label(14, 203.2, 'Ghi kết quả vào 4 cột; dùng hàng "," cho dấu thập phân.', {
      size: 2.3,
      alpha: 0.7,
    });

    const gy0 = 207.2;
    const gdy = 4.15;
    for (let q = 0; q < 6; q += 1) {
      const bx = 22 + q * 30;
      label(bx + 12.4, 205.4, `Câu ${choiceCount + 5 + q}`, { size: 2.3, align: 'center', alpha: 0.85 });
      for (let d = 0; d < 4; d += 1) {
        const x = bx + d * 6.2;
        for (let r = 0; r < PART3_CHARS.length; r += 1) {
          add('part3', q, d, PART3_CHARS[r], x, gy0 + r * gdy);
        }
      }
    }

    label(14, 258, 'Hướng dẫn: tô kín một ô mỗi hàng, tẩy sạch nếu đổi đáp án. Không gấp phiếu.', {
      size: 2.5,
      alpha: 0.7,
    });
  }

  return {
    kind,
    label: SHEET_KINDS[kind].label,
    hint: SHEET_KINDS[kind].hint,
    markers: MARKERS,
    bubbles,
    labels,
  };
}

export const BGD_2025_PDF = new URL('../assets/phieu-goc-bgddt-2025.pdf', import.meta.url).href;
export const BGD_2025_PREVIEW = new URL('../assets/phieu-goc-bgddt-2025.png', import.meta.url).href;
export const BGD_2025_CAPACITY = Object.freeze({ part1: 40, part2: 8, part3: 6 });

function buildBgd2025() {
  // Tâm ô lấy từ đường vector trên mặt trước PDF gốc (không vẽ lại phiếu).
  const mx = (x) => x * PAGE.w / 589.606323;
  const my = (y) => y * PAGE.h / 841.889771;
  const markers = [
    ['tl', 13.597, 10.178], ['tr', 568.489, 9.859],
    ['br', 568.659, 811.156], ['bl', 13.482, 811.181],
  ].map(([id, x, y]) => ({
    id, x0: mx(x), y0: my(y), size: mx(10.743), x: mx(x + 5.3715), y: my(y + 5.3715),
  }));
  const bubbles = [];
  const add = (section, q, slot, char, x, y) =>
    bubbles.push({ section, q, slot, char, x: mx(x), y: my(y), r: 1.45, sampleScale: 0.76 });
  const ids = [413.12, 424.46, 435.91, 447.36, 458.82, 470.27, 481.72, 493.06, 515.93, 527.27, 538.68, 550.26];
  ids.forEach((x, i) => DIGITS.forEach((ch, d) =>
    add(i < 8 ? 'sbd' : 'code', null, i < 8 ? i : i - 8, ch, x, 96.3 + 16.55 * d)));
  const choices = [63.98, 87.64, 111.3, 134.69, 197.2, 220.87, 244.53, 267.91, 330.43, 354.09, 377.75, 401.14, 463.66, 487.32, 510.98, 534.37];
  for (let q = 0; q < 40; q += 1) LETTERS.forEach((ch, i) =>
    add('part1', q, 0, ch, choices[Math.floor(q / 10) * 4 + i], 309.1 + (q % 10) * 14.18));
  const tf = [64.18, 87.44, 111.23, 134.92, 196.78, 220.76, 244.26, 267.96, 330.3, 353.85, 377.78, 401.18, 463.24, 486.93, 510.44, 534.37];
  for (let q = 0; q < 8; q += 1) for (let i = 0; i < 4; i += 1) TF.forEach((ch, j) =>
    add('part2', q, i, ch, tf[q * 2 + j], 508.5 + i * 14.17));
  for (let q = 0; q < 6; q += 1) {
    for (let slot = 0; slot < 4; slot += 1) {
      const x = 60.92 + q * 85.038 + slot * 14.172;
      if (slot === 0) add('part3', q, slot, '-', x, 615.6);
      if (slot === 1 || slot === 2) add('part3', q, slot, ',', x, 631.4);
      DIGITS.forEach((ch, d) => add('part3', q, slot, ch, x, 647.2 + 15.8 * d));
    }
  }
  const { label, hint } = SHEET_KINDS['bgd-2025'];
  return { kind: 'bgd-2025', label, hint, markers, bubbles, labels: [], suppressPrintColor: true };
}
