'use strict';
// Tạo tài khoản cán bộ: ADMIN_EMAIL=... ADMIN_PASSWORD=... ADMIN_NAME="..." npm run seed:admin
const bcrypt = require('bcryptjs');
const config = require('../src/config').load();
const { createPool } = require('../src/db');
const { MySqlRepos } = require('../src/repositories/MySqlRepos');
(async () => {
  const email = (process.env.ADMIN_EMAIL || '').toLowerCase(); const pw = process.env.ADMIN_PASSWORD;
  if (!email || !pw || pw.length < 8) { console.error('Cần ADMIN_EMAIL và ADMIN_PASSWORD (từ 8 ký tự)'); process.exit(1); }
  const pool = createPool(config.db); const repos = new MySqlRepos(pool);
  if (await repos.findStaffByEmail(email)) console.log('Cán bộ đã tồn tại:', email);
  else { await repos.createStaff({ email, passwordHash: await bcrypt.hash(pw, 10), fullName: process.env.ADMIN_NAME || 'Cán bộ P.CNTT&TT' }); console.log('Đã tạo cán bộ:', email); }
  await pool.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
