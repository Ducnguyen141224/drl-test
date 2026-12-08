# Phiên IUH ngắn: sửa xác minh và thu bằng chứng

## Hợp đồng vận hành

- Cron giữ nguyên một phút. Phản hồi có bảng được bảo vệ và không có dấu hiệu đăng nhập mới được coi là hợp lệ.
- Khi IUH yêu cầu đăng nhập, đọc lại đúng bảng một lần bằng cookie gốc, không dùng cookie mới từ phản hồi thất bại. Chỉ kết luận cần đăng nhập sau ba lượt âm tính liên tiếp, cách nhau tối thiểu 30 giây. Lỗi mạng/5xx/trang không rõ không phải bằng chứng hết phiên và ngắt chuỗi xác nhận.
- Cookie bị loại khỏi phiên hoạt động sau xác nhận vẫn được giữ dưới dạng mã hóa trong cửa sổ phục hồi 15 phút. Mỗi 5 phút thử đọc bảng bằng cookie đó, không gửi lại mật khẩu. Chỉ phục hồi khi đọc được bảng; đăng nhập mới luôn thắng, không ghi đè bằng phiên cũ. Sau cửa sổ, Cron xóa bản phục hồi. Không mở lại thử giữ phiên trang chủ một cách tự động.
- Giữ nội dung sự kiện, quyền nhóm, quota, tốc độ gửi tối đa 6/lượt và cảnh báo hết phiên hiện có. Chỉ bổ sung một tin riêng khi phục hồi được phiên cũ.

## Hợp đồng chẩn đoán riêng

`GET /admin/session-health` yêu cầu Bearer ADMIN_SECRET như các route quản trị hiện có. Trả `{health,recovery}`. Health có tối đa 16 quan sát: thời điểm, loại kết quả, mã HTTP, phân loại đường trang, có bảng/form đăng nhập, cookie có đổi hay không và trace/region Vercel đã giới hạn định dạng. Không trả binding, cookie, HTML, MSSV, mật khẩu, token hay exception. Recovery chỉ có hạn kết thúc, lịch thử và số lượt thử; không trả bản mã cookie. Lệnh `node scripts/manage.mjs session-health` gọi route này. Không bật Workers logs lưu trữ.

`node scripts/diagnose-session-paths.mjs` đọc cookie hoạt động hoặc cookie phục hồi còn trong hạn, giải mã trong bộ nhớ và so sánh relay → trực tiếp từ máy → relay. Kết nối trực tiếp dùng đúng client HTTPS/TLS/header của relay; không tắt xác minh chứng chỉ. Chỉ in metadata, không lưu cookie/HTML. Phép thử ba lượt đọc này không tự đăng nhập và không chứng minh nguyên nhân riêng nếu IUH từ chối ở mọi đường.

## Giả thuyết cần phân biệt

Hai lần quan sát cũ bị nhận diện hết phiên sau khoảng 30 phút và 16 phút. Truy cập trang chủ mỗi 5 phút không giữ được lần thứ hai. Chưa xác minh thời hạn phía IUH. Vercel công bố IP đầu ra mặc định lấy từ một tập IP động: https://vercel.com/academy/optimize-your-vercel-account/backend-egress . Điều đó không chứng minh IUH ràng buộc phiên theo IP; cần kết quả đối chứng với cùng cookie. Trace Vercel là mã yêu cầu/đường xử lý, không phải địa chỉ IP đầu ra và không được suy diễn thành IP.

Bản local giữ nguyên. Không push Git, không nâng gói. Các kiểm thử mô phỏng chứng minh hành vi bot dưới lỗi giả lập, không chứng minh server IUH gia hạn phiên.

## Triển khai và kiểm thử

Worker production `791addae-eb51-44ef-bf7b-72aa051aff76` đã triển khai ngày 08/12/2026 bằng guard Workers Free (biên nhận dashboard 07:00 UTC còn trong hạn 30 phút). Không thay đổi relay Vercel, lịch Cron, secrets, tài nguyên trả phí hoặc bản local. Route chẩn đoán mới trả `health:null,recovery:null` khi chưa có phiên thử mới; production vẫn active nhưng phiên cũ đã bị bản trước xóa. Webhook pending 0, không có lỗi.

81 kiểm thử tổng thể chạy tuần tự đạt, gồm 73 kiểm tra con Worker/D1. Các kiểm tra mới bao gồm phục hồi từ phản hồi đăng nhập giả tạm thời bằng đúng cookie gốc, ba xác nhận có khoảng cách, không cảnh báo sớm, lưu bản phục hồi mã hóa, giữ ưu tiên cho đăng nhập mới khi chạy đồng thời, tự phục hồi sau 5 phút và kết thúc/xóa sau hạn phục hồi. Đã yêu cầu chủ bot tự đăng nhập để so sánh cùng cookie trên hai đường kết nối thực tế; chưa có kết luận căn nguyên phía IUH.
