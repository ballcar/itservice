import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth, requirePermission, audit } from '../auth.js';
import { MENU_KEYS, effectivePermissions } from '../permissions.js';

const schema = z.object({
  username: z.string().min(3),
  name: z.string().min(1),
  password: z.string().min(4).optional(),
  role: z.string().min(1).default('staff'),
  email: z.string().nullish(),
  phone: z.string().nullish(),
  permissions: z.array(z.string()).nullish(),
  active: z.boolean().optional(),
});

function shape(u: {
  id: number; username: string; name: string; role: string; email: string | null;
  phone: string | null; permissions: string | null; active: boolean; createdAt: Date;
}) {
  return {
    id: u.id, username: u.username, name: u.name, role: u.role,
    email: u.email, phone: u.phone, active: u.active, createdAt: u.createdAt,
    permissions: u.permissions ? (JSON.parse(u.permissions) as string[]) : null,
    effective: effectivePermissions(u.role, u.permissions),
  };
}

export async function userRoutes(app: FastifyInstance) {
  const canEdit = requirePermission('users');

  app.get('/menu-keys', { preHandler: requireAuth }, async () => MENU_KEYS);

  // รายชื่อผู้ใช้แบบย่อ (ใช้เติม dropdown ผู้รับผิดชอบ) — ทุกคนที่ล็อกอินดูได้
  app.get('/simple', { preHandler: requireAuth }, async () => {
    const rows = await prisma.user.findMany({ where: { active: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
    return rows;
  });

  app.get('/', { preHandler: canEdit }, async () => {
    const rows = await prisma.user.findMany({ orderBy: { id: 'asc' } });
    return rows.map(shape);
  });

  // บทบาทที่มีอยู่ (ใช้เติม dropdown — เพิ่มบทบาทใหม่ได้อิสระ)
  app.get('/roles', { preHandler: canEdit }, async () => {
    const rows = await prisma.user.findMany({ select: { role: true }, distinct: ['role'] });
    return rows.map((r) => r.role);
  });

  app.post('/', { preHandler: canEdit }, async (req, reply) => {
    const d = schema.parse(req.body);
    if (!d.password) return reply.code(400).send({ error: 'ต้องกำหนดรหัสผ่าน' });
    const dup = await prisma.user.findUnique({ where: { username: d.username } });
    if (dup) return reply.code(400).send({ error: `ชื่อผู้ใช้ ${d.username} ถูกใช้แล้ว` });

    const u = await prisma.user.create({
      data: {
        username: d.username, name: d.name, role: d.role, email: d.email ?? null, phone: d.phone ?? null,
        passwordHash: await bcrypt.hash(d.password, 10),
        permissions: d.permissions ? JSON.stringify(d.permissions) : null,
        active: d.active ?? true,
      },
    });
    await audit(req, 'create', 'User', u.id, `${u.username} (${u.role})`);
    return shape(u);
  });

  app.put('/:id', { preHandler: canEdit }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const d = schema.partial().parse(req.body);
    const cur = await prisma.user.findUnique({ where: { id } });
    if (!cur) return reply.code(404).send({ error: 'ไม่พบผู้ใช้' });

    // กันปิดบัญชีผู้ดูแลคนสุดท้าย
    if ((d.active === false || (d.role && d.role !== 'admin')) && cur.role === 'admin') {
      const admins = await prisma.user.count({ where: { role: 'admin', active: true } });
      if (admins <= 1) return reply.code(400).send({ error: 'ต้องมีผู้ดูแลระบบที่ใช้งานได้อย่างน้อย 1 คน' });
    }

    const u = await prisma.user.update({
      where: { id },
      data: {
        username: d.username, name: d.name, role: d.role, email: d.email, phone: d.phone, active: d.active,
        permissions: d.permissions === undefined ? undefined : d.permissions ? JSON.stringify(d.permissions) : null,
        passwordHash: d.password ? await bcrypt.hash(d.password, 10) : undefined,
      },
    });
    await audit(req, 'update', 'User', id, u.username);
    return shape(u);
  });

  app.delete('/:id', { preHandler: canEdit }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    if (id === req.user.id) return reply.code(400).send({ error: 'ลบบัญชีตัวเองไม่ได้' });
    const u = await prisma.user.delete({ where: { id } });
    await audit(req, 'delete', 'User', id, u.username);
    return { ok: true };
  });
}
