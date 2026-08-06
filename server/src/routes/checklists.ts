import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth, requirePermission, audit } from '../auth.js';
import { notify } from '../notify/index.js';

function monthKey(d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function dateKey(d = new Date()) {
  return `${monthKey(d)}-${String(d.getDate()).padStart(2, '0')}`;
}

export async function checklistRoutes(app: FastifyInstance) {
  const canUse = requirePermission('checklist');
  const canApprove = requirePermission('approve');

  // ---------- แม่แบบเช็คลิสต์ ----------
  app.get('/templates', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { period?: string };
    return prisma.checklistTemplate.findMany({
      where: { active: true, ...(q.period ? { period: q.period } : {}) },
      include: { items: { orderBy: { sort: 'asc' } } },
      orderBy: [{ sort: 'asc' }, { id: 'asc' }],
    });
  });

  app.post('/templates', { preHandler: requirePermission('settings') }, async (req) => {
    const d = z
      .object({
        name: z.string().min(1),
        period: z.enum(['daily', 'monthly', 'cctv']),
        items: z.array(z.object({ label: z.string().min(1), hint: z.string().nullish() })).default([]),
      })
      .parse(req.body);
    const t = await prisma.checklistTemplate.create({
      data: {
        name: d.name,
        period: d.period,
        items: { create: d.items.map((it, i) => ({ label: it.label, hint: it.hint ?? null, sort: i })) },
      },
      include: { items: true },
    });
    await audit(req, 'create', 'ChecklistTemplate', t.id, t.name);
    return t;
  });

  app.put('/templates/:id', { preHandler: requirePermission('settings') }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const d = z
      .object({
        name: z.string().min(1).optional(),
        active: z.boolean().optional(),
        items: z.array(z.object({ id: z.number().optional(), label: z.string().min(1), hint: z.string().nullish() })).optional(),
      })
      .parse(req.body);

    if (d.items) {
      // แทนที่รายการทั้งชุด: ลบข้อที่ถูกเอาออก แล้ว upsert ที่เหลือ
      const keepIds = d.items.filter((i) => i.id).map((i) => i.id!);
      await prisma.checklistItem.deleteMany({ where: { templateId: id, id: { notIn: keepIds.length ? keepIds : [-1] } } });
      for (const [i, it] of d.items.entries()) {
        if (it.id) {
          await prisma.checklistItem.update({ where: { id: it.id }, data: { label: it.label, hint: it.hint ?? null, sort: i } });
        } else {
          await prisma.checklistItem.create({ data: { templateId: id, label: it.label, hint: it.hint ?? null, sort: i } });
        }
      }
    }
    const t = await prisma.checklistTemplate.update({
      where: { id },
      data: { name: d.name, active: d.active },
      include: { items: { orderBy: { sort: 'asc' } } },
    });
    await audit(req, 'update', 'ChecklistTemplate', id, t.name);
    return t;
  });

  // ---------- การบันทึกเช็คลิสต์ ----------

  // เปิดรอบของงวดนี้ (สร้างให้อัตโนมัติถ้ายังไม่มี) — หน้าจอเรียกตอนเข้าหน้า
  app.get('/run', { preHandler: canUse }, async (req, reply) => {
    const q = req.query as { templateId?: string; periodKey?: string };
    const templateId = Number(q.templateId);
    if (!templateId) return reply.code(400).send({ error: 'ต้องระบุ templateId' });

    const t = await prisma.checklistTemplate.findUnique({ where: { id: templateId }, include: { items: { orderBy: { sort: 'asc' } } } });
    if (!t) return reply.code(404).send({ error: 'ไม่พบแม่แบบ' });

    const periodKey = q.periodKey || (t.period === 'monthly' ? monthKey() : dateKey());
    let run = await prisma.checklistRun.findUnique({
      where: { templateId_periodKey: { templateId, periodKey } },
      include: { results: true, user: { select: { name: true } }, approvedBy: { select: { name: true } } },
    });

    if (!run) {
      run = await prisma.checklistRun.create({
        data: {
          templateId,
          periodKey,
          userId: req.user.id,
          results: { create: t.items.map((it) => ({ itemId: it.id, result: 'na' })) },
        },
        include: { results: true, user: { select: { name: true } }, approvedBy: { select: { name: true } } },
      });
    }
    return { template: t, run };
  });

  // บันทึกผล (บันทึกร่างได้เรื่อยๆ)
  app.put('/run/:id', { preHandler: canUse }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const d = z
      .object({
        note: z.string().nullish(),
        results: z.array(z.object({ itemId: z.number(), result: z.enum(['pass', 'fail', 'na']), note: z.string().nullish() })),
      })
      .parse(req.body);

    const run = await prisma.checklistRun.findUnique({ where: { id } });
    if (!run) return reply.code(404).send({ error: 'ไม่พบรายการ' });
    if (run.status === 'approved') return reply.code(400).send({ error: 'รายงานถูกอนุมัติแล้ว แก้ไขไม่ได้' });

    for (const r of d.results) {
      await prisma.checklistResult.updateMany({
        where: { runId: id, itemId: r.itemId },
        data: { result: r.result, note: r.note ?? null },
      });
    }
    await prisma.checklistRun.update({ where: { id }, data: { note: d.note ?? null, userId: req.user.id } });
    return { ok: true };
  });

  // ส่งรออนุมัติ
  app.post('/run/:id/submit', { preHandler: canUse }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const run = await prisma.checklistRun.findUnique({
      where: { id },
      include: { template: true, results: { include: { item: true } } },
    });
    if (!run) return reply.code(404).send({ error: 'ไม่พบรายงาน' });

    const failed = run.results.filter((r) => r.result === 'fail');
    await prisma.checklistRun.update({ where: { id }, data: { status: 'submitted', userId: req.user.id } });
    await audit(req, 'submit', 'ChecklistRun', id, `${run.template.name} ${run.periodKey}`);

    const userName = (req.user as { name?: string }).name;
    void notify(
      'checklist.submitted',
      { template: run.template.name, periodKey: run.periodKey, user: userName, failCount: failed.length },
      { dedupeKey: `checklist.submitted:${id}` },
    );
    if (failed.length) {
      void notify(
        'checklist.failed_item',
        {
          template: run.template.name,
          periodKey: run.periodKey,
          user: userName,
          items: failed.map((f) => `• ${f.item.label}${f.note ? ` — ${f.note}` : ''}`).join('\n'),
        },
        { dedupeKey: `checklist.failed:${id}` },
      );
    }
    return { ok: true, failCount: failed.length };
  });

  // อนุมัติ / ตีกลับ
  app.post('/run/:id/approve', { preHandler: canApprove }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const d = z.object({ approve: z.boolean(), reason: z.string().nullish() }).parse(req.body);
    const run = await prisma.checklistRun.findUnique({ where: { id }, include: { template: true } });
    if (!run) return reply.code(404).send({ error: 'ไม่พบรายงาน' });

    await prisma.checklistRun.update({
      where: { id },
      data: {
        status: d.approve ? 'approved' : 'rejected',
        approvedById: req.user.id,
        approvedAt: new Date(),
        rejectReason: d.approve ? null : (d.reason ?? null),
      },
    });
    await audit(req, d.approve ? 'approve' : 'reject', 'ChecklistRun', id, `${run.template.name} ${run.periodKey}`);

    if (d.approve) {
      void notify(
        'checklist.approved',
        { template: run.template.name, periodKey: run.periodKey, approver: (req.user as { name?: string }).name },
        { dedupeKey: `checklist.approved:${id}` },
      );
    }
    return { ok: true };
  });

  // รายการรออนุมัติ / ประวัติ
  app.get('/runs', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { status?: string; templateId?: string; limit?: string };
    const runs = await prisma.checklistRun.findMany({
      where: {
        ...(q.status ? { status: q.status } : {}),
        ...(q.templateId ? { templateId: Number(q.templateId) } : {}),
      },
      include: {
        template: true,
        user: { select: { name: true } },
        approvedBy: { select: { name: true } },
        results: { select: { result: true } },
      },
      orderBy: [{ periodKey: 'desc' }, { id: 'desc' }],
      take: Number(q.limit) || 100,
    });
    return runs.map((r) => ({
      id: r.id,
      templateId: r.templateId,
      templateName: r.template.name,
      period: r.template.period,
      periodKey: r.periodKey,
      status: r.status,
      userName: r.user.name,
      approverName: r.approvedBy?.name ?? null,
      approvedAt: r.approvedAt,
      rejectReason: r.rejectReason,
      note: r.note,
      passCount: r.results.filter((x) => x.result === 'pass').length,
      failCount: r.results.filter((x) => x.result === 'fail').length,
      naCount: r.results.filter((x) => x.result === 'na').length,
    }));
  });

  // ดูรายละเอียดรอบเดียว (สำหรับหน้าอนุมัติ)
  app.get('/runs/:id', { preHandler: requireAuth }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const run = await prisma.checklistRun.findUnique({
      where: { id },
      include: {
        template: { include: { items: { orderBy: { sort: 'asc' } } } },
        user: { select: { name: true } },
        approvedBy: { select: { name: true } },
        results: { include: { item: true } },
      },
    });
    if (!run) return reply.code(404).send({ error: 'ไม่พบรายงาน' });
    return run;
  });
}
