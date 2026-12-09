import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, expect } from '@playwright/test';

const site = process.argv[2];
if (!site || new URL(site).protocol !== 'https:') throw new Error('Pass the assigned preview HTTPS URL.');
const login = JSON.parse(readFileSync(new URL('../showcase.public.json', import.meta.url), 'utf8'));
const privateState = JSON.parse(readFileSync(new URL('../../.secrets/showcase-preview.json', import.meta.url), 'utf8'));
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || '/opt/google/chrome/chrome' });
try {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 1100 }]) {
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    await page.goto(site, { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Try the public demo', exact: true })).toBeVisible();
    await expect(page.getByText(`Access code: ${login.accessCode}`, { exact: true })).toBeVisible();
    const text = await page.locator('body').innerText();
    for (const other of privateState.participants.filter(p => p.participantId !== login.participantId)) {
      assert.equal(text.includes(other.accessCode), false, 'A private participant access code must not appear in the page.');
      assert.equal(text.includes(other.participantId), false, 'Only the requested public participant ID should be advertised.');
    }
    await page.screenshot({ path: `/tmp/motor-showcase-login-${viewport.width}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Use demo login', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Participant ID', exact: true })).toHaveValue(login.participantId);
    await expect(page.getByLabel('Access code', { exact: true })).toHaveValue(login.accessCode);
    await page.getByRole('button', { name: 'Enter my study space', exact: true }).click();
    await expect(page.getByText('Your progress, in focus.', { exact: true })).toBeVisible({ timeout: 30000 });
    await expect(page.getByText('Public showcase account', { exact: true })).toBeVisible();
    await expect(page.getByText(`PARTICIPANT ${login.participantId}`, { exact: true })).toBeVisible();
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true);
    await page.getByRole('tab', { name: 'My results', exact: true }).click();
    await expect(page.getByRole('progressbar', { name: 'Experiment upload completion' })).toBeVisible();
    for (const name of ['Offline Day 1', 'Online Day 1', 'Online Day 2']) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
    await expect(page.getByText(/balanced accuracy/i)).toHaveCount(0);
    await page.screenshot({ path: `/tmp/motor-upload-tracker-${viewport.width}.png`, fullPage: true });
    await page.getByRole('tab', { name: 'Community', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Experiments, shared.', exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Member-/ })).toHaveCount(5);
    await expect(page.getByText('Survey progress', { exact: true })).toHaveCount(5);
    await expect(page.getByText('Average ON1 balanced accuracy', { exact: true })).toHaveCount(0);
    await page.screenshot({ path: `/tmp/motor-showcase-${viewport.width}.png`, fullPage: true });
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Try the public demo', exact: true })).toBeVisible();
    assert.deepEqual(errors, []);
    await context.close();
    console.log(`PASS: ${viewport.width}px public hint, autofill, real sign-in, three-day ZIP tracker, five pseudonymous result cards with survey progress, sign-out, and no runtime errors.`);
  }
} finally { await browser.close(); }
