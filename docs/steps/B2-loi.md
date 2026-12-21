# B2 — Lõi (xong trước 17:30)
Viết test cùng lúc với code. Chưa làm cổng xác nhận và gateway model.

- **clock.ts** như CLAUDE.md.
- **money.ts**: "10 củ", "12tr5" (12,5 triệu), "1 tỏi 2" (1,2 tỷ), "11.5 triệu", "12.000.000", "10-12 triệu". "tầm 10 triệu" -> inferred kèm giả định.
- **date.ts**: "thứ 7 này", "t7 tuần sau", "mai", "ngày mốt", "cuối tuần", "9h sáng thứ 7 này", "9 rưỡi", "3 giờ chiều mai", "26/12". Có và không dấu. Tuần bắt đầu thứ 2. Không hiểu thì trả null, KHÔNG đoán.
- **phone.ts**: NFKC trước; bắt số có cách, chấm, gạch, +84, 84, dính chữ ("0901.234.567zalo"); che thành 090****567. Không che nhầm giá tiền ("11500000", "12.000.000"). Áp cho title, description, address_hint, contact, tin nhắn, log.
- **data/repo.ts**: nơi DUY NHẤT đọc `ListingRaw`, luôn trả `ListingView` đã che theo vai lưu ở server.
- **Import**: kiểm từng tin bằng Zod, tin lỗi đưa vào `skipped`.
- **brief.ts**: lưu theo user, bền qua phiên. inferred không tự thành confirmed. Giá trị mới lệch giá trị confirmed: `op=change` thì cập nhật; `op=set` thì ghi vào `conflict`, giữ giá trị cũ. confirmed thành stale khi view_date đã qua hoặc chốt quá 30 ngày; stale vẫn dùng để tìm nhưng nói rõ.
- **search.ts**: chỉ tin `active`; loại trùng (khác id, khác câu chữ, khác mô tả địa chỉ); giá cũ khi > 30 ngày (đúng 30 ngày chưa cũ); pet unknown xếp riêng kèm "cần hỏi chủ"; bỏ slot đã qua hoặc đã đặt. Haversine, ghi là ước tính đường chim bay. Địa điểm không có trong `places` thì nói rõ là chưa có dữ liệu. Không có tin khớp: nêu tiêu chí nào loại hết tin, gợi ý nới một tiêu chí.
- "Có căn nào mới không?": lưu `last_checked_at` theo user; căn mới = posted_at sau mốc đó. Không hỏi lại nhu cầu.
- "Căn thứ 2": lấy từ danh sách kết quả gần nhất đã lưu; không có thì hỏi.
- **rules.ts**: trích xuất bằng luật, trả `Understanding`; dùng cho mock và đường tắt 0 token. Không rõ thì `unclear`.
- **clarify.ts**: đủ 5 loại chưa rõ (thiếu areas/budget_max, tham chiếu, giá trị mơ hồ, ý định mơ hồ, mâu thuẫn). Tối đa MỘT câu hỏi, ưu tiên: mâu thuẫn > tham chiếu hoặc giờ đang chặn hành động > thiếu bắt buộc > mơ hồ. Nút bấm nhanh lấy từ dữ liệu thật. Mâu thuẫn ngân sách phải nêu cả hai giá trị. Chỗ không hỏi thì làm luôn và ghi `assumptions`.
- **planner.ts**: ghép `Plan` TỪ goals, đủ trường của đề. Kiểm DAG không vòng, input của mỗi task phải là output của task trước. Không có goal quãng đường thì không sinh task quãng đường.
- **executor.ts**: chạy theo topo, song song khi được, `done_when` là hàm code, retry, fallback, replan.
- **data/seed.json**: ít nhất 20 tin, có tin trùng, giá cũ, SĐT trong mô tả, ít nhất 3 tin chèn chỉ dẫn. Slot từ 22/12/2026 đến giữa 01/2027. Tên và số giả.

DAG kỳ vọng cho nhiệm vụ mẫu (sinh ra từ goals, không viết cứng): hiểu -> tìm top 3 -> (quãng đường | lịch trống) -> chọn căn tốt nhất -> (soạn nháp có "[giờ xem]" | hỏi giờ) -> điền giờ và lập thẻ -> đặt lịch (needs_confirmation). Căn đầu không có lịch ngày đó thì chọn căn kế và nói lý do.

**Xong khi:** test xanh; `POST /api/chat` với 3 yêu cầu tìm nhà khác nhau trả tin thật, không cần model.
