import { el, icon, openModal, closeModal, confirmDialog, toast, emptyState, field, fmtNum, fmtDate } from './common.js';
import { state, saveExam, deleteExam, setActiveExam, resultsFor, examById } from '../state.js';
import { cloneSections } from '../grader.js';
import { buildSheet, sheetBadge } from '../layout.js';
import { importAnswerKeys } from '../key-import.js';
import { readXlsx } from '../xlsx.js';
import { printSheets } from '../render-svg.js';
import { toCSV, parseCSV, downloadText, safeName } from '../csv.js';

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .trim();

const PART_LABEL = { part1: 'I', part2: 'II', part3: 'III' };

export function emptyKey(sections) {
  return {
    part1: Array(sections.part1.count).fill(''),
    part2: Array(sections.part2.count).fill(''),
    part3: Array(sections.part3.count).fill(''),
  };
}

const normPart1 = (v) =>
  String(v || '')
    .toUpperCase()
    .replace(/[^A-D|]/g, '')
    .replace(/\|+/g, '|')
    .replace(/^\|+|\|+$/g, '')
    .slice(0, 5);

const normPart2 = (v) =>
  String(v || '')
    .toUpperCase()
    .replace(/[^ĐS*]/g, '')
    .slice(0, 4);

function parseCodes(text) {
  const seen = new Set();
  return String(text || '')
    .split(/[,;\s]+/)
    .map((s) => s.trim())
    .filter((s) => s && !seen.has(s) && seen.add(s))
    .slice(0, 20);
}

function parseKeyPaste(text, sections, mode) {
  const out = emptyKey(sections);
  let count = 0;
  const assign = (num, val) => {
    const p1 = sections.part1.count;
    const p2 = sections.part2.count;
    const p3 = sections.part3.count;
    if (num >= 1 && num <= p1) {
      const v = normPart1(val);
      if (!v) return false;
      out.part1[num - 1] = v;
      return true;
    }
    if (num <= p1 + p2) {
      const v = normPart2(val);
      if (!v) return false;
      out.part2[num - p1 - 1] = v;
      return true;
    }
    if (num <= p1 + p2 + p3) {
      const v = String(val).trim();
      if (!v) return false;
      out.part3[num - p1 - p2 - 1] = v;
      return true;
    }
    return false;
  };

  if (mode === 'sequential') {
    const tokens = String(text || '')
      .split(/[\s;]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    let num = 1;
    for (const token of tokens) {
      if (assign(num, token)) count += 1;
      num += 1;
      if (num > sections.part1.count + sections.part2.count + sections.part3.count) break;
    }
    return { key: out, count };
  }

  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    let m = line.match(/^(?:câu|cau)\s*(\d{1,3})\s*[.):=\-–]?\s*(.+)$/i);
    if (!m) m = line.match(/^(\d{1,3})\s*[.):=\-–]\s*(.+)$/);
    if (!m) m = line.match(/^(\d{1,3})\s+(.+)$/);
    if (!m) m = line.match(/^(\d{1,3})([A-DĐS*].*)$/);
    if (!m) continue;
    if (assign(Number(m[1]), m[2])) count += 1;
  }
  return { key: out, count };
}

function openPasteDialog(sections, onApply) {
  const textarea = el('textarea', {
    class: 'textarea',
    rows: 8,
    placeholder: 'Mỗi dòng: số câu + đáp án\n1 A\n2 C\n19 ĐSĐS\n23 1,5',
    spellcheck: 'false',
  });

  const mode = el('select', {}, el('option', { value: 'numbered', text: 'Có số câu (khuyến nghị)' }), el('option', { value: 'sequential', text: 'Theo thứ tự, không số' }));

  const body = el('div', { class: 'form-grid' });
  body.append(field('Cách dán', mode, 'Chọn “Theo thứ tự” nếu bạn dán lần lượt đáp án từ câu 1.'), field('Nội dung', textarea));

  const footer = el('div', { class: 'btn-row' });
  footer.append(
    el('button', { type: 'button', class: 'btn', text: 'Huỷ', onclick: () => closeModal() }),
    el('button', {
      type: 'button',
      class: 'btn btn-primary',
      text: 'Điền vào mã đang chọn',
      onclick: () => {
        const { key, count } = parseKeyPaste(textarea.value, sections, mode.value);
        if (!count) {
          toast('Không nhận ra đáp án nào. Kiểm tra lại định dạng.', 'warn');
          return;
        }
        onApply(key, count);
        closeModal();
      },
    })
  );

  openModal({ title: 'Dán nhanh đáp án', subtitle: 'Phần I: A–D (cho phép A|C). Phần II: 4 ký tự Đ/S/*. Phần III: số tự do.', body, footer });
}

function openPrintDialog(exam) {
  const copies = el('input', { type: 'number', min: 1, max: 300, value: state.settings.defaultCopies || 40 });
  const code = el('select', {}, el('option', { value: '', text: 'Không in mã đề' }), ...(exam.codes || []).map((c) => el('option', { value: c, text: `Mã ${c}` })));

  const body = el('div', { class: 'form-grid' });
  body.append(
    field('Số bản in', copies),
    field('Mã đề in trên đầu phiếu', code),
    el('p', { class: 'hint-box', text: 'In đúng 100% (không “Fit to page”). Giấy A4 dọc. 4 ô đen ở góc là mốc để bộ đọc căn chỉnh.' })
  );

  const footer = el('div', { class: 'btn-row' });
  footer.append(
    el('button', { type: 'button', class: 'btn', text: 'Huỷ', onclick: () => closeModal() }),
    el('button', {
      type: 'button',
      class: 'btn btn-primary',
      html: icon('print', 18) + '<span>Mở hộp thoại in</span>',
      onclick: () => {
        try {
          printSheets(
            { ...exam, sheetKind: exam.sheetKind },
            {
              copies: Number(copies.value) || 1,
              code: code.value,
              teacher: state.settings.teacher,
              school: state.settings.school,
            }
          );
          closeModal();
        } catch (err) {
          toast(err.message, 'err', 5000);
        }
      },
    })
  );

  openModal({ title: 'In phiếu trả lời', subtitle: `${exam.name} · ${sheetBadge(exam.sheetKind)}`, body, footer });
}

export function openExamEditor(examId = null, onSaved = () => {}, sheetKind = '3part') {
  const source = examId ? examById(examId) : null;
  const hasResults = source ? resultsFor(source.id).length > 0 : false;

  const draft = source
    ? JSON.parse(JSON.stringify(source))
    : {
        id: null,
        name: '',
        className: '',
        sheetKind,
        tolerance: 0,
        codes: ['101'],
        sections: cloneSections(sheetKind),
        keys: {},
      };

  draft.codes = Array.isArray(draft.codes) && draft.codes.length ? draft.codes : ['101'];
  draft.keys = draft.keys || {};
  for (const c of draft.codes) {
    if (!draft.keys[c]) draft.keys[c] = emptyKey(draft.sections);
  }

  let selectedCode = draft.codes[0];

  const nameInput = el('input', { type: 'text', value: draft.name, placeholder: 'VD: Kiểm tra giữa kỳ I — Hóa 12', autocomplete: 'off' });
  const classInput = el('input', { type: 'text', value: draft.className, placeholder: 'VD: 12A1', autocomplete: 'off' });
  const kindSelect = el(
    'select',
    { disabled: hasResults },
    el('option', { value: '3part', text: 'Phiếu 3 phần — 18 TN · 4 Đ/S · 6 ngắn' }),
    el('option', { value: '12-4-6', text: 'Phiếu 3 phần — 12 TN · 4 Đ/S · 6 ngắn' }),
    el('option', { value: '120q', text: 'Phiếu 120 câu — 120 TN' })
  );
  kindSelect.value = draft.sheetKind;

  const tolInput = el('input', { type: 'number', step: '0.001', min: '0', value: draft.tolerance ?? 0 });
  const codesInput = el('input', { type: 'text', value: draft.codes.join(', '), placeholder: '101, 102, 103', autocomplete: 'off' });

  const tabHost = el('div', { class: 'code-tabs' });
  const keyHost = el('div', { class: 'key-editor' });
  const keySummary = el('span', { class: 'muted' });
  const excelInput = el('input', { type: 'file', accept: '.xlsx', 'aria-label': 'Chọn tệp đáp án SmartTest hoặc YoungMix' });
  const excelStatus = el('p', { role: 'status', class: 'muted' });

  const body = el('div', { class: 'exam-editor' });

  const info = el('div', { class: 'form-grid cols-2' });
  info.append(
    field('Tên kỳ thi', nameInput),
    field('Lớp', classInput),
    field('Loại phiếu', kindSelect, hasResults ? 'Đã có bài chấm nên không đổi được loại phiếu.' : 'Đổi loại phiếu sẽ đặt lại đáp án.'),
    field('Dung sai số (Phần III)', tolInput, 'VD 0.05: chấp nhận 1,45–1,55. Để 0 nếu khớp tuyệt đối.'),
    field('Các mã đề', codesInput, 'Cách nhau bằng dấu phẩy. Mỗi mã có bộ đáp án riêng.')
  );
  body.append(info);

  const keySection = el('section', { class: 'key-section' });
  const keyHead = el('div', { class: 'key-head' });
  keyHead.append(el('div', {}, el('h3', { text: 'Đáp án' }), keySummary), el('div', { class: 'btn-row compact' }));
  keySection.append(
    keyHead,
    field('Nhập Excel SmartTest / YoungMix', excelInput, 'Chọn loại phiếu phía trên, rồi mở tệp .xlsx. File chỉ chứa đáp án; thang điểm theo loại phiếu.'),
    excelStatus, tabHost, keyHost
  );
  excelInput.addEventListener('change', async () => {
    const file = excelInput.files?.[0];
    if (!file) return;
    const kind = draft.sheetKind;
    excelInput.disabled = true;
    excelStatus.textContent = 'Đang đọc đáp án…';
    try {
      if (!/\.xlsx$/i.test(file.name) || file.size > 8 * 1024 * 1024) throw new Error('Chọn tệp .xlsx không quá 8 MB.');
      const imported = importAnswerKeys(await readXlsx(await file.arrayBuffer()), draft.sections);
      if (kind !== draft.sheetKind) throw new Error('Loại phiếu đã đổi. Hãy chọn lại tệp.');
      const keep = draft.codes.filter((c) => !imported.codes.includes(c) && (source || filledCount(draft.keys[c])));
      if (keep.length + imported.codes.length > 20) throw new Error('Chỉ hỗ trợ tối đa 20 mã đề.');
      if (imported.codes.some((c) => filledCount(draft.keys[c])) && !window.confirm('Thay đáp án của các mã đề trùng trong tệp Excel?')) {
        excelStatus.textContent = 'Đã huỷ nhập Excel.';
        return;
      }
      draft.codes = [...imported.codes, ...keep];
      draft.keys = Object.assign(Object.create(null), draft.keys, imported.keys);
      selectedCode = imported.codes[0];
      codesInput.value = draft.codes.join(', ');
      renderTabs();
      renderKeys();
      excelStatus.textContent = `Đã đọc ${imported.codes.length} mã đề. Kiểm tra đáp án rồi bấm ${source ? 'Lưu thay đổi' : 'Tạo và đi chấm'}.`;
    } catch (err) {
      excelStatus.textContent = `Không nhập được: ${err.message}`;
    } finally {
      excelInput.value = '';
      excelInput.disabled = false;
    }
  });

  const toolbar = keyHead.lastChild;
  toolbar.append(
    el('button', {
      type: 'button',
      class: 'btn btn-sm',
      html: icon('edit', 15) + '<span>Dán nhanh</span>',
      onclick: () => {
        openPasteDialog(draft.sections, (key, count) => {
          draft.keys[selectedCode] = key;
          renderKeys();
          toast(`Đã điền ${count} đáp án cho mã ${selectedCode}`, 'ok');
        });
      },
    }),
    el('button', {
      type: 'button',
      class: 'btn btn-sm',
      html: icon('upload', 15) + '<span>Nhập CSV</span>',
      onclick: () => importKeyInput.click(),
    }),
    el('button', {
      type: 'button',
      class: 'btn btn-sm',
      html: icon('download', 15) + '<span>Xuất CSV</span>',
      onclick: () => exportKeys(),
    }),
    el('button', {
      type: 'button',
      class: 'btn btn-sm',
      html: icon('print', 15) + '<span>In phiếu</span>',
      onclick: () => openPrintDialog({ ...draft, name: nameInput.value.trim() || draft.name, className: classInput.value.trim(), sheetKind: kindSelect.value }),
    })
  );

  const importKeyInput = el('input', { type: 'file', accept: '.csv,text/csv', style: { display: 'none' } });
  importKeyInput.addEventListener('change', async () => {
    const file = importKeyInput.files?.[0];
    if (!file) return;
    try {
      const rows = parseCSV(await file.text());
      if (rows.length < 2) throw new Error('Tệp CSV trống hoặc thiếu dữ liệu');
      const header = rows[0].map(norm);
      const find = (...names) => header.findIndex((h) => names.includes(h));
      const ci = { code: find('ma de', 'made', 'code'), part: find('phan', 'part'), q: find('cau', 'question', 'q'), a: find('dap an', 'answer', 'a') };
      if (Object.values(ci).some((x) => x < 0)) throw new Error('Cần 4 cột: Mã đề, Phần, Câu, Đáp án');

      let n = 0;
      for (const r of rows.slice(1)) {
        const code = (r[ci.code] || '').trim() || selectedCode;
        const partRaw = norm(r[ci.part] || '');
        const part = partRaw === 'i' || partRaw === '1' ? 'part1' : partRaw === 'ii' || partRaw === '2' ? 'part2' : partRaw === 'iii' || partRaw === '3' ? 'part3' : null;
        const q = Number((r[ci.q] || '').trim());
        const answer = (r[ci.a] || '').trim();
        if (!part || !Number.isFinite(q) || q < 1 || !answer) continue;
        if (!draft.codes.includes(code)) draft.codes.push(code);
        if (!draft.keys[code]) draft.keys[code] = emptyKey(draft.sections);
        const list = draft.keys[code][part];
        if (q <= list.length) {
          list[q - 1] = part === 'part1' ? normPart1(answer) : part === 'part2' ? normPart2(answer) : answer;
          n += 1;
        }
      }
      codesInput.value = draft.codes.join(', ');
      renderTabs();
      renderKeys();
      toast(`Đã nhập ${n} đáp án từ CSV`, 'ok');
    } catch (err) {
      toast(`Nhập CSV lỗi: ${err.message}`, 'err', 5000);
    } finally {
      importKeyInput.value = '';
    }
  });

  function exportKeys() {
    const rows = [['Mã đề', 'Phần', 'Câu', 'Đáp án']];
    for (const code of draft.codes) {
      const key = draft.keys[code];
      if (!key) continue;
      ['part1', 'part2', 'part3'].forEach((part) => {
        (key[part] || []).forEach((ans, i) => {
          if (String(ans || '').trim()) rows.push([code, PART_LABEL[part], i + 1, ans]);
        });
      });
    }
    downloadText(`dap-an-${safeName(nameInput.value || 'ky-thi')}.csv`, toCSV(rows));
    toast('Đã xuất đáp án CSV', 'ok');
  }

  function filledCount(key) {
    return ['part1', 'part2', 'part3'].reduce(
      (a, p) => a + (key?.[p] || []).filter((x) => String(x || '').trim()).length,
      0
    );
  }

  function renderTabs() {
    tabHost.replaceChildren();
    for (const code of draft.codes) {
      tabHost.append(
        el(
          'button',
          {
            type: 'button',
            class: `code-tab${code === selectedCode ? ' active' : ''}`,
            onclick: () => {
              selectedCode = code;
              renderTabs();
              renderKeys();
            },
          },
          el('span', { text: code }),
          el('i', { class: 'code-dot', title: `${filledCount(draft.keys[code])} đáp án` })
        )
      );
    }
  }

  function inputCell(value, onInput, opts = {}) {
    const input = el('input', {
      type: 'text',
      class: 'key-input' + (value ? ' filled' : ''),
      value: value || '',
      placeholder: opts.placeholder || '—',
      maxlength: opts.maxlength || 5,
      autocomplete: 'off',
      spellcheck: 'false',
    });
    input.addEventListener('input', () => {
      const v = onInput(input.value);
      if (input.value !== v) input.value = v;
      input.classList.toggle('filled', !!v);
      updateSummary();
    });
    return input;
  }

  function updateSummary() {
    const key = draft.keys[selectedCode] || emptyKey(draft.sections);
    const s = draft.sections;
    const a = (key.part1 || []).filter((x) => String(x || '').trim()).length;
    const b = (key.part2 || []).filter((x) => String(x || '').trim()).length;
    const c = (key.part3 || []).filter((x) => String(x || '').trim()).length;
    keySummary.textContent = `Mã ${selectedCode}: Phần I ${a}/${s.part1.count} · Phần II ${b}/${s.part2.count} · Phần III ${c}/${s.part3.count}`;
    const tab = tabHost.querySelector('.code-tab.active .code-dot');
    if (tab) tab.classList.toggle('done', filledCount(key) > 0);
  }

  function renderKeys() {
    keyHost.replaceChildren();
    const key = (draft.keys[selectedCode] = draft.keys[selectedCode] || emptyKey(draft.sections));
    const s = draft.sections;

    if (s.part1.count) {
      const sec = el('div', { class: 'key-block' });
      sec.append(el('div', { class: 'key-block-head' }, el('h4', { text: 'Phần I — Trắc nghiệm' }), el('span', { class: 'muted', text: `${s.part1.count} câu` })));
      const grid = el('div', { class: `key-grid${s.part1.count > 40 ? ' dense' : ''}` });
      for (let q = 0; q < s.part1.count; q += 1) {
        const cell = el('label', { class: 'key-cell' });
        cell.append(el('span', { class: 'key-q', text: String(q + 1) }));
        cell.append(
          inputCell(key.part1[q], (v) => {
            const nv = normPart1(v);
            key.part1[q] = nv;
            return nv;
          })
        );
        grid.append(cell);
      }
      sec.append(grid);
      keyHost.append(sec);
    }

    if (s.part2.count) {
      const sec = el('div', { class: 'key-block' });
      sec.append(el('div', { class: 'key-block-head' }, el('h4', { text: 'Phần II — Đúng / Sai' }), el('span', { class: 'muted', text: '4 ký tự Đ/S, dùng * để bỏ qua ý' })));
      const grid = el('div', { class: 'key-grid cols-4' });
      for (let q = 0; q < s.part2.count; q += 1) {
        const cell = el('label', { class: 'key-cell wide' });
        cell.append(el('span', { class: 'key-q', text: String(s.part1.count + q + 1) }));
        cell.append(
          inputCell(key.part2[q], (v) => {
            const nv = normPart2(v);
            key.part2[q] = nv;
            return nv;
          }, { maxlength: 4, placeholder: 'ĐSĐS' })
        );
        grid.append(cell);
      }
      sec.append(grid);
      keyHost.append(sec);
    }

    if (s.part3.count) {
      const sec = el('div', { class: 'key-block' });
      sec.append(el('div', { class: 'key-block-head' }, el('h4', { text: 'Phần III — Trả lời ngắn' }), el('span', { class: 'muted', text: 'Nhiều đáp án đúng: 1,5|1.50' })));
      const grid = el('div', { class: 'key-grid cols-3' });
      for (let q = 0; q < s.part3.count; q += 1) {
        const cell = el('label', { class: 'key-cell wide' });
        cell.append(el('span', { class: 'key-q', text: String(s.part1.count + s.part2.count + q + 1) }));
        cell.append(
          inputCell(key.part3[q], (v) => {
            key.part3[q] = v;
            return v;
          }, { maxlength: 16, placeholder: 'VD 1,5' })
        );
        grid.append(cell);
      }
      sec.append(grid);
      keyHost.append(sec);
    }

    updateSummary();
  }

  codesInput.addEventListener('change', () => {
    const codes = parseCodes(codesInput.value);
    if (!codes.length) {
      toast('Cần ít nhất một mã đề', 'warn');
      codesInput.value = draft.codes.join(', ');
      return;
    }
    draft.codes = codes;
    for (const c of codes) if (!draft.keys[c]) draft.keys[c] = emptyKey(draft.sections);
    if (!codes.includes(selectedCode)) selectedCode = codes[0];
    codesInput.value = codes.join(', ');
    renderTabs();
    renderKeys();
  });

  kindSelect.addEventListener('change', async () => {
    const next = kindSelect.value;
    if (next === draft.sheetKind) return;
    const hasKeyData = Object.values(draft.keys).some((k) => filledCount(k) > 0);
    if (hasKeyData) {
      const ok = await confirmDialog({
        title: 'Đổi loại phiếu?',
        message: 'Đổi loại phiếu sẽ đặt lại toàn bộ đáp án đang nhập. Tiếp tục?',
        okText: 'Đổi và đặt lại',
        danger: true,
      });
      if (!ok) {
        kindSelect.value = draft.sheetKind;
        return;
      }
    }
    draft.sheetKind = next;
    draft.sections = cloneSections(next);
    draft.keys = {};
    for (const c of draft.codes) draft.keys[c] = emptyKey(draft.sections);
    renderTabs();
    renderKeys();
  });

  const footer = el('div', { class: 'btn-row spread' });
  const leftActions = el('div', { class: 'btn-row' });
  if (source) {
    leftActions.append(
      el('button', {
        type: 'button',
        class: 'btn btn-danger-ghost',
        html: icon('trash', 16) + '<span>Xoá kỳ thi</span>',
        onclick: async () => {
          const n = resultsFor(source.id).length;
          const ok = await confirmDialog({
            title: 'Xoá kỳ thi',
            message: `Xoá “${source.name}”${n ? ` cùng ${n} bài đã chấm và ảnh phiếu` : ''}? Không hoàn tác được.`,
            okText: 'Xoá vĩnh viễn',
            danger: true,
          });
          if (!ok) return;
          await deleteExam(source.id);
          closeModal();
          toast('Đã xoá kỳ thi', 'ok');
          onSaved(null);
        },
      })
    );
  }

  const rightActions = el('div', { class: 'btn-row' });
  rightActions.append(
    el('button', { type: 'button', class: 'btn', text: 'Huỷ', onclick: () => closeModal() }),
    el('button', {
      type: 'button',
      class: 'btn btn-primary',
      html: icon('check', 17) + `<span>${source ? 'Lưu thay đổi' : 'Tạo và đi chấm'}</span>`,
      onclick: async () => {
        const name = nameInput.value.trim();
        if (!name) {
          toast('Nhập tên kỳ thi', 'warn');
          nameInput.focus();
          return;
        }
        const codes = parseCodes(codesInput.value);
        if (!codes.length) {
          toast('Nhập ít nhất một mã đề', 'warn');
          codesInput.focus();
          return;
        }
        const keys = {};
        for (const c of codes) keys[c] = draft.keys[c] || emptyKey(draft.sections);

        const record = {
          ...draft,
          name,
          className: classInput.value.trim(),
          sheetKind: kindSelect.value,
          tolerance: Math.max(0, Number(tolInput.value) || 0),
          codes,
          keys,
          sections: draft.sections,
        };
        try {
          const saved = await saveExam(record);
          await setActiveExam(saved.id);
          closeModal();
          toast(source ? 'Đã lưu kỳ thi' : 'Đã tạo kỳ thi', 'ok');
          onSaved(saved);
        } catch (err) {
          toast(`Lỗi lưu: ${err.message}`, 'err', 5000);
        }
      },
    })
  );

  footer.append(leftActions, rightActions);
  body.append(keySection, importKeyInput);

  renderTabs();
  renderKeys();

  openModal({
    title: source ? 'Sửa kỳ thi' : 'Tạo kỳ thi',
    subtitle: 'Đáp án lưu trên máy. Nhiều mã đề thì mỗi mã một bộ đáp án.',
    wide: true,
    body,
    footer,
  });
}

export function renderExams(root, ctx) {
  const head = el('div', { class: 'page-head' });
  head.append(
    el(
      'div',
      {},
      el('h1', { text: 'Kỳ thi & đáp án' }),
      el('p', { class: 'page-sub', text: 'Mỗi kỳ thi gồm loại phiếu, danh sách mã đề và đáp án từng mã. Đổi đáp án xong có thể chấm lại toàn bộ.' })
    ),
    el('button', {
      type: 'button',
      class: 'btn btn-primary',
      html: icon('plus', 18) + '<span>Tạo kỳ thi</span>',
      onclick: () => openExamEditor(null, () => ctx.go('scan')),
    })
  );

  const card = el('section', { class: 'card' });
  if (!state.exams.length) {
    card.append(
      emptyState({
        title: 'Chưa có kỳ thi',
        message: 'Tạo kỳ thi đầu tiên: đặt tên, chọn loại phiếu, nhập đáp án cho mã đề 101 (hoặc mã bạn dùng).',
        action: el('button', { type: 'button', class: 'btn btn-primary', text: 'Tạo kỳ thi', onclick: () => openExamEditor(null, () => ctx.go('scan')) }),
      })
    );
  } else {
    const list = el('div', { class: 'exam-cards' });
    for (const exam of state.exams) {
      const rs = resultsFor(exam.id);
      const scored = rs.filter((r) => Number(r.max) > 0);
      const mean = scored.length ? scored.reduce((a, r) => a + Number(r.score), 0) / scored.length : NaN;
      const article = el('article', { class: 'exam-card' });

      article.append(
        el(
          'div',
          { class: 'exam-card-top' },
          el(
            'div',
            {},
            el('h3', { text: exam.name }),
            el('p', { class: 'muted', text: [exam.className, `tạo ${fmtDate(exam.createdAt)}`].filter(Boolean).join(' · ') })
          ),
          el('span', { class: 'pill pill-teal', text: sheetBadge(exam.sheetKind) })
        )
      );

      const chips = el('div', { class: 'chips' });
      chips.append(el('span', { class: 'chip', text: `${(exam.codes || []).length} mã đề` }));
      chips.append(el('span', { class: 'chip', text: `${rs.length} bài đã chấm` }));
      if (Number.isFinite(mean)) chips.append(el('span', { class: 'chip chip-strong', text: `TB ${fmtNum(mean, 2)}` }));
      if (Number(exam.tolerance) > 0) chips.append(el('span', { class: 'chip', text: `dung sai ±${fmtNum(exam.tolerance, 3)}` }));
      article.append(chips);

      const actions = el('div', { class: 'exam-card-actions' });
      actions.append(
        el('button', {
          type: 'button',
          class: 'btn btn-sm btn-primary',
          html: icon('scan', 16) + '<span>Quét phiếu</span>',
          onclick: async () => {
            await setActiveExam(exam.id);
            ctx.go('scan');
          },
        }),
        el('button', {
          type: 'button',
          class: 'btn btn-sm',
          html: icon('results', 16) + '<span>Kết quả</span>',
          onclick: async () => {
            await setActiveExam(exam.id);
            ctx.go('results');
          },
        }),
        el('button', {
          type: 'button',
          class: 'btn btn-sm',
          html: icon('print', 16) + '<span>In</span>',
          onclick: () => openPrintDialog(exam),
        }),
        el('button', {
          type: 'button',
          class: 'icon-btn',
          title: 'Sửa kỳ thi',
          'aria-label': 'Sửa kỳ thi',
          html: icon('edit', 17),
          onclick: () => openExamEditor(exam.id, () => ctx.refresh()),
        }),
        el('button', {
          type: 'button',
          class: 'icon-btn icon-btn-danger',
          title: 'Xoá kỳ thi',
          'aria-label': 'Xoá kỳ thi',
          html: icon('trash', 17),
          onclick: async () => {
            const n = resultsFor(exam.id).length;
            const ok = await confirmDialog({
              title: 'Xoá kỳ thi',
              message: `Xoá “${exam.name}”${n ? ` cùng ${n} bài đã chấm` : ''}? Không hoàn tác được.`,
              okText: 'Xoá',
              danger: true,
            });
            if (!ok) return;
            await deleteExam(exam.id);
            toast('Đã xoá kỳ thi', 'ok');
            ctx.refresh();
          },
        })
      );
      article.append(actions);
      list.append(article);
    }
    card.append(list);
  }

  root.append(head, card);
}
