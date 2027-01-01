import { sb } from '../../core/supabase.js';
import { h, toast } from '../../core/ui.js';
import { parseExamJson } from './exam-json.js';
import { icon, iconOnly } from '../../core/icons.js';

const types = { single: 'Chọn một đáp án', true_false: 'Đúng hoặc sai', short: 'Trả lời ngắn' };
const letters = 'abcdefgh';
const option = (i) => ({ id: letters[i], text: '' });
const fresh = (type = 'single') => type === 'short'
  ? { type, text: '', answers: [''], tolerance: 0 }
  : type === 'true_false'
    ? { type, text: '', items: [{ ...option(0), answer: false }, { ...option(1), answer: false }], scoring: { mode: 'per_item' } }
    : { type, text: '', options: [option(0), option(1), option(2), option(3)], answer: 'a' };

async function load(id) {
  const e = await sb.from('exams').select('*,exam_versions!exams_current_version_id_fkey(*)').eq('id', id).single();
  if (e.error) throw e.error;
  const v = e.data.exam_versions;
  const qs = await sb.from('exam_questions').select('*,exam_answers(*)').eq('version_id', v.id).order('position');
  if (qs.error) throw qs.error;
  const questions = qs.data.map((q) => {
    const k = [q.exam_answers].flat()[0];
    const base = { type: q.type, ...q.content, weight: q.weight, scoring: q.scoring, explanation: k.explanation };
    if (q.type === 'single') return { ...base, answer: k.answer.option };
    if (q.type === 'short') return { ...base, answers: k.answer.values, tolerance: k.answer.tolerance };
    return { ...base, items: q.content.items.map((x) => ({ ...x, ...k.answer.items[x.id] })) };
  });
  const { title, description, subject_id, topic_id, group_id } = e.data;
  return { schema_version: 1, title, description, subject_id, topic_id, group_id, duration_min: v.duration_min,
    open_at: v.open_at, close_at: v.close_at, shuffle_questions: v.shuffle_q, shuffle_options: v.shuffle_o,
    answers_public: v.answers_public, questions };
}

function localDate(value) {
  if (!value) return '';
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

export async function editor(id, imported = null) {
  const subjects = await sb.from('subjects').select('id,name,grades(name)').order('grade_id').order('name');
  if (subjects.error) throw subjects.error;
  const doc = imported ?? (id ? await load(id) : { schema_version: 1, title: '', description: '', subject_id: subjects.data[0]?.id,
    duration_min: null, answers_public: false, shuffle_questions: false, shuffle_options: false, questions: [fresh()] });
  const field = (label, control, hint) => h('label', { className: 'field' }, h('span', {}, label), control,
    hint ? h('small', {}, hint) : null);
  const input = (value, oninput, props = {}) => h('input', { value: value ?? '', oninput, ...props });
  const text = (value, oninput, rows = 3) => h('textarea', { value: value ?? '', rows, oninput });
  const check = (label, key) => h('label', { className: 'check-field' }, h('input', { type: 'checkbox', checked: !!doc[key],
    onchange: (e) => { doc[key] = e.target.checked; } }), label);
  const subject = h('select', { onchange: (e) => { doc.subject_id = Number(e.target.value); doc.topic_id = null; } },
    subjects.data.map((s) => h('option', { value: s.id }, s.name + ' ' + s.grades.name)));
  subject.value = doc.subject_id;
  const cards = h('div', { className: 'question-cards' });
  const summary = h('span', { className: 'editor-count', role: 'status' });
  const preview = h('div', { className: 'editor-preview', hidden: true });

  function redraw() {
    summary.textContent = doc.questions.length + ' câu hỏi';
    cards.replaceChildren(...doc.questions.map((q, index) => {
      const type = h('select', { onchange: (e) => {
        doc.questions[index] = { ...fresh(e.target.value), text: q.text, weight: q.weight, explanation: q.explanation };
        redraw();
      } }, Object.entries(types).map(([value, label]) => h('option', { value }, label)));
      type.value = q.type;
      const move = (by) => {
        const to = index + by;
        if (to < 0 || to >= doc.questions.length) return;
        [doc.questions[index], doc.questions[to]] = [doc.questions[to], doc.questions[index]];
        redraw();
      };
      const controls = h('div', { className: 'editor-tools' },
        iconOnly(h('button', { type: 'button', disabled: index === 0, onclick: () => move(-1) }), 'up', 'Chuyển câu lên'),
        iconOnly(h('button', { type: 'button', disabled: index === doc.questions.length - 1, onclick: () => move(1) }), 'down', 'Chuyển câu xuống'),
        iconOnly(h('button', { type: 'button', onclick: () => {
          if (confirm('Xóa câu hỏi này?')) { doc.questions.splice(index, 1); redraw(); }
        } }), 'delete', 'Xóa câu hỏi'));
      let answers;
      if (q.type === 'short') {
        answers = [field('Đáp số chấp nhận', text((q.answers ?? []).join('\n'), (e) => {
          q.answers = e.target.value.split('\n').map(s => s.trim()).filter(Boolean);
        }), 'Mỗi đáp số trên một dòng.'),
        field('Sai số', input(q.tolerance ?? 0, (e) => { q.tolerance = Number(e.target.value); }, { type: 'number', min: 0, step: 'any' }))];
      } else {
        const key = q.type === 'single' ? 'options' : 'items';
        const items = q[key];
        const updateTable = () => {
          if (q.scoring?.mode === 'tiered') q.scoring.table = items.map((_, i) => (i + 1) / items.length);
        };
        const rows = items.map((item, n) => {
          const correct = h('input', q.type === 'single'
            ? { type: 'radio', name: 'correct-' + index, checked: q.answer === item.id, onchange: () => { q.answer = item.id; } }
            : { type: 'checkbox', checked: item.answer === true, onchange: (e) => { item.answer = e.target.checked; } });
          return h('div', { className: 'answer-row' }, h('label', { className: 'check-field' }, correct, q.type === 'single' ? letters[n].toUpperCase() : 'Đúng'),
            input(item.text, (e) => { item.text = e.target.value; }, { placeholder: 'Nội dung ' + (n + 1) }),
            h('button', { type: 'button', disabled: items.length <= 2, onclick: () => {
              items.splice(n, 1);
              updateTable();
              if (q.type === 'single' && q.answer === item.id) q.answer = items[0].id;
              redraw();
            } }, 'Xóa'));
        });
        answers = [h('p', {}, q.type === 'single' ? 'Chọn phương án đúng.' : 'Đánh dấu các ý đúng.'),
          ...rows, h('button', { type: 'button', disabled: items.length >= 8, onclick: () => {
            const next = [...letters].find(c => !items.some(x => x.id === c));
            items.push({ id: next, text: '', ...(q.type === 'true_false' ? { answer: false } : {}) });
            updateTable();
            redraw();
          } }, 'Thêm phương án')];
      }
      let scoring = null;
      if (q.type === 'true_false') {
        const mode = h('select', { onchange: (e) => {
          q.scoring = e.target.value === 'tiered'
            ? { mode: 'tiered', table: q.items.map((_, n) => (n + 1) / q.items.length) }
            : { mode: 'per_item' };
          redraw();
        } }, h('option', { value: 'per_item' }, 'Theo từng ý'), h('option', { value: 'tiered' }, 'Theo mức'));
        mode.value = q.scoring?.mode ?? 'per_item';
        scoring = h('div', {}, field('Cách chấm', mode), q.scoring?.mode === 'tiered'
          ? field('Các mức điểm', input(q.scoring.table.join('; '), (e) => {
            q.scoring.table = e.target.value.split(';').map(s => Number(s.trim()));
          }), 'Nhập các mức từ 0 đến 1, cách nhau bằng dấu chấm phẩy. Mức cuối bằng 1.') : null);
      }
      return h('section', { className: 'question-card' },
        h('div', { className: 'panel-heading' }, h('h2', {}, 'Câu ' + (index + 1)), controls),
        field('Loại câu hỏi', type), field('Nội dung câu hỏi', text(q.text, (e) => { q.text = e.target.value; })),
        ...answers, scoring, field('Trọng số', input(q.weight ?? 1, (e) => { q.weight = Number(e.target.value); }, { type: 'number', min: 0.01, step: 'any' })),
        field('Giải thích đáp án', text(q.explanation, (e) => { q.explanation = e.target.value; }, 2)));
    }));
    preview.hidden = true;
  }

  function validate() {
    if (doc.title.trim().length < 3) throw new Error('Tên đề cần ít nhất 3 ký tự.');
    if (!doc.subject_id || !doc.questions.length) throw new Error('Chọn môn và thêm ít nhất một câu.');
    doc.questions.forEach((q, i) => {
      if (!q.text?.trim()) throw new Error('Câu ' + (i + 1) + ' chưa có nội dung.');
      if (q.type === 'short' && !q.answers?.length) throw new Error('Câu ' + (i + 1) + ' thiếu đáp số.');
      if ((q.options ?? q.items ?? []).some(x => !x.text?.trim() && !x.image)) throw new Error('Câu ' + (i + 1) + ' có phương án trống.');
    });
  }
  async function save(publish, button) {
    try {
      validate();
      button.disabled = true;
      const res = await sb.rpc('save_exam', { p_doc: doc, p_exam: id ?? null, p_publish: publish });
      if (res.error) throw res.error;
      toast(publish ? 'Đã lưu và công bố đề.' : 'Đã lưu đề.');
      location.hash = id || publish ? '#/exam/' + res.data : '#/my-exams';
    } catch (e) { toast(e.message || 'Chưa lưu được đề.'); }
    finally { button.disabled = false; }
  }
  const draft = h('button', { type: 'button', onclick: () => save(false, draft) }, icon('save'), id ? 'Lưu phiên bản' : 'Lưu bản nháp');
  const publish = h('button', { type: 'button', className: 'primary', onclick: () => save(true, publish) }, icon('submit'), id ? 'Lưu và công bố' : 'Công bố đề');
  const show = h('button', { type: 'button', onclick: () => {
    try {
      validate();
      preview.replaceChildren(h('h2', {}, 'Xem trước · ' + doc.title), ...doc.questions.map((q, i) =>
        h('section', { className: 'question-card' }, h('h2', {}, 'Câu ' + (i + 1) + ' · ' + types[q.type]),
          h('p', { className: 'text' }, q.text),
          q.type === 'short' ? h('p', {}, 'Đáp số: ' + q.answers.join(' hoặc '))
            : h('ul', {}, (q.options ?? q.items).map(x => h('li', {}, x.text,
              (q.type === 'single' ? q.answer === x.id : x.answer) ? ' · Đúng' : ''))),
          q.explanation ? h('small', { className: 'text' }, q.explanation) : null)));
      preview.hidden = false;
      preview.scrollIntoView({ behavior: 'smooth' });
    } catch (e) { toast(e.message); }
  } }, icon('view'), 'Xem trước');
  async function applyJson(source) {
    const imported = parseExamJson(source);
    if (imported.subject_id != null && !subjects.data.some(s => String(s.id) === String(imported.subject_id))) {
      throw new Error('Môn học trong JSON không tồn tại. Hãy sửa subject_id theo danh mục.');
    }
    imported.subject_id ??= subjects.data[0]?.id;
    if (!confirm('Thay nội dung đang soạn bằng JSON?')) return;
    await renderImported(imported);
    toast('Đã nạp JSON. Hãy kiểm tra đề trước khi lưu.');
  }
  const file = h('input', { type: 'file', accept: '.json,application/json', className: 'json-file-input' });
  const fileStatus = h('small', { role: 'status' }, 'Chọn tệp .json hoặc kéo tệp vào đây · Tối đa 5 MB');
  async function readFile(selected) {
    if (!selected) return;
    try {
      if (!selected.name.toLowerCase().endsWith('.json')) throw new Error('Vui lòng chọn tệp .json.');
      if (selected.size > 5 * 1024 * 1024) throw new Error('Tệp JSON không được vượt quá 5 MB.');
      await applyJson(await selected.text());
    } catch (e) { fileStatus.textContent = e.message || 'Không đọc được tệp.'; toast(fileStatus.textContent); }
    finally { file.value = ''; }
  }
  file.onchange = () => readFile(file.files[0]);
  const drop = h('div', { className: 'json-drop' },
    h('label', { className: 'json-picker' }, icon('up'), 'Chọn tệp JSON', file), fileStatus);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('dragging'); };
  drop.ondragleave = () => drop.classList.remove('dragging');
  drop.ondrop = e => {
    e.preventDefault(); drop.classList.remove('dragging');
    readFile(e.dataTransfer.files[0]);
  };
  const json = h('textarea', { rows: 6, placeholder: 'Dán JSON đề schema_version 1' });
  const transfer = h('section', { className: 'editor-transfer' },
    h('div', { className: 'panel-heading' }, h('h2', {}, 'Nhập và xuất JSON'),
      h('a', { href: 'assets/examples/exam.v1.sample.json', download: 'exam.v1.sample.json' }, 'Tải mẫu JSON')),
    drop,
    h('details', {}, h('summary', {}, 'Dán nội dung JSON'), field('JSON', json),
      h('button', { type: 'button', onclick: async () => {
        try { await applyJson(json.value); } catch (e) { toast(e.message); }
      } }, 'Nạp JSON')),
    h('button', { type: 'button', className: 'quiet', onclick: () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }));
      const a = h('a', { href: url, download: 'de-thi.json' }); a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } }, icon('down'), 'Xuất JSON'));

  const metadata = h('section', { className: 'editor-panel' },
    h('h2', {}, 'Thông tin đề'),
    field('Tên đề', input(doc.title, (e) => { doc.title = e.target.value; }, { maxLength: 150 })),
    field('Mô tả', text(doc.description, (e) => { doc.description = e.target.value; })),
    field('Môn học', subject),
    field('Thời lượng (phút)', input(doc.duration_min, (e) => { doc.duration_min = e.target.value ? Number(e.target.value) : null; },
      { type: 'number', min: 1 }), 'Để trống nếu không giới hạn.'),
    h('div', { className: 'editor-columns' },
      field('Giờ mở', input(localDate(doc.open_at), (e) => { doc.open_at = e.target.value ? new Date(e.target.value).toISOString() : null; }, { type: 'datetime-local' })),
      field('Giờ đóng', input(localDate(doc.close_at), (e) => { doc.close_at = e.target.value ? new Date(e.target.value).toISOString() : null; }, { type: 'datetime-local' }))),
    check('Cho xem đáp án', 'answers_public'), check('Trộn câu hỏi', 'shuffle_questions'), check('Trộn phương án', 'shuffle_options'));
  const add = h('div', { className: 'editor-tools' }, Object.entries(types).map(([type, label]) =>
    h('button', { type: 'button', onclick: () => {
      if (doc.questions.length >= 200) return toast('Tối đa 200 câu.');
      doc.questions.push(fresh(type)); redraw(); cards.lastChild?.scrollIntoView({ behavior: 'smooth' });
    } }, '+ ' + label)));
  async function renderImported(data) {
    const content = await editor(id, data);
    document.getElementById('view').replaceChildren(...content);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  redraw();
  return [h('div', { className: 'page-heading' }, h('div', { className: 'eyebrow' }, 'SOẠN ĐỀ'),
    h('h1', {}, id ? 'Sửa đề thi' : 'Tạo đề thi'),
    h('p', {}, 'Nhập đề từ tệp JSON hoặc soạn câu hỏi trực tiếp.')),
    h('div', { className: 'editor-layout exam-editor' },
      transfer,
      h('nav', { className: 'editor-steps', ariaLabel: 'Các phần soạn đề' },
        h('a', { href: '#', onclick: e => { e.preventDefault(); metadata.scrollIntoView({ behavior: 'smooth' }); } }, '1. Thông tin đề'),
        h('a', { href: '#', onclick: e => { e.preventDefault(); cards.parentElement.scrollIntoView({ behavior: 'smooth' }); } }, '2. Câu hỏi')),
      metadata,
      h('section', { className: 'editor-panel' }, h('div', { className: 'panel-heading' }, h('h2', {}, 'Nội dung câu hỏi'), summary),
        cards, add), preview,
      h('div', { className: 'editor-actions' }, show, draft, publish))];
}
