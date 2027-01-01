# Triển khai ngày 01/01/2027

- Source: `D:\bot\drl-test`; Worker `iuh-drl-cloud` tiếp tục dùng D1 `iuh-drl-cloud-state` và bot `@diem_ren_luyen_bot`.
- Phiên bản mới nhất: `1667636c-e73f-4ad6-9b13-45f6c70e0fe6` (kiểm tra chạy 100% lúc 07:36:05 UTC). Bản triển khai thay phiên bản cũ trên cùng Worker; không tạo bot hoặc cơ sở dữ liệu thay thế.
- Sao lưu Worker, cấu hình, bản triển khai cũ và D1 SQL tại thư mục `.private/backups/`. Dữ liệu người đăng ký, nhóm Telegram và trạng thái IUH được so sánh trước/sau các đợt triển khai; không ghi đè dữ liệu cũ.
- Workers Free được kiểm tra trực tiếp trên dashboard trong phiên làm việc; không nâng gói hoặc bật Browser Run.
- Cron một phút giữ nguyên; Facebook luân phiên 17 nguồn: 14 trang và 3 nhóm. Ngân sách Cron đã tăng qua các phút trong lúc không gọi endpoint kiểm tra IUH thủ công.
- Audit thật 17 nguồn bằng phiên đã đồng bộ: 13 nguồn có dữ liệu bài, 4 chưa lấy được bài. HTML ban đầu thường chỉ có một bài mỗi nguồn, chưa chứng minh đọc hết lịch sử. Các bài tổng kết/tiền trạm/gây quỹ bị loại. Kết quả chi tiết ở `.private/strict-registration-live-audit.json` và tài liệu `FACEBOOK_SCAN.md`.
- Tài khoản đang dùng là Nguyễn Hải (…8690), đã đồng bộ mã hóa lúc 06:50:49 UTC. Đã xác nhận tham gia cả 3 nhóm qua Chrome.
- Có endpoint lưu phiên Facebook mã hóa và tiện ích Chrome cục bộ để người dùng chủ động đồng bộ đúng tài khoản. Gói ghép cặp một lần khóa vào tài khoản đã chọn, hết hạn sau 15 phút; không đưa khóa admin vào tiện ích.
- Bộ lọc Facebook v2 yêu cầu hoạt động đang mời đăng ký, câu xác nhận cộng điểm và link đăng ký cụ thể. Chỉ phát khi form đang mở và khớp hoạt động/năm; kiểm tra lại trước khi gửi nếu bằng chứng quá 60 giây. URL đổi qua link rút gọn được cập nhật cho toàn bộ tin còn chờ. Không điền/gửi form, không chuyển cookie Facebook sang Google/Microsoft.
- Bài thật của khoa Ngoại ngữ tuyển chiến sĩ Xuân tình nguyện 2027 có quyền lợi và link chính xác `https://forms.gle/1RC6Wb5dQZ5pFMPN8`. Worker nhận 401 nên giữ lại (`requires_login`). Trình duyệt đăng nhập Google hiển thị form đang có câu hỏi, nội dung lịch 16–17/01/2027 tại Kim Long, phí 350.000 đồng, quyền lợi điểm rèn luyện. Tiêu đề vẫn ghi 2026; cần BTC xác nhận/sửa. Chưa tự động gửi thông báo Facebook thật trong đợt kiểm tra này.
- Kiểm tra sau triển khai: `/health` 200, audit không có admin 401, audit có admin đọc được bài thật và báo đúng form cần đăng nhập. D1 còn 5 người đăng ký, 4 đang bật; phiên Facebook …8690 còn lưu. Hai nhóm Telegram vẫn tạm dừng: `groups={}`, 34 tin nhóm đóng băng, 0 tin nhóm đến hạn. Một tin Facebook cũ lọc theo từ khóa vẫn được giữ lại.
- Kiểm thử: toàn dự án `npm test` đạt 90/90 trước chỉnh cuối đường gửi; sau chỉnh cuối, `cloudflare/npm test` đạt đủ 73 kiểm tra Worker và 33 kiểm tra tích hợp Facebook. Kiểm thử dùng Miniflare/D1 với upstream/Telegram giả lập; kết quả thật được ghi riêng ở `.private/strict-deployment-verification.json`.
- Phiên IUH đã hết hạn từ trước khi cập nhật, cần chủ bot `/dangnhap`; quét Facebook chạy độc lập.

Không commit/push Git trong lượt triển khai này. Không lưu cookie Facebook hoặc khóa ghép cặp vào tài liệu này hoặc mã nguồn Git.

Kiểm tra lại 14h36 ngày 01/01/2027. Đã sửa nhận nhầm điểm đầu vào và 0 điểm, 91/91 kiểm thử đạt. Có 13 bài từ 17 nguồn. Hai lần HTTP 503 tại farc.sfa.iuh và Ban Xung kích đã hết khi thử lại nhưng vẫn thiếu bài ở hai nguồn này, sviuh và tuoitrekhoaktktiuh. Chưa xác nhận gửi Telegram thật trong lượt này.

Cập nhật 14h44 ngày 01/01/2027: mở rộng danh sách quét trong `src/facebook-events.js` từ 17 nguồn (14 trang + 3 nhóm) lên **32 nguồn** (**26 fanpage + 6 nhóm**, bổ sung 3 nhóm khoa và 12 fanpage); chu kỳ luân phiên tối thiểu tăng tương ứng lên **32 phút/nguồn** (1 nguồn/phút). Xem bảng đầy đủ 32 nguồn (chỉ mục `0–31`) và kết quả lấy mẫu tại `FACEBOOK_SCAN.md`. Đã commit và push mã nguồn + tài liệu lên Git theo yêu cầu chủ bot (không đưa `.private/`, cookie phiên hay khóa bí mật vào Git).

Cập nhật 15h05 ngày 01/01/2027: đối chiếu toàn bộ tin nhắn của bot `Yuki` trong nhóm Zalo `ĐRL IUH` (19/12/2026–31/12/2026) và bổ sung thêm **2 fanpage công khai mới** (`CAULACBOKYNANGIUH` — CLB Kỹ năng IUH, `doictxhiuh` — Đội Công tác Xã hội IUH), nâng tổng số lên **34 nguồn** (**28 fanpage + 6 nhóm**, chu kỳ tối thiểu **34 phút/nguồn**, chỉ mục `0–33`).

Cập nhật 15h30 ngày 01/01/2027: kiểm tra 3 bài viết mẫu trong ảnh (cả 3 trang `FEET.IUH`, `doanthanhnien.iuh`, `khoacongnghedientuiuh` đều đã có sẵn), nâng cấp bộ lọc & định dạng thông báo ngắn gọn (`cleanSnippet`, `extractEventMeta`, `extractTitle`, hỗ trợ `iuh.link`, xác minh câu cộng ĐRL trong Google Form mở công khai, hỗ trợ hạn có khoảng trắng quanh chữ `giờ` và bài bình chọn nộp minh chứng). Xác minh lại Workers Free trực tiếp trên dashboard, chạy test đạt (**17/17** unit test gốc, **73** kiểm tra Worker, **35** kiểm tra tích hợp Facebook), triển khai Worker phiên bản **`9d1b5a1a-81d0-46cf-9d92-86a71d9e59a8`**, audit live xác nhận `34` nguồn và phiên `…8690` hoạt động bình thường (`index 32`: `no_public_posts`, `index 33`: `ready`, `index 31`: `needs_form_points`). Chi tiết xem `FACEBOOK_SCAN.md`.

