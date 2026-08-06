// สิทธิ์การเข้าถึงเมนูรายผู้ใช้ - key ตรงกับเมนูฝั่งหน้าจอ (web/src/App.tsx NAV)
export const MENU_KEYS = [
  'dashboard', // แดชบอร์ด
  'tickets', // งานแจ้งซ่อม
  'checklist', // เช็คลิสต์รายเดือน
  'checklist_daily', // เช็คลิสต์รายวัน CCTV
  'incidents', // บันทึกเหตุการณ์
  'ma', // ภาพรวม MA
  'approve', // อนุมัติรายงาน
  'kpi', // KPI วัดผลไอที
  'pm', // แผนซ่อมบำรุง
  'projects', // โปรเจกต์
  'devices', // จัดการอุปกรณ์
  'assets', // ทะเบียนทรัพย์สิน
  'phones', // ทะเบียนเบอร์โทรศัพท์ / ซิม
  'ipusers', // ทะเบียนไอพี -> พนักงาน
  'masters', // จัดการกลุ่ม/สถานะ/Vendor/แผนก
  'notify', // ตั้งค่าแจ้งเตือน
  'users', // จัดการผู้ใช้งาน
  'settings', // ตั้งค่าระบบ
  'audit', // Audit Log
] as const;

export type MenuKey = (typeof MENU_KEYS)[number];

// เมนูเริ่มต้นของเจ้าหน้าที่ทั่วไป เมื่อยังไม่ได้กำหนดสิทธิ์รายคน
export const DEFAULT_STAFF: MenuKey[] = [
  'dashboard',
  'tickets',
  'checklist',
  'checklist_daily',
  'incidents',
  'ma',
  'pm',
  'projects',
  'devices',
  'assets',
  'phones',
];

// คำนวณสิทธิ์ที่ใช้จริง: admin = ทุกเมนู, คนอื่น = ที่กำหนดไว้ (หรือค่าเริ่มต้น)
export function effectivePermissions(role: string, permissions: string | null): MenuKey[] {
  if (role === 'admin') return [...MENU_KEYS];
  if (!permissions) return [...DEFAULT_STAFF];
  try {
    const arr = JSON.parse(permissions);
    if (Array.isArray(arr)) {
      return arr.filter((k): k is MenuKey => (MENU_KEYS as readonly string[]).includes(k));
    }
  } catch {
    /* ค่าเสีย -> ใช้ค่าเริ่มต้น */
  }
  return [...DEFAULT_STAFF];
}
