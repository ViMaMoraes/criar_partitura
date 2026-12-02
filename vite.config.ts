import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import fs from 'node:fs';
import path from 'node:path';

// Gera o service worker (modo offline) com a lista de arquivos do build.
function serviceWorker(): Plugin {
  const listPublic = (dir: string, base = ''): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? listPublic(path.join(dir, e.name), base + e.name + '/') : [base + e.name],
    );
  return {
    name: 'mvcp-service-worker',
    apply: 'build',
    generateBundle(_opts, bundle) {
      const files = ['./', ...Object.keys(bundle), ...listPublic('public')].filter((f) => !f.endsWith('.map'));
      const version = Date.now().toString(36);
      const src = fs
        .readFileSync('src/sw-template.js', 'utf8')
        .replace('__FILES__', JSON.stringify(files))
        .replace('__VERSION__', version);
      this.emitFile({ type: 'asset', fileName: 'sw.js', source: src });
    },
  };
}

const BUILD = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export default defineConfig({
  base: './',
  define: { __BUILD__: JSON.stringify(BUILD) },
  plugins: [svelte(), serviceWorker()],
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 2000,
  },
});
