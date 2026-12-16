import { el, icon, fmtNum, fmtPct, emptyState, toast } from './common.js';
import { state, examById, resultsFor, setActiveExam, studentBySbd } from '../state.js';
import { totalMax, round } from '../grader.js';
import { toCSV, downloadText, safeName } from '../csv.js';

function statsFor(exam, results) {
  const scored = results.filter((r) => Number(r.max) > 0);
  const scaled = scored
    .map((r) => (Number(r.score) * 10) / (Number(r.max) || 10))
    .sort((a, b) => a - b);
  const n = scaled.length;
  const mean = n ? scaled.reduce((a, b) => a + b, 0) / n : 0;
  const median = n ? (n % 2 ? scaled[(n - 1) / 2] : (scaled[n / 2 - 1] + scaled[n / 2]) / 2) : 0;
  const sd = n > 1 ? Math.sqrt(scaled.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1)) : 0;
  const buckets = Array.from({ length: 10 }, (_, i) => ({ label: `${i}–${i + 1}`, count: 0 }));
  for (const s of scaled) buckets[Math.min(9, Math.max(0, Math.floor(s)))].count += 1;

  const s = exam.sections;
  const perQuestion = [];

  for (let q = 0; q < s.part1.count; q += 1) {
    let ok = 0;
    let total = 0;
    for (const r of results) {
      const d = r.detail?.part1?.[q];
      if (!d) continue;
      total += 1;
      if (d.ok) ok += 1;
    }
    perQuestion.push({ section: 'I', no: q + 1, ok, total, rate: total ? ok / total : 0 });
  }

  for (let q = 0; q < s.part2.count; q += 1) {
    let ok = 0;
    let total = 0;
    let hitSum = 0;
    for (const r of results) {
      const d = r.detail?.part2?.[q];
      if (!d) continue;
      total += 1;
      hitSum += d.hit || 0;
      if (d.hit === s.part2.ideas) ok += 1;
    }
    perQuestion.push({
      section: 'II',
      no: q + 1,
      ok,
      total,
      rate: total ? ok / total : 0,
      partial: total ? hitSum / (total * Math.max(1, s.part2.ideas)) : 0,
    });
  }

  for (let q = 0; q < s.part3.count; q += 1) {
    let ok = 0;
    let total = 0;
    for (const r of results) {
      const d = r.detail?.part3?.[q];
      if (!d) continue;
      total += 1;
      if (d.ok) ok += 1;
    }
    perQuestion.push({ section: 'III', no: q + 1, ok, total, rate: total ? ok / total : 0 });
  }

  const classes = new Map();
  for (const r of results) {
    const stu = r.sbd ? studentBySbd(r.sbd) : null;
    const cls = stu?.className || '';
    if (!cls) continue;
    if (!classes.has(cls)) classes.set(cls, []);
    classes.get(cls).push(r);
  }

  return { n, mean, median, sd, min: n ? scaled[0] : 0, max: n ? scaled[n - 1] : 0, buckets, perQuestion, scaled, classes };
}

export function renderStats(root, ctx) {
  if (!state.exams.length) {
    const card = el('section', { class: 'card' });
    card.append(
      emptyState({
        title: 'Chưa có dữ liệu',
        message: 'Tạo kỳ thi, chấm bài rồi quay lại đây để xem phổ điểm và phân tích từng câu.',
        action: el('button', { type: 'button', class: 'btn btn-primary', text: 'Tạo kỳ thi', onclick: () => ctx.openExamEditor?.() }),
      })
    );
    root.append(card);
    return;
  }

  let exam = examById(state.activeExamId) || state.exams[0];
  let section = 'I';

  const head = el('div', { class: 'page-head' });
  const select = el('select', { class: 'select' }, ...state.exams.map((e) => el('option', { value: e.id, text: e.name })));
  select.value = exam.id;

  head.append(
    el('div', {}, el('h1', { text: 'Thống kê' }), el('p', { class: 'page-sub', text: 'Phổ điểm, độ lệch chuẩn và tỉ lệ đúng từng câu — đủ để biết lớp hổng chỗ nào trước khi chữa bài.' })),
    el('button', {
      type: 'button',
      class: 'btn',
      html: icon('download', 17) + '<span>Xuất CSV</span>',
      onclick: () => exportStats(exam),
    })
  );

  const picker = el('div', { class: 'card toolbar' });
  picker.append(el('span', { class: 'field-label', text: 'Kỳ thi' }), select);

  const kpiHost = el('div', { class: 'kpi-grid' });
  const body = el('div', { class: 'grid-2' });
  const histCard = el('section', { class: 'card' });
  const hardCard = el('section', { class: 'card' });
  const qCard = el('section', { class: 'card wide-card' });
  const classCard = el('section', { class: 'card' });

  body.append(histCard, hardCard);

  function kpi(label, value, hint) {
    return el('div', { class: 'kpi' }, el('div', { class: 'kpi-value', text: value }), el('div', { class: 'kpi-label', text: label }), hint ? el('div', { class: 'kpi-hint', text: hint }) : null);
  }

  function draw() {
    const results = resultsFor(exam.id);
    const st = statsFor(exam, results);

    kpiHost.replaceChildren(
      kpi('Bài có điểm', String(st.n), `trên ${results.length} bài đã lưu`),
      kpi('Trung bình', st.n ? fmtNum(st.mean, 2) : '—', '/10'),
      kpi('Trung vị', st.n ? fmtNum(st.median, 2) : '—', '/10'),
      kpi('Độ lệch chuẩn', st.n ? fmtNum(st.sd, 2) : '—', 'càng thấp càng đồng đều'),
      kpi('Cao nhất', st.n ? fmtNum(st.max, 2) : '—', '/10'),
      kpi('Tỉ lệ ≥ 5', st.n ? fmtPct(st.scaled.filter((s) => s >= 5).length / st.n) : '—', ''),
      kpi('Tỉ lệ ≥ 8', st.n ? fmtPct(st.scaled.filter((s) => s >= 8).length / st.n) : '—', '')
    );

    // Phổ điểm
    histCard.replaceChildren(el('div', { class: 'card-head' }, el('h2', { text: 'Phổ điểm (thang 10)' })));
    if (!st.n) {
      histCard.append(el('p', { class: 'muted', text: 'Chưa có bài nào được chấm điểm.' }));
    } else {
      const maxCount = Math.max(...st.buckets.map((b) => b.count), 1);
      const chart = el('div', { class: 'histogram' });
      st.buckets.forEach((b) => {
        const col = el('div', { class: 'hist-col', title: `${b.label}: ${b.count} bài` });
        col.append(el('span', { class: 'hist-count', text: b.count ? String(b.count) : '' }));
        col.append(el('div', { class: 'hist-bar', style: { height: `${Math.round((b.count / maxCount) * 100)}%` } }));
        col.append(el('span', { class: 'hist-label', text: b.label }));
        chart.append(col);
      });
      histCard.append(chart);
      histCard.append(
        el('p', { class: 'table-foot', text: `Điểm tối đa của kỳ: ${fmtNum(totalMax(exam), 1)} · điểm được quy về thang 10 để so sánh.` })
      );
    }

    // Câu khó
    hardCard.replaceChildren(el('div', { class: 'card-head' }, el('h2', { text: 'Câu khó nhất' })));
    const hard = st.perQuestion
      .filter((q) => q.total > 0)
      .slice()
      .sort((a, b) => a.rate - b.rate)
      .slice(0, 6);
    if (!hard.length) {
      hardCard.append(el('p', { class: 'muted', text: 'Chưa đủ dữ liệu chi tiết.' }));
    } else {
      const list = el('ol', { class: 'hard-list' });
      for (const q of hard) {
        list.append(
          el(
            'li',
            {},
            el('span', { class: 'hard-no', text: `${q.section}.${q.no}` }),
            el('div', { class: 'hard-main' }, el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill bad', style: { width: `${Math.round(q.rate * 100)}%` } }))),
            el('span', { class: 'hard-rate', text: fmtPct(q.rate, 0) })
          )
        );
      }
      hardCard.append(list);
      hardCard.append(el('p', { class: 'table-foot', text: 'Phần II tính “đúng” khi đúng cả 4 ý; xem cột tỉ lệ ý đúng ở bảng dưới.' }));
    }

    // Bảng từng câu
    qCard.replaceChildren();
    const qHead = el('div', { class: 'card-head' }, el('h2', { text: 'Hiệu suất từng câu' }));
    const tabs = el('div', { class: 'segmented' });
    ['I', 'II', 'III'].forEach((sec) => {
      const count = st.perQuestion.filter((q) => q.section === sec).length;
      if (!count) return;
      tabs.append(
        el('button', {
          type: 'button',
          class: `seg${section === sec ? ' active' : ''}`,
          text: `Phần ${sec}`,
          onclick: () => {
            section = sec;
            draw();
          },
        })
      );
    });
    qHead.append(tabs);
    qCard.append(qHead);

    const rows = st.perQuestion.filter((q) => q.section === section);
    if (!rows.length) {
      qCard.append(el('p', { class: 'muted', text: 'Phần này không có câu hỏi.' }));
    } else {
      const table = el('table', { class: 'table' });
      table.append(
        el('thead', {}, el('tr', {}, ['Câu', 'Đúng', 'Tỉ lệ', section === 'II' ? 'Tỉ lệ ý đúng' : 'Biểu đồ'].map((h) => el('th', { text: h }))))
      );
      const tbody = el('tbody');
      for (const q of rows) {
        const tr = el('tr', {});
        tr.append(el('td', { class: 'mono', text: `${q.section}.${q.no}` }));
        tr.append(el('td', { class: 'mono', text: `${q.ok}/${q.total}` }));
        tr.append(el('td', { class: 'mono', text: fmtPct(q.rate) }));
        if (section === 'II') {
          tr.append(el('td', {}, el('div', { class: 'bar-track inline' }, el('div', { class: 'bar-fill', style: { width: `${Math.round((q.partial || 0) * 100)}%` } })), el('span', { class: 'muted small', text: ` ${fmtPct(q.partial || 0, 0)}` })));
        } else {
          tr.append(el('td', {}, el('div', { class: 'bar-track inline' }, el('div', { class: `bar-fill ${q.rate < 0.5 ? 'bad' : q.rate < 0.75 ? 'mid' : 'good'}`, style: { width: `${Math.round(q.rate * 100)}%` } }))));
        }
        tbody.append(tr);
      }
      table.append(tbody);
      qCard.append(el('div', { class: 'table-wrap' }, table));
    }

    // Theo lớp
    classCard.replaceChildren();
    classCard.hidden = st.classes.size <= 1;
    if (st.classes.size > 1) {
      classCard.append(el('div', { class: 'card-head' }, el('h2', { text: 'So sánh theo lớp' })));
      const rowsCls = [...st.classes.entries()]
        .map(([cls, list]) => {
          const cst = statsFor(exam, list);
          return { cls, n: cst.n, mean: cst.mean, sd: cst.sd };
        })
        .sort((a, b) => a.cls.localeCompare(b.cls, 'vi'));
      const table = el('table', { class: 'table' });
      table.append(el('thead', {}, el('tr', {}, ['Lớp', 'Số bài', 'Trung bình', 'Độ lệch chuẩn'].map((h) => el('th', { text: h })))));
      const tb = el('tbody');
      for (const r of rowsCls) {
        tb.append(el('tr', {}, el('td', { text: r.cls }), el('td', { class: 'mono', text: String(r.n) }), el('td', { class: 'mono', text: fmtNum(r.mean, 2) }), el('td', { class: 'mono', text: fmtNum(r.sd, 2) })));
      }
      table.append(tb);
      classCard.append(el('div', { class: 'table-wrap' }, table));
    }
  }

  function exportStats(ex) {
    const st = statsFor(ex, resultsFor(ex.id));
    const rows = [['Phần', 'Câu', 'Số đúng', 'Số bài', 'Tỉ lệ đúng', 'Tỉ lệ ý đúng (phần II)']];
    for (const q of st.perQuestion) {
      rows.push([q.section, q.no, q.ok, q.total, round(q.rate * 100, 1), q.partial == null ? '' : round(q.partial * 100, 1)]);
    }
    rows.push([]);
    rows.push(['Tổng hợp', 'Số bài', 'Trung bình', 'Trung vị', 'Độ lệch chuẩn', 'Cao nhất', 'Thấp nhất']);
    rows.push(['', st.n, round(st.mean, 2), round(st.median, 2), round(st.sd, 2), round(st.max, 2), round(st.min, 2)]);
    downloadText(`thong-ke-${safeName(ex.name)}.csv`, toCSV(rows));
    toast('Đã xuất thống kê CSV', 'ok');
  }

  select.addEventListener('change', async () => {
    exam = examById(select.value) || exam;
    section = 'I';
    await setActiveExam(exam.id);
    draw();
  });

  root.append(head, picker, kpiHost, body, qCard, classCard);
  draw();
}
