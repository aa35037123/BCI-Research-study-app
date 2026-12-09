import assert from 'node:assert/strict';
import { chromium, expect } from '@playwright/test';

const site = process.argv[2];
if (!site || new URL(site).protocol !== 'https:') throw new Error('Pass the assigned HTTPS preview URL.');
const health = await fetch(site + '/api/health/');
assert.equal(health.status, 200); assert.equal((await health.json()).mode, 'synthetic-demo');
const privateResponse = await fetch(site + '/api/me/');
assert.equal(privateResponse.status, 401);
assert.equal(privateResponse.headers.get('cache-control'), 'private, no-store');
const forged = await fetch(site + '/api/me/', { headers: { Authorization: 'Bearer invalid-test-token' } });
assert.equal(forged.status, 401);
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/opt/google/chrome/chrome' });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(site, { waitUntil: 'networkidle' });
  await expect(page.getByRole('button', { name: 'Enter my study space', exact: true })).toBeEnabled();
  await expect(page.getByText('Website preview', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('textbox', { name: 'Participant ID', exact: true })).toBeEditable();
  await page.getByRole('button', { name: 'Enter my study space', exact: true }).click();
  await expect(page.getByText('Enter your participant ID and access code.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Researcher sign in' })).toHaveCount(0);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
  assert.deepEqual(errors, []);
  console.log('PASS: deployed API health, anonymous/forged-token denial, no-store responses, phone login UI and browser runtime.');
} finally { await browser.close(); }
