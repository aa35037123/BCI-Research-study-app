// Verify an extracted preview ZIP without using any backend or AWS credentials.
const { chromium, expect } = require('../../mobile/node_modules/@playwright/test');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

async function main() {
  const root = path.resolve(process.argv[2] || '');
  if (!fs.existsSync(path.join(root, 'index.html'))) throw new Error('Pass an extracted Amplify preview directory.');
  let apiRequests = 0;
  const types = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.ttf': 'font/ttf', '.json': 'application/json' };
  const server = http.createServer((request, response) => {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    if (pathname.startsWith('/api/')) apiRequests++;
    const file = path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
      response.writeHead(404); response.end(); return;
    }
    response.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(response);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {});
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.address().port}`, { waitUntil: 'networkidle' });
    await expect(page.getByText('Website preview', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Enter my study space', exact: true })).toBeDisabled();
    await expect(page.getByRole('textbox', { name: 'Participant ID', exact: true })).not.toBeEditable();
    await expect(page.getByRole('link', { name: 'Researcher sign in' })).toHaveCount(0);
    expect(apiRequests).toBe(0);
    expect(errors).toEqual([]);
    console.log('Amplify preview browser check passed: clear preview label, disabled authentication, no API calls, no runtime errors.');
  } finally {
    if (browser) await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
