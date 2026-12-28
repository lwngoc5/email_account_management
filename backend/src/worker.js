'use strict';
const cron = require('node-cron');
const config = require('./config').load();
const { createPool } = require('./db');
const { MySqlRepos } = require('./repositories/MySqlRepos');
const { createGateway, createMailSender } = require('./integration/AdapterFactory');
const { buildServices } = require('./container');
const { log } = require('./logger');
const { TIME_ZONE } = require('./util/dates');
const { runExclusive } = require('./workerRunner');

// Worker: xử lý hàng đợi job và chạy bộ lập lịch xóa tài khoản đến hạn (01:00 hằng ngày, chạy bù khi bỏ lỡ).
const repos = new MySqlRepos(createPool(config.db));
const services = buildServices({ repos, gateway: createGateway(config), mailer: createMailSender(config), config, log });
const runDeletion = (event) => services.deletion.runDaily().then((r) => log('info', { event, ...r })).catch((e) => log('error', { event: 'deletion_error', reason: e.message }));

let active = false; // chỉ worker đang giữ khóa mới chạy lịch xóa
cron.schedule(config.deletionCron, () => { if (active) runDeletion('deletion_run'); }, { timezone: TIME_ZONE }); // 01:00 giờ Việt Nam
log('info', { event: 'worker_started', emailMode: config.emailMode });
runExclusive({ repos, worker: services.worker, log, onActive: async () => { active = true; await runDeletion('deletion_catchup'); } });
