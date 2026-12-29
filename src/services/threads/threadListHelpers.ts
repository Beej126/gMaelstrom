import type { GridRowSelectionModel } from '@mui/x-data-grid';

export type SuppressedThreadState = 'pending' | 'removed';

// Keep successful removals hidden while Gmail's list catches up. A pending
// removal stays hidden until its request succeeds or is rolled back.
export function reconcileThreadList<T extends { id: string }>(
  serverThreads: T[],
  suppressed: Map<string, SuppressedThreadState> | undefined,
): T[] {
  if (!suppressed?.size) return serverThreads;
  const visible = serverThreads.filter(thread => !suppressed.has(thread.id));
  const serverIds = new Set(serverThreads.map(thread => thread.id));
  suppressed.forEach((state, id) => {
    if (state === 'removed' && !serverIds.has(id)) suppressed.delete(id);
  });
  return visible;
}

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

// `hasUnread` is true for threads that would change when marked as read.
export function getSelectedThreadReadAction(states: Array<boolean | undefined>): boolean | undefined {
  if (!states.length || states.some(state => state === undefined)) return undefined;
  const unreadCount = states.filter(state => state === true).length;
  return unreadCount >= states.length - unreadCount;
}

export const createEmptySelection = (): GridRowSelectionModel => ({ type: 'include', ids: new Set() });

export const getSelectionIds = (selection: GridRowSelectionModel): string[] =>
  selection.type === 'include' ? Array.from(selection.ids) as string[] : [];

