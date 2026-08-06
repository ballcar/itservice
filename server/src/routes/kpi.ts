import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth, requirePermission, audit } from '../auth.js';

const metricSchema = z.object({
  name: z.string().min(1),
  unit: z.string().nullish(),
  target: z.number(),
  direction: z.enum(['gte', 'lte']).default('gte'),
  period: z.string().default('monthly'),
  active: z.boolean().optional(),
  sort: z.number().optional(),
});

function monthKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** ผ่านเกณฑ์ไหม — null = ยังไม่มีข้อมูล */
export function kpiPassed(direction: string, target: number, value: number | null | undefined): boolean | null {
  if (value == null) return null;
  return direction === 'gte' ? value >= target : value <= target;
}

export async function kpiRoutes(app: FastifyInstance) {
  const canUse = requirePermission('kpi');

  // ผล KPI ของงวดที่เลือก (พร้อมสถานะผ่าน/ไม่ผ่าน)
  app.get('/', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { periodKey?: string };
    const periodKey = q.periodKey || monthKey();
    const metrics = await prisma.kpiMetric.findMany({
      where: { active: true },
      include: { entries: { where: { periodKey } } },
      orderBy: [{ sort: 'asc' }, { id: 'asc' }],
    });
    return {
      periodKey,
      metrics: metrics.map((m) => {
        const entry = m.entries[0] ?? null;
        return {
          id: m.id,
          name: m.name,
          unit: m.unit,
          target: m.target,
          direction: m.direction,
          value: entry?.value ?? null,
          note: entry?.note ?? null,
          passed: kpiPassed(m.direction, m.target, entry?.value),
        };
      }),
    };
  });

  // แนวโน้มย้อนหลัง 12 งวด
  app.get('/trend', { preHandler: requireAuth }, async () => {
    const metrics = await prisma.kpiMetric.findMany({
      where: { active: true },
      include: { entries: { orderBy: { periodKey: 'desc' }, take: 12 } },
      orderBy: [{ sort: 'asc' }, { id: 'asc' }],
    });
    return metrics.map((m) => ({
      id: m.id,
      name: m.name,
      unit: m.unit,
      target: m.target,
      direction: m.direction,
      points: m.entries
        .slice()
        .reverse()
        .map((e) => ({ periodKey: e.periodKey, value: e.value, passed: kpiPassed(m.direction, m.target, e.value) })),
    }));
  });

  app.post('/metrics', { preHandler: canUse }, async (req) => {
    const m = await prisma.kpiMetric.create({ data: metricSchema.parse(req.body) });
    await audit(req, 'create', 'KpiMetric', m.id, m.name);
    return m;
  });

  app.put('/metrics/:id', { preHandler: canUse }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const m = await prisma.kpiMetric.update({ where: { id }, data: metricSchema.partial().parse(req.body) });
    await audit(req, 'update', 'KpiMetric', id, m.name);
    return m;
  });

  app.delete('/metrics/:id', { preHandler: canUse }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    await prisma.kpiMetric.delete({ where: { id } });
    await audit(req, 'delete', 'KpiMetric', id);
    return { ok: true };
  });

  // บันทึกผลของงวด
  app.put('/entry', { preHandler: canUse }, async (req) => {
    const d = z
      .object({ metricId: z.number(), periodKey: z.string(), value: z.number(), note: z.string().nullish() })
      .parse(req.body);
    const e = await prisma.kpiEntry.upsert({
      where: { metricId_periodKey: { metricId: d.metricId, periodKey: d.periodKey } },
      create: d,
      update: { value: d.value, note: d.note ?? null },
    });
    await audit(req, 'update', 'KpiEntry', e.id, `${d.periodKey} = ${d.value}`);
    return e;
  });
}
