import { sb } from '../../core/supabase.js';
import { h, toast } from '../../core/ui.js';
import { icon } from '../../core/icons.js';
import { openRoom, stored } from './room.js';

const format = (value) => value ? new Date(value).toLocaleString('vi-VN') : 'Không đặt';

export async function waitingRoom(id, user) {
  const { data: exam, error } = await sb.from('exams')
    .select('id,title,status,subjects(name,grades(name)),exam_versions!exams_current_version_id_fkey(duration_min,open_at,close_at,answers_public)')
    .eq('id', id).maybeSingle();
  if (error || !exam?.exam_versions) return h('p', {}, 'Không tìm thấy đề thi.');
  const version = exam.exam_versions;
  const previous = user
    ? await sb.from('exam_attempts').select('id').eq('exam_id', id).eq('user_id', user.id).eq('status', 'in_progress').maybeSingle()
    : { data: stored.get(`attempt:${id}`) };
  const resume = Boolean(previous.data?.id);
  let starting = false;
  const state = h('p', { role: 'status', className: 'waiting-status' });
  const start = h('button', { type: 'button', className: 'primary' }, icon('next'), resume ? 'Tiếp tục bài thi' : 'Bắt đầu làm bài');
  const box = h('div', { className: 'waiting-room' });
  const update = () => {
    const now = Date.now();
    const opening = version.open_at ? Date.parse(version.open_at) : null;
    const closing = version.close_at ? Date.parse(version.close_at) : null;
    const future = opening && now < opening;
    const closed = exam.status !== 'active' || (closing && now >= closing);
    start.disabled = starting || (!resume && Boolean(future || closed));
    state.textContent = resume ? 'Bạn có lượt thi đang làm.' : future ? `Chưa mở · ${Math.ceil((opening - now) / 1000)} giây nữa`
      : closed ? 'Đề hiện đã đóng.' : 'Đề đang mở';
  };
  start.onclick = async () => {
    if (starting) return;
    starting = true;
    start.disabled = true;
    try { await openRoom(box, id, user, exam.title); }
    catch (err) {
      starting = false;
      toast(err.message === 'exam_not_open' ? 'Đề chưa mở hoặc đã đóng.' : 'Chưa vào được phòng thi. Hãy thử lại.');
      update();
    }
  };
  box.append(h('a', { href: `#/exam/${id}`, className: 'back-link' }, '← Chi tiết đề'),
    h('div', { className: 'page-heading' }, h('h1', {}, 'Phòng chờ'), h('p', {}, 'Kiểm tra thông tin trước khi bắt đầu.')),
    h('section', { className: 'waiting-card' }, h('h2', {}, exam.title), state,
      h('dl', { className: 'exam-facts' },
        h('dt', {}, 'Môn học'), h('dd', {}, `${exam.subjects?.name ?? ''} ${exam.subjects?.grades?.name ?? ''}`),
        h('dt', {}, 'Thời gian làm bài'), h('dd', {}, version.duration_min ? `${version.duration_min} phút` : 'Không giới hạn'),
        h('dt', {}, 'Giờ mở'), h('dd', {}, format(version.open_at)),
        h('dt', {}, 'Giờ đóng'), h('dd', {}, format(version.close_at)),
        h('dt', {}, 'Xem đáp án'), h('dd', {}, version.answers_public ? 'Có' : 'Không')),
      h('h2', {}, 'Trước khi thi'), h('p', {}, 'Khi bắt đầu, lượt thi sẽ được tạo hoặc tiếp tục. Câu trả lời được lưu trong quá trình làm bài.'), start));
  update();
  const timer = setInterval(() => { if (!box.isConnected || !box.classList.contains('waiting-room')) clearInterval(timer); else update(); }, 1000);
  return box;
}
