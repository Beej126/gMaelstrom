export interface LinkRule {
  name: string;
  pattern: string;
}

export function validateLinkRules(value: unknown): value is LinkRule[] {
  if (!Array.isArray(value)) return false;
  return value.every(rule => {
    if (!rule || typeof rule.name !== 'string' || !rule.name.trim() || typeof rule.pattern !== 'string' || !rule.pattern.trim()) return false;
    try { new RegExp(rule.pattern, 'i'); return true; } catch { return false; }
  });
}

export function cleanRedirectLink(href: string, rules: LinkRule[]): string {
  for (const rule of rules) {
    try {
      const match = new RegExp(rule.pattern, 'i').exec(href);
      if (!match?.[1]) continue;
      const destination = decodeURIComponent(match[1]);
      const url = new URL(destination);
      if (url.protocol === 'http:' || url.protocol === 'https:') return destination;
    } catch {
      // Invalid patterns, encodings and destinations leave the original link intact.
    }
  }
  return href;
}
