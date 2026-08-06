import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { ChecklistRun, ChecklistTemplate } from '../lib/types';
import { dateKey, monthKey, monthLabel, RUN_STATUS_LABEL, thDate } from '../lib/format';
import { Badge, useAsync, useToast } from '../components/ui';

type Draft = Record<number, { result: 'pass' | 'fail' | 'na'; note: string }>;

export default function Checklist({ mode }: { mode: 'daily' | 'monthly' }) {
  const [templates, setTemplates] = useState<ChecklistTemplate[]>([]);
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [periodKey, setPeriodKey] = useState(mode === 'monthly' ? monthKey() : dateKey());
  const [template, setTemplate] = useState<ChecklistTemplate | null>(null);
  const [run, setRun] = useState<ChecklistRun | null>(null);
  const [draft, setDraft] = useState<Draft>({});
  const [note, setNote] = useState('');
  const call = useAsync();
  const toast = useToast();

  // รายวันมี 2 แบบ (ระบบทั่วไป + CCTV) — รวมมาให้เลือกในหน้าเดียว
  useEffect(() => {
    const periods = mode === 'monthly' ? ['monthly'] : ['daily', 'cctv'];
    Promise.all(periods.map((p) => api.get<ChecklistTemplate[]>(`/api/checklists/templates?period=${p}`)))
      .then((lists) => {
        const all = lists.flat();
        setTemplates(all);
        setTemplateId((cur) => cur ?? all[0]?.id ?? null);
      })
      .catch((e) => toast(e.message, 'err'));
  }, [mode, toast]);

  const loadRun = useCallback(() => {
    if (!templateId) return;
    api
      .get<{ template: ChecklistTemplate; run: ChecklistRun }>(`/api/checklists/run?templateId=${templateId}&periodKey=${periodKey}`)
      .then((r) => {
        setTemplate(r.template);
        setRun(r.run);
        setNote(r.run.note ?? '');
        const d: Draft = {};
        for (const res of r.run.results) d[res.itemId] = { result: res.result, note: res.note ?? '' };
        setDraft(d);
      })
      .catch((e) => toast(e.message, 'err'));
  }, [templateId, periodKey, toast]);

  useEffect(loadRun, [loadRun]);

  const locked = run?.status === 'approved';

  function setItem(itemId: number, patch: Partial<{ result: 'pass' | 'fail' | 'na'; note: string }>) {
    setDraft((s) => {
      const current = s[itemId] ?? { result: 'na' as const, note: '' };
      return { ...s, [itemId]: { ...current, ...patch } };
    });
  }

  function payload() {
    return {
      note,
      results: Object.entries(draft).map(([itemId, v]) => ({ itemId: Number(itemId), result: v.result, note: v.note || null })),
    };
  }

  async function save() {
    if (!run) return;
    if (await call(() => api.put(`/api/checklists/run/${run.id}`, payload()), 'บันทึกร่างแล้ว')) loadRun();
  }

  async function submit() {
    if (!run) return;
    const fails = Object.values(draft).filter((d) => d.result === 'fail').length;
    const nas = Object.values(draft).filter((d) => d.result === 'na').length;
    if (nas > 0 && !window.confirm(`ยังมี ${nas} ข้อที่ยังไม่ได้ตรวจ ต้องการส่งเลยหรือไม่?`)) return;

    const ok = await call(async () => {
      await api.put(`/api/checklists/run/${run.id}`, payload());
      await api.post(`/api/checklists/run/${run.id}/submit`);
    }, fails > 0 ? `ส่งรายงานแล้ว — แจ้งเตือน ${fails} รายการที่ไม่ผ่าน` : 'ส่งรายงานรออนุมัติแล้ว');
    if (ok) loadRun();
  }

  const passCount = Object.values(draft).filter((d) => d.result === 'pass').length;
  const failCount = Object.values(draft).filter((d) => d.result === 'fail').length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{mode === 'monthly' ? 'เช็คลิสต์ประจำเดือน' : 'เช็คลิสต์ประจำวัน'}</h1>
          <div className="sub">บันทึกสถานะระบบ · ข้อที่ไม่ผ่านจะถูกแจ้งเตือนอัตโนมัติ</div>
        </div>
        <div className="spacer" />
        <select className="input" style={{ width: 260 }} value={templateId ?? ''} onChange={(e) => setTemplateId(Number(e.target.value))}>
          {templates.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <input
          className="input" style={{ width: 170 }}
          type={mode === 'monthly' ? 'month' : 'date'}
          value={periodKey}
          onChange={(e) => setPeriodKey(e.target.value)}
        />
      </div>

      {run && (
        <div className="toolbar">
          <Badge
            text={RUN_STATUS_LABEL[run.status] ?? run.status}
            tone={run.status === 'approved' ? 'green' : run.status === 'submitted' ? 'blue' : run.status === 'rejected' ? 'red' : 'gray'}
          />
          <span className="muted">
            งวด {mode === 'monthly' ? monthLabel(periodKey) : thDate(periodKey)} · ผู้บันทึก {run.user?.name ?? '-'}
          </span>
          <span style={{ flex: 1 }} />
          <span className="muted">ผ่าน <b style={{ color: 'var(--green)' }}>{passCount}</b> · ไม่ผ่าน <b style={{ color: 'var(--red)' }}>{failCount}</b></span>
        </div>
      )}

      {run?.status === 'rejected' && run.rejectReason && (
        <div className="card" style={{ borderColor: 'var(--red)', marginBottom: 16 }}>
          <div className="card-body" style={{ color: '#b91c1c' }}>
            <b>ถูกตีกลับ:</b> {run.rejectReason}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-head">
          {template?.name ?? 'เช็คลิสต์'}
          <span className="spacer" />
          {locked && <span className="muted">อนุมัติแล้ว — แก้ไขไม่ได้</span>}
        </div>
        <div className="card-body">
          {!template?.items.length && <div className="empty">แม่แบบนี้ยังไม่มีรายการตรวจ</div>}

          {template?.items.map((item) => {
            const d = draft[item.id] ?? { result: 'na' as const, note: '' };
            return (
              <div className="check-item" key={item.id}>
                <div>
                  <div className="label">{item.label}</div>
                  {item.hint && <div className="hint">{item.hint}</div>}
                  {(d.result === 'fail' || d.note) && (
                    <input
                      className="input" style={{ marginTop: 8 }}
                      placeholder={d.result === 'fail' ? 'ระบุปัญหาที่พบ (จะถูกส่งไปในข้อความแจ้งเตือน)' : 'หมายเหตุ'}
                      value={d.note} disabled={locked}
                      onChange={(e) => setItem(item.id, { note: e.target.value })}
                    />
                  )}
                </div>
                <div className="seg">
                  {(['pass', 'fail', 'na'] as const).map((r) => (
                    <button
                      key={r}
                      className={`${d.result === r ? `on ${r}` : ''}`}
                      disabled={locked}
                      onClick={() => setItem(item.id, { result: r })}
                    >
                      {r === 'pass' ? '✓ ผ่าน' : r === 'fail' ? '✕ ไม่ผ่าน' : '– ไม่ตรวจ'}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}

          <div className="field mt">
            <label>หมายเหตุรวม</label>
            <textarea value={note} disabled={locked} onChange={(e) => setNote(e.target.value)} placeholder="บันทึกเพิ่มเติมของรอบนี้" />
          </div>

          {!locked && (
            <div className="row">
              <button className="btn" onClick={save}>💾 บันทึกร่าง</button>
              <button className="btn primary" onClick={submit}>📤 ส่งรออนุมัติ</button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
