# Tiến độ

## Đã xong
- **B1 — Nền** (21/12, khoảng 16:05)
  - npm workspaces `server` + `web`. Server: Hono + @hono/node-server, chạy TS trực tiếp (`node src/index.ts`). Web: Vite 8 + React 19 + Tailwind 4 + shadcn (button, card, input, textarea, tabs, dialog, badge, table, select) + lucide-react.
  - Đủ 22 route trong contract (`server/src/app.ts`, mảng `ROUTES`): `/api/health` trả 200, còn lại trả 501 theo `ApiError`. Hono phục vụ `web/dist`, có SPA fallback.
  - `Dockerfile` (hai stage, node:24-slim) + `docker-compose.yml` (volume `gofind-data` → `/app/data`, `extra_hosts`, healthcheck).
  - `ARCHITECTURE.md` bản đầu (5 mục, 2 sơ đồ Mermaid, phụ lục kế hoạch JSON viết tay), `DECISIONS.md` bản đầu.
  - Đã kiểm: `npm test` 24/24 xanh; typecheck server và web sạch; `docker compose up --build` → http://localhost:3000 trả 200, `/api/health` trả 200, container healthy.

## Đang dở
- Chưa có.

## Lỗi còn lại
- Chưa có.

## Ghi chú cho người làm tiếp
- Thêm route mới: xoá dòng tương ứng khỏi `ROUTES` trong `server/src/app.ts` rồi đăng ký handler thật. Test 501 trong `server/test/app.test.ts` chạy theo `ROUTES`.
- Import trong server phải có đuôi `.ts`. Không dùng enum hay namespace (Node type stripping).
- Contract import từ `../../shared/contract.ts`.
- Thư mục SQLite: biến `DATA_DIR` (container: `/app/data`).

## Lệnh
- Dev: `npm run dev:server` (cổng 3000) và `npm run dev:web` (Vite, proxy `/api`).
- Test: `npm test`. Typecheck: `npm run typecheck`.
- Docker: `docker compose up --build`.

## Bước tiếp theo
`docs/steps/B2-loi.md`
