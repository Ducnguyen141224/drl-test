# Đánh giá tải bot cloud — 12/10/2026, khoảng 10:23 giờ Việt Nam

## Phạm vi và kết luận

Đọc trạng thái production, Cloudflare dashboard bằng computer-use và cấu hình source; không tạo tải giả trên IUH/Telegram, không sửa/deploy production, không đổi gói, không push Git. Phiên bản vẫn là fa226232-f799-4f12-b4da-6ccac07168ba, 100% traffic.

Bản hiện tại mới chạy khoảng 14,5 giờ. Biểu đồ chọn Last 24 hours gồm cả các bản thử trước đó và khoảng thời gian chưa chạy; đây chưa phải 24 giờ liên tục của riêng bản hiện tại. Có 4 người nhận đang bật. Số liệu này chứng minh tải nhẹ qua đêm đang hoạt động, không chứng minh 100 người dùng đồng thời.

## Số liệu thực tế

- Status 10:20: phiên IUH hợp lệ, active=true, checkedAt=10:20:31, lastError=null, 1 sự kiện, queue=0, webhookPending=0, webhookError=null.
- Bộ đếm ngày UTC mới (đặt lại 07:00 Việt Nam): cron=201, public commands=2, public delivery attempts=5, owner commands=1, owner delivery attempts=2. Bộ đếm auth/login còn mang ngày cũ không được tính là sử dụng hôm nay.
- Dashboard Worker Last 24 hours, tất cả phiên bản: khoảng 1.050 invocations; bản hiện tại 927; runtime errors=0, exceeded CPU=0, exceeded memory=0. Đây là invocations gồm cron, không đồng nhất với số HTTP request bị tính quota.
- CPU bản hiện tại median=3,02 ms. Các nhãn tổng trên chart: P50=3,12 ms, P90=4,71 ms, P99=6,91 ms; không phải maximum hay thống kê tách riêng từng loại lệnh. Một bucket gần nhất P99=9,542 ms, gần giới hạn 10 ms. Các đỉnh vượt 10 ms đã thấy hôm trước không được phủ nhận bởi số tổng hôm nay thấp hơn.
- Memory chart P99 khoảng 1,88 MB. Thời gian chờ IUH khoảng 399 ms, Telegram khoảng 233 ms không đồng nghĩa CPU time.
- D1 dashboard Last 24 hours: khoảng 6,34 nghìn queries, 18,06 nghìn rows read, 4,34 nghìn rows written. Một số thẻ có độ trễ và làm tròn khác nhau.
- D1 file_size=77.824 byte, không tăng so với lần audit trước; quick_check=ok; queue=0, không có lease bị giữ ở lần đọc.

## Ước tính một ngày đầy đủ ở mức tải nhẹ hiện tại

Cron mỗi phút = 1.440 lượt/ngày. Dùng chênh lệch số liệu qua đêm và làm tròn bảo thủ: khoảng 30.000 rows read/ngày và 7.000 rows written/ngày, tương đương khoảng 0,6% và 7% quota D1 Free. Đây là dự phóng, không phải số đo đủ một ngày; không ngoại suy theo số người nhận bằng cách nhân tuyến tính, vì polling IUH dùng chung còn fan-out, queue và lệnh làm tăng tải riêng.

Free hiện công bố 5 triệu rows read/ngày, 100.000 rows written/ngày, 5 GB storage tổng; Worker có CPU 10 ms/lượt, memory 128 MB và 100.000 HTTP requests/ngày dùng chung tài khoản. Không thể dùng tỷ lệ quota còn lại để suy ra số người dùng đồng thời.

Nguồn: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/).

## Sức phục vụ theo cấu hình hiện tại

1. subscribers có trần 100 bản ghi (gồm bản ghi inactive; chủ bot đang có trong danh sách). Đây là giới hạn phần mềm, không phải giới hạn vật lý của Cloudflare. Hiện chỉ có 4 bản ghi.
2. Mỗi người thường tối đa 20 lệnh/ngày; tổng người thường 1.000 lệnh/ngày. Vì vậy 50 người dùng hết 20 lệnh đã tiêu hết quota chung; khoảng 100 người dùng 10 lệnh/ngày cũng chạm trần. Không có 100 x 20 lệnh/ngày được chấp nhận. Chủ bot 100 lệnh và 10 /dangnhap riêng.
3. /events đọc cache D1, không cào IUH lại cho từng người. Thêm người chủ yếu tăng truy vấn lệnh và tin gửi, không tăng polling IUH theo số người.
4. drain tối đa 3 lần gửi mỗi lần gọi. Nếu không có lệnh mới, cron gọi mỗi phút: khoảng 3 tin/phút. Lệnh được chấp nhận cũng gọi drain, có thể giúp nhanh hơn nhưng không nên dựa vào việc người dùng phải bấm lệnh.

| Tổng người nhận một thông báo, gồm chủ bot | Số lượt cron để gửi hết ở điều kiện lý tưởng |
| --- | --- |
| 10 | 4 lượt, khoảng 4 phút |
| 50 | 17 lượt, khoảng 17 phút |
| 100 | 34 lượt, khoảng 34 phút |

Các thời gian này tính từ quanh lúc phát hiện sự kiện; chưa gồm chờ phát hiện tối đa khoảng một chu kỳ, backlog, retry, ưu tiên login/owner hoặc hết quota. Lượt đầu gửi ngay khi phát hiện. Chủ bot được ưu tiên trước người thường. Với 4 người hiện tại: 2 lượt, thường khoảng một phút sau lượt gửi đầu để hoàn tất nếu không có lỗi.

5. Public delivery có trần 3.000 **lần thử gửi**/ngày, bao gồm trả lời lệnh, cảnh báo quota, thông báo sự kiện và retry; không phải 3.000 sự kiện/ngày. Owner 200 và login 60 lần thử riêng. Với 99 người thường, lý thuyết 30 thông báo sự kiện/ngày nếu không có tin trả lời/retry; nếu đã dành 1.000 cho trả lời lệnh thì còn khoảng 20 thông báo sự kiện/ngày. Đây là trần ngân sách, không cam kết throughput hay độ trễ.
6. Cron budget 1.500/ngày để đủ 1.440 lịch kiểm tra và khoảng 60 lượt poll bổ sung. /dangnhap cũng dùng poll và budget cron. Trần /dangnhap 10/ngày vẫn nằm trong phần dư nếu không có nhiều kiểm tra quản trị khác.
7. Public queue tối đa 900; owner đến 980; login đến 1.000. Khi đầy, thông báo sự kiện được giữ trong state.pending và chờ, nhưng có giới hạn pending 200. Queue lớn làm thay đổi chi phí SQL đọc/sắp xếp; không coi dự phóng D1 tải nhẹ là bảo đảm cho queue gần đầy.

## Đánh giá sử dụng

Tải hiện tại khỏe, chưa có lý do từ số liệu này để nâng Paid. Nhóm 10–20 người dùng ít lệnh phù hợp hơn với mục tiêu nhận tin tương đối sớm; đây là đánh giá dựa trên cấu hình, không phải bài load test. Nhóm 50–100 có thể đăng ký trong trần phần mềm nhưng thông báo tới người cuối sẽ chậm hàng chục phút khi chỉ cron xả hàng đợi. Nếu cần 100 người đều được báo trong 1–2 phút thì cấu hình hiện tại chưa đáp ứng theo thiết kế, ngay cả khi D1 còn dư quota.

Các lỗi biên đã báo hôm trước chưa được sửa; người dùng yêu cầu giữ nguyên lỗi /stop sau khi hết quota. Không mở rộng phạm vi để sửa trong lượt đánh giá này.
