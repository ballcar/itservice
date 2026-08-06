import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { KpiRow } from '../lib/types';
import { monthKey, monthLabel } from '../lib/format';
import { Badge, Field, Modal, confirmDelete, useAsync, useToast } from '../components/ui';

type Trend = { id: number; name: string; unit?: string | null; target: number; points: { periodKey: string; value: number; passed: boolean | null }[] };

export default function Kpi() {
  const [period, setPeriod] = useState(monthKey());
  const [rows, setRows] = useState<KpiRow[]>([]);
  const [trend, setTrend] = useState<Trend[]>([]);
  const [editing, setEditing] = useState<Partial<KpiRow> | null>(null);
  const [values, setValues] = useState<Record<number, string>>({});
  const call = useAsync();
  const toast = useToast();

  const load = useCallback(() => {
    api
      .get<{ periodKey: string; metrics: KpiRow[] }>(`/api/kpi?periodKey=${period}`)
      .then((r) => {
        setRows(r.metrics);
        setValues(Object.fromEntries(r.metrics.map((m) => [m.id, m.value == null ? '' : String(m.value)])));
      })
      .catch((e) => toast(e.message, 'err'));
    api.get<Trend[]>('/api/kpi/trend').then(setTrend).catch(() => {});
  }, [period, toast]);

  useEffect(load, [load]);

  async function saveEntry(m: KpiRow) {
    const raw = values[m.id];
    if (raw === '' || raw == null) return;
    const ok = await call(() => api.put('/api/kpi/entry', { metricId: m.id, periodKey: period, value: Number(raw) }), 'บันทึกแล้ว');
    if (ok) load();
  }

  async function saveMetric() {
    if (!editing?.name || editing.target == null) return toast('ต้องกรอกชื่อและเป้าหมาย', 'err');
    const body = {
      name: editing.name,
      unit: editing.unit ?? null,
      target: Number(editing.target),
      direction: editing.direction ?? 'gte',
    };
    const ok = await call(
      () => (editing.id ? api.put(`/api/kpi/metrics/${editing.id}`, body) : api.post('/api/kpi/metrics', body)),
      'บันทึกตัวชี้วัดแล้ว',
    );
    if (ok) {
      setEditing(null);
      load();
    }
  }

  async function removeMetric(m: KpiRow) {
    if (!confirmDelete(m.name)) return;
    if (await call(() => api.del(`/api/kpi/metrics/${m.id}`), 'ลบแล้ว')) load();
  }

  const pass = rows.filter((r) => r.passed === true).length;
  const fail = rows.filter((r) => r.passed === false).length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>KPI วัดผลไอที</h1>
          <div className="sub">ตัวชี้วัดที่ไม่ผ่านเกณฑ์จะถูกแจ้งเตือนอัตโนมัติ</div>
        </div>
        <div className="spacer" />
        <input className="input" style={{ width: 160 }} type="month" value={period} onChange={(e) => setPeriod(e.target.value)} />
        <button className="btn primary" onClick={() => setEditing({ direction: 'gte', target: 0 })}>+ เพิ่มตัวชี้วัด</button>
      </div>

      <div className="stat-row">
        <div className="stat"><div className="label">ตัวชี้วัดทั้งหมด</div><div className="value">{rows.length}</div></div>
        <div className="stat"><div className="label">ผ่านเกณฑ์</div><div className="value" style={{ color: 'var(--green)' }}>{pass}</div></div>
        <div className="stat"><div className="label">ไม่ผ่านเกณฑ์</div><div className="value" style={{ color: 'var(--red)' }}>{fail}</div></div>
        <div className="stat"><div className="label">ยังไม่มีข้อมูล</div><div className="value muted">{rows.length - pass - fail}</div></div>
      </div>

      <div className="card">
        <div className="card-head">ผลประจำ {monthLabel(period)}</div>
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>ตัวชี้วัด</th><th>เกณฑ์เป้าหมาย</th><th style={{ width: 180 }}>ผลจริง</th><th>สถานะ</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td><b>{m.name}</b></td>
                  <td className="nowrap">{m.direction === 'gte' ? '≥' : '≤'} {m.target}{m.unit}</td>
                  <td>
                    <div className="row" style={{ flexWrap: 'nowrap' }}>
                      <input
                        className="input" style={{ width: 100 }} type="number"
                        value={values[m.id] ?? ''}
                        onChange={(e) => setValues((s) => ({ ...s, [m.id]: e.target.value }))}
                        onBlur={() => saveEntry(m)}
                      />
                      <span className="muted">{m.unit}</span>
                    </div>
                  </td>
                  <td>
                    {m.passed === null ? <Badge text="ยังไม่มีข้อมูล" tone="gray" />
                      : m.passed ? <Badge text="ผ่าน" tone="green" /> : <Badge text="ไม่ผ่าน" tone="red" />}
                  </td>
                  <td className="nowrap">
                    <button className="btn sm" onClick={() => setEditing(m)}>แก้ไข</button>{' '}
                    <button className="btn sm danger" onClick={() => removeMetric(m)}>ลบ</button>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={5}><div className="empty">ยังไม่มีตัวชี้วัด</div></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card mt">
        <div className="card-head">แนวโน้มย้อนหลัง 12 งวด</div>
        <div className="card-body">
          {trend.length === 0 && <div className="empty">ยังไม่มีข้อมูล</div>}
          {trend.map((t) => (
            <div key={t.id} style={{ marginBottom: 18 }}>
              <div className="row" style={{ marginBottom: 6 }}>
                <b>{t.name}</b>
                <span className="muted">เป้า {t.target}{t.unit}</span>
              </div>
              <div className="row" style={{ gap: 4, alignItems: 'flex-end', height: 60 }}>
                {t.points.length === 0 && <span className="muted">ยังไม่มีข้อมูล</span>}
                {t.points.map((p) => {
                  const max = Math.max(t.target, ...t.points.map((x) => x.value)) || 1;
                  return (
                    <div key={p.periodKey} title={`${p.periodKey}: ${p.value}${t.unit ?? ''}`} style={{ textAlign: 'center' }}>
                      <div
                        style={{
                          width: 26, height: Math.max(4, (p.value / max) * 52),
                          background: p.passed ? 'var(--green)' : 'var(--red)', borderRadius: 4,
                        }}
                      />
                      <div className="sub" style={{ fontSize: 10 }}>{p.periodKey.slice(5)}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {editing && (
        <Modal
          title={editing.id ? 'แก้ไขตัวชี้วัด' : 'เพิ่มตัวชี้วัด'}
          onClose={() => setEditing(null)}
          footer={
            <>
              <button className="btn" onClick={() => setEditing(null)}>ยกเลิก</button>
              <button className="btn primary" onClick={saveMetric}>บันทึก</button>
            </>
          }
        >
          <Field label="ชื่อตัวชี้วัด *">
            <input type="text" value={editing.name ?? ''} onChange={(e) => setEditing((s) => ({ ...s, name: e.target.value }))} />
          </Field>
          <div className="field-row">
            <Field label="ทิศทาง">
              <select value={editing.direction ?? 'gte'} onChange={(e) => setEditing((s) => ({ ...s, direction: e.target.value as 'gte' | 'lte' }))}>
                <option value="gte">ยิ่งมากยิ่งดี (≥ เป้า)</option>
                <option value="lte">ยิ่งน้อยยิ่งดี (≤ เป้า)</option>
              </select>
            </Field>
            <Field label="เป้าหมาย *">
              <input type="number" value={editing.target ?? ''} onChange={(e) => setEditing((s) => ({ ...s, target: Number(e.target.value) }))} />
            </Field>
            <Field label="หน่วย" hint="เช่น % ครั้ง ชม.">
              <input type="text" value={editing.unit ?? ''} onChange={(e) => setEditing((s) => ({ ...s, unit: e.target.value }))} />
            </Field>
          </div>
        </Modal>
      )}
    </>
  );
}
