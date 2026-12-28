'use strict';
// Tạo tệp mẫu dữ liệu giả để thử: samples/M01_mau.xlsx (khởi tạo) và samples/M02_mau.xlsx (bảo lưu/thu hồi). Dữ liệu hoàn toàn giả, không phải sinh viên thật.
const path = require('path');
const fs = require('fs');
const ExcelJS = require('exceljs');
const { generateAddress } = require('../src/util/vn');
(async () => {
  const dir = path.join(__dirname, '../../samples'); fs.mkdirSync(dir, { recursive: true });
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('M.01');
  ws.addRow(['STT', 'Mã sinh viên', 'Họ và tên', 'CCCD', 'Niên khóa', 'Số điện thoại']);
  const names = ['Nguyễn Văn An', 'Trần Thị Bình', 'Lê Minh Châu', 'Phạm Quốc Dũng', 'Hoàng Thị Hà', 'Vũ Đức Huy', 'Đặng Thu Lan', 'Bùi Văn Nam', 'Ngô Thị Oanh', 'Đỗ Minh Phúc'];
  names.forEach((n, i) => ws.addRow([i + 1, `2024${String(i + 1).padStart(4, '0')}`, n, `0010990000${String(10 + i).padStart(2, '0')}`, '2024-2030', `09000000${String(10 + i)}`]));
  await wb.xlsx.writeFile(path.join(dir, 'M01_mau.xlsx')); console.log('Đã tạo samples/M01_mau.xlsx');
  // M.02 mẫu: 3 sinh viên đầu của M01_mau (địa chỉ do hệ thống sinh khi khởi tạo), dùng để thử Bảo lưu/Thu hồi sau khi đã chạy Khởi tạo.
  const wb2 = new ExcelJS.Workbook(); const ws2 = wb2.addWorksheet('M.02');
  ws2.addRow(['STT', 'Mã sinh viên', 'Họ và tên', 'Email']);
  for (let i = 0; i < 3; i += 1) ws2.addRow([i + 1, `2024${String(i + 1).padStart(4, '0')}`, names[i], await generateAddress(names[i], '2024-2030', async () => false)]);
  await wb2.xlsx.writeFile(path.join(dir, 'M02_mau.xlsx')); console.log('Đã tạo samples/M02_mau.xlsx');
})();
