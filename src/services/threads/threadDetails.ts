import { useCallback, RefObject, Dispatch, SetStateAction } from 'react';
import gMailApi, { GMessage, GThreadHeader, GThreadWithMessages } from '../gMailApi';
import { extractAttachments, getMessageDateValue, hasAttachments } from '../../helpers/emailParser';
import { useThreadAttachments } from './threadAttachments';

export const buildThreadHeader = (thread: GThreadWithMessages): GThreadHeader | null => {
  const messages = (thread.messages ?? []).filter(
    (message): message is GMessage =>
      !!message &&
      typeof message.id === 'string' &&
      typeof message.threadId === 'string' &&
      typeof message.snippet === 'string' &&
      Array.isArray(message.labelIds)
  );

  if (!messages.length) return null;

  const orderedMessages = [...messages].sort((left, right) => getMessageDateValue(left) - getMessageDateValue(right));
  const latestMessage = orderedMessages[orderedMessages.length - 1] ?? messages[messages.length - 1];
  return {
    id: thread.id,
    snippet: thread.snippet,
    latestMessage,
    labelIds: Array.from(new Set(messages.flatMap(message => message.labelIds ?? []))),
    messageCount: messages.length,
    hasUnread: messages.some(message => (message.labelIds ?? []).includes('UNREAD')),
    hasAttachments: messages.some(message => hasAttachments(message)),
    attachmentCount: messages.reduce((count, message) => count + (message.payload ? extractAttachments(message.payload).length : 0), 0),
  };
};

export function useThreadDetails(
  threadDetailsCache: RefObject<Record<string, GMessage[]>>,
  threadHeaderDetailsCache: RefObject<Record<string, GThreadHeader>>,
  setThreadHeaderCacheVersion: Dispatch<SetStateAction<number>>,
  cacheMessageFavicon: (message: GMessage) => GMessage,
) {
  const { messageAttachments, inlineAttachments, processEmailAttachments, clearAttachments } = useThreadAttachments();
  const syncThreadHeaderAttachmentState = useCallback((threadId: string, threadMessages: GMessage[]) => {
    const existingThreadHeader = threadHeaderDetailsCache.current[threadId];
    if (!existingThreadHeader) return;

    const nextHasAttachments = threadMessages.some(message => hasAttachments(message));
    const nextAttachmentCount = threadMessages.reduce((count, message) => count + (message.payload ? extractAttachments(message.payload).length : 0), 0);
    if (existingThreadHeader.hasAttachments === nextHasAttachments && existingThreadHeader.attachmentCount === nextAttachmentCount) return;

    threadHeaderDetailsCache.current[threadId] = {
      ...existingThreadHeader,
      hasAttachments: nextHasAttachments,
      attachmentCount: nextAttachmentCount,
    };
    setThreadHeaderCacheVersion(version => version + 1);
  }, [setThreadHeaderCacheVersion, threadHeaderDetailsCache]);

  const getCachedThreadMessages = useCallback(async (threadId: string) => {
    let threadMessages = threadDetailsCache.current[threadId];
    if (!threadMessages) {
      threadMessages = (await gMailApi.getApiThreadMessages(threadId)).map(cacheMessageFavicon);
      threadDetailsCache.current[threadId] = threadMessages;
      processEmailAttachments(threadMessages);
    }
    syncThreadHeaderAttachmentState(threadId, threadMessages);
    return threadMessages;
  }, [cacheMessageFavicon, processEmailAttachments, syncThreadHeaderAttachmentState, threadDetailsCache]);

  return { messageAttachments, inlineAttachments, clearAttachments, getCachedThreadMessages };
}
