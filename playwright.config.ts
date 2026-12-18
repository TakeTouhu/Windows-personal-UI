import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 15000,
  fullyParallel: true,
  reporter: [['list']],
  use: { viewport: { width: 600, height: 600 }, trace: 'off' },
});
