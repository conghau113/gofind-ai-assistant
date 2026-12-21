# B5 — Gateway model (xong trước 20:00)
- `llm/gateway.ts` là nơi DUY NHẤT gọi model: `fetch`, `redirect: "error"`, timeout, không streaming.
- Không log body hay header, không trả nguyên văn lỗi provider. Chỉ http/https, chặn địa chỉ metadata cloud. Đổi base_url thì xóa khóa.
- CallLog cho mọi lần gọi kể cả lỗi, retry, kiểm tra kết nối. Token lấy từ `usage` (cached ghi riêng); không có thì ước lượng, ghi `estimated`. Mock và code không tạo CallLog. Chưa đặt mã nhiệm vụ thì gắn `unassigned`.
- Retry 429/503 tối đa 2 lần có backoff, ghi `retry_of`. JSON sai schema: gọi lại 1 lần. Trần 3 lần gọi mỗi lượt. Hết cách thì dùng rules.ts và nói rõ.
- Ưu tiên `response_format: json_object`; provider trả 400 vì tham số thì bỏ tham số đó, thử lại và nhớ. Không dùng tính năng riêng của một nhà cung cấp.
- Prompt chỉ gồm: chỉ dẫn ngắn, brief rút gọn, câu người dùng đã che số. KHÔNG gửi lịch sử chat, KHÔNG gửi danh sách tin. Model trả chuỗi gốc cho tiền và ngày, code chuẩn hóa.
- Hỏi về một căn: trả bằng code nếu có trường dữ liệu. Nếu không, gửi đúng một căn đã che số, bọc như dữ liệu; lần gọi này không sinh goal và không chạm được hành động nào.
- ARCHITECTURE.md đang ghi "model không nhận nội dung tin đăng nào". Sửa cho khớp: không nhận, trừ lần gọi hỏi đáp về đúng một căn, đã che số.
- Token ghi vào đúng subtask, so với budget. Sắp vượt: bỏ bước dùng model không bắt buộc, nói rõ phần chưa làm.

**Xong khi:** test với provider giả (200, 400, 429, 503, JSON hỏng, thiếu usage, redirect) xanh; test chứng minh khóa không xuất hiện trong log, DB, response; nhiệm vụ mẫu và 5 biến thể chạy trọn. Tác giả tự nhập khóa trên giao diện để đo token thật.
