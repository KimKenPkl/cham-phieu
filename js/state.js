/**
 * Trạng thái ứng dụng: nạp/ghi IndexedDB, không có tài khoản, không có máy chủ.
 */

import { dbAll, dbGet, dbPut, dbDel, dbBulkPut, dbClearAll, STORES } from './store.js';
import { gradeResult } from './grader.js';

export const uid = (prefix = 'x') =>
  `${prefix}_${(globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now().toString(36)).replace(/-/g, '').slice(0, 16)}`;

export const DEFAULT_SETTINGS = Object.freeze({
  teacher: '',
  school: '',
  defaultCopies: 40,
});

export const state = {
  ready: false,
  exams: [],
  students: [],
  results: [],
  settings: { ...DEFAULT_SETTINGS },
  activeExamId: null,
};

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify() {
  for (const fn of [...listeners]) {
    try {
      fn(state);
    } catch (err) {
      console.error(err);
    }
  }
}

export async function initState() {
  const [exams, students, results, settingsRec, activeRec] = await Promise.all([
    dbAll(STORES.exams),
    dbAll(STORES.students),
    dbAll(STORES.results),
    dbGet(STORES.meta, 'settings'),
    dbGet(STORES.meta, 'activeExamId'),
  ]);

  state.exams = exams.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  state.students = students.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
  state.results = results.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  state.settings = { ...DEFAULT_SETTINGS, ...(settingsRec?.value || {}) };
  state.activeExamId = activeRec?.value || state.exams[0]?.id || null;
  state.ready = true;
  notify();
  return state;
}

export const examById = (id) => state.exams.find((e) => e.id === id) || null;

export const studentBySbd = (sbd) =>
  state.students.find((s) => String(s.sbd) === String(sbd)) || null;

export const resultsFor = (examId) => state.results.filter((r) => r.examId === examId);

export async function saveExam(exam) {
  const now = new Date().toISOString();
  const record = {
    ...exam,
    id: exam.id || uid('exam'),
    createdAt: exam.createdAt || now,
    updatedAt: now,
  };
  await dbPut(STORES.exams, record);
  const i = state.exams.findIndex((e) => e.id === record.id);
  if (i >= 0) state.exams[i] = record;
  else state.exams.unshift(record);
  state.exams.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  notify();
  return record;
}

export async function deleteExam(examId) {
  const results = resultsFor(examId);
  for (const r of results) await dbDel(STORES.results, r.id);
  const photos = (await dbAll(STORES.photos)).filter((p) => p.examId === examId);
  for (const p of photos) await dbDel(STORES.photos, p.id);
  await dbDel(STORES.exams, examId);

  state.results = state.results.filter((r) => r.examId !== examId);
  state.exams = state.exams.filter((e) => e.id !== examId);
  if (state.activeExamId === examId) {
    state.activeExamId = state.exams[0]?.id || null;
    await dbPut(STORES.meta, { key: 'activeExamId', value: state.activeExamId });
  }
  notify();
}

/** Thêm hoặc thay thế bài theo (examId, sbd). Trả về { record, replaced }. */
export async function upsertResult(result) {
  const existing =
    result.sbd && result.examId
      ? state.results.find((r) => r.examId === result.examId && String(r.sbd) === String(result.sbd))
      : null;

  const now = new Date().toISOString();
  const record = {
    ...result,
    id: existing?.id || result.id || uid('res'),
    createdAt: existing?.createdAt || result.createdAt || now,
    updatedAt: now,
  };

  await dbPut(STORES.results, record);
  if (existing) {
    const i = state.results.findIndex((r) => r.id === existing.id);
    if (i >= 0) state.results[i] = record;
    else state.results.unshift(record);
  } else {
    state.results.unshift(record);
  }
  state.results.sort((a, b) => String(a.sbd || '').localeCompare(String(b.sbd || ''), 'vi'));
  notify();
  return { record, replaced: !!existing };
}

export async function deleteResult(resultId) {
  const rec = state.results.find((r) => r.id === resultId);
  await dbDel(STORES.results, resultId);
  state.results = state.results.filter((r) => r.id !== resultId);
  if (rec?.photoId) {
    const stillUsed = state.results.some((r) => r.photoId === rec.photoId);
    if (!stillUsed) await dbDel(STORES.photos, rec.photoId);
  }
  notify();
}

export async function savePhoto(photo) {
  const record = { ...photo, id: photo.id || uid('photo') };
  await dbPut(STORES.photos, record);
  return record;
}

export const getPhoto = (id) => dbGet(STORES.photos, id);

/** Xoá ảnh nếu không còn bài nào dùng tới. */
export async function removePhoto(photoId) {
  if (!photoId) return false;
  const stillUsed = state.results.some((r) => r.photoId === photoId);
  if (stillUsed) return false;
  await dbDel(STORES.photos, photoId);
  return true;
}

export async function saveStudent(student) {
  const record = {
    ...student,
    id: student.id || uid('stu'),
    updatedAt: new Date().toISOString(),
  };
  await dbPut(STORES.students, record);
  const i = state.students.findIndex((s) => s.id === record.id);
  if (i >= 0) state.students[i] = record;
  else state.students.push(record);
  state.students.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
  notify();
  return record;
}

export async function deleteStudent(id) {
  await dbDel(STORES.students, id);
  state.students = state.students.filter((s) => s.id !== id);
  notify();
}

export async function importStudents(rows) {
  const clean = rows
    .map((r) => ({
      id: uid('stu'),
      name: String(r.name || '').trim(),
      sbd: String(r.sbd || '').trim(),
      className: String(r.className || '').trim(),
      updatedAt: new Date().toISOString(),
    }))
    .filter((r) => r.name || r.sbd);
  if (clean.length) await dbBulkPut(STORES.students, clean);
  state.students.push(...clean);
  state.students.sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
  notify();
  return clean.length;
}

export async function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  await dbPut(STORES.meta, { key: 'settings', value: state.settings });
  notify();
  return state.settings;
}

export async function setActiveExam(examId) {
  state.activeExamId = examId;
  await dbPut(STORES.meta, { key: 'activeExamId', value: examId });
  notify();
}

/** Tính trước kết quả chấm lại; hàm thuần để kiểm thử không cần IndexedDB. */
export function planRegrade(exam, results, now = new Date().toISOString()) {
  let changed = 0;
  const updates = [];
  for (const r of results) {
    if (!r.code || !exam.keys?.[r.code] || !r.answers) continue;
    const g = gradeResult(exam, r.code, r.answers);
    if (Math.abs((Number(r.score) || 0) - g.score) > 1e-9 || r.max !== g.max) changed += 1;
    updates.push({ ...r, score: g.score, max: g.max, detail: g.detail, correct: g.correct, updatedAt: now });
  }
  return { changed, updates };
}

/** Chấm lại toàn bộ bài của một kỳ theo đáp án hiện tại. */
export async function regradeExam(examId) {
  const exam = examById(examId);
  if (!exam) return 0;
  const { changed, updates } = planRegrade(exam, resultsFor(examId));
  if (updates.length) await dbBulkPut(STORES.results, updates);
  for (const u of updates) {
    const i = state.results.findIndex((r) => r.id === u.id);
    if (i >= 0) state.results[i] = u;
  }
  notify();
  return changed;
}

export async function clearAllData() {
  await dbClearAll();
  state.exams = [];
  state.students = [];
  state.results = [];
  state.activeExamId = null;
  state.settings = { ...DEFAULT_SETTINGS };
  notify();
}

/** Ghi đè toàn bộ dữ liệu (dùng khi khôi phục sao lưu). */
export async function replaceAllData({ exams = [], students = [], results = [], photos = [], settings }) {
  // Kiểm tra khóa chính trước khi xoá: dữ liệu khôi phục hỏng không được
  // làm mất dữ liệu hiện có rồi mới báo lỗi giữa chừng.
  for (const [name, records] of [['kỳ thi', exams], ['học sinh', students], ['bài chấm', results], ['ảnh phiếu', photos]]) {
    if (!Array.isArray(records)) throw new Error(`Dữ liệu khôi phục hỏng: ${name} không phải danh sách.`);
    const ids = new Set();
    for (const record of records) {
      const id = String(record?.id || '').trim();
      if (!id || ids.has(id)) throw new Error(`Dữ liệu khôi phục hỏng: ${name} thiếu hoặc trùng mã định danh.`);
      ids.add(id);
    }
  }
  await dbClearAll();
  if (exams.length) await dbBulkPut(STORES.exams, exams);
  if (students.length) await dbBulkPut(STORES.students, students);
  if (results.length) await dbBulkPut(STORES.results, results);
  if (photos.length) await dbBulkPut(STORES.photos, photos);
  if (settings) await dbPut(STORES.meta, { key: 'settings', value: settings });

  state.exams = exams.slice().sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
  state.students = students.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'vi'));
  state.results = results.slice().sort((a, b) => String(b.sbd || '').localeCompare(String(a.sbd || ''), 'vi'));
  state.settings = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  state.activeExamId = state.exams[0]?.id || null;
  await dbPut(STORES.meta, { key: 'activeExamId', value: state.activeExamId });
  notify();
}
