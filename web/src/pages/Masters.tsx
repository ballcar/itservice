import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Masters as M } from '../lib/types';
import { Badge, Field, Modal, confirmDelete, useAsync, useToast } from '../components/ui';

type Kind = 'groups' | 'statuses' | 'vendors' | 'departments';
type Row = Record<string, unknown> & { id?: number; name?: string };

const TABS: { kind: Kind; label: string }[] = [
  { kind: 'groups', label: '📦 กลุ่มอุปกรณ์' },
  { kind: 'statuses', label: '🚦 สถานะ' },
  { kind: 'vendors', label: '🏢 Vendor' },
  { kind: 'departments', label: '🏛️ แผนก' },
];

export default function Masters() {
  const [tab, setTab] = useState<Kind>('groups');
  const [data, setData] = useState<M | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const call = useAsync();
  const toast = useToast();

  const load = useCallback(() => {
    api.get<M>('/api/masters').then(setData).catch((e) => toast(e.message, 'err'));
  }, [toast]);

  useEffect(load, [load]);

  async function save() {
    if (!editing?.name) return toast('ต้องกรอกชื่อ', 'err');
    const body = { ...editing };
    delete body.id;
    const ok = await call(
      () => (editing.id ? api.put(`/api/masters/${tab}/${editing.id}`, body) : api.post(`/api/masters/${tab}`, body)),
      'บันทึกแล้ว',
    );
    if (ok) {
      setEditing(null);
      load();
    }
  }

  async function remove(r: Row) {
    if (!confirmDelete(String(r.name))) return;
    const ok = await call(() => api.del(`/api/masters/${tab}/${r.id}`), 'ลบแล้ว');
    if (ok) load();
  }

  const rows: Row[] = (data?.[tab] as Row[] | undefined) ?? [];
  const set = (k: string, v: unknown) => setEditing((s) => ({ ...s, [k]: v }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>ข้อมูลหลัก</h1>
          <div className="sub">กลุ่ม / สถานะ / Vendor / แผนก — ใช้เติมในหน้าจัดการอุปกรณ์</div>
        </div>
        <div className="spacer" />
        <button className="btn primary" onClick={() => setEditing(tab === 'statuses' ? { color: '#22c55e', isProblem: false } : tab === 'groups' ? { color: '#3b82f6' } : {})}>
          + เพิ่มรายการ
        </button>
      </div>

      <div className="toolbar">
        {TABS.map((t) => (
          <button key={t.kind} className={`btn${tab === t.kind ? ' primary' : ''}`} onClick={() => setTab(t.kind)}>{t.label}</button>
        ))}
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>ชื่อ</th>
                {tab === 'statuses' && <th>นับเป็นปัญหา</th>}
                {tab === 'vendors' && <><th>ผู้ติดต่อ</th><th>โทรศัพท์</th><th>อีเมล</th></>}
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    {(tab === 'groups' || tab === 'statuses') && r.color
                      ? <Badge text={String(r.name)} color={String(r.color)} />
                      : <b>{String(r.name)}</b>}
                  </td>
                  {tab === 'statuses' && <td>{r.isProblem ? <Badge text="ใช่" tone="red" /> : <span className="muted">ไม่</span>}</td>}
                  {tab === 'vendors' && (
                    <>
                      <td>{(r.contact as string) ?? '-'}</td>
                      <td className="mono">{(r.phone as string) ?? '-'}</td>
                      <td>{(r.email as string) ?? '-'}</td>
                    </>
                  )}
                  <td className="nowrap">
                    <button className="btn sm" onClick={() => setEditing(r)}>แก้ไข</button>{' '}
                    <button className="btn sm danger" onClick={() => remove(r)}>ลบ</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={6}><div className="empty">ยังไม่มีข้อมูล</div></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <Modal
          title={editing.id ? 'แก้ไข' : 'เพิ่มรายการ'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn" onClick={() => setEditing(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={save}>บันทึก</button>
            </>
          }
        >
          <Field label="ชื่อ *"><input type="text" value={String(editing.name ?? '')} onChange={(e) => set('name', e.target.value)} /></Field>

          {(tab === 'groups' || tab === 'statuses') && (
            <Field label="สี">
              <input type="color" value={String(editing.color ?? '#3b82f6')} onChange={(e) => set('color', e.target.value)} style={{ width: 80, height: 38 }} />
            </Field>
          )}

          {tab === 'statuses' && (
            <label className="check">
              <input type="checkbox" checked={!!editing.isProblem} onChange={(e) => set('isProblem', e.target.checked)} />
              นับเป็น "ระบบมีปัญหา" บนแดชบอร์ด
            </label>
          )}

          {tab === 'vendors' && (
            <>
              <div className="field-row">
                <Field label="ผู้ติดต่อ"><input type="text" value={String(editing.contact ?? '')} onChange={(e) => set('contact', e.target.value)} /></Field>
                <Field label="โทรศัพท์"><input type="text" value={String(editing.phone ?? '')} onChange={(e) => set('phone', e.target.value)} /></Field>
              </div>
              <Field label="อีเมล"><input type="text" value={String(editing.email ?? '')} onChange={(e) => set('email', e.target.value)} /></Field>
              <Field label="หมายเหตุ"><textarea value={String(editing.note ?? '')} onChange={(e) => set('note', e.target.value)} /></Field>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
