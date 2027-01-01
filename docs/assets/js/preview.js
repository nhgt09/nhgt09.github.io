import { parseExamJson } from './features/exams/exam-json.js';
import { icon } from './core/icons.js';

const role = document.getElementById('role');
const screen = document.getElementById('screen');
const view = document.getElementById('preview-view');
const nav = document.getElementById('preview-nav');
const screens = {
  home: 'Trang chủ', exams: 'Danh sách đề', detail: 'Chi tiết đề', waiting: 'Phòng chờ',
  room: 'Phòng thi', result: 'Kết quả', courses: 'Khóa học', editor: 'Tạo đề',
  mine: 'Đề của tôi', profile: 'Hồ sơ', admin: 'Quản trị', login: 'Đăng nhập', register: 'Đăng ký',
};
const badge = (name) => '<span class="preview-badge" data-icon="' + name + '"></span>';
const go = (key, label, style = 'primary', symbol = 'next') =>
  '<button class="' + style + '" data-go="' + key + '"><span data-icon="' + symbol + '"></span>' + label + '</button>';
const heading = (title, subtitle) => '<div class="page-heading"><span class="eyebrow">GÓC HỌC TẬP</span><h1>' + title + '</h1><p>' + subtitle + '</p></div>';
const panel = (title, body, symbol = 'exams') => '<section class="preview-panel"><div class="preview-panel-head">' +
  badge(symbol) + '<h2>' + title + '</h2></div>' + body + '</section>';
const examRow = (title, meta) => '<div class="preview-row">' + badge('exams') +
  '<div><strong>' + title + '</strong><small>' + meta + '</small></div>' + go('detail', 'Xem đề', 'quiet', 'next') + '</div>';
const examRows = examRow('Ôn tập Toán 12 · Chương 1', 'Toán 12 · 20 câu · 30 phút') +
  examRow('HTML và cấu trúc trang web', 'Tin học 12 · 15 câu · Không giới hạn');

function content(key) {
  switch (key) {
    case 'home': return heading('Xin chào, ' + (role.value === 'guest' ? 'bạn' : 'Minh'), 'Không gian luyện thi và chia sẻ tài liệu.') +
      '<section class="study-hero"><div class="hero-copy"><span class="hero-tag">LUYỆN TẬP MỖI NGÀY</span><h2>Hôm nay bạn muốn ôn gì?</h2><p>Khám phá đề thi theo môn học và tài liệu được cộng đồng chia sẻ.</p>' +
      go('exams', 'Khám phá đề thi', 'hero-action', 'next') + '</div><img class="hero-art" src="assets/img/study-books.svg" alt=""></section>' +
      '<div class="stats-grid">' + [['exams','5','Đề đang mở'],['courses','12','Tài liệu chia sẻ'],['submit','3','Bài đã nộp']].map(([symbol,n,label]) =>
        '<div class="stat-card"><span class="stat-icon" data-icon="' + symbol + '"></span><span><strong>' + n + '</strong><small>' + label + '</small></span></div>').join('') + '</div>' +
      '<div class="dashboard-grid">' + panel('Đề thi mới', examRows, 'exams') + panel('Kết quả gần đây', '<p>Toán 12 · 8,5 điểm</p>' + go('result','Xem kết quả','quiet','view'), 'clock') + '</div>';
    case 'exams': return heading('Đề thi', 'Tìm đề theo môn học và xem thông tin trước khi làm.') +
      '<div class="filters preview-filters"><input placeholder="Tìm theo tên đề"><select><option>Tất cả môn</option><option>Toán 12</option><option>Tin học 12</option></select></div>' +
      panel('Danh sách đề', examRows);
    case 'detail': return heading('Ôn tập Toán 12 · Chương 1', 'Thông tin đề thi') +
      panel('Thông tin', '<dl class="exam-facts"><dt>Môn học</dt><dd>Toán 12</dd><dt>Thời lượng</dt><dd>30 phút</dd><dt>Trạng thái</dt><dd>Đang mở</dd><dt>Người tạo</dt><dd>Minh</dd></dl>' + go('waiting', 'Vào phòng chờ')) +
      panel('Bình luận và đánh giá', '<p>Chưa có bình luận.</p>', 'view');
    case 'waiting': return heading('Phòng chờ', 'Kiểm tra thông tin trước khi bắt đầu.') +
      panel('Ôn tập Toán 12 · Chương 1', '<span class="status-pill">Đề đang mở</span><dl class="exam-facts"><dt>Môn học</dt><dd>Toán 12</dd><dt>Thời gian</dt><dd>30 phút</dd><dt>Giờ mở</dt><dd>Không đặt</dd><dt>Giờ đóng</dt><dd>Không đặt</dd></dl><p>Câu trả lời được lưu trong quá trình làm bài.</p>' + go('room', 'Bắt đầu làm bài'), 'clock');
    case 'room': return '<div class="preview-room"><div class="preview-room-bar">' + go('waiting', 'Rời phòng', 'quiet', 'back') +
      '<strong>Ôn tập Toán 12</strong><span class="status-pill">Còn 29:45</span>' + go('result', 'Nộp bài', 'primary', 'submit') +
      '</div><div class="preview-room-grid"><section class="preview-panel"><span class="eyebrow">CHỌN MỘT ĐÁP ÁN</span><h2>Câu 1 / 20</h2><p>Giá trị của 1 + 1 bằng bao nhiêu?</p>' +
      ['1','2','3','4'].map((x,i) => '<label class="preview-answer"><input type="radio" name="answer"><b>' + 'ABCD'[i] + '</b>' + x + '</label>').join('') +
      '<div class="preview-actions">' + go('result', 'Xem kết quả mẫu', 'quiet', 'view') + '</div></section><section class="preview-panel"><h2>Danh sách câu hỏi</h2><div class="map">' +
      Array.from({length:20}, (_,i) => '<button>' + (i+1) + '</button>').join('') + '</div></section></div></div>';
    case 'result': return heading('Kết quả bài thi', 'Ôn tập Toán 12 · Chương 1') +
      panel('8,5 / 10 điểm', '<p>Đúng 17 / 20 câu</p><div class="score-track"><span></span></div>' + go('exams', 'Chọn đề khác'), 'submit');
    case 'courses': return heading('Thư viện tài liệu', 'Khám phá tài liệu học tập được chia sẻ qua Google Drive.') +
      '<div class="filters library-filters"><input placeholder="Tìm tài liệu"><select><option>Tất cả môn học</option><option>Toán 12</option></select></div>' +
      '<p class="library-count">1 tài liệu</p><div class="library-grid"><article class="library-card"><div class="library-cover"><i data-icon="courses"></i><span>GOOGLE DRIVE</span></div><div class="library-body"><small>Toán · Khối 12</small><h2>Ôn tập chương 1</h2><p>Tài liệu ôn tập chương 1.</p>' + go('courses','Mở trên Drive','quiet','view') + '</div></article></div>' +
      (role.value !== 'guest' ? panel('Chia sẻ tài liệu', '<label>Tên tài liệu<input placeholder="Nhập tên"></label><label>Môn học<select><option>Toán 12</option></select></label><label>Liên kết Google Drive<input type="url" placeholder="https://drive.google.com/..."></label><label>Mô tả<textarea rows="2"></textarea></label><button class="primary">Đăng tài liệu</button>', 'new') : '');
    case 'editor': return heading('Tạo đề thi', 'Nhập đề từ tệp JSON hoặc soạn câu hỏi trực tiếp.') +
      '<section class="preview-panel"><div class="panel-heading"><h2>Nhập và xuất JSON</h2><a href="assets/examples/exam.v1.sample.json" download>Tải mẫu JSON</a></div>' +
      '<div class="json-drop"><label class="json-picker">Chọn tệp JSON <input class="json-file-input" id="preview-json-file" type="file" accept=".json,application/json"></label>' +
      '<small id="preview-json-status" role="status">Tối đa 5 MB · Bản xem trước</small></div><div id="preview-imported"></div></section>' +
      panel('Thông tin đề', '<div class="editor-columns"><label>Tên đề<input placeholder="Tên đề thi"></label><label>Môn học<select><option>Toán 12</option></select></label></div><label>Thời lượng<input placeholder="Không giới hạn"></label>') +
      panel('Nội dung câu hỏi', '<div class="question-card"><h2>Câu 1</h2><label>Loại câu<select><option>Chọn một đáp án</option><option>Đúng hoặc sai</option><option>Trả lời ngắn</option></select></label><label>Nội dung<textarea rows="3" placeholder="Nhập câu hỏi"></textarea></label><label>Phương án<input placeholder="Nội dung phương án"></label></div>' +
      '<div class="preview-actions">' + go('detail', 'Xem trước', 'quiet', 'view') + go('mine', 'Lưu bản nháp', 'quiet', 'save') + go('mine', 'Công bố', 'primary', 'submit') + '</div>');
    case 'mine': return heading('Đề của tôi', 'Quản lý bản nháp và đề đã công bố.') +
      panel('Danh sách đề', examRow('Ôn tập Toán 12', 'Bản nháp · Toán 12') + go('editor', 'Tạo đề mới', 'primary', 'new'), 'mine');
    case 'profile': return heading('Hồ sơ cá nhân', 'Thông tin tài khoản của bạn.') +
      panel('Tên hiển thị', '<label>Tên<input value="Minh"></label><button class="primary">Lưu tên</button>', 'profile') +
      panel('Đổi mật khẩu', '<label>Mật khẩu mới<input type="password"></label><button class="quiet">Đổi mật khẩu</button>', 'admin');
    case 'admin': return heading('Quản trị', 'Quản lý tài khoản và báo cáo.') +
      panel('Tài khoản', '<div class="preview-row">' + badge('profile') + '<div><strong>Minh</strong><small>Thành viên · Hoạt động</small></div><button class="quiet">Khóa</button></div>', 'profile') +
      panel('Báo cáo chờ xử lý', '<p>Chưa có báo cáo.</p>', 'admin') + '<button class="primary">Tạo mã mời</button>';
    default: return heading(screens[key], 'Truy cập tài khoản Góc học tập.') +
      panel(screens[key], '<label>Tên đăng nhập<input placeholder="Tên đăng nhập"></label><label>Mật khẩu<input type="password"></label><button class="primary">' + screens[key] + '</button>', 'profile');
  }
}

function draw() {
  const key = screen.value || 'home';
  view.innerHTML = content(key) + '<p class="preview-disclaimer">Bản xem trước · Dữ liệu mẫu · Không lưu vào hệ thống</p>';
  nav.replaceChildren();
  const links = [['home','home'], ['exams','exams'], ['courses','courses']];
  if (role.value !== 'guest') links.push(['editor','new'], ['mine','mine'], ['profile','profile']);
  if (role.value === 'admin') links.push(['admin','admin']);
  for (const [target, symbol] of links) {
    const a = document.createElement('a');
    a.href = '#' + target;
    a.title = screens[target];
    a.setAttribute('aria-label', screens[target]);
    a.className = 'rail-link' + (target === key ? ' active' : '');
    a.append(icon(symbol));
    const label = document.createElement('span');
    label.textContent = target === 'courses' ? 'Thư viện tài liệu' : screens[target];
    a.append(label);
    nav.append(a);
  }
  view.querySelectorAll('[data-icon]').forEach(el => el.append(icon(el.dataset.icon)));
  const file = document.getElementById('preview-json-file');
  if (file) file.onchange = async () => {
    const status = document.getElementById('preview-json-status');
    const output = document.getElementById('preview-imported');
    try {
      const f = file.files[0];
      if (!f) return;
      if (!f.name.toLowerCase().endsWith('.json') || f.size > 5 * 1024 * 1024) throw new Error('Chọn tệp JSON tối đa 5 MB.');
      const doc = parseExamJson(await f.text());
      status.textContent = 'Đã nạp ' + doc.questions.length + ' câu hỏi vào bản xem trước.';
      output.replaceChildren();
      const title = document.createElement('h3');
      title.textContent = doc.title || 'Đề đã nhập';
      output.append(title);
      for (const [i, q] of doc.questions.entries()) {
        const p = document.createElement('p');
        p.textContent = (i + 1) + '. ' + q.text;
        output.append(p);
      }
    } catch (e) { status.textContent = e.message; }
    finally { file.value = ''; }
  };
  view.querySelectorAll('[data-go]').forEach(el => el.onclick = () => show(el.dataset.go));
}
function show(key) {
  if (!Object.hasOwn(screens, key)) key = 'home';
  if (key === 'admin') role.value = 'admin';
  if (['editor','mine','profile'].includes(key) && role.value === 'guest') role.value = 'member';
  screen.value = key;
  draw();
}
for (const [key, label] of Object.entries(screens)) screen.add(new Option(label, key));
screen.onchange = () => show(screen.value);
role.onchange = () => show('home');
addEventListener('hashchange', () => show(location.hash.slice(1)));
document.getElementById('theme').onclick = () => {
  document.documentElement.dataset.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
};
show(location.hash.slice(1) || 'home');
