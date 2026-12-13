import { describe, expect, it, vi } from 'vitest';
import { assertSafeUrl, fetchSafeHtml, isPrivateIp } from './urlFetcher.js';

describe('urlFetcher SSRF and safety controls', () => {
  it('identifies private, loopback, link-local, and metadata IPv4/IPv6 addresses', () => {
    expect(isPrivateIp('127.0.0.1')).toBe(true);
    expect(isPrivateIp('10.0.0.5')).toBe(true);
    expect(isPrivateIp('172.16.12.1')).toBe(true);
    expect(isPrivateIp('192.168.1.10')).toBe(true);
    expect(isPrivateIp('169.254.169.254')).toBe(true);
    expect(isPrivateIp('100.64.0.1')).toBe(true);
    expect(isPrivateIp('::1')).toBe(true);
    expect(isPrivateIp('fc00::1')).toBe(true);
    expect(isPrivateIp('fe80::1')).toBe(true);
    expect(isPrivateIp('::ffff:127.0.0.1')).toBe(true);
  });

  it('allows public IPv4 and IPv6 addresses', () => {
    expect(isPrivateIp('93.184.216.34')).toBe(false);
    expect(isPrivateIp('8.8.8.8')).toBe(false);
    expect(isPrivateIp('2606:2800:220:1:248:1893:25c8:1946')).toBe(false);
  });

  it('blocks non-http(s) protocols and embedded credentials', async () => {
    await expect(assertSafeUrl('file:///etc/passwd')).rejects.toMatchObject({
      code: 'INVALID_URL_PROTOCOL',
    });
    await expect(assertSafeUrl('http://user:pass@example.com')).rejects.toMatchObject({
      code: 'INVALID_URL_CREDENTIALS',
    });
  });

  it('blocks localhost, internal hostnames, and DNS resolving to private IPs', async () => {
    await expect(assertSafeUrl('http://localhost:4000')).rejects.toMatchObject({
      code: 'SSRF_BLOCKED',
    });
    await expect(assertSafeUrl('http://metadata.google.internal')).rejects.toMatchObject({
      code: 'SSRF_BLOCKED',
    });
    await expect(assertSafeUrl('http://127.0.0.1/admin')).rejects.toMatchObject({
      code: 'SSRF_BLOCKED',
    });

    const privateLookup = vi.fn().mockResolvedValue([{ address: '10.1.2.3', family: 4 }]);
    await expect(
      assertSafeUrl('https://internal.example.com', privateLookup),
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });
  });

  it('fetches HTML safely for public URLs', async () => {
    const publicLookup = vi.fn().mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
    const mockFetch = vi.fn().mockResolvedValue(
      new Response(
        '<html lang="en"><head><title>Hi</title></head><body><main><h1>Hi</h1></main></body></html>',
        {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        },
      ),
    );

    const result = await fetchSafeHtml('https://example.com', {
      lookupFn: publicLookup,
      fetchFn: mockFetch,
    });

    expect(result.finalUrl).toBe('https://example.com/');
    expect(result.html).toContain('<h1>Hi</h1>');
  });

  it('blocks redirects that point to private IP addresses', async () => {
    const lookup = vi.fn().mockImplementation(async (host: string) => {
      if (host === 'example.com') return [{ address: '93.184.216.34', family: 4 }];
      return [{ address: '127.0.0.1', family: 4 }];
    });

    const mockFetch = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: 'http://169.254.169.254/latest/meta-data/' },
      }),
    );

    await expect(
      fetchSafeHtml('https://example.com/start', { lookupFn: lookup, fetchFn: mockFetch }),
    ).rejects.toMatchObject({ code: 'SSRF_BLOCKED' });
  });

  it('rejects oversized responses and non-HTML content types', async () => {
    const publicLookup = vi.fn().mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);

    const pdfFetch = vi.fn().mockResolvedValue(
      new Response('binary', {
        status: 200,
        headers: { 'content-type': 'application/pdf' },
      }),
    );
    await expect(
      fetchSafeHtml('https://example.com/file.pdf', { lookupFn: publicLookup, fetchFn: pdfFetch }),
    ).rejects.toMatchObject({ code: 'UNSUPPORTED_CONTENT_TYPE' });

    const bigHtml = 'x'.repeat(3000);
    const largeFetch = vi.fn().mockResolvedValue(
      new Response(bigHtml, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      }),
    );
    await expect(
      fetchSafeHtml('https://example.com/large', {
        lookupFn: publicLookup,
        fetchFn: largeFetch,
        maxBytes: 1024,
      }),
    ).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });
  });
});
