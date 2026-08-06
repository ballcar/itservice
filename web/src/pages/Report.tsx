// หน้าแจ้งซ่อมสำหรับพนักงาน — เปิดได้โดยไม่ต้องล็อกอิน ระบบรู้จักจากไอพี
import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { thDateTime } from '../lib/format';
import { Badge, Field, useToast } from '../components/ui';
import { applyMode, rememberThemeColor } from '../lib/theme';

type WhoAmI = { ip: string; known: boolean; name: string | null; account: string | null; department: string | null; phone: string | null };
type Category = { id: number; name: string };
type Person = { id: number; name: string; department: string | null };
type Ticket = {
  id: number;
  ticketNo: string;
  categoryName: string | null;
  detail: string;
  status: string;
  statusLabel: string;
  acceptedByName: string | null;
  resolution: string | null;
  createdAt: string;
};

const TONE: Record<string, 'blue' | 'amber' | 'green' | 'gray'> = {
  open: 'blue',
  accepted: 'amber',
  done: 'green',
  cancelled: 'gray',
};

export default function Report() {
  const [me, setMe] = useState<WhoAmI | null>(null);
  const [domain, setDomain] = useState('');
  const [categories, setCategories] = useState<Category[]>([]);
  const [mine, setMine] = useState<Ticket[]>([]);

  // เปลี่ยนผู้แจ้ง (กรณีเครื่องตัวเองเสีย มายืมเครื่องคนอื่นแจ้ง)
  const [people, setPeople] = useState<Person[]>([]);
  const [picking, setPicking] = useState(false);
  const [pickSearch, setPickSearch] = useState('');
  const [reportAs, setReportAs] = useState<Person | null>(null);

  const [account, setAccount] = useState('');
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [detail, setDetail] = useState('');
  const [priority, setPriority] = useState('normal');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<Ticket | null>(null);

  const toast = useToast();

  function loadMine() {
    api.get<Ticket[]>('/api/tickets/mine').then(setMine).catch(() => {});
  }

  useEffect(() => {
    api.get<WhoAmI>('/api/tickets/whoami').then((w) => {
      setMe(w);
      if (w.account) setAccount(w.account);
    }).catch((e) => toast(e.message, 'err'));
    api.get<Category[]>('/api/tickets/categories').then(setCategories).catch(() => {});
    api.get<{ domain: string }>('/api/tickets/domain').then((d) => setDomain(d.domain)).catch(() => {});
    api.get<Person[]>('/api/tickets/people').then(setPeople).catch(() => {});
    // หน้านี้เปิดได้โดยไม่ล็อกอิน จึงต้องโหลดธีมเอง (App จะโหลดให้เฉพาะตอนมี layout)
    api.get<Record<string, string>>('/api/settings/public').then((s) => {
      rememberThemeColor(s.themeColor ?? null);
      applyMode(undefined, s.themeColor);
    }).catch(() => {});
    loadMine();
  }, [toast]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!categoryId) return toast('กรุณาเลือกรายการปัญหา', 'err');
    if (detail.trim().length < 3) return toast('กรุณาอธิบายอาการเสีย', 'err');

    setBusy(true);
    try {
      const t = await api.post<Ticket>('/api/tickets', {
        account: account.trim() || undefined,
        name: me?.known || reportAs ? undefined : account.trim() || undefined,
        reportAsIpUserId: reportAs?.id ?? undefined,
        categoryId: Number(categoryId),
        detail: detail.trim(),
        priority,
      });
      setSent(t);
      setDetail('');
      setCategoryId('');
      setPriority('normal');
      setReportAs(null);
      loadMine();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="report-page">
      <div className="report-wrap">
        <div className="card">
          <div className="report-title">🔧 แจ้งซ่อม / แจ้งปัญหาไอที</div>

          <div className="card-body">
            <div className="ip-bar">
              ℹ️ ไอพีของคุณ: <b>{me?.ip ?? '...'}</b>
              {reportAs ? (
                <> | ผู้แจ้ง: <b>{reportAs.name}</b>{reportAs.department ? ` (${reportAs.department})` : ''}</>
              ) : me?.known ? (
                <> | ผู้แจ้ง: <b>{me.name}</b>{me.department ? ` (${me.department})` : ''}</>
              ) : null}
            </div>

            {reportAs && me?.known && reportAs.name !== me.name && (
              <div className="info-bar">
                📌 กำลังแจ้งในนาม <b>{reportAs.name}</b> โดยใช้เครื่องของ <b>{me.name}</b> —
                ฝ่ายไอทีจะเห็นทั้งสองชื่อ จะได้ติดต่อกลับถูกคน
              </div>
            )}

            {/* เครื่องตัวเองเสีย มายืมเครื่องข้างๆ แจ้ง -> เปลี่ยนชื่อผู้แจ้งได้ ไม่ต้องใช้รหัสผ่าน */}
            {!sent && (
              <div className="who-row">
                {picking ? (
                  <div style={{ width: '100%' }}>
                    <input
                      className="input"
                      autoFocus
                      placeholder="🔍 พิมพ์ชื่อของคุณเพื่อค้นหา..."
                      value={pickSearch}
                      onChange={(e) => setPickSearch(e.target.value)}
                    />
                    <div className="people-list">
                      {people
                        .filter((p) => !pickSearch || p.name.includes(pickSearch) || (p.department ?? '').includes(pickSearch))
                        .slice(0, 40)
                        .map((p) => (
                          <button
                            type="button"
                            key={p.id}
                            className="people-item"
                            onClick={() => { setReportAs(p); setPicking(false); setPickSearch(''); }}
                          >
                            <b>{p.name}</b>
                            {p.department && <span className="muted"> · {p.department}</span>}
                          </button>
                        ))}
                      {people.filter((p) => !pickSearch || p.name.includes(pickSearch)).length === 0 && (
                        <div className="empty" style={{ padding: 14 }}>ไม่พบชื่อนี้ — พิมพ์ชื่อบัญชีในช่องด้านล่างแทนได้</div>
                      )}
                    </div>
                    <button type="button" className="btn sm" onClick={() => { setPicking(false); setPickSearch(''); }}>ยกเลิก</button>
                  </div>
                ) : (
                  <>
                    <span className="muted">
                      {reportAs || me?.known ? 'ไม่ใช่คุณ? (เช่น เครื่องตัวเองเสีย มายืมเครื่องนี้แจ้ง)' : 'เลือกชื่อของคุณจากรายชื่อพนักงาน'}
                    </span>
                    <button type="button" className="btn sm" onClick={() => setPicking(true)}>
                      👤 {reportAs || me?.known ? 'เปลี่ยนผู้แจ้ง' : 'เลือกชื่อของฉัน'}
                    </button>
                    {reportAs && (
                      <button type="button" className="btn sm" onClick={() => setReportAs(null)}>
                        ↩ กลับเป็นเจ้าของเครื่อง
                      </button>
                    )}
                  </>
                )}
              </div>
            )}

            {me && !me.known && !reportAs && (
              <div className="warn-bar">
                ⚠️ ยังไม่มีไอพีนี้ในทะเบียน — กด "เลือกชื่อของฉัน" ด้านบน หรือพิมพ์ชื่อบัญชีในช่องด้านล่าง
                แล้วแจ้งฝ่ายไอทีให้เพิ่มเครื่องของคุณเข้าทะเบียน จะได้ไม่ต้องเลือกอีก
              </div>
            )}

            {sent ? (
              <div className="success-box">
                <div style={{ fontSize: 42 }}>✅</div>
                <h2 style={{ margin: '8px 0' }}>ส่งเรื่องเรียบร้อยแล้ว</h2>
                <p>
                  เลขที่ใบแจ้ง <b className="mono">{sent.ticketNo}</b>
                  <br />
                  ฝ่ายไอทีได้รับแจ้งแล้ว จะติดต่อกลับโดยเร็วที่สุด
                </p>
                <button className="btn primary" onClick={() => setSent(null)}>แจ้งเรื่องใหม่อีกครั้ง</button>
              </div>
            ) : (
              <form onSubmit={submit}>
                <Field
                  label="ระบุชื่อบัญชีพนักงาน :"
                  hint={domain ? `⌨️ ระบบจะค้นหาและเติมโดเมน ${domain} ให้อัตโนมัติ` : undefined}
                >
                  <div className="input-suffix">
                    <input
                      type="text"
                      value={account}
                      onChange={(e) => setAccount(e.target.value)}
                      placeholder="พิมพ์ชื่อผู้ใช้งาน เช่น somchai.ka"
                    />
                    {domain && <span className="suffix">{domain}</span>}
                  </div>
                </Field>

                <hr className="sep" />

                <Field label="รายการปัญหา *">
                  <select value={categoryId} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')}>
                    <option value="">-- เลือกรายการ --</option>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </Field>

                <Field label="ความเร่งด่วน">
                  <select value={priority} onChange={(e) => setPriority(e.target.value)}>
                    <option value="low">ไม่เร่ง — รอได้</option>
                    <option value="normal">ปกติ</option>
                    <option value="high">เร่ง — กระทบงาน</option>
                    <option value="urgent">ด่วนมาก — ทำงานต่อไม่ได้</option>
                  </select>
                </Field>

                <Field label="รายละเอียดปัญหา *">
                  <textarea
                    value={detail}
                    onChange={(e) => setDetail(e.target.value)}
                    placeholder="ระบุอาการเสีย..."
                    style={{ minHeight: 150 }}
                  />
                </Field>

                <div className="row" style={{ justifyContent: 'center', marginTop: 10 }}>
                  <button className="btn primary" disabled={busy}>
                    {busy ? 'กำลังส่ง...' : 'ส่งข้อมูลแจ้งซ่อม'}
                  </button>
                  <button type="button" className="btn" onClick={() => { setDetail(''); setCategoryId(''); }}>
                    ยกเลิก
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>

        {mine.length > 0 && (
          <div className="card mt">
            <div className="card-head">📋 เรื่องที่คุณเคยแจ้ง</div>
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th>เลขที่</th><th>วันที่แจ้ง</th><th>เรื่อง</th><th>สถานะ</th><th>ผู้รับเรื่อง</th></tr>
                </thead>
                <tbody>
                  {mine.map((t) => (
                    <tr key={t.id}>
                      <td className="mono">{t.ticketNo}</td>
                      <td className="mono nowrap">{thDateTime(t.createdAt)}</td>
                      <td>
                        <div>{t.categoryName ?? '-'}</div>
                        <div className="sub">{t.detail}</div>
                        {t.resolution && <div className="sub" style={{ color: 'var(--green)' }}>วิธีแก้: {t.resolution}</div>}
                      </td>
                      <td><Badge text={t.statusLabel} tone={TONE[t.status] ?? 'gray'} /></td>
                      <td>{t.acceptedByName ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="report-foot">
          เจ้าหน้าที่ไอที? <a href="#/login">เข้าสู่ระบบที่นี่</a>
        </div>
      </div>
    </div>
  );
}
