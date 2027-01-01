import { sb } from '../../core/supabase.js';
import { h } from '../../core/ui.js';
import { icon } from '../../core/icons.js';

export async function searchPage(term) {
  const q = term.trim().slice(0, 150);
  if (!q) return h('p', {}, 'Nhập từ khóa để tìm kiếm.');
  const pattern = '%' + q.replace(/[%_\\]/g, '\\$&') + '%';
  const [exams, docs] = await Promise.all([
    sb.from('exams').select('id,title,subjects(name)').in('status', ['active', 'closed']).ilike('title', pattern).limit(30),
    sb.from('documents').select('id,title,subjects(name)').eq('status', 'ready').is('deleted_at', null).ilike('title', pattern).limit(30)
  ]);
  function rows(result, type, symbol) {
    if (result.error) return h('p', { className: 'empty' }, 'Chưa tải được kết quả.');
    if (!result.data.length) return h('p', { className: 'empty' }, 'Không tìm thấy kết quả.');
    return h('div', { className: 'search-results' }, result.data.map(item =>
      h('a', { className: 'activity-row', href: type === 'exam' ? '#/exam/' + item.id : '#/document/' + item.id },
        h('span', { className: 'row-icon' }, icon(symbol)),
        h('span', { className: 'row-text' }, h('strong', {}, item.title), h('small', {}, item.subjects?.name || '')),
        icon('next'))));
  }
  return [h('div', { className: 'page-heading' }, h('div', { className: 'eyebrow' }, 'TÌM KIẾM'),
    h('h1', {}, 'Kết quả cho “' + q + '”')),
    h('h2', {}, 'Đề thi'), rows(exams, 'exam', 'exams'),
    h('h2', {}, 'Tài liệu'), rows(docs, 'doc', 'courses')];
}
