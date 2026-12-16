import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();

async function waitForServer(url, timeoutMs = 30000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const resp = await fetch(url);
      if (resp.ok) return true;
    } catch {}
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`Server at ${url} did not start within ${timeoutMs}ms`);
}

async function run() {
  console.log('--- DIAGNOSING 768PX OVERFLOW ---');
  const server = spawn('npx', ['vite', '--port', '5173', '--no-open'], {
    cwd: root,
    shell: true,
    stdio: 'ignore',
  });

  const url = 'http://localhost:5173/showcase';

  try {
    await waitForServer(url);
    const browser = await chromium.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 768, height: 1024 } });

    await page.goto(url, { waitUntil: 'networkidle' });

    // Set light theme
    await page.evaluate(() => {
      document.documentElement.dataset.theme = 'light';
      document.documentElement.style.colorScheme = 'light';
      document.documentElement.style.backgroundColor = '#f7f7f2';
    });

    await page.waitForTimeout(300);

    const docScrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
    const docClientWidth = await page.evaluate(() => document.documentElement.clientWidth);

    console.log(`Document scrollWidth: ${docScrollWidth}px, clientWidth: ${docClientWidth}px`);

    const overflowingElements = await page.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const results = [];
      const all = Array.from(document.querySelectorAll('*'));
      for (const el of all) {
        const rect = el.getBoundingClientRect();
        if (rect.right > vw + 1) {
          results.push({
            tagName: el.tagName,
            className: el.className,
            id: el.id,
            rect: { left: rect.left, right: rect.right, width: rect.width },
            computedWidth: window.getComputedStyle(el).width,
            computedMarginRight: window.getComputedStyle(el).marginRight,
            computedPaddingRight: window.getComputedStyle(el).paddingRight,
            outerHTMLSnippet: el.outerHTML.slice(0, 150),
          });
        }
      }
      return results;
    });

    console.log(`\nFound ${overflowingElements.length} overflowing elements:`);
    overflowingElements.forEach((el, i) => {
      console.log(`\n[${i + 1}] <${el.tagName} class="${el.className}" id="${el.id}">`);
      console.log(`     Right edge: ${el.rect.right}px (Viewport: 768px, Exceeds by: ${(el.rect.right - 768).toFixed(1)}px)`);
      console.log(`     Width: ${el.rect.width}px, Margin-Right: ${el.computedMarginRight}, Padding-Right: ${el.computedPaddingRight}`);
      console.log(`     HTML: ${el.outerHTMLSnippet}`);
    });

    await browser.close();
  } catch (err) {
    console.error('Diagnosis failed:', err);
  } finally {
    server.kill();
  }
}

run();
