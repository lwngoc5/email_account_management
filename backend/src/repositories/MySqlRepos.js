'use strict';
/**
 * Bản cài đặt Repository trên MySQL 8 (InnoDB). Mọi câu lệnh dùng tham số (?) để chống SQL injection.
 * Constructor nhận pool (mỗi lệnh một kết nối) hoặc một connection (đang trong giao dịch).
 */
class MySqlRepos {
  constructor(db) { this.db = db; }
  async transaction(fn) {
    if (this.db.getConnection) {
      const conn = await this.db.getConnection();
      try {
        await conn.beginTransaction();
        const out = await fn(new MySqlRepos(conn));
        await conn.commit();
        return out;
      } catch (e) { await conn.rollback(); throw e; } finally { conn.release(); }
    }
    return fn(this); // đã ở trong giao dịch
  }
  async q(sql, params = []) { const [rows] = await this.db.query(sql, params); return rows; }
  async one(sql, params) { const r = await this.q(sql, params); return r[0] || null; }

  // ---- staff, audit
  async findStaffByEmail(email) {
    const r = await this.one('SELECT staff_id staffId, email, password_hash passwordHash, full_name fullName, is_active isActive FROM admin_staff WHERE email = ?', [email]);
    return r && { ...r, isActive: !!r.isActive };
  }
  async findStaffById(id) {
    const r = await this.one('SELECT staff_id staffId, email, password_hash passwordHash, full_name fullName, is_active isActive FROM admin_staff WHERE staff_id = ?', [id]);
    return r && { ...r, isActive: !!r.isActive };
  }
  async createStaff({ email, passwordHash, fullName, isActive = true }) {
    const [res] = await this.db.query('INSERT INTO admin_staff (email, password_hash, full_name, is_active) VALUES (?,?,?,?)', [email, passwordHash, fullName, isActive]);
    return res.insertId;
  }
  async addAudit({ staffId = null, action, target = null, ip = '' }) {
    await this.db.query('INSERT INTO audit_log (staff_id, action, target, ip_address, created_at) VALUES (?,?,?,?,NOW())', [staffId, action, target, ip || '-']);
  }
  // ---- students
  async findStudent(id) { return this.one('SELECT student_id studentId, cccd, full_name fullName, academic_year academicYear, phone FROM student WHERE student_id = ?', [id]); }
  async findStudentByCccd(c) { return this.one('SELECT student_id studentId, cccd, full_name fullName, academic_year academicYear, phone FROM student WHERE cccd = ?', [c]); }
  async insertStudent(s) { await this.db.query('INSERT INTO student (student_id, cccd, full_name, academic_year, phone) VALUES (?,?,?,?,?)', [s.studentId, s.cccd, s.fullName, s.academicYear, s.phone || null]); }
  // ---- accounts
  static get ACC() {
    return `SELECT a.email_id emailId, a.student_id studentId, a.email_address emailAddress, a.status, a.activated_at activatedAt, a.notice_sent_at noticeSentAt,
      a.scheduled_deletion_date scheduledDeletionDate, a.deleted_at deletedAt, s.full_name fullName, s.cccd, s.academic_year academicYear, s.phone
      FROM email_account a JOIN student s ON s.student_id = a.student_id`;
  }
  async findAccountByAddress(addr) { return this.one(`${MySqlRepos.ACC} WHERE a.email_address = ?`, [addr]); }
  async getAccount(id) { return this.one(`${MySqlRepos.ACC} WHERE a.email_id = ?`, [id]); }
  async findLiveAccountByStudent(sid) { return this.one(`${MySqlRepos.ACC} WHERE a.student_id = ? AND a.status <> 'DELETED' LIMIT 1`, [sid]); }
  async insertAccount({ studentId, emailAddress, status, activatedAt }) {
    const [r] = await this.db.query('INSERT INTO email_account (student_id, email_address, status, activated_at) VALUES (?,?,?,?)', [studentId, emailAddress, status, activatedAt]);
    return r.insertId;
  }
  async updateAccount(id, patch) {
    const map = { status: 'status', noticeSentAt: 'notice_sent_at', deletedAt: 'deleted_at' };
    const cols = Object.keys(patch).filter((k) => map[k]);
    if (!cols.length) return;
    await this.db.query(`UPDATE email_account SET ${cols.map((k) => `${map[k]} = ?`).join(', ')} WHERE email_id = ?`, [...cols.map((k) => patch[k]), id]);
  }
  async searchAccounts({ q, status, limit = 200 }) {
    const where = []; const p = [];
    if (status) { where.push('a.status = ?'); p.push(status); }
    if (q) { where.push('(a.student_id LIKE ? OR a.email_address LIKE ? OR s.full_name LIKE ?)'); p.push(`%${q}%`, `%${q}%`, `%${q}%`); }
    return this.q(`${MySqlRepos.ACC} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.email_id DESC LIMIT ?`, [...p, limit]);
  }
  async listDue(today) { return this.q(`${MySqlRepos.ACC} WHERE a.status = 'PENDING_DELETION' AND a.scheduled_deletion_date <= ?`, [today]); }
  // ---- decisions
  async insertDecision({ decisionNo, issuedDate, pdfPath }) {
    const [r] = await this.db.query('INSERT INTO decision (decision_no, issued_date, pdf_path) VALUES (?,?,?)', [decisionNo, issuedDate, pdfPath]); return r.insertId;
  }
  async getDecision(id) { return this.one('SELECT decision_id decisionId, decision_no decisionNo, issued_date issuedDate, pdf_path pdfPath FROM decision WHERE decision_id = ?', [id]); }
  // ---- batches
  static get BATCH() { return 'SELECT batch_id batchId, process_type processType, status, source_file_path sourceFilePath, decision_id decisionId, uploaded_by uploadedBy, uploaded_at uploadedAt, confirmed_by confirmedBy, confirmed_at confirmedAt FROM import_batch'; }
  async insertBatch(b) {
    const [r] = await this.db.query('INSERT INTO import_batch (process_type, status, source_file_path, decision_id, uploaded_by, uploaded_at) VALUES (?,?,?,?,?,?)',
      [b.processType, b.status, b.sourceFilePath, b.decisionId || null, b.uploadedBy, b.uploadedAt]); return r.insertId;
  }
  async getBatch(id) { return this.one(`${MySqlRepos.BATCH} WHERE batch_id = ?`, [id]); }
  /** Đọc đợt và khóa dòng đến hết giao dịch. */
  async lockBatch(id) { return this.one(`${MySqlRepos.BATCH} WHERE batch_id = ? FOR UPDATE`, [id]); }
  async updateBatch(id, patch) {
    const map = { status: 'status', confirmedBy: 'confirmed_by', confirmedAt: 'confirmed_at' };
    const cols = Object.keys(patch).filter((k) => map[k]);
    await this.db.query(`UPDATE import_batch SET ${cols.map((k) => `${map[k]} = ?`).join(', ')} WHERE batch_id = ?`, [...cols.map((k) => patch[k]), id]);
  }
  async listBatches({ type, status, from, to } = {}) {
    const where = []; const p = [];
    if (type) { where.push('b.process_type = ?'); p.push(type); }
    if (status) { where.push('b.status = ?'); p.push(status); }
    if (from) { where.push('b.uploaded_at >= ?'); p.push(from); }
    if (to) { where.push('b.uploaded_at < DATE_ADD(CAST(? AS DATE), INTERVAL 1 DAY)'); p.push(to); }
    return this.q(`SELECT b.batch_id batchId, b.process_type processType, b.status, b.uploaded_at uploadedAt, b.decision_id decisionId,
      (SELECT COUNT(*) FROM import_row r WHERE r.batch_id = b.batch_id) total FROM import_batch b ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY b.batch_id DESC`, p);
  }
  async insertRows(batchId, rows) {
    if (!rows.length) return;
    await this.db.query('INSERT INTO import_row (batch_id, row_no, student_id, cccd, full_name, academic_year, phone, email_address) VALUES ?',
      [rows.map((r) => [batchId, r.rowNo, r.studentId || null, r.cccd || null, r.fullName || null, r.academicYear || null, r.phone || null, r.emailAddress || null])]);
  }
  async insertErrors(batchId, errs) {
    if (!errs.length) return;
    await this.db.query('INSERT INTO import_error (batch_id, row_no, column_name, error_code, message) VALUES ?', [errs.map((e) => [batchId, e.rowNo, e.columnName || null, e.errorCode, e.message])]);
  }
  async countRows(batchId) { return (await this.one('SELECT COUNT(*) n FROM import_row WHERE batch_id = ?', [batchId])).n; }
  async countErrorRows(batchId) { return (await this.one('SELECT COUNT(DISTINCT row_no) n FROM import_error WHERE batch_id = ?', [batchId])).n; }
  async _attachErrors(batchId, rows) {
    if (!rows.length) return rows;
    const errs = await this.q('SELECT row_no rowNo, column_name col, error_code code, message FROM import_error WHERE batch_id = ? AND row_no IN (?)', [batchId, rows.map((r) => r.rowNo)]);
    return rows.map((r) => ({ ...r, errors: errs.filter((e) => e.rowNo === r.rowNo).map((e) => ({ column: e.col, code: e.code, message: e.message })) }));
  }
  static get ROW() { return "SELECT batch_id batchId, row_no rowNo, COALESCE(student_id,'') studentId, COALESCE(cccd,'') cccd, COALESCE(full_name,'') fullName, COALESCE(academic_year,'') academicYear, COALESCE(phone,'') phone, COALESCE(email_address,'') emailAddress, result, fail_reason failReason FROM import_row"; }
  async listRows(batchId, { offset = 0, limit = 50, onlyErrors = false } = {}) {
    const extra = onlyErrors ? 'AND row_no IN (SELECT row_no FROM import_error WHERE batch_id = ?)' : '';
    const rows = await this.q(`${MySqlRepos.ROW} WHERE batch_id = ? ${extra} ORDER BY row_no LIMIT ? OFFSET ?`, onlyErrors ? [batchId, batchId, limit, offset] : [batchId, limit, offset]);
    return this._attachErrors(batchId, rows);
  }
  async allRows(batchId) { return this.q(`${MySqlRepos.ROW} WHERE batch_id = ? ORDER BY row_no`, [batchId]); }
  async setRowResult(batchId, rowNo, result, failReason = null) { await this.db.query('UPDATE import_row SET result = ?, fail_reason = ? WHERE batch_id = ? AND row_no = ?', [result, failReason, batchId, rowNo]); }
  // ---- notifications
  static get NOTIF() { return 'SELECT notification_id notificationId, batch_id batchId, email_id emailId, status, attempts, sent_at sentAt, last_error lastError FROM notification'; }
  async getNotification(batchId, emailId) { return this.one(`${MySqlRepos.NOTIF} WHERE batch_id = ? AND email_id = ?`, [batchId, emailId]); }
  async saveNotification({ batchId, emailId, status, sentAt = null, lastError = null }) {
    await this.db.query(`INSERT INTO notification (batch_id, email_id, status, attempts, sent_at, last_error) VALUES (?,?,?,1,?,?)
      ON DUPLICATE KEY UPDATE status = VALUES(status), attempts = attempts + 1, sent_at = COALESCE(VALUES(sent_at), sent_at), last_error = VALUES(last_error)`, [batchId, emailId, status, sentAt, lastError]);
  }
  async listNotifications(batchId, { status } = {}) { return this.q(`${MySqlRepos.NOTIF} WHERE batch_id = ? ${status ? 'AND status = ?' : ''}`, status ? [batchId, status] : [batchId]); }
  /** Số tài khoản của đợt chưa bị xóa, kể cả tài khoản có thư lỗi. */
  async countUndeletedForBatch(batchId) {
    return (await this.one("SELECT COUNT(*) n FROM notification n JOIN email_account a ON a.email_id = n.email_id WHERE n.batch_id = ? AND a.status <> 'DELETED'", [batchId])).n;
  }
  async listNoticeBatchesOfAccount(emailId) { return (await this.q('SELECT batch_id b FROM notification WHERE email_id = ?', [emailId])).map((r) => r.b); }
  async findNoticeBatchOfAccount(emailId) { const r = await this.one("SELECT batch_id b FROM notification WHERE email_id = ? AND status = 'SENT' ORDER BY notification_id DESC LIMIT 1", [emailId]); return r ? r.b : null; }
  // ---- jobs
  static get JOB() { return 'SELECT job_id jobId, batch_id batchId, job_type jobType, status, total, succeeded, failed, created_at createdAt, started_at startedAt, finished_at finishedAt FROM job'; }
  async insertJob({ batchId = null, jobType, total = 0, status = 'QUEUED' }) {
    const [r] = await this.db.query(`INSERT INTO job (batch_id, job_type, status, total, created_at, started_at) VALUES (?,?,?,?,NOW(),${status === 'RUNNING' ? 'NOW()' : 'NULL'})`, [batchId, jobType, status, total]); return r.insertId;
  }
  async getJob(id) { return this.one(`${MySqlRepos.JOB} WHERE job_id = ?`, [id]); }
  async updateJob(id, patch) {
    const map = { status: 'status', total: 'total', succeeded: 'succeeded', failed: 'failed', startedAt: 'started_at', finishedAt: 'finished_at' };
    const cols = Object.keys(patch).filter((k) => map[k]);
    await this.db.query(`UPDATE job SET ${cols.map((k) => `${map[k]} = ?`).join(', ')} WHERE job_id = ?`, [...cols.map((k) => patch[k]), id]);
  }
  /** Lấy job QUEUED cũ nhất và chuyển RUNNING một cách nguyên tử (hai worker không lấy trùng một job). */
  async claimNextJob() {
    for (let i = 0; i < 5; i += 1) {
      const next = await this.one("SELECT job_id id FROM job WHERE status = 'QUEUED' ORDER BY created_at, job_id LIMIT 1");
      if (!next) return null;
      const [res] = await this.db.query("UPDATE job SET status = 'RUNNING', started_at = NOW() WHERE job_id = ? AND status = 'QUEUED'", [next.id]);
      if (res.affectedRows === 1) return this.getJob(next.id);
    }
    return null;
  }
  /** Khóa một-worker theo CSDL; giữ trên một kết nối riêng nên tự nhả khi tiến trình chết. Trả null nếu worker khác đang giữ. */
  async acquireWorkerLock() {
    const conn = await this.db.getConnection();
    const NAME = "CONCAT('eam_worker_', DATABASE())";
    try {
      const [rows] = await conn.query(`SELECT GET_LOCK(${NAME}, 0) ok`);
      if (Number(rows[0].ok) !== 1) { conn.release(); return null; }
    } catch (e) { conn.destroy(); throw e; }
    return {
      alive: async () => { try { const [r] = await conn.query(`SELECT IS_USED_LOCK(${NAME}) = CONNECTION_ID() ok`); return Number(r[0].ok) === 1; } catch (e) { return false; } },
      release: () => conn.destroy(), // đóng kết nối thì MySQL nhả khóa
    };
  }
  /** Khi worker khởi động lại: job đang chạy dở trở về hàng đợi; job xóa do bộ lập lịch tạo thì đóng lại vì lần quét bù sẽ xử lý tiếp. */
  async recoverInterruptedJobs() {
    const [del] = await this.db.query("UPDATE job SET status = 'FAILED', finished_at = NOW() WHERE status = 'RUNNING' AND job_type = 'DELETE_ACCOUNTS'");
    const [res] = await this.db.query("UPDATE job SET status = 'QUEUED', started_at = NULL WHERE status = 'RUNNING'");
    return { requeued: res.affectedRows, closed: del.affectedRows };
  }
  async listActiveJobs(limit = 10) { return this.q(`${MySqlRepos.JOB} WHERE status IN ('QUEUED','RUNNING') ORDER BY job_id DESC LIMIT ?`, [limit]); }
  async countAccountsByStatus() {
    const rows = await this.q('SELECT status, COUNT(*) n FROM email_account GROUP BY status');
    return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
  }
  async findActiveJob(batchId, jobType) { return this.one(`${MySqlRepos.JOB} WHERE batch_id = ? AND job_type = ? AND status IN ('QUEUED','RUNNING') LIMIT 1`, [batchId, jobType]); }
  // ---- work records
  static get REC() { return 'SELECT r.record_id recordId, r.batch_id batchId, r.archived_at archivedAt, r.retention_until retentionUntil, b.process_type processType, b.decision_id decisionId, b.uploaded_by uploadedBy FROM work_record r JOIN import_batch b ON b.batch_id = r.batch_id'; }
  async findRecordByBatch(batchId) { return this.one(`${MySqlRepos.REC} WHERE r.batch_id = ?`, [batchId]); }
  async insertRecord({ batchId, archivedAt }) { const [r] = await this.db.query('INSERT INTO work_record (batch_id, archived_at) VALUES (?,?)', [batchId, archivedAt]); return r.insertId; }
  async insertDetails(recordId, details) {
    if (!details.length) return;
    await this.db.query('INSERT INTO work_record_detail (record_id, student_id, email_id, action, result, note, action_at) VALUES ?',
      [details.map((d) => [recordId, d.studentId, d.emailId || null, d.action, d.result, d.note || null, d.actionAt])]);
  }
  async listRecords({ type, from, to } = {}) {
    const where = []; const p = [];
    if (type) { where.push('b.process_type = ?'); p.push(type); }
    if (from) { where.push('r.archived_at >= ?'); p.push(from); }
    if (to) { where.push('r.archived_at < DATE_ADD(CAST(? AS DATE), INTERVAL 1 DAY)'); p.push(to); }
    return this.q(`${MySqlRepos.REC.replace('FROM work_record r', ', (SELECT COUNT(*) FROM work_record_detail d WHERE d.record_id = r.record_id) detailCount FROM work_record r')} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY r.record_id DESC`, p);
  }
  async getRecord(id) { return this.one(`${MySqlRepos.REC} WHERE r.record_id = ?`, [id]); }
  static get DET() {
    return `SELECT d.detail_id detailId, d.record_id recordId, d.student_id studentId, d.email_id emailId, d.action, d.result, d.note, d.action_at actionAt,
      s.full_name fullName, s.cccd, s.academic_year academicYear, s.phone, a.email_address emailAddress
      FROM work_record_detail d JOIN student s ON s.student_id = d.student_id LEFT JOIN email_account a ON a.email_id = d.email_id`;
  }
  async listDetails(recordId) { return this.q(`${MySqlRepos.DET} WHERE d.record_id = ? ORDER BY d.detail_id`, [recordId]); }
  async listDetailsByEmail(emailId) { return this.q(`${MySqlRepos.DET} WHERE d.email_id = ? ORDER BY d.detail_id`, [emailId]); }
}
module.exports = { MySqlRepos };
