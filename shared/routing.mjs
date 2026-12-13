const KNOWN_SINGLE_ROUTES = [
  'onboarding',
  'household',
  'login',
  'signup',
  'inbox',
  'review',
  'dispatches',
  'brief',
  'feeds',
  'billing',
];

const KNOWN_ROUTE_PATTERNS = [
  /\/join\/[^/]+\/?$/,
  new RegExp(`/(?:${KNOWN_SINGLE_ROUTES.join('|')})/?$`),
];

export function detectBasePath(rawPathname = '/') {
  const clean = String(rawPathname || '/').split(/[?#]/)[0] || '/';

  for (const pattern of KNOWN_ROUTE_PATTERNS) {
    const match = clean.match(pattern);
    if (match && typeof match.index === 'number') {
      const prefix = clean.slice(0, match.index).replace(/\/+$/, '');
      return prefix;
    }
  }

  const trimmed = clean.replace(/\/+$/, '');
  return trimmed === '' ? '' : trimmed;
}

export function getAppRoute(rawPathname = '/', basePath = detectBasePath(rawPathname)) {
  const clean = String(rawPathname || '/').split(/[?#]/)[0] || '/';
  let rest = clean;
  if (basePath && rest.startsWith(basePath)) {
    rest = rest.slice(basePath.length);
  }
  rest = rest.replace(/\/+$/, '');
  if (!rest) return '/';
  return rest.startsWith('/') ? rest : `/${rest}`;
}

export function toAppHref(route, basePath = '') {
  const normalizedBase = String(basePath || '').replace(/\/+$/, '');
  const cleanRoute = String(route || '/').startsWith('/')
    ? String(route || '/')
    : `/${route}`;

  if (cleanRoute === '/') {
    return normalizedBase ? `${normalizedBase}/` : '/';
  }

  return `${normalizedBase}${cleanRoute}`;
}

export function resolveApiUrl(endpoint, basePath = '', origin = 'http://127.0.0.1') {
  const normalizedBase = String(basePath || '').replace(/\/+$/, '');
  const cleanEndpoint = String(endpoint || '')
    .replace(/^\/+/, '')
    .replace(/^\.\/api\//, '')
    .replace(/^api\//, '');

  const mountRoot = `${origin}${normalizedBase ? `${normalizedBase}/` : '/'}`;
  const resolved = new URL(`./api/${cleanEndpoint}`, mountRoot);
  return `${resolved.pathname}${resolved.search}`;
}
