import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

// วันที่แบบ "อีก n วันจากวันนี้" — ให้ข้อมูลตัวอย่างมีทั้งหมดอายุแล้วและใกล้หมด
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000);

async function main() {
  console.log('กำลังใส่ข้อมูลตัวอย่าง...');

  // ---------- ผู้ใช้ ----------
  const hash = await bcrypt.hash('1234', 10);
  const admin = await prisma.user.upsert({
    where: { username: 'admin' },
    update: {},
    create: { username: 'admin', name: 'ผู้ดูแลระบบ', role: 'admin', passwordHash: hash, email: 'it@company.local' },
  });
  await prisma.user.upsert({
    where: { username: 'it01' },
    update: {},
    create: { username: 'it01', name: 'เจ้าหน้าที่ไอที 1', role: 'staff', passwordHash: hash },
  });
  await prisma.user.upsert({
    where: { username: 'manager' },
    update: {},
    create: {
      username: 'manager',
      name: 'ผู้จัดการฝ่ายไอที',
      role: 'manager',
      passwordHash: hash,
      permissions: JSON.stringify(['dashboard', 'checklist', 'approve', 'ma', 'kpi', 'pm', 'projects', 'devices', 'incidents']),
    },
  });

  // ---------- ข้อมูลหลัก ----------
  const mkGroup = (name: string, color: string, sort: number) =>
    prisma.deviceGroup.upsert({ where: { name }, update: {}, create: { name, color, sort } });
  const [gPhysical, gFirewall, gComputer, gSwitch, gDr, gAp] = await Promise.all([
    mkGroup('Physical', '#3b82f6', 1),
    mkGroup('Firewall', '#06b6d4', 2),
    mkGroup('Computer', '#22c55e', 3),
    mkGroup('Switch', '#f59e0b', 4),
    mkGroup('DR-Site', '#ef4444', 5),
    mkGroup('Access Point', '#8b5cf6', 6),
  ]);

  const mkStatus = (name: string, color: string, isProblem: boolean, sort: number) =>
    prisma.deviceStatus.upsert({ where: { name }, update: {}, create: { name, color, isProblem, sort } });
  const [stOk, stRepair, stBroken] = await Promise.all([
    mkStatus('ปกติ', '#22c55e', false, 1),
    mkStatus('กำลังดำเนินการซ่อม', '#f59e0b', true, 2),
    mkStatus('เสีย', '#ef4444', true, 3),
  ]);

  const mkVendor = (name: string, phone?: string) =>
    prisma.vendor.upsert({ where: { name }, update: {}, create: { name, phone } });
  const [vOptimize, vAddin, vHostFire, vAmericana] = await Promise.all([
    mkVendor('Optimize', '02-111-2222'),
    mkVendor('Addin', '02-333-4444'),
    mkVendor('HostFire', '02-555-6666'),
    mkVendor('Americana', '02-777-8888'),
  ]);

  const mkDept = (name: string) => prisma.department.upsert({ where: { name }, update: {}, create: { name } });
  const [dIt] = await Promise.all([mkDept('ฝ่ายไอที'), mkDept('ฝ่ายผลิต'), mkDept('ฝ่ายบัญชี')]);

  // ---------- อุปกรณ์ ----------
  const devices = [
    { assetId: 'NET-003', name: 'Core Switch', model: 'Cisco C9300', type: 'CoreSwitch', ip: '10.10.0.2', mac: '00:00:5E:00:53:03', site: 'สำนักงานใหญ่', location: 'ห้อง Data Center', owner: 'admin', groupId: gSwitch.id, statusId: stRepair.id, vendorId: vOptimize.id },
    { assetId: 'SER-002', name: 'ESXi Host 1', model: 'VMware vSphere', type: 'Server', ip: '10.10.1.11', mac: '00:00:5E:00:53:02', site: 'สำนักงานใหญ่', location: 'ห้อง Data Center', owner: 'root', groupId: gPhysical.id, statusId: stOk.id, vendorId: vOptimize.id },
    { assetId: 'SER-009', name: 'Backup Server', model: 'Veeam', type: 'Server', ip: '10.10.1.12', mac: '00:00:5E:00:53:09', site: 'สำนักงานใหญ่', location: 'ห้อง Data Center', owner: 'administrator', groupId: gPhysical.id, statusId: stOk.id, vendorId: vAddin.id },
    { assetId: 'SER-015', name: 'NAS หลัก', model: 'Supermicro RS2818RP+', type: 'Storage', ip: '10.10.1.20', mac: '00:00:5E:00:53:15', site: 'สำนักงานใหญ่', location: 'ห้อง Data Center', owner: 'root', groupId: gPhysical.id, statusId: stRepair.id },
    { assetId: 'SER-016', name: 'NAS สำรอง', model: 'Synology RS2818RP+', type: 'Storage', ip: '10.10.1.21', mac: '00:00:5E:00:53:16', site: 'สำนักงานใหญ่', location: 'ห้อง Data Center', owner: 'admin', groupId: gPhysical.id, statusId: stBroken.id },
    { assetId: 'SER-019', name: 'NAS สาขาสำรอง', model: 'Synology RS1221P+', type: 'Storage', ip: '10.20.1.10', mac: '00:00:5E:00:53:19', site: 'DR-Site', location: 'ห้องเซิร์ฟเวอร์สาขา', owner: 'admin', groupId: gDr.id, statusId: stOk.id },
    { assetId: 'WIFI-002', name: 'WiFi Controller', model: 'HP Aruba', type: 'Wifi', ip: '10.10.0.5', mac: '00:00:5E:00:53:22', site: 'คลังสินค้า', location: 'ห้องเครือข่าย', owner: 'admin', groupId: gAp.id, statusId: stOk.id, vendorId: vAmericana.id },
    { assetId: 'NET-001', name: 'Firewall', model: 'Fortigate 200F', type: 'Firewall', ip: '10.10.0.1', mac: '00:00:5E:00:53:01', site: 'สำนักงานใหญ่', location: 'ห้องเครือข่าย', owner: 'admin', groupId: gFirewall.id, statusId: stOk.id, vendorId: vHostFire.id },
    { assetId: 'SER-021', name: 'AD Server', model: 'Windows Server 2022', type: 'Server', ip: '10.10.1.10', site: 'สำนักงานใหญ่', location: 'ห้อง Data Center', owner: 'administrator', groupId: gComputer.id, statusId: stOk.id },
    { assetId: 'DVR-001', name: 'CCTV NVR ชั้น 1', model: 'Hikvision DS-7716', type: 'DVR', ip: '10.10.2.11', site: 'สำนักงานใหญ่', location: 'ป้อมยาม', owner: 'admin', groupId: gComputer.id, statusId: stOk.id },
  ];

  const deviceMap = new Map<string, number>();
  for (const d of devices) {
    const r = await prisma.device.upsert({
      where: { assetId: d.assetId },
      update: {},
      create: { ...d, departmentId: dIt.id },
    });
    deviceMap.set(d.assetId, r.id);
  }

  // ---------- สัญญา MA (มีทั้งหมดอายุแล้ว ใกล้หมด และยังเหลือนาน) ----------
  const maRows = [
    { assetId: 'SER-016', endDate: inDays(-215), vendorId: null, coverage: '8x5 NBD' },
    { assetId: 'SER-016', endDate: inDays(-215), vendorId: vAddin.id, coverage: '8x5 NBD' },
    { assetId: 'SER-015', endDate: inDays(-62), vendorId: null, coverage: '8x5' },
    { assetId: 'SER-002', endDate: inDays(-56), vendorId: vOptimize.id, coverage: '24x7' },
    { assetId: 'SER-009', endDate: inDays(-30), vendorId: vAddin.id, coverage: '8x5 NBD' },
    { assetId: 'NET-001', endDate: inDays(7), vendorId: vHostFire.id, coverage: '24x7 4hr' },
    { assetId: 'WIFI-002', endDate: inDays(29), vendorId: vAmericana.id, coverage: '8x5' },
    { assetId: 'NET-003', endDate: inDays(60), vendorId: vOptimize.id, coverage: '24x7' },
    { assetId: 'SER-019', endDate: inDays(123), vendorId: null, coverage: '8x5' },
    { assetId: 'SER-021', endDate: inDays(300), vendorId: vOptimize.id, coverage: '8x5' },
  ];
  if ((await prisma.maContract.count()) === 0) {
    for (const m of maRows) {
      const deviceId = deviceMap.get(m.assetId);
      if (!deviceId) continue;
      await prisma.maContract.create({
        data: { deviceId, vendorId: m.vendorId, endDate: m.endDate, coverage: m.coverage, startDate: new Date(m.endDate.getTime() - 365 * 86_400_000) },
      });
    }
  }

  // ---------- แม่แบบเช็คลิสต์ ----------
  if ((await prisma.checklistTemplate.count()) === 0) {
    await prisma.checklistTemplate.create({
      data: {
        name: 'เช็คลิสต์ระบบประจำวัน',
        period: 'daily',
        sort: 1,
        items: {
          create: [
            { label: 'Server ทุกเครื่องออนไลน์ปกติ', sort: 0 },
            { label: 'พื้นที่ดิสก์เหลือมากกว่า 20%', sort: 1 },
            { label: 'ระบบสำรองข้อมูล (Backup) ทำงานสำเร็จเมื่อคืน', sort: 2 },
            { label: 'อุณหภูมิห้อง Data Center ปกติ', sort: 3 },
            { label: 'อินเทอร์เน็ต / Firewall ใช้งานได้ปกติ', sort: 4 },
            { label: 'UPS สถานะปกติ ไม่มีแจ้งเตือน', sort: 5 },
          ],
        },
      },
    });
    await prisma.checklistTemplate.create({
      data: {
        name: 'เช็คลิสต์กล้องวงจรปิดรายวัน',
        period: 'cctv',
        sort: 2,
        items: {
          create: [
            { label: 'กล้องทุกตัวแสดงภาพครบ', sort: 0 },
            { label: 'ระบบบันทึกย้อนหลังได้ครบ 30 วัน', sort: 1 },
            { label: 'ฮาร์ดดิสก์ NVR สถานะปกติ', sort: 2 },
            { label: 'เวลาบนกล้องตรงกับเวลาจริง', sort: 3 },
          ],
        },
      },
    });
    await prisma.checklistTemplate.create({
      data: {
        name: 'เช็คลิสต์ระบบประจำเดือน',
        period: 'monthly',
        sort: 3,
        items: {
          create: [
            { label: 'ทดสอบกู้คืนข้อมูลจาก Backup (Restore Test)', sort: 0 },
            { label: 'อัปเดต Windows / Firmware อุปกรณ์เครือข่าย', sort: 1 },
            { label: 'ตรวจสอบ Log ความปลอดภัย', sort: 2 },
            { label: 'ทบทวนสิทธิ์ผู้ใช้งาน', sort: 3 },
            { label: 'ทำความสะอาดตู้ Rack / ตรวจสายไฟ', sort: 4 },
          ],
        },
      },
    });
  }

  // ---------- KPI ----------
  if ((await prisma.kpiMetric.count()) === 0) {
    await prisma.kpiMetric.createMany({
      data: [
        { name: 'ความพร้อมใช้งานระบบ (Uptime)', unit: '%', target: 99, direction: 'gte', sort: 1 },
        { name: 'งานแจ้งซ่อมปิดได้ภายใน SLA', unit: '%', target: 90, direction: 'gte', sort: 2 },
        { name: 'ความสำเร็จของการสำรองข้อมูล', unit: '%', target: 100, direction: 'gte', sort: 3 },
        { name: 'จำนวนเหตุการณ์ระดับรุนแรง', unit: 'ครั้ง', target: 2, direction: 'lte', sort: 4 },
        { name: 'เวลาเฉลี่ยในการแก้ปัญหา (MTTR)', unit: 'ชม.', target: 4, direction: 'lte', sort: 5 },
        { name: 'เช็คลิสต์ประจำวันครบถ้วน', unit: '%', target: 95, direction: 'gte', sort: 6 },
        { name: 'อุปกรณ์ที่มีสัญญา MA ครอบคลุม', unit: '%', target: 80, direction: 'gte', sort: 7 },
      ],
    });
  }

  // ---------- แผน PM ----------
  if ((await prisma.pmPlan.count()) === 0) {
    await prisma.pmPlan.createMany({
      data: [
        { title: 'ทำความสะอาด + ตรวจพัดลม Server', deviceId: deviceMap.get('SER-002'), frequency: 'quarterly', nextDue: inDays(12), assignee: 'เจ้าหน้าที่ไอที 1' },
        { title: 'ทดสอบแบตเตอรี่ UPS', frequency: 'halfyear', nextDue: inDays(3), assignee: 'เจ้าหน้าที่ไอที 1' },
        { title: 'ตรวจสอบ + เปลี่ยนดิสก์ NAS ที่เสื่อม', deviceId: deviceMap.get('SER-016'), frequency: 'yearly', nextDue: inDays(-5), assignee: 'ผู้ดูแลระบบ' },
        { title: 'อัปเดต Firmware Firewall', deviceId: deviceMap.get('NET-001'), frequency: 'halfyear', nextDue: inDays(45), assignee: 'HostFire' },
      ],
    });
  }

  // ---------- โปรเจกต์ ----------
  if ((await prisma.project.count()) === 0) {
    const p = await prisma.project.create({
      data: {
        name: 'ย้ายระบบสำรองข้อมูลไป DR-Site',
        detail: 'ตั้ง NAS สำรองที่สาขา DR และตั้ง replication อัตโนมัติ',
        status: 'running',
        progress: 40,
        startDate: inDays(-30),
        dueDate: inDays(25),
        budget: 350000,
        ownerId: admin.id,
      },
    });
    await prisma.projectTask.createMany({
      data: [
        { projectId: p.id, title: 'สำรวจพื้นที่ + เดินสายเน็ตเวิร์ก', done: true, sort: 0 },
        { projectId: p.id, title: 'ติดตั้ง NAS + ตั้งค่า RAID', done: true, sort: 1 },
        { projectId: p.id, title: 'ตั้งค่า Replication', done: false, dueDate: inDays(10), sort: 2 },
        { projectId: p.id, title: 'ทดสอบกู้คืนข้อมูลจริง', done: false, dueDate: inDays(20), sort: 3 },
        { projectId: p.id, title: 'ส่งมอบ + อบรมผู้ใช้', done: false, dueDate: inDays(25), sort: 4 },
      ],
    });
    await prisma.project.create({
      data: { name: 'เปลี่ยน Core Switch ตัวใหม่', status: 'planning', progress: 0, dueDate: inDays(90), budget: 800000, ownerId: admin.id },
    });
  }

  // ---------- เหตุการณ์ตัวอย่าง ----------
  if ((await prisma.incident.count()) === 0) {
    await prisma.incident.createMany({
      data: [
        { title: 'NAS SER-016 ดิสก์เสีย 1 ลูก', deviceId: deviceMap.get('SER-016'), category: 'M. ผิดปกติ / Manual', severity: 'high', status: 'investigating', detail: 'RAID แจ้ง degraded ตั้งแต่เมื่อคืน', reportedById: admin.id, occurredAt: inDays(-2) },
        { title: 'Core Switch พอร์ต 12 ไฟไม่ติด', deviceId: deviceMap.get('NET-003'), category: 'M. ผิดปกติ / Manual', severity: 'medium', status: 'open', reportedById: admin.id, occurredAt: inDays(-1) },
        { title: 'รีสตาร์ท ESX1 ตามรอบอัปเดต', deviceId: deviceMap.get('SER-002'), category: 'R. รีสตาร์ทระบบใหม่', severity: 'low', status: 'closed', resolution: 'อัปเดตเสร็จ ระบบกลับมาปกติ', reportedById: admin.id, occurredAt: inDays(-7), resolvedAt: inDays(-7) },
      ],
    });
  }

  // ---------- ระบบแจ้งซ่อม: รายการปัญหา ----------
  if ((await prisma.ticketCategory.count()) === 0) {
    await prisma.ticketCategory.createMany({
      data: [
        { name: 'คอมพิวเตอร์เปิดไม่ติด / ค้าง', sort: 1 },
        { name: 'อินเทอร์เน็ต / เน็ตเวิร์กใช้ไม่ได้', sort: 2 },
        { name: 'เครื่องพิมพ์ / สแกนเนอร์', sort: 3 },
        { name: 'อีเมล / Outlook', sort: 4 },
        { name: 'โปรแกรม ERP / E-Business Plus', sort: 5 },
        { name: 'ไฟล์เซิร์ฟเวอร์ / ไดร์กลาง', sort: 6 },
        { name: 'ลืมรหัสผ่าน / ขอสิทธิ์เข้าใช้งาน', sort: 7 },
        { name: 'ขอติดตั้งโปรแกรม / อุปกรณ์ใหม่', sort: 8 },
        { name: 'โทรศัพท์ / กล้องวงจรปิด', sort: 9 },
        { name: 'อื่นๆ', sort: 99 },
      ],
    });
  }

  // ---------- ระบบแจ้งซ่อม: ทะเบียนไอพี -> พนักงาน (ตัวอย่าง) ----------
  if ((await prisma.ipUser.count()) === 0) {
    await prisma.ipUser.createMany({
      data: [
        { ip: '127.0.0.1', name: 'เครื่องแม่ข่าย (ทดสอบ)', account: 'localhost', department: 'ฝ่ายไอที', location: 'ห้อง Data Center' },
        { ip: '10.10.10.11', name: 'สมชาย ใจดี', account: 'somchai.ja', department: 'ฝ่ายไอที', phone: '1101' },
        { ip: '10.10.10.12', name: 'สมหญิง รักงาน', account: 'somying.ra', department: 'ฝ่ายบัญชี', phone: '1102' },
        { ip: '10.10.10.13', name: 'มานี มีสุข', account: 'manee.me', department: 'ฝ่ายจัดซื้อ', phone: '1103' },
        { ip: '10.10.10.14', name: 'ปิติ ชูใจ', account: 'piti.ch', department: 'ฝ่ายไอที', phone: '1104' },
      ],
    });
  }

  // ---------- ค่าตั้งต้น ----------
  const defaults: Record<string, string> = {
    orgName: 'บริษัทของคุณ จำกัด',
    itTeamName: 'ฝ่ายเทคโนโลยีสารสนเทศ',
    checklistDeadline: '17:00',
    mailDomain: '@company.co.th',
    themeColor: '#c62828',
  };
  for (const [key, value] of Object.entries(defaults)) {
    await prisma.setting.upsert({ where: { key }, create: { key, value }, update: {} });
  }

  // ---------- กฎแจ้งเตือนตัวอย่าง (ยังไม่ผูกช่องทาง — ผู้ใช้ไปเพิ่มเองในหน้าตั้งค่า) ----------
  // เติมเฉพาะกฎที่ยังไม่มี (เช็คทีละ event) เพื่อให้ seed ซ้ำแล้วได้กฎใหม่ที่เพิ่มมาทีหลังด้วย
  {
    const defaultRules = [
        { name: 'MA ใกล้หมดอายุ (90/60/30/7 วัน)', event: 'ma.expiring', leadDays: JSON.stringify([90, 60, 30, 7]), enabled: true },
        { name: 'MA หมดอายุแล้ว', event: 'ma.expired', enabled: true },
        { name: 'มีเหตุการณ์ระดับสูงขึ้นไป', event: 'incident.created', minSeverity: 'high', enabled: true },
        { name: 'เช็คลิสต์มีรายการไม่ผ่าน', event: 'checklist.failed_item', enabled: true },
        { name: 'ยังไม่ได้บันทึกเช็คลิสต์ประจำวัน', event: 'checklist.missing', enabled: true },
        { name: 'ถึงกำหนด PM (7/1/0 วัน)', event: 'pm.due', leadDays: JSON.stringify([7, 1, 0]), enabled: true },
        { name: 'มีผู้เข้าสู่ระบบ', event: 'auth.login', enabled: false },
        { name: 'เตือนความจำ / นัดหมาย', event: 'reminder', enabled: true },
      { name: 'มีใบแจ้งซ่อมใหม่', event: 'ticket.created', enabled: true },
      { name: 'มีคนรับเรื่องแจ้งซ่อม', event: 'ticket.accepted', enabled: false },
      { name: 'ปิดงานแจ้งซ่อม', event: 'ticket.closed', enabled: false },
      { name: 'โปรเบอร์โทรใกล้หมด (30/7/0 วัน)', event: 'phone.promo_expiring', leadDays: JSON.stringify([30, 7, 0]), enabled: true },
    ];
    let addedRules = 0;
    for (const r of defaultRules) {
      const existing = await prisma.notifyRule.findFirst({ where: { event: r.event } });
      if (!existing) {
        await prisma.notifyRule.create({ data: r });
        addedRules++;
      }
    }
    if (addedRules) console.log(`เพิ่มกฎแจ้งเตือนใหม่ ${addedRules} กฎ`);
  }

  console.log('เสร็จแล้ว! ผู้ใช้: admin/1234, manager/1234, it01/1234');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
