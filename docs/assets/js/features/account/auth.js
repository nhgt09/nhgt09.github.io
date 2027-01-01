import { sb } from '../../core/supabase.js';
import { h, form, toast } from '../../core/ui.js';

const ERRORS = {
  invalid_input: 'Thông tin chưa hợp lệ.', username_taken: 'Tên đăng nhập đã có người dùng.',
  invalid_code: 'Mã mời sai hoặc đã hết hạn.', too_many_requests: 'Thử quá nhiều lần. Đợi 15 phút.',
};
const username = ['username', 'Tên đăng nhập (a–z, 0–9, _)', 'text', { pattern: '[a-z0-9_]{3,20}', autocomplete: 'username' }];
const password = (label = 'Mật khẩu') => ['password', label, 'password', { minLength: 8, maxLength: 72 }];

async function signIn(v) {
  const { error } = await sb.auth.signInWithPassword({ email: `${v.username}@users.invalid`, password: v.password });
  if (error) throw new Error(error.status === 400 ? 'Sai tên đăng nhập hoặc mật khẩu.' : 'Chưa đăng nhập được. Hãy thử lại.');
  location.hash = '#/';
}
export const login = () => form('Đăng nhập', [username, password()], 'Đăng nhập', signIn);

export const register = () => form('Tạo tài khoản thành viên', [username,
  ['displayName', 'Tên hiển thị (nên dùng biệt danh)', 'text', { minLength: 2, maxLength: 40 }],
  password('Mật khẩu (ít nhất 8 ký tự)'), ['code', 'Mã mời của lớp']], 'Tạo tài khoản', async (v) => {
  const { error } = await sb.functions.invoke('register', { body: v });
  if (error) {
    const body = await error.context?.json?.().catch(() => null);
    throw new Error(ERRORS[body?.error] || 'Chưa tạo được tài khoản. Hãy thử lại.');
  }
  await signIn(v);
});

export const changePassword = (done) => form('Đổi mật khẩu', [password('Mật khẩu mới')], 'Đổi mật khẩu', async (v) => {
  const { error } = await sb.auth.updateUser({ password: v.password });
  if (error) throw new Error('Mật khẩu mới phải đủ 8 ký tự và khác mật khẩu cũ.');
  toast('Đã đổi mật khẩu.');
  done();
});

export const profile = (user, done) => [
  h('div', { className: 'page-heading' }, h('h1', {}, 'Hồ sơ cá nhân'), h('p', {}, 'Quản lý tên hiển thị và mật khẩu.')),
  form('Tên hiển thị', [['name', 'Tên hiển thị mới', 'text', { value: user.display_name, minLength: 2, maxLength: 40 }]],
    'Lưu tên', async (v) => {
      const { error } = await sb.from('profiles').update({ display_name: v.name.trim() }).eq('id', user.id);
      if (error) throw new Error('Chưa lưu được tên.');
      toast('Đã lưu tên.');
      done();
    }),
  changePassword(done),
];
