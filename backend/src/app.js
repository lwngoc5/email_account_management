'use strict';
const path = require('path');
const fs = require('fs');
const express = require('express');
const session = require('express-session');
const { controllers } = require('./controllers');
const { routes } = require('./routes');
const { errorHandler } = require('./middleware/errorHandler');
const { AppError } = require('./errors');

function createApp(services, { log = () => {}, secureCookies = false } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '100kb' }));
  app.use(session({ name: 'eam.sid', secret: services.config.sessionSecret, resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: 'lax', secure: secureCookies, maxAge: 8 * 3600 * 1000 } }));
  app.use('/api/v1', routes(services, controllers(services)));
  app.use('/api', (req, res, next) => next(new AppError('E-NOT-FOUND', 'Không có API này.')));
  const dist = path.resolve(__dirname, '../../frontend/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/^(?!\/api\/).*/, (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
  app.use(errorHandler(log));
  return app;
}
module.exports = { createApp };
