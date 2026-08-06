// เครื่องมือกลางสำหรับอ่านไฟล์ Excel — ใช้ร่วมกันทั้งทะเบียนทรัพย์สินและทะเบียนเบอร์โทร
import * as XLSX from 'xlsx';

export type Grid = unknown[][];

export type SheetInfo = {
  name: string;
  rows: number;
  /** แถวหัวตาราง (0-based) ถ้าหาเจอ */
  headerRowIndex: number;
  /** หัวคอลัมน์ที่อ่านได้ */
  header: string[];
  /** ใช้เป็นทะเบียนได้ไหม (เจอคอลัมน์ที่จำเป็นครบ) */
  usable: boolean;
};

export const cellText = (v: unknown): string => {
  if (v == null) return '';
  if (v instanceof Date) {
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return String(v).trim();
};

export function readWorkbook(data: ArrayBuffer) {
  return XLSX.read(data, { cellDates: true });
}

export function sheetGrid(wb: XLSX.WorkBook, name: string): Grid {
  return XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, blankrows: false, defval: '' });
}

/**
 * หาแถวหัวตารางในชีต — มองหาแถวที่มีคำสำคัญครบตามที่กำหนด
 * ค้นได้ลึกกว่าปกติ เพราะไฟล์บัญชีมักมีหัวกระดาษยาว
 */
export function findHeaderRow(grid: Grid, required: RegExp[], maxScan = 60): number {
  for (let r = 0; r < Math.min(grid.length, maxScan); r++) {
    const joined = (grid[r] ?? []).map((c) => cellText(c).replace(/\s+/g, '')).join('|');
    if (required.every((re) => re.test(joined))) return r;
  }
  return -1;
}

/** หาตำแหน่งคอลัมน์จากรูปแบบชื่อหัว (เอาอันแรกที่ตรง) */
export function findCol(header: string[], patterns: RegExp[]): number {
  for (const [i, h] of header.entries()) {
    const clean = h.replace(/\s+/g, '');
    if (!clean) continue;
    if (patterns.some((p) => p.test(clean))) return i;
  }
  return -1;
}

/**
 * สแกนทุกชีตในไฟล์ แล้วบอกว่าชีตไหนใช้เป็นทะเบียนได้บ้าง
 * (แก้ปัญหาไฟล์ที่มีหลายชีต และทะเบียนไม่ได้อยู่ชีตแรก)
 */
export function scanSheets(wb: XLSX.WorkBook, required: RegExp[]): SheetInfo[] {
  return wb.SheetNames.map((name) => {
    const grid = sheetGrid(wb, name);
    const headerRowIndex = findHeaderRow(grid, required);
    const header = headerRowIndex >= 0 ? (grid[headerRowIndex] ?? []).map(cellText) : [];
    return {
      name,
      rows: grid.length,
      headerRowIndex,
      header,
      usable: headerRowIndex >= 0,
    };
  });
}

/** ดึงค่าที่อยู่ถัดจากป้ายกำกับในหัวกระดาษ เช่น "พนักงาน | คุณสมชาย" */
export function labelValue(grid: Grid, label: RegExp, maxRow: number): string | null {
  for (let r = 0; r < Math.min(maxRow, grid.length); r++) {
    const row = grid[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      if (label.test(cellText(row[c]).replace(/\s+/g, ''))) {
        for (let k = c + 1; k < Math.min(c + 5, row.length); k++) {
          const v = cellText(row[k]);
          if (v) return v;
        }
      }
    }
  }
  return null;
}
