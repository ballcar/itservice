import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth, requirePermission, audit } from '../auth.js';

// ค่าที่เปิดให้อ่านได้โดยไม่ต้องล็อกอิน — ใช้กับหน้าแจ้งซ่อมสาธารณะ
// (เฉพาะค่าที่ใช้แสดงผล ไม่มีข้อมูลอ่อนไหว)
const PUBLIC_KEYS = ['themeColor', 'systemName', 'orgName'];

export async function settingsRoutes(app: FastifyInstance) {
  app.get('/public', async () => {
    const rows = await prisma.setting.findMany({ where: { key: { in: PUBLIC_KEYS } } });
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  });

  app.get('/', { preHandler: requireAuth }, async () => {
    const rows = await prisma.setting.findMany();
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  });

  app.put('/', { preHandler: requirePermission('settings') }, async (req) => {
    const body = z.record(z.string()).parse(req.body);
    for (const [key, value] of Object.entries(body)) {
      await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    }
    await audit(req, 'update', 'Setting', null, Object.keys(body).join(', '));
    return { ok: true };
  });
}

export async function auditRoutes(app: FastifyInstance) {
  app.get('/', { preHandler: requirePermission('audit') }, async (req) => {
    const q = req.query as { action?: string; entity?: string; from?: string; to?: string; limit?: string };
    const where: Record<string, unknown> = {};
    if (q.action) where.action = q.action;
    if (q.entity) where.entity = q.entity;
    if (q.from || q.to) {
      where.at = {
        ...(q.from ? { gte: new Date(`${q.from}T00:00:00`) } : {}),
        ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999`) } : {}),
      };
    }
    return prisma.auditLog.findMany({ where, orderBy: { at: 'desc' }, take: Number(q.limit) || 300 });
  });
}
