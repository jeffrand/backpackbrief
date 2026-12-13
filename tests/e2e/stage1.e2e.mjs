import assert from 'node:assert/strict';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { openDatabase } from '../../server/db/index.mjs';
import { createApp } from '../../server/app.mjs';

const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SUBPATH = '/preview/backpackbrief';

async function startAppAndReverseProxy() {
  const db = openDatabase(':memory:');
  const app = createApp({ db });
  const appServer = http.createServer(app);
  await new Promise((resolve) => appServer.listen(0, '127.0.0.1', resolve));
  const appPort = appServer.address().port;

  // Simulated Mission Control reverse proxy:
  // 1. ONLY forwards requests under /preview/backpackbrief (404s any root-only /api or /assets leak!)
  // 2. Strips Cookie and Authorization headers to enforce X-Session-Token session safety
  const proxyServer = http.createServer((req, res) => {
    const reqUrl = req.url || '/';
    if (reqUrl !== SUBPATH && !reqUrl.startsWith(`${SUBPATH}/`) && !reqUrl.startsWith(`${SUBPATH}?`)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end(`Proxy 404: leaked root path ${reqUrl}`);
      return;
    }

    const strippedPath = reqUrl.slice(SUBPATH.length) || '/';
    const forwardHeaders = { ...req.headers };
    delete forwardHeaders.cookie;
    delete forwardHeaders.authorization;
    forwardHeaders.host = `127.0.0.1:${appPort}`;

    const proxyReq = http.request(
      {
        hostname: '127.0.0.1',
        port: appPort,
        path: strippedPath,
        method: req.method,
        headers: forwardHeaders,
      },
      (proxyRes) => {
        const resHeaders = { ...proxyRes.headers };
        delete resHeaders['set-cookie'];
        res.writeHead(proxyRes.statusCode || 500, resHeaders);
        proxyRes.pipe(res);
      }
    );

    proxyReq.on('error', (err) => {
      res.writeHead(502);
      res.end(String(err));
    });
    req.pipe(proxyReq);
  });

  await new Promise((resolve) => proxyServer.listen(0, '127.0.0.1', resolve));
  const proxyPort = proxyServer.address().port;

  return {
    directUrl: `http://127.0.0.1:${appPort}`,
    subpathUrl: `http://127.0.0.1:${proxyPort}${SUBPATH}/`,
    close: async () => {
      await new Promise((resolve) => proxyServer.close(resolve));
      await new Promise((resolve) => appServer.close(resolve));
      db.close();
    },
  };
}

async function assertNoHorizontalOverflow(page, label) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  assert.ok(
    metrics.scrollWidth <= metrics.innerWidth,
    `${label}: horizontal overflow detected (${metrics.scrollWidth}px > ${metrics.innerWidth}px)`
  );
}

async function run() {
  const env = await startAppAndReverseProxy();
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  try {
    // 1. Direct localhost — Desktop 1440x900
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('response', (r) => {
        if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`);
      });

      await page.goto(`${env.directUrl}/`, { waitUntil: 'networkidle' });
      const forwarding = await page.getByTestId('forwarding-email').textContent();
      assert.ok(forwarding?.includes('miller-family@in.backpackbrief.app'));
      await page.getByRole('heading', { name: '3rd Grade Discovery Science Museum Field Trip' }).waitFor();

      // Test kid filter pill
      await page.getByRole('button', { name: 'Leo' }).click();
      await page.getByRole('heading', { name: 'Little League Athletics Batting Practice' }).waitFor();

      await assertNoHorizontalOverflow(page, 'Direct Desktop 1440x900');
      assert.deepEqual(errors, [], `Direct desktop errors: ${errors.join('; ')}`);
      await context.close();
      console.log('✓ E2E Direct localhost Desktop (1440x900)');
    }

    // 2. Direct localhost — Mobile 390x844
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await page.goto(`${env.directUrl}/`, { waitUntil: 'networkidle' });
      await page.getByTestId('forwarding-email').waitFor();
      await assertNoHorizontalOverflow(page, 'Direct Mobile 390x844');

      // Mobile menu toggle opens and navigates cleanly
      await page.getByRole('button', { name: 'Open navigation menu' }).click();
      await page.locator('#mobile-nav-panel').getByRole('link', { name: '2-Min Onboarding' }).click();
      await page.getByRole('heading', { name: '2-Minute Household Setup' }).waitFor();
      await assertNoHorizontalOverflow(page, 'Direct Mobile Onboarding 390x844');
      await context.close();
      console.log('✓ E2E Direct localhost Mobile (390x844)');
    }

    // 3. Subpath /preview/backpackbrief/ with Cookie & Authorization STRIPPED — Full Signup + 2-Min Onboarding + Reload Persistence
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('response', (r) => {
        if (r.status() >= 400) {
          errors.push(`HTTP ${r.status()} ${r.url()}`);
        }
      });

      await page.goto(env.subpathUrl, { waitUntil: 'networkidle' });
      await page.getByTestId('forwarding-email').waitFor();
      assert.ok(page.url().includes('/preview/backpackbrief/'));

      // Start a brand-new household via Signup
      await page.getByRole('button', { name: 'Start Your Own Household' }).click();
      assert.ok(page.url().includes('/preview/backpackbrief/signup'));

      await page.getByLabel('Your full name').fill('Morgan Patel');
      await page.getByLabel('Household name (optional)').fill('Patel Family');
      await page.getByLabel('Email address').fill('morgan.patel@example.com');
      await page.getByLabel('Password', { exact: true }).fill('PatelFamily2026!');
      await page.getByLabel('Mobile phone for 7:00 AM SMS brief (optional)').fill('(555) 777-2201');
      await page.getByRole('button', { name: 'Create Household & Start 2-Min Setup' }).click();

      // Should land on Step 1 of 2-Minute Onboarding Wizard under /preview/backpackbrief/onboarding
      await page.getByRole('heading', { name: /1\. Claim your unique family forwarding address/ }).waitFor();
      assert.ok(page.url().includes('/preview/backpackbrief/onboarding'));

      await page.locator('#wizard-forwarding-handle').fill('patel-crew');
      await page.getByRole('button', { name: /Save & Continue to Parents/ }).click();

      // Step 2: Add Parent 2
      await page.getByRole('heading', { name: /2\. Configure both parents/ }).waitFor();
      await page.locator('#parent-2-name').fill('Priya Patel');
      await page.locator('#parent-2-email').fill('priya.patel@example.com');
      await page.locator('#parent-2-phone').fill('(555) 777-2202');
      await page.getByRole('button', { name: /Save Parents & Continue to Kids/ }).click();

      // Step 3: Add Kid & Activity
      await page.getByRole('heading', { name: /3\. Add your kids/ }).waitFor();
      await page.locator('#wizard-kid-name').fill('Aarav Patel');
      await page.locator('#wizard-kid-grade').fill('2nd Grade');
      await page.locator('#wizard-kid-school').fill('Oakridge Elementary');
      await page.getByRole('button', { name: 'Add child' }).click();
      await page.locator('.roster-name', { hasText: 'Aarav Patel' }).waitFor();

      await page.locator('#wizard-act-name').fill('U8 Robotics Club');
      await page.getByRole('button', { name: 'Add activity' }).click();
      await page.locator('.roster-name', { hasText: 'U8 Robotics Club' }).waitFor();

      await page.getByRole('button', { name: /Finish Setup & Open Week View/ }).click();
      await page.getByTestId('forwarding-email').waitFor();

      const newEmail = await page.getByTestId('forwarding-email').textContent();
      assert.ok(newEmail?.includes('patel-crew@in.backpackbrief.app'));
      await page.getByText('Priya Patel').first().waitFor();
      await page.getByText('Aarav Patel').first().waitFor();
      await page.getByText('U8 Robotics Club').first().waitFor();

      // Hard reload under subpath (with Cookie stripped!) to verify X-Session-Token + SQLite persistence
      await page.reload({ waitUntil: 'networkidle' });
      const reloadedEmail = await page.getByTestId('forwarding-email').textContent();
      assert.ok(reloadedEmail?.includes('patel-crew@in.backpackbrief.app'));
      await page.getByText('Priya Patel').first().waitFor();

      // Deep route hard load under /preview/backpackbrief/join/ms-carter-3rd-grade
      await page.goto(`${env.subpathUrl}join/ms-carter-3rd-grade`, { waitUntil: 'networkidle' });
      await page.getByText('ms-carter-3rd-grade').waitFor();

      await assertNoHorizontalOverflow(page, 'Subpath Desktop 1440x900');
      assert.deepEqual(errors, [], `Subpath errors: ${errors.join('; ')}`);
      await context.close();
      console.log('✓ E2E Subpath /preview/backpackbrief/ Signup + Onboarding + Reload + Deep Route');
    }

    // 4. Subpath Mobile 390x844
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      await page.goto(env.subpathUrl, { waitUntil: 'networkidle' });
      await page.getByTestId('forwarding-email').waitFor();
      await assertNoHorizontalOverflow(page, 'Subpath Mobile 390x844');
      await context.close();
      console.log('✓ E2E Subpath Mobile (390x844)');
    }
  } finally {
    await browser.close();
    await env.close();
  }
}

run().catch((err) => {
  console.error('E2E failed:', err);
  process.exit(1);
});
