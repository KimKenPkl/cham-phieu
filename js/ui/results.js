import {
  el,
  icon,
  openModal,
  closeModal,
  confirmDialog,
  toast,
  emptyState,
  field,
  fmtNum,
  fmtDate,
  fmtDateTime,
} from './common.js';
import {
  state,
  examById,
  resultsFor,
  setActiveExam,
  deleteResult,
  upsertResult,
  regradeExam,
  getPhoto,
  studentBySbd,
} from '../state.js';
import { gradeResult, totalMax, round } from '../grader.js';
import { toCSV, downloadText, safeName } from '../csv.js';
import { createAnswerForm } from './answer-form.js';

let photoUrls = [];

function revokePhotos() {
  for (const url of photoUrls) URL.revokeObjectURL(url);
  photoUrls = [];
}

function flagLabel(exam, f) {
  const [sec, q] = String(f.key).split('|');
  const n = Number(q);
  let label;
  if (sec === 'part1') label = `Câu ${n + 1}`;
  else if (sec === 'part2') label = `Câu ${exam.sections.part1.count + n + 1}`;
  else if (sec === 'part3') label = `Câu ${exam.sections.part1.count + exam.sections.part2.count + n + 1}`;
  else if (sec === 'sbd') label = `SBD cột ${n + 1}`;
  else if (sec === 'code') label = `Mã đề cột ${n + 1}`;
  else label = sec;
  if (f.type === 'double') return `${label}: tô 2 ô (${f.chosen}/${f.other})`;
  if (f.type === 'faint') return `${label}: ô tô mờ`;
  return `${label}: cần soát`;
}

function scoreTone(score, max) {
  if (!Number(max)) return '';
  const r = Number(score) / Number(max);
  return r >= 0.8 ? 'score-good' : r >= 0.5 ? 'score-mid' : 'score-low';
}

function renderBreakdown(exam, result) {
  const d = result.detail;
  const wrap = el('div', { class: 'breakdown' });
  if (!d) {
    wrap.append(el('p', { class: 'muted', text: 'Bài này không có dữ liệu chấm chi tiết (có thể do chưa có đáp án lúc lưu).' }));
    return wrap;
  }

  if (d.part1?.length) {
    wrap.append(el('h4', { class: 'bd-title', text: 'Phần I — Trắc nghiệm' }));
    const grid = el('div', { class: 'bd-grid' });
    for (const item of d.part1) {
      const cell = el('div', { class: `bd-cell ${item.ok ? 'ok' : item.got ? 'bad' : 'blank'}` });
      cell.append(el('span', { class: 'bd-q', text: String(item.q + 1) }));
      cell.append(el('span', { class: 'bd-got', text: item.got || '–' }));
      if (!item.ok) cell.append(el('span', { class: 'bd-exp', text: item.expected || '?' }));
      cell.title = `Câu ${item.q + 1}: chọn ${item.got || '–'} · đáp án ${item.expected || '–'}`;
      grid.append(cell);
    }
    wrap.append(grid);
  }

  if (d.part2?.length) {
    wrap.append(el('h4', { class: 'bd-title', text: 'Phần II — Đúng / Sai' }));
    for (const item of d.part2) {
      const row = el('div', { class: `bd-row ${item.hit === exam.sections.part2.ideas ? 'ok' : item.hit ? 'part' : 'bad'}` });
      row.append(el('span', { class: 'bd-q', text: String(exam.sections.part1.count + item.q + 1) }));
      const ideas = el('div', { class: 'bd-ideas' });
      for (const idea of item.ideas || []) {
        ideas.append(
          el('span', {
            class: `bd-idea ${idea.ok ? 'ok' : idea.got ? 'bad' : 'blank'}`,
            text: `${String.fromCharCode(97 + idea.i)}) ${idea.got || '–'}`,
            title: `Đáp án: ${idea.expected || '–'}`,
          })
        );
      }
      row.append(ideas);
      row.append(el('span', { class: 'bd-pts', text: `${item.hit}/${exam.sections.part2.ideas} · ${fmtNum(item.points, 2)} đ` }));
      wrap.append(row);
    }
  }

  if (d.part3?.length) {
    wrap.append(el('h4', { class: 'bd-title', text: 'Phần III — Trả lời ngắn' }));
    for (const item of d.part3) {
      const row = el('div', { class: `bd-row ${item.ok ? 'ok' : 'bad'}` });
      row.append(el('span', { class: 'bd-q', text: String(exam.sections.part1.count + exam.sections.part2.count + item.q + 1) }));
      row.append(el('span', { class: 'bd-got wide', text: item.got || '–' }));
      row.append(el('span', { class: 'bd-exp', text: item.ok ? '✓' : `đáp án: ${item.expected || '–'}` }));
      row.append(el('span', { class: 'bd-pts', text: `${fmtNum(item.points, 2)} đ` }));
      wrap.append(row);
    }
  }

  return wrap;
}

function openDetail(exam, result, ctx) {
  revokePhotos();
  const body = el('div', { class: 'detail' });

  const head = el('div', { class: 'detail-head' });
  head.append(
    el(
      'div',
      {},
      el('h3', { text: result.name || `SBD ${result.sbd}` }),
      el('p', { class: 'muted', text: [result.name ? `SBD ${result.sbd}` : '', result.code ? `mã đề ${result.code}` : '', fmtDateTime(result.createdAt)].filter(Boolean).join(' · ') })
    ),
    el(
      'div',
      { class: `detail-score ${scoreTone(result.score, result.max)}` },
      el('strong', { text: fmtNum(result.score, 2) }),
      el('span', { text: `/ ${fmtNum(result.max, 0)}` })
    )
  );
  body.append(head);

  if (result.note) body.append(el('p', { class: 'hint-box warn-box', text: result.note }));

  if (result.flags?.length) {
    const flags = el('div', { class: 'flag-list' });
    for (const f of result.flags) flags.append(el('span', { class: 'flag-chip static', text: flagLabel(exam, f) }));
    body.append(el('h4', { class: 'bd-title', text: `Cảnh báo khi đọc (${result.flags.length})` }), flags);
  }

  const layout = el('div', { class: 'detail-grid' });
  layout.append(renderBreakdown(exam, result));

  const photoBox = el('div', { class: 'detail-photo' });
  if (result.photoId) {
    photoBox.append(el('p', { class: 'muted small', text: 'Đang tải ảnh phiếu…' }));
    getPhoto(result.photoId)
      .then((p) => {
        if (!p?.blob) {
          photoBox.replaceChildren(el('p', { class: 'muted small', text: 'Ảnh phiếu không còn trong máy.' }));
          return;
        }
        const url = URL.createObjectURL(p.blob);
        photoUrls.push(url);
        photoBox.replaceChildren(el('img', { src: url, alt: `Ảnh phiếu SBD ${result.sbd}` }));
      })
      .catch(() => photoBox.replaceChildren(el('p', { class: 'muted small', text: 'Không đọc được ảnh phiếu.' })));
  } else {
    photoBox.append(el('p', { class: 'muted small', text: 'Bài nhập tay — không có ảnh.' }));
  }
  layout.append(photoBox);
  body.append(layout);

  const footer = el('div', { class: 'btn-row spread' });
  footer.append(
    el('button', {
      type: 'button',
      class: 'btn btn-danger-ghost',
      html: icon('trash', 16) + '<span>Xoá bài</span>',
      onclick: async () => {
        const ok = await confirmDialog({
          title: 'Xoá bài chấm',
          message: `Xoá bài của SBD ${result.sbd}? Không hoàn tác được.`,
          okText: 'Xoá',
          danger: true,
        });
        if (!ok) return;
        await deleteResult(result.id);
        closeModal();
        toast('Đã xoá bài', 'ok');
        ctx.refresh();
      },
    }),
    el(
      'div',
      { class: 'btn-row' },
      el('button', { type: 'button', class: 'btn', text: 'Đóng', onclick: () => closeModal() }),
      el('button', {
        type: 'button',
        class: 'btn btn-primary',
        html: icon('edit', 16) + '<span>Sửa bài</span>',
        onclick: () => {
          closeModal();
          openEditResult(exam, result, () => ctx.refresh());
        },
      })
    )
  );

  openModal({ title: 'Chi tiết bài chấm', wide: true, body, footer, onClose: revokePhotos });
}

function openEditResult(exam, result, onSaved) {
  const sbdInput = el('input', { type: 'text', class: 'input', value: result.sbd || '', maxlength: 12, inputmode: 'numeric' });
  const codeInput = el('input', { type: 'text', class: 'input', value: result.code || '', maxlength: 8 });

  const scoreBox = el('div', { class: 'score-preview' });

  const form = createAnswerForm({
    sections: exam.sections,
    answers: result.answers,
    key: exam.keys?.[result.code],
    flags: result.flags || [],
    onChange: () => update(),
  });

  function update() {
    const code = codeInput.value.trim();
    const key = exam.keys?.[code];
    if (!key) {
      scoreBox.classList.add('warn');
      scoreBox.replaceChildren(
        el('div', { class: 'score-main muted', text: '—' }),
        el('div', { class: 'score-label', text: code ? `Chưa có đáp án cho mã ${code}` : 'Chưa nhập mã đề' })
      );
      return;
    }
    const g = gradeResult(exam, code, form.getAnswers());
    scoreBox.classList.remove('warn');
    scoreBox.replaceChildren(
      el('div', { class: 'score-main', text: fmtNum(g.score, 2) }),
      el('div', { class: 'score-label', text: `điểm / ${fmtNum(g.max, 0)} · I ${g.correct.part1} · II ${g.correct.part2} ý · III ${g.correct.part3}` })
    );
  }

  codeInput.addEventListener('input', update);

  const meta = el('div', { class: 'form-grid cols-2' });
  meta.append(field('Số báo danh', sbdInput), field('Mã đề', codeInput));

  const body = el('div', { class: 'edit-result' });
  body.append(meta, scoreBox, form.root);

  const footer = el('div', { class: 'btn-row' });
  footer.append(
    el('button', { type: 'button', class: 'btn', text: 'Huỷ', onclick: () => closeModal() }),
    el('button', {
      type: 'button',
      class: 'btn btn-primary',
      html: icon('check', 17) + '<span>Lưu bài</span>',
      onclick: async () => {
        const sbd = sbdInput.value.trim();
        if (!sbd) {
          toast('SBD không được trống', 'warn');
          sbdInput.focus();
          return;
        }
        const code = codeInput.value.trim();
        const answers = form.getAnswers();
        const key = exam.keys?.[code];
        const graded = key ? gradeResult(exam, code, answers) : null;
        const student = studentBySbd(sbd);

        await upsertResult({
          ...result,
          sbd,
          name: student?.name || result.name || '',
          code,
          answers,
          score: graded ? graded.score : 0,
          max: graded ? graded.max : totalMax(exam),
          detail: graded ? graded.detail : null,
          correct: graded ? graded.correct : null,
          note: key ? '' : 'Chưa có đáp án cho mã đề này',
        });
        closeModal();
        toast('Đã lưu bài', 'ok');
        onSaved();
      },
    })
  );

  update();
  openModal({ title: `Sửa bài SBD ${result.sbd}`, subtitle: 'Đáp án hiển thị bên phải mỗi câu khi bật “Hiện đáp án”.', wide: true, body, footer });
}

export function renderResults(root, ctx) {
  revokePhotos();

  if (!state.exams.length) {
    const card = el('section', { class: 'card' });
    card.append(
      emptyState({
        title: 'Chưa có kỳ thi',
        message: 'Tạo kỳ thi và nhập đáp án trước khi xem kết quả.',
        action: el('button', { type: 'button', class: 'btn btn-primary', text: 'Tạo kỳ thi', onclick: () => ctx.openExamEditor?.() }),
      })
    );
    root.append(card);
    return;
  }

  const exam = examById(state.activeExamId) || state.exams[0];
  let currentExam = exam;
  let search = '';

  const head = el('div', { class: 'page-head' });
  const select = el('select', { class: 'select' }, ...state.exams.map((e) => el('option', { value: e.id, text: e.name })));
  select.value = exam.id;
  const searchInput = el('input', { type: 'search', class: 'search', placeholder: 'Tìm SBD, tên, mã đề…', autocomplete: 'off' });

  const actions = el('div', { class: 'btn-row' });
  actions.append(
    el('button', {
      type: 'button',
      class: 'btn',
      html: icon('scan', 17) + '<span>Chấm thêm</span>',
      onclick: () => ctx.go('scan'),
    }),
    el('button', {
      type: 'button',
      class: 'btn btn-primary',
      html: icon('download', 17) + '<span>Tải bảng điểm (CSV)</span>',
      onclick: () => exportResults(currentExam),
    }),
    el('button', { type: 'button', class: 'btn', text: 'Tổng hợp điểm', onclick: () => ctx.go('stats') }),
    el('button', {
      type: 'button',
      class: 'btn',
      html: icon('check', 17) + '<span>Chấm lại</span>',
      title: 'Tính lại điểm toàn bộ bài theo đáp án hiện tại',
      onclick: async () => {
        const ok = await confirmDialog({
          title: 'Chấm lại toàn bộ',
          message: `Tính lại điểm ${resultsFor(currentExam.id).length} bài của “${currentExam.name}” theo đáp án hiện tại?`,
          okText: 'Chấm lại',
        });
        if (!ok) return;
        const changed = await regradeExam(currentExam.id);
        toast(`Đã chấm lại · ${changed} bài thay đổi điểm`, 'ok');
        ctx.refresh();
      },
    })
  );

  head.append(
    el('div', {}, el('h1', { text: 'Bảng điểm' }), el('p', { class: 'page-sub', text: 'Chọn kỳ thi, tải điểm về mở bằng Excel hoặc xem tổng hợp.' })),
    actions
  );

  const picker = el('div', { class: 'card toolbar' });
  picker.append(el('span', { class: 'field-label', text: 'Kỳ thi' }), select, searchInput);

  const summaryHost = el('div', { class: 'chips' });
  const tableHost = el('div', { class: 'table-wrap' });
  const card = el('section', { class: 'card' });
  card.append(summaryHost, tableHost);

  function draw() {
    const all = resultsFor(currentExam.id);
    const list = all
      .filter((r) => {
        if (!search) return true;
        const q = search.toLowerCase();
        return `${r.sbd} ${r.name} ${r.code}`.toLowerCase().includes(q);
      })
      .sort((a, b) => String(a.sbd || '').localeCompare(String(b.sbd || ''), 'vi', { numeric: true }));

    const scored = all.filter((r) => Number(r.max) > 0);
    const mean = scored.length ? scored.reduce((a, r) => a + Number(r.score), 0) / scored.length : NaN;
    summaryHost.replaceChildren(
      el('span', { class: 'chip', text: `${all.length} bài` }),
      Number.isFinite(mean) ? el('span', { class: 'chip chip-strong', text: `TB ${fmtNum(mean, 2)}` }) : null,
      el('span', { class: 'chip', text: `${(currentExam.codes || []).length} mã đề` }),
      el('span', { class: 'chip', text: `tối đa ${fmtNum(totalMax(currentExam), 0)} điểm` })
    );

    tableHost.replaceChildren();
    if (!all.length) {
      tableHost.append(
        emptyState({
          title: 'Chưa có bài nào',
          message: 'Quét phiếu hoặc nhập tay để bắt đầu. Bài đã lưu sẽ hiện ở đây.',
          action: el('button', { type: 'button', class: 'btn btn-primary', text: 'Đi quét phiếu', onclick: () => ctx.go('scan') }),
        })
      );
      return;
    }
    if (!list.length) {
      tableHost.append(emptyState({ title: 'Không tìm thấy', message: 'Thử từ khoá khác.' }));
      return;
    }

    const table = el('table', { class: 'table results-table' });
    table.append(
      el(
        'thead',
        {},
        el('tr', {}, ['SBD', 'Họ và tên', 'Mã đề', 'Điểm', 'I', 'II', 'III', 'Cảnh báo', 'Thời gian', ''].map((h) => el('th', { text: h })))
      )
    );
    const tbody = el('tbody');
    for (const r of list) {
      const tr = el('tr', { class: 'clickable' });
      tr.addEventListener('click', () => openDetail(currentExam, r, ctx));
      tr.append(el('td', { class: 'mono', text: r.sbd || '—' }));
      tr.append(el('td', {}, el('strong', { text: r.name || '—' })));
      tr.append(el('td', { class: 'mono', text: r.code || '—' }));

      const scoreCell = el('td', {});
      scoreCell.append(el('span', { class: `score-chip ${scoreTone(r.score, r.max)}`, text: fmtNum(r.score, 2) }));
      tr.append(scoreCell);

      const s = currentExam.sections;
      tr.append(el('td', { class: 'mono', text: r.correct ? `${r.correct.part1}/${s.part1.count}` : '—' }));
      tr.append(el('td', { class: 'mono', text: r.correct ? `${r.correct.part2}/${s.part2.count * s.part2.ideas}` : '—' }));
      tr.append(el('td', { class: 'mono', text: r.correct ? `${r.correct.part3}/${s.part3.count}` : '—' }));
      tr.append(
        el(
          'td',
          {},
          r.flags?.length ? el('span', { class: 'pill pill-amber', text: String(r.flags.length) }) : el('span', { class: 'muted', text: '—' })
        )
      );
      tr.append(el('td', { class: 'muted small', text: fmtDate(r.createdAt) }));

      const actionsCell = el('td', { class: 'row-actions' });
      actionsCell.append(
        el('button', {
          type: 'button',
          class: 'icon-btn',
          title: 'Sửa bài',
          'aria-label': 'Sửa bài',
          html: icon('edit', 15),
          onclick: (e) => {
            e.stopPropagation();
            openEditResult(currentExam, r, () => ctx.refresh());
          },
        }),
        el('button', {
          type: 'button',
          class: 'icon-btn icon-btn-danger',
          title: 'Xoá bài',
          'aria-label': 'Xoá bài',
          html: icon('trash', 15),
          onclick: async (e) => {
            e.stopPropagation();
            const ok = await confirmDialog({
              title: 'Xoá bài chấm',
              message: `Xoá bài của SBD ${r.sbd}?`,
              okText: 'Xoá',
              danger: true,
            });
            if (!ok) return;
            await deleteResult(r.id);
            toast('Đã xoá bài', 'ok');
            ctx.refresh();
          },
        })
      );
      tr.append(actionsCell);
      tbody.append(tr);
    }
    table.append(tbody);
    tableHost.append(table);
    tableHost.append(el('p', { class: 'table-foot', text: `Hiển thị ${list.length}/${all.length} bài · bấm một dòng để xem chi tiết` }));
  }

  function exportResults(ex) {
    const list = resultsFor(ex.id)
      .slice()
      .sort((a, b) => String(a.sbd || '').localeCompare(String(b.sbd || ''), 'vi', { numeric: true }));
    if (!list.length) {
      toast('Chưa có bài để xuất', 'warn');
      return;
    }
    const rows = [
      ['SBD', 'Họ và tên', 'Mã đề', 'Điểm', 'Điểm tối đa', 'Phần I đúng', 'Phần II ý đúng', 'Phần III đúng', 'Cảnh báo', 'Nguồn', 'Thời gian'],
    ];
    for (const r of list) {
      rows.push([
        r.sbd,
        r.name,
        r.code,
        round(r.score ?? 0, 2),
        round(r.max ?? 0, 2),
        r.correct?.part1 ?? '',
        r.correct?.part2 ?? '',
        r.correct?.part3 ?? '',
        r.flags?.length || 0,
        r.source === 'manual' ? 'nhập tay' : 'OMR',
        fmtDateTime(r.createdAt),
      ]);
    }
    downloadText(`ket-qua-${safeName(ex.name)}.csv`, toCSV(rows));
    toast(`Đã xuất ${list.length} bài ra CSV (mở bằng Excel)`, 'ok');
  }

  select.addEventListener('change', async () => {
    currentExam = examById(select.value) || exam;
    await setActiveExam(currentExam.id);
    draw();
  });
  searchInput.addEventListener('input', () => {
    search = searchInput.value.trim();
    draw();
  });

  root.append(head, picker, card);
  draw();
}
