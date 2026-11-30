import dns from 'node:dns/promises';
import net from 'node:net';
import path from 'node:path';

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

export function isPrivateOrReservedIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }

  if (net.isIPv6(ip)) {
    const normalized = ip.toLowerCase();
    if (normalized === '::1' || normalized === '::') return true;
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true;
    }
    if (normalized.startsWith('::ffff:')) {
      const mappedV4 = normalized.slice('::ffff:'.length);
      return isPrivateOrReservedIp(mappedV4);
    }
    return false;
  }

  return true;
}

export async function assertSafePublicUrl(
  rawUrl: string,
  options?: { allowLoopback?: boolean }
): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http:// and https:// URLs are permitted.');
  }

  const hostname = parsed.hostname.toLowerCase();
  const isLoopbackHost =
    hostname === 'localhost' ||
    hostname === 'localhost.localdomain' ||
    hostname === 'ip6-localhost' ||
    hostname === 'ip6-loopback' ||
    hostname === '127.0.0.1' ||
    hostname === '::1';

  if (options?.allowLoopback && isLoopbackHost) {
    return parsed;
  }

  if (!hostname || BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error(`Navigation to internal host "${hostname}" is blocked.`);
  }

  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new Error(`Navigation to private or reserved IP "${hostname}" is blocked.`);
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    if (!records.length) {
      throw new Error(`Unable to resolve host "${hostname}".`);
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error(`Host "${hostname}" resolved to restricted address.`);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('restricted address')) {
      throw err;
    }
    throw new Error(`DNS lookup failed for "${hostname}".`);
  }

  return parsed;
}

export function resolveSafeUserPath(baseDir: string, uid: string, filename: string): string {
  const safeUid = uid.replace(/[^a-zA-Z0-9_-]/g, '');
  if (!safeUid) throw new Error('Invalid user scope.');
  const cleanName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!cleanName) throw new Error('Invalid filename.');
  const userRoot = path.resolve(baseDir, safeUid);
  const resolved = path.resolve(userRoot, cleanName);
  if (!resolved.startsWith(userRoot + path.sep)) {
    throw new Error('Path traversal rejected.');
  }
  return resolved;
}
