// ทะเบียนเบอร์โทรศัพท์ / ซิม — แทนไฟล์ Excel เดิม
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth, requirePermission, audit } from '../auth.js';

/** เก็บเฉพาะตัวเลข — 091-890-2136 และ 0918902136 ต้องเป็นเบอร์เดียวกัน */
export function normalizeNumber(v: string): string {
  return String(v).replace(/\D/g, '');
}

/** แสดงผล 0918902136 -> 091-890-2136 */
export function formatNumber(v: string): string {
  const d = normalizeNumber(v);
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 9) return `${d.slice(0, 2)}-${d.slice(2, 5)}-${d.slice(5)}`;
  return d;
}

/**
 * เดาค่ารายเดือนจากข้อความโปรโมชั่น
 * "899 Allnet 6:00-20:00,100sms,Speed 4Mbps,WiFi" -> 899
 * "B&E 1,399_BuffetAllnet 12PM-8PM" -> 1399
 * "ถูกใจ 599 บาท รับค่าโทร 1,100 นาที" -> 599
 * คืน null ถ้าไม่มั่นใจ (จะได้ไม่กรอกเลขมั่ว)
 */
export function guessMonthlyFee(text: string | null | undefined): number | null {
  if (!text) return null;
  const s = String(text);

  // ตัดตัวเลขที่ตามด้วยหน่วยที่ไม่ใช่ราคา ออกก่อน (นาที/GB/sms/Mbps/โมง)
  const cleaned = s.replace(/[\d,]+\s*(นาที|GB|MB|sms|Mbps|kbps|ชม\.?|น\.)/gi, ' ');

  // "599 บาท" ชัดเจนที่สุด
  const baht = /([\d,]+(?:\.\d+)?)\s*บาท/.exec(cleaned);
  if (baht) {
    const n = Number(baht[1].replace(/,/g, ''));
    if (Number.isFinite(n) && n >= 50 && n <= 100000) return n;
  }

  // ไม่งั้นเอาตัวเลขก้อนแรกที่อยู่ในช่วงค่าบริการที่สมเหตุสมผล
  for (const m of cleaned.matchAll(/([\d,]+(?:\.\d+)?)/g)) {
    const n = Number(m[1].replace(/,/g, ''));
    if (Number.isFinite(n) && n >= 50 && n <= 100000) return n;
  }
  return null;
}

/** แยก "ยกเลิก 03/04/20" ออกเป็นสถานะ + วันที่ */
export function parseCancelText(v: string | null | undefined): { cancelled: boolean; date: Date | null } {
  if (!v) return { cancelled: false, date: null };
  const s = String(v).trim();
  if (!/ยกเลิก/.test(s)) return { cancelled: false, date: null };

  const m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})/.exec(s);
  if (!m) return { cancelled: true, date: null };
  const d = Number(m[1]);
  const mo = Number(m[2]);
  let y = Number(m[3]);
  if (m[3].length === 2) y = y > 50 ? 2500 + y - 543 : 2000 + y; // 67 -> พ.ศ.2567, 20 -> ค.ศ.2020
  else if (y > 2400) y -= 543;
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return { cancelled: true, date: null };
  return { cancelled: true, date: new Date(y, mo - 1, d) };
}

function normName(s: string): string {
  return s.replace(/^(คุณ|นาย|นาง|นางสาว|น\.ส\.)\s*/i, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

async function matchHolder(rawName: string | null | undefined) {
  if (!rawName) return null;
  const target = normName(rawName);
  if (!target) return null;
  const users = await prisma.ipUser.findMany({ select: { id: true, name: true } });
  return (
    users.find((u) => normName(u.name) === target) ??
    users.find((u) => normName(u.name).replace(/\s/g, '') === target.replace(/\s/g, '')) ??
    null
  );
}

const include = {
  holderIpUser: { select: { id: true, name: true, department: true, phone: true } },
};

function shape(p: Record<string, any>) {
  return {
    ...p,
    numberDisplay: formatNumber(p.number),
    holderDisplay: p.holderIpUser?.name ?? p.holderName ?? null,
    holderMatched: !!p.holderIpUserId,
    statusLabel: STATUS_LABEL[p.status] ?? p.status,
    promoDaysLeft: daysLeft(p.promoEndDate),
  };
}

const lineSchema = z.object({
  number: z.string().trim().min(4),
  carrier: z.string().nullish(),
  packageName: z.string().nullish(),
  monthlyFee: z.number().nullish(),
  deviceType: z.enum(['mobile', 'pocketwifi', 'tablet', 'router', 'other']).optional(),
  holderIpUserId: z.number().nullish(),
  holderName: z.string().nullish(),
  nickname: z.string().nullish(),
  department: z.string().nullish(),
  site: z.string().nullish(),
  status: z.enum(['active', 'suspended', 'personal', 'cancelled']).optional(),
  activatedDate: z.string().nullish(),
  suspendedDate: z.string().nullish(),
  transferredDate: z.string().nullish(),
  cancelledDate: z.string().nullish(),
  promoStartDate: z.string().nullish(),
  promoEndDate: z.string().nullish(),
  simSerial: z.string().nullish(),
  note: z.string().nullish(),
  detail: z.string().nullish(),
});

const d2 = (s?: string | null) => (s ? new Date(s) : null);

export const STATUS_LABEL: Record<string, string> = {
  active: 'ใช้งาน',
  suspended: 'ระงับ',
  personal: 'โอนเป็นเบอร์ส่วนตัว',
  cancelled: 'ยกเลิก',
};

/** ช่องวันที่ที่คู่กับแต่ละสถานะ — ใช้เติมวันที่ให้อัตโนมัติเมื่อเปลี่ยนสถานะ */
const STATUS_DATE_FIELD: Record<string, 'suspendedDate' | 'transferredDate' | 'cancelledDate'> = {
  suspended: 'suspendedDate',
  personal: 'transferredDate',
  cancelled: 'cancelledDate',
};

const DAY_MS = 86_400_000;
const daysLeft = (d: Date | null | undefined): number | null =>
  d == null ? null : Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / DAY_MS);

export async function phoneRoutes(app: FastifyInstance) {
  const canEdit = requirePermission('phones');

  // ค่าที่ใช้เติม dropdown ตัวกรอง
  app.get('/filters', { preHandler: requireAuth }, async () => {
    const rows = await prisma.phoneLine.findMany({ select: { carrier: true, department: true, site: true, packageName: true } });
    const uniq = (arr: (string | null)[]) => [...new Set(arr.filter((x): x is string => !!x))].sort();
    return {
      carriers: uniq(rows.map((r) => r.carrier)),
      departments: uniq(rows.map((r) => r.department)),
      sites: uniq(rows.map((r) => r.site)),
      packages: uniq(rows.map((r) => r.packageName)),
    };
  });

  // สรุปยอด — สิ่งที่ Excel ทำไม่ได้ง่ายๆ
  app.get('/summary', { preHandler: requireAuth }, async () => {
    const rows = await prisma.phoneLine.findMany({
      select: {
        status: true, monthlyFee: true, department: true, carrier: true,
        holderIpUserId: true, holderName: true, promoEndDate: true,
      },
    });
    const active = rows.filter((r) => r.status === 'active');
    const monthly = active.reduce((s, r) => s + (r.monthlyFee ?? 0), 0);

    const byDept: Record<string, { count: number; cost: number }> = {};
    const byCarrier: Record<string, { count: number; cost: number }> = {};
    for (const r of active) {
      const d = r.department ?? 'ไม่ระบุฝ่าย';
      byDept[d] ??= { count: 0, cost: 0 };
      byDept[d].count++;
      byDept[d].cost += r.monthlyFee ?? 0;

      const c = r.carrier ?? 'ไม่ระบุค่าย';
      byCarrier[c] ??= { count: 0, cost: 0 };
      byCarrier[c].count++;
      byCarrier[c].cost += r.monthlyFee ?? 0;
    }

    // โปรที่หมดแล้ว / ใกล้หมดใน 30 วัน (นับเฉพาะเบอร์ที่ยังใช้งาน)
    const promoExpired = active.filter((r) => {
      const dl = daysLeft(r.promoEndDate);
      return dl != null && dl < 0;
    }).length;
    const promoSoon = active.filter((r) => {
      const dl = daysLeft(r.promoEndDate);
      return dl != null && dl >= 0 && dl <= 30;
    }).length;

    return {
      total: rows.length,
      active: active.length,
      suspended: rows.filter((r) => r.status === 'suspended').length,
      personal: rows.filter((r) => r.status === 'personal').length,
      cancelled: rows.filter((r) => r.status === 'cancelled').length,
      monthlyCost: monthly,
      yearlyCost: monthly * 12,
      noFee: active.filter((r) => r.monthlyFee == null).length,
      unmatchedHolder: rows.filter((r) => !r.holderIpUserId && r.holderName).length,
      promoExpired,
      promoSoon,
      noPromoEnd: active.filter((r) => r.promoEndDate == null).length,
      byDept,
      byCarrier,
    };
  });

  app.get('/', { preHandler: requireAuth }, async (req) => {
    const q = req.query as {
      search?: string; carrier?: string; department?: string; site?: string;
      status?: string; unmatched?: string; promo?: string; page?: string; perPage?: string; sort?: string;
    };
    const where: Record<string, unknown> = {};
    if (q.search) {
      const s = q.search.trim();
      const digits = normalizeNumber(s);
      where.OR = [
        ...(digits.length >= 3 ? [{ number: { contains: digits } }] : []),
        { holderName: { contains: s, mode: 'insensitive' } },
        { nickname: { contains: s, mode: 'insensitive' } },
        { packageName: { contains: s, mode: 'insensitive' } },
        { detail: { contains: s, mode: 'insensitive' } },
        { department: { contains: s, mode: 'insensitive' } },
        { holderIpUser: { is: { name: { contains: s, mode: 'insensitive' } } } },
      ];
    }
    if (q.carrier) where.carrier = q.carrier;
    if (q.department) where.department = q.department;
    if (q.site) where.site = q.site;
    if (q.status) where.status = q.status;
    if (q.unmatched === 'true') where.holderIpUserId = null;

    // โปรใกล้หมด / หมดแล้ว (เฉพาะเบอร์ที่ยังใช้งาน)
    if (q.promo === 'soon') {
      where.status = 'active';
      where.promoEndDate = { gte: new Date(new Date().setHours(0, 0, 0, 0)), lte: new Date(Date.now() + 30 * DAY_MS) };
    } else if (q.promo === 'expired') {
      where.status = 'active';
      where.promoEndDate = { lt: new Date(new Date().setHours(0, 0, 0, 0)) };
    }

    const perPage = Math.min(Number(q.perPage) || 30, 200);
    const page = Math.max(Number(q.page) || 1, 1);
    const orderBy: Record<string, string> =
      q.sort === 'fee' ? { monthlyFee: 'desc' }
      : q.sort === 'holder' ? { holderName: 'asc' }
      : q.sort === 'dept' ? { department: 'asc' }
      : q.sort === 'promo' ? { promoEndDate: 'asc' }
      : { number: 'asc' };

    const [rows, total] = await Promise.all([
      prisma.phoneLine.findMany({ where, include, orderBy, skip: (page - 1) * perPage, take: perPage }),
      prisma.phoneLine.count({ where }),
    ]);
    return { rows: rows.map(shape), total, page, perPage };
  });

  app.get('/:id', { preHandler: requireAuth }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const p = await prisma.phoneLine.findUnique({
      where: { id },
      include: { ...include, assignments: { orderBy: { fromDate: 'desc' } } },
    });
    if (!p) return reply.code(404).send({ error: 'ไม่พบเบอร์นี้' });
    return { ...shape(p), assignments: p.assignments };
  });

  app.post('/', { preHandler: canEdit }, async (req, reply) => {
    const d = lineSchema.parse(req.body);
    const number = normalizeNumber(d.number);
    const dup = await prisma.phoneLine.findUnique({ where: { number } });
    if (dup) return reply.code(400).send({ error: `เบอร์ ${formatNumber(number)} มีอยู่แล้ว` });

    const p = await prisma.phoneLine.create({
      data: {
        ...d,
        number,
        activatedDate: d2(d.activatedDate),
        suspendedDate: d2(d.suspendedDate),
        transferredDate: d2(d.transferredDate),
        cancelledDate: d2(d.cancelledDate),
        promoStartDate: d2(d.promoStartDate),
        promoEndDate: d2(d.promoEndDate),
      },
      include,
    });
    // เปิดประวัติการถือครองรายการแรก
    if (p.holderName || p.holderIpUserId) {
      await prisma.phoneAssignment.create({
        data: {
          lineId: p.id, ipUserId: p.holderIpUserId, name: p.holderName ?? '-',
          nickname: p.nickname, fromDate: p.activatedDate ?? new Date(),
        },
      });
    }
    await audit(req, 'create', 'PhoneLine', p.id, formatNumber(p.number));
    return shape(p);
  });

  app.put('/:id', { preHandler: canEdit }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const d = lineSchema.partial().parse(req.body);
    const cur = await prisma.phoneLine.findUnique({ where: { id } });
    if (!cur) return reply.code(404).send({ error: 'ไม่พบเบอร์นี้' });

    const data: Record<string, unknown> = {
      ...d,
      number: d.number ? normalizeNumber(d.number) : undefined,
      activatedDate: d.activatedDate === undefined ? undefined : d2(d.activatedDate),
      suspendedDate: d.suspendedDate === undefined ? undefined : d2(d.suspendedDate),
      transferredDate: d.transferredDate === undefined ? undefined : d2(d.transferredDate),
      cancelledDate: d.cancelledDate === undefined ? undefined : d2(d.cancelledDate),
      promoStartDate: d.promoStartDate === undefined ? undefined : d2(d.promoStartDate),
      promoEndDate: d.promoEndDate === undefined ? undefined : d2(d.promoEndDate),
    };

    // เปลี่ยนสถานะแล้วยังไม่ได้กรอกวันที่ -> เติมวันนี้ให้ (จะได้ไม่ลืม)
    if (d.status && d.status !== cur.status) {
      const field = STATUS_DATE_FIELD[d.status];
      if (field && !data[field] && !cur[field]) data[field] = new Date();
    }

    // เปลี่ยนชื่อผู้ใช้งานผ่านหน้าแก้ไข ต้องบันทึกประวัติเหมือนกดปุ่ม "โอน"
    const newHolderName = d.holderName !== undefined ? d.holderName : cur.holderName;
    const holderChanged = d.holderName !== undefined && (d.holderName ?? '') !== (cur.holderName ?? '');
    if (holderChanged) {
      const now = new Date();
      await prisma.phoneAssignment.updateMany({ where: { lineId: id, toDate: null }, data: { toDate: now } });
      if (newHolderName) {
        await prisma.phoneAssignment.create({
          data: {
            lineId: id,
            ipUserId: d.holderIpUserId ?? (await matchHolder(newHolderName))?.id ?? null,
            name: newHolderName,
            nickname: d.nickname ?? cur.nickname,
            fromDate: now,
            note: 'แก้ไขจากหน้าแก้ไขข้อมูล',
          },
        });
      }
    }

    const p = await prisma.phoneLine.update({ where: { id }, data, include });
    await audit(req, 'update', 'PhoneLine', id, formatNumber(p.number) + (holderChanged ? ` (เปลี่ยนผู้ใช้ -> ${newHolderName ?? '-'})` : ''));
    return shape(p);
  });

  app.delete('/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const p = await prisma.phoneLine.delete({ where: { id } });
    await audit(req, 'delete', 'PhoneLine', id, formatNumber(p.number));
    return { ok: true };
  });

  // โอนเบอร์ให้คนใหม่ — ปิดประวัติคนเก่า เปิดของคนใหม่
  app.post('/:id/transfer', { preHandler: canEdit }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const d = z
      .object({
        holderIpUserId: z.number().nullish(),
        holderName: z.string().trim().min(1, 'ต้องระบุชื่อผู้ถือครองใหม่'),
        nickname: z.string().nullish(),
        department: z.string().nullish(),
        fromDate: z.string().nullish(),
        note: z.string().nullish(),
      })
      .parse(req.body);

    const cur = await prisma.phoneLine.findUnique({ where: { id } });
    if (!cur) return reply.code(404).send({ error: 'ไม่พบเบอร์นี้' });

    // ถ้าไม่ได้เลือกจาก dropdown ให้ลองจับคู่ชื่อกับทะเบียนผู้ใช้เอง
    const holderId = d.holderIpUserId ?? (await matchHolder(d.holderName))?.id ?? null;
    const from = d2(d.fromDate) ?? new Date();

    // ปิดช่วงของผู้ถือครองคนปัจจุบัน
    await prisma.phoneAssignment.updateMany({ where: { lineId: id, toDate: null }, data: { toDate: from } });

    await prisma.phoneAssignment.create({
      data: {
        lineId: id, ipUserId: holderId, name: d.holderName,
        nickname: d.nickname ?? null, fromDate: from, note: d.note ?? null,
      },
    });

    const p = await prisma.phoneLine.update({
      where: { id },
      data: {
        holderIpUserId: holderId,
        holderName: d.holderName,
        nickname: d.nickname ?? null,
        department: d.department ?? cur.department,
      },
      include,
    });
    await audit(req, 'transfer', 'PhoneLine', id, `${formatNumber(p.number)} -> ${d.holderName}`);
    return shape(p);
  });

  // จับคู่ผู้ถือครองกับทะเบียนผู้ใช้อีกรอบ
  app.post('/rematch-holders', { preHandler: canEdit }, async (req) => {
    const rows = await prisma.phoneLine.findMany({ where: { holderIpUserId: null, holderName: { not: null } } });
    let fixed = 0;
    for (const p of rows) {
      const m = await matchHolder(p.holderName);
      if (m) {
        await prisma.phoneLine.update({ where: { id: p.id }, data: { holderIpUserId: m.id } });
        fixed++;
      }
    }
    await audit(req, 'update', 'PhoneLine', null, `จับคู่ผู้ถือครองเพิ่ม ${fixed} เบอร์`);
    return { checked: rows.length, fixed };
  });

  // ---------- นำเข้าจาก Excel ----------
  const importRow = z.object({
    number: z.string().trim().min(4),
    carrier: z.string().nullish(),
    packageName: z.string().nullish(),
    detail: z.string().nullish(),
    monthlyFee: z.union([z.number(), z.string()]).nullish(),
    holderName: z.string().nullish(),
    nickname: z.string().nullish(),
    department: z.string().nullish(),
    site: z.string().nullish(),
    deviceType: z.string().nullish(),
    statusText: z.string().nullish(), // ข้อความแบบ "ยกเลิก 03/04/20"
    note: z.string().nullish(),
  });

  const toNumber = (v: unknown): number | null => {
    if (v == null || v === '') return null;
    const n = Number(String(v).replace(/[, ฿]/g, ''));
    return Number.isFinite(n) ? n : null;
  };

  const DEVICE_MAP: Record<string, string> = {
    mobile: 'mobile', 'pocket wifi': 'pocketwifi', pocketwifi: 'pocketwifi',
    tablet: 'tablet', router: 'router', 'line mobile': 'mobile',
  };

  async function buildRow(r: z.infer<typeof importRow>) {
    const number = normalizeNumber(r.number);
    const cancel = parseCancelText(r.statusText);
    const fee = toNumber(r.monthlyFee) ?? guessMonthlyFee(r.detail ?? r.packageName);
    const dev = DEVICE_MAP[String(r.deviceType ?? '').trim().toLowerCase()] ?? 'mobile';
    return {
      number,
      carrier: r.carrier?.trim() || null,
      packageName: r.packageName?.trim() || null,
      detail: r.detail?.trim() || null,
      monthlyFee: fee,
      deviceType: dev,
      holderName: r.holderName?.trim() || null,
      nickname: r.nickname?.trim() || null,
      department: r.department?.trim() || null,
      site: r.site?.trim() || null,
      status: cancel.cancelled ? 'cancelled' : 'active',
      cancelledDate: cancel.date,
      promoStartDate: null as Date | null,
      promoEndDate: null as Date | null,
      note: r.note?.trim() || null,
    };
  }

  app.post('/import/preview', { preHandler: canEdit }, async (req) => {
    const d = z.object({ rows: z.array(importRow) }).parse(req.body);
    const numbers = d.rows.map((r) => normalizeNumber(r.number)).filter(Boolean);
    const existing = await prisma.phoneLine.findMany({ where: { number: { in: numbers } }, select: { number: true } });
    const existingSet = new Set(existing.map((e) => e.number));
    const seen = new Set<string>();

    const rows = [];
    for (const [i, r] of d.rows.entries()) {
      const built = await buildRow(r);
      const holder = await matchHolder(built.holderName);
      const dupInFile = seen.has(built.number);
      seen.add(built.number);
      rows.push({
        line: i + 1,
        ...built,
        numberDisplay: formatNumber(built.number),
        badNumber: built.number.length < 9,
        holderMatched: !!holder,
        holderMatchedName: holder?.name ?? null,
        willUpdate: existingSet.has(built.number),
        dupInFile,
      });
    }

    return {
      total: rows.length,
      willAdd: rows.filter((r) => !r.willUpdate && !r.dupInFile && !r.badNumber).length,
      willUpdate: rows.filter((r) => r.willUpdate).length,
      badNumbers: rows.filter((r) => r.badNumber).length,
      dupInFile: rows.filter((r) => r.dupInFile).length,
      noFee: rows.filter((r) => r.monthlyFee == null).length,
      unmatchedHolder: rows.filter((r) => r.holderName && !r.holderMatched).length,
      cancelled: rows.filter((r) => r.status === 'cancelled').length,
      rows,
    };
  });

  app.post('/import', { preHandler: canEdit }, async (req) => {
    const d = z.object({ rows: z.array(importRow) }).parse(req.body);
    let added = 0;
    let updated = 0;
    const skipped: string[] = [];

    for (const r of d.rows) {
      const built = await buildRow(r);
      if (built.number.length < 9) {
        skipped.push(`${r.number}: เบอร์ไม่ถูกต้อง`);
        continue;
      }
      const holder = await matchHolder(built.holderName);
      const data = { ...built, holderIpUserId: holder?.id ?? null };

      const existing = await prisma.phoneLine.findUnique({ where: { number: built.number } });
      if (existing) {
        await prisma.phoneLine.update({ where: { number: built.number }, data });
        updated++;
      } else {
        const created = await prisma.phoneLine.create({ data });
        if (data.holderName) {
          await prisma.phoneAssignment.create({
            data: { lineId: created.id, ipUserId: holder?.id ?? null, name: data.holderName, nickname: data.nickname },
          });
        }
        added++;
      }
    }
    await audit(req, 'import', 'PhoneLine', null, `เพิ่ม ${added} แก้ไข ${updated}`);
    return { added, updated, skipped };
  });
}
