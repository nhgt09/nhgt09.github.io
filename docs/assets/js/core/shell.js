import { h } from './ui.js';
import { icon } from './icons.js';

export function renderShell(user, isAdmin, route, signOut) {
  const links = [['home', '', 'Trang chủ'], ['exams', 'exams', 'Đề thi'], ['courses', 'courses', 'Thư viện tài liệu']];
  const nav = document.getElementById('nav');
  function link([name, target, label]) {
    const active = target === '' ? route === '' : route === target || (target === 'courses' && route.startsWith('document/')) || (target === 'exams' && (route.startsWith('exam/') || route.startsWith('wait/'))) || (target === 'my-exams' && route.startsWith('edit/'));
    const a = h('a', { href: '#/' + target, className: 'rail-link' + (active ? ' active' : '') }, icon(name), h('span', {}, label));
    if (active) a.setAttribute('aria-current', 'page');
    a.onclick = () => {
      document.body.classList.remove('menu-open');
      document.getElementById('menu-toggle').setAttribute('aria-expanded', 'false');
    };
    return a;
  }
  const group = (label, items) => h('div', { className: 'nav-group' }, h('p', { className: 'nav-caption' }, label), items.map(link));
  nav.replaceChildren(group('KHÔNG GIAN HỌC TẬP', links),
    ...(user ? [group('QUẢN LÝ', [['new', 'new', 'Tạo đề thi'], ['mine', 'my-exams', 'Đề của tôi'], ...(isAdmin ? [['admin', 'admin', 'Quản trị']] : [])])] : []),
    ...(user ? [group('TÀI KHOẢN', [['profile', 'profile', 'Hồ sơ cá nhân']])] : []));
  const account = document.getElementById('account-nav');
  account.replaceChildren(...(user ? [
    h('a', { href: '#/profile', className: 'account-chip' },
      h('span', { className: 'avatar' }, (user.display_name || '?').trim().slice(0, 1).toUpperCase()),
      h('span', {}, h('strong', {}, user.display_name), h('small', {}, isAdmin ? 'Quản trị viên' : 'Thành viên'))),
    h('button', { type: 'button', className: 'quiet signout', onclick: signOut }, 'Đăng xuất'),
  ] : [h('a', { href: '#/login', className: 'quiet' }, 'Đăng nhập'), h('a', { href: '#/register', className: 'primary' }, 'Đăng ký')]));
  document.getElementById('context-title').textContent =
    ({ '': 'Trang chủ', exams: 'Đề thi', courses: 'Thư viện tài liệu', new: 'Tạo đề thi', 'my-exams': 'Đề của tôi', profile: 'Hồ sơ cá nhân', admin: 'Quản trị', login: 'Đăng nhập', register: 'Đăng ký' })[route] || (route.startsWith('search/') ? 'Tìm kiếm' : 'Không gian học tập');
}

export function setupShell() {
  const menu = document.getElementById('menu-toggle');
  menu.onclick = () => {
    const open = document.body.classList.toggle('menu-open');
    menu.setAttribute('aria-expanded', String(open));
  };
  document.getElementById('menu-overlay').onclick = () => {
    document.body.classList.remove('menu-open');
    menu.setAttribute('aria-expanded', 'false');
  };
  const search = document.getElementById('global-search');
  search.onsubmit = e => {
    e.preventDefault();
    const q = search.elements.q.value.trim();
    if (!q) return;
    location.hash = '#/search/' + encodeURIComponent(q);
    search.elements.q.value = '';
  };
}
