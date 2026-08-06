import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth, requirePermission, audit } from '../auth.js';

const schema = z.object({
  title: z.string().min(1),
  deviceId: z.number().nullish(),
  frequency: z.enum(['monthly', 'quarterly', 'halfyear', 'yearly']),
  nextDue: z.string(),
  assignee: z.string().nullish(),
  checklist: z.string().nullish(),
  active: z.boolean().optional(),
});

const MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, halfyear: 6, yearly: 12 };

export async function pmRoutes(app: FastifyInstance) {
  const canUse = requirePermission('pm');

  app.get('/', { preHandler: requireAuth }, async () => {
    const plans = await prisma.pmPlan.findMany({
      include: { device: { select: { name: true, assetId: true } }, logs: { orderBy: { doneAt: 'desc' }, take: 1 } },
      orderBy: { nextDue: 'asc' },
    });
    const today = new Date().setHours(0, 0, 0, 0);
    return plans.map((p) => ({
      ...p,
      daysLeft: Math.round((new Date(p.nextDue).setHours(0, 0, 0, 0) - today) / 86_400_000),
    }));
  });

  app.post('/', { preHandler: canUse }, async (req) => {
    const d = schema.parse(req.body);
    const p = await prisma.pmPlan.create({ data: { ...d, nextDue: new Date(d.nextDue) } });
    await audit(req, 'create', 'PmPlan', p.id, p.title);
    return p;
  });

  app.put('/:id', { preHandler: canUse }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const d = schema.partial().parse(req.body);
    const p = await prisma.pmPlan.update({
      where: { id },
      data: { ...d, nextDue: d.nextDue ? new Date(d.nextDue) : undefined },
    });
    await audit(req, 'update', 'PmPlan', id, p.title);
    return p;
  });

  app.delete('/:id', { preHandler: canUse }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    await prisma.pmPlan.delete({ where: { id } });
    await audit(req, 'delete', 'PmPlan', id);
    return { ok: true };
  });

  // ทำ PM เสร็จ -> บันทึกประวัติ + เลื่อนกำหนดถัดไปตามความถี่
  app.post('/:id/done', { preHandler: canUse }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const d = z.object({ note: z.string().nullish(), doneAt: z.string().nullish() }).parse(req.body ?? {});
    const plan = await prisma.pmPlan.findUnique({ where: { id } });
    if (!plan) return reply.code(404).send({ error: 'ไม่พบแผน' });

    const doneAt = d.doneAt ? new Date(d.doneAt) : new Date();
    const next = new Date(doneAt);
    next.setMonth(next.getMonth() + (MONTHS[plan.frequency] ?? 1));

    await prisma.pmLog.create({ data: { planId: id, doneAt, userId: req.user.id, note: d.note ?? null } });
    const updated = await prisma.pmPlan.update({ where: { id }, data: { lastDone: doneAt, nextDue: next } });
    await audit(req, 'done', 'PmPlan', id, plan.title);
    return updated;
  });

  app.get('/:id/logs', { preHandler: requireAuth }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    return prisma.pmLog.findMany({
      where: { planId: id },
      include: { user: { select: { name: true } } },
      orderBy: { doneAt: 'desc' },
    });
  });
}
