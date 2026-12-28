'use strict';
const { ymd, addDays } = require('../util/dates');

/** Số liệu cho trang Tổng quan: tài khoản theo trạng thái, tác vụ đang chạy, cảnh báo xóa lỗi, việc chờ xử lý, hồ sơ gần đây. */
class DashboardService {
  constructor({ repos, clock = () => new Date() }) { this.repos = repos; this.clock = clock; }
  async summary() {
    const today = ymd(this.clock());
    // Tài khoản đã quá ngày xóa (trước hôm nay) mà vẫn PENDING_DELETION nghĩa là lần xóa trước bị lỗi (E-DELETE).
    const overdue = await this.repos.listDue(addDays(today, -1));
    const pendingNotices = await this.repos.listBatches({ type: 'REVOKE', status: 'NOTICE_PENDING' });
    const records = await this.repos.listRecords({});
    return {
      today,
      accountsByStatus: await this.repos.countAccountsByStatus(),
      activeJobs: await this.repos.listActiveJobs(10),
      deleteWarning: overdue.length ? {
        code: 'E-DELETE',
        message: `${overdue.length} tài khoản đến hạn chưa xóa được do lỗi hệ thống email. Hệ thống sẽ tự thử lại lúc 01:00 ngày mai; xem danh sách tại mục Thu hồi.`,
        accounts: overdue.slice(0, 20).map((a) => ({ emailId: a.emailId, emailAddress: a.emailAddress, scheduledDeletionDate: a.scheduledDeletionDate })),
      } : null,
      pendingNoticeBatches: pendingNotices.map((b) => ({ batchId: b.batchId, uploadedAt: b.uploadedAt })),
      recentRecords: records.slice(0, 5),
    };
  }
}
module.exports = { DashboardService };
