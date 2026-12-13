import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import { chromium } from 'playwright-core';
import { openDatabase } from '../../server/db/index.mjs';
import { createApp } from '../../server/app.mjs';
import { validateRfc5545Ics } from '../../server/lib/icsGenerator.mjs';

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
    // 1. Subpath /preview/backpackbrief/ Desktop 1440x900 — RFC 5545 Invites, SEQUENCE Bump, METHOD:CANCEL, .ics Download & 7:00 AM Action Brief
    {
      const context = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        acceptDownloads: true,
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('response', (r) => {
        if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`);
      });

      await page.goto(env.subpathUrl, { waitUntil: 'networkidle' });
      await page.getByTestId('forwarding-email').waitFor();

      // Navigate to Parent Dispatches via desktop nav
      await page.locator('.desktop-nav').getByRole('link', { name: 'Dispatches' }).click();
      await page.getByRole('heading', { name: /RFC 5545 Invites & Parent Dispatch Log/ }).waitFor();
      assert.ok(page.url().includes('/preview/backpackbrief/dispatches'));

      // Verify Sandbox provider indicator and live RFC 5545 preview
      await page.getByTestId('delivery-provider-strip').getByText('Email: SANDBOX').waitFor();
      const liveIcs = await page.getByTestId('live-ics-preview').textContent();
      assert.ok(liveIcs?.includes('BEGIN:VCALENDAR'));
      assert.ok(liveIcs?.includes('METHOD:REQUEST'));
      assert.ok(liveIcs?.includes('ORGANIZER;'));
      assert.ok(liveIcs?.includes('sarah.miller@example.com'));
      assert.ok(liveIcs?.includes('david.miller@example.com'));

      // Select U10 Wildcats Soccer Practice (evt_demo_2) and send SEQUENCE-bumped update
      await page.locator('#dispatch-event-select').selectOption('evt_demo_2');
      await page.locator('#dispatch-reason-input').fill('Moved to Westside Turf Field 4');
      await page.getByRole('button', { name: /Send Update \(METHOD:REQUEST/ }).click();
      await page.getByText(/Dispatched RFC 5545 METHOD:REQUEST \(SEQ 1\)/).waitFor();

      // Send Rainout Cancel (METHOD:CANCEL, SEQ 2)
      await page.locator('#dispatch-reason-input').fill('Heavy lightning — field closed');
      await page.getByRole('button', { name: /Send Rainout Cancel \(METHOD:CANCEL/ }).click();
      await page.getByText(/Sent RFC 5545 METHOD:CANCEL \(SEQ 2\)/).waitFor();

      const cancelCount = await page.getByTestId('dispatch-cancel-count').textContent();
      assert.equal(cancelCount?.trim(), '2');

      // Download the .ics file directly and validate RFC 5545 structure
      const downloadPromise = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Download .ics' }).first().click();
      const download = await downloadPromise;
      assert.ok(download.suggestedFilename().endsWith('.ics'));
      const downloadPath = await download.path();
      assert.ok(downloadPath, 'Expected downloaded .ics path');
      const downloadedIcs = fs.readFileSync(downloadPath, 'utf8');
      const icsValidation = validateRfc5545Ics(downloadedIcs);
      assert.equal(icsValidation.valid, true, icsValidation.errors.join('; '));
      assert.ok(icsValidation.unfoldedLines.join('\n').includes('METHOD:CANCEL'));
      assert.ok(icsValidation.unfoldedLines.join('\n').includes('SEQUENCE:2'));

      await assertNoHorizontalOverflow(page, 'Stage 3 Subpath Desktop /dispatches');

      // Navigate to 7:00 AM Action Brief Previewer
      await page.locator('.desktop-nav').getByRole('link', { name: '7am Brief' }).click();
      await page.getByRole('heading', { name: /7:00 AM Action Brief Previewer/ }).waitFor();
      assert.ok(page.url().includes('/preview/backpackbrief/brief'));

      // Verify SMS Digest live preview includes pack/bring item & rainout cancellation alert
      const smsText = await page.getByTestId('brief-sms-preview').textContent();
      assert.ok(smsText?.includes('PACK / DO TODAY:'));
      assert.ok(smsText?.includes('$10 permission slip'));
      assert.ok(smsText?.includes('CHANGES & RAINOUTS:'));
      assert.ok(smsText?.includes('CANCELLED'));

      // Switch to Email Digest tab and verify email preview
      await page.getByRole('tab', { name: /Email Digest/ }).click();
      const emailPreview = await page.getByTestId('brief-email-preview').textContent();
      assert.ok(emailPreview?.includes('Pack, Bring & Wear Today'));
      assert.ok(emailPreview?.includes('Recent Changes & Rainouts'));

      // Send 7:00 AM Action Brief (SMS + Email) and verify recorded in Parent Dispatch Log after reload
      await page.getByRole('button', { name: /Send 7:00 AM Brief Now/ }).click();
      await page.getByText(/2 SMS \+ 2 Email recorded in Parent Dispatch Log/).waitFor();
      await assertNoHorizontalOverflow(page, 'Stage 3 Subpath Desktop /brief');

      await page.getByRole('button', { name: /View in Parent Dispatch Log/ }).click();
      await page.getByRole('heading', { name: /RFC 5545 Invites & Parent Dispatch Log/ }).waitFor();
      await page.getByTestId('dispatch-brief-count').filter({ hasText: /^4$/ }).waitFor();

      // Hard reload under subpath (with Cookie stripped!) to verify SQLite persistence
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: /RFC 5545 Invites & Parent Dispatch Log/ }).waitFor();
      await page.getByTestId('dispatch-brief-count').filter({ hasText: /^4$/ }).waitFor();

      assert.deepEqual(errors, [], `Stage 3 Subpath Desktop errors: ${errors.join('; ')}`);
      await context.close();
      console.log('✓ E2E Stage 3 Subpath Desktop: RFC 5545 Invites + Cancel + .ics Download + 7am Brief + Reload');
    }

    // 2. Subpath Mobile 390x844 — Zero horizontal overflow across /, /dispatches, and /brief
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));

      await page.goto(env.subpathUrl, { waitUntil: 'networkidle' });
      await page.getByTestId('forwarding-email').waitFor();
      await assertNoHorizontalOverflow(page, 'Stage 3 Subpath Mobile /');

      await page.goto(`${env.subpathUrl}dispatches`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: /RFC 5545 Invites & Parent Dispatch Log/ }).waitFor();
      await assertNoHorizontalOverflow(page, 'Stage 3 Subpath Mobile /dispatches');

      await page.goto(`${env.subpathUrl}brief`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: /7:00 AM Action Brief Previewer/ }).waitFor();
      await assertNoHorizontalOverflow(page, 'Stage 3 Subpath Mobile /brief');

      assert.deepEqual(errors, [], `Stage 3 Mobile errors: ${errors.join('; ')}`);
      await context.close();
      console.log('✓ E2E Stage 3 Subpath Mobile (390x844): Zero Overflow on /, /dispatches, and /brief');
    }
  } finally {
    await browser.close();
    await env.close();
  }
}

run().catch((err) => {
  console.error('Stage 3 E2E failed:', err);
  process.exit(1);
});
