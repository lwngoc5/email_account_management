'use strict';
/**
 * Hợp đồng giao diện IEmailSystemGateway (Dependency Inversion): Service chỉ phụ thuộc vào hợp đồng này,
 * không biết hệ thống email thật hay bản giả lập. Mọi bản cài đặt phải lũy đẳng:
 *  - createAccount({ email, fullName, studentId }) -> { email }   (tạo lại tài khoản đã có không lỗi)
 *  - preserveAccount(email) -> void
 *  - deleteAccount(email)   -> void                                 (xóa tài khoản không còn tồn tại không lỗi)
 *  - exists(email) -> boolean
 * Lỗi kết nối phải ném AppError('E-EMAIL-SYSTEM').
 */
const METHODS = ['createAccount', 'preserveAccount', 'deleteAccount', 'exists'];
function assertGateway(g) {
  for (const m of METHODS) if (typeof g[m] !== 'function') throw new Error(`IEmailSystemGateway thiếu phương thức ${m}`);
  return g;
}
module.exports = { METHODS, assertGateway };
