import { defineConfig } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.MOTOR_STUDY_E2E_CODES ??= join(tmpdir(), `motor-study-codes-${randomUUID()}`);

export default defineConfig({
  testDir: './e2e', workers: 1, timeout: 45000,
  globalTeardown: './e2e/teardown.ts',
  use: {
    baseURL: 'http://127.0.0.1:8082',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {},
  },
  webServer: [
    { command: '../backend/.venv/bin/python ../backend/e2e_server.py', url: 'http://127.0.0.1:8765/admin/login/', timeout: 30000 },
    { command: 'EXPO_PUBLIC_API_URL=http://127.0.0.1:8765 CI=1 npm run export:web -- --clear && python3 -m http.server 8082 --bind 127.0.0.1 --directory dist', url: 'http://127.0.0.1:8082', timeout: 60000 },
  ],
});
