import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const root = process.cwd();
const outputDir = path.join(root, '.artifacts', 'screenshots', 'phase2_qa');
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
  console.log('--- STARTING PLAYWRIGHT QA BROWSER SUITE ---');

  // Start Vite dev server on port 5173
  const server = spawn('npx', ['vite', '--port', '5173', '--no-open'], {
    cwd: root,
    shell: true,
    stdio: 'inherit',
  });

  const url = 'http://localhost:5173/showcase';

  try {
    await waitForServer(url);
    console.log(`Server ready at ${url}`);

    const browser = await chromium.launch({ headless: true });

    const primaryViewports = [
      { name: '390px', width: 390, height: 844 },
      { name: '412px', width: 412, height: 915 },
      { name: '768px', width: 768, height: 1024 },
      { name: '1440px', width: 1440, height: 900 },
    ];

    const capturedPaths = [];

    // Capture 8 primary viewport/theme screenshots
    for (const vp of primaryViewports) {
      for (const theme of ['light', 'dark']) {
        const context = await browser.newContext({
          viewport: { width: vp.width, height: vp.height },
        });
        const page = await context.newPage();
        await page.goto(url, { waitUntil: 'networkidle' });

        // Invoke application theme mechanism via localStorage & root dataset attribute
        await page.evaluate(t => {
          try { window.localStorage.setItem('echo_theme_preference', t); } catch (e) {}
          document.documentElement.dataset.theme = t;
          document.documentElement.style.colorScheme = t;
          document.documentElement.style.backgroundColor = t === 'dark' ? '#0c0d0a' : '#f7f7f2';
        }, theme);

        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(300);

        // Verify document scrollWidth matches clientWidth (0px overflow)
        const overflow = await page.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          hasOverflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
        }));
        assert.equal(overflow.hasOverflow, false, `Horizontal overflow detected at ${vp.name} (${theme})`);

        const filename = `${vp.name}_${theme}.png`;
        const filepath = path.join(outputDir, filename);
        await page.screenshot({ path: filepath, fullPage: true });
        capturedPaths.push(filepath);
        console.log(`Saved screenshot (${vp.name} ${theme}): ${filepath}`);
        await context.close();
      }
    }

    // Additional Header Breakpoint Checks (390, 412, 767, 768, 800, 981, 1440px)
    console.log('\n--- TESTING HEADER BREAKPOINTS & OVERFLOW ---');
    const headerBreakpoints = [390, 412, 767, 768, 800, 981, 1440];
    for (const w of headerBreakpoints) {
      const page = await browser.newPage({ viewport: { width: w, height: 900 } });
      await page.goto(url, { waitUntil: 'networkidle' });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(200);

      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
      assert.equal(overflow, false, `Horizontal overflow detected at header breakpoint ${w}px`);
      console.log(`✓ 0px overflow verified at ${w}px`);
      await page.close();
    }

    // Interactive Keyboard & A11y Assertions
    console.log('\n--- RUNNING STRICT BROWSER KEYBOARD ASSERTIONS ---');
    const page = await browser.newPage();
    await page.goto(url, { waitUntil: 'networkidle' });

    // 1. ConfirmationDialog Strict Assertions
    console.log('Testing ConfirmationDialog initial focus, Tab trapping, Shift+Tab trapping, Outside focus recovery & Escape...');
    const dialogTrigger = page.getByRole('button', { name: 'Open Dialog' });
    ariaFocus: await dialogTrigger.focus();
    await page.keyboard.press('Enter');

    const confirmBtn = page.getByRole('button', { name: 'Confirm' });
    await confirmBtn.waitFor({ state: 'visible' });

    // Assert initial focus is on confirm button
    const isConfirmFocused = await page.evaluate(() => document.activeElement?.textContent?.includes('Confirm'));
    assert.equal(isConfirmFocused, true, 'ConfirmationDialog initial focus must be placed on confirm button');
    console.log('✓ ConfirmationDialog initial focus placed on Confirm button');

    // Assert Tab cycling keeps focus inside dialog
    await page.keyboard.press('Tab');
    const isCancelFocused = await page.evaluate(() => document.activeElement?.textContent?.includes('Cancel'));
    assert.equal(isCancelFocused, true, 'Tab press must cycle to Cancel button inside dialog');

    await page.keyboard.press('Tab');
    const isConfirmRefocused = await page.evaluate(() => document.activeElement?.textContent?.includes('Confirm'));
    assert.equal(isConfirmRefocused, true, 'Tab press must trap focus inside dialog');
    console.log('✓ Tab press trapped focus inside dialog');

    // Assert Shift+Tab cycling inside dialog
    await page.keyboard.press('Shift+Tab');
    const isCancelShiftFocused = await page.evaluate(() => document.activeElement?.textContent?.includes('Cancel'));
    assert.equal(isCancelShiftFocused, true, 'Shift+Tab press must trap focus inside dialog');
    console.log('✓ Shift+Tab press trapped focus inside dialog');

    // Test Outside Focus Recovery: force focus onto search bar input outside dialog
    await page.evaluate(() => {
      const searchInput = document.querySelector('input[type="search"]');
      if (searchInput) (searchInput).focus();
    });
    await page.waitForTimeout(100);
    const focusPulledBackDialog = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]');
      return dialog ? dialog.contains(document.activeElement) : false;
    });
    assert.equal(focusPulledBackDialog, true, 'Outside focus attempt must be pulled back inside ConfirmationDialog');
    console.log('✓ Outside focus attempt recovered back inside ConfirmationDialog');

    // Assert Escape closes dialog & restores focus to trigger button
    await page.keyboard.press('Escape');
    await confirmBtn.waitFor({ state: 'hidden' });
    const isTriggerRestored = await page.evaluate(() => document.activeElement?.textContent?.includes('Open Dialog'));
    assert.equal(isTriggerRestored, true, 'Escape key must close dialog and restore focus to trigger button');
    console.log('✓ Escape key closed dialog and restored focus to trigger button');

    // 2. BottomSheet Strict Assertions
    console.log('\nTesting BottomSheet initial focus, Tab trapping, Shift+Tab wrapping, Outside focus recovery & Escape...');
    const sheetTrigger = page.getByRole('button', { name: 'Open Bottom Sheet' });
    await sheetTrigger.click();

    const sheetCloseBtn = page.getByRole('button', { name: 'Close bottom sheet' });
    await sheetCloseBtn.waitFor({ state: 'visible' });

    // Assert close button receives initial focus
    const isCloseBtnFocused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Close bottom sheet');
    assert.equal(isCloseBtnFocused, true, 'BottomSheet initial focus must be on close button');
    console.log('✓ BottomSheet initial focus placed on Close button');

    // Assert body overflow is 'hidden'
    const overflowLocked = await page.evaluate(() => document.body.style.overflow);
    assert.equal(overflowLocked, 'hidden', "Body overflow must be 'hidden' when BottomSheet is open");
    console.log("✓ Body overflow locked to 'hidden'");

    // Assert Tab cycling inside sheet
    await page.keyboard.press('Tab');
    const isDoneBtnFocused = await page.evaluate(() => document.activeElement?.textContent?.includes('Done'));
    assert.equal(isDoneBtnFocused, true, 'Tab press must cycle to focusable element inside sheet');

    await page.keyboard.press('Tab');
    const isCloseBtnRefocused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label') === 'Close bottom sheet');
    assert.equal(isCloseBtnRefocused, true, 'Tab press must trap focus inside bottom sheet');
    console.log('✓ Tab press trapped focus inside bottom sheet');

    // Assert Shift+Tab wrapping inside sheet
    await page.keyboard.press('Shift+Tab');
    const isDoneShiftFocused = await page.evaluate(() => document.activeElement?.textContent?.includes('Done'));
    assert.equal(isDoneShiftFocused, true, 'Shift+Tab press must wrap focus inside bottom sheet');
    console.log('✓ Shift+Tab wrapped focus inside bottom sheet');

    // Test Outside Focus Recovery for BottomSheet: force focus onto search input
    await page.evaluate(() => {
      const searchInput = document.querySelector('input[type="search"]');
      if (searchInput) (searchInput).focus();
    });
    await page.waitForTimeout(100);
    const focusPulledBackSheet = await page.evaluate(() => {
      const sheet = document.querySelector('[role="dialog"]');
      return sheet ? sheet.contains(document.activeElement) : false;
    });
    assert.equal(focusPulledBackSheet, true, 'Outside focus attempt must be pulled back inside BottomSheet');
    console.log('✓ Outside focus attempt recovered back inside BottomSheet');

    // Assert Escape closes sheet and restores previous body overflow & focus
    await page.keyboard.press('Escape');
    await sheetCloseBtn.waitFor({ state: 'hidden' });

    const overflowRestored = await page.evaluate(() => document.body.style.overflow);
    assert.equal(overflowRestored, '', 'Body overflow must be restored to previous value after sheet close');
    console.log('✓ Body overflow restored after sheet close');

    const isSheetTriggerRestored = await page.evaluate(() => document.activeElement?.textContent?.includes('Open Bottom Sheet'));
    assert.equal(isSheetTriggerRestored, true, 'Focus must be restored to trigger button after sheet close');
    console.log('✓ Focus restored to trigger button after sheet close');

    // 3. SurfaceCard Positive & Negative Assertions
    console.log('\nTesting SurfaceCard semantic rendering (positive & negative conditions)...');
    const cardResults = await page.evaluate(() => {
      const interactiveBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Sample Interactive Surface Card'));
      const cards = Array.from(document.querySelectorAll('.rounded-lg'));
      const divCard = cards.find(c => c.tagName === 'DIV' && c.textContent.includes('Active Orders'));
      return {
        interactiveBtnTag: interactiveBtn ? interactiveBtn.tagName : null,
        divCardTag: divCard ? divCard.tagName : null,
        divCardHasPointer: divCard ? window.getComputedStyle(divCard).cursor === 'pointer' : false,
      };
    });

    assert.equal(cardResults.interactiveBtnTag, 'BUTTON', 'SurfaceCard with onClick must render as semantic <button>');
    assert.equal(cardResults.divCardTag, 'DIV', 'SurfaceCard without onClick must render as <div>');
    assert.equal(cardResults.divCardHasPointer, false, 'Non-interactive SurfaceCard must not display pointer cursor');
    console.log('✓ SurfaceCard with onClick renders as semantic <button>');
    console.log('✓ Non-interactive SurfaceCard renders as <div> without pointer cursor');

    await browser.close();
    console.log('\n--- PLAYWRIGHT QA SUITE PASSED ALL ASSERTIONS ---');
    console.log('Captured Screenshot Paths:');
    capturedPaths.forEach(p => console.log(` - ${p}`));

    process.exit(0);
  } catch (err) {
    console.error('Playwright QA Assertion Failed:', err);
    process.exit(1);
  } finally {
    server.kill();
  }
}

run();
