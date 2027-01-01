# Góc học tập

Ứng dụng web tĩnh tiếng Việt để tạo đề, luyện thi và xem kết quả. Frontend dùng ES modules và Supabase; GitHub Pages phục vụ ứng dụng từ thư mục `docs/`.

## Bắt đầu nhanh

1. Đọc [hướng dẫn cài đặt và triển khai](HUONG-DAN.md).
2. Cấu hình URL và publishable key trong `docs/assets/js/core/config.js`.
3. Chạy local từ thư mục gốc: `python -m http.server 5500 --directory docs`, sau đó mở <http://localhost:5500>.

Không đưa Supabase secret/service role key, tệp sao lưu hoặc thông tin đăng nhập vào frontend hay Git.

## Cấu trúc

```text
docs/                  Frontend được GitHub Pages phục vụ
  assets/js/core/      Khởi tạo ứng dụng, Supabase, UI và tiện ích chung
  assets/js/features/
    account/           Đăng nhập, đăng ký, hồ sơ
    exams/             Trang đề, trình soạn thảo, phòng thi, trang chủ
    community/         Bình luận và quản trị liên quan đến đề
    courses/            Kho tài liệu chia sẻ trong mục Khóa học
    deferred/           Tính năng chờ mở rộng
assets/                Tệp frontend cũ ở root (không dùng cho Pages)
schemas/               Ví dụ JSON cho đề
supabase/migrations/   Thay đổi schema theo thứ tự
supabase/functions/    Edge Functions và mã dùng chung
tests/                 Kiểm tra SQL thủ công theo migration
HUONG-DAN.md           Cài đặt, vận hành, triển khai và khắc phục lỗi
```

Khóa học hiện cung cấp kho tài liệu chia sẻ. Bảng xếp hạng vẫn được hoãn. Mở `http://localhost:5500/ui-preview.html` để xem các màn hình với dữ liệu mẫu. Thư mục `assets/` ở root là bản cũ, không đồng bộ đầy đủ. `index.html` ở root chỉ chuyển sang `docs/`.

## Backend

Backend yêu cầu một dự án Supabase. Các migration phải được áp dụng từ `001` đến `006`; các bài SQL kiểm tra được chạy theo thứ tự tương ứng. Edge Functions trong repo: `register`, `reset-password`, `documents`. Hai function đầu phục vụ luồng tài khoản; `documents` chưa được nối vào giao diện và chưa cần deploy cho phiên bản hiện tại. Xem hướng dẫn để biết thiết lập secrets và triển khai.
# nhgt09.github.io

## Thư viện Google Drive

Áp dụng `006_drive_documents.sql` để đăng tài liệu bằng liên kết Google Drive. Xem [hướng dẫn giao diện](HUONG-DAN-GIAO-DIEN.md).
