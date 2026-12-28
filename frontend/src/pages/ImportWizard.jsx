import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { api, TYPE_VI } from '../api.js';
import { ErrorBox, JobProgress } from '../components.jsx';

const GUIDE = {
  CREATE: 'Chọn tệp Excel theo mẫu M.01 (Mã sinh viên, Họ và tên, CCCD, Niên khóa, Số điện thoại).',
  PRESERVE: 'Chọn tệp Excel theo mẫu M.02 (Email) và đính kèm Quyết định bảo lưu (.pdf) kèm số và ngày Quyết định.',
  REVOKE: 'Chọn tệp Excel theo mẫu M.02 (Email). Quyết định (.pdf) là tùy chọn. Thư PL.01 được gửi ở Bước 3 sau khi bạn xác nhận.',
};
/** Luồng 3 bước (NF-02): 1) Tải tệp, 2) Xem trước và kiểm tra, 3) Xác nhận và thực hiện. */
export default function ImportWizard({ type }) {
  const [step, setStep] = useState(1);
  const [file, setFile] = useState(null); const [decision, setDecision] = useState(null);
  const [decisionNo, setNo] = useState(''); const [decisionDate, setDate] = useState('');
  const [preview, setPreview] = useState(null); const [onlyErrors, setOnlyErrors] = useState(false);
  const [err, setErr] = useState(null); const [busy, setBusy] = useState(false); const [result, setResult] = useState(null);

  async function upload(e) {
    e.preventDefault(); setErr(null); setBusy(true);
    try {
      const f = new FormData(); f.append('type', type); f.append('file', file);
      if (decision) { f.append('decision', decision); f.append('decisionNo', decisionNo); f.append('decisionDate', decisionDate); }
      setPreview(await api.upload('/imports', f)); setStep(2);
    } catch (x) { setErr(x); } finally { setBusy(false); }
  }
  async function load(page, only) {
    setErr(null);
    try { setPreview(await api.get(`/imports/${preview.batchId}?page=${page}&onlyErrors=${only}`)); } catch (x) { setErr(x); }
  }
  // Bước 3: hộp thoại xác nhận nêu số sinh viên và hệ quả trước khi thực hiện (mục 3.2.4, Error Prevention).
  const QUESTION = {
    CREATE: (n) => `Khởi tạo và kích hoạt ${n} tài khoản email @daihocyhanoi.edu.vn?\nTài khoản được kích hoạt ngay sau khi tạo.`,
    PRESERVE: (n) => `Bảo lưu ${n} tài khoản email${decisionNo ? ` theo Quyết định ${decisionNo}` : ''}?`,
    REVOKE: (n) => `Gửi thông báo thu hồi PL.01 cho ${n} sinh viên?\nTài khoản nhận thư thành công sẽ bị xóa vĩnh viễn sau 30 ngày. Thao tác này không thể hoàn tác.`,
  };
  async function confirm({ send = true } = {}) {
    const ask = type === 'REVOKE' && !send ? `Lưu danh sách thu hồi ${preview.total} sinh viên ở trạng thái "Chưa gửi thông báo"? Chưa có thư nào được gửi.` : QUESTION[type](preview.total);
    if (!window.confirm(ask)) return;
    setErr(null); setBusy(true);
    try {
      const out = await api.post(`/imports/${preview.batchId}/confirm`);
      // Thu hồi: "Xác nhận và gửi" lưu danh sách và gửi PL.01 trong cùng một thao tác (UR-F05, NF-02).
      if (type === 'REVOKE' && send) {
        try { setResult({ ...(await api.post(`/revocations/${preview.batchId}/notifications`)), revoke: true }); } catch (x) { setResult({ ...out, revoke: true }); setErr(x); }
      } else setResult(out);
      setStep(3);
    } catch (x) { setErr(x); } finally { setBusy(false); }
  }
  const restart = () => { setStep(1); setFile(null); setDecision(null); setPreview(null); setResult(null); setErr(null); setOnlyErrors(false); };
  const pages = preview ? Math.max(1, Math.ceil((onlyErrors ? preview.errorCount : preview.total) / preview.pageSize)) : 1;

  return (
    <section>
      <h1>{TYPE_VI[type]} tài khoản email</h1>
      <ol className="steps">{['Tải tệp', 'Xem trước và kiểm tra', 'Xác nhận và thực hiện'].map((s, i) => <li key={s} className={step === i + 1 ? 'on' : step > i + 1 ? 'done' : ''}>{i + 1}. {s}</li>)}</ol>
      <ErrorBox error={err} />
      {step === 1 && (
        <form className="card" onSubmit={upload}>
          <p>{GUIDE[type]} <button type="button" className="link" onClick={() => api.download(`/templates/${type}`, type === 'CREATE' ? 'M.01.xlsx' : 'M.02.xlsx')}>Tải mẫu</button></p>
          <label>Tệp danh sách (.xlsx)<input type="file" accept=".xlsx" onChange={(e) => setFile(e.target.files[0])} required /></label>
          {type !== 'CREATE' && (<>
            <label>Quyết định (.pdf){type === 'PRESERVE' ? ' – bắt buộc' : ' – tùy chọn'}<input type="file" accept=".pdf" onChange={(e) => setDecision(e.target.files[0])} required={type === 'PRESERVE'} /></label>
            {decision && <div className="row"><label>Số Quyết định<input value={decisionNo} onChange={(e) => setNo(e.target.value)} placeholder="123/QĐ-ĐHYHN" required /></label>
              <label>Ngày ký<input type="date" value={decisionDate} onChange={(e) => setDate(e.target.value)} required /></label></div>}
          </>)}
          <button disabled={busy || !file}>{busy ? 'Đang kiểm tra…' : 'Kiểm tra tệp'}</button>
        </form>
      )}
      {step === 2 && preview && (
        <div className="card">
          <p><b>{preview.total}</b> dòng: <span className="ok">{preview.valid} hợp lệ</span>, <span className={preview.errorCount ? 'bad' : ''}>{preview.errorCount} lỗi</span>.</p>
          {preview.errorCount > 0 && <div className="alert error">Còn dòng lỗi. Sửa tệp theo hướng dẫn ở từng dòng rồi tải lại; chỉ danh sách không lỗi mới được xác nhận.</div>}
          <label className="inline"><input type="checkbox" checked={onlyErrors} onChange={(e) => { setOnlyErrors(e.target.checked); load(1, e.target.checked); }} /> Chỉ hiện dòng lỗi</label>
          <table>
            <thead><tr><th>Dòng</th>{type === 'CREATE' ? <><th>Mã SV</th><th>Họ và tên</th><th>CCCD</th><th>Niên khóa</th></> : <th>Email</th>}<th>Kết quả kiểm tra</th></tr></thead>
            <tbody>{preview.rows.map((r) => (
              <tr key={r.row} className={r.errors.length ? 'err' : ''}><td>{r.row}</td>
                {type === 'CREATE' ? <><td>{r.studentId}</td><td>{r.fullName}</td><td>{r.cccd}</td><td>{r.academicYear}</td></> : <td>{r.email}</td>}
                <td>{r.errors.length ? r.errors.join(' ') : '✓ Hợp lệ'}</td></tr>))}</tbody>
          </table>
          <div className="pager"><button className="secondary" disabled={preview.page <= 1} onClick={() => load(preview.page - 1, onlyErrors)}>‹ Trước</button> Trang {preview.page}/{pages}
            <button className="secondary" disabled={preview.page >= pages} onClick={() => load(preview.page + 1, onlyErrors)}>Sau ›</button></div>
          <div className="row">
            <button className="secondary" onClick={restart}>Tải lại tệp khác</button>
            {type === 'REVOKE' && <button className="secondary" disabled={busy || preview.errorCount > 0} onClick={() => confirm({ send: false })}>Chỉ lưu danh sách (gửi sau)</button>}
            <button disabled={busy || preview.errorCount > 0} onClick={() => confirm()}>{type === 'REVOKE' ? 'Xác nhận và gửi thông báo PL.01' : `Xác nhận và ${type === 'CREATE' ? 'tạo tài khoản' : 'bảo lưu'}`}</button>
          </div>
        </div>
      )}
      {step === 3 && result && (
        <div className="card">
          {result.jobId ? <><h2>{type === 'REVOKE' ? 'Đang gửi thông báo PL.01' : 'Đang thực hiện'}</h2><JobProgress jobId={result.jobId} />
            <p className="muted">Bạn có thể rời trang, tác vụ vẫn tiếp tục chạy nền.</p>
            {type === 'REVOKE' && <Link to={`/revocations/${preview.batchId}`}>Xem chi tiết đợt thu hồi, ngày dự kiến xóa và gửi lại thư lỗi ›</Link>}</>
            : <><h2>Đã lưu danh sách thu hồi</h2><p>Trạng thái: <b>Chưa gửi thông báo</b>. Chưa có thư nào được gửi.</p><Link to={`/revocations/${preview.batchId}`}>Đi tới đợt thu hồi để gửi thông báo PL.01 ›</Link></>}
          <p><button className="secondary" onClick={restart}>Xử lý danh sách khác</button></p>
        </div>
      )}
      {type !== 'REVOKE' && step === 1 && <p className="muted">Thu hồi tài khoản: <Link to="/revoke">tải danh sách thu hồi</Link>.</p>}
    </section>
  );
}
