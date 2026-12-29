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
