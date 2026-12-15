import { sb, currentUser } from './supabase.js';
import { h, toast } from './ui.js';
import { login, register, profile, changePassword } from '../features/account/auth.js';
import { home } from '../features/exams/home.js';
import { exams, examDetail } from '../features/exams/exams.js';
import { editor } from '../features/exams/editor.js';
import { admin } from '../features/community/community.js';

// Các tính năng hoãn được không được import hoặc truy vấn cho tới khi bật cờ.
// Khi mở lại, thêm route/nav tương ứng tại đây và giữ module trong features/deferred/.
const deferredFeatures = {
  documents: false,
  leaderboard: false,
};

async function renderDeferred(route, user) {
  if (route === 'docs' && deferredFeatures.documents) {
    const { documents } = await import('../features/deferred/documents.js');
    return documents(user);
  }
  if (route === 'board' && deferredFeatures.leaderboard) {
    const { leaderboard } = await import('../features/deferred/leaderboard.js');
    return leaderboard(user);
  }
  return null;
}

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
    else if (route === 'new' && user) content = await editor();
    else if (route.startsWith('edit/') && user) content = await editor(route.slice(5));
    else if (route === 'admin' && user) content = await admin();
    else content = await renderDeferred(route, user) ?? await home(user);
    if (mine !== run) return; // bỏ kết quả của lần tải cũ
    view.replaceChildren(...[content].flat());
    const link = (href, text) => h('a', { href }, text);
    const isAdmin = user && (await sb.rpc('is_admin')).data;
    document.getElementById('nav').replaceChildren(link('#/', 'Trang chủ'), link('#/exams', 'Đề thi'), ...(user
      ? [link('#/new', 'Tạo đề'), ...(isAdmin ? [link('#/admin', 'Quản trị')] : []), link('#/profile', 'Hồ sơ'), h('button', { type: 'button', onclick: async () => {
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
