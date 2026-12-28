'use strict';
const ExcelJS = require('exceljs');
const { AppError } = require('../errors');
const { stripAccents } = require('./vn');

const norm = (s) => stripAccents(s).replace(/[^a-z0-9]/g, '');
// Cột theo mẫu M.01 (khởi tạo) và M.02 (bảo lưu, thu hồi); tên cột đã bỏ dấu, khoảng trắng và ký tự đặc biệt.
const ALIASES = {
  studentId: ['masinhvien', 'mssv', 'masv'],
  fullName: ['hovaten', 'hoten', 'hotendaydu'],
  cccd: ['cccd', 'cancuoccongdan', 'socancuoc'],
  academicYear: ['nienkhoa', 'khoa'],
  phone: ['sodienthoai', 'dienthoai', 'sdt'],
  email: ['email', 'diachiemail', 'emailtruong', 'emaildaihocyhanoieduvn'],
};
const LABEL = { studentId: 'Mã sinh viên', fullName: 'Họ và tên', cccd: 'CCCD', academicYear: 'Niên khóa', phone: 'Số điện thoại', email: 'Email' };
// Nhãn tiếng Việt của thao tác và kết quả trong tệp hồ sơ xuất ra (NF-02).
const ACTION_VI = { CREATED: 'Khởi tạo', PRESERVED: 'Bảo lưu', NOTICE_SENT: 'Gửi PL.01', DELETED: 'Xóa' };
const RESULT_VI = { SUCCESS: 'Thành công', FAILED: 'Thất bại' };
const REQUIRED = { CREATE: ['studentId', 'fullName', 'cccd', 'academicYear'], PRESERVE: ['email'], REVOKE: ['email'] };

function cellText(c) {
  const v = c && c.value;
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v.richText) return v.richText.map((r) => r.text).join('').trim();
    if (v.text) return String(v.text).trim();
    if (v.result != null) return String(v.result).trim();
    if (v.hyperlink) return String(v.text || v.hyperlink).trim();
    if (v instanceof Date) return v.toISOString().slice(0, 10);
  }
  return String(v).trim();
}

/** Đọc tệp Excel thành danh sách dòng theo mẫu của type. Ném AppError nếu sai mẫu hoặc thiếu cột. */
async function readList(buffer, type) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buffer); } catch (e) { throw new AppError('E-FILE-FORMAT'); }
  const ws = wb.worksheets[0];
  if (!ws) throw new AppError('E-FILE-FORMAT');
  const header = ws.getRow(1);
  const colOf = {};
  header.eachCell({ includeEmpty: false }, (cell, n) => {
    const key = norm(cellText(cell));
    for (const [field, names] of Object.entries(ALIASES)) if (names.includes(key) && !colOf[field]) colOf[field] = n;
  });
  const isM01 = type === 'CREATE';
  if (isM01 && colOf.email && !colOf.cccd) throw new AppError('E-TEMPLATE', 'Bạn đang ở chức năng Khởi tạo nhưng tệp có cấu trúc mẫu M.02. Hãy chọn tệp M.01 hoặc chuyển sang chức năng Bảo lưu/Thu hồi.');
  // Cả hai mẫu đều có Niên khóa; chỉ M.01 có CCCD.
  if (!isM01 && colOf.cccd) throw new AppError('E-TEMPLATE', 'Bạn đang ở chức năng Bảo lưu/Thu hồi nhưng tệp có cấu trúc mẫu M.01. Hãy chọn tệp M.02 hoặc chuyển sang chức năng Khởi tạo.');
  const missing = REQUIRED[type].filter((f) => !colOf[f]);
  if (missing.length) throw new AppError('E-COLUMN', `Tệp thiếu cột "${LABEL[missing[0]]}". Tải mẫu ${isM01 ? 'M.01' : 'M.02'} tại liên kết "Tải mẫu", bổ sung cột rồi tải lại.`, { column: LABEL[missing[0]] });
  const rows = [];
  for (let r = 2; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const rec = { rowNo: r };
    let any = false;
    for (const f of Object.keys(ALIASES)) {
      rec[f] = colOf[f] ? cellText(row.getCell(colOf[f])) : '';
      if (rec[f]) any = true;
    }
    if (any) rows.push(rec);
  }
  return rows;
}

/** Tạo tệp Excel xuất hồ sơ theo cột mẫu M.01 (CREATE) hoặc M.02 (PRESERVE/REVOKE) kèm thao tác và kết quả. */
async function writeRecord(processType, details) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Hồ sơ');
  const m01 = processType === 'CREATE';
  ws.columns = m01
    ? [['STT', 6], ['Mã sinh viên', 16], ['Họ và tên', 28], ['CCCD', 16], ['Niên khóa', 14], ['Số điện thoại', 16], ['Email', 34], ['Thao tác', 14], ['Kết quả', 10], ['Ghi chú', 40]].map(([header, width]) => ({ header, width }))
    : [['STT', 6], ['Mã sinh viên', 16], ['Họ và tên', 28], ['Email', 34], ['Thao tác', 14], ['Kết quả', 10], ['Ghi chú', 40]].map(([header, width]) => ({ header, width }));
  ws.getRow(1).font = { bold: true };
  details.forEach((d, i) => {
    ws.addRow(m01
      ? [i + 1, d.studentId, d.fullName, d.cccd, d.academicYear, d.phone || '', d.emailAddress || '', ACTION_VI[d.action], RESULT_VI[d.result], d.note || '']
      : [i + 1, d.studentId, d.fullName, d.emailAddress || '', ACTION_VI[d.action], RESULT_VI[d.result], d.note || '']);
  });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Tạo tệp mẫu M.01 hoặc M.02 rỗng (liên kết "Tải mẫu"). */
async function writeTemplate(type) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(type === 'CREATE' ? 'M.01' : 'M.02');
  const heads = type === 'CREATE' ? ['STT', 'Mã sinh viên', 'Họ và tên', 'CCCD', 'Niên khóa', 'Số điện thoại'] : ['STT', 'Mã sinh viên', 'Họ và tên', 'Email'];
  ws.addRow(heads); ws.getRow(1).font = { bold: true };
  heads.forEach((_, i) => { ws.getColumn(i + 1).width = 20; });
  return Buffer.from(await wb.xlsx.writeBuffer());
}
module.exports = { readList, writeRecord, writeTemplate, cellText };
