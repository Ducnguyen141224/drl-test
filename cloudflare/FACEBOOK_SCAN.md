# Quét Facebook tự động

Worker quét 28 trang và 6 nhóm (34 nguồn) trong `src/facebook-events.js`, dùng Cron hiện có mỗi phút nhưng áp dụng **nhịp quét Mức 3 (`fast_guarded`)** để giảm >70% request mang cookie lên Facebook:
- Nhịp quét tổng: 1 nguồn mỗi **2–3 phút** (jitter ngẫu nhiên `0–60 giây`).
- Nghỉ đêm: **00:00–06:00 giờ Việt Nam** (Cron tự bỏ qua, không chạm mạng; `force: true` của admin vẫn dùng được khi cần chẩn đoán).
- 2 mức chu kỳ nguồn: **10 trang chính ưu tiên** (`doanthanhnien.iuh`, `hoisinhvienIUH`, `FEET.IUH`, `doankhoathuongmaivadulich.iuh`, `doanhoikhoacntt.iuh`, `dknn.iuh`, `doanhoikhoacongnghenhietlanh`, `doictxhiuh`, `fceiuh`, `doankhoacokhi.iuh`) **~60 phút** (+ jitter `0–5 phút`); **24 nguồn còn lại ~90 phút** (+ jitter `0–5 phút`). Nguồn lỗi / `no_public_posts` giãn lịch nhân đôi, tối đa **12 giờ**.
- Chốt bảo vệ tài khoản (`facebookPace`): gặp `checkpoint_required` (**1 lần**) dừng 24 giờ; gặp `login_required` (**2 lần liên tiếp**) dừng 12 giờ; gặp `rate_limited` / HTTP 429 (**2 lần liên tiếp**) dừng 6 giờ; gửi đúng 1 cảnh báo riêng cho chủ bot (cooldown 6 giờ). Đồng bộ phiên mới hoặc gửi `/resume` tự mở khóa.
- Header điều hướng Chrome Desktop chuẩn (kèm `sec-fetch-*`). Luồng quét Facebook vẫn độc lập với phiên đăng nhập IUH (`doantn.iuh.edu.vn` giữ nguyên 1 phút/lần).

Đọc Facebook bằng phiên đã đồng bộ → parse JSON-LD/Relay Story → xác định hoạt động đang mời đăng ký và quyền lợi điểm rèn luyện → lấy đúng link trong bài → kiểm tra form → lịch sử D1 → hàng đợi Telegram.

- Mặc định đọc công khai. Có thể đồng bộ phiên của tài khoản Facebook dành cho bot bằng tiện ích cục bộ bên dưới. Không tự đăng nhập, đăng bài, bình luận hoặc vượt CAPTCHA. Chỉ theo chuyển hướng HTTPS đến cùng trang, tối đa hai lần; không chuyển cookie sang tên miền khác.
- Đọc tối đa 5 MB/lượt và 1,5 triệu ký tự cho mỗi khối JSON, giới hạn thời gian yêu cầu 8 giây, không thực thi JavaScript của trang. Giới hạn này bao gồm trang sau đăng nhập lớn hơn trang công khai.
- Chỉ dữ liệu bài viết có nội dung và liên kết bài gốc được xử lý. Không lấy phần giới thiệu trang hay bình luận làm bài viết.
- Bộ lọc v2 yêu cầu lời mời đăng ký, hoạt động cụ thể, câu xác nhận quyền lợi điểm rèn luyện và một link đăng ký rõ ràng. Loại recap, tổng kết, kết quả, hướng dẫn, bài đã đóng/quá hạn, bài quá 30 ngày và quyền lợi chỉ dự kiến/có thể. Không suy diễn từ giấy chứng nhận.
- Link được giữ nguyên ID/query từ nội dung hoặc hyperlink của bài. Không dùng link bình chọn, quyên góp, điểm danh, khảo sát; nhiều link đăng ký chưa phân biệt được thì giữ lại để kiểm tra. Chỉ hỗ trợ các đường dẫn form Google/Microsoft đã cho phép; link khác, QR và link trong ảnh chưa được xác minh tự động.
- Chỉ GET, không điền/gửi form và không chuyển cookie Facebook tới nhà cung cấp form. Google Forms phải có form đang nhận câu trả lời và tiêu đề khớp hoạt động, gồm năm nếu có. Form đóng, sai hoạt động, năm khác, cần đăng nhập hoặc chưa đọc được đều không phát thông báo. Microsoft Forms cần trình duyệt nên hiện chưa được xác nhận tự động.
- Ngay trước khi gửi, bot kiểm tra lại quyền lợi/hạn và form nếu bằng chứng kiểm tra cũ hơn 60 giây. Form đóng trong hàng đợi bị giữ lại cho mọi người nhận. Thông báo chứa câu quyền lợi nguyên văn, link đăng ký và bài gốc; không tự đặt số điểm.
- Lần đầu đọc thành công chỉ tạo mốc lịch sử, không gửi lại hàng loạt bài cũ. Sau đó, bài mới phù hợp được đưa vào hàng đợi. Bài chưa gửi do đầy hàng đợi được giữ lại.
- Lịch sử và fanout được ghi trong cùng giao dịch D1; khóa chống lượt quét đồng thời. Nguồn lỗi/khung đăng nhập không xóa lịch sử.
- Dùng chung hạn mức gửi Telegram hiện có: tối đa sáu lượt gửi trong một invocation Cron, ưu tiên cảnh báo đăng nhập và tin chủ bot.
- `/pause` và `/resume` áp dụng cả IUH lẫn Facebook. `/facebook` xem trạng thái; chủ bot thấy từng trang. Lệnh đã được thêm vào menu bot đang chạy.

## Kiểm tra và vận hành

```powershell
cd D:\bot\drl-test\cloudflare
npm run test:facebook
node scripts/manage.mjs facebook-status
node scripts/manage.mjs facebook-check
```

`facebook-check` kiểm tra một trang kế tiếp ngay, vẫn chỉ hoạt động khi chế độ theo dõi đang bật. Endpoint tương ứng `/admin/facebook/status` và `/admin/facebook/check` yêu cầu khóa admin hiện có. `POST /admin/facebook/audit` với `{ "index": 0 }` kiểm tra một nguồn (0–33), trả bằng chứng/lý do loại và kết quả form, không tạo/gửi thông báo. `linkChecks` trong trạng thái lưu link gốc và lý do form bị giữ lại.

`ready` nghĩa là thực sự đọc được cấu trúc bài công khai, có thể không có bài khớp từ khóa. `login_required` nghĩa là nguồn yêu cầu đăng nhập. `no_public_posts` nghĩa là nhận HTML nhưng chưa có dữ liệu bài viết để đọc; không được tính là thành công.

Kiểm thử tích hợp dùng Miniflare/D1 thật với upstream giả lập: parse JSON-LD và Relay, lọc bài, chuẩn hóa URL, chuyển hướng, mốc ban đầu, bài đầu tiên sau mốc rỗng, chống trùng, khóa đồng thời, đầy hàng đợi, phân phối tới đúng người/nhóm, tạm dừng, xác thực admin và giới hạn sáu lượt gửi.

## Bổ sung nguồn ngày 01/01/2027

Các nguồn được tìm từ liên kết trên website IUH, sau đó đưa vào danh sách để kiểm tra khả năng đọc hiện tại:

- `dknn.iuh`: [website khoa Ngoại ngữ](https://ffl.iuh.edu.vn/news.html%40detail%40279%40391%40Cuoc-thi-Hung-bien-tieng-Anh-FFLs-Next-Top-Speaker-mua-2) nêu đây là trang Đoàn khoa. Bài giới thiệu có từ năm 2021 nên cần đối chiếu tình trạng trang hiện tại.
- `tuoitrekhoaktktiuh`: [thông báo của Khoa Kế toán - Kiểm toán](https://sfa.iuh.edu.vn/news.html%40detail%40319%4012745%40Doan-hoi-khoa-Ke-toan-Kiem-toan-thong-bao-tuyen-cong-tac-vien-nam-2022-2023) ghi trang liên hệ và quyền lợi cộng điểm rèn luyện. Nguồn giới thiệu từ năm 2022.
- `vtckt.iuh`: liên kết Facebook ở trang chủ [Viện Tài chính - Kế toán](https://sfa.iuh.edu.vn/), kiểm tra trực tiếp ngày 01/01/2027.
- `farc.sfa.iuh`: [thông báo Ban chủ nhiệm CLB Nghiên cứu khoa học](https://sfa.iuh.edu.vn/news.html%40detail%40377%4013229%40HOI-NGHI-KIEN-TOAN-BAN-CHU-NHIEM-CAU-LAC-BO-NGHIEN-CUU-KHOA-HOC-VIEN-TAI-CHINH-KE-TOAN-NHIEM-KY-III-NAM-2024-2026-GIAI-DOAN-2025-2026) ghi địa chỉ trang CLB.

Tài khoản đang dùng sau lần đổi Chrome là Nguyễn Hải (…8690). Phiên đã được đồng bộ mã hóa lúc 06:50:49 UTC ngày 01/01/2027. Worker đã trực tiếp đọc được cấu trúc bài thật từ 13/17 nguồn trong lượt audit; đây là bằng chứng đọc ở Cloudflare, không suy ra chỉ từ trình duyệt. HTML ban đầu thường chỉ có một bài mỗi nguồn; chưa duyệt toàn bộ lịch sử hay bài sau khi cuộn.

## Đồng bộ tài khoản Facebook khác, không cần VPS

Người dùng đã chuyển sang tài khoản khác trong Chrome. Tiện ích được ghép cặp với đúng ID tài khoản được chọn; tài khoản khác bị từ chối trước khi gửi cookie. Không đọc hoặc sao chép dữ liệu profile Chrome bằng công cụ ngoài trình duyệt.

1. Chạy `node scripts/prepare-facebook-sync.mjs ID_TAI_KHOAN` trong thư mục `cloudflare` để tạo gói cục bộ tại `.private/facebook-sync-extension/`.
2. Người dùng tự cấp quyền bằng cách vào `chrome://extensions`, bật chế độ dành cho nhà phát triển và dùng **Tải tiện ích đã giải nén** với thư mục vừa tạo.
3. Mở tiện ích **Đồng bộ phiên Facebook cho bot IUH**, kiểm tra đúng tài khoản được chọn rồi bấm **Lưu phiên vào bot IUH**.
4. Sau khi lưu, kiểm tra lại từng nguồn từ Cloudflare. Việc lưu phiên thành công chưa chứng minh Facebook chấp nhận phiên từ địa chỉ IP Cloudflare. Có thể gỡ tiện ích sau khi đồng bộ.

Gói ghép cặp chỉ có quyền lưu phiên của một tài khoản, dùng một lần trong 15 phút; không chứa khóa admin của Worker. Tạo gói mới vô hiệu gói cũ. Tiện ích chỉ đọc các cookie cho phép trên Facebook khi người dùng bấm nút; không đọc mật khẩu. Cookie đi qua HTTPS tới đúng Worker của người dùng và được mã hóa AES-GCM trong D1 bằng khóa phiên hiện có. Cookie không được đưa vào phản hồi trạng thái, log hoặc Git. Phiên lưu tối đa 30 ngày hoặc đến thời hạn cookie đăng nhập, tùy mốc nào đến trước; Facebook vẫn có thể vô hiệu sớm hơn.

Các nhóm đã tham gia bằng tài khoản mới:

- [IUH - Đại học Công nghiệp TP. Hồ Chí Minh](https://www.facebook.com/groups/sinhvieniuh/): đã tham gia nhóm công khai; đang chờ quản trị viên duyệt quyền tương tác.
- [Ban Xung kích - Tình nguyện HSV IUH](https://www.facebook.com/groups/3266273830313091/): đã xác nhận “Đã tham gia” bằng tài khoản …8690.
- [IUH - Đội CTXH trường Đại học Công Nghiệp TPHCM](https://www.facebook.com/groups/ctxhiuh/): đã xác nhận “Đã tham gia” bằng tài khoản …8690. Worker vẫn đọc được một bài công khai.

## Kết quả kiểm tra bộ lọc ngày 01/01/2027

- Audit 17 nguồn, 13 nguồn có dữ liệu bài, 4 nguồn chưa lấy được bài. Trong 13 bài trả về: 3 tổng kết, 5 không phải lời mời đăng ký, 4 không phải hoạt động phù hợp, 1 ứng viên có link và bằng chứng điểm. Không coi đây là toàn bộ các bài đang có trên Facebook.
- Ứng viên thật: [Xuân tình nguyện 2027 – Đoàn khoa Ngoại ngữ](https://www.facebook.com/dknn.iuh/posts/pfbid02oZ2NhpqDcZhSFbjWWB6KssNrgjAQP9mPK5RxxFeEVuWnHbeZmUDHcVW6wFfH6DrNl), câu quyền lợi “Được cộng điểm rèn luyện”; [link đăng ký chính xác từ bài](https://forms.gle/1RC6Wb5dQZ5pFMPN8).
- Cloudflare nhận HTTP 401 tại form, nên không phát. Đã mở trực tiếp bằng Chrome có Google đăng nhập: form hiển thị câu hỏi nhập liệu, địa điểm Kim Long, lịch 16–17/01/2027, lệ phí 350.000 đồng và quyền lợi điểm. Tiêu đề form ghi năm 2026 trong khi nội dung ghi 2027; cần BTC xác nhận/sửa. Không điền, tải minh chứng hay gửi form. Không dùng kết quả trình duyệt để giả trạng thái xác minh tự động của Worker.
- Hai nhóm Telegram vẫn tạm dừng: danh sách nhóm được duyệt rỗng, 34 tin cũ của nhóm được đóng băng; không tự bật lại khi triển khai. Một tin Facebook của bộ lọc cũ cũng được giữ lại. Quét nguồn và người nhận riêng vẫn hoạt động.

Không tự khai thông tin MSSV, khoa/lớp hoặc tư cách thành viên của một đội/chiến dịch khi chưa có thông tin người dùng cung cấp. Các hội nhóm mua bán, việc làm, trường khác và nhóm riêng của khóa/khoa chưa xác định không được tham gia thay người dùng.

Kiểm tra lại 14h36 ngày 01/01/2027. Đã sửa nhận nhầm điểm đầu vào và 0 điểm, 91/91 kiểm thử đạt. Có 13 bài từ 17 nguồn. Hai lần HTTP 503 tại farc.sfa.iuh và Ban Xung kích đã hết khi thử lại nhưng vẫn thiếu bài ở hai nguồn này, sviuh và tuoitrekhoaktktiuh. Chưa xác nhận gửi Telegram thật trong lượt này.


## Nguồn bổ sung ngày 01/01/2027 lúc 14h44

Đã xác nhận tham gia ba nhóm khoa trên tài khoản …8690. Đã thêm 12 fanpage để quét, chưa xác minh lịch sử cộng điểm của từng trang. Kết quả lấy mẫu từ Worker dưới đây chỉ phản ánh lần kiểm tra này.

| Nguồn | Bằng chứng hoặc loại nguồn | Worker đọc được bài |
|---|---|---|
| [Sinh viên Khoa Công nghệ Hóa học IUH](https://www.facebook.com/groups/SVCNHH) | Văn nghệ | Có |
| [Khoa Điện IUH](https://www.facebook.com/groups/khoacongnghedien.iuh) | Hội thảo năng lượng | Có |
| [Khoa Khoa học Cơ bản IUH](https://www.facebook.com/groups/ffs.iuh.edu.vn) | Ngày hội Sắc màu văn hóa | Có |
| [Đoàn – Hội Thương mại và Du lịch IUH](https://www.facebook.com/doankhoathuongmaivadulich.iuh) | Fanpage | Có |
| [Đoàn – Hội Công nghệ Nhiệt lạnh IUH](https://www.facebook.com/doanhoikhoacongnghenhietlanh) | Fanpage | Có |
| [Đoàn – Hội Công nghệ Động lực IUH](https://www.facebook.com/faet.iuh.edu.vn) | Fanpage | Có |
| [Đoàn – Hội May Thời trang IUH](https://www.facebook.com/dtn.hsv.mtt) | Fanpage | Có |
| [Đoàn khoa Quản trị kinh doanh IUH](https://www.facebook.com/DOANKHOAQTKD.IUH) | Fanpage | Chưa |
| [Đoàn Viện KHCN và Quản lý Môi trường IUH](https://www.facebook.com/vmt.iuh) | Fanpage | Chưa |
| [Liên chi hội Quản trị kinh doanh IUH](https://www.facebook.com/fba.iuh.edu.vn) | Fanpage | Có |
| [Liên chi hội Luật và Khoa học Chính trị IUH](https://www.facebook.com/lchsvkhoaluatiuh) | Fanpage | Có |
| [Liên chi hội Công nghệ Động lực IUH](https://www.facebook.com/lch.faet.iuh) | Fanpage | Có |
| [Đoàn khoa Hóa IUH](https://www.facebook.com/iuhchem) | Fanpage | Chưa |
| [Đoàn – Hội Viện Tài chính Kế toán IUH](https://www.facebook.com/tuoitresfa) | Fanpage | Có |
| [Liên chi hội Viện KHCN và Quản lý Môi trường IUH](https://www.facebook.com/lchiesem.iuh) | Fanpage | Có |

Khoa Nhiệt lạnh có [bài Xuân Yêu Thương 2027](https://www.facebook.com/doanhoikhoacongnghenhietlanh/posts/pfbid036h48zWRsdn6ZacRNh34z2okSsMyw3KndrU7ioEh78ZgLsxdxwNbPkfRkRuhfQCppl). [Form](https://forms.gle/LNYFBqihr4qCLknn7) trên Chrome khớp lịch 16–17/01/2027, phí 369.000 đồng và 3 điểm. Worker nhận 401 nên giữ lại.

## Danh sách đầy đủ 34 nguồn đang quét (chỉ mục 0–33)

Đồng bộ theo `IUH_FACEBOOK_PAGES` trong `src/facebook-events.js` (28 fanpage + 6 nhóm; nhịp Mức 3: 1 nguồn mỗi 2–3 phút, nghỉ đêm 00:00–06:00 giờ VN, 10 trang chính ~60 phút, 24 nguồn khác ~90 phút). Dùng `POST /admin/facebook/audit` với `{ "index": 0..33 }` để kiểm tra từng nguồn.

| Index | Loại | Tên nguồn | Đường dẫn |
| ---: | --- | --- | --- |
| 0 | Fanpage | IUH - Trường Đại học Công nghiệp TP.HCM | https://www.facebook.com/sviuh |
| 1 | Fanpage | Đoàn Thanh niên Đại học Công nghiệp TP.HCM | https://www.facebook.com/doanthanhnien.iuh |
| 2 | Fanpage | Đoàn - Hội Khoa Công nghệ Điện IUH (FEET) | https://www.facebook.com/FEET.IUH |
| 3 | Fanpage | Khoa Cơ Khí IUH - ĐH Công Nghiệp TP.HCM | https://www.facebook.com/khoacokhi.iuh |
| 4 | Fanpage | Đoàn - Hội Khoa Công Nghệ Cơ Khí - IUH | https://www.facebook.com/doankhoacokhi.iuh |
| 5 | Fanpage | Hội Sinh viên IUH | https://www.facebook.com/hoisinhvienIUH |
| 6 | Fanpage | Khoa Công nghệ Điện tử IUH | https://www.facebook.com/khoacongnghedientuiuh |
| 7 | Fanpage | Đoàn Thanh niên - Hội Sinh viên Khoa Công nghệ Thông tin IUH | https://www.facebook.com/doanhoikhoacntt.iuh |
| 8 | Fanpage | Đoàn - Hội Khoa Khoa học Sức khoẻ FHS - IUH | https://www.facebook.com/DoanHoiKhoaKhoahocSuckhoeFHS |
| 9 | Fanpage | Đoàn - Hội Khoa Công nghệ Hóa học IUH | https://www.facebook.com/fceiuh |
| 10 | Fanpage | Đoàn khoa Ngoại ngữ IUH | https://www.facebook.com/dknn.iuh |
| 11 | Fanpage | Đoàn - Hội Khoa Kế toán - Kiểm toán IUH | https://www.facebook.com/tuoitrekhoaktktiuh |
| 12 | Fanpage | Viện Tài chính - Kế toán IUH | https://www.facebook.com/vtckt.iuh |
| 13 | Fanpage | CLB Nghiên cứu khoa học Viện Tài chính - Kế toán IUH | https://www.facebook.com/farc.sfa.iuh |
| 14 | Nhóm | Nhóm IUH - Đại học Công nghiệp TP. Hồ Chí Minh | https://www.facebook.com/groups/1478826775732084 |
| 15 | Nhóm | Nhóm Ban Xung kích - Tình nguyện HSV IUH | https://www.facebook.com/groups/3266273830313091 |
| 16 | Nhóm | Nhóm IUH - Đội Công tác xã hội | https://www.facebook.com/groups/376517212386027 |
| 17 | Nhóm | Sinh viên Khoa Công nghệ Hóa học IUH | https://www.facebook.com/groups/SVCNHH |
| 18 | Nhóm | Khoa Điện IUH | https://www.facebook.com/groups/khoacongnghedien.iuh |
| 19 | Nhóm | Khoa Khoa học Cơ bản IUH | https://www.facebook.com/groups/ffs.iuh.edu.vn |
| 20 | Fanpage | Đoàn – Hội Thương mại và Du lịch IUH | https://www.facebook.com/doankhoathuongmaivadulich.iuh |
| 21 | Fanpage | Đoàn – Hội Công nghệ Nhiệt lạnh IUH | https://www.facebook.com/doanhoikhoacongnghenhietlanh |
| 22 | Fanpage | Đoàn – Hội Công nghệ Động lực IUH | https://www.facebook.com/faet.iuh.edu.vn |
| 23 | Fanpage | Đoàn – Hội May Thời trang IUH | https://www.facebook.com/dtn.hsv.mtt |
| 24 | Fanpage | Đoàn khoa Quản trị kinh doanh IUH | https://www.facebook.com/DOANKHOAQTKD.IUH |
| 25 | Fanpage | Đoàn Viện KHCN và Quản lý Môi trường IUH | https://www.facebook.com/vmt.iuh |
| 26 | Fanpage | Liên chi hội Quản trị kinh doanh IUH | https://www.facebook.com/fba.iuh.edu.vn |
| 27 | Fanpage | Liên chi hội Luật và Khoa học Chính trị IUH | https://www.facebook.com/lchsvkhoaluatiuh |
| 28 | Fanpage | Liên chi hội Công nghệ Động lực IUH | https://www.facebook.com/lch.faet.iuh |
| 29 | Fanpage | Đoàn khoa Hóa IUH | https://www.facebook.com/iuhchem |
| 30 | Fanpage | Đoàn – Hội Viện Tài chính Kế toán IUH | https://www.facebook.com/tuoitresfa |
| 31 | Fanpage | Liên chi hội Viện KHCN và Quản lý Môi trường IUH | https://www.facebook.com/lchiesem.iuh |
| 32 | Fanpage | CLB Kỹ năng IUH | https://www.facebook.com/CAULACBOKYNANGIUH |
| 33 | Fanpage | Đội Công tác Xã hội IUH | https://www.facebook.com/doictxhiuh |

## Đối chiếu bot Yuki trong nhóm Zalo ĐRL IUH (01/01/2027)

Đọc toàn bộ lịch sử tin nhắn do bot `Yuki` đăng trong cộng đồng Zalo `ĐRL IUH` (từ 19/12/2026 đến 31/12/2026, chỉ đọc không gửi tin) cho thấy 6 nguồn Facebook (đều là Fanpage công khai) cùng cổng `doantn.iuh.edu.vn`:
- 4 nguồn đã có sẵn: `FEET.IUH`, `doankhoathuongmaivadulich.iuh`, `hoisinhvienIUH`, `sviuh`.
- 2 nguồn mới đã bổ sung vào danh sách quét (chỉ mục `32–33`): `CAULACBOKYNANGIUH` (CLB Kỹ năng IUH) và `doictxhiuh` (Fanpage Đội Công tác Xã hội IUH; trước đây chỉ có nhóm `groups/376517212386027`). Không có nhóm kín mới nào cần yêu cầu tham gia.

## Kiểm tra 3 bài viết mẫu & nâng cấp bộ lọc/định dạng (01/01/2027, phiên bản `9d1b5a1a-81d0-46cf-9d92-86a71d9e59a8`)

- **3 trang trong 3 ảnh kiểm tra đều đã có sẵn trong danh sách 34 nguồn** (không thêm trùng):
  - `Đoàn - Hội khoa Công nghệ Điện` → `FEET.IUH` (index `2`).
  - `Đoàn Thanh niên Đại học Công nghiệp Thành phố Hồ Chí Minh` → `doanthanhnien.iuh` (index `1`).
  - `Khoa Công Nghệ Điện Tử - IUH` → `khoacongnghedientuiuh` (index `6`).
- **Nâng cấp bộ lọc & kiểm chứng form**:
  - Hỗ trợ kiểm tra bằng chứng cộng điểm rèn luyện trực tiếp trong Google Form mở công khai khi bài viết không ghi dòng điểm (bài có câu phủ định điểm vẫn bị loại ngay; form thiếu câu cộng điểm bị giữ lại với trạng thái `no_confirmed_training_points`). Đã kiểm chứng thật qua Miniflare với bài `FEET.IUH` và form `https://forms.gle/871vo6hf31iCQPjQ8` (tìm thấy `"Cộng 2 điểm rèn luyện"`).
  - Bổ sung link rút gọn chính thức `https://iuh.link/...` vào allowlist kiểm tra redirect (bắt buộc phân giải về Google Form hợp lệ trước khi phát thông báo; redirect ra miền khác bị từ chối).
  - Hỗ trợ bài dạng bình chọn + nộp minh chứng cộng ĐRL và sửa regex đọc hạn có khoảng trắng quanh chữ `giờ` (ví dụ `17 giờ 00, ngày 10/11/2026`).
- **Định dạng thông báo gọn, sạch**:
  - Loại bỏ emoji/ký hiệu trang trí lặp đầu–cuối ở tiêu đề, câu quyền lợi và hạn; tách rõ dòng `📅 Thời gian:` và `📍 Địa điểm:` khi bài ghi nhãn rõ; phân biệt `✅ Quyền lợi theo bài:` và `✅ Quyền lợi (theo form):`.
- **Audit trực tiếp sau deploy (`9d1b5a1a-81d0-46cf-9d92-86a71d9e59a8`)**:
  - `/health` trả `freeOnlyConfiguration: true`, `/admin/facebook/status` xác nhận `34` nguồn (`intervalMinutes: 34`), phiên `…8690` còn lưu.
  - `index 32` (`CLB Kỹ năng IUH`): `no_public_posts` (`publicPosts: 0`).
  - `index 33` (`Đội Công tác Xã hội IUH`): `ready` (`publicPosts: 1`, `not_open_registration`).
  - `index 10` (`dknn.iuh`) & `index 21` (`doanhoikhoacongnghenhietlanh`): `candidate`, tiêu đề/quyền lợi/thời gian/địa điểm trích xuất sạch; form trả `401 requires_login`.
  - `index 31` (`lchiesem.iuh`): chuyển sang `needs_form_points` kèm `eventTime`/`location` đúng; form trả `401 requires_login` nên giữ lại chưa phát. (Ghi chú nhỏ: đoạn giới thiệu dài hơn 160 ký tự ở bài này khiến tiêu đề dự phòng cắt từ câu mở đầu — sẽ tinh chỉnh thêm khi cần.)

## Áp dụng nhịp quét Mức 3 & chốt bảo vệ tài khoản (01/01/2027, phiên bản `674df757-6d95-4691-a0a9-c0de4ab43a46`)

- Cài đặt nhịp quét `fast_guarded`: 1 nguồn mỗi **2–3 phút** (jitter ngẫu nhiên), nghỉ đêm **00:00–06:00 giờ VN**, 10 trang chính **60–65 phút**, 24 nguồn còn lại **90–95 phút**, giãn lỗi tối đa **12 giờ**.
- Cài đặt chốt tự dừng bảo vệ tài khoản: `checkpoint_required` (1 lần → dừng 24h), `login_required` (2 lần liên tiếp → dừng 12h), `rate_limited` / HTTP 429 (2 lần liên tiếp → dừng 6h); cảnh báo ưu tiên cao riêng cho chủ bot (chống trùng 6h); tự mở khóa khi đồng bộ phiên mới hoặc `/resume`.
- Chuẩn hóa header điều hướng Chrome Desktop kèm đầy đủ `sec-fetch-*` (kiểm chứng thực nghiệm: UA Chrome thiếu `sec-fetch-*` bị Facebook trả HTTP `400`, bản đủ `sec-fetch-*` trả HTTP `200`). Bổ sung `httpStatus` và `redirectTarget` vào phản hồi `/admin/facebook/audit`.
- Kiểm thử đạt: **17/17** unit test gốc, **73** kiểm tra Worker, **40** kiểm tra tích hợp Facebook (gồm header, giờ nghỉ đêm, jitter 2–3 phút, chu kỳ ưu tiên/backoff 12h và chốt bảo vệ tài khoản).
- Audit trực tiếp sau deploy (`674df757-6d95-4691-a0a9-c0de4ab43a46`): `34` nguồn (`priorityCount: 10`), phiên `…8690` còn lưu, `pacing.guarded: false`, `nextAllowedAt` đã được Cron cập nhật; `index 1`, `index 10`, `index 33` đều trả `outcome: "ready"`, `publicPosts: 1`.
