'use strict';
const mysql = require('mysql2/promise');
function createPool(cfg) {
  const pool = mysql.createPool({ ...cfg, waitForConnections: true, connectionLimit: 10, timezone: '+07:00', dateStrings: ['DATE'], charset: 'utf8mb4' });
  // Phiên MySQL dùng giờ Việt Nam để NOW() và cột sinh tự động (ngày xóa, hạn lưu) tính theo ngày Việt Nam.
  pool.pool.on('connection', (conn) => conn.query("SET time_zone = '+07:00'"));
  return pool;
}
module.exports = { createPool };
