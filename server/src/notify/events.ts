// รายการเหตุการณ์ที่แจ้งเตือนได้ทั้งหมด — เพิ่มเหตุการณ์ใหม่ที่นี่ที่เดียว
// หน้าจอตั้งค่าแจ้งเตือนอ่านรายการนี้ไปสร้าง dropdown ให้อัตโนมัติ

export type EventDef = {
  key: string;
  label: string;
  group: string;
  /** รองรับ "เตือนล่วงหน้า X วัน" ไหม */
  supportsLead?: boolean;
  /** ตัวแปรที่ใช้ในเทมเพลตข้อความได้ */
  vars: string[];
  /** ข้อความเริ่มต้น */
  defaultTemplate: string;
};

export const EVENTS: EventDef[] = [
  {
    key: 'auth.login',
    label: 'มีผู้ใช้เข้าสู่ระบบ',
    group: 'ความปลอดภัย',
    vars: ['user', 'username', 'ip', 'time'],
    defaultTemplate: '🔐 เข้าสู่ระบบ\nผู้ใช้: {{user}} ({{username}})\nIP: {{ip}}\nเวลา: {{time}}',
  },
  {
    key: 'auth.login_failed',
    label: 'เข้าสู่ระบบไม่สำเร็จ',
    group: 'ความปลอดภัย',
    vars: ['username', 'ip', 'time'],
    defaultTemplate: '⚠️ เข้าสู่ระบบไม่สำเร็จ\nชื่อผู้ใช้: {{username}}\nIP: {{ip}}\nเวลา: {{time}}',
  },
  {
    key: 'ma.expiring',
    label: 'สัญญา MA ใกล้หมดอายุ',
    group: 'สัญญา MA',
    supportsLead: true,
    vars: ['device', 'assetId', 'endDate', 'days', 'vendor'],
    defaultTemplate:
      '📅 MA ใกล้หมดอายุ\nอุปกรณ์: {{device}} ({{assetId}})\nหมดอายุ: {{endDate}}\nเหลืออีก: {{days}} วัน\nVendor: {{vendor}}',
  },
  {
    key: 'ma.expired',
    label: 'สัญญา MA หมดอายุแล้ว',
    group: 'สัญญา MA',
    vars: ['device', 'assetId', 'endDate', 'days', 'vendor'],
    defaultTemplate:
      '🔴 MA หมดอายุแล้ว\nอุปกรณ์: {{device}} ({{assetId}})\nหมดอายุเมื่อ: {{endDate}} ({{days}} วันที่แล้ว)\nVendor: {{vendor}}',
  },
  {
    key: 'device.status_changed',
    label: 'อุปกรณ์เปลี่ยนสถานะ',
    group: 'อุปกรณ์',
    vars: ['device', 'assetId', 'from', 'to', 'user'],
    defaultTemplate: '🔄 เปลี่ยนสถานะอุปกรณ์\n{{device}} ({{assetId}})\n{{from}} → {{to}}\nโดย: {{user}}',
  },
  {
    key: 'incident.created',
    label: 'มีเหตุการณ์ใหม่',
    group: 'เหตุการณ์',
    vars: ['title', 'device', 'severity', 'category', 'user', 'detail'],
    defaultTemplate:
      '🚨 เหตุการณ์ใหม่ [{{severity}}]\n{{title}}\nอุปกรณ์: {{device}}\nประเภท: {{category}}\nแจ้งโดย: {{user}}\n{{detail}}',
  },
  {
    key: 'incident.resolved',
    label: 'เหตุการณ์ถูกแก้ไขแล้ว',
    group: 'เหตุการณ์',
    vars: ['title', 'device', 'resolution', 'user'],
    defaultTemplate: '✅ แก้ไขเหตุการณ์แล้ว\n{{title}}\nอุปกรณ์: {{device}}\nวิธีแก้: {{resolution}}',
  },
  {
    key: 'checklist.submitted',
    label: 'ส่งเช็คลิสต์รออนุมัติ',
    group: 'เช็คลิสต์',
    vars: ['template', 'periodKey', 'user', 'failCount'],
    defaultTemplate: '📋 ส่งรายงานรออนุมัติ\n{{template}} ({{periodKey}})\nโดย: {{user}}\nรายการไม่ผ่าน: {{failCount}}',
  },
  {
    key: 'checklist.failed_item',
    label: 'เช็คลิสต์มีรายการไม่ผ่าน',
    group: 'เช็คลิสต์',
    vars: ['template', 'periodKey', 'items', 'user'],
    defaultTemplate: '❌ พบรายการไม่ผ่าน\n{{template}} ({{periodKey}})\n{{items}}\nผู้บันทึก: {{user}}',
  },
  {
    key: 'checklist.missing',
    label: 'ยังไม่ได้บันทึกเช็คลิสต์ประจำวัน',
    group: 'เช็คลิสต์',
    vars: ['template', 'periodKey'],
    defaultTemplate: '⏰ ยังไม่ได้บันทึกเช็คลิสต์\n{{template}} ประจำ {{periodKey}}',
  },
  {
    key: 'checklist.approved',
    label: 'รายงานได้รับการอนุมัติ',
    group: 'เช็คลิสต์',
    vars: ['template', 'periodKey', 'approver'],
    defaultTemplate: '✅ อนุมัติรายงานแล้ว\n{{template}} ({{periodKey}})\nโดย: {{approver}}',
  },
  {
    key: 'pm.due',
    label: 'ถึงกำหนดงานซ่อมบำรุง (PM)',
    group: 'ซ่อมบำรุง',
    supportsLead: true,
    vars: ['title', 'device', 'nextDue', 'days', 'assignee'],
    defaultTemplate: '🔧 ถึงกำหนด PM\n{{title}}\nอุปกรณ์: {{device}}\nกำหนด: {{nextDue}} (อีก {{days}} วัน)\nผู้รับผิดชอบ: {{assignee}}',
  },
  {
    key: 'kpi.failed',
    label: 'KPI ไม่ผ่านเกณฑ์',
    group: 'KPI',
    vars: ['metric', 'periodKey', 'value', 'target'],
    defaultTemplate: '📉 KPI ไม่ผ่านเกณฑ์\n{{metric}} ({{periodKey}})\nผลจริง: {{value}} / เป้า: {{target}}',
  },
  {
    key: 'project.due',
    label: 'โปรเจกต์ใกล้ถึงกำหนด',
    group: 'โปรเจกต์',
    supportsLead: true,
    vars: ['name', 'dueDate', 'days', 'progress', 'owner'],
    defaultTemplate: '📁 โปรเจกต์ใกล้ครบกำหนด\n{{name}}\nกำหนด: {{dueDate}} (อีก {{days}} วัน)\nคืบหน้า: {{progress}}%',
  },
  {
    key: 'ticket.created',
    label: 'มีใบแจ้งซ่อมใหม่',
    group: 'แจ้งซ่อม',
    vars: ['ticketNo', 'reporter', 'department', 'phone', 'ip', 'via', 'category', 'detail', 'priority'],
    defaultTemplate:
      '🛠️ แจ้งซ่อมใหม่ {{ticketNo}}\n' +
      'ผู้แจ้ง: {{reporter}} · {{department}}\n' +
      'ติดต่อ: ต่อ {{phone}} · เครื่อง {{ip}}\n' +
      '{{via}}\n' +
      'เรื่อง: {{category}}\n' +
      'ความเร่งด่วน: {{priority}}\n' +
      'อาการ: {{detail}}',
  },
  {
    key: 'ticket.accepted',
    label: 'มีคนรับเรื่องแจ้งซ่อม',
    group: 'แจ้งซ่อม',
    vars: ['ticketNo', 'reporter', 'department', 'staff', 'category', 'waited'],
    defaultTemplate:
      '👷 รับเรื่องแล้ว {{ticketNo}}\n' +
      'ผู้แจ้ง: {{reporter}} · {{department}}\n' +
      'เรื่อง: {{category}}\n' +
      'ผู้รับเรื่อง: {{staff}}\n' +
      'รอมา: {{waited}}',
  },
  {
    key: 'ticket.closed',
    label: 'ปิดงานแจ้งซ่อม',
    group: 'แจ้งซ่อม',
    vars: ['ticketNo', 'reporter', 'department', 'staff', 'category', 'resolution', 'usedTime'],
    defaultTemplate:
      '✅ ปิดงานแล้ว {{ticketNo}}\n' +
      'ผู้แจ้ง: {{reporter}} · {{department}}\n' +
      'เรื่อง: {{category}}\n' +
      'ผู้แก้ไข: {{staff}}\n' +
      'วิธีแก้: {{resolution}}\n' +
      'ใช้เวลา: {{usedTime}}',
  },
  {
    key: 'phone.promo_expiring',
    label: 'โปรโมชั่นเบอร์โทรใกล้หมด',
    group: 'เบอร์โทรศัพท์',
    supportsLead: true,
    vars: ['number', 'holder', 'department', 'carrier', 'packageName', 'promoEndDate', 'days', 'monthlyFee'],
    defaultTemplate:
      '📱 โปรใกล้หมดอายุ\nเบอร์: {{number}}\nผู้ใช้: {{holder}} ({{department}})\nแพ็กเกจ: {{packageName}}\nหมดโปร: {{promoEndDate}} (อีก {{days}} วัน)\nค่ารายเดือน: {{monthlyFee}} บาท',
  },
  {
    key: 'reminder',
    label: 'เตือนความจำ / นัดหมาย',
    group: 'เตือนความจำ',
    vars: ['title', 'detail', 'remindAt'],
    defaultTemplate: '🔔 {{title}}\n{{detail}}\nเวลา: {{remindAt}}',
  },
];

export const EVENT_MAP = new Map(EVENTS.map((e) => [e.key, e]));

// แทนค่าตัวแปร {{x}} ในเทมเพลต
// บรรทัดที่แทนค่าแล้วเหลือแต่ "-" (ตัวแปรว่างล้วน) จะถูกตัดทิ้ง
// เช่นเทมเพลตแจ้งซ่อมมีบรรทัด {{via}} ที่ใช้เฉพาะตอนยืมเครื่องคนอื่นแจ้ง
export function render(template: string, vars: Record<string, string | number | null | undefined>): string {
  return template
    .replace(/\{\{(\w+)\}\}/g, (_m, k: string) => {
      const v = vars[k];
      return v == null || v === '' ? '-' : String(v);
    })
    .split('\n')
    .filter((line) => line.trim() !== '-')
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
