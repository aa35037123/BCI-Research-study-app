import { expect, Page, test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function code(name: string) {
  const line = readFileSync(process.env.MOTOR_STUDY_E2E_CODES!, 'utf-8').split('\n').find(line => line.startsWith(name + '  '));
  if (!line) throw new Error('The disposable seed did not create the requested fictional account.');
  return line.split('  ')[1];
}
async function signIn(page: Page, id: string) {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Participant ID', exact: true }).fill(id);
  await page.getByLabel('Access code', { exact: true }).fill(code(id));
  await page.getByRole('button', { name: 'Enter my study space' }).click();
  await expect(page.getByText('Your progress, in focus.')).toBeVisible();
}

test('desktop participant submits a survey and CSV; researcher reviews and downloads it', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1100 });
  const browserErrors: string[] = [];
  page.on('pageerror', error => browserErrors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Enter my study space' }).click();
  await expect(page.getByText('Enter your participant ID and access code.')).toBeVisible();
  await signIn(page, 'DEMO-001');
  await expect(page.getByText('8 participants contributing').first()).toBeVisible();
  await expect(page.getByText('6 participants contributing')).toBeVisible();
  await page.screenshot({ path: '/tmp/motor-study-desktop.png', fullPage: true });
  await page.getByRole('button', { name: 'Open Complete study survey' }).click();
  await page.getByRole('button', { name: 'Submit survey', exact: true }).click();
  await expect(page.getByText('Choose a response for both questions.')).toBeVisible();
  await page.getByRole('radio', { name: 'How focused did you feel during imagery? 4 of 5', exact: true }).click();
  await page.getByRole('radio', { name: 'How comfortable was the task? 3 of 5', exact: true }).click();
  await page.getByRole('button', { name: 'Submit survey', exact: true }).click();
  await expect(page.getByText('Survey submitted. Thank you for sharing your experience.')).toBeVisible();
  await page.getByRole('button', { name: 'Open Upload experiment results' }).click();
  await page.getByRole('textbox', { name: 'Session ID', exact: true }).fill('browser-session-01');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Choose CSV file', exact: true }).click();
  await (await chooser).setFiles(resolve('../examples/fictional-session_metrics.csv'));
  await page.getByRole('checkbox', { name: 'This file contains fictional demo data only.' }).click();
  await page.getByRole('button', { name: 'Upload experiment results', exact: true }).click();
  await expect(page.getByText('Upload confirmed.', { exact: false })).toBeVisible();
  await expect(page.getByText('All steps complete. Thank you.')).toBeVisible();
  await page.getByRole('tab', { name: 'My results', exact: true }).click();
  await expect(page.getByText('54.0%', { exact: true })).toBeVisible();
  await expect(page.getByText('Focus: 4 / 5 · Task comfort: 3 / 5')).toBeVisible();
  expect(browserErrors).toEqual([]);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByText('Welcome to the study')).toBeVisible();
  await page.goto('http://127.0.0.1:8765/admin/');
  await page.getByLabel('Username:').fill('demo-researcher');
  await page.getByLabel('Password:').fill(code('demo-researcher'));
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await page.getByRole('link', { name: 'View privacy-protected community summaries →' }).click();
  await expect(page.getByRole('cell', { name: '7', exact: true })).toBeVisible();
  await page.goto('http://127.0.0.1:8765/admin/study/experimentupload/');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download CSV' }).first().click();
  expect((await download).suggestedFilename()).toBe('fictional-session_metrics.csv');
});

test('phone layout supports privacy summaries, survey validation, and withdrawal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'DEMO-008');
  await expect(page.getByText('CONSENTED', { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/motor-study-phone.png', fullPage: true });
  await page.getByRole('tab', { name: 'Community', exact: true }).click();
  await expect(page.getByText('A shared picture')).toBeVisible();
  await page.getByRole('tab', { name: 'My tasks', exact: true }).click();
  await page.getByRole('button', { name: 'Withdraw from demo study' }).click();
  await page.getByRole('checkbox', { name: 'I understand and want to withdraw from the demo study.' }).click();
  await page.getByRole('button', { name: 'Confirm withdrawal' }).click();
  await expect(page.getByText('You have withdrawn.', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open Upload experiment results' })).toBeDisabled();
});

test('a delayed refresh cannot expose the previous account after sign-out', async ({ page }) => {
  await signIn(page, 'DEMO-001');
  let held = false;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let finished!: () => void;
  const delivered = new Promise<void>(resolve => { finished = resolve; });
  await page.route('**/api/me/', async route => {
    if (held) { await route.continue(); return; }
    held = true;
    const response = await route.fetch();
    await gate;
    await route.fulfill({ response });
    finished();
  });
  await page.getByRole('button', { name: 'Refresh study data' }).click();
  await expect.poll(() => held).toBe(true);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('textbox', { name: 'Participant ID', exact: true }).fill('DEMO-002');
  await page.getByLabel('Access code', { exact: true }).fill(code('DEMO-002'));
  await page.getByRole('button', { name: 'Enter my study space' }).click();
  await expect(page.getByText('PARTICIPANT DEMO-002', { exact: true })).toBeVisible();
  release();
  await delivered;
  await page.waitForTimeout(200);
  await expect(page.getByText('PARTICIPANT DEMO-002', { exact: true })).toBeVisible();
  await expect(page.getByText('PARTICIPANT DEMO-001', { exact: true })).toHaveCount(0);
});
