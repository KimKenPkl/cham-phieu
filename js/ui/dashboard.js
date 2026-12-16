import { el, icon, fmtNum, fmtDate, emptyState } from './common.js';
import { state, resultsFor, setActiveExam } from '../state.js';

function kpi(label, value, hint, iconName) {
  return el(
    'div',
    { class: 'kpi' },
    el('div', { class: 'kpi-icon', html: icon(iconName, 20) }),
    el('div', { class: 'kpi-main' }, el('div', { class: 'kpi-value', text: value }), el('div', { class: 'kpi-label', text: label })),
    hint ? el('div', { class: 'kpi-hint', text: hint }) : null
  );
}

export function renderDashboard(root, ctx) {
  const exams = state.exams;
  const totalResults = state.results.length;
  const scored = state.results.filter((r) => Number(r.max) > 0);
  const avg = scored.length ? scored.reduce((a, r) => a + Number(r.score) / Number(r.max), 0) / scored.length : NaN;

  const hero = el('section', { class: 'hero' });
  hero.append(
    el(
      'div',
      { class: 'hero-copy' },
      el('span', { class: 'eyebrow' }, 'Không tài khoản · Không máy chủ · Không giới hạn lượt chấm'),
      el('h1', {}, 'Chấm phiếu trắc nghiệm ', el('em', { text: 'ngay trên máy bạn' })),
      el(
        'p',
        {},
        'In phiếu A4, chụp ảnh bằng điện thoại, hệ thống tự tìm 4 ô định vị và đọc bong bóng. Điểm, phổ điểm và phân tích từng câu được tính tại chỗ — dữ liệu không rời khỏi thiết bị.'
      ),
      el(
        'div',
        { class: 'hero-actions' },
        el('button', {
          type: 'button',
          class: 'btn btn-primary',
          html: icon('plus', 18) + '<span>Tạo kỳ thi</span>',
          onclick: () => {
            ctx.go('exams');
            ctx.openExamEditor?.();
          },
        }),
        el('button', {
          type: 'button',
          class: 'btn',
          html: icon('scan', 18) + '<span>Quét phiếu</span>',
          onclick: () => ctx.go('scan'),
        })
      )
    ),
    el(
      'div',
      { class: 'hero-art', 'aria-hidden': 'true' },
      el('div', { class: 'hero-sheet' }, el('span', { class: 'hero-mark tl' }), el('span', { class: 'hero-mark tr' }), el('span', { class: 'hero-mark bl' }), el('span', { class: 'hero-mark br' }),
        el('div', { class: 'hero-lines' }, ...Array.from({ length: 6 }, () => el('i')))
      ),
      el('div', { class: 'hero-scanline' })
    )
  );

  const kpis = el(
    'section',
    { class: 'kpi-grid' },
    kpi('Kỳ thi', String(exams.length), exams.length ? 'đang lưu trên máy' : 'chưa có kỳ thi nào', 'exam'),
    kpi('Bài đã chấm', fmtNum(totalResults, 0), `${state.students.length} học sinh trong danh bạ`, 'results'),
    kpi('Điểm trung bình', Number.isFinite(avg) ? `${fmtNum(avg * 10, 1)}/10` : '—', scored.length ? `${scored.length} bài có điểm` : 'chưa có dữ liệu', 'stats'),
    kpi('Lưu trữ', 'Cục bộ', 'IndexedDB + sao lưu ZIP', 'backup')
  );

  const main = el('div', { class: 'grid-2' });

  const recent = el('section', { class: 'card' });
  recent.append(el('div', { class: 'card-head' }, el('h2', { text: 'Kỳ thi gần đây' }), el('button', {
    type: 'button', class: 'link-btn', text: 'Xem tất cả', onclick: () => ctx.go('exams'),
  })));

  if (!exams.length) {
    recent.append(
      emptyState({
        title: 'Chưa có kỳ thi nào',
        message: 'Tạo kỳ thi, nhập đáp án rồi in phiếu. Mỗi kỳ thi có thể có nhiều mã đề.',
        action: el('button', {
          type: 'button',
          class: 'btn btn-primary',
          text: 'Tạo kỳ thi đầu tiên',
          onclick: () => {
            ctx.go('exams');
            ctx.openExamEditor?.();
          },
        }),
      })
    );
  } else {
    const list = el('ul', { class: 'exam-list' });
    for (const exam of exams.slice(0, 4)) {
      const rs = resultsFor(exam.id);
      const avgExam = rs.filter((r) => Number(r.max) > 0);
      const mean = avgExam.length ? avgExam.reduce((a, r) => a + Number(r.score), 0) / avgExam.length : NaN;
      const item = el('li', { class: 'exam-item' });
      item.append(
        el(
          'div',
          { class: 'exam-item-main' },
          el('span', { class: `pill ${exam.sheetKind === '120q' ? 'pill-amber' : 'pill-teal'}`, text: exam.sheetKind === '120q' ? '120 câu' : '3 phần' }),
          el('strong', { text: exam.name }),
          el('span', { class: 'muted', text: [exam.className, `${Object.keys(exam.keys || {}).length} mã đề`, `${rs.length} bài`].filter(Boolean).join(' · ') })
        ),
        el(
          'div',
          { class: 'exam-item-side' },
          mean ? el('span', { class: 'score-chip', text: `${fmtNum(mean, 2)} đ` }) : el('span', { class: 'muted', text: 'chưa chấm' }),
          el('button', {
            type: 'button',
            class: 'icon-btn',
            'aria-label': `Mở ${exam.name}`,
            html: icon('arrow', 18),
            onclick: async () => {
              await setActiveExam(exam.id);
              ctx.go('scan');
            },
          })
        )
      );
      list.append(item);
    }
    recent.append(list);
  }

  const guide = el('section', { class: 'card' });
  guide.append(el('div', { class: 'card-head' }, el('h2', { text: 'Một vòng chấm trong 4 bước' })));
  const steps = [
    ['Tạo kỳ thi & đáp án', 'Chọn phiếu 3 phần hoặc 120 câu, nhập đáp án cho từng mã đề.'],
    ['In phiếu A4', 'In đúng 100%, không chọn “Fit to page”. 4 ô đen ở góc là mốc căn chỉnh.'],
    ['Chụp & quét', 'Chụp thẳng góc phiếu, đủ 4 góc, nền sáng. Tải nhiều ảnh một lúc.'],
    ['Rà soát & thống kê', 'Soát các câu bị cảnh báo, lưu điểm, xem phổ điểm và câu khó.'],
  ];
  const ol = el('ol', { class: 'steps' });
  steps.forEach(([title, desc], i) => {
    ol.append(el('li', {}, el('span', { class: 'step-no', text: String(i + 1) }), el('div', {}, el('strong', { text: title }), el('p', { text: desc }))));
  });
  guide.append(ol);

  main.append(recent, guide);

  const note = el('section', { class: 'note' });
  note.append(
    el('div', { class: 'note-icon', html: icon('info', 20) }),
    el(
      'div',
      {},
      el('strong', { text: 'Dữ liệu thuộc về bạn' }),
      el('p', {
        text: 'Ứng dụng không có đăng nhập, không gọi API ra ngoài. Toàn bộ kỳ thi, bài chấm và ảnh phiếu nằm trong IndexedDB của trình duyệt này. Hãy sao lưu ZIP định kỳ — xoá dữ liệu trình duyệt là mất.',
      })
    )
  );

  root.append(hero, kpis, main, note);
}
