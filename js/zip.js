/**
 * ZIP store-only (không nén) — đủ để sao lưu data.json + ảnh phiếu trong một tệp.
 * Không phụ thuộc thư viện, chạy được cả trong trình duyệt và Node.
 */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosDateTime(d) {
  const time =
    ((d.getHours() & 31) << 11) | ((d.getMinutes() & 63) << 5) | ((d.getSeconds() / 2) & 31);
  const date =
    (((d.getFullYear() - 1980) & 127) << 9) | (((d.getMonth() + 1) & 15) << 5) | (d.getDate() & 31);
  return { time, date };
}

/**
 * @param {Array<{name:string, data:Uint8Array}>} files
 * @returns {Uint8Array}
 */
export function zipStore(files) {
  const enc = new TextEncoder();
  const entries = files.map((f) => ({
    name: f.name,
    bytes: enc.encode(f.name),
    data: f.data instanceof Uint8Array ? f.data : new Uint8Array(f.data),
  }));
  if (!entries.length) throw new Error('Không có tệp để nén');

  const { time, date } = dosDateTime(new Date());

  let total = 22;
  for (const e of entries) {
    total += 30 + e.bytes.length + e.data.length;
    total += 46 + e.bytes.length;
  }

  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  let off = 0;
  const central = [];

  for (const e of entries) {
    const localOffset = off;
    const crc = crc32(e.data);

    dv.setUint32(off, 0x04034b50, true);
    off += 4;
    dv.setUint16(off, 20, true);
    off += 2;
    dv.setUint16(off, 0x0800, true); // UTF-8
    off += 2;
    dv.setUint16(off, 0, true); // store
    off += 2;
    dv.setUint16(off, time, true);
    off += 2;
    dv.setUint16(off, date, true);
    off += 2;
    dv.setUint32(off, crc, true);
    off += 4;
    dv.setUint32(off, e.data.length, true);
    off += 4;
    dv.setUint32(off, e.data.length, true);
    off += 4;
    dv.setUint16(off, e.bytes.length, true);
    off += 2;
    dv.setUint16(off, 0, true); // extra
    off += 2;
    out.set(e.bytes, off);
    off += e.bytes.length;
    out.set(e.data, off);
    off += e.data.length;

    central.push({ nameBytes: e.bytes, crc, size: e.data.length, localOffset });
  }

  const cdStart = off;
  for (const c of central) {
    dv.setUint32(off, 0x02014b50, true);
    off += 4;
    dv.setUint16(off, 20, true); // version made by
    off += 2;
    dv.setUint16(off, 20, true); // version needed
    off += 2;
    dv.setUint16(off, 0x0800, true);
    off += 2;
    dv.setUint16(off, 0, true);
    off += 2;
    dv.setUint16(off, time, true);
    off += 2;
    dv.setUint16(off, date, true);
    off += 2;
    dv.setUint32(off, c.crc, true);
    off += 4;
    dv.setUint32(off, c.size, true);
    off += 4;
    dv.setUint32(off, c.size, true);
    off += 4;
    dv.setUint16(off, c.nameBytes.length, true);
    off += 2;
    dv.setUint16(off, 0, true); // extra
    off += 2;
    dv.setUint16(off, 0, true); // comment
    off += 2;
    dv.setUint16(off, 0, true); // disk
    off += 2;
    dv.setUint16(off, 0, true); // internal attrs
    off += 2;
    dv.setUint32(off, 0, true); // external attrs
    off += 4;
    dv.setUint32(off, c.localOffset, true);
    off += 4;
    out.set(c.nameBytes, off);
    off += c.nameBytes.length;
  }

  const cdSize = off - cdStart;
  dv.setUint32(off, 0x06054b50, true);
  off += 4;
  dv.setUint16(off, 0, true);
  off += 2;
  dv.setUint16(off, 0, true);
  off += 2;
  dv.setUint16(off, central.length, true);
  off += 2;
  dv.setUint16(off, central.length, true);
  off += 2;
  dv.setUint32(off, cdSize, true);
  off += 4;
  dv.setUint32(off, cdStart, true);
  off += 4;
  dv.setUint16(off, 0, true);
  off += 2;

  return out.subarray(0, off);
}

/**
 * Đọc ZIP store-only do zipStore tạo ra (hoặc ZIP store khác).
 * @param {Uint8Array} bytes
 * @returns {Array<{name:string, data:Uint8Array}>}
 */
export function unzipStore(bytes) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  const stop = Math.max(0, bytes.length - 66000);
  for (let i = bytes.length - 22; i >= stop; i -= 1) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Không phải tệp ZIP hợp lệ');

  const count = dv.getUint16(eocd + 10, true);
  const cdOffset = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const files = [];
  let p = cdOffset;

  for (let i = 0; i < count; i += 1) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('Central directory hỏng');
    const method = dv.getUint16(p + 10, true);
    const compSize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const localOffset = dv.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));

    if (method !== 0) throw new Error(`Tệp "${name}" dùng nén không hỗ trợ (chỉ nhận store)`);
    if (dv.getUint32(localOffset, true) !== 0x04034b50) throw new Error('Local header hỏng');

    const lNameLen = dv.getUint16(localOffset + 26, true);
    const lExtraLen = dv.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    files.push({ name, data: bytes.subarray(start, start + compSize) });

    p += 46 + nameLen + extraLen + commentLen;
  }

  return files;
}
