'use strict';
const { ymd } = require('../util/dates');

class DeletionScheduler {
  constructor({ repos, gateway, workRecords, clock = () => new Date(), log = () => {} }) { Object.assign(this, { repos, gateway, workRecords, clock, log }); }
  /**
   * Xóa mọi tài khoản PENDING_DELETION có ngày dự kiến xóa <= today (quét theo "<= hôm nay" để chạy bù khi bỏ lỡ ngày).
   * Lũy đẳng: chạy lại không xóa thêm. Lỗi hệ thống email: giữ PENDING_DELETION, thử lại ở lần quét sau (R-02).
   */
  async runDaily(today = ymd(this.clock()), existingJob = null) {
    const due = await this.repos.listDue(today);
    if (!due.length && !existingJob) return { total: 0, succeeded: 0, failed: 0 };
    // Job do bộ lập lịch tự chạy được tạo thẳng ở trạng thái RUNNING để JobWorker không nhận trùng.
    const jobId = existingJob ? existingJob.jobId : await this.repos.insertJob({ jobType: 'DELETE_ACCOUNTS', total: due.length, status: 'RUNNING' });
    await this.repos.updateJob(jobId, { total: due.length, status: 'RUNNING', startedAt: this.clock() });
    let succeeded = 0; let failed = 0;
    for (const acc of due) {
      try {
        await this.gateway.deleteAccount(acc.emailAddress);
        const batchId = await this.repos.findNoticeBatchOfAccount(acc.emailId);
        const at = this.clock();
        await this.repos.transaction(async (tx) => {
          await tx.updateAccount(acc.emailId, { status: 'DELETED', deletedAt: at });
          if (batchId) {
            const recordId = await this.workRecords.ensureRecord(batchId, tx);
            await tx.insertDetails(recordId, [{ studentId: acc.studentId, emailId: acc.emailId, action: 'DELETED', result: 'SUCCESS', actionAt: at }]);
          }
        });
        // Đợt chỉ hoàn tất khi mọi tài khoản đã xóa; còn thư lỗi (tài khoản chưa xóa) thì vẫn gửi lại được.
        for (const id of await this.repos.listNoticeBatchesOfAccount(acc.emailId)) {
          if ((await this.repos.getBatch(id)).status === 'NOTICE_SENT' && (await this.repos.countUndeletedForBatch(id)) === 0) await this.repos.updateBatch(id, { status: 'COMPLETED' });
        }
        succeeded += 1;
      } catch (e) { failed += 1; this.log('warn', { event: 'delete_failed', emailId: acc.emailId, reason: e.message }); }
      await this.repos.updateJob(jobId, { succeeded, failed });
    }
    await this.repos.updateJob(jobId, { status: 'DONE', finishedAt: this.clock() });
    return { jobId, total: due.length, succeeded, failed };
  }
}
module.exports = { DeletionScheduler };
