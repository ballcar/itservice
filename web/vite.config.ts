import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'fs';

// เวอร์ชันแอปเก็บที่ web/package.json ที่เดียว แล้วฉีดเข้าโค้ดตอน build
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
  server: {
    port: 5273,
    host: true,
    // ตอนพัฒนา ยิง /api ไปที่เซิร์ฟเวอร์พอร์ต 4100 ให้อัตโนมัติ
    proxy: { '/api': { target: 'http://localhost:4100', changeOrigin: true } },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
