# Hiệu suất bot cloud đến 16/10/2026

Đọc khoảng 12:06–12:10 giờ Việt Nam. Chỉ kiểm tra: không sửa production, không deploy, không đổi gói, không gửi tin thử hoặc push Git. Computer-use dùng để đọc Worker Metrics (24 giờ và 7 ngày), D1 Metrics và Workers Plans; REST quản trị dùng đọc trạng thái hiện tại. Firecrawl trả lỗi kết nối link_id nên giới hạn được đối chiếu qua công cụ web với tài liệu chính thức.

## Trạng thái hiện tại

- Bản 1e2071ca-5ae8-45fe-8018-5fa121b5b3c3, 100% traffic; lịch mỗi phút, 6 lần thử gửi/lượt drain.
- Phiên hợp lệ, lastError=null, webhookPending=0, webhookError=null, queue=0, pending retries=0; 4 người nhận đang bật.
- Lần đọc thành công 12:06:05; bảng IUH có 0 hoạt động tại thời điểm kiểm tra, không phải lỗi parser được báo.
- D1 quick_check=ok; file_size=77.824 byte; không có lease bị giữ tại lần đọc.
- Workers Plans hiển thị Free, $0, Current plan. Không thay đổi đăng ký dịch vụ khác của tài khoản.

## Số liệu dashboard

| Chỉ số | 24 giờ gần nhất | Cửa sổ 7 ngày gồm các ngày đã chạy từ 11/10 |
| --- | --- | --- |
| Invocations (gồm cron, không đồng nhất HTTP quota) | khoảng 1.440 | khoảng 6.690 |
| Runtime errors | 0 | 0 |
| Exceeded CPU / memory | 0 / 0 | 0 / 0 |
| Client cancelled | 0 | 3, thuộc phiên bản cũ 57d39207 |
| CPU P50 | 7,17 ms | 5,73 ms |
| CPU P90 | 9,43 ms | 9,05 ms |
| CPU P99 | 12,21 ms | 16,38 ms |
| CPU P999 | 12,21 ms | 33,33 ms |
| Memory P99 | 1,91 MB | 2,10 MB |
| Gọi Telegram | 2 | khoảng 90 |

Các percentile là nhãn tổng của biểu đồ dashboard, không phải maximum hay số đo riêng nhánh gửi 6 tin. Cửa sổ 7 ngày bao gồm bản cũ, lúc thử nghiệm và khoảng thời gian chưa triển khai; không được quy thành uptime 100%. Lỗi IUH được code bắt và lưu lastError nên errors runtime=0 cũng không chứng minh mọi lần polling đã thành công. Đã có sự cố nhận diện hết phiên ngày 13–14/10, sửa ở bản hiện tại.

D1 24 giờ: khoảng 8.620 queries, 25.850 rows read, 5.750 rows written, median SQL latency khoảng 0,18 ms. So với quota Free toàn tài khoản: đọc khoảng 0,517%, ghi khoảng 5,75%. Đây là số liệu database bot, không kiểm kê tất cả database khác. Số liệu có làm tròn và độ trễ giữa thẻ/chart.

## Có thể tăng không?

**Chưa đủ bằng chứng để tăng production trực tiếp.** D1/RAM chưa là nút thắt, nhưng CPU P90 gần 10 ms và P99 vượt 10 ms dù 24 giờ chỉ có 2 lần gọi Telegram. Free có độ linh hoạt cho đỉnh CPU không thường xuyên; vượt thường xuyên có thể bị kết thúc. Không được lấy errors=0 hoặc quota D1 còn dư để suy ra có thể nhân số tin lên tương ứng.

- Giữ 6 tin/lượt và 60 giây hiện tại là lựa chọn thận trọng; không có bằng chứng bắt buộc giảm ngay vì chưa có runtime limit errors.
- Với 4 người hiện có, một thông báo cần 4 tin, đã nằm trong batch 6. Tăng batch không làm thông báo cho nhóm hiện tại nhanh hơn khi queue rỗng. Độ chờ chính vẫn là polling, đăng nhập và trạng thái IUH.
- Nhóm 20 người: batch 6 cần 4 lượt; người cuối khoảng 3 phút sau lượt đầu, chưa tính retry/backlog/chờ phát hiện.
- Batch 8 có thể là bước thử có kiểm soát **sau tối ưu và đo tải batch thực**, không phải mức đã được chứng minh an toàn. Batch 10–20 làm tăng CPU, D1 queries và subrequests cùng invocation, cần kiểm tra giới hạn trước khi chọn.
- Chu kỳ 30 giây không phải đổi một giá trị Cron: cần cơ chế lập lịch khác, sửa circuit breaker từ 1.500 lượt/ngày để đủ ít nhất 2.880 lượt cộng phần dư, rồi đo lại CPU. Không khuyến nghị gộp hai poll trong một invocation chỉ dựa trên số liệu tải nhẹ.
- Định hướng tối ưu: đo CPU riêng polling/parsing và drain bằng dữ liệu giả/tải cô lập; giảm số round-trip SQL mỗi tin bằng batch/claim phù hợp, vẫn giữ quota nguyên tử, ưu tiên owner/login và retry; kiểm chứng trước khi deploy. Chưa thực hiện thay đổi nào trong lượt này.

Giới hạn và nguồn hiện hành: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) — Free 10 ms CPU cho HTTP/Cron, 128 MB/isolate, 50 subrequests/request; [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) — Free 5 triệu rows read/ngày, 100 nghìn rows written/ngày, 5 GB tổng. Không nâng Paid trong quá trình đánh giá.
