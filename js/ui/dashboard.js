import { el, icon } from './common.js';
import { state, examById, resultsFor } from '../state.js';
import { openTemplateGallery } from './templates.js';

export function renderDashboard(root, ctx) {
  const exam = examById(state.activeExamId) || state.exams[0];
  const create = () => ctx.openExamEditor();
  const step = (number, title, description, label, action, primary = false) => el(
    'section', { class: 'card flow-step' },
    el('span', { class: 'pill pill-teal', text: `Bước ${number}` }),
    el('h2', { text: title }),
    el('p', { class: 'muted', text: description }),
    el('button', { type: 'button', class: `btn${primary ? ' btn-primary' : ''}`, text: label, onclick: action })
  );
  root.append(
    el('section', { class: 'home-hero' },
      el('h1', { class: 'home-title', text: 'Chấm phiếu, lấy điểm' }),
      el('p', { class: 'home-sub', text: exam ? `${exam.name} · ${resultsFor(exam.id).length} bài đã lưu` : 'Bắt đầu bằng một kỳ thi. Không cần đăng nhập.' })
    ),
    el('div', { class: 'flow-grid' },
      step(1, 'Nhập đáp án', 'Chọn file Excel SmartTest / YoungMix hoặc nhập đáp án trực tiếp.', 'Tạo kỳ thi', create, !exam),
      step(2, 'Chấm bài', 'Chụp phiếu do web in, tải ảnh lên hoặc nhập bài bằng tay. Kiểm tra rồi lưu điểm.', 'Đi chấm', () => exam ? ctx.go('scan') : create(), !!exam),
      step(3, 'Lấy điểm và tổng hợp', 'Xem điểm từng học sinh, xuất CSV mở bằng Excel hoặc xem thống kê theo lớp.', 'Mở bảng điểm', () => ctx.go('results'))
    ),
    el('details', { class: 'card flow-tools' },
      el('summary', { text: 'Công cụ khác' }),
      el('div', { class: 'btn-row' },
        el('button', { type: 'button', class: 'btn', html: icon('print', 17) + '<span>Mẫu phiếu in</span>', onclick: () => openTemplateGallery(ctx) }),
        el('a', { class: 'btn', href: '#/students', text: 'Danh sách học sinh' }),
        el('a', { class: 'btn', href: '#/backup', text: 'Sao lưu dữ liệu' })
      )
    )
  );
}
