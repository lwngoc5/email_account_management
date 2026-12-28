'use strict';
const { MockEmailSystemAdapter } = require('./MockEmailSystemAdapter');
const { EmailSystemAdapter } = require('./EmailSystemAdapter');
const { MockMailSender } = require('./MockMailSender');
const { SmtpMailSender } = require('./SmtpMailSender');
const { assertGateway } = require('./IEmailSystemGateway');

/** Chọn bản cài đặt theo EMAIL_MODE (mock | school); mã nghiệp vụ không đổi khi chuyển (QS-01). */
function createGateway(config) {
  if (config.emailMode === 'school') return assertGateway(new EmailSystemAdapter(config.school));
  return assertGateway(new MockEmailSystemAdapter());
}
function createMailSender(config) {
  if (config.emailMode === 'school' || config.smtp.host) return new SmtpMailSender(config.smtp);
  return new MockMailSender();
}
module.exports = { createGateway, createMailSender };
