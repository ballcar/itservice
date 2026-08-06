import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth, requirePermission, audit } from '../auth.js';
import { EVENTS } from '../notify/events.js';
import { CHANNEL_META } from '../notify/channels.js';
import { testChannel } from '../notify/index.js';
import { runScanNow } from '../notify/scheduler.js';

const SECRET = '••••••••';

// ซ่อนค่าลับก่อนส่งกลับหน้าจอ (ค่าที่ตั้งเป็น type: password ในนิยามช่องทาง)
function maskConfig(type: string, config: string): Record<string, unknown> {
  const meta = CHANNEL_META.find((m) => m.type === type);
  let cfg: Record<string, unknown> = {};
  try {
    cfg = JSON.parse(config || '{}');
  } catch {
    return {};
  }
  for (const f of meta?.fields ?? []) {
    if (f.type === 'password' && cfg[f.key]) cfg[f.key] = SECRET;
  }
  return cfg;
}

// รวมค่าที่ส่งมาใหม่เข้ากับของเดิม
// ฟิลด์ลับที่ส่งมาเป็น •••• หรือค่าว่าง แปลว่า "ไม่ได้แก้" -> คงค่าเดิมไว้
// (กันไม่ให้ token/รหัสผ่านหายเพราะหน้าจอส่งช่องว่างกลับมา)
function mergeConfig(type: string, oldConfig: string, incoming: Record<string, unknown>): string {
  const secretKeys = new Set(
    (CHANNEL_META.find((m) => m.type === type)?.fields ?? []).filter((f) => f.type === 'password').map((f) => f.key),
  );
  let base: Record<string, unknown> = {};
  try {
    base = JSON.parse(oldConfig || '{}');
  } catch {
    /* เริ่มใหม่ */
  }
  for (const [k, v] of Object.entries(incoming)) {
    if (v === SECRET) continue;
    if (secretKeys.has(k) && (v === '' || v == null) && base[k]) continue;
    base[k] = v;
  }
  return JSON.stringify(base);
}

const CHANNEL_TYPES = ['telegram', 'discord', 'email', 'line', 'whatsapp', 'teams', 'webhook'] as const;

const channelSchema = z.object({
  name: z.string().min(1),
  type: z.enum(CHANNEL_TYPES),
  config: z.record(z.unknown()).default({}),
  enabled: z.boolean().optional(),
});

// ช่องทางที่แสดงบนหน้า "ตั้งค่าระบบ & การแจ้งเตือน" (หน้าเดียวจบ — 1 ช่องทางต่อ 1 ชนิด)
const SETUP_TYPES = ['teams', 'line', 'telegram', 'whatsapp', 'discord', 'email'] as const;

const DEFAULT_CHANNEL_NAME: Record<string, string> = {
  teams: 'Microsoft Teams',
  line: 'LINE Messaging API',
  telegram: 'Telegram Bot',
  whatsapp: 'WhatsApp (Cloud API)',
  discord: 'Discord',
  email: 'Email (SMTP)',
};

// ค่าทั่วไปที่หน้าตั้งค่าดูแล + ค่าเริ่มต้นถ้ายังไม่เคยตั้ง
const GENERAL_KEYS: Record<string, string> = {
  themeColor: '#c62828',
  systemName: 'ระบบบันทึกสถานะระบบ และการสำรอง-กู้ข้อมูล ประจำวัน',
  orgName: '',
  formNo: '',
  maLeadDays: '90,60,30,7',
  dailyNotifyTime: '08:30',
  checklistDeadline: '17:00',
};

const ruleSchema = z.object({
  name: z.string().min(1),
  event: z.string().min(1),
  enabled: z.boolean().optional(),
  channelIds: z.array(z.number()).default([]),
  leadDays: z.array(z.number()).default([]),
  minSeverity: z.enum(['low', 'medium', 'high', 'critical']).nullish(),
  template: z.string().nullish(),
  quietStart: z.string().nullish(),
  quietEnd: z.string().nullish(),
});

const reminderSchema = z.object({
  title: z.string().min(1),
  detail: z.string().nullish(),
  remindAt: z.string(),
  leadMin: z.number().default(0),
  channelIds: z.array(z.number()).default([]),
  repeat: z.enum(['daily', 'weekly', 'monthly']).nullish(),
  done: z.boolean().optional(),
});

export async function notifyRoutes(app: FastifyInstance) {
  const canEdit = requirePermission('notify');

  // นิยามเหตุการณ์ + ชนิดช่องทาง (หน้าจอใช้สร้างฟอร์มอัตโนมัติ)
  app.get('/meta', { preHandler: requireAuth }, async () => ({ events: EVENTS, channelTypes: CHANNEL_META }));

  // ---------- หน้ารวม "ตั้งค่าระบบ & การแจ้งเตือน" (หน้าเดียวจบ) ----------

  app.get('/setup', { preHandler: canEdit }, async () => {
    const [settingRows, allChannels, loginRule] = await Promise.all([
      prisma.setting.findMany(),
      prisma.notifyChannel.findMany({ orderBy: { id: 'asc' } }),
      prisma.notifyRule.findFirst({ where: { event: 'auth.login' } }),
    ]);

    const saved = Object.fromEntries(settingRows.map((r) => [r.key, r.value]));
    const general = Object.fromEntries(Object.entries(GENERAL_KEYS).map(([k, def]) => [k, saved[k] ?? def]));
    const loginIds: number[] = loginRule ? JSON.parse(loginRule.channelIds || '[]') : [];

    // 1 ช่องทางต่อ 1 ชนิด — ถ้ามีซ้ำใช้ตัวแรก (ตัวที่เหลือยังจัดการได้ในหน้าขั้นสูง)
    const channels: Record<string, unknown> = {};
    for (const t of SETUP_TYPES) {
      const c = allChannels.find((x) => x.type === t);
      channels[t] = c
        ? { id: c.id, name: c.name, enabled: c.enabled, config: maskConfig(c.type, c.config), notifyLogin: loginIds.includes(c.id) }
        : { id: null, name: DEFAULT_CHANNEL_NAME[t], enabled: false, config: {}, notifyLogin: false };
    }
    // เรียงตาม SETUP_TYPES เพื่อให้ลำดับการ์ดบนหน้าจอคงที่
    const channelTypes = SETUP_TYPES.map((t) => CHANNEL_META.find((m) => m.type === t)).filter((m) => m != null);
    return { general, channels, channelTypes };
  });

  app.put('/setup', { preHandler: canEdit }, async (req) => {
    const body = z
      .object({
        general: z.record(z.string()).default({}),
        channels: z
          .record(z.object({ enabled: z.boolean(), config: z.record(z.unknown()).default({}), notifyLogin: z.boolean() }))
          .default({}),
      })
      .parse(req.body);

    // 1) ค่าทั่วไป
    for (const [key, value] of Object.entries(body.general)) {
      if (!(key in GENERAL_KEYS)) continue;
      await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
    }

    // 2) ช่องทาง — upsert ทีละชนิด
    const loginIds: number[] = [];
    for (const t of SETUP_TYPES) {
      const incoming = body.channels[t];
      if (!incoming) continue;
      const existing = await prisma.notifyChannel.findFirst({ where: { type: t }, orderBy: { id: 'asc' } });

      const saved = existing
        ? await prisma.notifyChannel.update({
            where: { id: existing.id },
            data: { enabled: incoming.enabled, config: mergeConfig(t, existing.config, incoming.config) },
          })
        : await prisma.notifyChannel.create({
            data: { name: DEFAULT_CHANNEL_NAME[t], type: t, enabled: incoming.enabled, config: JSON.stringify(incoming.config) },
          });

      if (incoming.notifyLogin) loginIds.push(saved.id);
    }

    // 3) สวิตช์ "แจ้งเตือนเมื่อมีคนเข้าสู่ระบบ" -> ผูกเข้ากับกฎ auth.login
    const loginRule = await prisma.notifyRule.findFirst({ where: { event: 'auth.login' } });
    if (loginRule) {
      await prisma.notifyRule.update({
        where: { id: loginRule.id },
        data: { channelIds: JSON.stringify(loginIds), enabled: loginIds.length > 0 },
      });
    } else if (loginIds.length) {
      await prisma.notifyRule.create({
        data: { name: 'มีผู้เข้าสู่ระบบ', event: 'auth.login', channelIds: JSON.stringify(loginIds), enabled: true },
      });
    }

    // 4) จำนวนวันเตือนล่วงหน้า MA -> อัปเดตกฎ ma.expiring ให้ตรงกัน
    if (body.general.maLeadDays != null) {
      const days = body.general.maLeadDays
        .split(',')
        .map((x) => Number(x.trim()))
        .filter((n) => Number.isFinite(n) && n >= 0);
      if (days.length) {
        await prisma.notifyRule.updateMany({ where: { event: 'ma.expiring' }, data: { leadDays: JSON.stringify(days) } });
      }
    }

    await audit(req, 'update', 'NotifySetup', null, 'บันทึกตั้งค่าระบบและการแจ้งเตือน');
    return { ok: true };
  });

  // ทดสอบส่งรายชนิด (ใช้จากหน้ารวม ที่ยังไม่รู้ id)
  app.post('/setup/test/:type', { preHandler: canEdit }, async (req, reply) => {
    const type = (req.params as { type: string }).type;
    const ch = await prisma.notifyChannel.findFirst({ where: { type }, orderBy: { id: 'asc' } });
    if (!ch) return reply.code(400).send({ error: 'ยังไม่ได้บันทึกการตั้งค่าช่องทางนี้ — กด "บันทึกทั้งหมด" ก่อน' });
    const r = await testChannel(ch.id);
    if (!r.ok) return reply.code(400).send({ error: r.error || 'ส่งไม่สำเร็จ' });
    return { ok: true };
  });

  // ---------- ช่องทาง ----------
  app.get('/channels', { preHandler: canEdit }, async () => {
    const rows = await prisma.notifyChannel.findMany({ orderBy: { id: 'asc' } });
    return rows.map((c) => ({ id: c.id, name: c.name, type: c.type, enabled: c.enabled, config: maskConfig(c.type, c.config) }));
  });

  app.post('/channels', { preHandler: canEdit }, async (req) => {
    const d = channelSchema.parse(req.body);
    const c = await prisma.notifyChannel.create({
      data: { name: d.name, type: d.type, config: JSON.stringify(d.config), enabled: d.enabled ?? true },
    });
    await audit(req, 'create', 'NotifyChannel', c.id, `${c.name} (${c.type})`);
    return { id: c.id, name: c.name, type: c.type, enabled: c.enabled, config: maskConfig(c.type, c.config) };
  });

  app.put('/channels/:id', { preHandler: canEdit }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const d = channelSchema.partial().parse(req.body);
    const cur = await prisma.notifyChannel.findUnique({ where: { id } });
    if (!cur) return reply.code(404).send({ error: 'ไม่พบช่องทาง' });

    const c = await prisma.notifyChannel.update({
      where: { id },
      data: {
        name: d.name,
        type: d.type,
        enabled: d.enabled,
        config: d.config ? mergeConfig(d.type ?? cur.type, cur.config, d.config) : undefined,
      },
    });
    await audit(req, 'update', 'NotifyChannel', id, c.name);
    return { id: c.id, name: c.name, type: c.type, enabled: c.enabled, config: maskConfig(c.type, c.config) };
  });

  app.delete('/channels/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    await prisma.notifyChannel.delete({ where: { id } });
    await audit(req, 'delete', 'NotifyChannel', id);
    return { ok: true };
  });

  // ทดสอบส่ง
  app.post('/channels/:id/test', { preHandler: canEdit }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const r = await testChannel(id);
    if (!r.ok) return reply.code(400).send({ error: r.error || 'ส่งไม่สำเร็จ' });
    return { ok: true };
  });

  // ---------- กฎ ----------
  app.get('/rules', { preHandler: canEdit }, async () => {
    const rows = await prisma.notifyRule.findMany({ orderBy: { id: 'asc' } });
    return rows.map((r) => ({
      ...r,
      channelIds: JSON.parse(r.channelIds || '[]'),
      leadDays: JSON.parse(r.leadDays || '[]'),
    }));
  });

  app.post('/rules', { preHandler: canEdit }, async (req) => {
    const d = ruleSchema.parse(req.body);
    const r = await prisma.notifyRule.create({
      data: { ...d, channelIds: JSON.stringify(d.channelIds), leadDays: JSON.stringify(d.leadDays) },
    });
    await audit(req, 'create', 'NotifyRule', r.id, `${r.name} [${r.event}]`);
    return { ...r, channelIds: d.channelIds, leadDays: d.leadDays };
  });

  app.put('/rules/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const d = ruleSchema.partial().parse(req.body);
    const r = await prisma.notifyRule.update({
      where: { id },
      data: {
        ...d,
        channelIds: d.channelIds ? JSON.stringify(d.channelIds) : undefined,
        leadDays: d.leadDays ? JSON.stringify(d.leadDays) : undefined,
      },
    });
    await audit(req, 'update', 'NotifyRule', id, r.name);
    return { ...r, channelIds: JSON.parse(r.channelIds || '[]'), leadDays: JSON.parse(r.leadDays || '[]') };
  });

  app.delete('/rules/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    await prisma.notifyRule.delete({ where: { id } });
    await audit(req, 'delete', 'NotifyRule', id);
    return { ok: true };
  });

  // ---------- เตือนความจำ / นัดหมาย ----------
  app.get('/reminders', { preHandler: requireAuth }, async (req) => {
    const q = req.query as { done?: string };
    return prisma.reminder.findMany({
      where: q.done != null ? { done: q.done === 'true' } : {},
      orderBy: { remindAt: 'asc' },
      take: 200,
    });
  });

  app.post('/reminders', { preHandler: requireAuth }, async (req) => {
    const d = reminderSchema.parse(req.body);
    const r = await prisma.reminder.create({
      data: { ...d, remindAt: new Date(d.remindAt), channelIds: JSON.stringify(d.channelIds) },
    });
    await audit(req, 'create', 'Reminder', r.id, r.title);
    return r;
  });

  app.put('/reminders/:id', { preHandler: requireAuth }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const d = reminderSchema.partial().parse(req.body);
    return prisma.reminder.update({
      where: { id },
      data: {
        ...d,
        remindAt: d.remindAt ? new Date(d.remindAt) : undefined,
        channelIds: d.channelIds ? JSON.stringify(d.channelIds) : undefined,
      },
    });
  });

  app.delete('/reminders/:id', { preHandler: requireAuth }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    await prisma.reminder.delete({ where: { id } });
    return { ok: true };
  });

  // ---------- ประวัติการส่ง ----------
  app.get('/logs', { preHandler: canEdit }, async (req) => {
    const q = req.query as { status?: string; limit?: string };
    const rows = await prisma.notifyLog.findMany({
      where: q.status ? { status: q.status } : {},
      include: { channel: { select: { name: true, type: true } }, rule: { select: { name: true } } },
      orderBy: { sentAt: 'desc' },
      take: Number(q.limit) || 200,
    });
    return rows;
  });

  // สั่งสแกนเดี๋ยวนี้ (ไม่ต้องรอรอบอัตโนมัติ)
  app.post('/scan-now', { preHandler: canEdit }, async (req) => {
    await audit(req, 'scan', 'Notify', null, 'สั่งตรวจสอบแจ้งเตือนเดี๋ยวนี้');
    return runScanNow();
  });
}
