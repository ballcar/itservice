// วันที่แบบไทย (พ.ศ.) — 31 ธ.ค. 68
export function thDate(v?: string | Date | null): string {
  if (!v) return '-';
  return new Date(v).toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: '2-digit' });
}

export function thDateTime(v?: string | Date | null): string {
  if (!v) return '-';
  return new Date(v).toLocaleString('th-TH', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// yyyy-mm-dd สำหรับ <input type=date>
export function isoDate(v?: string | Date | null): string {
  if (!v) return '';
  const d = new Date(v);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function isoDateTimeLocal(v?: string | Date | null): string {
  if (!v) return '';
  const d = new Date(v);
  return `${isoDate(d)}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function monthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function dateKey(d = new Date()): string {
  return `${monthKey(d)}-${String(d.getDate()).padStart(2, '0')}`;
}

const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return `${TH_MONTHS[m - 1]} ${y + 543}`;
}

export const TH_MONTH_OPTIONS = TH_MONTHS.map((name, i) => ({ value: i + 1, name }));

export function money(v?: number | null): string {
  if (v == null) return '-';
  return v.toLocaleString('th-TH', { maximumFractionDigits: 2 });
}

// ป้ายบอกว่าเหลืออีกกี่วัน / เกินมากี่วัน
export function daysLabel(days: number | null | undefined): string {
  if (days == null) return '-';
  if (days < 0) return `เกิน ${Math.abs(days)} วัน`;
  if (days === 0) return 'วันนี้';
  return `${days} วัน`;
}

export const SEVERITY_LABEL: Record<string, string> = {
  low: 'ต่ำ',
  medium: 'ปานกลาง',
  high: 'สูง',
  critical: 'วิกฤต',
};

export const INCIDENT_STATUS_LABEL: Record<string, string> = {
  open: 'เปิด',
  investigating: 'กำลังตรวจสอบ',
  resolved: 'แก้ไขแล้ว',
  closed: 'ปิด',
};

export const RUN_STATUS_LABEL: Record<string, string> = {
  draft: 'ร่าง',
  submitted: 'รออนุมัติ',
  approved: 'อนุมัติแล้ว',
  rejected: 'ตีกลับ',
};

export const PROJECT_STATUS_LABEL: Record<string, string> = {
  planning: 'วางแผน',
  running: 'กำลังทำ',
  hold: 'พักไว้',
  done: 'เสร็จแล้ว',
  cancelled: 'ยกเลิก',
};

export const FREQUENCY_LABEL: Record<string, string> = {
  monthly: 'ทุกเดือน',
  quarterly: 'ทุก 3 เดือน',
  halfyear: 'ทุก 6 เดือน',
  yearly: 'ทุกปี',
};
