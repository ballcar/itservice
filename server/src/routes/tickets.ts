// ระบบแจ้งซ่อม (Helpdesk) — พนักงานแจ้งได้โดยไม่ต้องล็อกอิน ระบบรู้จักจากไอพี
//
// ⚠️ ความปลอดภัย: การระบุตัวตนด้วยไอพี "ไม่ใช่การยืนยันตัวตน" — ใครที่อยู่ในวง LAN
// ตั้งไอพีซ้ำก็แจ้งแทนคนอื่นได้ จึงเปิดสาธารณะเฉพาะ 3 อย่างเท่านั้น:
//   1) ดูว่าไอพีตัวเองคือใคร  2) แจ้งงานใหม่  3) ดูงานที่ตัวเองแจ้ง (กรองด้วยไอพีเดียวกัน)
// การรับงาน/ปิดงาน/แก้ไข/ดูงานคนอื่น ต้องล็อกอินและมีสิทธิ์เมนู 'tickets' เสมอ
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth, requirePermission, audit } from '../auth.js';
import { notify } from '../notify/index.js';

// ตัด ::ffff: ที่ Node ใส่มาหน้า IPv4 ออก และแปลง ::1 เป็น 127.0.0.1
export function clientIp(req: FastifyRequest): string {
  const raw = req.ip || '';
  if (raw === '::1') return '127.0.0.1';
  return raw.replace(/^::ffff:/, '');
}

// เลขที่ใบแจ้ง IT-25680001 (พ.ศ. 2 หลัก + running ต่อปี)
async function nextTicketNo(): Promise<string> {
  const year = new Date().getFullYear() + 543;
  const prefix = `IT-${year}`;
  const last = await prisma.ticket.findFirst({
    where: { ticketNo: { startsWith: prefix } },
    orderBy: { ticketNo: 'desc' },
    select: { ticketNo: true },
  });
  const running = last ? Number(last.ticketNo.slice(prefix.length)) + 1 : 1;
  return `${prefix}${String(running).padStart(4, '0')}`;
}

const STATUS_LABEL: Record<string, string> = {
  open: 'รอรับเรื่อง',
  accepted: 'กำลังดำเนินการ',
  done: 'เสร็จแล้ว',
  cancelled: 'ยกเลิก',
};

const PRIORITY_LABEL: Record<string, string> = {
  low: 'ไม่เร่ง',
  normal: 'ปกติ',
  high: '⚠️ เร่ง',
  urgent: '🔴 ด่วนมาก',
};

/** ช่วงเวลาแบบอ่านง่าย เช่น "2 ชม. 15 นาที" (ใช้ในข้อความแจ้งเตือน) */
function humanDuration(from: Date, to: Date): string {
  const mins = Math.max(0, Math.round((to.getTime() - from.getTime()) / 60000));
  if (mins < 1) return 'ไม่ถึง 1 นาที';
  if (mins < 60) return `${mins} นาที`;
  const hours = Math.floor(mins / 60);
  const rest = mins % 60;
  if (hours < 24) return rest ? `${hours} ชม. ${rest} นาที` : `${hours} ชม.`;
  const days = Math.floor(hours / 24);
  return `${days} วัน ${hours % 24} ชม.`;
}

function shape(t: {
  id: number; ticketNo: string; reporterIp: string; reporterName: string; reporterAccount: string | null;
  reporterDept: string | null; reporterPhone: string | null; detail: string; priority: string; status: string;
  resolution: string | null; createdAt: Date; acceptedAt: Date | null; doneAt: Date | null;
  category?: { name: string } | null; acceptedBy?: { name: string } | null; device?: { name: string; assetId: string } | null;
  categoryId?: number | null; deviceId?: number | null; viaName?: string | null;
}) {
  return {
    id: t.id,
    ticketNo: t.ticketNo,
    reporterIp: t.reporterIp,
    reporterName: t.reporterName,
    reporterAccount: t.reporterAccount,
    reporterDept: t.reporterDept,
    reporterPhone: t.reporterPhone,
    viaName: t.viaName ?? null, // เจ้าของเครื่องที่ยืมมาแจ้ง (null = แจ้งจากเครื่องตัวเอง)
    categoryId: t.categoryId ?? null,
    categoryName: t.category?.name ?? null,
    detail: t.detail,
    priority: t.priority,
    status: t.status,
    statusLabel: STATUS_LABEL[t.status] ?? t.status,
    deviceId: t.deviceId ?? null,
    deviceName: t.device ? `${t.device.name} (${t.device.assetId})` : null,
    acceptedByName: t.acceptedBy?.name ?? null,
    acceptedAt: t.acceptedAt,
    resolution: t.resolution,
    doneAt: t.doneAt,
    createdAt: t.createdAt,
  };
}

const include = {
  category: { select: { name: true } },
  acceptedBy: { select: { name: true } },
  device: { select: { name: true, assetId: true } },
};

export async function ticketRoutes(app: FastifyInstance) {
  const canManage = requirePermission('tickets');

  // ================= สาธารณะ (ไม่ต้องล็อกอิน) =================

  // ไอพีของคุณคือใคร
  app.get('/whoami', async (req) => {
    const ip = clientIp(req);
    const known = await prisma.ipUser.findUnique({ where: { ip } });
    return {
      ip,
      known: !!known && known.active,
      name: known?.active ? known.name : null,
      account: known?.account ?? null,
      department: known?.department ?? null,
      phone: known?.phone ?? null,
    };
  });

  // รายการปัญหาให้เลือก
  app.get('/categories', async () => prisma.ticketCategory.findMany({ where: { active: true }, orderBy: [{ sort: 'asc' }, { id: 'asc' }] }));

  // รายชื่อพนักงานให้เลือกตอน "ไม่ใช่คุณ X?" (เครื่องตัวเองเสีย ไปยืมเครื่องคนอื่นแจ้ง)
  // เปิดสาธารณะ แต่ส่งกลับแค่ ชื่อ + แผนก เท่านั้น (ไม่ส่งไอพี/เบอร์/อีเมล ออกไป)
  app.get('/people', async () => {
    const rows = await prisma.ipUser.findMany({
      where: { active: true },
      select: { id: true, name: true, department: true },
      orderBy: { name: 'asc' },
    });
    return rows;
  });

  // โดเมนอีเมลองค์กร (หน้าจอเอาไปต่อท้ายชื่อบัญชีให้อัตโนมัติ)
  app.get('/domain', async () => {
    const row = await prisma.setting.findUnique({ where: { key: 'mailDomain' } });
    return { domain: row?.value || '' };
  });

  // แจ้งซ่อมใหม่
  app.post('/', async (req, reply) => {
    const body = z
      .object({
        account: z.string().trim().optional(),
        name: z.string().trim().optional(),
        /** เลือกชื่อตัวเองเมื่อไปยืมเครื่องคนอื่นแจ้ง */
        reportAsIpUserId: z.number().nullish(),
        categoryId: z.number().nullish(),
        detail: z.string().trim().min(3, 'กรุณาอธิบายอาการอย่างน้อย 3 ตัวอักษร'),
        priority: z.enum(['low', 'normal', 'high', 'urgent']).default('normal'),
      })
      .parse(req.body);

    const ip = clientIp(req);
    const machineOwner = await prisma.ipUser.findUnique({ where: { ip } });

    // ถ้าผู้ใช้เลือกชื่อตัวเอง ให้ยึดตามนั้น (กรณีเครื่องตัวเองเสีย ไปยืมเครื่องข้างๆ แจ้ง)
    const picked = body.reportAsIpUserId
      ? await prisma.ipUser.findFirst({ where: { id: body.reportAsIpUserId, active: true } })
      : null;
    if (body.reportAsIpUserId && !picked) {
      return reply.code(400).send({ error: 'ไม่พบพนักงานที่เลือก' });
    }

    const reporter = picked ?? (machineOwner?.active ? machineOwner : null);
    const reporterName = reporter?.name ?? (body.name?.trim() || body.account?.trim() || '');
    if (!reporterName) {
      return reply.code(400).send({ error: 'ไม่พบชื่อผู้แจ้ง — กรุณาเลือกชื่อของคุณ หรือพิมพ์ชื่อบัญชีพนักงาน' });
    }

    // ยืมเครื่องคนอื่นแจ้งไหม (เจ้าของเครื่องคนละคนกับผู้แจ้ง)
    const borrowed = !!machineOwner && !!reporter && machineOwner.id !== reporter.id;

    const ticketNo = await nextTicketNo();
    const t = await prisma.ticket.create({
      data: {
        ticketNo,
        reporterIp: ip,
        reporterName,
        reporterAccount: body.account?.trim() || reporter?.account || null,
        reporterDept: reporter?.department ?? null,
        reporterPhone: reporter?.phone ?? null,
        ipUserId: reporter?.id ?? null,
        viaIpUserId: borrowed ? machineOwner.id : null,
        viaName: borrowed ? machineOwner.name : null,
        categoryId: body.categoryId ?? null,
        detail: body.detail,
        priority: body.priority,
      },
      include,
    });

    void notify(
      'ticket.created',
      {
        ticketNo: t.ticketNo,
        reporter: t.reporterName,
        department: t.reporterDept ?? '-',
        phone: t.reporterPhone ?? '-',
        ip,
        via: t.viaName ? `📌 แจ้งจากเครื่องของ ${t.viaName}` : '',
        category: t.category?.name ?? '-',
        detail: t.detail,
        priority: PRIORITY_LABEL[t.priority] ?? t.priority,
      },
      { severity: t.priority === 'urgent' ? 'critical' : t.priority === 'high' ? 'high' : 'low' },
    );

    return shape(t);
  });

  // งานที่ "เจ้าของเครื่องนี้" เคยแจ้ง (ผู้แจ้งติดตามสถานะเองได้)
  //
  // ถ้าไอพีอยู่ในทะเบียน -> กรองด้วย "ตัวคน" ไม่ใช่ "เครื่อง" เพราะ:
  //   1) เรื่องที่เขาไปยืมเครื่องคนอื่นแจ้ง ต้องกลับมาเห็นที่เครื่องตัวเองด้วย
  //   2) เรื่องที่คนอื่นมายืมเครื่องนี้แจ้ง ต้องไม่โผล่ในรายการของเจ้าของเครื่อง
  // ถ้าไอพีไม่อยู่ในทะเบียน -> กรองด้วยไอพีตามเดิม
  app.get('/mine', async (req) => {
    const ip = clientIp(req);
    const owner = await prisma.ipUser.findUnique({ where: { ip } });
    const where = owner?.active ? { ipUserId: owner.id } : { reporterIp: ip, ipUserId: null };
    const rows = await prisma.ticket.findMany({ where, include, orderBy: { createdAt: 'desc' }, take: 50 });
    return rows.map(shape);
  });

  // ================= ต้องล็อกอิน =================

  // คิวงาน (เจ้าหน้าที่ไอที)
  app.get('/', { preHandler: canManage }, async (req) => {
    const q = req.query as { status?: string; from?: string; to?: string; search?: string; limit?: string };
    const where: Record<string, unknown> = {};
    if (q.status) where.status = q.status;
    if (q.search) {
      where.OR = [
        { ticketNo: { contains: q.search, mode: 'insensitive' } },
        { reporterName: { contains: q.search, mode: 'insensitive' } },
        { detail: { contains: q.search, mode: 'insensitive' } },
        { reporterIp: { contains: q.search } },
      ];
    }
    if (q.from || q.to) {
      where.createdAt = {
        ...(q.from ? { gte: new Date(`${q.from}T00:00:00`) } : {}),
        ...(q.to ? { lte: new Date(`${q.to}T23:59:59.999`) } : {}),
      };
    }
    const rows = await prisma.ticket.findMany({ where, include, orderBy: { createdAt: 'desc' }, take: Number(q.limit) || 300 });
    return rows.map(shape);
  });

  app.get('/:id', { preHandler: canManage }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const t = await prisma.ticket.findUnique({
      where: { id },
      include: { ...include, comments: { orderBy: { createdAt: 'asc' } } },
    });
    if (!t) return reply.code(404).send({ error: 'ไม่พบใบแจ้ง' });
    return { ...shape(t), comments: t.comments };
  });

  // รับเรื่อง
  app.post('/:id/accept', { preHandler: canManage }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const cur = await prisma.ticket.findUnique({ where: { id } });
    if (!cur) return reply.code(404).send({ error: 'ไม่พบใบแจ้ง' });
    if (cur.status !== 'open') return reply.code(400).send({ error: 'ใบแจ้งนี้ถูกรับเรื่องไปแล้ว' });

    const t = await prisma.ticket.update({
      where: { id },
      data: { status: 'accepted', acceptedById: req.user.id, acceptedAt: new Date() },
      include,
    });
    await audit(req, 'accept', 'Ticket', id, t.ticketNo);
    void notify('ticket.accepted', {
      ticketNo: t.ticketNo,
      reporter: t.reporterName,
      department: t.reporterDept ?? '-',
      staff: (req.user as { name?: string }).name,
      category: t.category?.name ?? '-',
      waited: humanDuration(t.createdAt, t.acceptedAt ?? new Date()),
    });
    return shape(t);
  });

  // ปิดงาน
  app.post('/:id/close', { preHandler: canManage }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const body = z.object({ resolution: z.string().trim().min(1, 'กรุณาระบุวิธีแก้ไข'), deviceId: z.number().nullish() }).parse(req.body);
    const cur = await prisma.ticket.findUnique({ where: { id } });
    if (!cur) return reply.code(404).send({ error: 'ไม่พบใบแจ้ง' });
    if (cur.status === 'done') return reply.code(400).send({ error: 'ใบแจ้งนี้ปิดไปแล้ว' });

    const t = await prisma.ticket.update({
      where: { id },
      data: {
        status: 'done',
        resolution: body.resolution,
        doneAt: new Date(),
        deviceId: body.deviceId ?? cur.deviceId,
        // เผื่อปิดงานโดยที่ยังไม่มีใครกดรับเรื่อง
        acceptedById: cur.acceptedById ?? req.user.id,
        acceptedAt: cur.acceptedAt ?? new Date(),
      },
      include,
    });
    await audit(req, 'close', 'Ticket', id, t.ticketNo);
    void notify('ticket.closed', {
      ticketNo: t.ticketNo,
      reporter: t.reporterName,
      department: t.reporterDept ?? '-',
      staff: (req.user as { name?: string }).name,
      category: t.category?.name ?? '-',
      resolution: t.resolution ?? '-',
      // นับตั้งแต่ผู้ใช้แจ้ง ไม่ใช่ตั้งแต่ช่างรับเรื่อง — สะท้อนเวลารอจริงของผู้แจ้ง
      usedTime: humanDuration(t.createdAt, t.doneAt ?? new Date()),
    });
    return shape(t);
  });

  app.put('/:id', { preHandler: canManage }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const body = z
      .object({
        categoryId: z.number().nullish(),
        detail: z.string().optional(),
        priority: z.enum(['low', 'normal', 'high', 'urgent']).optional(),
        status: z.enum(['open', 'accepted', 'done', 'cancelled']).optional(),
        deviceId: z.number().nullish(),
        resolution: z.string().nullish(),
      })
      .parse(req.body);
    const t = await prisma.ticket.update({ where: { id }, data: body, include });
    await audit(req, 'update', 'Ticket', id, t.ticketNo);
    return shape(t);
  });

  app.delete('/:id', { preHandler: canManage }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const t = await prisma.ticket.delete({ where: { id } });
    await audit(req, 'delete', 'Ticket', id, t.ticketNo);
    return { ok: true };
  });

  // คอมเมนต์ (เจ้าหน้าที่บันทึกความคืบหน้า)
  app.post('/:id/comments', { preHandler: canManage }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const body = z.object({ body: z.string().trim().min(1) }).parse(req.body);
    return prisma.ticketComment.create({
      data: { ticketId: id, userId: req.user.id, authorName: (req.user as { name: string }).name, body: body.body },
    });
  });

  // สถิติรายปี (สำหรับหน้าแดชบอร์ด)
  app.get('/stats/summary', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { year?: string };
    const year = Number(q.year) || new Date().getFullYear();
    const start = new Date(year, 0, 1);
    const end = new Date(year, 11, 31, 23, 59, 59, 999);

    const rows = await prisma.ticket.findMany({
      where: { createdAt: { gte: start, lte: end } },
      select: { createdAt: true, status: true, category: { select: { name: true } }, acceptedAt: true, doneAt: true },
    });

    const byMonth = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, count: 0 }));
    const byCategory: Record<string, number> = {};
    let done = 0;
    let totalMinutes = 0;
    let measured = 0;

    for (const t of rows) {
      byMonth[t.createdAt.getMonth()].count++;
      const cat = t.category?.name ?? 'ไม่ระบุ';
      byCategory[cat] = (byCategory[cat] ?? 0) + 1;
      if (t.status === 'done') {
        done++;
        if (t.doneAt) {
          totalMinutes += Math.round((t.doneAt.getTime() - t.createdAt.getTime()) / 60000);
          measured++;
        }
      }
    }

    return {
      year,
      total: rows.length,
      open: rows.filter((t) => t.status === 'open').length,
      accepted: rows.filter((t) => t.status === 'accepted').length,
      done,
      avgResolveMinutes: measured ? Math.round(totalMinutes / measured) : null,
      byMonth,
      byCategory,
    };
  });

  // ---------- จัดการรายการปัญหา ----------

  // รายการทั้งหมด (รวมที่ปิดใช้งาน) + จำนวนใบแจ้งที่ใช้อยู่ — สำหรับหน้าจัดการ
  app.get('/categories/manage', { preHandler: canManage }, async () => {
    const rows = await prisma.ticketCategory.findMany({
      orderBy: [{ sort: 'asc' }, { id: 'asc' }],
      include: { _count: { select: { tickets: true } } },
    });
    return rows.map((c) => ({ id: c.id, name: c.name, sort: c.sort, active: c.active, usedCount: c._count.tickets }));
  });

  app.post('/categories', { preHandler: canManage }, async (req, reply) => {
    const d = z.object({ name: z.string().trim().min(1), sort: z.number().default(0) }).parse(req.body);
    const dup = await prisma.ticketCategory.findUnique({ where: { name: d.name } });
    if (dup) return reply.code(400).send({ error: `มีรายการ "${d.name}" อยู่แล้ว` });
    const c = await prisma.ticketCategory.create({ data: d });
    await audit(req, 'create', 'TicketCategory', c.id, c.name);
    return c;
  });

  app.put('/categories/:id', { preHandler: canManage }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const d = z
      .object({ name: z.string().trim().min(1).optional(), sort: z.number().optional(), active: z.boolean().optional() })
      .parse(req.body);
    if (d.name) {
      const dup = await prisma.ticketCategory.findFirst({ where: { name: d.name, id: { not: id } } });
      if (dup) return reply.code(400).send({ error: `มีรายการ "${d.name}" อยู่แล้ว` });
    }
    const c = await prisma.ticketCategory.update({ where: { id }, data: d });
    await audit(req, 'update', 'TicketCategory', id, c.name);
    return c;
  });

  // ลบได้เฉพาะรายการที่ยังไม่ถูกใช้ — ถ้าใช้ไปแล้วให้ปิดใช้งานแทน (กันประวัติหาย)
  app.delete('/categories/:id', { preHandler: canManage }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const used = await prisma.ticket.count({ where: { categoryId: id } });
    if (used > 0) {
      return reply.code(400).send({
        error: `ลบไม่ได้ — มีใบแจ้งซ่อมใช้รายการนี้อยู่ ${used} ใบ (ประวัติจะหาย)\nให้ "ปิดใช้งาน" แทน รายการจะหายจากช่องเลือก แต่ใบเก่ายังอยู่ครบ`,
      });
    }
    const c = await prisma.ticketCategory.delete({ where: { id } });
    await audit(req, 'delete', 'TicketCategory', id, c.name);
    return { ok: true };
  });

  // เรียงลำดับใหม่ทั้งชุด
  app.put('/categories/reorder', { preHandler: canManage }, async (req) => {
    const d = z.object({ ids: z.array(z.number()) }).parse(req.body);
    for (const [i, id] of d.ids.entries()) {
      await prisma.ticketCategory.update({ where: { id }, data: { sort: i + 1 } });
    }
    await audit(req, 'update', 'TicketCategory', null, 'จัดลำดับรายการปัญหาใหม่');
    return { ok: true };
  });
}

// ---------- ทะเบียนไอพี -> พนักงาน ----------

const ipSchema = z.object({
  ip: z.string().trim().min(1),
  name: z.string().trim().min(1),
  nickname: z.string().nullish(),
  account: z.string().nullish(),
  email: z.string().nullish(),
  department: z.string().nullish(),
  phone: z.string().nullish(),
  location: z.string().nullish(),
  note: z.string().nullish(),
  active: z.boolean().optional(),
});

export async function ipUserRoutes(app: FastifyInstance) {
  const canEdit = requirePermission('ipusers');

  app.get('/', { preHandler: canEdit }, async (req) => {
    const q = req.query as { search?: string };
    const where = q.search
      ? {
          OR: [
            { ip: { contains: q.search } },
            { name: { contains: q.search, mode: 'insensitive' as const } },
            { account: { contains: q.search, mode: 'insensitive' as const } },
            { department: { contains: q.search, mode: 'insensitive' as const } },
          ],
        }
      : {};
    return prisma.ipUser.findMany({ where, orderBy: { ip: 'asc' } });
  });

  app.post('/', { preHandler: canEdit }, async (req, reply) => {
    const d = ipSchema.parse(req.body);
    const dup = await prisma.ipUser.findUnique({ where: { ip: d.ip } });
    if (dup) return reply.code(400).send({ error: `ไอพี ${d.ip} มีอยู่แล้ว (${dup.name})` });
    const r = await prisma.ipUser.create({ data: d });
    await audit(req, 'create', 'IpUser', r.id, `${r.ip} = ${r.name}`);
    return r;
  });

  app.put('/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const r = await prisma.ipUser.update({ where: { id }, data: ipSchema.partial().parse(req.body) });
    await audit(req, 'update', 'IpUser', id, `${r.ip} = ${r.name}`);
    return r;
  });

  app.delete('/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const r = await prisma.ipUser.delete({ where: { id } });
    await audit(req, 'delete', 'IpUser', id, r.ip);
    return { ok: true };
  });

  // นำเข้าหลายรายการพร้อมกัน (วางจาก Excel: ไอพี,ชื่อ,บัญชี,แผนก,เบอร์)
  app.post('/import', { preHandler: canEdit }, async (req) => {
    const d = z.object({ text: z.string() }).parse(req.body);
    let added = 0;
    let updated = 0;
    const errors: string[] = [];

    for (const [i, line] of d.text.split(/\r?\n/).entries()) {
      const raw = line.trim();
      if (!raw) continue;
      const [ip, name, account, department, phone] = raw.split(/[\t,]/).map((x) => x?.trim() ?? '');
      if (!ip || !name) {
        errors.push(`บรรทัด ${i + 1}: ต้องมีไอพีและชื่อ`);
        continue;
      }
      const existing = await prisma.ipUser.findUnique({ where: { ip } });
      const data = { ip, name, account: account || null, department: department || null, phone: phone || null };
      if (existing) {
        await prisma.ipUser.update({ where: { ip }, data });
        updated++;
      } else {
        await prisma.ipUser.create({ data });
        added++;
      }
    }
    await audit(req, 'import', 'IpUser', null, `เพิ่ม ${added} แก้ไข ${updated}`);
    return { added, updated, errors };
  });
}
