import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth, requirePermission, audit } from '../auth.js';

const schema = z.object({
  name: z.string().min(1),
  detail: z.string().nullish(),
  status: z.enum(['planning', 'running', 'hold', 'done', 'cancelled']).default('planning'),
  progress: z.number().min(0).max(100).default(0),
  startDate: z.string().nullish(),
  dueDate: z.string().nullish(),
  budget: z.number().nullish(),
  ownerId: z.number().nullish(),
});

const taskSchema = z.object({
  title: z.string().min(1),
  done: z.boolean().optional(),
  dueDate: z.string().nullish(),
  assignee: z.string().nullish(),
  sort: z.number().optional(),
});

const d2 = (s?: string | null) => (s ? new Date(s) : null);

export async function projectRoutes(app: FastifyInstance) {
  const canUse = requirePermission('projects');

  app.get('/', { preHandler: requireAuth }, async () => {
    const rows = await prisma.project.findMany({
      include: { owner: { select: { name: true } }, tasks: { orderBy: { sort: 'asc' } } },
      orderBy: [{ status: 'asc' }, { dueDate: 'asc' }],
    });
    const today = new Date().setHours(0, 0, 0, 0);
    return rows.map((p) => ({
      ...p,
      daysLeft: p.dueDate ? Math.round((new Date(p.dueDate).setHours(0, 0, 0, 0) - today) / 86_400_000) : null,
      taskDone: p.tasks.filter((t) => t.done).length,
      taskTotal: p.tasks.length,
    }));
  });

  app.post('/', { preHandler: canUse }, async (req) => {
    const d = schema.parse(req.body);
    const p = await prisma.project.create({
      data: { ...d, startDate: d2(d.startDate), dueDate: d2(d.dueDate) },
    });
    await audit(req, 'create', 'Project', p.id, p.name);
    return p;
  });

  app.put('/:id', { preHandler: canUse }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const d = schema.partial().parse(req.body);
    const p = await prisma.project.update({
      where: { id },
      data: {
        ...d,
        startDate: d.startDate === undefined ? undefined : d2(d.startDate),
        dueDate: d.dueDate === undefined ? undefined : d2(d.dueDate),
      },
    });
    await audit(req, 'update', 'Project', id, p.name);
    return p;
  });

  app.delete('/:id', { preHandler: canUse }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    await prisma.project.delete({ where: { id } });
    await audit(req, 'delete', 'Project', id);
    return { ok: true };
  });

  // ---------- งานย่อย ----------
  app.post('/:id/tasks', { preHandler: canUse }, async (req) => {
    const projectId = Number((req.params as { id: string }).id);
    const d = taskSchema.parse(req.body);
    return prisma.projectTask.create({ data: { ...d, projectId, dueDate: d2(d.dueDate) } });
  });

  app.put('/tasks/:taskId', { preHandler: canUse }, async (req) => {
    const id = Number((req.params as { taskId: string }).taskId);
    const d = taskSchema.partial().parse(req.body);
    const t = await prisma.projectTask.update({
      where: { id },
      data: { ...d, dueDate: d.dueDate === undefined ? undefined : d2(d.dueDate) },
    });
    // อัปเดตความคืบหน้าโปรเจกต์ตามสัดส่วนงานที่เสร็จ
    const all = await prisma.projectTask.findMany({ where: { projectId: t.projectId } });
    if (all.length) {
      const progress = Math.round((all.filter((x) => x.done).length / all.length) * 100);
      await prisma.project.update({ where: { id: t.projectId }, data: { progress } });
    }
    return t;
  });

  app.delete('/tasks/:taskId', { preHandler: canUse }, async (req) => {
    const id = Number((req.params as { taskId: string }).taskId);
    await prisma.projectTask.delete({ where: { id } });
    return { ok: true };
  });
}
