# Quyết định và giả định

Ghi ngay lúc chọn. Mỗi mục: quyết định, lý do.

## Phạm vi và hành vi

1. **Reset toàn bộ** xoá brief, chat, plan, xác nhận, lịch đã đặt và audit; đưa giờ về giờ thật, vai về renter, bỏ mã nhiệm vụ. **Giữ** tin đã nạp, cấu hình model và nhật ký token; mỗi thứ có nút xoá riêng. Lý do: giám khảo reset giữa các bài mà không mất nhật ký token và không phải nạp lại dữ liệu hay nhập lại khoá.
2. **Vai owner** chọn từ các owner có trong dữ liệu đã nạp (`GET /api/owners`). Owner chỉ thấy số đầy đủ trong tin của chính mình.
3. **Một cấu hình model cho cả hệ thống**, không cấu hình riêng theo phiên hay theo vai.
4. **Base URL cho phép địa chỉ mạng nội bộ** theo mặc định, để dùng được Ollama qua `host.docker.internal`. Tắt bằng biến môi trường `ALLOW_PRIVATE_BASE_URL=false`.
5. **Phiên mới** tạo `session_id` mới và giữ Search Brief, vì Brief gắn với `user_id`, không gắn với phiên.

## Kỹ thuật

6. **Server chạy TypeScript trực tiếp** bằng type stripping có sẵn của Node (Node 24 trong container, máy dev dùng Node 22.19 cũng chạy được), không có bước build cho server. Import dùng đuôi `.ts`; tsconfig bật `erasableSyntaxOnly` để không dùng cú pháp Node không bỏ được (enum, namespace…). Lý do: ít công cụ hơn, image build nhanh hơn.
7. **Docker hai stage** trên `node:24-slim` (Debian). Stage build cài `python3 make g++` phòng khi `better-sqlite3` không có bản dựng sẵn, rồi `npm prune --omit=dev`. Stage chạy dùng user `node`, dữ liệu SQLite ở volume `gofind-data` mount vào `/app/data`. Lần build đầu trên máy dev mất 308 giây, đã tính thời gian kéo image.
8. **shadcn/ui** cài bằng CLI chính thức (4.24, preset Nova, base Radix). CLI này dùng gói `cn` thay cho `clsx` + `tailwind-merge`; giữ nguyên như CLI sinh ra.
9. Route API chưa làm trả **501** `{ error: { code: "not_implemented", message } }`. API không tồn tại trả 404 cùng dạng. Lỗi không xử lý trả 500 chung chung, không kèm chi tiết, để tránh lộ dữ liệu nhạy cảm.
10. Các đường dẫn không phải `/api/*` trả `index.html` của bản build web (SPA fallback).

## Khai báo dùng AI

- Claude lập kế hoạch các bước (`docs/steps/`), Claude Code viết code và tài liệu theo từng bước, tác giả duyệt và chịu trách nhiệm về mọi dòng code nộp.

## Phần còn thiếu (theo ưu tiên)

Cập nhật khi hết giờ.
