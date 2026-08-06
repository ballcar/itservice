import 'dotenv/config';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { existsSync } from 'fs';
import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import fastifyStatic from '@fastify/static';

import { authRoutes } from './routes/auth.js';
import { masterRoutes } from './routes/masters.js';
import { deviceRoutes } from './routes/devices.js';
import { checklistRoutes } from './routes/checklists.js';
import { incidentRoutes } from './routes/incidents.js';
import { pmRoutes } from './routes/pm.js';
import { kpiRoutes } from './routes/kpi.js';
import { projectRoutes } from './routes/projects.js';
import { notifyRoutes } from './routes/notify.js';
import { userRoutes } from './routes/users.js';
import { dashboardRoutes } from './routes/dashboard.js';
import { settingsRoutes, auditRoutes } from './routes/settings.js';
import { ticketRoutes, ipUserRoutes } from './routes/tickets.js';
import { assetRoutes } from './routes/assets.js';
import { phoneRoutes } from './routes/phones.js';
import { startScheduler } from './notify/scheduler.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const webDir = resolve(__dirname, '../../web/dist');

// trustProxy: ระบบแจ้งซ่อมระบุผู้แจ้งจากไอพี ถ้าวางไว้หลัง reverse proxy (IIS/nginx)
// ต้องเปิดค่านี้ ไม่งั้น req.ip จะเป็นไอพีของ proxy ทุกคน -> ผู้แจ้งกลายเป็นคนเดียวกันหมด
// ตั้งค่าใน .env: TRUST_PROXY=true  หรือระบุไอพี proxy เช่น TRUST_PROXY=10.0.0.5
const trustProxyEnv = process.env.TRUST_PROXY;
const trustProxy = trustProxyEnv === 'true' ? true : trustProxyEnv && trustProxyEnv !== 'false' ? trustProxyEnv : false;

const app = Fastify({ logger: true, trustProxy });

await app.register(cors, { origin: true });
await app.register(jwt, { secret: process.env.JWT_SECRET || 'dev-secret-change-me' });

app.get('/api/health', async () => ({ ok: true, service: 'syscheck', time: new Date().toISOString() }));

await app.register(authRoutes, { prefix: '/api/auth' });
await app.register(masterRoutes, { prefix: '/api/masters' });
await app.register(deviceRoutes, { prefix: '/api/devices' });
await app.register(checklistRoutes, { prefix: '/api/checklists' });
await app.register(incidentRoutes, { prefix: '/api/incidents' });
await app.register(pmRoutes, { prefix: '/api/pm' });
await app.register(kpiRoutes, { prefix: '/api/kpi' });
await app.register(projectRoutes, { prefix: '/api/projects' });
await app.register(notifyRoutes, { prefix: '/api/notify' });
await app.register(userRoutes, { prefix: '/api/users' });
await app.register(dashboardRoutes, { prefix: '/api/dashboard' });
await app.register(settingsRoutes, { prefix: '/api/settings' });
await app.register(auditRoutes, { prefix: '/api/audit' });
await app.register(ticketRoutes, { prefix: '/api/tickets' });
await app.register(ipUserRoutes, { prefix: '/api/ip-users' });
await app.register(assetRoutes, { prefix: '/api/assets' });
await app.register(phoneRoutes, { prefix: '/api/phones' });

// เสิร์ฟหน้าเว็บที่ build แล้ว (ใช้ตอน deploy จริง — ตอนพัฒนาใช้ vite dev server แยก)
if (existsSync(webDir)) {
  await app.register(fastifyStatic, { root: webDir, prefix: '/' });
  app.setNotFoundHandler((req, reply) => {
    if (req.url.startsWith('/api/')) return reply.code(404).send({ error: 'ไม่พบ endpoint' });
    return reply.sendFile('index.html');
  });
}

const host = process.env.HOST || '0.0.0.0';
const port = Number(process.env.PORT || 4100);

try {
  await app.listen({ port, host });
  app.log.info(`ระบบเช็คสถานะไอที พร้อมใช้งานที่ http://localhost:${port}`);
  startScheduler(app.log);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
