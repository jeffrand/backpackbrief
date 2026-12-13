export function detectBasePath(rawPathname?: string): string;
export function getAppRoute(rawPathname?: string, basePath?: string): string;
export function toAppHref(route: string, basePath?: string): string;
export function resolveApiUrl(endpoint: string, basePath?: string, origin?: string): string;
