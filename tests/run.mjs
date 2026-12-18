import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { buildSheet, PAGE, MARKERS } from '../js/layout.js';
import {
  answerMatches,
  choiceMatches,
  cloneSections,
  gradeResult,
  sectionOffsets,
  sectionsForCode,
  subjectOfCode,
  summarize,
  totalMax,
} from '../js/grader.js';
import { writeXlsx, readXlsx } from '../js/xlsx.js';
import { parseStudentTable, STUDENT_TEMPLATE_ROWS } from '../js/student-import.js';
import { zipStore, unzipStore, crc32 } from '../js/zip.js';
import { renderSheetImage } from '../js/raster.js';
import { decodeSheet, detectMarkers } from '../js/omr.js';
import {
  DEVICE_PROFILES,
  SCAN_MIN_WIDTH,
  classifyDevice,
  createAdaptiveTuner,
  detectDeviceProfile,
} from '../js/device.js';
import { parseQr, qrMatrix, readQrPixels } from '../js/qr.js';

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
  assert.equal(answerMatches('*', ''), true);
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
  assert.equal(r.answers.part1[0], 'AC');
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

// ------------------------------------------------- hồ sơ thiết bị / thích ứng

test('Hồ sơ thiết bị: phân loại đúng và tham số quét luôn trên sàn an toàn', () => {
  assert.equal(classifyDevice({ memory: 2, cores: 4, mobile: true }), 'low');
  assert.equal(classifyDevice({ memory: 3, cores: 4, mobile: true }), 'low');
  assert.equal(classifyDevice({ memory: 4, cores: 8, mobile: true }), 'mid');
  assert.equal(classifyDevice({ memory: 8, cores: 8, mobile: true }), 'high');
  assert.equal(classifyDevice({ memory: 0, cores: 4, mobile: false }), 'low');
  assert.equal(classifyDevice({ memory: 0, cores: 8, mobile: false }), 'high');

  for (const [tier, profile] of Object.entries(DEVICE_PROFILES)) {
    assert.equal(profile.tier, tier);
    assert.ok(profile.scanMaxWidth >= SCAN_MIN_WIDTH, `${tier}: ảnh quét quá nhỏ`);
    assert.ok(profile.previewMaxWidth > 0 && profile.cameraDecodeHeight > 0, tier);
    assert.ok(profile.qrFallbackDim >= profile.qrScanDim, `${tier}: QR dự phòng phải nét hơn`);
    assert.ok(profile.cameraInterval >= 100 && profile.cameraInterval <= 1000, tier);
  }

  const androidYeu = detectDeviceProfile({
    userAgent: 'Mozilla/5.0 (Linux; Android 12; SM-A035F)',
    deviceMemory: 2,
    hardwareConcurrency: 4,
    userAgentData: { mobile: true },
  });
  assert.equal(androidYeu.tier, 'low');
  const mayManh = detectDeviceProfile({
    userAgent: 'Mozilla/5.0 (Linux; Android 14)',
    deviceMemory: 8,
    hardwareConcurrency: 8,
    userAgentData: { mobile: true },
  });
  assert.equal(mayManh.tier, 'high');
});

test('Bộ điều tiết: máy chậm hạ dần độ phân giải nhưng không xuống dưới sàn', () => {
  const tuner = createAdaptiveTuner(DEVICE_PROFILES.high);
  const start = tuner.width;
  assert.equal(tuner.record(100), false, 'một ảnh nhanh không đổi gì');
  assert.equal(tuner.record(600), false, 'một ảnh chậm chưa đủ để hạ');
  assert.equal(tuner.record(600), true, 'hai ảnh chậm liên tiếp phải hạ');
  assert.ok(tuner.width < start);
  for (let i = 0; i < 40; i += 1) tuner.record(900);
  assert.equal(tuner.width, SCAN_MIN_WIDTH, 'không được hạ dưới sàn');
});

test('OMR giữ nguyên kết quả ở các cỡ ảnh quét thích ứng', () => {
  const exam = makeExam();
  const keys = exam.keys[101];
  const marks = {
    sbd: '00123456',
    code: '101',
    part1: keys.part1,
    part2: keys.part2,
    part3: keys.part3,
  };
  const sheet = buildSheet('3part');
  const image = renderSheetImage('3part', marks, { pxPerMm: 11 }); // ~2310 px như ảnh điện thoại
  const high = decodeSheet(image, sheet, { maxWidth: DEVICE_PROFILES.high.scanMaxWidth });
  const low = decodeSheet(image, sheet, { maxWidth: DEVICE_PROFILES.low.scanMaxWidth });
  const floor = decodeSheet(image, sheet, { maxWidth: SCAN_MIN_WIDTH });

  for (const r of [low, floor]) {
    assert.equal(r.sbd, high.sbd);
    assert.equal(r.code, high.code);
    assert.deepEqual(r.answers, high.answers);
  }
  assert.deepEqual(high.answers.part1, keys.part1);

  const markers = detectMarkers(image, sheet, { maxWidth: DEVICE_PROFILES.high.scanMaxWidth });
  assert.equal(markers.length, 4);
  for (let i = 0; i < 4; i += 1) {
    assert.ok(Math.abs(markers[i].x - high.markers[i].x) < 0.01, `marker ${i} lệch x`);
    assert.ok(Math.abs(markers[i].y - high.markers[i].y) < 0.01, `marker ${i} lệch y`);
  }
  const blank = { width: 400, height: 560, data: new Uint8ClampedArray(400 * 560 * 4).fill(255) };
  assert.throws(() => detectMarkers(blank, sheet), (err) => err.code === 'MARKERS_NOT_FOUND');
});

const { importAnswerKeys, importCentralKeys, isValidPart3Key, normalizePart3Key } = await import('../js/key-import.js');

function centralMatrix(codes = ['0111', '0212', '0312', '0401']) {
  const shape = {
    '0111': [18, 4, 6],
    '0212': [24, 4, 0],
    '0312': [12, 2, 6],
    '0401': [40, 0, 0],
  };
  const header = ['Câu\\Mã đề', ...codes];
  const rows = [];
  for (let q = 1; q <= 56; q += 1) {
    const row = [q];
    for (const c of codes) {
      const [n1, n2, n3] = shape[c];
      let v = '';
      if (q <= 40) v = q <= n1 ? 'ABCD'[(q - 1) % 4] : '';
      else if (q <= 48) v = q - 40 <= n2 ? ['ĐSĐS', 'SĐĐS', 'ĐĐSS', 'SSĐĐ'][(q - 41) % 4] : '';
      else v = q - 48 <= n3 ? String(q - 48) : '';
      row.push(v);
    }
    rows.push(row);
  }
  return { header, rows };
}

test('chấm tập trung: nhập bảng Câu\\Mã đề, suy ra số câu dùng từng mã', () => {
  const { header, rows } = centralMatrix();
  const res = importCentralKeys([[['Ghi chú'], ['Đáp án chế độ tổng hợp']], [header, ...rows]]);
  assert.deepEqual(res.codes, ['0111', '0212', '0312', '0401']);
  assert.deepEqual(res.codeSections['0111'], { part1: 18, part2: 4, part3: 6 });
  assert.deepEqual(res.codeSections['0212'], { part1: 24, part2: 4, part3: 0 });
  assert.deepEqual(res.codeSections['0312'], { part1: 12, part2: 2, part3: 6 });
  assert.deepEqual(res.codeSections['0401'], { part1: 40, part2: 0, part3: 0 });
  assert.equal(res.keys['0111'].part1.length, 18);
  assert.equal(res.keys['0111'].part2.length, 4);
  assert.equal(res.keys['0111'].part2[0], 'ĐSĐS');
  assert.equal(res.keys['0111'].part3[5], '6');
  assert.equal(res.keys['0401'].part1.length, 40);
  assert.equal(res.keys['0401'].part2.length, 0);
  assert.throws(
    () => importCentralKeys([[['Câu\\Mã đề', '0199'], [41, 'ĐS']]]),
    /cần 4 ký tự Đ\/S/
  );
});

test('mã đề: môn suy từ 2 chữ số đầu, cấu trúc câu theo mã và vị trí câu trên phiếu', () => {
  const exam = {
    central: true,
    sections: {
      part1: { count: 40, pointsEach: 0.25 },
      part2: { count: 8, ideas: 4, points: [0.1, 0.25, 0.5, 1] },
      part3: { count: 6, pointsEach: 0.25, digits: 4 },
    },
    codeSections: { '0312': { part1: 12, part2: 2, part3: 6 }, '0111': { part1: 18, part2: 4, part3: 6 } },
  };
  assert.equal(subjectOfCode('0111'), '01');
  assert.equal(subjectOfCode('0312'), '03');
  assert.equal(subjectOfCode('101'), '1');
  assert.equal(subjectOfCode('abc'), '');
  const s = sectionsForCode(exam, '0312');
  assert.equal(s.part1.count, 12);
  assert.equal(s.part2.count, 2);
  assert.equal(s.part3.count, 6);
  assert.equal(sectionsForCode(exam, '9999').part1.count, 40);
  assert.deepEqual(sectionOffsets(exam, '0312'), { part1: 0, part2: 40, part3: 48 });
  const plain = { sections: cloneSections('3part'), codeSections: { 101: { part1: 10, part2: 2, part3: 1 } } };
  assert.deepEqual(sectionOffsets(plain, '101'), { part1: 0, part2: 10, part3: 12 });
});

test('chấm tập trung: câu để trắng trong đáp án không tính vào điểm tối đa', () => {
  const { header, rows } = centralMatrix(['0111', '0212', '0312', '0401']);
  const imported = importCentralKeys([[header, ...rows]]);
  const exam = {
    id: 'central',
    central: true,
    sections: {
      part1: { count: 40, pointsEach: 0.25 },
      part2: { count: 8, ideas: 4, points: [0.1, 0.25, 0.5, 1] },
      part3: { count: 6, pointsEach: 0.25, digits: 4 },
    },
    codeSections: imported.codeSections,
    keys: imported.keys,
  };
  assert.equal(totalMax(exam, '0111'), 10);
  assert.equal(totalMax(exam, '0212'), 10);
  assert.equal(totalMax(exam, '0312'), 6.5);
  assert.equal(totalMax(exam, '0401'), 10);

  const answersFor = (code) => ({
    part1: imported.keys[code].part1.slice(),
    part2: imported.keys[code].part2.map((x) => [...x]),
    part3: imported.keys[code].part3.slice(),
  });
  const g = gradeResult(exam, '0312', answersFor('0312'));
  assert.equal(g.max, 6.5);
  assert.equal(g.score, 6.5);
  assert.equal(g.detail.part1.length, 12);
  assert.equal(g.detail.part2.length, 2);
  assert.equal(g.detail.part3.length, 6);
  assert.equal(g.detail.part1.some((x) => x.skipped), false);

  const gAll = gradeResult(exam, '0401', answersFor('0401'));
  assert.equal(gAll.score, 10);
  assert.equal(gAll.max, 10);
  assert.equal(gAll.detail.part2.length, 0);
});

test('DSHS: đọc bảng có tiêu đề (giữ SBD 8 số) và bảng không tiêu đề', () => {
  const withHeader = parseStudentTable([
    ['STT', 'Name', 'SBD', 'Phòng thi', 'Lớp'],
    [1, 'Nguyễn Văn A', '01200001', 11, '11A3'],
    [2, 'Trần Thị B', '01200002', '12', '11A4'],
  ]);
  assert.equal(withHeader.hasHeader, true);
  assert.equal(withHeader.data.length, 2);
  assert.deepEqual(withHeader.data[0], { name: 'Nguyễn Văn A', sbd: '01200001', className: '11A3', room: '11' });

  const alias = parseStudentTable([
    ['Họ và tên', 'Số báo danh', 'Lớp', 'Phòng'],
    ['Lê Văn C', 12000003, '11A3', 12],
  ]);
  assert.equal(alias.hasHeader, true);
  assert.deepEqual(alias.data[0], { name: 'Lê Văn C', sbd: '12000003', className: '11A3', room: '12' });

  const bare = parseStudentTable([['Lê Văn D', '01200004', '11A5', '13']]);
  assert.equal(bare.hasHeader, false);
  assert.deepEqual(bare.data[0], { name: 'Lê Văn D', sbd: '01200004', className: '11A5', room: '13' });

  const tpl = parseStudentTable(STUDENT_TEMPLATE_ROWS);
  assert.equal(tpl.data.length, 3);
  assert.equal(tpl.data[0].room, '11');
});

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

// ---------------------------------------------------------------- XLSX roundtrip

try {
  const sheets = [
    {
      name: 'Bảng điểm',
      rows: [
        ['SBD', 'Họ và tên', 'Lớp', 'Phòng thi', 'Điểm'],
        ['00123456', 'Nguyễn & <An>', '12A1', '11', 9.25],
        ['01020304', 'Trần B', '', '12', 8],
      ],
    },
    { name: 'Lớp 12A1', rows: [['SBD', 'Điểm'], ['00123456', 9.25]] },
    { name: 'Lớp 12A1', rows: [['Tên sheet trùng được tự đổi']] },
  ];
  const back = await readXlsx(writeXlsx(sheets));
  assert.equal(back.length, 3);
  assert.deepEqual(back[0][0], ['SBD', 'Họ và tên', 'Lớp', 'Phòng thi', 'Điểm']);
  assert.equal(back[0][1][0], '00123456');
  assert.equal(back[0][1][1], 'Nguyễn & <An>');
  assert.equal(back[0][1][4], '9.25');
  assert.equal(back[1][1][0], '00123456');
  assert.equal(back[2][0][0], 'Tên sheet trùng được tự đổi');
  passed += 1;
  console.log('ok    writeXlsx tạo tệp Excel đọc lại được (roundtrip, tiếng Việt, tên sheet trùng)');
} catch (err) {
  failures.push({ name: 'writeXlsx roundtrip', err });
  console.log('FAIL  writeXlsx roundtrip\n      ' + err.message);
}

const { validateBackupData } = await import('../js/backup.js');
const { planRegrade } = await import('../js/state.js');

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

test('QR đáp án và bài làm giữ số 0 đầu, tiếng Việt và nhiều lựa chọn', () => {
  const payloads = [
    { type: 'key', code: '0101', answers: { part1: ['A|B', '*'], part2: ['ĐSĐS'], part3: ['1,5'] } },
    { type: 'key', code: '0101', answers: { part1: ['A|B', '*'], part2: ['ĐSĐS'], part3: ['*', '1,5|1.50'] } },
    { type: 'submission', code: '007', sbd: '00001001', answers: { part1: ['AB', ''], part2: [['Đ', '', 'Đ', 'S']], part3: ['1,5'] } },
  ];
  for (const payload of payloads) {
    const qr = qrMatrix(payload);
    const n = qr.getModuleCount();
    const size = (n + 8) * 4;
    const data = new Uint8ClampedArray(size ** 2 * 4).fill(255);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (!qr.isDark(y, x)) continue;
      for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
        const pixel = (((y + 4) * 4 + dy) * size + (x + 4) * 4 + dx) * 4;
        data.fill(0, pixel, pixel + 3);
      }
    }
    assert.deepEqual(readQrPixels({ data, width: size, height: size }), payload);
  }
  assert.throws(() => parseQr('https://example.org/'));
  assert.throws(() => qrMatrix({ ...payloads[2], sbd: 1001 }));
});

test('Phiếu mã đề 3 số đọc đúng 007 và không thay đổi phiếu 4 số', () => {
  const kind = '3part-3code';
  assert.equal(buildSheet(kind).bubbles.filter((b) => b.section === 'code').length, 30);
  assert.equal(buildSheet('3part').bubbles.filter((b) => b.section === 'code').length, 40);
  const image = renderSheetImage(kind, { sbd: '00001001', code: '007', part1: ['AB', 'C'] }, { rotateDeg: 2 });
  const result = decodeSheet(image, buildSheet(kind));
  assert.equal(result.code, '007');
  assert.equal(result.sbd, '00001001');
  assert.deepEqual(result.answers.part1.slice(0, 2), ['AB', 'C']);
});

test('Phần I: chấp nhận A, B hoặc AB, loại AC; câu sai đề cho điểm cả khi bỏ trắng', () => {
  for (const picked of ['A', 'B', 'AB', 'BA']) assert.equal(choiceMatches('A|B', picked), true);
  for (const picked of ['', 'AC', 'BC', 'D']) assert.equal(choiceMatches('A|B', picked), false);
  const exam = { sections: cloneSections('3part'), keys: { '007': { part1: ['A|B', '*', ''] } } };
  const { detail, max, score } = gradeResult(exam, '007', { part1: ['AB', '', 'A'] });
  assert.equal(score, .5);
  assert.equal(max, .5);
  assert.equal(detail.part1[1].waiver, true);
  assert.equal(detail.part1[2].skipped, true);
});

test('Phần III: "*" cho điểm cả câu kể cả bỏ trống, nhập Excel/CSV nhận "*"', () => {
  assert.equal(isValidPart3Key('*'), true);
  assert.equal(isValidPart3Key('1,5|1.50'), true);
  assert.equal(isValidPart3Key(''), false);
  assert.equal(isValidPart3Key('abc'), false);
  assert.equal(normalizePart3Key(' * '), '*');

  const exam = { sections: cloneSections('3part'), keys: { 101: { part1: [], part2: [], part3: ['*', '1,5'] } } };
  const { detail, score, max } = gradeResult(exam, '101', { part3: ['', '1,50'] });
  assert.equal(detail.part3[0].ok, true);
  assert.equal(detail.part3[0].waiver, true);
  assert.equal(detail.part3[0].points, 0.25);
  assert.equal(detail.part3[1].ok, true);
  assert.equal(score, 0.5);
  assert.equal(max, 0.5);

  // Bảng dọc Câu\Mã đề: ô "*" ở câu 23 được giữ nguyên, không báo lỗi số.
  const header = ['Câu\\Mã đề', '101'];
  const rows = [];
  for (let q = 1; q <= 28; q += 1) {
    let v = '';
    if (q <= 18) v = 'A';
    else if (q <= 22) v = 'ĐSĐS';
    else v = q === 23 ? '*' : String(q - 22);
    rows.push([q, v]);
  }
  const imported = importAnswerKeys([[header, ...rows]], cloneSections('3part'));
  assert.equal(imported.keys[101].part3[0], '*');
  assert.equal(imported.keys[101].part3[5], '6');

  // Bảng tổng hợp Câu\Mã đề: "*" ở câu 49 (phần III) vẫn nhận.
  const central = [['Câu\\Mã đề', '0111']];
  for (let q = 1; q <= 56; q += 1) {
    central.push([q, q <= 18 ? 'A' : q >= 41 && q <= 44 ? 'ĐSĐS' : q === 49 ? '*' : q >= 50 && q <= 54 ? '1,5' : '']);
  }
  const cen = importCentralKeys([central]);
  assert.equal(cen.keys['0111'].part3[0], '*');
  assert.equal(cen.keys['0111'].part3[5], '1,5');
});

console.log(`\n${passed} test đạt, ${failures.length} lỗi`);
if (failures.length) {
  for (const f of failures) {
    console.error(`\n--- ${f.name}\n${f.err.stack || f.err.message}`);
  }
  process.exit(1);
}
