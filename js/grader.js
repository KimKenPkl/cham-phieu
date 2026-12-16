/**
 * Chấm điểm thuần logic — không phụ thuộc DOM, test được bằng Node.
 *
 * Quy ước đáp án:
 *  - Phần I : "A" | "A|C" (nhiều phương án đúng)
 *  - Phần II: "ĐSĐĐ" hoặc "Đ*SĐ" ("*" = chấp nhận cả Đúng và Sai)
 *  - Phần III: "1,5" | "1.5|1,50" (nhiều giá trị chấp nhận)
 */

export const DEFAULT_SECTIONS = Object.freeze({
  '3part': Object.freeze({
    part1: Object.freeze({ count: 18, pointsEach: 0.25 }),
    part2: Object.freeze({ count: 4, ideas: 4, points: Object.freeze([0.1, 0.25, 0.5, 1]) }),
    part3: Object.freeze({ count: 6, pointsEach: 0.25, digits: 4 }),
  }),
  '120q': Object.freeze({
    part1: Object.freeze({ count: 120, pointsEach: 10 / 120 }),
    part2: Object.freeze({ count: 0, ideas: 0, points: Object.freeze([]) }),
    part3: Object.freeze({ count: 0, pointsEach: 0, digits: 0 }),
  }),
  '12-4-6': Object.freeze({
    part1: Object.freeze({ count: 12, pointsEach: 0.25 }),
    part2: Object.freeze({ count: 4, ideas: 4, points: Object.freeze([0.1, 0.25, 0.5, 1]) }),
    part3: Object.freeze({ count: 6, pointsEach: 0.5, digits: 4 }),
  }),
});

export function cloneSections(kind) {
  const base = DEFAULT_SECTIONS[kind];
  if (!base) throw new Error('Loại phiếu không hợp lệ: ' + kind);
  return JSON.parse(JSON.stringify(base));
}

export function round(n, digits = 4) {
  const f = 10 ** digits;
  return Math.round((Number(n) + Number.EPSILON) * f) / f;
}

const NUM_RE = /^[-+]?(\d+(\.\d*)?|\.\d+)$/;

/** Chuẩn hoá số: "1,50" → 1.5 ; " 07 " → 7 ; "abc" → NaN */
export function normalizeNum(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (value == null) return NaN;
  let s = String(value).trim().replace(/\s+/g, '').replace(/\u00a0/g, '');
  if (!s) return NaN;
  s = s.replace(/[−–—]/g, '-').replace(/,/g, '.');
  if (!NUM_RE.test(s)) return NaN;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

export function splitAccepted(expected) {
  return String(expected ?? '')
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean);
}

/**
 * So khớp một đáp án với danh sách chấp nhận.
 * tolerance: sai số tuyệt đối cho giá trị số (0 = khớp tuyệt đối sau chuẩn hoá).
 */
export function answerMatches(expected, given, tolerance = 0) {
  const list = splitAccepted(expected);
  if (!list.length) return false;
  const g = String(given ?? '').trim();
  if (!g) return false;

  for (const item of list) {
    if (item === '*') return true;
    const ne = normalizeNum(item);
    const ng = normalizeNum(g);
    if (Number.isFinite(ne) && Number.isFinite(ng)) {
      const tol = Math.max(0, Number(tolerance) || 0);
      if (Math.abs(ne - ng) <= tol + 1e-9 * Math.max(1, Math.abs(ne))) return true;
    } else if (item.toLocaleLowerCase('vi') === g.toLocaleLowerCase('vi')) {
      return true;
    }
  }
  return false;
}

export function totalMax(exam) {
  const s = exam.sections;
  let max = 0;
  max += s.part1.count * s.part1.pointsEach;
  if (s.part2.count) max += s.part2.count * (s.part2.points?.[s.part2.ideas - 1] ?? 0);
  max += s.part3.count * s.part3.pointsEach;
  return round(max, 4);
}

/**
 * Chấm một bài.
 * @param {object} exam  { sections, keys: { [code]: {part1:[], part2:[], part3:[]} }, tolerance }
 * @param {string} code
 * @param {{part1?:string[], part2?:string[][], part3?:string[]}} answers
 */
export function gradeResult(exam, code, answers) {
  const s = exam.sections;
  const key = exam.keys?.[code] ?? {};
  const tolerance = Number(exam.tolerance) || 0;
  const detail = { part1: [], part2: [], part3: [] };
  let total = 0;
  let max = 0;

  // ----- Phần I -----
  const k1 = Array.isArray(key.part1) ? key.part1 : [];
  for (let q = 0; q < s.part1.count; q += 1) {
    const expected = String(k1[q] ?? '').trim().toUpperCase();
    const got = String(answers.part1?.[q] ?? '').trim().toUpperCase();
    const ok = expected ? answerMatches(expected, got, tolerance) : false;
    const points = ok ? s.part1.pointsEach : 0;
    total += points;
    max += s.part1.pointsEach;
    detail.part1.push({ q, expected, got, ok, points: round(points) });
  }

  // ----- Phần II -----
  const k2 = Array.isArray(key.part2) ? key.part2 : [];
  for (let q = 0; q < s.part2.count; q += 1) {
    const expected = String(k2[q] ?? '');
    const got = (answers.part2?.[q] ?? []).map((x) => String(x ?? '').trim());
    let hit = 0;
    const ideas = [];
    for (let i = 0; i < s.part2.ideas; i += 1) {
      const e = expected[i] ?? '';
      const g = got[i] ?? '';
      const ok = e === '*' ? !!g : !!e && e === g;
      if (ok) hit += 1;
      ideas.push({ i, expected: e, got: g, ok });
    }
    const points = hit > 0 ? (s.part2.points?.[hit - 1] ?? 0) : 0;
    total += points;
    max += s.part2.points?.[s.part2.ideas - 1] ?? 0;
    detail.part2.push({ q, expected, got: got.join(''), hit, points: round(points), ideas });
  }

  // ----- Phần III -----
  const k3 = Array.isArray(key.part3) ? key.part3 : [];
  for (let q = 0; q < s.part3.count; q += 1) {
    const expected = String(k3[q] ?? '').trim();
    const got = String(answers.part3?.[q] ?? '').trim();
    const ok = expected ? answerMatches(expected, got, tolerance) : false;
    const points = ok ? s.part3.pointsEach : 0;
    total += points;
    max += s.part3.pointsEach;
    detail.part3.push({ q, expected, got, ok, points: round(points) });
  }

  return {
    score: round(total, 4),
    max: round(max, 4),
    detail,
    correct: {
      part1: detail.part1.filter((x) => x.ok).length,
      part2: detail.part2.reduce((a, x) => a + x.hit, 0),
      part3: detail.part3.filter((x) => x.ok).length,
    },
  };
}

/** Thống kê lớp: phổ điểm, trung bình, trung vị, độ lệch chuẩn, tỉ lệ đúng từng câu. */
export function summarize(exam, results) {
  const list = results.filter((r) => r.examId === exam.id);
  const scores = list.map((r) => Number(r.score) || 0).sort((a, b) => a - b);
  const n = scores.length;
  const mean = n ? scores.reduce((a, b) => a + b, 0) / n : 0;
  const median = n
    ? n % 2
      ? scores[(n - 1) / 2]
      : (scores[n / 2 - 1] + scores[n / 2]) / 2
    : 0;
  const sd =
    n > 1 ? Math.sqrt(scores.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;

  const buckets = Array.from({ length: 10 }, (_, i) => ({
    label: `${i}–${i + 1}`,
    count: 0,
  }));
  for (const s of scores) {
    const i = Math.min(9, Math.max(0, Math.floor(s)));
    buckets[i].count += 1;
  }

  const perQuestion = [];
  const s = exam.sections;
  for (let q = 0; q < s.part1.count; q += 1) {
    let ok = 0;
    let total = 0;
    for (const r of list) {
      const d = r.detail?.part1?.[q];
      if (!d) continue;
      total += 1;
      if (d.ok) ok += 1;
    }
    perQuestion.push({ section: 'I', q: q + 1, ok, total, rate: total ? ok / total : 0 });
  }
  for (let q = 0; q < s.part2.count; q += 1) {
    let ok = 0;
    let total = 0;
    for (const r of list) {
      const d = r.detail?.part2?.[q];
      if (!d) continue;
      total += 1;
      if (d.hit === s.part2.ideas) ok += 1;
    }
    perQuestion.push({ section: 'II', q: q + 1, ok, total, rate: total ? ok / total : 0 });
  }
  for (let q = 0; q < s.part3.count; q += 1) {
    let ok = 0;
    let total = 0;
    for (const r of list) {
      const d = r.detail?.part3?.[q];
      if (!d) continue;
      total += 1;
      if (d.ok) ok += 1;
    }
    perQuestion.push({ section: 'III', q: q + 1, ok, total, rate: total ? ok / total : 0 });
  }

  return {
    n,
    mean: round(mean),
    median: round(median),
    sd: round(sd),
    min: n ? scores[0] : 0,
    max: n ? scores[n - 1] : 0,
    buckets,
    perQuestion,
    scores,
  };
}
