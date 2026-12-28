'use strict';
const { AppError } = require('../errors');

/**
 * Bản cài đặt gọi Admin API của hệ thống email Trường. LƯU Ý: đặc tả API thật chưa được cung cấp trong
 * phạm vi môn học, nên các đường dẫn dưới đây là GIẢ ĐỊNH (REST/JSON + Bearer token) và cần chỉnh lại khi có tài liệu.
 */
class EmailSystemAdapter {
  constructor({ apiUrl, apiToken, fetchImpl = globalThis.fetch }) {
    if (!apiUrl) throw new Error('SCHOOL_API_URL chưa được cấu hình');
    this.base = apiUrl.replace(/\/$/, ''); this.token = apiToken; this.fetch = fetchImpl;
  }
  async _call(method, path, body, okStatuses = [200, 201, 204]) {
    let res;
    try {
      res = await this.fetch(this.base + path, { method, headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.token}` }, body: body ? JSON.stringify(body) : undefined });
    } catch (e) { throw new AppError('E-EMAIL-SYSTEM'); }
    if (!okStatuses.includes(res.status)) throw new AppError('E-EMAIL-SYSTEM');
    return res;
  }
  async createAccount({ email, fullName, studentId }) {
    await this._call('PUT', `/accounts/${encodeURIComponent(email)}`, { fullName, studentId }); // PUT: lũy đẳng
    return { email };
  }
  async preserveAccount(email) { await this._call('POST', `/accounts/${encodeURIComponent(email)}/preserve`); }
  async deleteAccount(email) { await this._call('DELETE', `/accounts/${encodeURIComponent(email)}`, null, [200, 204, 404]); }
  async exists(email) { return (await this._call('GET', `/accounts/${encodeURIComponent(email)}`, null, [200, 404])).status === 200; }
}
module.exports = { EmailSystemAdapter };
