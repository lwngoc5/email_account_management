'use strict';
const request = require('supertest');
const bcrypt = require('bcryptjs');
const { setup, loginAgent, makeXlsx, M01, M02, student, createAccounts, emailsOf } = require('./helpers');
const { EmailSystemAdapter } = require('../src/integration/EmailSystemAdapter');
const { MockEmailSystemAdapter } = require('../src/integration/MockEmailSystemAdapter');
const { assertGateway } = require('../src/integration/IEmailSystemGateway');
const { createGateway } = require('../src/integration/AdapterFactory');

const API = '/api/v1';
describe('xác thực và phân quyền (SR-F01, QS-05)', () => {
  test('TC-01 đăng nhập sai: thông báo chung, ghi LOGIN_FAILED; đúng: LOGIN_SUCCESS', async () => {
    const env = await setup();
    const bad = await request(env.app).post(`${API}/auth/login`).send({ email: 'canbo@daihocyhanoi.edu.vn', password: 'sai' }).expect(401);
    const unknown = await request(env.app).post(`${API}/auth/login`).send({ email: 'khong.co@x.vn', password: 'sai' }).expect(401);
    expect(bad.body.error.code).toBe('E-AUTH'); expect(bad.body.error.message).toBe(unknown.body.error.message);
    await request(env.app).post(`${API}/auth/login`).send({}).expect(401);
    await loginAgent(env.app);
    expect(env.repos.s.audit.map((a) => a.action)).toEqual(['LOGIN_FAILED', 'LOGIN_FAILED', 'LOGIN_SUCCESS']);
  });
  test('TC-17 chưa đăng nhập: 401 và không trả dữ liệu; sau khi đăng xuất cũng vậy', async () => {
    const env = await setup();
    for (const [m, u] of [['get', '/accounts'], ['get', '/work-records'], ['get', '/revocations'], ['post', '/imports'], ['get', '/jobs/1'], ['get', '/auth/me']]) {
      const r = await request(env.app)[m](API + u); expect(r.status).toBe(401); expect(r.body.error.code).toBe('E-SESSION'); expect(r.body.rows).toBeUndefined();
    }
    const agent = await loginAgent(env.app);
    await agent.get(`${API}/auth/me`).expect(200);
    await agent.post(`${API}/auth/logout`).expect(204);
    await agent.get(`${API}/accounts`).expect(401);
  });
  test('TC-01 cán bộ bị khóa quyền: 403 E-FORBIDDEN', async () => {
    const env = await setup(); const agent = await loginAgent(env.app);
    env.repos.s.staff[0].isActive = false;
    const r = await agent.get(`${API}/accounts`).expect(403); expect(r.body.error.code).toBe('E-FORBIDDEN');
  });
  test('TC-17 mật khẩu được băm, không lưu bản gốc', async () => {
    const env = await setup();
    expect(env.repos.s.staff[0].passwordHash).not.toContain('Passw0rd!'); expect(await bcrypt.compare('Passw0rd!', env.repos.s.staff[0].passwordHash)).toBe(true);
  });
});

describe('luồng 3 bước qua REST', () => {
  test('tải lên -> xem trước -> xác nhận -> job -> hồ sơ', async () => {
    const env = await setup(); const agent = await loginAgent(env.app);
    const buf = await makeXlsx(M01, [student(1), student(2), student(3, { cccd: '1' })]);
    const up = await agent.post(`${API}/imports`).field('type', 'CREATE').attach('file', buf, 'ds.xlsx').expect(201);
    expect(up.body).toMatchObject({ status: 'VALIDATED', total: 3, valid: 2, errorCount: 1 });
    expect(up.body.rows[2].errors[0]).toMatch(/CCCD/);
    await agent.post(`${API}/imports/${up.body.batchId}/confirm`).expect(422);
    const ok = await agent.post(`${API}/imports`).field('type', 'CREATE').attach('file', await makeXlsx(M01, [student(1), student(2)]), 'ds.xlsx').expect(201);
    const pv = await agent.get(`${API}/imports/${ok.body.batchId}?onlyErrors=true`).expect(200); expect(pv.body.rows).toHaveLength(0);
    const cf = await agent.post(`${API}/imports/${ok.body.batchId}/confirm`).expect(202);
    await agent.post(`${API}/imports/${ok.body.batchId}/confirm`).expect(409);
    await env.services.worker.drain();
    const job = await agent.get(`${API}/jobs/${cf.body.jobId}`).expect(200);
    expect(job.body).toMatchObject({ status: 'DONE', total: 2, succeeded: 2, failed: 0 });
    const recs = await agent.get(`${API}/work-records?type=CREATE`).expect(200); expect(recs.body).toHaveLength(1);
    const ex = await agent.get(`${API}/work-records/${recs.body[0].recordId}/export`).expect(200);
    expect(ex.headers['content-type']).toMatch(/spreadsheetml/);
    expect((await agent.get(`${API}/accounts?status=ACTIVE`).expect(200)).body).toHaveLength(2);
    await agent.get(`${API}/imports/9999`).expect(404); await agent.get(`${API}/jobs/abc`).expect(404);
  });
  test('lỗi tệp: 400 E-FILE-FORMAT, 413 E-FILE-SIZE, 422 E-COLUMN, 400 E-DECISION', async () => {
    const env = await setup({ maxUploadBytes: 20000 }); const agent = await loginAgent(env.app);
    expect((await agent.post(`${API}/imports`).field('type', 'CREATE').attach('file', Buffer.from('a,b'), 'ds.csv').expect(400)).body.error.code).toBe('E-FILE-FORMAT');
    expect((await agent.post(`${API}/imports`).field('type', 'CREATE').attach('file', Buffer.alloc(30000), 'big.xlsx').expect(413)).body.error.code).toBe('E-FILE-SIZE');
    const noCol = await makeXlsx(['STT', 'Họ và tên'], [[1, 'a']]);
    expect((await agent.post(`${API}/imports`).field('type', 'CREATE').attach('file', noCol, 'x.xlsx').expect(422)).body.error.code).toBe('E-COLUMN');
    await createAccounts(env, 1); const [a] = await emailsOf(env);
    const m02 = await makeXlsx(M02, [[1, '', '', a]]);
    expect((await agent.post(`${API}/imports`).field('type', 'PRESERVE').attach('file', m02, 'x.xlsx').expect(400)).body.error.code).toBe('E-DECISION');
    await agent.post(`${API}/imports`).field('type', 'PRESERVE').field('decisionNo', '1/QĐ').field('decisionDate', '2026-11-20').attach('file', m02, 'x.xlsx').attach('decision', Buffer.from('%PDF-1.4 x'), 'qd.pdf').expect(201);
  });
  test('TC-09, TC-10 thu hồi qua REST: gửi thông báo 202, gửi lần hai 409, danh sách và chi tiết', async () => {
    const env = await setup(); const agent = await loginAgent(env.app);
    await createAccounts(env, 2); const emails = await emailsOf(env);
    const up = await agent.post(`${API}/imports`).field('type', 'REVOKE').attach('file', await makeXlsx(M02, emails.map((e, i) => [i + 1, '', '', e])), 'x.xlsx').expect(201);
    const cf = await agent.post(`${API}/imports/${up.body.batchId}/confirm`).expect(200); expect(cf.body.status).toBe('NOTICE_PENDING');
    const s = await agent.post(`${API}/revocations/${up.body.batchId}/notifications`).expect(202); expect(s.body).toMatchObject({ status: 'QUEUED', total: 2 });
    await agent.post(`${API}/revocations/${up.body.batchId}/notifications`).expect(409);
    await env.services.worker.drain();
    const d = await agent.get(`${API}/revocations/${up.body.batchId}`).expect(200);
    expect(d.body.items.every((i) => i.noticeStatus === 'SENT' && i.scheduledDeletionDate === '2026-12-31')).toBe(true);
    expect((await agent.get(`${API}/revocations?status=NOTICE_SENT`).expect(200)).body).toHaveLength(1);
    await agent.post(`${API}/revocations/${up.body.batchId}/notifications/retry`).expect(404);
    await agent.get(`${API}/revocations/9999`).expect(404);
    expect((await agent.get(`${API}/templates/CREATE`).expect(200)).headers['content-type']).toMatch(/spreadsheetml/);
  });
});

describe('hợp đồng IEmailSystemGateway (QS-07)', () => {
  // Cùng một bộ kiểm thử hợp đồng chạy cho cả bản giả lập và adapter thật (dùng fetch giả).
  function fakeSchool() {
    const accounts = new Set();
    const fetchImpl = async (url, { method }) => {
      const email = decodeURIComponent(url.split('/accounts/')[1].split('/')[0]);
      if (url.includes('/preserve')) return { status: accounts.has(email) ? 200 : 404 };
      if (method === 'PUT') { accounts.add(email); return { status: 201 }; }
      if (method === 'DELETE') { const had = accounts.delete(email); return { status: had ? 204 : 404 }; }
      return { status: accounts.has(email) ? 200 : 404 };
    };
    return new EmailSystemAdapter({ apiUrl: 'https://mail.example/api', apiToken: 't', fetchImpl });
  }
  describe.each([['MockEmailSystemAdapter', () => new MockEmailSystemAdapter()], ['EmailSystemAdapter', fakeSchool]])('%s', (name, make) => {
    test('tạo, kiểm tra tồn tại, bảo lưu, xóa; các thao tác lặp lại là lũy đẳng', async () => {
      const g = assertGateway(make()); const e = 'a.nv24@daihocyhanoi.edu.vn';
      await g.createAccount({ email: e, fullName: 'A', studentId: '1' }); await g.createAccount({ email: e, fullName: 'A', studentId: '1' });
      expect(await g.exists(e)).toBe(true);
      await g.preserveAccount(e);
      await g.deleteAccount(e); await g.deleteAccount(e);
      expect(await g.exists(e)).toBe(false);
    });
  });
  test('adapter thật báo E-EMAIL-SYSTEM khi mất kết nối hoặc trả lỗi 5xx', async () => {
    const down = new EmailSystemAdapter({ apiUrl: 'https://x', apiToken: 't', fetchImpl: async () => { throw new Error('ECONNREFUSED'); } });
    await expect(down.createAccount({ email: 'a@b', fullName: 'A', studentId: '1' })).rejects.toMatchObject({ code: 'E-EMAIL-SYSTEM' });
    const err5 = new EmailSystemAdapter({ apiUrl: 'https://x', apiToken: 't', fetchImpl: async () => ({ status: 500 }) });
    await expect(err5.deleteAccount('a@b')).rejects.toMatchObject({ code: 'E-EMAIL-SYSTEM' });
  });
  test('đổi EMAIL_MODE không đổi mã Service (QS-07)', () => {
    expect(createGateway({ emailMode: 'mock' })).toBeInstanceOf(MockEmailSystemAdapter);
    expect(createGateway({ emailMode: 'school', school: { apiUrl: 'https://x', apiToken: 't' } })).toBeInstanceOf(EmailSystemAdapter);
    expect(() => createGateway({ emailMode: 'school', school: { apiUrl: '' } })).toThrow(/SCHOOL_API_URL/);
  });
});
