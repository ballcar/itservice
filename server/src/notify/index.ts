// เครื่องยนต์แจ้งเตือน — จุดเดียวที่โค้ดส่วนอื่นเรียกใช้: notify('incident.created', {...})
import { prisma } from '../db.js';
import { EVENT_MAP, render } from './events.js';
import { sendToChannel } from './channels.js';

export type NotifyVars = Record<string, string | number | null | undefined>;

export type NotifyOptions = {
  /** กันส่งซ้ำเรื่องเดิม — ถ้ามี log ที่ dedupeKey เดียวกันแล้ว จะข้าม */
  dedupeKey?: string;
  /** จำนวนวันย้อนหลังที่ถือว่า "ส่งไปแล้ว" (ค่าเริ่มต้น 1 วัน) */
  dedupeWithinDays?: number;
  /** ส่งไปช่องทางที่ระบุเท่านั้น (ใช้กับ Reminder ที่เลือกช่องทางรายรายการ) */
  onlyChannelIds?: number[];
  /** ระดับความรุนแรง (ใช้เทียบกับ minSeverity ของกฎ) */
  severity?: string;
};

const SEVERITY_ORDER = ['low', 'medium', 'high', 'critical'];

function hm(v: string | null | undefined): number | null {
  if (!v) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

// อยู่ในช่วงห้ามรบกวนไหม (รองรับช่วงข้ามเที่ยงคืน เช่น 22:00-07:00)
function inQuietHours(start: string | null, end: string | null, now = new Date()): boolean {
  const a = hm(start);
  const b = hm(end);
  if (a == null || b == null) return false;
  const t = now.getHours() * 60 + now.getMinutes();
  return a <= b ? t >= a && t < b : t >= a || t < b;
}

function parseIds(json: string): number[] {
  try {
    const arr = JSON.parse(json || '[]');
    return Array.isArray(arr) ? arr.map(Number).filter((n) => Number.isFinite(n)) : [];
  } catch {
    return [];
  }
}

/**
 * ส่งแจ้งเตือนตามกฎที่ตั้งไว้สำหรับเหตุการณ์นั้น
 * ไม่ throw ออกไปข้างนอก — ความล้มเหลวของการแจ้งเตือนต้องไม่ทำให้งานหลักพัง
 */
export async function notify(event: string, vars: NotifyVars, opts: NotifyOptions = {}): Promise<void> {
  try {
    const def = EVENT_MAP.get(event);
    const title = def?.label ?? event;

    // กันส่งซ้ำ
    if (opts.dedupeKey) {
      const since = new Date();
      since.setDate(since.getDate() - (opts.dedupeWithinDays ?? 1));
      const dup = await prisma.notifyLog.findFirst({
        where: { dedupeKey: opts.dedupeKey, status: 'sent', sentAt: { gte: since } },
      });
      if (dup) return;
    }

    const rules = await prisma.notifyRule.findMany({ where: { event, enabled: true } });
    if (rules.length === 0) return;

    for (const rule of rules) {
      // กรองตามระดับความรุนแรง
      if (rule.minSeverity && opts.severity) {
        const need = SEVERITY_ORDER.indexOf(rule.minSeverity);
        const got = SEVERITY_ORDER.indexOf(opts.severity);
        if (need >= 0 && got >= 0 && got < need) continue;
      }

      // ช่วงห้ามรบกวน
      if (inQuietHours(rule.quietStart, rule.quietEnd)) {
        await prisma.notifyLog.create({
          data: {
            ruleId: rule.id, event, title,
            body: 'ข้ามเพราะอยู่ในช่วงห้ามรบกวน',
            status: 'skipped', dedupeKey: opts.dedupeKey ?? null,
          },
        });
        continue;
      }

      let channelIds = parseIds(rule.channelIds);
      if (opts.onlyChannelIds) channelIds = channelIds.filter((id) => opts.onlyChannelIds!.includes(id));
      if (channelIds.length === 0) continue;

      const channels = await prisma.notifyChannel.findMany({ where: { id: { in: channelIds }, enabled: true } });
      const body = render(rule.template || def?.defaultTemplate || JSON.stringify(vars), vars);

      for (const ch of channels) {
        try {
          await sendToChannel(ch.type, ch.config, title, body, event);
          await prisma.notifyLog.create({
            data: { ruleId: rule.id, channelId: ch.id, event, title, body, status: 'sent', dedupeKey: opts.dedupeKey ?? null },
          });
        } catch (e) {
          await prisma.notifyLog.create({
            data: {
              ruleId: rule.id, channelId: ch.id, event, title, body,
              status: 'failed', error: (e as Error).message.slice(0, 500), dedupeKey: opts.dedupeKey ?? null,
            },
          });
        }
      }
    }
  } catch (e) {
    console.error('[notify] ส่งแจ้งเตือนล้มเหลว', event, e);
  }
}

/** ส่งข้อความทดสอบไปช่องทางเดียว (ใช้จากปุ่ม "ทดสอบส่ง") */
export async function testChannel(channelId: number): Promise<{ ok: boolean; error?: string }> {
  const ch = await prisma.notifyChannel.findUnique({ where: { id: channelId } });
  if (!ch) return { ok: false, error: 'ไม่พบช่องทาง' };
  const title = '🔔 ทดสอบการแจ้งเตือน';
  const body = `ระบบเช็คสถานะไอทีเชื่อมต่อกับ "${ch.name}" สำเร็จแล้ว\nเวลา: ${new Date().toLocaleString('th-TH')}`;
  try {
    await sendToChannel(ch.type, ch.config, title, body, 'test');
    await prisma.notifyLog.create({ data: { channelId: ch.id, event: 'test', title, body, status: 'sent' } });
    return { ok: true };
  } catch (e) {
    const error = (e as Error).message;
    await prisma.notifyLog.create({
      data: { channelId: ch.id, event: 'test', title, body, status: 'failed', error: error.slice(0, 500) },
    });
    return { ok: false, error };
  }
}
