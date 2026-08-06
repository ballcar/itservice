import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Device, Incident } from '../lib/types';
import { INCIDENT_STATUS_LABEL, SEVERITY_LABEL, isoDateTimeLocal, thDateTime } from '../lib/format';
import { Badge, Field, Modal, confirmDelete, useAsync, useToast } from '../components/ui';

const SEV_TONE: Record<string, 'gray' | 'amber' | 'red'> = { low: 'gray', medium: 'amber', high: 'red', critical: 'red' };

export default function Incidents() {
  const [rows, setRows] = useState<Incident[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [status, setStatus] = useState('');
  const [editing, setEditing] = useState<Partial<Incident> | null>(null);
  const call = useAsync();
  const toast = useToast();

  const load = useCallback(() => {
    api.get<Incident[]>(`/api/incidents${status ? `?status=${status}` : ''}`).then(setRows).catch((e) => toast(e.message, 'err'));
  }, [status, toast]);

  useEffect(load, [load]);
  useEffect(() => {
    api.get<Device[]>('/api/devices').then(setDevices).catch(() => {});
    api.get<string[]>('/api/incidents/categories').then(setCategories).catch(() => {});
  }, []);

  async function save() {
    if (!editing?.title || !editing.category) return toast('ต้องกรอกหัวข้อและประเภท', 'err');
    const body = {
      title: editing.title,
      deviceId: editing.deviceId ? Number(editing.deviceId) : null,
      category: editing.category,
      severity: editing.severity ?? 'low',
      status: editing.status ?? 'open',
      detail: editing.detail ?? null,
      resolution: editing.resolution ?? null,
      occurredAt: editing.occurredAt || null,
    };
    const ok = await call(
      () => (editing.id ? api.put(`/api/incidents/${editing.id}`, body) : api.post('/api/incidents', body)),
      editing.id ? 'บันทึกแล้ว' : 'บันทึกเหตุการณ์แล้ว — ส่งแจ้งเตือนตามกฎที่ตั้งไว้',
    );
    if (ok) {
      setEditing(null);
      load();
    }
  }

  async function remove(i: Incident) {
    if (!confirmDelete(i.title)) return;
    if (await call(() => api.del(`/api/incidents/${i.id}`), 'ลบแล้ว')) load();
  }

  const set = (k: keyof Incident, v: unknown) => setEditing((s) => ({ ...s, [k]: v }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>บันทึกเหตุการณ์</h1>
          <div className="sub">เหตุการณ์ระดับสูงขึ้นไปจะถูกส่งแจ้งเตือนทันทีตามกฎที่ตั้งไว้</div>
        </div>
        <div className="spacer" />
        <select className="input" style={{ width: 160 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">ทุกสถานะ</option>
          {Object.entries(INCIDENT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <button className="btn primary" onClick={() => setEditing({ severity: 'low', status: 'open', occurredAt: isoDateTimeLocal(new Date()) })}>
          + บันทึกเหตุการณ์
        </button>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>เวลา</th><th>หัวข้อ</th><th>อุปกรณ์</th><th>ประเภท</th><th>ระดับ</th><th>สถานะ</th><th>ผู้แจ้ง</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map((i) => (
                <tr key={i.id}>
                  <td className="mono nowrap">{thDateTime(i.occurredAt)}</td>
                  <td>
                    <div><b>{i.title}</b></div>
                    {i.detail && <div className="sub">{i.detail}</div>}
                  </td>
                  <td>{i.device ? <>{i.device.name}<div className="sub mono">{i.device.assetId}</div></> : '-'}</td>
                  <td>{i.category}</td>
                  <td><Badge text={SEVERITY_LABEL[i.severity] ?? i.severity} tone={SEV_TONE[i.severity] ?? 'gray'} /></td>
                  <td>
                    <Badge
                      text={INCIDENT_STATUS_LABEL[i.status] ?? i.status}
                      tone={i.status === 'closed' || i.status === 'resolved' ? 'green' : i.status === 'investigating' ? 'amber' : 'blue'}
                    />
                  </td>
                  <td>{i.reportedBy?.name ?? '-'}</td>
                  <td className="nowrap">
                    <button className="btn sm" onClick={() => setEditing({ ...i, occurredAt: isoDateTimeLocal(i.occurredAt) })}>แก้ไข</button>{' '}
                    <button className="btn sm danger" onClick={() => remove(i)}>ลบ</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={8}><div className="empty">ยังไม่มีเหตุการณ์</div></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <Modal
          title={editing.id ? 'แก้ไขเหตุการณ์' : 'บันทึกเหตุการณ์ใหม่'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn" onClick={() => setEditing(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={save}>บันทึก</button>
            </>
          }
        >
          <Field label="หัวข้อ *"><input type="text" value={editing.title ?? ''} onChange={(e) => set('title', e.target.value)} /></Field>
          <div className="field-row">
            <Field label="อุปกรณ์">
              <select value={editing.deviceId ?? ''} onChange={(e) => set('deviceId', e.target.value ? Number(e.target.value) : null)}>
                <option value="">— ไม่ระบุ —</option>
                {devices.map((d) => <option key={d.id} value={d.id}>{d.assetId} — {d.name}</option>)}
              </select>
            </Field>
            <Field label="เวลาที่เกิด"><input type="datetime-local" value={editing.occurredAt ?? ''} onChange={(e) => set('occurredAt', e.target.value)} /></Field>
          </div>
          <div className="field-row">
            <Field label="ประเภท *">
              <select value={editing.category ?? ''} onChange={(e) => set('category', e.target.value)}>
                <option value="">— เลือก —</option>
                {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="ระดับความรุนแรง">
              <select value={editing.severity ?? 'low'} onChange={(e) => set('severity', e.target.value)}>
                {Object.entries(SEVERITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
            <Field label="สถานะ">
              <select value={editing.status ?? 'open'} onChange={(e) => set('status', e.target.value)}>
                {Object.entries(INCIDENT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
          </div>
          <Field label="รายละเอียด"><textarea value={editing.detail ?? ''} onChange={(e) => set('detail', e.target.value)} /></Field>
          <Field label="วิธีแก้ไข" hint="กรอกเมื่อปิดงาน — จะถูกส่งไปในข้อความแจ้งเตือน">
            <textarea value={editing.resolution ?? ''} onChange={(e) => set('resolution', e.target.value)} />
          </Field>
        </Modal>
      )}
    </>
  );
}
