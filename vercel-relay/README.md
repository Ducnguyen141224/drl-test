# IUH relay on Vercel Hobby

Cập nhật 08/12/2026: đã sửa CAPTCHA theo form IUH mới và triển khai; xem [biên bản sửa đăng nhập](../cloudflare/LOGIN_FIX_2026-12-08.md). Chủ bot đã đăng nhập lại thành công; Worker đọc bảng qua phiên mới trả ready, không lỗi.

Relay Node.js riêng cho bot IUH. Chỉ phần kết nối IUH chuyển sang Vercel; Telegram, D1, cookie mã hóa, quota người dùng và cron mỗi phút vẫn ở Worker hiện có. Bản local và nội dung thông báo giữ nguyên. Không commit/push bản cloud lên Git.

## Trạng thái

Đã triển khai ngày 04/11/2026 vào project Hobby riêng và chuyển Worker production sang relay. Chủ bot đã tự duyệt CLI/MFA và đăng nhập IUH thành công qua CAPTCHA.

- Vercel thật → IUH: form và CAPTCHA HTTP 200; thiếu secret trả JSON 401; hai lượt đọc mất 1.160 ms ở lần kiểm chứng trước chuyển.
- Worker production → Vercel → IUH: diagnostic trả ảnh JPEG 2.463 byte và tạo phiên CAPTCHA mã hóa thành công.
- Lượt đọc đã xác thực lúc 21:18:37 (Việt Nam) ngày 04/11/2026: `auth=ready`, 2 hoạt động, `lastError=null`, webhook không có update tồn/lỗi.
- Worker version: `d127e6f2-6805-4d98-86f2-219857deed12`; cron mỗi phút và nội dung/quota cũ giữ nguyên.
- Cron tự chạy tiếp thành công lúc 21:19:44 (Việt Nam) cùng ngày, không cần ép đọc từ máy local.
- 68 kiểm thử tổng thể đạt, gồm các kiểm tra Vercel và bộ cloud 65 kiểm tra con. Không push/commit Git.

Endpoint relay: `https://iuh-drl-relay-ducnguyen141224.vercel.app/api/iuh`. GET vào endpoint hoặc truy cập thiếu secret không phải cách đăng nhập bot. Đăng nhập từ liên kết mới do lệnh Telegram `/dangnhap` tạo.

## Giới hạn và thông tin riêng

- Chỉ team `duc-nguyen1412-s-projects` có `billing.plan = hobby`; script từ chối Pro, trial và trạng thái không rõ. Đọc lại plan ngay trước triển khai và kiểm tra live.
- Project riêng `iuh-drl-relay-ducnguyen141224`. Không dùng Git integration, không đổi các project đang có, không tạo database/storage/add-on hoặc cron Vercel.
- Một Node.js function tại `/api/iuh`, khu vực Singapore `sin1`, tối đa 15 giây. Kết nối IUH tối đa 8 giây/lượt.
- Khóa ngẫu nhiên 32 byte lưu dưới dạng Vercel Secret và Cloudflare Secret. Không có token Telegram trên Vercel. Không ghi mật khẩu/cookie vào log hoặc lưu chúng tại relay.
- Đích HTTPS cố định IUH, chỉ các đường dẫn đọc/form/CAPTCHA đã cho phép. POST chỉ được gửi tới trang đăng nhập; không tự đăng ký hoạt động. Không tắt kiểm tra chứng chỉ hoặc theo redirect ngoài IUH.
- Request tối đa 24 KB, phản hồi IUH tối đa 1 MB. Bộ đếm 30 lượt/phút, 2.000/ngày ở từng instance có thể reset khi instance khởi động lại; đây không phải hạn mức toàn tài khoản.
- Hobby có quota dùng chung với các project khác trong team. Hết quota có thể bị dừng tính năng. Không tự nâng Pro, thêm thẻ hoặc bật dịch vụ trả phí để vượt hạn mức. Gói miễn phí không có cam kết hoạt động vĩnh viễn.
- Vercel nhận MSSV, mật khẩu/CAPTCHA và cookie khi xử lý yêu cầu đăng nhập/đọc IUH qua relay; dữ liệu này chỉ ở bộ nhớ trong lượt xử lý. Chủ bot tự nhập thông tin trên trang đăng nhập hiện có sau khi đường kết nối được kiểm chứng.

## Thao tác

CLI chính thức 65.11.0 được cài tại `.private/cli`, cấu hình đăng nhập ở `.private/auth`. Cả hai bị loại khỏi Git và gói triển khai.

```powershell
cd D:\tool\tool_drl\vercel-relay
npm test
node .private/cli/node_modules/vercel/dist/index.js --global-config .private/auth login
node scripts/manage.mjs plan
node scripts/manage.mjs deploy
node scripts/manage.mjs check
node scripts/manage.mjs status
```

Script deploy chỉ sao chép `api`, `src`, `certs`, `package.json`, `vercel.json` vào staging mới rồi tải staging lên Vercel. Secret được gửi riêng qua stdin tới CLI env, không dùng tham số command line hoặc URL. `.private`, test, log, script quản trị và dữ liệu bot không được tải lên.

Live check xác nhận endpoint từ chối khi thiếu secret, sau đó chỉ lấy form và CAPTCHA công khai. Không tự gửi mật khẩu hoặc lấy cookie IUH đang lưu. Bằng chứng đạt phải còn hạn 30 phút, khớp đúng endpoint, secret và gói Hobby trước khi đổi Worker.

```powershell
cd D:\tool\tool_drl\cloudflare
# Cần xác nhận Workers Free mới trong 30 phút trước thao tác.
node scripts/manage.mjs vercel-relay-enable
node scripts/manage.mjs login-diagnostic

# Nếu cần trở về kết nối trực tiếp, không xóa D1/trạng thái bot:
node scripts/manage.mjs vercel-relay-disable
```

Trở về kết nối trực tiếp không được coi là sửa lỗi chứng chỉ 526 hiện tại. Không tự lặp login POST sau lỗi. Sau khi relay đạt, chủ bot gửi `/dangnhap` và tự nhập CAPTCHA để tạo phiên mới; bot sẽ tự kiểm tra và thông báo theo các luật hiện có.

Nguồn: [Vercel Hobby](https://vercel.com/docs/plans/hobby), [Node.js runtime](https://vercel.com/docs/functions/runtimes/node-js), [cấu hình Functions](https://vercel.com/docs/project-configuration/vercel-json).
