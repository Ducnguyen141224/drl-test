# Bản kiểm chứng Cloudflare riêng

Đây **không phải bản bot cloud hoàn chỉnh**. Không sử dụng token Telegram,
không đổi webhook, không có Cron và không thay đổi mã/phiên/dữ liệu bot local.

## Đã kiểm chứng trên máy

- Parser chạy trong workerd bằng HTMLRewriter, đọc tên có HTML entities, điểm,
  học kỳ, hạn đăng ký, ID và dấu hiệu điều khiển đăng ký.
- GET IUH không cookie: HTTP 200 nhưng không có bảng.
- GET IUH bằng phiên đã lưu: có bảng; các trường khớp dữ liệu bot local ở lần thử.
- Cookie chỉ đọc từ `.auth/iuh-storage-state.json` của thư mục cha, giữ trong bộ nhớ.
- Miniflare/workerd local **không chứng minh** kết nối từ IP Cloudflare thật.
  Giá trị `colo` trong môi trường giả lập không được coi là bằng chứng vị trí thực.

## Đã kiểm chứng trên Cloudflare thật

Ngày 11/10/2026 lúc 18:26 (UTC+7), Worker
`https://iuh-http-feasibility-probe.iuh-cloudflare-probe.workers.dev`
đọc được bảng IUH từ Singapore (`SIN`) bằng cookie hiện có: một sự kiện,
đủ các trường, trạng thái đã đủ số lượng. Không cookie thì không có bảng.
Yêu cầu thiếu bearer bị HTTP 401. Xem `results/remote-check.json`.

Cookie chỉ đi qua bộ nhớ request, không lưu trên cloud. Chỉ secret bảo vệ
`PROBE_TOKEN` được lưu trên Cloudflare; bản token local nằm ở `.private/`
(được bỏ qua trong Git; không chia sẻ file này).

Ngày 11/10/2026 lúc 18:40, đăng nhập mới qua form HTTP + CAPTCHA người dùng tự
nhập đã thành công, đọc được 1 sự kiện từ `SIN`. Cần gửi cả trường nút `btLogin`.
CPU thực đo trên dashboard Free: đọc bảng 3 ms, lấy CAPTCHA 7 ms, đăng nhập 4 ms.
Đây là mẫu riêng, không phải kiểm thử tải hoặc bảo đảm mọi lần đều dưới 10 ms.
Chi tiết và invocation ID: `results/login-cpu-check.json`.

Luồng đăng nhập thử **đã đóng mặc định** (`LOGIN_PROBE_ENABLED=false`), log CPU
cũng được tắt lại. Không lưu phiên mới hay mật khẩu, không đổi phiên local.

## Chạy thử

Yêu cầu Node.js và npm. Từ thư mục này:

```powershell
npm ci
npm test
npm run check:local
```

Báo cáo cục bộ nằm trong `results/local-check.json` (không đưa lên Git).
`.private/`, `.wrangler/`, `.dev.vars*` và `node_modules/` cũng được bỏ qua.
Không chép token, cookie hoặc mật khẩu vào mã nguồn hay báo cáo.

## Lặp lại kiểm chứng trên Cloudflare thật

```powershell
npm run login
npm run whoami
```

Đăng nhập dùng mã thiết bị; tài khoản phải tự xác nhận cấp quyền trong trình duyệt.
Chỉ triển khai Worker thử riêng, không bật lịch hoặc chuyển bot Telegram lúc này.
`/health` chỉ trả trạng thái tối thiểu. `/check` yêu cầu secret `PROBE_TOKEN`;
Chưa đặt secret thì endpoint đóng. `configure:remote` chỉ đặt secret `PROBE_TOKEN`.
`check:remote` gửi cookie hiện có qua HTTPS tới Worker thử, chỉ dùng trong bộ nhớ
của request rồi chuyển tới IUH; không lưu cookie trên cloud, không gửi mật khẩu.
Không đặt cookie trong `wrangler.jsonc`.

```powershell
npm run deploy
npm run configure:remote
npm run check:remote -- https://TEN-WORKER.TEN-TAI-KHOAN.workers.dev
```

Các điểm còn thiếu: độ ổn định phiên dài hạn; CPU toàn bộ bot dưới tải thực tế;
lưu phiên an toàn; vé đăng nhập dùng một lần và giới hạn lượt thử; Cron mỗi phút; D1;
webhook Telegram, chống gửi trùng và luồng nhiều người dùng.

## Thử lại đăng nhập (chỉ khi chủ bot chủ động yêu cầu)

1. Trong `wrangler.jsonc`, đặt `vars.LOGIN_PROBE_ENABLED` thành `"true"` và
   `observability.enabled` thành `true` nếu cần đo CPU.
2. `npm test`, rồi `npm run deploy`.
3. `npm run login:link` tạo liên kết có vé ngắn hạn. Liên kết có quyền mở phiên
   đăng nhập thử; không chia sẻ hay đưa output vào Git/log công khai.
4. Tự mở liên kết, nhập tài khoản và CAPTCHA. Không gửi mật khẩu trong chat.
5. Đọc CPU từ dashboard Observability, khớp thời điểm và invocation ID.
6. Tắt lại hai cài đặt và deploy khi xong.

`npm run read:cpu -- ACCOUNT_ID` là phương án API tùy chọn; quyền OAuth hiện tại
trả 403. Không cần cấp thêm quyền chỉ để xem CPU bằng dashboard.

`elapsedMs` bao gồm chờ mạng, **không phải CPU time**. Không thể kết luận đạt
giới hạn CPU Free chỉ từ con số này.

Xem đánh giá chi tiết tại `../docs/CLOUDFLARE_FEASIBILITY.md`.
# Trạng thái sau triển khai chính thức

Ngày 11/10/2026, route `workers.dev` của Worker thử được tắt để không duy trì endpoint kiểm chứng công khai. Source và kết quả cũ được giữ lại; các lệnh kiểm tra remote bên dưới chỉ dùng khi chủ động bật lại route. Bot đang chạy ở bản riêng `../cloudflare/`, không phải Worker thử này.

