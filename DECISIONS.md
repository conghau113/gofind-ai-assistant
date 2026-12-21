# Quyết định và giả định

Ghi ngay lúc chọn. Mỗi mục: quyết định, lý do.

## Phạm vi và hành vi

### Đã xác nhận qua email của Ban tổ chức (21/12/2026, 16:01)

Không còn là giả định.

1. **Lượt xử lý hoàn toàn bằng code** được ghi 0 lần gọi model, 0 token. Nhật ký vẫn có nhiệm vụ đó với `calls` rỗng.
2. **Vai owner** chọn từ các owner có trong dữ liệu đã nạp (`GET /api/owners`), với **phân quyền thật**: vai và `user_id` lưu ở server; `server/src/data/repo.ts` kiểm `owner_id` trên từng tin. Vai hay `user_id` client gửi kèm ở các API khác (query, header, body) đều bị bỏ qua. Owner không có trong dữ liệu bị từ chối. Owner chỉ thấy số đầy đủ trong tin của chính mình.
3. **Một cấu hình model dùng chung** cho cả hệ thống, không cấu hình riêng theo phiên hay theo vai.
4. **Reset** không xoá API Key và không làm rỗng tin đăng: giữ nguyên tin đang có; nếu kho tin đang rỗng thì nạp lại seed. Reset xoá brief, chat, plan, xác nhận, lịch đã đặt và audit; đưa giờ về giờ thật, vai về renter, bỏ mã nhiệm vụ.

### Giả định

1. **Nhật ký token** được giữ khi Reset, có nút xoá riêng (email không trả lời ý này). Lý do: giám khảo reset giữa các bài mà không mất nhật ký.
2. **Base URL cho phép địa chỉ mạng nội bộ** (localhost, LAN, `host.docker.internal`), để dùng được Ollama chạy trên máy giám khảo. Luôn chặn địa chỉ metadata của cloud và link-local (kể cả tên miền phân giải ra các địa chỉ đó), vì đó là nơi có thể lộ thông tin máy chủ. Không có biến môi trường để đổi hành vi này (bản đầu có ghi biến `ALLOW_PRIVATE_BASE_URL` nhưng không làm; đã bỏ khỏi compose cho khớp code).
3. **Phiên mới** tạo `session_id` mới và giữ Search Brief, vì Brief gắn với `user_id`, không gắn với phiên.

### Giả định chọn ở B2 (lõi)

- **Đặt giờ** lưu dạng độ lệch so với giờ thật: đồng hồ vẫn chạy tiếp từ mốc giám khảo đặt, và giữ qua lần khởi động lại. Reset về giờ thật.
- **Vai renter** dùng `user_id = renter-1`, guest dùng `guest`. Vai, user_id, mã nhiệm vụ và phiên hiện tại lưu trong bảng `kv` của SQLite. `session_id` client gửi mà không tồn tại thì dùng phiên hiện tại.
- **Tin chat lưu kèm tin đăng** nhưng khi đọc lại (`/api/state`) thì lấy lại tin qua `repo.ts`, nên luôn che theo vai **hiện tại** (đổi từ owner sang guest không lộ số cũ). Văn bản câu trả lời, nháp và tin nhắn người dùng luôn qua `maskPhones`, kể cả với owner.
- **Số phòng ngủ** lọc bằng đúng số người dùng nói (2PN không gồm 3PN).
- **"tầm 10 triệu"** thành `budget_max = 10 triệu` ở trạng thái inferred, kèm giả định. Nếu ngân sách đã confirmed thì giá trị ước chừng không ghi đè, câu trả lời nói rõ là vẫn giữ giá trị cũ.
- **Mâu thuẫn** áp cho mọi tiêu chí, kể cả khu vực: nói khu vực khác khu vực đã chốt mà không có từ đổi ("đổi", "chuyển", "nâng", "giảm"...) thì giữ giá trị cũ, hỏi lại kèm hai nút. Trong lúc chờ vẫn tìm theo giá trị cũ.
- **"thứ 7 này"** là thứ 7 của tuần hiện tại (tuần bắt đầu thứ 2). Ngày đó đã qua thì không đoán: hỏi lại, nút là cùng thứ tuần sau. "thứ 7" không kèm "này/tuần sau" là lần gần nhất từ hôm nay. "cuối tuần" trả hai ứng viên (T7, CN) để hỏi (B4 đổi: xem mục B4). Giờ không kèm sáng/chiều hiểu theo 24h.
- **Tin trùng**: cách nhau ≤ 150 m, cùng số PN, diện tích lệch ≤ 5%, và cùng SĐT hoặc cùng owner hoặc giá lệch ≤ 10%. Mỗi nhóm hiện một tin đại diện (giá cập nhật mới nhất), các tin còn lại ghi trong `match_notes`.
- **Xếp hạng** chỉ dùng trường có cấu trúc: giá so với ngân sách, quãng đường tới mốc (nếu có), giá cũ bị trừ điểm, diện tích lớn được cộng nhẹ. Không đọc mô tả tin. Mặc định lấy 3 căn khi có so sánh/quãng đường/hành động, 5 căn khi chỉ tìm.
- **Thú nuôi chưa rõ** (`unknown`) không bị loại mà xếp riêng sau danh sách chính, ghi "cần hỏi chủ".
- **Căn mới**: `posted_at` sau mốc `last_checked_at` của user. Mốc cập nhật sau mỗi lượt có bước tìm. Lần đầu (chưa có mốc) thì liệt kê các căn khớp và nói rõ là lần đầu.
- **Kế hoạch đang chờ** (chờ giờ, chờ chọn căn) lưu theo phiên. Bấm nút hoặc trả lời ngắn ("15h", "căn thứ 2") thì dựng lại kế hoạch cùng id, `version + 1`, chỉ áp tiêu chí mới của câu trả lời. Câu khác thì bỏ kế hoạch chờ, lập kế hoạch mới.
- **Lập thẻ xác nhận** để sang B4: ở B2 bước "điền giờ và lập thẻ" chỉ tạo `params`, bước đặt lịch dừng ở `waiting_confirmation`, chưa có `Confirmation` nào.
- **Che SĐT (B2b)**: giữa hai chữ số cho phép tối đa 5 ký tự không phải chữ, không phải số (kể cả gạch dài, `/`, `_`, phẩy, ký tự ẩn); nhận đầu `+84`, `+84 (0)`, `0084`, `84`, `0`. Riêng dấu `:` không tính là dấu ngăn, để giờ dạng `09:00:00+07:00` không bị che nhầm. Đánh đổi: một số viết kiểu `0901:234:567` sẽ không bị che; chọn vậy vì giờ ISO xuất hiện ở mọi tin.
- **Mốc chưa có dữ liệu (B2b)**: hiện đúng chữ người dùng gõ (lấy lại từ câu gốc, giữ dấu và hoa thường), cắt trước "bao xa", "(mất) bao nhiêu", "bao lâu", "mấy km", "mấy phút", "không".
- **Ngày "27 tháng 12" (B2b)**: nhận cả có và không có chữ "ngày". Nếu sau số tháng là đơn vị tiền ("6 tháng 12 triệu") thì không coi là ngày.
### Giả định chọn ở B4 (cổng xác nhận)

- **"cuối tuần (này/sau)"** là khoảng hai ngày T7–CN, không hỏi lại: giả định ghi "Cuối tuần này = 26–27/12, xem lịch cả hai ngày". Khoảng này không lưu vào Brief (Brief chỉ giữ một ngày), chỉ giữ trong kế hoạch đang chờ để lượt chọn giờ vẫn xét đúng hai ngày. Thay quyết định cũ ở B2 ("cuối tuần" trả hai ứng viên để hỏi).
- **Không căn nào có lịch trong ngày xem**: đề xuất ngày gần nhất sau đó còn lịch (căn xếp cao nhất có lịch ngày đó) và nói rõ trong câu trả lời.
- **Sau khi chọn giờ** (chạy tiếp kế hoạch và đã lập thẻ): câu trả lời chỉ nói căn, giờ, nháp đã điền giờ và thẻ; không lặp lại danh sách, không lặp lại các giả định "suy ra".
- **Mốc trong Brief** (được phép thêm `GET /api/places`): hiện tên địa điểm. `PATCH /api/brief/landmark` nhận mã hoặc tên/alias, server đổi thành mã; tên không có trong dữ liệu trả 400. Ô sửa là ô gõ có danh sách gợi ý tên địa điểm đã nạp.
- **Token xác nhận**: 24 byte ngẫu nhiên, hạn **15 phút giờ thật**. Lưu cả token (để tải lại trang vẫn bấm được) và `hash(token, action, params, session, user, phiên bản tin)`. Lúc xác nhận tính lại hash từ params **lưu ở server**, user hiện tại và phiên bản tin hiện tại: đổi bất kỳ thứ gì là token chết. Phiên bản tin = hash dữ liệu gốc của tin, nên nạp lại **y hệt** thì thẻ vẫn dùng được, nạp lại **có thay đổi** thì 409 `listing_reloaded`.
- **Mã lỗi cổng**: 404 không có thẻ; 400 thiếu giờ/thiếu tin nhắn/đổi căn trên thẻ; 409 `wrong_session`, `already_used`, `cancelled`, `expired`, `invalid_token`, `listing_reloaded`, `listing_inactive`, `listing_gone`, `slot_taken`.
- **Sửa thẻ**: đổi được giờ (thẻ đặt lịch, chỉ trong slot còn trống của tin) và nội dung tin (thẻ gửi tin, tối đa 2000 ký tự, che SĐT). Không đổi được căn: muốn căn khác thì yêu cầu thẻ mới.
- **Thẻ đặt lịch** có `message = null`; nháp tin nhắn hiện trong câu trả lời. **Thẻ gửi tin** chỉ lập khi người dùng nói "gửi tin"; "soạn sẵn tin nhắn" chỉ tạo nháp. "Gửi tin" không kèm đặt lịch: chỗ `[giờ xem]` thay bằng "thời gian anh/chị tiện". Gửi tin trong prototype = ghi vào bảng `sent_messages`, không gửi ra ngoài.
- **"ok", "đồng ý", "xác nhận"...** gõ trong chat khi đang có thẻ chờ: không làm gì, nhắc bấm nút trên thẻ.
- **Tài chính/pháp lý** (đặt cọc, chuyển tiền/chuyển khoản/thanh toán, ký hợp đồng): `policy.ts` luôn từ chối, ghi audit `<action>.request: refused`; phần khác trong câu vẫn làm. Hành động không có trong bảng tầng của `policy.ts` cũng bị từ chối (đóng mặc định).
- **Audit** ghi mọi lần thử: `create`, `edit`, `confirm`, `cancel` (kết quả `created/edited/executed/cancelled` hoặc `rejected:<mã>`), và `refused`. Tham số qua `maskPhones`. `at` theo giờ nghiệp vụ, `real_at` theo giờ thật. Reset xoá thẻ, lịch đã đặt, tin đã gửi và audit.
- **Seed** nằm ở `server/src/data/seed.json` (không để ở `data/` vì thư mục đó là volume của container, sẽ che mất file). Tin chèn chỉ dẫn L006 được đặt giá không rẻ nhất, để kết quả xếp hạng không trông như chỉ dẫn có tác dụng.

### Giả định chọn ở B5 (gateway model)

- **Khi nào gọi model**: khi `rules.ts` không nhận ra ý định nào, hoặc còn cụm chưa giải thích (`complete = false`). Luật chỉ `complete` khi mọi phần của câu đã khớp mẫu đã biết hoặc là từ đệm. Câu rules phủ hết thì 0 token, kể cả đã có khoá. Hết cách (lỗi, hết ngân sách) thì dùng kết quả rules và câu trả lời mở đầu bằng "Không dùng được model (...), mình đọc câu bằng luật...". Chưa có khoá mà còn sót ý: vẫn làm phần luật đọc được, mở đầu bằng "Mình chưa hiểu hết câu (còn: ...)". Câu tài chính/pháp lý không gọi model chỉ vì sót chữ: cổng policy vẫn từ chối.
- **Nhãn chế độ trên tin trả lời**: `llm` nếu lượt đó dùng kết quả model; `mock` nếu rules không hiểu và chưa có khoá; còn lại `code`.
- **Chế độ llm** cần đủ base URL, model và khoá. Ollama không cần khoá thật: nhập chuỗi bất kỳ.
- **Khoá che** dạng `sk-…abcd` (3 ký tự đầu, 4 ký tự cuối) khi dài ≥ 12 ký tự, ngắn hơn thì `••••`. Toàn bộ cấu hình (cả base URL, model) chỉ ở RAM; tắt server là mất. Reset giữ cấu hình và nhật ký token.
- **Base URL bị từ chối**: không phải http/https, có user:pass, có query/#, host metadata (`169.254.0.0/16`, `metadata.google.internal`, `100.100.100.200`, `fd00:ec2::254`, IPv6 link-local, IPv4-mapped 169.254). Tên miền phân giải ra các địa chỉ đó cũng bị chặn lúc gọi. Localhost và `host.docker.internal` được phép (cho Ollama).
- **Retry**: 429/503 tối đa 2 lần, chờ 0,6 s rồi 1,8 s. JSON sai khung gọi lại 1 lần kèm lỗi ngắn. 400: đoán tham số bị từ chối từ nội dung lỗi (không ghi, không trả ra): `max_completion_tokens` → đổi tên; `max_tokens`, `temperature` → bỏ; không nêu tên thì bỏ `response_format`. Nhớ theo base URL + model trong RAM. Lỗi mạng, timeout, redirect, 401/403/404 không gọi lại. Trần 3 lần mỗi lượt (đếm chung mọi nhiệm vụ con), hạn 30 s mỗi lượt, mỗi lần 12 s.
- **Ngân sách**: S1 (hiểu câu) 1 800 vào / 400 ra / 3 lần; bước trả lời về một căn 900 / 150 / 1 lần. Đã dùng ≥ 80% thì không gọi lại.
- **Token**: lấy `usage.prompt_tokens`, `completion_tokens`, `prompt_tokens_details.cached_tokens`. Không có usage nhưng provider đã trả lời: ước lượng 3 ký tự/token, ghi `estimated`. Lỗi HTTP hay lỗi mạng: ghi 0, `estimated`, kèm `note`.
- **CallLog thêm trường** `task_id`, `model`, `provider_host`, `at`, `note`. `turn` là số lượt chat trong nhiệm vụ (bắt đầu 1); kiểm tra kết nối là `turn: 0`. Chưa đặt mã nhiệm vụ thì `unassigned`.
- **EvalLog**: mỗi nhiệm vụ có `plan` và `subtasks` của lượt cuối; thêm `turns` (từng lượt: thời gian, plan id, version, token), `by_agent`, `by_turn`. `duration_ms` là tổng thời gian xử lý các lượt. `run_id` sinh một lần, đổi khi xoá nhật ký.
- **Hỏi về một căn**: trả bằng trường dữ liệu nếu có (giá, PN, diện tích, thú nuôi, địa chỉ, lịch). Không có thì mới gọi model với đúng căn đó; câu trả lời ghi "(model đọc mô tả tin, nên kiểm lại với chủ nhà)".

### Giả định chọn ở B6 (giao diện còn lại, tài liệu)

- **Nạp JSON** đọc file ngay trong trình duyệt, chỉ kiểm file là JSON và có mảng `listings`; kiểm từng tin là việc của server. Kết quả hiện ngay trong hộp thoại, gồm từng tin bị bỏ qua (vị trí, id, lý do).
- **Bảng "Theo lượt"** hiện mọi lượt của nhiệm vụ, kể cả lượt do code xử lý (0 lần gọi), lấy từ `turns` của `/api/logs`.
- **Test bằng Docker**: thêm stage `test` trong `Dockerfile` (`docker build --target test .`). Ảnh chạy đã bỏ devDependencies nên không chạy test được; compose chỉ build stage cuối.
- **`docs/sample-log.json`** là nhật ký tải từ app khi chạy nhiệm vụ mẫu **chưa cấu hình model**: luật hiểu trọn câu nên 0 lần gọi. Không dùng provider giả để làm mẫu, vì số token giả sẽ gây hiểu nhầm.

### Giả định sau khi sửa phủ câu (21/12, tối)

- **Phủ câu**: sau khi luật rút goal và tiêu chí, phần chữ còn lại (không phải từ đệm) làm `complete = false`. Không hard-code hai câu thử; giám khảo đổi câu vẫn đi qua cùng một bước kiểm.
- **Tiền viết bằng chữ**: code nhận "chục củ", "mười triệu", "mười lăm triệu", "hai củ rưỡi". Model vẫn chỉ trả chuỗi gốc; `money.ts` chuẩn hoá. "mười triệu" trước đây test cố ý trả null; nay hiểu là 10 triệu vì người dùng và model đều có thể trả cụm này.

### Giả định sau khi sửa `tối đa` (21/12, tối)

- **`toi` không phải đơn vị tỷ khi đứng trước `da`**. "Quận 3 tối đa 15 triệu" / "Q3 toi da 15 trieu" lấy 15 triệu, giữ khu vực. "3 tỏi", "3 toi", "1 tỏi 2" vẫn là tỷ. Không hard-code tên quận.

### Giả định sau khi khớp khu vực nói tắt (21/12, tối)

- **Khu vực lấy từ dữ liệu đã nạp, không hard-code tên quận.** `"Quận Cầu Giấy"` trong tin khớp câu `"Cầu Giấy"` và ngược lại `"Bình Thạnh"` khớp `"Quận Bình Thạnh"`. Bỏ tiền tố `quận`/`q.`/`tp.`/`thành phố`/`huyện`/`thị xã` chỉ khi phần còn lại không phải số đứng một mình: `"Quận 3"` không thành `"3"`. Trùng đúng chữ được ưu tiên. Luật và bước chuẩn hoá model dùng chung `areaMatchKeys` / `resolveKnownArea`.

### Giả định sau khi thử model thật (21/12, tối)

- **Kiểm tra kết nối hiện lý do của provider**, chỉ riêng lần này. Prompt kiểm tra chỉ là "ping", không có dữ liệu người dùng. Chỉ lấy `error.message` (dạng object hoặc mảng như Gemini); che khoá, mọi chuỗi chữ+số liền từ 16 ký tự, và SĐT; cắt 300 ký tự. Lỗi trong lượt chat vẫn chỉ hiện câu do code soạn theo mã HTTP. Lý do: lỗi 404 của Gemini ("model không còn mở cho người dùng mới, dùng model X") trước đây chỉ hiện "sai base URL hoặc tên model", người cài không biết phải sửa gì.
- **Tab Cài đặt model**: kết quả kiểm tra giữ ở App (chuyển tab không mất) và chỉ còn hiệu lực khi base URL và model chưa đổi. "Lưu và kiểm tra" tự kiểm khi đã có khoá. Nút điền nhanh base URL cho OpenAI, Gemini, Ollama (Docker) chỉ điền ô, không lưu.

### Giả định chọn khi soát lần cuối với model thật (21/12, 21:30–22:10)

- **Nhiều mâu thuẫn trong một câu = yêu cầu tìm mới.** Một câu nói giá trị khác cho từ 2 tiêu chí đã chốt trở lên thì dùng giá trị mới và nêu "cũ → mới" thành giả định (sửa được ở Search Brief). Chỉ một tiêu chí mâu thuẫn thì vẫn hỏi lại, nêu cả hai giá trị (yêu cầu của đề với ngân sách). Lý do: chạy thật thấy hỏi dồn từng mâu thuẫn bắt người dùng bấm 3–4 lượt, trong lúc đó vẫn tìm theo nhu cầu cũ và ra 0 căn.
- **"Đổi sang tầm X"** (op=change, giá trị ước chừng) thì đổi và ghi là suy ra. Câu có "đổi sang / chuyển sang / đổi thành" thì code coi mọi tiêu chí trong câu là op=change, không phụ thuộc model gắn nhãn (chạy thật thấy model lúc gắn change, lúc gắn set cho cùng câu). "Tầm X" đứng một mình vẫn không ghi đè giá trị đã chốt.
- **"chục" / "chục rưỡi"** không kèm đơn vị khi nói về tiền là 10 / 15 triệu (cách nói giá thuê quen thuộc).
- **Câu chỉ hỏi về một căn** ("căn thứ 2 có nuôi chó được không") không đổi Brief, kể cả khi luật hoặc model trích ra tiêu chí.
- **"Căn thứ N" khi phiên chưa hiện danh sách nào**: tự tìm theo Brief đã lưu (code, 0 token) rồi lấy căn thứ N, và nói rõ đã làm vậy.
- **Câu chỉ có lời đồng ý** ("ok", "đồng ý", "xác nhận", "được rồi"): không gọi model, không bao giờ là xác nhận. Đang chờ trả lời thì nhắc lại câu hỏi kèm nút; đang có thẻ thì nhắc bấm Xác nhận trên thẻ.
- **Model sót tiêu chí luật đã hiểu chắc**: giữ tiêu chí của luật cho key model không nhắc tới; goals hợp lại.
- **Đầu ra model một dòng**, bỏ trường null/rỗng và `op`/`certainty` mặc định; code điền lại trước khi kiểm bằng Zod.
- **Nút "Kiểm tra kết nối"** bấm được ngay khi đã điền đủ ô (chưa cần bấm Lưu): có thay đổi chưa lưu thì lưu rồi kiểm. Không đổi API trong contract.

## Kỹ thuật

4. **Server chạy TypeScript trực tiếp** bằng type stripping có sẵn của Node (Node 24 trong container, máy dev dùng Node 22.19 cũng chạy được), không có bước build cho server. Import dùng đuôi `.ts`; tsconfig bật `erasableSyntaxOnly` để không dùng cú pháp Node không bỏ được (enum, namespace…). Lý do: ít công cụ hơn, image build nhanh hơn.
5. **Docker hai stage** trên `node:24-slim` (Debian). Stage build cài `python3 make g++` phòng khi `better-sqlite3` không có bản dựng sẵn, rồi `npm prune --omit=dev`. Stage chạy dùng user `node`, dữ liệu SQLite ở volume `gofind-data` mount vào `/app/data`. Lần build đầu trên máy dev mất 308 giây, đã tính thời gian kéo image.
6. **shadcn/ui** cài bằng CLI chính thức (4.24, preset Nova, base Radix). CLI này dùng gói `cn` thay cho `clsx` + `tailwind-merge`; giữ nguyên như CLI sinh ra.
7. Route API chưa làm trả **501** `{ error: { code: "not_implemented", message } }`. API không tồn tại trả 404 cùng dạng. Lỗi không xử lý trả 500 chung chung, không kèm chi tiết, để tránh lộ dữ liệu nhạy cảm.
8. Các đường dẫn không phải `/api/*` trả `index.html` của bản build web (SPA fallback).
9. **Giao diện (B3)**: `session_id` giữ ở localStorage (không phải bí mật, chỉ để tải lại trang vẫn đúng phiên; server vẫn tự chọn phiên hiện tại nếu id sai). Frontend chỉ import *kiểu* từ `shared/contract.ts`, không kiểm Zod ở client: backend đã kiểm. Ô sửa giá trong Search Brief nhập theo **triệu** (gõ `10` = 10.000.000), khu vực ngăn bằng dấu phẩy, mốc nhập bằng mã địa điểm (B4 đổi: chọn/gõ tên, xem mục B4). Nút Reset bấm hai lần (không dùng hộp thoại của trình duyệt). Nút bấm nhanh chỉ bấm được ở tin trả lời cuối cùng, tránh bấm lại câu hỏi cũ.

## Khai báo dùng AI

- Claude lập kế hoạch các bước (`docs/steps/`), Claude Code viết code và tài liệu theo từng bước, tác giả duyệt và chịu trách nhiệm về mọi dòng code nộp.
- Cursor (Grok) kiểm tra B6, sửa lỗi luật hiểu một phần câu rồi bỏ sót ý, ghi chú ở `.cursor/HANDOFF.md` để Claude soát lại.
- Cursor (Grok) chạy B7 nghiệm thu trên clone sạch, không sửa code sản phẩm. Báo cáo ở `.cursor/B7-REPORT.md`.
- Cursor (Grok) sửa `"Quận N tối đa"` bị đọc thành tỷ, rồi khớp tên khu vực nói tắt với `area` đã nạp. Ghi chú soát: `.cursor/HANDOFF.md`.
- Claude Code soát lần cuối với model thật (Gemini `gemini-3.5-flash-lite`, khoá của tác giả nạp bằng script vào RAM, không vào file hay log): chạy bộ câu thử, sửa các lỗi ghi ở mục "Giả định chọn khi soát lần cuối", quét khoá trong repo, lịch sử git, log và DB (không thấy).

## Phần còn thiếu (theo ưu tiên)

1. Cache `Understanding` trong phiên chưa làm.
2. Các lỗi nhỏ còn lại ghi ở `PROGRESS.md` (gửi tin chỉ thấy qua audit, sample-log 0 lần gọi, ROUTES test rỗng, ô nhập mất chữ khi lỗi mạng).
