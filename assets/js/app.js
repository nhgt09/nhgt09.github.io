import { sb, currentUser } from './supabase.js';
import { h, toast } from './ui.js';
import { home } from './views/home.js';
import { login, register, profile, changePassword } from './views/auth.js';

import { exams, examDetail } from './views/exams.js';

const view = document.getElementById('view');
let run = 0;

async function render() {
  const mine = ++run;
  try {
    const user = await currentUser();
    const route = location.hash.slice(2);
    let content;
    if (user?.must_change_password) content = changePassword(render);
    else if (route === 'login' && !user) content = login();
    else if (route === 'register' && !user) content = register();
    else if (route === 'profile' && user) content = profile(user, render);
    else if (route === 'exams') content = await exams();
    else if (route.startsWith('exam/')) content = await examDetail(route.slice(5), user);
    else content = await home(user);
    if (mine !== run) return; // bỏ kết quả của lần tải cũ
    view.replaceChildren(...[content].flat());
    const link = (href, text) => h('a', { href }, text);
    document.getElementById('nav').replaceChildren(link('#/', 'Trang chủ'), link('#/exams', 'Luyện tập'), ...(user
      ? [link('#/profile', 'Hồ sơ'), h('button', { type: 'button', onclick: async () => {
          await sb.auth.signOut(); location.hash = '#/'; render(); } }, 'Đăng xuất')]
      : [link('#/login', 'Đăng nhập'), link('#/register', 'Đăng ký')]));
  } catch (e) {
    console.error(e);
    toast('Không kết nối được máy chủ. Kiểm tra mạng và config.js.');
  }
}

document.getElementById('theme').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('theme', next); } catch {}
};
addEventListener('hashchange', render);
render();
