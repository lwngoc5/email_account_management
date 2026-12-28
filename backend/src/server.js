'use strict';
const config = require('./config').load();
const { createPool } = require('./db');
const { MySqlRepos } = require('./repositories/MySqlRepos');
const { createGateway, createMailSender } = require('./integration/AdapterFactory');
const { buildServices } = require('./container');
const { createApp } = require('./app');
const { log } = require('./logger');
const { runExclusive } = require('./workerRunner');

const repos = new MySqlRepos(createPool(config.db));
const services = buildServices({ repos, gateway: createGateway(config), mailer: createMailSender(config), config, log });
createApp(services, { log, secureCookies: process.env.COOKIE_SECURE === 'true' }).listen(config.port, () => log('info', { event: 'api_started', port: config.port, emailMode: config.emailMode }));
if (process.env.RUN_WORKER_INLINE === 'true') runExclusive({ repos, worker: services.worker, log });
