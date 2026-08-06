import type { FastifyInstance } from 'fastify';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth } from '../auth.js';
import { effectivePermissions } from '../permissions.js';
import { notify } from '../notify/index.js';

export async function authRoutes(app: FastifyInstance) {
  app.post('/login', async (req, reply) => {
    const body = z.object({ username: z.string(), password: z.string() }).parse(req.body);
    const now = new Date().toLocaleString('th-TH');

    const user = await prisma.user.findUnique({ where: { username: body.username } });
    const ok = user && user.active && (await bcrypt.compare(body.password, user.passwordHash));

    if (!ok) {
      await prisma.auditLog.create({
        data: { userName: body.username, action: 'login_failed', entity: 'User', detail: 'รหัสผ่านไม่ถูกต้องหรือบัญชีถูกปิด', ip: req.ip },
      });
      void notify('auth.login_failed', { username: body.username, ip: req.ip, time: now });
      return reply.code(401).send({ error: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' });
    }

    const payload = { id: user.id, username: user.username, name: user.name, role: user.role };
    const token = app.jwt.sign(payload, { expiresIn: '30d' });

    await prisma.auditLog.create({
      data: { userId: user.id, userName: user.name, action: 'login', entity: 'User', entityId: String(user.id), ip: req.ip },
    });
    void notify('auth.login', { user: user.name, username: user.username, ip: req.ip, time: now });

    return { token, user: { ...payload, permissions: effectivePermissions(user.role, user.permissions) } };
  });

  app.get('/me', { preHandler: requireAuth }, async (req) => {
    const u = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!u || !u.active) return { user: req.user };
    return {
      user: { id: u.id, username: u.username, name: u.name, role: u.role, permissions: effectivePermissions(u.role, u.permissions) },
    };
  });

  // เปลี่ยนรหัสผ่านตัวเอง
  app.post('/change-password', { preHandler: requireAuth }, async (req, reply) => {
    const body = z.object({ oldPassword: z.string(), newPassword: z.string().min(4) }).parse(req.body);
    const u = await prisma.user.findUnique({ where: { id: req.user.id } });
    if (!u || !(await bcrypt.compare(body.oldPassword, u.passwordHash))) {
      return reply.code(400).send({ error: 'รหัสผ่านเดิมไม่ถูกต้อง' });
    }
    await prisma.user.update({ where: { id: u.id }, data: { passwordHash: await bcrypt.hash(body.newPassword, 10) } });
    return { ok: true };
  });
}
