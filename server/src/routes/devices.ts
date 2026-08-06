import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth, requirePermission, audit } from '../auth.js';
import { notify } from '../notify/index.js';

const deviceSchema = z.object({
  assetId: z.string().min(1),
  name: z.string().min(1),
  model: z.string().nullish(),
  type: z.string().nullish(),
  ip: z.string().nullish(),
  mac: z.string().nullish(),
  site: z.string().nullish(),
  location: z.string().nullish(),
  owner: z.string().nullish(),
  serial: z.string().nullish(),
  note: z.string().nullish(),
  showOnDash: z.boolean().optional(),
  active: z.boolean().optional(),
  groupId: z.number().nullish(),
  statusId: z.number().nullish(),
  vendorId: z.number().nullish(),
  departmentId: z.number().nullish(),
});

const maSchema = z.object({
  deviceId: z.number(),
  vendorId: z.number().nullish(),
  contractNo: z.string().nullish(),
  startDate: z.string().nullish(),
  endDate: z.string(),
  cost: z.number().nullish(),
  coverage: z.string().nullish(),
  note: z.string().nullish(),
});

const include = { group: true, status: true, vendor: true, department: true };

// แนบสัญญา MA ที่หมดช้าที่สุดของแต่ละอุปกรณ์ (ใช้แสดงคอลัมน์ MA ในตาราง)
function withLatestMa<T extends { contracts?: { endDate: Date }[] }>(d: T) {
  const latest = d.contracts?.length
    ? d.contracts.reduce((a, b) => (a.endDate > b.endDate ? a : b))
    : null;
  const daysLeft = latest ? Math.round((new Date(latest.endDate).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86_400_000) : null;
  return { ...d, latestMa: latest, maDaysLeft: daysLeft };
}

export async function deviceRoutes(app: FastifyInstance) {
  const canEdit = requirePermission('devices');

  // รายการอุปกรณ์ (ค้นหาได้ด้วย ชื่อ/IP/Asset ID)
  app.get('/', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { search?: string; type?: string; statusId?: string; active?: string };
    const where: Record<string, unknown> = {};
    if (q.search) {
      where.OR = [
        { name: { contains: q.search, mode: 'insensitive' } },
        { assetId: { contains: q.search, mode: 'insensitive' } },
        { ip: { contains: q.search } },
        { model: { contains: q.search, mode: 'insensitive' } },
      ];
    }
    if (q.type) where.type = q.type;
    if (q.statusId) where.statusId = Number(q.statusId);
    if (q.active != null) where.active = q.active === 'true';

    const rows = await prisma.device.findMany({
      where,
      include: { ...include, contracts: { orderBy: { endDate: 'desc' } } },
      orderBy: { assetId: 'asc' },
    });
    return rows.map(withLatestMa);
  });

  app.get('/:id', { preHandler: requireAuth }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const d = await prisma.device.findUnique({
      where: { id },
      include: {
        ...include,
        contracts: { include: { vendor: true }, orderBy: { endDate: 'desc' } },
        incidents: { orderBy: { occurredAt: 'desc' }, take: 20 },
        pmPlans: true,
      },
    });
    if (!d) return reply.code(404).send({ error: 'ไม่พบอุปกรณ์' });
    return d;
  });

  app.post('/', { preHandler: canEdit }, async (req, reply) => {
    const data = deviceSchema.parse(req.body);
    const dup = await prisma.device.findUnique({ where: { assetId: data.assetId } });
    if (dup) return reply.code(400).send({ error: `รหัสทรัพย์สิน ${data.assetId} ถูกใช้แล้ว` });
    const d = await prisma.device.create({ data, include });
    await audit(req, 'create', 'Device', d.id, `${d.assetId} ${d.name}`);
    return d;
  });

  app.put('/:id', { preHandler: canEdit }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const data = deviceSchema.partial().parse(req.body);
    const before = await prisma.device.findUnique({ where: { id }, include: { status: true } });
    if (!before) return reply.code(404).send({ error: 'ไม่พบอุปกรณ์' });

    const d = await prisma.device.update({ where: { id }, data, include });
    await audit(req, 'update', 'Device', id, `${d.assetId} ${d.name}`);

    // แจ้งเตือนเมื่อสถานะเปลี่ยน
    if (data.statusId !== undefined && before.statusId !== d.statusId) {
      void notify('device.status_changed', {
        device: d.name,
        assetId: d.assetId,
        from: before.status?.name ?? '-',
        to: d.status?.name ?? '-',
        user: (req.user as { name?: string }).name,
      });
    }
    return d;
  });

  app.delete('/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const d = await prisma.device.delete({ where: { id } });
    await audit(req, 'delete', 'Device', id, `${d.assetId} ${d.name}`);
    return { ok: true };
  });

  // ---------- สัญญา MA ----------

  // ภาพรวม MA ทั้งหมด เรียงตามวันหมดอายุ
  app.get('/ma/all', { preHandler: requireAuth }, async () => {
    const rows = await prisma.maContract.findMany({
      include: { device: { include: { status: true } }, vendor: true },
      orderBy: { endDate: 'asc' },
    });
    const today = new Date().setHours(0, 0, 0, 0);
    return rows.map((c) => ({
      ...c,
      daysLeft: Math.round((new Date(c.endDate).setHours(0, 0, 0, 0) - today) / 86_400_000),
    }));
  });

  app.post('/ma', { preHandler: canEdit }, async (req) => {
    const d = maSchema.parse(req.body);
    const c = await prisma.maContract.create({
      data: {
        ...d,
        startDate: d.startDate ? new Date(d.startDate) : null,
        endDate: new Date(d.endDate),
      },
      include: { device: true, vendor: true },
    });
    await audit(req, 'create', 'MaContract', c.id, `${c.device.assetId} ถึง ${d.endDate}`);
    return c;
  });

  app.put('/ma/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const d = maSchema.partial().parse(req.body);
    const c = await prisma.maContract.update({
      where: { id },
      data: {
        ...d,
        startDate: d.startDate === undefined ? undefined : d.startDate ? new Date(d.startDate) : null,
        endDate: d.endDate ? new Date(d.endDate) : undefined,
      },
      include: { device: true, vendor: true },
    });
    await audit(req, 'update', 'MaContract', id, c.device.assetId);
    return c;
  });

  app.delete('/ma/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    await prisma.maContract.delete({ where: { id } });
    await audit(req, 'delete', 'MaContract', id);
    return { ok: true };
  });
}
