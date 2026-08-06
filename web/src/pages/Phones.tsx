import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { money, thDate } from '../lib/format';
import { PHONE_FIELDS, extractPhoneRows, guessMapping, scanPhoneWorkbook, type PhoneRow } from '../lib/phoneImport';
import type { SheetInfo } from '../lib/sheetUtil';
import { readWorkbook } from '../lib/sheetUtil';
import { Badge, BarChart, Field, Modal, confirmDelete, useAsync, useToast } from '../components/ui';

type Line = {
  id: number;
  number: string;
  numberDisplay: string;
  carrier: string | null;
  packageName: string | null;
  monthlyFee: number | null;
  deviceType: string;
  holderIpUserId: number | null;
  holderName: string | null;
  holderDisplay: string | null;
  holderMatched: boolean;
  nickname: string | null;
  department: string | null;
  site: string | null;
  status: string;
  statusLabel: string;
  activatedDate: string | null;
  suspendedDate: string | null;
  transferredDate: string | null;
  cancelledDate: string | null;
  promoStartDate: string | null;
  promoEndDate: string | null;
  promoDaysLeft: number | null;
  simSerial: string | null;
  note: string | null;
  detail: string | null;
};

type Summary = {
  total: number; active: number; suspended: number; cancelled: number;
  personal: number;
  monthlyCost: number; yearlyCost: number; noFee: number; unmatchedHolder: number;
  promoExpired: number; promoSoon: number; noPromoEnd: number;
  byDept: Record<string, { count: number; cost: number }>;
  byCarrier: Record<string, { count: number; cost: number }>;
};

type Assignment = { id: number; name: string; nickname: string | null; fromDate: string; toDate: string | null; note: string | null };
type IpUser = { id: number; name: string; department: string | null };

// สถานะ + ช่องวันที่ที่คู่กัน (แสดงเฉพาะช่องที่เกี่ยวกับสถานะที่เลือก)
const STATUS: Record<string, { label: string; tone: 'green' | 'amber' | 'blue' | 'gray'; dateField?: keyof Line; dateLabel?: string }> = {
  active: { label: 'ใช้งาน', tone: 'green' },
  suspended: { label: 'ระงับ', tone: 'amber', dateField: 'suspendedDate', dateLabel: 'วันที่ระงับ' },
  personal: { label: 'โอนเป็นเบอร์ส่วนตัว', tone: 'blue', dateField: 'transferredDate', dateLabel: 'วันที่โอนส่วนตัว' },
  cancelled: { label: 'ยกเลิก', tone: 'gray', dateField: 'cancelledDate', dateLabel: 'วันที่ยกเลิก' },
};

const DEVICE: Record<string, string> = {
  mobile: '📱 มือถือ', pocketwifi: '📶 Pocket WiFi', tablet: '📲 แท็บเล็ต', router: '🌐 Router', other: 'อื่นๆ',
};

/** วันที่ที่ตรงกับสถานะปัจจุบันของเบอร์ */
function statusDate(l: Line): string | null {
  const f = STATUS[l.status]?.dateField;
  return f ? ((l[f] as string | null) ?? null) : null;
}

/** ป้ายบอกว่าโปรเหลืออีกกี่วัน */
function PromoBadge({ days }: { days: number | null }) {
  if (days == null) return null;
  if (days < 0) return <Badge text={`หมดแล้ว ${Math.abs(days)} วัน`} tone="red" />;
  if (days === 0) return <Badge text="หมดวันนี้" tone="red" />;
  if (days <= 30) return <Badge text={`อีก ${days} วัน`} tone="amber" />;
  return <Badge text={`อีก ${days} วัน`} tone="green" />;
}

export default function Phones() {
  const [rows, setRows] = useState<Line[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const perPage = 30;
  const [summary, setSummary] = useState<Summary | null>(null);
  const [filters, setFilters] = useState<{ carriers: string[]; departments: string[]; sites: string[] } | null>(null);
  const [users, setUsers] = useState<IpUser[]>([]);

  const [search, setSearch] = useState('');
  const [carrier, setCarrier] = useState('');
  const [department, setDepartment] = useState('');
  const [status, setStatus] = useState('active');
  const [promo, setPromo] = useState('');
  const [sort, setSort] = useState('number');
  const [showCost, setShowCost] = useState(false);

  const [editing, setEditing] = useState<Partial<Line> | null>(null);
  const [transfer, setTransfer] = useState<Line | null>(null);
  const [transferTo, setTransferTo] = useState<{ id: number | ''; name: string; nickname: string; note: string }>({ id: '', name: '', nickname: '', note: '' });
  const [history, setHistory] = useState<{ line: Line; assignments: Assignment[] } | null>(null);

  // ตัวนำเข้า
  const fileRef = useRef<HTMLInputElement>(null);
  const [wb, setWb] = useState<ReturnType<typeof readWorkbook> | null>(null);
  const [sheets, setSheets] = useState<SheetInfo[]>([]);
  const [sheetName, setSheetName] = useState('');
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [header, setHeader] = useState<string[]>([]);
  const [headerRow, setHeaderRow] = useState(-1);
  const [preview, setPreview] = useState<Record<string, any> | null>(null);
  const [importing, setImporting] = useState(false);

  const call = useAsync();
  const toast = useToast();

  const load = useCallback(() => {
    const q = new URLSearchParams({ page: String(page), perPage: String(perPage), sort });
    if (search) q.set('search', search);
    if (carrier) q.set('carrier', carrier);
    if (department) q.set('department', department);
    if (status) q.set('status', status);
    if (promo) q.set('promo', promo);
    api.get<{ rows: Line[]; total: number }>(`/api/phones?${q}`)
      .then((r) => { setRows(r.rows); setTotal(r.total); })
      .catch((e) => toast(e.message, 'err'));
    api.get<Summary>('/api/phones/summary').then(setSummary).catch(() => {});
  }, [page, sort, search, carrier, department, status, promo, toast]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    api.get<{ carriers: string[]; departments: string[]; sites: string[] }>('/api/phones/filters').then(setFilters).catch(() => {});
    api.get<IpUser[]>('/api/ip-users').then(setUsers).catch(() => {});
  }, []);

  useEffect(() => { setPage(1); }, [search, carrier, department, status, promo, sort]);

  /* ---------- นำเข้า ---------- */
  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const { wb: book, sheets: found } = scanPhoneWorkbook(await f.arrayBuffer());
      setWb(book);
      setSheets(found);
      const usable = found.filter((s) => s.usable);
      if (usable.length === 0) {
        toast(`ไม่พบทะเบียนเบอร์โทรในไฟล์นี้ — มี ${found.length} ชีต: ${found.map((s) => s.name).join(', ')}`, 'err');
        setWb(null);
        return;
      }
      selectSheet(book, usable[0]);
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  }

  function selectSheet(book: ReturnType<typeof readWorkbook>, info: SheetInfo) {
    setSheetName(info.name);
    setHeader(info.header);
    setHeaderRow(info.headerRowIndex);
    const m = guessMapping(info.header);
    setMapping(m);
    void runPreview(book, info.name, info.headerRowIndex, m);
  }

  async function runPreview(book: ReturnType<typeof readWorkbook>, name: string, hRow: number, m: Record<string, number>) {
    try {
      const { rows: parsed } = extractPhoneRows(book, name, hRow, m);
      if (!parsed.length) {
        toast('อ่านไม่พบเบอร์โทรในชีตนี้ — ลองเลือกชีตอื่น หรือปรับการจับคู่คอลัมน์', 'err');
        setPreview(null);
        return;
      }
      const pv = await api.post<Record<string, any>>('/api/phones/import/preview', { rows: parsed });
      setPreview(pv);
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  }

  function changeMapping(key: string, idx: number) {
    const m = { ...mapping, [key]: idx };
    setMapping(m);
    if (wb) void runPreview(wb, sheetName, headerRow, m);
  }

  async function doImport() {
    if (!wb) return;
    setImporting(true);
    try {
      const { rows: parsed } = extractPhoneRows(wb, sheetName, headerRow, mapping);
      const r = await api.post<{ added: number; updated: number; skipped: string[] }>('/api/phones/import', { rows: parsed });
      toast(`นำเข้าสำเร็จ — เพิ่ม ${r.added} · แก้ไข ${r.updated}${r.skipped.length ? ` · ข้าม ${r.skipped.length}` : ''}`, 'ok');
      closeImport();
      load();
      api.get<{ carriers: string[]; departments: string[]; sites: string[] }>('/api/phones/filters').then(setFilters).catch(() => {});
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setImporting(false);
    }
  }

  function closeImport() {
    setWb(null); setSheets([]); setPreview(null); setSheetName(''); setHeader([]); setMapping({});
  }

  /* ---------- บันทึก / โอน ---------- */
  async function save() {
    if (!editing?.number) return toast('ต้องกรอกเบอร์โทรศัพท์', 'err');
    const body: Record<string, unknown> = {
      number: editing.number, carrier: editing.carrier ?? null, packageName: editing.packageName ?? null,
      monthlyFee: editing.monthlyFee != null && String(editing.monthlyFee) !== '' ? Number(editing.monthlyFee) : null,
      deviceType: editing.deviceType ?? 'mobile',
      holderIpUserId: editing.holderIpUserId ?? null, holderName: editing.holderName ?? null,
      nickname: editing.nickname ?? null, department: editing.department ?? null, site: editing.site ?? null,
      status: editing.status ?? 'active',
      activatedDate: editing.activatedDate || null,
      suspendedDate: editing.suspendedDate || null,
      transferredDate: editing.transferredDate || null,
      cancelledDate: editing.cancelledDate || null,
      promoStartDate: editing.promoStartDate || null,
      promoEndDate: editing.promoEndDate || null,
      simSerial: editing.simSerial ?? null,
      note: editing.note ?? null, detail: editing.detail ?? null,
    };
    const ok = await call(
      () => (editing.id ? api.put(`/api/phones/${editing.id}`, body) : api.post('/api/phones', body)),
      'บันทึกแล้ว',
    );
    if (ok) { setEditing(null); load(); }
  }

  async function doTransfer() {
    if (!transfer) return;
    if (!transferTo.name.trim()) return toast('ต้องระบุชื่อผู้ถือครองใหม่', 'err');
    const ok = await call(
      () => api.post(`/api/phones/${transfer.id}/transfer`, {
        holderIpUserId: transferTo.id || null,
        holderName: transferTo.name.trim(),
        nickname: transferTo.nickname.trim() || null,
        note: transferTo.note.trim() || null,
      }),
      'โอนเบอร์เรียบร้อย — บันทึกประวัติผู้ถือครองเดิมแล้ว',
    );
    if (ok) { setTransfer(null); setTransferTo({ id: '', name: '', nickname: '', note: '' }); load(); }
  }

  async function openHistory(l: Line) {
    const d = await api.get<Line & { assignments: Assignment[] }>(`/api/phones/${l.id}`).catch((e) => { toast(e.message, 'err'); return null; });
    if (d) setHistory({ line: d, assignments: d.assignments });
  }

  async function remove(l: Line) {
    if (!confirmDelete(l.numberDisplay)) return;
    if (await call(() => api.del(`/api/phones/${l.id}`), 'ลบแล้ว')) load();
  }

  const pages = Math.max(1, Math.ceil(total / perPage));
  const set = (k: keyof Line, v: unknown) => setEditing((s) => ({ ...s, [k]: v }));
  const usableSheets = sheets.filter((s) => s.usable);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>ทะเบียนเบอร์โทรศัพท์ / ซิม</h1>
          <div className="sub">แทนไฟล์ Excel — ค่ารายเดือนรวมยอดได้ · ประวัติผู้ถือครองครบ · ค้นหาเจอไว</div>
        </div>
        <div className="spacer" />
        <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" onChange={onFile} style={{ display: 'none' }} />
        <button className="btn" onClick={() => fileRef.current?.click()}>📊 นำเข้าจาก Excel</button>
        <button className="btn primary" onClick={() => setEditing({ status: 'active', deviceType: 'mobile' })}>+ เพิ่มเบอร์</button>
      </div>

      {summary && (
        <>
          <div className="stat-row">
            <div className="stat"><div className="label">เบอร์ที่ใช้งานอยู่</div><div className="value" style={{ color: 'var(--green)' }}>{summary.active}</div></div>
            <div className="stat">
              <div className="label">ค่าใช้จ่ายต่อเดือน</div>
              <div className="value" style={{ fontSize: 26 }}>{money(summary.monthlyCost)}<small> บาท</small></div>
            </div>
            <div className="stat">
              <div className="label">ประมาณการทั้งปี</div>
              <div className="value" style={{ fontSize: 26, color: 'var(--amber)' }}>{money(summary.yearlyCost)}<small> บาท</small></div>
            </div>
            <div
              className="stat"
              style={{ cursor: 'pointer', borderColor: promo === 'soon' ? 'var(--amber)' : undefined }}
              onClick={() => { setPromo(promo === 'soon' ? '' : 'soon'); setStatus('active'); }}
              title="กดเพื่อกรองเฉพาะเบอร์ที่โปรใกล้หมด"
            >
              <div className="label">โปรใกล้หมด (30 วัน)</div>
              <div className="value" style={{ color: summary.promoSoon ? 'var(--amber)' : 'var(--green)' }}>{summary.promoSoon}</div>
            </div>
            <div
              className="stat"
              style={{ cursor: 'pointer', borderColor: promo === 'expired' ? 'var(--red)' : undefined }}
              onClick={() => { setPromo(promo === 'expired' ? '' : 'expired'); setStatus('active'); }}
              title="กดเพื่อกรองเฉพาะเบอร์ที่โปรหมดแล้ว"
            >
              <div className="label">โปรหมดแล้ว</div>
              <div className="value" style={{ color: summary.promoExpired ? 'var(--red)' : 'var(--green)' }}>{summary.promoExpired}</div>
            </div>
            <div className="stat"><div className="label">ยกเลิก / ส่วนตัว</div><div className="value muted">{summary.cancelled + summary.personal}</div></div>
            <div className="stat">
              <div className="label">ยังไม่ได้ใส่ค่ารายเดือน</div>
              <div className="value" style={{ color: summary.noFee ? 'var(--red)' : 'var(--green)' }}>{summary.noFee}</div>
            </div>
          </div>

          {promo && (
            <div className="info-bar" style={{ marginBottom: 14 }}>
              🔎 กำลังกรองเฉพาะ <b>{promo === 'soon' ? 'เบอร์ที่โปรใกล้หมดใน 30 วัน' : 'เบอร์ที่โปรหมดแล้ว'}</b>
              {' '}<button className="btn sm" onClick={() => setPromo('')}>ล้างตัวกรอง</button>
            </div>
          )}

          <div style={{ marginBottom: 14 }}>
            <button className="btn sm" onClick={() => setShowCost((s) => !s)}>
              {showCost ? '▲ ซ่อนสรุปค่าใช้จ่าย' : '▼ ดูสรุปค่าใช้จ่ายแยกตามฝ่าย / ค่าย'}
            </button>
          </div>

          {showCost && (
            <div className="grid cols-2" style={{ marginBottom: 16 }}>
              <div className="card">
                <div className="card-head">💰 ค่าใช้จ่ายต่อเดือน แยกตามฝ่าย</div>
                <div className="card-body">
                  <BarChart data={Object.entries(summary.byDept).map(([name, v]) => ({ name: `${name} (${v.count})`, value: Math.round(v.cost) })).sort((a, b) => b.value - a.value)} />
                </div>
              </div>
              <div className="card">
                <div className="card-head">📡 แยกตามค่ายมือถือ</div>
                <div className="card-body">
                  <BarChart color="#22c55e" data={Object.entries(summary.byCarrier).map(([name, v]) => ({ name: `${name} (${v.count})`, value: Math.round(v.cost) })).sort((a, b) => b.value - a.value)} />
                </div>
              </div>
            </div>
          )}
        </>
      )}

      <div className="toolbar">
        <input className="input" style={{ minWidth: 240, flex: 1 }} placeholder="🔍 ค้นหา เบอร์ / ชื่อ / ชื่อเล่น / แผนก / โปรโมชั่น" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className="input" style={{ width: 150 }} value={carrier} onChange={(e) => setCarrier(e.target.value)}>
          <option value="">ทุกค่าย</option>
          {filters?.carriers.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select className="input" style={{ width: 150 }} value={department} onChange={(e) => setDepartment(e.target.value)}>
          <option value="">ทุกฝ่าย</option>
          {filters?.departments.map((d) => <option key={d} value={d}>{d}</option>)}
        </select>
        <select className="input" style={{ width: 150 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">ทุกสถานะ</option>
          {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
        <select className="input" style={{ width: 160 }} value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="number">เรียงตามเบอร์</option>
          <option value="holder">เรียงตามชื่อ</option>
          <option value="dept">เรียงตามฝ่าย</option>
          <option value="fee">ค่ารายเดือนสูงสุด</option>
          <option value="promo">โปรหมดก่อน → หลัง</option>
        </select>
        {summary && summary.unmatchedHolder > 0 && (
          <button
            className="btn sm"
            title="ไล่จับคู่ชื่อผู้ใช้งานกับทะเบียนผู้ใช้ ใช้หลังเพิ่มคนเข้าทะเบียนเพิ่ม"
            onClick={() => call(() => api.post('/api/phones/rematch-holders'), 'จับคู่ผู้ถือครองใหม่แล้ว').then(load)}
          >
            🔗 จับคู่ผู้ใช้อัตโนมัติ ({summary.unmatchedHolder})
          </button>
        )}
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th>เบอร์โทรศัพท์</th><th>ผู้ใช้งาน</th><th>ฝ่าย</th><th>ค่าย</th>
                <th>โปรโมชั่น</th><th className="right">รายเดือน</th><th>รอบโปร</th><th>สถานะ</th><th></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((l) => (
                <tr key={l.id} style={l.status === 'cancelled' ? { opacity: 0.6 } : undefined}>
                  <td className="mono nowrap"><b>{l.numberDisplay}</b></td>
                  <td>
                    {l.holderDisplay ? (
                      <>
                        <div>{l.holderDisplay}{l.nickname ? <span className="muted"> ({l.nickname})</span> : null}</div>
                        {!l.holderMatched && <div className="sub" style={{ color: 'var(--amber)' }}>⚠ ยังไม่เชื่อมกับผู้ใช้</div>}
                      </>
                    ) : <span className="muted">-</span>}
                  </td>
                  <td className="nowrap">{l.department ?? '-'}</td>
                  <td className="nowrap">{l.carrier ?? '-'}</td>
                  <td style={{ maxWidth: 280 }}>
                    {l.packageName && <div>{l.packageName}</div>}
                    {l.detail && <div className="sub">{l.detail}</div>}
                    {!l.packageName && !l.detail && <span className="muted">-</span>}
                  </td>
                  <td className="right">
                    {l.monthlyFee != null ? <b>{money(l.monthlyFee)}</b> : <span style={{ color: 'var(--red)' }}>ยังไม่ระบุ</span>}
                  </td>
                  <td className="nowrap">
                    {l.promoEndDate ? (
                      <>
                        <div className="mono sub">{l.promoStartDate ? `${thDate(l.promoStartDate)} →` : 'ถึง'}</div>
                        <div className="mono">{thDate(l.promoEndDate)}</div>
                        {l.status === 'active' && <PromoBadge days={l.promoDaysLeft} />}
                      </>
                    ) : (
                      <span className="muted">ยังไม่ระบุ</span>
                    )}
                  </td>
                  <td>
                    <Badge text={l.statusLabel ?? l.status} tone={STATUS[l.status]?.tone ?? 'gray'} />
                    {statusDate(l) && <div className="sub">{thDate(statusDate(l))}</div>}
                    <div className="sub">{DEVICE[l.deviceType] ?? l.deviceType}</div>
                  </td>
                  <td className="nowrap">
                    <button className="btn sm" onClick={() => openHistory(l)}>ประวัติ</button>{' '}
                    <button className="btn sm" onClick={() => { setTransfer(l); setTransferTo({ id: '', name: '', nickname: '', note: '' }); }}>โอน</button>{' '}
                    <button
                      className="btn sm"
                      onClick={() => setEditing({
                        ...l,
                        activatedDate: l.activatedDate?.slice(0, 10) ?? '',
                        suspendedDate: l.suspendedDate?.slice(0, 10) ?? '',
                        transferredDate: l.transferredDate?.slice(0, 10) ?? '',
                        cancelledDate: l.cancelledDate?.slice(0, 10) ?? '',
                        promoStartDate: l.promoStartDate?.slice(0, 10) ?? '',
                        promoEndDate: l.promoEndDate?.slice(0, 10) ?? '',
                      })}
                    >แก้ไข</button>{' '}
                    <button className="btn sm danger" onClick={() => remove(l)}>ลบ</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={9}><div className="empty">ไม่พบเบอร์ตามเงื่อนไข</div></td></tr>}
            </tbody>
          </table>
        </div>
        <div className="card-head" style={{ borderTop: '1px solid var(--border)', borderBottom: 'none' }}>
          <span className="muted">{total === 0 ? 'ไม่มีรายการ' : `${(page - 1) * perPage + 1}-${Math.min(page * perPage, total)} จาก ${total} เบอร์`}</span>
          <span className="spacer" />
          <button className="btn sm" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>‹ ก่อนหน้า</button>
          <span style={{ padding: '0 10px' }}>{page} / {pages}</span>
          <button className="btn sm" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>ถัดไป ›</button>
        </div>
      </div>

      {/* ---------- นำเข้า ---------- */}
      {wb && (
        <Modal
          wide
          title="นำเข้าทะเบียนเบอร์โทรจาก Excel"
          onClose={closeImport}
          footer={
            <>
              <button className="btn" onClick={closeImport}>ยกเลิก</button>
              <button className="btn primary" onClick={doImport} disabled={importing || !preview}>
                {importing ? 'กำลังนำเข้า...' : `นำเข้า ${preview?.total ?? 0} เบอร์`}
              </button>
            </>
          }
        >
          <div className="field-row">
            <Field label="เลือกชีต" hint={`ไฟล์นี้มี ${sheets.length} ชีต · ใช้เป็นทะเบียนได้ ${usableSheets.length} ชีต`}>
              <select
                value={sheetName}
                onChange={(e) => {
                  const info = sheets.find((s) => s.name === e.target.value);
                  if (info && wb) selectSheet(wb, info);
                }}
              >
                {sheets.map((s) => (
                  <option key={s.name} value={s.name} disabled={!s.usable}>
                    {s.usable ? '✅' : '⛔'} {s.name} ({s.rows} แถว){s.usable ? '' : ' — ไม่พบคอลัมน์เบอร์โทร'}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <details style={{ marginBottom: 14 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600, padding: '8px 0' }}>
              🔧 จับคู่คอลัมน์ (ระบบเดาให้แล้ว — กดเพื่อแก้ถ้าไม่ตรง)
            </summary>
            <div className="field-row" style={{ marginTop: 10 }}>
              {PHONE_FIELDS.map((f) => (
                <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`}>
                  <select value={mapping[f.key] ?? -1} onChange={(e) => changeMapping(f.key, Number(e.target.value))}>
                    <option value={-1}>— ไม่ใช้ —</option>
                    {header.map((h, i) => (
                      <option key={i} value={i}>{i + 1}. {h || '(ไม่มีชื่อ)'}</option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
          </details>

          {preview && (
            <>
              <div className="stat-row" style={{ marginBottom: 14 }}>
                <div className="stat"><div className="label">อ่านได้</div><div className="value" style={{ fontSize: 22 }}>{preview.total}</div></div>
                <div className="stat"><div className="label">เพิ่มใหม่</div><div className="value" style={{ fontSize: 22, color: 'var(--green)' }}>{preview.willAdd}</div></div>
                <div className="stat"><div className="label">ทับของเดิม</div><div className="value" style={{ fontSize: 22, color: 'var(--amber)' }}>{preview.willUpdate}</div></div>
                <div className="stat"><div className="label">จับได้ว่ายกเลิก</div><div className="value" style={{ fontSize: 22 }}>{preview.cancelled}</div></div>
                <div className="stat"><div className="label">ไม่รู้ค่ารายเดือน</div><div className="value" style={{ fontSize: 22, color: preview.noFee ? 'var(--red)' : undefined }}>{preview.noFee}</div></div>
              </div>

              <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
                <table className="data">
                  <thead>
                    <tr><th>#</th><th>เบอร์</th><th>ผู้ใช้งาน</th><th>ฝ่าย</th><th>ค่าย</th><th className="right">รายเดือน</th><th>สถานะ</th><th>ผล</th></tr>
                  </thead>
                  <tbody>
                    {(preview.rows as Record<string, any>[]).map((r) => (
                      <tr key={r.line}>
                        <td className="sub">{r.line}</td>
                        <td className="mono nowrap">{r.numberDisplay}</td>
                        <td>
                          {r.holderName ?? '-'}
                          {r.holderName && (r.holderMatched
                            ? <div className="sub" style={{ color: 'var(--green)' }}>✔ {r.holderMatchedName}</div>
                            : <div className="sub" style={{ color: 'var(--amber)' }}>⚠ ไม่พบในทะเบียนผู้ใช้</div>)}
                        </td>
                        <td className="nowrap">{r.department ?? '-'}</td>
                        <td className="nowrap">{r.carrier ?? '-'}</td>
                        <td className="right">{r.monthlyFee != null ? money(r.monthlyFee) : <span style={{ color: 'var(--red)' }}>?</span>}</td>
                        <td><Badge text={STATUS[r.status]?.label ?? r.status} tone={STATUS[r.status]?.tone ?? 'gray'} /></td>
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
            </>
          )}
        </Modal>
      )}

      {/* ---------- ประวัติผู้ถือครอง ---------- */}
      {history && (
        <Modal
          title={`ประวัติผู้ถือครอง ${history.line.numberDisplay}`}
          onClose={() => setHistory(null)}
          footer={<button className="btn" onClick={() => setHistory(null)}>ปิด</button>}
        >
          {history.assignments.length === 0 ? (
            <div className="empty">ยังไม่มีประวัติ</div>
          ) : (
            <table className="data">
              <thead><tr><th>ผู้ถือครอง</th><th>ตั้งแต่</th><th>ถึง</th><th>หมายเหตุ</th></tr></thead>
              <tbody>
                {history.assignments.map((a) => (
                  <tr key={a.id}>
                    <td><b>{a.name}</b>{a.nickname ? <span className="muted"> ({a.nickname})</span> : null}</td>
                    <td className="mono nowrap">{thDate(a.fromDate)}</td>
                    <td className="mono nowrap">{a.toDate ? thDate(a.toDate) : <Badge text="ปัจจุบัน" tone="green" />}</td>
                    <td className="sub">{a.note ?? '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Modal>
      )}

      {/* ---------- โอนเบอร์ ---------- */}
      {transfer && (
        <Modal
          title={`โอนเบอร์ ${transfer.numberDisplay}`}
          onClose={() => setTransfer(null)}
          footer={
            <>
              <button className="btn" onClick={() => setTransfer(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={doTransfer}>โอนเบอร์</button>
            </>
          }
        >
          <div className="muted" style={{ marginBottom: 14 }}>
            ผู้ถือครองปัจจุบัน: <b>{transfer.holderDisplay ?? 'ไม่ระบุ'}</b>
            <br />ระบบจะปิดช่วงเวลาของคนเดิมและบันทึกเป็นประวัติให้อัตโนมัติ
          </div>
          <Field label="ผู้ถือครองใหม่ (เลือกจากทะเบียนผู้ใช้)">
            <select
              value={transferTo.id}
              onChange={(e) => {
                const id = e.target.value ? Number(e.target.value) : '';
                const u = users.find((x) => x.id === id);
                setTransferTo((s) => ({ ...s, id, name: u?.name ?? s.name }));
              }}
            >
              <option value="">— พิมพ์ชื่อเองด้านล่าง —</option>
              {users.map((u) => <option key={u.id} value={u.id}>{u.name}{u.department ? ` · ${u.department}` : ''}</option>)}
            </select>
          </Field>
          <div className="field-row">
            <Field label="ชื่อผู้ถือครองใหม่ *">
              <input type="text" value={transferTo.name} onChange={(e) => setTransferTo((s) => ({ ...s, name: e.target.value }))} />
            </Field>
            <Field label="ชื่อเล่น">
              <input type="text" value={transferTo.nickname} onChange={(e) => setTransferTo((s) => ({ ...s, nickname: e.target.value }))} />
            </Field>
          </div>
          <Field label="หมายเหตุ" hint="เช่น รับช่วงต่อจากพนักงานที่ลาออก">
            <input type="text" value={transferTo.note} onChange={(e) => setTransferTo((s) => ({ ...s, note: e.target.value }))} />
          </Field>
        </Modal>
      )}

      {/* ---------- แก้ไข ---------- */}
      {editing && (
        <Modal
          wide
          title={editing.id ? `แก้ไขเบอร์ ${editing.numberDisplay ?? editing.number}` : 'เพิ่มเบอร์ใหม่'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn" onClick={() => setEditing(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={save}>บันทึก</button>
            </>
          }
        >
          <div className="field-row">
            <Field label="เบอร์โทรศัพท์ *" hint="ใส่ขีดหรือไม่ใส่ก็ได้"><input type="text" value={editing.number ?? ''} onChange={(e) => set('number', e.target.value)} /></Field>
            <Field label="ค่ายมือถือ"><input type="text" value={editing.carrier ?? ''} onChange={(e) => set('carrier', e.target.value)} placeholder="TRUE-H / AIS / DTAC" /></Field>
            <Field label="ประเภทอุปกรณ์">
              <select value={editing.deviceType ?? 'mobile'} onChange={(e) => set('deviceType', e.target.value)}>
                {Object.entries(DEVICE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </Field>
          </div>
          <div className="field-row">
            <Field label="ผู้ใช้งาน (จากทะเบียนผู้ใช้)" hint="เพื่อให้ชื่อตรงกับระบบแจ้งซ่อม">
              <select
                value={editing.holderIpUserId ?? ''}
                onChange={(e) => {
                  const id = e.target.value ? Number(e.target.value) : null;
                  const u = users.find((x) => x.id === id);
                  setEditing((s) => ({ ...s, holderIpUserId: id, holderName: u?.name ?? s?.holderName }));
                }}
              >
                <option value="">— ไม่ระบุ —</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </Field>
            <Field label="ชื่อผู้ใช้งาน (ข้อความ)"><input type="text" value={editing.holderName ?? ''} onChange={(e) => set('holderName', e.target.value)} /></Field>
            <Field label="ชื่อเล่น"><input type="text" value={editing.nickname ?? ''} onChange={(e) => set('nickname', e.target.value)} /></Field>
          </div>
          <div className="field-row">
            <Field label="ฝ่าย"><input type="text" value={editing.department ?? ''} onChange={(e) => set('department', e.target.value)} /></Field>
            <Field label="สาขา / สำนักงาน"><input type="text" value={editing.site ?? ''} onChange={(e) => set('site', e.target.value)} /></Field>
            <Field label="ค่ารายเดือน (บาท)"><input type="number" value={editing.monthlyFee ?? ''} onChange={(e) => set('monthlyFee', e.target.value)} /></Field>
          </div>
          <Field label="ชื่อแพ็กเกจ"><input type="text" value={editing.packageName ?? ''} onChange={(e) => set('packageName', e.target.value)} /></Field>
          <Field label="รายละเอียดโปรโมชั่น"><textarea style={{ minHeight: 60 }} value={editing.detail ?? ''} onChange={(e) => set('detail', e.target.value)} /></Field>

          <div className="field-row">
            <Field label="วันเริ่มโปร"><input type="date" value={editing.promoStartDate ?? ''} onChange={(e) => set('promoStartDate', e.target.value)} /></Field>
            <Field label="วันหมดโปร" hint="ระบบจะแจ้งเตือนล่วงหน้าก่อนโปรหมด">
              <input type="date" value={editing.promoEndDate ?? ''} onChange={(e) => set('promoEndDate', e.target.value)} />
            </Field>
            <Field label="วันที่เปิดใช้เบอร์"><input type="date" value={editing.activatedDate ?? ''} onChange={(e) => set('activatedDate', e.target.value)} /></Field>
          </div>

          <div className="field-row">
            <Field label="สถานะ">
              <select value={editing.status ?? 'active'} onChange={(e) => set('status', e.target.value)}>
                {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
              </select>
            </Field>
            {/* แสดงเฉพาะช่องวันที่ที่ตรงกับสถานะที่เลือก */}
            {(() => {
              const st = STATUS[editing.status ?? 'active'];
              if (!st?.dateField) return null;
              return (
                <Field label={st.dateLabel!} hint="เว้นว่างได้ — ระบบจะใส่วันนี้ให้เมื่อบันทึก">
                  <input
                    type="date"
                    value={(editing[st.dateField] as string | null) ?? ''}
                    onChange={(e) => set(st.dateField!, e.target.value)}
                  />
                </Field>
              );
            })()}
          </div>
          <div className="field-row">
            <Field label="หมายเลขซิม (SIM Serial)"><input type="text" value={editing.simSerial ?? ''} onChange={(e) => set('simSerial', e.target.value)} /></Field>
            <Field label="หมายเหตุ"><input type="text" value={editing.note ?? ''} onChange={(e) => set('note', e.target.value)} /></Field>
          </div>
        </Modal>
      )}
    </>
  );
}
