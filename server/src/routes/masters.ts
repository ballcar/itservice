// ข้อมูลหลัก: กลุ่มอุปกรณ์ / สถานะ / Vendor / แผนก — CRUD รูปแบบเดียวกัน
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth, requirePermission, audit } from '../auth.js';

const groupSchema = z.object({ name: z.string().min(1), color: z.string().default('#3b82f6'), sort: z.number().default(0) });
const statusSchema = z.object({
  name: z.string().min(1),
  color: z.string().default('#22c55e'),
  isProblem: z.boolean().default(false),
  sort: z.number().default(0),
});
const vendorSchema = z.object({
  name: z.string().min(1),
  contact: z.string().nullish(),
  phone: z.string().nullish(),
  email: z.string().nullish(),
  note: z.string().nullish(),
});
const deptSchema = z.object({ name: z.string().min(1) });

export async function masterRoutes(app: FastifyInstance) {
  // อ่านได้ทุกคนที่ล็อกอิน (ใช้เติม dropdown ในหลายหน้า) แต่แก้ไขต้องมีสิทธิ์ 'masters'
  const canEdit = requirePermission('masters');

  // ---------- อ่านรวมทีเดียว (หน้าอื่นเรียกใช้บ่อย) ----------
  app.get('/', { preHandler: requireAuth }, async () => {
    const [groups, statuses, vendors, departments] = await Promise.all([
      prisma.deviceGroup.findMany({ orderBy: [{ sort: 'asc' }, { name: 'asc' }] }),
      prisma.deviceStatus.findMany({ orderBy: [{ sort: 'asc' }, { name: 'asc' }] }),
      prisma.vendor.findMany({ orderBy: { name: 'asc' } }),
      prisma.department.findMany({ orderBy: { name: 'asc' } }),
    ]);
    return { groups, statuses, vendors, departments };
  });

  // ---------- กลุ่มอุปกรณ์ ----------
  app.post('/groups', { preHandler: canEdit }, async (req) => {
    const d = groupSchema.parse(req.body);
    const r = await prisma.deviceGroup.create({ data: d });
    await audit(req, 'create', 'DeviceGroup', r.id, r.name);
    return r;
  });
  app.put('/groups/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const r = await prisma.deviceGroup.update({ where: { id }, data: groupSchema.partial().parse(req.body) });
    await audit(req, 'update', 'DeviceGroup', id, r.name);
    return r;
  });
  app.delete('/groups/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    await prisma.deviceGroup.delete({ where: { id } });
    await audit(req, 'delete', 'DeviceGroup', id);
    return { ok: true };
  });

  // ---------- สถานะ ----------
  app.post('/statuses', { preHandler: canEdit }, async (req) => {
    const r = await prisma.deviceStatus.create({ data: statusSchema.parse(req.body) });
    await audit(req, 'create', 'DeviceStatus', r.id, r.name);
    return r;
  });
  app.put('/statuses/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const r = await prisma.deviceStatus.update({ where: { id }, data: statusSchema.partial().parse(req.body) });
    await audit(req, 'update', 'DeviceStatus', id, r.name);
    return r;
  });
  app.delete('/statuses/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    await prisma.deviceStatus.delete({ where: { id } });
    await audit(req, 'delete', 'DeviceStatus', id);
    return { ok: true };
  });

  // ---------- Vendor ----------
  app.post('/vendors', { preHandler: canEdit }, async (req) => {
    const r = await prisma.vendor.create({ data: vendorSchema.parse(req.body) });
    await audit(req, 'create', 'Vendor', r.id, r.name);
    return r;
  });
  app.put('/vendors/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const r = await prisma.vendor.update({ where: { id }, data: vendorSchema.partial().parse(req.body) });
    await audit(req, 'update', 'Vendor', id, r.name);
    return r;
  });
  app.delete('/vendors/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    await prisma.vendor.delete({ where: { id } });
    await audit(req, 'delete', 'Vendor', id);
    return { ok: true };
  });

  // ---------- แผนก ----------
  app.post('/departments', { preHandler: canEdit }, async (req) => {
    const r = await prisma.department.create({ data: deptSchema.parse(req.body) });
    await audit(req, 'create', 'Department', r.id, r.name);
    return r;
  });
  app.put('/departments/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const r = await prisma.department.update({ where: { id }, data: deptSchema.partial().parse(req.body) });
    await audit(req, 'update', 'Department', id, r.name);
    return r;
  });
  app.delete('/departments/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    await prisma.department.delete({ where: { id } });
    await audit(req, 'delete', 'Department', id);
    return { ok: true };
  });
}
