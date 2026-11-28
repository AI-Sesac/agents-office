import { defineConfig } from '@playwright/test';
export default defineConfig({ testDir: '.', testMatch: process.env.OFFICE_SPEC || 'rooms.spec.mjs', timeout: 60000, workers: 1, reporter: 'list', projects: [{ name: 'tauri', use: { mode: 'tauri' } }] });
