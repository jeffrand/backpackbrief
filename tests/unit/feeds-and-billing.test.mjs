import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { openDatabase } from '../../server/db/index.mjs';
import {
  generateSharedFeedCalendarIcs,
  generateUniqueFeedSlug,
  isValidFeedSlug,
  normalizeFeedSlug,
  shouldHoldSharedFeedEvent,
} from '../../server/lib/sharedFeeds.mjs';
import {
  getBillingProviderStatus,
  verifyStripeWebhookSignature,
} from '../../server/lib/billing.mjs';
import { validateRfc5545Ics } from '../../server/lib/icsGenerator.mjs';

test('feed slug normalization, validation, and unique generation', () => {
  assert.equal(normalizeFeedSlug("Ms. Carter's 3rd Grade!"), 'ms-carter-s-3rd-grade');
  assert.equal(isValidFeedSlug('ms-carter-3rd-grade'), true);
  assert.equal(isValidFeedSlug('a'), false);
  assert.equal(isValidFeedSlug('-bad-slug-'), false);

  const db = openDatabase(':memory:');
  try {
    // Seeded slug already exists, so unique generator should suffix it
    const gen = generateUniqueFeedSlug(db, 'ms-carter-3rd-grade');
    assert.notEqual(gen.slug, 'ms-carter-3rd-grade');
    assert.ok(gen.slug.startsWith('ms-carter-3rd-grade-'));
    assert.ok(gen.forwardingEmail.endsWith('@in.backpackbrief.app'));
  } finally {
    db.close();
  }
});

test('shared feed trust gate auto-dispatches >=85% standard events and holds low-confidence or rainout updates', () => {
  const highConfEvent = {
    title: '3rd Grade Poetry Showcase',
    confidence: 94,
    eventType: 'event',
    icsMethod: 'REQUEST',
    sourceQuote: 'Wednesday 10:00 AM is our Poetry Showcase in the Library.',
  };
  assert.equal(shouldHoldSharedFeedEvent(highConfEvent, 85).hold, false);

  const lowConfEvent = {
    title: 'Optional Volunteer Setup',
    confidence: 76,
    eventType: 'action_item',
    icsMethod: 'REQUEST',
    sourceQuote: 'Volunteers may meet Thursday afternoon pending cafeteria availability.',
  };
  assert.equal(shouldHoldSharedFeedEvent(lowConfEvent, 85).hold, true);

  const rainoutEvent = {
    title: 'Practice Moved to Westside Turf Field 4',
    confidence: 95,
    eventType: 'change_alert',
    icsMethod: 'REQUEST',
    sourceQuote: 'Heavy rain tonight — Thursday soccer practice is moved to Westside Turf Complex.',
  };
  assert.equal(shouldHoldSharedFeedEvent(rainoutEvent, 85).hold, true);
});

test('generateSharedFeedCalendarIcs emits valid multi-event RFC 5545 METHOD:PUBLISH calendar', () => {
  const feed = {
    slug: 'ms-carter-3rd-grade',
    name: "Ms. Carter's 3rd Grade",
    organization: 'Oakridge Elementary',
    organizerName: 'Sarah Miller',
  };
  const now = new Date();
  const events = [
    {
      id: 'evt_1',
      icsUid: 'evt-1@backpackbrief.app',
      icsSequence: 0,
      icsMethod: 'REQUEST',
      title: 'Science Museum Field Trip',
      startAt: now.toISOString(),
      endAt: new Date(now.getTime() + 2 * 60 * 60 * 1000).toISOString(),
      allDay: false,
      location: 'Discovery Science Museum',
      actionRequired: 'Bring $10 permission slip & sack lunch',
      sourceQuote: 'Bring $10 permission slip',
    },
    {
      id: 'evt_2',
      icsUid: 'evt-2@backpackbrief.app',
      icsSequence: 0,
      icsMethod: 'REQUEST',
      title: 'Green & Gold Spirit Day',
      startAt: now.toISOString(),
      endAt: now.toISOString(),
      allDay: true,
      location: 'Oakridge Elementary',
      actionRequired: 'Wear green shirt',
      sourceQuote: 'Friday is Spirit Day',
    },
  ];

  const bundle = generateSharedFeedCalendarIcs(feed, events);
  assert.ok(bundle.fileName.endsWith('.ics'));
  assert.ok(bundle.icsContent.includes('METHOD:PUBLISH'));
  assert.ok(bundle.icsContent.includes('BEGIN:VEVENT'));
  assert.ok(bundle.icsContent.includes('VALUE=DATE:'));
  // Ensure 75-octet CRLF folding holds on every line
  const rawLines = bundle.icsContent.split('\r\n').filter(Boolean);
  for (const line of rawLines) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `Line exceeded 75 octets: ${line}`);
  }
  const validation = validateRfc5545Ics(bundle.icsContent);
  assert.equal(validation.unfoldedLines.filter((l) => l === 'BEGIN:VEVENT').length, 2);
});

test('billing provider detection and Stripe webhook HMAC-SHA256 verification', () => {
  const sandboxStatus = getBillingProviderStatus({});
  assert.equal(sandboxStatus.mode, 'sandbox');
  assert.equal(sandboxStatus.isSandbox, true);
  assert.equal(sandboxStatus.stripeConfigured, false);

  const liveStatus = getBillingProviderStatus({
    STRIPE_SECRET_KEY: 'sk_test_fake',
    STRIPE_PRICE_MONTHLY: 'price_monthly',
    STRIPE_PRICE_ANNUAL: 'price_annual',
    STRIPE_WEBHOOK_SECRET: 'whsec_test',
  });
  assert.equal(liveStatus.mode, 'stripe');
  assert.equal(liveStatus.stripeConfigured, true);

  const secret = 'whsec_unit_test_secret';
  const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: {} } });
  const ts = '1700000000';
  const sig = crypto.createHmac('sha256', secret).update(`${ts}.${payload}`, 'utf8').digest('hex');

  assert.equal(verifyStripeWebhookSignature(payload, `t=${ts},v1=${sig}`, secret), true);
  assert.equal(verifyStripeWebhookSignature(payload, `t=${ts},v1=deadbeef`, secret), false);
  assert.equal(verifyStripeWebhookSignature('{"tampered":true}', `t=${ts},v1=${sig}`, secret), false);
});
