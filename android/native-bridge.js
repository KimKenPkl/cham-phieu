/*
 * Cầu nối native cho bản Android của KIM Chấm Phiếu.
 *
 * WebView không tải được <a download> cho blob:/data: nên tệp do app tạo
 * (CSV điểm, ZIP sao lưu) và lệnh in được chuyển sang lớp Java:
 *   - Tải tệp  -> CPNative.begin / chunk / finish  -> SAF (ACTION_CREATE_DOCUMENT)
 *   - In phiếu -> CPNative.printPage()             -> PrintManager
 *
 * Tệp được gửi theo từng khối Base64 để tránh dựng một chuỗi khổng lồ.
 * Không có yêu cầu mạng nào được gửi đi từ đây.
 */
(function () {
  'use strict';

  if (window.__kimChamPhieuBridge || !window.CPNative) return;
  window.__kimChamPhieuBridge = true;

  function notify(message) {
    try {
      window.CPNative.toast(String(message));
    } catch (e) {
      /* bỏ qua */
    }
  }

  // Uint8Array -> Base64, chia nhỏ để không tràn ngăn xếp khi gọi fromCharCode.
  function toBase64(bytes) {
    let binary = '';
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
    }
    return btoa(binary);
  }

  async function saveBlob(blob, name) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (!bytes.length) {
      notify('Không có dữ liệu để lưu.');
      return;
    }
    window.CPNative.begin(
      name || 'kim-cham-phieu-export',
      blob.type || 'application/octet-stream',
      bytes.length
    );
    const CHUNK = 512 * 1024;
    for (let i = 0; i < bytes.length; i += CHUNK) {
      window.CPNative.chunk(toBase64(bytes.subarray(i, i + CHUNK)));
    }
    window.CPNative.finish();
  }

  async function saveAnchor(anchor) {
    try {
      const url = new URL(anchor.href, location.href);
      if (url.origin !== location.origin || !/^(blob:|data:)/.test(url.href)) {
        throw new Error('Chỉ lưu được tệp do ứng dụng tạo.');
      }
      const response = await fetch(url.href);
      if (!response.ok) throw new Error('Không đọc được tệp đã tạo.');
      const blob = await response.blob();
      await saveBlob(blob, anchor.getAttribute('download') || 'kim-cham-phieu-export');
    } catch (e) {
      notify('Không xuất được tệp: ' + (e && e.message ? e.message : e));
    }
  }

  const originalClick = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (this.hasAttribute('download')) {
      void saveAnchor(this);
      return;
    }
    return originalClick.call(this);
  };

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      const anchor = target && target.closest ? target.closest('a[download]') : null;
      if (anchor) {
        event.preventDefault();
        void saveAnchor(anchor);
      }
    },
    true
  );

  // ---------------------------------------------------------------- in phiếu
  // render-svg.js tạo một "cửa sổ in" bằng window.open('', '_blank') rồi
  // document.write. Ta hứng HTML đó, dựng lại trong trang hiện tại, in bằng
  // PrintManager, và dọn dẹp sau khi in xong (sự kiện 'afterprint').
  function printHtml(html) {
    try {
      const parsed = new DOMParser().parseFromString(html, 'text/html');
      parsed.querySelectorAll('script').forEach((node) => node.remove());
      const css = Array.from(parsed.querySelectorAll('style'))
        .map((node) => node.textContent)
        .join('\n');

      const oldHost = document.getElementById('cp-print-host');
      if (oldHost) oldHost.remove();
      const oldStyle = document.getElementById('cp-print-style');
      if (oldStyle) oldStyle.remove();

      const style = document.createElement('style');
      style.id = 'cp-print-style';
      style.textContent =
        css +
        '\n#cp-print-host{position:fixed;inset:0;z-index:2147483646;background:#fff;overflow:auto;}' +
        '@media print{' +
        'body>*:not(#cp-print-host){display:none!important}' +
        '#cp-print-host{position:static!important;inset:auto!important;overflow:visible!important;background:#fff}' +
        '.page{break-after:page;page-break-after:always}}';

      const host = document.createElement('div');
      host.id = 'cp-print-host';
      host.innerHTML = parsed.body ? parsed.body.innerHTML : '';

      document.head.appendChild(style);
      document.body.appendChild(host);

      const cleanup = () => {
        window.removeEventListener('afterprint', cleanup);
        const h = document.getElementById('cp-print-host');
        if (h) h.remove();
        const s = document.getElementById('cp-print-style');
        if (s) s.remove();
      };
      window.addEventListener('afterprint', cleanup);
      setTimeout(cleanup, 120000);

      window.CPNative.printPage();
    } catch (e) {
      notify('Không mở được bản in: ' + (e && e.message ? e.message : e));
    }
  }

  window.print = function () {
    window.CPNative.printPage();
  };

  const originalOpen = window.open;
  window.open = function (url, target) {
    const blank = !url || url === '' || url === 'about:blank';
    if (target === '_blank' && blank) {
      let buffer = '';
      return {
        closed: false,
        name: '',
        focus() {},
        blur() {},
        close() {},
        print() {
          printHtml(buffer);
        },
        document: {
          open() {},
          write(chunk) {
            buffer += chunk;
          },
          writeln(chunk) {
            buffer += chunk + '\n';
          },
          close() {
            printHtml(buffer);
          },
        },
      };
    }
    return originalOpen ? originalOpen.apply(window, arguments) : null;
  };
})();
