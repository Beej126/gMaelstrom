import { getAuthedUser } from './gAuthApi';
import type { GLabel, GThreadWithMessages } from './gMailApi';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const THREAD_METADATA_FIELDS = encodeURIComponent('id,snippet,messages(id,threadId,snippet,labelIds,payload(headers,parts(filename,mimeType,headers,parts(filename,mimeType,headers,parts(filename,mimeType,headers,parts(filename,mimeType,headers))))))');

// Shared multipart-batch runner: collapses N sequential GET round-trips into ceil(N/batchSize) HTTP requests.
// docs: https://developers.google.com/workspace/gmail/api/guides/batch
const gMailApiBatchFetch = async <T>(paths: string[], batchSize = 10, delayMs = 300): Promise<T[]> => {
  const token = (await getAuthedUser())?.accessToken;
  const url = 'https://gmail.googleapis.com/batch';
  const results: T[] = [];

  for (let index = 0; index < paths.length; index += batchSize) {
    const chunk = paths.slice(index, index + batchSize);
    const boundary = 'batch_boundary_' + Math.random().toString(36).slice(2);
    const body = chunk.map(path => [
      `--${boundary}`,
      'Content-Type: application/http',
      '',
      `GET ${path}`,
      '',
    ].join('\r\n')).join('') + `\r\n--${boundary}--`;

    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': `multipart/mixed; boundary=${boundary}`,
        Accept: 'application/json',
      },
      body,
    });

    const text = await response.text();
    const parts = text.split(`--${boundary}`);

    for (const part of parts) {
      const statusMatch = part.match(/HTTP\/1\.1 (\d{3})/);
      if (statusMatch && statusMatch[1] === '429') {
        throw new Error('Gmail API rate limit (429) encountered during batch fetch.');
      }

      let cursor = 0;
      while (cursor < part.length) {
        const firstBrace = part.indexOf('{', cursor);
        if (firstBrace === -1) break;

        let depth = 0;
        let end = -1;
        for (let braceIndex = firstBrace; braceIndex < part.length; braceIndex++) {
          if (part[braceIndex] === '{') depth++;
          if (part[braceIndex] === '}') depth--;
          if (depth === 0 && braceIndex > firstBrace) {
            end = braceIndex;
            break;
          }
        }

        if (end === -1) break;

        const jsonText = part.substring(firstBrace, end + 1);
        try {
          results.push(JSON.parse(jsonText) as T);
        } catch (error) {
          console.warn('[gMaelstrom] Failed to parse JSON from batch part:', error, jsonText);
        }
        cursor = end + 1;
      }
    }

    if (index + batchSize < paths.length) {
      await sleep(delayMs);
    }
  }

  return results;
};

export const gMailApiThreadBatchFetch = (threadIds: string[]): Promise<GThreadWithMessages[]> =>
  gMailApiBatchFetch<GThreadWithMessages>(
    threadIds.map(threadId => `/gmail/v1/users/me/threads/${threadId}?format=full&fields=${THREAD_METADATA_FIELDS}`)
  );

export const gMailApiLabelBatchFetch = (labelIds: string[]): Promise<GLabel[]> =>
  gMailApiBatchFetch<GLabel>(labelIds.map(labelId => `/gmail/v1/users/me/labels/${labelId}`));

export type BatchThreadResult = { id: string; success: boolean; readFailed?: boolean };

// Batch thread-level operations so conversations are handled as a whole.
const gMailApiBatchThreadAction = async (
  threadIds: string[],
  action: 'trash' | 'modify',
  payload: object | undefined,
  onChunk: (results: BatchThreadResult[]) => void,
): Promise<void> => {
  const requestBody = payload ? JSON.stringify(payload) : '';
  const contentLength = new TextEncoder().encode(requestBody).length;
  for (let start = 0; start < threadIds.length; start += 50) {
    const ids = threadIds.slice(start, start + 50);
    const boundary = `trash_batch_${Math.random().toString(36).slice(2)}`;
    const body = ids.map((id, index) => [
      `--${boundary}`,
      'Content-Type: application/http',
      `Content-ID: <item-${index}>`,
      '',
      `POST /gmail/v1/users/me/threads/${encodeURIComponent(id)}/${action}`,
      ...(payload ? ['Content-Type: application/json; charset=UTF-8'] : []),
      `Content-Length: ${contentLength}`,
      '',
      requestBody,
      '',
    ].join('\r\n')).join('') + `--${boundary}--\r\n`;

    let response: Response | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = (await getAuthedUser(attempt === 1))?.accessToken;
      response = await fetch('https://gmail.googleapis.com/batch/gmail/v1', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': `multipart/mixed; boundary=${boundary}` },
        body,
      });
      if (response.status !== 401 || attempt === 1) break;
    }
    if (!response?.ok) throw new Error(`Gmail batch request failed (${response?.status ?? 'unknown status'}).`);
    const contentType = response.headers.get('content-type') ?? '';
    const responseBoundary = /boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
    if (!responseBoundary) throw new Error('Gmail returned an unreadable batch response.');
    const parts = (await response.text()).split(`--${responseBoundary[1] ?? responseBoundary[2]}`)
      .filter(part => /HTTP\/\d(?:\.\d)?\s+\d{3}/i.test(part));
    const hasContentIds = parts.some(part => /content-id:\s*<response-item-\d+>/i.test(part));
    const outcomes = new Map<number, boolean>();
    parts.forEach((part, position) => {
      const contentId = /content-id:\s*<response-item-(\d+)>/i.exec(part);
      const index = contentId ? Number(contentId[1]) : hasContentIds ? -1 : position;
      const status = /HTTP\/\d(?:\.\d)?\s+(\d{3})/i.exec(part);
      if (index >= 0 && index < ids.length && status) outcomes.set(index, Number(status[1]) >= 200 && Number(status[1]) < 300);
    });
    onChunk(ids.map((id, index) => ({ id, success: outcomes.get(index) === true })));
  }
};

export const gMailApiTrashThreads = async (threadIds: string[], onChunk: (results: BatchThreadResult[]) => void): Promise<void> => {
  const trashed: BatchThreadResult[] = [];
  try {
    await gMailApiBatchThreadAction(threadIds, 'trash', undefined, results => { trashed.push(...results); });
  } finally {
    const successfulIds = trashed.filter(result => result.success).map(result => result.id);
    const markedRead = new Set<string>();
    try {
      await gMailApiBatchThreadAction(successfulIds, 'modify', { removeLabelIds: ['UNREAD'] }, results => {
        results.filter(result => result.success).forEach(result => markedRead.add(result.id));
      });
    } catch (error) {
      console.warn('[gMaelstrom] Failed to mark trashed threads as read:', error);
    }
    if (trashed.length) onChunk(trashed.map(result => ({ ...result, readFailed: result.success && !markedRead.has(result.id) })));
  }
};


export const gMailApiMoveThreads = (threadIds: string[], sourceLabelId: string, targetLabelId: string, onChunk: (results: BatchThreadResult[]) => void): Promise<void> =>
  gMailApiBatchThreadAction(threadIds, 'modify', { removeLabelIds: Array.from(new Set([sourceLabelId, 'UNREAD'])), addLabelIds: [targetLabelId] }, onChunk);

export const gMailApiMarkThreadsAsRead = (threadIds: string[], asRead: boolean, onChunk: (results: BatchThreadResult[]) => void): Promise<void> =>
  gMailApiBatchThreadAction(threadIds, 'modify', asRead ? { removeLabelIds: ['UNREAD'] } : { addLabelIds: ['UNREAD'] }, onChunk);
