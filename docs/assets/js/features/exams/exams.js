import { sb } from '../../core/supabase.js';
import { h, toast } from '../../core/ui.js';
import { community } from '../community/community.js';
import { takeSearch } from '../../core/shell.js';
import { icon } from '../../core/icons.js';
import { stored } from './room.js';

const COLS = 'id,title,description,status,created_at,owner_id,subject_id,subjects(name,grades(name)),exam_versions!exams_current_version_id_fkey(duration_min,open_at,close_at,answers_public)';
const PAGE = 10;
const subjectName = (e) => [e.subjects?.name, e.subjects?.grades?.name].filter(Boolean).join(' ');
const duration = (v) => (v.duration_min ? `${v.duration_min} phút` : 'không giới hạn giờ');

export async function exams() {
  const subjects = await sb.from('subjects').select('id,name,grades(name)').order('grade_id').order('name');
  if (subjects.error) throw subjects.error;
  const search = h('input', { type: 'search', placeholder: 'Tìm theo tên đề', ariaLabel: 'Tìm theo tên đề', value: takeSearch() });
  const pick = h('select', { ariaLabel: 'Môn học' }, h('option', { value: '' }, 'Tất cả môn'),
    subjects.data.map((s) => h('option', { value: s.id }, `${s.name} ${s.grades.name}`)));
  const ul = h('div', { className: 'exam-catalog' });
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
    const rows = data.map(e => h('a', { className: 'activity-row', href: '#/exam/' + e.id },
      h('span', { className: 'row-icon' }, icon('exams')),
      h('span', { className: 'row-text' }, h('strong', {}, e.title),
        h('small', {}, subjectName(e) + ' · ' + duration(e.exam_versions) + (e.status === 'closed' ? ' · Đã đóng' : ''))),
      icon('next')));
    if (reset) ul.replaceChildren(...rows); else ul.append(...rows);
    if (!ul.children.length) ul.append(h('p', { className: 'empty' }, 'Không có đề phù hợp.'));
    from += data.length;
    more.hidden = data.length < PAGE;
  }
  search.oninput = () => { clearTimeout(timer); timer = setTimeout(() => load(true), 400); };
  pick.onchange = () => load(true);
  more.onclick = () => load(false);
  await load(true);
  return [h('div', { className: 'page-heading' }, h('div', { className: 'eyebrow' }, 'LUYỆN TẬP'), h('h1', {}, 'Đề thi'), h('p', {}, 'Tìm đề theo môn học và bắt đầu luyện tập.')), h('div', { className: 'filters' }, search, pick), ul, more];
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
  const button = h('a', { href: `#/wait/${id}`, className: 'primary' }, 'Vào phòng chờ');
  const box = h('div', { className: 'exam-detail' },
    h('a', { href: '#/exams', className: 'back-link' }, '← Danh sách đề'),
    h('div', { className: 'page-heading' }, h('h1', {}, e.title), h('p', { className: 'text' }, e.description || 'Thông tin đề thi')),
    h('section', { className: 'waiting-card' },
      h('dl', { className: 'exam-facts' },
        h('dt', {}, 'Môn học'), h('dd', {}, subjectName(e)),
        h('dt', {}, 'Người tạo'), h('dd', {}, author.data?.display_name ?? 'Không rõ'),
        h('dt', {}, 'Thời lượng'), h('dd', {}, duration(v)),
        h('dt', {}, 'Xem đáp án'), h('dd', {}, v.answers_public ? 'Có' : 'Không')),
      h('p', {}, user ? 'Kết quả được lưu trên tài khoản.' : 'Bạn đang là khách, kết quả gần đây lưu trên máy này.'),
      button),
    past.data?.length ? h('section', { className: 'waiting-card' }, h('h2', {}, 'Lượt làm gần đây'),
      h('ul', {}, past.data.map((a) => h('li', {},
        `${new Date(a.submitted_at).toLocaleString('vi-VN')}: ${a.score} điểm`)))) : null);
  if (user && (user.id === e.owner_id || (await sb.rpc('is_admin')).data)) box.append(h('p', {}, h('a', { href: `#/edit/${id}` }, 'Sửa đề')));
  try { box.append(await community(id, user)); }
  catch { box.append(h('p', { className: 'empty' }, 'Chưa tải được bình luận và đánh giá.')); }
  return box;
}
