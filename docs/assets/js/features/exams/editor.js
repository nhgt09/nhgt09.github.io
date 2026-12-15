import { sb } from '../../core/supabase.js';
import { h, toast } from '../../core/ui.js';

// Soạn nhanh: mỗi câu một khối, cách nhau 1 dòng trống
function parseQuick(text) {
  return text.trim().split(/\n\s*\n/).map((block, i) => {
    const [first, ...rows] = block.split('\n').map((s) => s.trim()).filter(Boolean);
    const q = { text: first };
    const id = (n) => 'abcdefgh'[n];
    if (rows[0]?.startsWith('=')) return { ...q, type: 'short', answers: rows.map((r) => r.slice(1).trim()) };
    if (rows.length && rows.every((r) => /^[+-]/.test(r))) {
      return { ...q, type: 'true_false', items: rows.map((r, n) => ({ id: id(n), text: r.slice(1).trim(), answer: r[0] === '+' })) };
    }
    const right = rows.findIndex((r) => r.startsWith('*'));
    if (right < 0 || rows.filter((r) => r.startsWith('*')).length > 1) throw new Error(`Câu ${i + 1}: cần đúng một dòng bắt đầu bằng *`);
    return { ...q, type: 'single', answer: id(right), options: rows.map((r, n) => ({ id: id(n), text: r.replace(/^\*/, '').trim() })) };
  });
}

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

export async function editor(id) {
  const subjects = await sb.from('subjects').select('id,name,grades(name)').order('grade_id').order('name');
  if (subjects.error) throw subjects.error;
  const old = id ? await load(id) : null;
  const input = (props) => h('input', props);
  const title = input({ value: old?.title ?? '', maxLength: 150 });
  const subject = h('select', {}, subjects.data.map((s) => h('option', { value: s.id }, `${s.name} ${s.grades.name}`)));
  if (old) subject.value = old.subject_id;
  const minutes = input({ type: 'number', min: 1, value: old?.duration_min ?? '' });
  const box = (checked) => input({ type: 'checkbox', checked });
  const open = box(old?.answers_public), sq = box(old?.shuffle_questions), so = box(old?.shuffle_options);
  const quick = h('textarea', { rows: 12, placeholder: '1+1 bằng?\n1\n*2\n\nSố 6\n+là số chẵn\n-là số nguyên tố\n\nMột nửa là?\n=0,5' });
  const json = h('textarea', { rows: 8, value: old ? JSON.stringify(old, null, 2) : '' });
  const preview = h('ol');
  const label = (text, el) => h('label', {}, text, el);

  function build() {
    if (json.value.trim()) {
      const data = JSON.parse(json.value);
      return Array.isArray(data) ? data : [data];
    }
    return [{ schema_version: 1, title: title.value, subject_id: Number(subject.value),
      duration_min: minutes.value ? Number(minutes.value) : null, answers_public: open.checked,
      shuffle_questions: sq.checked, shuffle_options: so.checked, questions: parseQuick(quick.value) }];
  }
  const show = () => {
    try {
      preview.replaceChildren(...build().flatMap((d) => [h('li', {}, h('strong', {}, `${d.title}: ${d.questions.length} câu`)),
        ...d.questions.map((q) => h('li', {}, `${q.text} (${{ single: 'trắc nghiệm', true_false: 'đúng/sai', short: 'trả lời ngắn' }[q.type]})`))]));
    } catch (e) { toast(e.message); }
  };
  const save = h('button', { type: 'button', onclick: async () => {
    save.disabled = true;
    try {
      const docs = build();
      const res = id ? await sb.rpc('save_exam', { p_doc: docs[0], p_exam: id, p_publish: true })
        : docs.length > 1 ? await sb.rpc('import_exams', { p_docs: docs })
          : await sb.rpc('save_exam', { p_doc: docs[0], p_publish: true });
      if (res.error) throw res.error;
      toast(docs.length > 1 && !id ? 'Đã nhập thành bản nháp.' : 'Đã đăng đề.');
      location.hash = '#/exams';
    } catch (e) { toast(e.message); save.disabled = false; }
  } }, id ? 'Lưu phiên bản mới' : 'Đăng đề');
  const download = h('button', { type: 'button', onclick: () => {
    try {
      const a = h('a', { download: 'de-thi.json', href: URL.createObjectURL(new Blob([JSON.stringify(build(), null, 2)])) });
      a.click();
    } catch (e) { toast(e.message); }
  } }, 'Tải JSON');

  return [h('h1', {}, id ? 'Sửa đề' : 'Tạo đề'),
    old ? h('p', {}, 'Sửa trực tiếp trong ô JSON bên dưới.') : h('div', {},
      label('Tên đề', title), label('Môn', subject), label('Thời gian (phút, để trống là không giới hạn)', minutes),
      h('div', { className: 'q' }, label('Cho xem đáp án', open), label('Trộn câu hỏi', sq), label('Trộn đáp án', so)),
      label('Câu hỏi: * đáp án đúng, +/- ý đúng/sai, = đáp số', quick)),
    label('Hoặc dán JSON (một đề hoặc mảng nhiều đề)', json),
    h('p', {}, h('button', { type: 'button', onclick: show }, 'Xem trước'), ' ', download, ' ', save), preview];
}
