import { sb } from '../../core/supabase.js';
import { h, toast } from '../../core/ui.js';

const labels = { draft: 'Bản nháp', active: 'Đang mở', closed: 'Đã đóng', hidden: 'Đã ẩn', deleted: 'Đã xóa' };

export async function myExams(user) {
  const { data, error } = await sb.from('exams').select('id,title,status,updated_at,subjects(name)')
    .eq('owner_id', user.id).neq('status', 'deleted').order('updated_at', { ascending: false });
  if (error) throw error;
  const list = h('div', { className: 'manage-list' });
  const filter = h('select', { onchange: draw }, h('option', { value: '' }, 'Tất cả trạng thái'),
    Object.entries(labels).filter(([k]) => k !== 'deleted').map(([value, label]) => h('option', { value }, label)));
  async function change(e, status) {
    if (status === 'deleted' && !confirm('Xóa đề này khỏi danh sách?')) return;
    const r = await sb.rpc('set_exam_status', { p_exam: e.id, p_status: status });
    if (r.error) return toast(r.error.message || 'Chưa đổi được trạng thái.');
    e.status = status;
    draw();
    toast('Đã cập nhật trạng thái.');
  }
  function draw() {
    const rows = data.filter(e => e.status !== 'deleted' && (!filter.value || e.status === filter.value)).map(e =>
      h('section', { className: 'manage-row' },
        h('div', {}, h('h2', {}, h('a', { href: '#/exam/' + e.id }, e.title)),
          h('small', {}, (e.subjects?.name ?? 'Đề thi') + ' · ' + new Date(e.updated_at).toLocaleDateString('vi-VN'))),
        h('span', { className: 'status-pill' }, labels[e.status]),
        h('div', { className: 'editor-tools' }, h('a', { href: '#/edit/' + e.id, className: 'quiet' }, 'Sửa'),
          h('button', { onclick: () => change(e, e.status === 'active' ? 'closed' : 'active') }, e.status === 'active' ? 'Đóng đề' : 'Mở đề'),
          h('button', { onclick: () => change(e, 'deleted') }, 'Xóa'))));
    list.replaceChildren(...(rows.length ? rows : [h('p', { className: 'empty' }, 'Chưa có đề phù hợp.')]));
  }
  draw();
  return [h('div', { className: 'page-heading' }, h('h1', {}, 'Đề của tôi'), h('p', {}, 'Quản lý bản nháp và đề đã công bố.')),
    h('div', { className: 'filters' }, filter, h('a', { href: '#/new', className: 'primary' }, 'Tạo đề mới')), list];
}
