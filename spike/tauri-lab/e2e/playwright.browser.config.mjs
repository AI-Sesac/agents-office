import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: '.', testMatch: 'browser.spec.mjs', timeout: 60000, reporter: 'list',
  projects: [{ name: 'browser', use: { ...devices['Desktop Chrome'], mode: 'browser' } }],
  webServer: { command: 'npm run dev', port: 1420, reuseExistingServer: true, cwd: '..' },
});
