'use strict';
const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const { AppError } = require('../errors');
const { readList } = require('../util/excel');
const { isValidDay } = require('../util/dates');
const { validatorFor, MAX_LENGTH } = require('./rowValidators');

const BATCH_TYPES = ['CREATE', 'PRESERVE', 'REVOKE'];
const EXCEL_EXTENSIONS = ['.xlsx'];
const JOB_OF = { CREATE: 'CREATE_ACCOUNTS', PRESERVE: 'PRESERVE_ACCOUNTS' };
const cut = (v, field) => (v || '').slice(0, MAX_LENGTH[field]); // dòng quá dài đã bị báo lỗi; chỉ lưu phần vừa cột để xem trước
const isPdf = (f) => !!f && path.extname(f.originalname || '').toLowerCase() === '.pdf' && Buffer.from(f.buffer || '').subarray(0, 4).toString() === '%PDF';

class ImportService {
  constructor({ repos, config, clock = () => new Date() }) { this.repos = repos; this.config = config; this.clock = clock; }

  async _store(sub, file, ext) {
    const dir = path.join(this.config.fileStoragePath, sub);
    await fs.mkdir(dir, { recursive: true });
    const p = path.join(dir, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
    await fs.writeFile(p, file.buffer);
    return p;
  }

  /**
   * Tiền điều kiện: file là .xlsx và không vượt giới hạn; type thuộc {CREATE, PRESERVE, REVOKE};
   * nếu type = PRESERVE thì decision là .pdf kèm số và ngày Quyết định.
   * Hậu điều kiện: tạo ImportBatch VALIDATED, mỗi dòng có danh sách lỗi; không đổi Student và EmailAccount.
   */
  async validate(staff, file, type, decision, decisionNo, decisionDate, ip) {
    if (!file) throw new AppError('E-FILE-FORMAT');
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ext === '.xls') throw new AppError('E-FILE-FORMAT', `Tệp "${file.originalname}" là định dạng Excel cũ (.xls). Hãy mở tệp bằng Excel, chọn File > Save As > Excel Workbook (.xlsx) rồi tải lại.`);
    if (!EXCEL_EXTENSIONS.includes(ext)) throw new AppError('E-FILE-FORMAT', `Tệp "${file.originalname}" không phải Excel. Hãy chọn tệp .xlsx theo mẫu M.01/M.02.`);
    if (file.size > this.config.maxUploadBytes) throw new AppError('E-FILE-SIZE');
    if (!BATCH_TYPES.includes(type)) throw new AppError('E-TEMPLATE', 'Loại quy trình không hợp lệ (CREATE, PRESERVE hoặc REVOKE).');
    if (type === 'PRESERVE' && !decision) throw new AppError('E-DECISION');
    if (decision) {
      if (!isPdf(decision) || !decisionNo || !isValidDay(decisionDate)) throw new AppError('E-DECISION');
      if (decisionNo.length > 50) throw new AppError('E-DECISION', 'Số Quyết định dài quá 50 ký tự. Kiểm tra lại số Quyết định rồi bấm "Kiểm tra tệp".');
    }

    const rows = await readList(file.buffer, type);
    if (!rows.length) throw new AppError('E-ROW', 'Tệp không có dòng dữ liệu nào. Điền danh sách sinh viên dưới dòng tiêu đề rồi tải lại tệp.');
    const errors = await validatorFor(type)(rows, { repos: this.repos });
    const sourcePath = await this._store('imports', file, path.extname(file.originalname).toLowerCase());
    const decisionPath = decision ? await this._store('decisions', decision, '.pdf') : null;

    const batchId = await this.repos.transaction(async (tx) => {
      const decisionId = decision ? await tx.insertDecision({ decisionNo, issuedDate: decisionDate, pdfPath: decisionPath }) : null;
      const id = await tx.insertBatch({ processType: type, status: 'VALIDATED', sourceFilePath: sourcePath, decisionId, uploadedBy: staff.staffId, uploadedAt: this.clock() });
      await tx.insertRows(id, rows.map((r) => ({ rowNo: r.rowNo, studentId: cut(r.studentId, 'studentId'), cccd: cut(r.cccd, 'cccd'), fullName: cut(r.fullName, 'fullName'), academicYear: cut(r.academicYear, 'academicYear'), phone: cut(r.phone, 'phone'), emailAddress: cut(r.email, 'email').toLowerCase() })));
      await tx.insertErrors(id, errors);
      await tx.addAudit({ staffId: staff.staffId, action: 'UPLOAD_BATCH', target: `batch ${id}`, ip });
      return id;
    });
    return this.preview(batchId, { page: 1 });
  }

  /** Bản xem trước phân trang; onlyErrors lọc các dòng lỗi (Bước 2). */
  async preview(batchId, { page = 1, onlyErrors = false } = {}) {
    const batch = await this.repos.getBatch(batchId);
    if (!batch) throw new AppError('E-NOT-FOUND', 'Không tìm thấy đợt tải lên. Hãy tải lại danh sách.');
    const size = this.config.previewPageSize;
    const total = await this.repos.countRows(batchId);
    const errorCount = await this.repos.countErrorRows(batchId);
    const rows = await this.repos.listRows(batchId, { offset: (Math.max(1, page) - 1) * size, limit: size, onlyErrors });
    return {
      batchId, type: batch.processType, status: batch.status, total, valid: total - errorCount, errorCount, page: Math.max(1, page), pageSize: size,
      rows: rows.map((r) => ({ row: r.rowNo, studentId: r.studentId, cccd: r.cccd, fullName: r.fullName, academicYear: r.academicYear, phone: r.phone, email: r.emailAddress,
        errors: r.errors.map((e) => e.message), errorDetails: r.errors })),
    };
  }

  /**
   * Tiền điều kiện: batch.status = VALIDATED và errorCount = 0.
   * CREATE, PRESERVE: batch -> CONFIRMED và tạo Job (cùng một giao dịch). REVOKE: batch -> NOTICE_PENDING.
   * Danh sách không thể được xác nhận hai lần (status khác VALIDATED bị từ chối).
   */
  async confirm(batchId, staff, ip) {
    const errorCount = await this.repos.countErrorRows(batchId);
    return this.repos.transaction(async (tx) => {
      const batch = await tx.lockBatch(batchId); // khóa dòng: hai yêu cầu xác nhận cùng lúc chỉ một được nhận
      if (!batch) throw new AppError('E-NOT-FOUND', 'Không tìm thấy đợt tải lên. Hãy tải lại danh sách.');
      if (batch.status !== 'VALIDATED') throw new AppError('E-STATE', 'Danh sách này đã được xác nhận trước đó nên không thể xác nhận lần hai.');
      if (errorCount > 0) throw new AppError('E-ROW', `Danh sách còn ${errorCount} dòng lỗi. Sửa tệp rồi tải lại trước khi xác nhận.`);
      const at = this.clock();
      if (batch.processType === 'REVOKE') {
        await tx.updateBatch(batchId, { status: 'NOTICE_PENDING', confirmedBy: staff.staffId, confirmedAt: at });
        await tx.addAudit({ staffId: staff.staffId, action: 'CONFIRM_BATCH', target: `batch ${batchId}`, ip });
        return { status: 'NOTICE_PENDING' };
      }
      await tx.updateBatch(batchId, { status: 'CONFIRMED', confirmedBy: staff.staffId, confirmedAt: at });
      const jobId = await tx.insertJob({ batchId, jobType: JOB_OF[batch.processType], total: await tx.countRows(batchId) });
      await tx.addAudit({ staffId: staff.staffId, action: 'CONFIRM_BATCH', target: `batch ${batchId}`, ip });
      return { jobId, status: 'QUEUED' };
    });
  }
}
module.exports = { ImportService, BATCH_TYPES, EXCEL_EXTENSIONS };
