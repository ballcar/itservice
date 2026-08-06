// อ่านไฟล์ Excel ทะเบียนทรัพย์สินของฝ่ายบัญชี
// รูปแบบไฟล์: มีหัวกระดาษ (ชื่อบริษัท / พนักงาน / ฝ่าย / ที่ตั้ง) แล้วค่อยเป็นตาราง
// คอลัมน์ตาราง: ที่ | A/C CODE | รหัสทรัพย์สิน | ชื่อทรัพย์สิน | วันที่ซื้อ | ราคาซื้อ | หมายเหตุ
import * as XLSX from 'xlsx';

export type ImportRow = {
  assetCode: string;
  acCode: string | null;
  name: string;
  purchaseDate: string | null;
  price: string | null;
  note: string | null;
};

export type ParsedSheet = {
  ownerName: string | null;
  department: string | null;
  site: string | null;
  rows: ImportRow[];
  headerRowIndex: number;
  skippedRows: number;
  sheetName: string;
  /** ชีตอื่นในไฟล์ที่ใช้เป็นทะเบียนได้เหมือนกัน (ให้ผู้ใช้เลือกสลับได้) */
  usableSheets: string[];
};

const cell = (v: unknown): string => {
  if (v == null) return '';
  if (v instanceof Date) {
    // Excel เก็บเป็นวันที่จริง -> ส่งเป็น ISO ให้เซิร์ฟเวอร์แปลงต่อ
    return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  }
  return String(v).trim();
};

// หาคอลัมน์จากชื่อหัวตาราง (ยืดหยุ่นกับช่องว่าง/ตัวพิมพ์)
function findCol(header: string[], patterns: RegExp[]): number {
  for (const [i, h] of header.entries()) {
    const clean = h.replace(/\s+/g, '');
    if (patterns.some((p) => p.test(clean))) return i;
  }
  return -1;
}

// ดึงค่าที่อยู่ถัดจากป้ายกำกับในหัวกระดาษ เช่น "พนักงาน | คุณสมชาย ใจดี"
function labelValue(rows: unknown[][], label: RegExp, maxRow: number): string | null {
  for (let r = 0; r < maxRow; r++) {
    const row = rows[r] ?? [];
    for (let c = 0; c < row.length; c++) {
      if (label.test(cell(row[c]).replace(/\s+/g, ''))) {
        // มองไปทางขวาจนเจอค่าที่ไม่ว่าง
        for (let k = c + 1; k < Math.min(c + 5, row.length); k++) {
          const v = cell(row[k]);
          if (v) return v;
        }
      }
    }
  }
  return null;
}

/** เดาชื่อพนักงานจากชื่อไฟล์ เช่น "1.คุณสมชาย ใจดี.xlsx" */
export function ownerFromFileName(fileName: string): string | null {
  const base = fileName.replace(/\.(xlsx|xls|csv)$/i, '').replace(/^\s*\d+[.\-_)\s]*/, '').trim();
  return base || null;
}

/** หาแถวหัวตารางในชีตหนึ่ง (คืน -1 ถ้าไม่เจอ) */
function findAssetHeader(grid: unknown[][]): number {
  for (let r = 0; r < Math.min(grid.length, 60); r++) {
    const joined = (grid[r] ?? []).map((c) => cell(c).replace(/\s+/g, '')).join('|');
    if (/รหัสทรัพย์สิน/.test(joined) && /ชื่อทรัพย์สิน/.test(joined)) return r;
  }
  return -1;
}

export function parseAssetWorkbook(data: ArrayBuffer, fileName: string, preferSheet?: string): ParsedSheet {
  const wb = XLSX.read(data, { cellDates: true });

  // ไล่หาทุกชีต ไม่ใช่แค่ชีตแรก (ไฟล์บัญชีมักมีหลายชีต และทะเบียนไม่ได้อยู่ชีตแรกเสมอ)
  const candidates = wb.SheetNames.map((name) => {
    const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, blankrows: false, defval: '' });
    return { name, grid, headerRowIndex: findAssetHeader(grid) };
  });
  const usable = candidates.filter((c) => c.headerRowIndex >= 0);

  if (usable.length === 0) {
    throw new Error(
      `ไม่พบทะเบียนทรัพย์สินในไฟล์นี้ — ต้องมีคอลัมน์ "รหัสทรัพย์สิน" และ "ชื่อทรัพย์สิน"\n` +
        `ไฟล์นี้มี ${wb.SheetNames.length} ชีต: ${wb.SheetNames.join(', ')}`,
    );
  }

  const chosen = (preferSheet && usable.find((c) => c.name === preferSheet)) || usable[0];
  const { name: sheetName, grid, headerRowIndex } = chosen;

  const header = (grid[headerRowIndex] ?? []).map((c) => cell(c));
  const colAc = findCol(header, [/^A\/?C.?CODE$/i, /รหัสบัญชี/]);
  const colCode = findCol(header, [/รหัสทรัพย์สิน/]);
  const colName = findCol(header, [/ชื่อทรัพย์สิน/]);
  const colDate = findCol(header, [/วันที่ซื้อ/, /วันที่ได้มา/]);
  const colPrice = findCol(header, [/ราคาซื้อ/, /ราคา$/, /มูลค่า/]);
  const colNote = findCol(header, [/หมายเหตุ/]);

  if (colCode === -1 || colName === -1) throw new Error('ไม่พบคอลัมน์รหัสทรัพย์สินหรือชื่อทรัพย์สิน');

  const rows: ImportRow[] = [];
  let skippedRows = 0;

  for (let r = headerRowIndex + 1; r < grid.length; r++) {
    const row = grid[r] ?? [];
    const assetCode = cell(row[colCode]);
    const name = cell(row[colName]);
    if (!assetCode && !name) continue; // แถวว่าง
    if (!assetCode || !name) {
      skippedRows++;
      continue;
    }
    // ข้ามแถวที่เป็นหัวตารางซ้ำ (ไฟล์หลายหน้า)
    if (/รหัสทรัพย์สิน/.test(assetCode)) continue;

    rows.push({
      assetCode,
      acCode: colAc >= 0 ? cell(row[colAc]) || null : null,
      name,
      purchaseDate: colDate >= 0 ? cell(row[colDate]) || null : null,
      price: colPrice >= 0 ? cell(row[colPrice]) || null : null,
      note: colNote >= 0 ? cell(row[colNote]) || null : null,
    });
  }

  return {
    ownerName: labelValue(grid, /^พนักงาน/, headerRowIndex) ?? ownerFromFileName(fileName),
    department: labelValue(grid, /^ฝ่าย/, headerRowIndex),
    site: labelValue(grid, /^ที่ตั้ง/, headerRowIndex),
    rows,
    headerRowIndex,
    skippedRows,
    sheetName,
    usableSheets: usable.map((c) => c.name),
  };
}
