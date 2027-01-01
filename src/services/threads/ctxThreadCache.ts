import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import gMailApi, { GMessage, GThread, GThreadHeader } from '../gMailApi';
import { gMailApiThreadBatchFetch } from '../gMailApiBatchFetch';
import { GridRowSelectionModel } from '@mui/x-data-grid';
import { buildThreadHeader, useThreadDetails } from './threadDetails';
import { reconcileThreadList, SuppressedThreadState, getSelectedThreadReadAction, getThreadResultCount, updateThreadPageCache, updateThreadPageTokens, createEmptySelection, getSelectionIds } from './threadListHelpers';
import { createMessageFaviconCache } from '../../helpers/messageFavicon';

const stalePagedRequest = Symbol('stalePagedRequest');

type PagedRequestScope = {
  isCurrent: () => boolean;
  ensureCurrent: () => void;
  commit: (action: () => void) => boolean;
};

type LabelThreadCache = {
  pageSize: number;
  threads: GThread[];
  pageTokens: Array<string | null>;
  total: number;
};

export function useThreadListCache(pollingIntervalSeconds: number) {
  const [loading, setLoading] = useState<boolean>(false);

  const [currentPage, setCurrentPage] = useState<number>(0);
  const [pageSize, setPageSizeState] = useState<number>(-1);

  const [threadRefsCache, setThreadRefsCache] = useState<GThread[]>([]);
  const threadDetailsCache = useRef<Record<string, GMessage[]>>({});
  const threadHeaderDetailsCache = useRef<Record<string, GThreadHeader>>({});
  const cacheMessageFavicon = useMemo(() => createMessageFaviconCache(), []);
  const inflightThreadHeaderIds = useRef<Set<string>>(new Set());
  const [threadPageTokens, setThreadPageTokens] = useState<Array<string | null>>([null]);
  const [totalThreads, setTotalThreads] = useState<number>(0);
  const [threadHeaderCacheVersion, setThreadHeaderCacheVersion] = useState(0);
  const { messageAttachments, inlineAttachments, clearAttachments, getCachedThreadMessages } = useThreadDetails(threadDetailsCache, threadHeaderDetailsCache, setThreadHeaderCacheVersion, cacheMessageFavicon);
  const threadRefsCacheRef = useRef<GThread[]>([]);
  const threadPageTokensRef = useRef<Array<string | null>>([null]);
  const totalThreadsRef = useRef<number>(0);
  const labelThreadCaches = useRef(new Map<string, LabelThreadCache>());
  const refreshSelectedLabel = useRef(false);
  const hasLoadedThreads = useRef(false);
  const pendingSingleTrash = useRef(new Set<string>());
  const suppressedThreads = useRef(new Map<string, Map<string, SuppressedThreadState>>());
  const viewVersion = useRef(0);
  const refreshAfterTrash = useRef(false);
  const [trashRefreshVersion, setTrashRefreshVersion] = useState(0);

  const inflightFetchKeys = useRef<Set<string>>(new Set());
  const pagedViewVersion = useRef(0);

  const createPagedRequestScope = useCallback((): PagedRequestScope => {
    const requestVersion = pagedViewVersion.current;
    const isCurrent = () => pagedViewVersion.current === requestVersion;

    return {
      isCurrent,
      ensureCurrent: () => {
        if (!isCurrent()) throw stalePagedRequest;
      },
      commit: (action: () => void) => {
        if (!isCurrent()) return false;
        action();
        return true;
      },
    };
  }, []);

  // Kind of a stretch to bring MUI row-selection state in here, but this remains the shared list selection source.
  const [checkedRowIds, setCheckedRowIds] = useState<GridRowSelectionModel>(createEmptySelection);
  const [movingSelectedThreads, setMovingSelectedThreads] = useState(false);
  const movingSelectedThreadsRef = useRef(false);
  const [trashingSelectedThreads, setTrashingSelectedThreads] = useState(false);
  const trashingSelectedThreadsRef = useRef(false);
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;

  // Default straight to INBOX (never hidden) so the thread list can load without waiting on the labels fetch.
  const [selectedLabelId, setSelectedLabelIdState] = useState<string>('INBOX');

  useEffect(() => {
    threadRefsCacheRef.current = threadRefsCache;
  }, [threadRefsCache]);

  useEffect(() => {
    threadPageTokensRef.current = threadPageTokens;
  }, [threadPageTokens]);

  useEffect(() => {
    totalThreadsRef.current = totalThreads;
  }, [totalThreads]);

  const resetPagedViewState = useCallback(() => {
    viewVersion.current += 1;
    pagedViewVersion.current += 1;
    inflightFetchKeys.current.clear();
    threadRefsCacheRef.current = [];
    threadPageTokensRef.current = [null];
    totalThreadsRef.current = 0;
    hasLoadedThreads.current = false;
    setThreadRefsCache([]);
    setThreadPageTokens([null]);
    setTotalThreads(0);
    setLoading(false);
    setCurrentPage(0);
    setCheckedRowIds(createEmptySelection());
    threadDetailsCache.current = {};
    inflightThreadHeaderIds.current.clear();
    clearAttachments();
    setThreadHeaderCacheVersion(version => version + 1);
  }, [clearAttachments]);

  const setSelectedLabelId = useCallback((labelId: string) => {
    if (labelId === selectedLabelId) return;
    if (pageSize !== -1 && selectedLabelId && hasLoadedThreads.current) {
      labelThreadCaches.current.set(selectedLabelId, {
        pageSize,
        threads: [...threadRefsCacheRef.current],
        pageTokens: [...threadPageTokensRef.current],
        total: totalThreadsRef.current,
      });
    }
    const cached = labelThreadCaches.current.get(labelId);
    resetPagedViewState();
    if (cached && cached.pageSize === pageSize) {
      threadRefsCacheRef.current = cached.threads;
      threadPageTokensRef.current = cached.pageTokens;
      totalThreadsRef.current = cached.total;
      hasLoadedThreads.current = true;
      setThreadRefsCache(cached.threads);
      setThreadPageTokens(cached.pageTokens);
      setTotalThreads(cached.total);
      refreshSelectedLabel.current = true;
    } else {
      refreshSelectedLabel.current = false;
    }
    setSelectedLabelIdState(labelId);
  }, [pageSize, resetPagedViewState, selectedLabelId]);

  const setPageSize = useCallback((nextPageSize: number) => {
    if (pageSize === nextPageSize) return;

    // Gmail page tokens are tied to the list query shape, so changing page size invalidates the token chain.
    labelThreadCaches.current.clear();
    refreshSelectedLabel.current = false;
    resetPagedViewState();
    setPageSizeState(nextPageSize);
  }, [pageSize, resetPagedViewState]);

  const enrichThreadHeaders = useCallback(async (threadRefs: GThread[], refresh = false) => {
    if (movingSelectedThreadsRef.current || trashingSelectedThreadsRef.current || pendingSingleTrash.current.size) return;
    const requestScope = createPagedRequestScope();
    const missingIds = threadRefs
      .map(thread => thread.id)
      .filter(threadId => (refresh || !threadHeaderDetailsCache.current[threadId]) && !inflightThreadHeaderIds.current.has(threadId));

    if (!missingIds.length) return;

    const previousHeaders = new Map(missingIds.map(id => [id, threadHeaderDetailsCache.current[id]]));
    missingIds.forEach(threadId => inflightThreadHeaderIds.current.add(threadId));
    try {
      const headers = (await gMailApiThreadBatchFetch(missingIds))
        .map(buildThreadHeader)
        .map(header => header ? { ...header, latestMessage: cacheMessageFavicon(header.latestMessage) } : null)
        .filter((thread): thread is GThreadHeader => thread !== null);
      requestScope.commit(() => {
        let updated = false;
        headers.forEach(header => {
          if (threadHeaderDetailsCache.current[header.id] === previousHeaders.get(header.id)) {
            threadHeaderDetailsCache.current[header.id] = header;
            updated = true;
          }
        });
        if (updated) setThreadHeaderCacheVersion(version => version + 1);
      });
    } finally {
      if (requestScope.isCurrent()) missingIds.forEach(threadId => inflightThreadHeaderIds.current.delete(threadId));
    }
  }, [cacheMessageFavicon, createPagedRequestScope]);

  const fetchThreads = useCallback(async (page: number, nextPageSize: number, force = false, quiet = false): Promise<void> => {
    if (nextPageSize === -1 || !selectedLabelId || movingSelectedThreadsRef.current || trashingSelectedThreadsRef.current || pendingSingleTrash.current.size) return;

    const requestScope = createPagedRequestScope();
    const requestKey = `threads:${selectedLabelId}:${page}:${nextPageSize}:${force ? 'force' : 'cache'}`;
    if (inflightFetchKeys.current.has(requestKey)) return;

    const start = page * nextPageSize;
    const end = start + nextPageSize;
    const cacheSlice = threadRefsCacheRef.current.slice(start, end);
    const cachedSuppression = suppressedThreads.current.get(selectedLabelId);
    const cacheHit = !force && cacheSlice.length === nextPageSize && Array.from(cacheSlice).every(thread => !!thread && !cachedSuppression?.has(thread.id));

    if (cacheHit) {
      if (!quiet) setLoading(false);
      return;
    }

    if (!quiet) setLoading(true);
    inflightFetchKeys.current.add(requestKey);
    try {
      const ensureCurrentPage = () => {
        requestScope.ensureCurrent();
        if (currentPageRef.current !== page) throw stalePagedRequest;
      };
      const saveTokens = (tokens: Array<string | null>) => {
        const current = threadPageTokensRef.current;
        if (tokens.length === current.length && tokens.every((token, index) => token === current[index])) return;
        threadPageTokensRef.current = tokens;
        setThreadPageTokens(tokens);
      };
      let tokens = [...threadPageTokensRef.current];
      while (tokens.length <= page) {
        if (tokens.length > 1 && tokens[tokens.length - 1] === null) break;
        const prevResult = await gMailApi.getApiThreadsByLabelId(selectedLabelId, nextPageSize, tokens[tokens.length - 1], force);
        ensureCurrentPage();
        tokens = [...tokens, prevResult.nextPageToken || null];
      }

      ensureCurrentPage();
      requestScope.commit(() => saveTokens(tokens));

      if (page > 0 && !tokens[page]) {
        setCurrentPage(Math.max(0, tokens.length - 2));
        return;
      }

      let threadPageChanged = true;
      const result = await gMailApi.getApiThreadsByLabelId(selectedLabelId, nextPageSize, tokens[page] ?? null, force);
      ensureCurrentPage();
      requestScope.commit(() => {
        const serverThreads = result.threads ?? [];
        const suppressed = suppressedThreads.current.get(selectedLabelId);
        const nextThreads = reconcileThreadList(serverThreads, suppressed);
        if (suppressed) {
          if (!suppressed.size) suppressedThreads.current.delete(selectedLabelId);
        }
        hasLoadedThreads.current = true;
        const currentThreads = threadRefsCacheRef.current.slice(start, end);
        threadPageChanged = currentThreads.length !== nextThreads.length || nextThreads.some((thread, index) => {
          const currentThread = currentThreads[index];
          return currentThread?.id !== thread.id || currentThread?.snippet !== thread.snippet;
        });
        const nextTokens = updateThreadPageTokens(tokens, page, result.nextPageToken, threadPageChanged);
        saveTokens(nextTokens);
        const estimate = typeof result.resultSizeEstimate === 'number' ? Math.max(0, result.resultSizeEstimate - (serverThreads.length - nextThreads.length)) : undefined;
        const nextTotalThreads = getThreadResultCount(page, nextPageSize, nextThreads.length, estimate, totalThreadsRef.current, !!result.nextPageToken);
        totalThreadsRef.current = nextTotalThreads;
        setTotalThreads(nextTotalThreads);
        if (quiet && !threadPageChanged) return;
        const nextCache = updateThreadPageCache(threadRefsCacheRef.current, page, nextPageSize, nextThreads);
        threadRefsCacheRef.current = nextCache;
        setThreadRefsCache(nextCache);
      });

      ensureCurrentPage();
      await enrichThreadHeaders((result.threads ?? []).filter(thread => !suppressedThreads.current.get(selectedLabelId)?.has(thread.id)), force);
    } catch (error) {
      if (error === stalePagedRequest || currentPageRef.current !== page) return;
      if (quiet) return;
      requestScope.commit(() => {
        threadRefsCacheRef.current = [];
        totalThreadsRef.current = 0;
        setThreadRefsCache([]);
        setTotalThreads(0);
      });
    } finally {
      if (requestScope.isCurrent()) inflightFetchKeys.current.delete(requestKey);
      if (currentPageRef.current === page) requestScope.commit(() => setLoading(false));
    }
  }, [createPagedRequestScope, enrichThreadHeaders, selectedLabelId]);

  useEffect(() => {
    const refresh = refreshSelectedLabel.current || refreshAfterTrash.current;
    refreshSelectedLabel.current = false;
    refreshAfterTrash.current = false;
    fetchThreads(currentPage, pageSize, refresh, refresh);
  }, [currentPage, fetchThreads, pageSize, selectedLabelId, trashRefreshVersion]);

  const currentPageThreadRefs = useMemo(() => {
    if (pageSize === -1) return [];
    const start = currentPage * pageSize;
    return threadRefsCache.slice(start, start + pageSize).filter((thread): thread is GThread => !!thread);
  }, [currentPage, pageSize, threadRefsCache]);

  useEffect(() => {
    if (!currentPageThreadRefs.length) return;
    enrichThreadHeaders(currentPageThreadRefs);
  }, [currentPageThreadRefs, enrichThreadHeaders]);

  const currentPageThreads = useMemo(() => {
    void threadHeaderCacheVersion;
    return currentPageThreadRefs
      .map(thread => threadHeaderDetailsCache.current[thread.id])
      .filter((thread): thread is GThreadHeader => thread !== undefined);
  }, [currentPageThreadRefs, threadHeaderCacheVersion]);

  const selectedThreadIds = getSelectionIds(checkedRowIds);
  const selectedThreadsMarkAsRead = getSelectedThreadReadAction(
    selectedThreadIds.map(id => threadHeaderDetailsCache.current[id]?.hasUnread)
  );

  useEffect(() => {
    const missing = getSelectionIds(checkedRowIds)
      .filter(id => !threadHeaderDetailsCache.current[id])
      .map(id => ({ id, snippet: '' }));
    if (missing.length) void enrichThreadHeaders(missing).catch(error => console.warn('[gMaelstrom] Failed to load selected thread states:', error));
  }, [checkedRowIds, enrichThreadHeaders, threadHeaderCacheVersion]);

  const updatePageThread = useCallback((threadId: string, patch: Partial<GThreadHeader>) => {
    const existingThread = threadHeaderDetailsCache.current[threadId];
    if (!existingThread) return;
    threadHeaderDetailsCache.current[threadId] = { ...existingThread, ...patch };
    setThreadHeaderCacheVersion(version => version + 1);
  }, []);

  const refreshCurrentView = useCallback(async () => {
    await fetchThreads(currentPage, pageSize, true);
  }, [currentPage, fetchThreads, pageSize]);

  const threadPollingInFlight = useRef(false);

  useEffect(() => {
    if (!selectedLabelId || pageSize === -1 || pollingIntervalSeconds <= 0) return;

    const pollCurrentThreads = async () => {
      if (threadPollingInFlight.current) return;

      threadPollingInFlight.current = true;
      try {
        await fetchThreads(currentPage, pageSize, true, true);
      } finally {
        threadPollingInFlight.current = false;
      }
    };

    const pollingInterval = window.setInterval(pollCurrentThreads, pollingIntervalSeconds * 1000);
    return () => window.clearInterval(pollingInterval);
  }, [currentPage, fetchThreads, pollingIntervalSeconds, pageSize, selectedLabelId]);

  return { loading, refreshCurrentView, messageAttachments, inlineAttachments, checkedRowIds, setCheckedRowIds,
    selectedThreadsMarkAsRead, movingSelectedThreads, trashingSelectedThreads, selectedLabelId, setSelectedLabelId,
    currentPage, setCurrentPage, pageSize, setPageSize, getCachedThreadMessages, totalThreads,
    hasNextPage: threadPageTokens[currentPage + 1] !== null, currentPageThreads, updatePageThread,
    movingSelectedThreadsRef, trashingSelectedThreadsRef, labelThreadCaches, threadHeaderDetailsCache,
    setThreadHeaderCacheVersion, pendingSingleTrash, viewVersion, suppressedThreads, pagedViewVersion,
    inflightFetchKeys, inflightThreadHeaderIds, setLoading, threadRefsCacheRef, threadDetailsCache,
    setThreadRefsCache, totalThreadsRef, setTotalThreads, threadPageTokensRef, setThreadPageTokens,
    refreshAfterTrash, setTrashRefreshVersion, setTrashingSelectedThreads, setMovingSelectedThreads,
    createPagedRequestScope, currentPageRef, fetchThreads };
}
