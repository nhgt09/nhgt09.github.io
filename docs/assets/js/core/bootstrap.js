import { renderShell, setupShell } from './shell.js';

setupShell();
document.querySelectorAll('#global-search input, #global-search button').forEach(el => { el.disabled = false; });
renderShell(null, false, '', () => {});
const view = document.getElementById('view');
const timer = setTimeout(showConnectionHelp, 10000);

function showConnectionHelp() {
  const panel = view.querySelector('.connection-panel');
  if (!panel) return;
  panel.querySelector('h2').textContent = 'Chưa kết nối được ứng dụng';
  panel.querySelector('p').textContent = 'Hãy kiểm tra kết nối Internet rồi tải lại trang. Bạn vẫn có thể xem bố cục bằng bản xem trước.';
  if (!panel.querySelector('button')) {
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'primary';
    retry.textContent = 'Tải lại';
    retry.onclick = () => location.reload();
    panel.append(retry);
  }
}

import('./app.js').then(() => clearTimeout(timer)).catch(() => {
  clearTimeout(timer);
  showConnectionHelp();
});
