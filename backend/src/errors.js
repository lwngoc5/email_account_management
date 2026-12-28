'use strict';
// Danh mục lỗi hướng hành động (báo cáo, Bảng "Các thông báo lỗi và hướng xử lý").
const CATALOG = {
  'E-AUTH': [401, 'Email hoặc mật khẩu không đúng. Kiểm tra lại, hoặc liên hệ quản trị viên P.CNTT&TT nếu quên mật khẩu.'],
  'E-FORBIDDEN': [403, 'Tài khoản của bạn chưa được cấp quyền dùng website. Liên hệ lãnh đạo P.CNTT&TT để được cấp quyền.'],
  'E-SESSION': [401, 'Phiên làm việc đã hết hạn. Hãy đăng nhập lại; danh sách đã kiểm tra vẫn được lưu.'],
  'E-FILE-FORMAT': [400, 'Tệp không phải Excel. Hãy chọn tệp .xlsx theo mẫu M.01/M.02.'],
  'E-FILE-SIZE': [413, 'Tệp vượt quá dung lượng cho phép. Hãy tách danh sách thành nhiều tệp nhỏ hơn rồi tải lên lần lượt.'],
  'E-TEMPLATE': [422, 'Tệp có cấu trúc không đúng với chức năng đang chọn. Hãy chọn đúng mẫu (M.01 cho Khởi tạo; M.02 cho Bảo lưu/Thu hồi).'],
  'E-COLUMN': [422, 'Tệp thiếu cột bắt buộc. Tải mẫu tại liên kết "Tải mẫu", bổ sung cột rồi tải lại.'],
  'E-ROW': [422, 'Dữ liệu dòng không hợp lệ.'],
  'E-DUP': [422, 'Trùng dữ liệu. Xóa một trong các dòng trùng rồi tải lại tệp.'],
  'E-EXISTS': [422, 'Sinh viên đã có tài khoản. Xóa dòng này khỏi danh sách khởi tạo.'],
  'E-DECISION': [400, 'Quy trình Bảo lưu bắt buộc có Quyết định (.pdf, kèm số và ngày Quyết định). Hãy đính kèm rồi bấm "Kiểm tra tệp".'],
  'E-NOT-FOUND': [404, 'Không tìm thấy dữ liệu yêu cầu.'],
  'E-STATE': [409, 'Đối tượng không ở trạng thái phù hợp để thực hiện thao tác này.'],
  'E-ALREADY-SENT': [409, 'Đợt thu hồi này đã được gửi thông báo hoặc đang gửi. Để gửi lại thư lỗi, dùng nút "Gửi lại thư lỗi".'],
  'E-SEND-PARTIAL': [200, 'Một số thư gửi lỗi, chưa được đặt lịch xóa. Mở chi tiết đợt thu hồi rồi bấm "Gửi lại thư lỗi".'],
  'E-SEND': [502, 'Không gửi được thư PL.01 tới địa chỉ này. Kiểm tra dịch vụ gửi thư rồi bấm "Gửi lại thư lỗi".'],
  'E-EMAIL-SYSTEM': [503, 'Không kết nối được hệ thống email của Trường. Dòng này chưa được xử lý; sau ít phút hãy tải lại danh sách gồm các dòng lỗi, hoặc liên hệ quản trị hệ thống.'],
  'E-DELETE': [200, 'Một số tài khoản đến hạn chưa xóa được do lỗi hệ thống email. Hệ thống sẽ tự thử lại vào lần quét sau.'],
  'E-EXPIRED': [410, 'Hồ sơ đã quá thời hạn lưu trữ nên không còn được xuất.'],
  'E-INTERNAL': [500, 'Đã xảy ra lỗi hệ thống. Hãy thử lại; nếu vẫn lỗi, liên hệ quản trị hệ thống.'],
};

class AppError extends Error {
  constructor(code, detail, extra) {
    const entry = CATALOG[code] || CATALOG['E-INTERNAL'];
    super(detail || entry[1]);
    this.code = code in CATALOG ? code : 'E-INTERNAL';
    this.status = entry[0];
    this.detail = detail || entry[1];
    this.extra = extra;
  }
  toJSON() { return { code: this.code, message: this.detail, ...(this.extra || {}) }; }
}
module.exports = { AppError, CATALOG };
