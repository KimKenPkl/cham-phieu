import { el, openModal, closeModal } from './common.js';
import { detectMarkers } from '../omr.js';
import { PAGE } from '../layout.js';
import { detectDeviceProfile } from '../device.js';

// Map a centered A4 guide over an object-fit: cover video back to sensor pixels.
export function cameraCrop(viewWidth, viewHeight, width, height) {
  const ratio = PAGE.w / PAGE.h;
  const h = Math.min(viewHeight * 0.88, viewWidth * 0.88 / ratio);
  const w = h * ratio;
  const scale = Math.max(viewWidth / width, viewHeight / height);
  return { w, h, sw: w / scale, sh: h / scale, sx: (width - w / scale) / 2, sy: (height - h / scale) / 2 };
}

export function markersAligned(points, expected, width, height) {
  return points.length === expected.length && expected.every((m, i) =>
    Math.abs(points[i].x / width - m.x / PAGE.w) <= 0.10 &&
    Math.abs(points[i].y / height - m.y / PAGE.h) <= 0.08
  );
}

export function openLiveCamera({ sheet, onCapture, onFallback }) {
  const profile = detectDeviceProfile();
  const video = el('video', { autoplay: true, playsinline: true, muted: true });
  video.muted = true;
  const frame = el('div', { class: 'camera-frame', 'aria-hidden': 'true' },
    ...Array.from({ length: 4 }, () => el('i')));
  const stage = el('div', { class: 'camera-stage' }, video, frame);
  const status = el('p', { class: 'camera-status', role: 'status', text: 'Đang mở camera…' });
  const shutter = el('button', { type: 'button', class: 'btn btn-primary', text: 'Chụp ngay', disabled: true });
  const fallback = el('button', { type: 'button', class: 'btn', text: 'Dùng máy ảnh của điện thoại', onclick: () => {
    closeModal();
    onFallback();
  } });
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  let stream, timeout, observer;
  let closed = false;
  let capturing = false;
  let previous = null;
  let stable = 0;
  let interval = profile.cameraInterval;
  const stop = () => {
    closed = true;
    clearTimeout(timeout);
    observer?.disconnect();
    stream?.getTracks().forEach((track) => track.stop());
    video.srcObject = null;
    window.removeEventListener('hashchange', closeModal);
    window.removeEventListener('pagehide', closeModal);
  };
  const dialog = openModal({
    title: 'Căn phiếu vào khung',
    subtitle: 'Đặt phiếu dọc, đưa bốn ô đen vào bốn góc sáng.',
    body: el('div', {}, stage, status),
    footer: el('div', { class: 'btn-row' }, shutter, fallback),
    onClose: stop,
  });
  dialog.card.classList.add('camera-modal');
  dialog.card.setAttribute('aria-label', 'Căn phiếu vào khung');
  dialog.card.querySelector('[aria-label="Đóng"]').focus();
  window.addEventListener('hashchange', closeModal);
  window.addEventListener('pagehide', closeModal);

  function geometry() {
    if (!video.videoWidth || !stage.clientWidth || !stage.clientHeight) return null;
    const crop = cameraCrop(stage.clientWidth, stage.clientHeight, video.videoWidth, video.videoHeight);
    frame.style.width = `${crop.w}px`;
    frame.style.height = `${crop.h}px`;
    return crop;
  }

  function draw(crop, limit) {
    const scale = Math.min(1, limit / crop.sh);
    canvas.width = Math.max(1, Math.round(crop.sw * scale));
    canvas.height = Math.max(1, Math.round(crop.sh * scale));
    ctx.drawImage(video, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, canvas.width, canvas.height);
  }

  function capture() {
    const crop = geometry();
    if (!crop || capturing || closed) return;
    capturing = true;
    shutter.disabled = true;
    draw(crop, profile.cameraCapture);
    canvas.toBlob((blob) => {
      if (closed) return;
      if (!blob) {
        capturing = false;
        shutter.disabled = false;
        status.textContent = 'Không tạo được ảnh. Thử chụp lại.';
        tick();
        return;
      }
      closeModal();
      onCapture(new File([blob], `phieu-${Date.now()}.jpg`, { type: 'image/jpeg' }));
    }, 'image/jpeg', 0.94);
  }
  shutter.onclick = capture;

  function tick() {
    if (closed || capturing) return;
    const crop = geometry();
    if (crop && video.readyState >= 2) {
      shutter.disabled = false;
      draw(crop, profile.cameraDecodeHeight);
      const started = performance.now();
      let points = [];
      try {
        points = detectMarkers(ctx.getImageData(0, 0, canvas.width, canvas.height), sheet, { fastOnly: true });
      } catch { /* No reliable four-corner lock yet. */ }
      const spent = performance.now() - started;
      // Máy chậm thực tế: giãn nhịp quét để không chiếm hết CPU; máy đủ nhanh: về nhịp gốc.
      if (spent > profile.slowMs) interval = Math.min(700, Math.round(interval * 1.25));
      else if (spent < profile.slowMs / 3) interval = Math.max(profile.cameraInterval, Math.round(interval * 0.95));
      const aligned = markersAligned(points, sheet.markers, canvas.width, canvas.height);
      const still = aligned && previous?.every((p, i) => Math.hypot(points[i].x - p.x, points[i].y - p.y) <= canvas.width * 0.018);
      stable = aligned ? (still ? stable + 1 : 1) : 0;
      previous = aligned ? points : null;
      frame.classList.toggle('is-locked', aligned);
      const message = aligned ? 'Đã thấy đủ bốn góc. Giữ yên…' : 'Đưa đủ bốn ô đen vào khung, tránh bóng và lóa.';
      if (status.textContent !== message) status.textContent = message;
      if (stable >= 3) { capture(); return; }
    }
    timeout = setTimeout(tick, interval);
  }

  (async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia || !ctx) throw new Error('unsupported');
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: {
        facingMode: { ideal: 'environment' },
        width: { ideal: profile.cameraStream.width },
        height: { ideal: profile.cameraStream.height },
      } });
      if (closed) { stream.getTracks().forEach((track) => track.stop()); return; }
      video.srcObject = stream;
      await video.play();
      if (closed) return;
      observer = new ResizeObserver(() => { previous = null; stable = 0; geometry(); });
      observer.observe(stage);
      tick();
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (!closed) status.textContent = 'Không mở được camera trực tiếp. Kiểm tra quyền camera hoặc dùng máy ảnh của điện thoại.';
    }
  })();
}
