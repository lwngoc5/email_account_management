import React, { useEffect, useState } from 'react';
import { api, TYPE_VI, ACTION_VI, RESULT_VI, fmt } from '../api.js';
import { ErrorBox } from '../components.jsx';
export default function WorkRecords() {
  const [type, setType] = useState(''); const [from, setFrom] = useState(''); const [to, setTo] = useState(''); const [list, setList] = useState([]); const [sel, setSel] = useState(null); const [err, setErr] = useState(null);
  useEffect(() => { api.get(`/work-records?type=${type}&from=${from}&to=${to}`).then(setList).catch(setErr); }, [type, from, to]);
  const run = (p) => p.catch(setErr);
  return (
    <section>
      <h1>Hồ sơ công việc</h1>
      <p className="muted">Hồ sơ chỉ đọc, lưu 5 năm kể từ ngày lập.</p>
      <div className="row"><label>Quy trình<select value={type} onChange={(e) => setType(e.target.value)}><option value="">Tất cả</option>{Object.entries(TYPE_VI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Từ ngày<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label><label>Đến ngày<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label></div>
      <ErrorBox error={err} />
      <table><thead><tr><th>Hồ sơ</th><th>Quy trình</th><th>Lập lúc</th><th>Hạn lưu</th><th>Số dòng</th><th /></tr></thead>
        <tbody>{list.map((r) => <tr key={r.recordId}><td>#{r.recordId}</td><td>{TYPE_VI[r.processType]}</td><td>{fmt(r.archivedAt)}</td><td>{r.retentionUntil}</td><td>{r.detailCount}</td>
          <td><button className="link" onClick={() => run(api.get(`/work-records/${r.recordId}`).then(setSel))}>Chi tiết</button>{' · '}
            <button className="link" onClick={() => run(api.download(`/work-records/${r.recordId}/export`, `ho-so-${r.recordId}.xlsx`))}>Xuất Excel</button>
            {r.decisionId && <>{' · '}<button className="link" onClick={() => run(api.download(`/work-records/${r.recordId}/decision`, `quyet-dinh-${r.recordId}.pdf`))}>Quyết định</button></>}</td></tr>)}</tbody></table>
      {sel && <div className="card"><h2>Hồ sơ #{sel.recordId}{sel.decision ? ` · Quyết định ${sel.decision.decisionNo}` : ''}</h2>
        <table><thead><tr><th>Mã SV</th><th>Họ tên</th><th>Email</th><th>Thao tác</th><th>Kết quả</th><th>Ghi chú</th></tr></thead>
          <tbody>{sel.details.map((d) => <tr key={d.detailId} className={d.result === 'FAILED' ? 'err' : ''}><td>{d.studentId}</td><td>{d.fullName}</td><td>{d.emailAddress}</td><td>{ACTION_VI[d.action]}</td><td>{RESULT_VI[d.result]}</td><td>{d.note}</td></tr>)}</tbody></table></div>}
    </section>
  );
}
