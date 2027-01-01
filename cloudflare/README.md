# Bot IUH trên Cloudflare Workers Free

Cập nhật 01/01/2027: đã nối luồng quét **34 nguồn Facebook** (28 fanpage và 6 nhóm trong `src/facebook-events.js`, **nhịp Mức 3**: 1 nguồn mỗi 2–3 phút, nghỉ đêm 00:00–06:00 giờ VN, 10 trang chính ~60 phút, 24 nguồn khác ~90 phút, có chốt tự dừng bảo vệ tài khoản) vào Cron, giữ nguyên bot Telegram, dữ liệu hiện có và kiểm tra IUH mỗi phút. Xem [cách vận hành và danh sách nguồn Facebook](FACEBOOK_SCAN.md).

Cập nhật 08/12/2026: đã sửa CAPTCHA theo form IUH mới và triển khai; xem [biên bản sửa đăng nhập](LOGIN_FIX_2026-12-08.md). Chủ bot đã đăng nhập lại thành công; Worker đọc bảng qua phiên mới trả ready, không lỗi.

Bản cloud riêng, không sửa mã chạy local trong `src/`. Dùng Workers + một D1 + một Cron mỗi phút. Không dùng Chrome/Playwright trên cloud, Browser Run, R2, AI, Queues, Durable Objects, Tail Workers hoặc gói Paid. Chỉ đọc sự kiện, không tự đăng ký hoạt động.

Từ 04/11/2026, các kết nối IUH đi qua relay Node.js trên Vercel Hobby để xử lý chuỗi chứng chỉ HTTPS; Telegram và D1 vẫn ở Worker này. Đăng nhập CAPTCHA và đọc bảng thật đã được kiểm chứng; cron tự chạy thành công lúc 21:19:44 giờ Việt Nam. Xem [biên bản chuyển Vercel](VERCEL_MIGRATION_2026-11-04.md) và `../vercel-relay/README.md`. Không push bản cloud lên Git.

## Chi phí và chốt an toàn

Tài khoản đã được kiểm tra lại tại **Compute → Workers plans → Free → Current plan** ngày 04/11/2026 trước chuyển Vercel. Thẻ đã lưu không đồng nghĩa Workers Paid. **Không bấm Upgrade.** Gói Free hiện có 100.000 request/ngày và 10 ms CPU/lượt; D1 có 5 triệu dòng đọc/ngày, 100.000 dòng ghi/ngày và 5 GB tổng dung lượng. Quota áp dụng chung tài khoản, không riêng bot.

- Trên Free, vượt quota làm request/query lỗi; bot không tự nâng gói. Không có code gọi API thanh toán/đăng ký gói.
- Hạn mức ứng dụng theo ngày UTC (đặt lại 07:00 Việt Nam): 1.500 lượt kiểm tra, 1.000 lệnh được chấp nhận của người dùng thường, 100 lệnh riêng chủ bot, 10 lượt lệnh đăng nhập riêng chủ bot, 60 lượt xử lý form đăng nhập. Ngân sách thử gửi tin riêng: 3.000 người dùng thường, 200 chủ bot, 60 liên quan đăng nhập. Đây là circuit breaker, **không phải trần tiền toàn tài khoản**.
- Tối đa 100 bản ghi người dùng riêng và 5 nhóm do chủ bot duyệt, 200 sự kiện/lần, 2.000 sự kiện lịch sử, 200 thông báo chưa fanout, 1.000 tin trong outbox. Fanout tối đa 2 thông báo/lượt; gửi tối đa 6 tin/lượt, thử tối đa 5 lần rồi giữ lại để kiểm tra thủ công. Không lặp vô hạn.
- Có khóa Cron chống chạy chồng, chỉ mục outbox, giới hạn kích thước request/upstream, timeout mạng, xác thực webhook và admin trước khi truy cập dữ liệu.
- Logs/preview URL tắt trong cấu hình cuối. Khi kiểm chứng CPU có thể bật invocation logs Free tạm thời rồi tắt; không ghi request body/mật khẩu/cookie/token bằng `console.log`.
- Script deploy chỉ nhận cấu hình allowlist và bằng chứng dashboard Free trong 30 phút. OAuth không có Billing Read, nên **script không tự xác minh gói qua Billing API**; `default_usage_model=standard` cũng không chứng minh Free. Phải kiểm tra dashboard mới trước mỗi lần triển khai.

**Không có khóa $0 toàn tài khoản trong dự án.** Nếu bạn tự nâng Workers lên Paid hoặc bật dịch vụ trả phí khác thì tài khoản có thể bị trừ tiền; code bot không ngăn được việc đó. Chi phí $0 của bot phụ thuộc việc tiếp tục giữ Workers/D1 ở Free. Cảnh báo ngân sách (nếu tạo riêng) cũng không phải hard cap. Không cần tháo thẻ để vận hành bot Free, nhưng không thể đảm bảo mọi dịch vụ khác trong tài khoản luôn $0.

Nguồn chính thức: [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 pricing và hành vi khi vượt quota Free](https://developers.cloudflare.com/d1/platform/pricing/).

## Sử dụng

- `/start`: đăng ký nhận tin; `/stop`: ngừng nhận (chủ bot vẫn nhận cảnh báo).
- `/status`: trạng thái, thời gian kiểm tra gần nhất; chủ bot còn thấy hàng đợi/thất bại cần kiểm tra.
- `/events`: tối đa 3 sự kiện; `/help`: trợ giúp.
- Thông báo sự kiện mới/mở lại và `/events` có “Thời gian tổ chức” và “Địa điểm”, đọc theo ID từ cửa sổ chi tiết ngay trong HTML tra cứu IUH, không thêm request IUH. Chỉ lấy trường được ghi nhãn rõ; không dùng hạn đăng ký làm giờ tổ chức. Thiếu dữ liệu hoặc mẫu chi tiết không nhận diện được sẽ hiện “Chưa rõ”. Nội dung đã gửi trước đó không tự chỉnh sửa.
- Chủ bot: `/dangnhap`, `/subscribers`, `/pause`, `/resume`. `/subscribers` hiển thị số người đăng ký (không tính chủ bot), tổng người nhận kể cả chủ bot và tên Telegram/`@username` của tối đa 20 người gần nhất, giống bản local. Chỉ chủ bot xem được danh sách; tên tự cập nhật theo lệnh Telegram hợp lệ tiếp theo.

### Gửi thông báo vào nhóm

1. Tạo group/supergroup và thêm bot, cho phép bot gửi tin nhắn. Không cần cấp quyền quản trị rộng hoặc tắt Privacy Mode chỉ để nhận sự kiện.
2. Chính tài khoản Telegram chủ bot gửi `/batnhom` hoặc `/batnhom@TenBot` trong nhóm. Phải nhận được tin xác nhận bật; nếu vừa dùng lệnh khác, đợi ít nhất 3 giây rồi thử lại. Không gửi dưới danh nghĩa quản trị viên ẩn danh hoặc chuyển tiếp lệnh.
3. Bot gửi một tin cho mỗi sự kiện mới/mở lại vào nhóm, không phải một tin cho từng thành viên. Không gửi lại toàn bộ sự kiện cũ khi mới bật nhóm. Thành viên không cần `/start` riêng; điện thoại có báo hay không còn tùy mạng và thiết lập tắt tiếng của họ.
4. Chủ bot gửi `/tatnhom` trong nhóm để tắt và xóa tin đang chờ của nhóm. Trong chat riêng, `/nhom` liệt kê tối đa 5 nhóm (tên/ID), `/tatnhom ID_NHOM` gỡ nhóm không còn truy cập. Khi nhóm đổi ID do nâng cấp sang supergroup, chủ bot bật lại ở nhóm mới và gỡ ID cũ bằng chat riêng.

Chỉ chủ bot được duyệt, không phải bất kỳ quản trị viên nhóm nào. Mọi lệnh khác trong nhóm (kể cả `/dangnhap`, `/status`, `/events`) bị bỏ qua; thao tác duyệt dùng quota 100 lệnh/ngày và cooldown 3 giây của chủ bot. Danh sách nhóm lưu trong khóa `groups` của D1 hiện có (Chat ID, tên nhóm), không tạo bảng/dịch vụ mới. Người nhận riêng đang có vẫn được giữ nguyên; muốn tránh nhận hai nơi, từng người có thể `/stop` trong chat riêng.

Đăng nhập, CAPTCHA, cảnh báo hết phiên và danh sách người đăng ký chỉ gửi riêng cho chủ bot. Nội dung sự kiện giữ nguyên, gồm thời gian/địa điểm. Tin nhóm dùng ngân sách công khai 3.000 lần thử gửi/ngày và sức chứa hàng đợi công khai, không ăn ngân sách riêng của chủ bot/đăng nhập. Cùng mức ưu tiên và thời điểm đến hạn, nhóm được gửi trước tin cá nhân. Bot bị Telegram trả 403 ở nhóm sẽ tự gỡ nhóm đó và xóa tin nhóm đang chờ. Các lỗi khác giữ chính sách thử lại hữu hạn hiện có.

Nhóm chỉ rút ngắn khâu phân phối, không đổi lịch đọc IUH mỗi phút. Lệnh `/dangnhap` kiểm tra phiên rồi chỉ chạy bộ gửi một lần, không nhân đôi lô gửi khi tồn nhiều tin. Menu lệnh được cập nhật riêng bằng `node scripts/manage.mjs group-commands` sau triển khai, không dùng `activate` để tránh gửi lại tin kích hoạt hoặc đổi webhook.

### Dọn tin vào/rời nhóm

Trong nhóm đã được chủ bot duyệt, bot tự thử xóa tin hệ thống mới về thành viên tham gia/rời nhóm. Cần bật **Administrators → bot → Delete Messages**; không cần cấp quyền chặn người, sửa nhóm hay thêm quản trị viên. Không quét/xóa lịch sử, tin chat, ảnh, thông báo sự kiện, ghim tin hoặc các tin hệ thống khác. Telegram có thể đã phát thông báo đẩy trước khi bot xóa, nên đây là dọn nội dung chat, không phải chặn hoàn toàn thông báo đẩy.

Tối đa 500 lần thử xóa/ngày UTC cho toàn bot, độc lập ngân sách gửi sự kiện/đăng nhập; chỉ nhận tin dưới 48 giờ. Hai truy vấn D1 trong một giao dịch claim/charge, mỗi update tối đa một lần thử; lỗi quyền/Telegram không lặp hay phát cảnh báo spam. Mỗi nhóm chỉ lưu update ID cao nhất và mã claim trong khóa `groups` hiện có, không lưu danh sách thành viên hoặc tạo bảng/dịch vụ mới. Bản trùng hoặc update đến trễ với ID thấp hơn bị bỏ qua (best effort). `/tatnhom` đồng thời ngừng dọn tin cho nhóm. Kiểm tra quyền chỉ đọc: `node scripts/manage.mjs group-permissions`.

Thông báo sự kiện mới/mở lại gửi vào nhóm có nội dung giống chat riêng, không thêm `@everyone`. Không tự ghim tin, không thu thập/tag từng thành viên hoặc bật paid broadcast. Tài liệu: [Telegram deleteMessage](https://core.telegram.org/bots/api#deletemessage).

### Quota và ưu tiên

| Nhóm | Hạn mức/ngày | Khoảng cách tối thiểu |
| --- | ---: | ---: |
| Mỗi người dùng thường | 20 lệnh | 5 giây |
| Chủ bot, lệnh thông thường | 100 lệnh riêng | 3 giây |
| Chủ bot, `/dangnhap` hoặc `/login` | 10 lượt lệnh riêng | 30 giây |

`/status` hiển thị quota đã dùng, tính cả chính lệnh `/status` đó. Lệnh bị chặn do cooldown/trùng update không trừ ngân sách lệnh chung; bộ đếm được claim trong giao dịch D1, tránh vượt quota khi xử lý đồng thời. Cảnh báo hết quota tối đa một lần/người/nhóm/ngày. Tin nhắn không bắt đầu bằng `/` được bỏ qua.

Thông báo sự kiện tự động **không trừ quota lệnh**, kể cả khi người nhận đã dùng hết 20 lệnh. Bot tự kiểm tra mỗi phút, gửi khi xuất hiện sự kiện mới hoặc mở lại đăng ký; `/events` chỉ xem dữ liệu đã lưu, không kích hoạt cào IUH thêm. Người nhận cần `/start`, chưa `/stop`; phiên IUH cần còn hợp lệ, bot chưa `/pause` và các ngân sách gửi/Cloudflare còn đủ. Dữ liệu ban đầu khi khởi tạo được lấy làm mốc, không gửi lại toàn bộ sự kiện cũ.

Hàng đợi ưu tiên đăng nhập/cảnh báo hết phiên trước, sau đó tin chủ bot, rồi tin thường. Người dùng thường chỉ dùng tối đa 900/1.000 vị trí; tin chủ bot thông thường đến 980, 20 vị trí cuối dành đăng nhập/cảnh báo hết phiên. Ngân sách gửi của người dùng thường không ăn vào ngân sách riêng chủ bot hay đăng nhập. Không thể dành riêng quota nền tảng Workers/D1: spam vẫn gây request và một số truy vấn đọc trước khi bị từ chối; đây không phải chống DDoS hoặc bảo đảm chủ bot hoạt động khi quota toàn tài khoản đã hết.

`/dangnhap` kiểm tra phiên trực tiếp với IUH (cả khi đang `/pause`, nhưng không tự bật lại theo dõi). Phiên hợp lệ chỉ trả lời đã đăng nhập, không tạo ticket. Chỉ khi chưa có phiên hoặc xác nhận hết phiên mới gửi liên kết HTTPS riêng dưới nhãn “Mở trang đăng nhập IUH”; lỗi mạng/IUH hoặc đang khóa Cron chỉ báo chưa xác minh, giữ phiên và không tạo link. Quota 10 lượt `/dangnhap`/ngày và cooldown 30 giây áp dụng cả lượt kiểm tra để hạn chế truy cập IUH.

Ticket nằm trong fragment URL, hết hạn sau 10 phút và dùng một lần. Bạn tự nhập MSSV, mật khẩu và CAPTCHA. Thông tin đi qua Worker trong tài khoản của bạn tới IUH; mật khẩu chỉ xử lý trong bộ nhớ, không lưu D1. Cookie được mã hóa AES-GCM với khóa lưu Cloudflare Secret. Cookie không tồn tại vĩnh viễn: khi IUH thu hồi phiên, Cron tự cảnh báo chủ bot một lần và chờ `/dangnhap`. Tin Telegram và giao diện đăng nhập không hiển thị tên nhà cung cấp hạ tầng.

Trang đăng nhập phân biệt mã lỗi `FORM_*` (kết nối/HTTP/đọc form), `CAPTCHA_*` (tải/loại/kích thước/xử lý ảnh), `SESSION_SEAL`, `LOGIN_*`, `VERIFY_*` và `PROCESSING`. Chỉ trả thông báo định sẵn và mã HTTP upstream (nếu có), không ghi/trả exception gốc, HTML, mật khẩu hoặc cookie. Nút lấy CAPTCHA bị khóa trong lúc yêu cầu đang chạy để tránh bấm chồng. Không tự gửi lại POST mật khẩu khi lỗi.

`node scripts/manage.mjs login-diagnostic` kiểm tra lấy form/CAPTCHA, xử lý ảnh và mã hóa ngay trên Worker qua `/admin/login-diagnostic` (phải có ADMIN_SECRET). Phép thử chỉ đọc IUH bằng cookie tạm, không tạo/tiêu thụ ticket, không ghi D1, không thay phiên đăng nhập và không gửi Telegram; chỉ trả bước lỗi hoặc loại/kích thước ảnh, không trả ảnh/cookie/session. Không chạy lặp liên tục vì vẫn dùng CPU/request của Worker. Logs lưu trữ vẫn tắt. Bộ kiểm tra parser trên máy: `node --use-system-ca scripts/diagnose-login-readonly.mjs` (vẫn xác thực TLS, không tắt kiểm tra chứng chỉ).

Ngày 04/11/2026, chẩn đoán trực tiếp trên Worker ghi nhận lặp lại HTTP `526` khi lấy `/login.html`. Đây là lỗi xác minh chứng chỉ HTTPS upstream, nay trả mã `FORM_TLS` (tương tự `CAPTCHA_TLS`, `LOGIN_TLS`, `VERIFY_TLS` cho các bước khác), không báo nhầm sai mật khẩu. Parser và ảnh CAPTCHA được kiểm chứng trên máy với kho chứng chỉ hệ thống, nhưng điều đó không chứng minh đường kết nối từ Worker hợp lệ. Không đổi sang HTTP, không tắt xác thực chứng chỉ, không tự chỉnh trust store. Khắc phục chứng chỉ cần quản trị IUH; chuyển sang dịch vụ/kết nối khác cần quyết định và quyền riêng của chủ bot. Tham khảo [Cloudflare Error 526 — Workers context](https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-526/#error-526-in-the-workers-context).

Không cần máy local bật. Lần kiểm tra dự kiến mỗi phút, không phải realtime có cam kết: IUH/Telegram có thể lỗi, Cron có độ trễ; thay đổi lịch Cron có thể cần tối đa 15 phút để lan truyền. Với nhiều người đăng ký, hàng đợi gửi 6 tin/lượt nên tin có thể chậm hơn một phút. Outbox giao ít nhất một lần; sự cố xảy ra đúng sau Telegram nhận tin nhưng trước D1 xác nhận có thể gây một bản trùng. Webhook update được chống xử lý lặp theo chat/update_id.

## Thử giữ phiên trên cloud

Từ bản chẩn đoán ngày 08/12/2026, bot thử lại bằng cookie gốc khi IUH yêu cầu đăng nhập và đợi ba lượt âm tính cách nhau ít nhất 30 giây trước khi loại phiên hoạt động. Lỗi mạng/5xx không được tính là hết phiên. Cookie cũ được giữ mã hóa để thử phục hồi mỗi 5 phút trong tối đa 15 phút, sau đó được dọn; đăng nhập mới hủy bản phục hồi. Lệnh `node scripts/manage.mjs session-health` xem metadata quản trị đã lược bỏ dữ liệu riêng tư. Chi tiết và giới hạn kết luận tại [SESSION_DIAGNOSIS_2026-12-08.md](SESSION_DIAGNOSIS_2026-12-08.md).

Thử giữ phiên (08/12/2026): quản trị viên có thể bật riêng `node scripts/manage.mjs session-probe-start`, xem `session-probe-status` hoặc dừng bằng `session-probe-stop` từ thư mục `cloudflare`. Chỉ bật khi có phiên hợp lệ. Cron hiện có vẫn đọc bảng mỗi phút; thử nghiệm bổ sung GET trang chủ tối đa mỗi 5 phút, dùng cookie hiện có và kiểm chứng cookie xoay vòng bằng bảng được bảo vệ trước khi lưu. Không gửi lại mật khẩu, không giải CAPTCHA và không bảo đảm gia hạn phiên phía IUH. Sau 45 phút còn đọc được bảng, bot xếp một báo cáo riêng cho chủ bot; khi IUH hết phiên, thử nghiệm dừng và dùng cảnh báo `/dangnhap` hiện có. Đăng nhập bằng phiên khác cũng dừng thử nghiệm, cần bật lại nếu muốn thử tiếp. Sau báo cáo thành công, giữ nhịp 5 phút cho tới khi dừng hoặc hết phiên. Khi `/pause`, cả đọc bảng và thử giữ phiên đều tạm dừng. Không cần mở máy/trình duyệt. GET bổ sung tối đa khoảng 288 lượt/ngày nếu chạy suốt ngày và cookie không xoay; vẫn dùng relay, Cron, D1 và hạn mức đã có.

## Các file bí mật — tuyệt đối không commit

`.private/cloud-secrets.json` là bản local của các secret quản trị/mã hóa/Telegram để triển khai và khôi phục. `.private/free-plan.json` là biên nhận kiểm tra gói Free; `.wrangler/`, `.dev.vars*`, `node_modules/`, `results/` đều bị ignore. Không chia sẻ ticket đăng nhập, không gửi mật khẩu qua Telegram/chat và không đưa bản sao D1 cho người khác. D1 lưu Chat ID, tên Telegram/username, trạng thái đăng ký và cookie mã hóa; không lưu mật khẩu. Migration bổ sung tên có thể phục hồi tên từ dữ liệu local; `node scripts/manage.mjs profiles` lấy tên còn thiếu từ Telegram `getChat`, không bật lại người đã `/stop`.

## Triển khai/kiểm tra

Chạy từ thư mục `cloudflare` (Node hiện tại, đã cài dependency root để đọc `.env` khi migration):

```powershell
npm ci
npm test
node node_modules/wrangler/bin/wrangler.js login --device --browser=false --scopes account:read user:read workers_scripts:write workers_tail:read d1:write
```

Tự kiểm tra trang [Workers plans](https://dash.cloudflare.com/610e75bba35a13b08f6025665c3d0f6a/workers/plans). Chỉ khi thấy Free là Current plan, cập nhật biên nhận `.private/free-plan.json` với account ID, `plan: "Free"`, `verifiedAt` UTC hiện tại. Script từ chối triển khai khi thiếu/hết hạn biên nhận. Không tạo biên nhận dựa trên việc domain đang Free hoặc tài khoản có thẻ.

Trình tự triển khai lần đầu (cần quyền của chủ bot):

1. `node scripts/manage.mjs init` tạo/tìm **đúng** D1 `iuh-drl-cloud-state`; điền UUID vào `wrangler.json`.
2. `node scripts/manage.mjs schema`, `node scripts/manage.mjs deploy`, `node scripts/manage.mjs secrets`.
3. `node scripts/manage.mjs preflight` kiểm tra IUH trên edge bằng cookie local tạm thời; bot local vẫn chạy.
4. Dừng tác vụ local bằng `scripts/stop-local.ps1` ở project gốc; không xóa file phiên/data.
5. `node scripts/manage.mjs import` nhập ảnh chụp cuối: phiên mã hóa, lịch sử, người đăng ký, offset, thông báo chưa giao. Chỉ cho phép import một lần, lúc chưa bật cloud.
6. `node scripts/manage.mjs check` phải trả `auth: ready`; kiểm chứng CPU trên Workers Free, không nâng Paid để chữa lỗi CPU.
7. `node scripts/manage.mjs activate` tạo menu lệnh, cài webhook có secret và bật theo dõi; không drop các update đang chờ. `node scripts/manage.mjs status` kiểm tra.

Triển khai mã cập nhật: `npm test`, `node scripts/manage.mjs schema`, rồi `npm run deploy` với biên nhận Free mới. Migration chỉ thêm bảng/cột/chỉ mục, không xóa phiên/người đăng ký/lịch sử. Secret/D1 được giữ lại; không chạy import/activate lại. Bản quota cần migration trước deploy vì outbox thêm cột `priority`.

## Dừng và quay về local

`/pause` tạm dừng kiểm tra IUH nhưng webhook vẫn nhận lệnh; `/resume` bật lại. Nó không khóa thanh toán tài khoản.

Nếu cần quay lại local: `node scripts/manage.mjs rollback` tạm dừng cloud và xóa webhook, không drop update; sau đó chạy **Bật bot.cmd** ở project gốc. Không bật local khi webhook vẫn tồn tại. Cookie local vẫn là bản trước migration; nếu đã đăng nhập mới trên cloud thì có thể cần đăng nhập local lại. Dữ liệu phát sinh sau chuyển cloud không tự đồng bộ ngược về local; muốn tránh tin trùng phải xuất/migrate D1 trước. Không xóa D1 hoặc Secret khi chưa có bản sao/không chấp nhận mất dữ liệu.

Tác vụ Windows được **disable**, không xóa, khi chuyển cloud. Source/config/auth/data local được giữ nguyên. Không nhấp Bật bot.cmd trong khi đang dùng cloud.
