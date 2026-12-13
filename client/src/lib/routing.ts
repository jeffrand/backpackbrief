import { useCallback, useEffect, useState } from 'react';
import {
  detectBasePath as rawDetectBasePath,
  getAppRoute as rawGetAppRoute,
  resolveApiUrl as rawResolveApiUrl,
  toAppHref as rawToAppHref,
} from '../../../shared/routing.mjs';

export function detectBasePath(pathname = window.location.pathname): string {
  return rawDetectBasePath(pathname);
}

export function getAppRoute(pathname = window.location.pathname, basePath?: string): string {
  return rawGetAppRoute(pathname, basePath ?? detectBasePath(pathname));
}

export function toAppHref(route: string, basePath = detectBasePath()): string {
  return rawToAppHref(route, basePath);
}

export function resolveApiUrl(endpoint: string, basePath = detectBasePath()): string {
  return rawResolveApiUrl(endpoint, basePath, window.location.origin);
}

export function useAppRouter() {
  const [basePath] = useState<string>(() => detectBasePath(window.location.pathname));
  const [route, setRoute] = useState<string>(() =>
    getAppRoute(window.location.pathname, detectBasePath(window.location.pathname))
  );

  useEffect(() => {
    const onPopState = () => {
      setRoute(getAppRoute(window.location.pathname, basePath));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [basePath]);

  const navigate = useCallback(
    (nextRoute: string, options?: { replace?: boolean }) => {
      const targetHref = toAppHref(nextRoute, basePath);
      if (options?.replace) {
        window.history.replaceState({}, '', targetHref);
      } else {
        window.history.pushState({}, '', targetHref);
      }
      setRoute(getAppRoute(targetHref, basePath));
      window.scrollTo({ top: 0, behavior: 'auto' });
    },
    [basePath]
  );

  const hrefFor = useCallback((r: string) => toAppHref(r, basePath), [basePath]);

  return { basePath, route, navigate, hrefFor };
}
