// ถอน Windows Service ของ SysCheck (ต้องรันด้วยสิทธิ์ผู้ดูแล)
const path = require('path');
const { Service } = require('node-windows');

const serverDir = path.join(__dirname, '..');

const svc = new Service({
  name: 'SysCheckServer',
  script: path.join(serverDir, 'src', 'index.ts'),
  workingDirectory: serverDir,
});

svc.on('uninstall', () => console.log('✅ ถอน Service "SysCheckServer" เรียบร้อย'));
svc.on('doesnotexist', () => console.log('ℹ️ ไม่พบ Service นี้ในระบบ'));
svc.on('error', (e) => console.error('เกิดข้อผิดพลาด:', e));

svc.uninstall();
