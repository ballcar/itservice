import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { ChannelMeta, EventDef, NotifyChannel, NotifyLog, NotifyRule, Reminder } from '../lib/types';
import { SEVERITY_LABEL, isoDateTimeLocal, thDateTime } from '../lib/format';
import { Badge, Field, Modal, confirmDelete, useAsync, useToast } from '../components/ui';

type Tab = 'channels' | 'rules' | 'reminders' | 'logs';

const TYPE_ICON: Record<string, string> = {
  teams: '🟣', telegram: '✈️', discord: '💬', email: '📧', line: '💚', whatsapp: '🟩', webhook: '🔗',
};

export default function Notify() {
  const [tab, setTab] = useState<Tab>('channels');
  const [meta, setMeta] = useState<{ events: EventDef[]; channelTypes: ChannelMeta[] } | null>(null);
  const [channels, setChannels] = useState<NotifyChannel[]>([]);
  const [rules, setRules] = useState<NotifyRule[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [logs, setLogs] = useState<NotifyLog[]>([]);

  const [chEdit, setChEdit] = useState<Partial<NotifyChannel> | null>(null);
  const [ruleEdit, setRuleEdit] = useState<Partial<NotifyRule> | null>(null);
  const [remEdit, setRemEdit] = useState<Partial<Reminder> & { channelIdList?: number[] } | null>(null);

  const call = useAsync();
  const toast = useToast();

  const load = useCallback(() => {
    api.get<NotifyChannel[]>('/api/notify/channels').then(setChannels).catch((e) => toast(e.message, 'err'));
    api.get<NotifyRule[]>('/api/notify/rules').then(setRules).catch(() => {});
    api.get<Reminder[]>('/api/notify/reminders').then(setReminders).catch(() => {});
    api.get<NotifyLog[]>('/api/notify/logs').then(setLogs).catch(() => {});
  }, [toast]);

  useEffect(() => {
    api.get<{ events: EventDef[]; channelTypes: ChannelMeta[] }>('/api/notify/meta').then(setMeta).catch(() => {});
    load();
  }, [load]);

  const eventLabel = (key: string) => meta?.events.find((e) => e.key === key)?.label ?? key;
  const chMeta = (type?: string) => meta?.channelTypes.find((c) => c.type === type);

  /* ---------- ช่องทาง ---------- */
  async function saveChannel() {
    if (!chEdit?.name || !chEdit.type) return toast('ต้องกรอกชื่อและเลือกชนิด', 'err');
    const body = { name: chEdit.name, type: chEdit.type, config: chEdit.config ?? {}, enabled: chEdit.enabled ?? true };
    const ok = await call(
      () => (chEdit.id ? api.put(`/api/notify/channels/${chEdit.id}`, body) : api.post('/api/notify/channels', body)),
      'บันทึกช่องทางแล้ว',
    );
    if (ok) {
      setChEdit(null);
      load();
    }
  }

  async function testSend(id: number) {
    await call(() => api.post(`/api/notify/channels/${id}/test`), 'ส่งข้อความทดสอบแล้ว ลองเช็คที่ปลายทาง');
    api.get<NotifyLog[]>('/api/notify/logs').then(setLogs).catch(() => {});
  }

  /* ---------- กฎ ---------- */
  async function saveRule() {
    if (!ruleEdit?.name || !ruleEdit.event) return toast('ต้องกรอกชื่อและเลือกเหตุการณ์', 'err');
    const body = {
      name: ruleEdit.name,
      event: ruleEdit.event,
      enabled: ruleEdit.enabled ?? true,
      channelIds: ruleEdit.channelIds ?? [],
      leadDays: ruleEdit.leadDays ?? [],
      minSeverity: ruleEdit.minSeverity || null,
      template: ruleEdit.template || null,
      quietStart: ruleEdit.quietStart || null,
      quietEnd: ruleEdit.quietEnd || null,
    };
    const ok = await call(
      () => (ruleEdit.id ? api.put(`/api/notify/rules/${ruleEdit.id}`, body) : api.post('/api/notify/rules', body)),
      'บันทึกกฎแล้ว',
    );
    if (ok) {
      setRuleEdit(null);
      load();
    }
  }

  /* ---------- เตือนความจำ ---------- */
  async function saveReminder() {
    if (!remEdit?.title || !remEdit.remindAt) return toast('ต้องกรอกหัวข้อและเวลา', 'err');
    const body = {
      title: remEdit.title,
      detail: remEdit.detail ?? null,
      remindAt: remEdit.remindAt,
      leadMin: Number(remEdit.leadMin ?? 0),
      channelIds: remEdit.channelIdList ?? [],
      repeat: remEdit.repeat || null,
    };
    const ok = await call(
      () => (remEdit.id ? api.put(`/api/notify/reminders/${remEdit.id}`, body) : api.post('/api/notify/reminders', body)),
      'บันทึกการเตือนแล้ว',
    );
    if (ok) {
      setRemEdit(null);
      load();
    }
  }

  const selectedEvent = meta?.events.find((e) => e.key === ruleEdit?.event);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>ตั้งค่าการแจ้งเตือน</h1>
          <div className="sub">ตั้งช่องทาง → ผูกกับเหตุการณ์ → ระบบส่งให้อัตโนมัติ</div>
        </div>
        <div className="spacer" />
        <button className="btn" onClick={() => call(() => api.post('/api/notify/scan-now'), 'สั่งตรวจสอบแล้ว')}>
          🔄 ตรวจสอบเดี๋ยวนี้
        </button>
      </div>

      <div className="toolbar">
        {([
          ['channels', `📡 ช่องทางส่ง (${channels.length})`],
          ['rules', `⚙️ กฎแจ้งเตือน (${rules.length})`],
          ['reminders', `🔔 เตือนความจำ (${reminders.filter((r) => !r.done).length})`],
          ['logs', '📜 ประวัติการส่ง'],
        ] as [Tab, string][]).map(([k, label]) => (
          <button key={k} className={`btn${tab === k ? ' primary' : ''}`} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>

      {/* ---------------- ช่องทาง ---------------- */}
      {tab === 'channels' && (
        <>
          <div className="row" style={{ marginBottom: 14 }}>
            <button className="btn primary" onClick={() => setChEdit({ type: 'telegram', config: {}, enabled: true })}>+ เพิ่มช่องทาง</button>
          </div>
          <div className="grid cols-3">
            {channels.map((c) => (
              <div className="card" key={c.id}>
                <div className="card-head">
                  <span>{TYPE_ICON[c.type] ?? '📨'} {c.name}</span>
                  <span className="spacer" />
                  <Badge text={c.enabled ? 'เปิด' : 'ปิด'} tone={c.enabled ? 'green' : 'gray'} />
                </div>
                <div className="card-body">
                  <div className="muted" style={{ marginBottom: 12 }}>{chMeta(c.type)?.label ?? c.type}</div>
                  <div className="row">
                    <button className="btn sm" onClick={() => testSend(c.id)}>ทดสอบส่ง</button>
                    <button className="btn sm" onClick={() => setChEdit(c)}>แก้ไข</button>
                    <button
                      className="btn sm danger"
                      onClick={async () => {
                        if (!confirmDelete(c.name)) return;
                        if (await call(() => api.del(`/api/notify/channels/${c.id}`), 'ลบแล้ว')) load();
                      }}
                    >ลบ</button>
                  </div>
                </div>
              </div>
            ))}
            {channels.length === 0 && (
              <div className="card"><div className="empty">ยังไม่มีช่องทาง — เริ่มที่ Telegram หรือ Discord ง่ายที่สุด</div></div>
            )}
          </div>
        </>
      )}

      {/* ---------------- กฎ ---------------- */}
      {tab === 'rules' && (
        <>
          <div className="row" style={{ marginBottom: 14 }}>
            <button className="btn primary" onClick={() => setRuleEdit({ enabled: true, channelIds: [], leadDays: [] })}>+ เพิ่มกฎ</button>
          </div>
          <div className="card">
            <div className="table-wrap">
              <table className="data">
                <thead>
                  <tr><th>ชื่อกฎ</th><th>เหตุการณ์</th><th>ส่งไปที่</th><th>เตือนล่วงหน้า</th><th>เงื่อนไข</th><th>สถานะ</th><th></th></tr>
                </thead>
                <tbody>
                  {rules.map((r) => (
                    <tr key={r.id}>
                      <td><b>{r.name}</b></td>
                      <td>{eventLabel(r.event)}</td>
                      <td>
                        {r.channelIds.length === 0
                          ? <span className="badge red">ยังไม่ได้เลือกช่องทาง</span>
                          : r.channelIds.map((id) => channels.find((c) => c.id === id)?.name ?? `#${id}`).join(', ')}
                      </td>
                      <td>{r.leadDays.length ? r.leadDays.map((d) => `${d} วัน`).join(', ') : '-'}</td>
                      <td>
                        {r.minSeverity ? `ตั้งแต่ระดับ ${SEVERITY_LABEL[r.minSeverity]}` : '-'}
                        {r.quietStart && <div className="sub">ห้ามรบกวน {r.quietStart}-{r.quietEnd}</div>}
                      </td>
                      <td><Badge text={r.enabled ? 'เปิด' : 'ปิด'} tone={r.enabled ? 'green' : 'gray'} /></td>
                      <td className="nowrap">
                        <button className="btn sm" onClick={() => setRuleEdit(r)}>แก้ไข</button>{' '}
                        <button
                          className="btn sm danger"
                          onClick={async () => {
                            if (!confirmDelete(r.name)) return;
                            if (await call(() => api.del(`/api/notify/rules/${r.id}`), 'ลบแล้ว')) load();
                          }}
                        >ลบ</button>
                      </td>
                    </tr>
                  ))}
                  {rules.length === 0 && <tr><td colSpan={7}><div className="empty">ยังไม่มีกฎ</div></td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ---------------- เตือนความจำ ---------------- */}
      {tab === 'reminders' && (
        <>
          <div className="row" style={{ marginBottom: 14 }}>
            <button className="btn primary" onClick={() => setRemEdit({ leadMin: 0, channelIdList: [], remindAt: isoDateTimeLocal(new Date()) })}>
              + ตั้งเตือนความจำ
            </button>
          </div>
          <div className="card">
            <div className="table-wrap">
              <table className="data">
                <thead><tr><th>หัวข้อ</th><th>เวลาที่นัด</th><th>เตือนล่วงหน้า</th><th>ทำซ้ำ</th><th>สถานะ</th><th></th></tr></thead>
                <tbody>
                  {reminders.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <div><b>{r.title}</b></div>
                        {r.detail && <div className="sub">{r.detail}</div>}
                      </td>
                      <td className="mono nowrap">{thDateTime(r.remindAt)}</td>
                      <td>{r.leadMin ? `${r.leadMin} นาที` : 'ตรงเวลา'}</td>
                      <td>{r.repeat === 'daily' ? 'ทุกวัน' : r.repeat === 'weekly' ? 'ทุกสัปดาห์' : r.repeat === 'monthly' ? 'ทุกเดือน' : 'ครั้งเดียว'}</td>
                      <td>
                        {r.done ? <Badge text="ส่งแล้ว" tone="gray" /> : <Badge text="รอส่ง" tone="blue" />}
                      </td>
                      <td className="nowrap">
                        <button
                          className="btn sm"
                          onClick={() => setRemEdit({ ...r, remindAt: isoDateTimeLocal(r.remindAt), channelIdList: JSON.parse(r.channelIds || '[]') })}
                        >แก้ไข</button>{' '}
                        <button
                          className="btn sm danger"
                          onClick={async () => {
                            if (!confirmDelete(r.title)) return;
                            if (await call(() => api.del(`/api/notify/reminders/${r.id}`), 'ลบแล้ว')) load();
                          }}
                        >ลบ</button>
                      </td>
                    </tr>
                  ))}
                  {reminders.length === 0 && <tr><td colSpan={6}><div className="empty">ยังไม่มีรายการเตือน</div></td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* ---------------- ประวัติ ---------------- */}
      {tab === 'logs' && (
        <div className="card">
          <div className="table-wrap">
            <table className="data">
              <thead><tr><th>เวลา</th><th>เหตุการณ์</th><th>ช่องทาง</th><th>ข้อความ</th><th>ผล</th></tr></thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="mono nowrap">{thDateTime(l.sentAt)}</td>
                    <td>{eventLabel(l.event)}<div className="sub">{l.rule?.name ?? '-'}</div></td>
                    <td>{l.channel ? `${TYPE_ICON[l.channel.type] ?? ''} ${l.channel.name}` : '-'}</td>
                    <td style={{ whiteSpace: 'pre-wrap', maxWidth: 380 }}>{l.body}</td>
                    <td>
                      <Badge
                        text={l.status === 'sent' ? 'ส่งแล้ว' : l.status === 'failed' ? 'ล้มเหลว' : 'ข้าม'}
                        tone={l.status === 'sent' ? 'green' : l.status === 'failed' ? 'red' : 'gray'}
                      />
                      {l.error && <div className="sub" style={{ color: 'var(--red)' }}>{l.error}</div>}
                    </td>
                  </tr>
                ))}
                {logs.length === 0 && <tr><td colSpan={5}><div className="empty">ยังไม่มีประวัติการส่ง</div></td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ---------------- Modal: ช่องทาง ---------------- */}
      {chEdit && (
        <Modal
          title={chEdit.id ? `แก้ไขช่องทาง ${chEdit.name}` : 'เพิ่มช่องทางส่ง'}
          onClose={() => setChEdit(null)}
          footer={
            <>
              <button className="btn" onClick={() => setChEdit(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={saveChannel}>บันทึก</button>
            </>
          }
        >
          <div className="field-row">
            <Field label="ชื่อเรียก *">
              <input type="text" value={chEdit.name ?? ''} onChange={(e) => setChEdit((s) => ({ ...s, name: e.target.value }))} placeholder="กลุ่มไอที" />
            </Field>
            <Field label="ชนิด *">
              <select
                value={chEdit.type ?? ''}
                disabled={!!chEdit.id}
                onChange={(e) => setChEdit((s) => ({ ...s, type: e.target.value, config: {} }))}
              >
                {meta?.channelTypes.map((t) => <option key={t.type} value={t.type}>{TYPE_ICON[t.type]} {t.label}</option>)}
              </select>
            </Field>
          </div>

          {chMeta(chEdit.type)?.note && (
            <div className="card tint-card warn" style={{ marginBottom: 14 }}>
              <div className="card-body" style={{ fontSize: 13 }}>{chMeta(chEdit.type)!.note}</div>
            </div>
          )}

          {chMeta(chEdit.type)?.fields.map((f) => (
            <Field key={f.key} label={`${f.label}${f.required ? ' *' : ''}`} hint={f.hint}>
              {f.type === 'checkbox' ? (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={!!(chEdit.config as Record<string, unknown>)?.[f.key]}
                    onChange={(e) => setChEdit((s) => ({ ...s, config: { ...s?.config, [f.key]: e.target.checked } }))}
                  />
                  เปิดใช้งาน
                </label>
              ) : (
                <input
                  type={f.type === 'password' ? 'password' : f.type === 'number' ? 'number' : 'text'}
                  value={String((chEdit.config as Record<string, unknown>)?.[f.key] ?? '')}
                  onChange={(e) => setChEdit((s) => ({ ...s, config: { ...s?.config, [f.key]: e.target.value } }))}
                />
              )}
            </Field>
          ))}

          <label className="check">
            <input type="checkbox" checked={chEdit.enabled ?? true} onChange={(e) => setChEdit((s) => ({ ...s, enabled: e.target.checked }))} />
            เปิดใช้งานช่องทางนี้
          </label>
        </Modal>
      )}

      {/* ---------------- Modal: กฎ ---------------- */}
      {ruleEdit && (
        <Modal
          wide
          title={ruleEdit.id ? `แก้ไขกฎ ${ruleEdit.name}` : 'เพิ่มกฎแจ้งเตือน'}
          onClose={() => setRuleEdit(null)}
          footer={
            <>
              <button className="btn" onClick={() => setRuleEdit(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={saveRule}>บันทึก</button>
            </>
          }
        >
          <div className="field-row">
            <Field label="ชื่อกฎ *">
              <input type="text" value={ruleEdit.name ?? ''} onChange={(e) => setRuleEdit((s) => ({ ...s, name: e.target.value }))} />
            </Field>
            <Field label="เมื่อเกิดเหตุการณ์ *">
              <select value={ruleEdit.event ?? ''} onChange={(e) => setRuleEdit((s) => ({ ...s, event: e.target.value, template: null }))}>
                <option value="">— เลือกเหตุการณ์ —</option>
                {Object.entries(
                  (meta?.events ?? []).reduce<Record<string, EventDef[]>>((acc, ev) => {
                    (acc[ev.group] ||= []).push(ev);
                    return acc;
                  }, {}),
                ).map(([group, evs]) => (
                  <optgroup key={group} label={group}>
                    {evs.map((ev) => <option key={ev.key} value={ev.key}>{ev.label}</option>)}
                  </optgroup>
                ))}
              </select>
            </Field>
          </div>

          <Field label="ส่งไปที่ช่องทาง *">
            {channels.length === 0 ? (
              <div className="muted">ยังไม่มีช่องทาง — ไปเพิ่มที่แท็บ "ช่องทางส่ง" ก่อน</div>
            ) : (
              channels.map((c) => (
                <label className="check" key={c.id}>
                  <input
                    type="checkbox"
                    checked={(ruleEdit.channelIds ?? []).includes(c.id)}
                    onChange={(e) =>
                      setRuleEdit((s) => ({
                        ...s,
                        channelIds: e.target.checked
                          ? [...(s?.channelIds ?? []), c.id]
                          : (s?.channelIds ?? []).filter((x) => x !== c.id),
                      }))
                    }
                  />
                  {TYPE_ICON[c.type]} {c.name}
                </label>
              ))
            )}
          </Field>

          {selectedEvent?.supportsLead && (
            <Field label="เตือนล่วงหน้ากี่วัน" hint="คั่นด้วยจุลภาค เช่น 90, 60, 30, 7 — ระบบจะเตือนทุกจุดที่ระบุ">
              <input
                type="text"
                value={(ruleEdit.leadDays ?? []).join(', ')}
                onChange={(e) =>
                  setRuleEdit((s) => ({
                    ...s,
                    leadDays: e.target.value.split(',').map((x) => Number(x.trim())).filter((n) => Number.isFinite(n)),
                  }))
                }
              />
            </Field>
          )}

          {ruleEdit.event?.startsWith('incident') && (
            <Field label="ส่งเฉพาะระดับความรุนแรงตั้งแต่">
              <select value={ruleEdit.minSeverity ?? ''} onChange={(e) => setRuleEdit((s) => ({ ...s, minSeverity: e.target.value || null }))}>
                <option value="">ทุกระดับ</option>
                {Object.entries(SEVERITY_LABEL).map(([k, v]) => <option key={k} value={k}>{v} ขึ้นไป</option>)}
              </select>
            </Field>
          )}

          <div className="field-row">
            <Field label="ห้ามรบกวนตั้งแต่" hint="เว้นว่าง = ส่งได้ตลอดเวลา">
              <input type="time" value={ruleEdit.quietStart ?? ''} onChange={(e) => setRuleEdit((s) => ({ ...s, quietStart: e.target.value }))} />
            </Field>
            <Field label="ถึงเวลา">
              <input type="time" value={ruleEdit.quietEnd ?? ''} onChange={(e) => setRuleEdit((s) => ({ ...s, quietEnd: e.target.value }))} />
            </Field>
          </div>

          {selectedEvent && (
            <Field
              label="ข้อความแจ้งเตือน"
              hint={`เว้นว่างเพื่อใช้ข้อความมาตรฐาน · ตัวแปรที่ใช้ได้: ${selectedEvent.vars.map((v) => `{{${v}}}`).join(' ')}`}
            >
              <textarea
                style={{ minHeight: 120, fontFamily: 'Consolas, monospace' }}
                value={ruleEdit.template ?? ''}
                placeholder={selectedEvent.defaultTemplate}
                onChange={(e) => setRuleEdit((s) => ({ ...s, template: e.target.value }))}
              />
            </Field>
          )}

          <label className="check">
            <input type="checkbox" checked={ruleEdit.enabled ?? true} onChange={(e) => setRuleEdit((s) => ({ ...s, enabled: e.target.checked }))} />
            เปิดใช้งานกฎนี้
          </label>
        </Modal>
      )}

      {/* ---------------- Modal: เตือนความจำ ---------------- */}
      {remEdit && (
        <Modal
          title={remEdit.id ? 'แก้ไขการเตือน' : 'ตั้งเตือนความจำ / นัดหมาย'}
          onClose={() => setRemEdit(null)}
          footer={
            <>
              <button className="btn" onClick={() => setRemEdit(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={saveReminder}>บันทึก</button>
            </>
          }
        >
          <Field label="หัวข้อ *">
            <input type="text" value={remEdit.title ?? ''} onChange={(e) => setRemEdit((s) => ({ ...s, title: e.target.value }))} placeholder="นัดลูกค้าดูหน้างาน" />
          </Field>
          <Field label="รายละเอียด">
            <textarea value={remEdit.detail ?? ''} onChange={(e) => setRemEdit((s) => ({ ...s, detail: e.target.value }))} />
          </Field>
          <div className="field-row">
            <Field label="วันเวลาที่นัด *">
              <input type="datetime-local" value={remEdit.remindAt ?? ''} onChange={(e) => setRemEdit((s) => ({ ...s, remindAt: e.target.value }))} />
            </Field>
            <Field label="เตือนล่วงหน้า (นาที)">
              <input type="number" value={remEdit.leadMin ?? 0} onChange={(e) => setRemEdit((s) => ({ ...s, leadMin: Number(e.target.value) }))} />
            </Field>
            <Field label="ทำซ้ำ">
              <select value={remEdit.repeat ?? ''} onChange={(e) => setRemEdit((s) => ({ ...s, repeat: e.target.value || null }))}>
                <option value="">ครั้งเดียว</option>
                <option value="daily">ทุกวัน</option>
                <option value="weekly">ทุกสัปดาห์</option>
                <option value="monthly">ทุกเดือน</option>
              </select>
            </Field>
          </div>
          <Field label="ส่งไปช่องทาง" hint="ไม่เลือก = ใช้ทุกช่องทางที่ผูกกับกฎ 'เตือนความจำ'">
            {channels.map((c) => (
              <label className="check" key={c.id}>
                <input
                  type="checkbox"
                  checked={(remEdit.channelIdList ?? []).includes(c.id)}
                  onChange={(e) =>
                    setRemEdit((s) => ({
                      ...s,
                      channelIdList: e.target.checked
                        ? [...(s?.channelIdList ?? []), c.id]
                        : (s?.channelIdList ?? []).filter((x) => x !== c.id),
                    }))
                  }
                />
                {TYPE_ICON[c.type]} {c.name}
              </label>
            ))}
          </Field>
        </Modal>
      )}
    </>
  );
}
