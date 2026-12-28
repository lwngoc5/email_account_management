'use strict';
const { AppError } = require('../errors');

/** Bản giả lập trong bộ nhớ; có thể bơm lỗi để kiểm thử (QS-04, R-01). */
class MockEmailSystemAdapter {
  constructor() { this.accounts = new Map(); this.failFor = new Set(); this.down = false; this.calls = []; }
  _check(email) {
    if (this.down || this.failFor.has(email)) throw new AppError('E-EMAIL-SYSTEM');
  }
  async createAccount({ email, fullName, studentId }) {
    this.calls.push(['create', email]); this._check(email);
    if (!this.accounts.has(email)) this.accounts.set(email, { fullName, studentId, state: 'ACTIVE' });
    return { email };
  }
  async preserveAccount(email) {
    this.calls.push(['preserve', email]); this._check(email);
    const a = this.accounts.get(email); if (a) a.state = 'PRESERVED';
  }
  async deleteAccount(email) { this.calls.push(['delete', email]); this._check(email); this.accounts.delete(email); }
  async exists(email) { this._check(email); return this.accounts.has(email); }
}
module.exports = { MockEmailSystemAdapter };
