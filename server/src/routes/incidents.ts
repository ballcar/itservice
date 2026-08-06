import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth, requirePermission, audit } from '../auth.js';
import { notify } from '../notify/index.js';

// หมวดเหตุการณ์ตามแบบฟอร์มเดิม (แก้เพิ่มได้ที่นี่)
export const INCIDENT_CATEGORIES = [
  'N. ปกติ',
  'M. ผิดปกติ / Manual',
  'R. รีสตาร์ทระบบใหม่',
  'F. ดิสก์เต็ม / หยุดระบบชั่วคราว',
  'B. Backup / Restore กู้ข้อมูล',
  'C. ปิดระบบ',
];

const schema = z.object({
  title: z.string().min(1),
  deviceId: z.number().nullish(),
  category: z.string().min(1),
  severity: z.enum(['low', 'medium', 'high', 'critical']).default('low'),
  status: z.enum(['open', 'investigating', 'resolved', 'closed']).default('open'),
  detail: z.string().nullish(),
  resolution: z.string().nullish(),
  occurredAt: z.string().nullish(),
});

export async function incidentRoutes(app: FastifyInstance) {
  const canUse = requirePermission('incidents');

  app.get('/categories', { preHandler: requireAuth }, async () => INCIDENT_CATEGORIES);

  app.get('/', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { status?: string; deviceId?: string; from?: string; to?: string; limit?: string };
    const where: Record<string, unknown> = {};
    if (q.status) where.status = q.status;
    if (q.deviceId) where.deviceId = Number(q.deviceId);
    if (q.from || q.to) {
      where.occurredAt = {
        ...(q.from ? { gte: new Date(`${q.from}T00:00:00`) } : {}),
        ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999`) } : {}),
      };
    }
    return prisma.incident.findMany({
      where,
      include: { device: { select: { name: true, assetId: true } }, reportedBy: { select: { name: true } } },
      orderBy: { occurredAt: 'desc' },
      take: Number(q.limit) || 300,
    });
  });

  app.post('/', { preHandler: canUse }, async (req) => {
    const d = schema.parse(req.body);
    const inc = await prisma.incident.create({
      data: {
        ...d,
        occurredAt: d.occurredAt ? new Date(d.occurredAt) : new Date(),
        reportedById: req.user.id,
        resolvedAt: d.status === 'resolved' || d.status === 'closed' ? new Date() : null,
      },
      include: { device: true },
    });
    await audit(req, 'create', 'Incident', inc.id, inc.title);

    void notify(
      'incident.created',
      {
        title: inc.title,
        device: inc.device ? `${inc.device.name} (${inc.device.assetId})` : '-',
        severity: inc.severity,
        category: inc.category,
        user: (req.user as { name?: string }).name,
        detail: inc.detail ?? '',
      },
      { severity: inc.severity },
    );
    return inc;
  });

  app.put('/:id', { preHandler: canUse }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const d = schema.partial().parse(req.body);
    const before = await prisma.incident.findUnique({ where: { id } });
    if (!before) return reply.code(404).send({ error: 'ไม่พบเหตุการณ์' });

    const wasOpen = before.status !== 'resolved' && before.status !== 'closed';
    const nowClosed = d.status === 'resolved' || d.status === 'closed';

    const inc = await prisma.incident.update({
      where: { id },
      data: {
        ...d,
        occurredAt: d.occurredAt ? new Date(d.occurredAt) : undefined,
        resolvedAt: wasOpen && nowClosed ? new Date() : undefined,
      },
      include: { device: true },
    });
    await audit(req, 'update', 'Incident', id, inc.title);

    if (wasOpen && nowClosed) {
      void notify('incident.resolved', {
        title: inc.title,
        device: inc.device ? `${inc.device.name} (${inc.device.assetId})` : '-',
        resolution: inc.resolution ?? '-',
        user: (req.user as { name?: string }).name,
      });
    }
    return inc;
  });

  app.delete('/:id', { preHandler: canUse }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    await prisma.incident.delete({ where: { id } });
    await audit(req, 'delete', 'Incident', id);
    return { ok: true };
  });
}
