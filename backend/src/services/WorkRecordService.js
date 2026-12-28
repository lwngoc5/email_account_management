'use strict';
const fs = require('fs/promises');
const { AppError } = require('../errors');
const { writeRecord } = require('../util/excel');
const { ymd } = require('../util/dates');

class WorkRecordService {
  constructor({ repos, clock = () => new Date() }) { this.repos = repos; this.clock = clock; }
  /** Bảo đảm đợt có hồ sơ (mỗi đợt đúng một hồ sơ, DR-03/SR-F03) và trả recordId. */
  async ensureRecord(batchId, repos = this.repos) {
    const cur = await repos.findRecordByBatch(batchId);
    if (cur) return cur.recordId;
    return repos.insertRecord({ batchId, archivedAt: this.clock() });
  }
  async list(filter) { return this.repos.listRecords(filter); }
  async get(recordId) {
    const rec = await this.repos.getRecord(recordId);
    if (!rec) throw new AppError('E-NOT-FOUND', 'Không tìm thấy hồ sơ công việc.');
    const details = await this.repos.listDetails(recordId);
    const decision = rec.decisionId ? await this.repos.getDecision(rec.decisionId) : null;
    return { ...rec, decision: decision && { decisionNo: decision.decisionNo, issuedDate: decision.issuedDate }, details };
  }
  /** Xuất Excel theo cột mẫu; hồ sơ không bị thay đổi; hồ sơ hết hạn lưu thì từ chối. */
  async export(recordId) {
    const rec = await this.get(recordId);
    if (rec.retentionUntil < ymd(this.clock())) throw new AppError('E-EXPIRED');
    return writeRecord(rec.processType, rec.details);
  }
  async decisionFile(recordId) {
    const rec = await this.repos.getRecord(recordId);
    if (!rec) throw new AppError('E-NOT-FOUND', 'Không tìm thấy hồ sơ công việc.');
    const d = rec.decisionId && (await this.repos.getDecision(rec.decisionId));
    if (!d) throw new AppError('E-NOT-FOUND', 'Hồ sơ này không có Quyết định đính kèm.');
    try { return { buffer: await fs.readFile(d.pdfPath), name: `Quyet-dinh-${d.decisionNo.replace(/[^\w-]/g, '_')}.pdf` }; } catch (e) { throw new AppError('E-NOT-FOUND', 'Không đọc được tệp Quyết định trong kho tệp.'); }
  }
}
module.exports = { WorkRecordService };
