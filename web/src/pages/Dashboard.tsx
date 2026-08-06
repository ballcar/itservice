import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import type { Dashboard as Dash } from '../lib/types';
import { monthKey, monthLabel, thDate, TH_MONTH_OPTIONS, SEVERITY_LABEL } from '../lib/format';
import { BarChart, Donut, Badge, DaysBadge, useToast } from '../components/ui';

// จานสีสำหรับกราฟวงกลม — เริ่มจากโทนแดงของธีมแล้วไล่ไปสีอื่นให้แยกกันออก
const GROUP_COLORS = ['#c62828', '#ef6c00', '#f9a825', '#2e7d32', '#00838f', '#5e35b1', '#ad1457', '#546e7a'];

export default function Dashboard() {
  const [data, setData] = useState<Dash | null>(null);
  const [period, setPeriod] = useState(monthKey());
  const toast = useToast();

  useEffect(() => {
    api.get<Dash>(`/api/dashboard?periodKey=${period}`).then(setData).catch((e) => toast(e.message, 'err'));
  }, [period, toast]);

  const [y, m] = period.split('-').map(Number);
  const years = [y - 1, y, y + 1];

  if (!data) return <div className="empty">กำลังโหลด...</div>;
  const c = data.cards;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>แดชบอร์ดภาพรวม</h1>
          <div className="sub">ประจำเดือน {monthLabel(period)}</div>
        </div>
        <div className="spacer" />
        <select className="input" style={{ width: 140 }} value={m} onChange={(e) => setPeriod(`${y}-${String(e.target.value).padStart(2, '0')}`)}>
          {TH_MONTH_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>{o.name}</option>
          ))}
        </select>
        <select className="input" style={{ width: 110 }} value={y} onChange={(e) => setPeriod(`${e.target.value}-${String(m).padStart(2, '0')}`)}>
          {years.map((yy) => (
            <option key={yy} value={yy}>{yy + 543}</option>
          ))}
        </select>
      </div>

      <div className="stat-row">
        <div className="stat">
          <div className="label">อุปกรณ์ในระบบ</div>
          <div className="value">{c.devices}</div>
        </div>
        <div className="stat">
          <div className="label">เหตุการณ์เดือนนี้</div>
          <div className="value" style={{ color: c.incidentsThisMonth ? 'var(--amber)' : undefined }}>{c.incidentsThisMonth}</div>
        </div>
        <div className="stat">
          <div className="label">MA หมดอายุ</div>
          <div className="value" style={{ color: c.maExpired ? 'var(--red)' : 'var(--green)' }}>{c.maExpired}</div>
        </div>
        <div className="stat">
          <div className="label">MA ใกล้หมด (90 วัน)</div>
          <div className="value" style={{ color: c.maSoon ? 'var(--amber)' : 'var(--green)' }}>{c.maSoon}</div>
        </div>
        <div className="stat">
          <div className="label">MA ปกติ</div>
          <div className="value" style={{ color: 'var(--green)' }}>{c.maOk}</div>
        </div>
        <div className="stat">
          <div className="label">KPI ผ่านเกณฑ์ (เดือนนี้)</div>
          <div className="value" style={{ color: 'var(--green)' }}>
            {c.kpiPass}<small>/{c.kpiTotal}</small>
          </div>
        </div>
      </div>

      <div className="grid cols-2">
        <div className="card">
          <div className="card-head">สรุปเหตุการณ์ (เดือนนี้)</div>
          <div className="card-body">
            <BarChart data={Object.entries(data.byCategory).map(([name, value]) => ({ name, value }))} />
          </div>
        </div>

        <div className="card">
          <div className="card-head">⚠️ แจ้งเตือนสัญญา MA</div>
          <div className="table-wrap" style={{ maxHeight: 320, overflowY: 'auto' }}>
            {data.maAlerts.length === 0 ? (
              <div className="empty">ไม่มีสัญญาที่ใกล้หมดใน 90 วัน 👍</div>
            ) : (
              <table className="data">
                <thead>
                  <tr><th>อุปกรณ์</th><th>หมดอายุ</th><th>คงเหลือ</th><th>Vendor</th></tr>
                </thead>
                <tbody>
                  {data.maAlerts.map((a) => (
                    <tr key={a.id}>
                      <td>
                        <div><b>{a.deviceName}</b></div>
                        <div className="sub mono">{a.assetId}</div>
                      </td>
                      <td className="mono nowrap">{thDate(a.endDate)}</td>
                      <td><DaysBadge days={a.daysLeft} /></td>
                      <td>{a.vendor ?? '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      <div className="grid cols-3 mt">
        <div className="card">
          <div className="card-head">🎯 ผล KPI เดือนนี้</div>
          <div className="card-body">
            <Donut
              data={[
                { name: 'ผ่าน', value: data.kpi.pass, color: '#22c55e' },
                { name: 'ไม่ผ่าน', value: data.kpi.fail, color: '#ef4444' },
                { name: 'ยังไม่มีข้อมูล', value: data.kpi.noData, color: '#cbd5e1' },
              ]}
            />
          </div>
        </div>

        <div className="card">
          <div className="card-head">📦 อุปกรณ์แต่ละกลุ่ม</div>
          <div className="card-body">
            <Donut
              data={Object.entries(data.byGroup).map(([name, value], i) => ({ name, value, color: GROUP_COLORS[i % GROUP_COLORS.length] }))}
            />
          </div>
        </div>

        <div className="card">
          <div className="card-head">🖥️ อุปกรณ์แต่ละ Type</div>
          <div className="card-body">
            <BarChart data={Object.entries(data.byType).map(([name, value]) => ({ name, value }))} />
          </div>
        </div>
      </div>

      <div className="grid cols-3 mt">
        <div className="card">
          <div className="card-head">🔴 อุปกรณ์ที่มีปัญหา</div>
          <div className="card-body">
            {data.problemDevices.length === 0 ? (
              <div className="empty">ทุกระบบปกติ 👍</div>
            ) : (
              <ul className="list-plain">
                {data.problemDevices.map((d) => (
                  <li key={d.id} className="row">
                    <span><b>{d.name}</b> <span className="sub mono">{d.assetId}</span></span>
                    <span className="spacer" style={{ flex: 1 }} />
                    <Badge text={d.status} color={d.color} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-head">🚨 เหตุการณ์ที่ยังไม่ปิด</div>
          <div className="card-body">
            {data.openIncidents.length === 0 ? (
              <div className="empty">ไม่มีเหตุการณ์ค้าง 👍</div>
            ) : (
              <ul className="list-plain">
                {data.openIncidents.map((i) => (
                  <li key={i.id}>
                    <div className="row">
                      <b>{i.title}</b>
                      <Badge
                        text={SEVERITY_LABEL[i.severity] ?? i.severity}
                        tone={i.severity === 'critical' || i.severity === 'high' ? 'red' : i.severity === 'medium' ? 'amber' : 'gray'}
                      />
                    </div>
                    <div className="sub">{i.device ?? '-'} · {thDate(i.occurredAt)}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-head">🔧 PM ที่ใกล้ถึงกำหนด</div>
          <div className="card-body">
            {data.pmDue.length === 0 ? (
              <div className="empty">ไม่มีงานใกล้ถึงกำหนด</div>
            ) : (
              <ul className="list-plain">
                {data.pmDue.map((p) => (
                  <li key={p.id}>
                    <div className="row">
                      <b>{p.title}</b>
                      <span style={{ flex: 1 }} />
                      <DaysBadge days={p.daysLeft} />
                    </div>
                    <div className="sub">{p.device ?? 'ไม่ระบุอุปกรณ์'} · กำหนด {thDate(p.nextDue)}</div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
