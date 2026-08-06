// ติดตั้ง SysCheck เป็น Windows Service ให้รันอัตโนมัติตอนเปิดเครื่อง
// ต้องรันด้วยสิทธิ์ผู้ดูแล (Administrator)
const path = require('path');
const fs = require('fs');
const { Service } = require('node-windows');

const serverDir = path.join(__dirname, '..');
const webDist = path.resolve(serverDir, '..', 'web', 'dist');

// เตือนถ้ายังไม่ได้ build หน้าเว็บ — service จะเสิร์ฟแต่ API ไม่มีหน้าจอ
if (!fs.existsSync(path.join(webDist, 'index.html'))) {
  console.error('❌ ยังไม่ได้ build หน้าเว็บ');
  console.error('   ให้รัน "npm run build:web" ที่โฟลเดอร์หลักก่อน แล้วค่อยติดตั้ง service');
  process.exit(1);
}

const svc = new Service({
  name: 'SysCheckServer',
  description: 'SysCheck - ระบบบันทึกสถานะไอที + แจ้งเตือน (API + หน้าเว็บ พอร์ต 4100)',
  // รันไฟล์ TypeScript ผ่าน tsx โดยใช้ NODE_OPTIONS
  script: path.join(serverDir, 'src', 'index.ts'),
  workingDirectory: serverDir,
  // ให้ service รีสตาร์ทเองถ้าล่ม
  maxRestarts: 5,
  env: [
    { name: 'NODE_OPTIONS', value: '--import tsx' },
    { name: 'PATH', value: process.env.PATH },
  ],
});

svc.on('install', () => {
  console.log('✅ ติดตั้ง Service "SysCheckServer" สำเร็จ - กำลังเริ่มทำงาน...');
  svc.start();
});
svc.on('alreadyinstalled', () => {
  console.log('ℹ️ มี Service นี้อยู่แล้ว (ถ้าต้องการติดตั้งใหม่ ให้รัน npm run service:uninstall ก่อน)');
});
svc.on('start', () => {
  console.log('🚀 SysCheck เริ่มทำงานแล้ว - เปิดเองทุกครั้งที่เปิดเครื่อง');
  console.log('   เปิดใช้งานที่ http://localhost:4100');
});
svc.on('error', (e) => console.error('เกิดข้อผิดพลาด:', e));

svc.install();
