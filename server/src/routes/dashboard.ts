import type { FastifyInstance } from 'fastify';
import { prisma } from '../db.js';
import { requireAuth } from '../auth.js';
import { kpiPassed } from './kpi.js';

function monthKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export async function dashboardRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireAuth);

  app.get('/', async (req) => {
    const q = req.query as { periodKey?: string };
    const periodKey = q.periodKey || monthKey();
    const [y, m] = periodKey.split('-').map(Number);
    const monthStart = new Date(y, m - 1, 1);
    const monthEnd = new Date(y, m, 0, 23, 59, 59, 999);
    const today = new Date().setHours(0, 0, 0, 0);

    const [devices, contracts, incidents, metrics, problemStatuses, openIncidents, pmDue] = await Promise.all([
      prisma.device.findMany({
        where: { active: true },
        include: { group: true, status: true },
      }),
      prisma.maContract.findMany({ include: { device: true, vendor: true }, orderBy: { endDate: 'asc' } }),
      prisma.incident.findMany({
        where: { occurredAt: { gte: monthStart, lte: monthEnd } },
        select: { category: true, severity: true, status: true },
      }),
      prisma.kpiMetric.findMany({ where: { active: true }, include: { entries: { where: { periodKey } } } }),
      prisma.deviceStatus.findMany({ where: { isProblem: true }, select: { id: true } }),
      prisma.incident.findMany({
        where: { status: { in: ['open', 'investigating'] } },
        include: { device: { select: { name: true, assetId: true } } },
        orderBy: { occurredAt: 'desc' },
        take: 10,
      }),
      prisma.pmPlan.findMany({
        where: { active: true, nextDue: { lte: new Date(Date.now() + 30 * 86_400_000) } },
        include: { device: { select: { name: true, assetId: true } } },
        orderBy: { nextDue: 'asc' },
        take: 10,
      }),
    ]);

    // ---- MA: หมดอายุ / ใกล้หมด / ปกติ (นับตามสัญญาล่าสุดของแต่ละอุปกรณ์) ----
    const latestByDevice = new Map<number, (typeof contracts)[number]>();
    for (const c of contracts) {
      const cur = latestByDevice.get(c.deviceId);
      if (!cur || c.endDate > cur.endDate) latestByDevice.set(c.deviceId, c);
    }
    let maExpired = 0, maSoon = 0, maOk = 0;
    for (const c of latestByDevice.values()) {
      const days = Math.round((new Date(c.endDate).setHours(0, 0, 0, 0) - today) / 86_400_000);
      if (days < 0) maExpired++;
      else if (days <= 90) maSoon++;
      else maOk++;
    }

    // แจ้งเตือนสัญญา MA (เรียงใกล้หมดก่อน แสดง 20 รายการ)
    const maAlerts = contracts
      .map((c) => ({
        id: c.id,
        deviceName: c.device.name,
        assetId: c.device.assetId,
        endDate: c.endDate,
        vendor: c.vendor?.name ?? null,
        daysLeft: Math.round((new Date(c.endDate).setHours(0, 0, 0, 0) - today) / 86_400_000),
      }))
      .filter((c) => c.daysLeft <= 90)
      .slice(0, 20);

    // ---- สรุปเหตุการณ์เดือนนี้ตามหมวด ----
    const byCategory: Record<string, number> = {};
    for (const i of incidents) byCategory[i.category] = (byCategory[i.category] ?? 0) + 1;

    // ---- KPI เดือนนี้ ----
    let kpiPass = 0, kpiFail = 0, kpiNoData = 0;
    for (const mt of metrics) {
      const p = kpiPassed(mt.direction, mt.target, mt.entries[0]?.value);
      if (p === null) kpiNoData++;
      else if (p) kpiPass++;
      else kpiFail++;
    }

    // ---- อุปกรณ์ตามกลุ่ม / ตามชนิด ----
    const byGroup: Record<string, number> = {};
    const byType: Record<string, number> = {};
    for (const d of devices) {
      const g = d.group?.name ?? 'ไม่ระบุกลุ่ม';
      byGroup[g] = (byGroup[g] ?? 0) + 1;
      const t = d.type ?? 'อื่นๆ';
      byType[t] = (byType[t] ?? 0) + 1;
    }

    const problemIds = new Set(problemStatuses.map((s) => s.id));
    const problemDevices = devices.filter((d) => d.statusId != null && problemIds.has(d.statusId));

    return {
      periodKey,
      cards: {
        devices: devices.length,
        incidentsThisMonth: incidents.length,
        maExpired,
        maSoon,
        maOk,
        kpiPass,
        kpiTotal: metrics.length,
        problemDevices: problemDevices.length,
        openIncidents: openIncidents.length,
      },
      maAlerts,
      byCategory,
      byGroup,
      byType,
      kpi: { pass: kpiPass, fail: kpiFail, noData: kpiNoData },
      problemDevices: problemDevices.map((d) => ({
        id: d.id, assetId: d.assetId, name: d.name, status: d.status?.name ?? '-', color: d.status?.color ?? '#999',
      })),
      openIncidents: openIncidents.map((i) => ({
        id: i.id, title: i.title, severity: i.severity, status: i.status,
        device: i.device ? `${i.device.name} (${i.device.assetId})` : null, occurredAt: i.occurredAt,
      })),
      pmDue: pmDue.map((p) => ({
        id: p.id, title: p.title, device: p.device?.name ?? null, nextDue: p.nextDue,
        daysLeft: Math.round((new Date(p.nextDue).setHours(0, 0, 0, 0) - today) / 86_400_000),
      })),
    };
  });
}
