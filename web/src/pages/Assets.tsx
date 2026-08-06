import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { money, thDate } from '../lib/format';
import { parseAssetWorkbook, type ParsedSheet } from '../lib/assetImport';
import { Badge, Field, Modal, confirmDelete, useAsync, useToast } from '../components/ui';

type Asset = {
  id: number;
  assetCode: string;
  acCode: string | null;
  name: string;
  purchaseDate: string | null;
  price: number | null;
  note: string | null;
  ownerName: string | null;
  ownerDisplay: string | null;
  ownerIp: string | null;
  ownerMatched: boolean;
  ownerIpUserId: number | null;
  department: string | null;
  site: string | null;
  location: string | null;
  brand: string | null;
  model: string | null;
  serial: string | null;
  category: string | null;
  status: string;
  age: string | null;
};

type Summary = { total: number; totalValue: number; unmatchedOwner: number; noPurchaseDate: number; over5y: number; disposed: number };
type Filters = { categories: string[]; departments: string[]; sites: string[] };
type IpUser = { id: number; name: string };

type Preview = {
  owner: { id: number; name: string } | null;
  ownerNameFromFile: string | null;
  ownerMatched: boolean;
  total: number;
  willAdd: number;
  willUpdate: number;
  badDates: number;
  dupInFile: number;
  rows: {
    line: number; assetCode: string; acCode: string | null; name: string;
    purchaseDateRaw: string | null; purchaseDate: string | null; dateOk: boolean;
    price: number | null; category: string; willUpdate: boolean; dupInFile: boolean;
  }[];
};

const STATUS: Record<string, { label: string; tone: 'green' | 'blue' | 'amber' | 'gray' }> = {
  active: { label: 'ใช้งาน', tone: 'green' },
  spare: { label: 'สำรอง', tone: 'blue' },
  repair: { label: 'ส่งซ่อม', tone: 'amber' },
  disposed: { label: 'จำหน่ายแล้ว', tone: 'gray' },
};

export default function Assets() {
  const [rows, setRows] = useState<Asset[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [perPage] = useState(25);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [filters, setFilters] = useState<Filters | null>(null);
  const [users, setUsers] = useState<IpUser[]>([]);

  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [department, setDepartment] = useState('');
  const [site, setSite] = useState('');
  const [status, setStatus] = useState('');
  const [unmatched, setUnmatched] = useState(false);
  const [sort, setSort] = useState('assetCode');

  const [editing, setEditing] = useState<Partial<Asset> | null>(null);

  // ตัวนำเข้า
  const [parsed, setParsed] = useState<ParsedSheet | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [ownerOverride, setOwnerOverride] = useState<number | ''>('');
  const [importing, setImporting] = useState(false);
  const [fileBuf, setFileBuf] = useState<ArrayBuffer | null>(null);
  const [fileName, setFileName] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const call = useAsync();
  const toast = useToast();

  const load = useCallback(() => {
    const q = new URLSearchParams({ page: String(page), perPage: String(perPage), sort });
    if (search) q.set('search', search);
    if (category) q.set('category', category);
    if (department) q.set('department', department);
    if (site) q.set('site', site);
    if (status) q.set('status', status);
    if (unmatched) q.set('unmatched', 'true');
    api
      .get<{ rows: Asset[]; total: number }>(`/api/assets?${q}`)
      .then((r) => { setRows(r.rows); setTotal(r.total); })
      .catch((e) => toast(e.message, 'err'));
    api.get<Summary>('/api/assets/summary').then(setSummary).catch(() => {});
  }, [page, perPage, sort, search, category, department, site, status, unmatched, toast]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    api.get<Filters>('/api/assets/filters').then(setFilters).catch(() => {});
    api.get<IpUser[]>('/api/ip-users').then(setUsers).catch(() => {});
  }, []);

  // เปลี่ยนตัวกรอง -> กลับหน้า 1
  useEffect(() => { setPage(1); }, [search, category, department, site, status, unmatched, sort]);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const buf = await f.arrayBuffer();
      setFileBuf(buf);
      await loadSheet(buf, f.name);
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  // อ่านชีตที่เลือก (ไฟล์เดียวอาจมีหลายชีตที่เป็นทะเบียน)
  async function loadSheet(buf: ArrayBuffer, name: string, sheet?: string) {
    const p = parseAssetWorkbook(buf, name, sheet);
    if (!p.rows.length) throw new Error(`ชีต "${p.sheetName}" ไม่มีข้อมูลทรัพย์สิน — ลองเลือกชีตอื่น`);
    setFileName(name);
    setParsed(p);
    setOwnerOverride('');
    const pv = await api.post<Preview>('/api/assets/import/preview', {
      ownerName: p.ownerName, department: p.department, site: p.site, rows: p.rows,
    });
    setPreview(pv);
  }

  async function reloadPreview(ownerId: number | '') {
    if (!parsed) return;
    setOwnerOverride(ownerId);
    const pv = await api.post<Preview>('/api/assets/import/preview', {
      ownerName: parsed.ownerName, ownerIpUserId: ownerId || null,
      department: parsed.department, site: parsed.site, rows: parsed.rows,
    });
    setPreview(pv);
  }

  async function doImport() {
    if (!parsed) return;
    setImporting(true);
    try {
      const r = await api.post<{ added: number; updated: number; skipped: string[]; ownerMatched: boolean }>('/api/assets/import', {
        ownerName: parsed.ownerName, ownerIpUserId: ownerOverride || null,
        department: parsed.department, site: parsed.site, rows: parsed.rows,
      });
      toast(`นำเข้าสำเร็จ — เพิ่ม ${r.added} · แก้ไข ${r.updated}${r.skipped.length ? ` · ข้าม ${r.skipped.length}` : ''}`, 'ok');
      setParsed(null);
      setPreview(null);
      load();
      api.get<Filters>('/api/assets/filters').then(setFilters).catch(() => {});
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setImporting(false);
    }
  }

  async function save() {
    if (!editing?.assetCode || !editing.name) return toast('ต้องกรอกรหัสและชื่อทรัพย์สิน', 'err');
    const body: Record<string, unknown> = {
      assetCode: editing.assetCode, acCode: editing.acCode ?? null, name: editing.name,
      purchaseDate: editing.purchaseDate ?? null,
      price: editing.price != null && String(editing.price) !== '' ? Number(editing.price) : null,
      note: editing.note ?? null, ownerIpUserId: editing.ownerIpUserId ?? null,
      department: editing.department ?? null, site: editing.site ?? null, location: editing.location ?? null,
      brand: editing.brand ?? null, model: editing.model ?? null, serial: editing.serial ?? null,
      category: editing.category ?? null, status: editing.status ?? 'active',
    };
    const ok = await call(
      () => (editing.id ? api.put(`/api/assets/${editing.id}`, body) : api.post('/api/assets', body)),
      'บันทึกแล้ว',
    );
    if (ok) { setEditing(null); load(); }
  }

  async function remove(a: Asset) {
    if (!confirmDelete(`${a.assetCode} — ${a.name}`)) return;
    if (await call(() => api.del(`/api/assets/${a.id}`), 'ลบแล้ว')) load();
  }

  const pages = Math.max(1, Math.ceil(total / perPage));
  const set = (k: keyof Asset, v: unknown) => setEditing((s) => ({ ...s, [k]: v }));

  return (
    <>
      <div className="page-head">
        <div>
          <h1>ทะเบียนทรัพย์สิน</h1>
          <div className="sub">นำเข้าจากไฟล์ Excel ของฝ่ายบัญชีได้เลย · เจ้าของเครื่องเชื่อมกับผู้ใช้ในระบบแจ้งซ่อม</div>
        </div>
        <div className="spacer" />
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={onFile} style={{ display: 'none' }} />
        <button className="btn" onClick={() => fileRef.current?.click()}>📊 นำเข้าจาก Excel</button>
        <button className="btn primary" onClick={() => setEditing({ status: 'active' })}>+ เพิ่มทรัพย์สิน</button>
      </div>

      {summary && (
        <div className="stat-row">
          <div className="stat"><div className="label">ทรัพย์สินทั้งหมด</div><div className="value">{summary.total}</div></div>
          <div className="stat"><div className="label">มูลค่ารวม (บาท)</div><div className="value" style={{ fontSize: 24 }}>{money(summary.totalValue)}</div></div>
          <div className="stat"><div className="label">อายุเกิน 5 ปี</div><div className="value" style={{ color: summary.over5y ? 'var(--amber)' : undefined }}>{summary.over5y}</div></div>
          <div className="stat">
            <div className="label">ยังจับคู่เจ้าของไม่ได้</div>
            <div className="value" style={{ color: summary.unmatchedOwner ? 'var(--red)' : 'var(--green)' }}>{summary.unmatchedOwner}</div>
          </div>
          <div className="stat"><div className="label">ไม่มีวันที่ซื้อ</div><div className="value muted">{summary.noPurchaseDate}</div></div>
        </div>
      )}

      <div className="toolbar">
        <input className="input" style={{ minWidth: 260, flex: 1 }} placeholder="🔍 ค้นหา รหัส / ชื่อทรัพย์สิน / เจ้าของ / ยี่ห้อ / S/N" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input" style={{ width: 170 }} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">ทุกหมวด</option>
          {filters?.categories.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="input" style={{ width: 150 }} value={department} onChange={(e) => setDepartment(e.target.value)}>
          <option value="">ทุกฝ่าย</option>
          {filters?.departments.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select className="input" style={{ width: 150 }} value={site} onChange={(e) => setSite(e.target.value)}>
          <option value="">ทุกสำนักงาน</option>
          {filters?.sites.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="input" style={{ width: 140 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">ทุกสถานะ</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select className="input" style={{ width: 160 }} value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="assetCode">เรียงตามรหัส</option>
          <option value="name">เรียงตามชื่อ</option>
          <option value="price">ราคาสูง → ต่ำ</option>
          <option value="oldest">เก่าสุดก่อน</option>
          <option value="newest">ใหม่สุดก่อน</option>
        </select>
        <label className="check" style={{ margin: 0 }}>
          <input type="checkbox" checked={unmatched} onChange={(e) => setUnmatched(e.target.checked)} />
          เฉพาะที่ยังไม่มีเจ้าของ
        </label>
        {summary && summary.unmatchedOwner > 0 && (
          <button className="btn sm" onClick={() => call(() => api.post('/api/assets/rematch-owners'), 'จับคู่เจ้าของใหม่แล้ว').then(load)}>
            🔗 จับคู่เจ้าของอัตโนมัติ
          </button>
        )}
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>รหัสทรัพย์สิน</th><th>A/C CODE</th><th>ชื่อทรัพย์สิน</th><th>หมวด</th>
                <th>เจ้าของ</th><th>ฝ่าย</th><th>วันที่ซื้อ</th><th>อายุ</th><th className="right">ราคาซื้อ</th><th>สถานะ</th><th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td className="mono nowrap"><b>{a.assetCode}</b></td>
                  <td className="mono sub">{a.acCode ?? '-'}</td>
                  <td style={{ maxWidth: 320 }}>
                    {a.name}
                    {(a.brand || a.model) && <div className="sub">{[a.brand, a.model].filter(Boolean).join(' ')}</div>}
                  </td>
                  <td className="nowrap">{a.category ?? '-'}</td>
                  <td>
                    {a.ownerDisplay ? (
                      <>
                        <div>{a.ownerDisplay}</div>
                        {a.ownerMatched
                          ? <div className="sub mono" style={{ color: 'var(--green)' }}>✔ {a.ownerIp ?? 'เชื่อมแล้ว'}</div>
                          : <div className="sub" style={{ color: 'var(--amber)' }}>⚠ ยังไม่เชื่อมกับผู้ใช้</div>}
                      </>
                    ) : <span className="muted">-</span>}
                  </td>
                  <td className="nowrap">{a.department ?? '-'}</td>
                  <td className="mono nowrap">{a.purchaseDate ? thDate(a.purchaseDate) : <span className="muted">-</span>}</td>
                  <td className="sub nowrap">{a.age ?? '-'}</td>
                  <td className="right">{money(a.price)}</td>
                  <td><Badge text={STATUS[a.status]?.label ?? a.status} tone={STATUS[a.status]?.tone ?? 'gray'} /></td>
                  <td className="nowrap">
                    <button className="btn sm" onClick={() => setEditing({ ...a, purchaseDate: a.purchaseDate ? a.purchaseDate.slice(0, 10) : '' })}>แก้ไข</button>{' '}
                    <button className="btn sm danger" onClick={() => remove(a)}>ลบ</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={11}><div className="empty">ไม่พบทรัพย์สินตามเงื่อนไข</div></td></tr>}
            </tbody>
          </table>
        </div>

        <div className="card-head" style={{ borderTop: '1px solid var(--border)', borderBottom: 'none' }}>
          <span className="muted">{total === 0 ? 'ไม่มีรายการ' : `${(page - 1) * perPage + 1}-${Math.min(page * perPage, total)} จาก ${total} รายการ`}</span>
          <span className="spacer" />
          <button className="btn sm" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>‹ ก่อนหน้า</button>
          <span style={{ padding: '0 10px' }}>{page} / {pages}</span>
          <button className="btn sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>ถัดไป ›</button>
        </div>
      </div>

      {/* ---------- ตัวอย่างก่อนนำเข้า ---------- */}
      {parsed && preview && (
        <Modal
          wide
          title={`ตรวจสอบก่อนนำเข้า — ${parsed.sheetName}`}
          onClose={() => { setParsed(null); setPreview(null); }}
          footer={
            <>
              <button className="btn" onClick={() => { setParsed(null); setPreview(null); }}>ยกเลิก</button>
              <button className="btn primary" onClick={doImport} disabled={importing}>
                {importing ? 'กำลังนำเข้า...' : `นำเข้า ${preview.total} รายการ`}
              </button>
            </>
          }
        >
          {parsed.usableSheets.length > 1 && (
            <Field label="เลือกชีต" hint={`ไฟล์นี้มีทะเบียนทรัพย์สิน ${parsed.usableSheets.length} ชีต`}>
              <select
                value={parsed.sheetName}
                onChange={(e) => {
                  if (!fileBuf) return;
                  loadSheet(fileBuf, fileName, e.target.value).catch((err) => toast((err as Error).message, 'err'));
                }}
              >
                {parsed.usableSheets.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
          )}

          <div className="stat-row" style={{ marginBottom: 14 }}>
            <div className="stat"><div className="label">อ่านได้</div><div className="value" style={{ fontSize: 24 }}>{preview.total}</div></div>
            <div className="stat"><div className="label">เพิ่มใหม่</div><div className="value" style={{ fontSize: 24, color: 'var(--green)' }}>{preview.willAdd}</div></div>
            <div className="stat"><div className="label">ทับของเดิม</div><div className="value" style={{ fontSize: 24, color: 'var(--amber)' }}>{preview.willUpdate}</div></div>
            <div className="stat"><div className="label">วันที่อ่านไม่ออก</div><div className="value" style={{ fontSize: 24, color: preview.badDates ? 'var(--red)' : undefined }}>{preview.badDates}</div></div>
          </div>

          <div className={`card tint-card ${preview.ownerMatched ? 'ok' : 'warn'}`} style={{ marginBottom: 14 }}>
            <div className="card-body">
              <b>เจ้าของทรัพย์สินในไฟล์:</b> {preview.ownerNameFromFile ?? <span className="muted">ไม่พบในไฟล์</span>}
              <div style={{ marginTop: 8 }}>
                {preview.ownerMatched ? (
                  <span style={{ color: '#15803d' }}>✔ จับคู่กับผู้ใช้ <b>{preview.owner?.name}</b> ในระบบแจ้งซ่อมแล้ว</span>
                ) : (
                  <span style={{ color: '#b45309' }}>⚠ ยังจับคู่กับผู้ใช้ในระบบไม่ได้ — เลือกเองด้านล่าง หรือนำเข้าไปก่อนแล้วค่อยจับคู่ทีหลังก็ได้</span>
                )}
              </div>
              <div style={{ marginTop: 10, maxWidth: 380 }}>
                <select className="input" value={ownerOverride} onChange={(e) => reloadPreview(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">— จับคู่อัตโนมัติจากชื่อ —</option>
                  {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </div>
              <div className="sub" style={{ marginTop: 8 }}>
                ฝ่าย: {parsed.department ?? '-'} · ที่ตั้ง: {parsed.site ?? '-'}
                {parsed.skippedRows > 0 && ` · ข้ามแถวข้อมูลไม่ครบ ${parsed.skippedRows} แถว`}
              </div>
            </div>
          </div>

          {preview.dupInFile > 0 && (
            <div className="warn-bar">⚠️ ในไฟล์มีรหัสทรัพย์สินซ้ำกัน {preview.dupInFile} รายการ — ระบบจะเก็บรายการสุดท้ายที่เจอ</div>
          )}

          <div className="table-wrap" style={{ maxHeight: 330, overflowY: 'auto' }}>
            <table className="data">
              <thead>
                <tr><th>#</th><th>รหัสทรัพย์สิน</th><th>A/C CODE</th><th>ชื่อทรัพย์สิน</th><th>วันที่ซื้อ</th><th className="right">ราคา</th><th>หมวด</th><th>ผล</th></tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.line} className={!r.dateOk ? 'row-bad' : undefined}>
                    <td className="sub">{r.line}</td>
                    <td className="mono">{r.assetCode}</td>
                    <td className="mono sub">{r.acCode ?? '-'}</td>
                    <td style={{ maxWidth: 280 }}>{r.name}</td>
                    <td className="mono nowrap">
                      {r.purchaseDate ? thDate(r.purchaseDate) : <span style={{ color: 'var(--red)' }}>{r.purchaseDateRaw || '-'}</span>}
                      {r.purchaseDateRaw && r.purchaseDate && <div className="sub">จาก "{r.purchaseDateRaw}"</div>}
                    </td>
                    <td className="right">{money(r.price)}</td>
                    <td className="sub nowrap">{r.category}</td>
                    <td>
                      {r.dupInFile ? <Badge text="ซ้ำในไฟล์" tone="red" />
                        : r.willUpdate ? <Badge text="ทับของเดิม" tone="amber" />
                        : <Badge text="เพิ่มใหม่" tone="green" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      )}

      {/* ---------- แก้ไข ---------- */}
      {editing && (
        <Modal
          wide
          title={editing.id ? `แก้ไข ${editing.assetCode}` : 'เพิ่มทรัพย์สิน'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn" onClick={() => setEditing(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={save}>บันทึก</button>
            </>
          }
        >
          <div className="field-row">
            <Field label="รหัสทรัพย์สิน *"><input type="text" value={editing.assetCode ?? ''} onChange={(e) => set('assetCode', e.target.value)} /></Field>
            <Field label="A/C CODE"><input type="text" value={editing.acCode ?? ''} onChange={(e) => set('acCode', e.target.value)} /></Field>
            <Field label="หมวด"><input type="text" value={editing.category ?? ''} onChange={(e) => set('category', e.target.value)} /></Field>
          </div>
          <Field label="ชื่อทรัพย์สิน *"><textarea style={{ minHeight: 60 }} value={editing.name ?? ''} onChange={(e) => set('name', e.target.value)} /></Field>
          <div className="field-row">
            <Field label="วันที่ซื้อ"><input type="date" value={editing.purchaseDate ?? ''} onChange={(e) => set('purchaseDate', e.target.value)} /></Field>
            <Field label="ราคาซื้อ (บาท)"><input type="number" value={editing.price ?? ''} onChange={(e) => set('price', e.target.value)} /></Field>
            <Field label="สถานะ">
              <select value={editing.status ?? 'active'} onChange={(e) => set('status', e.target.value)}>
                {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </Field>
          </div>
          <Field label="เจ้าของ (ผู้ใช้ในระบบแจ้งซ่อม)" hint="เลือกจากทะเบียนไอพี เพื่อให้ชื่อตรงกับตอนแจ้งซ่อม">
            <select value={editing.ownerIpUserId ?? ''} onChange={(e) => set('ownerIpUserId', e.target.value ? Number(e.target.value) : null)}>
              <option value="">— ไม่ระบุ —</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
          </Field>
          <div className="field-row">
            <Field label="ฝ่าย"><input type="text" value={editing.department ?? ''} onChange={(e) => set('department', e.target.value)} /></Field>
            <Field label="สำนักงาน"><input type="text" value={editing.site ?? ''} onChange={(e) => set('site', e.target.value)} /></Field>
            <Field label="จุดติดตั้ง"><input type="text" value={editing.location ?? ''} onChange={(e) => set('location', e.target.value)} /></Field>
          </div>
          <div className="field-row">
            <Field label="ยี่ห้อ"><input type="text" value={editing.brand ?? ''} onChange={(e) => set('brand', e.target.value)} /></Field>
            <Field label="รุ่น"><input type="text" value={editing.model ?? ''} onChange={(e) => set('model', e.target.value)} /></Field>
            <Field label="Serial Number"><input type="text" value={editing.serial ?? ''} onChange={(e) => set('serial', e.target.value)} /></Field>
          </div>
          <Field label="หมายเหตุ"><textarea value={editing.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
        </Modal>
      )}
    </>
  );
}
