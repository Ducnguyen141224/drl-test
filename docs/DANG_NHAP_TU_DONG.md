# Đăng nhập IUH tự động

Bot tự đăng nhập lại khi phiên IUH hết hạn, không cần mở Chrome bằng tay.

## Vì sao phải làm cẩn thận: IUH khóa 15 phút

Trang đăng nhập IUH (`doantn.iuh.edu.vn`) đếm **mọi lần đăng nhập sai**, kể cả khi chỉ sai CAPTCHA.
Sau vài lần sai liên tiếp, hệ thống trả về:

> Bạn đã đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.

Khóa này **theo địa chỉ IP**, không phải theo phiên: đổi cookie, mở trình duyệt khác vẫn bị khóa.
Vì vậy cách làm "đoán CAPTCHA rồi thử lại 10 lần" là **có hại** — nó tự khóa mình 15 phút.

Thiết kế trong repo này phản ánh đúng điều đó:

- Mỗi lần đăng nhập chỉ thử tối đa `LOGIN_MAX_ATTEMPTS` lần (mặc định **2**).
- Đọc được thông báo khóa là **ghi mốc thời gian** và **không thử lại** cho tới khi hết hạn.
- Không có vòng lặp thử lại vô hạn ở bất cứ đâu.

## Hai cách giải CAPTCHA

### 1. `CAPTCHA_PROVIDER=telegram` — miễn phí, chính xác 100%

Khi cần đăng nhập, bot gửi **ảnh CAPTCHA** sang Telegram cho chủ bot. Bạn nhìn rồi nhắn lại 5 ký tự.

```
🔐 CAPTCHA đăng nhập IUH
Nhập 5 ký tự trong ảnh (chỉ chữ thường và số), gửi lại đây là bot đăng nhập ngay.
```

Gõ `a1b2c` → bot đăng nhập, lưu phiên, tiếp tục theo dõi. Mất khoảng 5 giây.

Yêu cầu: tiến trình trả lời Telegram phải đang chạy (chạy bằng **Bật bot.cmd** hoặc `npm run local`),
vì chính nó nhận tin nhắn CAPTCHA của bạn. Nếu chỉ chạy `npm start` thì không ai trả lời tin nhắn.

### 2. `CAPTCHA_PROVIDER=2captcha` — tự động hoàn toàn, trả phí

Điền `CAPTCHA_API_KEY` (đăng ký tại 2captcha.com hoặc dịch vụ tương thích API).

- Giá tham khảo: khoảng **0,5–1 USD cho 1000 lần** giải.
- Độ chính xác thực tế 90–95% → khoảng 1/10 lần đăng nhập phải chờ khóa 15 phút rồi thử lại.

Với bot chỉ đăng nhập khi phiên hết hạn (vài ngày một lần), chi phí gần như bằng 0.

## Cấu hình

Thêm vào `.env`:

```ini
IUH_MSSV=12345678
IUH_PASSWORD=mat-khau-cua-ban
AUTO_LOGIN=true
LOGIN_MAX_ATTEMPTS=2
LOGIN_LOCKOUT_MINUTES=15

CAPTCHA_PROVIDER=telegram
CAPTCHA_API_KEY=
CAPTCHA_TIMEOUT_SECONDS=300

# Kiểm tra hoạt động mỗi 15 phút
POLL_INTERVAL_SECONDS=900
```

`IUH_PASSWORD` chỉ nằm trong `.env` trên máy bạn; `.env` đã có trong `.gitignore` nên không bị đẩy lên Git.
Bot **không** gửi mật khẩu đi đâu ngoài chính trang đăng nhập IUH.

## Cách hoạt động

```
Bộ theo dõi đọc trang Tra cứu
        │
        ├── còn phiên  → lấy danh sách hoạt động, lưu cookie mới
        │
        └── hết phiên  → tự đăng nhập:
                         1. GET login.html   → lấy csrf + cookie PHPSESSID
                         2. GET captcha.php  → lấy ảnh CAPTCHA (dùng một lần)
                         3. giải CAPTCHA     → Telegram hoặc 2captcha
                         4. POST login.html  → đọc kết quả
                         5. kiểm tra lại     → phải thấy bảng tblDoanvien
                         6. ghi file phiên   → .auth/iuh-storage-state.json
                         7. quay lại bước đọc trang, không cần khởi động lại
```

Phân loại phản hồi sau khi POST:

| Phản hồi của IUH | Ý nghĩa | Bot làm gì |
|---|---|---|
| `Mã xác nhận không đúng` | CAPTCHA sai | thử lại (tối đa `LOGIN_MAX_ATTEMPTS`) |
| `MSSV hoặc mật khẩu không đúng` | sai tài khoản | **dừng ngay**, báo Telegram |
| `Phiên làm việc đã hết hạn` | csrf cũ | lấy csrf mới rồi thử lại |
| `đăng nhập sai quá nhiều lần` | đang bị khóa | **ghi mốc khóa, không thử lại** |

## Lệnh

```powershell
npm run login:auto   # đăng nhập tự động một lần
npm run login        # đăng nhập thủ công bằng Chrome (dự phòng)
```

Trên Telegram (chỉ chủ bot):

- `/dangnhap` — mở Chrome trên máy để đăng nhập thủ công.
- `/dangnhap auto` — chạy đăng nhập tự động ngay.
- Nhắn 5 ký tự khi bot đang chờ CAPTCHA — trả lời cho ảnh vừa gửi.

## Xử lý sự cố

**Bot báo "IUH đang tạm khóa đăng nhập"**
Đúng như thông báo: chờ đủ 15 phút. Mốc khóa lưu ở `data/iuh-login-state.json`.
Muốn thử sớm hơn thì xóa `lockedUntil` trong file đó, nhưng đừng làm vậy nhiều lần.

**Bot báo "sai MSSV hoặc mật khẩu"**
Kiểm tra `IUH_MSSV` / `IUH_PASSWORD`: đăng nhập thử bằng trình duyệt tại `sv.iuh.edu.vn`.
Lưu ý mật khẩu có phân biệt chữ hoa/thường và có thể có ký tự đặc biệt — không đặt trong dấu nháy
nếu mật khẩu có dấu `#`.

**Bot gửi ảnh CAPTCHA nhưng không nhận được trả lời**
Tiến trình trả lời Telegram chưa chạy. Bật bằng **Bật bot.cmd** (hoặc `npm run local`), rồi thử lại.

**Muốn quay lại đăng nhập thủ công**
Đặt `AUTO_LOGIN=false`, hoặc dùng `/dangnhap` để mở Chrome.
