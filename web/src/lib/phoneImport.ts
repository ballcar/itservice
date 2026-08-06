// อ่านไฟล์ Excel ทะเบียนเบอร์โทรศัพท์ (Cell Phone Css Group.xlsx และไฟล์รูปแบบใกล้เคียง)
//
// ไฟล์จริงมีหัวคอลัมน์ที่ตั้งชื่อไม่ตรงความหมาย เช่น "ระบุ 13/05/2020" ที่จริงคือชื่อผู้ใช้ปัจจุบัน
// จึงรองรับทั้งการเดาอัตโนมัติ และให้ผู้ใช้เลือกคอลัมน์เองได้ในหน้าจอ
import { cellText, findCol, readWorkbook, scanSheets, sheetGrid, type SheetInfo } from './sheetUtil';

export type PhoneRow = {
  number: string;
  carrier: string | null;
  packageName: string | null;
  detail: string | null;
  monthlyFee: string | null;
  holderName: string | null;
  nickname: string | null;
  department: string | null;
  site: string | null;
  deviceType: string | null;
  statusText: string | null;
  note: string | null;
};

/** ชื่อฟิลด์ที่แมปได้ + คำที่ใช้เดาหัวคอลัมน์ */
export const PHONE_FIELDS: { key: keyof PhoneRow; label: string; patterns: RegExp[]; required?: boolean }[] = [
  { key: 'number', label: 'หมายเลขโทรศัพท์', patterns: [/หมายเลขโทรศัพท์/, /^เบอร์โทรศัพท์$/, /^เบอร์/, /^phone/i, /^number$/i], required: true },
  { key: 'holderName', label: 'ชื่อผู้ใช้ปัจจุบัน', patterns: [/^ระบุ/, /ชื่อผู้ใช้$/, /^ผู้ใช้งาน/, /^รายชื่อ$/, /^ชื่อ$/] },
  { key: 'department', label: 'แผนก / ฝ่าย', patterns: [/^แผนก$/, /^ฝ่าย$/, /department/i] },
  { key: 'carrier', label: 'ค่ายมือถือ', patterns: [/^เครือข่าย/, /^ค่ายมือถือ$/, /^ค่าย$/, /carrier/i] },
  { key: 'deviceType', label: 'ประเภทอุปกรณ์', patterns: [/^อุปกรณ์$/, /device/i] },
  { key: 'site', label: 'สาขา / สำนักงาน', patterns: [/^สาขา$/, /^สำนักงาน$/, /^office$/i, /^site$/i] },
  { key: 'detail', label: 'รายละเอียดโปรโมชั่น', patterns: [/^detail$/i, /^รายละเอียด/, /^โปรโมชั่น$/] },
  { key: 'monthlyFee', label: 'ค่ารายเดือน', patterns: [/^รายเดือน$/, /ค่ารายเดือน/, /^ราคา$/, /monthly/i] },
  { key: 'packageName', label: 'ชื่อแพ็กเกจ', patterns: [/^แพ็กเกจ/, /package/i] },
  { key: 'nickname', label: 'ชื่อเล่น', patterns: [/^ชื่อเล่น$/, /nickname/i] },
  { key: 'statusText', label: 'สถานะ / ยกเลิก', patterns: [/ยกเลิก/, /^สถานะ$/, /^แก้ไขHR$/, /status/i] },
  { key: 'note', label: 'หมายเหตุ', patterns: [/^หมายเหตุ$/, /^note$/i, /ชื่อผู้ใช้คนเก่า/] },
];

/** คอลัมน์ที่ต้องมีอย่างน้อยจึงจะถือว่าชีตนี้เป็นทะเบียนเบอร์โทร */
const REQUIRED = [/หมายเลขโทรศัพท์|เบอร์โทรศัพท์/];

export type PhoneParse = {
  sheets: SheetInfo[];
  sheetName: string;
  header: string[];
  headerRowIndex: number;
  /** ฟิลด์ -> ดัชนีคอลัมน์ (-1 = ไม่ได้ใช้) */
  mapping: Record<string, number>;
  rows: PhoneRow[];
  skipped: number;
};

export function scanPhoneWorkbook(data: ArrayBuffer) {
  const wb = readWorkbook(data);
  return { wb, sheets: scanSheets(wb, REQUIRED) };
}

/** เดาการแมปคอลัมน์จากหัวตาราง */
export function guessMapping(header: string[]): Record<string, number> {
  const m: Record<string, number> = {};
  for (const f of PHONE_FIELDS) m[f.key] = findCol(header, f.patterns);
  return m;
}

export function extractPhoneRows(
  wb: ReturnType<typeof readWorkbook>,
  sheetName: string,
  headerRowIndex: number,
  mapping: Record<string, number>,
): { rows: PhoneRow[]; skipped: number } {
  const grid = sheetGrid(wb, sheetName);
  const get = (row: unknown[], key: keyof PhoneRow): string | null => {
    const idx = mapping[key];
    if (idx == null || idx < 0) return null;
    return cellText(row[idx]) || null;
  };

  const rows: PhoneRow[] = [];
  let skipped = 0;

  for (let r = headerRowIndex + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const rawNumber = get(row, 'number');
    if (!rawNumber) continue;
    const digits = rawNumber.replace(/\D/g, '');
    if (digits.length < 9) {
      // แถวสรุป/หัวซ้ำ/ข้อความอื่น
      skipped++;
      continue;
    }
    rows.push({
      number: digits,
      carrier: get(row, 'carrier'),
      packageName: get(row, 'packageName'),
      detail: get(row, 'detail'),
      monthlyFee: get(row, 'monthlyFee'),
      holderName: get(row, 'holderName'),
      nickname: get(row, 'nickname'),
      department: get(row, 'department'),
      site: get(row, 'site'),
      deviceType: get(row, 'deviceType'),
      statusText: get(row, 'statusText'),
      note: get(row, 'note'),
    });
  }
  return { rows, skipped };
}
