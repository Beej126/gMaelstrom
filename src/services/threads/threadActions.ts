import { useCallback } from 'react';
import gMailApi, { GMessage } from '../gMailApi';
import { gmailApiLabelBatchFetch, gmailApiTrashThreads, gmailApiMoveThreads, gmailApiMarkThreadsAsRead } from '../gMailApiBatchFetch';
import { GridRowSelectionModel } from '@mui/x-data-grid';
import { SuppressedThreadState, getSelectionIds } from './threadListHelpers';
import { toast } from 'react-toastify';
import { useLabelCache } from '../ctxLabelCache';
import type { useThreadListCache } from './ctxThreadCache';

const applyReadState = (message: GMessage, asRead: boolean): GMessage => ({
  ...message,
  labelIds: asRead
    ? (message.labelIds ?? []).filter(labelId => labelId !== 'UNREAD')
    : Array.from(new Set([...(message.labelIds ?? []), 'UNREAD'])),
});

const removeIdFromSelection = (selection: GridRowSelectionModel, id: string): GridRowSelectionModel => {
  if (selection.type !== 'include' || !selection.ids.has(id)) return selection;

  const nextIds = new Set(selection.ids);
  nextIds.delete(id);
  return { ...selection, ids: nextIds };
};

export function useThreadActions(cache: ReturnType<typeof useThreadListCache>, labels: ReturnType<typeof useLabelCache>) {
  const { checkedRowIds, setCheckedRowIds, selectedLabelId, pageSize, movingSelectedThreadsRef, trashingSelectedThreadsRef,
    labelThreadCaches, threadHeaderDetailsCache, setThreadHeaderCacheVersion, pendingSingleTrash, viewVersion,
    suppressedThreads, pagedViewVersion, inflightFetchKeys, inflightThreadHeaderIds, setLoading, threadRefsCacheRef,
    threadDetailsCache, setThreadRefsCache, totalThreadsRef, setTotalThreads, threadPageTokensRef, setThreadPageTokens,
    refreshAfterTrash, setTrashRefreshVersion, setTrashingSelectedThreads, setMovingSelectedThreads,
    createPagedRequestScope, currentPageRef, fetchThreads } = cache;
  const { labelCollectionRef, labelCountVersions, deletedLabelIds, adjustLabelUnreadCounts } = labels;
  const setCachedThreadReadState = useCallback((threadId: string, asRead: boolean) => {
    const existingThread = threadHeaderDetailsCache.current[threadId];
    if (!existingThread) return;

    const nextHasUnread = !asRead;
    if (existingThread.hasUnread !== nextHasUnread) {
      adjustLabelUnreadCounts(existingThread.labelIds ?? [], nextHasUnread ? 1 : -1);
    }

    threadHeaderDetailsCache.current[threadId] = {
      ...existingThread,
      hasUnread: nextHasUnread,
      latestMessage: applyReadState(existingThread.latestMessage, asRead),
    };
    setThreadHeaderCacheVersion(version => version + 1);
  }, [adjustLabelUnreadCounts, setThreadHeaderCacheVersion, threadHeaderDetailsCache]);

  const trashThreadById = useCallback(async (threadId: string) => {
    if (!threadId || !selectedLabelId || selectedLabelId === 'TRASH' || pendingSingleTrash.current.has(threadId) || movingSelectedThreadsRef.current || trashingSelectedThreadsRef.current) return;
    const sourceLabelId = selectedLabelId;

    const existingThreadIndex = threadRefsCacheRef.current.findIndex(thread => thread?.id === threadId);
    if (existingThreadIndex === -1) return;

    const sourceViewVersion = viewVersion.current;
    pendingSingleTrash.current.add(threadId);
    const suppressed = suppressedThreads.current.get(sourceLabelId) ?? new Map<string, SuppressedThreadState>();
    suppressed.set(threadId, 'pending');
    suppressedThreads.current.set(sourceLabelId, suppressed);
    // Invalidate list and header requests that started before the mutation.
    pagedViewVersion.current += 1;
    inflightFetchKeys.current.clear();
    inflightThreadHeaderIds.current.clear();
    setLoading(false);

    const existingThreadRef = threadRefsCacheRef.current[existingThreadIndex];
    const existingThreadHeader = threadHeaderDetailsCache.current[threadId];
    const existingThreadDetails = threadDetailsCache.current[threadId];
    const wasSelected = checkedRowIds.type === 'include' && checkedRowIds.ids.has(threadId);

    const nextCache = [...threadRefsCacheRef.current];
    nextCache.splice(existingThreadIndex, 1);
    threadRefsCacheRef.current = nextCache;
    setThreadRefsCache(nextCache);
    delete threadDetailsCache.current[threadId];
    if (existingThreadHeader?.hasUnread) {
      adjustLabelUnreadCounts(existingThreadHeader.labelIds ?? [], -1);
    }
    totalThreadsRef.current = Math.max(0, totalThreadsRef.current - 1);
    setTotalThreads(totalThreadsRef.current);
    setCheckedRowIds(prev => removeIdFromSelection(prev, threadId));

    try {
      await gMailApi.trashThread(threadId);
      try {
        await gMailApi.markThreadAsRead(threadId, true);
      } catch (error) {
        console.warn('[gMaelstrom] Failed to mark trashed thread as read:', error);
        toast.error('The thread was moved to Trash but could not be marked as read.');
      }
      delete threadHeaderDetailsCache.current[threadId];
      setThreadHeaderCacheVersion(version => version + 1);
      const affectedLabelIds = Array.from(new Set([sourceLabelId, 'TRASH', ...(existingThreadHeader?.labelIds ?? [])]));
      affectedLabelIds.forEach(id => { labelCountVersions.current[id] = (labelCountVersions.current[id] ?? 0) + 1; });
      const versions = new Map(affectedLabelIds.map(id => [id, labelCountVersions.current[id]]));
      void gmailApiLabelBatchFetch(affectedLabelIds).then(refreshed => refreshed.forEach(label => {
        const current = labelCollectionRef.current.byId(label.id);
        if (current && !deletedLabelIds.current.has(label.id) && labelCountVersions.current[label.id] === versions.get(label.id)) {
          labelCollectionRef.current.patchItem(current, { unreadThreadCount: label.threadsUnread ?? current.unreadThreadCount, threadCount: label.threadsTotal ?? current.threadCount });
        }
      })).catch(error => console.warn('[gMaelstrom] Failed to refresh label counts:', error));
      suppressed.set(threadId, 'removed');
      if (viewVersion.current !== sourceViewVersion) labelThreadCaches.current.delete(sourceLabelId);
    } catch (error) {
      suppressed.delete(threadId);
      if (!suppressed.size) suppressedThreads.current.delete(sourceLabelId);
      if (viewVersion.current !== sourceViewVersion) {
        if (sourceLabelId) labelThreadCaches.current.delete(sourceLabelId);
        if (existingThreadDetails) threadDetailsCache.current[threadId] = existingThreadDetails;
        if (existingThreadHeader?.hasUnread) adjustLabelUnreadCounts(existingThreadHeader.labelIds ?? [], 1);
        throw error;
      }
      if (existingThreadRef) {
        setThreadRefsCache(prev => {
          if (prev.some(thread => thread?.id === threadId)) return prev;

          const nextCache = [...prev];
          nextCache.splice(existingThreadIndex, 0, existingThreadRef);
          threadRefsCacheRef.current = nextCache;
          return nextCache;
        });
      }

      if (existingThreadHeader) threadHeaderDetailsCache.current[threadId] = existingThreadHeader;
      if (existingThreadDetails) threadDetailsCache.current[threadId] = existingThreadDetails;
      if (existingThreadHeader?.hasUnread) {
        adjustLabelUnreadCounts(existingThreadHeader.labelIds ?? [], 1);
      }
      setThreadHeaderCacheVersion(version => version + 1);
      setTotalThreads(prev => {
        const nextTotalThreads = prev + 1;
        totalThreadsRef.current = nextTotalThreads;
        return nextTotalThreads;
      });

      if (wasSelected) {
        setCheckedRowIds(prev => {
          if (prev.type !== 'include') return prev;
          const nextIds = new Set(prev.ids);
          nextIds.add(threadId);
          return { ...prev, ids: nextIds };
        });
      }

      throw error;
    } finally {
      pendingSingleTrash.current.delete(threadId);
      if (!pendingSingleTrash.current.size) {
        // Page tokens and cached preceding pages can shift after a trash operation.
        threadPageTokensRef.current = [null];
        setThreadPageTokens([null]);
        refreshAfterTrash.current = true;
        setTrashRefreshVersion(version => version + 1);
      }
    }
  }, [adjustLabelUnreadCounts, checkedRowIds, selectedLabelId, inflightFetchKeys, inflightThreadHeaderIds, labelThreadCaches, labelCollectionRef, labelCountVersions, deletedLabelIds, movingSelectedThreadsRef, pagedViewVersion, pendingSingleTrash, refreshAfterTrash, setCheckedRowIds, setLoading, setThreadHeaderCacheVersion, setThreadPageTokens, setThreadRefsCache, setTotalThreads, setTrashRefreshVersion, suppressedThreads, threadDetailsCache, threadHeaderDetailsCache, threadPageTokensRef, threadRefsCacheRef, totalThreadsRef, trashingSelectedThreadsRef, viewVersion]);

  const markCheckedRowIdsAsRead = useCallback(async (asRead: boolean) => {
    const ids = getSelectionIds(checkedRowIds);
    if (!ids.length) return;

    let succeeded = 0;
    try {
      await gmailApiMarkThreadsAsRead(ids, asRead, results => {
        const successfulIds = results.filter(result => result.success).map(result => result.id);
        succeeded += successfulIds.length;
        successfulIds.forEach(threadId => setCachedThreadReadState(threadId, asRead));
        setCheckedRowIds(selection => successfulIds.reduce(removeIdFromSelection, selection));
      });
    } catch (error) {
      console.warn('[gMaelstrom] Failed to update selected threads:', error);
    }
    const failed = ids.length - succeeded;
    if (failed) toast.error(`${failed} ${failed === 1 ? 'thread could' : 'threads could'} not be marked as ${asRead ? 'read' : 'unread'}. They remain selected.`);
  }, [checkedRowIds, setCachedThreadReadState, setCheckedRowIds]);

  const trashSelectedThreads = useCallback(async () => {
    const ids = getSelectionIds(checkedRowIds);
    if (!ids.length || !selectedLabelId || selectedLabelId === 'TRASH' || trashingSelectedThreadsRef.current || movingSelectedThreadsRef.current || pendingSingleTrash.current.size) return;
    trashingSelectedThreadsRef.current = true;
    setTrashingSelectedThreads(true);
    pagedViewVersion.current += 1;
    inflightFetchKeys.current.clear();
    inflightThreadHeaderIds.current.clear();
    setLoading(false);
    const requestScope = createPagedRequestScope();
    const affectedLabels = new Set<string>([selectedLabelId, 'TRASH']);
    let succeeded = 0;
    let failed = 0;
    try {
      await gmailApiTrashThreads(ids, results => {
        const successfulIds = results.filter(result => result.success).map(result => result.id);
        const readFailed = results.filter(result => result.readFailed).length;
        if (readFailed) toast.error(`${readFailed} trashed ${readFailed === 1 ? 'thread could' : 'threads could'} not be marked as read.`);
        succeeded += successfulIds.length;
        failed += results.length - successfulIds.length;
        if (!successfulIds.length) return;
        const suppressed = suppressedThreads.current.get(selectedLabelId) ?? new Map<string, SuppressedThreadState>();
        successfulIds.forEach(id => suppressed.set(id, 'removed'));
        suppressedThreads.current.set(selectedLabelId, suppressed);
        const successful = new Set(successfulIds);
        successfulIds.forEach(id => {
          const header = threadHeaderDetailsCache.current[id];
          header?.labelIds.forEach(labelId => affectedLabels.add(labelId));
          delete threadHeaderDetailsCache.current[id];
          delete threadDetailsCache.current[id];
        });
        affectedLabels.forEach(labelId => { labelCountVersions.current[labelId] = (labelCountVersions.current[labelId] ?? 0) + 1; });
        if (!requestScope.isCurrent()) {
          labelThreadCaches.current.delete(selectedLabelId);
          return;
        }
        const next = [...threadRefsCacheRef.current];
        for (let index = next.length - 1; index >= 0; index--) {
          if (next[index] && successful.has(next[index].id)) next.splice(index, 1);
        }
        threadRefsCacheRef.current = next;
        setThreadRefsCache(next);
        totalThreadsRef.current = Math.max(0, totalThreadsRef.current - successfulIds.length);
        setTotalThreads(totalThreadsRef.current);
        setCheckedRowIds(selection => successfulIds.reduce(removeIdFromSelection, selection));
        setThreadHeaderCacheVersion(version => version + 1);
      });
    } catch (error) {
      failed = ids.length - succeeded;
      console.warn('[gMaelstrom] Failed to trash selected threads:', error);
    } finally {
      trashingSelectedThreadsRef.current = false;
      setTrashingSelectedThreads(false);
      if (failed) toast.error(`${failed} ${failed === 1 ? 'thread could' : 'threads could'} not be moved to Trash. They remain selected.`);
      if (succeeded) {
        const labelIds = Array.from(affectedLabels);
        const versions = new Map(labelIds.map(id => [id, labelCountVersions.current[id] ?? 0]));
        void gmailApiLabelBatchFetch(labelIds).then(labels => labels.forEach(label => {
          const current = labelCollectionRef.current.byId(label.id);
          if (current && !deletedLabelIds.current.has(label.id) && typeof label.threadsUnread === 'number' && (labelCountVersions.current[label.id] ?? 0) === versions.get(label.id)) {
            labelCollectionRef.current.patchItem(current, { unreadThreadCount: label.threadsUnread, threadCount: label.threadsTotal ?? current.threadCount });
          }
        })).catch(error => console.warn('[gMaelstrom] Failed to refresh label unread counts:', error));
      }
      if (requestScope.isCurrent()) {
        if (succeeded) {
          threadPageTokensRef.current = [null];
          setThreadPageTokens([null]);
          const next = [...threadRefsCacheRef.current];
          for (let index = 0; index < currentPageRef.current * pageSize; index++) delete next[index];
          threadRefsCacheRef.current = next;
          setThreadRefsCache(next);
        }
        void fetchThreads(currentPageRef.current, pageSize, true, true);
      }
    }
  }, [checkedRowIds, createPagedRequestScope, fetchThreads, pageSize, selectedLabelId, currentPageRef, inflightFetchKeys, inflightThreadHeaderIds, labelCollectionRef, labelCountVersions, labelThreadCaches, movingSelectedThreadsRef, pagedViewVersion, pendingSingleTrash, setCheckedRowIds, setLoading, setThreadHeaderCacheVersion, setThreadPageTokens, setThreadRefsCache, setTotalThreads, suppressedThreads, threadDetailsCache, threadHeaderDetailsCache, threadPageTokensRef, threadRefsCacheRef, totalThreadsRef, trashingSelectedThreadsRef, deletedLabelIds, setTrashingSelectedThreads]);

  const moveSelectedThreadsToLabel = useCallback(async (targetLabelId: string) => {
    const sourceLabelId = selectedLabelId;
    const ids = getSelectionIds(checkedRowIds);
    if (!sourceLabelId || sourceLabelId === targetLabelId || !ids.length || movingSelectedThreadsRef.current || trashingSelectedThreadsRef.current || pendingSingleTrash.current.size) return;

    movingSelectedThreadsRef.current = true;
    setMovingSelectedThreads(true);
    pagedViewVersion.current += 1;
    inflightFetchKeys.current.clear();
    inflightThreadHeaderIds.current.clear();
    setLoading(false);
    const requestScope = createPagedRequestScope();
    const movedIds: string[] = [];
    try {
      await gmailApiMoveThreads(ids, sourceLabelId, targetLabelId, results => {
        movedIds.push(...results.filter(result => result.success).map(result => result.id));
      });
    } catch (error) {
      console.warn('[gMaelstrom] Failed to move selected threads:', error);
    } finally {
      movingSelectedThreadsRef.current = false;
      setMovingSelectedThreads(false);
      const failedCount = ids.length - movedIds.length;
      if (failedCount) toast.error(`${failedCount} ${failedCount === 1 ? 'thread could' : 'threads could'} not be moved. They remain selected.`);
      if (movedIds.length) {
        const moved = new Set(movedIds);
        const suppressed = suppressedThreads.current.get(sourceLabelId) ?? new Map<string, SuppressedThreadState>();
        movedIds.forEach(id => {
          suppressed.set(id, 'removed');
          setCachedThreadReadState(id, true);
          const header = threadHeaderDetailsCache.current[id];
          if (header) {
            const updateLabels = (labelIds: string[]) => Array.from(new Set([...labelIds.filter(labelId => labelId !== sourceLabelId && labelId !== 'UNREAD'), targetLabelId]));
            threadHeaderDetailsCache.current[id] = {
              ...header,
              labelIds: updateLabels(header.labelIds),
              latestMessage: { ...header.latestMessage, labelIds: updateLabels(header.latestMessage.labelIds) },
            };
          }
          delete threadDetailsCache.current[id];
        });
        suppressedThreads.current.set(sourceLabelId, suppressed);
        for (const labelId of [sourceLabelId, targetLabelId]) {
          labelCountVersions.current[labelId] = (labelCountVersions.current[labelId] ?? 0) + 1;
        }
        if (requestScope.isCurrent()) {
          const next = [...threadRefsCacheRef.current];
          for (let index = next.length - 1; index >= 0; index--) {
            if (next[index] && moved.has(next[index].id)) next.splice(index, 1);
          }
          threadRefsCacheRef.current = next;
          setThreadRefsCache(next);
          totalThreadsRef.current = Math.max(0, totalThreadsRef.current - movedIds.length);
          setTotalThreads(totalThreadsRef.current);
          setCheckedRowIds(selection => movedIds.reduce(removeIdFromSelection, selection));
          setThreadHeaderCacheVersion(version => version + 1);
        } else {
          labelThreadCaches.current.delete(sourceLabelId);
        }
        const labelIds = [sourceLabelId, targetLabelId];
        const versions = new Map(labelIds.map(id => [id, labelCountVersions.current[id] ?? 0]));
        void gmailApiLabelBatchFetch(labelIds).then(labels => {
          labels.forEach(label => {
            const current = labelCollectionRef.current.byId(label.id);
            if (current && typeof label.threadsUnread === 'number' && (labelCountVersions.current[label.id] ?? 0) === versions.get(label.id)) {
              labelCollectionRef.current.patchItem(current, { unreadThreadCount: label.threadsUnread, threadCount: label.threadsTotal ?? current.threadCount });
            }
          });
        }).catch(error => console.warn('[gMaelstrom] Failed to refresh label unread counts:', error));
      }
      if (requestScope.isCurrent()) {
        if (movedIds.length) {
          threadPageTokensRef.current = [null];
          setThreadPageTokens([null]);
          // Earlier pages may have shifted; discard them while keeping the current page visible.
          const next = [...threadRefsCacheRef.current];
          for (let index = 0; index < currentPageRef.current * pageSize; index++) delete next[index];
          threadRefsCacheRef.current = next;
          setThreadRefsCache(next);
        }
        void fetchThreads(currentPageRef.current, pageSize, true, true);
      }
    }
  }, [checkedRowIds, createPagedRequestScope, fetchThreads, pageSize, selectedLabelId, currentPageRef, inflightFetchKeys, inflightThreadHeaderIds, labelCollectionRef, labelCountVersions, labelThreadCaches, movingSelectedThreadsRef, pagedViewVersion, pendingSingleTrash, setCachedThreadReadState, setCheckedRowIds, setLoading, setThreadHeaderCacheVersion, setThreadPageTokens, setThreadRefsCache, setTotalThreads, suppressedThreads, threadDetailsCache, threadHeaderDetailsCache, threadPageTokensRef, threadRefsCacheRef, totalThreadsRef, trashingSelectedThreadsRef, setMovingSelectedThreads]);

  return { setCachedThreadReadState, trashThreadById, markCheckedRowIdsAsRead, trashSelectedThreads, moveSelectedThreadsToLabel };
}
