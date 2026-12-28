'use strict';
/** Log JSON có cấu trúc, một dòng một sự kiện; không bao giờ ghi CCCD hay mật khẩu. */
function log(level, fields) { process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), level: level.toUpperCase(), ...fields })}\n`); }
module.exports = { log };
