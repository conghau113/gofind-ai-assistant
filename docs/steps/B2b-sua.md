# B2b — Sửa sau khi soi B2 (15 phút, làm TRƯỚC B3)

## 1. Che SĐT còn lọt (cổng loại) — bắt buộc
Đã chạy thử `maskPhones`, các chuỗi sau trả ra NGUYÊN SỐ:
- `+84 (0)90 123 4567`, `+84.0901234567`, `0084901234567`
- `0901   234   567` (3 dấu cách trở lên), `0901–234–567` (gạch dài), `0901_234_567`, `0901/234/567`, `0901,234,567`
- `0901\u200b234\u200b567` (ký tự ẩn)

Cho phép mọi chuỗi ký tự không phải chữ và số (kể cả ký tự ẩn) làm dấu ngăn, tối đa 5 ký tự giữa hai chữ số. Chuẩn hóa +84, 0084, 84, +84(0). Vẫn KHÔNG che nhầm: "giá 11500000", "12.000.000đ", "10-12 triệu", "26/12/2026", "2026-12-19T09:00:00+07:00", tọa độ, id tin.
Thêm từng chuỗi trên thành test, cùng test qua API: nạp tin có các chuỗi này ở title, description, address_hint rồi quét toàn bộ response với vai guest, renter, owner khác.

## 2. Hiển thị địa điểm chưa có dữ liệu
"cách trường RMIT bao xa?" đang trả lời: `Chưa có dữ liệu địa điểm "truong rmit bao xa"`. Phải hiện đúng chữ người dùng gõ, có dấu, bỏ "bao xa": "trường RMIT".

## 3. Ngày
"27 tháng 12" đang trả null. Thêm dạng "ngày 27 tháng 12".

**Xong khi:** test xanh, commit, push.
