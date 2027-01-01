import { sb } from '../../core/supabase.js';
import { h, toast } from '../../core/ui.js';
import { icon } from '../../core/icons.js';

export const stored = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem(k); } catch {} },
};
async function rpc(name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw error;
  return data;
}

export async function openRoom(box, examId, user, title = 'Phòng thi') {
  const slot = `attempt:${examId}`;
  let at;
  const old = !user && stored.get(slot);
  if (old) at = await rpc('get_attempt', { p_attempt: old.id, p_token: old.token }).catch(() => null);
  if (at?.status !== 'in_progress') at = await rpc('start_attempt', { p_exam: examId });
  if (!user) stored.set(slot, { id: at.id, token: at.token });
  run(box, examId, user, at, title);
}

function run(box, examId, user, at, title) {
  const key = `draft:${at.id}`;
  const draft = stored.get(key) ?? { items: {}, dirty: [] };
  for (const a of at.answers) {
    if (!draft.items[a.question_id] || a.revision >= draft.items[a.question_id].revision) {
      draft.items[a.question_id] = a;
      draft.dirty = draft.dirty.filter((q) => q !== a.question_id);
    }
  }
  const dirty = new Set(draft.dirty);
  const offset = Date.parse(at.server_now) - Date.now();
  const end = at.deadline_at ? Date.parse(at.deadline_at) : null;
  let index = 0, saving = false, sending = false, closed = false, lastTry = 0, debounce;

  const status = h('span', { role: 'status' }, dirty.size ? 'Chưa đồng bộ' : 'Đã lưu');
  const clock = h('strong', {}, end ? '' : 'Không giới hạn giờ');
  const map = h('div', { className: 'map' });
  const body = h('div', { className: 'q' });
  const item = (id) => draft.items[id] ?? { question_id: id, value: null, revision: 0, note: false, later: false };
  const answered = (q) => {
    const v = item(q.id).value;
    if (!v) return false;
    if (q.type === 'true_false') return Object.keys(v.items).length === q.choices.length;
    return q.type === 'single' || v.text.trim() !== '';
  };
  const persist = () => stored.set(key, { items: draft.items, dirty: [...dirty] });

  function change(id, patch) {
    draft.items[id] = { ...item(id), ...patch, revision: item(id).revision + 1 };
    dirty.add(id);
    status.textContent = persist() ? 'Chưa đồng bộ' : 'Máy không lưu được nháp';
    drawMap();
    clearTimeout(debounce);
    debounce = setTimeout(sync, 3000);
  }

  async function sync() {
    if (saving || closed || !dirty.size) return;
    saving = true; lastTry = Date.now();
    status.textContent = 'Đang đồng bộ';
    const sent = [...dirty].map((id) => item(id));
    try {
      const res = await rpc('save_answers', { p_attempt: at.id, p_items: sent, p_token: at.token });
      for (const s of sent) if (item(s.question_id).revision === s.revision) dirty.delete(s.question_id);
      persist();
      status.textContent = dirty.size ? 'Chưa đồng bộ' : 'Đã lưu';
      if (res.stale) toast('Có câu đã được lưu từ thiết bị khác. Tải lại trang để xem bản mới.');
    } catch (err) {
      status.textContent = navigator.onLine ? 'Có lỗi, sẽ thử lại' : 'Mất mạng, đã lưu trên máy';
    } finally { saving = false; }
  }

  function drawMap() {
    map.replaceChildren(...at.questions.map((q, i) => h('button', {
      type: 'button',
      className: `${answered(q) ? 'done' : ''} ${item(q.id).note || item(q.id).later ? 'flag' : ''}`,
      ariaCurrent: i === index ? 'step' : null,
      onclick: () => go(i),
    }, String(i + 1))));
  }

  function radio(name, label, checked, onchange) {
    return h('label', {}, h('input', { type: 'radio', name, checked, onchange }), h('span', {}, label));
  }

  function go(i) {
    index = i;
    const q = at.questions[i];
    let input;
    if (q.type === 'single') {
      input = q.choices.map((c) => radio(q.id, c.text, item(q.id).value?.option === c.id,
        () => change(q.id, { value: { option: c.id } })));
    } else if (q.type === 'true_false') {
      input = q.choices.map((c) => h('fieldset', {}, h('legend', {}, c.text),
        [true, false].map((b) => radio(`${q.id}-${c.id}`, b ? 'Đúng' : 'Sai', item(q.id).value?.items?.[c.id] === b,
          () => change(q.id, { value: { items: { ...item(q.id).value?.items, [c.id]: b } } })))));
    } else {
      input = h('label', {}, 'Đáp số', h('input', { value: item(q.id).value?.text ?? '', maxLength: 30,
        oninput: (ev) => change(q.id, { value: { text: ev.target.value } }) }));
    }
    const mark = (field, label) => h('label', {}, h('input', { type: 'checkbox', checked: item(q.id)[field],
      onchange: (ev) => change(q.id, { [field]: ev.target.checked }) }), label);
    body.replaceChildren(h('div', { className: 'question-kicker' }, `${{ single: 'Chọn một đáp án', true_false: 'Đúng hoặc sai', short: 'Trả lời ngắn' }[q.type]}`),
      h('h2', {}, `Câu ${i + 1}/${at.questions.length}`), h('p', { className: 'text' }, q.text),
      ...[input].flat(), mark('note', 'Đánh dấu ghi nhớ'), mark('later', 'Làm sau'),
      h('p', { className: 'editor-tools' }, h('button', { type: 'button', disabled: i === 0, onclick: () => go(i - 1) }, icon('back'), 'Câu trước'),
        h('button', { type: 'button', disabled: i === at.questions.length - 1, onclick: () => go(i + 1) }, 'Câu sau', icon('next'))));
    drawMap();
  }

  async function submit() {
    if (sending || closed) return;
    sending = true; lastTry = Date.now();
    status.textContent = 'Đang nộp';
    try {
      const result = await rpc('submit_attempt', { p_attempt: at.id, p_token: at.token, p_items: Object.values(draft.items) });
      closed = true;
      clearInterval(tick);
      stored.del(key); stored.del(`attempt:${examId}`);
      if (!user) stored.set(`history:${examId}`, [{ score: result.score, submitted_at: new Date().toISOString() },
        ...(stored.get(`history:${examId}`) ?? [])].slice(0, 5));
      showResult(box, at, result);
    } catch {
      status.textContent = 'Chưa nộp được. Bài vẫn lưu trên máy, hãy bấm Nộp lại.';
    } finally { sending = false; }
  }

  function confirmSubmit() {
    const nums = (test) => at.questions.map((q, i) => (test(q) ? i + 1 : null)).filter(Boolean).join(', ') || 'không có';
    const dialog = h('dialog', {}, h('h2', {}, 'Nộp bài?'),
      h('p', {}, `Đã làm ${at.questions.filter(answered).length}/${at.questions.length} câu.`),
      h('p', {}, `Chưa làm: ${nums((q) => !answered(q))}`),
      h('p', {}, `Ghi nhớ: ${nums((q) => item(q.id).note)}`),
      h('p', {}, `Làm sau: ${nums((q) => item(q.id).later)}`),
      h('button', { type: 'button', onclick: () => dialog.close() }, 'Quay lại'), ' ',
      h('button', { type: 'button', onclick: () => { dialog.close(); submit(); } }, 'Xác nhận nộp'));
    dialog.onclose = () => dialog.remove();
    box.append(dialog);
    dialog.showModal();
  }

  const tick = setInterval(() => {
    if (!box.isConnected) { sync(); clearInterval(tick); return; } // rời trang
    if (end) {
      const left = Math.max(0, Math.ceil((end - Date.now() - offset) / 1000));
      clock.textContent = `Còn ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      if (!left) { if (Date.now() - lastTry > 5000) submit(); return; }
    }
    if (dirty.size && Date.now() - lastTry > 10000) sync();
  }, 500);

  box.classList.remove('waiting-room');
  box.classList.add('exam-room');
  box.replaceChildren(h('div', { className: 'bar' },
    h('button', { type: 'button', onclick: () => {
      if (confirm('Rời phòng thi? Bài đang làm sẽ được giữ để tiếp tục.')) location.hash = `#/exam/${examId}`;
    } }, icon('back'), 'Rời phòng'), h('strong', { className: 'room-title' }, title), clock, status,
    h('button', { type: 'button', className: 'primary', onclick: confirmSubmit }, icon('submit'), 'Nộp bài')),
    h('section', { className: 'question-nav' }, h('h2', {}, 'Danh sách câu hỏi'), map,
      h('p', { className: 'map-legend' }, 'Nền xanh · Đã trả lời'),
      h('p', { className: 'map-legend' }, 'Viền đỏ · Đánh dấu')), body);
  go(0);
}

function showResult(box, at, r) {
  box.classList.remove('exam-room');
  const yesNo = (b) => (b === true ? 'Đúng' : b === false ? 'Sai' : 'bỏ trống');
  const explain = (q, k) => {
    const text = (id) => q.choices.find((c) => c.id === id)?.text ?? 'bỏ trống';
    if (q.type === 'single') return [`Bạn chọn: ${text(k.yours?.option)}`, `Đáp án: ${text(k.answer.option)}`];
    if (q.type === 'short') return [`Bạn trả lời: ${k.yours?.text || 'bỏ trống'}`, `Đáp án: ${k.answer.values.join(' hoặc ')}`];
    return q.choices.map((c) => `${c.text}: bạn chọn ${yesNo(k.yours?.items?.[c.id])}, đáp án ${yesNo(k.answer.items[c.id].answer)}. ${k.answer.items[c.id].explanation ?? ''}`);
  };
  box.replaceChildren(h('h1', {}, `${r.score} điểm`),
    h('p', {}, `Đúng ${r.correct}/${r.total} câu, sai hoặc chưa đúng hết ${r.wrong} câu.${r.auto ? ' Bài được nộp tự động do quá giờ.' : ''}`),
    r.key ? h('ol', {}, at.questions.map((q) => {
      const k = r.key.find((x) => x.question_id === q.id);
      return h('li', {}, h('p', { className: 'text' }, q.text), explain(q, k).map((line) => h('div', {}, line)),
        k.corrections ? h('small', {}, 'Câu này đã được điều chỉnh đáp án.') : null,
        k.explanation ? h('small', { className: 'text' }, k.explanation) : null);
    })) : h('p', {}, 'Người ra đề không cho xem đáp án của đề này.'),
    h('a', { href: '#/exams' }, 'Chọn đề khác'));
  scrollTo(0, 0);
}
