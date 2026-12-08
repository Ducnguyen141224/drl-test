# Kiểm thử cuối bản cloud — 11/10/2026

## Kết luận

Bot đang hoạt động, chưa thấy chi phí của bot phát sinh; **chưa thể kết luận không còn lỗi**. Đã tái hiện hai lỗi biên trong môi trường cô lập và thấy một rủi ro CPU. Không sửa mã production, không triển khai, không nâng gói, không commit/push Git trong lượt kiểm tra này.

Bản production: `fa226232-f799-4f12-b4da-6ccac07168ba`, 100% traffic. Trạng thái cuối đọc lúc 20:06:31 giờ Việt Nam: active=true, phiên IUH còn hoạt động, 1 sự kiện, lastError=null, hàng đợi=0, webhook pending=0, webhook error=null. Cron tăng từ 63 lên 71 và thời điểm kiểm tra cập nhật tự động, không gọi kiểm tra IUH thủ công trong lượt audit.

## Phát hiện cần xử lý

### P2 — /stop bị chặn khi hết quota lệnh

- `src/worker.mjs:77`: claimCommand chạy trước nhánh /stop.
- Đã tái hiện với người dùng đủ 20 lệnh/ngày: gửi /stop chỉ nhận cảnh báo quota, subscribers.active vẫn bằng 1.
- Hậu quả: người dùng không tắt nhận thông báo ngay được khi hết quota.
- Đề xuất: cho thao tác hủy đăng ký đi ngoài quota lệnh thông thường, vẫn bảo đảm kiểm tra nguồn webhook và chống xử lý trùng.

### P2 — Cảnh báo hết phiên có thể mất khi hàng đợi đủ 1.000 mục

- `src/worker.mjs:34`: xóa session trước khi enqueue cảnh báo; enqueue có thể không chèn được khi chạm trần hàng đợi.
- Đã tái hiện: lấp đầy 1.000 mục trong DB giả, upstream trả trang đăng nhập, session bị xóa nhưng không có cảnh báo. Sau khi làm trống hàng đợi giả, lượt poll tiếp theo không tạo lại cảnh báo.
- Hiện production có hàng đợi 0; đây là tình huống biên, không phải lỗi đang xảy ra trên tài khoản thật.
- Đề xuất: lưu trạng thái cảnh báo chờ bền vững cùng thay đổi session rồi thử đưa vào hàng đợi lại khi có chỗ.

### Rủi ro CPU Free — chưa thể bảo đảm luôn dưới giới hạn

- Dashboard 24 giờ, tất cả phiên bản: 156 invocations, errors=0, exceeded CPU=0, exceeded memory=0.
- Median CPU của bản production hiện tại: 2,56 ms.
- Biểu đồ tổng tất cả phiên bản: P50=4,08 ms, P90=9,42 ms, P99=19,61 ms. Không tách được P99 riêng bản hiện tại trong lần đọc này; không quy toàn bộ số liệu tổng cho bản mới.
- Free công bố giới hạn CPU 10 ms cho cả HTTP và Cron. Runtime có độ linh hoạt cho lần vượt giới hạn không thường xuyên; vượt thường xuyên có thể bị kết thúc với lỗi 1102. Vì vậy errors=0 hiện tại không chứng minh khả năng chạy vô hạn dưới mọi tải.
- Đề xuất: tối ưu/parsing theo từng lượt nhỏ, đo riêng thao tác CAPTCHA và fan-out sau tối ưu; không tự nâng Paid.
- Nguồn: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/).

## Kiểm thử đã đạt

- Bộ Node tests: 32/32 đạt; bộ kiểm tra cloud bên trong báo 31 checks đạt. Đây là các bộ đếm lồng nhau, không cộng thành 63 test độc lập.
- Bao gồm: nhận diện sự kiện mới/mở lại; baseline không gửi lại; phiên mã hóa; login một lần/TTL; form CAPTCHA có btLogin; origin; không lưu mật khẩu; quota chủ bot/người dùng; ưu tiên hàng đợi; retry; fan-out giả 100 người; tên người đăng ký; kiểm tra phiên trước khi gửi link; thông báo trung tính.
- Kiểm tra biên bổ sung bằng `scripts/audit-boundaries.mjs` dùng Miniflare, DB/upstream/token giả; tái hiện hai lỗi trên, không làm đầy hay xóa dữ liệu production.
- Production: /health=200; /admin/status thiếu xác thực=401; /telegram thiếu secret=401; auth ticket sai=401; origin sai=403; endpoint test /__ticket=404; trang login có no-store và CSP.
- Gửi đúng một thông báo kiểm thử tới chủ bot; Telegram API xác nhận chấp nhận. Không phát thông báo sự kiện giả cho người đăng ký khác.
- D1 quick_check=ok; 4 người nhận đang bật, không thiếu tên; không có lease bị giữ tại lần kiểm tra.
- npm audit --omit=dev: 0 lỗ hổng phụ thuộc production được báo; không bao gồm audit toàn bộ dev dependencies hay kiểm toán bảo mật chuyên sâu.
- Local task IUH-DRL-Local vẫn Disabled, tránh chạy song song.
- Worker chỉ có một Cron mỗi phút và một D1 binding; không dùng R2, Browser Rendering/Browser Run, Queues hay Durable Objects. Logpush/tail không bật; dashboard xác nhận Workers Logs và Traces Disabled. Route probe cũ và preview đã tắt.
- CLI quản trị ban đầu gặp OAuth hết hạn; refresh credential sẵn có rồi đọc lại thành công. Không phải lỗi bot/webhook; không mở rộng quyền.

## Phí và giới hạn

Đã dùng computer-use đọc trực tiếp Plans, Subscriptions, Billable usage, Invoices, Worker Metrics và D1 Metrics của tài khoản; không nhấn Upgrade hoặc thay đổi đăng ký dịch vụ. Firecrawl không khả dụng trong phiên này nên tài liệu giá được đối chiếu qua công cụ web với trang chính thức.

- Workers: **Free, $0, Current plan**; giới hạn công bố 100.000 request/ngày, CPU 10 ms/lượt. Giữ Free và không bật thêm dịch vụ trả phí thì bot Worker/D1 này không có overage tính phí; chạm quota có thể ngừng/lỗi thay vì tự nâng gói.
- D1 của bot: khoảng 77,82 kB; dashboard 24 giờ hiển thị khoảng 2 nghìn rows read, 561–565 rows written (số liệu các biểu đồ có độ trễ khác nhau). Free có 5 triệu rows read/ngày, 100 nghìn rows written/ngày, tổng lưu trữ 5 GB. Hạn mức là dùng chung tài khoản, không phải riêng bot.
- **Tài khoản có R2 Paid Active**, ngoài phạm vi bot. Màn hình billable usage đang lọc sản phẩm R2 cho kỳ 05/10–04/11: chi phí quan sát tới 11/10=$0, dự phóng=$0, usage trong included tier. R2 Paid không đồng nghĩa đã bị tính tiền, nhưng có thể tính phí tương lai khi vượt allowance hoặc dùng lớp lưu trữ khác. Không tắt/hủy R2 của người dùng.
- Invoices hiện báo chưa có hóa đơn. Không kiểm tra lịch sử ngân hàng/ủy quyền thẻ; không khẳng định tuyệt đối tài khoản không thể bị trừ tiền.
- Quota phần mềm và cảnh báo ngân sách không phải hard spending cap của toàn bộ tài khoản. Nếu tài khoản được nâng Workers Paid sau này, biến FREE_ONLY không tự phát hiện được việc đổi gói; không coi tên biến này là khóa thanh toán.
- Số liệu hiện mới là cửa sổ ngắn, không phải soak test nhiều ngày hay bảo đảm mọi tải/tấn công. Không vô hiệu hóa phiên thật để ép CAPTCHA lại; nhánh này được kiểm tra cô lập và dựa trên lần đăng nhập thật thành công trước đó.

Nguồn giá chính thức: [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [R2 pricing](https://developers.cloudflare.com/r2/pricing/).

## Thay đổi local trong lượt audit

Chỉ bổ sung báo cáo này và hai script chẩn đoán `scripts/audit-readonly.mjs`, `scripts/audit-boundaries.mjs`. Bản local, thông tin đăng nhập, cấu hình production và lịch bot không bị sửa. Các thay đổi có sẵn trong README và các thư mục cloud chưa theo dõi Git được giữ nguyên. Không push bản cloud lên Git.
