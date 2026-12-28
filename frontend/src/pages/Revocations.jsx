import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, BATCH_VI, fmt } from '../api.js';
import { ErrorBox } from '../components.jsx';
export default function Revocations() {
  const [list, setList] = useState(null); const [status, setStatus] = useState(''); const [err, setErr] = useState(null);
  useEffect(() => { api.get(`/revocations?status=${status}`).then(setList).catch(setErr); }, [status]);
  return (
    <section>
      <h1>Thu hồi tài khoản</h1>
      <p><Link to="/revoke" className="btn">+ Tải danh sách thu hồi mới</Link></p>
      <label className="inline">Trạng thái <select value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Tất cả</option>{['NOTICE_PENDING', 'NOTICE_SENT', 'COMPLETED'].map((s) => <option key={s} value={s}>{BATCH_VI[s]}</option>)}</select></label>
      <ErrorBox error={err} />
      <table><thead><tr><th>Đợt</th><th>Tải lên lúc</th><th>Số tài khoản</th><th>Trạng thái</th><th /></tr></thead>
        <tbody>{(list || []).map((b) => <tr key={b.batchId}><td>#{b.batchId}</td><td>{fmt(b.uploadedAt)}</td><td>{b.total}</td><td>{BATCH_VI[b.status]}</td><td><Link to={`/revocations/${b.batchId}`}>Xem</Link></td></tr>)}
          {list && !list.length && <tr><td colSpan="5" className="muted">Chưa có đợt thu hồi.</td></tr>}</tbody></table>
    </section>
  );
}
