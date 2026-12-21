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

## Đang dở
- Chưa có.

## Lỗi còn lại / chưa làm (đúng phạm vi bước sau)
- Khi trả lời bằng tham chiếu căn ("đặt lịch xem căn L001" rồi chọn giờ), câu trả lời gọn vẫn kèm một thẻ tin của căn đó (từ bước resolve_ref). Không sai, chỉ hơi thừa.
- Gửi tin thật chỉ ghi vào bảng `sent_messages`; chưa có chỗ xem trong UI (B6 có thể hiện cùng audit).
- Tab Nhật ký chưa hiện audit (`GET /api/audit` đã có) → B6.
- Chưa có cấu hình model: `AppState.settings` cố định `mode: "mock"`; test Reset chưa kiểm "khoá còn" (đã để TODO trong `server/test/api.test.ts`). → B5.
- `time_raw` và `raw` do rules sinh ra ở dạng đã bỏ dấu ("thu 7 nay"); hiển thị cho người dùng thì dùng giá trị đã chuẩn hoá, không dùng raw.
- (Thấy khi thử B3, thuộc backend) Ở phiên mới, nếu lượt trước là "Có căn nào mới không?" và không có căn mới, câu "đặt lịch xem căn đầu tiên thứ 7 này" trả "Mình chưa có danh sách căn nào để chọn" thay vì dùng kết quả tìm theo Brief. Gõ kèm yêu cầu tìm thì chạy đúng. Chưa sửa (ngoài phạm vi B3).
- Gửi tin bị lỗi mạng thì chữ vừa gõ không được giữ lại trong ô nhập.
- Chưa chạy lại `docker compose up --build` sau B2 (B2 không đổi Dockerfile; seed nằm trong `server/src` nên `COPY . .` đã gồm).

## Ghi chú cho người làm tiếp
- Thêm route mới: xoá dòng tương ứng khỏi `ROUTES` trong `server/src/app.ts` (route còn 501), đăng ký handler trong `server/src/api.ts`.
- Vai/user_id: chỉ đọc `viewer()` trong `state.ts`. Không nhận vai từ request. Tin đăng chỉ lấy qua `repo.ts` (`views`, `viewById`).
- Thêm loại nhiệm vụ con: thêm mẫu vào `T` trong `planner.ts`, nối trong `buildPlan`, viết handler trong `tasks.ts`, phần hiển thị trong `reply.ts`. Validator chạy mỗi lần dựng kế hoạch, sai là ném lỗi.
- Bước cam kết (`book`, `send`) có `needs_confirmation: true`; executor không bao giờ gọi handler của chúng. Chỉ `actions/confirm.ts` thực thi, qua `POST /api/confirmations/:id/confirm`. Hành động mới phải thêm vào bảng tầng trong `actions/policy.ts` (không có là bị từ chối).
- B5: gọi model trong handler `understand` khi `parseRules(...).complete === false`; tokens ghi vào `tokens_used` của S1.
- Import trong server phải có đuôi `.ts`. Không dùng enum hay namespace (Node type stripping). Contract import từ `../../shared/contract.ts`.
- Test dùng SQLite trong RAM (`VITEST`); chạy thật dùng `DATA_DIR` (container: `/app/data`) hoặc `DB_PATH`.

## Lệnh
- Dev: `npm run dev:server` (cổng 3000) và `npm run dev:web` (Vite, proxy `/api`).
- Test: `npm test`. Typecheck: `npm run typecheck`.
- Docker: `docker compose up --build`.

## Bước tiếp theo
`docs/steps/B5-model.md`
