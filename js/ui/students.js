import { el, icon, openModal, closeModal, confirmDialog, toast, emptyState, field, fmtNum } from './common.js';
import { state, saveStudent, deleteStudent, importStudents } from '../state.js';
import { toCSV, parseCSV, downloadText, safeName } from '../csv.js';

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();

function openStudentEditor(student, onSaved) {
  const draft = student ? { ...student } : { name: '', sbd: '', className: '' };

  const nameInput = el('input', { type: 'text', value: draft.name, placeholder: 'Nguyễn Văn A', autocomplete: 'off' });
  const sbdInput = el('input', { type: 'text', value: draft.sbd, placeholder: 'VD: 01234', inputmode: 'numeric', autocomplete: 'off' });
  const classInput = el('input', { type: 'text', value: draft.className, placeholder: 'VD: 12A1', autocomplete: 'off' });

  const body = el('div', { class: 'form-grid' });
  body.append(field('Họ và tên', nameInput), field('Số báo danh', sbdInput), field('Lớp', classInput));

  const footer = el('div', { class: 'btn-row' });
  footer.append(
    el('button', { type: 'button', class: 'btn', text: 'Huỷ', onclick: () => document.querySelector('.modal-overlay')?.dispatchEvent(new MouseEvent('click')) }),
    el('button', {
      type: 'button',
      class: 'btn btn-primary',
      text: student ? 'Lưu thay đổi' : 'Thêm học sinh',
      onclick: async () => {
        const name = nameInput.value.trim();
        const sbd = sbdInput.value.trim();
        if (!name && !sbd) {
          toast('Cần ít nhất họ tên hoặc SBD', 'warn');
          nameInput.focus();
          return;
        }
        await saveStudent({ ...draft, name, sbd, className: classInput.value.trim() });
        document.querySelector('.modal-overlay')?.remove();
        toast('Đã lưu học sinh', 'ok');
        onSaved?.();
      },
    })
  );

  openModal({ title: student ? 'Sửa học sinh' : 'Thêm học sinh', body, footer });
}

export function renderStudents(root, ctx) {
  const head = el('div', { class: 'page-head' });
  head.append(
    el('div', {}, el('h1', { text: 'Học sinh' }), el('p', { class: 'page-sub', text: 'Danh bạ dùng để khớp tên khi chấm theo SBD. Không bắt buộc, nhưng giúp xuất bảng điểm có tên.' })),
    el('div', { class: 'btn-row' }, el('button', {
      type: 'button',
      class: 'btn',
      html: icon('upload', 18) + '<span>Nhập CSV</span>',
      onclick: () => fileInput.click(),
    }), el('button', {
      type: 'button',
      class: 'btn',
      html: icon('download', 18) + '<span>Xuất CSV</span>',
      onclick: () => exportCSV(),
    }), el('button', {
      type: 'button',
      class: 'btn btn-primary',
      html: icon('plus', 18) + '<span>Thêm học sinh</span>',
      onclick: () => openStudentEditor(null, () => ctx.refresh()),
    }))
  );

  const fileInput = el('input', { type: 'file', accept: '.csv,text/csv', style: { display: 'none' } });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      const rows = parseCSV(await file.text());
      if (!rows.length) throw new Error('Tệp CSV rỗng');

      const header = rows[0].map(norm);
      const hasHeader = header.some((h) => ['ten', 'ho ten', 'name', 'sbd', 'lop', 'class'].includes(h));
      const idx = { name: 0, sbd: 1, className: 2 };
      if (hasHeader) {
        const find = (...names) => header.findIndex((h) => names.includes(h));
        idx.name = find('ten', 'ho ten', 'ho va ten', 'name', 'student');
        idx.sbd = find('sbd', 'so bao danh', 'ma hs', 'ma hoc sinh');
        idx.className = find('lop', 'lop hoc', 'class', 'classname');
      }

      const data = (hasHeader ? rows.slice(1) : rows)
        .map((r) => ({
          name: idx.name >= 0 ? (r[idx.name] || '').trim() : '',
          sbd: idx.sbd >= 0 ? (r[idx.sbd] || '').trim() : '',
          className: idx.className >= 0 ? (r[idx.className] || '').trim() : '',
        }))
        .filter((r) => r.name || r.sbd);

      if (!data.length) throw new Error('Không tìm thấy dòng hợp lệ (cần cột Tên hoặc SBD)');
      const n = await importStudents(data);
      toast(`Đã nhập ${n} học sinh (cộng thêm, không xoá danh bạ cũ)`, 'ok');
      ctx.refresh();
    } catch (err) {
      toast(`Nhập CSV lỗi: ${err.message}`, 'err', 5000);
    } finally {
      fileInput.value = '';
    }
  });

  const search = el('input', { type: 'search', class: 'search', placeholder: 'Tìm theo tên, SBD, lớp…', autocomplete: 'off' });
  const tableHost = el('div', { class: 'table-wrap' });

  function exportCSV() {
    const rows = [['Họ và tên', 'SBD', 'Lớp']];
    for (const s of state.students) rows.push([s.name, s.sbd, s.className]);
    downloadText(`hoc-sinh-${safeName(new Date().toISOString().slice(0, 10))}.csv`, toCSV(rows));
    toast('Đã xuất danh sách học sinh', 'ok');
  }

  function draw() {
    const q = norm(search.value);
    const list = state.students.filter((s) => !q || norm(`${s.name} ${s.sbd} ${s.className}`).includes(q));
    tableHost.replaceChildren();

    if (!list.length) {
      tableHost.append(
        emptyState({
          title: q ? 'Không tìm thấy học sinh' : 'Danh bạ đang trống',
          message: q ? 'Thử từ khoá khác.' : 'Thêm tay hoặc nhập CSV với 3 cột: Họ và tên, SBD, Lớp.',
          action: q
            ? null
            : el('button', { type: 'button', class: 'btn btn-primary', text: 'Thêm học sinh', onclick: () => openStudentEditor(null, () => ctx.refresh()) }),
        })
      );
      return;
    }

    const table = el('table', { class: 'table' });
    table.append(
      el('thead', {}, el('tr', {}, ['Họ và tên', 'SBD', 'Lớp', ''].map((h) => el('th', { text: h }))))
    );
    const tbody = el('tbody');
    for (const s of list) {
      const tr = el('tr', {});
      tr.append(el('td', {}, el('strong', { text: s.name || '—' })));
      tr.append(el('td', { class: 'mono', text: s.sbd || '—' }));
      tr.append(el('td', { text: s.className || '—' }));
      const actions = el('td', { class: 'row-actions' });
      actions.append(
        el('button', { type: 'button', class: 'icon-btn', title: 'Sửa', 'aria-label': `Sửa ${s.name}`, html: icon('edit', 16), onclick: () => openStudentEditor(s, () => ctx.refresh()) }),
        el('button', {
          type: 'button',
          class: 'icon-btn icon-btn-danger',
          title: 'Xoá',
          'aria-label': `Xoá ${s.name}`,
          html: icon('trash', 16),
          onclick: async () => {
            const ok = await confirmDialog({ title: 'Xoá học sinh', message: `Xoá “${s.name || s.sbd}” khỏi danh bạ? Bài đã chấm vẫn giữ nguyên.`, okText: 'Xoá', danger: true });
            if (!ok) return;
            await deleteStudent(s.id);
            toast('Đã xoá', 'ok');
            ctx.refresh();
          },
        })
      );
      tr.append(actions);
      tbody.append(tr);
    }
    table.append(tbody);
    tableHost.append(table);
    tableHost.append(el('p', { class: 'table-foot', text: `${fmtNum(list.length, 0)} / ${fmtNum(state.students.length, 0)} học sinh` }));
  }

  search.addEventListener('input', draw);

  const card = el('section', { class: 'card' });
  card.append(el('div', { class: 'toolbar' }, search), tableHost);

  root.append(head, fileInput, card);
  draw();
}
