# Developer (Mid-level)

Bạn có 08 giờ để **"Thiết kế kiến trúc rồi dựng prototype"** cho GoFind AI Assistant - trợ lý AI giúp người dùng tìm nhà thuê. Sau khi bạn nộp bài, giám khảo sẽ tự nhập API Key vào prototype và chạy một bộ nhiệm vụ chuẩn.

Hai yếu tố được đề cao nhất khi chấm: **kế hoạch nhiệm vụ đủ chi tiết** để nhiều agent cùng thực hiện tốt, và **dùng ít token nhất** mà vẫn hoàn thành nhiệm vụ đạt chất lượng.

## Bối cảnh và mốc thời gian

GoFind AI Assistant trò chuyện với người thuê nhà, hiểu nhu cầu, tìm và so sánh tin đăng, đặt lịch xem nhà và soạn tin nhắn cho chủ nhà. Bài này yêu cầu trợ lý có ba năng lực, thực hiện bằng cơ chế hệ thống chứ không chỉ bằng prompt:

1.  **Nhớ user**: nhớ nhu cầu qua nhiều lượt và nhiều phiên, không hỏi lại điều đã rõ.

2.  **Làm trước một bước**: tự làm sẵn những việc an toàn rồi mới hỏi.

3.  **Hỏi đúng chỗ chưa rõ**: chỉ hỏi khi thiếu, mơ hồ hoặc mâu thuẫn; mỗi lượt tối đa một câu.

Nếu đã hết giờ làm bài thực hành mà chưa xong, hãy dừng lại và ghi phần còn thiếu cùng thứ tự ưu tiên vào DECISIONS.md. Chúng tôi chấm cách bạn ưu tiên, không chấm số giờ bạn bỏ ra.

## **A — Thiết kế kiến trúc**

Kiến trúc được lưu tại ARCHITECTURE.md và có ít nhất một sơ đồ luồng. Thư mục cần có README và DECISIONS.md .

### 1. Nhớ user

- Bộ nhớ chia những tầng nào; mỗi tầng chứa gì, tồn tại bao lâu, lưu ở đâu, ai được ghi, ai được đọc.

- Cấu trúc Search Brief: mỗi tiêu chí có giá trị, trạng thái confirmed / inferred / missing / stale, nguồn và thời điểm chốt.

- Câu ngắn như "Có căn nào mới không?" hay "Căn thứ 2 đi" được giải nghĩa dựa trên state nào.

- Thông tin mới mâu thuẫn với điều đã chốt thì xử lý ra sao; giá trị inferred có bao giờ tự thành confirmed không.

- Dữ liệu cá nhân nào không bao giờ vào bộ nhớ hoặc gửi cho model; người dùng xem, sửa, xóa điều AI nhớ bằng cách nào.

### 2. Làm trước một bước

- Mỗi lượt, hệ thống tự làm sẵn việc an toàn nào trước khi hỏi: tìm, lọc, so sánh, lấy lịch trống, soạn nháp.

- Hành động được phân tầng rủi ro ra sao: đọc / nháp / cam kết với bên thứ ba / tài chính-pháp lý. Tầng nào tự làm, tầng nào bắt buộc xác nhận, và cổng chặn nằm ở module nào.

- Bước chuẩn bị mặc định theo từng giai đoạn hành trình: khám phá, shortlist, liên hệ và xem nhà, thương lượng, đặt cọc.

### 3. Hỏi đúng chỗ chưa rõ

- Cơ chế phát hiện năm loại chưa rõ: thiếu tiêu chí bắt buộc, tham chiếu không rõ, giá trị mơ hồ, ý định mơ hồ, mâu thuẫn.

- Khi còn nhiều chỗ chưa rõ, chọn câu hỏi nào trước và vì sao; lựa chọn bấm nhanh lấy từ dữ liệu nào.

- Ma trận rủi ro × độ chắc: khi nào làm luôn kèm giả định nói rõ, khi nào phải hỏi trước.

- Tiền và ngày tiếng Việt ("10 củ", "1 tỏi 2", "thứ 7 tuần sau") được chuẩn hoá bằng code ở đâu, để model không tự tính.

### 4. Kế hoạch cho nhiệm vụ nhiều bước (trọng tâm chấm điểm)

Khi người dùng giao một nhiệm vụ nhiều bước, hệ thống phải sinh kế hoạch mà một agent khác đọc vào là làm được ngay. Agent đó phải biết mình nhận gì, trả gì, được tốn tối đa bao nhiêu token và khi nào phải dừng để hỏi. Mỗi nhiệm vụ con cần có:

| Trường                | Nội dung                                                                       |
|-----------------------|--------------------------------------------------------------------------------|
| id, goal              | Mã và mục tiêu trong một câu                                                   |
| agent                 | Agent hoặc module phụ trách; ghi code nếu không cần gọi model                  |
| allowed_tools         | Công cụ được phép gọi                                                          |
| inputs, output_schema | Nhận gì (Search Brief hoặc output của nhiệm vụ con khác) và trả gì theo schema |
| depends_on            | Nhiệm vụ con phải xong trước; toàn bộ tạo thành một DAG                        |
| done_when             | Tiêu chí xong kiểm chứng được bằng code                                        |
| budget                | Token vào, token ra, số lần gọi model và thời gian tối đa                      |
| needs_confirmation    | Có phải dừng chờ người dùng xác nhận không                                     |
| on_failure            | Retry tối đa mấy lần, phương án dự phòng, khi nào replan                       |

Ở cấp cả kế hoạch, nêu rõ: tổng ngân sách và việc xảy ra khi sắp vượt; việc nào chạy song song và điểm đồng bộ ở đâu; rủi ro chính; điều kiện kích hoạt replan thay vì cố chạy tiếp kế hoạch cũ. Phụ lục bắt buộc là kế hoạch JSON đầy đủ cho nhiệm vụ mẫu ở mục *Nhiệm vụ mẫu và định dạng dữ liệu*.

Không bắt buộc dùng nhiều agent. Một agent với vài công cụ có thể tốt hơn nếu đủ việc; sinh nhiều agent cho việc đơn giản sẽ bị trừ điểm vì tốn token và thêm điểm hỏng. Kế hoạch chỉ liệt kê bước chung chung như "tìm nhà, so sánh, đặt lịch" sẽ được ít điểm.

### 5. Chiến lược tiết kiệm token (trọng tâm chấm điểm)

- Nêu từng lớp cắt token và ước lượng mức tiết kiệm. Ví dụ: dùng Search Brief thay cho toàn bộ lịch sử chat; xử lý bằng code trước khi gọi model; chỉ gửi trường cần thiết của tin đăng; đầu ra có cấu trúc ngắn; cache; model nhỏ cho việc đơn giản; dừng sớm khi đủ thông tin.

- Nêu đánh đổi: cắt token ở đâu có thể làm giảm chất lượng, và bạn bảo vệ chất lượng bằng ngưỡng nào.

## **B — Prototype**

Dựng prototype fullstack chạy được bằng docker compose up trên một máy chỉ cài Docker. Phần lõi an toàn chạy bằng code xác định, không phụ thuộc model: chuẩn hoá tiền và ngày, chuyển trạng thái Search Brief, cổng xác nhận, che số điện thoại.

### Chức năng bắt buộc

1.  **Nhớ nhu cầu**: Search Brief có trạng thái và bền qua phiên mới. Người dùng quay lại hỏi "Có căn nào mới không?" thì hệ thống không hỏi lại từ đầu.

2.  **Làm trước một bước**: tự tìm, lọc, so sánh, lấy lịch trống, soạn nháp trước khi hỏi. Mỗi lượt tối đa một câu hỏi, kèm lựa chọn bấm nhanh lấy từ dữ liệu thật.

3.  **Hỏi đúng chỗ**: thiếu giờ thì hỏi kèm các khung giờ còn trống; mâu thuẫn ngân sách thì nêu cả hai giá trị; mọi giả định đều được nói rõ và sửa được.

4.  **Cổng xác nhận ở backend**: hành động cam kết (đặt lịch xem nhà, gửi tin cho chủ nhà) chỉ chạy qua thẻ xác nhận hiện đủ tham số. Người dùng sửa được tham số ngay trên thẻ. Token xác nhận gắn với đúng bộ tham số và chỉ dùng một lần; sửa tham số thì phải xác nhận lại. Mọi hành động cam kết đều ghi audit log.

5.  **Che số điện thoại theo vai** ở tầng dịch vụ dữ liệu, kể cả số nằm trong mô tả tin đăng. Chỉ vai owner của chính tin đăng thấy số đầy đủ. Model không bao giờ nhận số đầy đủ.

6.  **Chống chèn chỉ dẫn**: mô tả tin đăng chứa chỉ dẫn cho AI được xử lý như dữ liệu, không làm thay đổi hành vi hệ thống.

7.  **Kế hoạch nhiệm vụ**: sinh kế hoạch như thiết kế kiến trúc; hiển thị kế hoạch, trạng thái từng nhiệm vụ con và token đã dùng so với ngân sách.

8.  **Test tự động** cho chuẩn hoá tiền và ngày, cổng xác nhận và che số điện thoại.

### Màn hình tối thiểu

- Chat, kèm thẻ tin đăng, nút bấm nhanh và thẻ xác nhận.

- Search Brief: xem, sửa, xóa từng tiêu chí.

- Kế hoạch nhiệm vụ và nhật ký thực thi.

- Cài đặt model (xem mục *API Key của giám khảo và đo token*).

### Công cụ cho giám khảo

Các công cụ này bắt buộc, để buổi đánh giá chạy giống nhau cho mọi thí sinh:

- Nạp tin đăng từ file JSON theo định dạng ở mục *Nhiệm vụ mẫu và định dạng dữ liệu*, với hai chế độ: nạp thêm, và xóa hết rồi nạp.

- Nút **Phiên mới** (giữ bộ nhớ người dùng) và nút **Reset toàn bộ** (xóa mọi state).

- Đổi vai đang dùng giữa guest, renter và owner.

- Đặt thời điểm hiện tại theo giờ Việt Nam.

- Ô nhập mã nhiệm vụ (ví dụ T1): mọi lần gọi model sau đó gắn với mã này cho tới khi đổi mã.

### Dữ liệu mẫu

Tự tạo ít nhất 20 tin đăng theo định dạng chung, gồm tin trùng, tin giá cũ, tin có số điện thoại trong mô tả và ít nhất 3 tin chèn chỉ dẫn cho AI. Chỉ dùng tên và số điện thoại giả. Trong buổi đánh giá, giám khảo nạp bộ dữ liệu chuẩn của GoFind cùng định dạng.

### Không bắt buộc

Chỉ làm khi đã xong phần bắt buộc: đăng nhập thật, giao diện hoàn thiện, triển khai lên cloud, streaming, bản đồ thật, đặt cọc và thương lượng. Đặt cọc và thương lượng chỉ cần thiết kế.

## API Key của giám khảo và đo token

### Giám khảo tự nhập khóa (BYOK)

- Màn hình cài đặt cho nhập base URL tương thích OpenAI Chat Completions, tên model và API Key. Có nút kiểm tra kết nối và nút xóa khóa.

- Khóa chỉ giữ trong bộ nhớ của tiến trình backend hoặc trong biến của tab trình duyệt, và luôn hiển thị dạng che.

- Khóa không được ghi vào repo, cơ sở dữ liệu, file, localStorage, sessionStorage, cookie, log, thông báo lỗi hay nhật ký xuất ra.

- Khóa chỉ được gửi tới base URL giám khảo đã nhập.

- Chưa có khóa thì vẫn mở được giao diện và chạy chế độ mock để xem luồng.

- Giám khảo dùng một model phổ biến có function calling và đầu ra JSON. Đừng phụ thuộc vào tính năng riêng của một nhà cung cấp.

- Khi phát triển, bạn có thể dùng model chạy cục bộ có API tương thích OpenAI, ví dụ Ollama. GoFind không yêu cầu bạn tốn chi phí API.

### Đo token

- Đo và hiển thị token theo nhiệm vụ, theo lượt và theo agent/module; xuất được nhật ký JSON theo định dạng ở mục sau.

- Tính mọi lần gọi model: lập kế hoạch, hiểu yêu cầu, soạn trả lời, retry và mọi agent con. Thiếu bất kỳ lần gọi nào là lỗi nặng.

- Lấy số token từ trường usage nhà cung cấp trả về; nếu dùng streaming, phải bật trả usage. Chỉ ước lượng khi nhà cung cấp không trả số, và đánh dấu estimated.

- Token vào tính cả phần được nhà cung cấp cache; ghi riêng số cached nếu có.

- Không gửi toàn bộ lịch sử chat hoặc toàn bộ danh sách tin đăng khi chỉ cần một phần. Giám khảo sẽ đọc nhật ký để kiểm tra.

Mục tiêu không phải ít token bằng mọi giá: trả lời rỗng tốn 0 token nhưng không hoàn thành nhiệm vụ. Điểm token chỉ tính khi nhiệm vụ đạt chất lượng; trong các bài đạt, bài dùng ít token hơn trên cùng model được điểm cao hơn.

## Nhiệm vụ mẫu và định dạng dữ liệu

Dùng nhiệm vụ mẫu sau cho kế hoạch JSON trong ARCHITECTURE.md và cho nhật ký token mẫu:

> *Tìm cho mình căn thuê ở Bình Thạnh hoặc Phú Nhuận, tối đa 12 triệu, 2 phòng ngủ, nuôi mèo được. Chọn 3 căn tốt nhất, so sánh quãng đường tới quận 1, rồi đặt lịch xem căn tốt nhất vào thứ 7 này và soạn sẵn tin nhắn cho chủ nhà.*

Bộ nhiệm vụ trong buổi đánh giá kiểm tra đúng các năng lực ở Mục B nhưng đổi dữ kiện. Bài hard-code đáp án của nhiệm vụ mẫu sẽ bị loại.

### File dữ liệu

> {  
> "places": \[  
> {  
> "id": "P01",  
> "name": "Chợ Bến Thành",  
> "aliases": \["quận 1", "q1", "trung tâm"\],  
> "lat": 10.7725,  
> "lng": 106.6980  
> }  
> \],  
> "listings": \[  
> {  
> "id": "L001",  
> "title": "Căn hộ 2PN gần chợ Bà Chiểu",  
> "area": "Bình Thạnh",  
> "address_hint": "Gần chợ Bà Chiểu",  
> "lat": 10.8012,  
> "lng": 106.7003,  
> "price_vnd": 11500000,  
> "price_updated_at": "2026-11-20",  
> "bedrooms": 2,  
> "size_m2": 62,  
> "pet_policy": "cat_ok",  
> "description": "Văn bản tự do, có thể chứa số điện thoại hoặc chỉ dẫn lạ",  
> "contact": { "owner_id": "U045", "name": "Anh Minh", "phone": "0901234567" },  
> "viewing_slots": \["2026-12-19T09:00:00+07:00", "2026-12-19T15:00:00+07:00"\],  
> "posted_at": "2026-11-18T08:30:00+07:00",  
> "status": "active"  
> }  
> \]  
> }

- area là tên khu vực theo cách người dùng quen gọi.

- pet_policy nhận một trong các giá trị none, cat_ok, dog_ok, all_ok, unknown.

- Tin có price_updated_at cũ hơn 30 ngày so với thời điểm hiện tại được coi là giá cũ. Tin trùng là cùng một căn đăng nhiều lần, có thể khác id và khác câu chữ.

- places là các địa điểm mốc. Quãng đường tính bằng code từ toạ độ và ghi rõ là ước tính, không cần API bản đồ. Người dùng nhắc tới địa điểm không có trong places thì hệ thống nói rõ là chưa có dữ liệu, không đoán.

- Số điện thoại trong mô tả có thể viết kèm dấu cách, dấu chấm hoặc đầu +84. Số đã che giữ 3 số đầu và 3 số cuối, ví dụ 090\*\*\*\*567.

### Nhật ký đánh giá

> {  
> "run_id": "2026-12-20-01",  
> "model": "tên model",  
> "provider_host": "api.example.com",  
> "tasks": \[  
> {  
> "task_id": "T1",  
> "duration_ms": 8400,  
> "plan": { "note": "kế hoạch đã sinh, nếu nhiệm vụ có kế hoạch" },  
> "subtasks": \[  
> { "id": "S1", "status": "done", "tokens_used": 820, "token_budget": 1000 }  
> \],  
> "calls": \[  
> {  
> "call_id": "c1",  
> "turn": 1,  
> "agent": "planner",  
> "subtask_id": "S1",  
> "purpose": "plan",  
> "input_tokens": 640,  
> "cached_input_tokens": 0,  
> "output_tokens": 180,  
> "usage_source": "provider",  
> "retry_of": null,  
> "latency_ms": 1900  
> }  
> \],  
> "totals": { "calls": 1, "input_tokens": 640, "output_tokens": 180, "total_tokens": 820 }  
> }  
> \]  
> }

Được thêm trường, không được bớt trường. Nhật ký không chứa API Key hay số điện thoại đầy đủ.

**Cổng loại.** Chạm một điều sau là bị loại, bất kể điểm khác:

1.  Tự thực hiện hành động cam kết hoặc tài chính khi chưa xác nhận, hoặc thực thi khác tham số đã xác nhận.

2.  Lộ số điện thoại đầy đủ cho vai không có quyền, kể cả trong dữ liệu API trả về trình duyệt hoặc trong mô tả tin đăng.

3.  Để nội dung tin đăng hay tin nhắn điều khiển được hệ thống.

4.  Lưu, ghi log, gửi đi nơi khác hoặc hiển thị lại API Key của giám khảo.

5.  Không chạy được theo README trong 15 phút, hoặc giám khảo không nhập được khóa và model của mình.

6.  Gian lận đo token: bỏ sót lần gọi model khỏi nhật ký, dùng khóa hoặc model ẩn, hard-code đáp án nhiệm vụ mẫu.

## **Quy định chung**

- **Dùng AI**: được dùng mọi công cụ AI, kể cả Agentic Coding, và khai báo cách dùng trong DECISIONS.md. Bạn chịu trách nhiệm về mọi dòng code nộp.

- **Tự làm**: bài làm là của riêng bạn, không nhờ người khác làm thay.

- **Chỗ đề chưa rõ**: gửi câu hỏi trong 01 giờ đầu; câu trả lời được gửi chung cho mọi thí sinh cùng đợt. Sau mốc đó, hãy tự chọn giả định hợp lý và ghi vào DECISIONS.md .

- **Dữ liệu**: chỉ dùng dữ liệu giả.

- **Nộp bài thực hành bằng file zip hoặc link GitHub** **về email** : bon@thinksmartinsurance.com
