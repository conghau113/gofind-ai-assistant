# B6 — Giao diện còn lại và tài liệu (xong trước 21:00)
- Công cụ giám khảo: nạp JSON (nạp thêm / xóa hết rồi nạp) kèm số tin đã nạp, số trùng, tin bị bỏ qua và lý do; Phiên mới; Reset; đổi vai và chọn owner; đặt giờ VN; mã nhiệm vụ.
- Kế hoạch: từng task con với trạng thái, phụ thuộc, agent, token đã dùng / ngân sách.
- Nhật ký: bảng lần gọi; tổng token theo nhiệm vụ, theo lượt, theo agent/module; cached và estimated; tải JSON; audit log.
- Cài đặt model: base URL, model, API key, kiểm tra kết nối, xóa khóa. Khóa chỉ nằm trong state của ô nhập, gửi xong xóa ngay.
- `README.md`: chạy trong 3 lệnh, cách nhập model (kể cả Ollama qua host.docker.internal), cách dùng công cụ giám khảo, cách chạy test bằng Docker.
- `ARCHITECTURE.md`: thay ước tính bằng số đo thật nếu có; phụ lục kế hoạch JSON SINH TỪ APP cho nhiệm vụ mẫu. `docs/sample-log.json`: nhật ký thật tải từ app.

**Xong khi:** mọi mục "Màn hình tối thiểu" và "Công cụ cho giám khảo" của đề bấm được trên trình duyệt.
