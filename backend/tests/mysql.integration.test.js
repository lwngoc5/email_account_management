'use strict';
// Kiểm thử tích hợp với MySQL 8 thật. Chỉ chạy khi đặt TEST_MYSQL=1 và đã `npm run migrate` vào một CSDL thử MỚI (hồ sơ chỉ đọc nên không xóa dữ liệu được; xóa CSDL rồi tạo lại để chạy lần nữa):
//   DB_NAME=email_mgmt_test npm run migrate && TEST_MYSQL=1 DB_NAME=email_mgmt_test npm test -- mysql
const run = process.env.TEST_MYSQL === '1' ? describe : describe.skip;
const { setup, startRevocation, createAccounts, emailsOf, M01, student, xlsxFile } = require('./helpers');

run('MySQL thật (ràng buộc, trigger, giao dịch, luồng đầy đủ)', () => {
  let pool; let repos; let env;
  beforeAll(async () => {
    const config = require('../src/config').load();
    const { createPool } = require('../src/db'); const { MySqlRepos } = require('../src/repositories/MySqlRepos');
    pool = createPool(config.db); repos = new MySqlRepos(pool);
    env = await setup({ repos });
  });
  afterAll(async () => { await pool.end(); });

  test('CHECK: CCCD sai định dạng, email sai miền bị CSDL từ chối; UNIQUE chặn trùng', async () => {
    await expect(repos.insertStudent({ studentId: 'X1', cccd: '123', fullName: 'A', academicYear: '2024' })).rejects.toThrow();
    await repos.insertStudent({ studentId: 'X1', cccd: '001099999999', fullName: 'A', academicYear: '2024' });
    await expect(repos.insertStudent({ studentId: 'X2', cccd: '001099999999', fullName: 'B', academicYear: '2024' })).rejects.toThrow();
    await expect(repos.insertAccount({ studentId: 'X1', emailAddress: 'a@gmail.com', status: 'ACTIVE', activatedAt: new Date() })).rejects.toThrow();
  });
  test('cột sinh tự động: ngày xóa = ngày gửi + 30 ngày; hạn lưu = +5 năm', async () => {
    const id = await repos.insertAccount({ studentId: 'X1', emailAddress: 'x.a24@daihocyhanoi.edu.vn', status: 'ACTIVE', activatedAt: new Date() });
    await repos.updateAccount(id, { status: 'PENDING_DELETION', noticeSentAt: new Date('2026-12-05T09:00:00Z') }); // khác ngày với luồng đầy đủ bên dưới để không bị xóa chung
    expect((await repos.getAccount(id)).scheduledDeletionDate).toBe('2027-01-04');
  });
  test('TC-13 hồ sơ chỉ đọc: trigger chặn UPDATE và DELETE', async () => {
    const batchId = await repos.insertBatch({ processType: 'CREATE', status: 'COMPLETED', sourceFilePath: '/x', uploadedBy: env.staffId, uploadedAt: new Date() });
    const rid = await repos.insertRecord({ batchId, archivedAt: new Date('2026-12-01T00:00:00Z') });
    expect((await repos.getRecord(rid)).retentionUntil).toBe('2031-12-01');
    await expect(pool.query('UPDATE work_record SET archived_at = NOW() WHERE record_id = ?', [rid])).rejects.toThrow(/chi doc/);
    await expect(pool.query('DELETE FROM work_record WHERE record_id = ?', [rid])).rejects.toThrow(/chi doc/);
  });
  test('giao dịch: lỗi giữa chừng được rollback', async () => {
    await expect(repos.transaction(async (tx) => { await tx.insertDecision({ decisionNo: 'T', issuedDate: '2026-01-01', pdfPath: '/p' }); throw new Error('boom'); })).rejects.toThrow('boom');
    const [r] = await pool.query("SELECT COUNT(*) n FROM decision WHERE decision_no = 'T'"); expect(r[0].n).toBe(0);
  });
  test('TC-14 lọc đợt và hồ sơ theo ngày: tính cả ngày đầu và ngày cuối', async () => {
    const at = new Date('2026-06-15T16:30:00Z'); // 23:30 ngày 15/06/2026 giờ Việt Nam
    const id = await repos.insertBatch({ processType: 'REVOKE', status: 'COMPLETED', sourceFilePath: '/x', uploadedBy: env.staffId, uploadedAt: at });
    await repos.insertRecord({ batchId: id, archivedAt: at });
    const count = async (from, to) => [(await repos.listBatches({ from, to })).length, (await repos.listRecords({ from, to })).length];
    expect(await count('2026-06-15', '2026-06-15')).toEqual([1, 1]);
    expect(await count('2026-06-14', '2026-06-14')).toEqual([0, 0]);
    expect(await count('2026-06-16', '2026-06-16')).toEqual([0, 0]);
  });
  test('luồng đầy đủ trên MySQL: tạo -> thu hồi -> gửi thư -> xóa đến hạn', async () => {
    await createAccounts(env, 3);
    const emails = (await emailsOf(env)).filter((e) => !e.startsWith('x.a24'));
    expect(emails).toHaveLength(3);
    const b = await startRevocation(env, emails);
    const twice = await Promise.allSettled([1, 2].map(() => env.services.revocations.requestNotices(b, env.staff))); // hai lần bấm gửi cùng lúc
    expect(twice.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(twice.find((r) => r.status === 'rejected').reason.code).toBe('E-ALREADY-SENT');
    await env.services.worker.drain();
    expect((await env.services.deletion.runDaily('2026-12-31')).succeeded).toBe(3);
    expect((await repos.getBatch(b)).status).toBe('COMPLETED');
  });
  test('TC-07 CCCD vừa được đợt khác đăng ký: chỉ dòng đó thất bại, job vẫn hoàn tất', async () => {
    const upload = async (rows) => (await env.services.imports.validate(env.staff, await xlsxFile(M01, rows), 'CREATE')).batchId;
    const cccd = '001099777777';
    const b1 = await upload([student(60, { cccd })]); const b2 = await upload([student(61, { cccd }), student(62)]);
    await env.services.imports.confirm(b1, env.staff); const { jobId } = await env.services.imports.confirm(b2, env.staff);
    await env.services.worker.drain();
    expect(await env.services.jobs.get(jobId)).toMatchObject({ status: 'DONE', total: 2, succeeded: 1, failed: 1 });
    expect((await repos.getBatch(b2)).status).toBe('COMPLETED');
  });
});
