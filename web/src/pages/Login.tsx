import { useState } from 'react';
import { api, setToken, getServerUrl, setServerUrl } from '../lib/api';
import type { User } from '../lib/types';
import { Field } from '../components/ui';

export default function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [showServer, setShowServer] = useState(false);
  const [server, setServer] = useState(getServerUrl());

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      setServerUrl(server.trim() || null);
      const r = await api.post<{ token: string; user: User }>('/api/auth/login', { username, password });
      setToken(r.token);
      onLogin(r.user);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-page">
      <form className="login-card" onSubmit={submit}>
        <h1>🖥️ SysCheck</h1>
        <div className="sub">ระบบบันทึกสถานะไอที + แจ้งเตือน</div>

        {error && <div className="login-error">{error}</div>}

        <Field label="ชื่อผู้ใช้">
          <input type="text" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus required />
        </Field>
        <Field label="รหัสผ่าน">
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </Field>

        <button className="btn primary" style={{ width: '100%', justifyContent: 'center' }} disabled={busy}>
          {busy ? 'กำลังเข้าสู่ระบบ...' : 'เข้าสู่ระบบ'}
        </button>

        {showServer ? (
          <div className="mt">
            <Field label="ที่อยู่เครื่องแม่ข่าย" hint="เว้นว่างถ้าเปิดจากเครื่องแม่ข่ายเอง">
              <input type="text" value={server} onChange={(e) => setServer(e.target.value)} placeholder="http://192.168.1.10:4100" />
            </Field>
          </div>
        ) : (
          <div className="login-hint">
            <a href="#" onClick={(e) => { e.preventDefault(); setShowServer(true); }}>ตั้งค่าการเชื่อมต่อเครื่องแม่ข่าย</a>
          </div>
        )}
      </form>
    </div>
  );
}
