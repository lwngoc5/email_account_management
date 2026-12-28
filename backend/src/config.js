'use strict';
const path = require('path');

// Quy tắc nghiệp vụ đặt thành hằng số có tên, chỉ định nghĩa một nơi (DRY).
const NOTICE_TO_DELETION_DAYS = 30; // SR-F04
const RETENTION_YEARS = 5; // DR-04
const EMAIL_DOMAIN = '@daihocyhanoi.edu.vn';
// Thông tin hỗ trợ của P.CNTT&TT theo quy trình QT.09, in trong thư PL.01.
const SUPPORT_CONTACT = 'Phòng 320, tầng 3, nhà A1; điện thoại 024 38523798, máy lẻ 3198; email support@hmu.edu.vn';

function load(env = process.env) {
  return {
    port: Number(env.PORT || 8080),
    emailMode: env.EMAIL_MODE || 'mock', // mock | school
    sessionSecret: env.SESSION_SECRET || 'dev-only-secret-change-me',
    maxUploadBytes: Number(env.MAX_UPLOAD_BYTES || 5 * 1024 * 1024),
    fileStoragePath: env.FILE_STORAGE_PATH || path.join(process.cwd(), 'storage'),
    previewPageSize: 50,
    db: {
      host: env.DB_HOST || 'localhost',
      port: Number(env.DB_PORT || 3306),
      user: env.DB_USER || 'root',
      password: env.DB_PASSWORD || '',
      database: env.DB_NAME || 'email_mgmt',
      // MySQL 8 mặc định xác thực caching_sha2_password; khi kết nối không có TLS phải cho phép lấy khóa công khai của máy chủ.
      // Chỉ bật trong mạng nội bộ tin cậy (docker compose, CI, máy cá nhân).
      allowPublicKeyRetrieval: env.DB_ALLOW_PUBLIC_KEY === 'true',
    },
    smtp: {
      host: env.SMTP_HOST || '',
      port: Number(env.SMTP_PORT || 587),
      user: env.SMTP_USER || '',
      pass: env.SMTP_PASS || '',
      from: env.SMTP_FROM || 'no-reply@daihocyhanoi.edu.vn',
    },
    school: { apiUrl: env.SCHOOL_API_URL || '', apiToken: env.SCHOOL_API_TOKEN || '' },
    workerPollMs: Number(env.WORKER_POLL_MS || 2000),
    deletionCron: env.DELETION_CRON || '0 1 * * *', // 01:00 hằng ngày
  };
}
module.exports = { load, NOTICE_TO_DELETION_DAYS, RETENTION_YEARS, EMAIL_DOMAIN, SUPPORT_CONTACT };
