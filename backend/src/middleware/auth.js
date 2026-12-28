'use strict';
const { AppError } = require('../errors');
/** Chỉ cán bộ đã đăng nhập và còn quyền mới truy cập được API (SR-F01, QS-05). */
function requireAuth(repos) {
  return async (req, res, next) => {
    try {
      const id = req.session && req.session.staffId;
      if (!id) throw new AppError('E-SESSION');
      const staff = await repos.findStaffById(id);
      if (!staff) throw new AppError('E-SESSION');
      if (!staff.isActive) throw new AppError('E-FORBIDDEN');
      req.staff = staff;
      next();
    } catch (e) { next(e); }
  };
}
module.exports = { requireAuth };
