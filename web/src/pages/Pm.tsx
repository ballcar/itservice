import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Device, PmPlan } from '../lib/types';
import { FREQUENCY_LABEL, isoDate, thDate } from '../lib/format';
import { DaysBadge, Field, Modal, confirmDelete, useAsync, useToast } from '../components/ui';

export default function Pm() {
  const [rows, setRows] = useState<PmPlan[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [editing, setEditing] = useState<Partial<PmPlan> | null>(null);
  const call = useAsync();
  const toast = useToast();

  const load = useCallback(() => {
    api.get<PmPlan[]>('/api/pm').then(setRows).catch((e) => toast(e.message, 'err'));
  }, [toast]);

  useEffect(load, [load]);
  useEffect(() => {
    api.get<Device[]>('/api/devices').then(setDevices).catch(() => {});
  }, []);

  async function save() {
    if (!editing?.title || !editing.nextDue) return toast('ต้องกรอกชื่องานและวันครบกำหนด', 'err');
    const body = {
      title: editing.title,
      deviceId: editing.deviceId ? Number(editing.deviceId) : null,
      frequency: editing.frequency ?? 'monthly',
      nextDue: editing.nextDue,
      assignee: editing.assignee ?? null,
      checklist: editing.checklist ?? null,
      active: editing.active ?? true,
    };
    const ok = await call(
      () => (editing.id ? api.put(`/api/pm/${editing.id}`, body) : api.post('/api/pm', body)),
      'บันทึกแผนแล้ว',
    );
    if (ok) {
      setEditing(null);
      load();
    }
  }

  async function markDone(p: PmPlan) {
    const note = window.prompt(`บันทึกผลการทำ PM "${p.title}"\n(ระบบจะเลื่อนกำหนดถัดไปให้อัตโนมัติ)`, '');
    if (note === null) return;
    if (await call(() => api.post(`/api/pm/${p.id}/done`, { note }), 'บันทึกแล้ว — เลื่อนกำหนดถัดไปให้แล้ว')) load();
  }

  async function remove(p: PmPlan) {
    if (!confirmDelete(p.title)) return;
    if (await call(() => api.del(`/api/pm/${p.id}`), 'ลบแล้ว')) load();
  }

  const set = (k: keyof PmPlan, v: unknown) => setEditing((s) => ({ ...s, [k]: v }));
  const overdue = rows.filter((r) => r.daysLeft < 0).length;
  const soon = rows.filter((r) => r.daysLeft >= 0 && r.daysLeft <= 7).length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>แผนงานซ่อมบำรุง (PM)</h1>
          <div className="sub">กดปุ่ม "ทำเสร็จแล้ว" ระบบจะบันทึกประวัติ + เลื่อนกำหนดถัดไปตามความถี่ให้เอง</div>
        </div>
        <div className="spacer" />
        <button className="btn primary" onClick={() => setEditing({ frequency: 'monthly', active: true, nextDue: isoDate(new Date()) })}>
          + เพิ่มแผน PM
        </button>
      </div>

      <div className="stat-row">
        <div className="stat"><div className="label">แผนทั้งหมด</div><div className="value">{rows.length}</div></div>
        <div className="stat"><div className="label">เลยกำหนด</div><div className="value" style={{ color: overdue ? 'var(--red)' : 'var(--green)' }}>{overdue}</div></div>
        <div className="stat"><div className="label">ครบกำหนดใน 7 วัน</div><div className="value" style={{ color: soon ? 'var(--amber)' : 'var(--green)' }}>{soon}</div></div>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>งาน</th><th>อุปกรณ์</th><th>ความถี่</th><th>ทำล่าสุด</th><th>ครบกำหนด</th><th>คงเหลือ</th><th>ผู้รับผิดชอบ</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map((p) => (
                <tr key={p.id}>
                  <td><b>{p.title}</b></td>
                  <td>{p.device ? <>{p.device.name}<div className="sub mono">{p.device.assetId}</div></> : '-'}</td>
                  <td className="nowrap">{FREQUENCY_LABEL[p.frequency] ?? p.frequency}</td>
                  <td className="mono nowrap">{thDate(p.lastDone)}</td>
                  <td className="mono nowrap">{thDate(p.nextDue)}</td>
                  <td><DaysBadge days={p.daysLeft} /></td>
                  <td>{p.assignee ?? '-'}</td>
                  <td className="nowrap">
                    <button className="btn sm success" onClick={() => markDone(p)}>✓ ทำเสร็จแล้ว</button>{' '}
                    <button className="btn sm" onClick={() => setEditing({ ...p, nextDue: isoDate(p.nextDue) })}>แก้ไข</button>{' '}
                    <button className="btn sm danger" onClick={() => remove(p)}>ลบ</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={8}><div className="empty">ยังไม่มีแผน PM</div></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <Modal
          title={editing.id ? 'แก้ไขแผน PM' : 'เพิ่มแผน PM'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn" onClick={() => setEditing(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={save}>บันทึก</button>
            </>
          }
        >
          <Field label="ชื่องาน *"><input type="text" value={editing.title ?? ''} onChange={(e) => set('title', e.target.value)} /></Field>
          <div className="field-row">
            <Field label="อุปกรณ์">
              <select value={editing.deviceId ?? ''} onChange={(e) => set('deviceId', e.target.value ? Number(e.target.value) : null)}>
                <option value="">— ไม่ระบุ —</option>
                {devices.map((d) => <option key={d.id} value={d.id}>{d.assetId} — {d.name}</option>)}
              </select>
            </Field>
            <Field label="ความถี่">
              <select value={editing.frequency ?? 'monthly'} onChange={(e) => set('frequency', e.target.value)}>
                {Object.entries(FREQUENCY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
          </div>
          <div className="field-row">
            <Field label="ครบกำหนดครั้งถัดไป *"><input type="date" value={editing.nextDue ?? ''} onChange={(e) => set('nextDue', e.target.value)} /></Field>
            <Field label="ผู้รับผิดชอบ"><input type="text" value={editing.assignee ?? ''} onChange={(e) => set('assignee', e.target.value)} /></Field>
          </div>
          <Field label="ขั้นตอนการทำ" hint="บรรทัดละ 1 ข้อ">
            <textarea value={editing.checklist ?? ''} onChange={(e) => set('checklist', e.target.value)} />
          </Field>
          <label className="check">
            <input type="checkbox" checked={editing.active ?? true} onChange={(e) => set('active', e.target.checked)} />
            เปิดใช้งาน (แจ้งเตือนเมื่อถึงกำหนด)
          </label>
        </Modal>
      )}
    </>
  );
}
