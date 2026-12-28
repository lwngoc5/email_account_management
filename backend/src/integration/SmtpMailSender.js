'use strict';
const nodemailer = require('nodemailer');
class SmtpMailSender {
  constructor({ host, port, user, pass, from }) {
    this.from = from;
    this.tx = nodemailer.createTransport({ host, port, secure: port === 465, auth: user ? { user, pass } : undefined });
  }
  async send({ to, subject, text }) { await this.tx.sendMail({ from: this.from, to, subject, text }); }
}
module.exports = { SmtpMailSender };
