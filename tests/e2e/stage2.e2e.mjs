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
    // 1. Subpath /preview/backpackbrief/ Desktop 1440x900 — All 3 Ingestion Pipes + 1-Tap Review Queue + Reload Persistence
    {
      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('response', (r) => {
        if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`);
      });

      await page.goto(env.subpathUrl, { waitUntil: 'networkidle' });
      await page.getByTestId('forwarding-email').waitFor();

      // Open Universal Ingestion Hub
      await page.getByRole('button', { name: /Ingest & Test Pipes/ }).click();
      await page.getByRole('heading', { name: 'Universal Ingestion Hub' }).waitFor();
      assert.ok(page.url().includes('/preview/backpackbrief/inbox'));

      // Pipe 1: 1-click Messy PTA Newsletter demo
      await page.getByRole('button', { name: /Load Demo: Messy PTA Newsletter/ }).click();
      await page.getByRole('button', { name: /Parse Email \/ PDF/ }).click();
      await page.getByTestId('text-ingest-result').waitFor();
      await page.getByTestId('text-ingest-result').getByText(/Tie-Dye Spirit Day/i).first().waitFor();

      // Pipe 2: Sports .ics / webcal Poller + Rainout Diff
      await page.getByRole('tab', { name: /Sports \.ics \/ webcal Poller/ }).click();
      await page.getByRole('button', { name: /1\. Sync Wildcats Baseline \.ics/ }).click();
      await page.getByTestId('ics-diff-result').getByText('+3 Added').waitFor();

      await page.getByRole('button', { name: /2\. Poll Rainout & Cancellation Diff/ }).click();
      await page.getByTestId('ics-diff-result').getByText('1 Updated / Moved').waitFor();
      await page.getByTestId('ics-diff-result').getByText('1 Cancelled').waitFor();
      await page.getByTestId('ics-diff-result').getByText(/Westside Turf Complex/i).first().waitFor();

      // Pipe 3: Paper Flyer & Coach GroupMe Screenshot Capture
      await page.getByRole('tab', { name: /Paper Flyer & Chat Capture/ }).click();
      await page.getByRole('button', { name: /Load Demo: Coach GroupMe Screenshot/ }).click();
      await page.locator('.screenshot-preview-img').waitFor();
      await page.getByRole('button', { name: /Extract Events from Capture/ }).click();
      await page.getByTestId('text-ingest-result').last().getByText(/Northside Soccer Complex/i).first().waitFor();

      await assertNoHorizontalOverflow(page, 'Stage 2 Subpath Desktop Ingestion Hub');

      // Navigate to 1-Tap Review Queue
      await page.locator('.desktop-nav').getByRole('link', { name: /Review/ }).click();
      await page.getByRole('heading', { name: /1-Tap Low-Confidence Review Queue/ }).waitFor();
      assert.ok(page.url().includes('/preview/backpackbrief/review'));

      const firstCard = page.locator('[data-testid^="review-card-"]').first();
      await firstCard.waitFor();

      // Inspect verbatim citation in full source
      const inspectToggle = firstCard.locator('summary', { hasText: 'Inspect verbatim citation in full source' });
      if (await inspectToggle.count()) {
        await inspectToggle.click();
        await firstCard.locator('.source-context-pre').waitFor();
      }

      // Edit & Save + Approve on first card
      await firstCard.getByRole('button', { name: 'Edit Details' }).click();
      const titleInput = firstCard.getByLabel('Event title');
      await titleInput.fill('Parent Approved Rainout Update');
      await firstCard.getByRole('button', { name: 'Save & Approve' }).click();
      await page.getByText(/Approved "Parent Approved Rainout Update"/).waitFor();

      // Dismiss and then Restore next card
      const secondCard = page.locator('[data-testid^="review-card-"]').first();
      await secondCard.getByRole('button', { name: 'Dismiss' }).click();
      await page.getByRole('heading', { name: 'Recently Dismissed' }).waitFor();
      await page.getByRole('button', { name: 'Restore' }).first().click();
      await page.getByText(/Restored .* back to the Review Queue/).waitFor();

      await assertNoHorizontalOverflow(page, 'Stage 2 Subpath Desktop Review Queue');

      // Navigate to Week Overview and verify approved item persisted across hard reload
      await page.locator('.desktop-nav').getByRole('link', { name: /Week/ }).click();
      await page.getByRole('heading', { name: 'Parent Approved Rainout Update' }).waitFor();

      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: 'Parent Approved Rainout Update' }).waitFor();

      assert.deepEqual(errors, [], `Stage 2 Subpath Desktop errors: ${errors.join('; ')}`);
      await context.close();
      console.log('✓ E2E Stage 2 Subpath Desktop: All 3 Pipes + Rainout Diff + Review Queue + Reload');
    }

    // 2. Subpath Mobile 390x844 — Zero horizontal overflow across /inbox and /review
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));

      await page.goto(`${env.subpathUrl}inbox`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: 'Universal Ingestion Hub' }).waitFor();
      await assertNoHorizontalOverflow(page, 'Stage 2 Subpath Mobile /inbox');

      await page.goto(`${env.subpathUrl}review`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: /1-Tap Low-Confidence Review Queue/ }).waitFor();
      await assertNoHorizontalOverflow(page, 'Stage 2 Subpath Mobile /review');

      assert.deepEqual(errors, [], `Stage 2 Mobile errors: ${errors.join('; ')}`);
      await context.close();
      console.log('✓ E2E Stage 2 Subpath Mobile (390x844): Zero Overflow on /inbox and /review');
    }
  } finally {
    await browser.close();
    await env.close();
  }
}

run().catch((err) => {
  console.error('Stage 2 E2E failed:', err);
  process.exit(1);
});
