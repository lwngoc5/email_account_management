'use strict';
// Kiểm thử tích hợp với MySQL 8 thật. Chỉ chạy khi đặt TEST_MYSQL=1 và đã `npm run migrate` vào một CSDL thử MỚI (hồ sơ chỉ đọc nên không xóa dữ liệu được; xóa CSDL rồi tạo lại để chạy lần nữa):
//   DB_NAME=email_mgmt_test npm run migrate && TEST_MYSQL=1 DB_NAME=email_mgmt_test npm test -- mysql
const run = process.env.TEST_MYSQL === '1' ? describe : describe.skip;
const { setup, startRevocation, createAccounts, emailsOf } = require('./helpers');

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
  test('TC-20 hồ sơ chỉ đọc: trigger chặn UPDATE và DELETE', async () => {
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
});
