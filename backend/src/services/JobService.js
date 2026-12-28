'use strict';
const { AppError } = require('../errors');

class JobService {
  constructor({ repos, accounts, notifications, deletion, log = () => {}, clock = () => new Date() }) { Object.assign(this, { repos, accounts, notifications, deletion, log, clock }); }

  /** Trạng thái, tổng số, thành công, thất bại và danh sách lỗi của một tác vụ nền. */
  async get(jobId) {
    const job = await this.repos.getJob(jobId);
    if (!job) throw new AppError('E-NOT-FOUND', 'Không tìm thấy tác vụ.');
    let errors = [];
    if (job.batchId) {
      if (job.jobType === 'SEND_NOTICES') {
        errors = (await this.repos.listNotifications(job.batchId, { status: 'FAILED' })).map((n) => ({ emailId: n.emailId, message: n.lastError }));
      } else errors = (await this.repos.allRows(job.batchId)).filter((r) => r.result === 'FAILED').map((r) => ({ row: r.rowNo, message: r.failReason }));
    }
    const partial = job.jobType === 'SEND_NOTICES' && job.status === 'DONE' && job.failed > 0;
    return { ...job, errors, warning: partial ? { code: 'E-SEND-PARTIAL', message: `Đã gửi ${job.succeeded}/${job.total} thông báo; ${job.failed} thư lỗi chưa được đặt lịch xóa. Mở chi tiết đợt thu hồi rồi bấm "Gửi lại thư lỗi".` } : null };
  }

  async run(job) {
    const handlers = { CREATE_ACCOUNTS: (j) => this.accounts.createAndActivate(j), PRESERVE_ACCOUNTS: (j) => this.accounts.preserve(j), SEND_NOTICES: (j) => this.notifications.sendNotices(j), DELETE_ACCOUNTS: (j) => this.deletion.runDaily(undefined, j) };
    try {
      await handlers[job.jobType](job);
      await this.repos.updateJob(job.jobId, { status: 'DONE', finishedAt: this.clock() });
    } catch (e) {
      this.log('error', { event: 'job_failed', jobId: job.jobId, reason: e.message });
      await this.repos.updateJob(job.jobId, { status: 'FAILED', finishedAt: this.clock() });
    }
  }
}

/** JobWorker: lấy job QUEUED từ hàng đợi (CSDL) và thực thi; chạy ở tiến trình riêng (src/worker.js). */
class JobWorker {
  constructor({ repos, jobs, pollMs = 2000, log = () => {} }) { Object.assign(this, { repos, jobs, pollMs, log }); this.timer = null; this.busy = false; }
  async runOnce() {
    const job = await this.repos.claimNextJob();
    if (!job) return false;
    await this.jobs.run(job);
    return true;
  }
  /** Gọi một lần khi worker khởi động (khi đã giữ khóa một-worker, xem workerRunner.js): đưa các job bị ngắt giữa chừng trở lại hàng đợi. */
  async recover() {
    const r = await this.repos.recoverInterruptedJobs();
    if (r.requeued || r.closed) this.log('warn', { event: 'jobs_recovered', ...r });
    return r;
  }
  async drain() { while (await this.runOnce()); }
  start() {
    this.timer = setInterval(async () => {
      if (this.busy) return;
      this.busy = true;
      try { await this.drain(); } catch (e) { this.log('error', { event: 'worker_error', reason: e.message }); } finally { this.busy = false; }
    }, this.pollMs);
  }
  stop() { clearInterval(this.timer); }
}
module.exports = { JobService, JobWorker };
