import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Device, MaContract, Masters } from '../lib/types';
import { isoDate, money, thDate } from '../lib/format';
import { DaysBadge, Field, Modal, confirmDelete, useAsync, useToast } from '../components/ui';

type Filter = 'all' | 'expired' | 'soon' | 'ok';

export default function Ma() {
  const [rows, setRows] = useState<MaContract[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [masters, setMasters] = useState<Masters | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState<Partial<MaContract> | null>(null);
  const run = useAsync();
  const toast = useToast();

  function load() {
    api.get<MaContract[]>('/api/devices/ma/all').then(setRows).catch((e) => toast(e.message, 'err'));
  }

  useEffect(() => {
    load();
    api.get<Device[]>('/api/devices').then(setDevices).catch(() => {});
    api.get<Masters>('/api/masters').then(setMasters).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = rows.filter((r) => {
    const d = r.daysLeft ?? 0;
    if (filter === 'expired') return d < 0;
    if (filter === 'soon') return d >= 0 && d <= 90;
    if (filter === 'ok') return d > 90;
    return true;
  });

  const counts = {
    all: rows.length,
    expired: rows.filter((r) => (r.daysLeft ?? 0) < 0).length,
    soon: rows.filter((r) => (r.daysLeft ?? 0) >= 0 && (r.daysLeft ?? 0) <= 90).length,
    ok: rows.filter((r) => (r.daysLeft ?? 0) > 90).length,
  };

  async function save() {
    if (!editing?.deviceId || !editing.endDate) return toast('ต้องเลือกอุปกรณ์และวันหมดอายุ', 'err');
    const body = {
      deviceId: Number(editing.deviceId),
      vendorId: editing.vendorId ? Number(editing.vendorId) : null,
      contractNo: editing.contractNo ?? null,
      startDate: editing.startDate || null,
      endDate: editing.endDate,
      cost: editing.cost != null && String(editing.cost) !== '' ? Number(editing.cost) : null,
      coverage: editing.coverage ?? null,
      note: editing.note ?? null,
    };
    const ok = await run(
      () => (editing.id ? api.put(`/api/devices/ma/${editing.id}`, body) : api.post('/api/devices/ma', body)),
      'บันทึกสัญญาแล้ว',
    );
    if (ok) {
      setEditing(null);
      load();
    }
  }

  async function remove(c: MaContract) {
    if (!confirmDelete(`สัญญาของ ${c.device?.name ?? ''}`)) return;
    if (await run(() => api.del(`/api/devices/ma/${c.id}`), 'ลบแล้ว')) load();
  }

  // ต่อสัญญา: เปิดฟอร์มใหม่โดยเลื่อนวันหมดอายุไปอีก 1 ปี
  function renew(c: MaContract) {
    const next = new Date(c.endDate);
    next.setFullYear(next.getFullYear() + 1);
    setEditing({
      deviceId: c.deviceId, vendorId: c.vendorId, coverage: c.coverage,
      startDate: isoDate(c.endDate), endDate: isoDate(next), cost: c.cost,
    });
  }

  const set = (k: keyof MaContract, v: unknown) => setEditing((s) => ({ ...s, [k]: v }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>ภาพรวมสัญญา MA / ประกัน</h1>
          <div className="sub">1 อุปกรณ์มีได้หลายสัญญา — ต่ออายุ = เพิ่มสัญญาใหม่ ประวัติเดิมยังอยู่</div>
        </div>
        <div className="spacer" />
        <button className="btn primary" onClick={() => setEditing({ endDate: '' })}>+ เพิ่มสัญญา</button>
      </div>

      <div className="toolbar">
        {([
          ['all', `ทั้งหมด (${counts.all})`],
          ['expired', `🔴 หมดอายุ (${counts.expired})`],
          ['soon', `🟡 ใกล้หมด 90 วัน (${counts.soon})`],
          ['ok', `🟢 ปกติ (${counts.ok})`],
        ] as [Filter, string][]).map(([k, label]) => (
          <button key={k} className={`btn${filter === k ? ' primary' : ''}`} onClick={() => setFilter(k)}>{label}</button>
        ))}
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>อุปกรณ์</th><th>เลขที่สัญญา</th><th>เริ่ม</th><th>หมดอายุ</th>
                <th>คงเหลือ</th><th>Vendor</th><th>ขอบเขต</th><th className="right">มูลค่า</th><th></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div><b>{c.device?.name}</b></div>
                    <div className="sub mono">{c.device?.assetId}</div>
                  </td>
                  <td className="mono">{c.contractNo ?? '-'}</td>
                  <td className="mono nowrap">{thDate(c.startDate)}</td>
                  <td className="mono nowrap">{thDate(c.endDate)}</td>
                  <td><DaysBadge days={c.daysLeft} /></td>
                  <td>{c.vendor?.name ?? '-'}</td>
                  <td>{c.coverage ?? '-'}</td>
                  <td className="right">{money(c.cost)}</td>
                  <td className="nowrap">
                    <button className="btn sm" onClick={() => renew(c)}>ต่ออายุ</button>{' '}
                    <button className="btn sm" onClick={() => setEditing({ ...c, startDate: isoDate(c.startDate), endDate: isoDate(c.endDate) })}>แก้ไข</button>{' '}
                    <button className="btn sm danger" onClick={() => remove(c)}>ลบ</button>
                  </td>
                </tr>
              ))}
              {filtered.length === 0 && <tr><td colSpan={9}><div className="empty">ไม่มีสัญญาในกลุ่มนี้</div></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <Modal
          title={editing.id ? 'แก้ไขสัญญา MA' : 'เพิ่มสัญญา MA'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn" onClick={() => setEditing(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={save}>บันทึก</button>
            </>
          }
        >
          <Field label="อุปกรณ์ *">
            <select value={editing.deviceId ?? ''} onChange={(e) => set('deviceId', Number(e.target.value))}>
              <option value="">— เลือกอุปกรณ์ —</option>
              {devices.map((d) => <option key={d.id} value={d.id}>{d.assetId} — {d.name}</option>)}
            </select>
          </Field>
          <div className="field-row">
            <Field label="วันเริ่มสัญญา"><input type="date" value={editing.startDate ?? ''} onChange={(e) => set('startDate', e.target.value)} /></Field>
            <Field label="วันหมดอายุ *"><input type="date" value={editing.endDate ?? ''} onChange={(e) => set('endDate', e.target.value)} /></Field>
          </div>
          <div className="field-row">
            <Field label="Vendor">
              <select value={editing.vendorId ?? ''} onChange={(e) => set('vendorId', e.target.value ? Number(e.target.value) : null)}>
                <option value="">— ไม่ระบุ —</option>
                {masters?.vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </Field>
            <Field label="เลขที่สัญญา"><input type="text" value={editing.contractNo ?? ''} onChange={(e) => set('contractNo', e.target.value)} /></Field>
          </div>
          <div className="field-row">
            <Field label="ขอบเขตการดูแล" hint="เช่น 8x5 NBD, 24x7 4hr"><input type="text" value={editing.coverage ?? ''} onChange={(e) => set('coverage', e.target.value)} /></Field>
            <Field label="มูลค่าสัญญา (บาท)"><input type="number" value={editing.cost ?? ''} onChange={(e) => set('cost', e.target.value)} /></Field>
          </div>
          <Field label="หมายเหตุ"><textarea value={editing.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
        </Modal>
      )}
    </>
  );
}
