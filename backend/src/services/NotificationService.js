'use strict';
const { AppError } = require('../errors');
const { computeDeletionDate } = require('../util/dates');
const { SUPPORT_CONTACT } = require('../config');
const { STATUS_VI } = require('./rowValidators');

const ymdVi = (d) => d.split('-').reverse().join('/');
const PL01_SUBJECT = 'Thông báo thu hồi tài khoản email sinh viên (PL.01)';
function renderPL01({ fullName, emailAddress, deletionDate, decision }) {
  const basis = decision ? `Căn cứ Quyết định số ${decision.decisionNo} ngày ${ymdVi(decision.issuedDate)}, tài` : 'Tài';
  return [`Kính gửi bạn ${fullName},`, '',
    `${basis} khoản email ${emailAddress} của bạn sẽ được thu hồi theo quy định của Trường Đại học Y Hà Nội.`,
    `Tài khoản sẽ bị xóa vĩnh viễn vào ngày ${ymdVi(deletionDate)} (30 ngày kể từ ngày gửi thông báo này).`,
    'Hãy sao lưu dữ liệu cần thiết trước thời hạn trên.',
    `Mọi thắc mắc xin liên hệ Phòng Công nghệ thông tin và Truyền thông: ${SUPPORT_CONTACT}.`, '',
    'Phòng Công nghệ thông tin và Truyền thông'].join('\n');
}

class NotificationService {
  constructor({ repos, mailer, workRecords, clock = () => new Date(), log = () => {} }) { Object.assign(this, { repos, mailer, workRecords, clock, log }); }

  /**
   * Mỗi tài khoản có một Notification SENT hoặc FAILED. SENT: tài khoản -> PENDING_DELETION, noticeSentAt = sentAt
   * (ngày xóa = +30 ngày do CSDL sinh). FAILED: trạng thái tài khoản không đổi, chưa đặt ngày xóa.
   * Thư đã SENT không bao giờ gửi lần hai (lũy đẳng, cũng là cơ chế "gửi lại thư lỗi").
   */
  async sendNotices(job) {
    const batch = await this.repos.getBatch(job.batchId);
    if (!batch || batch.processType !== 'REVOKE' || !['NOTICE_PENDING', 'NOTICE_SENT'].includes(batch.status)) throw new AppError('E-STATE');
    const recordId = await this.workRecords.ensureRecord(batch.batchId);
    const decision = batch.decisionId ? await this.repos.getDecision(batch.decisionId) : null;
    const rows = await this.repos.allRows(batch.batchId);
    const sent = new Set((await this.repos.listNotifications(batch.batchId, { status: 'SENT' })).map((n) => n.emailId));
    const todo = [];
    for (const r of rows) {
      const acc = await this.repos.findAccountByAddress(r.emailAddress);
      if (acc && !sent.has(acc.emailId)) todo.push({ row: r, acc });
    }
    job.succeeded = 0; job.failed = 0;
    await this.repos.updateJob(job.jobId, { total: todo.length, succeeded: 0, failed: 0 });
    for (const { row, acc } of todo) {
      const sentAt = this.clock();
      let ok = true; let note = null;
      // Tài khoản đã được đợt khác gửi PL.01 thì không gửi lại, nếu không ngày xóa sẽ bị dời.
      if (!['ACTIVE', 'PRESERVED'].includes(acc.status)) { ok = false; note = `E-STATE: Tài khoản ${acc.emailAddress} đang ở trạng thái ${STATUS_VI[acc.status]} nên không gửi thông báo.`; } else {
        try {
          await this.mailer.send({ to: acc.emailAddress, subject: PL01_SUBJECT, text: renderPL01({ fullName: acc.fullName, emailAddress: acc.emailAddress, deletionDate: computeDeletionDate(sentAt), decision }) });
        } catch (e) { ok = false; note = `E-SEND: ${new AppError('E-SEND').message}`; // chi tiết kỹ thuật chỉ ghi vào log
          this.log('warn', { event: 'notice_failed', batchId: batch.batchId, jobId: job.jobId, reason: e.message }); }
      }
      await this.repos.transaction(async (tx) => {
        await tx.saveNotification({ batchId: batch.batchId, emailId: acc.emailId, status: ok ? 'SENT' : 'FAILED', sentAt: ok ? sentAt : null, lastError: note });
        if (ok) await tx.updateAccount(acc.emailId, { status: 'PENDING_DELETION', noticeSentAt: sentAt });
        await tx.setRowResult(batch.batchId, row.rowNo, ok ? 'SUCCESS' : 'FAILED', note);
        await tx.insertDetails(recordId, [{ studentId: acc.studentId, emailId: acc.emailId, action: 'NOTICE_SENT', result: ok ? 'SUCCESS' : 'FAILED', note, actionAt: sentAt }]);
      });
      job[ok ? 'succeeded' : 'failed'] += 1;
      await this.repos.updateJob(job.jobId, { succeeded: job.succeeded, failed: job.failed });
    }
    await this.repos.updateBatch(batch.batchId, { status: 'NOTICE_SENT' });
  }
}
module.exports = { NotificationService, renderPL01, PL01_SUBJECT };
