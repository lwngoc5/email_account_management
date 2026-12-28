'use strict';
class MockMailSender {
  constructor() { this.sent = []; this.failFor = new Set(); }
  async send({ to, subject, text }) {
    if (this.failFor.has(to)) throw new Error('smtp_error');
    this.sent.push({ to, subject, text });
  }
}
module.exports = { MockMailSender };
