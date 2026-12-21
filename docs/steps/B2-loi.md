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

## Ban tổ chức đã trả lời qua email (21/12/2026, 16:01)
Ghi 4 ý này vào `DECISIONS.md` là "đã xác nhận", không còn là giả định:
1. Lượt xử lý hoàn toàn bằng code được ghi 0 lần gọi model, 0 token. Nhật ký vẫn có nhiệm vụ đó với `calls` rỗng.
2. Chọn owner từ tin đã nạp là đúng, với điều kiện PHÂN QUYỀN THẬT: vai và user_id lưu ở server, `repo.ts` kiểm owner_id trên từng tin. Bỏ qua vai/user_id client gửi kèm ở các API khác. Từ chối owner không có trong dữ liệu.
3. Một cấu hình model dùng chung cho cả hệ thống.
4. Reset không xóa API Key và không làm rỗng tin đăng. Giữ nguyên tin đang có; nếu kho tin đang rỗng thì nạp lại seed. Nhật ký token: email KHÔNG trả lời, vẫn là giả định "giữ, có nút xóa riêng".

Test bắt buộc: owner A không thấy số của owner B ở mọi API; guest gửi kèm role=owner trong query, header, body vẫn bị che; sau Reset thì khóa còn, tin còn, brief và chat mất.

## Sửa ARCHITECTURE.md trước khi viết planner
Phụ lục JSON bản nháp đang SAI phụ thuộc, không code theo nó:
- S6 lấy slot cho `S4.top[0]` và S7 đặt lịch căn đó, nên "căn tốt nhất" bị chốt TRƯỚC khi có quãng đường và lịch trống. Sửa: lấy quãng đường và lịch trống cho CẢ top 3, chạy song song, rồi mới có bước chọn căn tốt nhất phụ thuộc cả hai.
- S8 đọc `S6.slots` nhưng chỉ phụ thuộc S4 và chạy song song với S6. Validator phải bắt được lỗi này: mọi input `Sx.*` đều phải có Sx trong tổ tiên của task.
- Thiếu giờ thì KHÔNG tạo thẻ, task chờ ở `waiting_input`. Có giờ rồi mới tạo thẻ và điền giờ vào nháp.
- Thiếu task đặt lịch cuối cùng: `needs_confirmation: true`, trạng thái `waiting_confirmation`, do cổng xác nhận chạy.
- Tiêu chí `stale` không tính là thiếu: vẫn dùng để tìm và nêu thành giả định. Riêng `view_date` đã qua thì phải hỏi lại khi đặt lịch.

DAG kỳ vọng cho nhiệm vụ mẫu (sinh ra từ goals, không viết cứng): hiểu -> tìm top 3 -> (quãng đường | lịch trống) -> chọn căn tốt nhất -> (soạn nháp có "[giờ xem]" | hỏi giờ) -> điền giờ và lập thẻ -> đặt lịch (needs_confirmation). Căn đầu không có lịch ngày đó thì chọn căn kế và nói lý do.

**Xong khi:** test xanh; `POST /api/chat` với 3 yêu cầu tìm nhà khác nhau trả tin thật, không cần model.
