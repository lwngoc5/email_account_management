'use strict';
const { EMAIL_DOMAIN } = require('../config');

/** Bỏ dấu tiếng Việt, chuyển về chữ thường không dấu. */
function stripAccents(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
}

/**
 * Sinh phần local của email theo quy ước của Trường:
 * tên + "." + chữ cái đầu của họ và đệm + 2 số cuối năm nhập học. VD: Nguyễn Văn A, 2024-2030 -> a.nv24.
 */
function baseLocalPart(fullName, academicYear) {
  const parts = stripAccents(fullName).replace(/[^a-z\s]/g, ' ').split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  const given = parts[parts.length - 1];
  const initials = parts.slice(0, -1).map((p) => p[0]).join('');
  const m = String(academicYear || '').match(/(\d{4})/);
  const yy = m ? m[1].slice(2) : '';
  return `${given}${initials ? '.' + initials : ''}${yy}`;
}

/** Trả địa chỉ chưa bị dùng: thêm đuôi số (2, 3, ...) khi trùng. isTaken(address) -> Promise<boolean>. */
async function generateAddress(fullName, academicYear, isTaken) {
  const base = baseLocalPart(fullName, academicYear);
  if (!base) return null;
  for (let n = 1; n < 1000; n += 1) {
    const addr = `${base}${n === 1 ? '' : n}${EMAIL_DOMAIN}`;
    if (!(await isTaken(addr))) return addr;
  }
  throw new Error('Không sinh được địa chỉ email duy nhất');
}
module.exports = { stripAccents, baseLocalPart, generateAddress };
