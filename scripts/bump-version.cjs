// เพิ่มเวอร์ชันแอปทีละ 1 ที่ตำแหน่ง patch
// กติกา: 1.0.1 -> 1.0.2 -> ... -> 1.0.99 -> 1.1.0 -> 1.1.1 -> ... -> 1.99.99 -> 2.0.0
// เก็บเวอร์ชันจริงไว้ที่ web/package.json (ที่เดียว) แล้วฉีดเข้าหน้าจอตอน build
const fs = require('fs');
const path = require('path');

const pkgPath = path.resolve(__dirname, '..', 'web', 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));

const [major, minor, patch] = String(pkg.version).split('.').map(Number);
if ([major, minor, patch].some((n) => !Number.isFinite(n))) {
  console.error(`เวอร์ชันเดิมไม่ถูกต้อง: ${pkg.version}`);
  process.exit(1);
}

let next;
if (patch >= 99) {
  next = minor >= 99 ? [major + 1, 0, 0] : [major, minor + 1, 0];
} else {
  next = [major, minor, patch + 1];
}

const version = next.join('.');
pkg.version = version;
fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n', 'utf8');
console.log(`เวอร์ชัน: ${major}.${minor}.${patch} -> ${version}`);
