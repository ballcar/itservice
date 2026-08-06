// ตัวจับเวลา — สแกนสิ่งที่ "ถึงกำหนด" แล้วยิงแจ้งเตือน
// ไม่ใช้ไลบรารี cron ภายนอก: ใช้ setInterval + คำนวณเวลาเอง (พอสำหรับงานระดับนี้ และลด dependency)
import { prisma } from '../db.js';
import { notify } from './index.js';

const DAY_MS = 86_400_000;

function thaiDate(d: Date): string {
  return d.toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: '2-digit' });
}
function daysUntil(d: Date): number {
  const a = new Date(d);
  a.setHours(0, 0, 0, 0);
  const b = new Date();
  b.setHours(0, 0, 0, 0);
  return Math.round((a.getTime() - b.getTime()) / DAY_MS);
}
function dateKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function monthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function leadDaysOf(json: string, fallback: number[]): number[] {
  try {
    const arr = JSON.parse(json || '[]');
    if (Array.isArray(arr) && arr.length) return arr.map(Number).filter((n) => Number.isFinite(n));
  } catch {
    /* ใช้ค่าเริ่มต้น */
  }
  return fallback;
}

// ---------- งานสแกนรายวัน ----------

async function scanMaContracts() {
  const rules = await prisma.notifyRule.findMany({ where: { event: { in: ['ma.expiring', 'ma.expired'] }, enabled: true } });
  if (!rules.length) return;

  const leadSet = new Set<number>();
  for (const r of rules.filter((r) => r.event === 'ma.expiring')) {
    for (const d of leadDaysOf(r.leadDays, [90, 60, 30, 7])) leadSet.add(d);
  }
  const maxLead = Math.max(0, ...leadSet);
  const wantExpired = rules.some((r) => r.event === 'ma.expired');

  const horizon = new Date(Date.now() + (maxLead + 1) * DAY_MS);
  const contracts = await prisma.maContract.findMany({
    where: { endDate: { lte: horizon } },
    include: { device: true, vendor: true },
    orderBy: { endDate: 'asc' },
  });

  for (const c of contracts) {
    const days = daysUntil(c.endDate);
    const vars = {
      device: c.device.name,
      assetId: c.device.assetId,
      endDate: thaiDate(c.endDate),
      days: Math.abs(days),
      vendor: c.vendor?.name ?? '-',
    };

    if (days < 0 && wantExpired) {
      // หมดอายุแล้ว — เตือนซ้ำได้สัปดาห์ละครั้ง
      await notify('ma.expired', vars, { dedupeKey: `ma.expired:${c.id}`, dedupeWithinDays: 7 });
    } else if (days >= 0 && leadSet.has(days)) {
      await notify('ma.expiring', vars, { dedupeKey: `ma.expiring:${c.id}:${days}`, dedupeWithinDays: 1 });
    }
  }
}

async function scanPmPlans() {
  const rules = await prisma.notifyRule.findMany({ where: { event: 'pm.due', enabled: true } });
  if (!rules.length) return;
  const leadSet = new Set<number>();
  for (const r of rules) for (const d of leadDaysOf(r.leadDays, [7, 1, 0])) leadSet.add(d);
  const maxLead = Math.max(0, ...leadSet);

  const plans = await prisma.pmPlan.findMany({
    where: { active: true, nextDue: { lte: new Date(Date.now() + (maxLead + 1) * DAY_MS) } },
    include: { device: true },
  });

  for (const p of plans) {
    const days = daysUntil(p.nextDue);
    if (days < 0 || leadSet.has(days)) {
      await notify(
        'pm.due',
        { title: p.title, device: p.device?.name ?? '-', nextDue: thaiDate(p.nextDue), days, assignee: p.assignee ?? '-' },
        { dedupeKey: `pm.due:${p.id}:${days < 0 ? 'overdue' : days}`, dedupeWithinDays: days < 0 ? 3 : 1 },
      );
    }
  }
}

async function scanProjects() {
  const rules = await prisma.notifyRule.findMany({ where: { event: 'project.due', enabled: true } });
  if (!rules.length) return;
  const leadSet = new Set<number>();
  for (const r of rules) for (const d of leadDaysOf(r.leadDays, [14, 7, 1])) leadSet.add(d);
  const maxLead = Math.max(0, ...leadSet);

  const projects = await prisma.project.findMany({
    where: { status: { in: ['planning', 'running'] }, dueDate: { not: null, lte: new Date(Date.now() + (maxLead + 1) * DAY_MS) } },
    include: { owner: true },
  });

  for (const p of projects) {
    if (!p.dueDate) continue;
    const days = daysUntil(p.dueDate);
    if (days >= 0 && leadSet.has(days)) {
      await notify(
        'project.due',
        { name: p.name, dueDate: thaiDate(p.dueDate), days, progress: p.progress, owner: p.owner?.name ?? '-' },
        { dedupeKey: `project.due:${p.id}:${days}` },
      );
    }
  }
}

// เช็คลิสต์รายวันที่ยังไม่ได้บันทึก — เรียกตอนสิ้นวัน (ค่าเริ่มต้น 17:00)
async function scanMissingChecklists() {
  const templates = await prisma.checklistTemplate.findMany({ where: { active: true } });
  for (const t of templates) {
    const key = t.period === 'monthly' ? monthKey() : dateKey();
    const run = await prisma.checklistRun.findUnique({ where: { templateId_periodKey: { templateId: t.id, periodKey: key } } });
    if (!run) {
      await notify('checklist.missing', { template: t.name, periodKey: key }, { dedupeKey: `checklist.missing:${t.id}:${key}` });
    }
  }
}

// โปรโมชั่นเบอร์โทรใกล้หมด (เฉพาะเบอร์ที่ยังใช้งานอยู่)
async function scanPhonePromos() {
  const rules = await prisma.notifyRule.findMany({ where: { event: 'phone.promo_expiring', enabled: true } });
  if (!rules.length) return;

  const leadSet = new Set<number>();
  for (const r of rules) for (const d of leadDaysOf(r.leadDays, [30, 7, 0])) leadSet.add(d);
  const maxLead = Math.max(0, ...leadSet);

  const lines = await prisma.phoneLine.findMany({
    where: { status: 'active', promoEndDate: { not: null, lte: new Date(Date.now() + (maxLead + 1) * DAY_MS) } },
    include: { holderIpUser: { select: { name: true } } },
  });

  for (const p of lines) {
    if (!p.promoEndDate) continue;
    const days = daysUntil(p.promoEndDate);
    if (days < 0 || leadSet.has(days)) {
      const numberDisplay = p.number.length === 10 ? `${p.number.slice(0, 3)}-${p.number.slice(3, 6)}-${p.number.slice(6)}` : p.number;
      await notify(
        'phone.promo_expiring',
        {
          number: numberDisplay,
          holder: p.holderIpUser?.name ?? p.holderName ?? '-',
          department: p.department ?? '-',
          carrier: p.carrier ?? '-',
          packageName: p.packageName ?? p.detail ?? '-',
          promoEndDate: thaiDate(p.promoEndDate),
          days: Math.abs(days),
          monthlyFee: p.monthlyFee ?? '-',
        },
        { dedupeKey: `phone.promo:${p.id}:${days < 0 ? 'expired' : days}`, dedupeWithinDays: days < 0 ? 7 : 1 },
      );
    }
  }
}

async function scanKpi() {
  const key = monthKey();
  const metrics = await prisma.kpiMetric.findMany({ where: { active: true }, include: { entries: { where: { periodKey: key } } } });
  for (const m of metrics) {
    const entry = m.entries[0];
    if (!entry) continue;
    const pass = m.direction === 'gte' ? entry.value >= m.target : entry.value <= m.target;
    if (!pass) {
      await notify(
        'kpi.failed',
        { metric: m.name, periodKey: key, value: `${entry.value}${m.unit ?? ''}`, target: `${m.target}${m.unit ?? ''}` },
        { dedupeKey: `kpi.failed:${m.id}:${key}`, dedupeWithinDays: 7 },
      );
    }
  }
}

// ---------- เตือนความจำ (เช็คถี่กว่า เพราะระบุเวลาเป็นนาที) ----------

async function scanReminders() {
  const now = new Date();
  const due = await prisma.reminder.findMany({ where: { done: false, sentAt: null } });

  for (const r of due) {
    const fireAt = new Date(r.remindAt.getTime() - r.leadMin * 60_000);
    if (fireAt > now) continue;

    let channelIds: number[] | undefined;
    try {
      const arr = JSON.parse(r.channelIds || '[]');
      if (Array.isArray(arr) && arr.length) channelIds = arr.map(Number);
    } catch {
      /* ส่งทุกช่องทางตามกฎ */
    }

    await notify(
      'reminder',
      { title: r.title, detail: r.detail ?? '', remindAt: r.remindAt.toLocaleString('th-TH') },
      { dedupeKey: `reminder:${r.id}`, onlyChannelIds: channelIds },
    );

    // ตั้งรอบถัดไปถ้าเป็นรายการที่ทำซ้ำ
    if (r.repeat) {
      const next = new Date(r.remindAt);
      if (r.repeat === 'daily') next.setDate(next.getDate() + 1);
      else if (r.repeat === 'weekly') next.setDate(next.getDate() + 7);
      else if (r.repeat === 'monthly') next.setMonth(next.getMonth() + 1);
      await prisma.reminder.update({ where: { id: r.id }, data: { remindAt: next, sentAt: null } });
    } else {
      await prisma.reminder.update({ where: { id: r.id }, data: { sentAt: now, done: true } });
    }
  }
}

// ---------- ตัวตั้งเวลา ----------

// อ่านเวลา "HH:MM" จากตารางตั้งค่า (คืนค่าเริ่มต้นถ้ายังไม่ได้ตั้ง)
async function settingTime(key: string, fallback: string): Promise<number> {
  const row = await prisma.setting.findUnique({ where: { key } });
  const [h, m] = (row?.value || fallback).split(':').map(Number);
  return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
}

/** งานสแกนรายวัน — เรียกครั้งเดียวตอนเริ่มเซิร์ฟเวอร์ */
export function startScheduler(log: { info: (m: string) => void; error: (o: unknown, m: string) => void }) {
  const runDaily = async () => {
    try {
      await scanMaContracts();
      await scanPmPlans();
      await scanProjects();
      await scanKpi();
      await scanPhonePromos();
      log.info('[scheduler] สแกนรายวันเสร็จสิ้น');
    } catch (e) {
      log.error(e, '[scheduler] สแกนรายวันล้มเหลว');
    }
  };

  // สแกนรายวันตามเวลาที่ตั้งไว้ในหน้าตั้งค่า (ค่าเริ่มต้น 08:30)
  // เช็คทุก 5 นาที แล้วยิงครั้งเดียวต่อวันเมื่อถึงเวลา — เปลี่ยนเวลาในหน้าจอแล้วมีผลทันทีไม่ต้องรีสตาร์ท
  let lastDailyKey = '';
  const tick = async () => {
    try {
      const today = dateKey();
      if (lastDailyKey === today) return;
      const target = await settingTime('dailyNotifyTime', '08:30');
      const now = new Date();
      if (now.getHours() * 60 + now.getMinutes() < target) return;
      lastDailyKey = today;
      await runDaily();
    } catch (e) {
      log.error(e, '[scheduler] ตรวจรอบสแกนรายวันล้มเหลว');
    }
  };
  setInterval(() => void tick(), 5 * 60_000).unref?.();
  setTimeout(() => void tick(), 60_000).unref?.(); // เผื่อเปิดเครื่องหลังเวลาที่ตั้งไว้

  // เตือนความจำ: ทุก 1 นาที
  setInterval(() => {
    scanReminders().catch((e) => log.error(e, '[scheduler] เตือนความจำล้มเหลว'));
  }, 60_000).unref?.();

  // เช็คลิสต์ที่ยังไม่ได้ทำ: เช็คทุก 30 นาที แต่ยิงเฉพาะหลังเวลาที่ตั้งไว้ (ค่าเริ่มต้น 17:00)
  setInterval(() => {
    void (async () => {
      try {
        const s = await prisma.setting.findUnique({ where: { key: 'checklistDeadline' } });
        const [h, m] = (s?.value || '17:00').split(':').map(Number);
        const now = new Date();
        if (now.getHours() * 60 + now.getMinutes() >= (h || 17) * 60 + (m || 0)) {
          await scanMissingChecklists();
        }
      } catch (e) {
        log.error(e, '[scheduler] ตรวจเช็คลิสต์ค้างล้มเหลว');
      }
    })();
  }, 30 * 60_000).unref?.();

  log.info('[scheduler] เริ่มทำงานแล้ว');
}

/** ให้หน้าจอสั่งสแกนเดี๋ยวนี้ได้ (ปุ่ม "ตรวจสอบเดี๋ยวนี้") */
export async function runScanNow() {
  await scanMaContracts();
  await scanPmPlans();
  await scanProjects();
  await scanKpi();
  await scanPhonePromos();
  await scanReminders();
  return { ok: true, at: new Date().toISOString() };
}
