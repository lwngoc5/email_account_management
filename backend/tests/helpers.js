'use strict';
const os = require('os');
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { MemoryRepos } = require('../src/repositories/MemoryRepos');
const { MockEmailSystemAdapter } = require('../src/integration/MockEmailSystemAdapter');
const { MockMailSender } = require('../src/integration/MockMailSender');
const { buildServices } = require('../src/container');
const { createApp } = require('../src/app');
const config = require('../src/config');

async function makeXlsx(headers, rows) {
  const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet('S');
  ws.addRow(headers); rows.forEach((r) => ws.addRow(r));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
const M01 = ['STT', 'Mã sinh viên', 'Họ và tên', 'CCCD', 'Niên khóa', 'Số điện thoại'];
const M02 = ['STT', 'Mã sinh viên', 'Họ và tên', 'Email'];
const student = (i, over = {}) => [i, `2024${String(i).padStart(4, '0')}`, over.name || `Nguyễn Văn Sv${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i % 26]}`, over.cccd || `001099${String(i).padStart(6, "0")}`, '2024-2030', '0900000000'];

async function setup(opts = {}) {
  const repos = opts.repos || new MemoryRepos();
  const gateway = new MockEmailSystemAdapter();
  const mailer = new MockMailSender();
  const cfg = { ...config.load({}), fileStoragePath: fs.mkdtempSync(path.join(os.tmpdir(), 'eam-')), maxUploadBytes: opts.maxUploadBytes || 1024 * 1024 };
  const clock = { now: new Date('2026-12-01T09:00:00Z') };
  const services = buildServices({ repos, gateway, mailer, config: cfg, clock: () => new Date(clock.now) });
  const hash = await services.auth.hash('Passw0rd!');
  const staffId = await repos.createStaff({ email: 'canbo@daihocyhanoi.edu.vn', passwordHash: hash, fullName: 'Cán bộ Thử' });
  const app = createApp(services);
  return { repos, gateway, mailer, cfg, clock, services, app, staff: { staffId }, staffId };
}
async function loginAgent(app) {
  const request = require('supertest');
  const agent = request.agent(app);
  await agent.post('/api/v1/auth/login').send({ email: 'canbo@daihocyhanoi.edu.vn', password: 'Passw0rd!' }).expect(200);
  return agent;
}
const pdf = () => ({ originalname: 'QD.pdf', buffer: Buffer.from('%PDF-1.4 test'), size: 13 });
const xlsxFile = async (headers, rows, name = 'ds.xlsx') => { const buffer = await makeXlsx(headers, rows); return { originalname: name, buffer, size: buffer.length }; };

/** Tải, xác nhận và chạy hết job tạo tài khoản cho n sinh viên; trả batchId. */
async function createAccounts(env, n, rowsOverride) {
  const rows = rowsOverride || Array.from({ length: n }, (_, i) => student(i + 1));
  const p = await env.services.imports.validate(env.staff, await xlsxFile(M01, rows), 'CREATE');
  if (p.errorCount) throw new Error('preview lỗi ' + JSON.stringify(p.rows.filter((r) => r.errors.length)));
  await env.services.imports.confirm(p.batchId, env.staff);
  await env.services.worker.drain();
  return p.batchId;
}
async function emailsOf(env) { return (await env.repos.searchAccounts({})).map((a) => a.emailAddress).sort(); }
async function startRevocation(env, emails, decision) {
  const rows = emails.map((e, i) => [i + 1, '', '', e]);
  const p = await env.services.imports.validate(env.staff, await xlsxFile(M02, rows), 'REVOKE', decision);
  if (p.errorCount) throw new Error('preview lỗi ' + JSON.stringify(p.rows));
  await env.services.imports.confirm(p.batchId, env.staff);
  return p.batchId;
}
module.exports = { setup, loginAgent, makeXlsx, M01, M02, student, pdf, xlsxFile, createAccounts, emailsOf, startRevocation };
