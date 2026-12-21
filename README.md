# GoFind AI Assistant

Trợ lý tìm nhà thuê: hiểu yêu cầu tiếng Việt, nhớ nhu cầu qua các phiên (Search Brief), lập kế hoạch nhiều bước, tìm và so sánh căn, đặt lịch xem và gửi tin cho chủ nhà qua thẻ xác nhận. Model chỉ dùng để hiểu câu; tìm, xếp hạng, tính toán và xác nhận đều chạy bằng code.

Tài liệu: `ARCHITECTURE.md` (kiến trúc, kế hoạch JSON của nhiệm vụ mẫu), `DECISIONS.md` (giả định), `docs/sample-log.json` (nhật ký token tải từ app).

## Chạy (máy chỉ cần Docker)

```bash
git clone https://github.com/conghau113/gofind-ai-assistant.git gofind && cd gofind
docker compose up --build
# mở http://localhost:3000
```

Dữ liệu (SQLite) nằm trong volume `gofind-data`. Lần đầu chạy app tự nạp 24 tin mẫu. Muốn xoá sạch: `docker compose down -v`.

Chưa nhập khoá model thì app chạy chế độ mock: luồng vẫn đầy đủ vì phần lớn câu do luật trong code hiểu, nhãn trên tin trả lời là `mock` hoặc `code`.

## Nhập model (tab "Cài đặt model")

Nhập base URL tương thích OpenAI Chat Completions, tên model, API Key → **Kiểm tra kết nối** (lưu rồi kiểm luôn, không cần bấm Lưu trước) hoặc **Lưu và kiểm tra**. Ô trạng thái phía trên báo model dùng được hay không, kèm lý do provider trả về nếu lỗi (đã che khoá). Nút **Xoá khoá** xoá khoá khỏi server.

- Khoá chỉ nằm trong RAM của backend: không vào DB, file, log, localStorage, cookie hay URL. Ô nhập xoá khoá ngay khi gửi; giao diện chỉ hiện dạng che. Tắt container là mất khoá, cần nhập lại.
- Đổi base URL thì khoá cũ bị xoá; khoá chỉ được gửi tới base URL đã nhập.
- Ví dụ base URL:

| Nhà cung cấp | Base URL | Model ví dụ |
|---|---|---|
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| Google Gemini (API tương thích OpenAI) | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-3.5-flash-lite` (tài khoản mới không dùng được `gemini-2.5-flash`) |
| Ollama trên máy chủ (app chạy trong Docker) | `http://host.docker.internal:11434/v1` | `qwen2.5:7b` |
| Ollama (app chạy trực tiếp, không Docker) | `http://localhost:11434/v1` | `qwen2.5:7b` |

Ollama không cần khoá thật, nhập chữ bất kỳ (ví dụ `ollama`). `docker-compose.yml` đã có `host.docker.internal:host-gateway`. Base URL nội bộ (localhost, mạng LAN) được phép; địa chỉ metadata cloud và link-local luôn bị chặn.

## Công cụ cho giám khảo (thanh trên cùng)

| Công cụ | Cách dùng |
|---|---|
| Vai | Chọn guest / renter / owner. Chọn owner thì chọn tiếp chủ nhà nào (danh sách lấy từ dữ liệu đã nạp). SĐT đầy đủ chỉ hiện cho chủ của chính tin đó. |
| Giờ VN | Chọn ngày giờ → **Đặt**. **Giờ thật** để bỏ giờ đặt tay. Mọi nghiệp vụ ("thứ 7 này", slot đã qua…) tính theo giờ này. |
| Mã nhiệm vụ | Gõ mã (vd `T1`) → **Lưu**. Mọi lượt và lần gọi model sau đó gắn với mã này cho tới khi đổi. |
| Nạp JSON | Chọn file `{ "places": [...], "listings": [...] }`, chọn **Nạp thêm** hoặc **Xoá hết rồi nạp** → **Nạp**. Hiện số tin, số địa điểm, số tin trùng, và từng tin bị bỏ qua kèm lý do. Tin lỗi không làm hỏng cả file. |
| Phiên mới | Mở phiên chat mới, giữ Search Brief (bộ nhớ người dùng). |
| Reset | Bấm hai lần. Xoá brief, chat, kế hoạch, thẻ xác nhận, lịch đã đặt, audit; về giờ thật, vai renter, bỏ mã nhiệm vụ. Giữ tin đã nạp, cấu hình model và nhật ký token (mỗi thứ có nút xoá riêng). |

Bảng bên phải:

- **Search Brief**: xem, sửa, xoá từng tiêu chí; thấy trạng thái (đã chốt / suy ra / thiếu / cũ), nguồn và lúc cập nhật; có mâu thuẫn thì chọn "Giữ" hoặc "Dùng mới".
- **Kế hoạch**: từng task con với trạng thái, phụ thuộc, agent, token đã dùng / ngân sách; mở "Kế hoạch JSON" để xem bản đầy đủ.
- **Nhật ký**: tổng token theo nhiệm vụ, theo lượt, theo agent/module; số cached và số lần ước lượng; bảng từng lần gọi (kể cả retry, lỗi, kiểm tra kết nối); **Tải JSON** (định dạng EvalLog của đề); **Xoá nhật ký**; audit các hành động đặt lịch / gửi tin / từ chối.
- **Cài đặt model**: như trên.

Đặt lịch và gửi tin chỉ chạy khi bấm **Xác nhận** trên thẻ. Gõ "ok" trong chat không xác nhận. Đặt cọc, chuyển tiền, ký hợp đồng: app luôn từ chối.

## Chạy test bằng Docker

```bash
docker build --target test .
```

Stage `test` chạy typecheck và toàn bộ test (Vitest). `docker compose up` không build stage này.

## Phát triển (không Docker)

Node 24.

```bash
npm ci
npm run dev:server   # API cổng 3000
npm run dev:web      # Vite, proxy /api
npm test
npm run typecheck
```
