import qrcode from './vendor/qrcode.js';
import jsQR from './vendor/jsQR.js';
import { normalizeNum } from './grader.js';

const PREFIX = 'KG1:';
const PARTS = ['part1', 'part2', 'part3'];
const LIMITS = [120, 8, 6];
qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

export function parseQr(text) {
  if (typeof text !== 'string' || text.length > 2300 || !text.startsWith(PREFIX)) {
    throw new Error('Đây không phải mã QR KIM Grade được hỗ trợ.');
  }
  let p;
  try { p = JSON.parse(text.slice(PREFIX.length)); }
  catch { throw new Error('Dữ liệu trong mã QR bị lỗi.'); }
  if (!p || !['key', 'submission'].includes(p.type) ||
      typeof p.code !== 'string' || !/^\d{1,4}$/.test(p.code) ||
      (p.type === 'submission' && (typeof p.sbd !== 'string' || !/^\d{1,8}$/.test(p.sbd)))) {
    throw new Error('Mã QR thiếu loại dữ liệu, mã đề hoặc số báo danh hợp lệ.');
  }
  const answers = {};
  for (const [i, part] of PARTS.entries()) {
    const rows = p.answers?.[part];
    if (!Array.isArray(rows) || rows.length > LIMITS[i]) throw new Error('Số câu trong mã QR không hợp lệ.');
    answers[part] = rows.map((value) => {
      if (i === 1 && p.type === 'submission') {
        if (Array.isArray(value) && value.length <= 4 && value.every((x) => ['', 'Đ', 'S'].includes(x))) return value;
      } else if (typeof value === 'string' && value.length <= 32) {
        if (!value) return value;
        if (i === 0 && (p.type === 'key' ? /^(?:\*|[A-D](?:\|[A-D]){0,3})$/ : /^[A-D]{1,4}$/).test(value)) return value;
        if (i === 1 && /^[ĐS*-]{1,4}$/.test(value)) return value;
        if (i === 2 && (p.type === 'key' ? value === '*' || value.split('|').every((x) => Number.isFinite(normalizeNum(x))) : Number.isFinite(normalizeNum(value)))) return value;
      }
      throw new Error('Có đáp án không hợp lệ trong mã QR.');
    });
  }
  if (p.type === 'key' && !PARTS.some((part) => answers[part].some(Boolean))) throw new Error('Mã QR đáp án đang trống.');
  return { type: p.type, code: p.code, ...(p.type === 'submission' ? { sbd: p.sbd } : {}), answers };
}

export function qrMatrix(payload) {
  const text = PREFIX + JSON.stringify(payload);
  const clean = parseQr(text);
  const qr = qrcode(0, 'M');
  qr.addData(PREFIX + JSON.stringify(clean), 'Byte');
  try { qr.make(); } catch { throw new Error('Dữ liệu quá dài để tạo một mã QR.'); }
  return qr;
}

export function qrImage(payload) {
  const qr = qrMatrix(payload);
  const size = (qr.getModuleCount() + 8) * 6;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000';
  for (let y = 0; y < qr.getModuleCount(); y++) {
    for (let x = 0; x < qr.getModuleCount(); x++) {
      if (qr.isDark(y, x)) ctx.fillRect((x + 4) * 6, (y + 4) * 6, 6, 6);
    }
  }
  return canvas.toDataURL('image/png');
}

export function readQrPixels({ data, width, height }) {
  const hit = jsQR(data, width, height, { inversionAttempts: 'attemptBoth' });
  return hit ? parseQr(hit.data) : null;
}

let frameCanvas = null;
let frameCtx = null;

/**
 * Đọc QR từ một khung hình/video/ảnh.
 * @param {CanvasImageSource & {videoWidth?:number, naturalWidth?:number, width?:number}} source
 * @param {{maxSide?:number}} [opts] cạnh dài tối đa đưa vào jsQR (mặc định 1600).
 */
export function readQrFrame(source, opts = {}) {
  const w = source.videoWidth || source.naturalWidth || source.width;
  const h = source.videoHeight || source.naturalHeight || source.height;
  if (!w || !h) return null;
  const maxSide = opts.maxSide ?? 1600;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * scale));
  const ch = Math.max(1, Math.round(h * scale));
  if (!frameCanvas) {
    frameCanvas = document.createElement('canvas');
    frameCtx = frameCanvas.getContext('2d', { willReadFrequently: true });
  }
  if (frameCanvas.width !== cw || frameCanvas.height !== ch) {
    frameCanvas.width = cw;
    frameCanvas.height = ch;
  }
  const ctx = frameCtx;
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, cw, ch);
  ctx.drawImage(source, 0, 0, cw, ch);
  return readQrPixels(ctx.getImageData(0, 0, cw, ch));
}
