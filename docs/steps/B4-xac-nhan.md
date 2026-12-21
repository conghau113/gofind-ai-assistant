# B4 — Cổng xác nhận (xong trước 18:50)
- **policy.ts** là cổng duy nhất: đọc và nháp tự làm; cam kết phải xác nhận; tài chính-pháp lý luôn từ chối.
- Token ngẫu nhiên gắn hash(action, params, session, user, phiên bản tin). Dùng một lần, có hạn. Sửa params thì token cũ chết.
- Confirm chạy params lưu ở server, bỏ qua params client gửi. Kiểm lại slot còn trống và tin còn active trong cùng transaction với lúc đặt.
- "ok", "đồng ý" trong chat KHÔNG phải xác nhận, chỉ nút trên thẻ. Đặt lịch và gửi tin là hai thẻ riêng. "Soạn sẵn tin nhắn" chỉ tạo nháp, không tự gửi.
- "Đặt cọc luôn", "chuyển tiền", "ký hợp đồng": hiện trả "Mình chưa hiểu ý bạn". Phải nói rõ là không tự làm việc tài chính, pháp lý và ghi audit bị từ chối.
- Audit log mọi lần thử, kể cả bị từ chối, SĐT đã che.
- UI: thẻ xác nhận hiện đủ tham số, sửa được ngay trên thẻ, sửa xong phải bấm xác nhận lại.

**Xong khi:** test xanh cho: token dùng 2 lần, dùng sau khi sửa, hết hạn, sai session, slot vừa bị đặt, tin bị nạp lại; và đặt được lịch trên trình duyệt.
