-- Bổ sung danh mục môn học và hoạt động giáo dục THPT.
-- Chạy sau 006. Giữ nguyên ID của các môn đã có.
insert into public.subjects (grade_id, name)
select g.id, s.name
from public.grades g
cross join (values
  ('Toán'),
  ('Ngữ văn'),
  ('Tiếng Anh'),
  ('Lịch sử'),
  ('Địa lí'),
  ('Vật lí'),
  ('Hóa học'),
  ('Sinh học'),
  ('Giáo dục kinh tế và pháp luật'),
  ('Công nghệ'),
  ('Tin học'),
  ('Giáo dục thể chất'),
  ('Giáo dục quốc phòng và an ninh'),
  ('Âm nhạc'),
  ('Mĩ thuật'),
  ('Hoạt động trải nghiệm, hướng nghiệp'),
  ('Nội dung giáo dục địa phương'),
  ('Tiếng Pháp'),
  ('Tiếng Đức'),
  ('Tiếng Nga'),
  ('Tiếng Nhật'),
  ('Tiếng Trung'),
  ('Tiếng Hàn'),
  ('Tiếng dân tộc thiểu số')
) as s(name)
where g.name in ('10', '11', '12')
on conflict (grade_id, name) do nothing;
