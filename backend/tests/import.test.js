'use strict';
const { setup, M01, M02, student, xlsxFile, createAccounts, emailsOf } = require('./helpers');

describe('kiểm tra tệp tải lên (FR-02)', () => {
  let env;
  beforeEach(async () => { env = await setup(); });

  test('TC-02 tệp M.01 hợp lệ -> xem trước không lỗi, đợt VALIDATED', async () => {
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M01, Array.from({ length: 10 }, (_, i) => student(i + 1))), 'CREATE');
    expect(p).toMatchObject({ status: 'VALIDATED', total: 10, valid: 10, errorCount: 0 });
    expect(p.rows).toHaveLength(10);
  });
  test('TC-03 tệp sai định dạng bị từ chối, không tạo đợt', async () => {
    await expect(env.services.imports.validate(env.staff, { originalname: 'ds.pdf', buffer: Buffer.from('x'), size: 1 }, 'CREATE')).rejects.toMatchObject({ code: 'E-FILE-FORMAT' });
    expect(await env.repos.listBatches()).toHaveLength(0);
  });
  test('TC-03 không có tệp / tệp .xlsx hỏng', async () => {
    await expect(env.services.imports.validate(env.staff, null, 'CREATE')).rejects.toMatchObject({ code: 'E-FILE-FORMAT' });
    await expect(env.services.imports.validate(env.staff, { originalname: 'a.xlsx', buffer: Buffer.from('không phải excel'), size: 20 }, 'CREATE')).rejects.toMatchObject({ code: 'E-FILE-FORMAT' });
  });
  test('TC-03 biên dung lượng: bằng giới hạn được nhận, hơn 1 byte bị từ chối', async () => {
    const f = await xlsxFile(M01, [student(1)]);
    env.cfg.maxUploadBytes = f.size;
    await expect(env.services.imports.validate(env.staff, f, 'CREATE')).resolves.toBeTruthy();
    env.cfg.maxUploadBytes = f.size - 1;
    await expect(env.services.imports.validate(env.staff, f, 'CREATE')).rejects.toMatchObject({ code: 'E-FILE-SIZE' });
  });
  test('TC-04 thiếu cột bắt buộc nêu tên cột', async () => {
    const f = await xlsxFile(['STT', 'Mã sinh viên', 'Họ và tên', 'Niên khóa'], [[1, '20240001', 'Nguyễn Văn A', '2024-2030']]);
    await expect(env.services.imports.validate(env.staff, f, 'CREATE')).rejects.toMatchObject({ code: 'E-COLUMN', extra: { column: 'CCCD' } });
  });
  test('TC-04 E-TEMPLATE khi tải mẫu M.02 vào chức năng Khởi tạo và ngược lại', async () => {
    await expect(env.services.imports.validate(env.staff, await xlsxFile(M02, [[1, 'a', 'b', 'a.nv24@daihocyhanoi.edu.vn']]), 'CREATE')).rejects.toMatchObject({ code: 'E-TEMPLATE' });
    await expect(env.services.imports.validate(env.staff, await xlsxFile(M01, [student(1)]), 'REVOKE')).rejects.toMatchObject({ code: 'E-TEMPLATE' });
  });
  test('TC-05 CCCD trùng trong một tệp: dòng sau bị đánh dấu E-DUP', async () => {
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M01, [student(1), student(2, { cccd: student(1)[3] })]), 'CREATE');
    expect(p.errorCount).toBe(1);
    expect(p.rows[1].errorDetails[0].code).toBe('E-DUP');
  });
  test('TC-05 CCCD/mã sinh viên đã có tài khoản: dòng bị đánh dấu, dòng khác vẫn hợp lệ', async () => {
    await createAccounts(env, 1);
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M01, [student(1), student(2)]), 'CREATE');
    expect(p.errorCount).toBe(1);
    expect(p.rows[0].errorDetails[0].code).toBe('E-EXISTS');
    expect(p.rows[1].errors).toHaveLength(0);
  });
  test('TC-05 CCCD sai độ dài (11, 12, 13 chữ số)', async () => {
    const mk = (i, c) => student(i, { cccd: c });
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M01, [mk(1, '12345678901'), mk(2, '123456789012'), mk(3, '1234567890123')]), 'CREATE');
    expect(p.rows.map((r) => r.errors.length)).toEqual([1, 0, 1]);
  });
  test('TC-05 dòng thiếu Mã sinh viên: thông báo nêu số dòng và cột', async () => {
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M01, [[1, '', 'Trần Thị B', '001099000099', '2024-2030', '']]), 'CREATE');
    expect(p.rows[0].errors[0]).toMatch(/Dòng 2.*Mã sinh viên/);
  });
  test('TC-08 bảo lưu không kèm Quyết định bị từ chối', async () => {
    await createAccounts(env, 1);
    const [a] = await emailsOf(env);
    await expect(env.services.imports.validate(env.staff, await xlsxFile(M02, [[1, '', '', a]]), 'PRESERVE')).rejects.toMatchObject({ code: 'E-DECISION' });
    await expect(env.services.imports.validate(env.staff, await xlsxFile(M02, [[1, '', '', a]]), 'PRESERVE', { originalname: 'QD.docx', buffer: Buffer.from('x'), size: 1 }, '1/QĐ', '2026-11-20')).rejects.toMatchObject({ code: 'E-DECISION' });
  });
  test('TC-05 email sai miền, không tìm thấy, sai trạng thái (EP/BVA)', async () => {
    await createAccounts(env, 1);
    const [a] = await emailsOf(env);
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M02, [[1, '', '', 'x@daihocyhanoi.edu.com'], [2, '', '', 'khong.co@daihocyhanoi.edu.vn'], [3, '', '', a], [4, '', '', a]]), 'REVOKE');
    expect(p.rows.map((r) => (r.errorDetails[0] || {}).code)).toEqual(['E-ROW', 'E-NOT-FOUND', undefined, 'E-DUP']);
  });
  test('TC-15 hiệu năng: 3000 dòng kiểm tra trong ngưỡng NF-01 (15 giây)', async () => {
    const rows = Array.from({ length: 3000 }, (_, i) => [i + 1, `2024${String(i + 1).padStart(5, '0')}`, 'Nguyễn Văn A', String(100000000000 + i), '2024-2030', '']);
    const f = await xlsxFile(M01, rows); env.cfg.maxUploadBytes = f.size + 1;
    const t = Date.now();
    const p = await env.services.imports.validate(env.staff, f, 'CREATE');
    expect(p.total).toBe(3000); expect(Date.now() - t).toBeLessThan(15000);
  }, 30000);
  test('xem trước phân trang và lọc dòng lỗi', async () => {
    const rows = Array.from({ length: 120 }, (_, i) => student(i + 1));
    rows[99] = student(100, { cccd: '123' });
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M01, rows), 'CREATE');
    expect(p.rows).toHaveLength(50);
    expect((await env.services.imports.preview(p.batchId, { page: 3 })).rows).toHaveLength(20);
    const only = await env.services.imports.preview(p.batchId, { onlyErrors: true });
    expect(only.rows.map((r) => r.row)).toEqual([101]);
  });
  test('kiểm tra tệp không làm thay đổi Student và EmailAccount', async () => {
    await env.services.imports.validate(env.staff, await xlsxFile(M01, [student(1)]), 'CREATE');
    expect(env.repos.s.students).toHaveLength(0); expect(env.repos.s.accounts).toHaveLength(0);
  });
});

describe('xác nhận danh sách (FR-03)', () => {
  test('TC-06 xác nhận danh sách hợp lệ -> CONFIRMED và đúng một job CREATE_ACCOUNTS', async () => {
    const env = await setup();
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M01, [student(1), student(2)]), 'CREATE');
    const out = await env.services.imports.confirm(p.batchId, env.staff);
    expect(out.status).toBe('QUEUED');
    expect((await env.repos.getBatch(p.batchId)).status).toBe('CONFIRMED');
    expect(env.repos.s.jobs).toHaveLength(1);
    expect(env.repos.s.jobs[0]).toMatchObject({ jobType: 'CREATE_ACCOUNTS', total: 2, status: 'QUEUED' });
  });
  test('không xác nhận hai lần; không xác nhận khi còn lỗi', async () => {
    const env = await setup();
    const ok = await env.services.imports.validate(env.staff, await xlsxFile(M01, [student(1)]), 'CREATE');
    await env.services.imports.confirm(ok.batchId, env.staff);
    await expect(env.services.imports.confirm(ok.batchId, env.staff)).rejects.toMatchObject({ code: 'E-STATE' });
    expect(env.repos.s.jobs).toHaveLength(1);
    const bad = await env.services.imports.validate(env.staff, await xlsxFile(M01, [student(2, { cccd: '1' })]), 'CREATE');
    await expect(env.services.imports.confirm(bad.batchId, env.staff)).rejects.toMatchObject({ code: 'E-ROW' });
    await expect(env.services.imports.confirm(999, env.staff)).rejects.toMatchObject({ code: 'E-NOT-FOUND' });
  });
});
