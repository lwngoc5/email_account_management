'use strict';
const { AppError } = require('../errors');
const { writeTemplate } = require('../util/excel');
const { isValidDay } = require('../util/dates');

const toId = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new AppError('E-NOT-FOUND'); return n; };
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).catch(next);
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const dayOf = (v) => { if (!v) return undefined; if (!isValidDay(v)) throw new AppError('E-ROW', 'Ngày lọc không hợp lệ. Hãy chọn lại ngày theo định dạng năm-tháng-ngày.'); return v; };
const textOf = (v) => (typeof v === 'string' && v ? v : undefined); // bỏ qua tham số dạng mảng hoặc đối tượng
const filterOf = (q) => ({ status: textOf(q.status), from: dayOf(q.from), to: dayOf(q.to), type: textOf(q.type) });

/** Controller chỉ nhận yêu cầu, gọi Service và trả phản hồi; không chứa quy tắc nghiệp vụ. */
function controllers(s) {
  return {
    login: wrap(async (req, res) => {
      const staff = await s.auth.login(req.body && req.body.email, req.body && req.body.password, req.ip);
      await new Promise((ok, no) => req.session.regenerate((e) => (e ? no(e) : ok())));
      req.session.staffId = staff.staffId;
      res.json(staff);
    }),
    logout: wrap(async (req, res) => { await new Promise((ok) => req.session.destroy(ok)); res.status(204).end(); }),
    me: wrap(async (req, res) => res.json({ staffId: req.staff.staffId, email: req.staff.email, fullName: req.staff.fullName })),

    dashboard: wrap(async (req, res) => res.json(await s.dashboard.summary())),

    template: wrap(async (req, res) => {
      if (!['CREATE', 'PRESERVE', 'REVOKE'].includes(req.params.type)) throw new AppError('E-TEMPLATE');
      res.set('Content-Type', XLSX).set('Content-Disposition', `attachment; filename="${req.params.type === 'CREATE' ? 'M.01' : 'M.02'}.xlsx"`).send(await writeTemplate(req.params.type));
    }),
    upload: wrap(async (req, res) => {
      const f = (req.files && req.files.file && req.files.file[0]) || null; const d = (req.files && req.files.decision && req.files.decision[0]) || null;
      const b = req.body || {};
      res.status(201).json(await s.imports.validate(req.staff, f, b.type, d, b.decisionNo, b.decisionDate, req.ip));
    }),
    preview: wrap(async (req, res) => res.json(await s.imports.preview(toId(req.params.batchId), { page: Number(req.query.page) || 1, onlyErrors: req.query.onlyErrors === 'true' }))),
    confirm: wrap(async (req, res) => { const out = await s.imports.confirm(toId(req.params.batchId), req.staff, req.ip); res.status(out.jobId ? 202 : 200).json(out); }),

    revocations: wrap(async (req, res) => res.json(await s.revocations.list(filterOf(req.query)))),
    revocation: wrap(async (req, res) => res.json(await s.revocations.detail(toId(req.params.batchId)))),
    sendNotices: wrap(async (req, res) => res.status(202).json(await s.revocations.requestNotices(toId(req.params.batchId), req.staff, req.ip))),
    retryNotices: wrap(async (req, res) => res.status(202).json(await s.revocations.retryFailed(toId(req.params.batchId), req.staff, req.ip))),

    job: wrap(async (req, res) => res.json(await s.jobs.get(toId(req.params.jobId)))),

    accounts: wrap(async (req, res) => res.json(await s.accounts.search({ q: textOf(req.query.q), status: textOf(req.query.status) }))),
    account: wrap(async (req, res) => res.json(await s.accounts.detail(toId(req.params.emailId)))),

    records: wrap(async (req, res) => res.json(await s.workRecords.list(filterOf(req.query)))),
    record: wrap(async (req, res) => res.json(await s.workRecords.get(toId(req.params.recordId)))),
    exportRecord: wrap(async (req, res) => {
      const buf = await s.workRecords.export(toId(req.params.recordId));
      res.set('Content-Type', XLSX).set('Content-Disposition', `attachment; filename="ho-so-${req.params.recordId}.xlsx"`).send(buf);
    }),
    decision: wrap(async (req, res) => {
      const f = await s.workRecords.decisionFile(toId(req.params.recordId));
      res.set('Content-Type', 'application/pdf').set('Content-Disposition', `attachment; filename="${f.name}"`).send(f.buffer);
    }),
  };
}
module.exports = { controllers };
