import { sb } from '../../core/supabase.js';
import { h, form, toast } from '../../core/ui.js';

const check = (res) => { if (res.error) throw res.error; return res.data; };
const act = (label, fn) => h('button', { type: 'button', onclick: async () => {
  try { check(await fn()); toast('Đã thực hiện.'); } catch (e) { toast(e.message); }
} }, label);

export async function community(examId, user) {
  const [comments, ratings] = await Promise.all([
    sb.from('comments').select('id,user_id,body').eq('exam_id', examId).is('deleted_at', null).order('created_at'),
    sb.from('ratings').select('stars').eq('exam_id', examId),
  ]);
  const list = check(comments), stars = check(ratings);
  const names = check(await sb.from('public_profiles').select('id,display_name').in('id', list.map((c) => c.user_id)));
  const avg = stars.length ? (stars.reduce((s, r) => s + r.stars, 0) / stars.length).toFixed(1) : 'chưa có';
  const again = () => dispatchEvent(new HashChangeEvent('hashchange'));
  const el = h('section', {}, h('h2', {}, `Bình luận. Đánh giá: ${avg} (${stars.length})`),
    h('ul', {}, list.map((c) => h('li', {}, c.body, h('small', {}, names.find((n) => n.id === c.user_id)?.display_name),
      c.user_id === user?.id ? act('Xóa', async () => {
        const r = await sb.from('comments').update({ deleted_at: new Date().toISOString() }).eq('id', c.id); again(); return r;
      }) : null))));
  if (user) {
    el.append(h('p', {}, [1, 2, 3, 4, 5].map((n) => act(`${n}★`, () => sb.from('ratings')
      .upsert({ user_id: user.id, exam_id: examId, document_id: null, stars: n }, { onConflict: 'user_id,exam_id,document_id' })))),
      h('p', {}, act('Thích', () => sb.from('likes').insert({ exam_id: examId }))),
      form('Viết bình luận', [['body', 'Nội dung', 'text', { maxLength: 2000 }]], 'Gửi', async (v) => {
        check(await sb.from('comments').insert({ exam_id: examId, body: v.body })); again();
      }),
      form('Báo cáo sai sót', [['body', 'Câu nào sai, sai thế nào?']], 'Gửi báo cáo', async (v) => {
        check(await sb.from('reports').insert({ exam_id: examId, kind: 'content', body: v.body })); toast('Đã gửi.');
      }));
  }
  return el;
}

export async function admin() {
  if (!check(await sb.rpc('is_admin'))) return h('p', {}, 'Bạn không có quyền vào trang này.');
  const users = check(await sb.from('profiles').select('id,username,display_name,account_status(status),user_roles(role)').order('username'));
  const reports = check(await sb.from('reports').select('id,body,exam_id').eq('status', 'open'));
  const code = h('p');
  return [h('h1', {}, 'Quản trị'),
    h('button', { type: 'button', onclick: async () => {
      const r = await sb.rpc('admin_create_code', { p_max: 47, p_days: 7 });
      code.textContent = r.error ? r.error.message : `Mã mời (47 lượt, 7 ngày): ${r.data}`;
    } }, 'Tạo mã mời'), code,
    form('Thông báo cho cả lớp', [['title', 'Nội dung']], 'Gửi', async (v) => { check(await sb.rpc('announce', { p_title: v.title })); toast('Đã gửi.'); }),
    h('h2', {}, 'Tài khoản'),
    h('ul', {}, users.map((u) => {
      const status = [u.account_status].flat()[0].status, role = [u.user_roles].flat()[0].role;
      const next = status === 'active' ? 'locked' : 'active';
      const temp = h('small');
      return h('li', {}, `${u.display_name} (${u.username}), ${role}, ${status}`, h('br'),
        act(next === 'locked' ? 'Khóa' : 'Mở khóa', async () => confirm('Chắc chắn?')
          ? sb.rpc('admin_set_account', { p_user: u.id, p_status: next, p_role: role }) : {}), ' ',
        h('button', { type: 'button', onclick: async () => {
          if (!confirm('Đã xác minh đúng người? Đặt lại mật khẩu?')) return;
          const r = await sb.functions.invoke('reset-password', { body: { userId: u.id } });
          temp.textContent = r.error ? 'Không đặt lại được.' : `Mật khẩu tạm: ${r.data.temporaryPassword}`;
        } }, 'Đặt lại mật khẩu'), temp);
    })),
    h('h2', {}, 'Báo cáo chờ xử lý'),
    h('ul', {}, reports.map((r) => h('li', {}, h('a', { href: `#/exam/${r.exam_id}` }, r.body), ' ',
      act('Đã xử lý', () => sb.from('reports').update({ status: 'resolved' }).eq('id', r.id)))))];
}
