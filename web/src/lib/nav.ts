// เมนูทั้งหมด — key ต้องตรงกับ server/src/permissions.ts (MENU_KEYS)
export type NavItem = { key: string; label: string; icon: string; path: string; section: string };

export const NAV: NavItem[] = [
  { key: 'dashboard', label: 'แดชบอร์ด', icon: '📊', path: '/', section: 'ทั่วไป' },
  { key: 'tickets', label: 'งานแจ้งซ่อม', icon: '🛠️', path: '/tickets', section: 'ทั่วไป' },
  { key: 'checklist', label: 'เช็คลิสต์รายเดือน', icon: '🗓️', path: '/checklist/monthly', section: 'ทั่วไป' },
  { key: 'checklist_daily', label: 'เช็คลิสต์รายวัน / CCTV', icon: '📹', path: '/checklist/daily', section: 'ทั่วไป' },
  { key: 'incidents', label: 'บันทึกเหตุการณ์', icon: '📝', path: '/incidents', section: 'ทั่วไป' },
  { key: 'ma', label: 'ภาพรวม MA', icon: '🔔', path: '/ma', section: 'ทั่วไป' },
  { key: 'approve', label: 'อนุมัติรายงาน', icon: '✅', path: '/approve', section: 'ทั่วไป' },
  { key: 'kpi', label: 'KPI วัดผลไอที', icon: '🎯', path: '/kpi', section: 'ทั่วไป' },
  { key: 'pm', label: 'แผนซ่อมบำรุง (PM)', icon: '🔧', path: '/pm', section: 'ทั่วไป' },
  { key: 'projects', label: 'โปรเจกต์', icon: '📁', path: '/projects', section: 'ทั่วไป' },

  { key: 'devices', label: 'จัดการอุปกรณ์', icon: '💻', path: '/devices', section: 'ข้อมูลหลัก' },
  { key: 'assets', label: 'ทะเบียนทรัพย์สิน', icon: '📒', path: '/assets', section: 'ข้อมูลหลัก' },
  { key: 'phones', label: 'ทะเบียนเบอร์โทรศัพท์', icon: '📱', path: '/phones', section: 'ข้อมูลหลัก' },
  { key: 'ipusers', label: 'ทะเบียนไอพี (ผู้ใช้)', icon: '🧭', path: '/ip-users', section: 'ข้อมูลหลัก' },
  { key: 'masters', label: 'กลุ่ม / สถานะ / Vendor', icon: '🏷️', path: '/masters', section: 'ข้อมูลหลัก' },

  { key: 'notify', label: 'ตั้งค่าแจ้งเตือน', icon: '📣', path: '/notify', section: 'ระบบ' },
  { key: 'users', label: 'จัดการผู้ใช้งาน', icon: '👥', path: '/users', section: 'ระบบ' },
  { key: 'settings', label: 'ตั้งค่าระบบ', icon: '⚙️', path: '/settings', section: 'ระบบ' },
  { key: 'audit', label: 'Audit Log', icon: '🧾', path: '/audit', section: 'ระบบ' },
];

export const SECTIONS = ['ทั่วไป', 'ข้อมูลหลัก', 'ระบบ'];
