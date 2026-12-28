'use strict';
const bcrypt = require('bcryptjs');
const { AppError } = require('../errors');

class AuthService {
  constructor({ repos }) { this.repos = repos; }
  /** Tiền điều kiện: email và pw khác rỗng. Hậu điều kiện: trả thông tin cán bộ và ghi LOGIN_SUCCESS; ngược lại ném E-AUTH và ghi LOGIN_FAILED. */
  async login(email, password, ip) {
    if (!email || !password) throw new AppError('E-AUTH');
    const staff = await this.repos.findStaffByEmail(String(email).trim().toLowerCase());
    const ok = staff && staff.isActive && (await bcrypt.compare(String(password), staff.passwordHash));
    if (!ok) {
      await this.repos.addAudit({ staffId: staff ? staff.staffId : null, action: 'LOGIN_FAILED', target: String(email).slice(0, 200), ip });
      throw new AppError('E-AUTH'); // thông báo chung, không tiết lộ email hay mật khẩu sai
    }
    await this.repos.addAudit({ staffId: staff.staffId, action: 'LOGIN_SUCCESS', ip });
    return AuthService.publicStaff(staff);
  }
  static publicStaff(s) { return { staffId: s.staffId, email: s.email, fullName: s.fullName }; }
  async hash(password) { return bcrypt.hash(password, 10); }
}
module.exports = { AuthService };
