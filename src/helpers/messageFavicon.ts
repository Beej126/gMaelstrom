import { getFaviconCandidates } from './faviconDomains.ts';
import type { GMessage } from '../services/gMailApi';

export interface MessageFavicon {
  sourceSignature: string;
  signature: string;
  domains: string[];
  url?: string | null;
  pending?: Promise<string | null>;
}

export interface RecipientDisplay {
  text: string;
  domain: string;
}

export function getRecipientDisplays(header: string): RecipientDisplay[] {
  const parts = header.match(/(?:[^,"<]|"[^"]*"|<[^>]*>)+/g) ?? [];
  return parts.map(part => {
    const value = part.trim();
    const address = (value.match(/<([^<>]+)>/)?.[1] || value).trim();
    const at = address.lastIndexOf('@');
    const domain = at > 0 ? address.slice(at + 1).toLowerCase() : '';
    return { text: value.replace(/<([^<>]+)>/g, '$1'), domain };
  }).filter(recipient => recipient.text);
}

export function createMessageFaviconCache() {
  const cache = new Map<string, MessageFavicon>();
  const recipientCache = new Map<string, Map<string, MessageFavicon>>();
  return (message: GMessage): GMessage => {
    const headers = message.payload?.headers ?? [];
    const getHeader = (name: string) => headers.find(header => header.name?.toLowerCase() === name)?.value?.trim() ?? '';
    const from = getHeader('from');
    const address = from.match(/<([^<>]+)>/)?.[1]?.trim() || from;
    const at = address.lastIndexOf('@');
    const unsubscribe = getHeader('list-unsubscribe');
    const senderDomain = at > 0 ? address.slice(at + 1).toLowerCase() : '';
    const sourceSignature = JSON.stringify([senderDomain, unsubscribe]);
    let favicon = cache.get(message.id);
    if (!favicon || favicon.sourceSignature !== sourceSignature) {
      const domains = getFaviconCandidates(senderDomain, unsubscribe);
      favicon = { sourceSignature, signature: domains.join('|'), domains };
      cache.set(message.id, favicon);
    }
    let recipientRecords = recipientCache.get(message.id);
    if (!recipientRecords) { recipientRecords = new Map(); recipientCache.set(message.id, recipientRecords); }
    const recipientFavicons: Record<string, MessageFavicon> = Object.create(null);
    for (const { domain } of getRecipientDisplays(getHeader('to'))) {
      if (!domain) continue;
      let record = recipientRecords.get(domain);
      if (!record) {
        const domains = getFaviconCandidates(domain, '');
        record = { sourceSignature: domain, signature: domains.join('|'), domains };
        recipientRecords.set(domain, record);
      }
      recipientFavicons[domain] = record;
    }
    return { ...message, favicon, recipientFavicons };
  };
}

export function resolveMessageFavicon(favicon: MessageFavicon): Promise<string | null> {
  if (favicon.url !== undefined) return Promise.resolve(favicon.url);
  if (favicon.pending) return favicon.pending;
  const pending = (async () => {
    try {
      for (const domain of favicon.domains) {
        const url = `https://icon.horse/icon/${encodeURIComponent(domain)}?fallback=404`;
        const response = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'force-cache', referrerPolicy: 'no-referrer' });
        if (response.ok && response.headers.get('content-type')?.startsWith('image/')) {
          favicon.url = url;
          return url;
        }
        if (response.status !== 404) throw new Error('Favicon lookup failed');
      }
      favicon.url = null;
      return null;
    } catch {
      // Network failures can be retried when the message is next displayed.
      return null;
    } finally {
      favicon.pending = undefined;
    }
  })();
  favicon.pending = pending;
  return pending;
}
