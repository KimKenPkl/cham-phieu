import { normalizeNum } from './grader.js';

const cell = (v) => String(v ?? '').trim();
const heading = (v) => cell(v).toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replaceAll('đ', 'd').replace(/\s/g, '');
const tf = (v) => cell(v).toUpperCase().replaceAll('D', 'Đ');

export function importAnswerKeys(sheets, sections) {
  const matrix = sheets.find((rows) => ['de\\cau', 'cau\\made'].includes(heading(rows[0]?.[0])));
  if (!matrix) throw new Error('Không tìm thấy bảng đáp án có tiêu đề “Đề\\câu” hoặc “Câu\\Mã đề”.');
  const [header, ...rows] = matrix;
  const { count: n1 } = sections.part1;
  const { count: n2, ideas } = sections.part2;
  const { count: n3 } = sections.part3;
  const keys = Object.create(null);
  const codes = [];

  function add(rawCode, answers) {
    const code = cell(rawCode);
    if (!answers.some(Boolean)) return;
    if (!/^\d{1,4}$/.test(code) || Object.hasOwn(keys, code) || codes.length >= 20) {
      throw new Error(`Mã đề “${code}” không hợp lệ, bị trùng hoặc tệp có hơn 20 mã đề.`);
    }
    if (answers.slice(n1 + n2 + n3).some(Boolean)) throw new Error(`Mã ${code} có câu ngoài loại phiếu đã chọn.`);
    const part1 = Array.from({ length: n1 }, (_, i) => cell(answers[i]).toUpperCase());
    const part2 = Array.from({ length: n2 }, (_, i) => tf(answers[n1 + i]));
    const part3 = Array.from({ length: n3 }, (_, i) => cell(answers[n1 + n2 + i]));
    const valid = [
      [part1, (v) => /^[A-D](?:\|[A-D])*$/.test(v)],
      [part2, (v) => v.length === ideas && /^[ĐS*]+$/.test(v)],
      [part3, (v) => v.split('|').every((x) => Number.isFinite(normalizeNum(x)))],
    ];
    for (const [i, [part, test]] of valid.entries()) {
      const bad = part.findIndex((v) => !test(v));
      if (bad >= 0) throw new Error(`Mã ${code}, phần ${['I', 'II', 'III'][i]}, câu ${bad + 1}: thiếu hoặc sai đáp án. Kiểm tra loại phiếu và thang điểm trước khi chấm.`);
    }
    codes.push(code);
    keys[code] = { part1, part2, part3 };
  }

  if (heading(header[0]) === 'cau\\made') {
    const byQuestion = new Map();
    for (const row of rows) {
      if (!row.slice(1).some((v) => cell(v))) continue;
      const q = Number(cell(row[0]));
      if (!Number.isInteger(q) || q < 1 || q > n1 + n2 + n3 || byQuestion.has(q)) {
        throw new Error('Bảng dọc có số câu trùng hoặc không khớp loại phiếu.');
      }
      byQuestion.set(q, row);
    }
    for (let col = 1; col < header.length; col += 1) {
      add(header[col], Array.from({ length: n1 + n2 + n3 }, (_, q) => cell(byQuestion.get(q + 1)?.[col])));
    }
  } else {
    const startTF = header.findIndex((v) => heading(v) === '1a');
    const end = header.reduce((last, v, i) => cell(v) ? i + 1 : last, 0);
    const startShort = startTF < 0 ? end : header.findIndex((v, i) => i > startTF && cell(v) === '1');
    const indices = (from, to, label) => {
      const result = new Map();
      for (let i = from; i < to; i += 1) {
        const id = heading(header[i]);
        if (!id || result.has(id)) throw new Error(`Tiêu đề ${label} không hợp lệ.`);
        result.set(id, i);
      }
      return result;
    };
    if (startShort < 0) throw new Error('Không thấy tiêu đề phần trả lời ngắn.');
    const p1 = indices(1, startTF < 0 ? end : startTF, 'phần I');
    const p2 = indices(startTF < 0 ? end : startTF, startShort, 'phần II');
    const p3 = indices(startShort, end, 'phần III');
    const a = Array.from({ length: n1 }, (_, i) => p1.get(String(i + 1)));
    const b = Array.from({ length: n2 }, (_, q) => Array.from({ length: ideas }, (_, i) => p2.get(`${q + 1}${'abcd'[i]}`)));
    const c = Array.from({ length: n3 }, (_, i) => p3.get(String(i + 1)));
    const used = new Set([...a, ...b.flat(), ...c]);
    for (const row of rows) {
      if (!row.slice(1).some((v) => cell(v))) continue;
      if (row.some((v, i) => i && !used.has(i) && cell(v))) throw new Error(`Mã ${cell(row[0])} có câu ngoài loại phiếu đã chọn.`);
      add(row[0], [
        ...a.map((i) => cell(row[i])),
        ...b.map((group) => group.map((i) => tf(row[i]) || '?').join('')),
        ...c.map((i) => cell(row[i])),
      ]);
    }
  }
  if (!codes.length) throw new Error('Không có mã đề nào chứa đáp án.');
  return { codes, keys };
}
