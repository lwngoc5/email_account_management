# Website Quản lý Tài khoản Email sinh viên (HMU)

Mã nguồn hiện thực thiết kế trong báo cáo "Phân tích và thiết kế hệ thống phần mềm" (quy trình QT.09.CNTT&TT):
khởi tạo, bảo lưu, thu hồi tài khoản email `@daihocyhanoi.edu.vn` từ danh sách Excel (M.01, M.02), gửi thư PL.01,
xóa tài khoản sau 30 ngày và lưu hồ sơ công việc chỉ đọc 5 năm.

**Công nghệ:** Node.js 20 + Express, React (Vite), MySQL 8 (InnoDB), Docker.

## Chạy thử nhanh (không cần MySQL)

Trên Windows: nhấp đúp `chay_web.bat` (tự cài thư viện, build giao diện, chạy web và mở trình duyệt). Hoặc chạy tay:

```bash
cd frontend && npm ci && npm run build && cd ..
cd backend && npm ci && npm run dev:memory
# mở http://localhost:8080 — đăng nhập: canbo@daihocyhanoi.edu.vn / Passw0rd!
npm run samples      # tạo samples/M01_mau.xlsx (Khởi tạo) và samples/M02_mau.xlsx (Bảo lưu/Thu hồi), dữ liệu giả
```
Chế độ này lưu dữ liệu trong bộ nhớ (mất khi tắt) và dùng hệ thống email + SMTP giả lập.

## Chạy đầy đủ với Docker (api + worker + MySQL)

```bash
cp .env.example .env            # điền SESSION_SECRET, DB_PASSWORD
docker compose up -d --build    # tự chạy migration khi khởi động
docker compose exec -e ADMIN_EMAIL=canbo@daihocyhanoi.edu.vn -e ADMIN_PASSWORD='MatKhau-Du-Manh' api npm run seed:admin
# mở http://localhost:8080
```

## Phát triển

```bash
cd backend && npm ci && npm test            # 80 test, trong đó 7 test MySQL chỉ chạy khi TEST_MYSQL=1; npm run lint
cd frontend && npm ci && npm run dev        # http://localhost:5173, proxy /api -> :8080
```
Kiểm thử trên MySQL thật (ràng buộc CHECK, trigger hồ sơ chỉ đọc, cột sinh tự động, giao dịch):
tạo một CSDL thử mới, rồi `DB_NAME=email_mgmt_test npm run migrate && TEST_MYSQL=1 DB_NAME=email_mgmt_test npm test -- mysql`.

## Cấu trúc (khớp mục 3.1.3 của báo cáo)

```
backend/src/
  routes/ controllers/      Route -> Controller (không chứa nghiệp vụ)
  middleware/               xác thực phiên, upload (multer), xử lý lỗi tập trung
  services/                 AuthService, ImportService, AccountService, NotificationService,
                            RevocationService, DeletionScheduler, WorkRecordService, JobService/JobWorker
  repositories/             MySqlRepos (thật) và MemoryRepos (kiểm thử/demo) cùng hợp đồng
  integration/              IEmailSystemGateway: EmailSystemAdapter (thật) | MockEmailSystemAdapter;
                            IMailSender: SmtpMailSender | MockMailSender; AdapterFactory (EMAIL_MODE)
  server.js  worker.js      API và worker (hàng đợi job + lập lịch xóa 01:00 hằng ngày, chạy bù khi bỏ lỡ)
backend/migrations/         001_schema.sql, 002_triggers.sql (mục 3.2.1 của báo cáo), grants.sql
frontend/src/pages/         Đăng nhập, luồng 3 bước (Khởi tạo/Bảo lưu/Thu hồi), Thu hồi, Tài khoản, Hồ sơ
```

## API (tiền tố `/api/v1`)
`POST /auth/login|logout`, `GET /auth/me`; `POST /imports`, `GET /imports/{id}`, `POST /imports/{id}/confirm`;
`GET /revocations[/{id}]`, `POST /revocations/{id}/notifications[/retry]`; `GET /jobs/{id}`;
`GET /accounts[/{id}]`; `GET /dashboard` (trang Tổng quan); `GET /work-records[/{id}[/export|/decision]]`; `GET /templates/{CREATE|PRESERVE|REVOKE}`.
Lỗi trả dạng `{ "error": { "code": "E-…", "message": "…" } }` theo danh mục lỗi của báo cáo.

## Cấu hình
Xem `.env.example`. Hai chế độ email: `EMAIL_MODE=mock` (mặc định) và `school` (gọi Admin API của Trường qua `SCHOOL_API_URL`).

## Hạn chế đã biết
- **`EmailSystemAdapter` dựa trên API giả định** (PUT/POST/DELETE `/accounts/{email}`): cần chỉnh theo tài liệu Admin API thật của Trường.
- MySQL 8 mặc định dùng `caching_sha2_password`; kết nối không có TLS cần `DB_ALLOW_PUBLIC_KEY=true` (docker-compose và CI đã bật). Chỉ dùng trong mạng tin cậy; khi vận hành thật nên dùng TLS.
- Mỗi CSDL chỉ có một worker hoạt động (khóa `GET_LOCK` của MySQL, `src/workerRunner.js`); worker chạy thêm sẽ chờ và tiếp quản khi worker chính dừng, kể cả job đang chạy dở. Nếu worker dừng đúng lúc vừa gửi xong một thư mà chưa kịp ghi kết quả, thư đó có thể được gửi lại.
- Chỉ nhận tệp `.xlsx` (DR-01). Tệp `.xls` (Excel cũ) bị từ chối với hướng dẫn mở bằng Excel và lưu lại thành `.xlsx`.
- Mọi ngày nghiệp vụ (ngày dự kiến xóa = ngày gửi PL.01 + 30, hạn lưu = ngày lập hồ sơ + 5 năm, lịch xóa 01:00) tính theo giờ Việt Nam (UTC+07:00); phiên MySQL đặt `time_zone = '+07:00'`.
- Phiên đăng nhập lưu trong bộ nhớ tiến trình (đủ cho một instance); khi chạy nhiều instance cần session store dùng chung (ví dụ Redis/MySQL).
- Chưa có chức năng quản lý cán bộ trên giao diện (tạo bằng `npm run seed:admin`), chưa có thay đổi mật khẩu.
- Hồ sơ chỉ đọc được bảo vệ bằng trigger và quyền: dùng tài khoản CSDL ứng dụng theo `migrations/grants.sql`, không dùng root khi vận hành thật.
