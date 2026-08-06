// อะแดปเตอร์ช่องทางส่งข้อความ — เพิ่มช่องทางใหม่ = เพิ่ม 1 รายการใน SENDERS
import nodemailer from 'nodemailer';

export type ChannelType = 'telegram' | 'discord' | 'email' | 'line' | 'whatsapp' | 'teams' | 'webhook';

export type ChannelMeta = {
  type: ChannelType;
  label: string;
  /** ฟิลด์ที่ต้องกรอกในหน้าตั้งค่า */
  fields: { key: string; label: string; type?: 'text' | 'password' | 'number' | 'checkbox'; hint?: string; required?: boolean }[];
  note?: string;
};

export const CHANNEL_META: ChannelMeta[] = [
  {
    type: 'telegram',
    label: 'Telegram',
    fields: [
      { key: 'botToken', label: 'Bot Token', type: 'password', required: true, hint: 'ขอจาก @BotFather' },
      { key: 'chatId', label: 'Chat ID', required: true, hint: 'ไอดีกลุ่มหรือผู้ใช้ เช่น -1001234567890' },
    ],
    note: 'ฟรี ไม่จำกัดจำนวนข้อความ — แนะนำให้เริ่มที่ช่องทางนี้',
  },
  {
    type: 'discord',
    label: 'Discord',
    fields: [{ key: 'webhookUrl', label: 'Webhook URL', type: 'password', required: true, hint: 'Server Settings → Integrations → Webhooks' }],
    note: 'ฟรี ตั้งค่าง่ายที่สุด',
  },
  {
    type: 'email',
    label: 'อีเมล (SMTP)',
    fields: [
      { key: 'host', label: 'SMTP Host', required: true },
      { key: 'port', label: 'Port', type: 'number', required: true, hint: '587 = STARTTLS, 465 = SSL' },
      { key: 'secure', label: 'ใช้ SSL (port 465)', type: 'checkbox' },
      { key: 'user', label: 'ชื่อผู้ใช้' },
      { key: 'pass', label: 'รหัสผ่าน', type: 'password' },
      { key: 'from', label: 'ผู้ส่ง (From)', required: true, hint: 'เช่น it-alert@company.com' },
      { key: 'to', label: 'ผู้รับ', required: true, hint: 'คั่นหลายคนด้วยเครื่องหมายจุลภาค' },
    ],
  },
  {
    type: 'line',
    label: 'LINE (Messaging API)',
    fields: [
      { key: 'accessToken', label: 'Channel Access Token', type: 'password', required: true },
      { key: 'to', label: 'User ID / Group ID', required: true },
    ],
    note: '⚠️ LINE Notify ปิดบริการแล้ว (31 มี.ค. 2568) ต้องสร้าง Official Account + Messaging API แทน และ push message มีโควตาฟรีจำกัดต่อเดือน',
  },
  {
    type: 'teams',
    label: 'Microsoft Teams',
    fields: [
      {
        key: 'webhookUrl',
        label: 'Webhook URL',
        type: 'password',
        required: true,
        hint: 'จาก Teams → ช่องแชท → Workflows → "Post to a channel when a webhook request is received"',
      },
      { key: 'title', label: 'ชื่อผู้ส่งที่แสดงในการ์ด', hint: 'เว้นว่าง = ใช้ชื่อเหตุการณ์' },
    ],
    note:
      '⚠️ Microsoft เลิกใช้ Incoming Webhook (Office 365 Connectors) แบบเดิมแล้ว — ต้องสร้างผ่าน ' +
      'แอป "Workflows" (Power Automate) ในเทมเพลต "Post to a channel when a webhook request is received" ' +
      'แล้วคัดลอก HTTP POST URL มาวาง · ระบบรองรับ URL แบบเก่า (webhook.office.com) ด้วย แต่ไม่แนะนำเพราะกำลังถูกปิด',
  },
  {
    type: 'whatsapp',
    label: 'WhatsApp (Cloud API)',
    fields: [
      { key: 'accessToken', label: 'Access Token (Meta)', type: 'password', required: true, hint: 'ขึ้นต้นด้วย EAAG...' },
      { key: 'phoneNumberId', label: 'Phone Number ID', required: true, hint: 'ตัวเลขจาก Meta Business — ไม่ใช่เบอร์โทร' },
      { key: 'to', label: 'เบอร์ผู้รับ (สากล)', required: true, hint: 'ไม่ใส่ + และ 0 นำหน้า เช่น 66812345678' },
    ],
    note:
      '⚠️ นอกหน้าต่าง 24 ชม. Meta บังคับให้ใช้ message template ที่อนุมัติแล้วเท่านั้น — ข้อความอิสระจะส่งไม่ผ่าน ' +
      'ต้อง verify ธุรกิจกับ Meta ก่อน และมีค่าใช้จ่ายรายบทสนทนา',
  },
  {
    type: 'webhook',
    label: 'Webhook (ทั่วไป)',
    fields: [
      { key: 'url', label: 'URL', required: true },
      { key: 'headers', label: 'Headers (JSON)', hint: '{"Authorization":"Bearer xxx"}' },
    ],
    note: 'ยิง JSON { event, title, body, time } ไปยัง URL ที่กำหนด — ใช้ต่อเข้าระบบอื่นได้',
  },
];

type Cfg = Record<string, string | number | boolean | undefined>;
const s = (v: unknown) => (v == null ? '' : String(v));

// คำอธิบายภาษาไทยของรหัสตอบกลับที่เจอบ่อย — ช่วยให้ผู้ใช้รู้ว่าต้องแก้อะไร
const HTTP_HINT: Record<number, string> = {
  400: 'ข้อมูลที่ส่งไม่ถูกต้อง (ตรวจปลายทาง/รูปแบบเบอร์)',
  401: 'Token ไม่ถูกต้องหรือหมดอายุ',
  403: 'Token ใช้ได้ แต่ไม่มีสิทธิ์ส่งหาปลายทางนี้',
  404: 'ไม่พบปลายทาง (ตรวจ URL / Chat ID / Phone Number ID)',
  405: 'URL ปลายทางไม่ถูกต้อง',
  429: 'ส่งถี่เกินไป ถูกจำกัดชั่วคราว',
};

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}) {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (e) {
    const msg = (e as Error).name === 'TimeoutError' ? 'หมดเวลารอ (15 วินาที)' : (e as Error).message;
    throw new Error(`เชื่อมต่อปลายทางไม่ได้: ${msg}`);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const hint = HTTP_HINT[res.status];
    throw new Error(`${hint ? `${hint} — ` : ''}HTTP ${res.status} ${text.slice(0, 180)}`);
  }
}

const SENDERS: Record<ChannelType, (cfg: Cfg, title: string, body: string, event: string) => Promise<void>> = {
  async telegram(cfg, title, body) {
    const token = s(cfg.botToken);
    if (!token || !s(cfg.chatId)) throw new Error('ยังไม่ได้ตั้งค่า Bot Token หรือ Chat ID');
    await postJson(`https://api.telegram.org/bot${token}/sendMessage`, {
      chat_id: s(cfg.chatId),
      text: `${title}\n\n${body}`,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    });
  },

  async discord(cfg, title, body) {
    const url = s(cfg.webhookUrl);
    if (!url) throw new Error('ยังไม่ได้ตั้งค่า Webhook URL');
    await postJson(url, { content: `**${title}**\n${body}`.slice(0, 1900) });
  },

  async email(cfg, title, body) {
    const host = s(cfg.host);
    const to = s(cfg.to);
    if (!host || !to) throw new Error('ยังไม่ได้ตั้งค่า SMTP Host หรือผู้รับ');
    const transport = nodemailer.createTransport({
      host,
      port: Number(cfg.port) || 587,
      secure: cfg.secure === true || cfg.secure === 'true',
      auth: s(cfg.user) ? { user: s(cfg.user), pass: s(cfg.pass) } : undefined,
      tls: { rejectUnauthorized: false }, // เมลเซิร์ฟเวอร์ภายในองค์กรมักใช้ cert ที่ออกเอง
    });
    await transport.sendMail({
      from: s(cfg.from) || s(cfg.user),
      to,
      subject: title,
      text: body,
      html: `<pre style="font-family:Segoe UI,Tahoma,sans-serif;font-size:14px">${body
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')}</pre>`,
    });
  },

  async line(cfg, title, body) {
    const token = s(cfg.accessToken);
    if (!token || !s(cfg.to)) throw new Error('ยังไม่ได้ตั้งค่า Access Token หรือผู้รับ');
    await postJson(
      'https://api.line.me/v2/bot/message/push',
      { to: s(cfg.to), messages: [{ type: 'text', text: `${title}\n\n${body}`.slice(0, 4900) }] },
      { Authorization: `Bearer ${token}` },
    );
  },

  async teams(cfg, title, body) {
    const url = s(cfg.webhookUrl);
    if (!url) throw new Error('ยังไม่ได้ตั้งค่า Webhook URL');
    const heading = s(cfg.title) || title;

    // ดูที่ชื่อโฮสต์เท่านั้น ไม่ใช่ทั้ง URL (path อาจมีคำนี้ปนแล้วเลือกรูปแบบผิด)
    let isLegacyConnector = false;
    try {
      isLegacyConnector = /(^|\.)webhook\.office\.com$/i.test(new URL(url).hostname);
    } catch {
      throw new Error('Webhook URL ไม่ถูกต้อง');
    }

    // URL แบบเก่า (Office 365 Connector) รับ MessageCard — Microsoft กำลังทยอยปิด
    if (isLegacyConnector) {
      await postJson(url, {
        '@type': 'MessageCard',
        '@context': 'https://schema.org/extensions',
        themeColor: '0078D4',
        summary: heading,
        title: heading,
        text: body.replace(/\n/g, '\n\n'), // MessageCard ต้องเว้นบรรทัดคู่จึงจะขึ้นบรรทัดใหม่
      });
      return;
    }

    // URL จาก Workflows (Power Automate) รับ Adaptive Card ในซองข้อความ
    // แยกเป็น TextBlock ทีละบรรทัด เพราะ \n เดี่ยวใน Adaptive Card ไม่ขึ้นบรรทัดใหม่
    const lines = body.split('\n').filter((l) => l.trim() !== '');
    await postJson(url, {
      type: 'message',
      attachments: [
        {
          contentType: 'application/vnd.microsoft.card.adaptive',
          contentUrl: null,
          content: {
            $schema: 'http://adaptivecards.io/schemas/adaptive-card.json',
            type: 'AdaptiveCard',
            version: '1.4',
            body: [
              { type: 'TextBlock', text: heading, weight: 'Bolder', size: 'Medium', wrap: true },
              ...lines.map((text) => ({ type: 'TextBlock', text, wrap: true, spacing: 'Small' })),
            ],
          },
        },
      ],
    });
  },

  async whatsapp(cfg, title, body) {
    const token = s(cfg.accessToken);
    const phoneId = s(cfg.phoneNumberId);
    const to = s(cfg.to).replace(/[^0-9]/g, '');
    if (!token || !phoneId || !to) throw new Error('ยังไม่ได้ตั้งค่า Access Token / Phone Number ID / เบอร์ผู้รับ');
    await postJson(
      `https://graph.facebook.com/v21.0/${phoneId}/messages`,
      { messaging_product: 'whatsapp', to, type: 'text', text: { preview_url: false, body: `${title}\n\n${body}`.slice(0, 4000) } },
      { Authorization: `Bearer ${token}` },
    );
  },

  async webhook(cfg, title, body, event) {
    const url = s(cfg.url);
    if (!url) throw new Error('ยังไม่ได้ตั้งค่า URL');
    let headers: Record<string, string> = {};
    if (s(cfg.headers)) {
      try {
        headers = JSON.parse(s(cfg.headers));
      } catch {
        throw new Error('Headers ไม่ใช่ JSON ที่ถูกต้อง');
      }
    }
    await postJson(url, { event, title, body, time: new Date().toISOString() }, headers);
  },
};

export async function sendToChannel(type: string, config: string, title: string, body: string, event: string) {
  const sender = SENDERS[type as ChannelType];
  if (!sender) throw new Error(`ไม่รู้จักช่องทาง: ${type}`);
  let cfg: Cfg = {};
  try {
    cfg = JSON.parse(config || '{}');
  } catch {
    throw new Error('การตั้งค่าช่องทางเสียหาย (ไม่ใช่ JSON)');
  }
  await sender(cfg, title, body, event);
}
