import { el, icon, openModal, confirmDialog, toast, emptyState, field, fmtNum } from './common.js';
import { state, saveStudent, deleteStudent, importStudents } from '../state.js';
import { toCSV, parseCSV, downloadText, downloadBlob, safeName } from '../csv.js';
import { readXlsx, writeXlsx } from '../xlsx.js';
import { parseStudentTable, STUDENT_TEMPLATE_ROWS } from '../student-import.js';

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

function openStudentEditor(student, onSaved) {
  const draft = student ? { ...student } : { name: '', sbd: '', className: '', room: '' };

  const nameInput = el('input', { type: 'text', value: draft.name, placeholder: 'Nguyễn Văn A', autocomplete: 'off' });
  const sbdInput = el('input', { type: 'text', value: draft.sbd, placeholder: 'VD: 01234', inputmode: 'numeric', autocomplete: 'off' });
  const roomInput = el('input', { type: 'text', value: draft.room ?? '', placeholder: 'VD: 11', autocomplete: 'off' });
  const classInput = el('input', { type: 'text', value: draft.className, placeholder: 'VD: 12A1', autocomplete: 'off' });

  const body = el('div', { class: 'form-grid' });
  body.append(field('Họ và tên', nameInput), field('Số báo danh', sbdInput), field('Phòng thi', roomInput), field('Lớp', classInput));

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
        await saveStudent({ ...draft, name, sbd, room: roomInput.value.trim(), className: classInput.value.trim() });
        document.querySelector('.modal-overlay')?.remove();
        toast('Đã lưu học sinh', 'ok');
        onSaved?.();
      },
    })
  );

  openModal({ title: student ? 'Sửa học sinh' : 'Thêm học sinh', body, footer });
}

function downloadStudentTemplate() {
  const bytes = writeXlsx([{ name: 'DSHS', rows: STUDENT_TEMPLATE_ROWS }]);
  downloadBlob('mau-dshs.xlsx', new Blob([bytes], { type: XLSX_MIME }));
  toast('Đã tải file mẫu DSHS (Excel)', 'ok');
}

export function renderStudents(root, ctx) {
  const head = el('div', { class: 'page-head' });
  head.append(
    el('div', {}, el('h1', { text: 'Học sinh' }), el('p', { class: 'page-sub', text: 'Danh bạ dùng để khớp tên, lớp, phòng thi khi chấm theo SBD. Không bắt buộc, nhưng giúp xuất bảng điểm có tên và phân loại theo lớp/phòng.' })),
    el('div', { class: 'btn-row' }, el('button', {
      type: 'button',
      class: 'btn',
      html: icon('upload', 18) + '<span>Nhập DSHS</span>',
      title: 'Nhập CSV hoặc Excel (.xlsx) — cột Họ tên, SBD, Phòng thi, Lớp',
      onclick: () => fileInput.click(),
    }), el('button', {
      type: 'button',
      class: 'btn',
      html: icon('download', 18) + '<span>File mẫu</span>',
      onclick: () => downloadStudentTemplate(),
    }), el('button', {
      type: 'button',
      class: 'btn',
      html: icon('download', 18) + '<span>Xuất Excel</span>',
      onclick: () => exportXlsx(),
    }), el('button', {
      type: 'button',
      class: 'btn btn-primary',
      html: icon('plus', 18) + '<span>Thêm học sinh</span>',
      onclick: () => openStudentEditor(null, () => ctx.refresh()),
    }))
  );

  async function handleRows(rows, sourceName) {
    const { data } = parseStudentTable(rows);
    if (!data.length) throw new Error('Không tìm thấy dòng hợp lệ (cần cột Họ tên hoặc SBD)');
    const res = await importStudents(data);
    const parts = [];
    if (res.added) parts.push(`thêm ${res.added}`);
    if (res.updated) parts.push(`cập nhật ${res.updated}`);
    if (!parts.length) parts.push('không có thay đổi');
    toast(`Đã nhập ${sourceName}: ${parts.join(', ')} (khớp theo SBD, không nhân đôi)`, 'ok');
    ctx.refresh();
  }

  const fileInput = el('input', { type: 'file', accept: '.csv,.xlsx,text/csv,' + XLSX_MIME, style: { display: 'none' } });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      let rows;
      if (/\.xlsx$/i.test(file.name)) {
        if (file.size > 12 * 1024 * 1024) throw new Error('Tệp Excel quá lớn (tối đa 12 MB)');
        const sheets = await readXlsx(await file.arrayBuffer());
        // Chọn sheet đầu tiên có bảng học sinh nhận diện được; nếu không có, dùng sheet đầu.
        let picked = null;
        for (const sh of sheets) {
          if (!sh?.length) continue;
          picked = picked || sh;
          if (parseStudentTable(sh.slice(0, 8)).hasHeader) {
            picked = sh;
            break;
          }
        }
        rows = picked;
        if (!rows) throw new Error('Tệp Excel rỗng');
      } else {
        rows = parseCSV(await file.text());
      }
      await handleRows(rows, /\.xlsx$/i.test(file.name) ? 'Excel' : 'CSV');
    } catch (err) {
      toast(`Nhập DSHS lỗi: ${err.message}`, 'err', 5000);
    } finally {
      fileInput.value = '';
    }
  });

  const search = el('input', { type: 'search', class: 'search', placeholder: 'Tìm theo tên, SBD, lớp, phòng…', autocomplete: 'off' });
  const tableHost = el('div', { class: 'table-wrap' });

  function exportXlsx() {
    if (!state.students.length) {
      toast('Danh bạ đang trống', 'warn');
      return;
    }
    const rows = [['STT', 'Họ và tên', 'SBD', 'Phòng thi', 'Lớp']];
    state.students.forEach((s, i) => rows.push([i + 1, s.name || '', s.sbd || '', s.room || '', s.className || '']));
    const bytes = writeXlsx([{ name: 'DSHS', rows }]);
    downloadBlob(`hoc-sinh-${safeName(new Date().toISOString().slice(0, 10))}.xlsx`, new Blob([bytes], { type: XLSX_MIME }));
    toast('Đã xuất danh sách học sinh (Excel)', 'ok');
  }

  function exportCSV() {
    const rows = [['Họ và tên', 'SBD', 'Phòng thi', 'Lớp']];
    for (const s of state.students) rows.push([s.name, s.sbd, s.room || '', s.className]);
    downloadText(`hoc-sinh-${safeName(new Date().toISOString().slice(0, 10))}.csv`, toCSV(rows));
    toast('Đã xuất danh sách học sinh (CSV)', 'ok');
  }

  function draw() {
    const q = norm(search.value);
    const list = state.students.filter((s) => !q || norm(`${s.name} ${s.sbd} ${s.className} ${s.room || ''}`).includes(q));
    tableHost.replaceChildren();

    if (!list.length) {
      tableHost.append(
        emptyState({
          title: q ? 'Không tìm thấy học sinh' : 'Danh bạ đang trống',
          message: q ? 'Thử từ khoá khác.' : 'Thêm tay hoặc nhập file DSHS (Excel/CSV) với các cột: Họ và tên, SBD, Phòng thi, Lớp. Nhập lại theo SBD sẽ cập nhật chứ không nhân đôi.',
          action: q
            ? null
            : el('button', { type: 'button', class: 'btn btn-primary', text: 'Thêm học sinh', onclick: () => openStudentEditor(null, () => ctx.refresh()) }),
        })
      );
      return;
    }

    const table = el('table', { class: 'table' });
    table.append(
      el('thead', {}, el('tr', {}, ['Họ và tên', 'SBD', 'Phòng thi', 'Lớp', ''].map((h) => el('th', { text: h }))))
    );
    const tbody = el('tbody');
    for (const s of list) {
      const tr = el('tr', {});
      tr.append(el('td', {}, el('strong', { text: s.name || '—' })));
      tr.append(el('td', { class: 'mono', text: s.sbd || '—' }));
      tr.append(el('td', { class: 'mono', text: s.room || '—' }));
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
