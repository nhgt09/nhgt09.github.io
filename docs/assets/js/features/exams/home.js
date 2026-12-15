import { sb } from '../../core/supabase.js';
import { h } from '../../core/ui.js';

const date = (s) => new Date(s).toLocaleDateString('vi-VN');
export async function home(user) {
  const exams = await sb.from('exams').select('id,title,created_at,subjects(name)', { count: 'exact' })
    .eq('status', 'active').order('created_at', { ascending: false }).limit(5);
  const n = (r) => (r.error ? '?' : r.count);
  const examItem = (x) => h('li', {}, h('a', { href: `#/exam/${x.id}` }, x.title),
    h('small', {}, `${x.subjects?.name ?? ''}, đăng ngày ${date(x.created_at)}`));
  return [
    h('div', { className: 'hero' },
      h('h1', {}, user ? `Chào ${user.display_name}` : 'Cùng ôn bài với cả lớp'),
      h('p', {}, `${n(exams)} đề đang mở.`)),
    h('section', { className: 'cols' }, h('h2', {}, 'Đề mới'),
      exams.error ? h('p', {}, 'Không tải được. Hãy tải lại trang.')
        : exams.data.length ? h('ul', {}, exams.data.map(examItem)) : h('p', {}, 'Chưa có đề nào.')),
  ];
}
