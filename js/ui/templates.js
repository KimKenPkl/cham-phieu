import { el, openModal, closeModal } from './common.js';
import { BGD_2025_PDF, BGD_2025_PREVIEW, SHEET_KINDS } from '../layout.js';
import { sheetSVG, printSheets } from '../render-svg.js';

const ORDER = ['bgd-2025', '3part', '12-4-6', '120q'];

/**
 * Thư viện mẫu phiếu: xem trước đúng như bản in, in thử, hoặc tạo kỳ thi mới.
 * Ảnh xem trước dựng từ chính layout dùng cho bộ đọc — không có chuyện
 * "bản in khác bản đọc".
 */
export function openTemplateGallery(ctx) {
  const grid = el('div', { class: 'tpl-grid' });

  for (const kind of ORDER) {
    const meta = SHEET_KINDS[kind];
    const card = el(
      'div',
      { class: 'tpl-card' },
      kind === 'bgd-2025'
        ? el('div', { class: 'tpl-thumb' }, el('img', { src: BGD_2025_PREVIEW, alt: 'Mặt trước phiếu gốc Bộ GDĐT' }))
        : el('div', { class: 'tpl-thumb', html: sheetSVG(kind, { showFooter: false }) }),
      el('div', { class: 'tpl-name', text: meta.label }),
      el('div', { class: 'tpl-desc', text: meta.hint }),
      el(
        'div',
        { class: 'tpl-actions' },
        kind === 'bgd-2025' ? el('a', {
          class: 'btn btn-sm', href: BGD_2025_PDF, target: '_blank', rel: 'noopener noreferrer', text: 'Mở PDF gốc',
        }) : el('button', {
          type: 'button',
          class: 'btn btn-sm',
          text: 'In thử',
          onclick: () => {
            try {
              printSheets({ name: meta.label, sheetKind: kind }, { copies: 1 });
            } catch {
              /* trình duyệt chặn popup: người dùng bấm lại */
            }
          },
        }),
        el('button', {
          type: 'button',
          class: 'btn btn-sm btn-primary',
          text: 'Tạo kỳ thi',
          onclick: () => {
            closeModal();
            ctx.openExamEditor?.(null, kind);
          },
        })
      )
    );
    grid.append(card);
  }

  const body = el(
    'div',
    {},
    el('p', {
      class: 'muted tpl-lead',
      text: 'In đúng 100%, khổ A4 dọc, không chọn “Fit to page”. Bốn ô đen ở bốn góc là mốc căn chỉnh cho bộ đọc.',
    }),
    grid,
    el('p', {
      class: 'muted small',
      text: 'Chọn đúng loại phiếu khi tạo bài. Phiếu gốc Bộ GDĐT và các mẫu KIM Grade dùng bố cục khác nhau.',
    })
  );

  openModal({
    title: 'Mẫu phiếu',
    subtitle: 'Xem trước rồi in — bản in và bộ đọc dùng chung một layout',
    wide: true,
    body,
  });
}
