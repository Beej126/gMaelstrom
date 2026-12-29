// `hasUnread` is true for threads that would change when marked as read.
export function getSelectedThreadReadAction(states: Array<boolean | undefined>): boolean | undefined {
  if (!states.length || states.some(state => state === undefined)) return undefined;
  const unreadCount = states.filter(state => state === true).length;
  return unreadCount >= states.length - unreadCount;
}
