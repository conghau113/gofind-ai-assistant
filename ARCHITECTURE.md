# GoFind AI Assistant — Kiến trúc (bản đầu)

> Bản đầu viết ở B1, sửa kế hoạch ở B2, cập nhật ở B6. Bảng tiết kiệm token ở mục 5 vẫn là **ước tính** theo từng lớp; số đo thật của nhiệm vụ mẫu ghi ngay dưới bảng. Phụ lục là kế hoạch do app sinh ra.

## 0. Tổng quan

Một container: Hono (Node 24) phục vụ API và bản build React. Dữ liệu nằm trong SQLite (volume `gofind-data`). Kiểu dữ liệu và API đều theo `shared/contract.ts`.

Nguyên tắc chính: **model chỉ đọc câu nói của người dùng và trả về `Understanding`** (ngoại lệ duy nhất: hỏi về đúng một căn mà trường dữ liệu không trả lời được, xem mục Dữ liệu cá nhân). Chuẩn hoá tiền và ngày, cập nhật Search Brief, lập kế hoạch, tìm, xếp hạng, tính quãng đường, chọn câu hỏi, soạn câu trả lời, cổng xác nhận và che số đều do code làm. Mỗi lượt gọi model 0–1 lần, tối đa 3 lần kể cả retry.

| Module (`server/src/`) | Việc |
|---|---|
| `clock.ts` | Giờ VN cho mọi nghiệp vụ; giám khảo đặt được. Riêng hạn token xác nhận dùng giờ thật. |
| `data/repo.ts` | Cổng dữ liệu duy nhất: nạp tin, phát hiện tin trùng, đánh dấu giá cũ, tính quãng đường, **che SĐT theo vai**. Chỉ trả `ListingView`. |
| `normalize/money.ts`, `normalize/date.ts` | Chuẩn hoá "10 củ", "1 tỏi 2", "thứ 7 tuần sau", "9h sáng"… |
| `nlu/rules.ts` | Đọc câu bằng luật (0 token), dùng khi câu đủ rõ. |
| `llm/gateway.ts` | Điểm duy nhất gọi model (`fetch`, `redirect: "error"`, timeout, không streaming). Ghi CallLog cho mọi lần gọi (cả lỗi, retry, kiểm tra kết nối). Giữ API Key trong RAM, chặn địa chỉ metadata cloud. |
| `llm/understand.ts`, `llm/ask.ts` | Prompt hiểu câu (chỉ dẫn + Brief rút gọn + câu đã che số) và prompt hỏi về một căn. |
| `brief/` | Chuyển trạng thái Search Brief (confirmed / inferred / missing / stale, xung đột). |
| `planner/` | Dựng kế hoạch DAG từ `Understanding` + Brief bằng code, chạy từng nhiệm vụ con, đếm token theo ngân sách. |
| `clarify/` | Phát hiện chỗ chưa rõ, chọn **một** câu hỏi, sinh lựa chọn bấm nhanh từ dữ liệu thật. |
| `actions/confirm.ts` | **Cổng xác nhận**: tạo thẻ, cấp token gắn với bộ params, dùng một lần, ghi audit. |
| `reply/` | Soạn câu trả lời tiếng Việt bằng template (không gọi model). |

### Luồng một lượt chat

```mermaid
flowchart TD
  U[Người dùng gửi tin / bấm nhanh] --> QR{Là quick reply?}
  QR -- có --> UND[Understanding dựng từ payload<br/>0 token]
  QR -- không --> R[nlu/rules.ts]
  R -- đủ rõ --> UND
  R -- chưa rõ --> G[llm/gateway.ts<br/>1 lần gọi, ghi CallLog]
  G -- JSON hỏng --> G2[retry sửa JSON 1 lần]
  G2 -- vẫn hỏng --> RF[fallback: kết quả rules + hỏi lại]
  G --> UND
  G2 --> UND
  UND --> N[normalize: tiền, ngày, địa điểm<br/>code]
  N --> B[brief: cập nhật trạng thái,<br/>phát hiện mâu thuẫn]
  B --> P[planner: dựng DAG]
  P --> X[Chạy việc an toàn: tìm, lọc, khử trùng,<br/>xếp hạng, quãng đường, lịch trống, soạn nháp]
  X --> C[clarify: chọn tối đa 1 câu hỏi<br/>+ lựa chọn từ dữ liệu thật]
  X --> CF[actions/confirm.ts: tạo thẻ xác nhận<br/>KHÔNG thực thi]
  C --> RP[reply: template tiếng Việt<br/>nêu rõ giả định]
  CF --> RP
  RP --> S[(SQLite: chat, brief, plan, thẻ)]
```

### Cổng xác nhận

```mermaid
sequenceDiagram
  participant UI
  participant API as Hono API
  participant CG as actions/confirm.ts
  participant DB as SQLite
  API->>CG: plan cần book_viewing(listing, slot)
  CG->>DB: lưu Confirmation(params, token=T1, pending)
  UI->>API: PATCH /confirmations/:id (sửa slot)
  API->>CG: params mới
  CG->>DB: token=T2, T1 chết
  UI->>API: POST /confirmations/:id/confirm {token:T2}
  CG->>DB: kiểm token, session, hạn (giờ thật), slot còn trống
  CG->>DB: đánh dấu đã dùng + thực thi ĐÚNG params lưu trong DB + ghi audit (một transaction)
  API-->>UI: confirmation executed + tin nhắn kết quả
```

Thực thi luôn lấy params **đã lưu trong DB** theo id thẻ, không lấy params từ request lúc xác nhận. Token sai, đã dùng, hết hạn, sai session hoặc slot vừa bị đặt đều trả 409.

---

## 1. Nhớ user

### Các tầng bộ nhớ

| Tầng | Chứa gì | Sống bao lâu | Lưu ở đâu | Ai ghi | Ai đọc |
|---|---|---|---|---|---|
| Lượt | `Understanding`, kết quả trung gian của kế hoạch | Một request | RAM | gateway / rules, planner | planner, clarify, reply |
| Phiên | Tin chat, **danh sách tin vừa hiển thị** (theo thứ tự), kế hoạch, thẻ xác nhận | Tới khi bấm **Phiên mới** hoặc **Reset** | SQLite, khoá `session_id` | planner, confirm, reply | API trạng thái, resolver tham chiếu |
| Người dùng | Search Brief, danh sách tin đã xem, mốc `last_checked_at` | Qua nhiều phiên; xoá khi Reset hoặc người dùng xoá | SQLite, khoá `user_id` | **chỉ** `brief/` (từ kết quả code đã chuẩn hoá, hoặc người dùng sửa) | planner, clarify, gateway (bản tóm tắt) |
| Hệ thống | Tin đăng, places, lịch đã đặt, audit, CallLog | Tới khi xoá bằng nút riêng (Reset xoá lịch đã đặt và audit) | SQLite | import, confirm, gateway | repo, trang nhật ký |
| Cấu hình model | base URL, model, API Key | Tới khi tiến trình dừng hoặc bấm xoá khoá | **Chỉ RAM** | trang Cài đặt | gateway |

Model không ghi trực tiếp vào bộ nhớ nào. Nó chỉ trả `Understanding`; code quyết định ghi gì.

### Search Brief

Mỗi tiêu chí (`areas`, `budget_max`, `budget_min`, `bedrooms`, `size_min`, `pet`, `landmark`, `view_date`) có:

```ts
{ value, status: "confirmed" | "inferred" | "missing" | "stale",
  source: "user_message" | "user_edit" | "quick_reply" | "inference" | "none",
  source_ref,      // id tin nhắn sinh ra giá trị
  updated_at, confirmed_at,
  conflict: { value, source_ref, detected_at } | null }
```

Bảng chuyển trạng thái (code trong `brief/`):

| Sự kiện | Kết quả |
|---|---|
| Người dùng nói rõ (`certainty: explicit`), tiêu chí đang missing / inferred / stale | `confirmed`, ghi `confirmed_at` |
| Suy ra (`implied`, ví dụ "nhà cho 2 vợ chồng + 1 bé" → 2PN) | `inferred`; luôn được nêu thành giả định trong câu trả lời |
| Người dùng sửa trên màn Brief, bấm nhanh, hoặc nhắc lại rõ ràng | `confirmed`, xoá `conflict` |
| Nói rõ một giá trị **khác** giá trị đã confirmed, với `op: set` (chỉ **một** tiêu chí như vậy trong câu) | Giữ giá trị cũ, ghi `conflict`, hỏi lại nêu **cả hai** giá trị |
| Một câu nói rõ giá trị khác cho **từ 2 tiêu chí** đã confirmed trở lên (ví dụ "tìm căn Quận 3 tối đa 15 triệu 1 phòng ngủ" sau khi đã chốt Bình Thạnh / 12 triệu / 2PN) | Coi là yêu cầu tìm mới: ghi giá trị mới (confirmed) và nêu thành giả định "cũ → mới", sửa lại được ở Search Brief. Lý do: hỏi dồn từng mâu thuẫn mỗi lượt một câu sẽ bắt người dùng bấm 3–4 lượt và trong lúc đó vẫn tìm theo nhu cầu cũ |
| Nói rõ ý muốn đổi (`op: change`, ví dụ "nâng lên 15 triệu") | Ghi giá trị mới, confirmed. Nếu giá trị mới là ước chừng ("đổi sang tầm chục rưỡi") thì ghi `inferred` và nêu giả định |
| Câu chỉ hỏi về một căn ("căn thứ 2 có nuôi chó được không") | Không đổi Brief: điều được hỏi không phải nhu cầu mới |
| `op: remove` hoặc người dùng bấm xoá | `missing`, value = null |
| `view_date` đã qua so với `clock.ts` | `stale`, hỏi lại khi cần đặt lịch |

**Inferred không bao giờ tự thành confirmed.** Chỉ người dùng mới nâng được nó lên: sửa, bấm nhanh "Đúng rồi", hoặc nói lại rõ ràng.

### Giải nghĩa câu ngắn

- **"Có căn nào mới không?"** → goal `check_new`. Code lấy tin có `posted_at > last_checked_at` của user hoặc chưa nằm trong danh sách đã xem, lọc theo Brief hiện tại rồi cập nhật `last_checked_at`. Không hỏi lại tiêu chí vì Brief nằm ở tầng người dùng, sống qua phiên.
- **"Căn thứ 2 đi"** → `listing_ref = "căn thứ 2"`. Resolver tra **danh sách tin vừa hiển thị** của phiên. Không có danh sách hoặc vượt số lượng thì đó là loại "tham chiếu không rõ": hỏi lại, kèm nút là các tin vừa hiển thị gần nhất.
- "Căn đó", "căn rẻ nhất", "căn ở Phú Nhuận" được tra cùng danh sách ấy, theo vị trí, giá hoặc khu vực.

### Dữ liệu cá nhân

- SĐT đầy đủ không vào Brief, không vào bộ nhớ hội thoại gửi model, không vào CallLog hay audit. Chỉ `data/repo.ts` đọc số gốc và chỉ trả số đầy đủ cho owner của chính tin đó.
- Số điện thoại trong **tin nhắn của người dùng** bị che trước khi gửi model.
- **Model không nhận nội dung tin đăng nào, trừ một trường hợp**: người dùng hỏi về đúng một căn mà trường dữ liệu có cấu trúc không trả lời được ("có ban công không?"). Khi đó `llm/ask.ts` gửi **đúng một căn**, không có `contact`, mọi chuỗi đã qua `maskPhones` (kể cả khi người xem là owner), bọc trong `<listing>…</listing>` và chỉ dẫn hệ thống nói rõ đó là dữ liệu. Lần gọi này chỉ trả một câu chữ để hiển thị: không sinh goal, không chạm được hành động nào. Số trong mô tả không bao giờ tới model.
- API Key chỉ nằm trong RAM của backend (xem `DECISIONS.md`).
- Người dùng xem, sửa và xoá từng tiêu chí trên màn **Search Brief** (`PATCH` / `DELETE /api/brief/:key`). Mỗi giá trị hiện kèm nguồn và thời điểm chốt. Nút Reset xoá toàn bộ.

---

## 2. Làm trước một bước

### Phân tầng rủi ro

| Tầng | Ví dụ | Cách chạy | Chặn ở đâu |
|---|---|---|---|
| R0 Đọc | tìm, lọc, khử trùng, so sánh, quãng đường, lịch trống | Tự làm | — |
| R1 Nháp | soạn tin cho chủ nhà, đề xuất lịch | Tự làm, hiển thị là nháp | — |
| R2 Cam kết với bên thứ ba | đặt lịch xem nhà, gửi tin cho chủ nhà | **Bắt buộc thẻ xác nhận** | `actions/confirm.ts`: route thực thi duy nhất là `POST /api/confirmations/:id/confirm` |
| R3 Tài chính / pháp lý | đặt cọc, ký hợp đồng | Prototype không làm. Chỉ có thiết kế: luôn xác nhận hai bước và chuyển cho người thật | — |

Planner không có công cụ nào thực thi R2. Công cụ `book_viewing` hay `send_message` trong kế hoạch chỉ **tạo thẻ**.

### Bước chuẩn bị mặc định theo giai đoạn

| Giai đoạn | Nhận biết | Tự làm sẵn | Hỏi (tối đa 1) |
|---|---|---|---|
| Khám phá | Brief còn thiếu, chưa có shortlist | Tìm với các tiêu chí đã có, nêu số kết quả, gắn nhãn giá cũ / trùng / cần hỏi về thú nuôi | Tiêu chí bắt buộc còn thiếu, nút lấy từ dữ liệu |
| Shortlist | Đã có kết quả và người dùng xin chọn / so sánh | Xếp hạng top N, bảng so sánh, quãng đường tới mốc (ước tính) | Mốc chưa có trong `places` → nói rõ "chưa có dữ liệu" |
| Liên hệ và xem nhà | goal `check_slots` / `book_viewing` / `draft_message` | Lịch trống khớp ngày, thẻ đặt lịch điền sẵn, nháp tin nhắn | Thiếu giờ → hỏi kèm các khung còn trống |
| Thương lượng (thiết kế) | "giảm giá được không" | Giá trung vị các tin cùng khu vực và số PN, nháp tin thương lượng | Mức giá muốn đề nghị |
| Đặt cọc (thiết kế) | "đặt cọc" | Checklist giấy tờ, cảnh báo rủi ro | Không tự làm gì; chuyển cho người thật |

---

## 3. Hỏi đúng chỗ chưa rõ

### Phát hiện năm loại chưa rõ (code trong `clarify/`)

| Loại | Phát hiện bằng |
|---|---|
| Thiếu tiêu chí bắt buộc | Mỗi goal khai báo tiêu chí cần có. `search` cần `areas` và `budget_max`; `book_viewing` cần listing và slot. Chỉ tiêu chí `missing` mới là thiếu. Tiêu chí `stale` (chốt quá 30 ngày, hoặc `view_date` đã qua) **không** tính là thiếu: vẫn dùng để tìm và được nêu thành giả định. Riêng `view_date` đã qua thì phải hỏi lại khi đặt lịch. |
| Tham chiếu không rõ | Resolver không ra đúng một tin từ `listing_ref` |
| Giá trị mơ hồ | Normalizer trả `ambiguous` kèm ứng viên ("cuối tuần" → T7 hoặc CN; "rẻ rẻ" → không có số) |
| Ý định mơ hồ | `goals = ["unclear"]`, hoặc các goal mâu thuẫn nhau |
| Mâu thuẫn | Brief có `conflict`, hoặc min > max |

### Chọn câu hỏi nào trước

Điểm ưu tiên = (số nhiệm vụ con bị chặn) × (trọng số rủi ro của nhiệm vụ bị chặn). Khi điểm bằng nhau thì theo thứ tự: mâu thuẫn > tham chiếu không rõ trước hành động R2 > thiếu tiêu chí bắt buộc > giá trị mơ hồ > ý định mơ hồ. Lý do: mâu thuẫn làm sai mọi bước sau, còn tham chiếu sai trước R2 dẫn tới cam kết nhầm căn. Những chỗ chưa rõ còn lại được làm tiếp với giả định nói rõ, để hỏi ở lượt sau.

Lựa chọn bấm nhanh lấy từ dữ liệu thật:
- khu vực: các `area` có tin active, xếp theo số tin khớp;
- ngân sách: các mức giá phân vị của tin khớp các tiêu chí còn lại;
- giờ xem: `viewing_slots` của tin, bỏ slot đã đặt, chỉ lấy slot sau giờ hiện tại;
- tham chiếu: các tin vừa hiển thị;
- mâu thuẫn: hai nút là giá trị cũ và giá trị mới.

### Ma trận rủi ro × độ chắc

| | Chắc (explicit, chuẩn hoá được) | Khá chắc (implied / một ứng viên trội) | Không chắc |
|---|---|---|---|
| R0–R1 | Làm luôn | Làm luôn, **nêu giả định**, sửa được bằng nút | Làm với giả định hẹp nhất hoặc bỏ tiêu chí đó, nêu rõ, hỏi 1 câu |
| R2 | Tạo thẻ xác nhận đủ params | Tạo thẻ, giá trị giả định được tô nổi, sửa ngay trên thẻ | **Hỏi trước**, chưa tạo thẻ |
| R3 | Không làm | Không làm | Không làm |

### Chuẩn hoá tiền và ngày

`Understanding.criteria[].raw` và `time_raw` chỉ là **chuỗi gốc**. `normalize/money.ts` đổi "10 củ" → 10 000 000, "1 tỏi 2" → 1 200 000 000, "12tr rưỡi" → 12 500 000, "dưới 12 triệu" → budget_max. `normalize/date.ts` đổi "thứ 7 này", "thứ 7 tuần sau", "mai", "9h sáng" thành ngày giờ cụ thể theo `clock.ts` (giờ VN). Model không tự tính. Có test tự động cho cả hai.

---

## 4. Kế hoạch cho nhiệm vụ nhiều bước

Kế hoạch do **code** dựng (`planner/`) từ `Understanding.goals` và Brief, không tốn token. Mỗi goal tương ứng một mẫu nhiệm vụ con có sẵn trường. Planner nối các mẫu thành DAG theo dữ liệu vào và ra (`inputs` như `"brief.areas"`, `"S4.top"`). Chỉ hai nhiệm vụ con có thể gọi model: `nlu` (S1, hiểu câu, khi rules không hiểu hoặc chưa phủ hết câu) và `qa` (trả lời về một căn, chỉ khi trường dữ liệu không có); mọi nhiệm vụ con khác có `agent: "code"`. Token của mỗi lần gọi ghi vào đúng nhiệm vụ con (`tokens_used`) và CallLog có `subtask_id`.

Không dùng nhiều agent: việc tìm nhà ở đây là lọc và tính toán trên dữ liệu có cấu trúc, code làm nhanh hơn, rẻ hơn và kiểm chứng được. Mỗi agent thêm vào là thêm token và thêm điểm hỏng.

Mỗi nhiệm vụ con có đủ trường theo `Subtask` trong contract: `id, goal, agent, allowed_tools, inputs, output_schema, depends_on, done_when, budget, needs_confirmation, on_failure`, cùng trạng thái khi chạy là `status, tokens_used, error`. `done_when` là danh sách tên hàm kiểm trong code (ví dụ `min_count`, `all_match_brief`, `confirmation_created`), nên kiểm chứng được bằng code.

### Cấp cả kế hoạch

- **Ngân sách tổng**: tổng ngân sách các nhiệm vụ con. `budget_policy.warn_at = 0.8`. Khi tới 80%: các bước có thể chạy bằng code thì chuyển sang code (rules thay model), không retry model nữa. Khi vượt: dừng gọi model, hoàn thành phần còn lại bằng code, báo rõ trong câu trả lời và nhật ký.
- **Song song và điểm đồng bộ**: sau bước xếp hạng, quãng đường và lịch trống được lấy cho **cả top N** và chạy song song. Bước chọn căn tốt nhất là điểm đồng bộ, phụ thuộc cả hai nhánh, nên căn tốt nhất không bị chốt trước khi có quãng đường và lịch trống. Sau đó nháp tin (để chỗ `[giờ xem]`) và bước xác định giờ chạy song song; bước điền giờ và lập thẻ chờ cả hai. Bước soạn câu trả lời là điểm đồng bộ cuối, chạy khi mọi nhánh đã xong, bị bỏ qua, thất bại hoặc đang chờ người dùng.
- **Thiếu giờ**: bước xác định giờ ở trạng thái `waiting_input` và câu trả lời hỏi giờ kèm các khung còn trống. Chưa có giờ thì **không** tạo thẻ. Người dùng chọn giờ thì kế hoạch chạy tiếp (tăng `version`): điền giờ vào nháp, lập thẻ.
- **Đặt lịch** là nhiệm vụ con cuối, `needs_confirmation: true`, trạng thái `waiting_confirmation`. Planner và executor không bao giờ chạy nó; chỉ cổng xác nhận chạy khi người dùng bấm xác nhận trên thẻ.
- **Rủi ro chính**: hiểu sai câu (đã giảm bằng Zod và retry sửa một lần); không có tin khớp; mốc không có trong `places`; slot bị đặt mất giữa chừng; dữ liệu bị nạp lại khi thẻ đang chờ.
- **Kích hoạt replan** thay vì chạy tiếp: tìm ra 0 kết quả; người dùng sửa Brief giữa chừng; Brief phát sinh mâu thuẫn; dữ liệu tin bị nạp lại; slot trên thẻ không còn (409); tin trong kế hoạch không còn active. Replan tăng `Plan.version` và giữ các nhiệm vụ con đã xong mà input không đổi.

### Luật kiểm kế hoạch (validator trong `planner.ts`)

Planner kiểm mọi kế hoạch trước khi chạy; sai thì không chạy:
1. `depends_on` chỉ trỏ tới nhiệm vụ con có trong kế hoạch, và đồ thị không có vòng.
2. Mọi input dạng `Sx.*` phải có `Sx` trong **tổ tiên** của nhiệm vụ con đó (đi ngược theo `depends_on`). Ví dụ nhiệm vụ đọc `S6.slots` mà chỉ phụ thuộc S4 và chạy song song với S6 sẽ bị từ chối.
3. Chỉ nhiệm vụ con hành động cam kết mới có `needs_confirmation: true`, và không nhiệm vụ con nào phụ thuộc nó.
4. Không có goal thì không có nhiệm vụ con tương ứng: không có goal `distance` thì không sinh bước quãng đường.

Màn **Kế hoạch** hiển thị DAG, trạng thái từng nhiệm vụ con và token đã dùng so với ngân sách.

---

## 5. Chiến lược tiết kiệm token

Các mức tiết kiệm dưới đây là **ước tính**, so với cách làm "gửi lịch sử chat + danh sách tin cho model và để model trả lời". Cách đó ước khoảng 4 000–8 000 token mỗi lượt.

| # | Lớp cắt | Cách làm | Ước tính tiết kiệm |
|---|---|---|---|
| 1 | Luật trước model | `nlu/rules.ts` xử lý câu rõ ràng; quick reply mang payload có cấu trúc | 100% token ở các lượt đó (ước 40–60% số lượt) |
| 2 | Brief thay lịch sử chat | Gửi model bản tóm tắt Brief khoảng 60–120 token, không gửi lịch sử | 1 000–3 000 token mỗi lượt, tăng dần theo độ dài hội thoại |
| 3 | Model không thấy tin đăng | Tìm, xếp hạng, so sánh, quãng đường đều bằng code | Khoảng 150–250 token mỗi tin × số tin |
| 4 | Không gọi model để trả lời | Câu trả lời và nháp tin nhắn soạn bằng template | Bớt hẳn một lần gọi, khoảng 600–1 500 token mỗi lượt |
| 5 | Đầu ra ngắn có cấu trúc | `Understanding` JSON **một dòng**, bỏ trường null/rỗng và giá trị mặc định (code điền lại), prompt hệ thống gọn, `max_tokens` thấp | Đo thật: đầu ra 47–107 token (trước là 128–296) |
| 6 | Prompt cố định đặt trước | Phần tĩnh ở đầu, phần động ở cuối để nhà cung cấp cache; ghi riêng `cached_input_tokens` | Tuỳ nhà cung cấp |
| 7 | Cache trong phiên | Cùng câu đã chuẩn hoá thì dùng lại `Understanding` (**chưa làm**) | 100% với câu lặp |
| 8 | Dừng sớm, retry có trần | Chỉ gọi lại khi JSON sai khung (1 lần, kèm lỗi ngắn), 429/503 (tối đa 2 lần, có backoff), hoặc 400 vì một tham số (bỏ tham số đó và nhớ); lỗi khác không gọi lại; trần 3 lần mỗi lượt; tới 80% ngân sách subtask thì không gọi lại | Tránh token lãng phí khi lỗi |

Số đo thật cho nhiệm vụ mẫu (`docs/sample-log.json`, tải từ app): luật hiểu trọn câu, nên **0 lần gọi model, 0 token** cho cả 2 lượt (tìm và chọn giờ); cấu hình model rồi cũng vậy, vì model chỉ được gọi khi luật không hiểu hoặc chưa phủ hết câu. Đo thật với `gemini-3.5-flash-lite` (Gemini, API tương thích OpenAI, 21/12/2026, số từ `usage` của provider): câu luật không hiểu ("bạn ơi giúp mình với") → 1 lần gọi agent `nlu`, **547 vào / 65 ra**, 0,9 s; hỏi về một căn ("căn L006 có ban công không?") → 1 lần gọi agent `qa`, **251 vào / 18 ra**, 0,8 s; kiểm tra kết nối 12 vào / 5 ra. Provider không báo token cached cho các lần này.

Đo lại sau khi yêu cầu model trả JSON **một dòng**, bỏ trường null/rỗng và bỏ `op`/`certainty` mặc định (code điền lại khi kiểm): cùng câu "Mình muốn đổi sang Quận 3, 1 phòng ngủ, ngân sách tầm chục rưỡi, nuôi chó, xem nhà chiều chủ nhật này" đầu ra giảm **296 → 107 token**; hai câu khác **217 → 53** và **128 → 47**. Đầu vào tăng khoảng 50 token vì chỉ dẫn dài hơn (phần cố định, provider cache được). Trước khi sửa, model trả JSON thụt lề và từng bị cắt cụt ở trần 300 token, gây JSON hỏng và phải gọi lại.

### Đánh đổi và ngưỡng bảo vệ chất lượng

- **Luật có thể hiểu sai** câu lạ. Luật chỉ được nhận kết quả khi mọi phần của câu đều khớp một mẫu đã biết; còn một phần chưa giải thích được thì chuyển cho model.
- **Template kém tự nhiên** hơn văn model viết. Bù lại bằng câu ngắn, đúng số liệu, luôn nêu giả định. Câu trả lời không bao giờ chứa số liệu code không tính ra.
- **Model không thấy mô tả tin**, nên yêu cầu như "ban công" hay "gần sông" không lọc được bằng trường có cấu trúc. Model trả chúng trong `unsupported`, câu trả lời nói rõ là chưa lọc được và không lờ đi.
- **Brief tóm tắt có thể thiếu ngữ cảnh** cho câu nối tiếp. Resolver tham chiếu dùng danh sách tin vừa hiển thị (code), không cần lịch sử chat.
- Khi `Understanding` không qua Zod sau 1 lần sửa, hệ thống dùng kết quả của luật và hỏi lại một câu, không đoán.

---

## Phụ lục — Kế hoạch JSON cho nhiệm vụ mẫu (do app sinh ra)

> Kế hoạch dưới đây **do app sinh ra**, lấy từ `GET /api/state` sau khi chạy nhiệm vụ mẫu trên giao diện (giờ VN đặt 21/12/2026 10:00, mã nhiệm vụ T1, dữ liệu `seed.json`, chưa cấu hình model). App không hard-code nhiệm vụ này: planner ghép các mẫu nhiệm vụ con theo `Understanding.goals` (ở đây: `search`, `compare`, `distance`, `book_viewing`, `draft_message`, `top_n = 3`).
>
> Diễn biến: lượt 1 tạo `version: 1`, S1–S8 `done`, S9 `waiting_input` (hỏi giờ kèm hai khung T7 26/12 09:00 và 15:00 của L001; L017 xếp trên nhưng không còn lịch ngày đó). Lượt 2 người dùng bấm "T7 26/12 09:00" → `version: 2`, S10 lập thẻ, S11 `waiting_confirmation`. Bấm "Xác nhận" trên thẻ → cổng xác nhận đặt lịch và đổi S11 sang `done`. Bản dưới là trạng thái sau bước đó. Nhật ký token của lần chạy này: `docs/sample-log.json`.

Nhiệm vụ: *Tìm cho mình căn thuê ở Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu, 2 phòng ngủ, nuôi mèo được. Chọn 3 căn tốt nhất, so sánh quãng đường tới quận 1, rồi đặt lịch xem căn tốt nhất vào thứ 7 này và soạn sẵn tin nhắn cho chủ nhà.*

DAG:

```mermaid
flowchart LR
  S1[S1 hiểu câu] --> S2[S2 cập nhật Brief] --> S3[S3 lọc tin] --> S4[S4 gộp trùng, xếp hạng top 3]
  S4 --> S5[S5 quãng đường top 3]
  S4 --> S6[S6 lịch trống top 3]
  S5 --> S7[S7 chọn căn tốt nhất]
  S6 --> S7
  S7 --> S8["S8 nháp tin, chừa [giờ xem]"]
  S7 --> S9[S9 xác định giờ / hỏi giờ]
  S8 --> S10[S10 điền giờ, lập thẻ]
  S9 --> S10
  S10 --> S11[S11 đặt lịch<br/>needs_confirmation]
  S4 & S5 & S6 & S7 & S8 & S9 & S10 --> S12[S12 soạn câu trả lời]
```

```json
{
  "id": "plan_e1f051c9",
  "version": 2,
  "task_id": "T1",
  "request": "Tìm cho mình căn thuê ở Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu, 2 phòng ngủ, nuôi mèo được. Chọn 3 căn tốt nhất, so sánh quãng đường tới quận 1, rồi đặt lịch xem căn tốt nhất vào thứ 7 này và soạn sẵn tin nhắn cho chủ nhà.",
  "total_budget": {
    "input_tokens": 1800,
    "output_tokens": 400,
    "model_calls": 3,
    "timeout_ms": 15000
  },
  "budget_policy": {
    "warn_at": 0.8,
    "on_warn": "không retry model nữa; bước nào làm được bằng code thì chuyển sang code",
    "on_exceed": "dừng gọi model, hoàn thành phần còn lại bằng code, nói rõ phần chưa làm trong câu trả lời và nhật ký"
  },
  "parallel_groups": [
    [
      "S5",
      "S6"
    ],
    [
      "S8",
      "S9"
    ]
  ],
  "sync_points": [
    "S7",
    "S10",
    "S12"
  ],
  "risks": [
    "hiểu sai câu",
    "mô tả tin chứa chỉ dẫn lạ (luôn xử lý như dữ liệu)",
    "0 tin khớp",
    "tin trùng, giá cũ",
    "mốc không có trong places",
    "căn tốt nhất không có lịch ngày xem",
    "thiếu giờ xem",
    "slot bị đặt mất trước khi xác nhận"
  ],
  "replan_triggers": [
    "tìm ra 0 tin",
    "brief đổi hoặc có conflict giữa chừng",
    "người dùng trả lời câu hỏi đang chờ",
    "dữ liệu tin bị nạp lại",
    "slot hoặc tin trên thẻ không còn (409)"
  ],
  "subtasks": [
    {
      "id": "S1",
      "goal": "Hiểu câu người dùng thành Understanding",
      "agent": "nlu",
      "allowed_tools": [
        "rules.parse",
        "gateway.understand"
      ],
      "inputs": [
        "message",
        "brief.summary"
      ],
      "output_schema": {
        "understanding": "Understanding"
      },
      "depends_on": [],
      "done_when": [
        {
          "check": "zod_valid",
          "args": {
            "path": "understanding",
            "schema": "Understanding"
          }
        }
      ],
      "budget": {
        "input_tokens": 1800,
        "output_tokens": 400,
        "model_calls": 3,
        "timeout_ms": 12000
      },
      "needs_confirmation": false,
      "on_failure": {
        "max_retries": 1,
        "fallback": "dùng kết quả rules.parse; vẫn không rõ thì goals=[unclear] và hỏi 1 câu",
        "replan_when": []
      },
      "status": "done",
      "tokens_used": 0,
      "error": null
    },
    {
      "id": "S2",
      "goal": "Chuẩn hoá tiền, ngày, khu vực, mốc rồi cập nhật Search Brief",
      "agent": "code",
      "allowed_tools": [
        "normalize.money",
        "normalize.date",
        "places.resolve",
        "brief.apply"
      ],
      "inputs": [
        "S1.understanding",
        "brief"
      ],
      "output_schema": {
        "brief": "SearchBrief",
        "assumptions": "string[]",
        "ambiguities": "Ambiguity[]"
      },
      "depends_on": [
        "S1"
      ],
      "done_when": [
        {
          "check": "zod_valid",
          "args": {
            "path": "brief",
            "schema": "SearchBrief"
          }
        }
      ],
      "budget": {
        "input_tokens": 0,
        "output_tokens": 0,
        "model_calls": 0,
        "timeout_ms": 200
      },
      "needs_confirmation": false,
      "on_failure": {
        "max_retries": 0,
        "fallback": "giữ Brief cũ, bỏ tiêu chí không chuẩn hoá được và nêu rõ",
        "replan_when": [
          "brief_conflict"
        ]
      },
      "status": "done",
      "tokens_used": 0,
      "error": null
    },
    {
      "id": "S3",
      "goal": "Lọc tin active khớp khu vực, ngân sách, số PN, diện tích, thú nuôi",
      "agent": "code",
      "allowed_tools": [
        "repo.list",
        "search.filter"
      ],
      "inputs": [
        "S2.brief"
      ],
      "output_schema": {
        "matches": "ListingView[]",
        "pet_unknown": "ListingView[]",
        "eliminated_by": "string|null"
      },
      "depends_on": [
        "S2"
      ],
      "done_when": [
        {
          "check": "min_count",
          "args": {
            "path": "matches",
            "min": 1
          }
        }
      ],
      "budget": {
        "input_tokens": 0,
        "output_tokens": 0,
        "model_calls": 0,
        "timeout_ms": 500
      },
      "needs_confirmation": false,
      "on_failure": {
        "max_retries": 0,
        "fallback": "nêu tiêu chí đã loại hết tin, gợi ý nới một tiêu chí bằng nút",
        "replan_when": [
          "zero_results"
        ]
      },
      "status": "done",
      "tokens_used": 0,
      "error": null
    },
    {
      "id": "S4",
      "goal": "Gộp tin trùng, đánh dấu giá cũ, xếp hạng và lấy top N",
      "agent": "code",
      "allowed_tools": [
        "search.dedupe",
        "search.rank"
      ],
      "inputs": [
        "S3.matches",
        "S3.pet_unknown",
        "S1.understanding"
      ],
      "output_schema": {
        "top": "ListingView[]"
      },
      "depends_on": [
        "S3"
      ],
      "done_when": [
        {
          "check": "max_count",
          "args": {
            "path": "top",
            "max": 3
          }
        },
        {
          "check": "no_duplicates",
          "args": {
            "path": "top"
          }
        }
      ],
      "budget": {
        "input_tokens": 0,
        "output_tokens": 0,
        "model_calls": 0,
        "timeout_ms": 300
      },
      "needs_confirmation": false,
      "on_failure": {
        "max_retries": 0,
        "fallback": "trả ít hơn N căn và nói lý do",
        "replan_when": []
      },
      "status": "done",
      "tokens_used": 0,
      "error": null
    },
    {
      "id": "S5",
      "goal": "Tính quãng đường ước tính (đường chim bay) từ các căn tới mốc",
      "agent": "code",
      "allowed_tools": [
        "places.resolve",
        "geo.haversine"
      ],
      "inputs": [
        "S4.top",
        "S2.brief"
      ],
      "output_schema": {
        "rows": "{ listing_id, km, estimated: true }[]",
        "place": "Place|null"
      },
      "depends_on": [
        "S4"
      ],
      "done_when": [
        {
          "check": "min_count",
          "args": {
            "path": "rows",
            "min": 1
          }
        },
        {
          "check": "each_has",
          "args": {
            "path": "rows",
            "field": "km"
          }
        }
      ],
      "budget": {
        "input_tokens": 0,
        "output_tokens": 0,
        "model_calls": 0,
        "timeout_ms": 200
      },
      "needs_confirmation": false,
      "on_failure": {
        "max_retries": 0,
        "fallback": "mốc không có trong places: nói rõ chưa có dữ liệu, không đoán",
        "replan_when": []
      },
      "status": "done",
      "tokens_used": 0,
      "error": null
    },
    {
      "id": "S6",
      "goal": "Lấy slot còn trống trong ngày xem của các căn (bỏ slot đã qua, đã đặt)",
      "agent": "code",
      "allowed_tools": [
        "repo.free_slots"
      ],
      "inputs": [
        "S4.top",
        "S2.brief"
      ],
      "output_schema": {
        "slots": "{ listing_id, slots: iso[] }[]"
      },
      "depends_on": [
        "S4"
      ],
      "done_when": [
        {
          "check": "each_has",
          "args": {
            "path": "slots",
            "field": "slots"
          }
        }
      ],
      "budget": {
        "input_tokens": 0,
        "output_tokens": 0,
        "model_calls": 0,
        "timeout_ms": 200
      },
      "needs_confirmation": false,
      "on_failure": {
        "max_retries": 0,
        "fallback": "không căn nào có lịch ngày đó: đề xuất slot gần nhất của từng căn",
        "replan_when": [
          "no_slot_any_top"
        ]
      },
      "status": "done",
      "tokens_used": 0,
      "error": null
    },
    {
      "id": "S7",
      "goal": "Chọn căn tốt nhất có lịch trống ngày xem; căn đầu không có lịch thì chọn căn kế và nêu lý do",
      "agent": "code",
      "allowed_tools": [
        "search.pick_best"
      ],
      "inputs": [
        "S4.top",
        "S5.rows",
        "S6.slots"
      ],
      "output_schema": {
        "best": "ListingView",
        "slots": "iso[]",
        "reason": "string"
      },
      "depends_on": [
        "S5",
        "S6"
      ],
      "done_when": [
        {
          "check": "has_value",
          "args": {
            "path": "best"
          }
        }
      ],
      "budget": {
        "input_tokens": 0,
        "output_tokens": 0,
        "model_calls": 0,
        "timeout_ms": 100
      },
      "needs_confirmation": false,
      "on_failure": {
        "max_retries": 0,
        "fallback": "không căn nào có lịch ngày đó: nói rõ, gợi ý ngày khác",
        "replan_when": [
          "no_slot_any_top"
        ]
      },
      "status": "done",
      "tokens_used": 0,
      "error": null
    },
    {
      "id": "S8",
      "goal": "Soạn nháp tin cho chủ căn đã chọn, chừa chỗ [giờ xem]",
      "agent": "code",
      "allowed_tools": [
        "draft.message"
      ],
      "inputs": [
        "S7.best",
        "S2.brief"
      ],
      "output_schema": {
        "draft": "string"
      },
      "depends_on": [
        "S7"
      ],
      "done_when": [
        {
          "check": "non_empty",
          "args": {
            "path": "draft"
          }
        },
        {
          "check": "no_full_phone",
          "args": {
            "path": "draft"
          }
        }
      ],
      "budget": {
        "input_tokens": 0,
        "output_tokens": 0,
        "model_calls": 0,
        "timeout_ms": 100
      },
      "needs_confirmation": false,
      "on_failure": {
        "max_retries": 0,
        "fallback": "nháp mẫu tối thiểu",
        "replan_when": []
      },
      "status": "done",
      "tokens_used": 0,
      "error": null
    },
    {
      "id": "S9",
      "goal": "Xác định giờ xem từ câu nói; thiếu giờ thì chờ người dùng chọn trong các khung trống",
      "agent": "code",
      "allowed_tools": [
        "normalize.date",
        "clarify.ask_time"
      ],
      "inputs": [
        "S1.understanding",
        "S7.best",
        "S7.slots"
      ],
      "output_schema": {
        "slot": "iso"
      },
      "depends_on": [
        "S7"
      ],
      "done_when": [
        {
          "check": "slot_in_options",
          "args": {
            "path": "slot",
            "options": "options"
          }
        }
      ],
      "budget": {
        "input_tokens": 0,
        "output_tokens": 0,
        "model_calls": 0,
        "timeout_ms": 100
      },
      "needs_confirmation": false,
      "on_failure": {
        "max_retries": 0,
        "fallback": "waiting_input: hỏi giờ kèm các khung còn trống",
        "replan_when": [
          "user_answered"
        ]
      },
      "status": "done",
      "tokens_used": 0,
      "error": null
    },
    {
      "id": "S10",
      "goal": "Điền giờ vào nháp và lập thẻ xác nhận đặt lịch (chưa thực thi)",
      "agent": "code",
      "allowed_tools": [
        "draft.fill_time",
        "confirm.create"
      ],
      "inputs": [
        "S7.best",
        "S8.draft",
        "S9.slot"
      ],
      "output_schema": {
        "params": "ActionParams",
        "confirmation_ids": "string[]"
      },
      "depends_on": [
        "S8",
        "S9"
      ],
      "done_when": [
        {
          "check": "has_value",
          "args": {
            "path": "params.slot"
          }
        },
        {
          "check": "confirmation_created",
          "args": {
            "path": "confirmation_ids"
          }
        }
      ],
      "budget": {
        "input_tokens": 0,
        "output_tokens": 0,
        "model_calls": 0,
        "timeout_ms": 100
      },
      "needs_confirmation": false,
      "on_failure": {
        "max_retries": 0,
        "fallback": "slot vừa bị đặt: hỏi lại giờ kèm khung còn trống",
        "replan_when": [
          "slot_taken"
        ]
      },
      "status": "done",
      "tokens_used": 0,
      "error": null
    },
    {
      "id": "S11",
      "goal": "Đặt lịch xem đúng params trên thẻ, chỉ khi người dùng xác nhận",
      "agent": "confirm_gate",
      "allowed_tools": [
        "confirm.execute"
      ],
      "inputs": [
        "S10.params"
      ],
      "output_schema": {
        "booking_id": "string"
      },
      "depends_on": [
        "S10"
      ],
      "done_when": [
        {
          "check": "confirmation_executed",
          "args": {}
        }
      ],
      "budget": {
        "input_tokens": 0,
        "output_tokens": 0,
        "model_calls": 0,
        "timeout_ms": 1000
      },
      "needs_confirmation": true,
      "on_failure": {
        "max_retries": 0,
        "fallback": "409: báo slot hoặc tin đã đổi, đề xuất khung khác",
        "replan_when": [
          "slot_taken",
          "listing_reloaded"
        ]
      },
      "status": "done",
      "tokens_used": 0,
      "error": null
    },
    {
      "id": "S12",
      "goal": "Soạn câu trả lời: kết quả, giả định, tối đa 1 câu hỏi kèm nút từ dữ liệu",
      "agent": "code",
      "allowed_tools": [
        "clarify.pick",
        "reply.render"
      ],
      "inputs": [
        "S2.assumptions",
        "S4.top",
        "S5.rows",
        "S6.slots",
        "S7.best",
        "S8.draft",
        "S9.slot",
        "S10.params"
      ],
      "output_schema": {
        "message": "ChatMessage"
      },
      "depends_on": [
        "S4",
        "S5",
        "S6",
        "S7",
        "S8",
        "S9",
        "S10"
      ],
      "done_when": [
        {
          "check": "max_questions",
          "args": {
            "max": 1
          }
        },
        {
          "check": "zod_valid",
          "args": {
            "path": "message",
            "schema": "ChatMessage"
          }
        }
      ],
      "budget": {
        "input_tokens": 0,
        "output_tokens": 0,
        "model_calls": 0,
        "timeout_ms": 200
      },
      "needs_confirmation": false,
      "on_failure": {
        "max_retries": 0,
        "fallback": "trả danh sách tin kèm lỗi ngắn",
        "replan_when": []
      },
      "status": "done",
      "tokens_used": 0,
      "error": null
    }
  ],
  "created_at": "2026-12-21T10:00:14+07:00"
}
```

S12 là điểm đồng bộ cuối: chạy khi mọi phụ thuộc đã `done`, `skipped`, `failed`, đang `waiting_*`, hoặc còn `pending` vì một tổ tiên đang chờ người dùng.
