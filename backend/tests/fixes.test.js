'use strict';
const request = require('supertest');
const { setup, loginAgent, M02, xlsxFile, createAccounts, emailsOf, startRevocation } = require('./helpers');
const { computeDeletionDate, computeRetentionUntil, ymd } = require('../src/util/dates');

const API = '/api/v1';
describe('ngày nghiệp vụ tính theo giờ Việt Nam (UTC+07:00)', () => {
  test('gửi PL.01 lúc 06:00 sáng 17/12 giờ VN -> ngày xóa 16/01 (đủ 30 ngày theo lịch VN)', () => {
    const sent = new Date('2026-12-16T23:00:00Z'); // = 06:00 17/12/2026 giờ VN
    expect(ymd(sent)).toBe('2026-12-17');
    expect(computeDeletionDate(sent)).toBe('2027-01-16');
  });
  test('gửi lúc 23:30 giờ VN vẫn tính là ngày đó', () => { expect(computeDeletionDate(new Date('2026-12-17T16:30:00Z'))).toBe('2027-01-16'); });
  test('hạn lưu 5 năm theo ngày VN, kể cả ngày 29/02', () => {
    expect(computeRetentionUntil(new Date('2026-12-16T23:00:00Z'))).toBe('2031-12-17');
    expect(computeRetentionUntil(new Date('2028-02-29T03:00:00Z'))).toBe('2033-03-01');
  });
  test('tài khoản không bị xóa trước khi đủ 30 ngày theo giờ VN', async () => {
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
  test('job DELETE_ACCOUNTS do bộ lập lịch tạo ở trạng thái RUNNING, worker không lấy lại', async () => {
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
  test('tệp .xls bị từ chối kèm hướng dẫn lưu lại thành .xlsx', async () => {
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
