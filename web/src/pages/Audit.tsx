import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { AuditRow } from '../lib/types';
import { thDateTime } from '../lib/format';
import { Badge, useToast } from '../components/ui';

const ACTION_LABEL: Record<string, string> = {
  login: 'เข้าสู่ระบบ',
  login_failed: 'เข้าสู่ระบบไม่สำเร็จ',
  create: 'เพิ่ม',
  update: 'แก้ไข',
  delete: 'ลบ',
  approve: 'อนุมัติ',
  reject: 'ตีกลับ',
  submit: 'ส่งรายงาน',
  done: 'ทำเสร็จ',
  scan: 'สั่งตรวจสอบ',
};

const TONE: Record<string, 'green' | 'amber' | 'red' | 'blue' | 'gray'> = {
  login: 'blue', login_failed: 'red', create: 'green', update: 'amber',
  delete: 'red', approve: 'green', reject: 'red', submit: 'blue',
};

export default function Audit() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [action, setAction] = useState('');
  const toast = useToast();

  const load = useCallback(() => {
    api.get<AuditRow[]>(`/api/audit${action ? `?action=${action}` : ''}`).then(setRows).catch((e) => toast(e.message, 'err'));
  }, [action, toast]);

  useEffect(load, [load]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Audit Log</h1>
          <div className="sub">บันทึกทุกการเข้าสู่ระบบและการแก้ไขข้อมูล</div>
        </div>
        <div className="spacer" />
        <select className="input" style={{ width: 190 }} value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">ทุกประเภท</option>
          {Object.entries(ACTION_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>เวลา</th><th>ผู้ใช้</th><th>การกระทำ</th><th>ข้อมูล</th><th>รายละเอียด</th><th>IP</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="mono nowrap">{thDateTime(r.at)}</td>
                  <td><b>{r.userName}</b></td>
                  <td><Badge text={ACTION_LABEL[r.action] ?? r.action} tone={TONE[r.action] ?? 'gray'} /></td>
                  <td className="mono">{r.entity}{r.entityId ? ` #${r.entityId}` : ''}</td>
                  <td>{r.detail ?? '-'}</td>
                  <td className="mono sub">{r.ip ?? '-'}</td>
                </tr>
              ))}
              {rows.length === 0 && <tr><td colSpan={6}><div className="empty">ยังไม่มีบันทึก</div></td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
