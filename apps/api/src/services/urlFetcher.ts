import dns from 'node:dns/promises';
import net from 'node:net';
import { AppError } from '../utils/errors.js';

export type DnsLookupFn = (hostname: string) => Promise<Array<{ address: string; family: number }>>;

export interface FetchHtmlOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  lookupFn?: DnsLookupFn;
  fetchFn?: typeof fetch;
}

export interface FetchHtmlResult {
  finalUrl: string;
  html: string;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

function ipv4ToInt(ip: string): number {
  const parts = ip.split('.').map(Number);
  return (((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3]) >>> 0;
}

function inIpv4Cidr(ipInt: number, network: string, prefixLen: number): boolean {
  const netInt = ipv4ToInt(network);
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (netInt & mask);
}

const PRIVATE_IPV4_RANGES: Array<[string, number]> = [
  ['0.0.0.0', 8], // Current network
  ['10.0.0.0', 8], // RFC1918
  ['100.64.0.0', 10], // CGNAT / Shared address space
  ['127.0.0.0', 8], // Loopback
  ['169.254.0.0', 16], // Link-local & AWS/GCP metadata (169.254.169.254)
  ['172.16.0.0', 12], // RFC1918
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.0.2.0', 24], // TEST-NET-1
  ['192.168.0.0', 16], // RFC1918
  ['198.18.0.0', 15], // Benchmarking
  ['198.51.100.0', 24], // TEST-NET-2
  ['203.0.113.0', 24], // TEST-NET-3
  ['224.0.0.0', 4], // Multicast
  ['240.0.0.0', 4], // Reserved / Broadcast
];

export function isPrivateIp(rawIp: string): boolean {
  const ip = rawIp
    .replace(/^\[|\]$/g, '')
    .split('%')[0]
    .toLowerCase();
  const ipVersion = net.isIP(ip);

  if (ipVersion === 4) {
    const ipInt = ipv4ToInt(ip);
    return PRIVATE_IPV4_RANGES.some(([network, prefix]) => inIpv4Cidr(ipInt, network, prefix));
  }

  if (ipVersion === 6) {
    // Unspecified or loopback
    if (ip === '::' || ip === '::1') {
      return true;
    }

    // IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
    if (ip.startsWith('::ffff:')) {
      const mapped = ip.slice('::ffff:'.length);
      if (net.isIP(mapped) === 4) {
        return isPrivateIp(mapped);
      }
      const hexParts = mapped.split(':');
      if (hexParts.length === 2) {
        const hi = parseInt(hexParts[0], 16);
        const lo = parseInt(hexParts[1], 16);
        if (!Number.isNaN(hi) && !Number.isNaN(lo)) {
          const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
          return isPrivateIp(ipv4);
        }
      }
      return true;
    }

    // Unique local (fc00::/7), link-local (fe80::/10), multicast (ff00::/8)
    const firstHextet = parseInt(ip.split(':')[0] || '0', 16);
    if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7
    if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10
    if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8

    // Documentation range 2001:db8::/32
    if (ip.startsWith('2001:db8:')) return true;

    return false;
  }

  // Anything unparseable is treated as unsafe
  return true;
}

const defaultLookup: DnsLookupFn = async (hostname) => {
  const results = await dns.lookup(hostname, { all: true, verbatim: true });
  return results;
};

export async function assertSafeUrl(
  rawUrl: string,
  lookupFn: DnsLookupFn = defaultLookup,
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new AppError(400, 'INVALID_URL', 'Provided URL is not valid.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new AppError(400, 'INVALID_URL_PROTOCOL', 'Only http:// and https:// URLs are allowed.');
  }

  if (parsed.username || parsed.password) {
    throw new AppError(
      400,
      'INVALID_URL_CREDENTIALS',
      'URLs with embedded credentials are not allowed.',
    );
  }

  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal')
  ) {
    throw new AppError(400, 'SSRF_BLOCKED', 'Access to local or internal hosts is not permitted.');
  }

  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new AppError(
        400,
        'SSRF_BLOCKED',
        'Access to private or loopback IP addresses is not permitted.',
      );
    }
    return parsed;
  }

  let resolved: Array<{ address: string; family: number }>;
  try {
    resolved = await lookupFn(hostname);
  } catch {
    throw new AppError(400, 'DNS_RESOLUTION_FAILED', `Unable to resolve host "${hostname}".`);
  }

  if (resolved.length === 0) {
    throw new AppError(400, 'DNS_RESOLUTION_FAILED', `No DNS records found for "${hostname}".`);
  }

  for (const record of resolved) {
    if (isPrivateIp(record.address)) {
      throw new AppError(
        400,
        'SSRF_BLOCKED',
        'Resolved address points to a private or internal network range.',
      );
    }
  }

  return parsed;
}

async function readResponseWithLimit(response: Response, maxBytes: number): Promise<string> {
  const contentLength = response.headers.get('content-length');
  if (contentLength) {
    const declared = Number(contentLength);
    if (!Number.isNaN(declared) && declared > maxBytes) {
      throw new AppError(
        413,
        'RESPONSE_TOO_LARGE',
        `Remote page exceeds the ${maxBytes} byte limit.`,
      );
    }
  }

  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new AppError(
        413,
        'RESPONSE_TOO_LARGE',
        `Remote page exceeds the ${maxBytes} byte limit.`,
      );
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel();
          throw new AppError(
            413,
            'RESPONSE_TOO_LARGE',
            `Remote page exceeds the ${maxBytes} byte limit.`,
          );
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8');
}

export async function fetchSafeHtml(
  rawUrl: string,
  options: FetchHtmlOptions = {},
): Promise<FetchHtmlResult> {
  const timeoutMs = options.timeoutMs ?? 8_000;
  const maxBytes = options.maxBytes ?? 1_048_576;
  const maxRedirects = options.maxRedirects ?? 3;
  const lookupFn = options.lookupFn ?? defaultLookup;
  const fetchFn = options.fetchFn ?? fetch;

  let currentUrl = (await assertSafeUrl(rawUrl, lookupFn)).toString();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      let response: Response;
      try {
        response = await fetchFn(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            Accept: 'text/html,application/xhtml+xml,text/plain;q=0.8',
            'User-Agent': 'A11yPilotBot/1.0 (+https://github.com/a11y-pilot)',
          },
        });
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw new AppError(504, 'FETCH_TIMEOUT', `Fetching URL timed out after ${timeoutMs}ms.`);
        }
        throw new AppError(502, 'FETCH_FAILED', 'Failed to fetch the requested URL.');
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          throw new AppError(502, 'INVALID_REDIRECT', 'Redirect response missing Location header.');
        }
        if (hop === maxRedirects) {
          throw new AppError(
            502,
            'TOO_MANY_REDIRECTS',
            `Exceeded maximum redirects (${maxRedirects}).`,
          );
        }
        const nextUrl = new URL(location, currentUrl).toString();
        currentUrl = (await assertSafeUrl(nextUrl, lookupFn)).toString();
        continue;
      }

      if (!response.ok) {
        throw new AppError(
          502,
          'UPSTREAM_HTTP_ERROR',
          `Remote server responded with HTTP ${response.status}.`,
        );
      }

      const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
      if (
        contentType &&
        !contentType.includes('text/html') &&
        !contentType.includes('application/xhtml+xml') &&
        !contentType.includes('text/plain')
      ) {
        throw new AppError(
          415,
          'UNSUPPORTED_CONTENT_TYPE',
          `URL returned unsupported content-type "${contentType.split(';')[0]}". Expected HTML.`,
        );
      }

      const html = await readResponseWithLimit(response, maxBytes);
      return { finalUrl: currentUrl, html };
    }

    throw new AppError(502, 'TOO_MANY_REDIRECTS', 'Too many redirects while fetching URL.');
  } finally {
    clearTimeout(timeout);
  }
}
