import { defineConfig } from 'vitest/config';
// Live tests hit real platform APIs over the network. Run with: pnpm test:live
export default defineConfig({ test: { include: ['src/**/*.live.test.ts'], testTimeout: 90_000 } });
