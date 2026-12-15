// Dựng DOM bằng textContent, dữ liệu người dùng không bao giờ thành HTML
export function h(tag, props = {}, ...kids) {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...kids.flat().filter((k) => k != null));
  return el;
}
let timer;
export function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  clearTimeout(timer);
  timer = setTimeout(() => (t.textContent = ''), 4000);
}
export function form(title, fields, action, submit) {
  const button = h('button', {}, action);
  const el = h('form', {}, h('h2', {}, title),
    fields.map(([name, label, type = 'text', extra = {}]) =>
      h('label', {}, label, h('input', { name, type, required: true, ...extra }))), button);
  el.onsubmit = async (e) => {
    e.preventDefault();
    button.disabled = true; // chống gửi trùng
    try { await submit(Object.fromEntries(new FormData(el))); }
    catch (err) { toast(err.message || 'Không kết nối được. Hãy thử lại.'); }
    finally { button.disabled = false; }
  };
  return el;
}
