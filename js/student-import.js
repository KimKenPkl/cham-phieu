/**
 * Đọc bảng danh sách học sinh (CSV hoặc XLSX) — thuần logic, test được bằng Node.
 * Hỗ trợ mẫu DSHS của TNMaker Limited: STT | Name | SBD | Phòng thi | Lớp
 * và các tiêu đề tiếng Việt tương đương.
 */

export const normHeader = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

const ALIASES = {
  name: ['ten', 'ho ten', 'ho va ten', 'ten hoc sinh', 'ho ten hoc sinh', 'ho va ten hoc sinh', 'name', 'student', 'student name', 'full name', 'fullname'],
  sbd: ['sbd', 'so bao danh', 'ma hs', 'ma hoc sinh', 'ma so bao danh', 'id', 'code'],
  className: ['lop', 'lop hoc', 'ten lop', 'class', 'classname', 'class name'],
  room: ['phong thi', 'phong', 'so phong thi', 'room', 'exam room', 'phong hoc'],
};

const hits = (h) => {
  for (const [key, names] of Object.entries(ALIASES)) if (names.includes(h)) return key;
  return null;
};

/**
 * @param {Array<Array<string|number>>} rows
 * @returns {{ data: Array<{name:string,sbd:string,className:string,room:string}>, hasHeader:boolean, headerRow:number }}
 */
export function parseStudentTable(rows) {
  const table = (rows || [])
    .map((r) => (Array.isArray(r) ? r : []).map((v) => (v == null ? '' : String(v).trim())))
    .filter((r) => r.some((v) => v !== ''));
  if (!table.length) return { data: [], hasHeader: false, headerRow: -1 };

  let headerRow = -1;
  let idx = null;
  for (let r = 0; r < Math.min(8, table.length); r += 1) {
    const mapped = { name: -1, sbd: -1, className: -1, room: -1 };
    let matched = 0;
    table[r].forEach((cell, c) => {
      const key = hits(normHeader(cell));
      if (key && mapped[key] < 0) {
        mapped[key] = c;
        matched += 1;
      }
    });
    // Cần ít nhất 2 cột nhận diện được (thường gặp: Name + SBD, hoặc SBD + Lớp)
    if (matched >= 2 && (mapped.name >= 0 || mapped.sbd >= 0)) {
      headerRow = r;
      idx = mapped;
      break;
    }
  }

  const hasHeader = headerRow >= 0;
  if (!hasHeader) idx = { name: 0, sbd: 1, className: 2, room: 3 };

  const data = [];
  for (let r = hasHeader ? headerRow + 1 : 0; r < table.length; r += 1) {
    const row = table[r];
    const pick = (c) => (c >= 0 && c < row.length ? String(row[c] ?? '').trim() : '');
    const name = pick(idx.name);
    const sbd = pick(idx.sbd).replace(/\s+/g, '');
    const className = pick(idx.className);
    const room = pick(idx.room);
    if (!name && !sbd) continue;
    data.push({ name, sbd, className, room });
  }

  return { data, hasHeader, headerRow };
}

/** Mẫu file DSHS (giống cột TNMaker Limited). */
export const STUDENT_TEMPLATE_ROWS = [
  ['STT', 'Name', 'SBD', 'Phòng thi', 'Lớp'],
  [1, 'Nguyễn Văn A', '12000001', 11, '11A3'],
  [2, 'Trần Thị B', '12000002', 11, '11A3'],
  [3, 'Lê Văn C', '12000003', 12, '11A4'],
];
