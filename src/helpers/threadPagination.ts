// Token zero represents the first page. A later null marks the end of results.
export function updateThreadPageTokens(tokens: Array<string | null>, page: number, nextToken: string | null | undefined, pageChanged: boolean): Array<string | null> {
  const next = nextToken || null;
  if (!pageChanged && tokens[page + 1] === next) return tokens;
  return [...tokens.slice(0, page + 1), next];
}

export function getThreadResultCount(page: number, pageSize: number, visibleCount: number, estimate: number | null | undefined, previousEstimate: number, hasNextPage: boolean): number {
  const throughPage = page * pageSize + visibleCount;
  if (!hasNextPage) return throughPage;
  return Math.max(throughPage + 1, estimate ?? 0, previousEstimate);
}

export function updateThreadPageCache<T>(cached: T[], page: number, pageSize: number, threads: T[]): T[] {
  const start = page * pageSize;
  const next = cached.slice(0, start);
  next.length = start;
  next.push(...threads);
  return next;
}
