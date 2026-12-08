# Vercel relay migration — 04/11/2026

Đã chuyển phần kết nối IUH của Worker `iuh-drl-cloud` sang project Vercel riêng `iuh-drl-relay-ducnguyen141224`. Telegram webhook, D1, phiên IUH mã hóa và lịch cron vẫn ở Cloudflare. Không thay bản local hoặc push bản cloud lên Git.

## Bằng chứng

- Dashboard Workers: Free $0 / Current plan ngay trước chuyển; cấu hình `FREE_ONLY=true`, cron `* * * * *`, D1 hiện có, không thêm sản phẩm tính phí.
- Vercel API và dashboard: đúng team `duc-nguyen1412-s-projects`, plan Hobby, production READY. Không nâng Pro/trial, thêm thẻ hoặc tạo add-on/storage/database.
- Relay thiếu secret trả JSON 401. Relay thật lấy được form và CAPTCHA IUH qua HTTPS xác thực; bổ sung intermediate công khai có chữ ký tới DigiCert root đã tin cậy, không tắt xác thực chứng chỉ/hostname.
- Worker diagnostic sau chuyển lấy JPEG 2.463 byte thành công; không xuất ảnh, cookie, secret hoặc phiên CAPTCHA ra console.
- Chủ bot tự xác nhận đăng nhập IUH thành công. Lượt đọc xác thực lúc `2026-11-04T14:18:37.691Z` trả `auth=ready`, 2 hoạt động, `lastError=null`. Webhook pending 0, không lỗi.
- Cron tự chạy tiếp lúc `2026-11-04T14:19:44.426Z` (21:19:44 Việt Nam), phiên còn hợp lệ, 2 hoạt động và không lỗi. Đã kiểm chứng bot tiếp tục đọc mà không cần giữ máy local hoạt động.
- Worker version `d127e6f2-6805-4d98-86f2-219857deed12`.
- 68 kiểm thử tổng thể đạt. Bộ cloud 65 kiểm tra con vẫn đạt; bản Azure cũ vẫn giữ riêng, chưa triển khai Azure.

## Giới hạn giữ nguyên

Mỗi phút đọc IUH, tối đa 6 tin/lượt drain; quota lệnh người dùng/chủ bot/đăng nhập không đổi. Thông báo tự động vẫn theo luật cũ, tên người đăng ký và nhóm được duyệt vẫn giữ; không thêm @everyone hoặc tên nhà cung cấp vào tin nhắn.

Relay không lưu mật khẩu/cookie. MSSV, mật khẩu, CAPTCHA/cookie đi qua relay Vercel bằng HTTPS trong bộ nhớ khi đăng nhập/đọc IUH; cookie lâu dài vẫn mã hóa ở D1. Không có token Telegram trên Vercel. Source staging chỉ gồm runtime và chứng chỉ công khai, không gồm `.private`, dữ liệu bot, test hoặc file môi trường.

Hobby và Workers Free có quota; không cam kết dịch vụ miễn phí vĩnh viễn hoặc không gián đoạn. Quota Vercel dùng chung với các project khác trong team. Bộ đếm relay ở từng instance không thay thế hạn mức tài khoản.

## Vận hành

`vercel-relay/scripts/manage.mjs plan|status|check` để đọc plan/trạng thái hoặc thử form/CAPTCHA công khai. `cloudflare/scripts/manage.mjs login-diagnostic|status|audit` để kiểm tra đường Worker, phiên, webhook và tài nguyên.

`cloudflare/scripts/manage.mjs vercel-relay-disable` gỡ hai binding relay và trở về đường trực tiếp (cần bằng chứng Workers Free mới). Không xóa D1. Đường trực tiếp trước chuyển vẫn gặp 526, nên rollback không được coi là khắc phục lỗi IUH. Không tự gửi lại login POST sau lỗi.

Hàng đợi đã có 11 mục cũ hết số lần thử trước khi chuyển; không tự đặt lại số lần thử để tránh gửi lại thông báo cũ. Tin mới tiếp tục theo outbox/quota hiện có.
