import { sb } from '../supabase.js';
import { h } from '../ui.js';

const date = (s) => new Date(s).toLocaleDateString('vi-VN');
const list = (title, res, row, empty, tag = 'ul') => h('section', {}, h('h2', {}, title),
  res.error ? h('p', {}, 'Không tải được. Hãy tải lại trang.')
    : res.data.length ? h(tag, {}, res.data.map((x) => h('li', {}, row(x)))) : h('p', {}, empty));

export async function home(user) {
  const [exams, docs, board, members] = await Promise.all([
    sb.from('exams').select('id,title,created_at,subjects(name)', { count: 'exact' })
      .eq('status', 'active').order('created_at', { ascending: false }).limit(5),
    sb.from('documents').select('title,created_at,subjects(name)', { count: 'exact' })
      .eq('status', 'ready').is('deleted_at', null).order('created_at', { ascending: false }).limit(5),
    sb.rpc('leaderboard'),
    sb.from('public_profiles').select('id', { count: 'exact', head: true }),
  ]);
  const item = (x) => [x.title, h('small', {}, `${x.subjects?.name ?? ''}, đăng ngày ${date(x.created_at)}`)];
  const n = (r) => (r.error ? '?' : r.count);
  const examItem = (x) => [h('a', { href: `#/exam/${x.id}` }, x.title), ...item(x).slice(1)];
  return [
    h('div', { className: 'hero' },
      h('h1', {}, user ? `Chào ${user.display_name}` : 'Cùng ôn bài với cả lớp'),
      h('p', {}, `${n(exams)} đề đang mở, ${n(docs)} tài liệu, ${n(members)} thành viên.`)),
    h('div', { className: 'cols' },
      list('Đề mới', exams, examItem, 'Chưa có đề nào.'),
      list('Tài liệu mới', docs, item, 'Chưa có tài liệu nào.'),
      list('Dẫn đầu bảng điểm', { ...board, data: board.data?.slice(0, 5) },
        (x) => `${x.display_name}: ${x.total} điểm`, 'Chưa có ai nộp bài.', 'ol')),
  ];
}
