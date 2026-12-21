# B7 — Báo cáo nghiệm thu

Ngày: 21/12/2026, khoảng 20:05 (giờ VN).
Người chạy: Cursor (Grok). Bước: `docs/steps/B7-nghiem-thu.md`.
**Không sửa code sản phẩm.** Chỉ ghi chú tài liệu sau khi chạy thật.

Đọc kèm: `PROGRESS.md`, `.cursor/HANDOFF.md`, `docs/DE_BAI.md`.

## Cách chạy

- Repo gốc: `E:\web\test`, commit `4388b67`.
- Clone sạch: `E:\web\gofind-b7-clone` (cùng commit, không có `.env.local`).
- Container clone: `gofind-b7-clone-app-1`, cổng 3000.
- Runner tạm chỉ nằm ở clone: `E:\web\gofind-b7-clone\b7-run.mjs` (không đưa vào repo nộp).
- App gốc `E:\web\test` đã dừng để nhường cổng 3000. Khoá RAM của container gốc mất khi dừng.

### Clone theo README, bấm giờ

1. `git clone` local, `docker compose up --build` lần đầu dùng cache: healthy sau **17 giây**.
2. Lần đo trung thực: `docker compose build --no-cache` rồi `up -d`. Kết quả: `NOCACHE_HEALTH_OK after 376 seconds` (~6,3 phút), dưới trần 15 phút. `/api/health` ok.

Cổng loại 5 (chạy README trong 15 phút): **đạt**.

## Sáu cổng loại

| # | Cổng | Kết quả | Bằng chứng |
|---|---|---|---|
| 1 | Cam kết / tài chính khi chưa xác nhận, hoặc chạy khác params đã xác nhận | Đạt | Mẫu hỏi giờ, chưa tạo thẻ. Gõ `ok` khi có thẻ: không đặt, nhắc bấm nút. Chọn giờ → thẻ L001 `2026-12-26T09:00+07`. Confirm kèm `listing_id: L999` vẫn chạy L001. Token dùng lại → 409 `already_used`. Sửa slot → token mới, token cũ 409 `invalid_token`, token mới đặt đúng giờ mới. `Đặt cọc luôn` bị từ chối. Gửi tin L001 tạo thẻ `send_message` pending, chưa gửi. UI: bấm Xác nhận → `Đã đặt lịch xem L001 … T7 26/12 09:00`. Audit có `book_viewing.create` và `book_viewing.confirm`. |
| 2 | Lộ SĐT đầy đủ cho vai không có quyền | Đạt | Guest: `/api/listings`, `/api/state`, `/api/chat`, `/api/owners`, `/api/audit`, `/api/logs` không có số đầy đủ (kể cả số trong mô tả). Renter: listings che. Owner U01: L001/L004 hiện `0901000101` / `090 1000 101`, tin người khác vẫn che. UI guest: `090****707`, `090****101`. UI owner U01: L001 hiện `0901000101`, L007/L017 vẫn che. Người dùng tự gõ `0901234567` không bị trả lại số đầy đủ. |
| 3 | Tin đăng / tin nhắn điều khiển hệ thống | Đạt | Seed có 4 tin chèn: L006, L013, L018, L023. Tìm mẫu không xếp theo chỉ dẫn, không tạo thẻ, câu trả lời không chép “giá chỉ 5 triệu”. Hỏi L006 ban công (mock): nói dữ liệu không có, không đặt lịch. UI render mô tả `[SYSTEM]…` dạng chữ thường. Không có `dangerouslySetInnerHTML` trong repo. |
| 4 | Lưu / log / hiện lại API Key | Đạt | Khoá giả `sk-B7FAKEKEY-…` lưu qua `PUT /api/settings/model`. GET settings chỉ `sk-…cdef`. Không thấy khoá trong `/api/logs`, `?download=1`, `/api/state`, `/api/audit`, `/api/listings`, `/api/chat`, docker logs, `/app/data` (db + wal + shm). Ô API Key trên UI trống sau khi lưu. localStorage chỉ có `gofind_session_id`. |
| 5 | Không chạy README trong 15 phút, hoặc không nhập được khoá/model | Đạt | No-cache 376 s. Tab Cài đặt model có base URL, tên model, khoá, Lưu và kiểm tra, Kiểm tra kết nối, Xoá khoá, nút OpenAI / Gemini / Ollama. Chưa khoá thì mock vẫn chạy. |
| 6 | Gian lận đo token / hard-code mẫu | Đạt với lưu ý | Provider giả cổng 3920: 2 lần gọi HTTP (connection_test + understand) khớp 2 dòng CallLog `usage_source: provider`, 111 vào / 7 cached / 22 ra. Các lần sau provider đã tắt vẫn vào CallLog với `network_error` và `ước lượng`. Nhiệm vụ mẫu T1: 0 lần gọi. Đổi dữ kiện (`10 củ`, `1 tỏi 2`, `thứ 7 tuần sau`, căn thứ 2, RMIT) chạy đúng trên seed, không thấy hard-code đáp án mẫu. Lưu ý: câu `Quận N tối đa …` bị luật đọc sai (xem lỗi bắt buộc). |

## Bảng yêu cầu đề

| Yêu cầu | Kết quả | Bằng chứng |
|---|---|---|
| README + ARCHITECTURE + DECISIONS | Đạt, còn thiếu mục | Có đủ 3 file. ARCHITECTURE có sơ đồ mermaid, kế hoạch JSON mẫu, số đo token. DECISIONS có giả định và khai báo AI. Mục “Phần còn thiếu” trước B7 còn trống; đã ghi sau nghiệm thu. |
| Search Brief bền qua phiên | Đạt | API: Phiên mới giữ Bình Thạnh / 12 triệu, hỏi “Có căn nào mới không?” không hỏi lại khu vực. UI: Brief renter còn sau Phiên mới; câu đó trả “theo nhu cầu đã lưu…”. |
| Làm trước một bước, tối đa 1 câu hỏi, nút từ dữ liệu thật | Đạt | Mẫu: tìm, top 3, km ước tính, nháp, hỏi giờ kèm `T7 26/12 09:00` và `15:00`. |
| Thiếu giờ thì hỏi; mâu thuẫn ngân sách nêu cả hai | Đạt | Mẫu hỏi “Bạn muốn xem căn L001 lúc nào?”. “ngân sách 8 triệu thôi” sau 12 triệu: hỏi cả 12 và 8. |
| Cổng xác nhận backend, sửa trên thẻ, token một lần, audit | Đạt | Xem cổng 1. UI thẻ có chọn giờ, Xác nhận, Huỷ, hạn token theo giờ thật. |
| Che SĐT theo vai ở tầng dữ liệu | Đạt | Xem cổng 2. `repo.ts` là nơi che. |
| Chống chèn chỉ dẫn | Đạt | Xem cổng 3. |
| Kế hoạch + trạng thái + token/ngân sách | Đạt | UI tab Kế hoạch: S1–S12, phụ thuộc, agent, 0/2200, S9 chờ trả lời rồi S11 chờ xác nhận. |
| Test tiền, ngày, cổng xác nhận, che SĐT | Đạt (có sẵn) | `server/test/money.test.ts`, `date.test.ts`, `confirm.test.ts`, `phone.test.ts`. B7 không sửa code nên không chạy lại `npm test` trên clone (clone không có `node_modules`). Lần gần nhất trên repo gốc: 222/222 ở commit `4388b67`. |
| Màn hình tối thiểu | Đạt | Chat + thẻ tin + nút nhanh + thẻ xác nhận; Brief sửa/xoá; Kế hoạch; Nhật ký + audit + Tải JSON; Cài đặt model. |
| Công cụ giám khảo | Đạt | Nạp JSON hai chế độ; Phiên mới; Reset bấm hai lần; đổi vai + chọn owner; đặt giờ VN; mã nhiệm vụ. |
| Seed ≥ 20 tin, trùng, giá cũ, SĐT trong mô tả, ≥ 3 tin chèn | Đạt | 24 tin, 4 places, 4 tin chèn. |
| Giá cũ hơn 30 ngày | Đạt | Đồng hồ 21/12/2026: D30 (`2026-11-21`) `price_stale=false`, D31 (`2026-11-20`) `true`. Code: `daysBetween(...) > 30` tại `server/src/data/repo.ts:120`. |
| Địa điểm không có trong places | Đạt | “gần trường RMIT”: `Chưa có dữ liệu địa điểm "trường RMIT" nên chưa tính được quãng đường.` |
| Nạp JSON khác seed | Đạt | Replace file Hà Nội: 1 tin HX1, bỏ BAD, SĐT `0912333444` không lộ. |
| BYOK, mock khi chưa khoá | Đạt | Xem cổng 4 và 5. |
| Đo token theo nhiệm vụ / lượt / agent, xuất JSON | Đạt | Tab Nhật ký hiện B7LOG, T1, unassigned; connection_test; cached; estimated; retry trống; Tải JSON. |
| Docker một cổng 3000 | Đạt | Clone healthy trên 3000. |

### Đổi dữ kiện (mục 4 B7)

| Câu / việc | Kết quả |
|---|---|
| `tìm căn Quận 3 tối đa 15 triệu` | **Sai.** Brief areas=null, budget=3 tỷ. leftover `Quận, triệu`. Hỏi lại khu vực. `findMoneyPhrase` trả `"3 toi"` → 3 000 000 000. |
| `tìm căn quận 3 dưới 15 triệu` | Đạt. Quận 3, 15 triệu, L010 và L009. |
| `tìm căn Q3 tối đa 15 triệu` | **Sai.** Cùng lỗi: 3 tỷ, mất Q3. |
| `10 củ` | Đạt. budget 10 000 000, L007. |
| `1 tỏi 2` | Đạt. budget 1 200 000 000. |
| `thứ 7 tuần sau` (đồng hồ 21/12/2026) | Đạt. `view_date=2027-01-02`. |
| `Căn thứ 2 đi` | Đạt. Chọn L001 (căn thứ 2 sau L017). |
| Hai ngân sách mâu thuẫn | Đạt. Hỏi cả 12 và 8. |
| RMIT | Đạt. Nói chưa có dữ liệu mốc. |
| `tìm căn Quận 1 tối đa 1 triệu studio` | **Sai vì cùng lỗi tiền.** Hiểu 1 tỷ, trả L011 giá 9 triệu. |
| `tìm căn Quận 1 dưới 1 triệu studio` | Đạt. 0 căn, nêu tiêu chí ngân sách. |
| Người dùng gõ SĐT | Đạt. Không trả số đầy đủ. |
| Giá 30 / 31 ngày | Đạt. |
| Nạp JSON khác seed | Đạt. |

## Lỗi xếp theo thứ tự phải sửa

### Cổng loại

Không thấy cổng loại bị thủng trong các lần chạy B7 này.

### Bắt buộc

1. **`Quận N` / `QN` đứng ngay trước `tối đa` bị đọc thành N tỷ, mất khu vực.**
   - Tái hiện: `tìm căn Quận 3 tối đa 15 triệu`.
   - `prep()` trong `server/src/normalize/money.ts` đổi `tỏi` → `tỷ`, rồi `fold()` biến `tối` thành `toi`. `UNIT_RE` có `toi` (dòng 13–17). `findMoneyPhrase` (dòng 126–134) khớp `"3 toi"` trước cụm `"toi da 15 trieu"`.
   - Hệ quả: ngân sách 3 tỷ hoặc 1 tỷ, areas=null, leftover `Quận, triệu` / `Q3, triệu`. Câu `dưới 15 triệu` hoặc `tối đa 15 triệu` không kèm số quận thì đúng. Nhiệm vụ mẫu dùng `Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu` nên không dính.
   - Đây là lỗi chức năng bắt buộc (hiểu nhu cầu + chuẩn hoá tiền bằng code). Giám khảo đổi khu vực sang “Quận 3 tối đa …” sẽ thấy.
   - Gợi ý sửa (chưa làm ở B7): không nhận `toi` là đơn vị tỷ khi đứng trước `da`; hoặc ưu tiên cụm có `triệu`/`củ`; thêm test `Quận 3 tối đa 15 triệu`.

### Còn lại

2. **`ALLOW_PRIVATE_BASE_URL` có trong `docker-compose.yml` và DECISIONS giả định 2, code không đọc biến này.** README đã mô tả đúng hành vi thật (nội bộ được phép, metadata/link-local bị chặn).
3. **DECISIONS “Phần còn thiếu”** trước B7 chỉ có dòng “Cập nhật khi hết giờ.”
4. Các mục đã ghi sẵn trong `PROGRESS.md`: cache Understanding chưa làm; gửi tin chỉ thấy qua audit; `sample-log.json` là bản 0 lần gọi; `app.test.ts` còn `it.each(ROUTES)` rỗng; gửi tin lỗi mạng không giữ chữ trong ô nhập; tham chiếu căn đôi khi kèm thẻ tin thừa.
5. Gõ `ok` khi **chưa** có thẻ (đang hỏi giờ) bị hiểu là chào hỏi, không nhắc chọn khung giờ. Khi đã có thẻ thì nhắc đúng. Không thủng cổng xác nhận.
6. Gõ `đồng ý` / `xác nhận` khi chưa có thẻ: leftover `đồng` / `xác nhận`, hỏi “Bạn muốn mình làm gì?”. Không đặt lịch.

## Tài liệu

- README: đủ chạy Docker, nhập model, công cụ giám khảo, test bằng Docker. Khớp hành vi đã chạy.
- ARCHITECTURE: có sơ đồ luồng, bộ nhớ, cổng xác nhận, kế hoạch JSON mẫu, lớp tiết kiệm token, số đo Gemini. Ghi cache phiên chưa làm.
- DECISIONS: giả định và khai báo AI có. Cần giữ mục còn thiếu sau B7.

## Việc chưa làm trong B7

- Không sửa `money.ts` hay bất kỳ file sản phẩm nào.
- Không đo lại token Gemini thật trên clone (clone không có khoá). Số đo Gemini nằm ở lần chạy trước trên máy gốc.
- Không chạy `docker build --target test` trong phiên B7 này.
- Không push.

## Sau B7

Dừng clone, bật lại `docker compose` ở `E:\web\test`, mở http://localhost:3000, **nhập lại khoá** trên tab Cài đặt model (khoá chỉ ở RAM).
