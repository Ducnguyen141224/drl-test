# Đánh giá Cloudflare Free cho bot IUH

Kiểm tra ngày 11/10/2026, giờ Việt Nam; cập nhật đăng nhập CAPTCHA và CPU sau 18:40.

## Kết luận

Cloudflare Workers đã vượt qua kiểm chứng đọc sự kiện và đăng nhập mới bằng CAPTCHA do người dùng tự nhập. Cả hai đều chạy từ Cloudflare Singapore, không cần trình duyệt cloud. CPU các mẫu đọc bảng, lấy CAPTCHA và đăng nhập là 3, 7 và 4 ms, dưới giới hạn Free 10 ms. Dashboard xác nhận tài khoản đang dùng Free. Đây là bằng chứng khả thi cho các bước riêng; chưa triển khai hay kiểm thử D1/Cron/webhook Telegram và chưa đảm bảo tải dài hạn.

## Bằng chứng thực tế

Chạy `node scripts/check-cloudflare-http.js` với phiên cục bộ đã lưu. Script chỉ đọc trang và dùng Chrome không có JavaScript/mạng để kiểm tra HTML trả về; không đăng nhập, không đăng ký hoạt động, không sửa phiên hoặc gọi Telegram. Cookie chỉ gửi tới IUH, không in ra báo cáo.

- GET trang tra cứu không có cookie: HTTP 200 nhưng không có bảng hoạt động. Không thể chỉ dựa vào HTTP 200 để kết luận còn đăng nhập.
- GET cùng URL với cookie phiên: HTTP 200, có `table.tblDoanvien`, một hoạt động với đủ tên, học kỳ, điểm, hạn và trạng thái trong HTML gốc.
- ID hoạt động khớp dữ liệu bot local. Các lần thử đều đọc được bảng mà không chạy JavaScript của IUH.
- GET `/login.html`: form POST có các trường `mssv`, `password`, `security_code` và nút gửi `btLogin`.
- GET ảnh CAPTCHA bằng cookie của phiên đăng nhập tạm: HTTP 200, `image/jpeg`, 2.469 byte ở lần thử cuối.
- Trang có tải thư viện reCAPTCHA nhưng không thấy widget hoặc tham chiếu reCAPTCHA trong script inline. Lần đăng nhập HTTP đã thành công với CAPTCHA ảnh; không khẳng định chính sách IUH sau này vẫn như hiện tại.

## Bản thử Workers tách riêng

Mã ở `cloudflare-probe/`, có package và dependency riêng. Không sửa package,
mã nguồn, cookie, dữ liệu hay tác vụ Windows của bản local. Không dùng Telegram
token, chưa đổi webhook và chưa bật Cron.

- Kiểm thử parser bằng HTMLRewriter trong workerd: đạt, bao gồm HTML entities,
  nội dung lồng thẻ và phân biệt hàng có điều khiển đăng ký.
- Thử workerd/Miniflare gọi trực tiếp IUH: không cookie thì không có bảng;
  có cookie thì đọc được một hoạt động. Các trường khớp `data/events-state.json`
  tại thời điểm thử.
- API thử yêu cầu bearer secret, mặc định từ chối khi chưa cấu hình.
- `request.cf.colo` ở local có thể là dữ liệu giả lập; không phải bằng chứng
  request được thực thi trên Cloudflare edge. `elapsedMs` không phải CPU time.
- Chủ tài khoản đã xác nhận OAuth; Worker thử riêng đã triển khai và endpoint có bảo vệ.

## Kết quả Cloudflare edge thật

Worker: `https://iuh-http-feasibility-probe.iuh-cloudflare-probe.workers.dev`.
Lần thử lúc 18:26 ngày 11/10/2026 (UTC+7), báo cáo đầy đủ tại
`cloudflare-probe/results/remote-check.json` (được bỏ qua trong Git).

- Endpoint không có bearer: bị từ chối HTTP 401.
- GET IUH từ Worker Singapore (`SIN`), không cookie: HTTP 200, không có bảng.
- GET có cookie: HTTP 200, có bảng, đọc được một hoạt động ID `4188`;
  tên, học kỳ `1/2026 - 2027`, điểm `2`, hạn `11-10-2026`, trạng thái
  `Đã đủ số lượng` khớp lần thử local.
- Thời gian bao gồm mạng ở lần có cookie là 558 ms, không phải CPU time.
- Người dùng đã cho phép gửi cookie IUH tới Worker thử. Cookie chỉ xử lý trong
  bộ nhớ request rồi gửi tới IUH; không lưu trong Cloudflare Secrets, D1 hay log.
  Chỉ mã bearer ngẫu nhiên `PROBE_TOKEN` được đặt làm Cloudflare Secret.
- HTTPS của subdomain mới ban đầu lỗi bắt tay TLS; sau đó hoạt động bình thường.
  Chưa xác định chắc nguyên nhân, không vô hiệu hóa kiểm tra TLS để thử cookie.
- Chưa có lịch chạy tự động; Worker chỉ làm việc khi gọi thủ công. Không thay đổi
  webhook Telegram hoặc tác vụ Windows. `IUH-DRL-Local` vẫn ở trạng thái Running.

## Đăng nhập CAPTCHA và CPU đã kiểm chứng

Người dùng tự nhập MSSV, mật khẩu và CAPTCHA trong trang thử HTTPS, không đưa
thông tin vào chat. Vé đăng nhập và trạng thái CAPTCHA được mã hóa AES-GCM,
hết hạn sau 10 phút, kiểm tra mục đích và cùng mã phiên. CAPTCHA lấy bằng đúng
cookie tạm trước khi gửi form. Không giải CAPTCHA tự động và không lưu mật khẩu.

Lần đầu bản thử thiếu trường nút submit `btLogin`, nên chưa nhận được bảng sau
đăng nhập. Đã bổ sung trường này từ form gốc và thêm kiểm thử hồi quy. Sau đó
người dùng thử lại: lúc **18:40:14**, Worker trả `newLoginVerified: true`, đọc
được 1 sự kiện, `colo: SIN`. Phiên mới chỉ dùng trong phép thử, không được ghi
đè vào file local hoặc lưu lâu dài trên cloud.

CPU lấy từ **Workers Observability → View invocation**, không tính từ đồng hồ
trong mã. Các mẫu HTTP trên Free:

| Tác vụ | Thời điểm (UTC+7) | CPU | Wall time | HTTP |
| --- | --- | --- | --- | --- |
| Đọc bảng có cookie `/check` | 18:37:38.356 | 3 ms | 596 ms | 200 |
| Lấy CAPTCHA, mã hóa phiên `/auth/begin` | 18:39:58.952 | 7 ms | 432 ms | 200 |
| Đăng nhập mới, kiểm tra bảng `/auth/submit` | 18:40:14.150 | 4 ms | 434 ms | 200 |

Báo cáo đã lọc dữ liệu nhạy cảm, gồm invocation ID để đối chiếu:
`cloudflare-probe/results/login-cpu-check.json` (không đưa lên Git).
API telemetry trả HTTP 403 với quyền OAuth hiện có; đã dùng giao diện dashboard
để đọc thay thế, không cấp thêm quyền hoặc nâng cấp gói trả phí.

Đây là ba mẫu tác vụ riêng, không phải p95/p99, kiểm thử tải, Cron thực tế hay
cam kết mỗi lần đều dưới 10 ms. Bước CAPTCHA gần giới hạn hơn; cần tiếp tục đo
khi tích hợp D1, lưu phiên, lọc sự kiện và gửi Telegram. Khi bảng sự kiện lớn
hơn, CPU có thể tăng. Thời gian chờ mạng không tính vào CPU.

Sau khi thử thành công, phiên cũ vẫn đọc được bảng lúc **18:41:37**. Bot local
không bị thay đổi. Luồng đăng nhập thử được đóng mặc định bằng
`LOGIN_PROBE_ENABLED=false`; log invocation cũng được tắt lại sau đo. Trang kết
quả đã mở có thể còn hiển thị thành công, nhưng không nhận đăng nhập mới.

## Thiết kế bot cloud đầy đủ (chưa triển khai)

1. Worker Cron chạy mỗi phút, GET IUH với cookie, đọc bảng bằng HTMLRewriter, so sánh ID/trạng thái và tạo hàng đợi thông báo.
2. D1 lưu sự kiện, người đăng ký, trạng thái phiên và tiến độ gửi cho từng người nhận. Dùng truy vấn có chỉ mục và chỉ cập nhật bản ghi cần thiết.
3. Telegram nhận lệnh qua webhook có kiểm tra secret; giữ quyền chủ bot và thành viên như bản local. Khi chuyển sang webhook phải dừng bộ nhận lệnh getUpdates local.
4. `/dangnhap` chỉ dành cho chủ bot, cung cấp liên kết đăng nhập HTTPS ngắn hạn. Luồng CAPTCHA/POST/kiểm tra bảng đã thử riêng thành công. Còn phải tích hợp vé một lần, giới hạn lượt thử, lưu cookie mã hóa, kiểm tra quyền quản trị và Telegram; tính năng cloud đầy đủ chưa hoạt động.
5. Mật khẩu không đưa vào tin nhắn Telegram, log hoặc URL; cookie cần bảo vệ tại nơi lưu. Chỉ chuyển bot sang cloud sau khi xác minh đăng nhập, cookie và quyền quản trị.

## Hạn mức miễn phí đã đối chiếu

- Workers Free: 100.000 request/ngày, CPU 10 ms mỗi invocation, tối đa 5 Cron Triggers mỗi tài khoản. Một lịch mỗi phút tương đương 1.440 lượt theo lịch/ngày; còn phải tính các yêu cầu Telegram và luồng đăng nhập.
- CPU không phải tổng thời gian chờ mạng. Phần phân tích HTML, so sánh sự kiện và chuẩn bị gửi tin vẫn phải đo thực tế để đảm bảo không vượt 10 ms.
- D1 Free: 5 triệu hàng đọc/ngày, 100.000 hàng ghi/ngày, tổng dung lượng 5 GB. Quy mô nhỏ có khả năng nằm trong hạn mức, tùy cách thiết kế truy vấn và số người đăng ký.
- Không cần Browser Run cho phần thu thập đã thử. Nếu sau này buộc chạy trình duyệt cloud thường xuyên, phải đánh giá lại hạn mức và chi phí.

Nguồn chính thức (đối chiếu bằng Firecrawl):

- [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
- [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)
- [HTMLRewriter](https://developers.cloudflare.com/workers/runtime-apis/html-rewriter/)
- [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/)
- [Telegram Bot API](https://core.telegram.org/bots/api)
- [Workers Logs: CPU và invocation logs](https://developers.cloudflare.com/workers/observability/logs/workers-logs/)
- [CPU/wall time cho Workers invocations](https://developers.cloudflare.com/changelog/post/2025-04-09-workers-timing/)

## Những bước còn phải kiểm chứng

- Theo dõi độ ổn định của cookie từ cloud dài hạn; một lần thành công chưa đảm bảo
  mọi lần đăng nhập hoặc chính sách IUH trong tương lai đều hoạt động như vậy.
- Thông báo đăng nhập sai phải phân loại rõ lỗi tài khoản/CAPTCHA/nguồn; hiện
  bản thử chỉ báo chung, không tự gửi lại mật khẩu. Vé cần cơ chế một lần và
  chống lạm dụng trước khi đưa vào production.
- Cookie được cập nhật và phiên được nhận diện đúng khi hết hạn.
- Đo CPU lại cho cả luồng Cron + D1 + Telegram, tải thực tế và bảng sự kiện lớn;
  xử lý thông báo theo lô khi số thuê bao tăng.
- Chạy thử toàn bộ bot trên cloud trước khi dừng bản local. Những phép thử riêng
  thành công chưa chứng minh độ ổn định của toàn hệ thống.

Bot local hiện vẫn hoạt động như trước. Đã tạo Worker thử riêng và secret bảo vệ;
chưa tạo D1, Cron, hay thay đổi webhook Telegram. Không commit/push ở bước này.
