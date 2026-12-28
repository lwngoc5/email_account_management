'use strict';
// Chạy thử toàn bộ hệ thống KHÔNG cần MySQL: dữ liệu nằm trong bộ nhớ, hệ thống email và SMTP là bản giả lập.
//   npm run dev:memory   ->  http://localhost:8080  (đăng nhập: canbo@daihocyhanoi.edu.vn / Passw0rd!)
const config = { ...require('../src/config').load(), emailMode: 'mock', workerPollMs: 500 };
const { MemoryRepos } = require('../src/repositories/MemoryRepos');
const { MockEmailSystemAdapter } = require('../src/integration/MockEmailSystemAdapter');
const { MockMailSender } = require('../src/integration/MockMailSender');
const { buildServices } = require('../src/container');
const { createApp } = require('../src/app');
const { log } = require('../src/logger');
(async () => {
  const repos = new MemoryRepos();
  const services = buildServices({ repos, gateway: new MockEmailSystemAdapter(), mailer: new MockMailSender(), config, log });
  await repos.createStaff({ email: 'canbo@daihocyhanoi.edu.vn', passwordHash: await services.auth.hash('Passw0rd!'), fullName: 'Cán bộ Demo' });
  services.worker.start();
  createApp(services, { log }).listen(config.port, () => log('info', { event: 'dev_memory_started', url: `http://localhost:${config.port}` }));
})();
