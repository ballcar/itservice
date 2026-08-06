import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { ChecklistRun, ChecklistTemplate, RunSummary } from '../lib/types';
import { RUN_STATUS_LABEL, monthLabel, thDate, thDateTime } from '../lib/format';
import { Badge, Modal, useAsync, useToast } from '../components/ui';

// results ของหน้านี้แนบชื่อรายการตรวจ (item) มาด้วย จึงต้อง Omit ของเดิมออกก่อน
type RunDetail = Omit<ChecklistRun, 'results'> & {
  template: ChecklistTemplate;
  user: { name: string };
  results: { id: number; itemId: number; result: 'pass' | 'fail' | 'na'; note?: string | null; item: { label: string } }[];
};

export default function Approve() {
  const [rows, setRows] = useState<RunSummary[]>([]);
  const [status, setStatus] = useState('submitted');
  const [detail, setDetail] = useState<RunDetail | null>(null);
  const call = useAsync();
  const toast = useToast();

  const load = useCallback(() => {
    api
      .get<RunSummary[]>(`/api/checklists/runs${status ? `?status=${status}` : ''}`)
      .then(setRows)
      .catch((e) => toast(e.message, 'err'));
  }, [status, toast]);

  useEffect(load, [load]);

  async function decide(id: number, approve: boolean) {
    let reason: string | null = null;
    if (!approve) {
      reason = window.prompt('เหตุผลที่ตีกลับ:');
      if (reason === null) return;
    }
    const ok = await call(
      () => api.post(`/api/checklists/run/${id}/approve`, { approve, reason }),
      approve ? 'อนุมัติแล้ว' : 'ตีกลับแล้ว',
    );
    if (ok) {
      setDetail(null);
      load();
    }
  }

  function open(id: number) {
    api.get<RunDetail>(`/api/checklists/runs/${id}`).then(setDetail).catch((e) => toast(e.message, 'err'));
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>อนุมัติรายงาน</h1>
          <div className="sub">ตรวจสอบเช็คลิสต์ที่เจ้าหน้าที่ส่งมา แล้วอนุมัติหรือตีกลับ</div>
        </div>
        <div className="spacer" />
        <select className="input" style={{ width: 170 }} value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="submitted">รออนุมัติ</option>
          <option value="approved">อนุมัติแล้ว</option>
          <option value="rejected">ตีกลับ</option>
          <option value="draft">ร่าง</option>
          <option value="">ทั้งหมด</option>
        </select>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>รายงาน</th><th>งวด</th><th>ผู้บันทึก</th><th>ผลตรวจ</th><th>สถานะ</th><th>ผู้อนุมัติ</th><th></th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><b>{r.templateName}</b></td>
                  <td className="mono nowrap">{r.period === 'monthly' ? monthLabel(r.periodKey) : thDate(r.periodKey)}</td>
                  <td>{r.userName}</td>
                  <td className="nowrap">
                    <span style={{ color: 'var(--green)' }}>✓ {r.passCount}</span>{' '}
                    <span style={{ color: 'var(--red)' }}>✕ {r.failCount}</span>{' '}
                    <span className="muted">– {r.naCount}</span>
                  </td>
                  <td>
                    <Badge
                      text={RUN_STATUS_LABEL[r.status] ?? r.status}
                      tone={r.status === 'approved' ? 'green' : r.status === 'submitted' ? 'blue' : r.status === 'rejected' ? 'red' : 'gray'}
                    />
                  </td>
                  <td>
                    {r.approverName ?? '-'}
                    {r.approvedAt && <div className="sub">{thDateTime(r.approvedAt)}</div>}
                  </td>
                  <td className="nowrap">
                    <button className="btn sm" onClick={() => open(r.id)}>ดูรายละเอียด</button>
                    {r.status === 'submitted' && (
                      <>
                        {' '}<button className="btn sm success" onClick={() => decide(r.id, true)}>อนุมัติ</button>
                        {' '}<button className="btn sm danger" onClick={() => decide(r.id, false)}>ตีกลับ</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={7}><div className="empty">ไม่มีรายงานในสถานะนี้</div></td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {detail && (
        <Modal
          wide
          title={`${detail.template.name} — ${detail.periodKey}`}
          onClose={() => setDetail(null)}
          footer={
            detail.status === 'submitted' ? (
              <>
                <button className="btn danger" onClick={() => decide(detail.id, false)}>ตีกลับ</button>
                <button className="btn success" onClick={() => decide(detail.id, true)}>อนุมัติ</button>
              </>
            ) : (
              <button className="btn" onClick={() => setDetail(null)}>ปิด</button>
            )
          }
        >
          <div className="muted" style={{ marginBottom: 12 }}>ผู้บันทึก: {detail.user.name}</div>
          <table className="data">
            <thead><tr><th>รายการตรวจ</th><th style={{ width: 110 }}>ผล</th><th>หมายเหตุ</th></tr></thead>
            <tbody>
              {detail.results.map((r) => (
                <tr key={r.id}>
                  <td>{r.item.label}</td>
                  <td>
                    <Badge
                      text={r.result === 'pass' ? 'ผ่าน' : r.result === 'fail' ? 'ไม่ผ่าน' : 'ไม่ตรวจ'}
                      tone={r.result === 'pass' ? 'green' : r.result === 'fail' ? 'red' : 'gray'}
                    />
                  </td>
                  <td>{r.note ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {detail.note && <div className="mt"><b>หมายเหตุรวม:</b> {detail.note}</div>}
        </Modal>
      )}
    </>
  );
}
