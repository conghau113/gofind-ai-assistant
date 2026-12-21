# B1 — Nền (xong trước 16:20)
- `git init` nếu chưa có, commit các file sẵn có.
- npm workspaces, khung Hono trong `server/`, khung Vite React trong `web/`. Hono phục vụ API và bản build của web.
- Cài sẵn mọi thư viện: Tailwind, shadcn/ui (button, card, input, textarea, tabs, dialog, badge, table, select), lucide-react.
- `docker-compose.yml`: một service, volume cho SQLite, `extra_hosts: host.docker.internal:host-gateway`.
- Đủ mọi route trong contract; route chưa làm trả 501 theo `ApiError`.
- `ARCHITECTURE.md` bản đầu: đủ 5 mục phần A của đề, có sơ đồ Mermaid. Số token chưa đo thì ghi rõ "ước tính".
- `DECISIONS.md` bản đầu, gồm:
  - Reset toàn bộ xóa brief, chat, plan, xác nhận, lịch đã đặt, audit; giữ tin đã nạp, cấu hình model, nhật ký token (có nút xóa riêng), để giám khảo reset giữa các bài không mất nhật ký.
  - Vai owner chọn từ owner có trong dữ liệu đã nạp. Một cấu hình model cho cả hệ thống.
  - Base URL cho phép địa chỉ mạng nội bộ mặc định để dùng Ollama; tắt bằng `ALLOW_PRIVATE_BASE_URL=false`.
  - Khai báo dùng AI: Claude lập kế hoạch, Claude Code viết code, tác giả duyệt.

**Xong khi:** `docker compose up --build` mở được http://localhost:3000 và `/api/health` trả 200.
