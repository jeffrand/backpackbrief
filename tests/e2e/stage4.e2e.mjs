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
    // 1. Direct localhost Desktop (1440x900): Shared Feeds Hub -> Create Feed -> Public /join/:slug -> Billing Sandbox Checkout -> Reload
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

      await page.goto(`${env.directUrl}/`, { waitUntil: 'networkidle' });
      await page.getByTestId('forwarding-email').waitFor();
      await assertNoHorizontalOverflow(page, 'Stage 4 Direct Desktop /');

      // Navigate to Shared Feeds Hub
      await page.locator('.desktop-nav').getByRole('link', { name: 'Feeds' }).click();
      await page.getByRole('heading', { name: /Shared Classroom & Team Feeds/ }).waitFor();
      await page.getByTestId('feeds-total-families').filter({ hasText: /^40$/ }).waitFor();

      // Search 20+ family roster
      await page.locator('#roster-search').fill('Elena Alvarez');
      await page.getByTestId('feed-subscriber-roster').getByText('elena.alvarez@example.com').waitFor();
      await page.locator('#roster-search').fill('');

      // Create a new shared feed
      await page.getByRole('button', { name: 'Create Shared Feed' }).click();
      await page.locator('#new-feed-name').fill('Oakridge 5th Grade Band');
      await page.locator('#new-feed-slug').fill('oakridge-5th-band');
      await page.locator('#new-feed-category').selectOption('music');
      await page.locator('#new-feed-org').fill('Oakridge Elementary');
      await page.getByRole('button', { name: /Create Feed & Generate Viral Link/ }).click();
      await page.getByTestId('selected-feed-join-link').filter({ hasText: './join/oakridge-5th-band' }).waitFor();
      await assertNoHorizontalOverflow(page, 'Stage 4 Direct Desktop /feeds');

      // Navigate to Plan & Billing and upgrade to $49/yr Annual via Sandbox Checkout dialog
      await page.locator('.desktop-nav').getByRole('link', { name: 'Billing' }).click();
      await page.getByRole('heading', { name: /Household Plan & Billing/ }).waitFor();
      await page.getByTestId('billing-provider-strip').getByText('Billing Mode: SANDBOX').waitFor();

      await page.getByTestId('pricing-card-annual').getByRole('button', { name: /Upgrade — Pay \$49\/yr/ }).click();
      await page.getByTestId('sandbox-checkout-dialog').waitFor();
      await page.getByRole('button', { name: /Pay \$49\/yr \(Sandbox\)/ }).click();
      await page.getByTestId('current-plan-label').filter({ hasText: /Household Annual \(\$49\/yr\)/ }).waitFor();
      await page.getByTestId('current-plan-status').filter({ hasText: 'ACTIVE' }).waitFor();

      // Verify Dashboard KPI reflects active $49/yr Annual plan & persists across reload
      await page.locator('.desktop-nav').getByRole('link', { name: 'Week' }).click();
      await page.getByTestId('dashboard-plan-kpi').filter({ hasText: '$49/yr Annual' }).waitFor();
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByTestId('dashboard-plan-kpi').filter({ hasText: '$49/yr Annual' }).waitFor();

      await assertNoHorizontalOverflow(page, 'Stage 4 Direct Desktop /billing');
      assert.deepEqual(errors, [], `Stage 4 Direct Desktop errors: ${errors.join('; ')}`);
      await context.close();
      console.log('✓ E2E Stage 4 Direct Localhost Desktop: Shared Feeds + Billing Sandbox + Persistence');
    }

    // 2. Subpath /preview/backpackbrief/ Desktop (1440x900) — Unauthenticated Public /join/:slug Viral Signup + .ics Download + Organizer Trust-Gated Broadcast + Billing Lifecycle
    {
      // 2a. Fresh unauthenticated visitor lands directly on /preview/backpackbrief/join/ms-carter-3rd-grade
      const publicCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        acceptDownloads: true,
      });
      const publicPage = await publicCtx.newPage();
      const pubErrors = [];
      publicPage.on('pageerror', (e) => pubErrors.push(String(e)));
      publicPage.on('response', (r) => {
        if (r.status() >= 400) pubErrors.push(`HTTP ${r.status()} ${r.url()}`);
      });

      await publicPage.goto(`${env.subpathUrl}join/ms-carter-3rd-grade`, { waitUntil: 'networkidle' });
      await publicPage.getByRole('heading', { name: "Ms. Carter's 3rd Grade" }).waitFor();
      await publicPage.getByTestId('public-join-slug').filter({ hasText: 'ms-carter-3rd-grade' }).waitFor();
      await publicPage.getByTestId('public-feed-member-count').filter({ hasText: '22 families' }).waitFor();

      // Complete 15-second signup with parent + co-parent
      await publicPage.locator('#join-parent-name').fill('Jordan Taylor');
      await publicPage.locator('#join-parent-email').fill('jordan.taylor@example.com');
      await publicPage.locator('#join-parent-phone').fill('(555) 890-1234');
      await publicPage.locator('#join-kid-name').fill('Sam Taylor');
      await publicPage.locator('#join-include-coparent').check();
      await publicPage.locator('#join-coparent-name').fill('Casey Taylor');
      await publicPage.locator('#join-coparent-email').fill('casey.taylor@example.com');
      await publicPage.getByRole('button', { name: /Join Ms\. Carter's 3rd Grade/ }).click();

      await publicPage.getByTestId('public-join-success').waitFor();
      await publicPage.getByTestId('public-feed-member-count').filter({ hasText: '24 families' }).waitFor();

      // Download single event RFC 5545 .ics from public feed page and validate structure
      const dlPromise = publicPage.waitForEvent('download');
      await publicPage.getByRole('button', { name: 'Download .ics Invite' }).first().click();
      const dl = await dlPromise;
      assert.ok(dl.suggestedFilename().endsWith('.ics'));
      const dlPath = await dl.path();
      const dlContent = fs.readFileSync(dlPath, 'utf8');
      const validation = validateRfc5545Ics(dlContent);
      assert.equal(validation.valid, true, validation.errors.join('; '));
      assert.ok(dlContent.includes('METHOD:REQUEST'));

      await assertNoHorizontalOverflow(publicPage, 'Stage 4 Subpath Public /join/:slug Desktop');
      assert.deepEqual(pubErrors, [], `Public /join/:slug errors: ${pubErrors.join('; ')}`);
      await publicCtx.close();

      // 2b. Organizer under /preview/backpackbrief/ tests Trust-Gated Broadcast + 1-Tap Approval + Billing Lifecycle
      const orgCtx = await browser.newContext({
        viewport: { width: 1440, height: 900 },
        acceptDownloads: true,
      });
      const page = await orgCtx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('response', (r) => {
        if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`);
      });

      await page.goto(`${env.subpathUrl}feeds`, { waitUntil: 'networkidle' });
      await page.getByRole('heading', { name: /Shared Classroom & Team Feeds/ }).waitFor();
      assert.ok(page.url().includes('/preview/backpackbrief/feeds'));

      // Verify Jordan Taylor appears in the 24-family roster!
      await page.locator('#roster-search').fill('Jordan Taylor');
      await page.getByTestId('feed-subscriber-roster').getByText('jordan.taylor@example.com').waitFor();
      await page.locator('#roster-search').fill('');

      // Run Demo Classroom Broadcast (auto-dispatches >=85% + holds tentative item)
      await page.getByRole('button', { name: /Load Demo: Classroom Weekly Update/ }).click();
      await page.getByRole('button', { name: /Parse & Trust-Gate for 24 Families/ }).click();
      await page.getByTestId('feed-broadcast-result').waitFor();

      // Approve & broadcast a held item to all 24 families
      await page.getByRole('button', { name: /Approve & Broadcast to 24 Families/ }).first().click();
      await page.getByText(/Broadcast RFC 5545 METHOD:REQUEST .* to 24 subscribed families/).waitFor();

      // Billing full Sandbox transition under subpath: Switch -> Cancel -> Reactivate -> Reload
      await page.locator('.desktop-nav').getByRole('link', { name: 'Billing' }).click();
      await page.getByRole('heading', { name: /Household Plan & Billing/ }).waitFor();
      assert.ok(page.url().includes('/preview/backpackbrief/billing'));

      await page.getByTestId('pricing-card-monthly').getByRole('button', { name: /Switch to Household Monthly/ }).click();
      await page.getByTestId('current-plan-label').filter({ hasText: /Household Monthly \(\$6\/mo\)/ }).waitFor();

      await page.getByRole('button', { name: 'Cancel Subscription' }).click();
      await page.locator('#cancel-reason-input').fill('Testing sandbox cancel');
      await page.getByRole('button', { name: 'Confirm Cancel Plan' }).click();
      await page.getByTestId('current-plan-status').filter({ hasText: 'CANCELED' }).waitFor();

      await page.getByRole('button', { name: /Reactivate Annual \(\$49\/yr\)/ }).first().click();
      await page.getByTestId('current-plan-label').filter({ hasText: /Household Annual \(\$49\/yr\)/ }).waitFor();

      // Hard reload under subpath (Cookie stripped) confirms SQLite persistence
      await page.reload({ waitUntil: 'networkidle' });
      await page.getByTestId('current-plan-label').filter({ hasText: /Household Annual \(\$49\/yr\)/ }).waitFor();
      await assertNoHorizontalOverflow(page, 'Stage 4 Subpath Desktop /billing');

      assert.deepEqual(errors, [], `Stage 4 Subpath Desktop errors: ${errors.join('; ')}`);
      await orgCtx.close();
      console.log('✓ E2E Stage 4 Subpath /preview/backpackbrief/ Desktop: Public /join/:slug + Trust-Gated Broadcast + Full Billing Lifecycle');
    }

    // 3. Full V1 Responsive Mobile Sweep (390x844) under /preview/backpackbrief/ — Zero Horizontal Overflow & Zero Errors
    {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('response', (r) => {
        if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.url()}`);
      });

      const routesToCheck = [
        { path: '', heading: /This Week/i },
        { path: 'inbox', heading: /Universal Ingestion Hub/i },
        { path: 'review', heading: /1-Tap Low-Confidence Review Queue/i },
        { path: 'dispatches', heading: /RFC 5545 Invites & Parent Dispatch Log/i },
        { path: 'brief', heading: /7:00 AM Action Brief Previewer/i },
        { path: 'feeds', heading: /Shared Classroom & Team Feeds/i },
        { path: 'billing', heading: /Household Plan & Billing/i },
        { path: 'onboarding', heading: /2-Minute Household Setup/i },
        { path: 'household', heading: /Household & Delivery Settings/i },
        { path: 'join/ms-carter-3rd-grade', heading: /Ms\. Carter's 3rd Grade/i },
      ];

      for (const r of routesToCheck) {
        await page.goto(`${env.subpathUrl}${r.path}`, { waitUntil: 'networkidle' });
        await page.getByRole('heading', { name: r.heading }).first().waitFor();
        await assertNoHorizontalOverflow(page, `Full V1 Mobile 390x844 /${r.path}`);
      }

      assert.deepEqual(errors, [], `Full V1 Mobile Sweep errors: ${errors.join('; ')}`);
      await context.close();
      console.log('✓ E2E Stage 4 Full V1 Subpath Mobile Sweep (390x844): Zero Overflow across all 10 routes');
    }
  } finally {
    await browser.close();
    await env.close();
  }
}

run().catch((err) => {
  console.error('Stage 4 E2E failed:', err);
  process.exit(1);
});
