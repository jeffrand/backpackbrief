import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectBasePath,
  getAppRoute,
  resolveApiUrl,
  toAppHref,
} from '../../shared/routing.mjs';
import {
  generateUniqueForwardingAddress,
  isValidLocalPart,
  normalizeLocalPart,
} from '../../server/lib/forwarding.mjs';
import { hashPassword, verifyPassword } from '../../server/lib/auth.mjs';
import { openDatabase } from '../../server/db/index.mjs';

test('subpath routing detects mount base on localhost and /preview/backpackbrief/', () => {
  assert.equal(detectBasePath('/'), '');
  assert.equal(detectBasePath('/onboarding'), '');
  assert.equal(detectBasePath('/household'), '');
  assert.equal(detectBasePath('/join/ms-carter-3rd-grade'), '');

  assert.equal(detectBasePath('/preview/backpackbrief'), '/preview/backpackbrief');
  assert.equal(detectBasePath('/preview/backpackbrief/'), '/preview/backpackbrief');
  assert.equal(detectBasePath('/preview/backpackbrief/onboarding'), '/preview/backpackbrief');
  assert.equal(
    detectBasePath('/preview/backpackbrief/join/u10-wildcats-soccer'),
    '/preview/backpackbrief'
  );
  assert.equal(detectBasePath('/custom/mount/join/team-a'), '/custom/mount');
});

test('getAppRoute and toAppHref preserve mount prefix cleanly', () => {
  assert.equal(getAppRoute('/preview/backpackbrief/'), '/');
  assert.equal(getAppRoute('/preview/backpackbrief/onboarding'), '/onboarding');
  assert.equal(
    getAppRoute('/preview/backpackbrief/join/ms-carter-3rd-grade'),
    '/join/ms-carter-3rd-grade'
  );

  assert.equal(toAppHref('/', ''), '/');
  assert.equal(toAppHref('/onboarding', ''), '/onboarding');
  assert.equal(toAppHref('/', '/preview/backpackbrief'), '/preview/backpackbrief/');
  assert.equal(
    toAppHref('/onboarding', '/preview/backpackbrief'),
    '/preview/backpackbrief/onboarding'
  );
  assert.equal(
    toAppHref('/join/ms-carter-3rd-grade', '/preview/backpackbrief'),
    '/preview/backpackbrief/join/ms-carter-3rd-grade'
  );
});

test('resolveApiUrl resolves relative ./api/... against detected mount root', () => {
  assert.equal(resolveApiUrl('auth/me', ''), '/api/auth/me');
  assert.equal(resolveApiUrl('./api/household/dashboard', ''), '/api/household/dashboard');
  assert.equal(
    resolveApiUrl('auth/me', '/preview/backpackbrief'),
    '/preview/backpackbrief/api/auth/me'
  );
  assert.equal(
    resolveApiUrl('household/kids/kid_123', '/preview/backpackbrief'),
    '/preview/backpackbrief/api/household/kids/kid_123'
  );
});

test('forwarding address normalization and uniqueness generation', () => {
  assert.equal(normalizeLocalPart('Miller Family!'), 'miller-family');
  assert.equal(normalizeLocalPart('  Carter@example.com '), 'carter');
  assert.equal(isValidLocalPart('miller-family'), true);
  assert.equal(isValidLocalPart('ab'), false);
  assert.equal(isValidLocalPart('-bad-'), false);

  const db = openDatabase(':memory:');
  try {
    // Seeded DB already uses 'miller-family', so generating for 'Miller Family' must produce a unique variant
    const generated = generateUniqueForwardingAddress(db, 'Miller Family');
    assert.notEqual(generated.localPart, 'miller-family');
    assert.match(generated.email, /^miller-family-[a-f0-9]{4}@in\.backpackbrief\.app$/);
  } finally {
    db.close();
  }
});

test('password hashing and timing-safe verification', () => {
  const hash = hashPassword('Backpack2026!');
  assert.ok(hash.startsWith('scrypt:'));
  assert.equal(verifyPassword('Backpack2026!', hash), true);
  assert.equal(verifyPassword('wrong-password', hash), false);
});
