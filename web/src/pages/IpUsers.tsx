import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Badge, Field, Modal, confirmDelete, useAsync, useToast } from '../components/ui';

type IpUser = {
  id: number;
  ip: string;
  name: string;
  nickname?: string | null;
  account?: string | null;
  email?: string | null;
  department?: string | null;
  phone?: string | null;
  location?: string | null;
  note?: string | null;
  active: boolean;
};

export default function IpUsers() {
  const [rows, setRows] = useState<IpUser[]>([]);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Partial<IpUser> | null>(null);
  const [importing, setImporting] = useState(false);
  const [importText, setImportText] = useState('');
  const call = useAsync();
  const toast = useToast();

  const load = useCallback(() => {
    api
      .get<IpUser[]>(`/api/ip-users${search ? `?search=${encodeURIComponent(search)}` : ''}`)
      .then(setRows)
      .catch((e) => toast(e.message, 'err'));
  }, [search, toast]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  async function save() {
    if (!editing?.ip || !editing.name) return toast('ต้องกรอกไอพีและชื่อ', 'err');
    const body = { ...editing };
    delete (body as Record<string, unknown>).id;
    const ok = await call(
      () => (editing.id ? api.put(`/api/ip-users/${editing.id}`, body) : api.post('/api/ip-users', body)),
      'บันทึกแล้ว',
    );
    if (ok) {
      setEditing(null);
      load();
    }
  }

  async function remove(u: IpUser) {
    if (!confirmDelete(`${u.ip} — ${u.name}`)) return;
    if (await call(() => api.del(`/api/ip-users/${u.id}`), 'ลบแล้ว')) load();
  }

  async function doImport() {
    const r = await api
      .post<{ added: number; updated: number; errors: string[] }>('/api/ip-users/import', { text: importText })
      .catch((e) => {
        toast((e as Error).message, 'err');
        return null;
      });
    if (!r) return;
    toast(`เพิ่ม ${r.added} รายการ · แก้ไข ${r.updated} รายการ${r.errors.length ? ` · ข้าม ${r.errors.length}` : ''}`, 'ok');
    if (r.errors.length) console.warn(r.errors);
    setImporting(false);
    setImportText('');
    load();
  }

  const set = (k: keyof IpUser, v: unknown) => setEditing((s) => ({ ...s, [k]: v }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>ทะเบียนไอพี → พนักงาน — {rows.length} รายการ</h1>
          <div className="sub">ใช้ให้ระบบรู้ว่าเครื่องไหนคือใคร ตอนพนักงานแจ้งซ่อมจะได้ไม่ต้องพิมพ์ชื่อเอง</div>
        </div>
        <div className="spacer" />
        <input className="input" style={{ width: 220 }} placeholder="🔍 ค้นหา ไอพี / ชื่อ / แผนก" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button className="btn" onClick={() => setImporting(true)}>📥 นำเข้าหลายรายการ</button>
        <button className="btn primary" onClick={() => setEditing({ active: true })}>+ เพิ่มไอพี</button>
      </div>

      <div className="card tint-card warn" style={{ marginBottom: 16 }}>
        <div className="card-body" style={{ fontSize: 13 }}>
          ⚠️ <b>ข้อควรรู้:</b> การระบุตัวตนด้วยไอพีเป็นแค่ความสะดวก <b>ไม่ใช่การยืนยันตัวตน</b> —
          ใครที่อยู่ในวง LAN ตั้งไอพีซ้ำก็แจ้งแทนคนอื่นได้ ระบบจึงเปิดให้ไอพีทำได้แค่แจ้งซ่อมและดูงานตัวเองเท่านั้น
          เมนูอื่นยังต้องล็อกอินตามปกติ
          <br />
          💡 ถ้าเครือข่ายใช้ DHCP ไอพีจะเปลี่ยนไปเรื่อยๆ ควรจอง IP ให้เครื่อง (DHCP Reservation) หรือตั้ง IP คงที่ ทะเบียนนี้จึงจะแม่น
        </div>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>ไอพี</th><th>ชื่อ-นามสกุล</th><th>ชื่อบัญชี</th><th>แผนก</th><th>เบอร์ต่อ</th><th>ที่ตั้งเครื่อง</th><th>สถานะ</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td className="mono"><b>{u.ip}</b></td>
                  <td>
                    <div>{u.name}</div>
                    {u.nickname && <div className="sub">({u.nickname})</div>}
                  </td>
                  <td className="mono">{u.account ?? '-'}</td>
                  <td>{u.department ?? '-'}</td>
                  <td className="mono">{u.phone ?? '-'}</td>
                  <td>{u.location ?? '-'}</td>
                  <td>{u.active ? <Badge text="ใช้งาน" tone="green" /> : <Badge text="ปิด" tone="gray" />}</td>
                  <td className="nowrap">
                    <button className="btn sm" onClick={() => setEditing(u)}>แก้ไข</button>{' '}
                    <button className="btn sm danger" onClick={() => remove(u)}>ลบ</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={8}><div className="empty">ยังไม่มีข้อมูล</div></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {editing && (
        <Modal
          title={editing.id ? `แก้ไข ${editing.ip}` : 'เพิ่มไอพีใหม่'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn" onClick={() => setEditing(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={save}>บันทึก</button>
            </>
          }
        >
          <div className="field-row">
            <Field label="ไอพี *"><input type="text" value={editing.ip ?? ''} onChange={(e) => set('ip', e.target.value)} placeholder="192.168.1.23" /></Field>
            <Field label="ชื่อ-นามสกุล *"><input type="text" value={editing.name ?? ''} onChange={(e) => set('name', e.target.value)} /></Field>
          </div>
          <div className="field-row">
            <Field label="ชื่อเล่น"><input type="text" value={editing.nickname ?? ''} onChange={(e) => set('nickname', e.target.value)} /></Field>
            <Field label="ชื่อบัญชี" hint="เช่น somchai.ka"><input type="text" value={editing.account ?? ''} onChange={(e) => set('account', e.target.value)} /></Field>
          </div>
          <div className="field-row">
            <Field label="แผนก"><input type="text" value={editing.department ?? ''} onChange={(e) => set('department', e.target.value)} /></Field>
            <Field label="เบอร์ต่อ"><input type="text" value={editing.phone ?? ''} onChange={(e) => set('phone', e.target.value)} /></Field>
          </div>
          <div className="field-row">
            <Field label="อีเมล"><input type="text" value={editing.email ?? ''} onChange={(e) => set('email', e.target.value)} /></Field>
            <Field label="ที่ตั้งเครื่อง"><input type="text" value={editing.location ?? ''} onChange={(e) => set('location', e.target.value)} /></Field>
          </div>
          <Field label="หมายเหตุ"><textarea value={editing.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
          <label className="check">
            <input type="checkbox" checked={editing.active ?? true} onChange={(e) => set('active', e.target.checked)} />
            ใช้งานอยู่
          </label>
        </Modal>
      )}

      {importing && (
        <Modal
          wide
          title="นำเข้าทะเบียนไอพีหลายรายการ"
          onClose={() => setImporting(false)}
          footer={
            <>
              <button className="btn" onClick={() => setImporting(false)}>ยกเลิก</button>
              <button className="btn primary" onClick={doImport}>นำเข้า</button>
            </>
          }
        >
          <Field
            label="วางข้อมูลจาก Excel ได้เลย"
            hint="1 บรรทัดต่อ 1 เครื่อง · คั่นด้วย Tab หรือจุลภาค · ลำดับ: ไอพี, ชื่อ, ชื่อบัญชี, แผนก, เบอร์ต่อ · ไอพีที่มีอยู่แล้วจะถูกอัปเดตทับ"
          >
            <textarea
              style={{ minHeight: 220, fontFamily: 'Consolas, monospace' }}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder={'192.168.1.11\tสมชาย ใจดี\tsomchai.ja\tฝ่ายบัญชี\t1111\n192.168.1.12\tสมหญิง รักงาน\tsomying.ra\tฝ่ายขาย\t1112'}
            />
          </Field>
        </Modal>
      )}
    </>
  );
}
