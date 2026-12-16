import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { buildSheet, PAGE, MARKERS } from '../js/layout.js';
import {
  answerMatches,
  cloneSections,
  gradeResult,
  summarize,
  totalMax,
} from '../js/grader.js';
import { zipStore, unzipStore, crc32 } from '../js/zip.js';
import { renderSheetImage } from '../js/raster.js';
import { decodeSheet } from '../js/omr.js';

let passed = 0;
const failures = [];

function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log('ok    ' + name);
  } catch (err) {
    failures.push({ name, err });
    console.log('FAIL  ' + name + '\n      ' + err.message);
  }
}

// ---------------------------------------------------------------- layout

test('layout 3 phần nằm trong trang và đủ số bong bóng', () => {
  const sheet = buildSheet('3part');
  const sbd = sheet.bubbles.filter((b) => b.section === 'sbd').length;
  const code = sheet.bubbles.filter((b) => b.section === 'code').length;
  const p1 = sheet.bubbles.filter((b) => b.section === 'part1').length;
  const p2 = sheet.bubbles.filter((b) => b.section === 'part2').length;
  const p3 = sheet.bubbles.filter((b) => b.section === 'part3').length;

  assert.equal(sbd, 80);
  assert.equal(code, 40);
  assert.equal(p1, 18 * 4);
  assert.equal(p2, 4 * 4 * 2);
  assert.equal(p3, 6 * 4 * 11);

  for (const b of sheet.bubbles) {
    assert.ok(b.x - b.r > 4 && b.x + b.r < PAGE.w - 4, `bong bóng ngoài trang x=${b.x}`);
    assert.ok(b.y - b.r > 4 && b.y + b.r < PAGE.h - 4, `bong bóng ngoài trang y=${b.y}`);
  }
});

test('layout 120 câu có 120 câu × 4 lựa chọn', () => {
  const sheet = buildSheet('120q');
  const p1 = sheet.bubbles.filter((b) => b.section === 'part1');
  assert.equal(p1.length, 120 * 4);
  assert.equal(Math.max(...p1.map((b) => b.q)) + 1, 120);
  for (const b of p1) {
    assert.ok(b.y - b.r > 4 && b.y + b.r < PAGE.h - 4);
  }
});

test('marker ở đúng 4 góc và đối xứng', () => {
  assert.equal(MARKERS.length, 4);
  assert.ok(Math.abs(MARKERS[0].x - (PAGE.w - MARKERS[1].x)) < 1e-9);
  assert.ok(Math.abs(MARKERS[0].y - MARKERS[1].y) < 1e-9);
  assert.ok(MARKERS[0].x < 40 && MARKERS[0].y < 40);
});

// ---------------------------------------------------------------- grader

test('chuẩn hoá số và so khớp nhiều đáp án', () => {
  assert.equal(answerMatches('1,5', '1.5'), true);
  assert.equal(answerMatches('1.5', ' 1,50 '), true);
  assert.equal(answerMatches('A|C', 'C'), true);
  assert.equal(answerMatches('A|C', 'B'), false);
  assert.equal(answerMatches('*', 'D'), true);
  assert.equal(answerMatches('0,25', '0,250'), true);
  assert.equal(answerMatches('7', '7,01'), false);
  assert.equal(answerMatches('7', '7,01', 0.02), true);
});

test('chấm phần I/II/III đúng thang điểm', () => {
  const exam = {
    id: 'e1',
    sections: cloneSections('3part'),
    keys: {
      101: {
        part1: ['A', 'C', 'B', 'D'],
        part2: ['ĐSĐS'],
        part3: ['1,5'],
      },
    },
    tolerance: 0,
  };
  const answers = {
    part1: ['A', 'C', 'A', ''],
    part2: [['Đ', 'S', 'Đ', 'S']],
    part3: ['1.5'],
  };
  const r = gradeResult(exam, '101', answers);
  assert.equal(r.detail.part1[0].ok, true);
  assert.equal(r.detail.part1[1].ok, true);
  assert.equal(r.detail.part1[2].ok, false);
  assert.equal(r.detail.part1[3].ok, false);
  assert.equal(r.detail.part2[0].hit, 4);
  assert.equal(r.detail.part2[0].points, 1);
  assert.equal(r.detail.part3[0].ok, true);
  assert.equal(r.score, 0.25 + 0.25 + 1 + 0.25);
});

test('phần II cho điểm từng mức 1–4 ý đúng', () => {
  const exam = {
    id: 'e2',
    sections: cloneSections('3part'),
    keys: { 101: { part2: ['ĐSĐS'] } },
    tolerance: 0,
  };
  const cases = [
    [['Đ', 'S', 'Đ', 'S'], 1],
    [['Đ', 'S', 'Đ', 'S'], 1],
    [['Đ', 'S', '', ''], 0.25],
    [['Đ', '', '', ''], 0.1],
    [['', '', '', ''], 0],
    [['S', 'S', 'Đ', 'S'], 0.5],
  ];
  for (const [got, expected] of cases) {
    const r = gradeResult(exam, '101', { part2: [got] });
    assert.equal(r.detail.part2[0].points, expected, JSON.stringify(got));
  }
});

test('tổng điểm tối đa của phiếu 3 phần = 10', () => {
  const exam = { id: 'e3', sections: cloneSections('3part') };
  assert.equal(totalMax(exam), 10);
});

test('thống kê lớp: trung bình, trung vị, phổ điểm', () => {
  const exam = { id: 'e4', sections: cloneSections('3part') };
  const results = [
    { examId: 'e4', score: 8, detail: {} },
    { examId: 'e4', score: 6, detail: {} },
    { examId: 'e4', score: 10, detail: {} },
    { examId: 'other', score: 1, detail: {} },
  ];
  const s = summarize(exam, results);
  assert.equal(s.n, 3);
  assert.equal(s.mean, 8);
  assert.equal(s.median, 8);
  assert.equal(s.max, 10);
  assert.equal(s.min, 6);
  assert.equal(s.buckets[9].count, 1);
});

// ---------------------------------------------------------------- zip

test('ZIP store: nén và giải nén giữ nguyên nội dung', () => {
  const enc = new TextEncoder();
  const a = enc.encode('{"hello":"xin chào"}');
  const b = new Uint8Array([1, 2, 3, 4, 255]);
  const zip = zipStore([
    { name: 'data.json', data: a },
    { name: 'photos/x.jpg', data: b },
  ]);
  assert.equal(zip[0], 0x50);
  assert.equal(zip[1], 0x4b);
  const files = unzipStore(zip);
  assert.equal(files.length, 2);
  assert.equal(new TextDecoder().decode(files[0].data), '{"hello":"xin chào"}');
  assert.deepEqual(Array.from(files[1].data), [1, 2, 3, 4, 255]);
  assert.equal(crc32(a), crc32(new Uint8Array(a)));
});

// ---------------------------------------------------------------- OMR

function makeExam() {
  return {
    id: 'omr',
    sheetKind: '3part',
    sections: cloneSections('3part'),
    keys: {
      101: {
        part1: ['A', 'C', 'B', 'D', 'A', 'B', 'C', 'D', 'A', 'B', 'C', 'D', 'A', 'B', 'C', 'D', 'A', 'B'],
        part2: ['ĐSĐS', 'SĐSĐ', 'ĐĐSS', 'SSĐĐ'],
        part3: ['1,5', '12', '0,25', '7', '100', '3,14'],
      },
    },
    tolerance: 0,
  };
}

function roundTrip(marks, opts = {}) {
  const exam = makeExam();
  const image = renderSheetImage('3part', marks, opts);
  const sheet = buildSheet('3part');
  return decodeSheet(image, sheet, { maxWidth: 1600 });
}

test('OMR đọc đúng phiếu phẳng, không nghiêng', () => {
  const exam = makeExam();
  const keys = exam.keys[101];
  const marks = {
    sbd: '00123456',
    code: '101',
    part1: keys.part1,
    part2: keys.part2,
    part3: keys.part3,
  };
  const r = roundTrip(marks, { pxPerMm: 4 });

  assert.equal(r.sbd, '00123456');
  assert.equal(r.code, '101');
  assert.deepEqual(r.answers.part1, keys.part1);
  assert.deepEqual(r.answers.part2.map((x) => x.join('')), keys.part2);
  for (let i = 0; i < keys.part3.length; i += 1) {
    assert.ok(
      answerMatches(keys.part3[i], r.answers.part3[i]),
      `phần III câu ${i + 1}: đọc "${r.answers.part3[i]}" thay vì "${keys.part3[i]}"`
    );
  }
  assert.ok(r.flags.length === 0, 'không được có cảnh báo: ' + JSON.stringify(r.flags));
});

test('OMR chịu được ảnh xoay 2°', () => {
  const exam = makeExam();
  const keys = exam.keys[101];
  const marks = {
    sbd: '00000007',
    code: '0101',
    part1: keys.part1,
    part2: keys.part2,
    part3: keys.part3,
  };
  const r = roundTrip(marks, { pxPerMm: 3.4, rotateDeg: 2 });
  assert.equal(r.sbd, '00000007');
  assert.equal(r.code, '0101');
  assert.deepEqual(r.answers.part1, keys.part1);
  assert.deepEqual(r.answers.part2.map((x) => x.join('')), keys.part2);
});

test('OMR phát hiện tô hai ô (ambiguous)', () => {
  const sheet = buildSheet('3part');
  const marks = {
    code: '101',
    part1: ['AC'],
  };
  const image = renderSheetImage('3part', marks, { pxPerMm: 4 });
  const r = decodeSheet(image, sheet, { maxWidth: 1600 });
  assert.equal(r.answers.part1[0], 'A');
  const double = r.flags.filter((f) => f.type === 'double');
  assert.ok(double.length >= 1, 'phải có cờ tô hai ô: ' + JSON.stringify(r.flags));
});

test('OMR đọc phiếu 120 câu', () => {
  const sheet = buildSheet('120q');
  const part1 = Array.from({ length: 120 }, (_, i) => 'ABCD'[i % 4]);
  const image = renderSheetImage('120q', { sbd: '12345678', code: '202', part1 }, { pxPerMm: 3.6 });
  const r = decodeSheet(image, sheet, { maxWidth: 1600 });
  assert.equal(r.sbd, '12345678');
  assert.equal(r.code, '202');
  assert.deepEqual(r.answers.part1, part1);
});

test('OMR báo lỗi rõ khi ảnh trắng không có ô định vị', () => {
  const sheet = buildSheet('3part');
  const blank = {
    width: 400,
    height: 560,
    data: new Uint8ClampedArray(400 * 560 * 4).fill(255),
  };
  assert.throws(() => decodeSheet(blank, sheet), /ô đen định vị/);
});

const { importAnswerKeys } = await import('../js/key-import.js');

test('Nhập bảng ngang SmartTest/YoungMix, giữ mã có số 0 đầu', () => {
  const nums = (n) => Array.from({ length: n }, (_, i) => String(i + 1));
  for (const tfCount of [16, 32]) {
    const header = ['Đề\\câu', ...nums(40), ...nums(tfCount / 4).flatMap((q) => [...'abcd'].map((x) => q + x)), ...nums(6)];
    const row = ['0101', ...Array(12).fill('A'), ...Array(28).fill(''), ...Array(4).fill(['D', 'S', 'D', 'S']).flat(), ...Array(tfCount - 16).fill(''), ...Array(6).fill('1,5')];
    const { codes, keys } = importAnswerKeys([[header, row]], cloneSections('12-4-6'));
    assert.deepEqual(codes, ['0101']);
    assert.equal(keys['0101'].part2[3], 'ĐSĐS');
    assert.equal(keys['0101'].part3[5], '1,5');
    assert.throws(() => importAnswerKeys([[header, row]], cloneSections('3part')), /thiếu hoặc sai/);
  }
});

test('Nhập bảng dọc, không bỏ qua câu thiếu', () => {
  const header = ['Câu\\Mã đề', '101'];
  const rows = [...Array(18).fill('A'), ...Array(4).fill('ĐSĐS'), ...Array(6).fill('0')].map((v, i) => [i + 1, v]);
  assert.equal(importAnswerKeys([[header, ...rows]], cloneSections('3part')).keys[101].part3[5], '0');
  assert.throws(() => importAnswerKeys([[header, ...rows.slice(1)]], cloneSections('3part')), /câu 1/);
});

test('OMR đọc phiếu 12/4/6 và chấm đúng thang 10', () => {
  const exam = makeExam();
  exam.sections = cloneSections('12-4-6');
  const key = exam.keys[101];
  key.part1.length = 12;
  const result = decodeSheet(renderSheetImage('12-4-6', { code: '101', ...key }), buildSheet('12-4-6'));
  assert.equal(result.code, '101');
  assert.equal(gradeResult(exam, result.code, result.answers).score, 10);
});

const { validateBackupData } = await import('../js/backup.js');
const { planRegrade } = await import('../js/state.js');
const { readXlsx } = await import('../js/xlsx.js');

test('Sao lưu: chấp nhận định danh cũ/mới, chặn dữ liệu hỏng trước khi ghi đè', () => {
  const base = {
    version: 1,
    exams: [{ id: 'exam1' }],
    students: [{ id: 'stu1' }],
    results: [{ id: 'res1' }],
    photos: [{ id: 'photo1', file: 'photos/photo1.jpg' }],
    settings: {},
  };
  for (const app of ['cham-phieu', 'kim-grade']) {
    assert.equal(validateBackupData({ ...base, app }, new Set(['photos/photo1.jpg'])).exams.length, 1);
  }
  assert.throws(() => validateBackupData({ ...base, app: 'kim-grade', results: [{ id: 'x' }, { id: 'x' }] }), /trùng/);
  assert.throws(() => validateBackupData({ ...base, app: 'kim-grade', exams: [{}] }), /thiếu mã/);
  assert.throws(() => validateBackupData({ ...base, app: 'kim-grade' }, new Set()), /thiếu tệp ảnh/);
  assert.throws(() => validateBackupData({ ...base, app: 'ung-dung-khac' }), /ứng dụng khác/);
});

test('Chấm lại: sửa đáp án tính lại điểm và đếm bài thay đổi', () => {
  const exam = {
    id: 'regrade',
    sections: cloneSections('3part'),
    keys: { 101: { part1: ['B'], part2: ['ĐSĐS'], part3: ['2'] } },
    tolerance: 0,
  };
  const results = [
    { id: 'r1', code: '101', score: 0, max: 10, answers: { part1: ['B'], part2: [['Đ', 'S', 'Đ', 'S']], part3: ['2'] } },
    { id: 'r2', code: '999', score: 5, max: 10, answers: { part1: ['A'] } },
  ];
  const planned = planRegrade(exam, results, '2026-12-16T00:00:00.000Z');
  assert.equal(planned.changed, 1);
  assert.equal(planned.updates.length, 1);
  assert.equal(planned.updates[0].score, 1.5);
  assert.equal(planned.updates[0].updatedAt, '2026-12-16T00:00:00.000Z');
});

async function testAsync(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log('ok    ' + name);
  } catch (err) {
    failures.push({ name, err });
    console.log('FAIL  ' + name + '\n      ' + err.message);
  }
}

await testAsync('Đọc tệp XLSX thật rồi nhập đáp án bảng dọc', async () => {
  const esc = (v) => String(v).replaceAll('&', '&amp;').replaceAll('<', '&lt;');
  const cell = (ref, value) => `<c r="${ref}" t="inlineStr"><is><t>${esc(value)}</t></is></c>`;
  const answers = [...Array(18).fill('A'), ...Array(4).fill('ĐSĐS'), ...Array(6).fill('1,5')];
  const rows = [
    `<row r="1">${cell('A1', 'Câu\\Mã đề')}${cell('B1', '0101')}</row>`,
    ...answers.map((v, i) => `<row r="${i + 2}">${cell(`A${i + 2}`, i + 1)}${cell(`B${i + 2}`, v)}</row>`),
  ].join('');
  const enc = new TextEncoder();
  const xlsx = zipStore([
    { name: '[Content_Types].xml', data: enc.encode('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>') },
    { name: 'xl/workbook.xml', data: enc.encode('<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Dap an" sheetId="1" r:id="rId1"/></sheets></workbook>') },
    { name: 'xl/_rels/workbook.xml.rels', data: enc.encode('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>') },
    { name: 'xl/worksheets/sheet1.xml', data: enc.encode(`<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`) },
  ]);
  const sheets = await readXlsx(xlsx);
  const imported = importAnswerKeys(sheets, cloneSections('3part'));
  assert.deepEqual(imported.codes, ['0101']);
  assert.equal(imported.keys['0101'].part2[3], 'ĐSĐS');
  assert.equal(imported.keys['0101'].part3[5], '1,5');
});

test('PWA: manifest, service worker và phiên bản đồng bộ', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const manifest = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const backupUi = readFileSync(new URL('../js/ui/backup.js', import.meta.url), 'utf8');
  const androidManifest = readFileSync(new URL('../android/AndroidManifest.xml', import.meta.url), 'utf8');
  assert.equal(pkg.name, 'kim-grade');
  assert.equal(manifest.name, 'KIM Grade');
  assert.ok(backupUi.includes(`const VERSION = '${pkg.version}'`));
  assert.ok(androidManifest.includes(`android:versionName="${pkg.version.split('.').slice(0, 2).join('.')}"`));
  assert.ok(androidManifest.includes('package="vn.champhieu.app"'), 'giữ package Android để nâng cấp tại chỗ');
  for (const icon of manifest.icons) {
    assert.ok(existsSync(new URL('../' + icon.src.replace('./', ''), import.meta.url)), icon.src);
  }
  const shell = [...sw.matchAll(/'\.\/([^']+)'/g)].map((m) => m[1]).filter(Boolean);
  assert.ok(shell.includes('js/xlsx.js') && shell.includes('js/key-import.js') && shell.includes('js/ui/live-camera.js'));
  for (const file of shell) {
    assert.ok(existsSync(new URL('../' + file, import.meta.url)), `service worker thiếu tệp ${file}`);
  }
});


// ---------------------------------------------------------------- summary

console.log(`\n${passed} test đạt, ${failures.length} lỗi`);
if (failures.length) {
  for (const f of failures) {
    console.error(`\n--- ${f.name}\n${f.err.stack || f.err.message}`);
  }
  process.exit(1);
}
