import { getDomain } from 'tldts';

export function getFaviconDomains(domain: string): string[] {
  const normalized = domain.toLowerCase();
  if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]+$/.test(normalized)) return [];
  const registrable = getDomain(normalized, { allowPrivateDomains: true });
  return registrable && registrable !== normalized ? [normalized, registrable] : [normalized];
}

// Extract only the hostname; never navigate to the unsubscribe URL.
export function getFaviconCandidates(senderDomain: string, unsubscribeHeader: string): string[] {
  const domains = getFaviconDomains(senderDomain);
  for (const match of unsubscribeHeader.matchAll(/<([^<>]+)>/g)) {
    try {
      const url = new URL(match[1].trim());
      if (url.protocol !== 'https:') continue;
      const candidates = getFaviconDomains(url.hostname);
      if (!candidates.length) continue;
      domains.push(...candidates);
      break;
    } catch {
      // Ignore malformed and non-URL header entries.
    }
  }
  return [...new Set(domains)];
}
