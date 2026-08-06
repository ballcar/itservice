import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Device, Masters } from '../lib/types';
import { Badge, DaysBadge, Field, Modal, confirmDelete, useAsync, useToast } from '../components/ui';

const EMPTY: Partial<Device> = { assetId: '', name: '', showOnDash: true, active: true };

export default function Devices() {
  const [rows, setRows] = useState<Device[]>([]);
  const [masters, setMasters] = useState<Masters | null>(null);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Partial<Device> | null>(null);
  const [page, setPage] = useState(1);
  const perPage = 15;
  const run = useAsync();
  const toast = useToast();

  function load() {
    api
      .get<Device[]>(`/api/devices${search ? `?search=${encodeURIComponent(search)}` : ''}`)
      .then(setRows)
      .catch((e) => toast(e.message, 'err'));
  }

  useEffect(() => {
    api.get<Masters>('/api/masters').then(setMasters).catch(() => {});
  }, []);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  async function save() {
    if (!editing?.assetId || !editing.name) return toast('ต้องกรอกรหัสทรัพย์สินและชื่ออุปกรณ์', 'err');
    const body = { ...editing };
    delete (body as Record<string, unknown>).id;
    delete (body as Record<string, unknown>).group;
    delete (body as Record<string, unknown>).status;
    delete (body as Record<string, unknown>).vendor;
    delete (body as Record<string, unknown>).department;
    delete (body as Record<string, unknown>).contracts;
    delete (body as Record<string, unknown>).latestMa;
    delete (body as Record<string, unknown>).maDaysLeft;

    const ok = await run(
      () => (editing.id ? api.put(`/api/devices/${editing.id}`, body) : api.post('/api/devices', body)),
      editing.id ? 'บันทึกแล้ว' : 'เพิ่มอุปกรณ์แล้ว',
    );
    if (ok) {
      setEditing(null);
      load();
    }
  }

  async function remove(d: Device) {
    if (!confirmDelete(`${d.assetId} ${d.name}`)) return;
    if (await run(() => api.del(`/api/devices/${d.id}`), 'ลบแล้ว')) load();
  }

  const shown = rows.slice((page - 1) * perPage, page * perPage);
  const pages = Math.max(1, Math.ceil(rows.length / perPage));
  const set = (k: keyof Device, v: unknown) => setEditing((s) => ({ ...s, [k]: v }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>จัดการอุปกรณ์ (Device) — {rows.length} รายการ</h1>
          <div className="sub">ทรัพย์สิน IT ทั้งหมด พร้อมสัญญา MA · เลือกแสดงบนแดชบอร์ดได้</div>
        </div>
        <div className="spacer" />
        <input
          className="input search" style={{ width: 240 }}
          placeholder="🔍 ค้นหา ชื่อ / IP / Asset ID"
          value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }}
        />
        <button className="btn primary" onClick={() => setEditing({ ...EMPTY })}>+ เพิ่มอุปกรณ์</button>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>Asset ID</th><th>อุปกรณ์</th><th>Type</th><th>IP</th><th>MAC</th>
                <th>สาขา / ตำแหน่ง</th><th>ผู้ครอบครอง</th><th>สถานะ</th><th>Vendor</th><th>MA</th><th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((d) => (
                <tr key={d.id}>
                  <td className="mono">{d.assetId}</td>
                  <td>
                    <div><b>{d.name}</b></div>
                    {d.model && <div className="sub">{d.model}</div>}
                  </td>
                  <td>{d.type ?? '-'}</td>
                  <td className="mono">{d.ip ?? '-'}</td>
                  <td className="mono sub">{d.mac ?? '-'}</td>
                  <td>
                    <div>{d.site ?? '-'}</div>
                    {d.location && <div className="sub">{d.location}</div>}
                  </td>
                  <td>{d.owner ?? '-'}</td>
                  <td>{d.status ? <Badge text={d.status.name} color={d.status.color} /> : '-'}</td>
                  <td>{d.vendor?.name ?? '-'}</td>
                  <td><DaysBadge days={d.maDaysLeft} /></td>
                  <td className="nowrap">
                    <button className="btn sm" onClick={() => setEditing(d)}>แก้ไข</button>{' '}
                    <button className="btn sm danger" onClick={() => remove(d)}>ลบ</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr><td colSpan={11}><div className="empty">ยังไม่มีอุปกรณ์</div></td></tr>
              )}
            </tbody>
          </table>
        </div>

        {pages > 1 && (
          <div className="card-head" style={{ borderTop: '1px solid var(--border)', borderBottom: 'none' }}>
            <span className="muted">
              {(page - 1) * perPage + 1}-{Math.min(page * perPage, rows.length)} จาก {rows.length}
            </span>
            <span className="spacer" />
            <button className="btn sm" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>‹</button>
            <span style={{ padding: '0 10px' }}>{page} / {pages}</span>
            <button className="btn sm" disabled={page === pages} onClick={() => setPage((p) => p + 1)}>›</button>
          </div>
        )}
      </div>

      {editing && (
        <Modal
          wide
          title={editing.id ? `แก้ไขอุปกรณ์ ${editing.assetId}` : 'เพิ่มอุปกรณ์ใหม่'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn" onClick={() => setEditing(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={save}>บันทึก</button>
            </>
          }
        >
          <div className="field-row">
            <Field label="รหัสทรัพย์สิน *"><input type="text" value={editing.assetId ?? ''} onChange={(e) => set('assetId', e.target.value)} placeholder="SER-001" /></Field>
            <Field label="ชื่ออุปกรณ์ *"><input type="text" value={editing.name ?? ''} onChange={(e) => set('name', e.target.value)} /></Field>
            <Field label="รุ่น / Model"><input type="text" value={editing.model ?? ''} onChange={(e) => set('model', e.target.value)} /></Field>
          </div>
          <div className="field-row">
            <Field label="Type"><input type="text" value={editing.type ?? ''} onChange={(e) => set('type', e.target.value)} placeholder="Server / Storage / Firewall" /></Field>
            <Field label="IP Address"><input type="text" value={editing.ip ?? ''} onChange={(e) => set('ip', e.target.value)} /></Field>
            <Field label="MAC Address"><input type="text" value={editing.mac ?? ''} onChange={(e) => set('mac', e.target.value)} /></Field>
          </div>
          <div className="field-row">
            <Field label="สาขา / Site"><input type="text" value={editing.site ?? ''} onChange={(e) => set('site', e.target.value)} /></Field>
            <Field label="ตำแหน่งที่ตั้ง"><input type="text" value={editing.location ?? ''} onChange={(e) => set('location', e.target.value)} /></Field>
            <Field label="ผู้ครอบครอง / บัญชี"><input type="text" value={editing.owner ?? ''} onChange={(e) => set('owner', e.target.value)} /></Field>
          </div>
          <div className="field-row">
            <Field label="กลุ่ม">
              <select value={editing.groupId ?? ''} onChange={(e) => set('groupId', e.target.value ? Number(e.target.value) : null)}>
                <option value="">— ไม่ระบุ —</option>
                {masters?.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </Field>
            <Field label="สถานะ">
              <select value={editing.statusId ?? ''} onChange={(e) => set('statusId', e.target.value ? Number(e.target.value) : null)}>
                <option value="">— ไม่ระบุ —</option>
                {masters?.statuses.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Field>
            <Field label="Vendor">
              <select value={editing.vendorId ?? ''} onChange={(e) => set('vendorId', e.target.value ? Number(e.target.value) : null)}>
                <option value="">— ไม่ระบุ —</option>
                {masters?.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </Field>
            <Field label="แผนก">
              <select value={editing.departmentId ?? ''} onChange={(e) => set('departmentId', e.target.value ? Number(e.target.value) : null)}>
                <option value="">— ไม่ระบุ —</option>
                {masters?.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </Field>
          </div>
          <Field label="หมายเหตุ"><textarea value={editing.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
          <label className="check">
            <input type="checkbox" checked={editing.showOnDash ?? true} onChange={(e) => set('showOnDash', e.target.checked)} />
            แสดงบนแดชบอร์ด
          </label>
          <label className="check">
            <input type="checkbox" checked={editing.active ?? true} onChange={(e) => set('active', e.target.checked)} />
            ใช้งานอยู่
          </label>
        </Modal>
      )}
    </>
  );
}
