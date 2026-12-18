/**
 * Hồ sơ thiết bị + tham số thích ứng cho quét ảnh / OMR / QR.
 *
 * Mục tiêu: điện thoại Android yếu (RAM 2–3 GB, WebView cũ) giảm độ phân giải
 * xử lý và giãn nhịp quét camera để không nóng máy / tụt khung hình; máy mạnh
 * giữ chất lượng tối đa. Không đổi thuật toán chấm — chỉ chọn cỡ ảnh đầu vào
 * trong dải đã kiểm thử (≥ 960 px cho phiếu A4).
 *
 * Toàn bộ hàm thuần, không phụ thuộc DOM để kiểm thử được trong Node.
 */

/** Chiều rộng tối thiểu của ảnh phiếu đưa vào OMR (A4 ≈ 4,6 px/mm). */
export const SCAN_MIN_WIDTH = 960;

export const DEVICE_PROFILES = Object.freeze({
  low: Object.freeze({
    tier: 'low',
    label: 'Máy yếu',
    scanMaxWidth: 1000,
    previewMaxWidth: 640,
    cameraDecodeHeight: 600,
    cameraCapture: 1600,
    cameraStream: Object.freeze({ width: 1280, height: 720 }),
    cameraInterval: 300,
    qrScanDim: 640,
    qrFallbackDim: 1200,
    qrInterval: 300,
    slowMs: 450,
    minScanWidth: SCAN_MIN_WIDTH,
  }),
  mid: Object.freeze({
    tier: 'mid',
    label: 'Máy trung bình',
    scanMaxWidth: 1200,
    previewMaxWidth: 760,
    cameraDecodeHeight: 720,
    cameraCapture: 2000,
    cameraStream: Object.freeze({ width: 1920, height: 1080 }),
    cameraInterval: 240,
    qrScanDim: 800,
    qrFallbackDim: 1400,
    qrInterval: 260,
    slowMs: 450,
    minScanWidth: SCAN_MIN_WIDTH,
  }),
  high: Object.freeze({
    tier: 'high',
    label: 'Máy mạnh',
    scanMaxWidth: 1200,
    previewMaxWidth: 760,
    cameraDecodeHeight: 800,
    cameraCapture: 2000,
    cameraStream: Object.freeze({ width: 1920, height: 1080 }),
    cameraInterval: 180,
    qrScanDim: 960,
    qrFallbackDim: 1600,
    qrInterval: 200,
    slowMs: 450,
    minScanWidth: SCAN_MIN_WIDTH,
  }),
});

/** Đọc tín hiệu phần cứng mà trình duyệt cho phép (0 = không rõ). */
export function deviceSignals(nav = globalThis.navigator) {
  const ua = String(nav?.userAgent || '');
  return {
    memory: Number(nav?.deviceMemory) || 0,
    cores: Number(nav?.hardwareConcurrency) || 0,
    mobile: nav?.userAgentData?.mobile ?? /Android|iPhone|iPad|iPod|Mobile/i.test(ua),
    android: /Android/i.test(ua),
  };
}

/**
 * Phân loại máy theo RAM (deviceMemory, làm tròn xuống mốc 0.25/0.5/1/2/4/8 GB)
 * và số luồng CPU. Không rõ thông số thì chọn mức an toàn: di động → low,
 * máy bàn → mid.
 */
export function classifyDevice(info = {}) {
  const { memory = 0, cores = 0, mobile = false } = info;
  if (memory > 0 && memory <= 2) return 'low';
  if (memory <= 0 && cores > 0 && cores <= 4) return 'low';
  if (memory >= 8 && (cores === 0 || cores >= 8)) return 'high';
  if (!memory && !mobile && cores >= 8) return 'high';
  if (memory >= 4 || cores >= 8) return 'mid';
  if (memory > 0 || cores > 0) return mobile ? 'low' : 'mid';
  return mobile ? 'low' : 'mid';
}

export function detectDeviceProfile(nav = globalThis.navigator) {
  return DEVICE_PROFILES[classifyDevice(deviceSignals(nav))];
}

/**
 * Bộ điều tiết độ phân giải quét ảnh theo thời gian đo thực tế.
 * Chỉ hạ chiều rộng sau 2 ảnh liên tiếp chậm hơn slowMs, mỗi lần ~12%,
 * và không bao giờ xuống dưới minScanWidth.
 */
export function createAdaptiveTuner(profile, opts = {}) {
  const slowMs = opts.slowMs ?? profile.slowMs ?? 450;
  const minWidth = opts.minWidth ?? profile.minScanWidth ?? SCAN_MIN_WIDTH;
  let width = profile.scanMaxWidth;
  let slow = 0;

  return {
    get width() {
      return width;
    },
    /** Ghi nhận thời gian decodeSheet (ms). Trả về true nếu vừa hạ độ phân giải. */
    record(ms) {
      if (!(ms > 0)) return false;
      if (ms <= slowMs) {
        slow = 0;
        return false;
      }
      slow += 1;
      if (slow < 2) return false;
      slow = 0;
      if (width <= minWidth) return false;
      const next = Math.max(minWidth, Math.round(width * 0.88));
      if (next >= width) return false;
      width = next;
      return true;
    },
  };
}
