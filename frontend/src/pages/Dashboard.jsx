import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, STATUS_VI, TYPE_VI, fmt } from '../api.js';
import { ErrorBox } from '../components.jsx';

const JOB_VI = { CREATE_ACCOUNTS: 'Khởi tạo tài khoản', PRESERVE_ACCOUNTS: 'Bảo lưu tài khoản', SEND_NOTICES: 'Gửi thông báo PL.01', DELETE_ACCOUNTS: 'Xóa tài khoản đến hạn' };
const dmy = (d) => (d ? d.split('-').reverse().join('/') : '');

/** Trang Tổng quan (mục 3.2.4 của báo cáo): thống kê tài khoản, tác vụ đang chạy, cảnh báo xóa lỗi, việc chờ xử lý, hồ sơ gần đây. */
export default function Dashboard() {
  const [d, setD] = useState(null); const [err, setErr] = useState(null);
  useEffect(() => {
    let stop = false;
    const load = () => api.get('/dashboard').then((x) => { if (!stop) setD(x); }).catch((e) => !stop && setErr(e));
    load(); const t = setInterval(load, 5000);
    return () => { stop = true; clearInterval(t); };
  }, []);
  if (!d) return <section><ErrorBox error={err} /><p>Đang tải…</p></section>;
  return (
    <section>
      <h1>Tổng quan</h1>
      <ErrorBox error={err} />
      {d.deleteWarning && <div className="alert error" role="alert"><strong>{d.deleteWarning.code}: </strong>{d.deleteWarning.message}
        <ul>{d.deleteWarning.accounts.map((a) => <li key={a.emailId}>{a.emailAddress} (đến hạn {dmy(a.scheduledDeletionDate)})</li>)}</ul></div>}
      <div className="stats">{Object.keys(STATUS_VI).map((k) => <div key={k} className="card stat"><b>{d.accountsByStatus[k] || 0}</b><span>{STATUS_VI[k]}</span></div>)}</div>
      <div className="card">
        <h2>Bắt đầu nghiệp vụ</h2>
        <p className="row"><Link to="/create">Khởi tạo tài khoản (M.01)</Link> · <Link to="/preserve">Bảo lưu tài khoản (M.02)</Link> · <Link to="/revoke">Thu hồi tài khoản (M.02)</Link></p>
      </div>
      {d.pendingNoticeBatches.length > 0 && <div className="card"><h2>Đợt thu hồi chưa gửi thông báo</h2>
        <ul>{d.pendingNoticeBatches.map((b) => <li key={b.batchId}><Link to={`/revocations/${b.batchId}`}>Đợt #{b.batchId}</Link> – tải lên {fmt(b.uploadedAt)}</li>)}</ul></div>}
      <div className="card"><h2>Tác vụ đang chạy</h2>
        {d.activeJobs.length ? <ul>{d.activeJobs.map((j) => <li key={j.jobId}>{JOB_VI[j.jobType]} #{j.jobId}: {j.status === 'QUEUED' ? 'đang chờ' : 'đang xử lý'} {j.succeeded + j.failed}/{j.total}</li>)}</ul> : <p className="muted">Không có tác vụ nào đang chạy.</p>}</div>
      <div className="card"><h2>Hồ sơ công việc gần đây</h2>
        {d.recentRecords.length ? <ul>{d.recentRecords.map((r) => <li key={r.recordId}>Hồ sơ #{r.recordId} – {TYPE_VI[r.processType]} – lập lúc {fmt(r.archivedAt)}</li>)}</ul> : <p className="muted">Chưa có hồ sơ.</p>}
        <p><Link to="/records">Xem tất cả hồ sơ công việc ›</Link></p></div>
    </section>
  );
}
