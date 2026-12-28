'use strict';
const { setup, M01, M02, student, xlsxFile, createAccounts, emailsOf, startRevocation, pdf } = require('./helpers');

describe('kiểm tra độ dài và tệp rỗng (FR-02)', () => {
  test('TC-05 dữ liệu dài hơn cột CSDL bị báo lỗi ở đúng dòng, đúng cột', async () => {
    const env = await setup();
    const long = student(2); long[1] = 'M'.repeat(21); long[2] = 'A'.repeat(101); long[4] = '2'.repeat(21);
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M01, [student(1), long]), 'CREATE');
    expect(p.errorCount).toBe(1);
    expect(p.rows[1].errorDetails.map((e) => e.column || e.columnName)).toEqual(['Mã sinh viên', 'Họ và tên', 'Niên khóa']);
    expect(p.rows[1].studentId).toHaveLength(20);
  });
  test('TC-05 biên: đúng 20 ký tự mã sinh viên được nhận', async () => {
    const env = await setup(); const r = student(1); r[1] = 'M'.repeat(20);
    expect((await env.services.imports.validate(env.staff, await xlsxFile(M01, [r]), 'CREATE')).errorCount).toBe(0);
  });
  test('email quá 100 ký tự bị báo lỗi', async () => {
    const env = await setup();
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M02, [[1, '', '', `${'a'.repeat(90)}@daihocyhanoi.edu.vn`]]), 'REVOKE');
    expect(p.rows[0].errors[0]).toMatch(/tối đa 100/);
  });
  test('TC-03 tệp chỉ có dòng tiêu đề bị từ chối, không tạo đợt', async () => {
    const env = await setup();
    for (const [h, t] of [[M01, 'CREATE'], [M02, 'REVOKE']]) await expect(env.services.imports.validate(env.staff, await xlsxFile(h, []), t)).rejects.toMatchObject({ code: 'E-ROW', status: 422 });
    expect(env.repos.s.batches).toHaveLength(0);
  });
  test('TC-08 số Quyết định quá 50 ký tự hoặc ngày ký không tồn tại bị từ chối', async () => {
    const env = await setup();
    await expect(env.services.imports.validate(env.staff, await xlsxFile(M02, [[1, '', '', 'a@daihocyhanoi.edu.vn']]), 'PRESERVE', pdf(), '1/QĐ', '2026-02-30')).rejects.toMatchObject({ code: 'E-DECISION' });
    await expect(env.services.imports.validate(env.staff, await xlsxFile(M02, [[1, '', '', 'a@daihocyhanoi.edu.vn']]), 'PRESERVE', pdf(), 'Q'.repeat(51), '2026-12-01')).rejects.toMatchObject({ code: 'E-DECISION' });
  });
});

describe('khôi phục job khi worker dừng đột ngột', () => {
  async function interrupted(env, n) {
    const p = await env.services.imports.validate(env.staff, await xlsxFile(M01, Array.from({ length: n }, (_, i) => student(i + 1))), 'CREATE');
    const { jobId } = await env.services.imports.confirm(p.batchId, env.staff);
    return { batchId: p.batchId, jobId };
  }
  test('job đang RUNNING được đưa lại hàng đợi, các dòng đã xong không chạy lại', async () => {
    const env = await setup(); const { batchId, jobId } = await interrupted(env, 4);
    const finish = env.services.accounts._finishRow.bind(env.services.accounts); let done = 0;
    env.services.accounts._finishRow = (...a) => { if (done === 2) return new Promise(() => {}); done += 1; return finish(...a); }; // "chết" sau 2 dòng, ngay khi vừa tạo tài khoản dòng 3
    env.services.worker.runOnce(); await new Promise((r) => setTimeout(r, 100));
    expect((await env.repos.getJob(jobId)).status).toBe('RUNNING');
    expect(await emailsOf(env)).toHaveLength(3);
    env.services.accounts._finishRow = finish;
    expect(await env.services.worker.recover()).toEqual({ requeued: 1, closed: 0 });
    await env.services.worker.drain();
    expect(await env.repos.getJob(jobId)).toMatchObject({ status: 'DONE', succeeded: 4, failed: 0 });
    expect(new Set(await emailsOf(env)).size).toBe(4);
    const rec = await env.repos.findRecordByBatch(batchId);
    expect(await env.repos.listDetails(rec.recordId)).toHaveLength(4);
  });
  test('gửi PL.01 bị ngắt: chạy tiếp, thư đã gửi không gửi lần hai', async () => {
    const env = await setup(); await createAccounts(env, 3);
    const b = await startRevocation(env, await emailsOf(env));
    const { jobId } = await env.services.revocations.requestNotices(b, env.staff);
    const send = env.mailer.send.bind(env.mailer); let n = 0;
    env.mailer.send = (m) => { if (n === 1) return new Promise(() => {}); n += 1; return send(m); };
    env.services.worker.runOnce(); await new Promise((r) => setTimeout(r, 100));
    env.mailer.send = send;
    await env.services.worker.recover(); await env.services.worker.drain();
    expect((await env.repos.getJob(jobId)).status).toBe('DONE');
    expect(env.mailer.sent.map((m) => m.to).sort()).toEqual(await emailsOf(env));
  });
  test('job xóa bị ngắt được đóng lại, không vào hàng đợi', async () => {
    const env = await setup(); const id = await env.repos.insertJob({ jobType: 'DELETE_ACCOUNTS', total: 1, status: 'RUNNING' });
    expect(await env.services.worker.recover()).toEqual({ requeued: 0, closed: 1 });
    expect((await env.repos.getJob(id)).status).toBe('FAILED');
  });
});

describe('chỉ một worker hoạt động tại một thời điểm (workerRunner)', () => {
  test('worker thứ hai chờ, chỉ tiếp quản khi khóa được nhả', async () => {
    const { runExclusive } = require('../src/workerRunner');
    let holder = null;
    const make = (name) => { const w = { busy: false, calls: [], recover: async () => w.calls.push('recover'), start: () => w.calls.push('start'), stop: () => {} };
      const repos = { acquireWorkerLock: async () => { if (holder) return null; holder = name; return { alive: async () => holder === name, release: () => { if (holder === name) holder = null; } }; } };
      return { w, repos }; };
    const a = make('a'); const b = make('b'); const signal = { stopped: false };
    runExclusive({ repos: a.repos, worker: a.w, retryMs: 300, checkMs: 5, signal });
    await new Promise((r) => setTimeout(r, 10));
    runExclusive({ repos: b.repos, worker: b.w, retryMs: 20, checkMs: 20, signal });
    await new Promise((r) => setTimeout(r, 60));
    expect(a.w.calls).toEqual(['recover', 'start']); expect(b.w.calls).toEqual([]);
    holder = null; // worker a "chết", MySQL nhả khóa
    await new Promise((r) => setTimeout(r, 80));
    expect(b.w.calls).toEqual(['recover', 'start']);
    signal.stopped = true; await new Promise((r) => setTimeout(r, 400));
  });
});
