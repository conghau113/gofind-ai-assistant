# Handoff cho Claude — soát lại phần Cursor đã làm

Ngày: 21/12/2026, khoảng 19:35 (giờ VN).
Người làm: Cursor (Grok). Việc: kiểm tra B6 rồi sửa lỗi luật hiểu một phần câu.
Bước hiện tại: B6 đã xong trước đó. B7 (`docs/steps/B7-nghiem-thu.md`) **chưa làm**. Không sửa `shared/contract.ts`, `server/src/actions`, `server/src/llm`.

Đọc thêm: `PROGRESS.md`, `DECISIONS.md` (mục "Giả định sau khi sửa phủ câu"), `CLAUDE.md`.

## Trạng thái lúc ghi

- Git: `main`, working tree sẽ sạch sau commit sửa phủ câu. Trước commit này, local đang hơn `origin/main` 8 commit, **chưa push**.
- Test: `npm test` 222/222. `npm run typecheck` sạch. `npm run build` xong.
- Container cổng 3000 lúc Cursor kiểm B6 vẫn là bản trước bản sửa này. Sau khi sửa, Cursor chạy server thử riêng cổng 3917, DB tạm, không đụng volume Docker.
- Khoá model chỉ nằm RAM. Container restart thì phải nhập lại trên tab Cài đặt model. `.env.local` không commit.
- Model dùng được: `gemini-3.5-flash-lite`. `gemini-2.5-flash` trả 404 với tài khoản mới.

## Lỗi đã xác nhận trước khi sửa

`complete = goals.size > 0` trong `server/src/nlu/rules.ts`. Chỉ cần luật nhận một ý là không gọi model.

Tái hiện trên app thật (Gemini, Brief trống hoặc Brief cũ):

1. `"vợ chồng mình mới cưới, muốn chỗ yên tĩnh bên Phú Nhuận, ví tiền tầm chục củ thôi"`
   - Không gọi model.
   - Nếu Brief đang giữ 12 triệu thì giá đó vẫn còn.
   - `"chục củ"` không được đọc.
2. `"gần trường đại học, giá sinh viên, ở ghép cũng được"`
   - Chỉ nhận mốc `"trường đại học"`.
   - Không nhắc `"giá sinh viên"`, `"ở ghép"`.
3. `"ví tiền tầm chục củ thôi"` khi chưa có khoá / rules không ra goal: gọi model được, nhưng `money.ts` không hiểu chữ nên ngân sách vẫn trống.

Trái với `ARCHITECTURE.md`: còn một phần chưa giải thích được thì chuyển cho model.

## Đã sửa

| File | Việc |
|---|---|
| `server/src/nlu/rules.ts` | Thêm `leftoverPhrases()`. `complete` chỉ true khi có goal và không còn cụm lạ. Trả `leftover` để câu mock nói phần chưa hiểu. |
| `server/src/core/turn.ts` | `!complete` thì gọi model như cũ. Không khoá: mở đầu `"Mình chưa hiểu hết câu (còn: ...)"`. Câu tài chính/pháp lý không gọi model chỉ vì sót chữ. |
| `server/src/normalize/money.ts` | Chuẩn hoá số viết chữ + đơn vị: chục/mười/mười lăm/hai... + củ/triệu/rưỡi. |
| `server/test/rules.test.ts` | Mẫu và câu rõ phải `complete`. Hai câu lỗi phải `complete = false`. |
| `server/test/money.test.ts` | `"mười triệu"` trước đây cố ý null; nay = 10 triệu. |
| `server/test/gateway.test.ts` | Câu hiểu một phần phải gọi model. Mock phải báo chưa hiểu hết câu. |

Không hard-code hai câu thử. Giám khảo đổi câu vẫn đi qua cùng bước phủ.

## Cách phủ câu (để soát)

1. Luật vẫn parse như cũ, ra `Understanding`.
2. `leftoverPhrases` xoá khỏi câu đã fold: raw của từng criterion, `listing_ref`, `time_raw`, `unsupported`, biến thể khu vực nếu đã nhận areas, ngày giờ, động từ goal, từ đệm trong `STOP`.
3. Token còn lại gom thành `leftover`. Có leftover hoặc không có goal → `complete = false`.

Rủi ro cần Claude thử thêm:

- `STOP` quá rộng: một từ nội dung bị coi là từ đệm thì ý đó lại bị bỏ qua, không gọi model.
- `STOP` quá hẹp: câu rõ như nhiệm vụ mẫu lại gọi model, tốn token. Hiện mẫu + 5 biến thể trong `gateway.test.ts` vẫn 0 lần gọi.
- `"giá"` nằm trong `STOP` để câu `"căn L001 giá bao nhiêu?"` vẫn 0 token. Câu `"giá sinh viên"` vẫn còn `"sinh viên"` nên vẫn `complete = false`.

## Đã chạy thật sau khi sửa

Server thử `PORT=3917`, `DB_PATH` tạm, khoá đọc từ `.env.local` trong script, không in ra.

- Kiểm tra kết nối: ok, khoảng 1,9 s.
- Nhiệm vụ mẫu: `mode: code`, ngân sách 12 triệu, hỏi giờ. 0 lần gọi model.
- `"ví tiền tầm chục củ thôi"`: `mode: code`, `budget_max = 10_000_000` inferred.
- Brief trống + câu vợ chồng mới cưới: `mode: llm`, khu vực Phú Nhuận, ngân sách 10 triệu inferred, câu trả lời nhắc chưa lọc `"yên tĩnh"`.
- Brief trống + câu sinh viên: `mode: llm`, unsupported `"giá sinh viên, ở ghép cũng được"`, báo chưa có dữ liệu mốc `"trường đại học"`.
- `/api/logs` không chứa khoá.

Token understand của các câu sót ý khoảng 500 vào / 130–170 ra. Không dùng số này làm mẫu đề.

## Việc Claude nên làm khi soát

1. Đọc diff các file trên. Không sửa contract.
2. `npm test`, `npm run typecheck`.
3. Thử thêm câu rules hiểu một phần, không chỉ hai câu trong PROGRESS cũ. Ví dụ ý về nội thất đã có trong `UNSUPPORTED`, và ý chưa có mẫu như `"gần chợ, chủ dễ tính, vào ở ngay"`.
4. Xác nhận nhiệm vụ mẫu khi đã có khoá vẫn 0 lần gọi model.
5. Xác nhận `"căn L001 giá bao nhiêu?"` vẫn trả bằng code, 0 token.
6. Xác nhận `"Đặt cọc luôn"` vẫn từ chối, không hỏi model, câu trả lời không nói `"chưa hiểu"`.
7. Nếu container 3000 chưa rebuild: `docker compose up --build`, rồi nhập lại khoá.

## Chưa làm / còn lại

- B7 nghiệm thu: chưa chạy. B7 bảo không sửa code.
- Cache `Understanding` trong phiên: chưa làm.
- Các lỗi nhỏ khác vẫn nằm trong `PROGRESS.md` mục "Lỗi còn lại".
- Chưa push, trừ khi tác giả yêu cầu.
