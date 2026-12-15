import { sb } from '../../core/supabase.js';
import { h, form, toast } from '../../core/ui.js';

export async function documents(user) {
  const [docs, subjects] = await Promise.all([
    sb.from('documents').select('*,subjects(name,grades(name))').is('deleted_at', null)
      .eq('status', 'ready').order('created_at', { ascending: false }).limit(100),
    sb.from('subjects').select('id,name,grades(name)').order('grade_id'),
  ]);
  if (docs.error || subjects.error) throw docs.error || subjects.error;

  async function open(d) {
    const { data, error } = await sb.storage.from('documents').createSignedUrl(d.path, 60);
    if (error) return toast('Không mở được tệp.');
    let device;
    try { device = localStorage.getItem('device') || crypto.randomUUID(); localStorage.setItem('device', device); } catch {}
    await sb.rpc('track_document', { p_doc: d.id, p_kind: 'download', p_device: device });
    location.assign(data.signedUrl);
  }
  async function remove(d, row) {
    if (!confirm(`Xóa hẳn tệp "${d.title}"?`)) return;
    const { error } = await sb.functions.invoke('documents', { body: { action: 'delete', id: d.id } });
    if (error) return toast('Không xóa được.');
    row.remove();
  }
  const admin = user && (await sb.rpc('is_admin')).data;
  const ul = h('ul', {}, docs.data.map((d) => {
    const row = h('li', {}, h('strong', {}, d.title),
      h('small', {}, `${d.subjects.name} ${d.subjects.grades.name}, ${d.ext.toUpperCase()}, ${d.download_count} lượt mở`),
      h('button', { type: 'button', onclick: () => open(d) }, 'Xem / tải'), ' ',
      user && (admin || d.owner_id === user.id) ? h('button', { type: 'button', onclick: () => remove(d, row) }, 'Xóa') : null);
    return row;
  }));
  const search = h('input', { type: 'search', placeholder: 'Tìm tài liệu', oninput: () => {
    const q = search.value.toLowerCase();
    [...ul.children].forEach((li) => (li.hidden = !li.textContent.toLowerCase().includes(q)));
  } });

  let upload = null;
  if (user) {
    upload = form('Tải tài liệu lên', [['title', 'Tên tài liệu'], ['file', 'Tệp PDF, ảnh, DOC, DOCX', 'file', { accept: '.pdf,.png,.jpg,.jpeg,.doc,.docx' }]],
      'Tải lên', async () => {
        const file = upload.querySelector('[type=file]').files[0];
        const made = await sb.rpc('create_document', { p_title: upload.elements.title.value, p_description: '',
          p_subject: Number(upload.elements.subject.value), p_topic: null, p_tags: [], p_ext: file.name.split('.').pop(), p_size: file.size });
        if (made.error) throw new Error({ file_too_large: 'Tệp quá lớn.', quota_exceeded: 'Bạn đã hết dung lượng.', invalid_type: 'Định dạng không hỗ trợ.' }[made.error.message] || 'Không tải lên được.');
        const d = made.data[0];
        const up = await sb.storage.from('documents').upload(d.doc_path, file, { contentType: d.doc_mime });
        if (up.error) throw new Error('Tải tệp thất bại.');
        const ok = await sb.functions.invoke('documents', { body: { action: 'verify', id: d.doc_id } });
        if (ok.error) throw new Error('Tệp không hợp lệ.');
        toast('Đã đăng tài liệu.');
        dispatchEvent(new HashChangeEvent('hashchange'));
      });
    upload.lastChild.before(h('label', {}, 'Môn', h('select', { name: 'subject' },
      subjects.data.map((s) => h('option', { value: s.id }, `${s.name} ${s.grades.name}`)))));
  }
  return [h('h1', {}, 'Tài liệu'), h('div', { className: 'filters' }, search), ul, upload].filter(Boolean);
}
