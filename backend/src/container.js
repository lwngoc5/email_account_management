'use strict';
const { AuthService } = require('./services/AuthService');
const { ImportService } = require('./services/ImportService');
const { AccountService } = require('./services/AccountService');
const { NotificationService } = require('./services/NotificationService');
const { RevocationService } = require('./services/RevocationService');
const { DeletionScheduler } = require('./services/DeletionScheduler');
const { WorkRecordService } = require('./services/WorkRecordService');
const { JobService, JobWorker } = require('./services/JobService');
const { DashboardService } = require('./services/DashboardService');

/** Composition root: nối các phụ thuộc (repos, gateway, mailer) vào Service qua constructor (DIP). */
function buildServices({ repos, gateway, mailer, config, clock = () => new Date(), log = () => {} }) {
  const workRecords = new WorkRecordService({ repos, clock });
  const auth = new AuthService({ repos });
  const imports = new ImportService({ repos, config, clock });
  const accounts = new AccountService({ repos, gateway, workRecords, clock, log });
  const notifications = new NotificationService({ repos, mailer, workRecords, clock, log });
  const revocations = new RevocationService({ repos });
  const deletion = new DeletionScheduler({ repos, gateway, workRecords, clock, log });
  const jobs = new JobService({ repos, accounts, notifications, deletion, log, clock });
  const dashboard = new DashboardService({ repos, clock });
  const worker = new JobWorker({ repos, jobs, pollMs: config.workerPollMs, log });
  return { auth, dashboard, imports, accounts, notifications, revocations, deletion, workRecords, jobs, worker, repos, config };
}
module.exports = { buildServices };
