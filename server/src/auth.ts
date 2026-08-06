import type { FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from './db.js';
import { effectivePermissions } from './permissions.js';

// ตรวจสอบ token ก่อนเข้าถึง route ที่ต้องล็อกอิน
export async function requireAuth(req: FastifyRequest, reply: FastifyReply) {
  try {
    await req.jwtVerify();
  } catch {
    reply.code(401).send({ error: 'กรุณาเข้าสู่ระบบ' });
  }
}

// อนุญาตเฉพาะผู้ดูแลระบบ
export async function requireAdmin(req: FastifyRequest, reply: FastifyReply) {
  try {
    await req.jwtVerify();
    if ((req.user as { role?: string }).role !== 'admin') {
      reply.code(403).send({ error: 'เฉพาะผู้ดูแลระบบเท่านั้น' });
    }
  } catch {
    reply.code(401).send({ error: 'กรุณาเข้าสู่ระบบ' });
  }
}

// อนุญาตเฉพาะผู้ใช้ที่มีสิทธิ์เข้าเมนูนั้น
// (อ่านสิทธิ์ล่าสุดจากฐานข้อมูลทุกครั้ง เผื่อผู้ดูแลเพิ่งแก้ -> ไม่ต้อง re-login)
export function requirePermission(key: string) {
  return async function (req: FastifyRequest, reply: FastifyReply) {
    try {
      await req.jwtVerify();
    } catch {
      return reply.code(401).send({ error: 'กรุณาเข้าสู่ระบบ' });
    }
    const u = await prisma.user.findUnique({ where: { id: (req.user as { id: number }).id } });
    if (!u || !u.active) return reply.code(401).send({ error: 'บัญชีถูกปิดใช้งาน' });
    if (!effectivePermissions(u.role, u.permissions).includes(key as never)) {
      return reply.code(403).send({ error: 'ไม่มีสิทธิ์เข้าถึงเมนูนี้' });
    }
  };
}

// บันทึก Audit log (เรียกหลังทำรายการสำเร็จ) — ไม่ throw ออกไปรบกวน request หลัก
export async function audit(
  req: FastifyRequest,
  action: string,
  entity: string,
  entityId?: string | number | null,
  detail?: string,
) {
  try {
    const u = req.user as { id?: number; name?: string } | undefined;
    await prisma.auditLog.create({
      data: {
        userId: u?.id ?? null,
        userName: u?.name ?? 'ระบบ',
        action,
        entity,
        entityId: entityId != null ? String(entityId) : null,
        detail: detail ?? null,
        ip: req.ip,
      },
    });
  } catch (e) {
    req.log.warn({ e }, 'บันทึก audit log ไม่สำเร็จ');
  }
}
