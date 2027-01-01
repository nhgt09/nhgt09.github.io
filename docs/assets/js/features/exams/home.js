import { sb } from '../../core/supabase.js';
import { h } from '../../core/ui.js';
import { icon } from '../../core/icons.js';

export async function home(user) {
  const [exams, attempts, docs] = await Promise.all([
    sb.from('exams').select('id,title,subjects(name)', { count: 'exact' })
      .eq('status', 'active').order('created_at', { ascending: false }).limit(5),
    user ? sb.from('exam_attempts').select('exam_id,score,submitted_at,exams(title)', { count: 'exact' })
      .eq('user_id', user.id).eq('status', 'submitted').order('submitted_at', { ascending: false }).limit(5)
      : Promise.resolve({ data: [], count: 0 }),
    sb.from('documents').select('id', { count: 'exact', head: true }).eq('status', 'ready').is('deleted_at', null)
  ]);
  const stat = (symbol, label, value, href) => h('a', { className: 'stat-card', href },
    h('span', { className: 'stat-icon' }, icon(symbol)),
    h('span', {}, h('strong', {}, value ?? '—'), h('small', {}, label)));
  const row = (title, meta, href, symbol) => h('a', { className: 'activity-row', href },
    h('span', { className: 'row-icon' }, icon(symbol)),
    h('span', { className: 'row-text' }, h('strong', {}, title), h('small', {}, meta)), icon('next'));
  const heading = (title, href, label) => h('div', { className: 'panel-heading' }, h('h2', {}, title), h('a', { href }, label + ' →'));
  const list = exams.error ? h('p', { className: 'empty' }, 'Chưa tải được đề thi.') : exams.data?.length
    ? exams.data.map(e => row(e.title, e.subjects?.name || 'Đề thi', '#/exam/' + e.id, 'exams'))
    : h('p', { className: 'empty' }, 'Chưa có đề đang mở.');
  const recent = attempts.error ? h('p', { className: 'empty' }, 'Chưa tải được kết quả.') : attempts.data?.length
    ? attempts.data.map(a => row(a.exams?.title || 'Xem đề', a.score + ' điểm · ' + new Date(a.submitted_at).toLocaleDateString('vi-VN'), '#/exam/' + a.exam_id, 'clock'))
    : h('p', { className: 'empty' }, user ? 'Bạn chưa có bài đã nộp.' : 'Đăng nhập để theo dõi kết quả của bạn.');
  return [
    h('div', { className: 'page-heading' }, h('div', { className: 'eyebrow' }, 'KHÔNG GIAN HỌC TẬP'),
      h('h1', {}, user ? 'Xin chào, ' + user.display_name : 'Chào mừng đến Góc học tập'),
      h('p', {}, new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }))),
    h('section', { className: 'study-hero' }, h('div', { className: 'hero-copy' },
      h('span', { className: 'hero-tag' }, 'LUYỆN TẬP MỖI NGÀY'),
      h('h2', {}, 'Hôm nay bạn muốn ôn gì?'),
      h('p', {}, 'Khám phá đề thi theo môn học và tài liệu được cộng đồng chia sẻ.'),
      h('a', { href: '#/exams', className: 'hero-action' }, 'Khám phá đề thi ', icon('next'))),
      h('img', { src: 'assets/img/study-books.svg', alt: '', className: 'hero-art' })),
    h('div', { className: 'stats-grid' },
      stat('exams', 'Đề đang mở', exams.count, '#/exams'),
      stat('courses', 'Tài liệu chia sẻ', docs.error ? null : docs.count, '#/courses'),
      stat('submit', 'Bài đã nộp', user ? attempts.count : null, user ? '#/' : '#/login')),
    h('div', { className: 'dashboard-grid' },
      h('section', { className: 'panel' }, heading('Đề thi mới', '#/exams', 'Xem tất cả'), list),
      h('section', { className: 'panel' }, heading('Kết quả gần đây', '#/exams', 'Tìm đề'), recent))
  ];
}
