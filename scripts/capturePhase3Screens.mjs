import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const outputDir = path.join(root, '.artifacts', 'screenshots', 'phase3_qa');
fs.mkdirSync(outputDir, { recursive: true });

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const resp = await fetch(url);
      if (resp.ok) return true;
    } catch {
      // Waiting for server start...
    }
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`Server at ${url} did not start within ${timeoutMs}ms`);
}

async function run() {
  console.log('--- STARTING PHASE 3.2B ACTUAL ROUTE PLAYWRIGHT QA ---');

  const server = spawn('npx', ['vite', '--port', '5173', '--no-open'], {
    cwd: root,
    shell: true,
    stdio: 'inherit',
  });

  const baseUrl = 'http://localhost:5173';

  try {
    await waitForServer(baseUrl);
    console.log(`Server ready at ${baseUrl}`);

    const browser = await chromium.launch({ headless: true });

    const routes = [
      { name: 'login', path: '/login' },
      { name: 'order_wizard', path: '/__course-flow-preview' },
      { name: 'ui_showcase', path: '/showcase' },
    ];

    const viewports = [
      { name: '390px', width: 390, height: 844 },
      { name: '412px', width: 412, height: 915 },
      { name: '768px', width: 768, height: 1024 },
      { name: '1440px', width: 1440, height: 900 },
    ];

    const capturedPaths = [];

    for (const route of routes) {
      for (const vp of viewports) {
        for (const theme of ['light', 'dark']) {
          const context = await browser.newContext({
            viewport: { width: vp.width, height: vp.height },
          });
          const page = await context.newPage();
          await page.goto(`${baseUrl}${route.path}`, { waitUntil: 'networkidle' });

          await page.evaluate(t => {
            try { window.localStorage.setItem('echo_theme_preference', t); } catch (e) {}
            document.documentElement.dataset.theme = t;
            document.documentElement.style.colorScheme = t;
            document.documentElement.style.backgroundColor = t === 'dark' ? '#0c0d0a' : '#f7f7f2';
          }, theme);

          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(200);

          const overflow = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            clientWidth: document.documentElement.clientWidth,
            hasOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
          }));

          assert.equal(overflow.hasOverflow, false, `Horizontal overflow on route ${route.path} at ${vp.name} (${theme})`);

          const filename = `${route.name}_${vp.name}_${theme}.png`;
          const filepath = path.join(outputDir, filename);
          await page.screenshot({ path: filepath, fullPage: true });
          capturedPaths.push(filepath);
          console.log(`✓ Captured (${route.name} ${vp.name} ${theme}): ${filepath}`);
          await context.close();
        }
      }
    }

    await browser.close();
    console.log('\n--- PHASE 3.2B ACTUAL ROUTE PLAYWRIGHT QA COMPLETED ---');
    console.log(`Total Captured Route Screenshots: ${capturedPaths.length}`);
    capturedPaths.forEach(p => console.log(` - ${p}`));

    process.exit(0);
  } catch (err) {
    console.error('Phase 3.2B Playwright QA Failed:', err);
    process.exit(1);
  } finally {
    server.kill();
  }
}

run();
