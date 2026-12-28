'use strict';
const { AppError } = require('../errors');
const { generateAddress } = require('../util/vn');
const { STATUS_VI } = require('./rowValidators');

const reason = (code, msg) => `${code}: ${msg}`.slice(0, 250);

class AccountService {
  constructor({ repos, gateway, workRecords, clock = () => new Date(), log = () => {} }) {
    Object.assign(this, { repos, gateway, workRecords, clock, log });
  }

  async _finishRow(job, batchId, recordId, row, outcome) {
    // outcome: { ok, emailId, studentId, action, note }
    // Sinh viên chưa có trong hệ thống (ví dụ CCCD đã thuộc người khác) thì không có đối tượng để lập dòng hồ sơ; lý do vẫn được ghi ở import_row.
    const known = outcome.ok || (outcome.studentId && (await this.repos.findStudent(outcome.studentId)));
    await this.repos.transaction(async (tx) => {
      await tx.setRowResult(batchId, row.rowNo, outcome.ok ? 'SUCCESS' : 'FAILED', outcome.ok ? null : outcome.note);
      if (known) await tx.insertDetails(recordId, [{ studentId: outcome.studentId, emailId: outcome.emailId || null, action: outcome.action, result: outcome.ok ? 'SUCCESS' : 'FAILED', note: outcome.ok ? null : outcome.note, actionAt: this.clock() }]);
    });
    job[outcome.ok ? 'succeeded' : 'failed'] += 1;
    await this.repos.updateJob(job.jobId, { succeeded: job.succeeded, failed: job.failed });
  }

  async _run(job, expectedType, expectedStatus, perRow) {
    const batch = await this.repos.getBatch(job.batchId);
    if (!batch || batch.processType !== expectedType || !['CONFIRMED', 'COMPLETED'].includes(batch.status)) throw new AppError('E-STATE');
    const recordId = await this.workRecords.ensureRecord(batch.batchId);
    const rows = (await this.repos.allRows(batch.batchId));
    job.succeeded = rows.filter((r) => r.result === 'SUCCESS').length; job.failed = rows.filter((r) => r.result === 'FAILED').length;
    await this.repos.updateJob(job.jobId, { total: rows.length, succeeded: job.succeeded, failed: job.failed });
    for (const row of rows.filter((r) => r.result === 'PENDING')) { // lũy đẳng: chạy lại chỉ xử lý các dòng chưa có kết quả
      let outcome;
      try { outcome = await perRow(row, batch); } catch (e) {
        outcome = { ok: false, studentId: row.studentId, action: expectedType === 'CREATE' ? 'CREATED' : 'PRESERVED', note: reason(e.code || 'E-INTERNAL', e.message) };
        this.log('warn', { event: 'row_failed', batchId: batch.batchId, jobId: job.jobId, row: row.rowNo, reason: outcome.note });
      }
      await this._finishRow(job, batch.batchId, recordId, row, outcome);
    }
    await this.repos.updateBatch(batch.batchId, { status: 'COMPLETED' });
  }

  /** Mỗi dòng có đúng một kết quả: tài khoản ACTIVE mới hoặc dòng FAILED kèm lý do (QS-04). Mật khẩu ban đầu không được lưu. */
  async createAndActivate(job) {
    const taken = async (addr) => !!(await this.repos.findAccountByAddress(addr));
    return this._run(job, 'CREATE', 'CONFIRMED', async (row) => {
      const live = await this.repos.findLiveAccountByStudent(row.studentId);
      // Lần chạy trước dừng ngay sau khi tạo tài khoản, trước khi ghi kết quả: tài khoản chưa có dòng hồ sơ nào nên tính là thành công.
      if (live && !(await this.repos.listDetailsByEmail(live.emailId)).length) return { ok: true, studentId: row.studentId, emailId: live.emailId, action: 'CREATED' };
      if (live) return { ok: false, studentId: row.studentId, action: 'CREATED', note: reason('E-EXISTS', `Sinh viên ${row.studentId} đã có tài khoản ${live.emailAddress}.`) };
      if (!(await this.repos.findStudent(row.studentId))) {
        // Một đợt khác có thể đã đăng ký CCCD này sau khi danh sách được kiểm tra (DR-02).
        const owner = await this.repos.findStudentByCccd(row.cccd);
        if (owner) return { ok: false, studentId: row.studentId, action: 'CREATED', note: reason('E-DUP', `Dòng ${row.rowNo}: CCCD ${row.cccd} đã thuộc sinh viên ${owner.studentId}. Kiểm tra lại CCCD hoặc mã sinh viên.`) };
        await this.repos.insertStudent({ studentId: row.studentId, cccd: row.cccd, fullName: row.fullName, academicYear: row.academicYear, phone: row.phone || null });
      }
      const address = await generateAddress(row.fullName, row.academicYear, taken);
      if (!address) return { ok: false, studentId: row.studentId, action: 'CREATED', note: reason('E-ROW', 'Không sinh được địa chỉ email từ họ tên.') };
      await this.gateway.createAccount({ email: address, fullName: row.fullName, studentId: row.studentId }); // gọi hệ thống ngoài trước, ghi CSDL sau
      const emailId = await this.repos.insertAccount({ studentId: row.studentId, emailAddress: address, status: 'ACTIVE', activatedAt: this.clock() });
      return { ok: true, studentId: row.studentId, emailId, action: 'CREATED' };
    });
  }

  /** Tài khoản ACTIVE trong danh sách chuyển PRESERVED; dòng không hợp lệ ghi FAILED kèm lý do. */
  async preserve(job) {
    return this._run(job, 'PRESERVE', 'CONFIRMED', async (row) => {
      const acc = await this.repos.findAccountByAddress(row.emailAddress);
      const base = { studentId: acc ? acc.studentId : row.studentId, emailId: acc && acc.emailId, action: 'PRESERVED' };
      if (!acc) return { ...base, ok: false, studentId: row.studentId, note: reason('E-NOT-FOUND', `Không tìm thấy tài khoản ${row.emailAddress} (dòng ${row.rowNo}).`) };
      // Lần chạy trước dừng ngay sau khi bảo lưu, trước khi ghi kết quả: chưa có dòng hồ sơ bảo lưu nào nên tính là thành công.
      if (acc.status === 'PRESERVED' && !(await this.repos.listDetailsByEmail(acc.emailId)).some((d) => d.action === 'PRESERVED' && d.result === 'SUCCESS')) return { ...base, ok: true };
      if (acc.status !== 'ACTIVE') return { ...base, ok: false, note: reason('E-STATE', `Tài khoản ${acc.emailAddress} đang ở trạng thái ${STATUS_VI[acc.status]} nên không thể bảo lưu.`) };
      await this.gateway.preserveAccount(acc.emailAddress);
      await this.repos.updateAccount(acc.emailId, { status: 'PRESERVED' });
      return { ...base, ok: true };
    });
  }

  async search(filter) { return this.repos.searchAccounts(filter); }
  async detail(emailId) {
    const acc = await this.repos.getAccount(emailId);
    if (!acc) throw new AppError('E-NOT-FOUND', 'Không tìm thấy tài khoản.');
    return { ...acc, history: await this.repos.listDetailsByEmail(emailId) };
  }
}
module.exports = { AccountService };
