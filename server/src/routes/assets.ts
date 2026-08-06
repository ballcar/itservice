// ทะเบียนทรัพย์สิน — นำเข้าจาก Excel ของฝ่ายบัญชี + ผูกเจ้าของกับผู้ใช้ในระบบแจ้งซ่อม
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../db.js';
import { requireAuth, requirePermission, audit } from '../auth.js';

// เดาหมวดหมู่จากรหัสทรัพย์สิน/ชื่อ (ปรับเพิ่มได้ตามรหัสที่องค์กรใช้)
const CATEGORY_RULES: { match: RegExp; category: string }[] = [
  { match: /TELEP|โทรศัพท์|PANA|phone/i, category: 'โทรศัพท์' },
  { match: /-COM|COMPUTER|\bPC\b|notebook|โน้ตบุ๊ก|optiplex|latitude|veriton|microtower/i, category: 'คอมพิวเตอร์' },
  { match: /SERVER|SQL|เซิร์ฟเวอร์/i, category: 'เซิร์ฟเวอร์' },
  { match: /switch|router|firewall|access ?point|SFP|patch|CAT ?6|WLAN|network|เครือข่าย/i, category: 'เครือข่าย' },
  { match: /printer|เครื่องพิมพ์|scanner|สแกน/i, category: 'เครื่องพิมพ์' },
  { match: /HDD|Hard ?Disk|SSD|storage|NAS|goflex/i, category: 'อุปกรณ์จัดเก็บข้อมูล' },
  { match: /RACK|ชั้น|ตู้|โต๊ะ|เก้าอี้/i, category: 'เฟอร์นิเจอร์ / ตู้ Rack' },
  { match: /กล้อง|CCTV|DVR|NVR/i, category: 'กล้องวงจรปิด' },
  { match: /UPS|เพลิง|ดับเพลิง|แอร์/i, category: 'ระบบสนับสนุน' },
];

export function guessCategory(assetCode: string, name: string): string {
  const hay = `${assetCode} ${name}`;
  for (const r of CATEGORY_RULES) if (r.match.test(hay)) return r.category;
  return 'อื่นๆ';
}

/**
 * แปลงวันที่จาก Excel — รองรับ พ.ศ. แบบ 2 หลักที่ไฟล์บัญชีใช้ (18-08-49 = 18 ส.ค. 2549)
 * คืน null ถ้าแปลงไม่ได้ (จะได้ไม่เดามั่ว)
 */
export function parseThaiDate(v: unknown): Date | null {
  if (v == null || v === '') return null;
  if (v instanceof Date && !isNaN(v.getTime())) return v;

  const s = String(v).trim();
  if (!s || /^0{4}-0{2}-0{2}$/.test(s)) return null; // 0000-00-00 จากระบบเดิม

  // yyyy-mm-dd (ISO)
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s);
  if (m) {
    const y = Number(m[1]);
    const year = y > 2400 ? y - 543 : y; // เผื่อเป็น พ.ศ. เต็ม
    return new Date(year, Number(m[2]) - 1, Number(m[3]));
  }

  // dd-mm-yy หรือ dd/mm/yy (yy = พ.ศ. 2 หลัก) และ dd-mm-yyyy
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|\d{4})$/.exec(s);
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]);
    let y = Number(m[3]);
    if (m[3].length === 2) {
      y = 2500 + y; // 49 -> 2549 (พ.ศ.)
      y -= 543;
    } else if (y > 2400) {
      y -= 543;
    }
    if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
    return new Date(y, mo - 1, d);
  }
  return null;
}

// ตัดคำนำหน้า/ช่องว่างเพื่อเทียบชื่อพนักงาน
function normName(s: string): string {
  return s.replace(/^(คุณ|นาย|นาง|นางสาว|น\.ส\.|Mr\.?|Ms\.?|Mrs\.?)\s*/i, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

/** หา IpUser ที่ชื่อตรงกับชื่อในไฟล์ Excel */
async function matchOwner(rawName: string | null | undefined): Promise<{ id: number; name: string } | null> {
  if (!rawName) return null;
  const target = normName(rawName);
  if (!target) return null;
  const users = await prisma.ipUser.findMany({ select: { id: true, name: true, nickname: true } });
  // ตรงเป๊ะก่อน แล้วค่อยลองแบบไม่มีเว้นวรรค
  return (
    users.find((u) => normName(u.name) === target) ??
    users.find((u) => normName(u.name).replace(/\s/g, '') === target.replace(/\s/g, '')) ??
    null
  );
}

function ageLabel(d: Date | null): string | null {
  if (!d) return null;
  const now = new Date();
  let years = now.getFullYear() - d.getFullYear();
  let months = now.getMonth() - d.getMonth();
  let days = now.getDate() - d.getDate();
  if (days < 0) {
    months--;
    days += new Date(now.getFullYear(), now.getMonth(), 0).getDate();
  }
  if (months < 0) {
    years--;
    months += 12;
  }
  if (years < 0) return null;
  return `${years} ปี ${months} เดือน ${days} วัน`;
}

const assetSchema = z.object({
  assetCode: z.string().trim().min(1),
  acCode: z.string().nullish(),
  name: z.string().trim().min(1),
  purchaseDate: z.string().nullish(),
  price: z.number().nullish(),
  note: z.string().nullish(),
  ownerIpUserId: z.number().nullish(),
  ownerName: z.string().nullish(),
  department: z.string().nullish(),
  site: z.string().nullish(),
  location: z.string().nullish(),
  brand: z.string().nullish(),
  model: z.string().nullish(),
  serial: z.string().nullish(),
  category: z.string().nullish(),
  status: z.enum(['active', 'spare', 'repair', 'disposed']).optional(),
  deviceId: z.number().nullish(),
});

const includeOwner = {
  ownerIpUser: { select: { id: true, name: true, ip: true, department: true, phone: true } },
  device: { select: { id: true, name: true, assetId: true } },
};

function shape(a: Record<string, any>) {
  return {
    ...a,
    age: ageLabel(a.purchaseDate ? new Date(a.purchaseDate) : null),
    ownerDisplay: a.ownerIpUser?.name ?? a.ownerName ?? null,
    ownerIp: a.ownerIpUser?.ip ?? null,
    ownerMatched: !!a.ownerIpUserId,
  };
}

export async function assetRoutes(app: FastifyInstance) {
  const canEdit = requirePermission('assets');

  // ค่าที่ใช้เติม dropdown ตัวกรอง
  app.get('/filters', { preHandler: requireAuth }, async () => {
    const rows = await prisma.asset.findMany({ select: { category: true, department: true, site: true, status: true } });
    const uniq = (arr: (string | null)[]) => [...new Set(arr.filter((x): x is string => !!x))].sort();
    return {
      categories: uniq(rows.map((r) => r.category)),
      departments: uniq(rows.map((r) => r.department)),
      sites: uniq(rows.map((r) => r.site)),
      total: rows.length,
    };
  });

  // สรุปยอด (การ์ดบนหน้าจอ)
  app.get('/summary', { preHandler: requireAuth }, async () => {
    const rows = await prisma.asset.findMany({ select: { price: true, purchaseDate: true, ownerIpUserId: true, status: true } });
    const totalValue = rows.reduce((s, r) => s + (r.price ?? 0), 0);
    const now = Date.now();
    const over5y = rows.filter((r) => r.purchaseDate && now - r.purchaseDate.getTime() > 5 * 365.25 * 86_400_000).length;
    return {
      total: rows.length,
      totalValue,
      unmatchedOwner: rows.filter((r) => !r.ownerIpUserId).length,
      noPurchaseDate: rows.filter((r) => !r.purchaseDate).length,
      over5y,
      disposed: rows.filter((r) => r.status === 'disposed').length,
    };
  });

  // รายการ (ค้นหา + กรอง + แบ่งหน้า)
  app.get('/', { preHandler: requireAuth }, async (req) => {
    const q = req.query as {
      search?: string; category?: string; department?: string; site?: string; status?: string;
      ownerIpUserId?: string; unmatched?: string; page?: string; perPage?: string; sort?: string;
    };
    const where: Record<string, unknown> = {};
    if (q.search) {
      const s = q.search.trim();
      where.OR = [
        { assetCode: { contains: s, mode: 'insensitive' } },
        { name: { contains: s, mode: 'insensitive' } },
        { acCode: { contains: s, mode: 'insensitive' } },
        { ownerName: { contains: s, mode: 'insensitive' } },
        { serial: { contains: s, mode: 'insensitive' } },
        { brand: { contains: s, mode: 'insensitive' } },
        { model: { contains: s, mode: 'insensitive' } },
        { ownerIpUser: { is: { name: { contains: s, mode: 'insensitive' } } } },
      ];
    }
    if (q.category) where.category = q.category;
    if (q.department) where.department = q.department;
    if (q.site) where.site = q.site;
    if (q.status) where.status = q.status;
    if (q.ownerIpUserId) where.ownerIpUserId = Number(q.ownerIpUserId);
    if (q.unmatched === 'true') where.ownerIpUserId = null;

    const perPage = Math.min(Number(q.perPage) || 25, 200);
    const page = Math.max(Number(q.page) || 1, 1);

    const orderBy: Record<string, string> =
      q.sort === 'price' ? { price: 'desc' }
      : q.sort === 'oldest' ? { purchaseDate: 'asc' }
      : q.sort === 'newest' ? { purchaseDate: 'desc' }
      : q.sort === 'name' ? { name: 'asc' }
      : { assetCode: 'asc' };

    const [rows, total] = await Promise.all([
      prisma.asset.findMany({ where, include: includeOwner, orderBy, skip: (page - 1) * perPage, take: perPage }),
      prisma.asset.count({ where }),
    ]);
    return { rows: rows.map(shape), total, page, perPage };
  });

  app.get('/:id', { preHandler: requireAuth }, async (req, reply) => {
    const id = Number((req.params as { id: string }).id);
    const a = await prisma.asset.findUnique({ where: { id }, include: includeOwner });
    if (!a) return reply.code(404).send({ error: 'ไม่พบทรัพย์สิน' });
    return shape(a);
  });

  app.post('/', { preHandler: canEdit }, async (req, reply) => {
    const d = assetSchema.parse(req.body);
    const dup = await prisma.asset.findUnique({ where: { assetCode: d.assetCode } });
    if (dup) return reply.code(400).send({ error: `รหัสทรัพย์สิน ${d.assetCode} มีอยู่แล้ว` });
    const a = await prisma.asset.create({
      data: {
        ...d,
        purchaseDate: parseThaiDate(d.purchaseDate),
        category: d.category || guessCategory(d.assetCode, d.name),
      },
      include: includeOwner,
    });
    await audit(req, 'create', 'Asset', a.id, `${a.assetCode} ${a.name}`);
    return shape(a);
  });

  app.put('/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const d = assetSchema.partial().parse(req.body);
    const a = await prisma.asset.update({
      where: { id },
      data: { ...d, purchaseDate: d.purchaseDate === undefined ? undefined : parseThaiDate(d.purchaseDate) },
      include: includeOwner,
    });
    await audit(req, 'update', 'Asset', id, `${a.assetCode} ${a.name}`);
    return shape(a);
  });

  app.delete('/:id', { preHandler: canEdit }, async (req) => {
    const id = Number((req.params as { id: string }).id);
    const a = await prisma.asset.delete({ where: { id } });
    await audit(req, 'delete', 'Asset', id, `${a.assetCode} ${a.name}`);
    return { ok: true };
  });

  // ---------- ตรวจสอบก่อนนำเข้า (ไม่บันทึกอะไร) ----------
  const importRow = z.object({
    assetCode: z.string().trim().min(1),
    acCode: z.string().nullish(),
    name: z.string().trim().min(1),
    purchaseDate: z.string().nullish(),
    price: z.union([z.number(), z.string()]).nullish(),
    note: z.string().nullish(),
  });

  const importBody = z.object({
    ownerName: z.string().nullish(),
    ownerIpUserId: z.number().nullish(),
    department: z.string().nullish(),
    site: z.string().nullish(),
    rows: z.array(importRow),
  });

  const toNumber = (v: unknown): number | null => {
    if (v == null || v === '') return null;
    const n = Number(String(v).replace(/[, ฿]/g, ''));
    return Number.isFinite(n) ? n : null;
  };

  app.post('/import/preview', { preHandler: canEdit }, async (req) => {
    const d = importBody.parse(req.body);
    const matched = d.ownerIpUserId
      ? await prisma.ipUser.findUnique({ where: { id: d.ownerIpUserId }, select: { id: true, name: true } })
      : await matchOwner(d.ownerName);

    const codes = d.rows.map((r) => r.assetCode.trim());
    const existing = await prisma.asset.findMany({ where: { assetCode: { in: codes } }, select: { assetCode: true } });
    const existingSet = new Set(existing.map((e) => e.assetCode));
    const seen = new Set<string>();

    const preview = d.rows.map((r, i) => {
      const code = r.assetCode.trim();
      const date = parseThaiDate(r.purchaseDate);
      const dupInFile = seen.has(code);
      seen.add(code);
      return {
        line: i + 1,
        assetCode: code,
        acCode: r.acCode?.trim() || null,
        name: r.name.trim(),
        purchaseDateRaw: r.purchaseDate ?? null,
        purchaseDate: date ? date.toISOString() : null,
        dateOk: !r.purchaseDate || !!date,
        price: toNumber(r.price),
        category: guessCategory(code, r.name),
        willUpdate: existingSet.has(code),
        dupInFile,
      };
    });

    return {
      owner: matched ? { id: matched.id, name: matched.name } : null,
      ownerNameFromFile: d.ownerName ?? null,
      ownerMatched: !!matched,
      total: preview.length,
      willAdd: preview.filter((p) => !p.willUpdate && !p.dupInFile).length,
      willUpdate: preview.filter((p) => p.willUpdate).length,
      badDates: preview.filter((p) => !p.dateOk).length,
      dupInFile: preview.filter((p) => p.dupInFile).length,
      rows: preview,
    };
  });

  // ---------- นำเข้าจริง ----------
  app.post('/import', { preHandler: canEdit }, async (req) => {
    const d = importBody.parse(req.body);
    const matched = d.ownerIpUserId
      ? await prisma.ipUser.findUnique({ where: { id: d.ownerIpUserId }, select: { id: true, name: true } })
      : await matchOwner(d.ownerName);

    const batch = `${new Date().toISOString().slice(0, 19)}|${d.ownerName ?? '-'}`;
    let added = 0;
    let updated = 0;
    const skipped: string[] = [];

    for (const r of d.rows) {
      const assetCode = r.assetCode.trim();
      if (!assetCode || !r.name?.trim()) {
        skipped.push(`${assetCode || '(ไม่มีรหัส)'}: ข้อมูลไม่ครบ`);
        continue;
      }
      const data = {
        acCode: r.acCode?.trim() || null,
        name: r.name.trim(),
        purchaseDate: parseThaiDate(r.purchaseDate),
        price: toNumber(r.price),
        note: r.note?.trim() || null,
        ownerIpUserId: matched?.id ?? null,
        ownerName: d.ownerName?.trim() || null,
        department: d.department?.trim() || null,
        site: d.site?.trim() || null,
        category: guessCategory(assetCode, r.name),
        importBatch: batch,
      };
      const existing = await prisma.asset.findUnique({ where: { assetCode } });
      if (existing) {
        await prisma.asset.update({ where: { assetCode }, data });
        updated++;
      } else {
        await prisma.asset.create({ data: { assetCode, ...data } });
        added++;
      }
    }

    await audit(req, 'import', 'Asset', null, `${d.ownerName ?? '-'}: เพิ่ม ${added} แก้ไข ${updated}`);
    return { added, updated, skipped, ownerMatched: !!matched, ownerName: matched?.name ?? null };
  });

  // จับคู่เจ้าของใหม่ทั้งหมด (ใช้หลังเพิ่มทะเบียนไอพีเพิ่ม)
  app.post('/rematch-owners', { preHandler: canEdit }, async (req) => {
    const rows = await prisma.asset.findMany({ where: { ownerIpUserId: null, ownerName: { not: null } } });
    let fixed = 0;
    for (const a of rows) {
      const m = await matchOwner(a.ownerName);
      if (m) {
        await prisma.asset.update({ where: { id: a.id }, data: { ownerIpUserId: m.id } });
        fixed++;
      }
    }
    await audit(req, 'update', 'Asset', null, `จับคู่เจ้าของสำเร็จเพิ่ม ${fixed} รายการ`);
    return { checked: rows.length, fixed };
  });
}
