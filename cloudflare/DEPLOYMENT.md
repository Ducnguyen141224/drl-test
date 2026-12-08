# Biên bản triển khai — 11/10/2026

- Worker: `iuh-drl-cloud` tại [health](https://iuh-drl-cloud.iuh-cloudflare-probe.workers.dev/health).
- Phiên bản cutover ban đầu: `e25999cb-f0da-4ed9-8f9a-a4fceb86a867`; invocation logs và traces tắt. Route công khai của Worker kiểm chứng cũ được tắt, source/kết quả thử vẫn giữ lại.
- D1 riêng: `iuh-drl-cloud-state`, binding duy nhất `DB`.
- Workers plans dashboard xác nhận Free / $0 / Current plan; không nâng gói, không gọi API đăng ký thanh toán. OAuth Billing API trả 403 nên xác minh gói bằng dashboard, không suy đoán từ usage model.
- Nhập 2 bản ghi người đăng ký, lịch sử sự kiện và offset từ local. Cookie IUH gửi bằng HTTPS và lưu mã hóa AES-GCM; token Telegram/khóa mã hóa/webhook/admin lưu Cloudflare Secrets. Không lưu mật khẩu.
- Kiểm tra IUH trên edge thành công: 1 sự kiện. Hàng đợi D1 → Telegram gửi thử được xác nhận bởi Telegram API. Người dùng xác nhận `/status` đã phản hồi qua webhook cloud.
- Webhook `/telegram`: secret header, `max_connections: 1`, chỉ update `message`, không drop pending updates.
- Cron `* * * * *` đã tự chạy thành công sau cutover. Quá trình lan truyền lịch có độ trễ; không coi lượt `/admin/check` thủ công là bằng chứng Cron.
- Tác vụ Windows `IUH-DRL-Local` đã disable, không xóa. `.env`, `.auth/`, `data/`, `src/` local không sửa/xóa.
- Test root: 32/32 đạt; bộ cloud có 13 kiểm tra, gồm bảng thật qua HTMLRewriter giả lập upstream, đăng nhập CAPTCHA/btLogin, chống replay, mã hóa, auth-expiry alert, fanout 100 người, giới hạn retry và circuit breaker.

## CPU thực đo (không phải wall time)

Invocation logs được bật tạm trên Free, không ghi thông tin đăng nhập, và tắt lại trong cấu hình cuối.

| Mẫu | CPU | Wall time | Kết quả |
| --- | ---: | ---: | --- |
| Bản đầu, `/admin/check`, 19:04:40.792 GMT+7 | 23 ms | 788 ms | HTTP 200 / outcome ok |
| Cron trước tối ưu, 19:07:33.557 GMT+7 | 10 ms | 2183 ms | outcome ok |
| Tối ưu lần một, `/admin/check`, 19:10:38.380 GMT+7 | 13 ms | 486 ms | HTTP 200 / outcome ok |
| Tối ưu batch D1, Cron 19:15:32.180 GMT+7 | 8 ms | 787 ms | outcome ok |

Nguồn: Workers Observability dashboard của chính Worker. Bản cuối ghép đọc trạng thái và claim lease trong cùng giao dịch, giảm thêm round-trip và tránh dùng snapshot trước khóa. Đây chỉ là một số mẫu, **không phải bảo đảm p95/p99 hoặc mọi lượt đều dưới 10 ms**. Không nâng Paid để xử lý CPU vượt mức; nếu Free từ chối một lượt thì lần Cron sau tiếp tục khi còn quota.

## Giới hạn của cam kết chi phí

Bot được triển khai trên Workers/D1 Free, có chốt hạn mức ứng dụng và không tự mua gói. Không có hard cap $0 cho toàn bộ tài khoản: thay đổi gói hoặc dịch vụ khác vẫn có thể gây phí. Xem [README](README.md) và [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) về việc quota Free bị chặn, không tự chuyển sang tính tiền.

Source cloud chưa commit/push trong lần triển khai này. Secrets nằm trong thư mục bị Git ignore, không phải trong source.

## Cập nhật quota — 11/10/2026

- Phiên bản `7df85521-5cb9-4944-915f-cbb29f55aeaf`, triển khai khoảng 19:37 giờ Việt Nam; giữ nguyên cấu hình Free-only, D1, Secrets và webhook.
- Migration D1 bổ sung `command_limits`, `outbox.priority` và chỉ mục ưu tiên, không xóa phiên/lịch sử/người đăng ký. Chạy migration trước deploy, tương thích với Worker cũ trong lúc lan truyền.
- Người thường 20 lệnh/ngày, cooldown 5 giây, ngân sách chung 1.000 lệnh được chấp nhận. Chủ bot 100 lệnh riêng/cooldown 3 giây; `/dangnhap` và `/login` dùng chung 10 liên kết riêng/cooldown 30 giây. Reset 07:00 Việt Nam.
- Gửi tin ưu tiên đăng nhập/cảnh báo hết phiên → chủ bot → người thường, ngân sách riêng tương ứng 60/200/3.000 lượt thử/ngày; queue giữ lại 100 vị trí khỏi người thường và 20 vị trí cuối khỏi tin chủ bot thông thường.
- Test root 32/32 đạt; bộ cloud tăng từ 13 lên 23 kiểm tra, bổ sung chống vượt quota đồng thời, duplicate/cooldown không trừ ngân sách chung, tách ngân sách, ưu tiên queue và thông báo sự kiện mới dù người nhận hết quota lệnh.
- Kiểm tra sau cập nhật 19:39 Việt Nam: `/admin/status` trả quota mới, `active: true`, có phiên IUH, 1 sự kiện, `lastError: null`, queue 0; webhook pending 0 và không lỗi. Cron tự cập nhật `checkedAt` tới `2026-10-11T12:39:31.969Z` mà không gọi `/admin/check`. Tin thử được Telegram chấp nhận, chỉ tăng `ownerDelivery` lên 1, ngân sách gửi thường giữ nguyên. Migration chạy lại thành công; tác vụ local vẫn Disabled/Enabled false.
- Không đổi mã local hoặc bật lại tác vụ local. Các giới hạn ứng dụng không thay thế quota chung Workers/D1 và không phải hard cap tiền toàn tài khoản.

## Cập nhật đăng nhập và tên người đăng ký — 11/10/2026

- Phiên bản chức năng `9b793e3c-c599-4304-8dc1-924ba8be44e5`, triển khai khoảng 19:47 Việt Nam; phiên bản cuối `fa226232-f799-4f12-b4da-6ccac07168ba` lúc 19:51 bổ sung câu chữ quota “10 lượt” bao gồm kiểm tra phiên. Vẫn Free-only, không đổi Secrets/webhook/Cron hoặc bật local. Dashboard Workers plans được kiểm tra lại bằng computer-use lúc 19:50: Free / $0 / Current plan, không bấm Upgrade.
- `/dangnhap` và `/login` kiểm tra phiên trực tiếp với IUH trước. Phiên hợp lệ chỉ báo đã đăng nhập, không tạo ticket. Phiên không có/hết hạn mới gửi link dùng một lần. IUH tạm lỗi/đang chạy Cron/đụng ngân sách chỉ báo chưa xác minh và giữ phiên, không tạo link bừa.
- Cron tiếp tục tự phát hiện hết phiên và gửi cảnh báo riêng chủ bot một lần. Quota 10 lượt lệnh đăng nhập/ngày và cooldown 30 giây vẫn áp dụng, kể cả kiểm tra phiên.
- Bỏ tên hạ tầng khỏi mọi tin Telegram mới và nội dung trang đăng nhập. Link ticket được gửi dưới text link “Mở trang đăng nhập IUH”, giữ đầy đủ URL HTTPS/fragment và offset UTF-16 chính xác.
- Thêm ba cột `first_name`, `last_name`, `username` vào subscribers; phục hồi dữ liệu tên có sẵn từ local mà không thay đổi active/phiên/lịch sử. Telegram `getChat` phục hồi thêm 1 hồ sơ còn thiếu, 0 không lấy được; không in tên/Chat ID ra terminal. Tên cập nhật theo lệnh hợp lệ tiếp theo.
- `/subscribers` chỉ chủ bot xem được: số người không kể chủ bot, tổng người nhận có chủ bot, tên + `@username` của 20 người gần nhất, như bản local.
- Root 32/32 đạt, bộ cloud 31 kiểm tra đạt. Kiểm tra edge trả cả ba feature flag mới true; phiên còn lưu, active true, không lastError, queue 0, webhook pending 0 và không lỗi.
- Theo yêu cầu người dùng: không commit/push bản cloud lên Git. Bản local giữ nguyên.
