# IUH HTTPS relay for Azure Functions

Trạng thái: đã chuẩn bị mã và kiểm thử local; chưa triển khai Azure, chưa đổi Worker production. Azure hiện chưa có subscription được kích hoạt: bước xác minh sinh viên báo “Unable to confirm your University ID”.

Chủ bot để phần đăng ký Azure làm sau. Bằng chứng ngày 04/11/2026: 50 kiểm thử tổng thể đạt (gồm 17 kiểm thử relay/điều kiện triển khai và bộ cloud 65 kiểm tra con); Worker runtime local → relay → IUH thật lấy được form/CAPTCHA và phiên mã hóa trong 441 ms. ZIP 635.508 byte được kiểm tra có 275 entry, không có secret, test hoặc cache. Script PowerShell đã qua kiểm tra cú pháp và dừng an toàn khi thiếu Azure CLI. Chưa kiểm chứng tạo tài nguyên ARM, triển khai ZIP lên Azure, truy cập IUH từ Azure, đăng nhập thật hoặc chuyển Worker production.

Relay chạy bằng Node.js 22 trở lên. Worker vẫn quản lý Telegram, quota, lịch đọc mỗi phút và D1. Relay chỉ chuyển các yêu cầu IUH đã cho phép; không nhận token Telegram, không lưu mật khẩu/cookie và không ghi nội dung yêu cầu vào log. Chỉ POST đăng nhập được phép ghi tới IUH; không có chức năng đăng ký hoạt động tự động.

## Hợp đồng kết nối

`POST /api/iuh` yêu cầu đồng thời Azure Function key (`x-functions-key`) và `Authorization: Bearer <IUH_RELAY_SECRET>` với secret ngẫu nhiên 32 byte dạng hex. Mọi kết nối ngoài máy dùng HTTPS.

JSON yêu cầu: `{path, method, headers, body?}`. Đích cố định `https://doantn.iuh.edu.vn`. Đường dẫn cho phép: `/login.html`, `/components/com_contact/captcha.php`, `/doanvien.html@211@Tra-cuu`, `/doanvien.html`, `/`. Không cho URL tùy ý, query đăng ký hoạt động, hay POST ngoài `/login.html`.

HTTP 200 của relay chứa `{status, headers, body}`: status của IUH, danh sách header cần thiết (giữ riêng từng Set-Cookie), và body base64. Redirect IUH do Worker kiểm tra cùng origin trước khi theo. Relay không theo redirect. Lỗi relay trả mã cố định, không đưa thông tin riêng vào phản hồi. POST lỗi không tự thử lại.

## Chứng chỉ và giới hạn

- Chỉ bổ sung intermediate công khai đã xác minh chữ ký tới root DigiCert có trong Node. Agent vẫn bật xác thực chứng chỉ, hostname và hạn hiệu lực; không thay đổi trust store toàn hệ thống.
- Timeout IUH 8 giây/lượt, body IUH tối đa 1 MB, request JSON tối đa 24 KB. Worker chờ relay tối đa 20 giây/lượt (gồm cold start).
- Bộ đếm 30 request/phút, 2.000/ngày **trên mỗi instance**. Bộ đếm này có thể reset khi khởi động lại và không phải giới hạn thanh toán toàn tài khoản.
- Chốt bảo vệ chi phí trước triển khai: subscription Azure for Students đang Enabled, Spending limit đang On. Không nâng Pay-as-you-go, không gỡ spending limit, không Marketplace hay dịch vụ ngoài phạm vi credit. Storage và lưu lượng cũng có thể tiêu credit; không khẳng định Azure không tiêu credit.
- Mẫu triển khai dự kiến Windows Consumption Y1 (Node.js 22), tối đa 1 instance và dailyMemoryTimeQuota 3.600 GB-s. Đây là giới hạn compute, không bao gồm storage/lưu lượng hay thay thế Spending limit. Plan này được chọn để có các chốt trên; Azure hiện khuyến nghị Flex Consumption cho ứng dụng mới, nhưng chưa kiểm chứng Flex trên tài khoản này. Không tự chuyển plan hoặc nâng gói nếu Azure từ chối quota/khu vực.

## Kiểm chứng và đóng gói

```powershell
cd D:\tool\tool_drl\azure-relay
npm ci --ignore-scripts
npm test
node scripts/diagnostic.mjs
node scripts/diagnostic-worker.mjs
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/package.ps1
```

`diagnostic` chỉ lấy form/CAPTCHA công khai, cookie tạm ở bộ nhớ. `diagnostic-worker` chạy Worker runtime local → relay Node → IUH thật; chưa chứng minh mạng Azure truy cập IUH được. `npm test` dùng IUH giả lập để kiểm tra lỗi, redirect, cookie và không tự gửi lại mật khẩu; không xác minh đăng nhập thật.

Gói ZIP trong `.private/` chỉ có source runtime, chứng chỉ công khai và dependency theo lockfile; không gồm secret, test hay cache Miniflare. Không push bản cloud/relay lên Git theo yêu cầu chủ bot.

## Script triển khai chờ tài khoản

Sau khi đăng ký hoàn tất, cần Azure CLI chính thức và đăng nhập `az login`. Các lệnh dưới **chưa được chạy với Azure thật**. Không đăng nhập, tạo subscription hay chấp nhận điều khoản thay cho chủ tài khoản.

```powershell
# Chỉ đọc subscription, kiểm tra Students + Spending limit, chuẩn bị file local.
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/deploy.ps1 -SubscriptionId YOUR_SUBSCRIPTION_ID -PreflightOnly

# Tạo/cập nhật đúng resource group riêng, xác thực ARM, deploy ZIP và thử form/CAPTCHA.
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/deploy.ps1 -SubscriptionId YOUR_SUBSCRIPTION_ID

# Thử lại đường Azure mà không nhập mật khẩu hay chuyển Worker.
node scripts/check-remote.mjs
```

`deploy.ps1` đọc lại subscription ngay trước tạo tài nguyên, từ chối các offer không nhận diện, và không đụng resource group trùng tên không có tag của relay. Không chứa thao tác nâng tài khoản hay gỡ Spending limit. Một lỗi giữa chừng có thể để lại tài nguyên relay đã tạo; script không tự xóa dữ liệu hoặc nâng plan để sửa lỗi.

Sau khi Azure thật vượt kiểm tra, script sau yêu cầu cả bằng chứng Azure đạt và xác nhận Workers Free trong 30 phút:

```powershell
cd D:\tool\tool_drl\cloudflare
node scripts/manage.mjs relay-enable
# Quay về kết nối trực tiếp nếu cần (không xóa D1 hoặc trạng thái bot):
node scripts/manage.mjs relay-disable
```

Thao tác enable không tự đăng nhập IUH. Nếu diagnostic cuối trên Worker thất bại, nó gỡ cấu hình relay để trở về kết nối trực tiếp. IUH trực tiếp hiện còn lỗi 526; rollback không được coi là đã sửa lỗi IUH. Các thao tác cloud này chỉ chạy sau khi chủ tài khoản hoàn tất đăng ký và môi trường thật được kiểm chứng.

## Trước khi chuyển bot

1. Chủ tài khoản hoàn tất Azure for Students và điều khoản đăng ký; xác nhận subscription + spending limit.
2. Triển khai relay riêng, hai khóa bí mật, HTTPS-only; không bật log body/App Insights hoặc always-ready có phí khi chưa cần.
3. Thử form và CAPTCHA trên Azure thật; kiểm tra 401 khi thiếu key, timeout/lỗi có giới hạn. Chưa gửi cookie IUH đang lưu hoặc mật khẩu thật cho tới khi đường kết nối đạt.
4. Lưu `IUH_RELAY_URL`, `IUH_RELAY_SECRET`, `IUH_RELAY_FUNCTION_KEY` vào Cloudflare Secrets. Xác nhận Workers Free trước khi triển khai code đã kiểm thử. Không đổi cron, quota hay nội dung thông báo.
5. Chạy diagnostic từ Worker production, sau đó chủ bot tự đăng nhập CAPTCHA qua `/dangnhap`. Xác nhận đọc bảng mới và thông báo tự động.
6. Nếu relay không đạt, giữ production hiện tại. Không gửi lại login POST tự động hoặc hạ mức xác thực HTTPS.

Nguồn cấu hình: [Azure Node model v4](https://learn.microsoft.com/en-us/azure/azure-functions/functions-reference-node), [Azure spending limit](https://learn.microsoft.com/en-us/azure/cost-management-billing/manage/spending-limit).
