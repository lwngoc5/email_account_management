'use strict';
const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { createUpload } = require('../middleware/upload');

/** Bảng định tuyến theo hợp đồng REST của báo cáo (mục 3.2.2). */
function routes(services, c) {
  const r = express.Router();
  r.get('/health', (req, res) => res.json({ status: 'ok' }));
  r.post('/auth/login', c.login);
  const guard = requireAuth(services.repos);
  r.post('/auth/logout', c.logout);
  r.get('/auth/me', guard, c.me);

  r.get('/dashboard', guard, c.dashboard);
  r.get('/templates/:type', guard, c.template);
  r.post('/imports', guard, createUpload(services.config), c.upload);
  r.get('/imports/:batchId', guard, c.preview);
  r.post('/imports/:batchId/confirm', guard, c.confirm);

  r.get('/revocations', guard, c.revocations);
  r.get('/revocations/:batchId', guard, c.revocation);
  r.post('/revocations/:batchId/notifications', guard, c.sendNotices);
  r.post('/revocations/:batchId/notifications/retry', guard, c.retryNotices);

  r.get('/jobs/:jobId', guard, c.job);
  r.get('/accounts', guard, c.accounts);
  r.get('/accounts/:emailId', guard, c.account);

  r.get('/work-records', guard, c.records);
  r.get('/work-records/:recordId', guard, c.record);
  r.get('/work-records/:recordId/export', guard, c.exportRecord);
  r.get('/work-records/:recordId/decision', guard, c.decision);
  return r;
}
module.exports = { routes };
