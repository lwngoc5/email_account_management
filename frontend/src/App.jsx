import React, { useEffect, useState } from 'react';
import { Routes, Route, NavLink, Navigate, useNavigate } from 'react-router-dom';
import { api } from './api.js';
import Login from './pages/Login.jsx';
import ImportWizard from './pages/ImportWizard.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Revocations from './pages/Revocations.jsx';
import RevocationDetail from './pages/RevocationDetail.jsx';
import Accounts from './pages/Accounts.jsx';
import WorkRecords from './pages/WorkRecords.jsx';

export default function App() {
  const [staff, setStaff] = useState(undefined); // undefined: đang kiểm tra phiên; null: chưa đăng nhập
  const nav = useNavigate();
  useEffect(() => {
    api.get('/auth/me').then(setStaff).catch(() => setStaff(null));
    const expired = () => { setStaff(null); nav('/login'); };
    window.addEventListener('session-expired', expired);
    return () => window.removeEventListener('session-expired', expired);
  }, []);
  if (staff === undefined) return <p className="center">Đang tải…</p>;
  if (!staff) return <Routes><Route path="*" element={<Login onLogin={(s) => { setStaff(s); nav('/'); }} />} /></Routes>;
  const logout = async () => { await api.post('/auth/logout'); setStaff(null); nav('/login'); };
  const link = ({ isActive }) => (isActive ? 'active' : '');
  return (
    <div className="shell">
      <header>
        <strong>Quản lý tài khoản email sinh viên</strong>
        <nav>
          <NavLink to="/" end className={link}>Tổng quan</NavLink>
          <NavLink to="/create" className={link}>Khởi tạo</NavLink>
          <NavLink to="/preserve" className={link}>Bảo lưu</NavLink>
          <NavLink to="/revocations" className={link}>Thu hồi</NavLink>
          <NavLink to="/accounts" className={link}>Tài khoản</NavLink>
          <NavLink to="/records" className={link}>Hồ sơ công việc</NavLink>
        </nav>
        <span className="who">{staff.fullName} · <button className="link" onClick={logout}>Đăng xuất</button></span>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route path="/create" element={<ImportWizard key="CREATE" type="CREATE" />} />
          <Route path="/preserve" element={<ImportWizard key="PRESERVE" type="PRESERVE" />} />
          <Route path="/revoke" element={<ImportWizard key="REVOKE" type="REVOKE" />} />
          <Route path="/revocations" element={<Revocations />} />
          <Route path="/revocations/:batchId" element={<RevocationDetail />} />
          <Route path="/accounts" element={<Accounts />} />
          <Route path="/records" element={<WorkRecords />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
