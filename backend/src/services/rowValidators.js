'use strict';
const { EMAIL_DOMAIN } = require('../config');

const STATUS_VI = { ACTIVE: 'Đang hoạt động', PRESERVED: 'Đã bảo lưu', PENDING_DELETION: 'Chờ xóa', DELETED: 'Đã xóa' };
const err = (rowNo, column, errorCode, message) => ({ rowNo, columnName: column, errorCode, message: message.slice(0, 255) });
// Độ dài tối đa theo cột trong CSDL (migrations/001_schema.sql).
const MAX_LENGTH = { studentId: 20, cccd: 20, fullName: 100, academicYear: 20, phone: 15, email: 100 };
const tooLong = (n, field, label, value) => (value && value.length > MAX_LENGTH[field] ? [err(n, label, 'E-ROW', `Dòng ${n}, cột "${label}": dài ${value.length} ký tự, tối đa ${MAX_LENGTH[field]}. Sửa lại rồi tải lại tệp.`)] : []);
const blank = (r, n, field, label) => err(r.rowNo, label, 'E-ROW', `Dòng ${n}, cột "${label}": đang để trống. Điền ${label.toLowerCase()} cho dòng này rồi tải lại tệp.`);

/** Strategy: mỗi loại quy trình có một bộ kiểm tra dòng riêng; trả danh sách lỗi (rỗng nếu hợp lệ). */
async function validateCreate(rows, { repos }) {
  const errors = []; const seenId = new Map(); const seenCccd = new Map();
  for (const r of rows) {
    const n = r.rowNo;
    if (!r.studentId) errors.push(blank(r, n, 'studentId', 'Mã sinh viên'));
    if (!r.fullName) errors.push(blank(r, n, 'fullName', 'Họ và tên'));
    if (!r.academicYear) errors.push(blank(r, n, 'academicYear', 'Niên khóa'));
    errors.push(...tooLong(n, 'studentId', 'Mã sinh viên', r.studentId), ...tooLong(n, 'fullName', 'Họ và tên', r.fullName), ...tooLong(n, 'academicYear', 'Niên khóa', r.academicYear));
    if (!r.cccd) errors.push(blank(r, n, 'cccd', 'CCCD'));
    else if (!/^\d{12}$/.test(r.cccd)) errors.push(err(n, 'CCCD', 'E-ROW', `Dòng ${n}, cột "CCCD": phải gồm đúng 12 chữ số (đang là ${r.cccd.length} ký tự). Sửa lại rồi tải lại tệp.`));
    if (r.phone && !/^[0-9+().\s-]{8,15}$/.test(r.phone)) errors.push(err(n, 'Số điện thoại', 'E-ROW', `Dòng ${n}, cột "Số điện thoại": không đúng định dạng. Sửa lại rồi tải lại tệp.`));
    for (const [map, key, label, col] of [[seenId, r.studentId, 'mã sinh viên', 'Mã sinh viên'], [seenCccd, r.cccd, 'CCCD', 'CCCD']]) {
      if (!key) continue;
      if (map.has(key)) errors.push(err(n, col, 'E-DUP', `Dòng ${map.get(key)} và dòng ${n} trùng ${label} ${key}. Xóa một trong hai dòng rồi tải lại tệp.`));
      else map.set(key, n);
    }
    if (r.studentId) {
      const live = await repos.findLiveAccountByStudent(r.studentId);
      if (live) errors.push(err(n, 'Mã sinh viên', 'E-EXISTS', `Sinh viên ${r.studentId} đã có tài khoản ${live.emailAddress} (${STATUS_VI[live.status]}). Xóa dòng ${n} khỏi danh sách khởi tạo.`));
    }
    if (r.cccd && /^\d{12}$/.test(r.cccd)) {
      const other = await repos.findStudentByCccd(r.cccd);
      if (other && other.studentId !== r.studentId) errors.push(err(n, 'CCCD', 'E-DUP', `Dòng ${n}: CCCD ${r.cccd} đã thuộc sinh viên ${other.studentId}. Kiểm tra lại CCCD hoặc mã sinh viên.`));
    }
  }
  return errors;
}

function accountValidator(allowed, actionVi) {
  return async function validate(rows, { repos }) {
    const errors = []; const seen = new Map();
    for (const r of rows) {
      const n = r.rowNo; const email = (r.email || '').toLowerCase();
      if (!email) { errors.push(blank(r, n, 'email', 'Email')); continue; }
      if (!email.endsWith(EMAIL_DOMAIN)) { errors.push(err(n, 'Email', 'E-ROW', `Dòng ${n}, cột "Email": "${r.email}" không thuộc miền ${EMAIL_DOMAIN}. Sửa lại rồi tải lại tệp.`)); continue; }
      if (email.length > MAX_LENGTH.email) { errors.push(...tooLong(n, 'email', 'Email', email)); continue; }
      if (seen.has(email)) { errors.push(err(n, 'Email', 'E-DUP', `Dòng ${seen.get(email)} và dòng ${n} trùng email ${email}. Xóa một trong hai dòng rồi tải lại tệp.`)); continue; }
      seen.set(email, n);
      const acc = await repos.findAccountByAddress(email);
      if (!acc) errors.push(err(n, 'Email', 'E-NOT-FOUND', `Không tìm thấy tài khoản ${email} (dòng ${n}). Đối chiếu cột Email trong tệp M.02 với đơn vị gửi danh sách.`));
      else if (!allowed.includes(acc.status)) errors.push(err(n, 'Email', 'E-STATE', `Tài khoản ${email} đang ở trạng thái ${STATUS_VI[acc.status]} nên không thể ${actionVi}. Kiểm tra lại Quyết định với P.CTSV&KTX.`));
    }
    return errors;
  };
}
const validatorFor = (type) => ({ CREATE: validateCreate, PRESERVE: accountValidator(['ACTIVE'], 'bảo lưu'), REVOKE: accountValidator(['ACTIVE', 'PRESERVED'], 'thu hồi') })[type];
module.exports = { validatorFor, STATUS_VI, MAX_LENGTH };
