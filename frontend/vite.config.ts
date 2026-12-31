import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    // 開發時由 Vite 轉送 API，瀏覽器看到的是同一個網域，cookie 才能正常運作
    proxy: { '/api': 'http://localhost:4000' },
  },
});
