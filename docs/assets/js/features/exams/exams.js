import { sb } from '../../core/supabase.js';
import { h, toast } from '../../core/ui.js';
import { community } from '../community/community.js';
import { openRoom, stored } from './room.js';

const COLS = 'id,title,description,status,created_at,owner_id,subject_id,subjects(name,grades(name)),exam_versions!exams_current_version_id_fkey(duration_min,open_at,close_at,answers_public)';
const PAGE = 10;
const subjectName = (e) => `${e.subjects.name} ${e.subjects.grades.name}`;
const duration = (v) => (v.duration_min ? `${v.duration_min} phút` : 'không giới hạn giờ');

export async function exams() {
  const subjects = await sb.from('subjects').select('id,name,grades(name)').order('grade_id').order('name');
  if (subjects.error) throw subjects.error;
  const search = h('input', { type: 'search', placeholder: 'Tìm theo tên đề', ariaLabel: 'Tìm theo tên đề' });
  const pick = h('select', { ariaLabel: 'Môn học' }, h('option', { value: '' }, 'Tất cả môn'),
    subjects.data.map((s) => h('option', { value: s.id }, `${s.name} ${s.grades.name}`)));
  const ul = h('ul');
  const more = h('button', { type: 'button' }, 'Xem thêm');
  let from = 0, run = 0, timer;

  async function load(reset) {
    const mine = ++run;
    if (reset) from = 0;
    let q = sb.from('exams').select(COLS).in('status', ['active', 'closed'])
      .order('created_at', { ascending: false }).range(from, from + PAGE - 1);
    if (pick.value) q = q.eq('subject_id', pick.value);
    if (search.value.trim()) q = q.ilike('title', `%${search.value.trim().replace(/[%_\\]/g, '\\$&')}%`);
    const { data, error } = await q;
    if (mine !== run) return;
    if (error) return toast('Không tải được danh sách đề. Hãy thử lại.');
    const rows = data.map((e) => h('li', {}, h('a', { href: `#/exam/${e.id}` }, e.title),
      h('small', {}, `${subjectName(e)}, ${duration(e.exam_versions)}${e.status === 'closed' ? ', đã đóng' : ''}`)));
    if (reset) ul.replaceChildren(...rows); else ul.append(...rows);
    if (!ul.children.length) ul.append(h('li', {}, 'Không có đề phù hợp.'));
    from += data.length;
    more.hidden = data.length < PAGE;
  }
  search.oninput = () => { clearTimeout(timer); timer = setTimeout(() => load(true), 400); };
  pick.onchange = () => load(true);
  more.onclick = () => load(false);
  await load(true);
  return [h('h1', {}, 'Luyện tập'), h('div', { className: 'filters' }, search, pick), ul, more];
}

export async function examDetail(id, user) {
  const { data: e, error } = await sb.from('exams').select(COLS).eq('id', id).maybeSingle();
  if (error || !e) return h('p', {}, 'Không tìm thấy đề này.');
  const v = e.exam_versions;
  const [author, past] = await Promise.all([
    sb.from('public_profiles').select('display_name').eq('id', e.owner_id).maybeSingle(),
    user ? sb.from('exam_attempts').select('score,submitted_at').eq('exam_id', id).eq('user_id', user.id)
      .eq('status', 'submitted').order('submitted_at', { ascending: false }).limit(5)
      : { data: stored.get(`history:${id}`) ?? [] },
  ]);
  const button = h('button', { type: 'button' }, 'Bắt đầu làm bài');
  const box = h('div', {}, h('h1', {}, e.title), h('p', { className: 'text' }, e.description),
    h('p', {}, `${subjectName(e)}. Người tạo: ${author.data?.display_name ?? 'không rõ'}. Thời gian: ${duration(v)}.`),
    h('p', {}, v.answers_public ? 'Được xem đáp án.' : 'Người ra đề không cho xem đáp án.',
    user ? ' Kết quả được lưu trong hồ sơ của bạn.' : ' Bạn đang là khách, kết quả chỉ lưu trên máy này.'),
    button,
    past.data?.length ? h('ul', {}, past.data.map((a) => h('li', {},
      `${new Date(a.submitted_at).toLocaleString('vi-VN')}: ${a.score} điểm`))) : null);
  button.onclick = async () => {
    button.disabled = true;
    try { await openRoom(box, id, user); }
    catch (err) {
      toast(err.message === 'exam_not_open' ? 'Đề chưa mở hoặc đã đóng.' : 'Chưa vào được phòng thi. Hãy thử lại.');
      button.disabled = false;
    }
  };
  if (user && (user.id === e.owner_id || (await sb.rpc('is_admin')).data)) box.append(h('p', {}, h('a', { href: `#/edit/${id}` }, 'Sửa đề')));
  box.append(await community(id, user));
  return box;
}
