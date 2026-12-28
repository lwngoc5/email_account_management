'use strict';
const { computeDeletionDate, computeRetentionUntil, ymd } = require('../util/dates');

/**
 * Bản cài đặt Repository trong bộ nhớ (fake) dùng cho kiểm thử đơn vị/tích hợp không cần MySQL.
 * Cùng hợp đồng phương thức với MySqlRepos; giữ cả các ràng buộc quan trọng (UNIQUE, hồ sơ chỉ đọc).
 */
class MemoryRepos {
  constructor() {
    this.s = { seq: {}, staff: [], audit: [], students: [], accounts: [], decisions: [], batches: [], rows: [], errors: [], notifications: [], jobs: [], records: [], details: [] };
  }
  _id(t) { this.s.seq[t] = (this.s.seq[t] || 0) + 1; return this.s.seq[t]; }
  async transaction(fn) {
    const snap = JSON.stringify(this.s, (k, v) => (v instanceof Date ? { $d: v.toISOString() } : v));
    try { return await fn(this); } catch (e) {
      this.s = JSON.parse(snap, (k, v) => (v && v.$d ? new Date(v.$d) : v)); throw e;
    }
  }
  // ---- staff, audit
  async findStaffByEmail(email) { return this.s.staff.find((x) => x.email === email) || null; }
  async findStaffById(id) { return this.s.staff.find((x) => x.staffId === id) || null; }
  async createStaff({ email, passwordHash, fullName, isActive = true }) {
    if (this.s.staff.some((x) => x.email === email)) throw new Error('UNIQUE email');
    const r = { staffId: this._id('staff'), email, passwordHash, fullName, isActive }; this.s.staff.push(r); return r.staffId;
  }
  async addAudit({ staffId = null, action, target = null, ip = '' }) { this.s.audit.push({ logId: this._id('audit'), staffId, action, target, ip, createdAt: new Date() }); }
  // ---- students
  async findStudent(id) { return this.s.students.find((x) => x.studentId === id) || null; }
  async findStudentByCccd(c) { return this.s.students.find((x) => x.cccd === c) || null; }
  async insertStudent(st) {
    if (this.s.students.some((x) => x.studentId === st.studentId || x.cccd === st.cccd)) throw new Error('UNIQUE student');
    this.s.students.push({ phone: null, ...st });
  }
  // ---- accounts
  _acc(a) { if (!a) return null; const st = this.s.students.find((x) => x.studentId === a.studentId) || {}; return { ...a, scheduledDeletionDate: a.noticeSentAt ? computeDeletionDate(a.noticeSentAt) : null, fullName: st.fullName, cccd: st.cccd, academicYear: st.academicYear, phone: st.phone }; }
  async findAccountByAddress(addr) { return this._acc(this.s.accounts.find((x) => x.emailAddress === addr)); }
  async getAccount(id) { return this._acc(this.s.accounts.find((x) => x.emailId === id)); }
  async findLiveAccountByStudent(sid) { return this._acc(this.s.accounts.find((x) => x.studentId === sid && x.status !== 'DELETED')); }
  async insertAccount({ studentId, emailAddress, status, activatedAt }) {
    if (this.s.accounts.some((x) => x.emailAddress === emailAddress)) throw new Error('UNIQUE email_address');
    const r = { emailId: this._id('acc'), studentId, emailAddress, status, activatedAt, noticeSentAt: null, deletedAt: null }; this.s.accounts.push(r); return r.emailId;
  }
  async updateAccount(id, patch) { Object.assign(this.s.accounts.find((x) => x.emailId === id), patch); }
  async searchAccounts({ q, status, limit = 200 }) {
    const needle = (q || '').toLowerCase();
    return this.s.accounts.map((a) => this._acc(a)).filter((a) => (!status || a.status === status) && (!needle || a.studentId.toLowerCase().includes(needle) || a.emailAddress.toLowerCase().includes(needle) || (a.fullName || '').toLowerCase().includes(needle))).slice(0, limit);
  }
  async listDue(today) { return this.s.accounts.filter((a) => a.status === 'PENDING_DELETION' && a.noticeSentAt && computeDeletionDate(a.noticeSentAt) <= today).map((a) => this._acc(a)); }
  // ---- decisions
  async insertDecision(d) { const r = { decisionId: this._id('dec'), ...d }; this.s.decisions.push(r); return r.decisionId; }
  async getDecision(id) { return this.s.decisions.find((x) => x.decisionId === id) || null; }
  // ---- batches
  async insertBatch(b) { const r = { batchId: this._id('batch'), decisionId: null, confirmedBy: null, confirmedAt: null, ...b }; this.s.batches.push(r); return r.batchId; }
  async getBatch(id) { return this.s.batches.find((x) => x.batchId === id) || null; }
  async lockBatch(id) { return this.getBatch(id); }
  async updateBatch(id, patch) { Object.assign(this.s.batches.find((x) => x.batchId === id), patch); }
  async listBatches({ type, status, from, to } = {}) {
    return this.s.batches.filter((b) => (!type || b.processType === type) && (!status || b.status === status) && (!from || ymd(b.uploadedAt) >= from) && (!to || ymd(b.uploadedAt) <= to)).sort((a, b) => b.batchId - a.batchId).map((b) => ({ ...b, total: this.s.rows.filter((r) => r.batchId === b.batchId).length }));
  }
  async insertRows(batchId, rows) { for (const r of rows) this.s.rows.push({ batchId, studentId: '', cccd: '', fullName: '', academicYear: '', phone: '', emailAddress: '', result: 'PENDING', failReason: null, ...r }); }
  async insertErrors(batchId, errs) { for (const e of errs) this.s.errors.push({ errorId: this._id('err'), batchId, columnName: null, ...e }); }
  async countRows(batchId) { return this.s.rows.filter((r) => r.batchId === batchId).length; }
  async countErrorRows(batchId) { return new Set(this.s.errors.filter((e) => e.batchId === batchId).map((e) => e.rowNo)).size; }
  _withErr(r) { return { ...r, errors: this.s.errors.filter((e) => e.batchId === r.batchId && e.rowNo === r.rowNo).map((e) => ({ column: e.columnName, code: e.errorCode, message: e.message })) }; }
  async listRows(batchId, { offset = 0, limit = 50, onlyErrors = false } = {}) {
    let rows = this.s.rows.filter((r) => r.batchId === batchId).sort((a, b) => a.rowNo - b.rowNo).map((r) => this._withErr(r));
    if (onlyErrors) rows = rows.filter((r) => r.errors.length);
    return rows.slice(offset, offset + limit);
  }
  async allRows(batchId) { return this.s.rows.filter((r) => r.batchId === batchId).sort((a, b) => a.rowNo - b.rowNo).map((r) => ({ ...r })); }
  async setRowResult(batchId, rowNo, result, failReason = null) { Object.assign(this.s.rows.find((r) => r.batchId === batchId && r.rowNo === rowNo), { result, failReason }); }
  // ---- notifications
  async getNotification(batchId, emailId) { return this.s.notifications.find((n) => n.batchId === batchId && n.emailId === emailId) || null; }
  async saveNotification({ batchId, emailId, status, sentAt = null, lastError = null }) {
    const cur = await this.getNotification(batchId, emailId);
    if (cur) { Object.assign(cur, { status, sentAt: sentAt || cur.sentAt, lastError, attempts: cur.attempts + 1 }); return; }
    this.s.notifications.push({ notificationId: this._id('notif'), batchId, emailId, status, attempts: 1, sentAt, lastError });
  }
  async listNotifications(batchId, { status } = {}) { return this.s.notifications.filter((n) => n.batchId === batchId && (!status || n.status === status)).map((n) => ({ ...n })); }
  async countUndeletedForBatch(batchId) {
    return this.s.notifications.filter((n) => n.batchId === batchId && this.s.accounts.find((a) => a.emailId === n.emailId).status !== 'DELETED').length;
  }
  async listNoticeBatchesOfAccount(emailId) { return this.s.notifications.filter((x) => x.emailId === emailId).map((x) => x.batchId); }
  async findNoticeBatchOfAccount(emailId) { const n = this.s.notifications.find((x) => x.emailId === emailId && x.status === 'SENT'); return n ? n.batchId : null; }
  // ---- jobs
  async insertJob({ batchId = null, jobType, total = 0, status = 'QUEUED' }) { const r = { jobId: this._id('job'), batchId, jobType, status, total, succeeded: 0, failed: 0, createdAt: new Date(), startedAt: status === 'RUNNING' ? new Date() : null, finishedAt: null }; this.s.jobs.push(r); return r.jobId; }
  async getJob(id) { return this.s.jobs.find((x) => x.jobId === id) || null; }
  async updateJob(id, patch) {
    const j = this.s.jobs.find((x) => x.jobId === id); const next = { ...j, ...patch };
    if (next.succeeded + next.failed > next.total) throw new Error('CHECK job counts');
    Object.assign(j, patch);
  }
  async claimNextJob() { const j = this.s.jobs.filter((x) => x.status === 'QUEUED').sort((a, b) => a.jobId - b.jobId)[0]; if (!j) return null; j.status = 'RUNNING'; j.startedAt = new Date(); return { ...j }; }
  async recoverInterruptedJobs() {
    const out = { requeued: 0, closed: 0 };
    for (const j of this.s.jobs.filter((x) => x.status === 'RUNNING')) {
      if (j.jobType === 'DELETE_ACCOUNTS') { j.status = 'FAILED'; j.finishedAt = new Date(); out.closed += 1; } else { j.status = 'QUEUED'; j.startedAt = null; out.requeued += 1; }
    }
    return out;
  }
  async listActiveJobs(limit = 10) { return this.s.jobs.filter((j) => ['QUEUED', 'RUNNING'].includes(j.status)).sort((a, b) => b.jobId - a.jobId).slice(0, limit).map((j) => ({ ...j })); }
  async countAccountsByStatus() { const out = {}; for (const a of this.s.accounts) out[a.status] = (out[a.status] || 0) + 1; return out; }
  async findActiveJob(batchId, jobType) { return this.s.jobs.find((j) => j.batchId === batchId && j.jobType === jobType && ['QUEUED', 'RUNNING'].includes(j.status)) || null; }
  // ---- work records (chỉ thêm, không sửa, không xóa: DR-03)
  async findRecordByBatch(batchId) { const r = this.s.records.find((x) => x.batchId === batchId); return r ? this._rec(r) : null; }
  _rec(r) { const b = this.s.batches.find((x) => x.batchId === r.batchId); return { ...r, retentionUntil: computeRetentionUntil(r.archivedAt), processType: b.processType, decisionId: b.decisionId, uploadedBy: b.uploadedBy }; }
  async insertRecord({ batchId, archivedAt }) {
    if (this.s.records.some((x) => x.batchId === batchId)) throw new Error('UNIQUE work_record.batch_id');
    const r = { recordId: this._id('rec'), batchId, archivedAt }; this.s.records.push(r); return r.recordId;
  }
  async insertDetails(recordId, details) {
    if (details.some((d) => !this.s.students.some((x) => x.studentId === d.studentId))) throw new Error('FK work_record_detail.student_id');
    for (const d of details) this.s.details.push({ detailId: this._id('det'), recordId, emailId: null, note: null, ...d });
  }
  async listRecords({ type, from, to } = {}) {
    return this.s.records.map((r) => this._rec(r)).filter((r) => (!type || r.processType === type) && (!from || ymd(r.archivedAt) >= from) && (!to || ymd(r.archivedAt) <= to)).sort((a, b) => b.recordId - a.recordId)
      .map((r) => ({ ...r, detailCount: this.s.details.filter((d) => d.recordId === r.recordId).length }));
  }
  async getRecord(id) { const r = this.s.records.find((x) => x.recordId === id); return r ? this._rec(r) : null; }
  _det(d) {
    const st = this.s.students.find((x) => x.studentId === d.studentId) || {}; const a = this.s.accounts.find((x) => x.emailId === d.emailId);
    return { ...d, fullName: st.fullName, cccd: st.cccd, academicYear: st.academicYear, phone: st.phone, emailAddress: a ? a.emailAddress : null };
  }
  async listDetails(recordId) { return this.s.details.filter((d) => d.recordId === recordId).map((d) => this._det(d)); }
  async listDetailsByEmail(emailId) { return this.s.details.filter((d) => d.emailId === emailId).map((d) => this._det(d)); }
  /** Mô phỏng quyền/trigger của MySQL: mọi cập nhật hoặc xóa hồ sơ đều bị từ chối. */
  async updateRecord() { throw new Error('work_record la chi doc'); }
  async deleteRecord() { throw new Error('work_record la chi doc'); }
}
module.exports = { MemoryRepos };
