'use strict';
const { AppError } = require('../errors');

class RevocationService {
  constructor({ repos }) { this.repos = repos; }
  async list(filter) { return this.repos.listBatches({ ...filter, type: 'REVOKE' }); }
  async _batch(id, tx) {
    const b = tx ? await tx.lockBatch(id) : await this.repos.getBatch(id);
    if (!b || b.processType !== 'REVOKE') throw new AppError('E-NOT-FOUND', 'Không tìm thấy đợt thu hồi.');
    return b;
  }
  /** Sinh viên trong đợt, trạng thái thư và ngày dự kiến xóa. */
  async detail(batchId) {
    const batch = await this._batch(batchId);
    const rows = await this.repos.allRows(batchId);
    const notes = new Map((await this.repos.listNotifications(batchId)).map((n) => [n.emailId, n]));
    const items = [];
    for (const r of rows) {
      const acc = await this.repos.findAccountByAddress(r.emailAddress);
      const n = acc && notes.get(acc.emailId);
      items.push({ row: r.rowNo, email: r.emailAddress, studentId: acc && acc.studentId, fullName: acc && acc.fullName, accountStatus: acc && acc.status,
        noticeStatus: n ? n.status : 'NOT_SENT', attempts: n ? n.attempts : 0, lastError: n && n.lastError, scheduledDeletionDate: acc && acc.scheduledDeletionDate });
    }
    return { batchId, status: batch.status, uploadedAt: batch.uploadedAt, items };
  }
  /** Tiền điều kiện: status = NOTICE_PENDING và chưa có job đang chạy. Trả jobId ngay, không chờ gửi xong. */
  async requestNotices(batchId, staff, ip) {
    return this.repos.transaction(async (tx) => { // khóa đợt: hai yêu cầu gửi cùng lúc chỉ một được nhận
      const batch = await this._batch(batchId, tx);
      if (batch.status !== 'NOTICE_PENDING' || (await tx.findActiveJob(batchId, 'SEND_NOTICES'))) throw new AppError('E-ALREADY-SENT');
      return this._enqueue(tx, batchId, await tx.countRows(batchId), 'SEND_NOTICES', staff, ip);
    });
  }
  /** Chỉ các thư FAILED được gửi lại; thư SENT không gửi lần hai. */
  async retryFailed(batchId, staff, ip) {
    return this.repos.transaction(async (tx) => {
      const batch = await this._batch(batchId, tx);
      if (batch.status === 'COMPLETED') throw new AppError('E-STATE', 'Đợt thu hồi đã hoàn tất, mọi tài khoản đã được xóa nên không còn thư cần gửi lại.');
      const failed = await tx.listNotifications(batchId, { status: 'FAILED' });
      if (!failed.length) throw new AppError('E-NOT-FOUND', 'Đợt này không có thư lỗi cần gửi lại.');
      if (await tx.findActiveJob(batchId, 'SEND_NOTICES')) throw new AppError('E-ALREADY-SENT');
      return this._enqueue(tx, batchId, failed.length, 'RETRY_NOTICES', staff, ip);
    });
  }
  async _enqueue(tx, batchId, total, action, staff, ip) {
    const jobId = await tx.insertJob({ batchId, jobType: 'SEND_NOTICES', total });
    await tx.addAudit({ staffId: staff.staffId, action, target: `batch ${batchId}`, ip });
    return { jobId, status: 'QUEUED', total };
  }
}
module.exports = { RevocationService };
