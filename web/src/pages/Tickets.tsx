import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Device } from '../lib/types';
import { thDateTime } from '../lib/format';
import { Badge, Field, Modal, confirmDelete, useAsync, useToast } from '../components/ui';

type Ticket = {
  id: number;
  ticketNo: string;
  reporterIp: string;
  reporterName: string;
  reporterAccount: string | null;
  reporterDept: string | null;
  reporterPhone: string | null;
  viaName: string | null;
  categoryId: number | null;
  categoryName: string | null;
  detail: string;
  priority: string;
  status: string;
  statusLabel: string;
  deviceId: number | null;
  deviceName: string | null;
  acceptedByName: string | null;
  acceptedAt: string | null;
  resolution: string | null;
  doneAt: string | null;
  createdAt: string;
};

const STATUS_TONE: Record<string, 'blue' | 'amber' | 'green' | 'gray'> = {
  open: 'blue', accepted: 'amber', done: 'green', cancelled: 'gray',
};
const PRIORITY: Record<string, { label: string; tone: 'gray' | 'blue' | 'amber' | 'red' }> = {
  low: { label: 'ไม่เร่ง', tone: 'gray' },
  normal: { label: 'ปกติ', tone: 'blue' },
  high: { label: 'เร่ง', tone: 'amber' },
  urgent: { label: 'ด่วนมาก', tone: 'red' },
};

type Category = { id: number; name: string; sort: number; active: boolean; usedCount: number };

export default function Tickets() {
  const [rows, setRows] = useState<Ticket[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [closing, setClosing] = useState<Ticket | null>(null);
  const [resolution, setResolution] = useState('');
  const [deviceId, setDeviceId] = useState<number | ''>('');

  // จัดการรายการปัญหา (ตัวเลือกในช่อง "รายการปัญหา" ของหน้าแจ้งซ่อม)
  const [managing, setManaging] = useState(false);
  const [cats, setCats] = useState<Category[]>([]);
  const [newCat, setNewCat] = useState('');
  const [editCat, setEditCat] = useState<{ id: number; name: string } | null>(null);

  const call = useAsync();
  const toast = useToast();

  const load = useCallback(() => {
    const q = new URLSearchParams();
    if (status) q.set('status', status);
    if (search) q.set('search', search);
    api.get<Ticket[]>(`/api/tickets?${q}`).then(setRows).catch((e) => toast(e.message, 'err'));
  }, [status, search, toast]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    api.get<Device[]>('/api/devices').then(setDevices).catch(() => {});
  }, []);

  async function accept(t: Ticket) {
    if (await call(() => api.post(`/api/tickets/${t.id}/accept`), `รับเรื่อง ${t.ticketNo} แล้ว`)) load();
  }

  async function doClose() {
    if (!closing) return;
    if (!resolution.trim()) return toast('กรุณาระบุวิธีแก้ไข', 'err');
    const ok = await call(
      () => api.post(`/api/tickets/${closing.id}/close`, { resolution: resolution.trim(), deviceId: deviceId || null }),
      `ปิดงาน ${closing.ticketNo} แล้ว`,
    );
    if (ok) {
      setClosing(null);
      setResolution('');
      setDeviceId('');
      load();
    }
  }

  async function remove(t: Ticket) {
    if (!confirmDelete(t.ticketNo)) return;
    if (await call(() => api.del(`/api/tickets/${t.id}`), 'ลบแล้ว')) load();
  }

  /* ---------- จัดการรายการปัญหา ---------- */
  function loadCats() {
    api.get<Category[]>('/api/tickets/categories/manage').then(setCats).catch((e) => toast(e.message, 'err'));
  }

  function openManage() {
    setManaging(true);
    setNewCat('');
    setEditCat(null);
    loadCats();
  }

  async function addCat() {
    const name = newCat.trim();
    if (!name) return;
    const ok = await call(() => api.post('/api/tickets/categories', { name, sort: cats.length + 1 }), `เพิ่ม "${name}" แล้ว`);
    if (ok) { setNewCat(''); loadCats(); }
  }

  async function saveCatName() {
    if (!editCat?.name.trim()) return;
    const ok = await call(() => api.put(`/api/tickets/categories/${editCat.id}`, { name: editCat.name.trim() }), 'แก้ชื่อแล้ว');
    if (ok) { setEditCat(null); loadCats(); }
  }

  async function toggleCat(c: Category) {
    const ok = await call(
      () => api.put(`/api/tickets/categories/${c.id}`, { active: !c.active }),
      c.active ? `ปิดใช้งาน "${c.name}" แล้ว — จะไม่ขึ้นในช่องเลือก` : `เปิดใช้งาน "${c.name}" แล้ว`,
    );
    if (ok) loadCats();
  }

  async function removeCat(c: Category) {
    if (!window.confirm(`ต้องการลบรายการ "${c.name}" ใช่หรือไม่?`)) return;
    const ok = await call(() => api.del(`/api/tickets/categories/${c.id}`), 'ลบแล้ว');
    if (ok) loadCats();
  }

  // เลื่อนลำดับขึ้น/ลง แล้วบันทึกลำดับใหม่ทั้งชุด
  async function moveCat(index: number, dir: -1 | 1) {
    const next = [...cats];
    const target = index + dir;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setCats(next);
    await call(() => api.put('/api/tickets/categories/reorder', { ids: next.map((c) => c.id) }));
    loadCats();
  }

  const counts = {
    open: rows.filter((r) => r.status === 'open').length,
    accepted: rows.filter((r) => r.status === 'accepted').length,
    done: rows.filter((r) => r.status === 'done').length,
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>งานแจ้งซ่อม</h1>
          <div className="sub">
            พนักงานแจ้งเองได้ที่ <b className="mono">/#/report</b> โดยไม่ต้องล็อกอิน — ระบบรู้จักผู้แจ้งจากไอพี
          </div>
        </div>
        <div className="spacer" />
        <button className="btn" onClick={openManage}>🏷️ จัดการรายการปัญหา</button>
        <input className="input" style={{ width: 220 }} placeholder="🔍 ค้นหา เลขที่ / ชื่อ / อาการ" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input" style={{ width: 160 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">ทุกสถานะ</option>
          <option value="open">รอรับเรื่อง</option>
          <option value="accepted">กำลังดำเนินการ</option>
          <option value="done">เสร็จแล้ว</option>
          <option value="cancelled">ยกเลิก</option>
        </select>
      </div>

      <div className="stat-row">
        <div className="stat"><div className="label">รอรับเรื่อง</div><div className="value" style={{ color: counts.open ? 'var(--red)' : 'var(--green)' }}>{counts.open}</div></div>
        <div className="stat"><div className="label">กำลังดำเนินการ</div><div className="value" style={{ color: 'var(--amber)' }}>{counts.accepted}</div></div>
        <div className="stat"><div className="label">เสร็จแล้ว</div><div className="value" style={{ color: 'var(--green)' }}>{counts.done}</div></div>
        <div className="stat"><div className="label">ทั้งหมดที่แสดง</div><div className="value">{rows.length}</div></div>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>เลขที่</th><th>วันเวลาที่แจ้ง</th><th>ผู้แจ้ง</th><th>เรื่อง / อาการ</th>
                <th>ด่วน</th><th>สถานะ</th><th>ผู้รับเรื่อง</th><th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="mono nowrap"><b>{t.ticketNo}</b></td>
                  <td className="mono nowrap">{thDateTime(t.createdAt)}</td>
                  <td>
                    <div><b>{t.reporterName}</b></div>
                    <div className="sub mono">{t.reporterIp}</div>
                    {t.reporterDept && <div className="sub">{t.reporterDept}{t.reporterPhone ? ` · ต่อ ${t.reporterPhone}` : ''}</div>}
                    {t.viaName && <div className="sub" style={{ color: 'var(--amber)' }}>📌 แจ้งจากเครื่องของ {t.viaName}</div>}
                  </td>
                  <td style={{ maxWidth: 330 }}>
                    <div><b>{t.categoryName ?? '-'}</b></div>
                    <div className="sub">{t.detail}</div>
                    {t.resolution && <div className="sub" style={{ color: 'var(--green)' }}>✔ {t.resolution}</div>}
                  </td>
                  <td><Badge text={PRIORITY[t.priority]?.label ?? t.priority} tone={PRIORITY[t.priority]?.tone ?? 'gray'} /></td>
                  <td><Badge text={t.statusLabel} tone={STATUS_TONE[t.status] ?? 'gray'} /></td>
                  <td>
                    {t.acceptedByName ?? '-'}
                    {t.doneAt && <div className="sub">ปิด {thDateTime(t.doneAt)}</div>}
                  </td>
                  <td className="nowrap">
                    {t.status === 'open' && <><button className="btn sm primary" onClick={() => accept(t)}>รับเรื่อง</button>{' '}</>}
                    {t.status !== 'done' && t.status !== 'cancelled' && (
                      <><button className="btn sm success" onClick={() => { setClosing(t); setResolution(''); setDeviceId(t.deviceId ?? ''); }}>ปิดงาน</button>{' '}</>
                    )}
                    <button className="btn sm danger" onClick={() => remove(t)}>ลบ</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={8}><div className="empty">ยังไม่มีงานแจ้งซ่อม</div></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {managing && (
        <Modal
          wide
          title="จัดการรายการปัญหา"
          onClose={() => setManaging(false)}
          footer={<button className="btn" onClick={() => setManaging(false)}>ปิด</button>}
        >
          <div className="muted" style={{ marginBottom: 14 }}>
            รายการเหล่านี้คือตัวเลือกในช่อง <b>"รายการปัญหา"</b> ที่พนักงานเห็นตอนแจ้งซ่อม
            <br />
            ลำดับบนล่างตรงกับที่แสดงในช่องเลือก · แก้แล้วมีผลทันที ไม่ต้องรีสตาร์ท
          </div>

          <div className="row" style={{ marginBottom: 16 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              placeholder="พิมพ์ชื่อรายการใหม่ เช่น จอภาพ / เมาส์ / คีย์บอร์ด"
              value={newCat}
              onChange={(e) => setNewCat(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && addCat()}
            />
            <button className="btn primary" onClick={addCat}>+ เพิ่มรายการ</button>
          </div>

          <div className="table-wrap">
            <table className="data">
              <thead>
                <tr><th style={{ width: 90 }}>ลำดับ</th><th>ชื่อรายการ</th><th>ใช้ไปแล้ว</th><th>สถานะ</th><th></th></tr>
              </thead>
              <tbody>
                {cats.map((c, i) => (
                  <tr key={c.id} style={c.active ? undefined : { opacity: 0.55 }}>
                    <td className="nowrap">
                      <button className="btn sm" disabled={i === 0} onClick={() => moveCat(i, -1)} title="เลื่อนขึ้น">↑</button>{' '}
                      <button className="btn sm" disabled={i === cats.length - 1} onClick={() => moveCat(i, 1)} title="เลื่อนลง">↓</button>
                    </td>
                    <td>
                      {editCat?.id === c.id ? (
                        <div className="row" style={{ flexWrap: 'nowrap' }}>
                          <input
                            className="input"
                            autoFocus
                            value={editCat.name}
                            onChange={(e) => setEditCat({ id: c.id, name: e.target.value })}
                            onKeyDown={(e) => { if (e.key === 'Enter') saveCatName(); if (e.key === 'Escape') setEditCat(null); }}
                          />
                          <button className="btn sm primary" onClick={saveCatName}>บันทึก</button>
                          <button className="btn sm" onClick={() => setEditCat(null)}>ยกเลิก</button>
                        </div>
                      ) : (
                        <b>{c.name}</b>
                      )}
                    </td>
                    <td className="nowrap">{c.usedCount > 0 ? `${c.usedCount} ใบ` : <span className="muted">ยังไม่มี</span>}</td>
                    <td>
                      {c.active
                        ? <Badge text="แสดงในช่องเลือก" tone="green" />
                        : <Badge text="ซ่อนไว้" tone="gray" />}
                    </td>
                    <td className="nowrap">
                      <button className="btn sm" onClick={() => setEditCat({ id: c.id, name: c.name })}>แก้ชื่อ</button>{' '}
                      <button className="btn sm" onClick={() => toggleCat(c)}>{c.active ? 'ซ่อน' : 'แสดง'}</button>{' '}
                      <button
                        className="btn sm danger"
                        disabled={c.usedCount > 0}
                        title={c.usedCount > 0 ? 'ลบไม่ได้เพราะมีใบแจ้งใช้อยู่ — ใช้ปุ่ม "ซ่อน" แทน' : 'ลบรายการนี้'}
                        onClick={() => removeCat(c)}
                      >ลบ</button>
                    </td>
                  </tr>
                ))}
                {cats.length === 0 && <tr><td colSpan={5}><div className="empty">ยังไม่มีรายการ</div></td></tr>}
              </tbody>
            </table>
          </div>

          <div className="card tint-card warn" style={{ marginTop: 14 }}>
            <div className="card-body" style={{ fontSize: 13 }}>
              💡 <b>ซ่อน vs ลบ:</b> รายการที่เคยถูกใช้แล้วจะ<b>ลบไม่ได้</b> (ใบแจ้งเก่าจะเสียประวัติ)
              ให้กด <b>"ซ่อน"</b> แทน — รายการจะหายจากช่องเลือกของพนักงาน แต่ใบเก่ายังแสดงชื่อรายการครบ
            </div>
          </div>
        </Modal>
      )}

      {closing && (
        <Modal
          title={`ปิดงาน ${closing.ticketNo}`}
          onClose={() => setClosing(null)}
          footer={
            <>
              <button className="btn" onClick={() => setClosing(null)}>ยกเลิก</button>
              <button className="btn success" onClick={doClose}>ปิดงาน</button>
            </>
          }
        >
          <div className="muted" style={{ marginBottom: 12 }}>
            ผู้แจ้ง: <b>{closing.reporterName}</b> ({closing.reporterIp})<br />
            อาการ: {closing.detail}
          </div>
          <Field label="วิธีแก้ไข *" hint="ข้อความนี้จะแสดงให้ผู้แจ้งเห็น และถูกส่งไปในการแจ้งเตือน">
            <textarea value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="เช่น เปลี่ยนสาย LAN ใหม่ ทดสอบใช้งานได้ปกติ" />
          </Field>
          <Field label="ผูกกับอุปกรณ์ในทะเบียน" hint="ไม่บังคับ — ใช้ดูประวัติซ่อมรายเครื่องภายหลัง">
            <select value={deviceId} onChange={(e) => setDeviceId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">— ไม่ระบุ —</option>
              {devices.map((d) => <option key={d.id} value={d.id}>{d.assetId} — {d.name}</option>)}
            </select>
          </Field>
        </Modal>
      )}
    </>
  );
}
