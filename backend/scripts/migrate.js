'use strict';
// Chạy các tệp migrations/NNN_*.sql theo thứ tự (bỏ qua những tệp đã chạy, ghi vào bảng schema_migrations).
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../src/config').load();

function statements(sql) {
  // mỗi câu lệnh kết thúc bằng ';' ở cuối dòng; bỏ dòng chú thích
  return sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').split(/;\s*\n/).map((s) => s.trim()).filter(Boolean);
}
(async () => {
  const conn = await mysql.createConnection({ host: config.db.host, port: config.db.port, user: config.db.user, password: config.db.password, allowPublicKeyRetrieval: config.db.allowPublicKeyRetrieval, multipleStatements: false });
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${config.db.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.query(`USE \`${config.db.database}\``);
    await conn.query('CREATE TABLE IF NOT EXISTS schema_migrations (name VARCHAR(100) PRIMARY KEY, applied_at DATETIME NOT NULL)');
    const dir = path.join(__dirname, '../migrations');
    for (const f of fs.readdirSync(dir).filter((x) => /^\d+_.*\.sql$/.test(x)).sort()) {
      const [done] = await conn.query('SELECT 1 FROM schema_migrations WHERE name = ?', [f]);
      if (done.length) { console.log('skip', f); continue; }
      let text = fs.readFileSync(path.join(dir, f), 'utf8');
      text = text.replace(/^CREATE DATABASE.*\n|^USE .*\n/gm, '');
      for (const s of statements(text)) await conn.query(s); // DDL tự commit; mỗi tệp chỉ chạy một lần nhờ schema_migrations
      await conn.query('INSERT INTO schema_migrations VALUES (?, UTC_TIMESTAMP())', [f]);
      console.log('applied', f);
    }
  } finally { await conn.end(); }
})().catch((e) => { console.error(e.message); process.exit(1); });
