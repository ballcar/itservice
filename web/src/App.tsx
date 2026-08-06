import { useEffect, useMemo, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, getToken, setToken } from './lib/api';
import { NAV, SECTIONS } from './lib/nav';
import { applyMode, rememberThemeColor, watchSystemMode } from './lib/theme';
import ModeToggle from './components/ModeToggle';
import type { User } from './lib/types';

import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Devices from './pages/Devices';
import Ma from './pages/Ma';
import Checklist from './pages/Checklist';
import Approve from './pages/Approve';
import Incidents from './pages/Incidents';
import Kpi from './pages/Kpi';
import Pm from './pages/Pm';
import Projects from './pages/Projects';
import Masters from './pages/Masters';
import Notify from './pages/Notify';
import Users from './pages/Users';
import Settings from './pages/Settings';
import Audit from './pages/Audit';
import Report from './pages/Report';
import Tickets from './pages/Tickets';
import IpUsers from './pages/IpUsers';
import Assets from './pages/Assets';
import Phones from './pages/Phones';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [collapsed, setCollapsed] = useState(false);
  const nav = useNavigate();
  const loc = useLocation();

  // ธีมสี (จากเซิร์ฟเวอร์) + โหมดสว่าง/มืด (จากเครื่องผู้ใช้) — โหลดก่อนเลยไม่ต้องรอล็อกอิน
  useEffect(() => {
    applyMode(); // ใส่โหมดทันทีกันหน้าจอกระพริบ
    api
      .get<Record<string, string>>('/api/settings/public')
      .then((s) => {
        rememberThemeColor(s.themeColor ?? null);
        applyMode(undefined, s.themeColor);
      })
      .catch(() => {});
    return watchSystemMode();
  }, []);

  // กู้คืน session จาก token ที่เก็บไว้
  useEffect(() => {
    if (!getToken()) {
      setLoading(false);
      return;
    }
    api
      .get<{ user: User }>('/api/auth/me')
      .then((r) => setUser(r.user))
      .catch(() => setToken(null))
      .finally(() => setLoading(false));
  }, []);

  const allowed = useMemo(() => new Set(user?.permissions ?? []), [user]);
  const menu = useMemo(() => NAV.filter((n) => allowed.has(n.key)), [allowed]);
  const homePath = menu[0]?.path ?? '/';

  function logout() {
    setToken(null);
    setUser(null);
    nav('/login');
  }

  if (loading) {
    return <div style={{ display: 'grid', placeItems: 'center', height: '100vh', color: '#6b7280' }}>กำลังโหลด...</div>;
  }

  // หน้าแจ้งซ่อมเปิดสาธารณะ — พนักงานทั่วไปเข้าได้โดยไม่ต้องล็อกอิน (ระบบรู้จักจากไอพี)
  // เป็นหน้าเดียวที่ยกเว้น ส่วนหน้าอื่นทั้งหมดยังต้องล็อกอินตามเดิม
  if (!user) {
    return (
      <Routes>
        <Route path="/report" element={<Report />} />
        <Route path="*" element={<Login onLogin={setUser} />} />
      </Routes>
    );
  }

  // เข้าเมนูที่ไม่มีสิทธิ์ -> เด้งกลับหน้าแรกที่เข้าได้
  const guard = (key: string, el: JSX.Element) => (allowed.has(key) ? el : <Navigate to={homePath} replace />);
  const current = NAV.find((n) => n.path === loc.pathname);

  return (
    <div className="layout">
      <aside className={`sidebar${collapsed ? ' collapsed' : ''}`}>
        <div className="brand">
          <span className="logo">🖥️</span>
          <span>
            SysCheck
            <small>ระบบเช็คสถานะไอที</small>
          </span>
        </div>

        {SECTIONS.map((section) => {
          const items = menu.filter((m) => m.section === section);
          if (!items.length) return null;
          return (
            <div key={section}>
              <div className="nav-section">{section}</div>
              {items.map((m) => (
                <div
                  key={m.key}
                  className={`nav-item${loc.pathname === m.path ? ' active' : ''}`}
                  onClick={() => nav(m.path)}
                >
                  <span className="icon">{m.icon}</span>
                  <span>{m.label}</span>
                </div>
              ))}
            </div>
          );
        })}

        <div className="sidebar-footer">เวอร์ชัน {__APP_VERSION__}</div>
      </aside>

      <div className="main">
        <div className="topbar">
          <button className="icon-btn" onClick={() => setCollapsed((c) => !c)} aria-label="ซ่อน/แสดงเมนู">☰</button>
          <div className="crumb">
            หน้าหลัก / <b>{current?.label ?? '—'}</b>
          </div>
          <div className="spacer" />
          <ModeToggle />
          <div className="user-chip">
            <span className="avatar">{user.name.charAt(0)}</span>
            <span>{user.name}</span>
          </div>
          <button className="icon-btn" onClick={logout} title="ออกจากระบบ">⏻</button>
        </div>

        <div className="content">
          <Routes>
            <Route path="/login" element={<Navigate to={homePath} replace />} />
            <Route path="/report" element={<Report />} />
            <Route path="/" element={guard('dashboard', <Dashboard />)} />
            <Route path="/tickets" element={guard('tickets', <Tickets />)} />
            <Route path="/assets" element={guard('assets', <Assets />)} />
            <Route path="/phones" element={guard('phones', <Phones />)} />
            <Route path="/ip-users" element={guard('ipusers', <IpUsers />)} />
            <Route path="/checklist/monthly" element={guard('checklist', <Checklist mode="monthly" />)} />
            <Route path="/checklist/daily" element={guard('checklist_daily', <Checklist mode="daily" />)} />
            <Route path="/incidents" element={guard('incidents', <Incidents />)} />
            <Route path="/ma" element={guard('ma', <Ma />)} />
            <Route path="/approve" element={guard('approve', <Approve />)} />
            <Route path="/kpi" element={guard('kpi', <Kpi />)} />
            <Route path="/pm" element={guard('pm', <Pm />)} />
            <Route path="/projects" element={guard('projects', <Projects />)} />
            <Route path="/devices" element={guard('devices', <Devices />)} />
            <Route path="/masters" element={guard('masters', <Masters />)} />
            <Route path="/notify" element={guard('notify', <Notify />)} />
            <Route path="/users" element={guard('users', <Users />)} />
            <Route path="/settings" element={guard('settings', <Settings />)} />
            <Route path="/audit" element={guard('audit', <Audit />)} />
            <Route path="*" element={<Navigate to={homePath} replace />} />
          </Routes>
        </div>
      </div>
    </div>
  );
}
