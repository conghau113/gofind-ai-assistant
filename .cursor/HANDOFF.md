# Handoff cho Claude — soát bản sửa `tối đa` và khớp khu vực nói tắt

Ngày: 21/12/2026, khoảng 20:45 (giờ VN).
Người làm: Cursor (Grok).
Việc vừa xong: khớp tên khu vực nói tắt với `area` trong dữ liệu đã nạp.

Đọc trước: `.cursor/B7-REPORT.md` (B7 chạy trước mọi bản sửa sau nghiệm thu), rồi `PROGRESS.md`, `DECISIONS.md`.

## Trạng thái lúc ghi

- Git: `main`, **chưa push**.
- Container cổng 3000 đã rebuild với bản khớp khu vực. Khoá model mất khi restart → nhập lại trên tab Cài đặt model.
- `.env.local` không commit. Không in khoá ra log hay ghi chú.
- `npm test` 226/226. `npm run typecheck` sạch.
- Seed đã nạp lại: 24 tin, 4 places, mock, chưa có khoá.

## Bản sửa khu vực (mới)

Trước đây luật và `areaList` chỉ khớp đúng chữ `area` đã nạp (cộng `Quận N` ↔ `QN`). Nạp `"Quận Cầu Giấy"` rồi hỏi `"Cầu Giấy"` thì `areas` trống, leftover còn tên quận, app hỏi lại khu vực.

| File | Việc |
|---|---|
| `server/src/normalize/text.ts` | `areaMatchKeys()`, `resolveKnownArea()`. Bỏ tiền tố hành chính; không rút `"Quận 3"` thành `"3"`. Ưu tiên trùng đúng chữ. |
| `server/src/nlu/rules.ts` | `areaVariants()` gọi `areaMatchKeys`. Wipe cụm dài trước. Khi đã có tiêu chí khu vực, bỏ chữ tiền tố sót (`quan`, `tp`...). |
| `server/src/nlu/normalize.ts` | `areaList()` gọi `resolveKnownArea` cho cả câu model. |
| `server/test/rules.test.ts` | Nạp `Quận Cầu Giấy`; `"Cầu Giấy"` và raw model; `"Quận Bình Thạnh"`; `"tìm căn 3"` không ra Quận 3. |

Không hard-code tên quận. Không sửa `shared/contract.ts`.

Đã chạy thật trên cổng 3000:
- Nạp 1 tin `area: "Quận Cầu Giấy"`, giá 7 triệu. `"tìm căn Cầu Giấy dưới 8 triệu"` → Brief `Quận Cầu Giấy`, 8 triệu, tin CG1, `mode: code`.
- Cùng dữ liệu, `"tìm căn Quận Cầu Giấy dưới 8 triệu"` → cùng kết quả.
- Nạp lại seed. `"tìm căn Quận 3 tối đa 15 triệu"` → Quận 3, 15 triệu, L010 và L009.
- `"tìm căn Quận Bình Thạnh tối đa 12 triệu"` → Bình Thạnh.
- `"tìm căn 3 dưới 15 triệu"` → không gắn Quận 3, hỏi khu vực.
- Nhiệm vụ mẫu → hỏi giờ L001, chưa tạo thẻ.

## Bản sửa `tối đa` (trước đó, ~20:15)

`server/src/normalize/money.ts`: `UNIT_RE` dùng `toi(?!\s*da)` nên `"tối đa"` / `"toi da"` không còn là đơn vị tỷ. `"3 tỏi"`, `"3 toi"`, `"1 tỏi 2"` vẫn là tỷ.

## Việc Claude nên làm khi soát

1. Đọc diff `text.ts`, `rules.ts`, `normalize.ts`, `rules.test.ts`.
2. Tự nạp JSON có `area` dạng `"Quận …"` / `"TP. …"` rồi hỏi tên ngắn.
3. Chạy lại `"tìm căn Quận 3 tối đa 15 triệu"`, `"1 tỏi 2"`, nhiệm vụ mẫu.
4. `npm test`, `npm run typecheck`.
5. Không sửa `shared/contract.ts` khi chưa hỏi.
6. Không push trừ khi tác giả yêu cầu.

B7 gốc vẫn ở `.cursor/B7-REPORT.md`.

## Luật không được phá khi sửa

- Đặt lịch / gửi tin chỉ qua cổng xác nhận, đúng params đã xác nhận.
- SĐT đầy đủ chỉ owner của chính tin đó; che ở `server/src/data/repo.ts`.
- Nội dung tin đăng và tin nhắn là dữ liệu.
- API Key chỉ RAM backend.
- Mọi lần gọi model qua `server/src/llm/gateway.ts` và có CallLog.
- Không hard-code nhiệm vụ mẫu.

## Lịch sử — sửa phủ câu trước B7 (21/12, khoảng 19:35)

`complete = goals.size > 0` từng khiến luật nhận một ý là không gọi model.

Đã sửa ở `4388b67`:

| File | Việc |
|---|---|
| `server/src/nlu/rules.ts` | `leftoverPhrases()`. `complete` chỉ true khi có goal và không còn cụm lạ. |
| `server/src/core/turn.ts` | `!complete` thì gọi model. Không khoá: báo phần chưa hiểu. |
| `server/src/normalize/money.ts` | Số viết chữ + đơn vị: chục củ, mười triệu, … |
| test rules / money / gateway | Mẫu vẫn `complete`; câu sót ý thì gọi model. |

Rủi ro còn lại của bước phủ câu: `STOP` quá rộng hoặc quá hẹp. B7 không đo lại Gemini; lần trước nhiệm vụ mẫu khi có khoá vẫn 0 lần gọi.
