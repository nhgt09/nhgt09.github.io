import { sb, currentUser } from './supabase.js';
import { h } from './ui.js';
import { renderShell, setupShell } from './shell.js';
import { login, register, profile, changePassword } from '../features/account/auth.js';
import { home } from '../features/exams/home.js';
import { exams, examDetail } from '../features/exams/exams.js';
import { editor } from '../features/exams/editor.js';
import { waitingRoom } from '../features/exams/waiting.js';
import { myExams } from '../features/exams/manage.js';
import { admin } from '../features/community/community.js';
import { searchPage } from '../features/search/search.js';
import { documents } from '../features/courses/documents.js';

// Các tính năng hoãn được không được import hoặc truy vấn cho tới khi bật cờ.
// Khi mở lại, thêm route/nav tương ứng tại đây và giữ module trong features/deferred/.
const deferredFeatures = {
  leaderboard: false,
};

async function renderDeferred(route, user) {
  if (route === 'board' && deferredFeatures.leaderboard) {
    const { leaderboard } = await import('../features/deferred/leaderboard.js');
    return leaderboard(user);
  }
  return null;
}

const view = document.getElementById('view');
let run = 0;

async function signOut() {
  await sb.auth.signOut();
  location.hash = '#/';
  render();
}

renderShell(null, false, '', signOut);

async function render() {
  const mine = ++run;
  const loading = h('p', { className: 'empty', role: 'status' }, 'Đang tải…');
  view.replaceChildren(loading);
  const slow = setTimeout(() => {
    if (mine !== run || !loading.isConnected) return;
    view.replaceChildren(h('section', { className: 'connection-panel', role: 'status' },
      h('h2', {}, 'Kết nối đang chậm'),
      h('p', {}, 'Chưa tải được dữ liệu. Kiểm tra kết nối Internet và cấu hình Supabase.'),
      h('button', { type: 'button', className: 'primary', onclick: render }, 'Thử lại'),
      h('p', {}, h('a', { href: 'ui-preview.html' }, 'Xem trước giao diện'))));
  }, 12000);
  try {
    const user = await currentUser();
    const route = location.hash.slice(2);
    const isAdmin = user && (await sb.rpc('is_admin')).data;
    if (mine !== run) return;
    renderShell(user, isAdmin, route, signOut);
    let content;
    if (user?.must_change_password) content = changePassword(render);
    else if (route === 'login' && !user) content = login();
    else if (route === 'register' && !user) content = register();
    else if (route === 'profile' && user) content = profile(user, render);
    else if (route.startsWith('search/')) content = await searchPage(decodeURIComponent(route.slice(7)));
    else if (route === 'exams') content = await exams();
    else if (route.startsWith('document/')) content = await documents(user, route.slice(9));
    else if (route === 'courses') content = await documents(user);
    else if (route.startsWith('wait/')) content = await waitingRoom(route.slice(5), user);
    else if (route.startsWith('exam/')) content = await examDetail(route.slice(5), user);
    else if (route === 'new' && user) content = await editor();
    else if (route === 'my-exams' && user) content = await myExams(user);
    else if (route.startsWith('edit/') && user) content = await editor(route.slice(5));
    else if (route === 'admin' && user) content = h('div', { className: 'admin-page' }, await admin());
    else content = await renderDeferred(route, user) ?? await home(user);
    if (mine !== run) return; // bỏ kết quả của lần tải cũ
    view.replaceChildren(...[content].flat().filter(node => node != null));

  } catch (e) {
    if (mine !== run) return;
    console.error(e);
    view.replaceChildren(h('section', { className: 'waiting-card' }, h('h1', {}, 'Chưa tải được trang'),
      h('p', {}, 'Kiểm tra kết nối rồi thử lại.'), h('button', { type: 'button', onclick: render }, 'Thử lại'),
      h('p', {}, h('a', { href: '#/' }, 'Về trang chủ')),
      h('p', {}, h('a', { href: 'ui-preview.html' }, 'Xem trước giao diện'))));
  } finally {
    clearTimeout(slow);
  }
}

document.getElementById('theme').onclick = () => {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem('theme', next); } catch {}
};
setupShell();
addEventListener('hashchange', render);
render();
