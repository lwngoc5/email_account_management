'use strict';
const request = require('supertest');
const { setup, loginAgent, M01, M02, student, pdf, xlsxFile, createAccounts, emailsOf, startRevocation } = require('./helpers');
const { computeDeletionDate, computeRetentionUntil, ymd } = require('../src/util/dates');
const { writeRecord } = require('../src/util/excel');
const { renderPL01 } = require('../src/services/NotificationService');

const API = '/api/v1';
describe('ngày nghiệp vụ tính theo giờ Việt Nam (UTC+07:00)', () => {
  test('TC-11 gửi PL.01 lúc 06:00 sáng 17/12 giờ VN -> ngày xóa 16/01 (đủ 30 ngày theo lịch VN)', () => {
    const sent = new Date('2026-12-16T23:00:00Z'); // = 06:00 17/12/2026 giờ VN
    expect(ymd(sent)).toBe('2026-12-17');
    expect(computeDeletionDate(sent)).toBe('2027-01-16');
  });
  test('TC-11 gửi lúc 23:30 giờ VN vẫn tính là ngày đó', () => { expect(computeDeletionDate(new Date('2026-12-17T16:30:00Z'))).toBe('2027-01-16'); });
  test('TC-13 hạn lưu 5 năm theo ngày VN, kể cả ngày 29/02', () => {
    expect(computeRetentionUntil(new Date('2026-12-16T23:00:00Z'))).toBe('2031-12-17');
    expect(computeRetentionUntil(new Date('2028-02-29T03:00:00Z'))).toBe('2033-03-01');
  });
  test('TC-11 tài khoản không bị xóa trước khi đủ 30 ngày theo giờ VN', async () => {
    const env = await setup();
    await createAccounts(env, 1);
    env.clock.now = new Date('2026-12-16T23:00:00Z'); // 06:00 17/12 giờ VN
    const b = await startRevocation(env, await emailsOf(env));
    await env.services.revocations.requestNotices(b, env.staff); await env.services.worker.drain();
    env.clock.now = new Date('2027-01-14T18:00:00Z'); // 01:00 ngày 15/01 giờ VN -> chưa đủ 30 ngày
    expect((await env.services.deletion.runDaily()).succeeded).toBe(0);
    env.clock.now = new Date('2027-01-15T18:00:00Z');
    expect((await env.services.deletion.runDaily()).succeeded).toBe(1);
  });
});

describe('bộ lập lịch xóa không bị JobWorker nhận trùng', () => {
  test('TC-12 job DELETE_ACCOUNTS do bộ lập lịch tạo ở trạng thái RUNNING, worker không lấy lại', async () => {
    const env = await setup();
    await createAccounts(env, 2);
    const b = await startRevocation(env, await emailsOf(env));
    await env.services.revocations.requestNotices(b, env.staff); await env.services.worker.drain();
    env.clock.now = new Date('2027-01-05T00:00:00Z');
    const r = await env.services.deletion.runDaily();
    expect(r.succeeded).toBe(2);
    expect(await env.repos.claimNextJob()).toBeNull();
    expect((await env.repos.getJob(r.jobId)).status).toBe('DONE');
  });
});

describe('chỉ nhận tệp .xlsx (DR-01)', () => {
  test('TC-03 tệp .xls bị từ chối kèm hướng dẫn lưu lại thành .xlsx', async () => {
    const env = await setup();
    const f = await xlsxFile(M02, [[1, '', '', 'a.nv24@daihocyhanoi.edu.vn']], 'cu.xls');
    await expect(env.services.imports.validate(env.staff, f, 'REVOKE')).rejects.toMatchObject({ code: 'E-FILE-FORMAT', message: expect.stringContaining('Save As') });
  });
});

describe('trang Tổng quan (GET /dashboard)', () => {
  test('thống kê theo trạng thái, đợt chưa gửi thông báo, hồ sơ gần đây và cảnh báo E-DELETE khi xóa lỗi', async () => {
    const env = await setup();
    const agent = await loginAgent(env.app);
    await createAccounts(env, 3);
    const emails = await emailsOf(env);
    const b = await startRevocation(env, emails.slice(0, 2));
    let d = (await agent.get(`${API}/dashboard`).expect(200)).body;
    expect(d.accountsByStatus).toEqual({ ACTIVE: 3 });
    expect(d.pendingNoticeBatches.map((x) => x.batchId)).toEqual([b]);
    expect(d.recentRecords.length).toBe(1);
    expect(d.deleteWarning).toBeNull();
    await env.services.revocations.requestNotices(b, env.staff); await env.services.worker.drain();
    env.gateway.deleteAccount = async () => { throw new Error('hệ thống email không phản hồi'); };
    env.clock.now = new Date('2027-01-05T00:00:00Z');
    expect((await env.services.deletion.runDaily()).failed).toBe(2);
    d = (await agent.get(`${API}/dashboard`).expect(200)).body;
    expect(d.accountsByStatus).toEqual({ ACTIVE: 1, PENDING_DELETION: 2 });
    expect(d.deleteWarning.code).toBe('E-DELETE');
    expect(d.deleteWarning.accounts.length).toBe(2);
    await request(env.app).get(`${API}/dashboard`).expect(401);
  });
});

describe('các trường hợp giữa hai đợt chồng nhau và đúng mẫu QT.09', () => {
  const upload = (env, headers, rows, type, ...rest) => xlsxFile(headers, rows).then((f) => env.services.imports.validate(env.staff, f, type, ...rest));

  test('TC-04 nhận tệp có đủ cột như biểu mẫu M.01 và M.02 của QT.09 (Bảng 1.3)', async () => {
    const env = await setup();
    const m01 = await upload(env, ['Họ tên đầy đủ', 'CCCD', 'Email', 'Mật khẩu', 'Tên', 'Họ và đệm', 'Mã sinh viên', 'Niên khóa', 'Số điện thoại'], [['Nguyễn Văn A', '001099000001', '', '', 'A', 'Nguyễn Văn', '20240001', '2024-2030', '0900000001']], 'CREATE');
    expect(m01).toMatchObject({ total: 1, errorCount: 0 }); expect(m01.rows[0].fullName).toBe('Nguyễn Văn A');
    await createAccounts(env, 1); const [a] = await emailsOf(env);
    for (const col of ['Email', 'Email @daihocyhanoi.edu.vn']) {
      const m02 = await upload(env, ['Họ tên đầy đủ', col, 'Mã sinh viên', 'Niên khóa'], [['Nguyễn Văn A', a, '20240001', '2024-2030']], 'REVOKE');
      expect(m02).toMatchObject({ total: 1, errorCount: 0 });
    }
  });
  test('TC-07 CCCD vừa được đợt khác đăng ký: chỉ dòng đó thất bại, các dòng sau vẫn được xử lý', async () => {
    const env = await setup(); const cccd = '001099777777';
    const p1 = await upload(env, M01, [student(1, { cccd })], 'CREATE'); const p2 = await upload(env, M01, [student(2, { cccd }), student(3)], 'CREATE');
    expect(p2.errorCount).toBe(0);
    await env.services.imports.confirm(p1.batchId, env.staff); const { jobId } = await env.services.imports.confirm(p2.batchId, env.staff);
    await env.services.worker.drain();
    const job = await env.services.jobs.get(jobId);
    expect(job).toMatchObject({ status: 'DONE', succeeded: 1, failed: 1 }); expect(job.errors[0].message).toMatch(/^E-DUP/);
    expect((await env.repos.getBatch(p2.batchId)).status).toBe('COMPLETED');
  });
  test('TC-08 tài khoản đã được đợt khác bảo lưu: dòng ghi FAILED (E-STATE)', async () => {
    const env = await setup(); await createAccounts(env, 1); const [a] = await emailsOf(env);
    const jobs = [];
    const batches = [await upload(env, M02, [[1, '', '', a]], 'PRESERVE', pdf(), '1/QĐ', '2026-11-20'), await upload(env, M02, [[1, '', '', a]], 'PRESERVE', pdf(), '2/QĐ', '2026-11-20')];
    for (const p of batches) jobs.push((await env.services.imports.confirm(p.batchId, env.staff)).jobId);
    await env.services.worker.drain();
    expect(await env.services.jobs.get(jobs[0])).toMatchObject({ succeeded: 1, failed: 0 });
    const second = await env.services.jobs.get(jobs[1]);
    expect(second).toMatchObject({ succeeded: 0, failed: 1 }); expect(second.errors[0].message).toMatch(/E-STATE.*Đã bảo lưu/);
  });
  test('bảo lưu bị ngắt trước khi ghi kết quả: chạy lại vẫn tính là thành công', async () => {
    const env = await setup(); await createAccounts(env, 1); const [a] = await emailsOf(env);
    const p = await upload(env, M02, [[1, '', '', a]], 'PRESERVE', pdf(), '1/QĐ', '2026-11-20');
    const { jobId } = await env.services.imports.confirm(p.batchId, env.staff);
    await env.repos.updateAccount((await env.repos.findAccountByAddress(a)).emailId, { status: 'PRESERVED' });
    await env.services.worker.drain();
    expect(await env.services.jobs.get(jobId)).toMatchObject({ succeeded: 1, failed: 0 });
  });
  test('TC-10 một tài khoản trong hai đợt thu hồi: chỉ nhận một thư, ngày xóa không bị dời, cả hai đợt đều kết thúc', async () => {
    const env = await setup(); await createAccounts(env, 1); const emails = await emailsOf(env);
    const b1 = await startRevocation(env, emails); const b2 = await startRevocation(env, emails);
    await env.services.revocations.requestNotices(b1, env.staff); await env.services.worker.drain();
    env.clock.now = new Date('2026-12-11T09:00:00Z');
    await env.services.revocations.requestNotices(b2, env.staff); await env.services.worker.drain();
    expect(env.mailer.sent).toHaveLength(1);
    expect((await env.repos.findAccountByAddress(emails[0])).scheduledDeletionDate).toBe('2026-12-31');
    expect((await env.repos.listNotifications(b2))[0]).toMatchObject({ status: 'FAILED', lastError: expect.stringContaining('E-STATE') });
    await env.services.deletion.runDaily('2026-12-31');
    for (const b of [b1, b2]) expect((await env.repos.getBatch(b)).status).toBe('COMPLETED');
    await expect(env.services.revocations.retryFailed(b2, env.staff)).rejects.toMatchObject({ code: 'E-STATE' });
  });
  test('TC-10 vẫn gửi lại được thư lỗi sau khi các tài khoản khác của đợt đã xóa', async () => {
    const env = await setup(); await createAccounts(env, 2); const emails = await emailsOf(env);
    const b = await startRevocation(env, emails);
    env.mailer.failFor.add(emails[1]); await env.services.revocations.requestNotices(b, env.staff); await env.services.worker.drain(); env.mailer.failFor.clear();
    expect((await env.services.deletion.runDaily('2026-12-31')).succeeded).toBe(1);
    expect((await env.repos.getBatch(b)).status).toBe('NOTICE_SENT');
    const { jobId } = await env.services.revocations.retryFailed(b, env.staff); await env.services.worker.drain();
    expect(await env.services.jobs.get(jobId)).toMatchObject({ status: 'DONE', succeeded: 1 });
    expect((await env.repos.findAccountByAddress(emails[1])).status).toBe('PENDING_DELETION');
  });
  test('TC-09 thư PL.01 nêu Quyết định (nếu có) và thông tin hỗ trợ', () => {
    const base = { fullName: 'Nguyễn Văn A', emailAddress: 'a.nv24@daihocyhanoi.edu.vn', deletionDate: '2026-12-31' };
    const text = renderPL01({ ...base, decision: { decisionNo: '123/QĐ-ĐHYHN', issuedDate: '2026-11-20' } });
    expect(text).toContain('Căn cứ Quyết định số 123/QĐ-ĐHYHN ngày 20/11/2026, tài khoản email a.nv24@');
    expect(text).toContain('31/12/2026'); expect(text).toContain('support@hmu.edu.vn');
    expect(renderPL01(base)).toContain('\nTài khoản email a.nv24@'); expect(renderPL01(base)).not.toContain('Quyết định');
  });
  test('TC-14 tệp hồ sơ xuất ra ghi thao tác và kết quả bằng tiếng Việt', async () => {
    const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook();
    const d = { studentId: '1', fullName: 'A', emailAddress: 'a@daihocyhanoi.edu.vn' };
    await wb.xlsx.load(await writeRecord('REVOKE', [{ ...d, action: 'NOTICE_SENT', result: 'SUCCESS' }, { ...d, action: 'DELETED', result: 'FAILED', note: 'x' }]));
    const cells = (r) => [5, 6].map((c) => wb.worksheets[0].getRow(r).getCell(c).value);
    expect(cells(2)).toEqual(['Gửi PL.01', 'Thành công']); expect(cells(3)).toEqual(['Xóa', 'Thất bại']);
  });
});
