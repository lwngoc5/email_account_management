// Lớp gọi API: mọi lỗi được chuyển thành ApiError có mã lỗi và thông báo hướng hành động từ máy chủ.
export class ApiError extends Error {
  constructor(status, code, message, extra) { super(message); this.status = status; this.code = code; this.extra = extra; }
}
async function request(method, url, body, isForm) {
  const res = await fetch('/api/v1' + url, { method, credentials: 'include', headers: body && !isForm ? { 'Content-Type': 'application/json' } : undefined, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  if (res.status === 204) return null;
  const type = res.headers.get('content-type') || '';
  if (!res.ok) {
    const data = type.includes('json') ? await res.json() : {};
    const e = data.error || { code: 'E-INTERNAL', message: 'Đã xảy ra lỗi hệ thống.' };
    if (e.code === 'E-SESSION') window.dispatchEvent(new Event('session-expired'));
    throw new ApiError(res.status, e.code, e.message, e);
  }
  return type.includes('json') ? res.json() : res.blob();
}
export const api = {
  get: (u) => request('GET', u),
  post: (u, b) => request('POST', u, b),
  upload: (u, form) => request('POST', u, form, true),
  async download(u, filename) {
    const blob = await request('GET', u);
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; a.click(); URL.revokeObjectURL(a.href);
  },
};
export const STATUS_VI = { ACTIVE: 'Đang hoạt động', PRESERVED: 'Đã bảo lưu', PENDING_DELETION: 'Chờ xóa', DELETED: 'Đã xóa' };
export const BATCH_VI = { VALIDATED: 'Đã kiểm tra', CONFIRMED: 'Đã xác nhận', NOTICE_PENDING: 'Chưa gửi thông báo', NOTICE_SENT: 'Đã gửi thông báo', COMPLETED: 'Hoàn tất' };
export const TYPE_VI = { CREATE: 'Khởi tạo', PRESERVE: 'Bảo lưu', REVOKE: 'Thu hồi' };
export const ACTION_VI = { CREATED: 'Khởi tạo', PRESERVED: 'Bảo lưu', NOTICE_SENT: 'Gửi PL.01', DELETED: 'Xóa' };
export const RESULT_VI = { SUCCESS: 'Thành công', FAILED: 'Thất bại' };
export const NOTICE_VI = { SENT: 'Đã gửi', FAILED: 'Gửi lỗi', NOT_SENT: 'Chưa gửi' };
export const fmt = (d) => (d ? new Date(d).toLocaleString('vi-VN') : '');
