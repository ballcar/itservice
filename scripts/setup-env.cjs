// สร้าง server/.env โดยยืมค่าเชื่อมต่อ PostgreSQL จากโปรเจกต์ POS (เปลี่ยนชื่อฐานข้อมูลเป็น syscheck)
// รันครั้งเดียวตอนติดตั้ง:  node scripts/setup-env.cjs
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const root = path.resolve(__dirname, '..');
const target = path.join(root, 'server', '.env');
const posEnv = path.resolve(root, '..', 'POS', 'server', '.env');

if (fs.existsSync(target)) {
  console.log('มี server/.env อยู่แล้ว — ข้ามการสร้าง (ลบไฟล์ก่อนถ้าต้องการสร้างใหม่)');
  process.exit(0);
}

let dbUrl = null;
if (fs.existsSync(posEnv)) {
  const m = /^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m.exec(fs.readFileSync(posEnv, 'utf8'));
  if (m) {
    // เปลี่ยนเฉพาะชื่อฐานข้อมูลท้าย URL -> syscheck (เก็บ user/pass/host เดิม)
    dbUrl = m[1].replace(/\/[^/?]+(\?|$)/, '/syscheck$1');
    console.log('ยืมค่าเชื่อมต่อจาก POS/server/.env แล้ว (เปลี่ยนชื่อฐานข้อมูลเป็น syscheck)');
  }
}

if (!dbUrl) {
  dbUrl = 'postgresql://postgres:CHANGE_ME@localhost:5432/syscheck';
  console.log('⚠️  ไม่พบค่าเชื่อมต่อจาก POS — ใส่ค่าเริ่มต้นไว้ ต้องแก้รหัสผ่านใน server/.env เอง');
}

const content = `DATABASE_URL="${dbUrl}"
JWT_SECRET="${crypto.randomBytes(32).toString('hex')}"
PORT=4100
HOST=0.0.0.0
`;

fs.writeFileSync(target, content, 'utf8');
console.log('สร้าง server/.env เรียบร้อย');
