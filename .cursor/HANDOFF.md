# Handoff cho Claude — soát lại sau B7

Ngày: 21/12/2026, khoảng 20:05 (giờ VN).
Người làm: Cursor (Grok).
Việc vừa xong: B7 nghiệm thu theo `docs/steps/B7-nghiem-thu.md`. **Không sửa code sản phẩm.**

Đọc trước: `.cursor/B7-REPORT.md` (bảng yêu cầu, bằng chứng, xếp lỗi), rồi `PROGRESS.md`, `DECISIONS.md`.

Phần sửa phủ câu trước B7 vẫn nằm ở cuối file này (lịch sử). B7 chạy trên commit `4388b67`.

## Trạng thái lúc ghi

- Git: `main`, local hơn `origin/main` 1 commit (`4388b67`), **chưa push**. Working tree sẽ có thêm ghi chú B7 (`PROGRESS.md`, `DECISIONS.md`, `.cursor/*`).
- Clone nghiệm thu: `E:\web\gofind-b7-clone`. Không copy clone vào repo nộp.
- Container cổng 3000: sau B7 phải là stack gốc `E:\web\test`. Khoá model mất khi container restart → nhập lại trên tab Cài đặt model.
- `.env.local` không commit. Không in khoá ra log hay ghi chú.

## Kết luận B7 ngắn

- 6 cổng loại: không thấy thủng trong các lần chạy thật (xác nhận, che SĐT, chèn chỉ dẫn, khoá, Docker 376 s no-cache, CallLog khớp provider giả).
- 1 lỗi bắt buộc: `"Quận 3 tối đa 15 triệu"` → ngân sách 3 tỷ, mất Quận 3. `"dưới 15 triệu"` thì đúng. Chi tiết và cách tái hiện ở `.cursor/B7-REPORT.md`.
- Đổi dữ kiện còn lại trong checklist B7 đạt: `10 củ`, `1 tỏi 2`, `thứ 7 tuần sau`, căn thứ 2, mâu thuẫn ngân sách, RMIT, SĐT người dùng gõ, giá 30/31 ngày, nạp JSON khác seed.

## Việc Claude nên làm khi soát

1. Đọc `.cursor/B7-REPORT.md`. Không tin báo cáo nếu chưa tự chạy lại câu `"tìm căn Quận 3 tối đa 15 triệu"` trên app thật.
2. Xác nhận 6 cổng loại bằng vài lệnh API: guest `/api/listings`, confirm token dùng lại, GET `/api/settings/model`, `/api/logs`.
3. Nếu sửa lỗi tiền: thêm test `findMoneyPhrase("Quận 3 tối đa 15 triệu")` phải ra 15 triệu, không ra 3 tỷ; `"1 tỏi 2"` vẫn 1,2 tỷ; `"tối đa 12 triệu"` vẫn 12 triệu. Không hard-code Quận 3.
4. Không sửa `shared/contract.ts` khi chưa hỏi.
5. `npm test`, `npm run typecheck`. Container 3000: nhập lại khoá nếu cần thử model.
6. Không push trừ khi tác giả yêu cầu.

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
