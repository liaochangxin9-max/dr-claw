// Access control for local and opt-in private-network (Tailscale) access to T3 routes.
// Never opens T3 to arbitrary public internet origins or non-primary Dr. Claw accounts.

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]', '::ffff:127.0.0.1']);

function normalizeIp(address) {
  if (typeof address !== 'string') return '';
  const trimmed = address.trim().toLowerCase();
  if (trimmed.startsWith('::ffff:')) {
    return trimmed.slice('::ffff:'.length);
  }
  return trimmed;
}

export function isLoopbackAddress(address) {
  if (typeof address !== 'string') return false;
  const trimmed = address.trim().toLowerCase();
  return LOOPBACK_HOSTS.has(trimmed) || normalizeIp(trimmed) === '127.0.0.1';
}

// Tailscale uses RFC 6598 CGNAT 100.64.0.0/10 (100.64.0.0 - 100.127.255.255)
// and IPv6 ULA fd7a:115c:a1e0::/48.
export function isTailscaleAddress(address) {
  const ip = normalizeIp(address);
  if (!ip) return false;
  if (ip.startsWith('fd7a:115c:a1e0:')) return true;
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  const octets = parts.map((p) => Number.parseInt(p, 10));
  if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  return octets[0] === 100 && octets[1] >= 64 && octets[1] <= 127;
}

export function getRemoteAccessMode(env = process.env) {
  const raw = String(env.DR_CLAW_T3_REMOTE_ACCESS || 'local').trim().toLowerCase();
  if (raw === 'tailnet' || raw === 'tailscale') return 'tailnet';
  return 'local';
}

export function parseAllowedOrigins(env = process.env) {
  const raw = String(env.DR_CLAW_T3_ALLOWED_ORIGINS || '').trim();
  if (!raw) return new Set();
  const origins = new Set();
  for (const item of raw.split(',')) {
    const trimmed = item.trim();
    if (!trimmed || trimmed === '*') continue;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        origins.add(parsed.origin.toLowerCase());
      }
    } catch {
      // Ignore malformed origin entries
    }
  }
  return origins;
}

export function isOriginAllowedForT3(originHeader, env = process.env) {
  if (!originHeader) return true;
  let parsed;
  try {
    parsed = new URL(originHeader);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;

  const host = parsed.hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(host)) return true;

  const mode = getRemoteAccessMode(env);
  if (mode === 'local') return false;

  const explicit = parseAllowedOrigins(env);
  if (explicit.has(parsed.origin.toLowerCase())) return true;

  if (mode === 'tailnet') {
    if (parsed.protocol === 'https:' && host.endsWith('.ts.net') && host.length > '.ts.net'.length) {
      return true;
    }
    if (isTailscaleAddress(host)) {
      return true;
    }
  }

  return false;
}

export function isT3RequestAllowed(req, env = process.env) {
  const remoteAddress = req?.socket?.remoteAddress || '';
  const mode = getRemoteAccessMode(env);

  const addressOk =
    isLoopbackAddress(remoteAddress) ||
    (mode === 'tailnet' && isTailscaleAddress(remoteAddress));

  if (!addressOk) return false;
  return isOriginAllowedForT3(req?.headers?.origin, env);
}

export function isCorsOriginAllowed(origin, defaultOrigins = [], env = process.env) {
  if (!origin) return true;
  if (defaultOrigins.includes(origin)) return true;

  const envCors = String(env.DR_CLAW_CORS_ORIGINS || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  if (envCors.includes(origin)) return true;

  return isOriginAllowedForT3(origin, env);
}
