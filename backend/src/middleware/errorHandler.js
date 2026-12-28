'use strict';
const { AppError } = require('../errors');
/** Điểm duy nhất ghi log lỗi và chuyển ngoại lệ thành phản hồi JSON { error: { code, message } }. */
function errorHandler(log) {
  // eslint-disable-next-line no-unused-vars
  return (err, req, res, next) => {
    let e = err;
    if (err && err.code === 'LIMIT_FILE_SIZE') e = new AppError('E-FILE-SIZE');
    else if (err && err.type === 'entity.parse.failed') e = new AppError('E-ROW', 'Nội dung yêu cầu không hợp lệ.');
    else if (err && err.name === 'MulterError') e = new AppError('E-FILE-FORMAT', 'Yêu cầu tải tệp không hợp lệ. Hãy chọn một tệp danh sách .xlsx và tối đa một Quyết định .pdf.');
    else if (!(err instanceof AppError)) { log('error', { event: 'unhandled', reason: err && err.message, path: req.path }); e = new AppError('E-INTERNAL'); }
    res.status(e.status).json({ error: e.toJSON() });
  };
}
module.exports = { errorHandler };
