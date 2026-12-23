import {gzipSync} from 'node:zlib';
import type {Plugin} from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import {webCatalog} from './shared/i18n/web-bundle';

// Everything the first screen waits for. Load a new feature on demand before raising this limit.
const firstLoadLimit = 360;
function firstLoad(): Plugin {
  return {name: 'first-load', apply: 'build', generateBundle(_, bundle) {
    const files = new Set(Object.values(bundle).filter(file => file.type === 'chunk' && file.isEntry).map(file => file.fileName));
    for (const name of files) {
      const file = bundle[name];
      if (file.type === 'chunk') file.imports.forEach(item => files.add(item));
    }
    const total = [...files].reduce((sum, name) => {
      const file = bundle[name];
      return sum + (file.type === 'chunk' ? gzipSync(file.code).length : 0);
    }, 0) / 1000;
    this.info(`First load: ${total.toFixed(1)} kB of ${firstLoadLimit} kB compressed script`);
    if (total > firstLoadLimit) this.error(`The first load grew to ${total.toFixed(1)} kB. The limit is ${firstLoadLimit} kB, see "Motion, feedback and speed" in DESIGN.md.`);
  }};
}

export default defineConfig({
  plugins: [react(), webCatalog(), firstLoad()],
  build: {rollupOptions: {output: {assetFileNames: asset => asset.names.some(name => name.endsWith('eng.traineddata.gz')) ? 'assets/receipt-ocr/eng.traineddata.gz' : 'assets/[name]-[hash][extname]'}}},
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
