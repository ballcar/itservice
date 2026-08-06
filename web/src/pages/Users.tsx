import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { NAV } from '../lib/nav';
import { thDate } from '../lib/format';
import { Badge, Field, Modal, confirmDelete, useAsync, useToast } from '../components/ui';

type Row = {
  id: number;
  username: string;
  name: string;
  role: string;
  email?: string | null;
  phone?: string | null;
  active: boolean;
  createdAt: string;
  permissions: string[] | null;
  effective: string[];
};

const PRESET_ROLES = ['admin', 'manager', 'staff'];
const ROLE_LABEL: Record<string, string> = { admin: 'ผู้ดูแลระบบ', manager: 'ผู้จัดการ', staff: 'เจ้าหน้าที่' };

export default function Users() {
  const [rows, setRows] = useState<Row[]>([]);
  const [roles, setRoles] = useState<string[]>([]);
  const [editing, setEditing] = useState<(Partial<Row> & { password?: string }) | null>(null);
  const [newRole, setNewRole] = useState('');
  const call = useAsync();
  const toast = useToast();

  const load = useCallback(() => {
    api.get<Row[]>('/api/users').then(setRows).catch((e) => toast(e.message, 'err'));
    api.get<string[]>('/api/users/roles').then(setRoles).catch(() => {});
  }, [toast]);

  useEffect(load, [load]);

  async function save() {
    if (!editing?.username || !editing.name) return toast('ต้องกรอกชื่อผู้ใช้และชื่อ-นามสกุล', 'err');
    const body: Record<string, unknown> = {
      username: editing.username,
      name: editing.name,
      role: editing.role || 'staff',
      email: editing.email ?? null,
      phone: editing.phone ?? null,
      permissions: editing.permissions ?? null,
      active: editing.active ?? true,
    };
    if (editing.password) body.password = editing.password;

    const ok = await call(
      () => (editing.id ? api.put(`/api/users/${editing.id}`, body) : api.post('/api/users', body)),
      'บันทึกแล้ว',
    );
    if (ok) {
      setEditing(null);
      load();
    }
  }

  async function remove(u: Row) {
    if (!confirmDelete(u.username)) return;
    if (await call(() => api.del(`/api/users/${u.id}`), 'ลบแล้ว')) load();
  }

  const allRoles = Array.from(new Set([...PRESET_ROLES, ...roles]));
  const set = (k: string, v: unknown) => setEditing((s) => ({ ...s, [k]: v }));
  const isAdmin = editing?.role === 'admin';

  return (
    <>
      <div className="page-head">
        <div>
          <h1>จัดการผู้ใช้งาน</h1>
          <div className="sub">ผู้ดูแลระบบ (admin) เข้าได้ทุกเมนูเสมอ · บทบาทอื่นคุมสิทธิ์ด้วยการติ๊กเมนูรายคน</div>
        </div>
        <div className="spacer" />
        <button className="btn primary" onClick={() => setEditing({ role: 'staff', active: true, permissions: null })}>+ เพิ่มผู้ใช้</button>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>ชื่อผู้ใช้</th><th>ชื่อ-นามสกุล</th><th>บทบาท</th><th>อีเมล</th><th>เมนูที่เข้าได้</th><th>สถานะ</th><th>สร้างเมื่อ</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td className="mono"><b>{u.username}</b></td>
                  <td>{u.name}</td>
                  <td><Badge text={ROLE_LABEL[u.role] ?? u.role} tone={u.role === 'admin' ? 'blue' : 'gray'} /></td>
                  <td>{u.email ?? '-'}</td>
                  <td>
                    {u.role === 'admin'
                      ? <span className="muted">ทุกเมนู</span>
                      : <span className="sub">{u.effective.length} เมนู</span>}
                  </td>
                  <td>{u.active ? <Badge text="ใช้งาน" tone="green" /> : <Badge text="ปิด" tone="red" />}</td>
                  <td className="mono nowrap">{thDate(u.createdAt)}</td>
                  <td className="nowrap">
                    <button className="btn sm" onClick={() => setEditing({ ...u })}>แก้ไข</button>{' '}
                    <button className="btn sm danger" onClick={() => remove(u)}>ลบ</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <Modal
          wide
          title={editing.id ? `แก้ไขผู้ใช้ ${editing.username}` : 'เพิ่มผู้ใช้ใหม่'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn" onClick={() => setEditing(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={save}>บันทึก</button>
            </>
          }
        >
          <div className="field-row">
            <Field label="ชื่อผู้ใช้ *"><input type="text" value={editing.username ?? ''} onChange={(e) => set('username', e.target.value)} /></Field>
            <Field label="ชื่อ-นามสกุล *"><input type="text" value={editing.name ?? ''} onChange={(e) => set('name', e.target.value)} /></Field>
          </div>
          <div className="field-row">
            <Field label={editing.id ? 'รหัสผ่านใหม่' : 'รหัสผ่าน *'} hint={editing.id ? 'เว้นว่างถ้าไม่ต้องการเปลี่ยน' : undefined}>
              <input type="password" value={editing.password ?? ''} onChange={(e) => set('password', e.target.value)} />
            </Field>
            <Field label="บทบาท">
              <select
                value={editing.role ?? 'staff'}
                onChange={(e) => {
                  if (e.target.value === '__new__') {
                    const r = window.prompt('ชื่อบทบาทใหม่:');
                    if (r) { setNewRole(r); set('role', r); }
                  } else set('role', e.target.value);
                }}
              >
                {allRoles.map((r) => <option key={r} value={r}>{ROLE_LABEL[r] ?? r}</option>)}
                {newRole && !allRoles.includes(newRole) && <option value={newRole}>{newRole}</option>}
                <option value="__new__">➕ เพิ่มบทบาทใหม่</option>
              </select>
            </Field>
          </div>
          <div className="field-row">
            <Field label="อีเมล"><input type="text" value={editing.email ?? ''} onChange={(e) => set('email', e.target.value)} /></Field>
            <Field label="โทรศัพท์"><input type="text" value={editing.phone ?? ''} onChange={(e) => set('phone', e.target.value)} /></Field>
          </div>

          <Field label="สิทธิ์เข้าถึงเมนู" hint={isAdmin ? 'ผู้ดูแลระบบเข้าได้ทุกเมนูอยู่แล้ว' : 'ไม่ติ๊กเลย = ใช้ค่าเริ่มต้นของระบบ'}>
            {isAdmin ? (
              <div className="muted">— เข้าได้ทุกเมนู —</div>
            ) : (
              <div style={{ columns: 2 }}>
                {NAV.map((n) => (
                  <label className="check" key={n.key}>
                    <input
                      type="checkbox"
                      checked={(editing.permissions ?? []).includes(n.key)}
                      onChange={(e) =>
                        set(
                          'permissions',
                          e.target.checked
                            ? [...(editing.permissions ?? []), n.key]
                            : (editing.permissions ?? []).filter((k) => k !== n.key),
                        )
                      }
                    />
                    {n.icon} {n.label}
                  </label>
                ))}
              </div>
            )}
          </Field>

          <label className="check">
            <input type="checkbox" checked={editing.active ?? true} onChange={(e) => set('active', e.target.checked)} />
            เปิดใช้งานบัญชีนี้
          </label>
        </Modal>
      )}
    </>
  );
}
