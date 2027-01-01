import { sb } from '../../core/supabase.js';
import { h, toast } from '../../core/ui.js';
import { icon } from '../../core/icons.js';

export async function documents(user, documentId = null) {
  let documentQuery = sb.from('documents').select('*,subjects(name,grades(name))').is('deleted_at', null)
    .eq('status', 'ready').order('created_at', { ascending: false });
  documentQuery = documentId ? documentQuery.eq('id', documentId) : documentQuery.limit(100);
  const [docs, subjects] = await Promise.all([
    documentQuery,
    sb.from('subjects').select('id,name,grades(name)').order('grade_id').order('name'),
  ]);
  if (docs.error || subjects.error) throw docs.error || subjects.error;
  const admin = user && (await sb.rpc('is_admin')).data;
  const search = h('input', { type: 'search', placeholder: 'Tìm tên tài liệu', ariaLabel: 'Tìm tên tài liệu' });
  const options = () => subjects.data.map(s => h('option', { value: s.id }, s.name + ' · Khối ' + s.grades.name));
  const subject = h('select', { ariaLabel: 'Lọc theo môn' }, h('option', { value: '' }, 'Tất cả môn học'), options());
  const list = h('div', { className: 'library-grid' });
  const count = h('p', { className: 'library-count', role: 'status' });
  function draw() {
    const rows = docs.data.filter(d => (!subject.value || String(d.subject_id) === subject.value) &&
      d.title.toLocaleLowerCase('vi').includes(search.value.trim().toLocaleLowerCase('vi')));
    count.textContent = rows.length + ' tài liệu';
    list.replaceChildren(...(rows.length ? rows.map(card) : [h('p', { className: 'empty library-empty' }, 'Chưa có tài liệu phù hợp.')]));
  }
  function card(d) {
    const open = h('button', { type: 'button', className: 'quiet', onclick: async () => {
      if (d.source_url) {
        window.open(d.source_url, '_blank', 'noopener,noreferrer');
        sb.rpc('track_document', { p_doc: d.id, p_kind: 'view', p_device: null }).then(() => {});
        return;
      }
      open.disabled = true;
      try {
        const { data, error } = await sb.storage.from('documents').createSignedUrl(d.path, 60);
        if (error) throw error;
        await sb.rpc('track_document', { p_doc: d.id, p_kind: 'download', p_device: null });
        location.assign(data.signedUrl);
      } catch { toast('Không mở được tài liệu.'); }
      finally { open.disabled = false; }
    } }, d.source_url ? 'Mở trên Drive' : 'Xem / tải');
    const remove = user && (admin || d.owner_id === user.id) ? h('button', { type: 'button', className: 'quiet', onclick: async () => {
      if (!confirm('Xóa tài liệu này khỏi thư viện?')) return;
      const r = d.source_url ? await sb.rpc('remove_drive_document', { p_doc: d.id })
        : await sb.functions.invoke('documents', { body: { action: 'delete', id: d.id } });
      if (r.error) return toast('Không xóa được tài liệu.');
      docs.data = docs.data.filter(x => x.id !== d.id);
      draw();
      toast('Đã xóa tài liệu.');
    } }, 'Xóa') : null;
    return h('article', { className: 'library-card' },
      h('div', { className: 'library-cover' }, icon('courses'), h('span', {}, d.source_url ? 'GOOGLE DRIVE' : d.ext.toUpperCase())),
      h('div', { className: 'library-body' }, h('small', {}, (d.subjects?.name || '') + ' · Khối ' + (d.subjects?.grades?.name || '')),
        h('h2', {}, d.title), d.description ? h('p', {}, d.description) : null,
        h('div', { className: 'editor-tools' }, open, remove)));
  }
  search.oninput = subject.onchange = draw;
  draw();
  let add = null;
  let dialog = null;
  if (user) {
    const title = h('input', { required: true, minLength: 3, maxLength: 150, placeholder: 'Ví dụ: Ôn tập chương 1' });
    const url = h('input', { type: 'url', required: true, placeholder: 'https://drive.google.com/file/d/...' });
    const description = h('textarea', { maxLength: 2000, rows: 3, placeholder: 'Mô tả ngắn nội dung tài liệu' });
    const category = h('select', { required: true }, h('option', { value: '' }, 'Chọn môn học'), options());
    const submit = h('button', { type: 'submit', className: 'primary' }, 'Đăng tài liệu');
    const close = h('button', { type: 'button', className: 'quiet', onclick: () => dialog.close() }, 'Hủy');
    const form = h('form', { className: 'drive-form' }, h('h2', {}, 'Chia sẻ tài liệu'),
      h('p', {}, 'Dán liên kết Google Drive và cấp quyền xem cho người có liên kết trong Drive.'),
      h('label', {}, 'Tên tài liệu', title), h('label', {}, 'Môn học', category),
      h('label', {}, 'Liên kết Google Drive', url), h('label', {}, 'Mô tả', description),
      h('div', { className: 'editor-tools' }, submit, close));
    dialog = h('dialog', { className: 'drive-dialog' }, form);
    form.onsubmit = async e => {
      e.preventDefault();
      const value = url.value.trim();
      if (!/^https:\/\/(drive\.google\.com\/(file\/d\/[A-Za-z0-9_-]+|drive\/(u\/[0-9]+\/)?folders\/[A-Za-z0-9_-]+|open\?id=[A-Za-z0-9_-]+)|docs\.google\.com\/(document|spreadsheets|presentation)\/d\/[A-Za-z0-9_-]+)([/?#&].*)?$/.test(value)) {
        toast('Vui lòng nhập liên kết Google Drive hợp lệ.'); return;
      }
      submit.disabled = true;
      try {
        const r = await sb.rpc('create_drive_document', { p_title: title.value.trim(), p_description: description.value.trim(),
          p_subject: Number(category.value), p_url: value });
        if (r.error) throw r.error;
        dialog.close();
        toast('Đã đăng tài liệu.');
        if (documentId) location.hash = '#/courses';
        else dispatchEvent(new HashChangeEvent('hashchange'));
      } catch { toast('Chưa đăng được tài liệu. Hãy thử lại.'); }
      finally { submit.disabled = false; }
    };
    add = h('button', { type: 'button', className: 'primary', onclick: () => dialog.showModal() }, '+ Chia sẻ tài liệu');
  }
  return [documentId ? h('p', {}, h('a', { href: '#/courses' }, '← Tất cả tài liệu')) : null, h('div', { className: 'page-heading library-heading' },
    h('div', {}, h('div', { className: 'eyebrow' }, 'THƯ VIỆN'), h('h1', {}, 'Thư viện tài liệu'),
      h('p', {}, 'Khám phá tài liệu học tập được chia sẻ qua Google Drive.')), add),
    h('div', { className: 'filters library-filters' }, search, subject), count, list,
    user ? dialog : h('p', {}, h('a', { href: '#/login' }, 'Đăng nhập'), ' để chia sẻ tài liệu.')];
}
