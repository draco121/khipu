import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function promoteWorkHtmlToIndex() {
  return {
    name: 'promote-work-html-to-index',
    closeBundle() {
      const outDir = path.resolve(__dirname, 'dist-work');
      const src = path.join(outDir, 'work.html');
      const dest = path.join(outDir, 'index.html');
      if (fs.existsSync(src)) {
        fs.renameSync(src, dest);
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), promoteWorkHtmlToIndex()],
  build: {
    outDir: 'dist-work',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: path.resolve(__dirname, 'work.html'),
      output: {
        manualChunks: {
          icons: ['lucide-react'],
          radix: ['@radix-ui/react-dialog', '@radix-ui/react-tabs'],
        },
      },
    },
  },
});
