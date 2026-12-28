'use strict';
const { setup, M02, pdf, xlsxFile, createAccounts, emailsOf, startRevocation } = require('./helpers');

describe('tạo tài khoản hàng loạt (FR-03)', () => {
  test('TC-06 tạo đủ tài khoản ACTIVE, email duy nhất, hồ sơ có chi tiết', async () => {
    const env = await setup();
    const batchId = await createAccounts(env, 5);
    const accs = await env.repos.searchAccounts({});
    expect(accs).toHaveLength(5);
    expect(new Set(accs.map((a) => a.emailAddress)).size).toBe(5);
    expect(accs.every((a) => a.status === 'ACTIVE' && a.emailAddress.endsWith('@daihocyhanoi.edu.vn'))).toBe(true);
    expect([...env.gateway.accounts.keys()].sort()).toEqual(await emailsOf(env));
    expect((await env.repos.getBatch(batchId)).status).toBe('COMPLETED');
    const rec = await env.repos.findRecordByBatch(batchId);
    expect(await env.repos.listDetails(rec.recordId)).toHaveLength(5);
    const job = await env.services.jobs.get(1);
    expect(job).toMatchObject({ status: 'DONE', total: 5, succeeded: 5, failed: 0 });
  });
  test('TC-07 một dòng lỗi không làm hỏng cả danh sách (QS-04)', async () => {
    const env = await setup();
    const rows = [1, 2, 3].map((i) => [i, `2024000${i}`, `Nguyễn Văn Sv${'ABC'[i - 1]}`, `00109900000${i}`, '2024-2030', '']);
    env.gateway.failFor.add('svb.nv24@daihocyhanoi.edu.vn'); // địa chỉ của sinh viên thứ 2
    const batchId = await createAccounts(env, 0, rows);
    const job = await env.services.jobs.get(1);
    expect(job).toMatchObject({ status: 'DONE', total: 3, succeeded: 2, failed: 1 });
    expect(job.errors).toHaveLength(1); expect(job.errors[0].message).toMatch(/E-EMAIL-SYSTEM/);
    const r = await env.repos.allRows(batchId);
    expect(r.map((x) => x.result)).toEqual(['SUCCESS', 'FAILED', 'SUCCESS']);
    expect(await env.repos.searchAccounts({})).toHaveLength(2);
  });
  test('chạy lại job sau sự cố không tạo trùng (lũy đẳng)', async () => {
    const env = await setup();
    const batchId = await createAccounts(env, 3);
    await env.repos.updateBatch(batchId, { status: 'CONFIRMED' });
    const jobId = await env.repos.insertJob({ batchId, jobType: 'CREATE_ACCOUNTS', total: 3 });
    await env.services.jobs.run(await env.repos.getJob(jobId));
    expect(await env.repos.searchAccounts({})).toHaveLength(3);
  });
});

describe('bảo lưu (FR-04)', () => {
  test('TC-08 tài khoản ACTIVE -> PRESERVED; dòng sai trạng thái ghi FAILED nhưng danh sách vẫn xử lý tiếp', async () => {
    const env = await setup();
    await createAccounts(env, 2);
    const [a, b] = await emailsOf(env);
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M02, [[1, '', '', a], [2, '', '', b]]), 'PRESERVE', pdf(), '123/QĐ-ĐHYHN', '2026-11-20');
    expect(p.errorCount).toBe(0);
    // tài khoản b bị thu hồi xen vào giữa lúc xác nhận và chạy job -> FAILED dòng đó
    await env.services.imports.confirm(p.batchId, env.staff);
    const acc = await env.repos.findAccountByAddress(b); await env.repos.updateAccount(acc.emailId, { status: 'PENDING_DELETION' });
    await env.services.worker.drain();
    expect((await env.repos.findAccountByAddress(a)).status).toBe('PRESERVED');
    expect((await env.repos.findAccountByAddress(b)).status).toBe('PENDING_DELETION');
    const job = await env.services.jobs.get(2);
    expect(job).toMatchObject({ succeeded: 1, failed: 1, status: 'DONE' });
    expect(job.errors[0].message).toMatch(/E-STATE/);
    expect(env.gateway.accounts.get(a).state).toBe('PRESERVED');
  });
  test('TC-08 bảo lưu chỉ nhận tài khoản ACTIVE khi kiểm tra tệp (E-STATE)', async () => {
    const env = await setup(); await createAccounts(env, 1); const [a] = await emailsOf(env);
    const acc = await env.repos.findAccountByAddress(a); await env.repos.updateAccount(acc.emailId, { status: 'PENDING_DELETION' });
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M02, [[1, '', '', a]]), 'PRESERVE', pdf(), '1/QĐ', '2026-11-20');
    expect(p.rows[0].errorDetails[0].code).toBe('E-STATE');
  });
});

describe('thu hồi, thông báo PL.01 và xóa sau 30 ngày (FR-05, FR-06, SR-F04)', () => {
  async function prepared(n = 3) {
    const env = await setup(); await createAccounts(env, n);
    const emails = await emailsOf(env);
    const batchId = await startRevocation(env, emails);
    return { env, emails, batchId };
  }
  test('xác nhận thu hồi chưa gửi thư; trạng thái NOTICE_PENDING', async () => {
    const { env, batchId } = await prepared();
    expect((await env.repos.getBatch(batchId)).status).toBe('NOTICE_PENDING');
    expect(env.mailer.sent).toHaveLength(0);
  });
  test('TC-09, TC-11 gửi PL.01 thành công -> PENDING_DELETION, ngày xóa = +30 ngày', async () => {
    const { env, emails, batchId } = await prepared();
    const { jobId } = await env.services.revocations.requestNotices(batchId, env.staff);
    expect(env.mailer.sent).toHaveLength(0); // trả jobId ngay, chưa gửi
    await env.services.worker.drain();
    expect(env.mailer.sent.map((m) => m.to).sort()).toEqual(emails);
    expect(env.mailer.sent[0].text).toMatch(/31\/12\/2026/);
    for (const e of emails) { const a = await env.repos.findAccountByAddress(e); expect(a.status).toBe('PENDING_DELETION'); expect(a.scheduledDeletionDate).toBe('2026-12-31'); }
    expect(await env.services.jobs.get(jobId)).toMatchObject({ status: 'DONE', total: 3, succeeded: 3, failed: 0, warning: null });
    expect((await env.repos.getBatch(batchId)).status).toBe('NOTICE_SENT');
  });
  test('TC-10 E-ALREADY-SENT khi gửi lần hai hoặc đang gửi', async () => {
    const { env, batchId } = await prepared();
    await env.services.revocations.requestNotices(batchId, env.staff);
    await expect(env.services.revocations.requestNotices(batchId, env.staff)).rejects.toMatchObject({ code: 'E-ALREADY-SENT' });
    await env.services.worker.drain();
    await expect(env.services.revocations.requestNotices(batchId, env.staff)).rejects.toMatchObject({ code: 'E-ALREADY-SENT' });
    await expect(env.services.revocations.requestNotices(12345, env.staff)).rejects.toMatchObject({ code: 'E-NOT-FOUND' });
  });
  test('TC-10 thư lỗi: tài khoản giữ nguyên, chưa đặt ngày xóa; gửi lại chỉ gửi thư lỗi', async () => {
    const { env, emails, batchId } = await prepared();
    env.mailer.failFor.add(emails[1]);
    const { jobId } = await env.services.revocations.requestNotices(batchId, env.staff);
    await env.services.worker.drain();
    const bad = await env.repos.findAccountByAddress(emails[1]);
    expect(bad.status).toBe('ACTIVE'); expect(bad.scheduledDeletionDate).toBeNull();
    const job = await env.services.jobs.get(jobId);
    expect(job).toMatchObject({ succeeded: 2, failed: 1 }); expect(job.warning.code).toBe('E-SEND-PARTIAL');
    expect((await env.repos.listNotifications(batchId, { status: 'FAILED' }))[0].attempts).toBe(1);
    // gửi lại
    env.mailer.failFor.clear(); const before = env.mailer.sent.length;
    const retry = await env.services.revocations.retryFailed(batchId, env.staff);
    await env.services.worker.drain();
    expect(env.mailer.sent.length - before).toBe(1); // thư đã SENT không gửi lần hai
    expect(env.mailer.sent[env.mailer.sent.length - 1].to).toBe(emails[1]);
    expect((await env.repos.findAccountByAddress(emails[1])).status).toBe('PENDING_DELETION');
    expect(await env.services.jobs.get(retry.jobId)).toMatchObject({ total: 1, succeeded: 1, failed: 0 });
    await expect(env.services.revocations.retryFailed(batchId, env.staff)).rejects.toMatchObject({ code: 'E-NOT-FOUND' });
    const n = (await env.repos.listNotifications(batchId, { status: 'SENT' })).find((x) => x.emailId === bad.emailId); expect(n.attempts).toBe(2);
  });
  test('TC-12 bộ lập lịch chỉ xóa tài khoản đến hạn, chạy lại lũy đẳng, lỗi được thử lại', async () => {
    const { env, emails, batchId } = await prepared();
    await env.services.revocations.requestNotices(batchId, env.staff); await env.services.worker.drain();
    expect(await env.services.deletion.runDaily('2026-12-30')).toMatchObject({ total: 0 }); // ngày thứ 29: chưa xóa
    env.gateway.failFor.add(emails[0]); // lỗi hệ thống email với một tài khoản
    const r1 = await env.services.deletion.runDaily('2026-12-31');
    expect(r1).toMatchObject({ total: 3, succeeded: 2, failed: 1 });
    expect((await env.repos.findAccountByAddress(emails[0])).status).toBe('PENDING_DELETION');
    expect((await env.repos.getBatch(batchId)).status).toBe('NOTICE_SENT');
    env.gateway.failFor.clear();
    const r2 = await env.services.deletion.runDaily('2027-01-02'); // chạy bù sau khi bỏ lỡ
    expect(r2).toMatchObject({ total: 1, succeeded: 1 });
    expect(await env.services.deletion.runDaily('2027-01-03')).toMatchObject({ total: 0 }); // lũy đẳng
    for (const e of emails) { const a = await env.repos.findAccountByAddress(e); expect(a.status).toBe('DELETED'); expect(a.deletedAt).toBeTruthy(); }
    expect(env.gateway.accounts.size).toBe(0);
    expect((await env.repos.getBatch(batchId)).status).toBe('COMPLETED');
  });
});

describe('hồ sơ công việc (FR-07, FR-08, DR-03, DR-04)', () => {
  test('TC-13 hồ sơ chỉ đọc: sửa, xóa đều bị từ chối', async () => {
    const env = await setup(); await createAccounts(env, 1);
    await expect(env.repos.updateRecord(1, {})).rejects.toThrow(/chi doc/);
    await expect(env.repos.deleteRecord(1)).rejects.toThrow(/chi doc/);
  });
  test('TC-13 mỗi đợt đúng một hồ sơ; chi tiết gắn với từng sinh viên', async () => {
    const env = await setup(); const b = await createAccounts(env, 2);
    expect(env.repos.s.records).toHaveLength(1);
    const rec = await env.services.workRecords.get((await env.repos.findRecordByBatch(b)).recordId);
    expect(rec.details).toHaveLength(2); expect(rec.retentionUntil).toBe('2031-12-01');
    await expect(env.repos.insertRecord({ batchId: b, archivedAt: new Date() })).rejects.toThrow();
  });
  test('TC-14 xuất Excel theo cột mẫu; hồ sơ hết hạn lưu bị từ chối; hồ sơ không đổi', async () => {
    const env = await setup(); const b = await createAccounts(env, 2);
    const id = (await env.repos.findRecordByBatch(b)).recordId;
    const before = JSON.stringify(await env.repos.listDetails(id));
    const buf = await env.services.workRecords.export(id);
    const ExcelJS = require('exceljs'); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf);
    expect(wb.worksheets[0].getRow(1).getCell(2).value).toBe('Mã sinh viên');
    expect(wb.worksheets[0].rowCount).toBe(3);
    expect(JSON.stringify(await env.repos.listDetails(id))).toBe(before);
    env.clock.now = new Date('2031-12-02T00:00:00Z');
    await expect(env.services.workRecords.export(id)).rejects.toMatchObject({ code: 'E-EXPIRED' });
    expect((await env.services.workRecords.list({ type: 'CREATE' }))).toHaveLength(1);
    expect((await env.services.workRecords.list({ type: 'REVOKE' }))).toHaveLength(0);
  });
  test('TC-14 hồ sơ bảo lưu có Quyết định; tải được tệp .pdf', async () => {
    const env = await setup(); await createAccounts(env, 1); const [a] = await emailsOf(env);
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M02, [[1, '', '', a]]), 'PRESERVE', pdf(), '123/QĐ-ĐHYHN', '2026-11-20');
    await env.services.imports.confirm(p.batchId, env.staff); await env.services.worker.drain();
    const id = (await env.repos.findRecordByBatch(p.batchId)).recordId;
    expect((await env.services.workRecords.get(id)).decision.decisionNo).toBe('123/QĐ-ĐHYHN');
    expect((await env.services.workRecords.decisionFile(id)).buffer.toString()).toMatch(/^%PDF/);
  });
  test('tra cứu tài khoản và lịch sử xử lý', async () => {
    const env = await setup(); await createAccounts(env, 2);
    expect(await env.services.accounts.search({ q: 'svb' })).toHaveLength(1);
    const [acc] = await env.services.accounts.search({ status: 'ACTIVE' });
    expect((await env.services.accounts.detail(acc.emailId)).history[0].action).toBe('CREATED');
    await expect(env.services.accounts.detail(999)).rejects.toMatchObject({ code: 'E-NOT-FOUND' });
  });
});
