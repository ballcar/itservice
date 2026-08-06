// ธีมสีของระบบ — เก็บที่เซิร์ฟเวอร์ (Setting: themeColor) ตั้งครั้งเดียวทุกคนเห็นเหมือนกัน
// เลือกสีหลักสีเดียว แล้วคำนวณสีเมนู/hover/ตัวอักษรให้อัตโนมัติ

export const DEFAULT_THEME = '#c62828';

/* ---------- แปลงสี ---------- */

function hexToRgb(hex: string): [number, number, number] {
  const m = hex.replace('#', '');
  const full = m.length === 3 ? m.split('').map((c) => c + c).join('') : m;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) / 6;
  else if (max === g) h = ((b - r) / d + 2) / 6;
  else h = ((r - g) / d + 4) / 6;
  return [h * 360, s * 100, l * 100];
}

export function hslToHex(h: number, s: number, l: number): string {
  s /= 100; l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => {
    const c = l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
    return Math.round(255 * c).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** ความสว่างที่ตามนุษย์รับรู้ (0-1) — ใช้เลือกว่าตัวอักษรบนสีนี้ควรขาวหรือดำ */
function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const DARK_FG = '#1f2937';
const LIGHT_FG = '#ffffff';

/** อัตราส่วนความต่างของสองสี (มาตรฐาน WCAG: ตัวอักษรปกติควร >= 4.5) */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * ตัวอักษรบนพื้นสีนี้ควรเป็นขาวหรือดำ
 * เทียบ contrast จริงทั้งสองแบบแล้วเลือกอันที่อ่านง่ายกว่า
 * (ใช้เกณฑ์ความสว่างเฉยๆ ไม่พอ เช่นสีส้มสว่างปานกลาง ตัวอักษรขาวจะ contrast แค่ ~2)
 */
export function readableOn(hex: string): string {
  return contrastRatio(hex, LIGHT_FG) >= contrastRatio(hex, DARK_FG) ? LIGHT_FG : DARK_FG;
}

export function isValidHex(v: string): boolean {
  return /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v.trim());
}

/**
 * ใช้ธีมกับทั้งระบบ — คำนวณสีเมนู / hover / ตัวอักษร จากสีหลักที่เลือก
 *
 * แถบเมนูจะ "อ่อนตาม" สีที่เลือก (เลือกฟ้าอ่อน เมนูก็ฟ้าอ่อน) แล้วสลับสีตัวอักษร
 * เป็นดำ/ขาวอัตโนมัติตาม contrast จริง จึงอ่านออกเสมอไม่ว่าเลือกสีไหน
 */
export function applyTheme(color?: string | null) {
  const c = color && isValidHex(color) ? color.trim() : DEFAULT_THEME;
  const [h, s, l] = rgbToHsl(...hexToRgb(c));
  const root = document.documentElement;
  const dark = root.getAttribute('data-theme') === 'dark';

  // เมนูข้าง: เข้มกว่าสีหลักเล็กน้อยเพื่อให้แยกจากพื้นหลัง แต่ยังคงโทนเดิม
  // โหมดมืดกดให้เข้มลงอีกเพื่อไม่ให้แสบตา
  const sideL = dark ? Math.min(Math.max(l - 24, 8), 30) : Math.min(Math.max(l - 10, 10), 88);
  const sidebar = hslToHex(h, Math.min(s, 70), sideL);
  const sidebarFg = readableOn(sidebar);
  // hover: ขยับสว่างขึ้นถ้าเมนูเข้ม / ขยับเข้มลงถ้าเมนูอ่อน
  const hoverL = sidebarFg === LIGHT_FG ? Math.min(sideL + 9, 92) : Math.max(sideL - 9, 6);

  root.style.setProperty('--primary', c);
  root.style.setProperty('--primary-dark', hslToHex(h, s, Math.max(10, l - 10)));
  root.style.setProperty('--primary-fg', readableOn(c));
  root.style.setProperty('--sidebar', sidebar);
  root.style.setProperty('--sidebar-fg', sidebarFg);
  root.style.setProperty('--sidebar-hover', hslToHex(h, Math.min(s, 70), hoverL));
  root.style.setProperty('--sidebar-active', hslToHex(h, Math.min(s + 12, 92), sidebarFg === LIGHT_FG ? 62 : 38));
  // ตัวอักษรจางบนเมนู (หัวข้อกลุ่ม/เลขเวอร์ชัน) — ใช้สีตัวอักษรเดิมแบบโปร่ง จะได้เข้ากับพื้นเสมอ
  root.style.setProperty('--sidebar-muted', sidebarFg === LIGHT_FG ? 'rgba(255,255,255,.55)' : 'rgba(0,0,0,.5)');
  root.style.setProperty('--sidebar-line', sidebarFg === LIGHT_FG ? 'rgba(255,255,255,.12)' : 'rgba(0,0,0,.12)');
  root.style.setProperty('--login-from', hslToHex(h, Math.min(s, 70), Math.max(l - 22, 8)));
}

/* ---------- โหมดสว่าง / มืด ---------- */

export type ColorMode = 'light' | 'dark' | 'system';
const MODE_KEY = 'syscheck.mode';

export function getMode(): ColorMode {
  const v = localStorage.getItem(MODE_KEY);
  return v === 'light' || v === 'dark' || v === 'system' ? v : 'system';
}

export function setMode(mode: ColorMode) {
  localStorage.setItem(MODE_KEY, mode);
  applyMode(mode);
}

/** เขียน data-theme ที่ <html> แล้วคำนวณสีธีมใหม่ (เพราะสีเมนูขึ้นกับโหมดด้วย) */
export function applyMode(mode: ColorMode = getMode(), themeColor?: string | null) {
  const dark = mode === 'dark' || (mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  applyTheme(themeColor ?? currentThemeColor);
}

// จำสีธีมล่าสุดไว้ เพื่อคำนวณใหม่ตอนสลับโหมด
let currentThemeColor: string | null = null;
export function rememberThemeColor(c: string | null) {
  currentThemeColor = c;
}

/** ติดตามการเปลี่ยนโหมดของเครื่อง (ใช้เมื่อเลือก "ตามระบบ") */
export function watchSystemMode() {
  const mq = window.matchMedia('(prefers-color-scheme: dark)');
  const handler = () => { if (getMode() === 'system') applyMode('system'); };
  mq.addEventListener('change', handler);
  return () => mq.removeEventListener('change', handler);
}

/* ---------- สีสำเร็จรูป ---------- */

export const THEME_PRESETS: { name: string; color: string }[] = [
  { name: 'แดง', color: '#c62828' },
  { name: 'น้ำเงินเข้ม', color: '#1e3a8a' },
  { name: 'ฟ้า', color: '#1d6fb8' },
  { name: 'เขียว', color: '#1f7a4d' },
  { name: 'ม่วง', color: '#6d28d9' },
  { name: 'ส้ม', color: '#e8741a' },
  { name: 'ชมพู', color: '#c2185b' },
  { name: 'เทาดำ', color: '#374151' },
];

/** จานสีแบบตาราง คล้ายหน้าต่างเลือกสีมาตรฐาน */
export function buildPalette(): { grays: string[]; rows: string[][] } {
  const hues = [0, 20, 40, 55, 90, 140, 165, 190, 210, 230, 270, 300, 330];
  const lights = [72, 58, 45, 34, 24]; // อ่อน -> เข้ม
  const grays = [95, 82, 68, 55, 42, 30, 18, 5].map((l) => hslToHex(0, 0, l));
  const rows = lights.map((l) => hues.map((hh) => hslToHex(hh, 68, l)));
  return { grays, rows };
}
