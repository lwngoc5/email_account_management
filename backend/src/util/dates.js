'use strict';
const { NOTICE_TO_DELETION_DAYS, RETENTION_YEARS } = require('../config');
const DAY = 86400000;
// Việt Nam dùng UTC+07:00 quanh năm (không có giờ mùa hè), nên ngày nghiệp vụ = ngày theo giờ +07:00.
const VN_OFFSET_MS = 7 * 3600 * 1000;
const TIME_ZONE = 'Asia/Ho_Chi_Minh';
/** Ngày theo lịch Việt Nam (YYYY-MM-DD) của một thời điểm. */
const ymd = (d) => new Date(new Date(d).getTime() + VN_OFFSET_MS).toISOString().slice(0, 10);
/** Cộng n ngày vào chuỗi YYYY-MM-DD. */
const addDays = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** Ngày dự kiến xóa = ngày gửi PL.01 (giờ Việt Nam) cộng 30 ngày (SR-F04). */
function computeDeletionDate(sentAt) { return addDays(ymd(sentAt), NOTICE_TO_DELETION_DAYS); }
/** Hạn lưu hồ sơ = ngày lập hồ sơ (giờ Việt Nam) cộng 5 năm (DR-04). */
function computeRetentionUntil(archivedAt) {
  const [y, m, d] = ymd(archivedAt).split('-').map(Number);
  return new Date(Date.UTC(y + RETENTION_YEARS, m - 1, d)).toISOString().slice(0, 10);
}
/** Chuỗi có đúng là một ngày YYYY-MM-DD tồn tại trên lịch không (loại 2026-13-45, 2026-02-30). */
function isValidDay(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === s;
}
module.exports = { isValidDay, computeDeletionDate, computeRetentionUntil, ymd, addDays, TIME_ZONE };
