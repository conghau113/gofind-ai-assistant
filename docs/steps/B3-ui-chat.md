# B3 — Giao diện chat (xong trước 18:10)
- Bố cục: chat bên trái; bên phải các tab Search Brief / Kế hoạch / Nhật ký / Cài đặt model. Thanh trên: vai, owner, giờ, mã nhiệm vụ, Phiên mới, Reset, Nạp JSON (chưa làm xong thì để khung).
- Chat: tin nhắn, thẻ tin đăng, giả định, một câu hỏi, nút bấm nhanh, nhãn mock/llm/code.
- Search Brief: xem, sửa, xóa từng tiêu chí; hiện trạng thái và nguồn; có conflict thì hiện cả hai giá trị để chọn.
- Kiểu import từ `shared/contract.ts`. Title và description hiển thị như text thuần, không `dangerouslySetInnerHTML`. Không tự che SĐT ở frontend.
- Có trạng thái đang tải, rỗng, lỗi.

**Xong khi:** trên trình duyệt gõ yêu cầu, thấy thẻ tin, sửa Brief, bấm Phiên mới rồi hỏi "Có căn nào mới không?" mà không bị hỏi lại từ đầu.
