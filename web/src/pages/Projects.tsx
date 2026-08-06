import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Project } from '../lib/types';
import { PROJECT_STATUS_LABEL, isoDate, money, thDate } from '../lib/format';
import { Badge, DaysBadge, Field, Modal, confirmDelete, useAsync, useToast } from '../components/ui';

const TONE: Record<string, 'gray' | 'blue' | 'green' | 'amber' | 'red'> = {
  planning: 'gray', running: 'blue', hold: 'amber', done: 'green', cancelled: 'red',
};

export default function Projects() {
  const [rows, setRows] = useState<Project[]>([]);
  const [users, setUsers] = useState<{ id: number; name: string }[]>([]);
  const [editing, setEditing] = useState<Partial<Project> | null>(null);
  const [open, setOpen] = useState<Project | null>(null);
  const [newTask, setNewTask] = useState('');
  const call = useAsync();
  const toast = useToast();

  const load = useCallback(() => {
    api
      .get<Project[]>('/api/projects')
      .then((r) => {
        setRows(r);
        setOpen((cur) => (cur ? (r.find((p) => p.id === cur.id) ?? null) : null));
      })
      .catch((e) => toast(e.message, 'err'));
  }, [toast]);

  useEffect(load, [load]);
  useEffect(() => {
    api.get<{ id: number; name: string }[]>('/api/users/simple').then(setUsers).catch(() => {});
  }, []);

  async function save() {
    if (!editing?.name) return toast('ต้องกรอกชื่อโปรเจกต์', 'err');
    const body = {
      name: editing.name,
      detail: editing.detail ?? null,
      status: editing.status ?? 'planning',
      progress: Number(editing.progress ?? 0),
      startDate: editing.startDate || null,
      dueDate: editing.dueDate || null,
      budget: editing.budget != null && String(editing.budget) !== '' ? Number(editing.budget) : null,
      ownerId: editing.ownerId ? Number(editing.ownerId) : null,
    };
    const ok = await call(
      () => (editing.id ? api.put(`/api/projects/${editing.id}`, body) : api.post('/api/projects', body)),
      'บันทึกแล้ว',
    );
    if (ok) {
      setEditing(null);
      load();
    }
  }

  async function remove(p: Project) {
    if (!confirmDelete(p.name)) return;
    if (await call(() => api.del(`/api/projects/${p.id}`), 'ลบแล้ว')) load();
  }

  async function addTask() {
    if (!open || !newTask.trim()) return;
    if (await call(() => api.post(`/api/projects/${open.id}/tasks`, { title: newTask.trim() }))) {
      setNewTask('');
      load();
    }
  }

  async function toggleTask(taskId: number, done: boolean) {
    if (await call(() => api.put(`/api/projects/tasks/${taskId}`, { done }))) load();
  }

  const set = (k: keyof Project, v: unknown) => setEditing((s) => ({ ...s, [k]: v }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>โปรเจกต์ (Project Plan)</h1>
          <div className="sub">ความคืบหน้าคำนวณจากงานย่อยที่ทำเสร็จ · แจ้งเตือนเมื่อใกล้ครบกำหนด</div>
        </div>
        <div className="spacer" />
        <button className="btn primary" onClick={() => setEditing({ status: 'planning', progress: 0 })}>+ เพิ่มโปรเจกต์</button>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>โปรเจกต์</th><th>สถานะ</th><th style={{ width: 170 }}>ความคืบหน้า</th><th>งานย่อย</th><th>เริ่ม</th><th>กำหนดเสร็จ</th><th>คงเหลือ</th><th className="right">งบประมาณ</th><th>ผู้รับผิดชอบ</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td>
                    <div><b>{p.name}</b></div>
                    {p.detail && <div className="sub">{p.detail}</div>}
                  </td>
                  <td><Badge text={PROJECT_STATUS_LABEL[p.status] ?? p.status} tone={TONE[p.status] ?? 'gray'} /></td>
                  <td>
                    <div className="progress"><div style={{ width: `${p.progress}%` }} /></div>
                    <div className="sub">{p.progress}%</div>
                  </td>
                  <td className="nowrap">{p.taskDone}/{p.taskTotal}</td>
                  <td className="mono nowrap">{thDate(p.startDate)}</td>
                  <td className="mono nowrap">{thDate(p.dueDate)}</td>
                  <td><DaysBadge days={p.daysLeft} /></td>
                  <td className="right">{money(p.budget)}</td>
                  <td>{p.owner?.name ?? '-'}</td>
                  <td className="nowrap">
                    <button className="btn sm" onClick={() => setOpen(p)}>งานย่อย</button>{' '}
                    <button className="btn sm" onClick={() => setEditing({ ...p, startDate: isoDate(p.startDate), dueDate: isoDate(p.dueDate) })}>แก้ไข</button>{' '}
                    <button className="btn sm danger" onClick={() => remove(p)}>ลบ</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={10}><div className="empty">ยังไม่มีโปรเจกต์</div></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {open && (
        <Modal title={`งานย่อย — ${open.name}`} onClose={() => setOpen(null)} footer={<button className="btn" onClick={() => setOpen(null)}>ปิด</button>}>
          <ul className="list-plain">
            {open.tasks.map((t) => (
              <li key={t.id} className="row">
                <label className="check" style={{ margin: 0, flex: 1 }}>
                  <input type="checkbox" checked={t.done} onChange={(e) => toggleTask(t.id, e.target.checked)} />
                  <span style={{ textDecoration: t.done ? 'line-through' : undefined, color: t.done ? 'var(--muted)' : undefined }}>
                    {t.title}
                  </span>
                </label>
                {t.dueDate && <span className="sub mono">{thDate(t.dueDate)}</span>}
              </li>
            ))}
            {open.tasks.length === 0 && <li className="muted">ยังไม่มีงานย่อย</li>}
          </ul>
          <div className="row mt">
            <input
              className="input" style={{ flex: 1 }} placeholder="เพิ่มงานย่อยใหม่..."
              value={newTask} onChange={(e) => setNewTask(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addTask()}
            />
            <button className="btn primary" onClick={addTask}>เพิ่ม</button>
          </div>
        </Modal>
      )}

      {editing && (
        <Modal
          title={editing.id ? 'แก้ไขโปรเจกต์' : 'เพิ่มโปรเจกต์'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn" onClick={() => setEditing(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={save}>บันทึก</button>
            </>
          }
        >
          <Field label="ชื่อโปรเจกต์ *"><input type="text" value={editing.name ?? ''} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="รายละเอียด"><textarea value={editing.detail ?? ''} onChange={(e) => set('detail', e.target.value)} /></Field>
          <div className="field-row">
            <Field label="สถานะ">
              <select value={editing.status ?? 'planning'} onChange={(e) => set('status', e.target.value)}>
                {Object.entries(PROJECT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="ผู้รับผิดชอบ">
              <select value={editing.ownerId ?? ''} onChange={(e) => set('ownerId', e.target.value ? Number(e.target.value) : null)}>
                <option value="">— ไม่ระบุ —</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </Field>
          </div>
          <div className="field-row">
            <Field label="วันเริ่ม"><input type="date" value={editing.startDate ?? ''} onChange={(e) => set('startDate', e.target.value)} /></Field>
            <Field label="กำหนดเสร็จ"><input type="date" value={editing.dueDate ?? ''} onChange={(e) => set('dueDate', e.target.value)} /></Field>
            <Field label="งบประมาณ (บาท)"><input type="number" value={editing.budget ?? ''} onChange={(e) => set('budget', e.target.value)} /></Field>
          </div>
        </Modal>
      )}
    </>
  );
}
