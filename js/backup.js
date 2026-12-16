/**
 * Sao lưu / khôi phục toàn bộ dữ liệu thành một tệp ZIP:
 *   data.json + manifest.json (SHA-256) + photos/*.jpg
 * Không máy chủ, không tài khoản — tệp nằm trong tay giáo viên.
 */

import { dbAll, STORES } from './store.js';
import { zipStore, unzipStore } from './zip.js';
import { downloadBlob } from './csv.js';
import { replaceAllData, state } from './state.js';

const APP = 'cham-phieu';
const VERSION = 1;

async function sha256Hex(bytes) {
  if (!globalThis.crypto?.subtle) return null;
  try {
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

export async function buildBackup() {
  const [exams, students, results, photos] = await Promise.all([
    dbAll(STORES.exams),
    dbAll(STORES.students),
    dbAll(STORES.results),
    dbAll(STORES.photos),
  ]);

  const enc = new TextEncoder();
  const files = [];
  const photoMeta = [];

  for (const p of photos) {
    if (!p.blob) continue;
    const data = new Uint8Array(await p.blob.arrayBuffer());
    const name = `photos/${p.id}.jpg`;
    files.push({ name, data });
    photoMeta.push({
      id: p.id,
      examId: p.examId,
      sbd: p.sbd,
      w: p.w,
      h: p.h,
      mime: p.mime || 'image/jpeg',
      createdAt: p.createdAt,
      file: name,
    });
  }

  const data = {
    app: APP,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    settings: state.settings,
    exams,
    students,
    results,
    photos: photoMeta,
  };

  const dataBytes = enc.encode(JSON.stringify(data));
  const checksum = await sha256Hex(dataBytes);
  const manifest = {
    app: APP,
    version: VERSION,
    createdAt: data.exportedAt,
    counts: {
      exams: exams.length,
      students: students.length,
      results: results.length,
      photos: photoMeta.length,
    },
    sha256: checksum || 'unsupported',
  };

  files.unshift(
    { name: 'data.json', data: dataBytes },
    { name: 'manifest.json', data: enc.encode(JSON.stringify(manifest, null, 2)) }
  );

  const zip = zipStore(files);
  return {
    filename: `cham-phieu-backup-${stamp()}.zip`,
    blob: new Blob([zip], { type: 'application/zip' }),
    manifest,
  };
}

export async function downloadBackup() {
  const { blob, filename, manifest } = await buildBackup();
  downloadBlob(filename, blob);
  return { filename, manifest };
}

/**
 * @param {File|Blob} file
 * @returns {Promise<{exams:number,students:number,results:number,photos:number,exportedAt:string}>}
 */
export async function importBackup(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const files = unzipStore(bytes);
  const map = new Map(files.map((f) => [f.name, f.data]));

  const dataBytes = map.get('data.json');
  if (!dataBytes) throw new Error('Tệp ZIP không có data.json — không phải bản sao lưu Chấm Phiếu.');

  const manifestBytes = map.get('manifest.json');
  if (manifestBytes) {
    let manifest = null;
    try {
      manifest = JSON.parse(new TextDecoder().decode(manifestBytes));
    } catch {
      manifest = null;
    }
    if (manifest?.sha256 && manifest.sha256 !== 'unsupported') {
      const got = await sha256Hex(dataBytes);
      if (got && got !== manifest.sha256) {
        throw new Error('Mã kiểm tra SHA-256 không khớp: tệp sao lưu có thể đã bị sửa hoặc hỏng.');
      }
    }
  }

  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(dataBytes));
  } catch {
    throw new Error('data.json không đọc được (JSON hỏng).');
  }
  if (data.app !== APP) throw new Error('Tệp sao lưu thuộc ứng dụng khác, không khôi phục.');
  if (Number(data.version) > VERSION) {
    throw new Error(`Bản sao lưu dùng định dạng v${data.version}, ứng dụng chỉ hiểu tới v${VERSION}.`);
  }

  const photos = [];
  for (const p of data.photos || []) {
    const raw = map.get(p.file);
    if (!raw) continue;
    photos.push({
      id: p.id,
      examId: p.examId,
      sbd: p.sbd,
      w: p.w,
      h: p.h,
      mime: p.mime || 'image/jpeg',
      createdAt: p.createdAt,
      blob: new Blob([raw], { type: p.mime || 'image/jpeg' }),
    });
  }

  await replaceAllData({
    exams: data.exams || [],
    students: data.students || [],
    results: data.results || [],
    photos,
    settings: data.settings,
  });

  return {
    exams: (data.exams || []).length,
    students: (data.students || []).length,
    results: (data.results || []).length,
    photos: photos.length,
    exportedAt: data.exportedAt || '',
  };
}
