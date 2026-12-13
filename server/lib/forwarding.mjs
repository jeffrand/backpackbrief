import crypto from 'node:crypto';

export const FORWARDING_DOMAIN = 'in.backpackbrief.app';

export function normalizeLocalPart(rawInput) {
  const cleaned = String(rawInput || '')
    .toLowerCase()
    .replace(/@.*$/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);

  return cleaned || 'family';
}

export function buildForwardingEmail(localPart) {
  return `${localPart}@${FORWARDING_DOMAIN}`;
}

export function isValidLocalPart(localPart) {
  return /^[a-z0-9](?:[a-z0-9-]{1,30}[a-z0-9])$/.test(localPart);
}

export function generateUniqueForwardingAddress(db, seedName = 'family', excludeHouseholdId = null) {
  const base = normalizeLocalPart(seedName);

  const isTaken = (candidate) => {
    const row = excludeHouseholdId
      ? db
          .prepare('SELECT id FROM households WHERE forwarding_local_part = ? AND id != ?')
          .get(candidate, excludeHouseholdId)
      : db
          .prepare('SELECT id FROM households WHERE forwarding_local_part = ?')
          .get(candidate);
    return Boolean(row);
  };

  if (isValidLocalPart(base) && !isTaken(base)) {
    return {
      localPart: base,
      email: buildForwardingEmail(base),
    };
  }

  for (let i = 0; i < 20; i++) {
    const suffix = crypto.randomBytes(2).toString('hex');
    const trimmedBase = base.slice(0, 26);
    const candidate = `${trimmedBase}-${suffix}`;
    if (isValidLocalPart(candidate) && !isTaken(candidate)) {
      return {
        localPart: candidate,
        email: buildForwardingEmail(candidate),
      };
    }
  }

  const fallback = `family-${crypto.randomBytes(4).toString('hex')}`;
  return {
    localPart: fallback,
    email: buildForwardingEmail(fallback),
  };
}
