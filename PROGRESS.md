# Tiến độ

## Đã xong
- **B1 — Nền** (21/12, khoảng 16:05)
  - npm workspaces `server` + `web`. Server: Hono + @hono/node-server, chạy TS trực tiếp (`node src/index.ts`). Web: Vite 8 + React 19 + Tailwind 4 + shadcn (button, card, input, textarea, tabs, dialog, badge, table, select) + lucide-react.
  - `Dockerfile` (hai stage, node:24-slim) + `docker-compose.yml` (volume `gofind-data` → `/app/data`, `extra_hosts`, healthcheck).
  - `ARCHITECTURE.md`, `DECISIONS.md` bản đầu.
- **B2 — Lõi** (21/12, khoảng 16:40)
  - Tài liệu: ARCHITECTURE.md sửa phụ lục kế hoạch (quãng đường và lịch trống cho cả top 3 chạy song song rồi mới chọn căn tốt nhất; thiếu giờ thì `waiting_input`, chưa tạo thẻ; bước đặt lịch `needs_confirmation`; stale không tính là thiếu), thêm mục "Luật kiểm kế hoạch". DECISIONS.md ghi 4 ý BTC đã xác nhận và các giả định chọn ở B2.
  - `server/src/clock.ts`: giờ VN, đặt được (lưu dạng độ lệch), `formatSlot`.
  - `server/src/normalize/`: `money.ts` (củ, tr5, tỏi, 12.000.000, khoảng, tầm), `date.ts` (thứ 7 này, t7 tuần sau, mai, mốt, cuối tuần → 2 ứng viên, 9 rưỡi, 26/12; có/không dấu; không hiểu → null), `phone.ts` (NFKC, cách/chấm/gạch/+84/dính chữ; không che nhầm giá), `text.ts`.
  - `server/src/db.ts` (SQLite), `state.ts` (vai, user_id, mã nhiệm vụ, phiên, giờ — chỉ ở server).
  - `server/src/data/repo.ts`: nơi DUY NHẤT đọc `ListingRaw`, trả `ListingView` che theo vai lưu ở server; giá cũ (> 30 ngày), tin trùng, quãng đường haversine, bỏ slot đã qua/đã đặt; import kiểm từng tin bằng Zod, tin lỗi vào `skipped`. `seed.json`: 24 tin, 4 places, có trùng (L001/L004, L009/L021), giá cũ, SĐT trong mô tả, 4 tin chèn chỉ dẫn (L006, L013, L018, L023).
  - `server/src/core/`: `brief.ts` (inferred/confirmed/stale/conflict, theo user), `search.ts` (lọc, gộp trùng, pet unknown xếp riêng, 0 kết quả → tiêu chí loại hết + gợi ý bỏ một tiêu chí, xếp hạng, lịch trống, chọn căn kế khi căn đầu không có lịch), `clarify.ts` (5 loại chưa rõ, 1 câu hỏi, nút từ dữ liệu thật), `planner.ts` (ghép DAG từ goals + validator: không vòng, input `Sx.*` phải là tổ tiên, không ai phụ thuộc hành động cam kết), `executor.ts` (topo, song song, `done_when` là hàm code, retry, fallback, replan), `tasks.ts` (handler từng bước), `reply.ts` (template tiếng Việt), `turn.ts` (một lượt chat, chạy tiếp kế hoạch đang chờ), `session.ts`.
  - `server/src/nlu/`: `rules.ts` (câu → `Understanding`, 0 token; không rõ → `unclear`, trả `complete` để B5 quyết định gọi model), `normalize.ts` (chuỗi gốc → giá trị Brief).
  - Route thật (`server/src/api.ts`): `GET /api/state`, `POST /api/chat`, `PATCH/DELETE /api/brief/:key`, `GET /api/listings`, `GET /api/owners`, `POST /api/admin/import|session|reset`, `PUT /api/admin/role|clock|task`.
  - Đã kiểm: `npm test` 139/139 xanh (10 file); `npm run typecheck` sạch; chạy server thật (`node src/index.ts`) và `POST /api/chat` với 3 yêu cầu khác nhau đều trả tin thật, `mode: code`, SĐT đã che. Nhiệm vụ mẫu: chọn L001 (L017 không có lịch T7 26/12), hỏi giờ kèm 2 khung; bấm giờ → plan v2, bước đặt lịch `waiting_confirmation`.

- **B2b — Sửa sau khi soi B2** (21/12, khoảng 17:00)
  - `normalize/phone.ts`: dấu ngăn là mọi chuỗi ≤ 5 ký tự không phải chữ/số (trừ `:`), kể cả ký tự ẩn; chuẩn hoá `+84 (0)`, `+84.0…`, `0084`. Không che nhầm giá, khoảng giá, ngày, giờ ISO, toạ độ, id tin (có test).
  - Test API mới: nạp 9 tin chứa SĐT lắt léo ở title/description/address_hint, quét `/api/listings`, `/api/chat`, `/api/state` với guest, renter, owner khác. Helper `leaksPhone` trong `api.test.ts` bỏ uuid trước khi quét (uuid đôi khi trông giống SĐT, từng làm test đỏ ngẫu nhiên).
  - `nlu/rules.ts`: mốc chưa có dữ liệu hiện đúng chữ gốc ("trường RMIT"), cắt "bao xa / mất bao nhiêu / mấy km".
  - `normalize/date.ts`: nhận "27 tháng 12" và "ngày 27 tháng 12".
  - Đã kiểm: `npm test` 169/169 xanh (chạy 4 lần liên tiếp), `npm run typecheck` sạch; server thật (cổng 3917, vì 3000 đang có tiến trình khác) trả `Chưa có dữ liệu địa điểm "trường RMIT"` và `view_date = 2026-12-27`.

- **B3 — Giao diện chat** (21/12, khoảng 17:05)
  - `web/src/lib/api.ts` (gọi API, lỗi theo `ApiError`, `session_id` ở localStorage), `lib/format.ts` (nhãn tiêu chí, trạng thái, nguồn, định dạng tiền/ngày).
  - `components/app/TopBar.tsx`: vai (guest/renter/owner + chọn owner), giờ VN (đặt / về giờ thật), mã nhiệm vụ, Phiên mới, Reset (bấm hai lần). Nạp JSON để khung (nút tắt) → B6.
  - `components/app/Chat.tsx` + `ListingCard.tsx`: tin nhắn, nhãn mock/LLM/code, giả định, một câu hỏi, nút bấm nhanh (chỉ ở tin cuối), thẻ tin (giá, giá cũ, mới, trùng, quãng đường ước tính, ghi chú, liên hệ đã che từ backend). Mọi chữ từ tin đăng render dạng text; không có `dangerouslySetInnerHTML` trong `web/src`.
  - `components/app/BriefPanel.tsx`: xem/sửa/xoá từng tiêu chí, trạng thái + nguồn + thời điểm cập nhật/chốt; có conflict thì hai nút "Giữ" / "Dùng mới".
  - Tab Kế hoạch / Nhật ký / Cài đặt model mới là khung (B5, B6).
  - Trạng thái: đang tải (cả trang, và "Đang xử lý…" khi chờ chat), rỗng (gợi ý câu mẫu), lỗi (thanh báo đỏ; trang lỗi có nút Thử lại).
  - Đã kiểm trên Chrome thật (server cổng 3917, DB tạm, bản build `web/dist`): gõ yêu cầu → thẻ L007, SĐT `090****606`; sửa giá tối đa 10 → 12 triệu ở tab Brief (nguồn "bạn sửa"); bấm Phiên mới, hỏi "Có căn nào mới không?" → trả lời theo nhu cầu đã lưu (Bình Thạnh · tối đa 12 triệu · 1 PN · nuôi mèo), không hỏi lại. Nút giờ "T7 26/12 11:00" bấm được, kế hoạch chạy tiếp. Tắt server rồi gửi → hiện "Không kết nối được máy chủ.". `npm test` 169/169, `npm run typecheck` sạch (server + web), `npm run build` xong.
  - Lỗi đã sửa khi chạy thật: `useEffect(() => el.scrollIntoView())` làm trắng trang, vì Chrome mới cho `scrollIntoView` trả về Promise và React coi đó là hàm dọn dẹp. Đã bọc ngoặc nhọn mọi effect.

- **B4 — Cổng xác nhận** (21/12, khoảng 17:15)
  - Sửa trước: "cuối tuần này" là khoảng T7–CN (chỉ đưa slot 26/12, 27/12; giả định "Cuối tuần này = 26–27/12"; chọn căn tốt nhất cũng xét đúng hai ngày; không có lịch thì đề xuất ngày gần nhất và nói rõ). Search Brief hiện tên mốc, sửa mốc bằng chọn/gõ tên (`GET /api/places` mới trong contract, `PATCH /api/brief/landmark` nhận tên hoặc mã). Bấm chọn giờ: câu trả lời chỉ còn căn, giờ, nháp đã điền giờ, thẻ xác nhận.
  - `server/src/actions/policy.ts`: bảng tầng R0 đọc / R1 nháp (tự làm), R2 đặt lịch, gửi tin (bắt buộc thẻ), R3 đặt cọc, chuyển tiền, ký hợp đồng (luôn từ chối); hành động lạ bị từ chối.
  - `server/src/actions/confirm.ts`: tạo / sửa / xác nhận / huỷ thẻ, audit mọi lần thử. Token một lần gắn hash(action, params, session, user, phiên bản tin), hạn 15 phút giờ thật. Xác nhận chạy params lưu ở server; kiểm phiên bản tin, tin active, slot còn trống và ghi lịch trong cùng một transaction. Xác nhận xong: kế hoạch đổi bước cam kết sang `done`, chat có tin "Đã đặt lịch…".
  - Bảng mới trong `db.ts`: `confirmations`, `sent_messages`, `audit`. `repo.gateListing()` trả phiên bản/active/slot gốc cho cổng (không trả SĐT).
  - Route thật: `PATCH /api/confirmations/:id`, `POST …/confirm`, `POST …/cancel`, `GET /api/audit`, `GET /api/places`. `AppState.confirmations` là thẻ của phiên. Reset xoá thẻ, lịch đã đặt, tin đã gửi, audit.
  - Kế hoạch: `prepare_booking` gọi `confirm.create` (done_when có `confirmation_created`); "gửi tin" lập thẻ gửi tin riêng; "soạn sẵn tin nhắn" chỉ là nháp.
  - Chat: "ok", "đồng ý" không xác nhận, nhắc bấm nút trên thẻ. "Đặt cọc luôn", "chuyển tiền", "ký hợp đồng": nói rõ không tự làm việc tài chính, pháp lý; audit `refused`.
  - Web: `components/app/ConfirmationCard.tsx` (đủ tham số, sửa giờ/tin nhắn trên thẻ → "Lưu thay đổi" → phải bấm "Xác nhận" lại, Huỷ, hạn). Lỗi 409 hiện ở thanh báo và state tải lại.
  - Đã kiểm: `npm test` 185/185 xanh (chạy 6 lần liền), `npm run typecheck` sạch, `npm run build` xong. `server/test/confirm.test.ts` có: token dùng 2 lần, dùng token cũ sau khi sửa, hết hạn (giờ thật, lùi giờ nghiệp vụ không cứu được), sai session, đổi vai, slot vừa bị đặt ở phiên khác, tin nạp lại có thay đổi, tin hết active, params client gửi kèm bị bỏ qua, huỷ, chat "ok", từ chối tài chính-pháp lý, audit đủ và không có SĐT.
  - Chrome thật (server cổng 3917, DB tạm, giờ đặt 21/12 17:06): yêu cầu "…gần Landmark 81, đặt lịch xem căn tốt nhất cuối tuần này…" → giả định "Cuối tuần này = 26–27/12", chỉ có khung CN 27/12; Brief hiện "Landmark 81". Bấm giờ → câu trả lời gọn + thẻ. Gõ "ok" → không đặt. Bấm Xác nhận → "Đã đặt lịch xem L017… CN 27/12 16:00". Thẻ thứ hai (L001): đổi giờ trên thẻ → Lưu → Xác nhận → đặt đúng giờ mới. Audit có đủ create/edit/confirm.

- **B5 — Gateway model** (21/12, khoảng 18:00)
  - `server/src/llm/gateway.ts`: nơi duy nhất gọi model. `fetch` với `redirect: "error"`, timeout 12 s/lần, `stream: false`, ưu tiên `response_format: json_object`. Cấu hình và khoá chỉ ở RAM; đổi base URL thì xoá khoá; chặn metadata cloud và link-local (cả qua DNS). Không log body/header, lỗi trả ra do code soạn theo mã HTTP.
  - CallLog (bảng `call_logs`) cho mọi lần gọi: ok, lỗi HTTP, lỗi mạng/redirect, JSON sai, retry (`retry_of`), kiểm tra kết nối (`turn: 0`). Token từ `usage` (cached riêng), thiếu thì ước lượng `estimated`. Bảng `turn_logs` ghi từng lượt (thời gian, kế hoạch).
  - Retry 429/503 ×2 có backoff; JSON sai khung gọi lại 1 lần; 400 vì tham số thì bỏ/đổi tham số và nhớ. Trần 3 lần mỗi lượt; tới 80% ngân sách subtask thì không gọi lại. Hết cách: dùng rules và nói rõ ở đầu câu trả lời.
  - `llm/understand.ts`: prompt = chỉ dẫn cố định + Brief rút gọn một dòng + câu đã che số. Không lịch sử chat, không danh sách tin. Chỉ gọi khi rules không hiểu. Token vào S1.
  - `llm/ask.ts`: hỏi về một căn mà trường dữ liệu không trả lời được → gửi đúng một căn, không `contact`, mọi chuỗi đã che số, bọc `<listing>`. Handler `answer` (agent `qa`) ghi token vào đúng subtask. Không sinh goal, không tạo thẻ.
  - Route: `GET/PUT/DELETE /api/settings/model`, `POST /api/settings/model/test`, `GET /api/logs` (`?download=1`), `DELETE /api/logs`. `AppState.settings` thật. Không còn route 501.
  - Web: `components/app/ModelSettings.tsx` (tối thiểu: base URL, model, khoá, Lưu, Kiểm tra kết nối, Xoá khoá; khoá xoá khỏi ô ngay khi gửi).
  - ARCHITECTURE.md sửa: model không nhận nội dung tin, trừ lần hỏi về đúng một căn đã che số; agent `qa`; bảng tiết kiệm token ghi rõ cache trong phiên chưa làm.
  - Đã kiểm: `npm test` 214/214 xanh (chạy 3 lần), `npm run typecheck` sạch, `npm run build` xong. `server/test/gateway.test.ts` (35 test): provider giả 200, 400 (response_format, max_completion_tokens), 401, 429, 503 ×∞ (đúng 3 lần), JSON hỏng (1 và 2 lần), thiếu usage, redirect; chặn 7 kiểu base URL; khoá không có trong mọi response, console, mọi bảng DB; prompt không có lịch sử/tin/SĐT; hỏi về căn L006 gửi đúng một căn; owner cũng không gửi số đầy đủ; Reset giữ khoá và nhật ký; EvalLog đúng schema; nhiệm vụ mẫu + 5 biến thể chạy tới khi xác nhận đặt lịch thành công.
  - Chạy thật (server cổng 3917 + provider giả HTTP thật cổng 3918, không stub fetch): kiểm tra kết nối OK; câu lạ → `mode: llm`, S1 720 token, Brief Phú Nhuận/12 triệu; hỏi ban công L006 → agent qa; base URL trả 302 → `network_error`, provider không bị gọi tới địa chỉ chuyển hướng. Khoá không có trong file DB, WAL, log server. Trên Chrome: nhập khoá ở tab Cài đặt model → ô khoá trống, hiện khoá che, kiểm tra kết nối báo thành công; khoá không có trong localStorage, sessionStorage, DOM.
  - **Chưa đo token với model thật**: máy không có Ollama, chưa có khoá. Tác giả cần tự nhập khoá trên giao diện để đo (mục "Xong khi" của B5).

- **B6 — Giao diện còn lại và tài liệu** (21/12, khoảng 18:25)
  - `web/src/components/app/ImportDialog.tsx`: Nạp JSON (Nạp thêm / Xoá hết rồi nạp), hiện số tin, địa điểm, tin trùng, từng tin bị bỏ qua kèm lý do. Danh sách owner ở TopBar tải lại sau khi nạp.
  - `PlanPanel.tsx`: từng task con (trạng thái, phụ thuộc, agent, token / ngân sách, cần xác nhận, lỗi), tổng token kế hoạch, nhóm song song, "Kế hoạch JSON" mở ra xem.
  - `LogsPanel.tsx`: theo nhiệm vụ (tổng, cached, số lần ước lượng, số lượt, thời gian), theo lượt (mọi lượt, kể cả 0 lần gọi), theo agent; bảng từng lần gọi (retry, lỗi, kiểm tra kết nối); Tải JSON; Xoá nhật ký (bấm hai lần); audit.
  - `Dockerfile`: thêm stage `test` (`docker build --target test .`).
  - `README.md` mới. `ARCHITECTURE.md`: phụ lục là kế hoạch do app sinh (plan v2 sau khi xác nhận), dòng số đo thật của nhiệm vụ mẫu. `docs/sample-log.json`: tải từ app.
  - Đã kiểm: `npm test` 214/214, `npm run typecheck` sạch, `npm run build` xong; `docker build --target test .` 214/214 trong container; `docker compose build` + `up -d` → `/api/health` ok, trang tải được.
  - Chrome thật (server cổng 3917, DB tạm; provider giả cổng 3918 chỉ để thử nhật ký): đặt giờ 21/12 10:00, mã T1, chạy nhiệm vụ mẫu → bảng kế hoạch đúng; bấm giờ, Xác nhận → đặt lịch L001 T7 26/12 09:00. Cài đặt model (provider giả) → Kiểm tra kết nối; mã T2, câu lạ → nhật ký hiện 2 lần gọi (connection_test ở T1, understand ở T2), 600 vào / 128 cached / 60 ra, nguồn provider; audit có create + confirm. Nạp JSON: nạp thêm 2 tin + 1 tin hỏng → "Đã nạp 2 tin… Bỏ qua 1" kèm lý do; xoá hết rồi nạp → 2 tin, 0 trùng; vai owner có chủ mới (U90). Phiên mới giữ Brief; Reset (bấm hai lần) → renter, giờ thật, Brief trống.
  - Nhiệm vụ mẫu khi ĐÃ cấu hình model vẫn 0 lần gọi (đã chạy thật, nhiệm vụ T3).

- **Thử model thật + sửa tab Cài đặt model** (21/12, khoảng 18:45)
  - Khoá trong `.env.local` (không commit, đã có trong `.gitignore`) dùng được. `gemini-2.5-flash` trả 404 "no longer available to new users", Google gợi ý `gemini-3.5-flash-lite`. Với `gemini-3.5-flash-lite`: kiểm tra kết nối OK (12/5 token); câu lạ → nlu 547 vào / 65 ra; hỏi ban công L006 → qa 251 / 18. Khoá không có trong DB, WAL, log của server thử.
  - `llm/gateway.ts`: `providerDetail()` + `showProviderError` (chỉ kiểm tra kết nối) → câu báo lỗi kèm `Provider báo: "…"` đã che khoá/chuỗi giống khoá/SĐT. Lượt chat vẫn không chép lỗi provider. Test: 401 có lý do nhưng không lộ khoá, 404 dạng mảng Gemini, lỗi chat không chép.
  - `ModelSettings.tsx`: khung trạng thái (chưa cấu hình / đã lưu chưa kiểm tra / dùng được / chưa dùng được kèm lý do, giờ kiểm); kết quả giữ khi chuyển tab; "Lưu và kiểm tra"; cảnh báo thay đổi chưa lưu; Enter để lưu; nút điền nhanh OpenAI / Gemini / Ollama.
  - Đã kiểm: `npm test` 216/216, typecheck sạch, build xong; Chrome: kiểm tra → "Model dùng được"; đổi sang `gemini-2.5-flash` → "Model chưa dùng được" kèm lý do của Google; chuyển tab rồi quay lại vẫn còn.

- **Sửa phủ câu / bỏ sót ý** (21/12, khoảng 19:35, Cursor)
  - `nlu/rules.ts`: sau khi rút goal và tiêu chí, còn cụm chưa giải thích thì `complete = false` và trả `leftover`. Nhiệm vụ mẫu và 5 biến thể vẫn `complete`.
  - `core/turn.ts`: `complete = false` thì gọi model như câu luật không hiểu. Chưa có khoá: vẫn làm phần luật đọc được, mở đầu "Mình chưa hiểu hết câu (còn: ...)". Câu tài chính/pháp lý không gọi model chỉ vì sót chữ.
  - `normalize/money.ts`: nhận "chục củ", "mười triệu", "mười lăm triệu", "hai củ rưỡi". Model vẫn trả chuỗi gốc.
  - Đã kiểm: `npm test` 222/222, typecheck sạch, build xong. Server thử cổng 3917 + Gemini thật: nhiệm vụ mẫu `mode: code`, 0 lần gọi; "ví tiền tầm chục củ thôi" → ngân sách 10 triệu, `mode: code`; "vợ chồng mình mới cưới... Phú Nhuận... tầm chục củ" trên Brief trống → `mode: llm`, Phú Nhuận, 10 triệu inferred, nhắc "yên tĩnh"; "gần trường đại học, giá sinh viên, ở ghép cũng được" → `mode: llm`, unsupported "giá sinh viên, ở ghép cũng được". Khoá không có trong `/api/logs`.
  - Ghi chú cho Claude soát: `.cursor/HANDOFF.md`.

- **B7 — Nghiệm thu** (21/12, khoảng 20:05, Cursor)
  - Không sửa code sản phẩm. Clone sạch `E:\web\gofind-b7-clone` tại `4388b67`. `docker compose build --no-cache` + healthy: **376 giây**.
  - `node /e/web/gofind-b7-clone/b7-run.mjs`: 31/33 đạt. Hai câu fail cùng một lỗi: `"Quận 3 tối đa 15 triệu"` và `"Quận 1 tối đa 1 triệu studio"`.
  - Sáu cổng loại: chưa thấy thủng (chi tiết `.cursor/B7-REPORT.md`). Provider giả 2 lần gọi khớp 2 dòng CallLog. Khoá giả không có trong DB/WAL/log/response.
  - UI clone: Reset, đặt giờ, mã T1, nhiệm vụ mẫu, tab Kế hoạch, chọn giờ, thẻ xác nhận, đặt L001, Nhật ký/audit, Cài đặt model, Nạp JSON, đổi vai, Phiên mới giữ Brief renter.
  - Báo cáo đầy đủ: `.cursor/B7-REPORT.md`. Handoff Claude: `.cursor/HANDOFF.md`.

- **Sửa `Quận N tối đa`** (21/12, khoảng 20:15, Cursor)
  - `server/src/normalize/money.ts`: đơn vị `toi` không khớp khi đứng trước `da`, nên `"tối đa"` / `"toi da"` không còn bị đọc thành `tỏi`.
  - Test: `money.test.ts` (Quận 3 / Q3 / không dấu / Quận 1 studio), `rules.test.ts` (Quận 3 + 15 triệu, `complete`). `"3 tỏi"`, `"1 tỏi 2"` vẫn là tỷ.
  - Đã kiểm: `npm test` 225/225, `npm run typecheck` sạch. Container 3000 rebuild. Chạy thật: `"tìm căn Quận 3 tối đa 15 triệu"` → Quận 3, 15 triệu, L010/L009; `"Quận 1 tối đa 1 triệu studio"` → 0 căn; `"1 tỏi 2"` vẫn 1,2 tỷ; nhiệm vụ mẫu vẫn hỏi giờ L001.

- **Khớp tên khu vực nói tắt** (21/12, khoảng 20:45, Cursor)
  - `server/src/normalize/text.ts`: thêm `areaMatchKeys()` và `resolveKnownArea()`. Bỏ tiền tố `quận` / `q.` / `tp.` / `thành phố` / `huyện` / `thị xã` để `"Quận Cầu Giấy"` khớp `"Cầu Giấy"`. `"Quận 3"` vẫn chỉ thêm `q3`/`q 3`, không rút thành `"3"`. Ưu tiên trùng đúng chữ.
  - `server/src/nlu/rules.ts`: `areaVariants()` dùng `areaMatchKeys`; wipe cụm dài trước; sau khi đã nhận khu vực thì bỏ chữ tiền tố còn sót (`quan`, `tp`...).
  - `server/src/nlu/normalize.ts`: `areaList()` dùng `resolveKnownArea`, nên model trả `"Cầu Giấy"` cũng gắn được area đã nạp.
  - Test: `rules.test.ts` — nạp tin `area: "Quận Cầu Giấy"`, câu `"tìm căn Cầu Giấy dưới 8 triệu"`; `"Quận Bình Thạnh"` khớp seed `"Bình Thạnh"`; `"tìm căn 3"` không thành Quận 3.
  - Đã kiểm: `npm test` 226/226, `npm run typecheck` sạch. Container 3000 rebuild. Chạy thật: nạp 1 tin `Quận Cầu Giấy` → `"tìm căn Cầu Giấy dưới 8 triệu"` ra CG1, `mode: code`; tên đủ cũng ra CG1. Seed: `"Quận 3 tối đa 15 triệu"` vẫn L010/L009; `"Quận Bình Thạnh"` → Bình Thạnh; `"tìm căn 3 dưới 15 triệu"` hỏi khu vực; nhiệm vụ mẫu vẫn hỏi giờ L001. Đã nạp lại seed 24 tin. Khoá model mất khi restart container.

- **Soát lần cuối với Gemini thật** (21/12, 21:20–22:00, Claude)
  - Bỏ  khỏi compose (code không đọc), sửa giả định 2 trong DECISIONS.
  - Nút "Kiểm tra kết nối" bấm được ngay khi điền đủ ô, chưa cần Lưu (có thay đổi thì lưu rồi kiểm).
  - Lời đồng ý ("ok", "đồng ý nhé", "xác nhận") không gọi model, không bao giờ là xác nhận; đang chờ thì chỉ nhắc câu hỏi kèm nút.
  - Giữ tiêu chí luật đã hiểu khi model sót; thêm từ đệm (tầm, nào, nhất, phép) để bớt gọi model.
  - Một câu đổi từ 2 tiêu chí đã chốt trở lên thì dùng giá trị mới và nói rõ cũ → mới; một mâu thuẫn vẫn hỏi.
  - "Căn thứ N" khi phiên chưa có danh sách: tự tìm theo Brief. Không còn câu trả lời rỗng "Mình chưa có gì để trả lời."
  - Câu chỉ hỏi về một căn không đổi Brief. Hiểu "chục rưỡi". "Đổi sang tầm X" thì đổi (suy ra). Câu giả định khi không hiểu giá trị nói đúng giá trị đang dùng. Nhãn mock chỉ khi chưa có model.
  - Model trả JSON một dòng, bỏ trường rỗng: đầu ra 296 → 107 token cho cùng câu (đo thật, ghi ở ARCHITECTURE mục 5).
  - Đã kiểm: Unknown command: "test"


Did you mean this?
  npm test # Test a package
To see a list of supported npm commands, run:
  npm help 233/233, typecheck sạch, chạy lại bộ 13 câu với .

## Đang dở
- Chưa có.

## Lỗi còn lại / chưa làm (đúng phạm vi bước sau)
- Khi trả lời bằng tham chiếu căn ("đặt lịch xem căn L001" rồi chọn giờ), câu trả lời gọn vẫn kèm một thẻ tin của căn đó (từ bước resolve_ref). Không sai, chỉ hơi thừa.
- Gửi tin thật chỉ ghi vào bảng `sent_messages`; UI chỉ thấy qua audit (`send_message.confirm`), chưa có bảng riêng.
- `docs/sample-log.json` vẫn là bản chạy không model (nhiệm vụ mẫu 0 lần gọi). Số đo thật với Gemini đã ghi ở ARCHITECTURE mục 5; nếu muốn mẫu có lần gọi thật thì chạy lại với khoá và tải lại nhật ký.
- Cache `Understanding` trong phiên (lớp 7 của bảng tiết kiệm token) chưa làm.
- Danh sách từ đệm của bước phủ câu (`STOP` trong `nlu/rules.ts`) có thể còn thiếu hoặc quá rộng: câu lạ vẫn nên được Claude thử thêm. Nếu một từ nội dung bị coi là từ đệm, ý đó lại bị bỏ qua.
- `server/test/app.test.ts` còn `it.each(ROUTES)` cho route 501, nay ROUTES rỗng nên không chạy test nào.
- `time_raw` và `raw` do rules sinh ra ở dạng đã bỏ dấu ("thu 7 nay"); hiển thị cho người dùng thì dùng giá trị đã chuẩn hoá, không dùng raw.
- Gửi tin bị lỗi mạng thì chữ vừa gõ không được giữ lại trong ô nhập.
- Thử bằng curl trên Windows (Git Bash) làm hỏng dấu tiếng Việt trong body; thử API thì dùng `fetch` của Node.

## Ghi chú cho người làm tiếp
- Thêm route mới: xoá dòng tương ứng khỏi `ROUTES` trong `server/src/app.ts` (route còn 501), đăng ký handler trong `server/src/api.ts`.
- Vai/user_id: chỉ đọc `viewer()` trong `state.ts`. Không nhận vai từ request. Tin đăng chỉ lấy qua `repo.ts` (`views`, `viewById`).
- Thêm loại nhiệm vụ con: thêm mẫu vào `T` trong `planner.ts`, nối trong `buildPlan`, viết handler trong `tasks.ts`, phần hiển thị trong `reply.ts`. Validator chạy mỗi lần dựng kế hoạch, sai là ném lỗi.
- Bước cam kết (`book`, `send`) có `needs_confirmation: true`; executor không bao giờ gọi handler của chúng. Chỉ `actions/confirm.ts` thực thi, qua `POST /api/confirmations/:id/confirm`. Hành động mới phải thêm vào bảng tầng trong `actions/policy.ts` (không có là bị từ chối).
- Gọi model: chỉ qua `callModel()` trong `llm/gateway.ts`, truyền `subMeter(ctx.meter, task.budget)` để tính trần lượt và ngân sách subtask; cộng `r.tokens` vào `task.tokens_used`. Test dùng `vi.stubGlobal("fetch", ...)` và `setBackoffForTest`.
- Hiểu câu bằng model chạy trong `turn.ts` TRƯỚC khi dựng kế hoạch (vì goals quyết định kế hoạch); token gán vào S1 sau khi dựng.
- Import trong server phải có đuôi `.ts`. Không dùng enum hay namespace (Node type stripping). Contract import từ `../../shared/contract.ts`.
- Test dùng SQLite trong RAM (`VITEST`); chạy thật dùng `DATA_DIR` (container: `/app/data`) hoặc `DB_PATH`.

## Lệnh
- Dev: `npm run dev:server` (cổng 3000) và `npm run dev:web` (Vite, proxy `/api`).
- Test: `npm test` (hoặc `docker build --target test .`). Typecheck: `npm run typecheck`.
- Docker: `docker compose up --build`.

## Bước tiếp theo
Nộp bài trước 22:50 (link GitHub hoặc zip). Khoá model chỉ nằm trong RAM: restart container thì nhập lại ở tab Cài đặt model.
