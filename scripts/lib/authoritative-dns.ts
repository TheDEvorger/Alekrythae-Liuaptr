/** Direct questions to a zone's authoritative nameservers (see `waitUntilPublished` in ./tunnel). */
import { Resolver } from 'node:dns/promises';
import type { DnsAnswer } from './tunnel';

/**
 * Returns a lookup that asks the authoritative nameservers of `hostname`'s zone directly,
 * bypassing the system resolver and its cache, or null when they cannot be found.
 * Node's Resolver talks to the given servers itself; nothing here touches the OS DNS cache.
 */
export async function authoritativeLookup(hostname: string): Promise<(() => Promise<DnsAnswer>) | null> {
  const zone = hostname.split('.').slice(-2).join('.');
  const system = new Resolver({ timeout: 3_000, tries: 2 });
  try {
    const names = await system.resolveNs(zone);
    const servers = (
      await Promise.all(names.map((name) => system.resolve4(name).catch((): string[] => [])))
    ).flat();
    if (servers.length === 0) return null;
    const authoritative = new Resolver({ timeout: 2_000, tries: 1 });
    authoritative.setServers(servers);
    return async () => {
      try {
        return (await authoritative.resolve4(hostname)).length > 0 ? 'found' : 'missing';
      } catch (err) {
        const code = (err as NodeJS.ErrnoException).code;
        // NXDOMAIN / no A record yet: the name is simply not published so far.
        return code === 'ENOTFOUND' || code === 'ENODATA' ? 'missing' : 'error';
      }
    };
  } catch {
    return null;
  }
}
