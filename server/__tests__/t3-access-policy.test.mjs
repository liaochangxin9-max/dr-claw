import { describe, expect, it } from 'vitest';
import {
  getRemoteAccessMode,
  isCorsOriginAllowed,
  isLoopbackAddress,
  isOriginAllowedForT3,
  isT3RequestAllowed,
  isTailscaleAddress,
} from '../utils/accessPolicy.js';

describe('T3 cross-device access policy', () => {
  it('recognizes loopback and RFC 6598 / Tailscale ULA addresses accurately', () => {
    expect(isLoopbackAddress('127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('::1')).toBe(true);
    expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
    expect(isLoopbackAddress('192.168.1.5')).toBe(false);

    expect(isTailscaleAddress('100.64.0.1')).toBe(true);
    expect(isTailscaleAddress('100.127.255.254')).toBe(true);
    expect(isTailscaleAddress('::ffff:100.100.10.5')).toBe(true);
    expect(isTailscaleAddress('fd7a:115c:a1e0::1234')).toBe(true);
    expect(isTailscaleAddress('100.63.255.255')).toBe(false);
    expect(isTailscaleAddress('100.128.0.1')).toBe(false);
    expect(isTailscaleAddress('8.8.8.8')).toBe(false);
  });

  it('defaults to local-only mode and blocks remote IPs and non-local origins', () => {
    const env = {};
    expect(getRemoteAccessMode(env)).toBe('local');
    expect(isT3RequestAllowed({ socket: { remoteAddress: '127.0.0.1' }, headers: { origin: 'http://localhost:5173' } }, env)).toBe(true);
    expect(isT3RequestAllowed({ socket: { remoteAddress: '100.100.1.2' }, headers: {} }, env)).toBe(false);
    expect(isT3RequestAllowed({ socket: { remoteAddress: '127.0.0.1' }, headers: { origin: 'https://my-host.tail123.ts.net' } }, env)).toBe(false);
    expect(isT3RequestAllowed({ socket: { remoteAddress: '127.0.0.1' }, headers: { origin: 'https://evil.example.com' } }, env)).toBe(false);
  });

  it('allows Tailscale Serve HTTPS origins and Tailnet IPs only when tailnet mode is enabled', () => {
    const env = { DR_CLAW_T3_REMOTE_ACCESS: 'tailnet' };
    expect(getRemoteAccessMode(env)).toBe('tailnet');

    // Tailscale Serve proxies over loopback with an https://*.ts.net Origin
    expect(
      isT3RequestAllowed(
        { socket: { remoteAddress: '127.0.0.1' }, headers: { origin: 'https://lab-pc.tail9a2b.ts.net' } },
        env,
      ),
    ).toBe(true);

    // Direct Tailnet IP connection
    expect(
      isT3RequestAllowed(
        { socket: { remoteAddress: '::ffff:100.88.12.34' }, headers: { origin: 'http://100.88.12.34:3001' } },
        env,
      ),
    ).toBe(true);

    // Non-HTTPS .ts.net or public origins remain blocked
    expect(isOriginAllowedForT3('http://lab-pc.tail9a2b.ts.net', env)).toBe(false);
    expect(isOriginAllowedForT3('https://evil.example.com', env)).toBe(false);
    expect(
      isT3RequestAllowed(
        { socket: { remoteAddress: '203.0.113.10' }, headers: { origin: 'https://lab-pc.tail9a2b.ts.net' } },
        env,
      ),
    ).toBe(false);
  });

  it('supports explicit allowed origins and ignores wildcard "*" entries', () => {
    const env = {
      DR_CLAW_T3_REMOTE_ACCESS: 'tailnet',
      DR_CLAW_T3_ALLOWED_ORIGINS: '*, https://research.internal.local:8443',
    };
    expect(isOriginAllowedForT3('https://research.internal.local:8443', env)).toBe(true);
    expect(isOriginAllowedForT3('https://random-public.example.org', env)).toBe(false);
    expect(isCorsOriginAllowed('https://research.internal.local:8443', ['http://localhost:5173'], env)).toBe(true);
    expect(isCorsOriginAllowed('https://random-public.example.org', ['http://localhost:5173'], env)).toBe(false);
  });
});
